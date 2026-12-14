/**
 * @file What every route of the door is built over: its stores, its session registry, and the acts they share.
 *
 * One context per porter application. It holds the config and the session host the porter was given, the stores
 * loaded from porter's state (door tokens, grants), the registry of sessions, the device codes out, the door's
 * public origins, and the renewals waiting to be dropped; and the few acts more than one route does the same way:
 * beginning a restart, reading what a request's cookie names while the door stands by it, issuing and publishing a
 * grant, refusing a request that did not come from the door, and finding a session again after its berth refused.
 *
 * Key components:
 * - DoorContext: the stores and the shared acts, as the routes read them.
 * - doorContext_build: loads the stores and builds the context over them.
 * - RenewalDrops: the renewed tokens nobody received, dropped one at a time and kept when a drop fails.
 * - EntryRecovery: what finding a session again came to.
 *
 * Typical usage:
 * ```ts
 * const door: DoorContext = await doorContext_build(options);
 * const key: string | null = door.requestKey_read(request);
 * ```
 *
 * Dependencies: node:path; porter's stores (creds, grants, tokens, registry) and origin rules; the session host.
 *
 * @module
 */

import type { IncomingMessage } from 'node:http';
import { join } from 'node:path';

import type { FastifyReply, FastifyRequest } from 'fastify';

import type { PorterAppOptions } from '../app.js';
import type { PorterConfig } from '../config.js';
import { CredentialStore } from '../creds.js';
import { DOOR_COOKIE, doorCookie_options } from '../door.js';
import { GrantStore, grantCookie_value, type DoorGrant, type GrantNamed } from '../grants.js';
import type { Berth, RestartWhy, SessionHost } from '../host/sessionHost.js';
import { doorOrigins_resolve, origin_isDoors, originRefusal_say, type DoorOrigins } from '../origin.js';
import { SessionRegistry, type SessionEntry } from '../registry.js';
import { DeviceCodes, TokenStore, type MintedToken } from '../tokens.js';
import { installed_read } from '../versions.js';
import { cookieGrant_read, type CookieHeaders } from './doorRequest.js';

/**
 * What finding a session again came to: `moved` when it answers at a new berth (or the entry was replaced
 * meanwhile), `same` when the berth on record still answers, `gone` when no session is up.
 */
export type EntryRecovery = 'moved' | 'same' | 'gone';

/**
 * Renewed tokens waiting to be dropped: those whose device code lapsed untaken, and those a drop failed for, kept
 * for the next tick of the sweep. A token nobody received never stands forgotten.
 *
 * @example
 * ```ts
 * const drops: RenewalDrops = new RenewalDrops(tokens, codes, log);
 * drops.held_push(made);
 * await drops.lapsed_drop();
 * ```
 */
export class RenewalDrops {
  /** Renewals a drop failed for, tried again at the next tick. */
  private dropsHeld: MintedToken[] = [];
  /** Whether a round of drops is under way; a tick that finds one leaves it be. */
  private dropping: boolean = false;
  /** The door's token store, where a renewal is settled. */
  private readonly tokens: TokenStore;
  /** The device codes out, whose lapsed renewals are taken at each tick. */
  private readonly codes: DeviceCodes;
  /** The porter's log, when it keeps one. */
  private readonly log: ((line: string) => void) | undefined;

  /**
   * Holds nothing yet.
   *
   * @param tokens - The door's token store.
   * @param codes - The device codes out.
   * @param log - The porter's log, or undefined.
   */
  constructor(tokens: TokenStore, codes: DeviceCodes, log: ((line: string) => void) | undefined) {
    this.tokens = tokens;
    this.codes = codes;
    this.log = log;
  }

  /**
   * Keeps a renewal whose drop failed, for the next tick.
   *
   * @param made - The renewal not yet dropped.
   *
   * @example
   * ```ts
   * drops.held_push(made);
   * ```
   */
  held_push(made: MintedToken): void {
    this.dropsHeld.push(made);
  }

