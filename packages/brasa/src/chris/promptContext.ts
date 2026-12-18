/**
 * @file The ChRIS session's prompt context: the engine-known facts a prompt reflects.
 *
 * A prompt shows live session state — user, CUBE, working directory, PACS,
 * physical-mode, warm-up progress — plus the last command's outcome. Only the
 * process holding the session can know these, but how they are *rendered*
 * (theme, segments, terminal width) is a frontend concern. This module builds
 * the engine half; each frontend renders it with its own theme, so the daemon
 * ships context and never a themed string.
 *
 * @module
 */

import { type ProcFeed, pace_get, procCheckpointKeeping_get, type ProcCheckpointKeeping, type CubePace, type ProcRosterSyncKind, SingleContext, procCache_get, type ProcCacheLifecycle, type ProcFeedLoadProgress, type ProcPromptProgress, type ProcPromptState, type ProcWarmupProgress, type ProcLandedFeed } from '@fnndsc/cumin';
import type { ProcFeedPromptProgress } from '@fnndsc/menu';
import { context_getSingle, procTopology_status, type ProcTopologyStatus } from '@fnndsc/salsa';

import { jobsState_derive, type JobsState } from './jobsState.js';
import { homePath_derive } from '../builtins/utils.js';
import { keepingFailure_merge, warmupFailures_list, warmupPending_list, type WarmupFailure } from '../core/warmupFailures.js';
import { session } from '../session/index.js';

/**
 * The engine-known facts a prompt reflects, independent of any theme.
 *
 * This is the shape carried over the wire to remote frontends. Rendering
 * inputs a frontend owns (terminal width, enabled segments, theme) are not
 * here — each surface supplies its own.
 */
export interface SessionPromptContext {
  user: string;
  uri: string;
  cwd: string;
  /** The session's home, `/home/<user>`, as the backend's `home_get` names it; absent offline. */
  home?: string;
  pacsserver: string | null;
  physicalMode: boolean;
  lastExitCode: number;
  lastCommandDurationMs: number;
  /** Present while /proc indexing is active, reconciling, or has failed. */
  procWarmup?: ProcPromptProgress;
  /** Steady-state index counts, present whenever the cache holds anything. */
  procIndex?: Pick<ProcIndexSnapshot, 'jobs' | 'feeds'>;
  /** What of the index is on disk, while a writer keeps it and its last write landed. */
  procOnDisk?: ProcOnDisk;
  /** Calypso's declared host-control tiers, when it acts on its own host. */
  hostControl?: string[];
  /**
   * Warm-up steps that failed behind the prompt and have not since
   * succeeded. They persist until a later attempt clears them: a step
   * that left the boot gate has no other way to be heard.
   */
  warmupFailures?: WarmupFailure[];
  /**
   * Warm-up steps still running behind the prompt, by label. A daemon
   * listens before its warm-up ends, so a surface that attaches early is
   * told what the session is still warming.
   */
  warmupPending?: string[];
}

/**
 * Inputs the caller knows that the session state does not.
 *
 * @property lastExitCode - The previous command's exit code (default 0).
 * @property lastCommandDurationMs - The previous command's duration (default 0).
 */
export interface SessionPromptContextOptions {
  lastExitCode?: number;
  lastCommandDurationMs?: number;
}

/**
 * Snapshots the live process-index counts, cheaply: no network, just the
 * cache's own registers. The daemon's telemetry heartbeat reads this.
 *
 * @returns The jobs and feeds the index currently holds.
 */
export function procIndex_snapshot(): ProcIndexSnapshot {
  const cache = procCache_get();
  const pace: CubePace | null = pace_get();
  return {
    jobs: cache.instances_count(),
    feeds: cache.feedScopeCounts_get('').total,
    ...(pace !== null ? { cube: { msPerPage: pace.msPerPage, samples: pace.samples } } : {}),
    state: jobsState_derive(cache.feeds_find('')),
  };
}

