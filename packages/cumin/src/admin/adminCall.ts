/**
 * @file One administration call to CUBE, and what became of it.
 *
 * CUBE's administration is spread over two roots: the API's own (accounts,
 * groups, pipelines, PACS series) and the administrative one it advertises
 * to staff (plugins, compute resources). A call names its root, and answers
 * with CUBE's item or with its refusal, the HTTP status kept, so that a
 * caller can tell "you may not" from "this CUBE cannot".
 *
 * Key components:
 * - adminCall_send: the call.
 * - AdminCall, AdminOutcome: what is asked, and what came of it.
 *
 * Typical usage:
 * ```ts
 * const made: AdminOutcome = await adminCall_send({ root: 'api', path: 'groups/', method: 'POST', fields: { name: 'readers' } });
 * if (!made.ok) console.error(made.status, made.reason);
 * ```
 *
 * Dependencies: the session's client (`chrisConnection`) and the one guarded
 * request (`cube_send`), which holds the credential to CUBE's own origin.
 *
 * @module
 */
import {
  apiRoot_read,
  client_adminUrlEnsure,
  client_authGet,
  collectionItemFields_decode,
  refusalReason_extract,
  type Client,
} from '../chrisapi/adapter.js';
import { cube_send, cubeBody_text, type CubeAnswer } from '../chrisapi/cubeRequest.js';
import { chrisConnection } from '../connect/chrisConnection.js';

/**
 * One administration call.
 *
 * @example
 * ```ts
 * const call: AdminCall = { root: 'admin', path: 'computeresources/3/', method: 'DELETE' };
 * ```
 */
export interface AdminCall {
  /** Which root the path is below: the API's own, or the one CUBE advertises to staff. */
  readonly root: 'api' | 'admin';
  /** The path below that root, ending in a slash. */
  readonly path: string;
  /** The HTTP method. */
  readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** The fields a POST or a PUT sends, as a Collection+JSON template. */
  readonly fields?: Readonly<Record<string, string | number>>;
}

/**
 * What became of a call: CUBE's item, or why there is none.
 *
 * @example
 * ```ts
 * const refused: AdminOutcome = { ok: false, status: 405, reason: 'Method "PUT" not allowed.' };
 * ```
 */
export type AdminOutcome =
  | {
    /** CUBE did it. */
    readonly ok: true;
    /** The item it answered with, by field; empty when it answered none. */
    readonly fields: Record<string, unknown>;
    /** The answer as CUBE sent it. */
    readonly text: string;
  }
  | {
    /** It was not done. */
    readonly ok: false;
    /** The HTTP status CUBE refused with; null when nothing was sent, or no answer came. */
    readonly status: number | null;
    /** Why, in CUBE's words where it gave any. */
    readonly reason: string;
  };

/**
 * Where a call goes.
 *
 * @param client - The session's client.
 * @param call - The call.
 * @returns The API root its credential is held to, and the address.
 * @throws {Error} When the client holds no API root, or CUBE advertises no administrative one to this user.
 */
async function callPlace_resolve(client: Client, call: AdminCall): Promise<{ /** The API root. */ root: URL; /** The address. */ address: string }> {
  const root: URL | null = apiRoot_read(client);
  if (root === null) throw new Error("the session holds no address of CUBE's own; nothing was sent");
  if (call.root === 'api') return { root, address: call.path };
  const admin: string | null = await client_adminUrlEnsure(client);
  if (admin === null) throw new Error('Administrator privileges are required.');
  return { root, address: new URL(call.path, admin.endsWith('/') ? admin : `${admin}/`).href };
}

/**
 * Sends one administration call as the session's user (the administrator,
 * below `sudo`), following no redirect.
 *
 * @param call - The call.
 * @returns What became of it; it never throws.
 *
 * @example
 * ```ts
 * const gone: AdminOutcome = await adminCall_send({ root: 'api', path: 'groups/7/', method: 'DELETE' });
 * ```
 */
export async function adminCall_send(call: AdminCall): Promise<AdminOutcome> {
  try {
    const client: Client | null = await chrisConnection.client_get();
    if (client === null) return { ok: false, status: null, reason: 'Not connected to ChRIS. Please log in.' };
    const what: string = 'the administration call';
    const sent: Array<{ /** The field. */ name: string; /** Its value. */ value: string | number }> = Object.entries(call.fields ?? {}).map(([name, value]) => ({ name, value }));
    const answer: CubeAnswer = await cube_send({
      ...await callPlace_resolve(client, call),
      token: client_authGet(client).token,
      method: call.method,
      what,
      ...(call.fields === undefined ? {} : { headers: { 'Content-Type': 'application/vnd.collection+json' }, body: JSON.stringify({ template: { data: sent } }) }),
    });
    const text: string = await cubeBody_text(answer, what);
    const { ok, status }: Response = answer.response;
    return ok ? { ok: true, fields: collectionItemFields_decode(text), text } : { ok: false, status, reason: refusalReason_extract(text) };
  } catch (error: unknown) {
    return { ok: false, status: null, reason: error instanceof Error ? error.message : String(error) };
  }
}
