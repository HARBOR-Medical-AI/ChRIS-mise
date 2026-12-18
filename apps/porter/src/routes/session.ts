/**
 * @file What a browser asks of the session its cookie names: a restart, a switch, a logout.
 *
 * - `POST /restart` — the cookie's own session restarts: the old daemon is left the cause and ended, a fresh one
 *   boots on the login it saved, and the browser follows the boot on the greeter (no password asked again).
 * - `POST /switch` — the switch between a person's sessions: their ChRIS one, which the login made, and their
 *   stratus one, started on the credentials filed under their ChRIS identity (docs/stratus.adoc, D14).
 * - `POST /logout` — the cookie's grant ends; the session lives on, or, on a door that ends sessions at logout,
 *   its berth stops (its volumes stay).
 *
 * Key components:
 * - sessionRoutes_register: registers the three routes.
 *
 * Typical usage:
 * ```ts
 * sessionRoutes_register(app, door);
 * ```
 *
 * Dependencies: the door's grants and registry (through the context); the session host, which restarts, starts and
 * stops berths; zod for the switch's body.
 *
 * @module
 */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import { DOOR_COOKIE, doorCookie_options } from '../door.js';
import { grantCookie_value, type DoorGrant, type GrantNamed, type GrantRevocation } from '../grants.js';
import { identity_isStratus, owner_extract, stratusIdentity_derive, user_extract, type Berth, type StratusCredentials } from '../host/sessionHost.js';
import type { DisplacedLife, SessionEntry } from '../registry.js';
import { berth_behind } from '../versions.js';
import type { DoorContext } from './context.js';
import { cookieGrant_read, request_wantsJson } from './doorRequest.js';

/** What a logout saw of its session when it arrived: whose berth it may stop. */
interface LogoutArrival {
  /** The session key. */
  key: string;
  /** The life that stood (`SessionRegistry.life_get`), booting or up, or null when none was recorded. */
  life: number | null;
  /** The berth that life's boot was to replace (a restart under way), or null. */
  displaced: DisplacedLife | null;
}

/** What moving a switch's grant came to: moved, gone (signed out meanwhile), or unkept (the write failed). */
type GrantMove = 'moved' | 'gone' | 'unkept';

/** A switch under way: its request, the grant it came with, and whose sessions it moves between. */
interface SwitchAsk {
  /** The request. */
  readonly request: FastifyRequest;
  /** Its answer. */
  readonly reply: FastifyReply;
  /** The grant the cookie came with. */
  readonly held: GrantNamed;
  /** The person's ChRIS identity. */
  readonly owner: string;
  /** Their CUBE user. */
  readonly user: string;
}

/** What a switch asks for. */
const switchSchema = z.object({ to: z.enum(['stratus', 'chris']), cloud: z.literal('oci').optional(), spend: z.boolean().optional() });

/**
 * Answers a restart under way: JSON names the greet, a browser is sent to it.
 *
 * @param reply - The restart's answer.
 * @param key - The session key.
 * @param wantsJson - Whether the request would rather be answered in JSON.
 * @returns The answer.
 */
function restarting_answer(reply: FastifyReply, key: string, wantsJson: boolean): unknown {
  return wantsJson ? { key, greet: `/greet/${key}`, state: 'restarting' } : reply.redirect(`/greet/${key}`, 303);
}

/**
 * Restarts the session the cookie names.
 *
 * @param door - The door's context.
 * @param request - The request.
 * @param reply - Its answer.
 * @returns The answer: the greet to follow, or a refusal.
 */
async function restart_answer(door: DoorContext, request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const { registry, host, config, creds, options } = door;
  const wantsJson: boolean = request_wantsJson(request);
  const key: string | null = door.requestKey_read(request);
  // An ending of this session that is under way (the sweep's, a logout's) is waited for, and the session
  // is read after it: a restart does not begin a second stop beside the first.
  if (key !== null) await registry.eviction_wait(key);
  const entry: SessionEntry | null = key !== null ? registry.get(key) : null;
  if (key !== null && entry === null && registry.identity_find(key) !== null) {
    // Already restarting (or booting): a second press joins that boot.
    return restarting_answer(reply, key, wantsJson);
  }
  if (key === null || entry === null) {
    return wantsJson ? reply.code(401).send({ error: 'this browser holds no session to restart' }) : reply.redirect('/login', 303);
  }
  // Pending from here: the mount refuses until the fresh berth answers,
  // rather than proxying to a daemon on its way out.
  registry.pending_note(entry.identity, entry.user);
  if (identity_isStratus(entry.identity)) {
    // A stratus session restarts on its owner's credentials, on the tier it had, with the same door to be raised at
    // (a restart without the door left the session READ with no way up: TEAR DOWN · REFUSED, 2026-11-03).
    const filed: StratusCredentials | null = creds.stratusCreds_find(owner_extract(entry.identity));
    if (filed === null) return wantsJson ? reply.code(404).send({ error: 'no OCI credentials are filed for this session any more' }) : reply.redirect('/login', 303);
    host.stratus_begin(entry.identity, filed, host.stratus_armed(entry.identity) === true, true, { cubeUrl: config.cubeUrl, user: entry.user });
    options.log?.(`restarting ${entry.user}'s stratus session, asked from their browser`);
    return restarting_answer(reply, key, wantsJson);
  }
  door.restart_run(entry.key, entry.identity, entry.user, { kind: 'asked' });
  options.log?.(`restarting ${entry.user}'s session, asked from their browser`);
  return restarting_answer(reply, key, wantsJson);
}

