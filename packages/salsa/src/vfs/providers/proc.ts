/**
 * @file /proc VFS Provider
 *
 * Surfaces ChRIS plugin instances as a navigable DAG under /proc/jobs/.
 * Backed by ProcCache: an accumulating index whose terminal entries are
 * immutable and whose freshness is visit-driven. The reading of the tree
 * lives in `./proc/` (the feed index, feed topology, visits and roster,
 * the topology sweep); this module is the VFS face over it.
 *
 * Freshness model (every visit is a cheap delta, never a re-crawl):
 * - ls /proc/jobs        → roster delta: each collection's newest page, read
 *                          unfiltered, brings in the feeds newer than the
 *                          highest known id, and its total is compared with
 *                          the last walk's — a total that moved (a share, an
 *                          unshare, a deletion) promotes the visit to the
 *                          full index walk, which also runs once the roster
 *                          is older than `ROSTER_FULL_WALK_MS`;
 * - a feed the roster lacks, asked for by name or id, is asked of CUBE live
 *                          and adopted (`procFeed_probe`);
 * - ls /proc/jobs/N      → first visit loads the topology once; every later
 *                          visit runs {@link feedVisit_sync}: one feed-row
 *                          fetch (job counters), then, only when something
 *                          moved, a `min_end_date` delta walk (nodes created
 *                          or finished since the cursor) plus an `active=true`
 *                          sweep for the nodes still running;
 * - settled feeds        → re-checked at most once per `FEED_RECHECK_MS`,
 *                          so work appended to a finished feed is still seen;
 * - cat .../status       → getPluginInstance(id), always live.
 *
 * Key components:
 * - ProcVfsProvider: the VFS verbs over `/proc/jobs`.
 * - feedStatus_derive: a feed's aggregate status from its job counters.
 *
 * Typical usage:
 * ```typescript
 * const items: Result<VFSItem[]> = await new ProcVfsProvider().list('/proc/jobs/feed_7');
 * ```
 *
 * Dependencies: `@fnndsc/cumin` (cache, CUBE contracts), `@fnndsc/fond` (VFS outcomes),
 * `../../jobs` (job status, log, cancel), `./proc/*` (the reading of the tree).
 *
 * @module
 */

import {
  chrisConnection,
  errorStack,
  procCache_get,
  ProcCache,
  ProcInstance,
  ProcFeed,
  status_isTerminal,
  Result,
  Ok,
  Err,
  pluginInstance_get,
  listPages_walk,
  ListPage,
  PluginInstanceHandle,
  InstanceParameterData,
  feedNote_get,
  feedStatus_deriveFromCounts,
  feedNote_update,
  feed_rename,
  HolderClient,
  type FeedNote,
} from '@fnndsc/cumin';
import { vfsOutcome_convertFromBoolean, vfsOutcome_convertFromResult, vfsOutcome_convertToResult, type VfsOutcome, type VFSSubtree, type WriteOptions } from '@fnndsc/fond';

import { VFSProvider, VFSItem, CpOptions } from '../provider.js';
import { procPipeline_backfillStart } from './proc/backfill.js';
import { PAGE, ROSTER_LIST_BUDGET_MS } from './proc/book.js';
import { cache_ensure, cacheFor_ensure, procFeedAbsent_probe } from './proc/feedIndex.js';
import { feedInstances_ensureLoaded, instanceOutputPath_ensure } from './proc/feedTopology.js';
import { FEED_FILES, INSTANCE_FILES, PROC_JOBS_PREFIX, procPath_parse } from './proc/path.js';
import { feedVisit_sync, procRoster_syncWithin } from './proc/roster.js';
import { subtreeFeed_add, subtreeJobInside_add, type SubtreeWalk } from './proc/subtree.js';
import { job_cancel, job_delete, job_statusFetch, job_logFetch, jobs_statusBatch } from '../../jobs/index.js';

// ── Aggregate status ───────────────────────────────────────────────────────

/** Derives aggregate feed status from stored job counters — no API call. */
export function feedStatus_derive(feed: ProcFeed): string {
  if (feed.erroredJobs > 0) return 'finishedWithError';
  const running: number = feed.startedJobs + feed.scheduledJobs + feed.createdJobs;
  if (running > 0) return 'running';
  if (running + feed.cancelledJobs + feed.finishedJobs === 0) return 'empty';
  // How it ended is one rule, for every listing.
  return feedStatus_deriveFromCounts(feed);
}

