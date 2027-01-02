/**
 * @file The one way cumin sends a credential to CUBE by itself: a token, or
 * a password at login. Every such request goes to an address held to the
 * origin of the API root the client was made with (no other host, no user
 * in the address, nothing blank), follows no redirect (a 3xx is a refusal,
 * its body released, the credential never sent on), waits a bounded time
 * for CUBE's answer to begin, and once the body flows is ended only when it
 * falls silent, never by a deadline over the whole transfer.
 *
 * It holds no client: the caller hands it the API root and the token, so
 * the chrisapi seam (`adapter.ts`) keeps every reading of a client.
 *
 * Key components:
 * - `cubeAddress_hold`: an address a credential may go to, or a refusal.
 * - `cube_send` / `cube_sendOk`: one credentialed request, no redirect followed.
 * - `cubeBody_bytes` / `cubeBody_text` / `cubeBody_readable`: a body read with a stall watchdog, or streamed so destroying ends the request.
 *
 * Typical usage:
 * ```ts
 * const answer: CubeAnswer = await cube_sendOk({ root, address: 'userfiles/41/', token, what: 'the file' });
 * const bytes: ArrayBuffer = await cubeBody_bytes(answer, 'the file');
 * ```
 *
 * Dependencies: Node's fetch, AbortController, web streams and `node:stream`;
 * `proxy-from-env` and `undici`'s proxy agent, so the proxy named in the
 * environment (`HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`) is chosen per address
 * exactly as chrisapi's axios chooses it.
 *
 * @module
 */

import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';

import { getProxyForUrl } from 'proxy-from-env';
import { ProxyAgent, type Dispatcher } from 'undici';

/** The proxy agents made so far, by the proxy's address. */
const proxyAgents: Map<string, Dispatcher> = new Map();

/**
 * How a request reaches CUBE: through the proxy the environment names for
 * this address, chosen as chrisapi's axios chooses it (proxy-from-env:
 * `HTTPS_PROXY` for an https address, `HTTP_PROXY` for an http one, none
 * when `NO_PROXY` names the host), or directly when none is named. One
 * agent is made per proxy. It follows no redirect itself.
 *
 * @param address - The address asked.
 * @returns The proxy agent, or undefined for fetch's own direct way.
 * @throws {Error} When the proxy named is not an address; the proxy itself is never named, as it may carry a password.
 *
 * @example
 * ```ts
 * const dispatcher: Dispatcher | undefined = proxy_pick(new URL('https://cube/api/v1/'));
 * ```
 */
function proxy_pick(address: URL): Dispatcher | undefined {
  const proxy: string = getProxyForUrl(address.href);
  if (proxy === '') return undefined;
  let agent: Dispatcher | undefined = proxyAgents.get(proxy);
  if (agent === undefined) {
    try {
      agent = new ProxyAgent(proxy);
    } catch {
      throw new Error(`the proxy the environment names for ${address.protocol.replace(':', '')} is not an address; nothing was sent`);
    }
    proxyAgents.set(proxy, agent);
  }
  return agent;
}

/** How long a body may fall silent before the request is abandoned. */
export const BODY_STALL_MS: number = 120_000;

/** How long an ordinary request waits for CUBE's answer to begin. */
export const HEADER_WAIT_MS: number = 30_000;

/**
 * A refusal from CUBE that carries its HTTP status, where a file lookup reads it.
 *
 * @example
 * ```ts
 * throw new CubeStatusError('CUBE refused the file (HTTP 403)', 403);
 * ```
 */
export class CubeStatusError extends Error {
  /** The HTTP status CUBE refused with. */
  readonly status: number;

  /**
   * @param message - What was refused, in an operator's words.
   * @param status - The HTTP status CUBE refused with.
   */
  constructor(message: string, status: number) {
    super(message);
    this.name = 'CubeStatusError';
    this.status = status;
  }
}

/**
 * One credentialed request to CUBE.
 *
 * @example
 * ```ts
 * const ask: CubeAsk = { root: new URL('https://cube/api/v1/'), address: 'users/', token, what: 'the account list' };
 * ```
 */
export interface CubeAsk {
  /** The API root the client was made with: the one origin the credential goes to. */
  readonly root: URL;
  /** Where: absolute, or relative to the root. Blank, foreign or user-bearing addresses are refused. */
  readonly address: string | URL | null | undefined;
  /** The request, in an operator's words (`the upload`). */
  readonly what: string;
  /** The token, sent as `Authorization: Token …`; none for a login. */
  readonly token?: string;
  /** The HTTP method; GET when not given. */
  readonly method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** The body, for a POST or a PUT. */
  readonly body?: BodyInit;
  /** Headers beside the token and `Accept`. */
  readonly headers?: Record<string, string>;
  /** The media type asked for; Collection+JSON when not given. */
  readonly accept?: string;
  /** Milliseconds CUBE's answer may take to begin; 0 for no limit. HEADER_WAIT_MS when not given. */
  readonly headerWaitMs?: number;
  /** Abandons the request when aborted; its reason is what the request rejects with. */
  readonly signal?: AbortSignal;
}