/**
 * Moves a switch's cookie to the session switched to. The cookie moves only if the grant it came with still stands
 * once the switch has done its waiting: the old grant is consumed and the new one made in one step, so a logout
 * meanwhile wins, and the connections opened under the old grant are closed.
 *
 * @param door - The door's context.
 * @param ask - The switch.
 * @param to - The session key switched to.
 * @returns `moved`, `gone` (signed out meanwhile) or `unkept` (the grant could not be written).
 */
async function grant_moveTo(door: DoorContext, ask: SwitchAsk, to: string): Promise<GrantMove> {
  let moved: DoorGrant | null;
  try {
    moved = await door.grants.grant_move(ask.held.id, to);
  } catch (error: unknown) {
    door.options.log?.(`could not keep a grant for a switch: ${error instanceof Error ? error.message : String(error)}`);
    return 'unkept';
  }
  if (moved === null) return 'gone';
  void ask.reply.setCookie(DOOR_COOKIE, grantCookie_value(to, moved.id), doorCookie_options(door.config.cookieHours, door.cookie_isSecure(ask.request)));
  return 'moved';
}

/**
 * Answers a switch whose cookie did not move.
 *
 * @param reply - The switch's answer.
 * @param outcome - Why it did not move.
 * @returns The refusal sent.
 */
function unmoved_answer(reply: FastifyReply, outcome: 'gone' | 'unkept'): unknown {
  return outcome === 'gone'
    ? reply.code(401).send({ error: 'this browser was signed out while it switched: log in again' })
    : reply.code(503).send({ error: 'the door could not keep your switch; try again' });
}

/**
 * Switches back to the person's ChRIS session, which must be running.
 *
 * @param door - The door's context.
 * @param ask - The switch.
 * @returns The answer.
 */
async function chrisSwitch_run(door: DoorContext, ask: SwitchAsk): Promise<unknown> {
  const { owner, user, reply } = ask;
  const found: Berth | null = await door.host.find(owner);
  if (found === null) return reply.code(409).send({ error: `${user}'s ChRIS session is not running: log in again` });
  const back: string = door.registry.key_derive(owner);
  const outcome: GrantMove = await grant_moveTo(door, ask, back);
  if (outcome !== 'moved') return unmoved_answer(reply, outcome);
  door.registry.note(owner, user, found);
  return { key: back, mount: `/s/${back}/`, state: 'attached' };
}

/**
 * Switches to the person's stratus session, started on the credentials filed under their ChRIS identity.
 *
 * @param door - The door's context.
 * @param ask - The switch.
 * @param spend - Whether the tasks tier (spending) is asked for.
 * @returns The answer.
 */
async function stratusSwitch_run(door: DoorContext, ask: SwitchAsk, spend: boolean): Promise<unknown> {
  const { host, registry, creds, config, options } = door;
  const { owner, user, reply } = ask;
  // A door that cannot start a stratus session says so here, before the
  // cookie moves: moving it to a session that then fails left the person
  // on a failed greet with their ChRIS session's cookie gone.
  const refusal: string | null = host.stratus_refusal();
  if (refusal !== null) return reply.code(409).send({ error: refusal });
  const filed: StratusCredentials | null = creds.stratusCreds_find(owner);
  if (filed === null) {
    return reply.code(404).send({ error: `no OCI credentials are filed for ${user} on this host. The host's operator files an existing key with porter --creds ${user} --oci <config>; connecting a new key from here is not built yet` });
  }
  const session: string = stratusIdentity_derive(owner);
  const to: string = registry.key_derive(session);
  const found: Berth | null = await host.find(session);
  const armed: boolean | null = host.stratus_armed(session);
  const outcome: GrantMove = await grant_moveTo(door, ask, to);
  if (outcome !== 'moved') return unmoved_answer(reply, outcome);
  // A session up on the tier asked for is joined; one asked to change tier
  // is ended and started again. One whose tier this porter never knew (it
  // was adopted) is joined read-only and restarted only when spending is asked.
  if (found !== null && (armed === spend || (armed === null && !spend))) {
    // As at the door: a switch never lands on a kernel older than this porter ships. A stratus
    // daemon left up across a release is ended and started again on the tier it had; its jobs
    // go on (the runner resumes them) and its state is kept.
    const behind: string[] = berth_behind(found, door.installed);
    if (behind.length > 0) {
      options.log?.(`restarting ${user}'s stratus session for the new release (${behind.join(', ')})`);
      registry.pending_note(session, user);
      host.stratus_begin(session, filed, armed ?? spend, true, { cubeUrl: config.cubeUrl, user });
      return { key: to, mount: `/s/${to}/`, greet: `/greet/${to}`, state: 'starting' };
    }
    registry.note(session, user, found);
    return { key: to, mount: `/s/${to}/`, state: 'attached' };
  }
  registry.pending_note(session, user);
  host.stratus_begin(session, filed, spend, found !== null, { cubeUrl: config.cubeUrl, user });
  options.log?.(`starting ${user}'s stratus session${spend ? ' with the tasks tier' : ', read-only'}`);
  return { key: to, mount: `/s/${to}/`, greet: `/greet/${to}`, state: 'starting' };
}