/**
 * What of the /proc index is on disk.
 *
 * @example
 * const kept: ProcOnDisk = { bytes: 1_363_149, feeds: 5035, writtenAt: '2026-12-18T15:38:00Z' };
 */
export interface ProcOnDisk {
  /** Bytes of the roster and every feed's file. */
  bytes: number;
  /** Feeds whose file is on disk. */
  feeds: number;
  /** When the last write landed (ISO 8601). */
  writtenAt: string;
}

/**
 * What of the index is on disk, when a writer keeps it, a write has landed,
 * and the last did not fail (a failed write is an `On disk` failure instead).
 *
 * @param keeping - The keeping as cumin last left it.
 * @returns The three values, or undefined.
 *
 * @example
 * procOnDisk_derive({ kept: true, bytes: 1_363_149, feeds: 5035, writtenAt: '2026-12-18T15:38:00Z' });
 */
export function procOnDisk_derive(keeping: ProcCheckpointKeeping): ProcOnDisk | undefined {
  if (!keeping.kept || keeping.failure !== undefined || keeping.writtenAt === undefined || keeping.bytes === undefined) return undefined;
  return { bytes: keeping.bytes, feeds: keeping.feeds ?? 0, writtenAt: keeping.writtenAt };
}

/** What the daemon heartbeats about the index, the pace and the lab's pulse. */
export interface ProcIndexSnapshot {
  jobs: number;
  feeds: number;
  cube?: { msPerPage: number; samples: number };
  state?: JobsState;
}


/**
 * Builds the `ProcPromptProgress` segment when `/proc` indexing, feed loads, arrivals, landed feeds, or roster sync are active.
 *
 * @param warmupRaw - The raw warm-up progress counters.
 * @param restored - Whether the cache was restored from a checkpoint.
 * @param procState - The prompt state (`'failed'`, `'cached'`, or `'cold'`).
 * @param sweeping - Whether a sweep or reconciliation is active or failed.
 * @returns The `ProcPromptProgress` segment, or undefined when the index is quiet.
 */
function procWarmupSegment_build(
  warmupRaw: ProcWarmupProgress,
  restored: boolean,
  procState: ProcPromptState,
  sweeping: boolean,
): ProcPromptProgress | undefined {
  const feedLoads: ProcFeedLoadProgress[] = procCache_get().feedLoads_all();
  const feedLoad: ProcFeedLoadProgress | null = feedLoads[0] ?? null;
  const feeds: ProcFeedPromptProgress[] = feedLoads.map((load: ProcFeedLoadProgress): ProcFeedPromptProgress => ({
    id: load.feedID, loaded: load.loaded, total: load.total, ...(load.failed !== undefined ? { failed: load.failed } : {}),
  }));
  const arrived: number[] = procCache_get().arrivals_recent();
  // Feeds whose topology just landed, each with its shape: the space of
  // everything run here, materialising on a surface as the index reads it.
  const landed: ProcLandedFeed[] = procCache_get().topologyLanded_recent();
  const roster: ProcRosterSyncKind | null = procCache_get().rosterSync_get();
  if (!sweeping && feedLoad === null && arrived.length === 0 && landed.length === 0 && roster === null) {
    return undefined;
  }
  const topology: ProcTopologyStatus = procTopology_status();
  return {
    loaded: warmupRaw.loaded,
    total: warmupRaw.total,
    restored,
    state: procState,
    sweeping,
    unit: 'feeds',
    ...(topology.retry !== undefined ? { retry: topology.retry } : {}),
    ...(feedLoad !== null ? { feed: feeds[0], feeds } : {}),
    ...(arrived.length > 0 ? { arrived } : {}),
    ...(landed.length > 0 ? { landed } : {}),
    ...(roster !== null ? { roster } : {}),
  };
}

