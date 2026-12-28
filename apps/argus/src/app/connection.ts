/**
 * @file The connection to the session: noticed when it goes, said on every
 * screen, and made again in place.
 *
 * A dropped connection (a sleeping tablet, a changed network, a closed
 * tunnel) ends the page's socket and nothing else: the session, and what it
 * runs, go on. The page says so at once over whatever it shows, says from
 * when what it shows is, dims it, and attaches again by itself. A page that
 * wakes, or a network that comes back, tries at once.
 *
 * A socket whose far end is gone may never close. So a session that has said
 * nothing for a while is asked a question that costs nothing, and one that
 * does not answer is given up.
 *
 * Some restores need a new page: the session is another one (it was restarted
 * meanwhile), or one of its questions stood here, which the lost connection
 * ended. The page is then loaded again, unless it holds unsaved edits: then
 * the person is told, and chooses.
 *
 * Everything runs on the page's one clock (`lcars/alive.ts`), which stands
 * still while the page is hidden and moves the moment it is seen.
 *
 * Key components:
 * - {@link ConnectionWatch}: the watch; `lost_take` and `closing_take` are the client's two words to it.
 * - {@link connection_wire}: makes it, on the page clock and the browser's `online`.
 *
 * Typical usage:
 * ```ts
 * const connection: ConnectionWatch = connection_wire(client, { session, restored_take, unsaved_list, page_reload });
 * ```
 *
 * Dependencies: the client, the activity mark and its clock; a DOM.
 *
 * @module
 */

import { ACTIVITY_IDLE, activity_derive, wallClock_text, type ActivityLook } from '@fnndsc/menu';

import type { ArgusClient, AttachInfo } from '../calypso/client.js';
import { aliveClock_subscribe, aliveText_make } from '../lcars/alive.js';

/** How long the session may say nothing before it is asked whether it is there. */
export const QUIET_MS: number = 20_000;

/** How long it has to answer that. */
export const ANSWER_MS: number = 10_000;

/** How long one attempt to attach again may take. */
export const ATTEMPT_MS: number = 15_000;

/** The waits between attempts, in order; the last one repeats. */
export const RETRY_WAITS_MS: ReadonlyArray<number> = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000];

/** A gap between two ticks longer than this is a page that slept. */
const SLEPT_MS: number = 5_000;

/** After this many failed attempts the notice says what else may be needed. */
const HINT_AFTER: number = 3;

/** What the watch asks of the client. */
export type ConnectionClient = Pick<ArgusClient, 'connection_drop' | 'connection_restore' | 'heardAt_get' | 'line_complete' | 'questions_stand' | 'restore_abandon'>;

/**
 * What the watch asks of the page.
 *
 * @example
 * const hooks: ConnectionHooks = { session: 's-1', restored_take: (attach) => {}, unsaved_list: () => [], page_reload: () => window.location.reload() };
 */
export interface ConnectionHooks {
  /** The session this page attached to. */
  session: string;
  /** Attached again, in place: the page takes the new facts and reads again what it shows. */
  restored_take: (attach: AttachInfo) => void;
  /** The files with unsaved edits now. */
  unsaved_list: () => string[];
  /** Loads the page again. */
  page_reload: () => void;
}

/** What the watch is doing: attached, attaching again, told by the daemon that it goes, or waiting for the person to load the page again. */
type ConnectionState = 'up' | 'lost' | 'closing' | 'reload';

/**
 * The watch over the page's connection.
 *
 * @example
 * ```ts
 * const watch: ConnectionWatch = new ConnectionWatch(client, hooks);
 * watch.lost_take(); // the socket closed: the notice stands, and the page attaches again
 * ```
 */
