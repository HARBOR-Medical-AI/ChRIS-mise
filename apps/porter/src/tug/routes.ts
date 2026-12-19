/**
 * @file tug's own routes: the pass taken for the cookie, a fresh pass for a second `tug`, a restart, a leaving.
 *
 * - `GET /healthz` — tug's word that it is up, and which instance it is.
 * - `GET /` — with `?token=<pass>`: the pass taken once for tug's cookie (HttpOnly, SameSite=Strict), and the browser
 *   sent on with the pass gone from the address; with the cookie: on to the session; with neither: a page that says
 *   how to get in (run `tug` on this machine).
 * - `POST /tug/pass` — a fresh address, for the running record's key alone (a second `tug` by the same account).
 * - `POST /restart` — the session started again, read-only, the browser sent to its greet.
 * - `POST /logout`, `GET /login` — the cookie's grant ended, and the page that says the browser has left.
 *
 * Key components:
 * - tugRoutes_register: registers them.
 * - TugRouteContext: what they are built over.
 *
 * Typical usage:
 * ```ts
 * tugRoutes_register(app, { door, session, passes, instance, mintKey, address_mint, session_begin, ociConfig, user });
 * ```
 *
 * Dependencies: node:crypto (the key compared in constant time); porter's door context and grants; the greeter.
 *
 * @module
 */

import { timingSafeEqual } from 'node:crypto';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { TUG_COOKIE, doorCookie_options } from '../door.js';
import { grantCookie_value, type DoorGrant, type GrantNamed } from '../grants.js';
import { tugPage_render } from '../greeter.js';
import type { DoorContext } from '../routes/context.js';
import { bearer_extract, cookieGrant_read, request_wantsJson } from '../routes/doorRequest.js';
import { porterVersion_read } from '../versions.js';
import { TUG_ENTER, type TugSession } from './app.js';
import type { TugPasses } from './pass.js';

/**
 * What tug's routes are built over.
 *
 * @example
 * ```ts
 * tugRoutes_register(app, { door, session, passes, instance, mintKey, address_mint, session_begin, ociConfig: null, user: 'me' });
 * ```
 */
export interface TugRouteContext {
  /** The door's context (porter's own). */
  readonly door: DoorContext;
  /** The session behind the door. */
  readonly session: TugSession;
  /** The passes out. */
  readonly passes: TugPasses;
  /** Which tug this is. */
  readonly instance: string;
  /** The running record's key, which asks for a pass. */
  readonly mintKey: string;
  /** A fresh address with a pass. */
  readonly address_mint: () => string;
  /** Starts the session read-only, unless it is booting or up. */
  readonly session_begin: () => void;
  /** The OCI config the session acts with, or null. */
  readonly ociConfig: string | null;
  /** The account the session belongs to. */
  readonly user: string;
}

/** Said when an address's pass is not taken. */
const PASS_REFUSED: string = 'This address was used already, or is more than ten minutes old: it lets one browser in, once. Run tug again on this machine for a new one.';

/** Said to a browser with no pass and no cookie. */
const NO_WAY_IN: string = 'tug has no login: run tug on this machine and open the address it prints (from elsewhere, through ssh -L 4182:localhost:4182 <host>).';

/**
 * Answers with one of tug's pages, kept by nobody and sent with no referrer (the address that carried a pass is
 * never handed on).
 *
 * @param reply - The answer.
 * @param code - Its status.
 * @param page - The page.
 * @returns The answer.
 */
function page_send(reply: FastifyReply, code: number, page: string): FastifyReply {
  return reply.code(code).header('cache-control', 'no-store').header('referrer-policy', 'no-referrer').type('text/html; charset=utf-8').send(page);
}

/**
 * Takes a pass for the cookie, and sends the browser on with the pass gone from its address.
 *
 * @param tug - What the routes are built over.
 * @param request - The request.
 * @param reply - Its answer.
 * @param pass - The pass the address carried.
 * @returns The answer.
 */
async function pass_exchange(tug: TugRouteContext, request: FastifyRequest, reply: FastifyReply, pass: string): Promise<FastifyReply> {
  const { door, session } = tug;
  if (!tug.passes.pass_take(pass)) {
    door.options.log?.('refused an address whose pass was used or lapsed');
    return page_send(reply, 401, tugPage_render(door.config.cubeUrl, PASS_REFUSED));
  }
  const grant: DoorGrant | null = await door.grant_issue(session.key);
  if (grant === null) return page_send(reply, 503, tugPage_render(door.config.cubeUrl, 'tug could not keep this browser\'s grant; run tug again'));
  void reply.setCookie(TUG_COOKIE, grantCookie_value(session.key, grant.id), doorCookie_options(door.config.cookieHours, false, 'strict'));
  tug.session_begin();
  door.options.log?.('a browser took its pass and holds the cookie');
  // 303 to the greet: the pass leaves the address bar, and a reload asks nothing again.
  return reply.header('cache-control', 'no-store').header('referrer-policy', 'no-referrer').redirect(`/greet/${session.key}`, 303);
}