/** Formats instance params as key=value lines. */
function params_render(inst: ProcInstance): string {
  if (!inst.params || Object.keys(inst.params).length === 0) return '(no parameters)';
  return Object.entries(inst.params)
    .map(([k, v]: [string, unknown]) => `${k}=${String(v)}`)
    .join('\n');
}

/**
 * Resolves a path inside an instance's `data` link to its CFS target.
 *
 * @param instanceID - The instance whose output space the path enters.
 * @param remainder - The path below `data`, '' for the link itself.
 * @returns The absolute CFS path, or Err when the job has no output space.
 */
async function dataTarget_resolve(instanceID: number, remainder: string, feedID: number | null = null): Promise<Result<string>> {
  // A fresh session knows no job until its feed's topology is read: read it, as a listing of the node would.
  if (feedID !== null && procCache_get().instance_get(instanceID) === undefined) await feedInstances_ensureLoaded(feedID);
  const outputPath: string | null = await instanceOutputPath_ensure(instanceID);
  if (!outputPath) {
    errorStack.stack_push('error', `No CFS output path is available for job ${instanceID}`);
    return Err();
  }
  return Ok(remainder === '' ? outputPath : `${outputPath}/${remainder}`);
}

/**
 * Reads every page of effective parameter values from one plugin instance.
 *
 * @param handle - Typed handle for the instance being inspected.
 * @returns Parameter names mapped to their recorded invocation values.
 */
async function instanceParams_fetch(handle: PluginInstanceHandle): Promise<Record<string, unknown>> {
  const params: Record<string, unknown> = {};
  for await (const step of listPages_walk(
    (offset: number, limit: number): Promise<ListPage<InstanceParameterData>> =>
      handle.parametersPage_get({ limit, offset }),
    { pageSize: PAGE },
  )) {
    for (const item of step.items) {
      if (item.param_name) params[item.param_name] = item.value;
    }
  }

  return params;
}

/**
 * Adds every feed at the mount to a subtree walk: each feed's row, with
 * its status, then what is inside it.
 *
 * @param walk - The walk.
 */
function subtreeFeeds_add(walk: SubtreeWalk): void {
  for (const id of walk.cache.feedIDs_get()) {
    const feed: ProcFeed | undefined = walk.cache.feed_get(id);
    const name: string = `feed_${id}`;
    const status: string = feed ? feedStatus_derive(feed) : 'unknown';
    walk.entries.push({ rel: name, depth: 1, item: { name, type: 'job', size: 0, owner: '', date: feed?.creationDate ?? '', title: feed?.title ?? name, status }, attrs: { status } });
    subtreeFeed_add(walk, id, name, 2);
  }
}

/**
 * Reads a file beneath a job's `data` link: the store's file, its links
 * followed.
 *
 * @param instanceID - The job.
 * @param dataRemainder - The path below `data`.
 * @param feedID - The job's feed, when the path names it.
 * @returns The file's text, or Err.
 */
async function dataLinkFile_read(instanceID: number, dataRemainder: string, feedID: number | null): Promise<Result<string>> {
  const target: Result<string> = await dataTarget_resolve(instanceID, dataRemainder, feedID);
  if (!target.ok) return Err();
  const { vfsDispatcher } = await import('../dispatcher.js');
  return vfsOutcome_convertToResult(await vfsDispatcher.read(target.value), 'read', target.value);
}

/**
 * Reads a feed's virtual file: its status, title or note.
 *
 * @param cache - The cache.
 * @param feedID - The feed.
 * @param virtualFile - The file's name.
 * @returns Its text; '' for a feed the cache lacks; Err for any other name or a note that cannot be read.
 */
async function feedFile_read(cache: ProcCache, feedID: number, virtualFile: string): Promise<Result<string>> {
  const feed: ProcFeed | undefined = cache.feed_get(feedID);
  if (!feed) return Ok('');
  if (virtualFile === 'status') return Ok(feedStatus_derive(feed));
  if (virtualFile === 'title') return Ok(feed.title);
  if (virtualFile === 'note') {
    const note: Result<FeedNote> = await feedNote_get(feedID);
    return note.ok ? Ok(note.value.content) : Err();
  }
  return Err();
}

