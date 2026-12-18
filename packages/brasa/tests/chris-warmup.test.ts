/**
 * @file Tests the ChRIS session's startup warm-up: which caches are restored
 * and filled, the rows each step reports, and what a run with no warm-up
 * keeps of the PACS replay index.
 *
 * @module
 */
import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import type { StartupWarmupReporter } from '../src/chris/warmup.js';

const mockDataGet = jest.fn();
const mockSession: { offline: boolean } = { offline: false };
const mockStackPop = jest.fn((): { message: string } | undefined => undefined);
const mockPrefetchPath = jest.fn();
const mockPrefetchWithSpinner = jest.fn(
  async (_label: string, _message: string, _interactive: boolean, action: () => Promise<unknown>, _width?: number): Promise<unknown> => action(),
);
const mockTopologyWarmup = jest.fn(async (): Promise<void> => undefined);
const mockProcCacheRefresh = jest.fn(async (): Promise<number[]> => []);
const mockVfsRead = jest.fn();
const mockCheckpointRestore = jest.fn(async () => ({ restored: false, count: 0 }));
const mockRosterBootSync = jest.fn(async (): Promise<number[]> => []);
const mockRosterSync = jest.fn(async (): Promise<number[]> => []);
/** Reads what each feed's data is, after a restore. */
const mockDataFactsStart = jest.fn(async (): Promise<number> => 0);
/** Whether the identity's package store was restored whole. */
const mockPackagesRestore = jest.fn(async (): Promise<boolean> => true);
const mockPackagesSweep = jest.fn(async (): Promise<void> => undefined);
const mockWarmupComplete = jest.fn();
const mockCheckpointWatch = jest.fn();
const mockCacheClear = jest.fn();
let mockCacheLifecycle: { state: string; checkpointAt?: string } = { state: 'empty' };
const mockUniverseLayoutsWarm = jest.fn(async (): Promise<number> => 0);
// Who the backend says the session is; each block names its own user.
let identityUser: string = 'chris';
let identityConnected: boolean = true;

/** Records a deferred warm-up failure so a surface can announce it. */
const mockWarmupFailureNote = jest.fn<(label: string, message: string) => void>();
/** Clears a held failure when a later attempt succeeds. */
const mockWarmupFailureClear = jest.fn<(label: string) => void>();
/** Holds a deferred step as still warming, from its start. */
const mockWarmupPendingNote = jest.fn<(label: string) => void>();
/** Lets a deferred step go once it settles, whatever its outcome. */
const mockWarmupPendingClear = jest.fn<(label: string) => void>();
/** Records the folders a roster arrival or departure changes. */
const mockRosterFoldersSet = jest.fn<(folders: Record<string, string>) => void>();
/** Steerable folder-listing checkpoint restore. */
const mockListCheckpointRestore = jest.fn<() => Promise<{ restored: boolean; count: number; reason?: string }>>(
  async () => ({ restored: false, count: 0, reason: 'no listing checkpoint' }),
);
const mockQueryIndexRestore = jest.fn<(identity: string) => Promise<{ restored: boolean; count: number; reason?: string }>>(
  async () => ({ restored: false, count: 0, reason: 'no query index' }),
);
const mockQueryIndexSave = jest.fn<(identity: string) => Promise<void>>(async () => undefined);
const mockQueryIndexFinish = jest.fn<(identity: string | null) => Promise<void>>(async () => undefined);
const mockQueryIndexHold = jest.fn<(identity: string) => void>();
/** Age of the oldest restored folder listing, in milliseconds. */
let mockOldestAge: number | null = null;

jest.unstable_mockModule('../src/core/backend.js', () => ({
  backend_get: () => ({
    session: {
      identity_get: async () => ({ user: identityUser, where: 'https://cube.example.org/api/v1/', connected: identityConnected }),
    },
  }),
}));
jest.unstable_mockModule('../src/core/errorText.js', () => ({ error_stripDebugPrefix: (message: string): string => message }));
/** What the checkpoint writer says of itself once armed. */
let mockKeeping: { kept: boolean; why?: string } = { kept: true };
/** Records why the index is not kept on disk. */
const mockKeepingRefuse = jest.fn<(why: string) => void>();
/** Who listens for what is kept on disk. */
const mockKeepingListeners: Set<(kept: Record<string, unknown>) => void> = new Set();
/** Who listens for the topology index's retries. */
const mockRetryListeners: Set<(retry: { attempt: number; error: string; nextAt: number }) => void> = new Set();

