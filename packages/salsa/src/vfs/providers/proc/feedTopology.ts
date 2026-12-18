/**
 * @file One feed's jobs: reading a feed's topology into the /proc cache.
 *
 * Walks one feed's plugin instances into ProcCache, off the session's lane
 * and deduped by the cache's in-flight map; evicts a feed for a re-walk;
 * and resolves a job's output folder, which the feed's data facts read.
 *
 * Key components:
 * - feedInstances_ensureStarted, feedInstances_ensureLoaded: a feed's topology, started or awaited.
 * - FeedTopologyReadiness: whether it is in the cache or on its way.
 * - procFeed_evict, procFeed_refreshStart: forget a feed's topology and re-walk it.
 * - instanceOutputPath_ensure: one job's output folder, memoized.
 * - dataFactsIO_get: the data-facts reader over those output folders.
 *
 * Typical usage:
 * ```typescript
 * if (feedInstances_ensureStarted(feedID) === 'pending') return 'pending';
 * ```
 *
 * Dependencies: `@fnndsc/cumin` (cache, instance list contract), `../../../dag/feedData`
 * (data facts), `./book`, `./rows`.
 *
 * @module
 */

import {
  chrisConnection,
  errorStack,
  INSTANCE_PAGE_TIMEOUT_MS,
  listPages_walkWindowed,
  pluginInstance_get,
  pluginInstancesPage_get,
  procCache_get,
  type ListPage,
  type PluginInstanceData,
  type PluginInstanceHandle,
  type ProcCache,
  type ProcInstance,
} from '@fnndsc/cumin';

import { book_get, FEED_WALK_IN_FLIGHT, PAGE } from './book.js';
import { feedRow_fetch, outputPath_normalize, procFeed_create, procInstance_buildFromRow, type FeedRow } from './rows.js';
import { dataFactsIO_build, procDataFacts_feed, type DataFactsIO } from '../../../dag/feedData.js';

/**
 * Loads instance topology for a single feed: every page of its instance
 * listing, committed to the cache as a whole when the walk lands.
 *
 * @param feedID - The feed to walk.
 * @throws {Error} When not connected, or when a page fails.
 */
async function feedInstances_load(feedID: number): Promise<void> {
  const cache: ProcCache = procCache_get();
  const client = await chrisConnection.client_get();
  if (!client) throw new Error('not connected');

  const instances: Map<number, PluginInstanceData> = new Map();
  // A first visit to a large feed is a page walk of a minute or more; the
  // prompt and the status strip carry its progress so it never reads as a
  // hang. The register is cleared on every exit, including failure.
  cache.feedLoad_progress(feedID, 0, 0);
  try {
    // Several pages in flight: the rows are keyed by id and committed as a
    // whole when the walk lands, so the order pages arrive in is nothing
    // to this consumer, and the walk is as long as the slowest page in
    // each window rather than the sum of every page.
    for await (const step of listPages_walkWindowed(
      async (offset: number, limit: number): Promise<ListPage<PluginInstanceData>> => {
        // Each page's own time is kept, so a CUBE slowing towards the timeout is seen before it reaches it.
        const began: number = Date.now();
        const page: ListPage<PluginInstanceData> =
          await pluginInstancesPage_get(client, { feed_id: feedID, limit, offset }, INSTANCE_PAGE_TIMEOUT_MS);
        book_get().instancePageLastMs = Date.now() - began;
        return page;
      },
      { pageSize: PAGE, inFlight: FEED_WALK_IN_FLIGHT },
    )) {
      for (const instance of step.items) instances.set(Number(instance.id), instance);
      cache.feedLoad_progress(feedID, instances.size, step.total ?? 0);
    }
    for (const inst of instances.values()) cache.instance_add(procInstance_buildFromRow(inst));
    cache.topologyLoaded_mark(feedID);
    cache.feedLoad_clear(feedID);
    // What the feed's data is: read once, now its root is known.
    void procDataFacts_feed(feedID, dataFactsIO_get());
  } catch (error: unknown) {
    // A walk that stops names where it stopped and stays annunciated for a
    // minute; the next visit starts again from the beginning.
    cache.feedLoad_fail(feedID, error instanceof Error ? error.message : String(error));
    throw error;
  }
}

/** Whether a feed's topology is in the cache, or still on its way. */
export type FeedTopologyReadiness = 'ready' | 'pending';

