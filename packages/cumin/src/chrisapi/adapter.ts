/**
 * @file ChRIS API adapter — the single seam between cumin and `@fnndsc/chrisapi`.
 *
 * This module is the only place in cumin that imports `@fnndsc/chrisapi` and
 * the only place allowed to cast against its objects. The chrisapi typings
 * lag the real API surface (missing methods, untyped `data` payloads), so
 * every other module works through the small set of generics exported here:
 * lifecycle (`authToken_get`, `client_create`), payload extractors
 * (`listData_get`, `itemData_get`, `items_get`, `collectionItems_get`),
 * dynamic dispatch for methods absent from the typings (`resource_call`),
 * client-shape helpers (`client_authGet`, `client_adminUrlEnsure`), and the
 * multipart posts chrisapi cannot stream (`client_adminPluginUpload`,
 * `client_userFileUpload`).
 *
 * Domain modules pass their own target type `T`; the adapter performs the
 * cast. This keeps the unsafe surface auditable in one file and gives tests
 * a single boundary to stub.
 *
 * @module
 */

import {
  cube_send,
  cube_sendOk,
  cubeAddress_hold,
  cubeBody_bytes,
  cubeBody_readable,
  cubeBody_release,
  cubeBody_text,
  CubeStatusError,
  HEADER_WAIT_MS,
  type CubeAnswer,
} from './cubeRequest.js';
import { pace_isPageMethod, pace_note } from './pace.js';
import { rows_check, shape_object, ShapeError, type Shape } from './shape.js';
import Client, { ListResource, PACSRetrieve } from '@fnndsc/chrisapi';

/**
 * The chrisapi Client class, re-exported as a value.
 *
 * Kept as a value (not `export type`) because downstream packages call
 * static methods such as `Client.getAuthToken` through cumin's public API.
 */
export { Client };

export type {
  ListResource,
  Resource,
  ItemResource,
  User,
  Group,
  GroupUser,
  GroupUserList,
  UserGroupList,
  GroupList,
  ComputeResourceList,
  PluginInstance,
  PluginList,
  Feed,
  CommentList,
  Note,
  Comment,
  FileBrowserFolder,
  UserFile,
  PACSFile,
  PipelineSourceFile,
  PipelineSourceFileList,
  Tag,
  TagList,
  Tagging,
  FeedTagList,
  FeedTaggingList,
  TagFeedList,
} from '@fnndsc/chrisapi';

/**
 * Authentication slice of a connected chrisapi Client.
 *
 * The chrisapi typings omit the `auth` property although it exists at
 * runtime on every connected client.
 *
 * @property cubeUrl - Base URL of the CUBE instance, when present.
 * @property token - The bearer token for the current session.
 */
export interface ClientAuth {
  cubeUrl?: string;
  token: string;
  [key: string]: unknown;
}

/**
 * Requests an authentication token from a CUBE auth endpoint.
 *
 * @param authUrl - Full URL of the CUBE `auth-token/` endpoint.
 * @param user - Username to authenticate as.
 * @param password - Password for the user.
 * @param root - The API root the endpoint belongs to, parsed; the endpoint
 *   itself when not given. The password goes only to its origin.
 * @returns The bearer token string.
 * @throws {CubeStatusError} When CUBE refuses the login (its status on the
 *   error; nothing CUBE answered is repeated).
 * @throws {Error} When CUBE answers with a redirect (the password is never
 *   sent on: a 307 or 308 would resend it), gives no token, or the network
 *   fails (fetch's error, carrying its cause).
 *
 * @example
 * ```ts
 * const token: string = await authToken_get('https://cube/api/v1/auth-token/', 'ada', 'pw');
 * ```
 */
export async function authToken_get(
  authUrl: string,
  user: string,
  password: string,
  root: URL = new URL(authUrl),
): Promise<string> {
  const answer: CubeAnswer = await cube_send({
    root,
    address: authUrl,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: user, password }),
    accept: 'application/json',
    what: 'the login',
  });
  if (!answer.response.ok) {
    // Nothing CUBE answered is repeated: a login's answer may echo what was sent.
    await cubeBody_release(answer.response);
    throw new CubeStatusError(`CUBE refused the login (HTTP ${String(answer.response.status)})`, answer.response.status);
  }
  const text: string = await cubeBody_text(answer, 'the login');
  let token: unknown = null;
  try {
    token = Reflect.get(JSON.parse(text) as object, 'token');
  } catch {
    token = null;
  }
  if (typeof token !== 'string' || token === '') throw new Error('CUBE answered the login without a token');
  return token;
}

/**
 * Creates a chrisapi Client bound to a CUBE URL and bearer token.
 *
 * @param url - Base URL of the CUBE API (e.g. `https://cube/api/v1/`).
 * @param token - Bearer token obtained from `authToken_get`.
 * @returns A connected Client instance.
 */
export function client_create(url: string, token: string): Client {
  return rootLinks_share(new Client(url, { token }));
}

/**
 * How long a client waits for a page of the feed list. The API root is the
 * feed list, and CUBE counts every visible feed's jobs before it answers a
 * page: for an identity that sees thousands of feeds that can take longer
 * than chrisapi's 30 s default (#1280, FNNDSC/ChRIS_ultron_backEnd#746).
 */
export const FEED_LIST_TIMEOUT_MS: number = 120_000;

/**
 * How long the /proc index waits for one page of a feed's plugin
 * instances. CUBE sorts and counts every page; on a loaded CUBE a page has
 * run past chrisapi's 30 s default, and a page that times out is only
 * asked again.
 */
export const INSTANCE_PAGE_TIMEOUT_MS: number = 120_000;

/** How long a token check waits: it reads one small page. */
export const TOKEN_CHECK_TIMEOUT_MS: number = 30_000;

/** How a client whose root read is shared is marked, so it is wrapped once. */
const ROOT_SHARED: unique symbol = Symbol('rootLinks_shared');

