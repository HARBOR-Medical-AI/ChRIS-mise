/**
 * @file The activity contract: what a surface knows of work under way, and
 * how it reads it.
 *
 * Every busy thing a surface draws (a build step, a teardown removal, the
 * index warm-up, a transfer, a followed task) is one `Activity`, and it is
 * read the one way: `activity_derive` turns what was heard into what is drawn,
 * and holds the only staleness rule there is (`ACTIVITY_STALE_MS`). The words,
 * the clock text and the plain-text segment live here too, so ARGUS, chell,
 * brasa and porter say the same thing about the same work.
 *
 * Key components:
 * - `Activity`: one piece of work as a surface last heard it.
 * - `activity_derive`: what to draw, from what was heard and the time now.
 * - `elapsed_text`, `span_text`, `age_text`, `wallClock_text`: the four clock texts.
 * - `activity_segment`: the plain-text form (`running 3:12 · waiting for discovery`).
 * - `progress_text`: how far, in words (`210 of 1,100 MB`, `42%`).
 * - `activityFromProgress_derive`, `activityFromWarmup_derive`: adapters from the wire.
 *
 * Typical usage:
 * ```ts
 * const look: ActivityLook = activity_derive(activity, Date.now());
 * console.log(activity_segment(look));
 * ```
 *
 * Dependencies: none beyond this package's wire types. Times are ISO 8601
 * strings for when work began and ended, and epoch milliseconds for when a
 * surface heard of it.
 */
import type { ProgressEvent } from './messages.js';
import type { ProcPromptProgress } from './proc.js';

/** Every state an activity can be drawn in. `stale` is never said by a producer: only the reader derives it. */
export const ACTIVITY_STATES = ['idle', 'running', 'waiting', 'retrying', 'stale', 'done', 'failed'] as const;

/** One state an activity can be drawn in. */
export type ActivityState = typeof ACTIVITY_STATES[number];

/** What a producer can say an activity is: every state but `stale`. */
export type ActivitySaid = Exclude<ActivityState, 'stale'>;

/**
 * How far work has come, counted: so many of so many of a unit.
 *
 * @example
 * ```ts
 * const counted: ActivityCount = { current: 41, total: 79, unit: 'resources' };
 * ```
 */
export interface ActivityCount {
  /** How many are done. */
  readonly current: number;
  /** How many there are, or null when not known. */
  readonly total: number | null;
  /** What is counted (`feeds`, `files`), or null. */
  readonly unit: string | null;
}

/**
 * How far work has come, as a percent.
 *
 * @example
 * ```ts
 * const percent: ActivityPercent = { percent: 42 };
 * ```
 */
export interface ActivityPercent {
  /** From 0 to 100. */
  readonly percent: number;
}

/** How far work has come, when that is known. */
export type ActivityProgress = ActivityCount | ActivityPercent;

/**
 * One piece of work as a surface last heard it.
 *
 * @example
 * ```ts
 * const activity: Activity = { ...ACTIVITY_IDLE, state: 'running', what: 'destroy', since: '2026-12-19T15:02:00Z', heardAt: Date.now() };
 * ```
 */
export interface Activity {
  /** What the producer last said it is. */
  readonly state: ActivitySaid;
  /** What it is, short: `destroy`, `hosts`, `INDEX`. */
  readonly what: string;
  /** When this run of it began, ISO 8601; null when not known (then no clock is drawn, never a made-up one). */
  readonly since: string | null;
  /** When the surface last heard of it (a read, an event, a heartbeat), epoch milliseconds. */
  readonly heardAt: number;
  /** Whether a stream follows it from here. Followed or not, it goes stale when nothing is heard: a stream that says nothing is not news. */
  readonly followed: boolean;
  /** What it waits on right now, in plain words, as the producer last said it; null when it said nothing. */
  readonly waiting: string | null;
  /** How far it has come, or null. */
  readonly progress: ActivityProgress | null;
  /** For `retrying`: which try comes next. */
  readonly attempt: number | null;
  /** For `retrying`: when the next try begins, epoch milliseconds. */
  readonly nextTryAt: number | null;
  /** For `done` and `failed`: when it ended, ISO 8601. */
  readonly endedAt: string | null;
  /** For `failed`: why, in the producer's words. */
  readonly reason: string | null;
}