jest.unstable_mockModule('../src/core/warmupFailures.js', () => ({
  KEEPING_LABEL: 'On disk',
  procKeeping_describe: (kept: { bytes?: number; feeds?: number }): { text: string; tone: string } =>
    ({ text: `${String(kept.bytes)} bytes · ${String(kept.feeds)} feeds`, tone: 'ok' }),
  topologyRetry_describe: (retry: { attempt: number; error: string }): string => `retry ${String(retry.attempt)} — ${retry.error}`,
  warmupFailure_note: mockWarmupFailureNote,
  warmupFailure_clear: mockWarmupFailureClear,
  warmupPending_note: mockWarmupPendingNote,
  warmupPending_clear: mockWarmupPendingClear,
}));
jest.unstable_mockModule('../src/session/index.js', () => ({ session: mockSession }));
jest.unstable_mockModule('../src/lib/vfs/vfs.js', () => ({ vfs: { data_get: mockDataGet } }));
jest.unstable_mockModule('../src/lib/prefetch.js', () => ({
  prefetch_path: mockPrefetchPath,
  prefetchWithSpinner_run: mockPrefetchWithSpinner,
}));
jest.unstable_mockModule('../src/builtins/proc.js', () => ({ procUniverseModel_build: jest.fn(() => ({ feeds: [], whole: true })) }));
jest.unstable_mockModule('../src/chris/universeLayout.js', () => ({ universeLayouts_warm: mockUniverseLayoutsWarm }));
jest.unstable_mockModule('@fnndsc/salsa', () => ({
  vfsDispatcher: { read: mockVfsRead },
  procCache_refresh: mockProcCacheRefresh,
  procRoster_bootSync: mockRosterBootSync,
  procRoster_sync: mockRosterSync,
  procTopology_status: jest.fn(() => ({ state: 'complete', failure: undefined })),
  procTopologyRetry_listen: (listener: (retry: { attempt: number; error: string; nextAt: number }) => void): (() => void) => {
    mockRetryListeners.add(listener);
    return (): void => { mockRetryListeners.delete(listener); };
  },
  procTopology_warmup: mockTopologyWarmup,
  procDataFacts_start: mockDataFactsStart,
  pipelinePackages_restore: mockPackagesRestore,
  pipelinePackages_sweep: mockPackagesSweep,
}));
jest.unstable_mockModule('@fnndsc/cumin', () => ({
  errorStack: {
    stack_pop: mockStackPop,
    scope_run: (callback: () => void): void => callback(),
  },
  procCache_get: jest.fn(() => ({
    rosterFolders_set: mockRosterFoldersSet,
    cache_clear: mockCacheClear,
    warmup_complete: mockWarmupComplete,
    lifecycle_get: (): { state: string; checkpointAt?: string } => ({ ...mockCacheLifecycle }),
    feedIDs_get: (): number[] => [1, 2, 3],
    instances_count: (): number => 40,
    warmupProgress_get: (): { loaded: number; total: number; active: boolean } => ({
      loaded: 12,
      total: 12,
      active: false,
    }),
  })),
  procCheckpoint_restore: mockCheckpointRestore,
  listCheckpoint_restore: mockListCheckpointRestore,
  listCheckpoint_watch: jest.fn(() => (): void => undefined),
  queryIndexCheckpoint_restore: mockQueryIndexRestore,
  queryIndexCheckpoint_save: mockQueryIndexSave,
  queryIndexCheckpoint_finish: mockQueryIndexFinish,
  queryIndexCheckpoint_hold: mockQueryIndexHold,
  queryIndexCheckpoint_watch: jest.fn(() => (): void => undefined),
  queryIndex_sweep: jest.fn(async () => ({ ok: true, value: { indexed: 0, total: 1905, pages: 1, bounded: false } })),
  listCache_get: jest.fn(() => ({
    stats_get: (): { oldestAge: number | null } => ({ oldestAge: mockOldestAge }),
  })),
  procCheckpoint_watch: mockCheckpointWatch,
  procCheckpointKeeping_get: (): { kept: boolean; why?: string } => ({ ...mockKeeping }),
  procCheckpointKeeping_refuse: mockKeepingRefuse,
  procCheckpointKeeping_listen: (listener: (kept: Record<string, unknown>) => void): (() => void) => {
    mockKeepingListeners.add(listener);
    return (): void => { mockKeepingListeners.delete(listener); };
  },
}));

const {
  startupWarmup_run,
  queryCheckpoint_flush,
  queryCheckpoint_prime,
} = await import('../src/chris/warmup.js');

/** The caches the walk tests ask for, all of them. */
const ALL = { plugins: true, feeds: true, publicFeeds: true, jobs: true };
/** Only the jobs index. */
const JOBS = { plugins: false, feeds: false, publicFeeds: false, jobs: true };

/**
 * Runs the warm-up as a daemon host does (outcomes reported as they settle)
 * and waits for the steps behind the prompt, as the daemon waits before its login.
 *
 * @param flags - The caches asked for.
 * @param report - The reporter.
 * @returns The warm-up's counts, failures and deferred steps.
 */
async function daemonWarmup_run(flags: typeof ALL, report: StartupWarmupReporter['row_log']): Promise<Awaited<ReturnType<typeof startupWarmup_run>>> {
  const cache = await startupWarmup_run(flags, 'rudolph', false, { row_log: report }, true);
  await Promise.allSettled(cache.deferred.map((step) => step.settled));
  return cache;
}

/** Lets the walks left behind the prompt take a few turns. */
async function turns_take(count: number = 5): Promise<void> {
  for (let i = 0; i < count; i++) await new Promise((resolve) => setImmediate(resolve));
}