/**
 * Reads a job's virtual file — all live or cached-on-first-read: its
 * status, its parameters or its log.
 *
 * @param cache - The cache.
 * @param feedID - The job's feed, whose topology is read first.
 * @param instanceID - The job.
 * @param virtualFile - The file's name.
 * @returns Its text; '' for a job the cache lacks; Err for any other name.
 */
async function instanceFile_read(cache: ProcCache, feedID: number | null, instanceID: number, virtualFile: string): Promise<Result<string>> {
  await feedInstances_ensureLoaded(feedID!);
  const inst: ProcInstance | undefined = cache.instance_get(instanceID);
  if (!inst) return Ok('');

  if (virtualFile === 'status') return instanceStatus_read(cache, inst, instanceID);

  if (virtualFile === 'params') {
    if (inst.params === null) await instanceParams_load(cache, instanceID);
    return Ok(params_render(inst));
  }

  if (virtualFile === 'log') {
    const logResult: Result<string> = await job_logFetch(instanceID);
    return Ok(logResult.ok ? logResult.value : '(log unavailable)');
  }
  return Err();
}

/**
 * A job's status: a settled job's from the cache, with no call; an active
 * job's live, cached when it answers, else the last known.
 *
 * @param cache - The cache.
 * @param inst - The job as cached.
 * @param instanceID - The job's id.
 * @returns The status.
 */
async function instanceStatus_read(cache: ProcCache, inst: ProcInstance, instanceID: number): Promise<Result<string>> {
  // Settled jobs never change — return the cached terminal status, no call.
  if (status_isTerminal(inst.status)) return Ok(inst.status as string);
  const fresh: Result<string> = await job_statusFetch(instanceID);
  if (fresh.ok) cache.status_update(instanceID, fresh.value);
  return Ok(fresh.ok ? fresh.value : (inst.status ?? 'unknown'));
}

/**
 * Loads a job's effective parameters into the cache, when a client is
 * connected and CUBE knows the job.
 *
 * CUBE stores the effective run values in the parameter sub-resource; the
 * instance detail payload itself is operational metadata.
 *
 * @param cache - The cache.
 * @param instanceID - The job.
 */
async function instanceParams_load(cache: ProcCache, instanceID: number): Promise<void> {
  const client = await chrisConnection.client_get();
  if (!client) return;
  try {
    const handle: PluginInstanceHandle | null = await pluginInstance_get(client, instanceID);
    if (handle) cache.params_update(instanceID, await instanceParams_fetch(handle));
  } catch {
    // Deliberate absorption, adjudicated 2026-08: parameters are a
    // lazy display enrichment; a failed fetch renders as
    // "(no parameters)" and the next read retries.
  }
}

/** Collects all instance IDs for a feed recursively. */
function feedInstanceIDs_list(feedID: number, cache: ProcCache): number[] {
  const result: number[] = [];
  const queue: number[] = [...cache.feedRoots_get(feedID)];
  while (queue.length > 0) {
    const id: number = queue.shift()!;
    result.push(id);
    queue.push(...cache.children_get(id));
  }
  return result;
}

// ── Listings ───────────────────────────────────────────────────────────────

/**
 * One job's row in a feed's or a job's listing.
 *
 * @param inst - The job.
 * @param id - Its plugin-instance id.
 * @returns The row, named `<plugin>_<id>`.
 */
function jobItem_make(inst: ProcInstance, id: number): VFSItem {
  return {
    name: `${inst.pluginName}_${id}`,
    type: 'job',
    size: 0,
    owner: '',
    date: '',
    status: inst.status ?? 'unknown',
  };
}

/**
 * Lists `/proc/jobs`: every feed with its aggregate status from its counters,
 * after waiting the listing's budget for the roster's sync.
 *
 * @param cache - The process cache.
 * @returns One row per feed.
 */
async function jobsRoot_list(cache: ProcCache): Promise<Result<VFSItem[]>> {
  await procRoster_syncWithin(ROSTER_LIST_BUDGET_MS);
  const items: VFSItem[] = cache.feedIDs_get().map((feedID: number): VFSItem => {
    const feed: ProcFeed | undefined = cache.feed_get(feedID);
    const status: string = feed ? feedStatus_derive(feed) : 'unknown';
    return {
      name: `feed_${feedID}`,
      type: 'job',
      size: 0,
      owner: '',
      date: '',
      title: feed?.title ?? `feed_${feedID}`,
      status,
    };
  });
  return Ok(items);
}