  /**
   * Drops lapsed renewals one at a time (a store of tokens is no place for a burst); a drop that fails is kept for
   * the next tick and said, so a token nobody received never stands forgotten.
   *
   * @returns When the round is over.
   *
   * @example
   * ```ts
   * void drops.lapsed_drop();
   * ```
   */
  async lapsed_drop(): Promise<void> {
    if (this.dropping) return;
    this.dropping = true;
    try {
      const batch: MintedToken[] = [...this.dropsHeld, ...this.codes.lapsed_take()];
      this.dropsHeld = [];
      for (const made of batch) {
        try {
          await this.tokens.renewal_settle(made, false);
        } catch (error: unknown) {
          this.dropsHeld.push(made);
          this.log?.(`a lapsed device login's token could not be dropped yet: ${error instanceof Error ? error.message : String(error)}; it is tried again`);
        }
      }
    } finally {
      this.dropping = false;
    }
  }
}

/**
 * What the door holds for its routes: the porter's options and the stores loaded over them.
 *
 * @example
 * ```ts
 * door.registry.get(key);
 * ```
 */
export interface DoorStores {
  /** The options the application was built with (its log, its clock, its seams). */
  readonly options: PorterAppOptions;
  /** The porter's config. */
  readonly config: PorterConfig;
  /** The session host. */
  readonly host: SessionHost;
  /** What this porter ships (brasa, calypso, chell versions). */
  readonly installed: Record<string, string>;
  /** The sessions the door knows. */
  readonly registry: SessionRegistry;
  /** The credentials filed under each person, for stratus sessions. */
  readonly creds: CredentialStore;
  /** The door's token store. */
  readonly tokens: TokenStore;
  /** The door's grants: what its cookies are worth. */
  readonly grants: GrantStore;
  /** The device codes out. */
  readonly codes: DeviceCodes;
  /** The door's public origins, which a request on the cookie must come from. */
  readonly origins: DoorOrigins;
  /** The renewed tokens waiting to be dropped. */
  readonly drops: RenewalDrops;
}

/**
 * The stores and the acts more than one route does the same way.
 *
 * @example
 * ```ts
 * if (await door.elsewhere_refuse(request, reply)) return reply;
 * ```
 */
export interface DoorContext extends DoorStores {
  /** Begins a restart of a session, with its stop as the key's one ending under way. */
  readonly restart_run: (key: string, identity: string, user: string, why: RestartWhy) => void;
  /** The key and grant a request's cookie names, while the door stands by the grant; or null. */
  readonly requestGrant_read: (headers: CookieHeaders) => GrantNamed | null;
  /** The key a request's cookie names, while the door stands by its grant; or null. */
  readonly requestKey_read: (request: FastifyRequest) => string | null;
  /** Grants a key, on disk before any cookie names it; null when the grants file could not be written. */
  readonly grant_issue: (key: string) => Promise<DoorGrant | null>;
  /** Sets the cookie for a grant: the last step of a login that succeeded. */
  readonly grant_publish: (request: FastifyRequest, reply: FastifyReply, key: string, grant: DoorGrant) => void;
  /** Whether a cookie set on this request's answer is marked Secure. */
  readonly cookie_isSecure: (request: FastifyRequest) => boolean;
  /** Sends the refusal of a request that did not come from the door, and logs it; true when it was refused. */
  readonly elsewhere_refuse: (request: FastifyRequest, reply: FastifyReply) => Promise<boolean>;
  /** Finds where an entry's session answers now, after its berth failed to. */
  readonly entry_recover: (entry: SessionEntry) => Promise<EntryRecovery>;
  /** The `Origin` a raw request carried, as its lines arrived. */
  readonly originLines_read: (raw: IncomingMessage) => string | string[] | undefined;
}

/**
 * Loads the door's stores over a porter's options, in the order a start reads them.
 *
 * @param options - The config, the session host, and the seams a test replaces.
 * @returns The stores, loaded.
 */
