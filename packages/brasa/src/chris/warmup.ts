/**
 * @file The ChRIS session's startup warm-up: the caches a session restores
 * and fills before and behind its prompt.
 *
 * Restores the identity's checkpoints (folder listings, the PACS query
 * index, /proc), prefetches `/bin`, indexes /proc/jobs and starts the steps
 * that warm behind the prompt (groups, feeds, `/PUBLIC`, `/SHARED`, prior
 * PACS queries), then the job topology. A host (chell, interactive or
 * daemon) chooses the caches, reports each row through a small reporter
 * and decides what an exhausted step means; it never reaches the caches
 * itself.
 *
 * Key components:
 * - startupWarmup_run: the warm-up, its counts, failures and the steps still warming.
 * - queryCheckpoint_prime, queryCheckpoint_flush: the PACS replay index for a run with no warm-up.
 *
 * Typical usage:
 * ```ts
 * const cache: StartupWarmupCache = await startupWarmup_run(flags, user, true, bootLogger, true, 9);
 * if (cache.failures.length > 0) { ... }
 * ```
 *
 * Dependencies: cumin's caches and checkpoints, salsa's /proc roster and
 * topology, the session's filesystem and backend identity.
 *
 * @module
 */
import { errorStack, listCache_get, listCheckpoint_restore, listCheckpoint_watch, procCache_get, procCheckpointKeeping_get, procCheckpointKeeping_refuse, procCheckpointKeeping_listen, procCheckpoint_restore, procCheckpoint_watch, queryIndex_sweep, queryIndexCheckpoint_finish, queryIndexCheckpoint_hold, queryIndexCheckpoint_restore, queryIndexCheckpoint_save, queryIndexCheckpoint_watch, type ListCheckpointRestoreResult, type ProcCheckpointKeeping, type ProcCheckpointRestoreResult, type QueryIndexRestoreResult, type QuerySweepResult, type Result, type StackMessage } from '@fnndsc/cumin';
import { identityName_spell, identityScope_run } from '@fnndsc/cumin/identity-epoch';
import type { ListingItem } from '@fnndsc/menu';
import { pipelinePackages_restore, pipelinePackages_sweep, procCache_refresh, procRoster_bootSync, procRoster_sync, procTopology_status, procTopology_warmup, procTopologyRetry_listen, vfsDispatcher, type ProcTopologyRetry, type ProcTopologyStatus } from '@fnndsc/salsa';

import { universeLayouts_warm } from './universeLayout.js';
import { procUniverseModel_build } from '../builtins/proc.js';
import { backend_get, type SessionIdentity } from '../core/backend.js';
import { error_stripDebugPrefix } from '../core/errorText.js';
import { KEEPING_LABEL, procKeeping_describe, topologyRetry_describe, warmupFailure_clear, warmupFailure_note, warmupPending_clear, warmupPending_note } from '../core/warmupFailures.js';
import { count_noun } from '../lib/count.js';
import { prefetch_path, prefetchWithSpinner_run, type PrefetchResult } from '../lib/prefetch.js';
import { vfs } from '../lib/vfs/vfs.js';
import { session } from '../session/index.js';

/**
 * Startup cache selections shared by interactive and daemon modes.
 *
 * @example
 * ```ts
 * const flags: StartupWarmupFlags = { plugins: true, feeds: true, publicFeeds: false, jobs: true };
 * ```
 */
export interface StartupWarmupFlags {
  /** Prefetch `/bin` (plugins and pipelines) for completion. */
  plugins: boolean;
  /** Warm the identity's own feeds folder. */
  feeds: boolean;
  /** Warm `/PUBLIC` too. */
  publicFeeds: boolean;
  /** Index /proc/jobs and warm the job topology. */
  jobs: boolean;
}

/**
 * Counts and failures produced by startup warming.
 *
 * @example
 * ```ts
 * const cache: StartupWarmupCache = { plugins: 12, pipelines: 3, failures: [], deferred: [] };
 * ```
 */
export interface StartupWarmupCache {
  /** Plugins in `/bin`, when it was prefetched. */
  plugins?: number;
  /** Pipelines in `/bin`, when it was prefetched. */
  pipelines?: number;
  /** Items in the identity's feeds folder, when counted. */
  feeds?: number;
  /** Items in `/PUBLIC`, when counted. */
  public?: number;
  /** Steps that blocked boot and exhausted their retries; these gate. */
  failures: string[];
  /**
   * Steps warming behind the prompt. These do not gate: their outcome
   * arrives after the berth is published, so a failure is announced, and
   * while they run the prompt context names them as still warming.
   */
  deferred: DeferredWarmup[];
}

/**
 * Status of a warm-up row: ok, retry, skip, fail, or pending (started and
 * not finished: warming behind the prompt rather than in front of it).
 */
export type WarmupStatus = 'ok' | 'retry' | 'skip' | 'fail' | 'pending';

/**
 * Minimal status reporter accepted by startup warming.
 *
 * @example
 * ```ts
 * const reporter: StartupWarmupReporter = { row_log: (status, label, message): void => { console.log(status, label, message); } };
 * ```
 */
