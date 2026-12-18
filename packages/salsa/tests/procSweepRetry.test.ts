/**
 * The /proc topology index is built feed by feed, a few at a time, and
 * retries a failed feed by itself: the other feeds go on, the failed one is
 * tried again after a pause that each landed feed resets, `proc retry` cuts
 * the pause short, and `proc refresh` replaces the run.
 * Seam: cumin chrisConnection.client_get (stub). Real procCache.
 */
const mockClientGet = jest.fn();
jest.mock('@fnndsc/cumin', () => ({
  ...jest.requireActual('@fnndsc/cumin'),
  chrisConnection: { client_get: mockClientGet, user_get: async (): Promise<string | null> => null },
}));
jest.mock('../src/jobs/index', () => ({}));
// A finished index starts the data-facts tail; none of these cases is about it.
jest.mock('../src/dag/feedData', () => ({
  ...jest.requireActual('../src/dag/feedData'),
  procDataFacts_feed: jest.fn(async (): Promise<boolean> => false),
  procDataFacts_sweep: jest.fn(async (): Promise<number> => 0),
}));

import { INSTANCE_PAGE_TIMEOUT_MS, procCache_get, type ProcFeed } from '@fnndsc/cumin';
import { book_get, SWEEP_FEEDS_IN_FLIGHT, type ProcTopologyRetry } from '../src/vfs/providers/proc/book';
import {
  procCache_refresh,
  procTopology_retry,
  procTopology_status,
  procTopology_warmup,
  procTopologyPage_lastMs,
  procTopologyRetry_listen,
  procTopologyRetryPolicy_set,
  procVisitState_reset,
} from '../src/vfs/providers/proc/sweep';

const cache = procCache_get();

/**
 * A roster feed.
 *
 * @param id - The feed.
 * @param over - Fields to change.
 * @returns The feed.
 */
function feed(id: number, over: Partial<ProcFeed> = {}): ProcFeed {
  return {
    id, title: `feed ${id}`, creationDate: '2026-01-01T00:00:00Z', finishedJobs: 1, erroredJobs: 0, startedJobs: 0,
    scheduledJobs: 0, cancelledJobs: 0, createdJobs: 0, ownerUsername: 'chris', public: false, ...over,
  };
}

/**
 * A client whose feed listings fail as many times as `failures` says for each feed, then land one job each.
 *
 * @param failures - How many times each feed's listing fails before it lands.
 * @returns The client, its page mock, and the most feeds ever walked at once.
 */
function flakyClient(failures: Record<number, number>): { getPluginInstances: jest.Mock; peak: () => number } {
  const left: Map<number, number> = new Map(Object.entries(failures).map(([k, v]): [number, number] => [Number(k), v]));
  let inFlight: number = 0;
  let peak: number = 0;
  return {
    peak: (): number => peak,
    getPluginInstances: jest.fn(async (params: { feed_id?: number }): Promise<unknown> => {
      if (params.feed_id === undefined) throw new Error('the unfiltered list was asked for');
      const feedID: number = params.feed_id;
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 2));
      inFlight--;
      const remaining: number = left.get(feedID) ?? 0;
      if (remaining > 0) {
        left.set(feedID, remaining - 1);
        throw new Error(`no server response for feed ${feedID}`);
      }
      return { data: [{ id: feedID * 10, feed_id: feedID, previous_id: null, plugin_name: 'pl-x', status: 'finishedSuccessfully' }], totalCount: 1 };
    }),
  };
}

/** Every retry the index schedules, with the status at that moment. */
let heard: { retry: ProcTopologyRetry; state: string; at: number }[] = [];
let listen_stop: () => void = (): void => undefined;

beforeEach(() => {
  cache.cache_clear();
  procVisitState_reset();
  jest.clearAllMocks();
  cache.built_set();
  heard = [];
  listen_stop = procTopologyRetry_listen((retry: ProcTopologyRetry): void => {
    heard.push({ retry, state: procTopology_status().state, at: Date.now() });
  });
});