/**
 * Lists `/proc/jobs/feed_N`: the feed's own files and its root jobs.
 *
 * @param cache - The process cache.
 * @param feedID - The feed.
 * @returns The feed's rows; empty when CUBE does not list the feed.
 */
async function feedFolder_list(cache: ProcCache, feedID: number): Promise<Result<VFSItem[]>> {
  // A feed the roster lacks is asked of CUBE first: shared to this
  // identity, or made public, since the walk, it is adopted here and
  // listed as any other; a feed CUBE does not list is an empty listing.
  if (cache.feed_get(feedID) === undefined && (await procFeedAbsent_probe(feedID)) === null) return Ok([]);
  const wasLoaded: boolean = cache.topologyLoaded_has(feedID);
  await feedInstances_ensureLoaded(feedID);
  const feed: ProcFeed | undefined = cache.feed_get(feedID);
  if (!feed) return Ok([]);

  // The initial load already carried live status and topology; a revisit
  // is a delta (feed counters, then only what moved).
  if (wasLoaded) await feedVisit_sync(feedID);
  const rootIDs: number[] = cache.feedRoots_get(feedID);

  const items: VFSItem[] = [];
  items.push({ name: 'status', type: 'file', size: 0, owner: '', date: '' });
  items.push({ name: 'title',  type: 'file', size: 0, owner: '', date: '' });
  // The feed's note: CUBE's one scratchpad per feed, read and written as a file.
  items.push({ name: 'note',   type: 'file', size: 0, owner: '', date: '' });

  for (const rootID of rootIDs) {
    const inst: ProcInstance | undefined = cache.instance_get(rootID);
    if (!inst) continue;
    items.push(jobItem_make(inst, rootID));
  }
  return Ok(items);
}

/**
 * Lists `/proc/jobs/feed_N/plugin_ID`: the job's own files, its `data` link
 * and its children.
 *
 * @param cache - The process cache.
 * @param feedID - The job's feed.
 * @param instanceID - The job.
 * @returns The job's rows; empty when the feed holds no such job.
 */
async function jobFolder_list(cache: ProcCache, feedID: number, instanceID: number): Promise<Result<VFSItem[]>> {
  const wasLoaded: boolean = cache.topologyLoaded_has(feedID);
  await feedInstances_ensureLoaded(feedID);
  const inst: ProcInstance | undefined = cache.instance_get(instanceID);
  if (!inst) return Ok([]);

  if (wasLoaded) await feedVisit_sync(feedID);
  const childIDs: number[] = cache.children_get(instanceID);

  const items: VFSItem[] = [];
  items.push({ name: 'status', type: 'file', size: 0, owner: '', date: '' });
  items.push({ name: 'params', type: 'file', size: 0, owner: '', date: '' });
  items.push({ name: 'log',    type: 'file', size: 0, owner: '', date: '' });
  // `data` is structural: list it without fetching the per-instance detail
  // endpoint. Its target is resolved only when `cd data` follows the link.
  // A known null means CUBE has no output directory, so omit it entirely.
  if (inst.outputPath !== null) {
    const dataLink: VFSItem = { name: 'data', type: 'link', size: 0, owner: '', date: '' };
    if (inst.outputPath) dataLink.target = inst.outputPath;
    items.push(dataLink);
  }

  for (const childID of childIDs) {
    const child: ProcInstance | undefined = cache.instance_get(childID);
    if (!child) continue;
    items.push(jobItem_make(child, childID));
  }
  return Ok(items);
}

// ── Provider ───────────────────────────────────────────────────────────────

/**
 * VFS provider exposing running jobs and feeds under the /proc namespace.
 */
export class ProcVfsProvider implements VFSProvider {
  readonly prefix: string = PROC_JOBS_PREFIX;

  /**
   * Resolves the synthetic `data` link for one job only when navigation asks
   * to follow it. This keeps `/proc` topology listings and recursive trees
   * entirely cache-backed.
   *
   * @param pathStr - Absolute `/proc/jobs/.../data` path to resolve.
   * @returns The authoritative CFS output path, or an error when absent.
   */
  async linkTarget_resolve(pathStr: string): Promise<Result<string>> {
    await cacheFor_ensure(pathStr);
    const clean: string = pathStr.replace(/\/$/, '');
    const { feedID, instanceID, virtualFile } = procPath_parse(clean);
    if (feedID === null || instanceID === null || virtualFile !== 'data') {
      errorStack.stack_push('error', `Not a /proc job data link: ${pathStr}`);
      return Err();
    }
    // The link's target: the job's output, its feed read first when this session has not (#1364: `download` of
    // the link on a fresh session found no job and said the file could not be opened).
    return dataTarget_resolve(instanceID, '', feedID);
  }