export interface StartupWarmupReporter {
  /**
   * Says one row: a step's status, its label, and what it did or is doing.
   *
   * @param status - The step's status.
   * @param label - The step's label (`Plugins`).
   * @param message - What it did, or is doing.
   */
  row_log(status: WarmupStatus, label: string, message: string): void;
}

/** How the blocking steps draw while they run: a spinner or a plain line, its label at the host's status column. */
interface WarmupDraw {
  /** Whether an interactive spinner may render. */
  interactive: boolean;
  /** The width of the host's status column; absent, the spinner's own default. */
  statusWidth: number | undefined;
}

/** Number of attempts for a blocking startup cache operation. */
const STARTUP_WARMUP_ATTEMPTS: number = 3;
/** Brief backoff before the second and third startup attempts. */
const STARTUP_WARMUP_RETRY_DELAYS_MS: readonly number[] = [250, 500];

/**
 * Waits briefly between transient startup attempts without retaining a timer.
 *
 * @param attempt - One-based attempt that just failed.
 * @returns Nothing after the corresponding retry delay.
 */
async function startupRetry_wait(attempt: number): Promise<void> {
  const delay: number = STARTUP_WARMUP_RETRY_DELAYS_MS[attempt - 1] ?? 0;
  if (delay === 0) return;
  await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, delay); });
}

/**
 * Runs one blocking warm-up action with a bounded retry policy.
 *
 * @param label - Stable boot-step label.
 * @param message - Description shown while the action is running.
 * @param draw - How the step draws while it runs.
 * @param reporter - Optional boot-status reporter.
 * @param action - One attempt at the cache operation.
 * @returns The first successful result, or the last failed result.
 */
async function startupPrefetch_retry(
  label: string,
  message: string,
  draw: WarmupDraw,
  reporter: StartupWarmupReporter | null,
  action: () => Promise<PrefetchResult>,
): Promise<PrefetchResult> {
  return startupAttempts_run(
    label,
    reporter,
    (): Promise<PrefetchResult> => prefetchWithSpinner_run(label, message, draw.interactive, action, draw.statusWidth),
  );
}

/**
 * Runs one warm-up attempt at a time under the bounded retry policy.
 *
 * Draws nothing itself: a blocking step wraps each attempt in the spinner
 * (or its plain-log stand-in), and a deferred step has already printed its
 * pending row and must not print another.
 *
 * @param label - Stable boot-step label.
 * @param reporter - Where retry rows go, or null to retry silently.
 * @param attempt - One attempt at the cache operation.
 * @returns The first successful result, or the last failed result.
 */
async function startupAttempts_run(
  label: string,
  reporter: StartupWarmupReporter | null,
  attempt: () => Promise<PrefetchResult>,
): Promise<PrefetchResult> {
  let last: PrefetchResult = { ok: false, message: 'Warm-up did not run.' };
  for (let turn: number = 1; turn <= STARTUP_WARMUP_ATTEMPTS; turn++) {
    last = await attempt();
    if (last.ok || turn === STARTUP_WARMUP_ATTEMPTS) return last;
    reporter?.row_log(
      'retry',
      label,
      `Attempt ${String(turn)}/${String(STARTUP_WARMUP_ATTEMPTS)} failed: ${last.message ?? 'unknown error'}; retrying.`,
    );
    await startupRetry_wait(turn);
  }
  return last;
}


/**
 * A warm-up running behind the prompt, with the label it reports under.
 *
 * @example
 * ```ts
 * await Promise.allSettled(cache.deferred.map((step: DeferredWarmup): Promise<PrefetchResult> => step.settled));
 * ```
 */
export interface DeferredWarmup {
  /** The row's label (`Public`). */
  label: string;
  /** Its outcome once its attempts end; never rejects. */
  settled: Promise<PrefetchResult>;
}

/**
 * Starts a warm-up behind the prompt instead of in front of it.
 *
 * The checkpoint restore has already put these listings in the cache, and
 * a stale one is served at once and refreshed behind, so blocking on the
 * fetch buys freshness that arrives anyway a moment later with nobody
 * waiting. Measured against a live CUBE: `/PUBLIC` costs 8.4s and
 * `/SHARED` 9.3s — eighteen seconds an operator spent watching a prompt
 * that could already have been theirs.
 *
 * A deferred step leaves the boot failure gate with this call, so its
 * failure is announced afterwards rather than holding the daemon. From its
 * start to its outcome it is held as still warming, which every surface
 * reads from the prompt context.
 *
 * The pending row is the only thing printed here. The attempts themselves
 * run without the spinner helper: its plain-log stand-in printed the same
 * label and message again, untagged, directly under the pending row.
 *
 * @param label - Stable boot-step label.
 * @param message - What the row says while it runs.
 * @param reporter - Host status logger, or null.
 * @param settlement - Whether the readout persists to take the outcome
 *   row: the daemon face keeps its boot log, so `[ OK ]` and `[FAIL]`
 *   land there when the step settles; an interactive readout has scrolled
 *   away, and the prompt carries a failure instead.
 * @param action - The warm-up itself.
 * @param describe - Words for a successful outcome's row.
 * @returns The step's label and the promise of its outcome.
 */
