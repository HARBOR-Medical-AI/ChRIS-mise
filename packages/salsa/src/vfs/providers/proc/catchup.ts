/**
 * @file The topology catch-up queue of the /proc tree.
 *
 * A feed the roster gains after the sweep — found by the watcher's delta,
 * shared to this identity, or restored from a roster whose shard was never
 * written — has a row but no jobs, so its SIZE and TIME read as dashes
 * until someone opens it (the only thing that walked a feed's jobs). Every
 * roster sync queues the feeds it leaves without topology, and one
 * detached walk at a time lands them: a feed-scoped page or two each, off
 * the lane, annunciated by the load register like a visit's walk.
 *
 * Key components:
 * - procTopologyCatchup_enqueue, procTopologyCatchup_roster: queue feeds, start the walk.
 * - procTopologyCatchup_status, procTopologyCatchup_await: what is queued, and its end.
 * - procTopologyCatchup_reset: forget the queue.
 *
 * Typical usage:
 * ```typescript
 * procTopologyCatchup_enqueue([feedID]);
 * ```
 *
 * Dependencies: `@fnndsc/cumin` (cache), `./book`, `./feedTopology`.
 *
 * @module
 */

import { procCache_get, type ProcCache } from '@fnndsc/cumin';

import { book_get } from './book.js';
import { feedInstances_ensureStarted } from './feedTopology.js';

/**
 * Queues roster feeds whose topology the cache lacks, and starts the walk
 * when none is running. Nothing is queued while the topology index is the
 * one bringing topology in (it covers every feed), nor for a feed already
 * loaded, loading or queued.
 *
 * @param feedIDs - Candidate feed IDs (a sync's arrivals, or the roster).
 * @returns How many feeds this call queued.
 */
export function procTopologyCatchup_enqueue(feedIDs: number[]): number {
  const cache: ProcCache = procCache_get();
  if (!cache.warmupComplete || book_get().procTopologyPromise !== null) return 0;
  let queued: number = 0;
  for (const feedID of feedIDs) {
    if (!cache.feed_get(feedID) || cache.topologyLoaded_has(feedID)) continue;
    if (cache.loading_get(feedID) !== undefined || book_get().topologyCatchupQueued.has(feedID)) continue;
    book_get().topologyCatchupQueue.push(feedID);
    book_get().topologyCatchupQueued.add(feedID);
    queued++;
  }
  if (queued > 0 && book_get().topologyCatchupRun === null) {
    book_get().topologyCatchupRun = procTopologyCatchup_run().finally((): void => { book_get().topologyCatchupRun = null; });
  }
  return queued;
}

/** Walks the queued feeds one at a time until the queue is empty. */
async function procTopologyCatchup_run(): Promise<void> {
  const cache: ProcCache = procCache_get();
  for (;;) {
    const feedID: number | undefined = book_get().topologyCatchupQueue.shift();
    if (feedID === undefined) return;
    book_get().topologyCatchupQueued.delete(feedID);
    if (!cache.feed_get(feedID) || cache.topologyLoaded_has(feedID)) continue;
    // A sweep that started meanwhile covers the rest.
    if (book_get().procTopologyPromise !== null) { procTopologyCatchup_reset(); return; }
    feedInstances_ensureStarted(feedID);
    const walk: Promise<void> | undefined = cache.loading_get(feedID);
    if (walk) await walk.catch((): void => { /* named in the load register; the next sync queues it again */ });
  }
}

/**
 * How many feeds still wait for their topology, and whether a walk runs.
 *
 * @returns The catch-up's state.
 */
export function procTopologyCatchup_status(): { queued: number; running: boolean } {
  return { queued: book_get().topologyCatchupQueue.length, running: book_get().topologyCatchupRun !== null };
}

/**
 * Waits for the catch-up to drain (tests, and a readout that wants whole numbers).
 *
 * @returns Resolves when no walk is queued or running.
 */
export async function procTopologyCatchup_await(): Promise<void> {
  while (book_get().topologyCatchupRun !== null) await book_get().topologyCatchupRun;
}

/**
 * Forgets the queue (a sweep took over, or a cache cleared underneath us).
 *
 * @example
 * procTopologyCatchup_reset();
 */
export function procTopologyCatchup_reset(): void {
  book_get().topologyCatchupQueue.length = 0;
  book_get().topologyCatchupQueued.clear();
}

/**
 * Queues every roster feed without topology — what a roster sync leaves
 * behind when the sweep is already over.
 *
 * @param cache - The process cache.
 * @returns How many feeds were queued.
 *
 * @example
 * procTopologyCatchup_roster(procCache_get());
 */
export function procTopologyCatchup_roster(cache: ProcCache): number {
  return procTopologyCatchup_enqueue(cache.feedIDs_get());
}