/**
 * Switches the cookie's person between their sessions. One cookie, one person: the cookie moves to the session
 * switched to, and nothing here lets one person reach another's.
 *
 * @param door - The door's context.
 * @param request - The request.
 * @param reply - Its answer.
 * @returns The answer.
 */
async function switch_answer(door: DoorContext, request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const held: GrantNamed | null = door.requestGrant_read(request.headers);
  const identity: string | null = held !== null ? door.registry.identity_find(held.key) : null;
  if (held === null || identity === null) return reply.code(401).send({ error: 'this browser holds no session: log in first' });
  const parsed = switchSchema.safeParse(request.body ?? {});
  if (!parsed.success) return reply.code(400).send({ error: 'switch wants {to: "stratus" | "chris", cloud?: "oci", spend?: boolean}' });
  const ask: SwitchAsk = { request, reply, held, owner: owner_extract(identity), user: user_extract(identity) };
  if (parsed.data.to === 'chris') return chrisSwitch_run(door, ask);
  return stratusSwitch_run(door, ask, parsed.data.spend === true);
}

/**
 * Whether what stands under a logout's key now is what the logout may stop, by when it arrived:
 *
 * - the life it came to, booting or up: a boot it arrived during is stopped in whatever berth it leaves running;
 * - it came during a restart whose stop failed, and the berth before is found again with its own life back;
 * - it came to a berth that a restart has since begun to replace, the outcome not yet seen: the host says what is
 *   up, and only that very berth (its address and attach token) is the logout's.
 *
 * Anything begun in its place since (a replacement the restart made, another login's boot) is not.
 *
 * @param door - The door's context.
 * @param arrival - What the logout saw when it arrived.
 * @param identity - The session.
 * @returns True when the logout may stop what stands.
 */
async function arrival_stands(door: DoorContext, arrival: LogoutArrival, identity: string): Promise<boolean> {
  const { registry, host } = door;
  const now: number | null = registry.life_get(arrival.key);
  if (now === null || arrival.life === null) return false;
  if (now === arrival.life) return true;
  if (arrival.displaced !== null && now === arrival.displaced.life) return true;
  const displaced: DisplacedLife | null = registry.displaced_get(arrival.key);
  if (displaced === null || displaced.life !== arrival.life) return false;
  // The host must say: a launcher that cannot is a stop not made, said as one, not a berth found gone.
  const up: Berth | null = host.berthUp_read !== undefined ? await host.berthUp_read(identity) : await host.find(identity);
  return up !== null && up.url === displaced.berth.url && up.token === displaced.berth.token;
}

/**
 * Stops the berth of a session that is logging out, as the key's one ending under way: a login that
 * arrives meanwhile waits for it, the sweep claims nothing, and a restart comes before or after it.
 *
 * @param door - The door's context.
 * @param arrival - What the logout saw when it arrived.
 * @param identity - The session.
 * @returns Null when the stop went through (or there was nothing to stop); otherwise why the berth was not stopped.
 */