function warmup_defer(
  label: string,
  message: string,
  reporter: StartupWarmupReporter | null,
  settlement: boolean,
  action: () => Promise<PrefetchResult>,
  describe: (outcome: PrefetchResult) => string,
): DeferredWarmup {
  reporter?.row_log('pending', label, message);
  warmupPending_note(label);
  const outcomes: StartupWarmupReporter | null = settlement ? reporter : null;
  // A deferred step keeps the bounded retry policy a blocking one had: a
  // transient failure should be retried before it is announced.
  const settled: Promise<PrefetchResult> = startupAttempts_run(label, outcomes, action)
    .catch((error: unknown): PrefetchResult => ({
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    }))
    .then((outcome: PrefetchResult): PrefetchResult => {
      warmupPending_clear(label);
      // A failure is held until a later attempt succeeds, so a surface
      // whose readout has scrolled away still announces it at the prompt.
      if (outcome.ok) {
        warmupFailure_clear(label);
        outcomes?.row_log('ok', label, describe(outcome));
      } else {
        const failure: string = outcome.message ?? `${label} warm-up failed`;
        warmupFailure_note(label, failure);
        outcomes?.row_log('fail', label, failure);
      }
      return outcome;
    });
  return { label, settled };
}

/**
 * Renders the age of the oldest restored folder listing.
 *
 * A restore's count says how much came back; its age says whether any of
 * it is worth having. Read after the restore, so the reported age is the
 * checkpoint's own, not this session's.
 *
 * @returns A leading-comma phrase such as `, oldest 3 days`, or an empty
 *   string when the cache holds nothing to age.
 */
function restoreAge_describe(): string {
  const oldest: number | null = listCache_get().stats_get().oldestAge;
  if (oldest === null) return '';
  const minutes: number = Math.floor(oldest / 60_000);
  if (minutes < 1) return ', all fresh';
  if (minutes < 60) return `, oldest ${String(minutes)} min`;
  const hours: number = Math.floor(minutes / 60);
  if (hours < 48) return `, oldest ${count_noun(hours, 'hour')}`;
  return `, oldest ${count_noun(Math.floor(hours / 24), 'day')}`;
}


/**
 * The identity whose checkpoints this process may write, once a boot has
 * restored them.
 */
let flushIdentity: string | null = null;


/**
 * The connected session's identity, the name its checkpoints are kept under:
 * the same name the daemon's berth carries.
 *
 * @returns The normalised identity, or null when the session is not connected.
 */
async function sessionIdentity_name(): Promise<string | null> {
  const identity: SessionIdentity = await backend_get().session.identity_get();
  return identity.connected ? identityName_spell(identity.user, identity.where) : null;
}

/**
 * Restores the PACS replay index for a run that has no warm-up.
 *
 * `chell -c` and `chell -f` skip the boot warm-up entirely — the right call
 * for a one-shot, which should not walk a CUBE to answer one command. But
 * it left the replay index neither restored nor written, so a scripted
 * cohort re-asked the PACS every single time, and the audit workflow the
 * fan-out exists for was the one workflow replay never reached.
 *
 * Restoring is a file read of what a previous run already paid for; no
 * sweep, no CUBE call, no watcher — the flush at exit does the writing.
 *
 * @param user - The authenticated user, when there is one.
 *
 * @example
 * ```ts
 * await queryCheckpoint_prime(context.user ?? undefined);
 * ```
 */
export async function queryCheckpoint_prime(user: string | undefined): Promise<void> {
  if (session.offline || user === undefined) return;
  const identity: string | null = await sessionIdentity_name();
  if (identity === null) return;
  flushIdentity = identity;
  const restored: QueryIndexRestoreResult = await queryIndexCheckpoint_restore(identity).catch((): QueryIndexRestoreResult => (
    { restored: false, count: 0, reason: 'unread' }
  ));
  // The index holds the whole of the checkpoint (or there was none to hold): from here it is written as it
  // stands. A checkpoint that could not be read is not claimed: what this run learns is added to the file.
  if (restored.restored || restored.reason === 'no query index') queryIndexCheckpoint_hold(identity);
}

/**
 * Writes what this run learned about prior PACS queries, now.
 *
 * The checkpoint's own writer is debounced and its timer is unref'd, so a
 * one-shot `chell -c` exits before it fires — which meant a cohort asked by
 * a script was re-asked in full by the next script, the replay saving
 * nothing across exactly the boundary an audit workflow runs on. A
 * process that is about to exit flushes instead of hoping.
 *
 * Silent by design: nothing an operator asked for failed if this write did.
 *
 * @example
 * ```ts
 * await queryCheckpoint_flush();
 * ```
 */
export async function queryCheckpoint_flush(): Promise<void> {
  if (flushIdentity === null) return;
  // Each identity's index goes under its own name: one that left during the run was written as it left (and
  // is waited for here); what the index holds now is written for whoever is connected now, who may not be
  // the one the run began as.
  const now: string | null = await sessionIdentity_name().catch((): null => null);
  await queryIndexCheckpoint_finish(now).catch((): void => {
    /* the index rebuilds itself from CUBE on the next boot */
  });
}