/** The one method the share wraps, and the mark it leaves. */
interface RootLinksClient {
  setUrls?: (timeout?: number) => Promise<unknown>;
  [ROOT_SHARED]?: boolean;
}

/**
 * Makes a client read its API root once, for every caller, at the feed
 * list's timeout. chrisapi reads the root to learn its links the first
 * time any call lacks one, at its 30 s default, and calls that arrive
 * together each start their own read. A read that fails is not kept: the
 * next caller asks again. Idempotent.
 *
 * @param client - A chrisapi Client.
 * @returns The same client, its `setUrls` shared.
 */
export function rootLinks_share(client: Client): Client {
  const wrapped: RootLinksClient = client as RootLinksClient;
  if (wrapped[ROOT_SHARED] === true || typeof wrapped.setUrls !== 'function') return client;
  wrapped[ROOT_SHARED] = true;
  const read: (timeout?: number) => Promise<unknown> = wrapped.setUrls.bind(client);
  let pending: Promise<unknown> | null = null;
  wrapped.setUrls = (): Promise<unknown> => {
    if (pending === null) {
      pending = read(FEED_LIST_TIMEOUT_MS).catch((error: unknown): never => {
        pending = null;
        throw error;
      });
    }
    return pending;
  };
  return client;
}

/**
 * Proves a token against CUBE without reading its root. chrisapi's own
 * check (`getUser`) reads the root first to learn the user's link, and the
 * root is the feed list (#1280); `users/` answers at once, and CUBE refuses
 * a token it does not know there with a 401.
 *
 * @param url - Base URL of the CUBE API, ending in `/`.
 * @param token - The token to prove.
 * @param timeout - How long to wait for the answer.
 * The check goes only to the API root's origin and follows no redirect.
 *
 * @throws {Error} Carrying `response` (with CUBE's status) when CUBE
 *   refused or redirected; "No server response!" when nothing came back in
 *   time; fetch's own error, its cause the network's code, when the
 *   connection failed.
 */
export async function token_verify(url: string, token: string, timeout: number = TOKEN_CHECK_TIMEOUT_MS): Promise<void> {
  const what: string = 'the token check';
  // Asked through the one guarded request, not chrisapi's, whose redirects keep the token on a subdomain.
  const deadline: AbortSignal = AbortSignal.timeout(timeout);
  let answer: CubeAnswer;
  try {
    answer = await cube_send({ root: apiRoot_parse(url), address: 'users/', token, headerWaitMs: 0, signal: deadline, what });
  } catch (error: unknown) {
    // Nothing came back: the words chrisapi's check said, which callers read as no answer, not a refusal.
    if (deadline.aborted) throw Object.assign(new Error('No server response!'), { cause: error });
    // A network failure (fetch's TypeError) keeps its cause, the code a login's diagnosis reads.
    // By name, not instanceof: fetch's TypeError may come from another realm.
    if (error instanceof Error && error.name === 'TypeError') throw error;
    // A redirect is an answer, and not a yes: its status is kept, as a refusal's is.
    const redirect: unknown = error instanceof Error ? Reflect.get(error, 'redirect') : undefined;
    throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), { response: typeof redirect === 'number' ? { status: redirect } : {} });
  }
  await cubeBody_release(answer.response);
  const status: number = answer.response.status;
  if (status < 200 || status >= 300) throw Object.assign(new Error(`CUBE refused ${what} (HTTP ${String(status)})`), { response: { status } });
}

/**
 * Reads the runtime `auth` slice of a connected client.
 *
 * @param client - A connected chrisapi Client.
 * @returns The client's auth object (token and, when present, cubeUrl).
 */
export function client_authGet(client: Client): ClientAuth {
  return (client as unknown as { auth: ClientAuth }).auth;
}

/** The slice of a chrisapi client that holds its administrative address once learnt. */
interface AdminUrlHolder {
  /** The administrative address, once learnt. */
  adminUrl?: string;
}

/** One link of CUBE's API root. */
interface RootLink {
  /** What the link is (`admin`, ...). */
  readonly rel?: unknown;
  /** Where it points. */
  readonly href?: unknown;
}

/** CUBE's API root, as much of it as is read: its links. */
interface RootDocument {
  /** The Collection+JSON collection. */
  readonly collection?: {
    /** The root's links. */
    readonly links?: readonly RootLink[];
  };
}

/** Where a client's credentialed requests go: its API root, and its token. */
interface ClientPlace {
  /** The API root the client was made with. */
  readonly root: URL;
  /** The client's token. */
  readonly token: string;
}

/**
 * Resolves the admin URL of a client: the one it holds, or the `admin` link
 * its API root advertises, read through the one guarded request (held to
 * the root's origin, following no redirect) rather than chrisapi's root
 * read, which follows redirects with the token. The link, held or learnt, is
 * held to the root's origin here as well as when a request is sent there, so
 * a blank or foreign link never passes this preflight.
 *
 * Non-admin users have no admin link; for them this resolves to null.
 *
 * @param client - A connected chrisapi Client.
 * @returns The admin URL string, or null when the user has no admin access.
 *
 * @example
 * ```ts
 * const adminUrl: string | null = await client_adminUrlEnsure(client); // 'https://cube/chris-admin/api/v1/' for an admin
 * ```
 */
export async function client_adminUrlEnsure(client: Client): Promise<string | null> {
  const root: URL | null = apiRoot_read(client);
  if (root === null) return null;
  const link: string | null = await adminLink_learn(client, root);
  return link === null ? null : adminLink_hold(link, root);
}

/**
 * The admin link of a client as CUBE gave it, not yet held: the one it
 * holds, or the one its API root advertises, read through the guarded
 * request. Only a link that passes {@link adminLink_hold} is kept.
 *
 * @param client - A connected chrisapi Client.
 * @param root - The client's API root.
 * @returns The link; null when the root names none or cannot be read.
 */
