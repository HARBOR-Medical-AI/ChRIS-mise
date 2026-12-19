/**
 * @file What runs of a ChRIS, read from it over HTTPS (CUBE's answer and the
 * admin's sign-in, its accounts every page, porter's health, sessions and
 * version), and what a deploy would do before it acts (the changes, the
 * restarts, the sessions a porter restart ends, whether it asks).
 */
import { describe, it, expect, jest } from '@jest/globals';
import { chrisLive_read, pageNext_resolve, type HttpGet } from '../src/chris/live.js';
import { chrisPlan_derive, chrisPlan_words } from '../src/chris/plan.js';
import { CHRIS_IMAGES } from '../src/chris/profiles.js';
import type { VmRecord } from '../src/vm/state.js';
import type { ChrisSecrets } from '../src/chris/compose.js';

const CHRIS: NonNullable<VmRecord['chris']> = { profile: 'minimal', compute: 'NERC', host: 'cube.example.org', url: 'https://cube.example.org/api/v1/', deployed: '2026-11-04T20:00:00.000Z', porter: 'porter.example.org', image: CHRIS_IMAGES.cube, porterVersion: '0.12.0' };
const SECRETS: ChrisSecrets = { djangoKey: 'd', postgresPassword: 'p', pfconSecretKey: 's', pfconPassword: 'f', adminPassword: 'right-password' };

/** A CUBE and a porter as the public reaches them: two pages of accounts, the next page named on plain http (as behind the proxy). */
function world_make(): { get: HttpGet; asked: string[] } {
  const asked: string[] = [];
  const get: HttpGet = async (url, auth) => {
    asked.push(url);
    const admin: boolean = auth?.user === 'chris' && auth.password === 'right-password';
    if (url === 'https://porter.example.org/healthz') return { status: 200, body: { ok: true, sessions: 3, version: '0.9.11' } };
    if (!admin) return { status: 401, body: null };
    if (url === 'https://porter.example.org/berths') return { status: 200, body: { at: '2026-11-09T10:00:00.000Z', berths: [
      { user: 'rudolph', state: 'running', cohort: '42', cpuPercent: 3, memoryBytes: 220200960, memoryLimitBytes: 2147483648 },
      { user: 'jennings', state: 'stopped', cohort: null, cpuPercent: null, memoryBytes: null, memoryLimitBytes: null },
      { junk: true },
    ] } };
    if (url === 'https://cube.example.org/api/v1/') return { status: 200, body: {} };
    if (url === 'https://cube.example.org/api/v1/groups/?limit=100') return { status: 200, body: { count: 2, next: null, results: [{ id: 7, name: 'all_users' }, { id: 8, name: 'pacs_users' }] } };
    if (url === 'https://cube.example.org/api/v1/groups/7/users/?limit=100') return { status: 200, body: { next: 'http://cube.example.org/api/v1/groups/7/users/?limit=100&offset=100', results: [{ user_id: 3, user_username: 'rudolph', user_email: 'r@example.org' }, { user_id: 1, user_username: 'chris', user_email: 'dev@babyMRI.org' }] } };
    if (url === 'https://cube.example.org/api/v1/groups/7/users/?limit=100&offset=100') return { status: 200, body: { next: null, results: [{ user_id: 4, user_username: 'jennings', user_email: 'j@example.org' }] } };
    if (url === 'https://cube.example.org/api/v1/groups/8/users/?limit=100') return { status: 200, body: { next: null, results: [{ user_id: 1, user_username: 'chris', user_email: 'dev@babyMRI.org' }] } };
    return { status: 404, body: null };
  };
  return { get, asked };
}