/** An activity with nothing said of it: the base a producer's adapter spreads its own fields over. */
export const ACTIVITY_IDLE: Activity = Object.freeze({
  state: 'idle', what: '', since: null, heardAt: 0, followed: false, waiting: null, progress: null, attempt: null, nextTryAt: null, endedAt: null, reason: null,
});

/** The one staleness threshold: not heard for this long, a live activity reads LAST HEARD and stops breathing, followed or not. */
export const ACTIVITY_STALE_MS: number = 180_000;

/** How often a surface that is not following live work reads it again. */
export const ACTIVITY_REREAD_MS: number = 60_000;

/** The words each state is drawn with, upper case as ARGUS draws them. A surface may name its own per state; nothing else about a state is its to change. */
export const ACTIVITY_WORDS: Readonly<Record<ActivityState, string>> = Object.freeze({
  idle: 'NOT STARTED',
  running: 'RUNNING',
  waiting: 'WAITING',
  retrying: 'RETRYING',
  stale: 'LAST HEARD RUNNING',
  done: 'DONE',
  failed: 'FAILED',
});

/** The word for work its record says runs and no task runs: a failed state, with `ACTIVITY_ORPHAN_REASON` as its reason. */
export const ACTIVITY_ORPHAN_WORD: string = 'NOTHING IS RUNNING IT';

/** Why work its record says runs reads as failed: nothing runs it. */
export const ACTIVITY_ORPHAN_REASON: string = 'no task runs this step';

/** A surface's own words for some states (`{ running: 'REMOVING', done: 'GONE' }`). */
export type ActivityWords = Partial<Record<ActivityState, string>>;

/**
 * What a surface draws of an activity, derived from what it heard and the time now.
 *
 * @example
 * ```ts
 * const look: ActivityLook = activity_derive(activity, Date.now());
 * look.breathes; // true while it runs and was heard lately
 * ```
 */
export interface ActivityLook {
  /** The state to draw; `stale` is derived here. */
  readonly state: ActivityState;
  /** The word: RUNNING, WAITING, RETRYING, LAST HEARD RUNNING, DONE, FAILED, or the surface's own. */
  readonly word: string;
  /** The clock: the time since it began while live, how long ago it was heard when stale, `TOOK …` once ended; null when not known. */
  readonly clock: string | null;
  /** When it began while live, or ended once over, as a wall-clock time (`15:42 UTC`); null when not known. */
  readonly at: string | null;
  /** The wait, the retry's line, or why it failed; null when nothing was said. */
  readonly detail: string | null;
  /** How far, from 0 to 1, when counted; null means a pace, not a fill. */
  readonly fraction: number | null;
  /** How far, in words (`210 of 1,100 MB`), while live or stale and counted; null otherwise. */
  readonly count: string | null;
  /** Whether it is drawn breathing: running, waiting or retrying, and not stale. */
  readonly breathes: boolean;
  /** When it began, ISO 8601, while live or stale: what a ticking clock counts from. */
  readonly since: string | null;
  /** When the surface last heard of it, epoch milliseconds. */
  readonly heardAt: number;
  /** Whether a stream follows it. */
  readonly followed: boolean;
}

/** The states in which work is under way. */
const LIVE_STATES: ReadonlySet<ActivityState> = new Set(['running', 'waiting', 'retrying']);

/** Milliseconds in a second, a minute, an hour and a day. */
const SECOND_MS: number = 1000;
const MINUTE_S: number = 60;
const HOUR_S: number = 3600;
const DAY_S: number = 86_400;

/**
 * Two digits, zero first.
 *
 * @param value - A whole number from 0 to 99.
 * @returns `05`, `42`.
 */