async function adminLink_learn(client: Client, root: URL): Promise<string | null> {
  const slice: AdminUrlHolder = client as unknown as AdminUrlHolder;
  // chrisapi starts a client with `adminUrl: ''`: not yet learnt, so the root is read; any other held value is CUBE's word.
  if (typeof slice.adminUrl === 'string' && slice.adminUrl !== '') return slice.adminUrl;
  try {
    const answer: CubeAnswer = await cube_sendOk({
      root,
      address: '?limit=1',
      token: client_authGet(client).token,
      headerWaitMs: FEED_LIST_TIMEOUT_MS,
      what: 'the API root',
    });
    const document = JSON.parse(await cubeBody_text(answer, 'the API root')) as RootDocument;
    const href: unknown = document.collection?.links?.find((link: RootLink): boolean => link.rel === 'admin')?.href;
    if (typeof href !== 'string') return null;
    if (adminLink_hold(href, root) !== null) slice.adminUrl = href;
    return href;
  } catch {
    // Deliberate absorption: a root that cannot be read and "no admin link"
    // have the same meaning for this probe (no admin access), and callers
    // surface the null with their own authorization message.
    return null;
  }
}

/**
 * An admin link, when a credential may go there: nonblank, on the root's
 * origin, naming no user.
 *
 * @param href - The admin link, held or advertised.
 * @param root - The client's API root.
 * @returns The link; null when it is blank or elsewhere.
 */
function adminLink_hold(href: string, root: URL): string | null {
  try {
    cubeAddress_hold(href, root, 'the administrative request');
    return href;
  } catch {
    return null;
  }
}

/**
 * The API root a client was made with, as a URL: http or https, with no
 * query or fragment.
 *
 * @param client - The client.
 * @returns The root, ending in a slash; null when the client holds none usable.
 *
 * @example
 * ```ts
 * apiRoot_read(client)?.origin; // 'https://cube'
 * ```
 */
export function apiRoot_read(client: Client): URL | null {
  const raw: unknown = Reflect.get(client, 'url');
  if (typeof raw !== 'string') return null;
  try {
    return apiRoot_parse(raw);
  } catch {
    return null;
  }
}

/**
 * A CUBE API root as given (`https://cube/api/v1`, with or without its
 * trailing slash), as a URL: http or https, ending in a slash, with no
 * query or fragment, so that an address resolved against it stays below it
 * and on its host.
 *
 * @param raw - The API root as given.
 * @returns The root.
 * @throws {Error} When it is not an http or https address; the address itself is never named.
 *
 * @example
 * ```ts
 * new URL('auth-token/', apiRoot_parse('https://cube/api/v1')).href; // 'https://cube/api/v1/auth-token/'
 * apiRoot_parse('https://cube/api/v1?x=1#f').href;                     // 'https://cube/api/v1/'
 * ```
 */
export function apiRoot_parse(raw: string): URL {
  let root: URL | null = null;
  try {
    root = raw.trim() === '' ? null : new URL(raw);
  } catch {
    root = null;
  }
  if (root === null || (root.protocol !== 'https:' && root.protocol !== 'http:')) throw new Error('the CUBE address given is not an http or https address');
  // The query and fragment go first, so the slash closes the path and not them (`…/v1?x` is `…/v1/`, not `…/v1?x/`).
  root.search = '';
  root.hash = '';
  if (!root.pathname.endsWith('/')) root.pathname = `${root.pathname}/`;
  return root;
}

/**
 * The address of one administrative request: the administrative endpoint
 * CUBE's root advertised, with the path below it, held to the origin of the
 * API root the client was made with. The admin link is not trusted for more:
 * CUBE's root names it, and the administrator's token goes with every
 * request there.
 *
 * @param client - Connected CUBE client whose token authorizes the request.
 * @param path - Relative path below the endpoint; empty for the endpoint itself.
 * @returns The address.
 * @throws {Error} When the client has no administrative endpoint, no usable
 *   API root, or the address is outside the API root's origin.
 */
async function adminAddress_build(client: Client, path: string): Promise<URL> {
  const root: URL | null = apiRoot_read(client);
  if (root === null) throw new Error("the client holds no API root of CUBE's own to hold the administrative address to; nothing was sent");
  // Unheld here, so a blank or foreign link is refused below in words that say so.
  const advertised: string | null = await adminLink_learn(client, root);
  if (advertised === null) throw new Error('Administrator privileges are required.');
  try {
    // The link as advertised (or as held from an earlier read) is held first, then the path below it.
    const base: URL = cubeAddress_hold(advertised, root, 'the administrative request');
    if (path === '') return base;
    const below: URL = new URL(base.href);
    if (!below.pathname.endsWith('/')) below.pathname = `${below.pathname}/`;
    return cubeAddress_hold(path, below, 'the administrative request');
  } catch {
    // The foreign address is never named: it may carry a user, a query or a fragment.
    throw new Error(`CUBE advertised an administrative address outside its own origin (${root.origin}); the administrator's token goes only there, so nothing was sent`);
  }
}

/** What one administrative request was answered with: where it went, and CUBE's answer. */
interface AdminAnswer {
  /** The address asked. */
  readonly url: string;
  /** The HTTP status. */
  readonly status: number;
  /** Whether the status is a success. */
  readonly ok: boolean;
  /** The body, as text. */
  readonly text: string;
}

/** What one administrative request sends, beside the token and `Accept`. */
interface AdminInit {
  /** The HTTP method. */
  readonly method: 'GET' | 'POST';
  /** The body, for a POST. */
  readonly body?: BodyInit;
  /** Headers beside the token and `Accept`. */
  readonly headers?: Record<string, string>;
}