async function doorStores_load(options: PorterAppOptions): Promise<DoorStores> {
  const { config, host } = options;
  const installed: Record<string, string> = options.installed ?? installed_read();
  const registry: SessionRegistry = new SessionRegistry();
  const creds: CredentialStore = new CredentialStore(config.stateDir);
  const tokens: TokenStore = options.tokens ?? new TokenStore(config.tokensFile, config.tokenDays, undefined, {
    upkeep_failed: (what: string, error: unknown): void => { options.log?.(`the door's token store could not write ${what}: ${error instanceof Error ? error.message : String(error)}; it is written at the next start`); },
  });
  await tokens.load();
  // What the door's cookies are worth: grants the door keeps, so a logout or an hour ends a cookie however well it is signed.
  const grants: GrantStore = options.grants ?? new GrantStore(join(config.stateDir, 'door-grants.json'), config.cookieHours);
  await grants.grants_load();
  if (tokens.legacyNote !== null) options.log?.(tokens.legacyNote);
  if (tokens.skipped.length > 0) options.log?.(`the door's token store holds ${String(tokens.skipped.length)} record(s) of the wrong shape, left out: ${tokens.skipped.join(', ')}`);
  const codes: DeviceCodes = options.codes ?? new DeviceCodes(options.now);
  // The log is called on the options, as every other line of the door's is: a log that is a method keeps its receiver.
  const drops: RenewalDrops = new RenewalDrops(tokens, codes, (line: string): void => { options.log?.(line); });
  const origins: DoorOrigins = config.origins ?? doorOrigins_resolve(undefined, config.port);
  return { options, config, host, installed, registry, creds, tokens, grants, codes, drops, origins };
}

/**
 * Begins a restart of a session, with its stop as the key's one ending under way: a login waits for it
 * and looks afresh, a logout or the sweep comes after it and does not stop the daemon beside it.
 *
 * @param door - The door's stores.
 * @param key - The session key.
 * @param identity - The session.
 * @param user - Its CUBE user.
 * @param why - Why, for the boot's first line.
 */
function sessionRestart_run(door: DoorStores, key: string, identity: string, user: string, why: RestartWhy): void {
  const stopping: Promise<void> | undefined = door.host.restart_begin(identity, user, door.config.cubeUrl, why);
  if (stopping === undefined) {
    // A host that cannot say when its stop is over: what a login learnt before now is still stale.
    door.registry.generation_raise(key);
    return;
  }
  void door.registry.ending_run(key, (): Promise<void> => stopping, 'restart');
}

/**
 * The `Origin` a raw request carried. A request that carried two `Origin` lines arrives here with them joined by a
 * comma, which is no origin.
 *
 * @param raw - The raw request.
 * @returns The header as it arrived, or undefined when there was none.
 */
function originLines_read(raw: IncomingMessage): string | string[] | undefined {
  return raw.headers.origin;
}

/**
 * Sends the refusal of a request that did not come from the door, and logs it.
 *
 * @param door - The door's stores.
 * @param request - The request.
 * @param reply - Its answer.
 * @returns True when it was refused.
 */
async function requestOrigin_refuse(door: DoorStores, request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  const sent: string | string[] | undefined = originLines_read(request.raw);
  if (origin_isDoors(sent, door.origins.origins)) return false;
  door.options.log?.(`refused ${request.method} ${request.routeOptions.url ?? 'an unrouted address'}: ${originRefusal_say(sent, door.origins)}`);
  await reply.code(403).send({ error: originRefusal_say(sent, door.origins) });
  return true;
}

/**
 * Finds where an entry's session answers now, after its berth failed to.
 * A daemon started again since the entry was written (a login that
 * booted a new one, an operator who killed the old one) answers at a new
 * port: the entry moves there. None answering: the entry is forgotten,
 * so the next visit goes to the door rather than to a dead port.
 *
 * @param door - The door's stores.
 * @param entry - The entry whose berth refused.
 * @returns `moved` when the session answers at a new berth, `same` when
 *   the berth on record still answers (the failure was something else),
 *   `gone` when no session is up.
 */