/**
 * What CUBE answered one credentialed request with, never a redirect.
 *
 * @example
 * ```ts
 * const answer: CubeAnswer = await cube_send(ask); // answer.response.status === 200
 * ```
 */
export interface CubeAnswer {
  /** The address asked. */
  readonly address: URL;
  /** CUBE's answer. */
  readonly response: Response;
  /** Abandons the request, its body with it. */
  readonly request_abort: (reason: Error) => void;
}

/**
 * An address a credential may go to: nonblank, resolved against the API
 * root, on the root's origin, naming no user.
 *
 * @param address - The address, absolute or relative to the root.
 * @param root - The API root the client was made with.
 * @param what - The request, in an operator's words.
 * @returns The address.
 * @throws {Error} When the address is blank, unreadable, elsewhere, or names a user; the address itself is never named.
 *
 * @example
 * ```ts
 * cubeAddress_hold('userfiles/41/', new URL('https://cube/api/v1/'), 'the file').href; // 'https://cube/api/v1/userfiles/41/'
 * ```
 */
export function cubeAddress_hold(address: string | URL | null | undefined, root: URL, what: string): URL {
  let held: URL | null = null;
  if (address instanceof URL || (typeof address === 'string' && address.trim() !== '')) {
    try {
      held = new URL(address, root);
    } catch {
      held = null;
    }
  }
  if (held === null || held.origin !== root.origin || held.username !== '' || held.password !== '') {
    // The foreign address is never named: it may carry a user, a query or a fragment.
    throw new Error(`CUBE named an address for ${what} that is blank or outside its own origin (${root.origin}); the credential goes only there, so nothing was sent`);
  }
  return held;
}

/**
 * Releases an answer's body unread, so its connection is not held open.
 *
 * @param response - The answer.
 *
 * @example
 * ```ts
 * await cubeBody_release(answer.response);
 * ```
 */
export async function cubeBody_release(response: Response): Promise<void> {
  await response.body?.cancel().catch((): void => undefined);
}

/**
 * Sends one credentialed request to CUBE, held to the API root's origin and
 * following no redirect.
 *
 * @param ask - Where, what, the credential and the limits.
 * @returns CUBE's answer, whatever its status but a redirect; the caller reads or releases the body.
 * @throws {Error} When the address is refused, CUBE answers with a redirect
 *   (its body released, its status as the error's `redirect`), the answer does not begin in time, or fetch fails
 *   (its error, carrying the network's cause).
 *
 * @example
 * ```ts
 * const answer: CubeAnswer = await cube_send({ root, address: 'users/', token, what: 'the account list' });
 * ```
 */
export async function cube_send(ask: CubeAsk): Promise<CubeAnswer> {
  const address: URL = cubeAddress_hold(ask.address, ask.root, ask.what);
  const headers: Headers = new Headers(ask.headers);
  if (ask.token !== undefined) headers.set('Authorization', `Token ${ask.token}`);
  headers.set('Accept', ask.accept ?? 'application/vnd.collection+json');
  const controller: AbortController = new AbortController();
  const signal: AbortSignal = ask.signal === undefined ? controller.signal : AbortSignal.any([controller.signal, ask.signal]);
  const waitMs: number = ask.headerWaitMs ?? HEADER_WAIT_MS;
  const timer: ReturnType<typeof setTimeout> | null = waitMs > 0
    ? setTimeout((): void => {
      controller.abort(new Error(`CUBE did not begin to answer ${ask.what} within ${String(Math.round(waitMs / 1000))} s`));
    }, waitMs)
    : null;
  let response: Response;
  try {
    const init: RequestInit = { method: ask.method ?? 'GET', headers, body: ask.body, redirect: 'manual', signal };
    const dispatcher: Dispatcher | undefined = proxy_pick(address);
    response = await fetch(address.href, dispatcher === undefined ? init : Object.assign(init, { dispatcher }));
  } finally {
    // The wait is for the answer to begin; a body that flows is watched for silence instead.
    if (timer !== null) clearTimeout(timer);
  }
  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
    await cubeBody_release(response);
    // The status rides on the error as `redirect` (not `status`, which callers read as a refusal).
    throw Object.assign(new Error(`CUBE answered ${ask.what} with a redirect (HTTP ${String(response.status)}), which was not followed; ${ask.what} goes only to CUBE's own address, at ${address.origin}`), { redirect: response.status });
  }
  return { address, response, request_abort: (reason: Error): void => { controller.abort(reason); } };
}

/**
 * Sends one credentialed request and requires a success: a refusal's body
 * is released and the refusal thrown with its status.
 *
 * @param ask - Where, what, the credential and the limits.
 * @returns CUBE's answer, a success.
 * @throws {CubeStatusError} When CUBE refuses; also whatever {@link cube_send} throws.
 *
 * @example
 * ```ts
 * const answer: CubeAnswer = await cube_sendOk({ root, address: 'filebrowser/files/41/', token, what: "the file's listing" });
 * ```
 */
