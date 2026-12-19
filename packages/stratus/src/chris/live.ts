/**
 * @file What runs of a ChRIS a deploy put up, read from it (AEGIS's
 * a-change-is-a-loop, clause 1: render what stands, from its truth, with its
 * age): CUBE's API as the public reaches it and whether the admin signs in,
 * CUBE's groups and their members (every page; an account is a member of
 * `all_users` at least, its id CUBE's own), and porter's
 * health, open sessions and version, and porter's berths (each person's
 * berth or kept home, with what a running one uses, from `GET /berths`, asked
 * with the admin's credentials). Read over HTTPS from this host with the
 * admin password the host keeps, so a READ session reads it: no bastion
 * session is made, nothing in the tenancy changes.
 *
 * @module
 */
import type { VmRecord } from '../vm/state.js';
import type { ChrisSecrets } from './compose.js';

/** A GET as this host makes it: the status and the JSON body, or null when nothing answered. */
export type HttpGet = (url: string, auth: { user: string; password: string } | null) => Promise<{ status: number; body: unknown } | null>;

/** A CUBE account as the ChRIS holds it: its CUBE id (null when CUBE does not say) and the groups it is in. */
export interface ChrisAccount {
  readonly username: string;
  readonly email: string;
  readonly id: number | null;
  readonly groups: ReadonlyArray<string>;
}

/** One person's berth as porter answers it: up with what it uses, or stopped with the home kept. */
export interface ChrisBerth {
  readonly user: string;
  readonly state: 'running' | 'stopped';
  /** The cohort a running berth holds (`none` for no cohort); null when stopped. */
  readonly cohort: string | null;
  /** CPU use as a percent of one CPU; null when stopped or not sampled. */
  readonly cpuPercent: number | null;
  /** Memory in use, in bytes; null when stopped or not sampled. */
  readonly memoryBytes: number | null;
  /** Memory the berth may use, in bytes; null when stopped or not sampled. */
  readonly memoryLimitBytes: number | null;
}

/** What runs of a deployed ChRIS, read from it. */
export interface ChrisLive {
  /** When it was read. */
  readonly at: string;
  /** CUBE's API: what it answered (null: nothing), and whether the admin signs in (null: no password kept here). */
  readonly cube: { readonly url: string; readonly status: number | null; readonly admin: boolean | null };
  /** Porter's door, when one was deployed: what `/healthz` answered, its open sessions and its version (null when it does not say). */
  readonly porter: { readonly url: string; readonly status: number | null; readonly sessions: number | null; readonly version: string | null } | null;
  /** CUBE's accounts, or null when they could not be read; with why. */
  readonly accounts: ReadonlyArray<ChrisAccount> | null;
  readonly accountsWhy: string | null;
  /** CUBE's groups by name, read with the accounts (null when they were not). */
  readonly groups: ReadonlyArray<string> | null;
  /** Porter's berths by person (a person with neither a berth nor a home is absent), or null when they could not be read; with why. */
  readonly berths: ReadonlyArray<ChrisBerth> | null;
  readonly berthsWhy: string | null;
  /** True when porter answered that it starts no berths (`berths` null, `berthsWhy` null): an answer, not a failed read. */
  readonly berthsOff: boolean;
}

/** How many accounts a page asks for; the walk follows every page. */
const PAGE: number = 100;

/**
 * The default GET: Node's fetch, JSON asked for, fifteen seconds.
 *
 * @param url - The address.
 * @param auth - Basic credentials, or null.
 * @returns The status and the parsed body (null when the body is not JSON), or null when nothing answered.
 */
export const httpGet_default: HttpGet = async (url: string, auth: { user: string; password: string } | null): Promise<{ status: number; body: unknown } | null> => {
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (auth !== null) headers['Authorization'] = `Basic ${Buffer.from(`${auth.user}:${auth.password}`).toString('base64')}`;
    const response: Response = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    // A redirect is never followed with the credentials: its status is answered and its body let go.
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      return { status: response.status, body: null };
    }
    let body: unknown = null;
    try { body = await response.json(); } catch { body = null; }
    return { status: response.status, body };
  } catch {
    return null;
  }
};