  /**
   * The store path a `/proc/jobs` path stands for: under a job's `data`
   * link, the job's output folder and the rest of the path in it; null for
   * everything else, which this mount makes itself.
   *
   * @param pathStr - Absolute `/proc/jobs/...` path.
   * @returns The store path, null when `/proc` holds the path, or Err when
   *   the job has no output space.
   */
  async storePath_resolve(pathStr: string): Promise<Result<string | null>> {
    await cacheFor_ensure(pathStr);
    const clean: string = pathStr.replace(/\/$/, '');
    const { feedID, instanceID, virtualFile, dataRemainder } = procPath_parse(clean);
    if (instanceID === null || virtualFile !== 'data' || dataRemainder === null) return Ok(null);
    return dataTarget_resolve(instanceID, dataRemainder, feedID);
  }

  /**
   * Everything beneath a `/proc/jobs` path from the cache, in the order its
   * listings give it (a feed's `status`, `title`, `note` and root jobs; a
   * job's `status`, `params`, `log`, `data` and children), so `find` asks
   * CUBE nothing. Each job carries its status and plugin for a test to ask;
   * a feed whose jobs are not indexed yet is left to the walk.
   *
   * @param pathStr - The subtree's root.
   * @returns The subtree, or null when the cache is not in service.
   */
  async subtree(pathStr: string): Promise<VFSSubtree | null> {
    const cache: ProcCache = procCache_get();
    if (!cache.built) return null;
    const clean: string = pathStr.replace(/\/$/, '');
    const { feedID, instanceID, virtualFile } = procPath_parse(clean);
    if (virtualFile !== null) return { entries: [], unanswered: [] };
    const walk: SubtreeWalk = { cache, entries: [], unanswered: [] };
    // Rows restored from before the cache kept a job's pipeline run are read
    // again once, behind the prompt; until then those jobs say they do not know.
    procPipeline_backfillStart();
    if (clean === PROC_JOBS_PREFIX) {
      subtreeFeeds_add(walk);
    } else if (feedID !== null && instanceID === null) {
      if (cache.feed_get(feedID) === undefined) return null;
      subtreeFeed_add(walk, feedID, '', 1);
      if (walk.unanswered.length > 0) return null;
    } else if (feedID !== null && instanceID !== null) {
      if (cache.instance_get(instanceID) === undefined) return null;
      subtreeJobInside_add(walk, instanceID, '', 1);
    } else {
      return null;
    }
    return { entries: walk.entries, unanswered: walk.unanswered };
  }

  /**
   * Refuses a listing of a feed's or a job's own file (`note`, `status`,
   * `log`): it is no folder, and a reader names it from its parent's row.
   *
   * @param clean - The path as asked, for the message.
   * @param instanceID - The job's id, or null for a feed's own file.
   * @param virtualFile - The file's name below the feed or job.
   * @returns Err, with "Not a directory" for a file the folder lists and
   *   "No such file or directory" for any other name.
   */
  private virtualFileListing_refuse(clean: string, instanceID: number | null, virtualFile: string): Result<VFSItem[]> {
    const listed: ReadonlySet<string> = instanceID === null ? FEED_FILES : INSTANCE_FILES;
    errorStack.stack_push('error', `${clean}: ${listed.has(virtualFile) ? 'Not a directory' : 'No such file or directory'}`);
    return Err();
  }