/** One field of a Collection+JSON template. */
interface AdminTemplateField {
  /** The field's name. */
  readonly name: string;
  /** Its value. */
  readonly value: string;
}

/**
 * One administrative request, with the client's token, at an address held
 * to CUBE's own origin, following no redirect, through the one guarded
 * request (CUBE's answer must begin within its bounded wait).
 *
 * Sent directly rather than through chrisapi's Request: that follows
 * redirects, and on a refusal whose body is not Collection+JSON (Django
 * REST's field errors are plain JSON) chrisapi replaces CUBE's reason with
 * "Bad server response!".
 *
 * @param client - Connected CUBE client whose token authorizes the request.
 * @param path - Relative path below the administrative endpoint; empty for the endpoint itself.
 * @param init - The method, the body and any headers beside the token and `Accept`.
 * @returns The answer's status and body text, the answer not a redirect.
 * @throws {Error} When the address is refused, or CUBE answers with a redirect.
 */
async function admin_send(client: Client, path: string, init: AdminInit): Promise<AdminAnswer> {
  const address: URL = await adminAddress_build(client, path);
  const what: string = 'the administrative request';
  const answer: CubeAnswer = await cube_send({ ...clientPlace_read(client, what), address, method: init.method, body: init.body, headers: init.headers, what });
  const { response } = answer;
  return { url: address.href, status: response.status, ok: response.ok, text: await cubeBody_text(answer, what) };
}

/**
 * Executes a collection+json request against an administrative CUBE child URL.
 *
 * @param client - Connected CUBE client whose token authorizes the request.
 * @param path - Relative path below CUBE's advertised administrative endpoint.
 * @param method - Supported HTTP method.
 * @param data - Optional Collection+JSON template fields for a POST request.
 * @returns The decoded HTTP response document.
 * @throws {Error} When the client has no administrative endpoint, the endpoint
 *   is outside the API root's origin, CUBE answers with a redirect, or refuses.
 *
 * @example
 * ```ts
 * const created: unknown = await client_adminRequest(client, 'users/', 'post', { username: 'ada', email: 'ada@x', password: 'pw' });
 * ```
 */
export async function client_adminRequest(
  client: Client,
  path: string,
  method: 'get' | 'post',
  data?: Record<string, string>,
): Promise<unknown> {
  const fields: AdminTemplateField[] = Object.entries(data ?? {}).map(([name, value]: [string, string]): AdminTemplateField => ({ name, value }));
  const template: string = JSON.stringify({ template: { data: fields } });
  const answer: AdminAnswer = method === 'get'
    ? await admin_send(client, path, { method: 'GET' })
    : await admin_send(client, path, { method: 'POST', headers: { 'Content-Type': 'application/vnd.collection+json' }, body: template });
  if (!answer.ok) throw new Error(`CUBE refused ${method.toUpperCase()} ${answer.url} (HTTP ${answer.status}): ${refusalReason_extract(answer.text)}`);
  try {
    return JSON.parse(answer.text) as unknown;
  } catch {
    throw new Error(`CUBE answered HTTP ${answer.status} with a body that is not JSON`);
  }
}

/**
 * What an administrative plugin upload registers: a descriptor's JSON text,
 * or the URL of a plugin in another CUBE, which CUBE fetches itself.
 */
export type PluginAdminSource =
  | { readonly descriptor: string }
  | { readonly storeUrl: string };

/**
 * Registers one plugin through CUBE's administrative upload, at the
 * advertised endpoint held to the API root's origin, following no redirect.
 *
 * Posted as multipart directly rather than through chrisapi: on a refusal
 * whose body is not Collection+JSON (Django REST's field errors are plain
 * JSON), chrisapi replaces CUBE's reason with "Bad server response!", and
 * a sync that names why each plugin failed needs that reason.
 *
 * @param client - Connected CUBE client whose token authorizes the upload.
 * @param computeNames - Compute resources to register the plugin on.
 * @param source - The descriptor text (field `fname`) or a store URL (field `plugin_store_url`).
 * @returns The registered plugin's fields, decoded from the Collection+JSON item.
 * @throws {Error} When the client has no administrative endpoint, the endpoint
 *   is outside the API root's origin, CUBE answers with a redirect, or CUBE
 *   refuses (its reason in the message).
 *
 * @example
 * ```ts
 * const plugin: Record<string, unknown> = await client_adminPluginUpload(client, ['host'], { descriptor: json });
 * ```
 */
export async function client_adminPluginUpload(
  client: Client,
  computeNames: string[],
  source: PluginAdminSource,
): Promise<Record<string, unknown>> {
  const form: FormData = new FormData();
  form.append('compute_names', computeNames.join(','));
  if ('descriptor' in source) {
    form.append('fname', new Blob([source.descriptor], { type: 'application/json' }), 'descriptor.json');
  } else {
    form.append('plugin_store_url', source.storeUrl);
  }
  const answer: AdminAnswer = await admin_send(client, '', { method: 'POST', body: form });
  if (!answer.ok) throw new Error(`CUBE refused the plugin (HTTP ${answer.status}): ${refusalReason_extract(answer.text)}`);
  return collectionItemFields_decode(answer.text);
}

/**
 * One file to post to CUBE's user files, where, and under what.
 *
 * @example
 * ```ts
 * const upload: UserFileUpload = { url: 'https://cube/api/v1/userfiles/', uploadPath: 'home/ada/x.txt', file, signal };
 * ```
 */
export interface UserFileUpload {
  /** CUBE's own address for a new user file, built from the client's API root (cumin's `userFilesUrl_build`); null when none could be built. */
  readonly url: string | null;
  /** The file's full CUBE path, without a leading slash. */
  readonly uploadPath: string;
  /** The bytes, under the name they are sent as. */
  readonly file: File;
  /** Abandons the request (and its socket) when aborted; the abort's reason is what the upload rejects with. */
  readonly signal: AbortSignal;
  /** Asked immediately before the post, when given; false posts nothing. */
  readonly stillCurrent?: () => Promise<boolean>;
}