/**
 * A DRF list's results and next page.
 *
 * @param body - The body.
 * @returns Its results and the next page's address (null on the last).
 */
function page_read(body: unknown): { results: unknown[]; next: string | null } {
  const record: Record<string, unknown> = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  return { results: Array.isArray(record['results']) ? record['results'] : [], next: typeof record['next'] === 'string' ? record['next'] : null };
}

/**
 * The address of the next page on the configured origin: the link CUBE
 * returned is read against the page it came on (a query-only link names the
 * same path), then only its path and query are kept, set on a copy of the
 * API root, so the admin's credentials never go to another host.
 *
 * @param api - CUBE's API root, ending in `/`.
 * @param next - The next page's address as CUBE returned it.
 * @param current - The page the link came on; the API root when not given.
 * @returns The address on the API root's origin, or null when it would leave that origin or carry credentials.
 *
 * @example
 * pageNext_resolve('https://cube.example.org/api/v1/', 'http://cube.example.org/api/v1/groups/?offset=100');
 * // 'https://cube.example.org/api/v1/groups/?offset=100'
 */
export function pageNext_resolve(api: string, next: string, current: string = api): string | null {
  let base: URL;
  let returned: URL;
  try {
    base = new URL(api);
    returned = new URL(next, new URL(current, api));
  } catch {
    return null;
  }
  const resolved: URL = new URL(base.toString());
  resolved.pathname = returned.pathname;
  resolved.search = returned.search;
  resolved.hash = '';
  if (resolved.origin !== base.origin || resolved.username !== '' || resolved.password !== '') return null;
  return resolved.toString();
}

/**
 * Every page of a DRF list, from the first.
 *
 * @param api - CUBE's API root, ending in `/`.
 * @param first - The first page's address.
 * @param auth - The admin's credentials.
 * @param get - How a GET is made.
 * @returns Every result, or why not.
 */
async function pages_walk(api: string, first: string, auth: { user: string; password: string }, get: HttpGet): Promise<{ results: unknown[] } | { why: string }> {
  const results: unknown[] = [];
  const seen: Set<string> = new Set();
  let next: string | null = first;
  while (next !== null) {
    // A page asked twice is a loop CUBE's links make, never an end.
    if (seen.has(next)) return { why: `CUBE's next-page link loops back to ${new URL(next).pathname}` };
    seen.add(next);
    const answered = await get(next, auth);
    if (answered === null || answered.status !== 200) return { why: `${new URL(next).pathname} answered ${answered?.status ?? 'nothing'}` };
    const read = page_read(answered.body);
    results.push(...read.results);
    // CUBE names its next page by the address it was asked at, which behind the proxy may be plain http: the path is
    // kept and the origin is the one the public reaches.
    // An empty link would read as the page it came on: it ends the list, like none.
    if (read.next === null || read.next.trim() === '') { next = null; continue; }
    const resolved: string | null = pageNext_resolve(api, read.next, next);
    // The link is not repeated: it may carry a user, or name another host.
    if (resolved === null) return { why: `CUBE's next-page link leaves its own origin (${new URL(api).origin})` };
    next = resolved;
  }
  return { results };
}

/**
 * Extracts valid group `(id, name)` pairs from CUBE's `/groups/` list rows.
 *
 * @param results - The raw group rows.
 * @returns The valid groups as `[id, name]` tuples.
 */
function groups_extract(results: ReadonlyArray<unknown>): Array<readonly [number, string]> {
  const groups: Array<readonly [number, string]> = [];
  for (const one of results) {
    const row: Record<string, unknown> = typeof one === 'object' && one !== null ? one as Record<string, unknown> : {};
    if (typeof row['id'] === 'number' && typeof row['name'] === 'string') groups.push([row['id'], row['name']]);
  }
  return groups;
}

/**
 * Records a group's member rows into the accumulated accounts map.
 *
 * @param groupName - The group's name.
 * @param results - The raw membership rows for that group.
 * @param held - The accumulated accounts by username.
 */
