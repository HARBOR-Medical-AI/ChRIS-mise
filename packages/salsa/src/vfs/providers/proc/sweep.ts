/**
 * @file The /proc tree's topology index, built feed by feed.
 *
 * The index is every roster feed's jobs, each read with its own `feed_id=`
 * listing: a few feeds at a time, the feeds a session has visited first,
 * then those with jobs still running, then the newest. It never reads
 * CUBE's unfiltered list of every plugin instance: that list is sorted by
 * an unindexed column and counted on every page, so for an identity that
 * sees a million jobs each page sorted and counted the whole table.
 *
 * A feed whose walk fails goes to the back of the queue and every walk
 * pauses for a backoff that each landed feed resets; `proc retry` cuts a
 * pause short, or resumes an index that did end in failure. A feed the
 * cache already holds (a restored checkpoint, a visit) is skipped, and the
 * index reads complete only when every roster feed is in it. A finished
 * index starts the quiet settlement tails (join edges, data facts, pipeline
 * packages).
 *
 * Key components:
 * - procTopology_warmup, procTopology_retry: start, resume.
 * - procTopologyRetryPolicy_set, procTopologyRetry_listen: the retry's policy, and who hears each retry.
 * - procTopology_status, procTopology_await, ProcTopologyStatus: its lifecycle.
 * - procTopologyPage_lastMs: how long the last instance page took.
 * - procCache_refresh: the cache rebuilt, whole or for one feed.
 * - procDataFacts_start: the data facts of every feed that has none.
 * - procVisitState_reset: all visit bookkeeping forgotten.
 *
 * Typical usage:
 * ```typescript
 * void procTopology_warmup();
 * ```
 *
 * Dependencies: `@fnndsc/cumin` (cache, identity changes), `../../../dag/feedJoins`,
 * `../../../dag/feedData`, `../../../pipelines/packages`, `./book`, `./feedTopology`,
 * `./catchup`, `./feedIndex`.
 *
 * @module
 */

import {
  chrisConnection,
  identityChange_listen,
  procCache_get,
  type ProcCache,
  type ProcFeed,
  way_give,
} from '@fnndsc/cumin';

import { book_get, SWEEP_FEEDS_IN_FLIGHT, type ProcTopologyRetry, type ProcTopologyRun, type ProcTopologySweepState } from './book.js';
import { procTopologyCatchup_reset } from './catchup.js';
import { cache_ensure, procCache_build } from './feedIndex.js';
import { dataFactsIO_get, feedInstances_ensureLoaded, procFeed_evict } from './feedTopology.js';
import { procDataFacts_sweep } from '../../../dag/feedData.js';
import { procJoins_sweep } from '../../../dag/feedJoins.js';
import { pipelinePackages_sweep } from '../../../pipelines/packages.js';

/** Lifecycle states for the session's topology index. */
export type ProcTopologyState = 'idle' | 'running' | 'retrying' | 'complete' | 'failed';

/**
 * Observable lifecycle of the session's topology index.
 *
 * @example
 * const status: ProcTopologyStatus = procTopology_status();
 */
export interface ProcTopologyStatus {
  /** Current lifecycle state. */
  state: ProcTopologyState;
  /** Failure reason when `state` is `failed`. */
  failure?: string;
  /** The retry under way when `state` is `retrying`: the try, the last failure, and when it begins. */
  retry?: ProcTopologyRetry;
}

/**
 * Forgets all visit bookkeeping (tests, and a cache cleared underneath us).
 */
export function procVisitState_reset(): void {
  book_get().procCacheBuildPromise = null;
  book_get().feedVisits.clear();
  book_get().feedVisitInflight.clear();
  book_get().rosterWalkedAt = 0;
  book_get().rosterSyncInflight = null;
  book_get().rosterSyncInflightFull = false;
  book_get().rosterSyncedAt = 0;
  book_get().pipelineBackfill = null;
  Object.assign(book_get().pipelineBackfillProgress, { pages: 0, read: 0, running: false });
  book_get().rosterTotals = { owned: null, public: null };
  procTopologyCatchup_reset();
}

