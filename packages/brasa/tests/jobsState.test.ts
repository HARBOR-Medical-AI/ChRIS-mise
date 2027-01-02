import { describe, it, expect, jest } from '@jest/globals';
import { cuminMock_install } from './support/cuminMock.js';

let mockContextSingle: Record<string, unknown> = { user: 'chris', URL: 'https://cube/api/v1/', pacsserver: 'PACSDCM' };
let mockCwd: string = '/home/chris/uploads';
let mockOffline: boolean = false;
let mockPhysicalMode: boolean = false;
let mockWarmupRaw = { loaded: 0, total: 0, active: false };
let mockLifecycle: { state: string; checkpointAt?: string } = { state: 'cold' };
let mockFeedLoads: Array<{ feedID: number; loaded: number; total: number; failed?: string }> = [];
let mockArrived: number[] = [];
let mockLanded: unknown[] = [];
let mockRoster: string | null = null;
let mockScopeCounts = { user: 0, public: 0, shared: 0, total: 0 };

/** The topology index's status, as the prompt reads it. */
let mockTopology: { state: string; retry?: { attempt: number; error: string; nextAt: number } } = { state: 'running' };
/** Whether the /proc index is kept on disk, what is there, and its last write's failure. */
let mockKeeping: { kept: boolean; failure?: string; bytes?: number; feeds?: number; writtenAt?: string } = { kept: true };

cuminMock_install(() => ({
  SingleContext: class {},
  pace_get: () => null,
  procCheckpointKeeping_get: () => ({ ...mockKeeping }),
  procCache_get: () => ({
    warmupProgress_get: () => mockWarmupRaw,
    lifecycle_get: () => mockLifecycle,
    feedLoads_all: () => mockFeedLoads,
    arrivals_recent: () => mockArrived,
    topologyLanded_recent: () => mockLanded,
    rosterSync_get: () => mockRoster,
    feedScopeCounts_get: () => mockScopeCounts,
    instances_count: () => mockWarmupRaw.loaded,
    feeds_find: () => [],
  }),
}));
jest.unstable_mockModule('@fnndsc/salsa', () => ({
  context_getSingle: async () => mockContextSingle,
  procTopology_status: () => ({ ...mockTopology }),
}));
jest.unstable_mockModule('../src/session/index.js', () => ({
  session: {
    getCWD: async () => mockCwd,
    get offline() { return mockOffline; },
    physicalMode_get: () => mockPhysicalMode,
  },
}));

const { jobsState_derive } = await import('../src/chris/jobsState.js');
const { sessionPromptContext_build } = await import('../src/chris/promptContext.js');
const { warmupFailure_note, warmupFailures_reset, warmupPending_note, warmupPending_clear } = await import('../src/core/warmupFailures.js');

const feed = (over: Record<string, number>) => ({
  id: 1, title: 'f', ownerUsername: 'u', public: false, creationDate: '',
  finishedJobs: 0, erroredJobs: 0, startedJobs: 0, scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0, ...over,
});

describe('jobsState_derive', () => {
  it('sums the roster counters and counts the feeds that carry each', () => {
    const state = jobsState_derive([
      feed({ id: 1, startedJobs: 3, scheduledJobs: 1 }),
      feed({ id: 2, startedJobs: 1, createdJobs: 2, erroredJobs: 5 }),
      feed({ id: 3, erroredJobs: 1, finishedJobs: 40 }),
      feed({ id: 4, finishedJobs: 9 }),
    ]);
    expect(state).toEqual({ running: 4, runningFeeds: 2, scheduled: 3, errored: 6, erroredFeeds: 2, cancelled: 0, cancelledFeeds: 0 });
  });
  it('a quiet lab is zeros', () => {
    expect(jobsState_derive([])).toEqual({ running: 0, runningFeeds: 0, scheduled: 0, errored: 0, erroredFeeds: 0, cancelled: 0, cancelledFeeds: 0 });
  });
});