describe('startupWarmup_run', () => {
  beforeEach(() => {
    identityUser = 'rudolph';
    identityConnected = true;
    jest.clearAllMocks();
    mockKeepingListeners.clear();
    mockRetryListeners.clear();
    mockSession.offline = false;
    mockStackPop.mockReturnValue(undefined);
    mockProcCacheRefresh.mockResolvedValue([]);
    mockTopologyWarmup.mockResolvedValue(undefined);
    mockVfsRead.mockResolvedValue({ ok: true, value: 'all_users:x:1:rudolph\npacs_users:x:2:rudolph\n' });
    mockCacheLifecycle = { state: 'empty' };
    mockKeeping = { kept: true };
    mockCheckpointRestore.mockResolvedValue({ restored: false, count: 0 });
    mockDataGet.mockResolvedValue({
      ok: true,
      value: [
        { name: 'pl-a', type: 'plugin' },
        { name: 'pl-b', type: 'plugin' },
        { name: 'pipeline-a', type: 'pipeline' },
      ],
    });
    mockPrefetchPath.mockImplementation(async (path: string) => ({
      ok: true,
      count: path === '/PUBLIC' ? 9 : 4,
    }));
  });

  it('warms and reports every startup cache, each step behind the prompt settling on a persisting readout', async () => {
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await daemonWarmup_run(ALL, report);
    await turns_take();

    expect(cache.failures).toEqual([]);
    expect(cache.plugins).toBe(2);
    expect(cache.pipelines).toBe(1);
    expect(report).toHaveBeenCalledWith('ok', 'Plugins', 'Cached 2 plugins');
    expect(report).toHaveBeenCalledWith('ok', 'Pipelines', 'Cached 1 pipeline');
    // Feeds, Public and Shared warm behind the prompt: boot blocks only on
    // what the shell cannot work without, which is /bin.
    expect(report).toHaveBeenCalledWith('pending', 'Feeds', 'Warming /home/rudolph/feeds behind the prompt');
    expect(report).toHaveBeenCalledWith('pending', 'Public', 'Warming /PUBLIC behind the prompt');
    expect(report).toHaveBeenCalledWith('pending', 'Shared', 'Warming /SHARED behind the prompt');
    // A cold boot walks the feed index behind the listening daemon (#1280).
    expect(report).toHaveBeenCalledWith('ok', 'Jobs', 'Indexing the feed list in background — /proc/jobs fills in as it lands');
    expect(report).toHaveBeenCalledWith('ok', 'Topology', 'Ready — 12 feeds, 40 jobs indexed');
    expect(mockTopologyWarmup).toHaveBeenCalledTimes(1);
    expect(cache.deferred.map((step) => step.label)).toEqual(['Groups', 'Feeds', 'Public', 'Shared', 'Queries']);
    for (const label of ['Groups', 'Feeds', 'Public', 'Shared', 'Queries']) {
      expect(report.mock.calls.some((call) => (call[0] === 'ok' || call[0] === 'fail') && call[1] === label)).toBe(true);
    }
  });

  it('draws a blocking step at the host\'s status column', async () => {
    await startupWarmup_run({ plugins: true, feeds: false, publicFeeds: false, jobs: false }, 'rudolph', true, { row_log: jest.fn() }, false, 9);
    expect(mockPrefetchWithSpinner).toHaveBeenCalledWith('Plugins', 'Prefetching /bin for completions', true, expect.any(Function), 9);
    mockPrefetchWithSpinner.mockClear();
    await startupWarmup_run({ plugins: true, feeds: false, publicFeeds: false, jobs: false }, 'rudolph', false, null);
    expect(mockPrefetchWithSpinner).toHaveBeenCalledWith('Plugins', 'Prefetching /bin for completions', false, expect.any(Function), undefined);
  });

  it('holds a slow /PUBLIC warm-up as warming until it settles, without holding the warm-up', async () => {
    let publicDone: ((result: { ok: boolean; count: number }) => void) | undefined;
    mockPrefetchPath.mockImplementation(async (path: string) => (
      path === '/PUBLIC'
        ? new Promise<{ ok: boolean; count: number }>((resolve) => { publicDone = resolve; })
        : { ok: true, count: 4 }
    ));
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await startupWarmup_run({ plugins: true, feeds: true, publicFeeds: true, jobs: false }, 'rudolph', false, { row_log: report }, true);

    // Returned, with /PUBLIC still out: the host may publish meanwhile.
    expect(cache.deferred).toHaveLength(5);
    expect(mockWarmupPendingNote).toHaveBeenCalledWith('Public');
    expect(mockWarmupPendingClear).not.toHaveBeenCalledWith('Public');

    publicDone?.({ ok: true, count: 9 });
    await Promise.allSettled(cache.deferred.map((step) => step.settled));
    expect(mockWarmupPendingClear).toHaveBeenCalledWith('Public');
    expect(report).toHaveBeenCalledWith('ok', 'Public', 'Cached 9 items from /PUBLIC');
  });

  it('says the /proc index is kept on disk once a daemon arms its writer', async () => {
    const report = jest.fn<StartupWarmupReporter['row_log']>();
    await daemonWarmup_run(JOBS, report);
    expect(mockCheckpointWatch).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith('ok', 'On disk', '/proc index kept on disk as it is read');
    expect(mockWarmupFailureClear).toHaveBeenCalledWith('On disk');
  });

  it('says what is on disk once something is, and only once', async () => {
    const report = jest.fn<StartupWarmupReporter['row_log']>();
    await daemonWarmup_run(JOBS, report);
    for (const listener of [...mockKeepingListeners]) listener({ kept: true });
    expect(report.mock.calls.filter((call) => call[1] === 'On disk')).toHaveLength(1);
    for (const listener of [...mockKeepingListeners]) listener({ kept: true, bytes: 2048, feeds: 3, writtenAt: '2026-12-18T15:38:00Z' });
    for (const listener of [...mockKeepingListeners]) listener({ kept: true, bytes: 4096, feeds: 4, writtenAt: '2026-12-18T15:39:00Z' });
    expect(report).toHaveBeenCalledWith('ok', 'On disk', '2048 bytes · 3 feeds');
    expect(report.mock.calls.filter((call) => call[1] === 'On disk')).toHaveLength(2);
  });

  it('says each retry of the topology index as a row while it runs', async () => {
    let settle: () => void = (): void => undefined;
    mockTopologyWarmup.mockImplementationOnce(() => new Promise<void>((resolve) => { settle = resolve; }));
    const report = jest.fn<StartupWarmupReporter['row_log']>();
    await daemonWarmup_run(JOBS, report);
    await turns_take();
    for (const listener of [...mockRetryListeners]) listener({ attempt: 2, error: 'no server response', nextAt: 0 });
    expect(report).toHaveBeenCalledWith('retry', 'Topology', 'retry 2 — no server response');
    settle();
    await turns_take();
    expect(mockRetryListeners.size).toBe(0);
  });

  it('says, and holds for the prompt, a daemon whose /proc index is not kept on disk', async () => {
    identityConnected = false;
    const report = jest.fn<StartupWarmupReporter['row_log']>();
    await daemonWarmup_run(JOBS, report);
    const message: string = '/proc index not kept on disk: the session names no identity to keep it under';
    expect(mockCheckpointWatch).not.toHaveBeenCalled();
    expect(mockKeepingRefuse).toHaveBeenCalledWith('the session names no identity to keep it under');
    expect(report).toHaveBeenCalledWith('fail', 'On disk', message);
    expect(mockWarmupFailureNote).toHaveBeenCalledWith('On disk', message);
  });

  it('says a writer that would not arm, with why', async () => {
    mockKeeping = { kept: false, why: 'the identity changed before the writer started' };
    const report = jest.fn<StartupWarmupReporter['row_log']>();
    await daemonWarmup_run(JOBS, report);
    expect(report).toHaveBeenCalledWith('fail', 'On disk', '/proc index not kept on disk: the identity changed before the writer started');
  });

  it('keeps an interactive session quiet about a checkpoint it never keeps, but records why', async () => {
    const report = jest.fn<StartupWarmupReporter['row_log']>();
    await startupWarmup_run(JOBS, 'rudolph', false, { row_log: report }, false);
    expect(mockKeepingRefuse).toHaveBeenCalledWith('an interactive session keeps no /proc index on disk');
    expect(report.mock.calls.some((call) => call[1] === 'On disk')).toBe(false);
    expect(mockWarmupFailureNote).not.toHaveBeenCalledWith('On disk', expect.any(String));
  });

  it('says that a checkpoint was refused, and why, instead of reading like a first boot', async () => {
    mockCheckpointRestore.mockResolvedValueOnce({ restored: false, count: 0, reason: 'incompatible checkpoint' });
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    await daemonWarmup_run(JOBS, report);

    expect(report).toHaveBeenCalledWith('ok', 'Jobs', 'Checkpoint refused (incompatible checkpoint); indexing the feed list in background — /proc/jobs fills in as it lands');
    expect(mockProcCacheRefresh).toHaveBeenCalled();
  });

  it('names the feeds a restore left out for a torn shard', async () => {
    mockCheckpointRestore.mockResolvedValueOnce({
      restored: true, count: 209535, writtenAt: '2026-07-16T00:00:00Z',
      torn: ['feed 800: instance 7209 names parent 7203, which the shard does not hold'],
    } as unknown as { restored: boolean; count: number });
    mockRosterBootSync.mockResolvedValueOnce([]);
    mockRosterSync.mockResolvedValueOnce([]);
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    await daemonWarmup_run(JOBS, report);

    expect(report).toHaveBeenCalledWith('ok', 'Jobs', 'Restored 209535 jobs; 3 feeds, 0 new — full roster refresh in background; 1 feed with a torn shard walks again');
  });

  it('brings a restored checkpoint into service on a roster delta, with the full walk behind it', async () => {
    mockCheckpointRestore.mockResolvedValueOnce({ restored: true, count: 7009, writtenAt: '2026-07-16T00:00:00Z' } as unknown as { restored: boolean; count: number });
    mockRosterBootSync.mockResolvedValueOnce([4446]);
    mockRosterSync.mockResolvedValueOnce([17, 23]);
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    await daemonWarmup_run(JOBS, report);
    await turns_take();

    expect(mockCheckpointRestore).toHaveBeenCalledWith('rudolph@https://cube.example.org/api/v1/');
    expect(mockCheckpointWatch).toHaveBeenCalledWith('rudolph@https://cube.example.org/api/v1/');
    expect(report).toHaveBeenCalledWith('ok', 'Jobs', 'Restored 7009 jobs; 3 feeds, 1 new — full roster refresh in background');
    expect(mockProcCacheRefresh).not.toHaveBeenCalled();
    // A restore is not called complete on its own: the index walks the feeds it lacks (skipping those it holds),
    // after the roster sync, and is complete when the last lands.
    expect(mockWarmupComplete).not.toHaveBeenCalled();
    expect(mockRosterSync).toHaveBeenCalledWith(true);
    expect(mockTopologyWarmup).toHaveBeenCalledTimes(1);
    expect(mockRosterSync.mock.invocationCallOrder[0]).toBeLessThan(mockTopologyWarmup.mock.invocationCallOrder[0] ?? 0);
    expect(report).toHaveBeenCalledWith('ok', 'Roster', '2 feeds moved while away; each refreshes on its next visit');
    // The package store was restored whole: nothing is swept for it.
    expect(mockPackagesSweep).not.toHaveBeenCalled();
  });

  it('sweeps the package store after a restored topology when the identity has no whole store of its own', async () => {
    mockCheckpointRestore.mockResolvedValueOnce({ restored: true, count: 7009, writtenAt: '2026-07-16T00:00:00Z' } as unknown as { restored: boolean; count: number });
    mockPackagesRestore.mockResolvedValueOnce(false);

    await daemonWarmup_run(JOBS, jest.fn());
    await turns_take();

    expect(mockPackagesRestore).toHaveBeenCalled();
    expect(mockPackagesSweep).toHaveBeenCalledTimes(1);
  });

  it('says Topology Ready while the package sweep is still out, and says when the sweep fails', async () => {
    mockCheckpointRestore.mockResolvedValueOnce({ restored: true, count: 12, writtenAt: '2026-07-16T00:00:00Z' } as unknown as { restored: boolean; count: number });
    mockPackagesRestore.mockResolvedValueOnce(false);
    let fail: (error: Error) => void = (): void => undefined;
    mockPackagesSweep.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { fail = reject; }));
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    await daemonWarmup_run(JOBS, report);
    await turns_take();

    expect(mockPackagesSweep).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith('ok', 'Topology', expect.stringContaining('Ready'));
    expect(mockUniverseLayoutsWarm).toHaveBeenCalled();
    fail(new Error('registry stalled'));
    await turns_take();
    expect(report).toHaveBeenCalledWith('fail', 'Packages', 'Sweep failed: registry stalled');
  });

  it('reports a topology failure that arrives after the warm-up returned', async () => {
    mockTopologyWarmup.mockRejectedValueOnce(new Error('topology connection lost'));
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    await daemonWarmup_run(ALL, report);
    await turns_take();

    expect(report).toHaveBeenCalledWith('fail', 'Topology', 'Warm-up failed: topology connection lost');
  });

  it('gates only on /bin: the rest fail as rows behind the prompt', async () => {
    mockStackPop.mockReturnValue({ message: 'bin failed' });
    mockDataGet.mockResolvedValue({ ok: false });
    mockPrefetchPath.mockResolvedValue({ ok: false, message: 'path failed' });
    mockProcCacheRefresh.mockRejectedValue(new Error('jobs failed'));
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await daemonWarmup_run(ALL, report);

    expect(report).toHaveBeenCalledWith('fail', 'Plugins', 'bin failed');
    // A deferred step's failure is not a boot row: it left the gate, and is
    // annunciated afterwards instead.
    expect(report).toHaveBeenCalledWith('pending', 'Feeds', expect.stringContaining('behind the prompt'));
    // The jobs index's walk fails behind the prompt, never at the gate.
    expect(cache.failures).toEqual(['Plugins']);
  });

  it('returns before a cold feed-index walk ends, and says when the walk fails behind it', async () => {
    let failWalk: ((error: Error) => void) | undefined;
    mockProcCacheRefresh.mockReturnValueOnce(new Promise<number[]>((_resolve, reject) => { failWalk = reject; }));
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    // The walk never ends on its own: a warm-up that waited on it would hang here.
    const cache = await daemonWarmup_run(JOBS, report);

    expect(cache.failures).toEqual([]);
    expect(mockTopologyWarmup).not.toHaveBeenCalled();
    failWalk?.(new Error('feed list timed out'));
    await turns_take(1);
    expect(report).toHaveBeenCalledWith('fail', 'Topology', 'Warm-up failed: feed list timed out');
    expect(mockTopologyWarmup).not.toHaveBeenCalled();
  });

  it('does not gate on the groups projection: it warms behind the prompt', async () => {
    mockVfsRead.mockResolvedValue({ ok: false });
    mockStackPop.mockReturnValue({ message: 'membership service unavailable' });
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await daemonWarmup_run({ plugins: false, feeds: false, publicFeeds: false, jobs: false }, report);

    expect(cache.failures).toEqual([]);
    expect(report).toHaveBeenCalledWith('pending', 'Groups', 'Resolving /etc/group behind the prompt');
  });

  it('quarantines restored topology when CUBE visibility validation fails', async () => {
    mockCacheLifecycle = { state: 'restored', checkpointAt: '2026-07-16T00:00:00Z' };
    mockCheckpointRestore.mockResolvedValueOnce({ restored: true, count: 10 });
    mockRosterBootSync.mockRejectedValueOnce(new Error('visibility unavailable'));

    await daemonWarmup_run(JOBS, jest.fn());

    expect(mockCacheClear).toHaveBeenCalled();
    // The quarantined restore is never called complete: the index is built again feed by feed.
    expect(mockWarmupComplete).not.toHaveBeenCalled();
  });

  it('reports disabled caches without trying to warm them', async () => {
    const report = jest.fn();

    const cache = await startupWarmup_run({
      plugins: false,
      feeds: false,
      publicFeeds: false,
      jobs: false,
    }, 'rudolph', false, { row_log: report });

    expect(cache.failures).toEqual([]);
    expect(report).toHaveBeenCalledWith('skip', 'Plugins', 'Prefetch disabled');
    expect(report).toHaveBeenCalledWith('skip', 'Pipelines', 'Prefetch disabled');
    expect(report).toHaveBeenCalledWith('skip', 'Feeds', 'Prefetch disabled');
    expect(report).toHaveBeenCalledWith('skip', 'Jobs', 'Prefetch disabled');
    expect(mockDataGet).not.toHaveBeenCalled();
  });

  it('says which folder each kind of feed appears in, so an arrival dirties only that one', async () => {
    await startupWarmup_run({
      plugins: false,
      feeds: false,
      publicFeeds: false,
      jobs: false,
    }, 'rudolph', false, { row_log: jest.fn<StartupWarmupReporter['row_log']>() });

    expect(mockRosterFoldersSet).toHaveBeenCalledWith({
      owner: 'rudolph',
      own: '/home/rudolph/feeds',
      shared: '/SHARED',
      public: '/PUBLIC',
    });
  });

  describe('folder-listing restore row', () => {
    /** Restores a checkpoint of the given size and returns the row's message. */
    async function restoreRow_message(count: number, oldestAge: number | null): Promise<string> {
      mockOldestAge = oldestAge;
      mockListCheckpointRestore.mockResolvedValueOnce({ restored: true, count });
      const report = jest.fn<StartupWarmupReporter['row_log']>();
      await startupWarmup_run({
        plugins: false,
        feeds: false,
        publicFeeds: false,
        jobs: false,
      }, 'rudolph', false, { row_log: report });
      const row = report.mock.calls.find((call) => call[1] === 'Folders');
      return row === undefined ? '' : row[2];
    }

    it('names the row Folders and says folder listings, not the plugin index', async () => {
      const message: string = await restoreRow_message(47, 5 * 60_000);
      expect(message).toContain('Restored 47 folder listings');
      expect(message).toContain('stale until revisited');
    });

    it('reports age as well as count, because a count alone says nothing', async () => {
      expect(await restoreRow_message(47, 5 * 60_000)).toContain('oldest 5 min');
      expect(await restoreRow_message(47, 3 * 60 * 60_000)).toContain('oldest 3 hours');
      expect(await restoreRow_message(47, 3 * 24 * 60 * 60_000)).toContain('oldest 3 days');
    });

    it('says one hour and one day in the singular: the count is known before the row prints', async () => {
      expect(await restoreRow_message(1, 60 * 60_000)).toContain('Restored 1 folder listing, oldest 1 hour');
      expect(await restoreRow_message(1, 2 * 24 * 60 * 60_000)).toContain('oldest 2 days');
    });

    it('says all fresh when nothing has aged a minute', async () => {
      expect(await restoreRow_message(2, 500)).toContain('all fresh');
    });

    it('omits the age phrase when the cache holds nothing to age', async () => {
      const message: string = await restoreRow_message(0, null);
      expect(message).toBe('Restored 0 folder listings, stale until revisited');
    });

    it('reports the absent checkpoint in folder-listing words', async () => {
      mockOldestAge = null;
      mockListCheckpointRestore.mockResolvedValueOnce({ restored: false, count: 0 });
      const report = jest.fn<StartupWarmupReporter['row_log']>();
      await startupWarmup_run({
        plugins: false,
        feeds: false,
        publicFeeds: false,
        jobs: false,
      }, 'rudolph', false, { row_log: report });
      expect(report).toHaveBeenCalledWith('skip', 'Folders', 'No folder-listing checkpoint');
    });
  });

  it('hydrates /etc/group before the host becomes ready', async () => {
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    await startupWarmup_run({
      plugins: false,
      feeds: false,
      publicFeeds: false,
      jobs: false,
    }, 'rudolph', false, { row_log: report });

    expect(mockVfsRead).toHaveBeenCalledWith('/etc/group');
    // Deferred: the row says pending, and the outcome is awaited.
    expect(report).toHaveBeenCalledWith('pending', 'Groups', 'Resolving /etc/group behind the prompt');
  });

  it('retries a transient group projection failure before declaring Groups failed', async () => {
    mockVfsRead
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, value: 'all_users:x:1:rudolph\npacs_users:x:2:rudolph\n' });
    mockStackPop.mockReturnValueOnce({ message: 'No server response!' });
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await startupWarmup_run({
      plugins: false,
      feeds: false,
      publicFeeds: false,
      jobs: false,
    }, 'rudolph', false, { row_log: report });

    // A deferred step keeps its retry policy; the outcome is awaited
    // rather than read off the boot readout it no longer prints to.
    const groups = cache.deferred.find((step) => step.label === 'Groups');
    const outcome = await groups!.settled;
    expect(cache.failures).toEqual([]);
    expect(mockVfsRead).toHaveBeenCalledTimes(2);
    expect(outcome.ok).toBe(true);
    expect(outcome.count).toBe(2);
  });

  it('reports a failed group warm-up without preventing later startup work', async () => {
    mockVfsRead.mockResolvedValue({ ok: false });
    mockStackPop.mockReturnValue({ message: 'membership service unavailable' });
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await startupWarmup_run({
      plugins: false,
      feeds: false,
      publicFeeds: false,
      jobs: false,
    }, 'rudolph', false, { row_log: report });

    // Deferred steps do not gate; they are reported and awaited by the host.
    expect(cache.failures).toEqual([]);
    expect(cache.deferred.map((step) => step.label)).toContain('Groups');
    expect(report).toHaveBeenCalledWith('pending', 'Groups', 'Resolving /etc/group behind the prompt');
    const groups = cache.deferred.find((step) => step.label === 'Groups');
    expect((await groups!.settled).ok).toBe(false);
  });

  it('records a deferred failure so a surface can announce it, and clears it on success', async () => {
    mockVfsRead.mockResolvedValue({ ok: false });
    mockStackPop.mockReturnValue({ message: 'membership service unavailable' });
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await startupWarmup_run({
      plugins: false,
      feeds: false,
      publicFeeds: false,
      jobs: false,
    }, 'rudolph', false, { row_log: report });

    const groups = cache.deferred.find((step) => step.label === 'Groups');
    await groups!.settled;

    // A step that left the boot gate has no readout left to print to, so
    // the failure is held until a later attempt clears it.
    expect(mockWarmupFailureNote).toHaveBeenCalledWith('Groups', 'membership service unavailable');
    expect(mockWarmupFailureClear).not.toHaveBeenCalledWith('Groups');
  });

  it('prints a deferred step once: the pending row, never the spinner\'s plain-log stand-in beneath it', async () => {
    mockVfsRead.mockResolvedValue({ ok: true, value: 'all_users:x:1:rudolph\n' });
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await startupWarmup_run({
      plugins: false,
      feeds: true,
      publicFeeds: true,
      jobs: false,
    }, 'rudolph', false, { row_log: report });
    await Promise.all(cache.deferred.map((step) => step.settled));

    // The spinner helper logs its label and message as a plain line when it
    // cannot animate, which put an untagged copy of every pending row
    // directly under the tagged one. Deferred attempts bypass it.
    expect(mockPrefetchWithSpinner).not.toHaveBeenCalled();
    expect(report.mock.calls.filter(([, label]) => label === 'Groups')).toHaveLength(1);
  });

  it('lands the outcome row on a readout that persists, tagged [ OK ] with what it cached', async () => {
    mockVfsRead.mockResolvedValue({ ok: true, value: 'all_users:x:1:rudolph\npacs_users:x:2:rudolph\n' });
    mockPrefetchPath.mockImplementation(async (target: string) => ({ ok: true, count: target === '/PUBLIC' ? 9 : 4 }));
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await startupWarmup_run({
      plugins: false,
      feeds: true,
      publicFeeds: true,
      jobs: false,
    }, 'rudolph', false, { row_log: report }, true);
    await Promise.all(cache.deferred.map((step) => step.settled));

    // The daemon face keeps its boot log, so a step that started as
    // [PENDING] finishes there as [ OK ] rather than leaving the row open.
    expect(report).toHaveBeenCalledWith('ok', 'Groups', 'Cached 2 groups');
    expect(report).toHaveBeenCalledWith('ok', 'Feeds', 'Cached 4 items from /home/rudolph/feeds');
    expect(report).toHaveBeenCalledWith('ok', 'Public', 'Cached 9 items from /PUBLIC');
    expect(report).toHaveBeenCalledWith('ok', 'Shared', 'Cached 4 items from /SHARED');
    expect(report).toHaveBeenCalledWith('ok', 'Queries', '1905 PACS queries indexed');
  });

  it('lands a deferred failure on a persisting readout as [FAIL], and still holds it for the prompt', async () => {
    mockVfsRead.mockResolvedValue({ ok: false });
    mockStackPop.mockReturnValue({ message: 'membership service unavailable' });
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await startupWarmup_run({
      plugins: false,
      feeds: false,
      publicFeeds: false,
      jobs: false,
    }, 'rudolph', false, { row_log: report }, true);
    await cache.deferred.find((step) => step.label === 'Groups')!.settled;

    expect(report).toHaveBeenCalledWith('fail', 'Groups', 'membership service unavailable');
    expect(mockWarmupFailureNote).toHaveBeenCalledWith('Groups', 'membership service unavailable');
  });

  it('keeps an interactive readout silent on settle: it has scrolled away, and the prompt carries a failure', async () => {
    mockVfsRead.mockResolvedValue({ ok: true, value: 'all_users:x:1:rudolph\n' });
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await startupWarmup_run({
      plugins: false,
      feeds: false,
      publicFeeds: false,
      jobs: false,
    }, 'rudolph', true, { row_log: report });
    await cache.deferred.find((step) => step.label === 'Groups')!.settled;

    expect(report).not.toHaveBeenCalledWith('ok', 'Groups', expect.anything());
    expect(report).not.toHaveBeenCalledWith('fail', 'Groups', expect.anything());
  });

  it('warms /SHARED, where another identity\'s work becomes visible', async () => {
    const report = jest.fn<StartupWarmupReporter['row_log']>();

    const cache = await startupWarmup_run({
      plugins: false,
      feeds: true,
      publicFeeds: true,
      jobs: false,
    }, 'rudolph', false, { row_log: report });

    // It had no step at all before: nothing to fail, so a CUBE that
    // stopped serving shared paths stayed silent.
    expect(cache.deferred.map((step) => step.label)).toContain('Shared');
    expect(report).toHaveBeenCalledWith('pending', 'Shared', 'Warming /SHARED behind the prompt');
  });

  it('reports offline caches and skips network work', async () => {
    mockSession.offline = true;
    const report = jest.fn();

    await startupWarmup_run({
      plugins: true,
      feeds: true,
      publicFeeds: true,
      jobs: true,
    }, 'rudolph', false, { row_log: report });

    expect(report).toHaveBeenCalledWith('skip', 'Plugins', 'Offline mode');
    expect(report).toHaveBeenCalledWith('skip', 'Pipelines', 'Offline mode');
    expect(report).toHaveBeenCalledWith('skip', 'Feeds', 'Offline mode');
    expect(report).toHaveBeenCalledWith('skip', 'Jobs', 'Offline mode');
    expect(mockDataGet).not.toHaveBeenCalled();
  });

  it('says every skipped step before it first waits, on an offline session with nothing to prefetch', async () => {
    mockSession.offline = true;
    const report = jest.fn();
    const warming: Promise<unknown> = startupWarmup_run({
      plugins: false,
      feeds: false,
      publicFeeds: false,
      jobs: false,
    }, 'rudolph', false, { row_log: report });
    expect(report.mock.calls.map((call: unknown[]): string => `${String(call[1])}: ${String(call[2])}`)).toEqual([
      'Plugins: Offline mode',
      'Pipelines: Offline mode',
      'Groups: Offline mode',
      'Feeds: Offline mode',
      'Jobs: Offline mode',
    ]);
    await warming;
  });

  it('keeps asynchronous topology settlement out of the interactive logger', async () => {
    const statusLog_mock = jest.fn<StartupWarmupReporter['row_log']>();

    await startupWarmup_run({
      plugins: false,
      feeds: false,
      publicFeeds: false,
      jobs: true,
    }, 'rudolph', true, { row_log: statusLog_mock });
    await Promise.resolve();

    expect(mockTopologyWarmup).toHaveBeenCalledTimes(1);
    expect(statusLog_mock.mock.calls.some((call: unknown[]) => call[1] === 'Topology')).toBe(false);
  });

  it('skips private feeds without a user while still warming public feeds', async () => {
    const report = jest.fn();

    await startupWarmup_run({
      plugins: false,
      feeds: true,
      publicFeeds: true,
      jobs: false,
    }, undefined, false, { row_log: report });

    expect(report).toHaveBeenCalledWith('skip', 'Feeds', 'No user context');
    expect(mockPrefetchPath).toHaveBeenCalledWith('/PUBLIC');
  });
});