/**
 * Warms startup caches and begins non-blocking job-topology warming.
 *
 * @param flags - Resource caches selected by the host's boot flags.
 * @param user - Authenticated username used to construct the feed path.
 * @param interactive - Whether progress may use an interactive spinner.
 * @param reporter - Host status logger, or null for silent status reporting.
 * @param reportSettlement - Whether to report outcomes that arrive after
 *   boot (the topology walk, the steps warming behind the prompt); daemon
 *   hosts enable this because the face keeps the readout, while interactive
 *   hosts use prompt progress.
 * @param statusWidth - The width of the host's status column, so a running
 *   step's label lines up with its finished row; absent, the spinner's own.
 * @returns Cache counts and the labels of any failed warm-up operations.
 *
 * @example
 * ```ts
 * const cache: StartupWarmupCache = await startupWarmup_run(flags, 'chris', true, bootLogger, false, 9);
 * ```
 */
export async function startupWarmup_run(
  flags: StartupWarmupFlags,
  user: string | undefined,
  interactive: boolean,
  reporter: StartupWarmupReporter | null,
  reportSettlement: boolean = false,
  statusWidth?: number,
): Promise<StartupWarmupCache> {
  const draw: WarmupDraw = { interactive, statusWidth };
  // One piece of work, begun as whoever is connected at boot: the walks it leaves running behind the prompt
  // put nothing in the caches once someone else has connected.
  return identityScope_run((): Promise<StartupWarmupCache> => startupWarmup_walk(flags, user, draw, reporter, reportSettlement));
}

/**
 * Restores the checkpoints a connected identity left: its folder listings
 * (stale-marked: the first `ls` anywhere already listed renders at once and
 * revalidates behind itself; the row reports age as well as count, because a
 * count alone says nothing about whether the restore is worth having) and
 * what has already been asked of a PACS (expensive to build — every row of
 * the collection drags its compressed result — and cheap to keep, so it is
 * restored rather than swept again). Each is then watched and written.
 *
 * @param reporter - Host status logger, or null.
 * @returns The identity whose checkpoints were restored, or null when the session names none.
 */
async function checkpoints_restore(reporter: StartupWarmupReporter | null): Promise<string | null> {
  const identity: string | null = await sessionIdentity_name();
  if (identity === null) return null;
  flushIdentity = identity;
  const listings: ListCheckpointRestoreResult = await listCheckpoint_restore(identity);
  listCheckpoint_watch(identity);
  reporter?.row_log(
    listings.restored ? 'ok' : 'skip',
    'Folders',
    listings.restored
      ? `Restored ${count_noun(listings.count, 'folder listing')}${restoreAge_describe()}, stale until revisited`
      : (listings.reason ?? 'No folder-listing checkpoint'),
  );
  const queries: QueryIndexRestoreResult = await queryIndexCheckpoint_restore(identity);
  // The index now holds the whole of this identity's checkpoint, and is written as it stands from here.
  // Said after the restore, never before it: until then a write adds to the file and replaces nothing.
  // (Not heard, as the watcher is not installed, if someone else connected while the disk was read.)
  if (queries.restored || queries.reason === 'no query index') queryIndexCheckpoint_hold(identity);
  queryIndexCheckpoint_watch(identity);
  reporter?.row_log(
    queries.restored ? 'ok' : 'skip',
    'Queries',
    queries.restored
      ? `Restored ${count_noun(queries.count, 'PACS query', 'PACS queries')} already asked`
      : (queries.reason ?? 'No PACS query index'),
  );
  return identity;
}

/**
 * Prefetches `/bin` for completions, a step that blocks boot: its plugin and
 * pipeline counts, or its failure, which gates.
 *
 * @param draw - How the step draws while it runs.
 * @param reporter - Host status logger, or null.
 * @param result - The warm-up's counts and failures; written.
 */
async function pluginsStep_run(draw: WarmupDraw, reporter: StartupWarmupReporter | null, result: StartupWarmupCache): Promise<void> {
  const pluginsResult: PrefetchResult = await startupPrefetch_retry(
    'Plugins',
    'Prefetching /bin for completions',
    draw,
    reporter,
    async (): Promise<PrefetchResult> => {
      const listingResult: Result<ListingItem[]> = await vfs.data_get('/bin');
      if (listingResult.ok) {
        return {
          ok: true,
          count: listingResult.value.filter((item: ListingItem): boolean => item.type === 'plugin').length,
          pipelineCount: listingResult.value.filter((item: ListingItem): boolean => item.type === 'pipeline').length,
        };
      }
      const error: StackMessage | undefined = errorStack.stack_pop();
      return { ok: false, message: error ? error_stripDebugPrefix(error.message) : 'Failed to prefetch /bin' };
    },
  );
  if (pluginsResult.ok) {
    result.plugins = pluginsResult.count;
    result.pipelines = pluginsResult.pipelineCount;
    reporter?.row_log('ok', 'Plugins', `Cached ${count_noun(pluginsResult.count ?? 0, 'plugin')}`);
    reporter?.row_log('ok', 'Pipelines', `Cached ${count_noun(pluginsResult.pipelineCount ?? 0, 'pipeline')}`);
  } else {
    result.failures.push('Plugins');
    reporter?.row_log('fail', 'Plugins', pluginsResult.message || 'Failed to prefetch /bin');
  }
}