export async function cube_sendOk(ask: CubeAsk): Promise<CubeAnswer> {
  const answer: CubeAnswer = await cube_send(ask);
  if (!answer.response.ok) {
    await cubeBody_release(answer.response);
    throw new CubeStatusError(`CUBE refused ${ask.what} (HTTP ${String(answer.response.status)})`, answer.response.status);
  }
  return answer;
}

/**
 * The silence a body has kept, ended when it lasts too long: armed by
 * `clock_reset`, disarmed by `clock_stop`, abandoning the request when it runs out.
 */
interface StallClock {
  /** Restarts the silence allowed. */
  readonly clock_reset: () => void;
  /** Stops watching. */
  readonly clock_stop: () => void;
}

/**
 * Watches a body for silence, abandoning its request when none of it comes
 * within the time allowed.
 *
 * @param answer - The request whose body is watched.
 * @param stallMs - Silence allowed.
 * @param what - The request, in an operator's words.
 * @returns The clock, already running.
 */
function stallClock_start(answer: CubeAnswer, stallMs: number, what: string): StallClock {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const watch_stop = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const watch_reset = (): void => {
    watch_stop();
    timer = setTimeout((): void => {
      answer.request_abort(new Error(`CUBE sent nothing of ${what} for ${String(Math.round(stallMs / 1000))} s`));
    }, stallMs);
  };
  watch_reset();
  return { clock_reset: (): void => { watch_reset(); }, clock_stop: (): void => { watch_stop(); } };
}

/**
 * Reads a body whole, abandoning the request when it falls silent; no
 * deadline holds over the whole transfer.
 *
 * @param answer - CUBE's answer.
 * @param what - The request, in an operator's words.
 * @param stallMs - Silence allowed.
 * @returns The bytes.
 * @throws {Error} When the body falls silent too long, or the connection fails.
 *
 * @example
 * ```ts
 * const bytes: ArrayBuffer = await cubeBody_bytes(answer, "the file's bytes");
 * ```
 */
export async function cubeBody_bytes(answer: CubeAnswer, what: string, stallMs: number = BODY_STALL_MS): Promise<ArrayBuffer> {
  const body: ReadableStream<Uint8Array> | null = answer.response.body;
  if (body === null) return new ArrayBuffer(0);
  const reader: ReadableStreamDefaultReader<Uint8Array> = body.getReader();
  const clock: StallClock = stallClock_start(answer, stallMs, what);
  const chunks: Uint8Array[] = [];
  let size: number = 0;
  try {
    for (;;) {
      const read: ReadableStreamReadResult<Uint8Array> = await reader.read();
      if (read.done) break;
      clock.clock_reset();
      chunks.push(read.value);
      size += read.value.byteLength;
    }
  } finally {
    clock.clock_stop();
  }
  const buffer: ArrayBuffer = new ArrayBuffer(size);
  const whole: Uint8Array = new Uint8Array(buffer);
  let at: number = 0;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.byteLength;
  }
  return buffer;
}

/**
 * Reads a body whole as text, abandoning the request when it falls silent.
 *
 * @param answer - CUBE's answer.
 * @param what - The request, in an operator's words.
 * @returns The body, decoded as UTF-8.
 * @throws {Error} When the body falls silent too long, or the connection fails.
 *
 * @example
 * ```ts
 * const text: string = await cubeBody_text(answer, 'the login');
 * ```
 */
export async function cubeBody_text(answer: CubeAnswer, what: string): Promise<string> {
  return new TextDecoder().decode(await cubeBody_bytes(answer, what));
}

/**
 * A body as a web stream whose cancelling abandons the request, even while
 * a read is pending: the body is cancelled first, which ends the read
 * pending on it, then the request is abandoned.
 *
 * @param answer - CUBE's answer.
 * @returns The body.
 */
function cubeBody_web(answer: CubeAnswer): ReadableStream<Uint8Array> {
  const body: ReadableStream<Uint8Array> | null = answer.response.body;
  if (body === null) return new Blob([]).stream();
  const reader: ReadableStreamDefaultReader<Uint8Array> = body.getReader();
  return new ReadableStream<Uint8Array>({
    pull: async (controller: ReadableStreamDefaultController<Uint8Array>): Promise<void> => {
      const read: ReadableStreamReadResult<Uint8Array> = await reader.read();
      if (read.done) controller.close();
      else controller.enqueue(read.value);
    },
    cancel: async (reason: unknown): Promise<void> => {
      const cancelled: Promise<void> = reader.cancel(reason).catch((): void => undefined);
      answer.request_abort(reason instanceof Error ? reason : new Error('the reader stopped'));
      await cancelled;
    },
  });
}

/**
 * A body as a Node stream whose destroying abandons the request, even while
 * a read is pending.
 *
 * @param answer - CUBE's answer.
 * @returns The body, abandoning the request when destroyed before its end.
 *
 * @example
 * ```ts
 * const body: Readable = cubeBody_readable(answer);
 * ```
 */
export function cubeBody_readable(answer: CubeAnswer): Readable {
  // Node cancels the web stream when this is destroyed, a read pending or not.
  // The DOM's and Node's typings of the one web stream differ only in name.
  return Readable.fromWeb(cubeBody_web(answer) as NodeReadableStream<Uint8Array>);
}