function digits_pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * A live clock: how long work has been under way.
 *
 * @param ms - The time under way, in milliseconds; a negative time (a clock behind the producer's) reads as none.
 * @returns `0:42`, `3:12`, `1:02:05`.
 *
 * @example
 * ```ts
 * elapsed_text(192_000); // '3:12'
 * elapsed_text(3_725_000); // '1:02:05'
 * ```
 */
export function elapsed_text(ms: number): string {
  const seconds: number = Math.max(0, Math.floor(ms / SECOND_MS));
  const hours: number = Math.floor(seconds / HOUR_S);
  const minutes: number = Math.floor((seconds % HOUR_S) / MINUTE_S);
  return hours > 0 ? `${String(hours)}:${digits_pad(minutes)}:${digits_pad(seconds % MINUTE_S)}` : `${String(minutes)}:${digits_pad(seconds % MINUTE_S)}`;
}

/**
 * A settled length of time: how long something took.
 *
 * @param ms - The length, in milliseconds; a negative one reads as none.
 * @returns `42 s`, `3 m 05 s`, `2 h 10 m`, `2 d 4 h`.
 *
 * @example
 * ```ts
 * span_text(185_000); // '3 m 05 s'
 * ```
 */
export function span_text(ms: number): string {
  const seconds: number = Math.max(0, Math.round(ms / SECOND_MS));
  if (seconds < MINUTE_S) return `${String(seconds)} s`;
  if (seconds < HOUR_S) return `${String(Math.floor(seconds / MINUTE_S))} m ${digits_pad(seconds % MINUTE_S)} s`;
  if (seconds < DAY_S) return `${String(Math.floor(seconds / HOUR_S))} h ${digits_pad(Math.floor((seconds % HOUR_S) / MINUTE_S))} m`;
  return `${String(Math.floor(seconds / DAY_S))} d ${String(Math.floor((seconds % DAY_S) / HOUR_S))} h`;
}

/**
 * How long ago something was heard.
 *
 * @param ms - The time since, in milliseconds; a negative one reads as none.
 * @returns `40 S AGO`, `4 MIN AGO`, `3 H AGO`, `2 D AGO`.
 *
 * @example
 * ```ts
 * age_text(240_000); // '4 MIN AGO'
 * ```
 */
export function age_text(ms: number): string {
  const seconds: number = Math.max(0, Math.floor(ms / SECOND_MS));
  if (seconds < MINUTE_S) return `${String(seconds)} S AGO`;
  if (seconds < HOUR_S) return `${String(Math.floor(seconds / MINUTE_S))} MIN AGO`;
  if (seconds < 2 * DAY_S) return `${String(Math.floor(seconds / HOUR_S))} H AGO`;
  return `${String(Math.floor(seconds / DAY_S))} D AGO`;
}

/**
 * A moment as a wall clock reads it, in UTC.
 *
 * @param iso - The moment, ISO 8601.
 * @returns `15:42 UTC`, or `?` when it cannot be read.
 *
 * @example
 * ```ts
 * wallClock_text('2026-12-19T15:42:10Z'); // '15:42 UTC'
 * ```
 */
export function wallClock_text(iso: string): string {
  const at: number = Date.parse(iso);
  if (Number.isNaN(at)) return '?';
  const moment: Date = new Date(at);
  return `${digits_pad(moment.getUTCHours())}:${digits_pad(moment.getUTCMinutes())} UTC`;
}

/**
 * Whether an activity is live as drawn: running, waiting or retrying, and not stale.
 *
 * @param look - What is drawn.
 * @returns True while it breathes.
 *
 * @example
 * ```ts
 * activity_isLive(activity_derive(activity, Date.now())); // true
 * ```
 */
export function activity_isLive(look: Pick<ActivityLook, 'state'>): boolean {
  return LIVE_STATES.has(look.state);
}

/**
 * Whether live work has gone unheard for the threshold: the only staleness rule. A followed stream
 * that has said nothing for the threshold is stale too: not heard lately wins over RUNNING.
 *
 * @param state - What the producer said.
 * @param heardAt - When it was last heard, epoch milliseconds.
 * @param _followed - Whether a stream follows it; kept in the call so a reader sees it does not exempt.
 * @param now - The time now, epoch milliseconds.
 * @returns True when it reads as stale.
 *
 * @example
 * ```ts
 * activity_isStale('running', Date.now() - 200_000, true, Date.now()); // true: followed, and silent
 * ```
 */
export function activity_isStale(state: ActivityState, heardAt: number, _followed: boolean, now: number): boolean {
  return LIVE_STATES.has(state) && now - heardAt >= ACTIVITY_STALE_MS;
}

/**
 * How far, from 0 to 1, when counted.
 *
 * @param progress - The progress, or null.
 * @returns The fraction, or null when it is a pace.
 */
function fraction_derive(progress: ActivityProgress | null): number | null {
  if (progress === null) return null;
  if ('percent' in progress) return Math.min(1, Math.max(0, progress.percent / 100));
  if (progress.total === null || progress.total <= 0) return null;
  return Math.min(1, Math.max(0, progress.current / progress.total));
}

/**
 * How far work has come, in words: a count with its total and unit, or a percent.
 *
 * @param progress - The progress.
 * @returns `210 of 1,100 MB`, `41 of 79 resources`, `210 MB` when the total is not known, `42%`.
 *
 * @example
 * ```ts
 * progress_text({ current: 210, total: 1100, unit: 'MB' }); // '210 of 1,100 MB'
 * ```
 */
export function progress_text(progress: ActivityProgress): string {
  if ('percent' in progress) return `${String(Math.round(progress.percent))}%`;
  const counted: string = progress.total === null ? progress.current.toLocaleString('en-US') : `${progress.current.toLocaleString('en-US')} of ${progress.total.toLocaleString('en-US')}`;
  return progress.unit === null ? counted : `${counted} ${progress.unit}`;
}

/**
 * The detail line: the wait, the retry's line, or why it failed.
 *
 * @param activity - The activity.
 * @returns The line, or null.
 */
function detail_derive(activity: Activity): string | null {
  if (activity.state === 'failed') return activity.reason;
  if (activity.state === 'retrying') {
    const tries: string[] = [];
    if (activity.attempt !== null) tries.push(`try ${String(activity.attempt)}`);
    if (activity.nextTryAt !== null) tries.push(`at ${wallClock_text(new Date(activity.nextTryAt).toISOString())}`);
    const parts: string[] = [tries.join(' '), activity.reason ?? '', activity.waiting ?? ''].filter((part: string): boolean => part !== '');
    return parts.length === 0 ? null : parts.join(' · ');
  }
  return activity.state === 'idle' || activity.state === 'done' ? null : activity.waiting;
}

/**
 * The clock for work that has ended: how long it took.
 *
 * @param activity - The activity, done or failed.
 * @returns `TOOK 3 m 05 s`, or null when its start or end was not kept.
 */
function took_derive(activity: Activity): string | null {
  if (activity.since === null || activity.endedAt === null) return null;
  const span: number = Date.parse(activity.endedAt) - Date.parse(activity.since);
  return Number.isNaN(span) ? null : `TOOK ${span_text(span)}`;
}

/**
 * The clock an activity wears: how long since it was heard when stale, how long it has run while live, what it took
 * once ended; null otherwise.
 *
 * @param activity - What was heard.
 * @param now - The time now, epoch ms.
 * @param stale - Whether it is stale.
 * @param live - Whether it is live.
 * @param ended - Whether it is done or failed.
 * @returns The clock text, or null.
 */
function clock_derive(activity: Activity, now: number, stale: boolean, live: boolean, ended: boolean): string | null {
  if (stale) return age_text(now - activity.heardAt);
  if (live && activity.since !== null) return elapsed_text(now - Date.parse(activity.since));
  return ended ? took_derive(activity) : null;
}

/**
 * What a surface draws of an activity: its state (stale derived here, the
 * only place that rule exists), its word, its clock, its detail, how far, and
 * whether it breathes. `done` and `failed` pass straight through, with no grace.
 *
 * @param activity - What was heard.
 * @param now - The time now, epoch milliseconds.
 * @param words - The surface's own words for some states.
 * @returns What to draw.
 *
 * @example
 * ```ts
 * activity_derive({ ...ACTIVITY_IDLE, state: 'running', since, heardAt: now }, now, { running: 'REMOVING' }).word; // 'REMOVING'
 * ```
 */
export function activity_derive(activity: Activity, now: number, words: ActivityWords = {}): ActivityLook {
  const stale: boolean = activity_isStale(activity.state, activity.heardAt, activity.followed, now);
  const state: ActivityState = stale ? 'stale' : activity.state;
  const live: boolean = LIVE_STATES.has(state);
  const ended: boolean = state === 'done' || state === 'failed';
  const clock: string | null = clock_derive(activity, now, stale, live, ended);
  const atIso: string | null = ended ? activity.endedAt : live || stale ? activity.since : null;
  return {
    state,
    word: words[state] ?? ACTIVITY_WORDS[state],
    clock,
    at: atIso === null ? null : wallClock_text(atIso),
    detail: detail_derive(activity),
    fraction: fraction_derive(activity.progress),
    count: (live || stale) && activity.progress !== null ? progress_text(activity.progress) : null,
    breathes: live,
    since: live || stale ? activity.since : null,
    heardAt: activity.heardAt,
    followed: activity.followed,
  };
}

/**
 * The plain-text form, for chell, the console and porter.
 *
 * @param look - What is drawn.
 * @returns `running 3:12 · waiting for discovery: 1 of 3 hosts registered`, `retrying · try 3 at 15:42 UTC`, `last heard running 4 min ago`, `done · took 3 m 05 s`.
 *
 * @example
 * ```ts
 * activity_segment(activity_derive(activity, Date.now())); // 'running 0:42 · Resource Manager destroy job in progress'
 * ```
 */
export function activity_segment(look: ActivityLook): string {
  const word: string = look.word.toLowerCase();
  const clock: string | null = look.clock === null ? null : look.clock.toLowerCase();
  if (look.state === 'stale') return clock === null ? word : `${word} ${clock}`;
  const head: string = LIVE_STATES.has(look.state) && clock !== null ? `${word} ${clock}` : word;
  const tail: string[] = [];
  if (!LIVE_STATES.has(look.state) && clock !== null) tail.push(clock);
  if (look.detail !== null) tail.push(look.detail);
  return [head, ...tail].join(' · ');
}

/**
 * How far a progress event says work has come: a percent, a count, or nothing.
 *
 * @param event - The event.
 * @returns The progress, or null.
 */
function progressCount_derive(event: ProgressEvent): ActivityProgress | null {
  if (event.percent !== undefined) return { percent: event.percent };
  if (event.current === undefined) return null;
  return { current: event.current, total: event.total ?? null, unit: event.unit ?? null };
}

/**
 * An activity from a progress event on the wire: `retrying` from its phase,
 * `failed` (with why) from a stalled, timed-out or failed event, `done` once complete.
 *
 * @param event - The event.
 * @param heardAt - When it arrived, epoch milliseconds.
 * @param since - When the work began, ISO 8601, when the surface knows; null otherwise.
 * @returns The activity.
 *
 * @example
 * ```ts
 * activityFromProgress_derive({ operation: 'pull', phase: 'transferring', current: 3, total: 10 }, Date.now()).state; // 'running'
 * ```
 */
export function activityFromProgress_derive(event: ProgressEvent, heardAt: number, since: string | null = null): Activity {
  const base: Activity = { ...ACTIVITY_IDLE, what: event.label ?? event.operation, since, heardAt, progress: progressCount_derive(event), waiting: event.label ?? null };
  const halted: boolean = event.status === 'stalled' || event.status === 'timeout' || event.status === 'error';
  if (event.phase === 'failed' || halted) {
    return { ...base, state: 'failed', endedAt: new Date(heardAt).toISOString(), reason: event.reason ?? event.status ?? 'failed' };
  }
  if (event.phase === 'complete') return { ...base, state: 'done', endedAt: new Date(heardAt).toISOString() };
  if (event.phase === 'retrying') return { ...base, state: 'retrying', reason: event.reason ?? null };
  return { ...base, state: 'running' };
}

/**
 * An activity from the /proc index's warm-up, as the prompt carries it: one
 * reading of its retry, so every surface that draws the index says the same.
 *
 * @param warmup - The warm-up.
 * @param heardAt - When it was heard, epoch milliseconds.
 * @returns The activity: `INDEX`, running, retrying, failed or done.
 *
 * @example
 * ```ts
 * activityFromWarmup_derive({ loaded: 3, total: 10, unit: 'feeds' }, Date.now()).progress; // { current: 3, total: 10, unit: 'feeds' }
 * ```
 */
export function activityFromWarmup_derive(warmup: ProcPromptProgress, heardAt: number): Activity {
  const base: Activity = { ...ACTIVITY_IDLE, what: 'INDEX', heardAt, progress: { current: warmup.loaded, total: warmup.total ?? null, unit: warmup.unit ?? 'jobs' } };
  const walking = warmup.feeds?.find((feed): boolean => feed.failed === undefined) ?? warmup.feed;
  const waiting: string | null = walking === undefined ? null : `feed ${String(walking.id)}: ${String(walking.loaded)}${walking.total > 0 ? ` of ${String(walking.total)}` : ''}`;
  if (warmup.retry !== undefined) {
    return { ...base, state: 'retrying', attempt: warmup.retry.attempt, nextTryAt: warmup.retry.nextAt, reason: warmup.retry.error, waiting };
  }
  if (warmup.state === 'failed') return { ...base, state: 'failed', reason: 'the index walk failed' };
  if (warmup.total !== undefined && warmup.loaded >= warmup.total && waiting === null) return { ...base, state: 'done' };
  return { ...base, state: 'running', waiting };
}