async function sessionEntry_recover(door: DoorStores, entry: SessionEntry): Promise<EntryRecovery> {
  const found: Berth | null = await door.host.find(entry.identity);
  // The answer is of the entry the relay held: one that ended, was replaced (a restart's boot, say) or was
  // confirmed afresh meanwhile is not this answer's to forget or to note over; the browser is sent to look again.
  if (door.registry.get(entry.key) !== entry) return 'moved';
  if (found === null) {
    door.registry.forget(entry.key);
    door.options.log?.(`${entry.user}'s session at ${entry.berth.url} is gone; forgot it`);
    return 'gone';
  }
  if (found.url === entry.berth.url) return 'same';
  door.options.log?.(`${entry.user}'s session moved from ${entry.berth.url} to ${found.url}`);
  door.registry.note(entry.identity, entry.user, found);
  return 'moved';
}

/**
 * Grants a key; the grant is on disk before any cookie names it (the caller publishes it at success).
 *
 * @param door - The door's stores.
 * @param key - The session key granted.
 * @returns The grant, or null when the grants file could not be written (the route answers 503, no cookie).
 */
async function sessionGrant_issue(door: DoorStores, key: string): Promise<DoorGrant | null> {
  try {
    return await door.grants.grant_make(key);
  } catch (error: unknown) {
    door.options.log?.(`could not keep a grant for a login: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/**
 * Loads the door's stores and builds its routes' context over them.
 *
 * @param options - The config, the session host, and the seams a test replaces.
 * @returns The context the routes are registered over.
 *
 * @example
 * ```ts
 * const door: DoorContext = await doorContext_build({ config, host });
 * ```
 */
export async function doorContext_build(options: PorterAppOptions): Promise<DoorContext> {
  const door: DoorStores = await doorStores_load(options);
  const { config, grants, origins } = door;
  // Behind a proxy that ends TLS the socket is plain; a door whose every public name is https is reached by https.
  const cookie_isSecure = (request: FastifyRequest): boolean =>
    request.protocol === 'https' || (origins.named && origins.origins.every((one: string): boolean => one.startsWith('https://')));
  const grant_read = (headers: CookieHeaders): GrantNamed | null => {
    const named: GrantNamed | null = cookieGrant_read(headers.cookie, config.secret, config.cookieName ?? DOOR_COOKIE);
    return named !== null && grants.grant_admits(named.id, named.key) ? named : null;
  };
  return {
    ...door,
    restart_run: (key: string, identity: string, user: string, why: RestartWhy): void => { sessionRestart_run(door, key, identity, user, why); },
    requestGrant_read: (headers: CookieHeaders): GrantNamed | null => grant_read(headers),
    requestKey_read: (request: FastifyRequest): string | null => grant_read(request.headers)?.key ?? null,
    grant_issue: (key: string): Promise<DoorGrant | null> => sessionGrant_issue(door, key),
    grant_publish: (request: FastifyRequest, reply: FastifyReply, key: string, grant: DoorGrant): void => {
      void reply.setCookie(DOOR_COOKIE, grantCookie_value(key, grant.id), doorCookie_options(config.cookieHours, cookie_isSecure(request)));
    },
    cookie_isSecure: (request: FastifyRequest): boolean => cookie_isSecure(request),
    elsewhere_refuse: (request: FastifyRequest, reply: FastifyReply): Promise<boolean> => requestOrigin_refuse(door, request, reply),
    entry_recover: (entry: SessionEntry): Promise<EntryRecovery> => sessionEntry_recover(door, entry),
    originLines_read: (raw: IncomingMessage): string | string[] | undefined => originLines_read(raw),
  };
}