/**
 * Builds the steady-state `procIndex` counts when the cache holds jobs or feeds.
 *
 * @param loadedJobs - The number of indexed jobs.
 * @param user - The current ChRIS username, if any.
 * @returns The `{ jobs, feeds }` counters, or undefined when both are zero.
 */
function procIndexSegment_build(loadedJobs: number, user: string | undefined): SessionPromptContext['procIndex'] {
  if (loadedJobs > 0 || procCache_get().feedScopeCounts_get(user ?? '').total > 0) {
    return {
      jobs: loadedJobs,
      feeds: procCache_get().feedScopeCounts_get(user ?? '').total,
    };
  }
  return undefined;
}

/**
 * Derives the `/proc` prompt state and active sweep flag from warmup progress and cache lifecycle.
 *
 * @param warmupRaw - Current `/proc` warmup progress.
 * @param lifecycle - Current `/proc` cache lifecycle snapshot.
 * @param restored - Whether the cache was restored from a checkpoint.
 * @returns The prompt state (`'failed'`, `'cached'`, or `'cold'`) and whether a sweep is active.
 */
function procLifecycleFlags_derive(
  warmupRaw: ProcWarmupProgress,
  lifecycle: ProcCacheLifecycle,
  restored: boolean,
): [ProcPromptState, boolean] {
  const procState: ProcPromptState = lifecycle.state === 'failed'
    ? 'failed'
    : restored ? 'cached' : 'cold';
  const sweeping: boolean =
    warmupRaw.active || lifecycle.state === 'reconciling' || lifecycle.state === 'failed';
  return [procState, sweeping];
}

/**
 * Builds the current session's prompt context.
 *
 * @param options - The last-command inputs the session cannot know.
 * @returns The engine-known prompt facts.
 */
export async function sessionPromptContext_build(
  options: SessionPromptContextOptions = {},
): Promise<SessionPromptContext> {
  const context: SingleContext = await context_getSingle();
  const cwd: string = await session.getCWD();
  const isOffline: boolean = session.offline;

  const warmupRaw: ProcWarmupProgress = procCache_get().warmupProgress_get();
  const lifecycle: ProcCacheLifecycle = procCache_get().lifecycle_get();
  const restored: boolean = lifecycle.checkpointAt !== undefined;
  const [procState, sweeping] = procLifecycleFlags_derive(warmupRaw, lifecycle, restored);
  const keeping: ProcCheckpointKeeping = procCheckpointKeeping_get();
  const warmupFailures: WarmupFailure[] = keepingFailure_merge(warmupFailures_list(), keeping.failure);
  const procOnDisk: ProcOnDisk | undefined = procOnDisk_derive(keeping);
  const warmupPending: string[] = warmupPending_list();
  const procWarmup: ProcPromptProgress | undefined = procWarmupSegment_build(warmupRaw, restored, procState, sweeping);
  // Steady-state counts stay visible after warm-up settles: warmup progress
  // retains its final figures, and the feed map is the live index.
  const procIndex = procIndexSegment_build(procCache_get().instances_count(), context.user ?? undefined);

  return {
    user:                  isOffline ? 'disconnected' : (context.user ?? 'disconnected'),
    uri:                   isOffline ? 'no-cube'      : (context.URL  ?? 'no-cube'),
    cwd:                   isOffline ? '/'            : cwd,
    ...(isOffline ? {} : { home: homePath_derive(context.user) }),
    pacsserver:            context.pacsserver ?? null,
    physicalMode:          session.physicalMode_get(),
    lastExitCode:          options.lastExitCode ?? 0,
    lastCommandDurationMs: options.lastCommandDurationMs ?? 0,
    procWarmup,
    ...(warmupFailures.length > 0 ? { warmupFailures } : {}),
    ...(warmupPending.length > 0 ? { warmupPending } : {}),
    procIndex,
    ...(procOnDisk !== undefined ? { procOnDisk } : {}),
  };
}