/**
 * `GET /`: the pass taken, or on to the session, or how to get in.
 *
 * @param tug - What the routes are built over.
 * @param request - The request.
 * @param reply - Its answer.
 * @returns The answer.
 */
async function root_answer(tug: TugRouteContext, request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> {
  const { door, session } = tug;
  const token: unknown = (request.query as Record<string, unknown>)['token'];
  if (typeof token === 'string' && token !== '') return pass_exchange(tug, request, reply, token);
  if (door.requestKey_read(request) !== session.key) return page_send(reply, 401, tugPage_render(door.config.cubeUrl, NO_WAY_IN));
  // A session ended (its daemon gone) is begun again; one up is entered.
  tug.session_begin();
  return reply.redirect(door.registry.get(session.key) === null ? `/greet/${session.key}` : `/s/${session.key}/${TUG_ENTER}`, 302);
}

/**
 * Whether a request carries the running record's key.
 *
 * @param request - The request.
 * @param mintKey - The key.
 * @returns True when its bearer is the key.
 */
function mintKey_carried(request: FastifyRequest, mintKey: string): boolean {
  const sent: Buffer = Buffer.from(bearer_extract(request) ?? '', 'utf8');
  const want: Buffer = Buffer.from(mintKey, 'utf8');
  return sent.length === want.length && timingSafeEqual(sent, want);
}

/**
 * `POST /restart`: the session started again, read-only, on the same credentials.
 *
 * @param tug - What the routes are built over.
 * @param request - The request.
 * @param reply - Its answer.
 * @returns The answer.
 */
function restart_answer(tug: TugRouteContext, request: FastifyRequest, reply: FastifyReply): unknown {
  const { door, session } = tug;
  if (door.requestKey_read(request) !== session.key) return reply.code(401).send({ error: 'this browser holds no session to restart' });
  door.registry.pending_note(session.identity, session.user);
  door.host.stratus_begin(session.identity, { ociConfig: tug.ociConfig, redhatAccount: null, sshKey: null }, false, true, { confirm: true, user: tug.user });
  door.options.log?.('restarting the stratus session, read-only, asked from the browser');
  return request_wantsJson(request) ? { key: session.key, greet: `/greet/${session.key}`, state: 'restarting' } : reply.redirect(`/greet/${session.key}`, 303);
}

/**
 * `POST /logout`: the cookie's grant ended; the session lives on for the next `tug`.
 *
 * @param tug - What the routes are built over.
 * @param request - The request.
 * @param reply - Its answer.
 * @returns The answer.
 */
async function logout_answer(tug: TugRouteContext, request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const { door } = tug;
  const held: GrantNamed | null = cookieGrant_read(request.headers.cookie, door.config.secret, TUG_COOKIE);
  if (held !== null) await door.grants.grant_revoke(held.id);
  void reply.clearCookie(TUG_COOKIE, { path: '/' });
  return request_wantsJson(request) ? { ok: true } : reply.redirect('/login', 303);
}

/**
 * Registers tug's own routes.
 *
 * @param app - The application.
 * @param tug - What they are built over.
 *
 * @example
 * ```ts
 * tugRoutes_register(app, context);
 * ```
 */
export function tugRoutes_register(app: FastifyInstance, tug: TugRouteContext): void {
  const version: string = porterVersion_read();
  app.get('/healthz', (): Record<string, unknown> => ({ ok: true, tug: true, instance: tug.instance, version }));
  app.get('/', (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => root_answer(tug, request, reply));
  app.post('/tug/pass', async (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => {
    if (!mintKey_carried(request, tug.mintKey)) return reply.code(401).send({ error: 'a pass is given only to this account\'s own tug' });
    return { url: tug.address_mint() };
  });
  app.post('/restart', (request: FastifyRequest, reply: FastifyReply): unknown => restart_answer(tug, request, reply));
  app.post('/logout', (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => logout_answer(tug, request, reply));
  app.get('/login', (_request: FastifyRequest, reply: FastifyReply): FastifyReply =>
    page_send(reply, 200, tugPage_render(tug.door.config.cubeUrl, 'This browser has left tug. Run tug again on this machine for a new address; the session goes on until tug stops.')));
}