/**
 * How the index retries a failed feed: the first pause, the longest, and
 * how many tries in a row before it ends in failure.
 *
 * @example
 * const policy: ProcTopologyRetryPolicy = { firstMs: 5_000, capMs: 300_000, attempts: Infinity };
 */
export interface ProcTopologyRetryPolicy {
  /** The pause before the first retry, in milliseconds; each failure after doubles it. */
  firstMs: number;
  /** The longest pause, in milliseconds. */
  capMs: number;
  /** How many failures in a row before the index ends in failure; Infinity retries while the session lives. */
  attempts: number;
}

/**
 * The index's retry policy. Indexing every feed an admin sees runs for hours
 * and crosses any CUBE restart or slow hour; at a five-minute cap a retry
 * costs one request, and a bound would only bring back the dead end `proc
 * retry` was the sole way out of. The status names every try, so none is silent.
 */
const RETRY_POLICY_DEFAULT: ProcTopologyRetryPolicy = { firstMs: 5_000, capMs: 300_000, attempts: Number.POSITIVE_INFINITY };

/** The policy in force. */
let retryPolicy: ProcTopologyRetryPolicy = { ...RETRY_POLICY_DEFAULT };

/** Who hears each retry the index schedules. */
const retryListeners: Set<(retry: ProcTopologyRetry) => void> = new Set();

/**
 * Sets how the index retries a failed feed, or restores the default.
 *
 * @param policy - The parts to change, or null for the default.
 *
 * @example
 * procTopologyRetryPolicy_set({ attempts: 0 }); // a failed feed ends the index
 */
export function procTopologyRetryPolicy_set(policy: Partial<ProcTopologyRetryPolicy> | null): void {
  retryPolicy = { ...RETRY_POLICY_DEFAULT, ...(policy ?? {}) };
}

/**
 * Hears each retry the index schedules: a host's readout says it.
 *
 * @param listener - Called with the retry as it is scheduled.
 * @returns Stops listening.
 *
 * @example
 * const stop: () => void = procTopologyRetry_listen((retry) => log(retry.attempt));
 */
export function procTopologyRetry_listen(listener: (retry: ProcTopologyRetry) => void): () => void {
  retryListeners.add(listener);
  return (): void => { retryListeners.delete(listener); };
}

/**
 * The pause before a try: the first step doubled per failure in a row, at most the cap.
 *
 * @param attempt - The try, from 1.
 * @returns Milliseconds.
 */
function retryDelay_compute(attempt: number): number {
  return Math.min(retryPolicy.capMs, retryPolicy.firstMs * 2 ** (attempt - 1));
}

/**
 * Whether an index run may go on: it was not told to stop, and it is still
 * the session's (a change of identity or `proc refresh` replaces it).
 *
 * @param run - The run's handle.
 * @returns True while it may.
 */
function run_isLive(run: ProcTopologyRun): boolean {
  return !run.stopped && book_get().procTopologyRun === run;
}

/**
 * Waits until the next try, or until `proc retry`, a replacing refresh, or a
 * change of identity cuts the wait short. The timer never holds the process
 * open and is cleared however the wait ends.
 *
 * @param run - The run's handle; its `wake` ends the wait.
 * @param delayMs - How long to wait.
 * @returns Resolves when the wait ends.
 */
function retryWait_sleep(run: ProcTopologyRun, delayMs: number): Promise<void> {
  return new Promise<void>((resolve: () => void): void => {
    const wait_end = (): void => {
      clearTimeout(timer);
      identity_off();
      run.wake = null;
      resolve();
    };
    const timer: NodeJS.Timeout = setTimeout(wait_end, delayMs);
    timer.unref();
    const identity_off: () => void = identityChange_listen(wait_end);
    run.wake = wait_end;
  });
}