describe('sessionPromptContext_build', () => {
  it('builds prompt context across cold, cached, failed, offline, sweeping, feedLoads, arrived, landed, roster, failures and pending states', async () => {
    warmupFailures_reset();
    const idle = await sessionPromptContext_build();
    expect(idle).toEqual({
      user: 'chris',
      uri: 'https://cube/api/v1/',
      cwd: '/home/chris/uploads',
      // The session's home, as the backend's home_get names it.
      home: '/home/chris',
      pacsserver: 'PACSDCM',
      physicalMode: false,
      lastExitCode: 0,
      lastCommandDurationMs: 0,
      procWarmup: undefined,
      procIndex: undefined,
    });

    mockOffline = true;
    mockContextSingle = {};
    mockLifecycle = { state: 'failed', checkpointAt: '2026-01-01T00:00:00Z' };
    mockFeedLoads = [{ feedID: 1, loaded: 2, total: 5, failed: 'err' }, { feedID: 2, loaded: 1, total: 3 }];
    mockArrived = [9];
    mockLanded = [{ id: 9, title: 'f', jobs: 1, status: 'finishedSuccessfully', chain: [], groups: [], createdAt: '' }];
    mockRoster = 'delta';
    mockScopeCounts = { user: 1, public: 0, shared: 0, total: 1 };
    warmupFailure_note('bin', 'timeout');
    warmupPending_note('pacs');

    const active = await sessionPromptContext_build({ lastExitCode: 2, lastCommandDurationMs: 120 });
    expect(active.user).toBe('disconnected');
    expect(active.uri).toBe('no-cube');
    expect(active.cwd).toBe('/');
    // Offline, the prompt names no home.
    expect(active.home).toBeUndefined();
    expect(active.pacsserver).toBeNull();
    expect(active.lastExitCode).toBe(2);
    expect(active.lastCommandDurationMs).toBe(120);
    expect(active.procWarmup).toMatchObject({
      state: 'failed',
      restored: true,
      sweeping: true,
      arrived: [9],
      roster: 'delta',
    });
    expect(active.procIndex).toEqual({ jobs: 0, feeds: 1 });
    expect(active.warmupFailures).toHaveLength(1);
    expect(active.warmupPending).toEqual(['pacs']);

    mockOffline = false;
    mockLifecycle = { state: 'reconciling', checkpointAt: '2026-01-01T00:00:00Z' };
    mockWarmupRaw = { loaded: 10, total: 20, active: false };
    mockFeedLoads = [];
    mockArrived = [];
    mockLanded = [];
    mockRoster = null;
    warmupFailures_reset();
    warmupPending_clear('pacs');
    const cachedContext = await sessionPromptContext_build();
    expect(cachedContext.user).toBe('disconnected');
    expect(cachedContext.uri).toBe('no-cube');
    // No user known: the root stands in for the home, as home_get has it.
    expect(cachedContext.home).toBe('/');
    expect(cachedContext.procWarmup?.state).toBe('cached');
    expect(cachedContext.procIndex).toEqual({ jobs: 10, feeds: 1 });
    expect(cachedContext.warmupFailures).toBeUndefined();

    // A checkpoint write that did not land rides the prompt as an On disk failure until a later write lands.
    mockKeeping = { kept: true, failure: 'ENOSPC: no space left on device' };
    const failingWrite = await sessionPromptContext_build();
    expect(failingWrite.warmupFailures).toEqual([{ label: 'On disk', message: '/proc index not written: ENOSPC: no space left on device' }]);
    expect(failingWrite.procOnDisk).toBeUndefined();
    mockKeeping = { kept: true };
  });

  it('carries what is on disk while saving works, and the index retrying in feeds', async () => {
    mockOffline = false;
    mockLifecycle = { state: 'reconciling' };
    mockWarmupRaw = { loaded: 120, total: 5035, active: true };
    mockTopology = { state: 'retrying', retry: { attempt: 2, error: 'no server response', nextAt: 1_800_000_000_000 } };
    mockKeeping = { kept: true, bytes: 1_363_149, feeds: 120, writtenAt: '2026-12-18T15:38:00.000Z' };
    const context = await sessionPromptContext_build();
    expect(context.procOnDisk).toEqual({ bytes: 1_363_149, feeds: 120, writtenAt: '2026-12-18T15:38:00.000Z' });
    expect(context.procWarmup).toMatchObject({
      loaded: 120, total: 5035, unit: 'feeds', retry: { attempt: 2, error: 'no server response', nextAt: 1_800_000_000_000 },
    });
    // Nothing written yet: no line.
    mockKeeping = { kept: true };
    expect((await sessionPromptContext_build()).procOnDisk).toBeUndefined();
    mockTopology = { state: 'running' };
  });
});