function groupMembers_collect(
  groupName: string,
  results: ReadonlyArray<unknown>,
  held: Map<string, { /** Account email. */ email: string; /** Account id. */ id: number | null; /** Group names. */ groups: string[] }>,
): void {
  for (const one of results) {
    // A group's member is a membership: CUBE names the account `user_id`, `user_username`, `user_email` (6.11.0).
    const row: Record<string, unknown> = typeof one === 'object' && one !== null ? one as Record<string, unknown> : {};
    const username: unknown = row['user_username'] ?? row['username'];
    if (typeof username !== 'string') continue;
    const email: unknown = row['user_email'] ?? row['email'];
    const id: unknown = row['user_id'];
    const account = held.get(username) ?? { email: typeof email === 'string' ? email : '', id: typeof id === 'number' ? id : null, groups: [] };
    account.groups.push(groupName);
    held.set(username, account);
  }
}

/**
 * CUBE's groups and accounts: every group, then each group's members, every
 * page; an account is any member of any group (`all_users` holds them all).
 *
 * @param api - CUBE's API root, ending in `/`.
 * @param auth - The admin's credentials.
 * @param get - How a GET is made.
 * @returns The accounts with their groups and the groups' names, or why they were not read.
 */
async function accounts_read(api: string, auth: { user: string; password: string }, get: HttpGet): Promise<{ accounts: ChrisAccount[]; groups: string[] } | { why: string }> {
  const listed = await pages_walk(api, `${api}groups/?limit=${PAGE}`, auth, get);
  if ('why' in listed) return { why: listed.why };
  const groups: Array<readonly [number, string]> = groups_extract(listed.results);
  if (!groups.some(([, name]): boolean => name === 'all_users')) return { why: 'CUBE has no all_users group' };
  const held: Map<string, { /** Account email. */ email: string; /** Account id. */ id: number | null; /** Group names. */ groups: string[] }> = new Map();
  for (const [groupId, groupName] of groups) {
    const members = await pages_walk(api, `${api}groups/${groupId}/users/?limit=${PAGE}`, auth, get);
    if ('why' in members) return { why: members.why };
    groupMembers_collect(groupName, members.results, held);
  }
  const accounts: ChrisAccount[] = [...held.entries()].map(([username, account]): ChrisAccount => ({ username, email: account.email, id: account.id, groups: account.groups.sort() }));
  return { accounts: accounts.sort((a: ChrisAccount, b: ChrisAccount): number => a.username.localeCompare(b.username)), groups: groups.map(([, name]): string => name).sort() };
}

/**
 * One berth row as porter answered it, or null when it is not one.
 *
 * @param one - The row.
 * @returns The berth.
 */
function berth_take(one: unknown): ChrisBerth | null {
  const row: Record<string, unknown> = typeof one === 'object' && one !== null ? one as Record<string, unknown> : {};
  if (typeof row['user'] !== 'string' || (row['state'] !== 'running' && row['state'] !== 'stopped')) return null;
  const number_take = (value: unknown): number | null => typeof value === 'number' ? value : null;
  return { user: row['user'], state: row['state'], cohort: typeof row['cohort'] === 'string' ? row['cohort'] : null, cpuPercent: number_take(row['cpuPercent']), memoryBytes: number_take(row['memoryBytes']), memoryLimitBytes: number_take(row['memoryLimitBytes']) };
}

/**
 * Porter's berths, asked of its `GET /berths` with the admin's credentials.
 *
 * @param porter - Porter's name, or undefined when none was deployed.
 * @param version - Porter's version as `/healthz` said it, or null.
 * @param auth - The admin's credentials, or null when this host keeps none.
 * @param get - How a GET is made.
 * @returns The berths, that porter starts none, or why they were not read.
 */