describe('what runs of a ChRIS', () => {
  it('reads CUBE, the admin\'s sign-in, every page of its accounts on the public origin, and porter\'s health, sessions and version', async () => {
    const { get, asked } = world_make();
    const live = await chrisLive_read(CHRIS, SECRETS, get);
    expect(live.cube).toEqual({ url: 'https://cube.example.org/api/v1/', status: 200, admin: true });
    expect(live.porter).toEqual({ url: 'https://porter.example.org/healthz', status: 200, sessions: 3, version: '0.9.11' });
    expect(live.accounts?.map((one) => one.username)).toEqual(['chris', 'jennings', 'rudolph']);
    // Each account with CUBE's id and every group it is in; the groups CUBE holds beside them.
    expect(live.accounts?.[0]).toEqual({ username: 'chris', email: 'dev@babyMRI.org', id: 1, groups: ['all_users', 'pacs_users'] });
    expect(live.accounts?.[2]).toEqual({ username: 'rudolph', email: 'r@example.org', id: 3, groups: ['all_users'] });
    expect(live.groups).toEqual(['all_users', 'pacs_users']);
    expect(asked).toContain('https://cube.example.org/api/v1/groups/7/users/?limit=100&offset=100');
    expect(asked.some((url: string): boolean => url.startsWith('http://'))).toBe(false);
  });

  it('reads porter\'s berths with the admin\'s credentials beside the accounts', async () => {
    const { get } = world_make();
    const live = await chrisLive_read(CHRIS, SECRETS, get);
    expect(live.berthsWhy).toBeNull();
    expect(live.berths).toEqual([
      { user: 'rudolph', state: 'running', cohort: '42', cpuPercent: 3, memoryBytes: 220200960, memoryLimitBytes: 2147483648 },
      { user: 'jennings', state: 'stopped', cohort: null, cpuPercent: null, memoryBytes: null, memoryLimitBytes: null },
    ]);
  });

  it('says why the berths were not read: an older porter, a porter with none, no porter, no password, a porter that is silent', async () => {
    const porterAnswers = (berths: { status: number; body: unknown } | null): HttpGet => async (url, auth) => {
      if (url === 'https://porter.example.org/healthz') return { status: 200, body: { ok: true, sessions: 0, version: '0.9.11' } };
      if (url === 'https://porter.example.org/berths') return berths;
      return auth === null ? { status: 401, body: null } : { status: 200, body: {} };
    };
    expect((await chrisLive_read(CHRIS, SECRETS, porterAnswers({ status: 404, body: null }))).berthsWhy).toBe('porter 0.9.11 does not report berth status');
    expect(await chrisLive_read(CHRIS, SECRETS, porterAnswers({ status: 200, body: { berths: null, why: 'this porter starts no berths' } }))).toMatchObject({ berths: null, berthsWhy: null, berthsOff: true });
    expect(await chrisLive_read(CHRIS, SECRETS, porterAnswers({ status: 200, body: {} }))).toMatchObject({ berths: null, berthsWhy: 'porter reported no berths', berthsOff: false });
    expect((await chrisLive_read(CHRIS, SECRETS, porterAnswers({ status: 403, body: null }))).berthsWhy).toBe('porter answered 403 to the admin');
    expect((await chrisLive_read(CHRIS, SECRETS, porterAnswers(null))).berthsWhy).toBe('porter does not answer');
    expect(await chrisLive_read(CHRIS, null, porterAnswers({ status: 200, body: { berths: [] } }))).toMatchObject({ berths: null, berthsWhy: 'this host has no admin password for it' });
    const { porter: _porter, ...bare } = CHRIS;
    expect(await chrisLive_read(bare, SECRETS, porterAnswers({ status: 200, body: { berths: [] } }))).toMatchObject({ berths: null, berthsWhy: 'no porter was deployed' });
    expect(await chrisLive_read(CHRIS, { ...SECRETS, adminPassword: 'old' }, world_make().get)).toMatchObject({ accounts: null, berths: null, berthsWhy: 'porter answered 401 to the admin' });
  });

  it('says why the accounts were not read: no password kept here, or the admin does not sign in', async () => {
    const { get } = world_make();
    expect(await chrisLive_read(CHRIS, null, get)).toMatchObject({ cube: { status: 401, admin: null }, accounts: null, accountsWhy: 'this host has no admin password for it' });
    expect(await chrisLive_read(CHRIS, { ...SECRETS, adminPassword: 'old' }, get)).toMatchObject({ cube: { admin: false }, accounts: null, accountsWhy: 'the admin cannot sign in' });
    const silent: HttpGet = async () => null;
    expect(await chrisLive_read(CHRIS, SECRETS, silent)).toMatchObject({ cube: { status: null, admin: null }, porter: { status: null, sessions: null } });
    // A URL without a trailing slash, malformed group/member rows, a failed group listing, and default fetch against an unreachable port:
    const oddGroups: HttpGet = async (url) => {
      if (url === 'https://cube.example.org/api/v1/groups/?limit=100') return { status: 200, body: { next: null, results: [null, {}, { id: 1, name: 'all_users' }] } };
      if (url === 'https://cube.example.org/api/v1/groups/1/users/?limit=100') return { status: 200, body: { next: null, results: [null, {}, { username: 'bob' }] } };
      return { status: 200, body: {} };
    };
    const oddLive = await chrisLive_read({ ...CHRIS, url: 'https://cube.example.org/api/v1', porter: undefined }, SECRETS, oddGroups);
    expect(oddLive.accounts).toEqual([{ username: 'bob', email: '', id: null, groups: ['all_users'] }]);
    const failGroups: HttpGet = async (url) => (url.includes('/groups/') ? { status: 500, body: null } : { status: 200, body: {} });
    expect((await chrisLive_read(CHRIS, SECRETS, failGroups)).accountsWhy).toBe('/api/v1/groups/ answered 500');
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'));
    expect((await chrisLive_read({ ...CHRIS, url: 'https://cube.example.org/api/v1', porter: undefined }, null)).cube.status).toBeNull();
    fetchSpy.mockRestore();
  });

  it('never sends the admin\'s credentials off CUBE\'s origin, whatever next page CUBE names', async () => {
    const credentialed: string[] = [];
    const nextNaming = (next: string): HttpGet => async (url, auth) => {
      if (auth !== null) credentialed.push(new URL(url).origin);
      if (url === 'https://porter.example.org/healthz') return { status: 200, body: { ok: true, sessions: 0, version: '0.9.11' } };
      if (url === 'https://cube.example.org/api/v1/groups/?limit=100') return { status: 200, body: { next, results: [{ id: 7, name: 'all_users' }] } };
      if (url.startsWith('https://cube.example.org/')) return { status: 200, body: { next: null, results: [] } };
      return { status: 200, body: { next: null, results: [] } };
    };
    // A path that reads as another authority, a link relative to the scheme, and an absolute link elsewhere.
    for (const next of ['http://cube.example.org//evil.example/steal', '//evil.example/steal', 'https://evil.example/api/v1/groups/?offset=100', 'https://chris:pw@evil.example/x']) {
      credentialed.length = 0;
      await chrisLive_read(CHRIS, SECRETS, nextNaming(next));
      expect(credentialed.filter((origin: string): boolean => origin !== 'https://cube.example.org' && origin !== 'https://porter.example.org')).toEqual([]);
    }
    expect(pageNext_resolve('https://cube.example.org/api/v1/', 'https://evil.example/api/v1/groups/?offset=100')).toBe('https://cube.example.org/api/v1/groups/?offset=100');
    expect(pageNext_resolve('https://cube.example.org/api/v1/', 'http://cube.example.org//evil.example/steal')).toBe('https://cube.example.org//evil.example/steal');
    expect(pageNext_resolve('https://chris:pw@cube.example.org/api/v1/', '/api/v1/x')).toBeNull();
  });

  it('reads a group\'s second page when CUBE names it by its query alone, on the page it came on', async () => {
    const asked: string[] = [];
    const get: HttpGet = async (url, auth) => {
      asked.push(url);
      if (url === 'https://porter.example.org/healthz') return { status: 200, body: { ok: true, sessions: 0, version: '0.9.11' } };
      if (auth === null) return { status: 401, body: null };
      if (url === 'https://cube.example.org/api/v1/groups/?limit=100') return { status: 200, body: { next: null, results: [{ id: 7, name: 'all_users' }] } };
      if (url === 'https://cube.example.org/api/v1/groups/7/users/?limit=100') return { status: 200, body: { next: '?limit=100&offset=100', results: [{ user_id: 3, user_username: 'rudolph', user_email: 'r@example.org' }] } };
      if (url === 'https://cube.example.org/api/v1/groups/7/users/?limit=100&offset=100') return { status: 200, body: { next: null, results: [{ user_id: 4, user_username: 'jennings', user_email: 'j@example.org' }] } };
      return url.startsWith('https://cube.example.org/') ? { status: 200, body: {} } : { status: 404, body: null };
    };
    const live = await chrisLive_read(CHRIS, SECRETS, get);
    expect(live.accounts?.map((one) => one.username)).toEqual(['jennings', 'rudolph']);
    expect(asked).not.toContain('https://cube.example.org/api/v1/?limit=100&offset=100');
    expect(pageNext_resolve('https://cube.example.org/api/v1/', '?offset=100', 'https://cube.example.org/api/v1/groups/7/users/?limit=100')).toBe('https://cube.example.org/api/v1/groups/7/users/?offset=100');
  });

  it('ends a list at an empty next link, and refuses a page CUBE names twice, never looping', async () => {
    const nextNaming = (next: string): { get: HttpGet; asked: string[] } => {
      const asked: string[] = [];
      const get: HttpGet = async (url, auth) => {
        asked.push(url);
        if (url === 'https://porter.example.org/healthz') return { status: 200, body: { ok: true, sessions: 0, version: '0.9.11' } };
        if (auth === null) return { status: 401, body: null };
        if (url === 'https://cube.example.org/api/v1/groups/?limit=100') return { status: 200, body: { next: null, results: [{ id: 7, name: 'all_users' }] } };
        if (url === 'https://cube.example.org/api/v1/groups/7/users/?limit=100') return { status: 200, body: { next, results: [{ user_id: 3, user_username: 'rudolph', user_email: 'r@example.org' }] } };
        if (url === 'https://cube.example.org/api/v1/groups/7/users/?offset=100') return { status: 200, body: { next: '?limit=100', results: [] } };
        return url.startsWith('https://cube.example.org/') ? { status: 200, body: {} } : { status: 404, body: null };
      };
      return { get, asked };
    };
    const empty = nextNaming('');
    expect((await chrisLive_read(CHRIS, SECRETS, empty.get)).accounts?.map((one) => one.username)).toEqual(['rudolph']);
    expect(empty.asked.filter((url: string): boolean => url.includes('/groups/7/users/'))).toHaveLength(1);
    for (const next of ['?limit=100', '?offset=100']) {
      const looping = nextNaming(next);
      expect(await chrisLive_read(CHRIS, SECRETS, looping.get)).toMatchObject({ accounts: null, accountsWhy: expect.stringContaining('next-page link loops back to') });
      expect(looping.asked.filter((url: string): boolean => url.includes('/groups/7/users/')).length).toBeLessThanOrEqual(2);
    }
  });
});

