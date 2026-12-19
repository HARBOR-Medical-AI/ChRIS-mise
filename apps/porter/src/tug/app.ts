/**
 * @file tug's application: porter's door in its stratus-only mode, on loopback, for the account that started it.
 *
 * The same code as porter's door (routes/context.ts, the grants, the boot stream, the session's mount and wire), with
 * none of its ChRIS routes: no CUBE login, no door tokens or device codes, no berths, no `/switch`. What it serves:
 *
 * - every request first through the guard (guard.ts): its `Host` loopback at tug's port, its `Origin`, when said, the
 *   same; the wire's upgrade too;
 * - tug's own routes (routes.ts): the pass taken for the cookie at `/`, a fresh pass for a second `tug`, a restart, a
 *   leaving;
 * - the greet and its modules, the boot stream, and `/s/<key>/…`, as porter serves them.
 *
 * Behind the door is one stratus session (`stratus:oci@<account>@tug`), started read-only on this account's own
 * cloud credentials, whose door to MANAGE is a confirmation here (docs/tug.adoc).
 *
 * Key components:
 * - tugApp_build: builds the application over a tug's config and a session host.
 * - TugApp: the application, and the acts its entry drives (adopt, begin, end, a fresh address).
 *
 * Typical usage:
 * ```ts
 * const tug: TugApp = await tugApp_build({ config, host });
 * await tug.app.listen({ host: config.host, port: config.port });
 * await tug.session_adopt();
 * console.log(tug.address_mint());
 * ```
 *
 * Dependencies: fastify and its cookie and proxy plugins; porter's door context and routes; the guard and passes.
 *
 * @module
 */

import { randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { hostname } from 'node:os';
import type { Duplex } from 'node:stream';

import fastifyCookie from '@fastify/cookie';
import replyFrom from '@fastify/reply-from';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';

import type { PorterConfig } from '../config.js';
import { TUG_COOKIE } from '../door.js';
import type { TugConfig } from './config.js';
import { tugHosts_list, tugRequest_refusal } from './guard.js';
import { TugPasses } from './pass.js';
import { tugRoutes_register } from './routes.js';
import { stratusIdentity_derive, type SessionHost, type SessionSighting } from '../host/sessionHost.js';
import { bootRoute_register } from '../routes/boot.js';
import { doorContext_build, type DoorContext } from '../routes/context.js';
import { cookie_carried } from '../routes/doorRequest.js';
import { mountRoutes_register, wireUpgrade_relay } from '../routes/mount.js';
import { greeterRoutes_register } from '../routes/pages.js';

/** How tug's session is entered: through the door (RESTART, LOG OUT), landing on the Trusted Domains. */
export const TUG_ENTER: string = '?door&land=domains';

/** How long tug's cookie lets a browser in, in hours: a day, and never past this tug (its signing key dies with it). */
const TUG_COOKIE_HOURS: number = 24;

/**
 * What a tug application is built over.
 *
 * @example
 * ```ts
 * const options: TugAppOptions = { config, host, line_say: console.log };
 * ```
 */
export interface TugAppOptions {
  /** The tug's facts. */
  readonly config: TugConfig;
  /** The session host: where its one stratus session is started, found and ended. */
  readonly host: SessionHost;
  /** One line per thing the door does, for tug's own terminal. */
  readonly line_say?: (line: string) => void;
  /** The passes; fresh when not given (a test steps its own clock). */
  readonly passes?: TugPasses;
  /** What this tug ships; read from the install when not given (a test names its own). */
  readonly installed?: Record<string, string>;
}

/**
 * The one session behind a tug's door.
 *
 * @example
 * ```ts
 * const session: TugSession = { identity: 'stratus:oci@me@tug', key, user: 'me' };
 * ```
 */
export interface TugSession {
  /** Its identity: `stratus:oci@<account>@tug`. */
  readonly identity: string;
  /** Its key, the one every cookie of this tug names. */
  readonly key: string;
  /** The account it belongs to. */
  readonly user: string;
}

/**
 * A tug application: the Fastify instance and the acts its entry drives.
 *
 * @example
 * ```ts
 * const tug: TugApp = await tugApp_build({ config, host });
 * ```
 */
export interface TugApp {
  /** The Fastify instance, routes registered, not yet listening. */
  readonly app: FastifyInstance;
  /** The door's context (porter's own). */
  readonly door: DoorContext;
  /** The session behind the door. */
  readonly session: TugSession;
  /** Who this tug is: what `/healthz` says, so a second `tug` knows it found this one. */
  readonly instance: string;
  /** The key a second `tug` asks for a pass with (`POST /tug/pass`), kept in the running record. */
  readonly mintKey: string;
  /** Adopts the session when a daemon of it is still up (a tug that stopped without ending it). */
  readonly session_adopt: () => Promise<void>;
  /** Starts the session read-only, unless it is booting or up. */
  readonly session_begin: () => void;
  /** Ends the session: tug's own stop. */
  readonly session_end: () => Promise<void>;
  /** A fresh address with a one-time pass, to open or print. */
  readonly address_mint: () => string;
}

/**
 * The porter config a tug's door is built over: its own state, its own cookie, loopback origins, a signing key made
 * for this run, and no CUBE (the `cubeUrl` names this machine, which is all the greet shows of it).
 *
 * @param config - The tug's facts.
 * @returns The door's config.
 */
function doorConfig_derive(config: TugConfig): PorterConfig {
  return {
    cubeUrl: `${config.user}@${hostname()} · stratus`,
    stateDir: config.stateDir,
    host: config.host,
    port: config.port,
    chellEntry: '',
    origins: { origins: tugHosts_list(config.port).map((one: string): string => `http://${one}`), named: false },
    trustedProxies: [],
    secret: randomBytes(32).toString('hex'),
    secretGenerated: true,
    cookieHours: TUG_COOKIE_HOURS,
    idleHours: TUG_COOKIE_HOURS,
    tokenDays: 1,
    tokensFile: `${config.stateDir}/tokens.json`,
    soundsDir: null,
    berths: { mode: 'local' },
    cookieName: TUG_COOKIE,
  };
}

/**
 * What the session acts on, in words.
 *
 * @param config - The tug's facts.
 * @returns `on <config>`, `over the fake cloud`, or that it has no config.
 *
 * @example
 * ```ts
 * cloud_describe(config); // 'over the fake cloud'
 * ```
 */
export function cloud_describe(config: TugConfig): string {
  if (config.stratusArgs.includes('--fake')) return 'over the fake cloud';
  return config.ociConfig === null ? 'with no OCI config (this machine\'s hosts only)' : `on ${config.ociConfig}`;
}

/**
 * Refuses a wire's upgrade that names another host or comes from another page, before porter's relay sees it.
 *
 * @param door - The door's context.
 * @param port - tug's port.
 * @param request - The upgrade.
 * @param socket - Its socket.
 * @param head - What came after its headers.
 */
function wireUpgrade_guard(door: DoorContext, port: number, request: IncomingMessage, socket: Duplex, head: Buffer): void {
  const refused: string | null = tugRequest_refusal({ host: request.headers.host, origin: request.headers.origin }, request.method, port, cookie_carried(request.headers.cookie, TUG_COOKIE));
  if (refused !== null) {
    door.options.log?.(`refused a wire: ${refused}`);
    socket.write('HTTP/1.1 403 Forbidden\r\nconnection: close\r\ncontent-length: 0\r\n\r\n');
    socket.destroy();
    return;
  }
  wireUpgrade_relay(door, request, socket, head);
}

/**
 * The acts on tug's one session: adopt it, begin it read-only, end it.
 *
 * @param door - The door's context.
 * @param config - The tug's facts.
 * @param session - The session.
 * @returns The three acts.
 */
function sessionActs_make(door: DoorContext, config: TugConfig, session: TugSession): Pick<TugApp, 'session_adopt' | 'session_begin' | 'session_end'> {
  const { host, registry, options } = door;
  return {
    session_adopt: async (): Promise<void> => {
      const found: SessionSighting | undefined = (await host.sessions_adopt()).find((one: SessionSighting): boolean => one.alive && one.identity === session.identity);
      if (found === undefined) return;
      registry.note(session.identity, session.user, found.berth);
      options.log?.(`adopted the stratus session at ${found.berth.url}`);
    },
    session_begin: (): void => {
      if (registry.identity_find(session.key) !== null) return;
      registry.pending_note(session.identity, session.user);
      // Read-only, always: MANAGE is the person's own act in the session, at its door (a confirmation here). The
      // session's HOME is the account's own, so stratus finds its Red Hat account and SSH key where a hand-started one would.
      host.stratus_begin(session.identity, { ociConfig: config.ociConfig, redhatAccount: null, sshKey: null }, false, false, { confirm: true, user: config.user });
      options.log?.(`starting the stratus session, read-only, ${cloud_describe(config)}`);
    },
    session_end: async (): Promise<void> => {
      if (registry.identity_find(session.key) === null) return;
      await host.evict(session.identity, 'end').catch((): boolean => false);
      registry.forget(session.key);
    },
  };
}

/**
 * Builds tug's application over its facts and a session host.
 *
 * @param options - The facts, the host, and the seams a test replaces.
 * @returns The application, not yet listening.
 *
 * @example
 * ```ts
 * const tug: TugApp = await tugApp_build({ config, host });
 * ```
 */
export async function tugApp_build(options: TugAppOptions): Promise<TugApp> {
  const { config } = options;
  const door: DoorContext = await doorContext_build({ config: doorConfig_derive(config), host: options.host, ...(options.installed === undefined ? {} : { installed: options.installed }), ...(options.line_say === undefined ? {} : { log: options.line_say }) });
  const identity: string = stratusIdentity_derive(`${config.user}@tug`);
  const session: TugSession = { identity, key: door.registry.key_derive(identity), user: config.user };
  const passes: TugPasses = options.passes ?? new TugPasses();
  const instance: string = randomBytes(12).toString('hex');
  const mintKey: string = randomBytes(32).toString('base64url');
  const acts: Pick<TugApp, 'session_adopt' | 'session_begin' | 'session_end'> = sessionActs_make(door, config, session);
  const address_mint = (): string => `http://127.0.0.1:${String(config.port)}/?token=${passes.pass_mint()}`;
  const app: FastifyInstance = Fastify({ logger: false, trustProxy: false });
  await app.register(fastifyCookie, { secret: door.config.secret });
  await app.register(replyFrom);
  // Every request, before anything reads it: tug's own loopback name at its port, and only its own pages.
  app.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const refused: string | null = tugRequest_refusal(request.headers, request.method, config.port, cookie_carried(request.headers.cookie, TUG_COOKIE));
    if (refused === null) return;
    options.line_say?.(`refused ${request.method} ${request.url.split('?')[0] ?? ''}: ${refused}`);
    await reply.code(403).send({ error: refused });
  });
  tugRoutes_register(app, {
    door, session, passes, instance, mintKey, ociConfig: config.ociConfig, user: config.user,
    address_mint: (): string => address_mint(),
    session_begin: (): void => { acts.session_begin(); },
  });
  greeterRoutes_register(app, door, 'TUG', TUG_ENTER);
  bootRoute_register(app, door);
  await mountRoutes_register(app, door);
  app.addHook('onReady', (): Promise<void> => {
    app.server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer): void => { wireUpgrade_guard(door, config.port, request, socket, head); });
    return Promise.resolve();
  });
  app.addHook('onClose', (): Promise<void> => { door.grants.timers_stop(); return Promise.resolve(); });
  return { app, door, session, instance, mintKey, address_mint: (): string => address_mint(), ...acts };
}
