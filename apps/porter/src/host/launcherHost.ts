/**
 * @file Sessions as berths (docs/dev-bastion.adoc, stand-in): porter asks
 * the berth launcher for a user's berth instead of starting a calypso
 * beside itself, and shows the berth's calypso through the same door. The
 * launcher alone holds the container engine; porter holds a secret it
 * carries and the user's CUBE token, which it hands over once per login.
 *
 * Behind a switch (`PORTER_BERTHS=launcher`): a porter without it starts
 * sessions as it always has.
 *
 * @module
 */
import { request as httpRequest, type ClientRequest, type IncomingMessage } from 'node:http';
import { identity_normalise, type Berth } from '@fnndsc/calypso/berth';
import { restartLine_render, type BerthAccess, type BootLine, type BootListener, type BootReport, type RestartWhy, type SessionHost, type SessionSighting } from './sessionHost.js';
import { bootLine_note, type BootBook } from './bootLines.js';

/** How long the launcher has to answer a read, in ms. */
const LAUNCHER_ANSWER_MS: number = 10_000;
/** How long it has to answer a start or a stop, which wait on a berth to boot or to end, in ms. */
const LAUNCHER_START_MS: number = 300_000;

/** A berth as the launcher answers it. */
interface LauncherBerth {
  identity: string;
  user: string;
  state: 'running' | 'stopped';
  url: string | null;
  token: string | null;
  /** Why a running berth's address could not be read, when it could not. */
  unread?: string;
}

/** How porter reaches the launcher: its socket or loopback address, and the secret every call carries. */
export interface LauncherReach {
  /** A unix socket path, `127.0.0.1:<port>`, or a cluster service's `<host>:<port>`. */
  readonly listen: string;
  readonly secret: string;
}

/**
 * The launcher's host and port: loopback, or a service of the cluster porter
 * and the launcher are both in (`<name>.<namespace>.svc`), and no other host,
 * since the call carries a person's token over plain HTTP.
 *
 * @param listen - Where the launcher answers.
 * @returns The match, host first; null for a socket's path.
 *
 * @example
 * ```ts
 * launcherAddress_parse('berth-launcher.chris-berths.svc:4191')?.[2]; // '4191'
 * ```
 */
export function launcherAddress_parse(listen: string): RegExpExecArray | null {
  return /^(127\.0\.0\.1|localhost|::1|[a-z0-9-]+\.[a-z0-9-]+\.svc):(\d+)$/.exec(listen);
}

/** How a CUBE user's id is read with their token; a test gives its own. */
export type CubeUserRead = (cubeUrl: string, token: string) => Promise<number>;

/**
 * The CUBE id of the token's user: the `user` link of the API's root names it (`…/users/<id>/`).
 * A redirect is not followed, so the token goes to the one CUBE and nowhere
 * it points (as `cubeAdmin_check` asks); it counts as CUBE not saying.
 *
 * @param cubeUrl - The CUBE API base.
 * @param token - The user's token.
 * @returns The id.
 * @throws {Error} When CUBE does not say, or answers with a redirect.
 */