afterEach(() => {
  listen_stop();
  procTopologyRetryPolicy_set(null);
});

describe('a cold start', () => {
  it('indexes the roster feed by feed, a few at a time, visited and running feeds first', async () => {
    for (let id = 1; id <= 10; id++) cache.feed_add(feed(id, { creationDate: `2026-01-${String(id).padStart(2, '0')}T00:00:00Z` }));
    cache.feed_add(feed(11, { startedJobs: 2, creationDate: '2025-01-01T00:00:00Z' }));
    book_get().feedVisits.set(2, { checkedAt: 0, cursor: null });
    const client = flakyClient({});
    mockClientGet.mockResolvedValue(client);

    await procTopology_warmup();

    const asked: number[] = client.getPluginInstances.mock.calls.map(([params]) => params.feed_id);
    expect(asked.slice(0, 3)).toEqual([2, 11, 10]);
    expect([...asked].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(client.peak()).toBeLessThanOrEqual(SWEEP_FEEDS_IN_FLIGHT);
    expect(client.getPluginInstances.mock.calls[0]?.[1]).toBe(INSTANCE_PAGE_TIMEOUT_MS);
    expect(procTopology_status()).toEqual({ state: 'complete', failure: undefined });
    expect(cache.warmupProgress_get()).toEqual({ loaded: 11, total: 11, active: false });
    expect(procTopologyPage_lastMs()).toEqual(expect.any(Number));
  });

  it('skips feeds the cache already holds (a restored checkpoint)', async () => {
    cache.feed_add(feed(1));
    cache.feed_add(feed(2));
    cache.topologyLoaded_mark(1);
    const client = flakyClient({});
    mockClientGet.mockResolvedValue(client);
    await procTopology_warmup();
    expect(client.getPluginInstances.mock.calls.map(([params]) => params.feed_id)).toEqual([2]);
    expect(cache.warmupComplete).toBe(true);
  });

  it('is not complete until every roster feed is indexed, feeds the roster gains meanwhile included', async () => {
    cache.feed_add(feed(1));
    const client = flakyClient({});
    const fetchFirst = client.getPluginInstances.getMockImplementation()!;
    client.getPluginInstances.mockImplementation(async (params: { feed_id: number }): Promise<unknown> => {
      // The roster gains feed 2 while feed 1 is being walked.
      if (params.feed_id === 1) cache.feed_add(feed(2));
      expect(cache.warmupComplete).toBe(false);
      return fetchFirst(params);
    });
    mockClientGet.mockResolvedValue(client);
    await procTopology_warmup();
    expect(cache.topologyLoaded_has(2)).toBe(true);
    expect(cache.warmupComplete).toBe(true);
  });
});

describe('a feed whose walk fails', () => {
  it('does not stop the others: it is tried again after them, and the index completes without failing', async () => {
    procTopologyRetryPolicy_set({ firstMs: 20, capMs: 1_000 });
    for (let id = 1; id <= 5; id++) cache.feed_add(feed(id));
    const client = flakyClient({ 5: 2 });
    mockClientGet.mockResolvedValue(client);

    await procTopology_warmup();

    const asked: number[] = client.getPluginInstances.mock.calls.map(([params]) => params.feed_id);
    expect(asked.filter((id: number): boolean => id === 5)).toHaveLength(3);
    expect(asked.lastIndexOf(4)).toBeLessThan(asked.lastIndexOf(5));
    expect(procTopology_status()).toEqual({ state: 'complete', failure: undefined });
    expect(cache.lifecycle_get().state).not.toBe('failed');
    for (let id = 1; id <= 5; id++) expect(cache.topologyLoaded_has(id)).toBe(true);
    // Said while it waits: the try, the last failure, and when the next try begins.
    expect(heard.map((h) => h.state)).toEqual(['retrying', 'retrying']);
    expect(heard[0]?.retry.error).toBe('no server response for feed 5');
    expect(heard[0]?.retry.attempt).toBe(1);
  });

  it('pauses longer for each failure in a row, and starts again from the first step once a feed lands', async () => {
    procTopologyRetryPolicy_set({ firstMs: 20, capMs: 1_000 });
    cache.feed_add(feed(2, { creationDate: '2026-02-01T00:00:00Z' }));
    cache.feed_add(feed(1, { creationDate: '2026-01-01T00:00:00Z' }));
    const client = flakyClient({ 2: 2, 1: 1 });
    mockClientGet.mockResolvedValue(client);
    // One walker, so the order of failures is the order of feeds.
    await procTopology_warmup();
    const attempts: number[] = heard.map((h) => h.retry.attempt);
    const waits: number[] = heard.map((h) => h.retry.nextAt - h.at);
    expect(attempts[0]).toBe(1);
    expect(Math.max(...attempts)).toBeGreaterThan(1);
    expect(waits[attempts.indexOf(2)]).toBeGreaterThan(20);
    expect(procTopology_status().state).toBe('complete');
    // A landed feed resets the backoff: the run's retry is cleared.
    expect(book_get().procTopologyRun?.retry ?? null).toBeNull();
  });

  it('caps the backoff', async () => {
    procTopologyRetryPolicy_set({ firstMs: 10, capMs: 15 });
    cache.feed_add(feed(1));
    mockClientGet.mockResolvedValue(flakyClient({ 1: 3 }));
    await procTopology_warmup();
    const waits: number[] = heard.map((h) => h.retry.nextAt - h.at);
    expect(Math.max(...waits)).toBeLessThanOrEqual(15);
  });

  it('is tried again at once on proc retry', async () => {
    procTopologyRetryPolicy_set({ firstMs: 600_000 });
    cache.feed_add(feed(1));
    mockClientGet.mockResolvedValue(flakyClient({ 1: 1 }));
    const sweep: Promise<void> = procTopology_warmup();
    await waitFor((): boolean => heard.length === 1);
    expect(procTopology_status()).toMatchObject({ state: 'retrying', retry: { attempt: 1, error: 'no server response for feed 1' } });
    expect(procTopology_retry()).toBe(sweep);
    await sweep;
    expect(procTopology_status().state).toBe('complete');
  });

  it('stops retrying when proc refresh replaces the run', async () => {
    procTopologyRetryPolicy_set({ firstMs: 600_000 });
    cache.feed_add(feed(1));
    const client = flakyClient({ 1: 1 });
    mockClientGet.mockResolvedValue({ ...client, getFeeds: jest.fn().mockResolvedValue({ data: [], totalCount: 0 }) });
    const sweep: Promise<void> = procTopology_warmup();
    void sweep.catch((): void => undefined);
    await waitFor((): boolean => heard.length === 1);
    await procCache_refresh();
    await expect(sweep).rejects.toThrow('no server response for feed 1');
    expect(procTopology_status()).toEqual({ state: 'idle', failure: undefined });
    expect(client.getPluginInstances).toHaveBeenCalledTimes(1);
  });

  it('ends in failure, with the reason, once a bounded policy is spent', async () => {
    procTopologyRetryPolicy_set({ firstMs: 5, attempts: 2 });
    cache.feed_add(feed(1));
    mockClientGet.mockResolvedValue(flakyClient({ 1: 10 }));
    await expect(procTopology_warmup()).rejects.toThrow('no server response for feed 1');
    expect(procTopology_status()).toEqual({ state: 'failed', failure: 'no server response for feed 1' });
    expect(heard.map((h) => h.retry.attempt)).toEqual([1, 2]);
  });
});

/**
 * Waits until a condition holds, a few milliseconds at a time.
 *
 * @param condition - What must hold.
 */
async function waitFor(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  if (!condition()) throw new Error('condition never held');
}