/**
 * After a feed's walk fails: one pause for every walk, longer for each
 * failure in a row. Walks that fail while a pause is under way join it.
 *
 * @param run - The run's handle.
 * @param error - The failure.
 * @returns Resolves when the pause ends.
 * @throws {Error} The failure, when the policy's tries are spent or the run is replaced.
 */
async function failure_pause(run: ProcTopologyRun, error: unknown): Promise<void> {
  if (run.pause === null) {
    const attempt: number = (run.retry?.attempt ?? 0) + 1;
    if (!run_isLive(run) || attempt > retryPolicy.attempts) throw error;
    const delayMs: number = retryDelay_compute(attempt);
    run.retry = { attempt, error: error instanceof Error ? error.message : String(error), nextAt: Date.now() + delayMs };
    for (const retry_hear of retryListeners) retry_hear({ ...run.retry });
    run.pause = retryWait_sleep(run, delayMs).finally((): void => { run.pause = null; });
  }
  await run.pause;
  if (!run_isLive(run)) throw error;
}

/**
 * The order feeds are indexed in: those a session has visited, then those
 * with jobs still running, then the newest; a feed that failed in this run
 * goes after every other.
 *
 * @param cache - The cache.
 * @param state - The run's state: the feeds that failed.
 * @returns Roster feeds the cache holds no topology for, in that order.
 */
function feedsToIndex_order(cache: ProcCache, state: ProcTopologySweepState): number[] {
  const visited: Set<number> = new Set(book_get().feedVisits.keys());
  const feed_rank = (feed: ProcFeed): number => {
    if (state.failedFeedIDs.has(feed.id)) return 3;
    if (visited.has(feed.id)) return 0;
    return feed.startedJobs + feed.scheduledJobs + feed.createdJobs > 0 ? 1 : 2;
  };
  return cache.feedIDs_get()
    .map((feedID: number): ProcFeed | undefined => cache.feed_get(feedID))
    .filter((feed: ProcFeed | undefined): feed is ProcFeed => feed !== undefined && !cache.topologyLoaded_has(feed.id))
    .sort((a: ProcFeed, b: ProcFeed): number =>
      feed_rank(a) - feed_rank(b) || b.creationDate.localeCompare(a.creationDate) || b.id - a.id)
    .map((feed: ProcFeed): number => feed.id);
}

/**
 * Sets the index's progress: roster feeds it holds, of all of them.
 *
 * @param cache - The cache.
 */
function feedProgress_report(cache: ProcCache): void {
  const feedIDs: number[] = cache.feedIDs_get();
  const indexed: number = feedIDs.filter((feedID: number): boolean => cache.topologyLoaded_has(feedID)).length;
  cache.warmup_progress(indexed, feedIDs.length);
}

/**
 * One of the index's walkers: takes the next feed from the queue and walks
 * it, until the queue is empty or the run is replaced. A feed that fails
 * goes to the back of the queue after a pause.
 *
 * @param queue - The feeds still to walk (shared, consumed).
 * @param state - The run's state.
 * @param run - The run's handle.
 * @returns Resolves when the queue is empty or the run stops.
 * @throws {Error} A failure, when the policy's tries are spent.
 */
async function feedQueue_walk(queue: number[], state: ProcTopologySweepState, run: ProcTopologyRun): Promise<void> {
  const cache: ProcCache = procCache_get();
  for (;;) {
    if (run.pause !== null) await run.pause;
    await way_give();
    if (!run_isLive(run)) return;
    const feedID: number | undefined = queue.shift();
    if (feedID === undefined) return;
    if (!cache.feed_get(feedID) || cache.topologyLoaded_has(feedID)) continue;
    try {
      await feedInstances_ensureLoaded(feedID);
      state.failedFeedIDs.delete(feedID);
      // A feed landed: the backoff starts again from its first step.
      run.retry = null;
      feedProgress_report(cache);
    } catch (error: unknown) {
      state.failedFeedIDs.add(feedID);
      queue.push(feedID);
      await failure_pause(run, error);
    }
  }
}