/**
 * Ensures a feed's topology walk is at least under way, without waiting for
 * it. Index movement never holds the session's lane: a cold feed's walk is
 * started here and runs detached, deduped by the in-flight map, annunciated
 * by the load register, and committed to the cache when it lands (which
 * emits the feed's change event, the signal a watch answers).
 *
 * @param feedID - The feed whose topology is wanted.
 * @returns `ready` when the cache has it, `pending` when a walk is running.
 */
export function feedInstances_ensureStarted(feedID: number): FeedTopologyReadiness {
  const cache: ProcCache = procCache_get();
  if (cache.topologyLoaded_has(feedID)) return 'ready';
  if (cache.loading_get(feedID) !== undefined) return 'pending';
  const walk: Promise<void> = feedInstances_load(feedID);
  cache.loading_set(feedID, walk);
  walk
    .catch((): void => { /* named in the load register; the next visit retries */ })
    .finally((): void => { cache.loading_clear(feedID); });
  return 'pending';
}

/**
 * Drops one feed's topology from the cache and re-reads its row (job
 * counters), so the next walk starts from nothing the cache remembers
 * about the graph. The roster row STAYS: a feed the identity sees through
 * the public listing is not in the own-feeds endpoint, and a refresh that
 * removed the row and could not re-read it left the feed "not found".
 *
 * @param feedID - The feed to evict.
 *
 * @example
 * await procFeed_evict(7);
 */
export async function procFeed_evict(feedID: number): Promise<void> {
  const cache: ProcCache = procCache_get();
  book_get().feedVisits.delete(feedID);
  cache.feedTopology_evict(feedID);
  const client = await chrisConnection.client_get();
  if (!client) return;
  const row: FeedRow | null = await feedRow_fetch(client, feedID);
  if (row) cache.feed_add(procFeed_create(row.feed));
}

/**
 * The operator's `proc refresh <feed>`: evicts the feed and STARTS its
 * re-walk. The walk is index movement, finished off the lane; the caller
 * answers `pending` and the prompt carries the count.
 *
 * @param feedID - The feed to re-index.
 * @returns `pending` while the walk runs (always, right after an eviction).
 */
export async function procFeed_refreshStart(feedID: number): Promise<FeedTopologyReadiness> {
  await procFeed_evict(feedID);
  return feedInstances_ensureStarted(feedID);
}

/**
 * Ensures topology for a feed is loaded.
 * Per-feed loads proceed immediately even while the topology index is being built —
 * instance_add is idempotent so concurrent additions are safe.
 */
export async function feedInstances_ensureLoaded(feedID: number): Promise<void> {
  const cache: ProcCache = procCache_get();
  if (feedInstances_ensureStarted(feedID) === 'ready') return;
  const inflight: Promise<void> | undefined = cache.loading_get(feedID);
  if (inflight) await inflight;
}

/**
 * Resolves and memoizes the authoritative CFS output directory for one job.
 *
 * @param instanceID - Plugin-instance ID whose output path is needed.
 * @returns Absolute output path, or null when CUBE has not recorded one.
 *
 * @example
 * const outputPath: string | null = await instanceOutputPath_ensure(12);
 */
export async function instanceOutputPath_ensure(instanceID: number): Promise<string | null> {
  const cache: ProcCache = procCache_get();
  const inst: ProcInstance | undefined = cache.instance_get(instanceID);
  if (!inst) return null;
  if (inst.outputPath !== undefined) return inst.outputPath;

  const client = await chrisConnection.client_get();
  if (!client) return null;
  try {
    const handle: PluginInstanceHandle | null = await pluginInstance_get(client, instanceID);
    const outputPath: string | null = outputPath_normalize(handle?.data?.output_path);
    cache.outputPath_update(instanceID, outputPath);
    return outputPath;
  } catch (error: unknown) {
    // "No CFS output path" downstream must not mask a failed fetch.
    const msg: string = error instanceof Error ? error.message : String(error);
    errorStack.stack_push("warning", `Could not fetch output path for instance ${instanceID}: ${msg}`);
    return null;
  }
}

/**
 * The data-facts reader, with this tree's output paths.
 *
 * @returns The reader over each job's output folder.
 *
 * @example
 * void procDataFacts_feed(feedID, dataFactsIO_get());
 */
export function dataFactsIO_get(): DataFactsIO {
  return dataFactsIO_build(instanceOutputPath_ensure);
}