export const cubeUserId_read: CubeUserRead = async (cubeUrl: string, token: string): Promise<number> => {
  const answer: Response = await fetch(cubeUrl, { headers: { Authorization: `Token ${token}`, Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  if (answer.type === 'opaqueredirect' || (answer.status >= 300 && answer.status < 400)) {
    await answer.body?.cancel().catch((): void => undefined);
    throw new Error(`CUBE answered the user's own record with a redirect (HTTP ${String(answer.status)}), which was not followed`);
  }
  if (!answer.ok) throw new Error(`CUBE answered ${answer.status} for the user's own record`);
  const body: unknown = await answer.json();
  const link: unknown = typeof body === 'object' && body !== null ? (body as { collection_links?: { user?: unknown } }).collection_links?.user : undefined;
  const id: RegExpExecArray | null = typeof link === 'string' ? /\/users\/(\d+)\/?$/.exec(link) : null;
  if (id === null) throw new Error('CUBE did not say who the token is');
  return Number(id[1]);
};

/**
 * Splits a session identity into its user and CUBE.
 *
 * @param identity - `<user>@<cube url>`.
 * @returns The two, or null when it is not one.
 */
export function identity_split(identity: string): { user: string; cubeUrl: string } | null {
  const at: number = identity.search(/@https?:\/\//);
  return at <= 0 ? null : { user: identity.slice(0, at), cubeUrl: identity.slice(at + 1) };
}

/**
 * One call to the launcher.
 *
 * @param reach - Where it is and the secret.
 * @param method - The HTTP method.
 * @param path - The path and query.
 * @param body - The JSON body, when there is one.
 * @param timeoutMs - How long the launcher has to answer in all, in ms; a start waits on a berth, so a caller that starts one gives longer.
 * @param onLine - Told each line of a streamed answer (`application/x-ndjson`: lines, then `{answer}`), as it comes;
 *   a plain answer tells it nothing.
 * @returns The status and the parsed body.
 * @throws {Error} When the launcher does not answer in time, or cannot be reached.
 */
export function launcher_call(reach: LauncherReach, method: string, path: string, body?: unknown, timeoutMs: number = LAUNCHER_ANSWER_MS, onLine?: (line: string, channel: 'out' | 'err') => void): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve: (answer: { status: number; body: Record<string, unknown> }) => void, reject: (error: Error) => void): void => {
    const payload: string | null = body === undefined ? null : JSON.stringify(body);
    const hostPort: RegExpExecArray | null = launcherAddress_parse(reach.listen);
    const headers: Record<string, string | number> = { Authorization: `Bearer ${reach.secret}`, ...(payload !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}) };
    const req: ClientRequest = httpRequest({
      ...(hostPort !== null ? { host: hostPort[1], port: Number(hostPort[2]) } : { socketPath: reach.listen }),
      method, path, headers,
    }, (res: IncomingMessage): void => {
      // An answer that breaks off (the launcher gone, the connection dropped) settles the call: a response
      // can fail or close without ever ending, and nothing else would say so. One that is cut short is not
      // an answer, whatever of it arrived. (A call already answered is settled, and these change nothing.)
      const cut = new Error('the berth launcher\'s answer broke off before it was whole');
      res.on('error', (): void => { reject(cut); });
      res.on('aborted', (): void => { reject(cut); });
      res.on('close', (): void => { if (!res.complete) reject(cut); });
      if ((res.headers['content-type'] ?? '').startsWith('application/x-ndjson')) { answerStream_read(res, resolve, reject, onLine); return; }
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer): void => { chunks.push(chunk); });
      res.on('end', (): void => {
        if (!res.complete) { reject(cut); return; }
        let parsed: unknown = {};
        try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf-8')); } catch { parsed = {}; }
        resolve({ status: res.statusCode ?? 0, body: typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : {} });
      });
    });
    const timer: NodeJS.Timeout = setTimeout((): void => { req.destroy(new Error(`the berth launcher did not answer in ${Math.round(timeoutMs / 1000)} s`)); }, timeoutMs);
    req.on('close', (): void => { clearTimeout(timer); });
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

/**
 * Reads a streamed answer: each `{line, channel}` told as it comes, then the `{answer}` that ends it.
 *
 * @param res - The response.
 * @param resolve - Given the answer.
 * @param reject - Given a stream that ended with no answer.
 * @param onLine - Told each line.
 */
function answerStream_read(
  res: IncomingMessage,
  resolve: (answer: { status: number; body: Record<string, unknown> }) => void,
  reject: (error: Error) => void,
  onLine?: (line: string, channel: 'out' | 'err') => void,
): void {
  let buffered: string = '';
  let answered: boolean = false;
  const record_take = (text: string): void => {
    if (text.trim() === '') return;
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { return; }
    if (typeof parsed !== 'object' || parsed === null) return;
    const one: Record<string, unknown> = parsed as Record<string, unknown>;
    if (typeof one['line'] === 'string') { onLine?.(one['line'], one['channel'] === 'err' ? 'err' : 'out'); return; }
    const answer: unknown = one['answer'];
    if (typeof answer === 'object' && answer !== null) {
      const status: unknown = (answer as Record<string, unknown>)['status'];
      const answerBody: unknown = (answer as Record<string, unknown>)['body'];
      answered = true;
      resolve({ status: typeof status === 'number' ? status : 0, body: typeof answerBody === 'object' && answerBody !== null ? answerBody as Record<string, unknown> : {} });
    }
  };
  res.setEncoding('utf-8');
  res.on('data', (chunk: string): void => {
    buffered += chunk;
    let cut: number = buffered.indexOf('\n');
    while (cut !== -1) {
      record_take(buffered.slice(0, cut));
      buffered = buffered.slice(cut + 1);
      cut = buffered.indexOf('\n');
    }
  });
  res.on('end', (): void => {
    record_take(buffered);
    if (!answered) reject(new Error('the berth launcher ended its answer without one'));
  });
}

/** A boot as this host keeps it: its lines, its state, who follows. */
interface BootRecord extends BootBook {
  state: 'booting' | 'ready' | 'failed';
  reason?: string;
}

/** Sessions as berths the launcher starts. */
export class LauncherHost implements SessionHost {
  private readonly reach: LauncherReach;
  private readonly userId_read: CubeUserRead;
  private readonly boots: Map<string, BootRecord> = new Map();

  /**
   * @param reach - Where the launcher is, and the secret.
   * @param userId_read - How a token's CUBE id is read.
   */
  constructor(reach: LauncherReach, userId_read: CubeUserRead = cubeUserId_read) {
    // A unix socket's path is at most 107 bytes; a longer one fails at the first call, far from its cause.
    if (launcherAddress_parse(reach.listen) === null && Buffer.byteLength(reach.listen) > 100) throw new Error(`${reach.listen}: a socket path longer than 100 bytes; give the launcher a shorter one`);
    this.reach = reach;
    this.userId_read = userId_read;
  }

  /**
   * A launcher berth as porter's.
   *
   * @param berth - The launcher's answer.
   * @returns The berth, or null when it is not running.
   */
  private static berth_take(berth: LauncherBerth): Berth | null {
    return berth.state === 'running' && berth.url !== null && berth.token !== null ? { identity: berth.identity, url: berth.url, token: berth.token } : null;
  }

  /** @inheritdoc */
  public async sessions_adopt(): Promise<SessionSighting[]> {
    const answer = await launcher_call(this.reach, 'GET', '/berths/status');
    const berths: LauncherBerth[] = Array.isArray(answer.body['berths']) ? answer.body['berths'] as LauncherBerth[] : [];
    return berths.flatMap((one: LauncherBerth): SessionSighting[] => {
      const berth: Berth | null = LauncherHost.berth_take(one);
      return berth === null ? [] : [{ identity: one.identity, berth, alive: true }];
    });
  }

  /** @inheritdoc */
  public async access_read(cubeUrl: string): Promise<BerthAccess[]> {
    const answer = await launcher_call(this.reach, 'GET', `/berths/access?cubeUrl=${encodeURIComponent(cubeUrl)}`);
    if (answer.status !== 200) throw new Error(typeof answer.body['error'] === 'string' ? answer.body['error'] : `the launcher answered ${answer.status}`);
    return Array.isArray(answer.body['berths']) ? answer.body['berths'] as BerthAccess[] : [];
  }

  /** @inheritdoc */
  public async find(identity: string): Promise<Berth | null> {
    const who = identity_split(identity);
    if (who === null) return null;
    const answer = await launcher_call(this.reach, 'GET', `/berths/status?user=${encodeURIComponent(who.user)}&cubeUrl=${encodeURIComponent(who.cubeUrl)}`);
    const berths: LauncherBerth[] = Array.isArray(answer.body['berths']) ? answer.body['berths'] as LauncherBerth[] : [];
    // A running row of theirs is the one, wherever it comes in the list (a stopped legacy container may come first).
    const own: LauncherBerth | undefined = berths.find((one: LauncherBerth): boolean => one.identity === identity && one.state === 'running') ?? berths.find((one: LauncherBerth): boolean => one.identity === identity);
    return own === undefined ? null : LauncherHost.berth_take(own);
  }

  /** @inheritdoc */
  public async berthUp_read(identity: string): Promise<Berth | null> {
    const who = identity_split(identity);
    if (who === null) return null;
    const answer = await launcher_call(this.reach, 'GET', `/berths/status?user=${encodeURIComponent(who.user)}&cubeUrl=${encodeURIComponent(who.cubeUrl)}`);
    // An answer that is not a list of berths says nothing about which is up: it is not "none is".
    if (answer.status !== 200 || !Array.isArray(answer.body['berths'])) throw new Error(`the launcher could not say which berth is up (it answered ${String(answer.status)})`);
    const berths: LauncherBerth[] = answer.body['berths'] as LauncherBerth[];
    // Any running row of theirs counts, whatever order the rows come in, and one running container that says
    // whose it is not could be theirs; two running of theirs, or one whose address is unread, is not one answer.
    const running: LauncherBerth[] = berths.filter((one: LauncherBerth): boolean => one.state === 'running' && (one.identity === identity || one.identity === ''));
    const unsure: LauncherBerth | undefined = running.find((one: LauncherBerth): boolean => one.identity === '' || one.url === null || one.token === null);
    if (unsure !== undefined) throw new Error(`the launcher could not say which berth is up: ${typeof unsure.unread === 'string' ? unsure.unread : 'its address is unread'}`);
    if (running.length > 1) throw new Error('the launcher could not say which berth is up: more than one runs for this identity');
    const up: LauncherBerth | undefined = running[0];
    return up === undefined ? null : LauncherHost.berth_take(up);
  }

  /** @inheritdoc */
  public async spawn(identity: string, user: string, cubeUrl: string, token: string): Promise<Berth> {
    return this.boot_run(identity, user, cubeUrl, token, null);
  }

  /** @inheritdoc */
  public spawn_begin(identity: string, user: string, cubeUrl: string, token: string): void {
    void this.boot_run(identity, user, cubeUrl, token, null).catch((): void => undefined);
  }

  /**
   * A new login's token for a berth already running: the launcher rewrites
   * its token file, and the session reads it at its next start.
   *
   * @param identity - The identity.
   * @param user - The CUBE user.
   * @param cubeUrl - The CUBE.
   * @param token - The new token.
   */
  public async token_renew(identity: string, user: string, cubeUrl: string, token: string): Promise<void> {
    const uid: number = await this.userId_read(cubeUrl, token);
    await launcher_call(this.reach, 'POST', '/berths/start', { user, uid, gid: uid, cubeUrl, token }, LAUNCHER_START_MS);
  }

  /** @inheritdoc */
  public boot_follow(identity: string, listener: BootListener): { report: BootReport; release: () => void } | null {
    const record: BootRecord | undefined = this.boots.get(identity);
    if (record === undefined) return null;
    const report: BootReport = { lines: [...record.lines], state: record.state, ...(record.reason !== undefined ? { reason: record.reason } : {}) };
    if (record.state === 'booting') record.listeners.add(listener);
    return { report, release: (): void => { record.listeners.delete(listener); } };
  }

  /** @inheritdoc */
  public stratus_begin(identity: string): void {
    const record: BootRecord = this.record_open(identity);
    this.boot_end(record, 'failed', 'a stratus session is not offered on a door that starts berths');
  }

  /** @inheritdoc */
  public stratus_armed(): boolean | null {
    return null;
  }

  /** @inheritdoc */
  public stratus_refusal(): string | null {
    return 'this door starts berths, and a cloud session is not offered on one yet; enter your cloud session through a porter that runs sessions on its host (pangea)';
  }

  /** @inheritdoc */
  public async evict(identity: string, cause: 'restart' | 'end' = 'end'): Promise<boolean> {
    const who = identity_split(identity);
    if (who === null) return false;
    const answer = await launcher_call(this.reach, 'POST', '/berths/stop', { user: who.user, cubeUrl: who.cubeUrl, ...(cause === 'restart' ? { restart: true } : {}) }, LAUNCHER_START_MS);
    // A stop the launcher (or Docker behind it) refused or failed is a failure, not "nothing was running":
    // the berth may still be there, and whoever asked must not go on as if it were gone.
    if (answer.status !== 200) {
      throw new Error(typeof answer.body['error'] === 'string' ? `the berth was not stopped: ${answer.body['error']}` : `the berth was not stopped: the launcher answered ${String(answer.status)}`);
    }
    // An answer that does not say is not "nothing was running".
    if (typeof answer.body['stopped'] !== 'boolean') throw new Error('the berth was not stopped: the launcher did not say whether it stopped one');
    return answer.body['stopped'];
  }

  /** @inheritdoc */
  public restart_begin(identity: string, user: string, cubeUrl: string, why: RestartWhy = { kind: 'asked' }): Promise<void> {
    let stop_settle: () => void = (): void => undefined;
    const stopped: Promise<void> = new Promise<void>((resolve: () => void): void => { stop_settle = resolve; });
    // The boot's record stands before the old berth is touched: a greeter that asks from here on follows
    // this boot, and a login is not handed the berth that is being stopped.
    const record: BootRecord = this.record_open(identity);
    this.line_add(record, restartLine_render(why));
    void (async (): Promise<void> => {
      if (why.kind !== 'saved-login') {
        try {
          await this.evict(identity, 'restart');
        } catch (error: unknown) {
          // The old berth could not be stopped: no second one is started beside it.
          const reason: string = error instanceof Error ? error.message : String(error);
          this.line_add(record, `[FAIL]    Berth        ${reason}`);
          this.boot_end(record, 'failed', reason);
          return;
        }
      }
      await this.boot_run(identity, user, cubeUrl, null, null, record);
    })().catch((): void => undefined).finally((): void => { stop_settle(); });
    // On this host the whole restart is the session's one ending under way, the start included: the
    // launcher holds the login for the start it is making, so a logout that came between the stop and the
    // start would find no berth, report it gone, and leave the one about to be made. It comes after.
    return stopped;
  }

  /**
   * A boot: the user's CUBE id read with their token, the launcher asked, each step a line.
   *
   * @param identity - The identity.
   * @param user - The CUBE user.
   * @param cubeUrl - The CUBE.
   * @param token - The token, or null for the one the launcher holds.
   * @param first - A first line, for a restart.
   * @param opened - The boot's record, when the caller has already opened it.
   * @returns The berth.
   */
  private async boot_run(identity: string, user: string, cubeUrl: string, token: string | null, first: string | null, opened: BootRecord | null = null): Promise<Berth> {
    const record: BootRecord = opened ?? this.record_open(identity);
    if (first !== null) this.line_add(record, first);
    try {
      if (identity !== identity_normalise(user, cubeUrl)) throw new Error('the identity is not the user\'s at this CUBE');
      let uid: number | null = null;
      if (token !== null) {
        uid = await this.userId_read(cubeUrl, token);
        this.line_add(record, `[ OK ]    Identity     ${user} is CUBE user ${uid}`);
      }
      this.line_add(record, `[PENDING] Berth        starting ${user}'s berth`);
      // No cohort: it selects no volume, and what a berth works on is the anchors its session names (docs/berths.adoc).
      // The berth's own boot rows come as it boots, the attach token taken out here as beside porter.
      const answer = await launcher_call(this.reach, 'POST', '/berths/start?follow=lines', { user, uid: uid ?? 0, gid: uid ?? 0, cubeUrl, token, cohort: null }, LAUNCHER_START_MS, (line: string, channel: 'out' | 'err'): void => { bootLine_note(record, channel, line); });
      if (answer.status !== 200) throw new Error(typeof answer.body['error'] === 'string' ? answer.body['error'] : `the launcher answered ${answer.status}`);
      const berth: Berth | null = LauncherHost.berth_take(answer.body as unknown as LauncherBerth);
      if (berth === null) throw new Error('the launcher started no berth');
      this.line_add(record, `[ OK ]    Berth        ${user}'s berth answers`);
      this.boot_end(record, 'ready');
      return berth;
    } catch (error: unknown) {
      const reason: string = error instanceof Error ? error.message : String(error);
      this.line_add(record, `[FAIL]    Berth        ${reason}`);
      this.boot_end(record, 'failed', reason);
      throw error;
    }
  }

  /**
   * A fresh boot record for an identity.
   *
   * @param identity - The identity.
   * @returns The record.
   */
  private record_open(identity: string): BootRecord {
    const listeners: Set<BootListener> = this.boots.get(identity)?.listeners ?? new Set();
    const record: BootRecord = { lines: [], serial: 0, open: new Map(), state: 'booting', listeners };
    this.boots.set(identity, record);
    return record;
  }

  /**
   * A line of a boot, told to its followers.
   *
   * @param record - The boot.
   * @param text - The line.
   */
  private line_add(record: BootRecord, text: string): void {
    const line: BootLine = { channel: 'out', text, id: record.serial++ };
    record.lines.push(line);
    for (const listener of record.listeners) listener.line(line);
  }

  /**
   * A boot's end, told to its followers.
   *
   * @param record - The boot.
   * @param state - How it ended.
   * @param reason - Why, when it failed.
   */
  private boot_end(record: BootRecord, state: 'ready' | 'failed', reason?: string): void {
    record.state = state;
    if (reason !== undefined) record.reason = reason;
    for (const listener of record.listeners) listener.done(state, reason);
    record.listeners.clear();
  }
}