/**
 * Builds the topology index feed by feed from the roster, a few feeds at a
 * time, until every roster feed is in it; feeds the roster gains meanwhile
 * are taken in the next round. Only then is the index complete.
 *
 * @param state - The run's state, kept across a resume.
 * @param run - The run's handle.
 * @returns Resolves when every roster feed is indexed.
 * @throws {Error} When not connected, when the policy's tries are spent, or when the run is replaced.
 */
async function procTopology_run(state: ProcTopologySweepState, run: ProcTopologyRun): Promise<void> {
  await cache_ensure();
  const cache: ProcCache = procCache_get();
  const client = await chrisConnection.client_get();
  if (!client) throw new Error('not connected');
  let queue: number[] = feedsToIndex_order(cache, state);
  if (queue.length > 0) cache.lifecycle_set('reconciling');
  while (queue.length > 0) {
    feedProgress_report(cache);
    const walkers: Promise<void>[] = [];
    for (let i = 0; i < Math.min(SWEEP_FEEDS_IN_FLIGHT, queue.length); i++) walkers.push(feedQueue_walk(queue, state, run));
    try {
      await Promise.all(walkers);
    } catch (error: unknown) {
      // The other walkers stop at their next feed.
      run.stopped = true;
      throw error;
    }
    if (!run_isLive(run)) throw new Error('the index was replaced before it completed');
    queue = feedsToIndex_order(cache, state);
  }
  feedProgress_report(cache);
  cache.warmup_complete();
}

/**
 * Creates an empty state for a fresh index run.
 *
 * @returns New run state.
 */
function procTopologyState_create(): ProcTopologySweepState {
  return { failedFeedIDs: new Set<number>() };
}

/**
 * Starts one index run from the supplied state.
 *
 * @param state - The run's state, fresh or resumed.
 * @returns The in-flight index promise.
 */
function procTopology_start(state: ProcTopologySweepState): Promise<void> {
  book_get().procTopologyFailure = undefined;
  book_get().procTopologyResumeState = state;
  const run: ProcTopologyRun = { retry: null, wake: null, stopped: false, pause: null };
  book_get().procTopologyRun = run;
  const sweep: Promise<void> = procTopology_run(state, run);
  book_get().procTopologyPromise = sweep;
  sweep.then(
    (): void => {
      if (book_get().procTopologyPromise !== sweep) return;
      book_get().procTopologyPromise = null;
      if (procCache_get().warmupComplete) {
        book_get().procTopologyFailure = undefined;
        book_get().procTopologyResumeState = null;
        procSettlementTails_run();
      } else {
        book_get().procTopologyFailure = 'the topology index ended before it completed';
      }
    },
    (error: unknown): void => {
      if (book_get().procTopologyPromise !== sweep) return;
      book_get().procTopologyPromise = null;
      procCache_get().warmup_abort();
      book_get().procTopologyFailure = error instanceof Error ? error.message : String(error);
    },
  );
  return sweep;
}

/**
 * Reads the data facts of every feed that has none yet (see
 * `dag/feedData.ts`): the index's tail.
 *
 * @returns How many feeds were read; zero when a sweep is already under way.
 */
export async function procDataFacts_start(): Promise<number> {
  try {
    return await procDataFacts_sweep(dataFactsIO_get());
  } catch {
    return 0;
  }
}

/**
 * Kicks the quiet settlement tails once the topology index is complete:
 * every unresolved `ts` join resolves in the background (so first diagrams
 * are pure cache, and the checkpoint persists them), and the pipeline
 * package store sweeps unseen registered pipelines. Both are best-effort —
 * a failure leaves the lazy paths intact.
 */
function procSettlementTails_run(): void {
  void procJoins_sweep().catch((): void => { /* lazy resolution remains */ });
  void procDataFacts_start();
  void pipelinePackages_sweep().catch((): void => { /* lazy fetch remains */ });
}