/**
 * Resolves `/etc/group` behind the prompt.
 *
 * @param reporter - Host status logger, or null.
 * @param reportSettlement - Whether outcomes arriving after boot are reported.
 * @param result - The warm-up's deferred steps; written.
 */
function groupsStep_defer(reporter: StartupWarmupReporter | null, reportSettlement: boolean, result: StartupWarmupCache): void {
  if (session.offline) {
    reporter?.row_log('skip', 'Groups', 'Offline mode');
    return;
  }
  result.deferred.push(warmup_defer(
    'Groups',
    'Resolving /etc/group behind the prompt',
    reporter,
    reportSettlement,
    async (): Promise<PrefetchResult> => {
      const projection: Result<string> = await vfsDispatcher.read('/etc/group');
      if (projection.ok) {
        const count: number = projection.value.split('\n').filter(Boolean).length;
        return { ok: true, count };
      }
      const error: StackMessage | undefined = errorStack.stack_pop();
      return { ok: false, message: error?.message ?? 'Failed to resolve /etc/group' };
    },
    (outcome: PrefetchResult): string => `Cached ${count_noun(outcome.count ?? 0, 'group')}`,
  ));
}

/**
 * Indexes the PACS query back catalogue behind the prompt. It resumes from
 * the index's floor, so a restored index walks only what arrived since — and
 * a cold one pays the whole walk once, behind the prompt, never in front of
 * a query.
 *
 * @param reporter - Host status logger, or null.
 * @param reportSettlement - Whether outcomes arriving after boot are reported.
 * @param checkpointIdentity - The identity whose checkpoints this boot restored, or null.
 * @returns The deferred step.
 */
function queriesSweep_defer(reporter: StartupWarmupReporter | null, reportSettlement: boolean, checkpointIdentity: string | null): DeferredWarmup {
  return warmup_defer(
    'Queries',
    'Indexing prior PACS queries behind the prompt',
    reporter,
    reportSettlement,
    async (): Promise<PrefetchResult> => {
      // Every identity's queries, not just this one's: the index is also
      // the log that `/net/pacs/queries` lists, and that log has always
      // shown whatever CUBE holds. A replay stays scoped to the asking
      // identity by the index key, not by what was swept.
      const swept: Result<QuerySweepResult> = await queryIndex_sweep();
      if (!swept.ok) {
        const error: StackMessage | undefined = errorStack.stack_pop();
        return { ok: false, message: error?.message ?? 'Failed to index prior PACS queries' };
      }
      if (swept.value.bounded) {
        return {
          ok: false,
          message: `${count_noun(swept.value.total, 'PACS query', 'PACS queries')} indexed, stopped at the page bound — the index is incomplete`,
        };
      }
      // Made durable here rather than left to the debounced writer: that
      // timer is unref'd, so a one-shot `chell -c` would exit before it
      // fired and throw away a walk of the whole collection. The sweep is
      // the expensive thing; it is saved the moment it is worth saving.
      if (checkpointIdentity !== null) {
        await queryIndexCheckpoint_save(checkpointIdentity).catch((): void => {
          /* the debounced writer retries on the next mutation */
        });
      }
      return {
        ok: true,
        count: swept.value.total,
        pipelineCount: swept.value.indexed,
      };
    },
    // The amount of queries the index holds, and how many this top-up added
    // — a resume that found nothing new says just the total, not "1".
    (outcome: PrefetchResult): string => {
      const total: number = outcome.count ?? 0;
      const fresh: number = outcome.pipelineCount ?? 0;
      return `${count_noun(total, 'PACS query', 'PACS queries')} indexed${fresh > 0 ? `, ${String(fresh)} new` : ''}`;
    },
  );
}

/**
 * Warms the identity's feeds, `/PUBLIC`, `/SHARED` and the PACS query index, all behind the prompt.
 *
 * @param flags - Resource caches selected by the host's boot flags.
 * @param user - Authenticated username used to construct the feed path.
 * @param reporter - Host status logger, or null.
 * @param reportSettlement - Whether outcomes arriving after boot are reported.
 * @param checkpointIdentity - The identity whose checkpoints this boot restored, or null.
 * @param result - The warm-up's deferred steps; written.
 */