/**
 * What a failed fetch's cause says when no connection was made: nothing of
 * the request left. Only codes that arise before a connection exists; a lost
 * route (`ENETUNREACH`, `EHOSTUNREACH`) can also end a socket whose request
 * already arrived, so it counts as sent.
 */
const UNCONNECTED_CODES: ReadonlySet<string> = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT']);

/**
 * Whether a fetch failed before its request left: the connection was never
 * made (refused, no such host, no route, no connection in time). Its cause
 * says so by its code, or, for several addresses tried, every one's code.
 *
 * @param error - What fetch rejected with.
 * @returns True only when no connection was made; false for anything else, which may have sent the request.
 */
function fetchUnsent_is(error: unknown): boolean {
  const cause: unknown = error !== null && typeof error === 'object' ? Reflect.get(error, 'cause') : undefined;
  if (cause === null || typeof cause !== 'object') return false;
  const code: unknown = Reflect.get(cause, 'code');
  if (typeof code === 'string') return UNCONNECTED_CODES.has(code);
  const tried: unknown = Reflect.get(cause, 'errors');
  return Array.isArray(tried) && tried.length > 0 && tried.every((one: unknown): boolean => {
    const each: unknown = one !== null && typeof one === 'object' ? Reflect.get(one, 'code') : undefined;
    return typeof each === 'string' && UNCONNECTED_CODES.has(each);
  });
}

/**
 * Posts one file to CUBE's user files, the multipart form chrisapi's
 * `uploadFile` sends, over fetch, at the address given and no other: no
 * redirect is followed.
 *
 * fetch reads a form's file only as the connection takes its bytes, so a
 * file whose reads are watched (cumin's `upload_watchStalls`) shows the
 * upload's real progress; chrisapi's own client reads the whole file before
 * it is sent, and holds a fixed 30 s deadline over the whole request.
 *
 * @param client - Connected CUBE client whose token authorizes the upload.
 * @param upload - The address, the path, the bytes, the signal, and the question asked before the post.
 * @param sent - Told once the post has left, when given: CUBE answered, or
 *   the request failed after it went out (anything but a failure to connect).
 * @returns The new file's fields (`id`, `fname`, …), decoded from the Collection+JSON item.
 * @throws {Error} When no address was built, the connection changed, CUBE
 *   answers with a redirect or refuses (its reason in the message), or the signal's reason.
 */
export async function client_userFileUpload(client: Client, upload: UserFileUpload, sent?: () => void): Promise<Record<string, unknown>> {
  if (upload.url === null) throw new Error("no address of CUBE's own can be built for the upload; nothing was asked");
  const what: string = 'the upload';
  const place: ClientPlace = clientPlace_read(client, what);
  // Held before anything is asked, so a refused address is never told as sent.
  const address: URL = cubeAddress_hold(upload.url, place.root, what);
  const form: FormData = new FormData();
  form.append('upload_path', upload.uploadPath);
  form.append('fname', upload.file);
  if (upload.stillCurrent !== undefined && !await upload.stillCurrent()) {
    throw new Error('the connection to CUBE changed after the place was proved; nothing was asked');
  }
  let answer: CubeAnswer;
  try {
    // No wait on the answer: CUBE answers once the whole file arrived, and its reads are watched for stalls.
    answer = await cube_send({ ...place, address, method: 'POST', body: form, headerWaitMs: 0, signal: upload.signal, what });
  } catch (error: unknown) {
    if (!fetchUnsent_is(error)) sent?.();
    throw error;
  }
  sent?.();
  const { response } = answer;
  const text: string = await cubeBody_text(answer, what);
  if (!response.ok) throw new Error(`CUBE refused the upload (HTTP ${response.status}): ${refusalReason_extract(text)}`);
  return collectionItemFields_decode(text);
}

/**
 * Decodes the first item of a Collection+JSON document into its fields.
 *
 * @param text - The response body.
 * @returns The item's `name`/`value` pairs as a record; empty when the body holds no item.
 */
export function collectionItemFields_decode(text: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  const items: unknown = (parsed as { collection?: { items?: unknown } } | null)?.collection?.items;
  const first: unknown = Array.isArray(items) ? items[0] : undefined;
  const data: unknown = (first as { data?: unknown } | undefined)?.data;
  const fields: Record<string, unknown> = {};
  if (Array.isArray(data)) {
    for (const datum of data) {
      const pair: { name?: unknown; value?: unknown } = datum as { name?: unknown; value?: unknown };
      if (typeof pair.name === 'string') fields[pair.name] = pair.value;
    }
  }
  return fields;
}

/**
 * CUBE's own words for a refusal, from whatever body it sent: a
 * Collection+JSON error, Django REST field errors (\`{"username": ["…"]}\`)
 * or a \`detail\`, else the body itself.
 *
 * @param body - The response body, as text.
 * @returns The reason, one line.
 */
export function refusalReason_extract(body: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    // An HTML error page (Django's own 403 or 500) says why in its text:
    // the title, the heading, the first paragraph. Styles and scripts go.
    const text: string = body
      .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return text.slice(0, 300) || 'no reason given';
  }
  const record: Record<string, unknown> = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
  const collection: { error?: { message?: unknown } } | undefined = record['collection'] as { error?: { message?: unknown } } | undefined;
  if (collection?.error?.message !== undefined) return refusalReason_extract(String(collection.error.message));
  if (typeof record['detail'] === 'string') return record['detail'];
  const parts: string[] = Object.entries(record).map(([field, value]): string =>
    `${field}: ${Array.isArray(value) ? value.map(String).join(' ') : String(value)}`);
  return parts.length > 0 ? parts.join('; ') : 'no reason given';
}

