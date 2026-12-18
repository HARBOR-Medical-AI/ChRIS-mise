/**
 * @file Public command tests for warm-up behavior in the `proc` builtin.
 *
 * Exercises the command-envelope seam users observe while the global job
 * index is still being populated.
 *
 * @module
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cuminMock_install } from './support/cuminMock.js';
import { words_run } from './support/words.js';

interface TestEnvelope {
  status: 'ok' | 'error';
  rendered: string;
  renderedErr?: string;
}

interface TestFeed {
  id: number;
  title: string;
  ownerUsername: string;
  public: boolean;
  creationDate: string;
  finishedJobs: number;
  erroredJobs: number;
  startedJobs: number;
  scheduledJobs: number;
  cancelledJobs: number;
  createdJobs: number;
}

const procTopologyAwait_mock = jest.fn(async (): Promise<void> => undefined);
let mockTopologyStatus: { state: 'idle' | 'running' | 'retrying' | 'complete' | 'failed'; failure?: string; retry?: { attempt: number; error: string; nextAt: number } } = { state: 'idle' };
/** How long the index's last instance page took. */
let mockPageLastMs: number | null = null;
const jobsFind_mock = jest.fn(async () => ({ ok: true, value: [] }));
const contextGetSingle_mock = jest.fn(async () => ({ user: 'me' }));
const procCacheRefresh_mock = jest.fn(async (): Promise<void> => undefined);
const procFeedRefreshStart_mock = jest.fn(async (): Promise<'ready' | 'pending'> => 'pending');
const procRosterSyncStart_mock = jest.fn((): 'none' | 'delta' | 'full' => 'delta');
const procFeedProbe_mock = jest.fn(async (): Promise<unknown> => null);
const procTargetLocate_mock = jest.fn(async (): Promise<unknown[]> => []);
const procFeedEnsureLoaded_mock = jest.fn(async (): Promise<void> => undefined);
const procTopologyWarmup_mock = jest.fn(async (): Promise<void> => undefined);
const procTopologyRetry_mock = jest.fn(async (): Promise<void> => undefined);
const builtinCd_mock = jest.fn(async (): Promise<TestEnvelope> => ({ status: 'ok', rendered: '' }));
const sessionGetCWD_mock = jest.fn(async (): Promise<string> => '/home/alice/outputs/result-set/child');
const pathExtractFeedID_mock = jest.fn((): number | null => null);
const pathExtractPluginInstanceID_mock = jest.fn((): number | null => null);
const pathIsInFeed_mock = jest.fn((): boolean => false);
let mockFeeds: TestFeed[] = [];
/** Each feed's data facts, as the index holds them. */
let mockDataFacts: Record<number, unknown> = {};
let mockWarmup = { loaded: 0, total: 0, active: false };
let mockWarmupComplete: boolean = false;
let mockLifecycle: { state: string; checkpointAt?: string } = { state: 'empty' };
const mockCache = {
  feedLoad_read: jest.fn(() => ({ feedID: 5, loaded: 0, total: 0 })),
  cache_clear: jest.fn((): void => {
    mockWarmup = { loaded: 0, total: 0, active: false };
    mockWarmupComplete = false;
  }),
  feed_get: jest.fn((id: number) => mockFeeds.find((feed: TestFeed) => feed.id === id)),
  feeds_find: jest.fn((term: string) => mockFeeds.filter((feed: TestFeed) => feed.title.includes(term) || `feed_${feed.id}`.includes(term))),
  feedIDs_get: jest.fn((): number[] => mockFeeds.map((feed: TestFeed) => feed.id)),
  dataFacts_read: jest.fn((id: number) => mockDataFacts[id]),
  feedScopeCounts_get: jest.fn(() => ({ user: 40, shared: 14, public: 637, total: 691 })),
  instances_count: jest.fn((): number => 25),
  instancesForFeed_count: jest.fn((): number => 2),
  path_build: jest.fn((id: number): string => `/proc/jobs/feed_1/pl-test_${id}`),
  instance_get: jest.fn(() => undefined),
  outputPath_match: jest.fn(() => undefined),
  topologyLoaded_has: jest.fn((): boolean => true),
  pluginChain_derive: jest.fn((id: number): string[] => (id === 1 ? ['pl-dircopy', 'pl-dcm2niix'] : ['pl-dircopy'])),
  pluginGroups_build: jest.fn((id: number) => (id === 1
    ? [{ plugin: 'pl-dircopy', count: 1, errored: 0, status: 'finishedSuccessfully', parent: null }, { plugin: 'pl-dcm2niix', count: 2, errored: 0, status: 'finishedSuccessfully', parent: 0 }]
    : [{ plugin: 'pl-dircopy', count: 1, errored: 0, status: 'finishedWithError', parent: null }])),
  feedInstanceIDs_get: jest.fn((): number[] => []),
  warmupProgress_get: jest.fn(() => ({ ...mockWarmup })),
  lifecycle_get: jest.fn(() => ({ ...mockLifecycle })),
  unseen_get: jest.fn((): number[] => []),
  unseen_clear: jest.fn((): number => 0),
  get warmupComplete(): boolean { return mockWarmupComplete; },
};

let mockUnderWay: { nodes: number; fraction: number } | null = null;
const universeLayoutsWarm_mock = jest.fn(async (): Promise<number> => 0);
jest.unstable_mockModule('../src/chris/universeLayout.js', () => ({
  universeLayout_underWay: (): { nodes: number; fraction: number } | null => mockUnderWay,
  universeLayouts_warm: universeLayoutsWarm_mock,
}));

/** Whether the index is kept on disk, as `proc stat` reads it. */
let mockKeeping: { kept: boolean; why?: string; writtenAt?: string; failure?: string; bytes?: number; feeds?: number } = { kept: true, writtenAt: '2026-12-16T18:25:00.000Z' };

const mockLayouts: Map<string, { name: string; positions: Record<string, [number, number, number]>; writtenAt: string }> = new Map();