/**
 * Starts or joins the session's topology index.
 *
 * @returns The single in-flight index promise.
 */
export function procTopology_warmup(): Promise<void> {
  const sweeping: Promise<void> | null = book_get().procTopologyPromise;
  if (sweeping) return sweeping;
  return procTopology_start(procTopologyState_create());
}

/**
 * Resumes an index that ended in failure (the feeds it holds are skipped),
 * or cuts a retrying index's pause short so its next try begins now.
 *
 * @returns The resumed index promise, or the active one when one is running.
 * @throws {Error} When there is no failed index to retry.
 */
export function procTopology_retry(): Promise<void> {
  const sweeping: Promise<void> | null = book_get().procTopologyPromise;
  if (sweeping) {
    book_get().procTopologyRun?.wake?.();
    return sweeping;
  }
  if (book_get().procTopologyFailure === undefined) {
    throw new Error('no failed topology sweep to retry');
  }
  const resume: ProcTopologySweepState | null = book_get().procTopologyResumeState;
  if (resume) return procTopology_start(resume);
  throw new Error('no failed topology sweep to retry');
}

/**
 * Reports the session's topology index lifecycle.
 *
 * @returns A snapshot of the lifecycle state, its retry, and any failure reason.
 */
export function procTopology_status(): ProcTopologyStatus {
  const retry: ProcTopologyRetry | null | undefined = book_get().procTopologyRun?.retry;
  if (book_get().procTopologyPromise && retry) return { state: 'retrying', failure: undefined, retry: { ...retry } };
  if (book_get().procTopologyPromise) return { state: 'running', failure: undefined };
  if (book_get().procTopologyFailure !== undefined) return { state: 'failed', failure: book_get().procTopologyFailure };
  if (procCache_get().warmupComplete) return { state: 'complete', failure: undefined };
  return { state: 'idle', failure: undefined };
}

/**
 * How long the last page of a feed's jobs took: a CUBE slowing towards the
 * page timeout shows here before it reaches it.
 *
 * @returns Milliseconds, or null before a page has landed.
 *
 * @example
 * const ms: number | null = procTopologyPage_lastMs();
 */
export function procTopologyPage_lastMs(): number | null {
  return book_get().instancePageLastMs;
}

/**
 * Waits for the active topology index without starting another.
 *
 * @returns A promise that resolves when the active index finishes, or
 * immediately when none is running.
 */
export async function procTopology_await(): Promise<void> {
  const sweep: Promise<void> | null = book_get().procTopologyPromise;
  if (sweep) await sweep;
}

/**
 * Rebuilds the ProcCache, optionally scoped to one feed.
 *
 * A full refresh returns feeds whose topology merits reload after the feed-index
 * comparison. Callers performing an explicit `proc refresh` can ignore that
 * result and run a new topology index.
 *
 * @param feedID - One feed to force-refresh, or undefined for the full feed index.
 * @returns IDs whose topology is new, changed, or currently active.
 */
export async function procCache_refresh(feedID?: number): Promise<number[]> {
  if (feedID !== undefined) {
    await procFeed_evict(feedID);
    await feedInstances_ensureLoaded(feedID);
    return [feedID];
  } else {
    const activeSweep: Promise<void> | null = book_get().procTopologyPromise;
    // The index is being replaced: a pending pause ends now, and no walker takes another feed.
    const run: ProcTopologyRun | null = book_get().procTopologyRun;
    if (run) {
      run.stopped = true;
      run.wake?.();
    }
    if (activeSweep) {
      try {
        await activeSweep;
      } catch {
        // A full refresh replaces any failed index with a new idle lifecycle.
      }
    }
    book_get().procTopologyPromise = null;
    book_get().procTopologyFailure = undefined;
    book_get().procTopologyResumeState = null;
    book_get().procTopologyRun = null;
    procCache_get().warmup_reset();
    book_get().feedVisits.clear();
    return procCache_build();
  }
}