/**
 * Narrows an arbitrary resource to a chrisapi ListResource.
 *
 * @param resource - Any value to test.
 * @returns True when the value is a ListResource instance.
 */
export function resource_isList(resource: unknown): resource is ListResource {
  return resource instanceof ListResource;
}

/**
 * One page of a collection CUBE answered, held as the SDK holds a page it
 * fetched itself, so a walk over the SDK's pages reads it unchanged.
 *
 * @param url - The address the page was asked at.
 * @param client - The client it was asked with.
 * @param collection - The answer's collection+json `collection`.
 * @returns The page.
 *
 * @example
 * ```ts
 * const page: ListResource = listResource_wrap(url, client, { items: [], links: [] });
 * ```
 */
export function listResource_wrap(url: string, client: Client, collection: object): ListResource {
  const page: ListResource = new ListResource(url, client_authGet(client));
  Object.assign(page, { collection });
  return page;
}

// What an answer must look like before it is used as its type: every reader below takes a shape, and those
// who read through this seam get the means to write one from it.
export { rows_check, shape_build, shape_nullable, shape_object, ShapeError, type Shape, type ShapeField } from './shape.js';

/**
 * Anything that may carry a `data` payload.
 *
 * @example
 * const logs: DataCarrier = await resource_call(resource, DATA_CARRIER_SHAPE, 'getLogs');
 */
export interface DataCarrier {
  /** The payload, when there is one; read through a shape of its own. */
  data?: unknown;
}

/**
 * A list resource, as far as its items are read.
 *
 * @example
 * const page: ItemsCarrier = await client.getGroups();
 */
export interface ItemsCarrier {
  /** What is called for the items; looked at before it is called. */
  getItems?: unknown;
}

/**
 * Anything that may carry a `data` payload: held only to being an object,
 * its `data` read through `listData_get` or `itemData_get` with a shape of
 * its own.
 */
export const DATA_CARRIER_SHAPE: Shape<DataCarrier> = shape_object<DataCarrier>('a resource');

/**
 * Reads the `data` of a list resource as rows of a shape.
 *
 * Absence and malformation are two answers. No `data` at all (or no list)
 * is an empty list. `data` that is there and is not an array, or a row
 * that is not what the shape says is read, is a `ShapeError`: a listing
 * short by rows it does not mention is never returned.
 *
 * @param list - A chrisapi list resource (or anything carrying `data`).
 * @param shape - The shape of a row.
 * @returns The rows; empty when there is no `data`.
 * @throws {ShapeError} When `data` is present and is not a list of the shape.
 */
export function listData_get<T>(list: { data?: unknown } | null | undefined, shape: Shape<T>): T[] {
  const data: unknown = list?.data;
  if (data === undefined || data === null) return [];
  return rows_check(data, shape, 'data');
}

/**
 * Reads the `data` of an item resource as a shape.
 *
 * @param item - A chrisapi item resource (or anything carrying `data`).
 * @param shape - The shape of the data.
 * @returns The data; null when there is none.
 * @throws {ShapeError} When `data` is present and is not what the shape says is read.
 */
export function itemData_get<T>(item: { data?: unknown } | null | undefined, shape: Shape<T>): T | null {
  const data: unknown = item?.data;
  return data === undefined || data === null ? null : shape.value_check(data, 'data');
}

/**
 * Reads the items of a list resource as a shape each.
 *
 * @param list - A chrisapi list resource exposing `getItems()`; null or undefined for none.
 * @param shape - The shape of an item.
 * @returns The items; empty when there is no list, or it has no items.
 * @throws {ShapeError} When the list has no `getItems` to call, what it returns is not a list, or an item is not what the shape says is read.
 */
export function items_get<T>(list: ItemsCarrier | null | undefined, shape: Shape<T>): T[] {
  if (list === undefined || list === null) return [];
  const read: unknown = list.getItems;
  if (typeof read !== 'function') throw new ShapeError(`a list of ${shape.what}`, 'getItems', read === undefined ? 'missing' : `a ${typeof read}`, 'a function');
  const items: unknown = (read as () => unknown).call(list);
  if (items === undefined || items === null) return [];
  return rows_check(items, shape, 'items');
}

/**
 * Reads the collection+json items embedded in a resource as a shape each.
 *
 * @param resource - A chrisapi resource carrying a `collection` document.
 * @param shape - The shape of an item.
 * @returns The items; empty when there is no collection, or it has no items.
 * @throws {ShapeError} When the collection is present and is not a document, or its items are present and are not a list of the shape.
 */
export function collectionItems_get<T>(
  resource: { collection?: unknown } | null | undefined,
  shape: Shape<T>,
): T[] {
  const collection: unknown = resource?.collection;
  if (collection === undefined || collection === null) return [];
  // A collection that is there and is not a document is malformed, not empty.
  if (typeof collection !== 'object' || Array.isArray(collection)) throw new ShapeError(`a list of ${shape.what}`, 'collection', Array.isArray(collection) ? 'an array' : `a ${typeof collection}`, 'an object');
  const items: unknown = (collection as { items?: unknown }).items;
  if (items === undefined || items === null) return [];
  return rows_check(items, shape, 'collection.items');
}

/**
 * Invokes a method on a chrisapi object that its typings do not declare,
 * and hands back what it answered as it is: unknown.
 *
 * Used for client/resource methods that exist at runtime but are missing or
 * mistyped in `@fnndsc/chrisapi` (e.g. `createWorkflow`,
 * `getPipelineSourceFiles`, `_post`, `put` with a `path` body). For a call
 * whose answer is not read (a delete, a put), or is read only after checks
 * of the caller's own. A caller that reads the answer as a type uses
 * `resource_call`, which holds it to a shape.
 *
 * @param obj - The chrisapi object to dispatch on.
 * @param methodName - Name of the runtime method to invoke.
 * @param args - Arguments forwarded to the method.
 * @returns The method's resolved value, unchecked and untyped.
 * @throws {Error} When the named method does not exist on the object.
 */
