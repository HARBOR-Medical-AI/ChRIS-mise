/**
 * @file Cache-first data preparation for a feed's DAG.
 *
 * Prepares ProcCache for {@link module:dag/feedGraph.feedGraph_build} by REUSING the warm
 * cache and only fetching what's missing — never a blind re-crawl:
 *
 * - topology: a cold feed's walk is STARTED via {@link feedInstances_ensureStarted} and the
 *   caller is told `pending`; index movement never holds the session's lane;
 * - feed metadata (counters → aggregate status): fetched only if missing/placeholder;
 * - freshness: a warm reuse runs the visit delta ({@link feedVisit_sync}) — feed counters,
 *   then only the nodes created, finished, or still running since the last visit; a cold
 *   load already carried fresh status and topology;
 * - join edges: resolved lazily for the feed's `ts` nodes.
 *
 * @module
 */
import { procCache_get, ProcCache, type ProcInstance } from '@fnndsc/cumin';
import { jobs_errorCodes } from '../jobs/index.js';
import { feedMeta_ensure } from '../vfs/providers/proc/feedIndex.js';
import { feedInstances_ensureStarted, type FeedTopologyReadiness } from '../vfs/providers/proc/feedTopology.js';
import { feedVisit_sync } from '../vfs/providers/proc/roster.js';
import { feedJoins_ensure } from './feedJoins.js';

/**
 * Ensures a feed's topology, metadata, current status, and join edges are in ProcCache,
 * reusing anything already warm.
 *
 * @param feedID - Feed to prepare.
 */
export async function feedGraphData_ensure(feedID: number): Promise<FeedTopologyReadiness> {
  const cache: ProcCache = procCache_get();
  const wasWarm: boolean = cache.topologyLoaded_has(feedID);

  // A cold feed's walk is started and left to run: the caller answers
  // `pending` now, and the graph follows when the walk lands.
  if (feedInstances_ensureStarted(feedID) === 'pending') return 'pending';
  await feedMeta_ensure(feedID);
  // A cold load just fetched fresh status with the topology. A warm reuse
  // pays only for what moved; a settled feed renders from cache alone for
  // the length of its re-check window.
  if (wasWarm) await feedVisit_sync(feedID);
  await feedJoins_ensure(feedID);
  await feedCancelReasons_ensure(feedID);
  return 'ready';
}

/**
 * Ensures the cache knows why a feed's cancelled jobs were cancelled. A row
 * says so as it arrives; only jobs kept from before rows were read for it
 * are asked about, once.
 *
 * @param feedID - The feed.
 *
 * @example
 * ```ts
 * await feedCancelReasons_ensure(7);
 * ```
 */
export async function feedCancelReasons_ensure(feedID: number): Promise<void> {
  const cache: ProcCache = procCache_get();
  if ((cache.feed_get(feedID)?.cancelledJobs ?? 0) === 0) return;
  const unknown: number[] = cache.feedInstanceIDs_get(feedID).filter((id: number): boolean => {
    const job: ProcInstance | undefined = cache.instance_get(id);
    return job?.status === 'cancelled' && job.errorCode === undefined;
  });
  for (const [id, errorCode] of await jobs_errorCodes(unknown)) cache.instanceMetrics_set(id, { errorCode });
}