export class ConnectionWatch {
  /** What it is doing. */
  private state: ConnectionState = 'up';
  /** When the last tick ran, or null before the first. */
  private tickedAt: number | null = null;
  /** When the page last woke: silence before it is not the session's. */
  private wokeAt: number = 0;
  /** When the session was asked whether it is there, or null while it is not being asked. */
  private askedAt: number | null = null;
  /** When the session was last heard before the connection went. */
  private lostAt: number = 0;
  /** Whether a question of the session's stood here when the connection went. */
  private asked: boolean = false;
  /** Attempts made since the connection went. */
  private attempts: number = 0;
  /** When the next attempt begins. */
  private nextTryAt: number = 0;
  /** When the attempt in flight began, or null when none is. */
  private tryingSince: number | null = null;
  /** The notice, while it stands. */
  private notice: HTMLElement | null = null;

  /**
   * @param client - The client.
   * @param hooks - The page.
   * @param host - Where the notice stands.
   */
  public constructor(private readonly client: ConnectionClient, private readonly hooks: ConnectionHooks, private readonly host: HTMLElement = document.body) {}

  /**
   * The daemon said it is going, and why is on the screen already: nothing is attached again.
   *
   * @example
   * ```ts
   * watch.closing_take();
   * ```
   */
  public closing_take(): void {
    this.state = 'closing';
    this.client.restore_abandon();
    this.notice_clear();
  }

  /**
   * The connection is gone: said at once, and the first attempt set.
   *
   * @example
   * ```ts
   * watch.lost_take();
   * ```
   */
  public lost_take(): void {
    if (this.state !== 'up') return;
    this.state = 'lost';
    this.askedAt = null;
    this.lostAt = this.client.heardAt_get();
    this.asked = this.client.questions_stand();
    this.attempts = 0;
    this.nextTryAt = Date.now() + (RETRY_WAITS_MS[0] as number);
    this.host.dataset['connection'] = 'lost';
    this.notice_draw();
  }

  /**
   * The network came back, or the person asked: the next attempt is now.
   *
   * @example
   * ```ts
   * window.addEventListener('online', (): void => { watch.attempt_hasten(); });
   * ```
   */
  public attempt_hasten(): void {
    if (this.state !== 'lost' || this.tryingSince !== null) return;
    this.nextTryAt = Date.now();
    this.clock_tick(Date.now());
  }

  /**
   * One tick of the page's clock.
   *
   * @param now - The time now, epoch milliseconds.
   *
   * @example
   * ```ts
   * aliveClock_subscribe((now: number): void => { watch.clock_tick(now); });
   * ```
   */
  public clock_tick(now: number): void {
    const slept: boolean = this.tickedAt !== null && now - this.tickedAt > SLEPT_MS;
    this.tickedAt = now;
    if (slept) { this.wokeAt = now; this.askedAt = null; }
    if (this.state === 'up') { this.quiet_check(now, slept); return; }
    if (this.state !== 'lost') return;
    if (this.tryingSince !== null) {
      if (slept || now - this.tryingSince >= ATTEMPT_MS) this.client.restore_abandon();
      return;
    }
    if (slept || now >= this.nextTryAt) void this.attempt_run();
  }

  /**
   * Asks a session that has gone quiet whether it is there, and gives the connection up when it does not answer. A
   * page that slept asks at once.
   *
   * @param now - The time now.
   * @param slept - Whether the page has just woken.
   */
  private quiet_check(now: number, slept: boolean): void {
    const heardAt: number = this.client.heardAt_get();
    if (this.askedAt !== null) {
      if (heardAt >= this.askedAt) this.askedAt = null;
      else if (now - this.askedAt >= ANSWER_MS) this.client.connection_drop();
      return;
    }
    if (!slept && now - Math.max(heardAt, this.wokeAt) < QUIET_MS) return;
    this.askedAt = now;
    // Any answer will do, a refusal too: what is read is that something came (`heardAt_get`).
    this.client.line_complete('connection-check').catch((): void => undefined);
  }

  /** One attempt to attach again, and what comes of it. */
  private async attempt_run(): Promise<void> {
    this.tryingSince = Date.now();
    this.attempts++;
    this.notice_draw();
    try {
      const attach: AttachInfo = await this.client.connection_restore();
      this.tryingSince = null;
      if (this.state !== 'lost') return;
      this.restored_take(attach);
    } catch {
      this.tryingSince = null;
      if (this.state !== 'lost') return;
      this.nextTryAt = Date.now() + (RETRY_WAITS_MS[Math.min(this.attempts, RETRY_WAITS_MS.length - 1)] as number);
      this.notice_draw();
    }
  }