export async function resource_invoke(
  obj: object,
  methodName: string,
  ...args: unknown[]
): Promise<unknown> {
  const method: unknown = (obj as Record<string, unknown>)[methodName];
  if (typeof method !== 'function') {
    throw new Error(`chrisapi object has no method '${methodName}'`);
  }
  if (!pace_isPageMethod(methodName)) {
    return (method as (...callArgs: unknown[]) => Promise<unknown>).apply(obj, args);
  }
  // A page fetch is timed: the pace register is how a surface turns a
  // walk's page count into minutes.
  const startedAt: number = performance.now();
  const result: unknown = await (method as (...callArgs: unknown[]) => Promise<unknown>).apply(obj, args);
  pace_note(Math.round(performance.now() - startedAt));
  return result;
}

/**
 * Invokes a method on a chrisapi object and holds what it answers to a shape.
 *
 * @param obj - The chrisapi object to dispatch on.
 * @param shape - The shape of the answer.
 * @param methodName - Name of the runtime method to invoke.
 * @param args - Arguments forwarded to the method.
 * @returns The answer, as the shape's type.
 * @throws {Error} When the named method does not exist on the object.
 * @throws {ShapeError} When the answer is not what the shape says is read.
 *
 * @example
 * const logs: DataCarrier = await resource_call(resource, DATA_CARRIER_SHAPE, 'getLogs');
 */
export async function resource_call<T>(
  obj: object,
  shape: Shape<T>,
  methodName: string,
  ...args: unknown[]
): Promise<T> {
  return shape.value_check(await resource_invoke(obj, methodName, ...args));
}

/**
 * Tests whether a chrisapi object exposes a named runtime method.
 *
 * Companion to `resource_call` for methods that are legitimately optional
 * across CUBE/chrisapi versions (e.g. `getPublicFeeds`, `getLogs`).
 *
 * @param obj - The chrisapi object to probe.
 * @param methodName - Name of the method to look for.
 * @returns True when the object has a callable property of that name.
 */
export function method_exists(obj: object, methodName: string): boolean {
  return typeof (obj as Record<string, unknown>)[methodName] === 'function';
}

/**
 * Deletes a PACS retrieve resource addressed by URL.
 *
 * The chrisapi Client offers no delete-by-id for retrieves, so the resource
 * is constructed directly from its REST URL and the client's auth.
 *
 * @param retrieveUrl - Full REST URL of the retrieve resource.
 * @param auth - Auth slice of the connected client (from `client_authGet`).
 */
export async function pacsRetrieve_deleteByUrl(
  retrieveUrl: string,
  auth: ClientAuth,
): Promise<void> {
  const retrieve: PACSRetrieve = new PACSRetrieve(retrieveUrl, auth);
  await retrieve.delete();
}

/**
 * One file's bytes, from whichever CUBE resource serves them: the shape
 * cumin's downloads read (`data`, `getFileStream`, `getFileBlob`).
 *
 * @property data - The file's fields (`fname`, `fsize`, ...).
 */
export interface FileBytesSource {
  /** The file's fields. */
  data: Record<string, unknown>;
  /** The bytes as a stream; the timeout, when given and not 0, is how long CUBE may take to begin. */
  getFileStream(timeout?: number): Promise<FileBytesStream>;
  /** The bytes whole; the timeout, when given and not 0, is how long CUBE may take to begin. */
  getFileBlob(timeout?: number): Promise<ArrayBuffer>;
}

/**
 * A file's bytes as a Node stream, and the size CUBE declared for them when it did.
 *
 * @example
 * ```ts
 * const answer: FileBytesStream = await file.getFileStream(0); // answer.headers['content-length'] === '5'
 * ```
 */
export interface FileBytesStream {
  /** The bytes; destroying the stream abandons the request. */
  readonly data: unknown;
  /** `content-length`, when CUBE sent it. */
  readonly headers: Record<string, string>;
}

/** One field of a listed item. */
interface FileItemField {
  /** The field's name (`fname`, `fsize`, ...). */
  readonly name: string;
  /** Its value. */
  readonly value: unknown;
}

/** One link of a listed item. */
interface FileItemLink {
  /** What the link is (`file_resource`, ...). */
  readonly rel: string;
  /** Where it points, as CUBE gave it. */
  readonly href: unknown;
}

/** A file item as CUBE lists it: its fields, and its links. */
interface FileItemDocument {
  /** The item's fields. */
  readonly data?: readonly FileItemField[];
  /** The item's links, `file_resource` among them. */
  readonly links?: readonly FileItemLink[];
}

/** A file browser listing, as much of it as is read: its items. */
interface FileListingDocument {
  /** The Collection+JSON collection. */
  readonly collection?: {
    /** The listed items. */
    readonly items?: FileItemDocument[];
  };
}

/**
 * The address an item names for its file's bytes, as given: unchecked, and
 * checked only when the bytes are asked for, so the file's fields (its size,
 * its name) are read even when its bytes cannot be.
 *
 * @param item - The item as CUBE listed it.
 * @returns The `file_resource` link, or null when none is given as text.
 */
function fileResourceHref_read(item: FileItemDocument | undefined): string | null {
  const href: unknown = item?.links?.find((link: FileItemLink): boolean => link.rel === 'file_resource')?.href;
  return typeof href === 'string' ? href : null;
}

/** What a file's bytes are read from: the client's root and token, and the address CUBE named. */
interface FileBytesPlace {
  /** The API root the client was made with. */
  readonly root: URL;
  /** The client's token. */
  readonly token: string;
  /** The `file_resource` link CUBE named, unchecked; null when none was named. */
  readonly href: string | null;
}

