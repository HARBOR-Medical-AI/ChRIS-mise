/**
 * @file CUBE rows into the /proc cache's model.
 *
 * Converts the feed and plugin-instance rows CUBE lists into the feeds and
 * instances ProcCache keeps, merges a row into what the cache already
 * holds, and reads one feed's row from whichever collection lists it.
 *
 * Key components:
 * - procFeed_create: a feed row as the cache's feed.
 * - procInstance_buildFromRow, instanceMetrics_extract: an instance row as the cache's instance.
 * - procInstanceRow_merge: one instance row into the cache.
 * - isoNewest_pick, outputPath_normalize: the rows' timestamps and output paths.
 * - feedRow_fetch, FeedRow: one feed's row and its collection.
 *
 * Typical usage:
 * ```typescript
 * cache.feed_add(procFeed_create(row));
 * ```
 *
 * Dependencies: `@fnndsc/cumin` (cache model, feed list contract), `./book` (RosterTotals).
 *
 * @module
 */

import {
  chrisConnection,
  feedsPage_get,
  publicFeedsPage_get,
  type FeedData,
  type ListPage,
  type PluginInstanceData,
  type ProcCache,
  type ProcFeed,
  type ProcInstance,
} from '@fnndsc/cumin';

import type { RosterTotals } from './book.js';

/**
 * Converts a CUBE feed row into the cache's feed model.
 *
 * @param feed - One feed row.
 * @returns The feed as ProcCache stores it.
 *
 * @example
 * cache.feed_add(procFeed_create(row));
 */
export function procFeed_create(feed: FeedData): ProcFeed {
  return {
    id: Number(feed.id),
    title: String(feed.name),
    ownerUsername: String(feed.owner_username ?? ''),
    public: Boolean(feed.public ?? false),
    creationDate: String(feed.creation_date ?? ''),
    finishedJobs: Number(feed.finished_jobs ?? 0),
    erroredJobs: Number(feed.errored_jobs ?? 0),
    startedJobs: Number(feed.started_jobs ?? 0),
    scheduledJobs: Number(feed.scheduled_jobs ?? 0),
    cancelledJobs: Number(feed.cancelled_jobs ?? 0),
    createdJobs: Number(feed.created_jobs ?? 0),
  };
}

/**
 * Pulls the execution metrics a CUBE list row carries, defined-only.
 *
 * @param inst - One list row.
 * @returns The row's timings, size, compute resource and pipeline run.
 *
 * @example
 * cache.instanceMetrics_set(id, instanceMetrics_extract(row));
 */
export function instanceMetrics_extract(inst: PluginInstanceData): {
  startedAt?: string; finishedAt?: string; outputBytes?: number; computeResource?: string; /** CUBE's code for a cancelled job, empty when it gave none. */ errorCode?: string; pipelineName: string | null; workflowID: number | null;
} {
  // Which pipeline run made the job: null is a direct run. The client drops
  // a row's null fields, so a run made by no pipeline arrives without them.
  const row = inst as PluginInstanceData & { pipeline_name?: unknown; workflow_id?: unknown };
  const pipelineName: string | null = typeof row.pipeline_name === 'string' && row.pipeline_name !== '' ? row.pipeline_name : null;
  const workflowID: number | null = row.workflow_id === null || row.workflow_id === undefined ? null : Number(row.workflow_id);
  return {
    pipelineName,
    workflowID,
    ...(typeof inst.start_date === 'string' ? { startedAt: inst.start_date } : {}),
    ...(typeof inst.end_date === 'string' ? { finishedAt: inst.end_date } : {}),
    ...(typeof inst.size === 'number' ? { outputBytes: inst.size } : {}),
    ...(typeof inst.compute_resource_name === 'string' && inst.compute_resource_name !== '' ? { computeResource: inst.compute_resource_name } : {}),
    // A cancelled job's row says why, or says nothing, which is an answer too.
    ...(inst.status === 'cancelled' ? { errorCode: inst.error_code ?? '' } : {}),
  };
}