async function logout_stop(door: DoorContext, arrival: LogoutArrival, identity: string): Promise<string | null> {
  const { registry, host, options } = door;
  const key: string = arrival.key;
  try {
    // The ending can wait its turn behind another (a restart): what the logout may stop is asked as it begins,
    // and the life it ended is retired before the next in line begins, so that one asks about what is left.
    const ended: boolean = await registry.ending_run(key, async (): Promise<boolean> => {
      if (!(await arrival_stands(door, arrival, identity))) return false;
      const was: number | null = registry.life_get(key);
      const displaced: DisplacedLife | null = registry.displaced_get(key);
      const stopped: boolean = await host.evict(identity, 'end');
      // The life that was ended is retired, a boot as much as a berth, and only that one: a restart or a login
      // waiting on this stop then finds no session to act on, and a session begun since is another's to keep.
      // A failed restart's original, found again while the stop ran, is the berth just stopped: retired too.
      const now: number | null = registry.life_get(key);
      if (now !== null && (now === was || now === displaced?.life)) registry.forget(key);
      return stopped;
    });
    options.log?.(`${user_extract(identity)} logged out${ended ? '; their berth stopped, its volumes kept' : ''}`);
    return null;
  } catch (error: unknown) {
    // A berth that could not be stopped is said as that, not passed over as if there had been none.
    const reason: string = error instanceof Error ? error.message : String(error);
    options.log?.(`${user_extract(identity)} logged out; their berth could not be stopped: ${reason}`);
    return reason;
  }
}

/**
 * Stops a logging-out session's berth, on a door that stops berths.
 *
 * @param door - The door's context.
 * @param arrival - What the logout saw when it arrived.
 * @returns Why the berth was not stopped, or null.
 */
async function logout_berthStop(door: DoorContext, arrival: LogoutArrival): Promise<string | null> {
  const identity: string | null = door.options.logoutEnds === true ? door.registry.identity_find(arrival.key) : null;
  return identity === null ? null : await logout_stop(door, arrival, identity);
}

/**
 * Logs the cookie out: its grant ends, and on a door that starts berths the person's berth stops; its volumes, and
 * so their home, stay. The person is logged out of the door either way.
 *
 * @param door - The door's context.
 * @param request - The request.
 * @param reply - Its answer.
 * @returns The answer.
 */
async function logout_answer(door: DoorContext, request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const { grants, registry, config, options } = door;
  // Any cookie this door signed may ask, admitted or not: a logout whose write failed is asked again by the same cookie.
  const held: GrantNamed | null = cookieGrant_read(request.headers.cookie, config.secret);
  if (held === null) {
    void reply.clearCookie(DOOR_COOKIE, { path: '/' });
    return request_wantsJson(request) ? { ok: true } : reply.redirect('/login', 303);
  }
  // What stands under the key as the logout arrives is what it may stop; a grant past its hour stops nothing.
  const arrival: LogoutArrival | null = grants.grant_admits(held.id, held.key) ? { key: held.key, life: registry.life_get(held.key), displaced: registry.displaced_get(held.key) } : null;
  // The grant ends first: this cookie lets nobody in from now on, and what was opened under it is closed. Of
  // every request that ends or moves it, one is told it decided that, whether or not its write went through.
  const revoked: GrantRevocation = await grants.grant_revoke(held.id);
  // A switch moved this browser's grant first: the cookie it holds now is the switch's, and stays.
  if (revoked.outcome === 'moved') return reply.code(409).send({ error: 'this browser switched session while it logged out; log out again' });
  // The berth is stopped by the one request that ended the grant, in that request, write or no write.
  const unstopped: string | null = revoked.decided && arrival !== null ? await logout_berthStop(door, arrival) : null;
  const berthSaid: Record<string, string> = unstopped === null ? {} : { berth: 'not stopped', reason: unstopped };
  if (revoked.unwritten !== null) {
    options.log?.(`a logout could not be written: ${revoked.unwritten.message}; the cookie is refused here meanwhile`);
    return reply.code(503).send({ error: 'the door could not record your logout; it refuses this browser meanwhile; log out again', ...berthSaid });
  }
  // A cookie whose grant this door no longer held (after a restart, or a second switch) is left as the browser
  // holds it: it may be the cookie a switch set since.
  if (revoked.outcome === 'ended') void reply.clearCookie(DOOR_COOKIE, { path: '/' });
  if (!request_wantsJson(request)) return reply.redirect('/login', 303);
  return { ok: true, ...berthSaid };
}

/**
 * Registers `POST /restart`, `POST /switch` and `POST /logout`.
 *
 * @param app - The application.
 * @param door - The door's context.
 *
 * @example
 * ```ts
 * sessionRoutes_register(app, door);
 * ```
 */
export function sessionRoutes_register(app: FastifyInstance, door: DoorContext): void {
  // A session restarted by its own operator: the old daemon is left the
  // cause and ended, a fresh one boots on the login it saved, and the browser follows
  // the boot on the greeter and comes back in. The cookie names the session,
  // and the only session it can name is its own.
  app.post('/restart', (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => restart_answer(door, request, reply));
  // The switch between a person's sessions: their ChRIS one, which the
  // login made, and their stratus one, started on the credentials filed
  // under their ChRIS identity (docs/stratus.adoc, D14).
  app.post('/switch', (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => switch_answer(door, request, reply));
  app.post('/logout', (request: FastifyRequest, reply: FastifyReply): Promise<unknown> => logout_answer(door, request, reply));
}