  /**
   * Lists a `/proc/jobs` folder: the feeds, a feed's files and root jobs, a
   * job's files and children; under a job's `data` link, the link target's
   * listing.
   *
   * @param pathStr - Absolute `/proc/jobs/...` path.
   * @param _options - Sort options, passed on to the link target's listing.
   * @param _options.sort - The key the target's listing sorts by.
   * @param _options.reverse - Whether it sorts in reverse.
   * @returns The folder's rows, or Err when it is no folder.
   */
  async list(
    pathStr: string,
    _options?: { sort?: 'name' | 'size' | 'date' | 'owner'; reverse?: boolean }
  ): Promise<Result<VFSItem[]>> {
    await cacheFor_ensure(pathStr);
    const cache: ProcCache = procCache_get();
    const clean: string = pathStr.replace(/\/$/, '');

    // /proc/jobs — list all feeds with aggregate status from counters
    if (clean === PROC_JOBS_PREFIX) return jobsRoot_list(cache);

    const { feedID, instanceID, virtualFile, dataRemainder } = procPath_parse(clean);

    // Anything under an instance's `data` link belongs to the link's CFS
    // target: resolve and delegate, so `ls .../data` (and deeper) shows the
    // target's real contents instead of silently re-listing the instance.
    if (instanceID !== null && virtualFile === 'data' && dataRemainder !== null) {
      const target: Result<string> = await dataTarget_resolve(instanceID, dataRemainder, feedID);
      if (!target.ok) return Err();
      const { vfsDispatcher } = await import('../dispatcher.js');
      return vfsDispatcher.list(target.value, _options);
    }

    if (feedID !== null && virtualFile !== null) return this.virtualFileListing_refuse(clean, instanceID, virtualFile);

    // /proc/jobs/feed_N — list root instances + feed virtual files
    if (feedID !== null && instanceID === null) return feedFolder_list(cache, feedID);

    // /proc/jobs/feed_N/plugin_ID — list children + virtual files
    if (feedID !== null && instanceID !== null) return jobFolder_list(cache, feedID, instanceID);

    return Ok([]);
  }

  /** @inheritdoc */
  async readBinary(pathStr: string): Promise<VfsOutcome<Buffer>> {
    return vfsOutcome_convertFromResult(await this.bytes_read(pathStr), 'ENOENT');
  }

  /**
   * Raw bytes exist only under the `data` link (an image in a job's output
   * space); everything else in `/proc` is synthesized text, served as its
   * UTF-8 bytes so a byte reader (the daemon's `/vfs` route, a preview)
   * sees the same file `cat` does.
   *
   * @param pathStr - Absolute `/proc/...` path.
   * @returns The file's bytes.
   */
  private async bytes_read(pathStr: string): Promise<Result<Buffer>> {
    await cacheFor_ensure(pathStr);
    const clean: string = pathStr.replace(/\/$/, '');
    const { feedID, instanceID, virtualFile, dataRemainder } = procPath_parse(clean);
    if (instanceID !== null && virtualFile === 'data' && dataRemainder !== null && dataRemainder !== '') {
      const target: Result<string> = await dataTarget_resolve(instanceID, dataRemainder, feedID);
      if (!target.ok) return Err();
      // The target is a store path, read through the dispatcher so the
      // store's links on it are followed (a `pl-dircopy` output holds
      // `.chrislink`s), as a read at the feed path follows them. A session
      // resolves a path before it reads (brasa's storePath_resolve), so
      // this is the door for a caller that hands a /proc path on as typed.
      const { vfsDispatcher } = await import('../dispatcher.js');
      return vfsOutcome_convertToResult(await vfsDispatcher.readBinary(target.value), 'readBinary', target.value);
    }
    const text: Result<string> = await this.read(pathStr);
    return text.ok ? Ok(Buffer.from(text.value, 'utf8')) : text;
  }

  /** @inheritdoc */
  async read(pathStr: string): Promise<VfsOutcome<string>> {
    return vfsOutcome_convertFromResult(await this.text_read(pathStr), 'ENOENT');
  }

  private async text_read(pathStr: string): Promise<Result<string>> {
    await cacheFor_ensure(pathStr);
    const cache: ProcCache = procCache_get();
    const clean: string = pathStr.replace(/\/$/, '');
    const { feedID, instanceID, virtualFile, dataRemainder } = procPath_parse(clean);

    // A file under the `data` link is the store's file, its links followed.
    if (instanceID !== null && virtualFile === 'data' && dataRemainder !== null && dataRemainder !== '') {
      return dataLinkFile_read(instanceID, dataRemainder, feedID);
    }

    // Feed-level virtual files
    if (feedID !== null && instanceID === null && virtualFile !== null) return feedFile_read(cache, feedID, virtualFile);

    // Instance-level virtual files
    if (instanceID !== null && virtualFile !== null) return instanceFile_read(cache, feedID, instanceID, virtualFile);

    // Anything else is no file /proc reads: a folder (the dispatcher then
    // says it is a directory) or nothing there.
    return Err();
  }