async function berths_read(porter: string | undefined, version: string | null, auth: { user: string; password: string } | null, get: HttpGet): Promise<{ berths: ChrisBerth[] } | { why: string } | { off: true }> {
  if (porter === undefined) return { why: 'no porter was deployed' };
  if (auth === null) return { why: 'this host has no admin password for it' };
  const answered = await get(`https://${porter}/berths`, auth);
  if (answered === null) return { why: 'porter does not answer' };
  if (answered.status === 404) return { why: `porter ${version ?? '?'} does not report berth status` };
  if (answered.status !== 200) return { why: `porter answered ${answered.status} to the admin` };
  const body: Record<string, unknown> = typeof answered.body === 'object' && answered.body !== null ? answered.body as Record<string, unknown> : {};
  // `{berths: null, why}` is porter's word that it starts no berths: an answer, not a failed read.
  if (body['berths'] === null) return { off: true };
  if (!Array.isArray(body['berths'])) return { why: 'porter reported no berths' };
  return { berths: body['berths'].map(berth_take).filter((one): one is ChrisBerth => one !== null) };
}

/**
 * Builds porter's live health summary from its `/healthz` response.
 *
 * @param url - Porter's `/healthz` URL.
 * @param health - The HTTP answer from `/healthz`, or null.
 * @returns Porter's live health summary.
 */
function porterHealth_build(url: string, health: Awaited<ReturnType<HttpGet>>): NonNullable<ChrisLive['porter']> {
  const body: Record<string, unknown> = typeof health?.body === 'object' && health.body !== null ? health.body as Record<string, unknown> : {};
  return { url, status: health?.status ?? null, sessions: typeof body['sessions'] === 'number' ? body['sessions'] : null, version: typeof body['version'] === 'string' ? body['version'] : null };
}

/**
 * Unpacks the answer of `berths_read` into the fields of `ChrisLive`.
 *
 * @param read - The raw berths answer.
 * @returns The unpacked `berths`, `berthsWhy`, and `berthsOff` fields.
 */
function berthsLive_unpack(read: Awaited<ReturnType<typeof berths_read>>): Pick<ChrisLive, 'berths' | 'berthsWhy' | 'berthsOff'> {
  if ('berths' in read) return { berths: read.berths, berthsWhy: null, berthsOff: false };
  return 'off' in read ? { berths: null, berthsWhy: null, berthsOff: true } : { berths: null, berthsWhy: read.why, berthsOff: false };
}

/**
 * Reads what runs of a VM's ChRIS.
 *
 * @param chris - The deploy's record.
 * @param secrets - The passwords this host keeps for it, or null.
 * @param get - How a GET is made.
 * @returns What runs, with when.
 */
export async function chrisLive_read(chris: NonNullable<VmRecord['chris']>, secrets: ChrisSecrets | null, get: HttpGet = httpGet_default): Promise<ChrisLive> {
  const at: string = new Date().toISOString();
  const api: string = chris.url.endsWith('/') ? chris.url : `${chris.url}/`;
  const auth: { user: string; password: string } | null = secrets === null ? null : { user: 'chris', password: secrets.adminPassword };
  const signed = await get(api, auth);
  const cube: ChrisLive['cube'] = { url: api, status: signed?.status ?? null, admin: auth === null || signed === null ? null : signed.status === 200 };
  let porter: ChrisLive['porter'] = null;
  if (chris.porter !== undefined) {
    const url: string = `https://${chris.porter}/healthz`;
    porter = porterHealth_build(url, await get(url, null));
  }
  // Porter's berths and CUBE's accounts are read together: the launcher takes a second to sample a berth.
  const berthsRead = berths_read(chris.porter, porter?.version ?? null, auth, get);
  if (auth === null) return { at, cube, porter, accounts: null, accountsWhy: 'this host has no admin password for it', groups: null, ...berthsLive_unpack(await berthsRead) };
  if (cube.admin !== true) return { at, cube, porter, accounts: null, accountsWhy: 'the admin cannot sign in', groups: null, ...berthsLive_unpack(await berthsRead) };
  const read = await accounts_read(api, auth, get);
  const accountsPart = 'accounts' in read ? { accounts: read.accounts, accountsWhy: null, groups: read.groups } : { accounts: null, accountsWhy: read.why, groups: null };
  return { at, cube, porter, ...accountsPart, ...berthsLive_unpack(await berthsRead) };
}