/**
 * A file's fields, and its bytes read through the one guarded request: the
 * address CUBE named is held to the API root's origin (nothing blank, no
 * user) when the bytes are asked for, no redirect is followed, the wait for
 * CUBE's answer to begin is `timeout` (0 for none), and once the bytes flow
 * only silence ends them.
 *
 * @param data - The file's fields.
 * @param place - The root, the token and the address named.
 * @returns The file.
 */
function fileBytes_guard(data: Record<string, unknown>, place: FileBytesPlace): FileBytesSource {
  const what: string = "the file's bytes";
  const bytes_ask = (timeout: number): Promise<CubeAnswer> =>
    cube_sendOk({ root: place.root, address: place.href, token: place.token, accept: 'application/octet-stream', headerWaitMs: timeout, what });
  return {
    data,
    getFileStream: async (timeout: number = HEADER_WAIT_MS): Promise<FileBytesStream> => {
      const answer: CubeAnswer = await bytes_ask(timeout);
      const length: string | null = answer.response.headers.get('content-length');
      // A Node stream, as chrisapi's own downloads give: the reader pipes it and watches it for stalls,
      // and destroying it cancels the body, which abandons the request.
      const stream: unknown = cubeBody_readable(answer);
      return { data: stream, headers: length === null ? {} : { 'content-length': length } };
    },
    getFileBlob: async (timeout: number = HEADER_WAIT_MS): Promise<ArrayBuffer> =>
      cubeBody_bytes(await bytes_ask(timeout), what),
  };
}

/**
 * The client's API root and token, which every guarded request needs.
 *
 * @param client - The connected client.
 * @param what - The request, in an operator's words.
 * @returns The root and the token.
 * @throws {Error} When the client holds no usable API root.
 */
function clientPlace_read(client: Client, what: string): ClientPlace {
  const root: URL | null = apiRoot_read(client);
  if (root === null) throw new Error(`the client holds no API root of CUBE's own to ask for ${what}; nothing was sent`);
  return { root, token: client_authGet(client).token };
}

/**
 * The fields of a file item as CUBE lists it.
 *
 * @param item - The item.
 * @returns Its fields by name.
 */
function fileItemData_read(item: FileItemDocument): Record<string, unknown> {
  return Object.fromEntries((item.data ?? []).map((field: FileItemField): [string, unknown] => [field.name, field.value]));
}

/**
 * The files CUBE lists at an address built from the client's API root (a
 * user file, a PACS file, a pipeline's source file), asked through the one
 * guarded request rather than chrisapi's lookups, which ask the collection
 * CUBE's root advertises, wherever it points, following redirects. Each
 * file's bytes are read at its `file_resource` link only once that is held
 * to the root's origin.
 *
 * @param client - The connected client.
 * @param address - The listing, relative to the API root (`userfiles/41/`).
 * @param what - The listing, in an operator's words.
 * @returns The files listed, in order.
 * @throws {CubeStatusError} When CUBE refuses (the status on the error).
 * @throws {Error} When CUBE answers with a redirect, or the client holds no usable API root.
 *
 * @example
 * ```ts
 * const files: FileBytesSource[] = await files_list(client, 'pacs/files/41/', 'the PACS file');
 * ```
 */
export async function files_list(client: Client, address: string, what: string): Promise<FileBytesSource[]> {
  const place: ClientPlace = clientPlace_read(client, what);
  const listing: CubeAnswer = await cube_sendOk({ ...place, address, what });
  const document = JSON.parse(await cubeBody_text(listing, what)) as FileListingDocument;
  return (document.collection?.items ?? []).map((item: FileItemDocument): FileBytesSource =>
    fileBytes_guard(fileItemData_read(item), { ...place, href: fileResourceHref_read(item) }));
}

/**
 * One file of a collection of CUBE's, by id, through {@link files_list}:
 * the file's own resource (`userfiles/41/`, `pacs/files/41/`), below the
 * API root.
 *
 * @param client - The connected client.
 * @param collection - The collection's path below the API root (`userfiles`, `pacs/files`).
 * @param fileId - The file's id.
 * @returns The file, or null when CUBE answers with some other file.
 * @throws {CubeStatusError} When CUBE refuses (the status on the error).
 * @throws {Error} When CUBE answers with a redirect, or the client holds no usable API root.
 *
 * @example
 * ```ts
 * const file: FileBytesSource | null = await fileById_read(client, 'userfiles', 41);
 * ```
 */
export async function fileById_read(client: Client, collection: string, fileId: number): Promise<FileBytesSource | null> {
  const files: FileBytesSource[] = await files_list(client, `${collection}/${String(fileId)}/`, `file ${String(fileId)}`);
  return files.find((file: FileBytesSource): boolean => file.data['id'] === fileId) ?? null;
}

/**
 * A file through the file browser (`/filebrowser/files/<id>/`), the
 * resource CUBE serves a feed's files under to everyone the feed is
 * shared with. `/userfiles/<id>/` refuses the same file (403) to anyone
 * but its owner, so a colleague's shared output could be listed and not
 * downloaded (ekanite, 2026-10-14: file 30916964, 200 here, 403 there).
 *
 * Every request goes through the one guarded request: the listing's
 * address is built from the API root, and the bytes' address the listing
 * names is held to the root's origin when the bytes are asked for.
 *
 * @param client - The connected client.
 * @param fileId - The file's id.
 * @returns The file, or null when the file browser does not serve it.
 * @throws {Error} When CUBE refuses (the status on the error), or answers with a redirect.
 *
 * @example
 * ```ts
 * const file = await filebrowserFile_get(client, 41);
 * const bytes = await file?.getFileBlob();
 * ```
 */
export async function filebrowserFile_get(client: Client, fileId: number): Promise<FileBytesSource | null> {
  const files: FileBytesSource[] = await files_list(client, `filebrowser/files/${String(fileId)}/`, "the file's listing");
  return files[0] ?? null;
}