describe('what a deploy would do', () => {
  const ask = { profile: 'minimal', compute: 'NERC', host: 'cube.example.org', porter: 'porter.example.org', berths: false };

  it('a replay as deployed with no porter restarts nothing and does not ask; with a porter it rebuilds porter and asks; a first deploy puts it up and asks', () => {
    const bare = { ...CHRIS };
    delete bare.porter; delete bare.porterVersion;
    expect(chrisPlan_derive(bare, { ...ask, porter: null }, null)).toEqual({ changes: [], restarts: [], sessions: null, asks: false, first: false });
    // Every deploy with a porter builds it again from the latest release: porter restarts, and the deploy asks.
    expect(chrisPlan_derive(CHRIS, ask, null)).toEqual({ changes: [], restarts: ['porter (rebuilt from the latest release, replacing 0.12.0): its open sessions end'], sessions: null, asks: true, first: false });
    // A first deploy builds on the machine: it asks, with what it puts up.
    expect(chrisPlan_derive(undefined, ask, null)).toMatchObject({ restarts: [], asks: true, first: true });
  });

  it('a porter is rebuilt and says the version that runs and the sessions it ends; a new host restarts CUBE; an old record says it may restart both', () => {
    const older = { ...CHRIS, porterVersion: '0.9.10' };
    const plan = chrisPlan_derive(older, ask, 3);
    expect(plan.restarts).toEqual(['porter (rebuilt from the latest release, replacing 0.9.10): its open sessions end']);
    expect(plan.asks).toBe(true);
    expect(chrisPlan_words('store', plan)).toBe('chris deploy store: as deployed; restarts porter (rebuilt from the latest release, replacing 0.9.10): its open sessions end; 3 porter sessions open now end');
    // A record that kept the CUBE image and no porter version says the rebuild without one.
    const unversioned = { ...CHRIS };
    delete unversioned.porterVersion;
    expect(chrisPlan_derive(unversioned, ask, null).restarts).toEqual(['porter (rebuilt from the latest release): its open sessions end']);
    expect(chrisPlan_derive(CHRIS, { ...ask, host: 'cube2.example.org' }, null)).toMatchObject({ changes: ['host cube.example.org → cube2.example.org'], restarts: ['CUBE and its workers (their environment changes)', 'porter (rebuilt from the latest release, replacing 0.12.0): its open sessions end'], asks: true });
    const unknown = { ...CHRIS, image: undefined, porterVersion: undefined };
    delete unknown.image; delete unknown.porterVersion;
    expect(chrisPlan_derive(unknown, ask, 1).restarts).toEqual(['CUBE and porter: their files are rewritten and Docker restarts whatever changed (no versions were recorded to compare)']);
    expect(chrisPlan_words('store', chrisPlan_derive(unknown, ask, 0))).toBe('chris deploy store: as deployed; restarts CUBE and porter: their files are rewritten and Docker restarts whatever changed (no versions were recorded to compare); no porter session is open now');
    // A compute changed alone is a registration: it changes the record and restarts nothing, and still asks with the change.
    expect(chrisPlan_derive(CHRIS, { ...ask, compute: 'store' }, null)).toEqual({ changes: ['compute NERC → store'], restarts: ['porter (rebuilt from the latest release, replacing 0.12.0): its open sessions end'], sessions: null, asks: true, first: false });
    // Host added or removed, unknown image without porter, CUBE image upgrade, and porter added for the first time:
    expect(chrisPlan_derive({ ...CHRIS, host: null, porter: undefined }, { ...ask, porter: null }, null).changes).toEqual(['host none → cube.example.org']);
    expect(chrisPlan_derive(CHRIS, { ...ask, host: null, porter: null }, null).changes).toEqual(['host cube.example.org → none', 'porter porter.example.org → none']);
    expect(chrisPlan_derive({ ...CHRIS, image: undefined, porter: undefined }, { ...ask, porter: null }, null).restarts).toEqual(['CUBE: their files are rewritten and Docker restarts whatever changed (no versions were recorded to compare)']);
    expect(chrisPlan_derive({ ...CHRIS, image: 'fnndsc/chris:old', porter: undefined }, { ...ask, porter: null }, null).restarts).toEqual([`CUBE and its workers (fnndsc/chris:old → ${CHRIS_IMAGES.cube})`]);
    expect(chrisPlan_derive({ ...CHRIS, porter: undefined }, ask, null).restarts).toEqual(['CUBE and its workers (their environment changes)', 'porter is put up']);
  });

  it('berths: a first deploy says it puts a berth up for each person; off → on is a change and a porter restart, as deployed asks nothing', () => {
    const berthed = { ...ask, berths: true };
    expect(chrisPlan_derive(undefined, berthed, null).changes).toContain('a berth for each person behind porter, 1 vCPU · 2 GiB each (starts the berth launcher and pulls the berth image)');
    expect(chrisPlan_derive(undefined, { ...berthed, berthLimits: { cpus: 1.5, memoryGib: 4 } }, null).changes).toContain('a berth for each person behind porter, 1.5 vCPU · 4 GiB each (starts the berth launcher and pulls the berth image)');
    expect(chrisPlan_derive(undefined, ask, null).changes.some((one: string): boolean => one.includes('berth'))).toBe(false);
    const on = chrisPlan_derive(CHRIS, berthed, 2);
    expect(on).toMatchObject({ changes: ['berths off → on'], restarts: ['porter (rebuilt from the latest release, replacing 0.12.0, berths on): its open sessions end'], asks: true, first: false });
    const had = { ...CHRIS, berths: 'launcher' as const, berthImage: 'ghcr.io/fnndsc/berth:latest' };
    expect(chrisPlan_derive(had, berthed, null)).toEqual({ changes: [], restarts: ['porter (rebuilt from the latest release, replacing 0.12.0): its open sessions end'], sessions: null, asks: true, first: false });
    // Limits: a record without them ran the defaults; a change on a replay with berths on is a change and a launcher restart, not a porter restart.
    expect(chrisPlan_derive(had, { ...berthed, berthLimits: { cpus: 1, memoryGib: 2 } }, null).changes).toEqual([]);
    const limited = { ...had, berthLimits: { cpus: 1, memoryGib: 2 } };
    expect(chrisPlan_derive(limited, { ...berthed, berthLimits: { cpus: 2, memoryGib: 4 } }, 3)).toEqual({ changes: ['berth limits 1 vCPU · 2 GiB → 2 vCPU · 4 GiB'], restarts: ['porter (rebuilt from the latest release, replacing 0.12.0): its open sessions end', 'the berth launcher: running berths keep their old limits and sessions until they next start, which needs a new login'], sessions: 3, asks: true, first: false });
    expect(chrisPlan_derive({ ...had, berthLimits: { cpus: 0.5, memoryGib: 1.5 } }, berthed, null).changes).toEqual(['berth limits 0.5 vCPU · 1.5 GiB → 1 vCPU · 2 GiB']);
    // Berths turning on or off carry no limits change.
    expect(chrisPlan_derive(CHRIS, { ...berthed, berthLimits: { cpus: 2, memoryGib: 4 } }, null).changes).toEqual(['berths off → on']);
    expect(chrisPlan_derive(had, ask, null)).toMatchObject({ changes: ['berths on → off'], restarts: ['porter (rebuilt from the latest release, replacing 0.12.0, berths off): its open sessions end, and running berths stop (their homes are kept)'], asks: true });
  });
});