describe('the replay index in a run with no warm-up', () => {
  // `chell -c` skips the boot warm-up, correctly — but skipping the replay
  // index with it meant a scripted cohort re-asked the PACS every time,
  // which is the one workflow the fan-out exists for.
  beforeEach((): void => {
    identityUser = 'chris';
    identityConnected = true;
    jest.clearAllMocks();
    mockSession.offline = false;
  });

  it('restores what a previous run already paid to build', async () => {
    await queryCheckpoint_prime('chris');
    expect(mockQueryIndexRestore).toHaveBeenCalledWith('chris@https://cube.example.org/api/v1/');
  });

  it('writes what this run learned, since the debounced writer never fires: for whoever is connected at the end', async () => {
    mockQueryIndexRestore.mockResolvedValueOnce({ restored: true, count: 3 });
    await queryCheckpoint_prime('chris');
    // From the restore on, the index in memory is the whole of that identity's checkpoint, and is written as it stands.
    expect(mockQueryIndexHold).toHaveBeenCalledWith('chris@https://cube.example.org/api/v1/');
    expect(mockQueryIndexRestore.mock.invocationCallOrder[0]).toBeLessThan(mockQueryIndexHold.mock.invocationCallOrder[0] as number);
    await queryCheckpoint_flush();
    expect(mockQueryIndexFinish).toHaveBeenCalledWith('chris@https://cube.example.org/api/v1/');
  });

  it('at the end of a run in which someone else connected, writes for who is connected then, with no second prime', async () => {
    await queryCheckpoint_prime('chris');
    // Someone else connects in the same run; nothing primes the index again.
    identityUser = 'other';
    await queryCheckpoint_flush();
    // (That the first one's was written as it left, and that the two files hold each its own, is cumin's to test with real files.)
    expect(mockQueryIndexFinish).toHaveBeenCalledTimes(1);
    expect(mockQueryIndexFinish).toHaveBeenCalledWith('other@https://cube.example.org/api/v1/');
  });

  it('does not claim the index when the checkpoint could not be read: what the run learns is then added to the file', async () => {
    mockQueryIndexRestore.mockRejectedValueOnce(new Error('disk'));
    await queryCheckpoint_prime('chris');
    expect(mockQueryIndexHold).not.toHaveBeenCalled();
  });

  it('does nothing without an identity to key the index by', async () => {
    await queryCheckpoint_prime(undefined);
    expect(mockQueryIndexRestore).not.toHaveBeenCalled();
  });

  it('does nothing when the backend says the session is not connected', async () => {
    identityConnected = false;
    await queryCheckpoint_prime('chris');
    expect(mockQueryIndexRestore).not.toHaveBeenCalled();
  });

  it('does nothing offline, where there is no CUBE to have asked', async () => {
    mockSession.offline = true;
    await queryCheckpoint_prime('chris');
    expect(mockQueryIndexRestore).not.toHaveBeenCalled();
  });

  // Nothing an operator asked for failed if the index could not be kept.
  it('stays silent when the checkpoint cannot be read or written', async () => {
    mockQueryIndexRestore.mockRejectedValueOnce(new Error('disk full'));
    await expect(queryCheckpoint_prime('chris')).resolves.toBeUndefined();
    mockQueryIndexFinish.mockRejectedValueOnce(new Error('disk full'));
    await expect(queryCheckpoint_flush()).resolves.toBeUndefined();
  });
});