// The roster's tags come from the kernel's tags index; one feed wears one here.
const mockFeedTagsByFeed = jest.fn(async (): Promise<{ ok: boolean; value?: Map<number, string[]> }> => ({ ok: true, value: new Map<number, string[]>([[5, ['urgent']]]) }));
cuminMock_install(() => ({
  feedTags_readByFeed: mockFeedTagsByFeed,
  errorStack: { checkpoint_mark: (): number => 0, checkpoint_drain: (): void => undefined, stack_pop: (): undefined => undefined, stack_search: (): unknown[] => [] },
  feedStatus_deriveFromCounts: (feed: { erroredJobs: number }): string => (feed.erroredJobs > 0 ? 'finishedWithError' : 'finishedSuccessfully'),
  Context: {},
  SingleContext: class TestSingleContext {},
  envelope_error: (rendered: string, _errors?: unknown, renderedErr?: string): TestEnvelope => ({
    status: 'error', rendered, renderedErr,
  }),
  envelope_ok: (rendered: string, model?: unknown): TestEnvelope => (model !== undefined ? { status: 'ok', rendered, model } as TestEnvelope : { status: 'ok', rendered }),
  procCache_get: jest.fn(() => mockCache),
  feed_isActive: (feed: { startedJobs: number; scheduledJobs: number; createdJobs: number }): boolean => feed.startedJobs > 0 || feed.scheduledJobs > 0 || feed.createdJobs > 0,
  path_extractFeedID: pathExtractFeedID_mock,
  path_extractPluginInstanceID: pathExtractPluginInstanceID_mock,
  path_isInFeed: pathIsInFeed_mock,
  procLayoutName_check: (name: string): boolean => /^[a-z][a-z0-9-]{0,31}$/.test(name),
  procLayoutPositions_check: (value: unknown): boolean => !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.values(value as Record<string, unknown>).every((at) => Array.isArray(at) && at.length === 3 && at.every((v) => typeof v === 'number')),
  procLayout_get: async (name: string) => mockLayouts.get(name) ?? null,
  procCheckpointKeeping_get: () => ({ ...mockKeeping }),
  INSTANCE_PAGE_TIMEOUT_MS: 120_000,
  procLayout_set: async (name: string, positions: Record<string, [number, number, number]>) => {
    const record = { name, positions, writtenAt: '2026-09-26T00:00:00.000Z' };
    mockLayouts.set(name, record);
    return record;
  },
}));

const mockCatchupStatus = jest.fn(() => ({ queued: 0, running: false }));
const mockBackfillStatus = jest.fn(() => ({ pages: 0, read: 0, running: false }));
jest.unstable_mockModule('@fnndsc/salsa', () => ({
  context_getSingle: contextGetSingle_mock,
  jobs_find: jobsFind_mock,
  procCache_refresh: procCacheRefresh_mock,
  procFeed_refreshStart: procFeedRefreshStart_mock,
  feedGraphData_ensure: jest.fn(async (): Promise<'ready' | 'pending'> => 'ready'),
  feedGraph_build: jest.fn(),
  procRoster_sync: jest.fn(async (): Promise<void> => undefined),
  procRoster_syncStart: procRosterSyncStart_mock,
  procFeed_probe: procFeedProbe_mock,
  procTarget_locate: procTargetLocate_mock,
  feedVisit_sync: jest.fn(async (): Promise<boolean> => true),
  feedCached_isSettled: jest.fn((): boolean => true),
  procFeed_ensureLoaded: procFeedEnsureLoaded_mock,
  procTopology_await: procTopologyAwait_mock,
  procTopology_warmup: procTopologyWarmup_mock,
  procTopology_retry: procTopologyRetry_mock,
  procTopology_status: jest.fn(() => ({ ...mockTopologyStatus })),
  procTopologyPage_lastMs: jest.fn((): number | null => mockPageLastMs),
  procTopologyCatchup_status: mockCatchupStatus,
  procPipelineBackfill_status: mockBackfillStatus,
}));

jest.unstable_mockModule('../src/lib/spinner.js', () => ({
  spinner: { start: jest.fn(), stop: jest.fn() },
}));

jest.unstable_mockModule('../src/builtins/fs/cd.js', () => ({
  builtin_cd: builtinCd_mock,
}));

jest.unstable_mockModule('../src/session/index.js', () => ({
  session: { getCWD: sessionGetCWD_mock },
}));

jest.unstable_mockModule('../src/builtins/utils.js', () => ({
  commandArgs_process: jest.fn((args: string[]) => {
    const parsed: Record<string, unknown> & { _: string[] } = { _: [] };
    for (const arg of args) {
      if (arg.startsWith('--')) parsed[arg.slice(2)] = true;
      else parsed._.push(arg);
    }
    return parsed;
  }),
}));

jest.unstable_mockModule('@fnndsc/chili/utils/sort.js', () => ({
  list_applySort: jest.fn((entries: unknown[]) => entries),
}));

jest.unstable_mockModule('@fnndsc/chili/screen/screen.js', () => ({
  screen: { table_output: jest.fn(() => '') },
  table_render: jest.fn(() => ''),
}));

const procWatchAdd_mock = jest.fn((): string => 'live');
const procWatchRemove_mock = jest.fn();
const procWatchList_mock = jest.fn((): { feedID: number; owners: number; state: string }[] => []);
jest.unstable_mockModule('../src/builtins/procWatch.js', () => ({
  procWatch_add: procWatchAdd_mock,
  procWatch_remove: procWatchRemove_mock,
  procWatch_list: procWatchList_mock,
  watchSubject_parse: (subject: string): number | null => {
    const match: RegExpMatchArray | null = /feed_(\d+)$/.exec(subject) ?? /^(\d+)$/.exec(subject);
    return match ? Number(match[1]) : null;
  },
}));

const { procCommand } = await import('../src/builtins/proc.js');
const proc_words = words_run(procCommand);