function feedSteps_defer(
  flags: StartupWarmupFlags,
  user: string | undefined,
  reporter: StartupWarmupReporter | null,
  reportSettlement: boolean,
  checkpointIdentity: string | null,
  result: StartupWarmupCache,
): void {
  if (session.offline || !flags.feeds) {
    reporter?.row_log('skip', 'Feeds', session.offline ? 'Offline mode' : 'Prefetch disabled');
    return;
  }
  const feedPath: string | undefined = user ? `/home/${user}/feeds` : undefined;
  if (feedPath) {
    result.deferred.push(warmup_defer(
      'Feeds',
      `Warming ${feedPath} behind the prompt`,
      reporter,
      reportSettlement,
      (): Promise<PrefetchResult> => prefetch_path(feedPath),
      (outcome: PrefetchResult): string => `Cached ${count_noun(outcome.count ?? 0, 'item')} from ${feedPath}`,
    ));
  } else {
    reporter?.row_log('skip', 'Feeds', 'No user context');
  }

  if (flags.publicFeeds) {
    result.deferred.push(warmup_defer(
      'Public',
      'Warming /PUBLIC behind the prompt',
      reporter,
      reportSettlement,
      (): Promise<PrefetchResult> => prefetch_path('/PUBLIC'),
      (outcome: PrefetchResult): string => `Cached ${count_noun(outcome.count ?? 0, 'item')} from /PUBLIC`,
    ));
  }

  // `/SHARED` is where another identity's work becomes visible, and it
  // had no step at all: nothing to fail, so a CUBE that stopped serving
  // shared paths stayed silent until somebody went looking.
  result.deferred.push(warmup_defer(
    'Shared',
    'Warming /SHARED behind the prompt',
    reporter,
    reportSettlement,
    (): Promise<PrefetchResult> => prefetch_path('/SHARED'),
    (outcome: PrefetchResult): string => `Cached ${count_noun(outcome.count ?? 0, 'item')} from /SHARED`,
  ));

  result.deferred.push(queriesSweep_defer(reporter, reportSettlement, checkpointIdentity));
}

/** What the jobs index's first step left: the roster's delta, or the cold walk under way. */
interface JobsIndexing {
  /** The feeds a restored roster's delta brought in. */
  rosterAdded: number[];
  /** The cold walk of the whole feed index, when one was begun. */
  coldIndex: Promise<number[]> | null;
}

/**
 * The Jobs row: what was restored and what walks behind, or why a
 * checkpoint was refused. A checkpoint that was there and refused is said,
 * with why: a boot that reads like a first boot hides a torn index.
 *
 * @param checkpoint - The /proc checkpoint's restore, or null when none was tried.
 * @param jobsResult - The index's first step.
 * @param rosterAdded - The feeds the roster's delta brought in.
 * @returns The row's message.
 */
function jobsLine_compose(checkpoint: ProcCheckpointRestoreResult | null, jobsResult: PrefetchResult, rosterAdded: number[]): string {
  const torn: number = checkpoint?.torn?.length ?? 0;
  const refused: boolean = checkpoint !== null && !checkpoint.restored && checkpoint.reason !== undefined && checkpoint.reason !== 'no checkpoint';
  return checkpoint?.restored
    ? `Restored ${count_noun(checkpoint.count, 'job')}${checkpoint.migrated ? ' (checkpoint migrated to per-feed shards)' : ''}; ${count_noun(jobsResult.count ?? 0, 'feed')}, ${String(rosterAdded.length)} new — full roster refresh in background${torn > 0 ? `; ${count_noun(torn, 'feed')} with a torn shard walks again` : ''}`
    : `${refused ? `Checkpoint refused (${checkpoint?.reason ?? ''}); indexing` : 'Indexing'} the feed list in background — /proc/jobs fills in as it lands`;
}

/**
 * Begins the topology behind the prompt. Restored topology is in service
 * now and visits keep each feed current; the full roster walk catches feeds
 * that changed or vanished while the daemon was away, and the data facts
 * and package sweep a restore skips run beside it. A cold boot's topology
 * follows its index walk. The index whole, the session lays the universe
 * out once for every surface (in a worker thread, off the lane).
 *
 * @param checkpoint - The /proc checkpoint's restore, or null when none was tried.
 * @param coldIndex - The cold index walk, when one was begun.
 * @param reporter - Host status logger, or null.
 * @param reportSettlement - Whether outcomes arriving after boot are reported.
 */