  /**
   * Attached again: in place, or on a new page when this one cannot go on.
   *
   * @param attach - The attach facts.
   */
  private restored_take(attach: AttachInfo): void {
    const other: boolean = attach.session !== this.hooks.session;
    if (other || this.asked) {
      if (this.hooks.unsaved_list().length === 0) { this.hooks.page_reload(); return; }
      this.state = 'reload';
      this.notice_draw(other ? 'The session was restarted while this page was away.' : 'The question on this page can no longer be answered here.');
      return;
    }
    this.state = 'up';
    this.askedAt = null;
    delete this.host.dataset['connection'];
    this.notice_clear();
    this.hooks.restored_take(attach);
  }

  /** Takes the notice down. */
  private notice_clear(): void {
    this.notice?.remove();
    this.notice = null;
  }

  /**
   * Draws the notice: what happened, from when the screen is, the attempt under way or the wait for the next, and
   * the two controls.
   *
   * @param why - Why the page must be loaded again, when it must; the notice then offers only that.
   */
  private notice_draw(why?: string): void {
    this.notice_clear();
    const notice: HTMLDivElement = document.createElement('div');
    notice.className = 'stale-page connection-lost';
    notice.setAttribute('role', 'alert');
    const words: HTMLDivElement = document.createElement('div');
    words.className = 'stale-page-words';
    const sentence: HTMLDivElement = document.createElement('div');
    sentence.textContent = why === undefined
      ? `Connection lost. This screen is from ${wallClock_text(new Date(this.lostAt).toISOString())}. The session keeps running.`
      : `${why} Save your edits elsewhere, then reload.`;
    words.append(sentence);
    if (why === undefined) {
      const now: number = Date.now();
      const look: ActivityLook = activity_derive({
        ...ACTIVITY_IDLE, state: 'running', what: 'connection', since: new Date(this.lostAt).toISOString(), heardAt: now,
        waiting: this.tryingSince !== null ? `attempt ${String(this.attempts)}` : `waiting ${String(Math.max(1, Math.round((this.nextTryAt - now) / 1000)))} s before attempt ${String(this.attempts + 1)}`,
      }, now, { running: 'RECONNECTING' });
      words.append(aliveText_make(look));
      if (this.attempts >= HINT_AFTER) {
        const hint: HTMLDivElement = document.createElement('div');
        hint.textContent = 'If it does not come back, reload the page. You may have to log in again.';
        words.append(hint);
      }
    }
    notice.append(words);
    if (why === undefined && this.tryingSince === null) notice.append(this.control_make('try now', (): void => { this.attempt_hasten(); }));
    notice.append(this.control_make('reload', (): void => { this.hooks.page_reload(); }));
    this.host.append(notice);
    this.notice = notice;
  }

  /**
   * One of the notice's controls.
   *
   * @param word - Its word.
   * @param press - What a press does.
   * @returns The button.
   */
  private control_make(word: string, press: () => void): HTMLButtonElement {
    const control: HTMLButtonElement = document.createElement('button');
    control.type = 'button';
    control.className = 'stale-page-reload';
    control.textContent = word;
    control.addEventListener('click', press);
    return control;
  }
}

/**
 * Wires the watch to the page: its clock, and the browser's word that the network is back.
 *
 * @param client - The client.
 * @param hooks - The page.
 * @returns The watch.
 *
 * @example
 * ```ts
 * s.connection = connection_wire(s.client, { session: attach.session, restored_take, unsaved_list, page_reload });
 * ```
 */
export function connection_wire(client: ConnectionClient, hooks: ConnectionHooks): ConnectionWatch {
  const watch: ConnectionWatch = new ConnectionWatch(client, hooks);
  aliveClock_subscribe((now: number): void => { watch.clock_tick(now); });
  window.addEventListener('online', (): void => { watch.attempt_hasten(); });
  return watch;
}