describe('proc watches', () => {
  beforeEach(() => { jest.clearAllMocks(); process.exitCode = undefined; });

  it('proc watch <feed> opens an operator watch and reports its state', async () => {
    const envelope: TestEnvelope = await proc_words(['watch', 'feed_7']);
    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('watching /proc/jobs/feed_7');
    expect(procWatchAdd_mock).toHaveBeenCalledWith(7, 'operator');
  });

  it('proc watch with no argument lists the watches', async () => {
    procWatchList_mock.mockReturnValueOnce([{ feedID: 7, owners: 2, state: 'live' }]);
    const envelope: TestEnvelope = await proc_words(['watch']);
    expect(envelope.rendered).toContain('/proc/jobs/feed_7');
    expect(envelope.rendered).toContain('2 owner(s)');
    expect((await proc_words(['watch'])).rendered).toContain('No watches');
  });

  it('proc watch refuses a subject that is not a feed', async () => {
    const envelope: TestEnvelope = await proc_words(['watch', '/vfs/home']);
    expect(envelope.status).toBe('error');
    expect(process.exitCode).toBe(1);
    expect(procWatchAdd_mock).not.toHaveBeenCalled();
  });

  it('proc unwatch <feed> releases the operator watch, and needs a feed', async () => {
    expect((await proc_words(['unwatch', '7'])).rendered).toContain('released /proc/jobs/feed_7');
    expect(procWatchRemove_mock).toHaveBeenCalledWith(7, 'operator');
    expect((await proc_words(['unwatch'])).status).toBe('error');
  });
});