function topologySweep_follow(checkpoint: ProcCheckpointRestoreResult | null, coldIndex: Promise<number[]> | null, reporter: StartupWarmupReporter | null, reportSettlement: boolean): void {
  let topologySweep: Promise<void>;
  if (checkpoint?.restored) {
    // A restore is complete only when it holds every roster feed: the index then walks the feeds the checkpoint
    // lacks (it skips the ones it holds) and is called complete when the last lands, as a cold start is.
    topologySweep = procRoster_sync(true).then((changed: number[]): Promise<void> => {
      if (changed.length > 0) {
        reporter?.row_log('ok', 'Roster', `${count_noun(changed.length, 'feed')} moved while away; each refreshes on its next visit`);
      }
      return procTopology_warmup();
    });
    // Nor does its package sweep: an identity with no whole package store of its own is swept beside the walk, never holding it.
    void pipelinePackages_restore().then((whole: boolean): Promise<void> | undefined => (whole ? undefined : pipelinePackages_sweep()))
      .catch((error: unknown): void => { reporter?.row_log('fail', 'Packages', `Sweep failed: ${error instanceof Error ? error.message : String(error)}`); });
  } else {
    const index: Promise<number[]> = coldIndex ?? Promise.resolve([]);
    topologySweep = index.then((): Promise<void> => procTopology_warmup());
  }
  // A layout it already keeps is left as it is.
  void topologySweep.then((): void => {
    if (procTopology_status().state !== 'complete') return;
    void universeLayouts_warm(() => procUniverseModel_build().feeds);
  }, (): void => { /* no index, no layout */ });
  if (!reportSettlement) {
    void topologySweep.catch((): void => { /* failure is visible through proc lifecycle state */ });
    return;
  }
  // Each retry is a row: which try, what failed, and when the next begins.
  const retries_stop: () => void = procTopologyRetry_listen((retry: ProcTopologyRetry): void => {
    reporter?.row_log('retry', 'Topology', topologyRetry_describe(retry));
  });
  void topologySweep.then(
    (): void => {
      retries_stop();
      const topology: ProcTopologyStatus = procTopology_status();
      if (topology.state !== 'complete') {
        reporter?.row_log('fail', 'Topology', `Warm-up failed: ${topology.failure ?? 'the topology index did not complete'}`);
        return;
      }
      const cache = procCache_get();
      const feeds: number = cache.warmupProgress_get().total;
      reporter?.row_log('ok', 'Topology', `Ready — ${count_noun(feeds, 'feed')}, ${count_noun(cache.instances_count(), 'job')} indexed`);
    },
    (error: unknown): void => {
      retries_stop();
      const message: string = error instanceof Error ? error.message : String(error);
      reporter?.row_log('fail', 'Topology', `Warm-up failed: ${message}`);
    },
  );
}

/**
 * Why a session keeps no /proc index on disk, or null when it does: a daemon
 * with a connected identity keeps one; an interactive session, or one with
 * no user or no identity, does not.
 *
 * @param user - Authenticated username, when there is one.
 * @param reportSettlement - Whether this is a daemon host.
 * @param identity - The session's identity, or null when it names none.
 * @returns The reason it is not kept, or null.
 *
 * @example
 * procKeeping_refusal('chris', false, null); // 'an interactive session keeps no /proc index on disk'
 */
export function procKeeping_refusal(user: string | undefined, reportSettlement: boolean, identity: string | null): string | null {
  if (!reportSettlement) return 'an interactive session keeps no /proc index on disk';
  if (!user) return 'no authenticated user to keep it under';
  if (identity === null) return 'the session names no identity to keep it under';
  return null;
}

/**
 * Says a daemon's /proc index is not kept on disk: a failed row in the
 * readout, and a failure the prompt (and ARGUS's INDEX row) carries.
 *
 * @param why - Why it is not kept.
 * @param reporter - Host status logger, or null.
 *
 * @example
 * keepingRefusal_say('the session names no identity to keep it under', reporter);
 */
function keepingRefusal_say(why: string, reporter: StartupWarmupReporter | null): void {
  const message: string = `/proc index not kept on disk: ${why}`;
  warmupFailure_note(KEEPING_LABEL, message);
  reporter?.row_log('fail', KEEPING_LABEL, message);
}

/**
 * Restores the identity's /proc checkpoint and arms its writer, or says why
 * the index is not kept: the warm-up row in a daemon's readout, a failure
 * the prompt carries until it clears, and the keeping state `proc stat`
 * reads. A daemon that silently kept nothing ran 31 hours on pangea with no
 * `proc/` folder and nothing to say so.
 *
 * @param user - Authenticated username, when there is one.
 * @param reportSettlement - Whether this is a daemon host.
 * @param reporter - Host status logger, or null.
 * @returns The restore, or null when none was tried.
 *
 * @example
 * const checkpoint: ProcCheckpointRestoreResult | null = await procCheckpoint_arm('chris', true, reporter);
 */
async function procCheckpoint_arm(
  user: string | undefined,
  reportSettlement: boolean,
  reporter: StartupWarmupReporter | null,
): Promise<ProcCheckpointRestoreResult | null> {
  const identity: string | null = reportSettlement && user ? await sessionIdentity_name() : null;
  if (identity === null) {
    const why: string = procKeeping_refusal(user, reportSettlement, identity) ?? 'the session names no identity to keep it under';
    procCheckpointKeeping_refuse(why);
    // An interactive session never kept one: its readout scrolls away, and saying so at every prompt is noise.
    if (reportSettlement) keepingRefusal_say(why, reporter);
    return null;
  }
  const checkpoint: ProcCheckpointRestoreResult = await procCheckpoint_restore(identity);
  procCheckpoint_watch(identity);
  const keeping: ProcCheckpointKeeping = procCheckpointKeeping_get();
  if (keeping.kept) {
    warmupFailure_clear(KEEPING_LABEL);
    reporter?.row_log('ok', KEEPING_LABEL, '/proc index kept on disk as it is read');
    // Once something is on disk (what a restore holds, or a cold start's first write), the readout says what.
    const listen_stop: () => void = procCheckpointKeeping_listen((now: ProcCheckpointKeeping): void => {
      if (!now.kept || now.failure !== undefined || now.bytes === undefined || now.writtenAt === undefined) return;
      listen_stop();
      reporter?.row_log('ok', KEEPING_LABEL, procKeeping_describe(now).text);
    });
  } else {
    keepingRefusal_say(keeping.why ?? 'no writer was armed', reporter);
  }
  return checkpoint;
}