  async feedJobs_cancel(pathStr: string, _options?: { recursive?: boolean; force?: boolean }): Promise<boolean> {
    await cache_ensure();
    const cache: ProcCache = procCache_get();
    const clean: string = pathStr.replace(/\/$/, '');
    const { feedID, instanceID } = procPath_parse(clean);

    if (feedID !== null && instanceID === null) {
      const allIDs: number[] = feedInstanceIDs_list(feedID, cache);
      const statusMap: Map<number, string> = await jobs_statusBatch(allIDs);
      // Every cancel Result is checked: reporting success while jobs kept
      // running would leave the user believing the feed's work was stopped.
      const failedCancels: number[] = [];
      await Promise.all(allIDs.map(async (id: number) => {
        const s: string = statusMap.get(id) ?? '';
        if (!status_isTerminal(s)) {
          const cancelResult: Result<boolean> = await job_cancel(id);
          if (!cancelResult.ok) failedCancels.push(id);
        }
      }));
      if (failedCancels.length > 0) {
        errorStack.stack_push(
          'error',
          `rm: failed to cancel ${failedCancels.length} running job(s) in feed ${feedID}: instance(s) ${failedCancels.sort((a, b) => a - b).join(', ')}`,
        );
        return false;
      }
      cache.feed_remove(feedID);
      return true;
    }

    if (instanceID !== null) {
      const statusResult: Result<string> = await job_statusFetch(instanceID);
      const status: string = statusResult.ok ? statusResult.value : '';
      const isTerminal: boolean = status_isTerminal(status);

      let result: Result<boolean>;
      if (!isTerminal) {
        result = await job_cancel(instanceID);
      } else {
        result = await job_delete(instanceID);
        if (result.ok) cache.instance_remove(instanceID);
      }
      return result.ok;
    }

    return false;
  }

  /** @inheritdoc */
  async cp(_src: string, _dst: string, _options?: CpOptions): Promise<VfsOutcome> {
    return vfsOutcome_convertFromBoolean(await this.copy_run(_src, _dst, _options), 'EROFS');
  }

  private async copy_run(_src: string, _dst: string, _options?: CpOptions): Promise<boolean> { return false; }
  async mv(_src: string, _dst: string): Promise<boolean> { return false; }
  async touch(_pathStr: string): Promise<boolean> { return false; }
  async upload(_localPath: string, _remotePath: string): Promise<boolean> { return false; }
  /** @inheritdoc */
  async write(pathStr: string, content: string, options: WriteOptions = {}): Promise<VfsOutcome> {
    return vfsOutcome_convertFromBoolean(await this.file_write(pathStr, content, options), 'EROFS');
  }

  /**
   * Writes a projected file. One file under /proc takes writes: a feed's
   * note (`/proc/jobs/feed_N/note`), whose content is replaced whole; its
   * title stands. Anything else is refused by name. Given the identity it
   * was read under, the write is made on that binding's client and asked of
   * it after the lookups, immediately before CUBE is changed; an identity
   * that is no binding of CUBE's (a read made with no connection) refuses it.
   *
   * @param pathStr - The projected path.
   * @param content - The new content, whole.
   * @param options - The identity it was read under, when given.
   * @returns True when it was written.
   */
  private async file_write(pathStr: string, content: string, options: WriteOptions): Promise<boolean> {
    const { feedID, instanceID, virtualFile } = procPath_parse(pathStr.replace(/\/$/, ''));
    const bound: HolderClient | undefined = options.identity instanceof HolderClient ? options.identity : undefined;
    if (options.identity !== undefined && bound === undefined) {
      errorStack.stack_push('error', `${pathStr}: not saved: there was no connection to CUBE when it was read; nothing was asked`);
      return false;
    }
    if (feedID !== null && instanceID === null && virtualFile === 'note') {
      const done: Result<boolean> = await feedNote_update(feedID, { content }, bound);
      return done.ok;
    }
    if (feedID !== null && instanceID === null && virtualFile === 'title') {
      // The title is the feed's name: its first line, trimmed, renames it,
      // and the roster the cache serves says so at once.
      const name: string = (content.split('\n')[0] ?? '').trim();
      const done: Result<boolean> = await feed_rename(feedID, name, bound);
      if (done.ok) {
        const feed: ProcFeed | undefined = procCache_get().feed_get(feedID);
        if (feed !== undefined) feed.title = name;
      }
      return done.ok;
    }
    errorStack.stack_push('error', `${pathStr}: Read-only file system (a feed's note and title are written under /proc, nothing else)`);
    return false;
  }
}