describe('proc warm-up policy', () => {
  const previousExitCode: number | string | undefined = process.exitCode;

  beforeEach(() => {
    mockCache.cache_clear();
    mockFeeds = [];
    mockTopologyStatus = { state: 'idle' };
    mockLifecycle = { state: 'empty' };
    jest.clearAllMocks();
    process.exitCode = undefined;
  });

  afterEach(() => {
    process.exitCode = previousExitCode;
  });

  it('refuses a global jobs listing while the index is warming', async () => {
    mockWarmup = { loaded: 25, total: 100, active: true };

    const envelope: TestEnvelope = await proc_words(['jobs', 'list']);

    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('visible-job index is still warming (25/100 feeds, 25%)');
    expect(envelope.renderedErr).toContain('proc jobs list --force');
    expect(process.exitCode).toBe(1);
    expect(procTopologyAwait_mock).not.toHaveBeenCalled();
  });

  it('serves a restored checkpoint while CUBE reconciliation runs', async () => {
    mockWarmup = { loaded: 25, total: 100, active: true };
    mockTopologyStatus = { state: 'running' };
    mockLifecycle = { state: 'reconciling', checkpointAt: '2026-07-16T00:00:00Z' };
    mockFeeds = [{
      id: 5, title: 'restored brain', ownerUsername: 'me', public: false,
      creationDate: '', finishedJobs: 2, erroredJobs: 0, startedJobs: 0,
      scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0,
    }];

    const envelope: TestEnvelope = await proc_words(['jobs', 'list']);

    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('restored brain');
  });

  it('still waits for authoritative reconciliation when a restored query is forced', async () => {
    mockWarmup = { loaded: 25, total: 100, active: true };
    mockTopologyStatus = { state: 'running' };
    mockLifecycle = { state: 'reconciling', checkpointAt: '2026-07-16T00:00:00Z' };
    procTopologyAwait_mock.mockImplementationOnce(async (): Promise<void> => {
      mockWarmup = { loaded: 100, total: 100, active: false };
      mockWarmupComplete = true;
      mockTopologyStatus = { state: 'complete' };
    });

    expect((await proc_words(['jobs', 'list', '--force'])).status).toBe('ok');
    expect(procTopologyAwait_mock).toHaveBeenCalledTimes(1);
  });

  it('refuses a plugin-name search while the index is warming', async () => {
    mockWarmup = { loaded: 25, total: 100, active: true };

    const envelope: TestEnvelope = await proc_words(['find', 'dircopy']);

    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('visible-job index is still warming (25/100 feeds, 25%)');
    expect(envelope.renderedErr).toContain('proc find dircopy --force');
    expect(jobsFind_mock).not.toHaveBeenCalled();
  });

  it('refuses a feed-title search while the index is warming', async () => {
    mockWarmup = { loaded: 25, total: 100, active: true };

    const envelope: TestEnvelope = await proc_words(['feeds', 'segmentation']);

    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('visible-job index is still warming (25/100 feeds, 25%)');
    expect(envelope.renderedErr).toContain('proc feeds segmentation --force');
    expect(mockCache.feeds_find).not.toHaveBeenCalled();
  });

  it('waits for the existing warm-up when a global query is forced', async () => {
    mockWarmup = { loaded: 25, total: 100, active: true };
    procTopologyAwait_mock.mockImplementationOnce(async (): Promise<void> => {
      mockWarmup = { loaded: 100, total: 100, active: false };
      mockWarmupComplete = true;
      mockTopologyStatus = { state: 'complete' };
    });

    const envelope: TestEnvelope = await proc_words(['jobs', 'list', '--force']);

    expect(procTopologyAwait_mock).toHaveBeenCalledTimes(1);
    expect(envelope.status).toBe('ok');
  });

  it('reports a failed forced wait as a command error', async () => {
    mockWarmup = { loaded: 25, total: 100, active: true };
    procTopologyAwait_mock.mockRejectedValueOnce(new Error('connection lost'));

    const envelope: TestEnvelope = await proc_words(['jobs', 'list', '--force']);

    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('proc warm-up failed: connection lost');
    expect(process.exitCode).toBe(1);
  });

  it('blocks global queries while the first topology page is initializing', async () => {
    mockTopologyStatus = { state: 'running' };

    const envelope: TestEnvelope = await proc_words(['jobs', 'list']);

    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('visible-job index is still warming (initializing)');
    expect(process.exitCode).toBe(1);
  });

  it('keeps global queries disabled after the first topology page fails', async () => {
    mockTopologyStatus = { state: 'failed', failure: 'connection lost' };

    const envelope: TestEnvelope = await proc_words(['jobs', 'list']);

    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('failed to warm: connection lost');
    expect(envelope.renderedErr).toContain('incomplete results');
    expect(envelope.renderedErr).toContain('proc retry');
    expect(process.exitCode).toBe(1);
  });

  it('says how far the pipeline-run backfill has read while it reads, and nothing once it is done (#1253)', async () => {
    mockBackfillStatus.mockReturnValueOnce({ pages: 1820, read: 412, running: true });
    const reading: TestEnvelope = await proc_words(['stat']);
    expect(reading.rendered).toContain('pipeline runs  : reading behind the prompt, 412/1820 pages');
    const done: TestEnvelope = await proc_words(['stat']);
    expect(done.rendered).not.toContain('pipeline runs');
  });

  it('says in proc stat whether the index is kept on disk, why not, or that its write failed', async () => {
    mockKeeping = { kept: true, writtenAt: '2026-12-16T18:25:00.000Z' };
    expect((await proc_words(['stat'])).rendered).toContain('on disk        : kept, last written 2026-12-16T18:25:00.000Z');
    mockKeeping = { kept: false, why: 'the session names no identity to keep it under' };
    expect((await proc_words(['stat'])).rendered).toContain('on disk        : not kept: the session names no identity to keep it under');
    mockKeeping = { kept: true, failure: 'ENOSPC' };
    expect((await proc_words(['stat'])).rendered).toContain('on disk        : write failed: ENOSPC');
    mockKeeping = { kept: true, writtenAt: '2026-12-16T18:25:00.000Z' };
  });

  it('says in proc stat what is on disk while saving works: size, feeds saved, and the last write', async () => {
    const writtenAt: Date = new Date();
    writtenAt.setHours(15, 38, 0, 0);
    mockKeeping = { kept: true, bytes: 1_363_149, feeds: 5035, writtenAt: writtenAt.toISOString() };
    expect((await proc_words(['stat'])).rendered).toContain('on disk        : 1.3 MB · 5,035 feeds · 15:38');
    mockKeeping = { kept: true, writtenAt: '2026-12-16T18:25:00.000Z' };
  });

  it('says in proc stat that the index is retrying, with the try, its time, the failure and the page timeout', async () => {
    const nextAt: Date = new Date();
    nextAt.setHours(15, 42, 10, 0);
    mockTopologyStatus = { state: 'retrying', retry: { attempt: 3, error: 'no server response', nextAt: nextAt.getTime() } };
    mockPageLastMs = 9_400;
    const rendered: string = (await proc_words(['stat'])).rendered;
    expect(rendered).toContain('topology sweep : retrying: retry 3 at 15:42:10 — no server response (page timeout 120 s)');
    expect(rendered).toContain('last page      : 9.4 s (timeout 120 s)');
    mockPageLastMs = null;
  });

  it('cuts a retrying index\'s wait short on proc retry', async () => {
    mockTopologyStatus = { state: 'retrying', retry: { attempt: 2, error: 'timeout', nextAt: Date.now() + 60_000 } };
    const envelope: TestEnvelope = await proc_words(['retry']);
    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('retry 2 begins now');
    expect(procTopologyRetry_mock).toHaveBeenCalledTimes(1);
  });

  it('reports initializing and failed topology lifecycle in proc stat', async () => {
    mockTopologyStatus = { state: 'running' };
    let envelope: TestEnvelope = await proc_words(['stat']);
    expect(envelope.rendered).toContain('initializing');

    mockTopologyStatus = { state: 'failed', failure: 'connection lost' };
    envelope = await proc_words(['stat']);
    expect(envelope.rendered).toContain('failed: connection lost');

    mockTopologyStatus = { state: 'failed' };
    expect((await proc_words([' jobs', 'list'].map((s) => s.trim()))).renderedErr).toContain('failed to warm.');
    expect((await proc_words(['stat'])).rendered).toContain('failed');

    mockTopologyStatus = { state: 'running' };
    mockWarmup = { loaded: 25, total: 100, active: true };
    procTopologyAwait_mock.mockRejectedValueOnce('raw string failure');
    expect((await proc_words(['jobs', 'list', '--force'])).renderedErr).toContain('raw string failure');
  });

  it('reports catchup, checkpoint, missing user, invalid feed ID, missing feed, errored jobs and unloaded topology in proc stat', async () => {
    contextGetSingle_mock.mockResolvedValueOnce({ user: undefined as unknown as string });
    mockCatchupStatus.mockReturnValueOnce({ queued: 2, running: true });
    mockLifecycle = { state: 'current', checkpointAt: '2026-07-16T00:00:00Z' };
    const withRunningCatchup = await proc_words(['stat']);
    expect(withRunningCatchup.rendered).toContain('3 feed(s) landing');
    expect(withRunningCatchup.rendered).toContain('2026-07-16T00:00:00Z');

    mockCatchupStatus.mockReturnValueOnce({ queued: 1, running: false });
    expect((await proc_words(['stat'])).rendered).toContain('1 feed(s) landing');

    expect((await proc_words(['stat', 'not-a-feed'])).renderedErr).toContain("invalid feed ID 'not-a-feed'");
    expect((await proc_words(['stat', 'feed_999'])).renderedErr).toContain('feed_999 not in cache');

    mockFeeds = [{
      id: 7, title: 'errored', ownerUsername: 'me', public: false,
      creationDate: '', finishedJobs: 0, erroredJobs: 2, startedJobs: 0,
      scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0,
    }];
    mockCache.topologyLoaded_has.mockReturnValueOnce(false);
    const notLoaded = await proc_words(['stat', 'feed_7']);
    expect(notLoaded.rendered).toContain('not loaded');
  });

  it('refuses partial results when a previous sweep failed before force waits', async () => {
    mockWarmup = { loaded: 25, total: 100, active: true };

    const envelope: TestEnvelope = await proc_words(['jobs', 'list', '--force']);

    expect(procTopologyAwait_mock).toHaveBeenCalledTimes(1);
    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('the topology sweep did not complete');
    expect(process.exitCode).toBe(1);
  });

  it('allows a targeted numeric instance lookup while warming', async () => {
    mockWarmup = { loaded: 25, total: 100, active: true };
    jobsFind_mock.mockResolvedValueOnce({
      ok: true,
      value: [{ id: 123, feedID: 1, pluginName: 'pl-test' }],
    });

    const envelope: TestEnvelope = await proc_words(['find', '123']);

    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('/proc/jobs/feed_1/pl-test_123');
    expect(procTopologyAwait_mock).not.toHaveBeenCalled();
  });

  it('navigates from a known output directory to its producing proc node', async () => {
    (mockCache.outputPath_match as jest.Mock).mockReturnValueOnce({ id: 123 });
    mockCache.path_build.mockReturnValueOnce('/proc/jobs/feed_5/pl-root_10');

    const envelope: TestEnvelope = await proc_words(['here']);

    expect(envelope.status).toBe('ok');
    expect(sessionGetCWD_mock).toHaveBeenCalledTimes(1);
    expect(mockCache.outputPath_match).toHaveBeenCalledWith('/home/alice/outputs/result-set/child');
    expect(builtinCd_mock).toHaveBeenCalledWith(['/proc/jobs/feed_5/pl-root_10']);
  });

  it('maps a CFS feed root to the equivalent proc feed without output provenance', async () => {
    mockFeeds = [{
      id: 4248, title: 'feed', ownerUsername: 'radstar', public: false,
      creationDate: '', finishedJobs: 1, erroredJobs: 0, startedJobs: 0,
      scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0,
    }];
    sessionGetCWD_mock.mockResolvedValueOnce('/home/radstar/feeds/feed_4248');
    pathIsInFeed_mock.mockReturnValueOnce(true);
    pathExtractFeedID_mock.mockReturnValueOnce(4248);

    const envelope: TestEnvelope = await proc_words(['here']);

    expect(envelope.status).toBe('ok');
    expect(mockCache.outputPath_match).not.toHaveBeenCalled();
    expect(builtinCd_mock).toHaveBeenCalledWith(['/proc/jobs/feed_4248']);
  });

  it('maps a canonical CFS job directory to its validated proc node', async () => {
    mockFeeds = [{
      id: 4248, title: 'feed', ownerUsername: 'radstar', public: false,
      creationDate: '', finishedJobs: 1, erroredJobs: 0, startedJobs: 0,
      scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0,
    }];
    sessionGetCWD_mock.mockResolvedValueOnce('/home/radstar/feeds/feed_4248/pl-dircopy_515719/data');
    pathIsInFeed_mock.mockReturnValueOnce(true);
    pathExtractFeedID_mock.mockReturnValueOnce(4248);
    pathExtractPluginInstanceID_mock.mockReturnValueOnce(515719);
    (mockCache.instance_get as jest.Mock).mockReturnValueOnce({ id: 515719, feedID: 4248 });
    mockCache.path_build.mockReturnValueOnce('/proc/jobs/feed_4248/pl-dircopy_515719');

    const envelope: TestEnvelope = await proc_words(['here']);

    expect(envelope.status).toBe('ok');
    expect(builtinCd_mock).toHaveBeenCalledWith(['/proc/jobs/feed_4248/pl-dircopy_515719']);
  });

  it('does not infer a producer when output provenance is absent', async () => {
    const envelope: TestEnvelope = await proc_words(['here']);

    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('no matching /proc job is known');
    expect(builtinCd_mock).not.toHaveBeenCalled();
  });

  it('allows proc stat while warming', async () => {
    mockWarmup = { loaded: 25, total: 100, active: true };

    const envelope: TestEnvelope = await proc_words(['stat']);

    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('in progress');
    expect(envelope.rendered).toContain('25/100');
    expect(procTopologyAwait_mock).not.toHaveBeenCalled();
  });

  it('lists the whole roster with a feed.list model when no query is given', async () => {
    mockWarmupComplete = true;
    mockFeeds = [
      { id: 2, title: 'older run', ownerUsername: 'alice', public: false, creationDate: '2026-01-01T00:00:00Z', finishedJobs: 1, erroredJobs: 0, startedJobs: 0, scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0 },
      { id: 5, title: 'newer run', ownerUsername: 'bob', public: true, creationDate: '2026-06-01T00:00:00Z', finishedJobs: 0, erroredJobs: 1, startedJobs: 0, scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0 },
    ];

    const envelope: TestEnvelope = await proc_words(['feeds']);

    expect(envelope.status).toBe('ok');
    const model = (envelope as { model?: { kind: string; data: { feeds: Array<Record<string, unknown>> } } }).model;
    expect(model?.kind).toBe('feed.list');
    // Newest first, id + title + owner + derived status carried.
    expect(model?.data.feeds[0]).toMatchObject({ id: 5, title: 'newer run', owner: 'bob' });
    expect(model?.data.feeds[1]).toMatchObject({ id: 2, title: 'older run' });
    // The failed count travels with each row so a surface can fill an errored
    // feed's bar to the work that succeeded: feed 5 errored its one job.
    expect(model?.data.feeds[0]).toMatchObject({ jobsDone: 1, jobsTotal: 1, jobsErrored: 1 });
    expect(model?.data.feeds[1]).toMatchObject({ jobsDone: 1, jobsTotal: 1, jobsErrored: 0 });
    // Each feed carries its tags from the kernel's index; an untagged one an empty list.
    expect(model?.data.feeds[0]).toMatchObject({ tags: ['urgent'] });
    expect(model?.data.feeds[1]).toMatchObject({ tags: [] });
    // An index that cannot be read leaves the rows without marks rather than untagged.
    mockFeedTagsByFeed.mockResolvedValueOnce({ ok: false });
    const unread = (await proc_words(['feeds'])) as { model?: { data: { feeds: Array<Record<string, unknown>> } } };
    expect(unread.model?.data.feeds[0]).not.toHaveProperty('tags');
  });

  it('reports zero loaded jobs deterministically after an empty sweep', async () => {
    mockWarmup = { loaded: 0, total: 0, active: false };
    mockWarmupComplete = true;

    const envelope: TestEnvelope = await proc_words(['stat']);

    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('0/0');
  });

  it('reports exclusive user, public, and shared feed counts', async () => {
    mockWarmup = { loaded: 7009, total: 7009, active: false };
    mockWarmupComplete = true;

    const envelope: TestEnvelope = await proc_words(['stat']);

    expect(envelope.rendered).toContain('visible feeds');
    expect(envelope.rendered).toContain('691');
    expect(envelope.rendered).toContain('user');
    expect(envelope.rendered).toContain('40');
    expect(envelope.rendered).toContain('public');
    expect(envelope.rendered).toContain('637');
    expect(envelope.rendered).toContain('shared');
    expect(envelope.rendered).toContain('14');
    expect(envelope.rendered.indexOf('user')).toBeLessThan(envelope.rendered.indexOf('public'));
    expect(envelope.rendered.indexOf('public')).toBeLessThan(envelope.rendered.indexOf('shared'));
    expect(mockCache.feedScopeCounts_get).toHaveBeenCalledWith('me');
  });

  it('lists cached jobs after warm-up completes', async () => {
    mockWarmupComplete = true;
    mockFeeds = [{
      id: 5, title: 'brain', ownerUsername: 'me', public: false,
      creationDate: '2026-07-16T00:00:00Z', finishedJobs: 2, erroredJobs: 0,
      startedJobs: 0, scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0,
    }];

    const envelope: TestEnvelope = await proc_words(['jobs', 'list']);

    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('brain');
    expect(envelope.rendered).toContain('finishedSuccessfully');
  });

  it('searches feed titles after warm-up completes', async () => {
    mockWarmupComplete = true;
    mockFeeds = [{
      id: 5, title: 'brain segmentation', ownerUsername: 'me', public: false,
      creationDate: '', finishedJobs: 2, erroredJobs: 0, startedJobs: 0,
      scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0,
    }];

    const envelope: TestEnvelope = await proc_words(['feeds', 'brain']);

    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('/proc/jobs/feed_5');
  });

  it('proc feeds --fresh forces the whole roster walk, off the lane', async () => {
    mockFeeds = [];
    await proc_words(['feeds', '--fresh']);
    expect(procRosterSyncStart_mock).toHaveBeenCalledWith(true);
    await proc_words(['feeds']);
    expect(procRosterSyncStart_mock).toHaveBeenLastCalledWith(false);
  });

  it('proc feeds marks what is NEW, and --new lists only that', async () => {
    mockFeeds = [
      { id: 4389, title: '3d-anon', ownerUsername: 'sandip.samal', public: false, creationDate: '2026-08-18', finishedJobs: 1, erroredJobs: 0, startedJobs: 0, scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0 },
      { id: 4822, title: 'mine', ownerUsername: 'me', public: false, creationDate: '2026-10-03', finishedJobs: 1, erroredJobs: 0, startedJobs: 0, scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0 },
    ];
    mockCache.unseen_get.mockReturnValue([4389]);
    const all = (await proc_words(['feeds'])) as TestEnvelope & { model?: { data: { feeds: Array<Record<string, unknown>> } } };
    expect(all.rendered).toContain('NEW · from sandip.samal');
    expect(all.model?.data.feeds.find((f) => f['id'] === 4389)).toMatchObject({ new: true });
    expect(all.model?.data.feeds.find((f) => f['id'] === 4822)).not.toHaveProperty('new');
    const fresh = (await proc_words(['feeds', '--new'])) as TestEnvelope & { model?: { data: { feeds: unknown[] } } };
    expect(fresh.model?.data.feeds).toHaveLength(1);
  });

  it('proc seen takes marks off one feed, several, or all', async () => {
    const clear = mockCache.unseen_clear;
    clear.mockImplementation(((ids: number[] | 'all'): number => (ids === 'all' ? 3 : ids.length)) as never);
    expect((await proc_words(['seen', 'feed_4389', '12'])).rendered).toContain('2 NEW marks taken off.');
    expect(clear).toHaveBeenLastCalledWith([4389, 12]);
    expect((await proc_words(['seen', 'all'])).rendered).toContain('3 NEW marks taken off.');
    expect((await proc_words(['seen', 'brain'])).status).toBe('error');
  });

  it('proc jump goes to the one place a target names', async () => {
    procTargetLocate_mock.mockResolvedValueOnce([{ kind: 'feed', feedId: 4389, name: 'feed_4389', title: '3d-anon' }]);
    await proc_words(['jump', '4389']);
    expect(builtinCd_mock).toHaveBeenCalledWith(['/proc/jobs/feed_4389']);
  });

  it('proc jump --where answers without moving the session', async () => {
    procTargetLocate_mock.mockResolvedValueOnce([{ kind: 'feed', feedId: 4389, name: 'feed_4389', title: '3d-anon' }]);
    const envelope = (await proc_words(['jump', '--where', 'feed_4389'])) as TestEnvelope & { model?: { kind: string; data: { choices: unknown[] } } };
    expect(builtinCd_mock).not.toHaveBeenCalled();
    expect(envelope.rendered).toContain('/proc/jobs/feed_4389');
    expect(envelope.model?.kind).toBe('proc.jump');
    expect(envelope.model?.data.choices).toHaveLength(1);
  });

  it('proc jump on a number that is both a feed and a node names both and goes nowhere', async () => {
    procTargetLocate_mock.mockResolvedValueOnce([
      { kind: 'feed', feedId: 4389, name: 'feed_4389', title: '3d-anon' },
      { kind: 'node', feedId: 12, nodeId: 4389, name: 'pl-dircopy_4389', title: 'old run' },
    ]);
    const envelope = (await proc_words(['jump', '4389'])) as TestEnvelope & { model?: { data: { choices: unknown[] } } };
    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('4389 is both a feed and a node; say which:');
    expect(envelope.renderedErr).toContain('proc jump feed_4389');
    expect(envelope.renderedErr).toContain('proc jump pl-dircopy_4389');
    expect(envelope.model?.data.choices).toHaveLength(2);
    expect(builtinCd_mock).not.toHaveBeenCalled();
  });

  it('proc jump says why when nothing is visible', async () => {
    procTargetLocate_mock.mockResolvedValueOnce([]);
    const envelope: TestEnvelope = await proc_words(['jump', '999999']);
    expect(envelope.renderedErr).toContain('not shared with you, or shared to a group you are not in');
  });

  it('finds a feed by its id without asking CUBE', async () => {
    mockFeeds = [{
      id: 4389, title: 'brain', ownerUsername: 'sandip', public: false,
      creationDate: '', finishedJobs: 2, erroredJobs: 0, startedJobs: 0,
      scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0,
    }];

    const envelope: TestEnvelope = await proc_words(['feeds', '4389']);

    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('/proc/jobs/feed_4389');
    expect(procFeedProbe_mock).not.toHaveBeenCalled();
  });

  it('asks CUBE for a bare id the roster lacks and lists the feed it adopts', async () => {
    mockFeeds = [];
    procFeedProbe_mock.mockResolvedValueOnce({
      id: 4389, title: 'shared this morning', ownerUsername: 'sandip', public: false,
      creationDate: '2026-10-14T09:00:00Z', finishedJobs: 1, erroredJobs: 0, startedJobs: 0,
      scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0,
    });

    const envelope: TestEnvelope = await proc_words(['feeds', '4389']);

    expect(procFeedProbe_mock).toHaveBeenCalledWith(4389);
    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('feed_4389 was not in the roster; CUBE lists it for you (owner sandip)');
    expect(envelope.rendered).toContain('/proc/jobs/feed_4389');
    const model = (envelope as { model?: { data: { feeds: Array<Record<string, unknown>> } } }).model;
    expect(model?.data.feeds[0]).toMatchObject({ id: 4389, owner: 'sandip' });
  });

  it('says why when CUBE lists no such feed for this identity', async () => {
    mockFeeds = [];
    procFeedProbe_mock.mockResolvedValueOnce(null);

    const envelope: TestEnvelope = await proc_words(['feeds', '4389']);

    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('CUBE does not list feed_4389 for you: not shared with you, or shared to a group you are not in.');
  });

  it('a title that matches nothing is not asked of CUBE', async () => {
    mockFeeds = [];

    const envelope: TestEnvelope = await proc_words(['feeds', 'nothing-here']);

    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('No feed in the roster matches "nothing-here" (title, feed_N or id).');
    expect(procFeedProbe_mock).not.toHaveBeenCalled();
  });

  it('reports targeted feed details', async () => {
    mockFeeds = [{
      id: 5, title: 'brain', ownerUsername: 'me', public: false,
      creationDate: '', finishedJobs: 2, erroredJobs: 0, startedJobs: 0,
      scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0,
    }];

    const envelope: TestEnvelope = await proc_words(['stat', 'feed_5']);

    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('loaded (2 instances)');
  });

  it('refreshes a targeted feed: the re-walk is started, not waited for, and the answer says indexing', async () => {
    const envelope: TestEnvelope = await proc_words(['refresh', 'feed_5']);

    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('Feed 5: indexing');
    // A refresh is not a request to view: no model, so no pane claims it.
    expect((envelope as { model?: { kind: string } }).model).toBeUndefined();
    expect(procFeedRefreshStart_mock).toHaveBeenCalledWith(5);
    expect(procCacheRefresh_mock).not.toHaveBeenCalled();
    expect(procTopologyWarmup_mock).not.toHaveBeenCalled();
  });

  it('starts one replacement topology sweep after a full refresh', async () => {
    const envelope: TestEnvelope = await proc_words(['refresh']);

    expect(envelope.status).toBe('ok');
    expect(procCacheRefresh_mock).toHaveBeenCalledWith(undefined);
    expect(procTopologyWarmup_mock).toHaveBeenCalledTimes(1);
  });

  it('resumes a failed topology sweep without rebuilding earlier pages', async () => {
    mockWarmup = { loaded: 23200, total: 27600, active: false };
    mockTopologyStatus = { state: 'failed', failure: 'connection lost' };

    const envelope: TestEnvelope = await proc_words(['retry']);

    expect(envelope.status).toBe('ok');
    expect(envelope.rendered).toContain('23200/27600');
    expect(procTopologyRetry_mock).toHaveBeenCalledTimes(1);
    expect(procCacheRefresh_mock).not.toHaveBeenCalled();
  });

  it('refuses proc retry when no topology sweep has failed', async () => {
    const envelope: TestEnvelope = await proc_words(['retry']);

    expect(envelope.status).toBe('error');
    expect(envelope.renderedErr).toContain('no failed topology sweep');
    expect(procTopologyRetry_mock).not.toHaveBeenCalled();
  });

  it('inspects available job fields without requiring warm-up', async () => {
    mockWarmup = { loaded: 25, total: 100, active: true };

    const envelope: TestEnvelope = await proc_words(['jobs', 'inspect']);

    expect(envelope.status).toBe('ok');
    expect(procTopologyAwait_mock).not.toHaveBeenCalled();
  });
});