/**
 * Indexes /proc/jobs, a step that blocks boot: a restored roster goes into
 * service on a delta (feeds newer than the highest restored id); a cold
 * boot's walk of the whole feed index (a page per hundred feeds, each page
 * CUBE's slowest list) runs behind the listening daemon, as a restored
 * roster's full walk does — in front of it, an identity that sees thousands
 * of feeds outlasted the door's wait and never booted. A /proc read that
 * arrives first joins the walk. The topology then follows behind the prompt.
 *
 * @param user - Authenticated username, when there is one.
 * @param draw - How the step draws while it runs.
 * @param reporter - Host status logger, or null.
 * @param reportSettlement - Whether outcomes arriving after boot are reported.
 * @param result - The warm-up's failures; written.
 */
async function jobsStep_run(
  user: string | undefined,
  draw: WarmupDraw,
  reporter: StartupWarmupReporter | null,
  reportSettlement: boolean,
  result: StartupWarmupCache,
): Promise<void> {
  const checkpoint: ProcCheckpointRestoreResult | null = await procCheckpoint_arm(user, reportSettlement, reporter);
  const indexing: JobsIndexing = { rosterAdded: [], coldIndex: null };
  const jobsResult: PrefetchResult = await startupPrefetch_retry(
    'Jobs',
    'Indexing /proc/jobs (feed list)...',
    draw,
    reporter,
    async (): Promise<PrefetchResult> => {
      try {
        if (checkpoint?.restored) {
          indexing.rosterAdded = await procRoster_bootSync();
        } else {
          const coldIndex: Promise<number[]> = procCache_refresh();
          indexing.coldIndex = coldIndex;
          coldIndex.catch((): void => {
            if (procCache_get().lifecycle_get().checkpointAt) procCache_get().cache_clear();
          });
        }
        return { ok: true, count: procCache_get().feedIDs_get().length };
      } catch (error: unknown) {
        if (procCache_get().lifecycle_get().checkpointAt) procCache_get().cache_clear();
        const message: string = error instanceof Error ? error.message : String(error);
        return { ok: false, message };
      }
    },
  );
  if (!jobsResult.ok) {
    result.failures.push('Jobs');
    reporter?.row_log('fail', 'Jobs', jobsResult.message || 'Failed to index /proc/jobs');
    return;
  }
  reporter?.row_log('ok', 'Jobs', jobsLine_compose(checkpoint, jobsResult, indexing.rosterAdded));
  errorStack.scope_run((): void => { topologySweep_follow(checkpoint, indexing.coldIndex, reporter, reportSettlement); });
}

/**
 * The warm-up itself: see {@link startupWarmup_run}, whose arguments these are.
 *
 * Feed movement dirties the listings inside a feed; an arrival or a
 * departure changes the folder a feed appears *in*. The roster speaks only
 * in feed ids, so the host names those folders once here, and says which is
 * which: a public feed landing must not dirty this identity's own feeds
 * folder. The shared and public roots are known without an authenticated
 * user; only the identity's own folder needs one.
 *
 * @param flags - Resource caches selected by the host's boot flags.
 * @param user - Authenticated username used to construct the feed path.
 * @param draw - How the blocking steps draw while they run.
 * @param reporter - Host status logger, or null for silent status reporting.
 * @param reportSettlement - Whether to report outcomes that arrive after boot.
 * @returns Cache counts and the labels of any failed warm-up operations.
 *
 * @example
 * const cache: StartupWarmupCache = await startupWarmup_walk(flags, user, { interactive: true, statusWidth: 9 }, null, false);
 */
async function startupWarmup_walk(
  flags: StartupWarmupFlags,
  user: string | undefined,
  draw: WarmupDraw,
  reporter: StartupWarmupReporter | null,
  reportSettlement: boolean,
): Promise<StartupWarmupCache> {
  const result: StartupWarmupCache = { failures: [], deferred: [] };
  procCache_get().rosterFolders_set({
    ...(user !== undefined ? { owner: user, own: `/home/${user}/feeds` } : {}),
    shared: '/SHARED',
    public: '/PUBLIC',
  });
  // A step with nothing to do says so at once: the warm-up waits only on work, so an offline session's
  // skipped rows are all said before the warm-up first waits.
  const checkpointIdentity: string | null = !session.offline && user ? await checkpoints_restore(reporter) : null;
  if (!session.offline && flags.plugins) {
    await pluginsStep_run(draw, reporter, result);
  } else {
    const why: string = session.offline ? 'Offline mode' : 'Prefetch disabled';
    reporter?.row_log('skip', 'Plugins', why);
    reporter?.row_log('skip', 'Pipelines', why);
  }
  groupsStep_defer(reporter, reportSettlement, result);
  feedSteps_defer(flags, user, reporter, reportSettlement, checkpointIdentity, result);
  if (!session.offline && flags.jobs) {
    await jobsStep_run(user, draw, reporter, reportSettlement, result);
  } else {
    reporter?.row_log('skip', 'Jobs', session.offline ? 'Offline mode' : 'Prefetch disabled');
  }
  return result;
}