/**
 * Converts a CUBE plugin-instance list row into the cache's instance model.
 *
 * @param inst - One list row.
 * @returns The instance as ProcCache stores it (params unresolved).
 *
 * @example
 * cache.instance_add(procInstance_buildFromRow(row));
 */
export function procInstance_buildFromRow(inst: PluginInstanceData): ProcInstance {
  const prevID: number | null = (inst.previous_id !== null && inst.previous_id !== undefined)
    ? Number(inst.previous_id)
    : null;
  return {
    id: Number(inst.id),
    feedID: Number(inst.feed_id),
    parentID: prevID,
    pluginName: String(inst.plugin_name),
    pluginType: inst.plugin_type !== undefined ? String(inst.plugin_type) : undefined,
    params: null,
    outputPath: outputPath_normalize(inst.output_path) ?? undefined,
    status: String(inst.status ?? 'unknown'),
    ...instanceMetrics_extract(inst),
  };
}

/**
 * Merges one CUBE list row into the cache: a known instance takes the row's
 * status and metrics (terminal status never regresses), an unknown one is
 * added to the topology.
 *
 * @param cache - The process cache.
 * @param inst - One list row.
 * @returns True when the row introduced a new instance.
 *
 * @example
 * const added: boolean = procInstanceRow_merge(procCache_get(), row);
 */
export function procInstanceRow_merge(cache: ProcCache, inst: PluginInstanceData): boolean {
  const id: number = Number(inst.id);
  if (cache.instance_get(id)) {
    cache.status_update(id, String(inst.status ?? 'unknown'));
    cache.instanceMetrics_set(id, instanceMetrics_extract(inst));
    return false;
  }
  cache.instance_add(procInstance_buildFromRow(inst));
  return true;
}

/**
 * The newer of two ISO timestamps, tolerant of absent values.
 *
 * @param a - A timestamp or null.
 * @param b - A timestamp, or undefined when the row carried none.
 * @returns The later of the two, or whichever exists.
 *
 * @example
 * isoNewest_pick('2026-01-01T00:00:00Z', row.end_date);
 */
export function isoNewest_pick(a: string | null, b: unknown): string | null {
  if (typeof b !== 'string' || b === '') return a;
  if (a === null) return b;
  return Date.parse(b) > Date.parse(a) ? b : a;
}

/**
 * Normalizes CUBE's output-path spelling into an absolute CFS path.
 *
 * @param value - Raw `output_path` value from a plugin-instance resource.
 * @returns Absolute CFS path, or null when no usable path was supplied.
 *
 * @example
 * outputPath_normalize('home/chris/feeds/feed_7/pl-dircopy_12/data'); // '/home/chris/...'
 */
export function outputPath_normalize(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const clean: string = value.trim();
  return clean.startsWith('/') ? clean : `/${clean}`;
}

/**
 * One feed's row and the collection it was found in.
 *
 * @example
 * const row: FeedRow | null = await feedRow_fetch(client, 7);
 */
export interface FeedRow {
  /** The row as CUBE lists it. */
  feed: FeedData;
  /** The collection that listed it, the owned one first. */
  collection: keyof RosterTotals;
}

/**
 * Reads one feed's row, from the owned-and-shared collection first and the
 * public one after.
 *
 * @param client - Connected chrisapi client.
 * @param feedID - The feed to read.
 * @returns The row and its collection, or null when neither lists the feed for this identity.
 *
 * @example
 * const row: FeedRow | null = await feedRow_fetch(client, 7);
 */
export async function feedRow_fetch(
  client: NonNullable<Awaited<ReturnType<typeof chrisConnection.client_get>>>,
  feedID: number,
): Promise<FeedRow | null> {
  const own: ListPage<FeedData> = await feedsPage_get(client, { id: feedID, limit: 1, offset: 0 });
  const ownRow: FeedData | undefined = own.data[0];
  if (ownRow) return { feed: ownRow, collection: 'owned' };
  const pub: ListPage<FeedData> = (await publicFeedsPage_get(client, { id: feedID, limit: 1, offset: 0 })) ?? { data: [], totalCount: 0 };
  const pubRow: FeedData | undefined = pub.data[0];
  return pubRow ? { feed: pubRow, collection: 'public' } : null;
}