describe('proc layout', () => {
  it('says when no layout is kept, keeps one a surface puts, and answers it as a model', async () => {
    mockLayouts.clear();
    const none = await proc_words(['layout', 'galaxy']);
    expect(none.model).toEqual({ kind: 'proc.layout', data: { name: 'galaxy', positions: null, writtenAt: null, laying: null } });
    expect(none.rendered).toContain('none kept');
    const put = await proc_words(['layout', 'put', 'galaxy', JSON.stringify({ 'feed:1:0': [1, 2, 3], 'shape:x': [0, 0, 0] })]);
    expect(put.status).toBe('ok');
    expect(put.rendered).toContain('2 places kept');
    const kept = await proc_words(['layout', 'galaxy']);
    expect((kept.model?.data as { positions: Record<string, number[]> }).positions['feed:1:0']).toEqual([1, 2, 3]);
    expect(kept.rendered).toContain('2 places, kept 2026-09-26');
  });

  it('says how far the session has come laying a layout out, and starts it once the index is whole', async () => {
    mockLayouts.clear();
    mockFeeds = [];
    mockWarmup = { loaded: 1, total: 1, active: false };
    mockTopologyStatus = { state: 'complete' };
    mockUnderWay = { nodes: 26402, fraction: 0.42 };
    universeLayoutsWarm_mock.mockClear();
    const laying = await proc_words(['layout', 'galaxy']);
    expect((laying.model?.data as { laying: unknown }).laying).toEqual({ nodes: 26402, fraction: 0.42 });
    expect(laying.rendered).toContain('laying out 26,402 spheres · 42%');
    expect(universeLayoutsWarm_mock).toHaveBeenCalledTimes(1);
    mockUnderWay = null;
    mockWarmup = { loaded: 1, total: 10, active: true };
    universeLayoutsWarm_mock.mockClear();
    await proc_words(['layout', 'galaxy']);
    // The index still warming: nothing is laid out from half a universe.
    expect(universeLayoutsWarm_mock).not.toHaveBeenCalled();
  });

  it('refuses a name that is not a layout, and places that are not places', async () => {
    const badName = await proc_words(['layout', '../x']);
    expect(badName.status).toBe('error');
    expect(badName.renderedErr).toContain("not a layout: '../x'");
    const badPlaces = await proc_words(['layout', 'put', 'galaxy', '{"a":[1,2]}']);
    expect(badPlaces.status).toBe('error');
    expect(badPlaces.renderedErr).toContain('node ids to [x, y, z]');
    const notJson = await proc_words(['layout', 'put', 'galaxy', '{nope']);
    expect(notJson.status).toBe('error');
    const extraOp = await proc_words(['layout', 'galaxy', 'extra']);
    expect(extraOp.status).toBe('error');
    expect(extraOp.renderedErr).toContain("unexpected operand 'extra'");
    const missingPutArgs = await proc_words(['layout', 'put']);
    expect(missingPutArgs.status).toBe('error');
    const missingPlaces = await proc_words(['layout', 'put', 'galaxy']);
    expect(missingPlaces.status).toBe('error');
    process.exitCode = 0;
  });
});

describe('proc universe', () => {
  it('answers every feed the index holds, with its shape, and says the index is still warming', async () => {
    mockFeeds = [
      { id: 1, title: 'a', ownerUsername: 'chris', public: false, creationDate: '2026-01-01', finishedJobs: 2, erroredJobs: 0, startedJobs: 0, scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0 } as unknown as TestFeed,
      { id: 2, title: 'b', ownerUsername: 'chris', public: false, creationDate: '2026-01-02', finishedJobs: 0, erroredJobs: 1, startedJobs: 0, scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0 } as unknown as TestFeed,
    ];
    mockWarmup = { loaded: 10, total: 100, active: true };
    const envelope = await proc_words(['universe']);
    expect(envelope.status).toBe('ok');
    expect(envelope.model?.kind).toBe('proc.universe');
    const model = envelope.model?.data as { feeds: Array<{ id: number; chain: string[]; status: string; jobs: number }>; whole: boolean };
    expect(model.whole).toBe(false);
    expect(model.feeds.map((f) => f.id)).toEqual([1, 2]);
    expect(model.feeds[0]).toEqual({ id: 1, title: 'a', jobs: 2, status: 'finishedSuccessfully', chain: ['pl-dircopy', 'pl-dcm2niix'], groups: [{ plugin: 'pl-dircopy', count: 1, errored: 0, status: 'finishedSuccessfully', parent: null }, { plugin: 'pl-dcm2niix', count: 2, errored: 0, status: 'finishedSuccessfully', parent: 0 }], createdAt: '2026-01-01' });
    expect(model.feeds[1]?.status).toBe('finishedWithError');
    // When each feed was made travels with it: the order a replay reveals the space in.
    expect((model.feeds[1] as { createdAt?: string }).createdAt).toBe('2026-01-02');
    expect(envelope.rendered).toContain('2 feeds across 2 pipeline shapes');
    expect(envelope.rendered).toContain('still warming');
  });

  it('carries what each feed\'s data is, once the index has read it', async () => {
    mockFeeds = [
      { id: 1, title: 'a', ownerUsername: 'chris', public: false, creationDate: '2026-01-01', finishedJobs: 2, erroredJobs: 0, startedJobs: 0, scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0 } as unknown as TestFeed,
    ];
    mockDataFacts = { 1: { format: 'dicom', modality: 'MR', seriesDescription: 'SAG MPRAGE' } };
    const envelope = await proc_words(['universe']);
    const model = envelope.model?.data as { feeds: Array<{ id: number; data?: unknown }> };
    expect(model.feeds[0]?.data).toEqual({ format: 'dicom', modality: 'MR', seriesDescription: 'SAG MPRAGE' });
    mockDataFacts = {};
    const unread = (await proc_words(['universe'])).model?.data as { feeds: Array<{ data?: unknown }> };
    expect(unread.feeds[0]?.data).toBeUndefined();
  });

  it('says the index is whole once the sweep completed', async () => {
    mockFeeds = [{ id: 1, title: 'a', ownerUsername: 'chris', public: false, creationDate: '2026-01-01', finishedJobs: 1, erroredJobs: 0, startedJobs: 0, scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0 } as unknown as TestFeed];
    mockWarmup = { loaded: 100, total: 100, active: false };
    mockTopologyStatus = { state: 'complete' };
    const envelope = await proc_words(['universe']);
    expect((envelope.model?.data as { whole: boolean }).whole).toBe(true);
    expect(envelope.rendered).not.toContain('warming');
  });
});
