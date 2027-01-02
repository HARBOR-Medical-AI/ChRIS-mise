/**
 * @file PathMapper tests
 *
 * Comprehensive tests for the PathMapper singleton class, verifying:
 * - Basic logical-to-physical path resolution
 * - Hierarchical prefix caching and reuse
 * - Cache invalidation strategies
 * - TTL-based cache expiration
 * - Error handling and edge cases
 * - Performance statistics tracking
 *
 * @module
 */

import { PathMapper, pathMapper_get, logicalPath_resolve, linkCache_clear } from '../src/files/pathMapper';
import { files_listAll } from '../src/files/index';
import { Ok, Err, errorStack, identityElevated_run, identityEpoch_raise, identityScope_run } from '@fnndsc/cumin';

// Mock the store's link listing
jest.mock('../src/files/index');

describe('PathMapper', () => {
  let mapper: PathMapper;
  const mockFilesListAll = files_listAll as jest.MockedFunction<typeof files_listAll>;

  beforeEach(() => {
    // Reset singleton instance before each test
    PathMapper.instance_reset();
    mapper = PathMapper.instance_get();
    jest.clearAllMocks();
  });

  afterEach(() => {
    mapper.cache_clear();
  });

  describe('Singleton Pattern', () => {
    it('should return the same instance on multiple calls', () => {
      const instance1: PathMapper = PathMapper.instance_get();
      const instance2: PathMapper = PathMapper.instance_get();
      expect(instance1).toBe(instance2);
    });

    it('should return the same instance via pathMapper_get()', () => {
      const instance1: PathMapper = pathMapper_get();
      const instance2: PathMapper = pathMapper_get();
      expect(instance1).toBe(instance2);
    });

    it('should reset instance for testing', () => {
      const instance1: PathMapper = PathMapper.instance_get();
      PathMapper.instance_reset();
      const instance2: PathMapper = PathMapper.instance_get();
      expect(instance1).not.toBe(instance2);
    });
  });

  describe('Basic Path Resolution', () => {
    it('should resolve root path', async () => {
      const result = await mapper.logicalPath_resolve('/');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/');
      }
    });

    it('asks nothing about a path among the imaging series, where no link stands', async () => {
      const result = await mapper.logicalPath_resolve('/SERVICES/PACS/SITE/patient/study//series/');
      expect(result.ok && result.value).toBe('/SERVICES/PACS/SITE/patient/study/series');
      expect(mockFilesListAll).not.toHaveBeenCalled();
    });

    it('should resolve simple path with no links', async () => {
      // Mock: no links found
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      const result = await mapper.logicalPath_resolve('/home/user/files');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/home/user/files');
      }
    });

    it('should normalize paths without leading slash', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      const result = await mapper.logicalPath_resolve('home/user/files');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/home/user/files');
      }
    });

    it('should reject invalid paths', async () => {
      const result1 = await mapper.logicalPath_resolve('');
      expect(result1.ok).toBe(false);

      const result2 = await mapper.logicalPath_resolve(null as any);
      expect(result2.ok).toBe(false);

      const result3 = await mapper.logicalPath_resolve(undefined as any);
      expect(result3.ok).toBe(false);
    });
  });

  describe('Link Resolution', () => {
    it('should resolve a single link in path', async () => {
      // Resolving: /home/user/public/data
      // Call sequence:
      // 1. Check /home (parent: /) → no links
      // 2. Check /home/user (parent: /home) → no links
      // 3. Check /home/user/public (parent: /home/user) → HAS LINK to /SHARED
      // 4. Check /SHARED/data (parent: /SHARED) → no links

      // Mock: Fetch links from / (checking /home)
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });

      // Mock: Fetch links from /home (checking /home/user)
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });

      // Mock: Fetch links from /home/user (checking /home/user/public) - HAS LINK
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [
          {
            fname: '/home/user/public.chrislink',
            path: '/SHARED'
          }
        ],
        selectedFields: []
      });

      // Mock: Fetch links from /SHARED (checking /SHARED/data)
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });

      const result = await mapper.logicalPath_resolve('/home/user/public/data');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/SHARED/data');
      }
    });

    it('should resolve multiple links in path', async () => {
      // Resolving: /home/user/public/data
      // Call sequence:
      // 1. Check /home (parent: /) → HAS LINK user -> /users/alice
      // 2. Check /users/alice/public (parent: /users/alice) → HAS LINK to /SHARED
      // 3. Check /SHARED/data (parent: /SHARED) → no links

      // By the folder asked: the folders are asked together, in no order that matters.
      const links: Record<string, { fname: string; path: string }> = {
        '/': { fname: '/home.chrislink', path: '/HOME' },
        '/HOME': { fname: '/HOME/user.chrislink', path: '/users/alice' },
        '/users/alice': { fname: '/users/alice/public.chrislink', path: '/SHARED' },
      };
      mockFilesListAll.mockImplementation(async (_options: unknown, _asset: unknown, folder?: string) => {
        const link = links[folder ?? ''];
        return { tableData: link === undefined ? [] : [link], selectedFields: [] };
      });

      const result = await mapper.logicalPath_resolve('/home/user/public/data');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/SHARED/data');
      }
    });

    it('should handle links without .chrislink extension as non-links', async () => {
      // Mock: malformed link entry without .chrislink extension
      mockFilesListAll.mockResolvedValue({
        tableData: [
          {
            fname: '/home/user/public', // Missing .chrislink
            path: '/SHARED'
          }
        ],
        selectedFields: []
      });

      const result = await mapper.logicalPath_resolve('/home/user/public');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/home/user/public');
      }
    });
  });

  describe('Caching Behavior', () => {
    it('should cache resolved paths', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      // First call
      const result1 = await mapper.logicalPath_resolve('/home/user/files');
      expect(result1.ok).toBe(true);

      // Second call - should hit cache
      const result2 = await mapper.logicalPath_resolve('/home/user/files');
      expect(result2.ok).toBe(true);

      // Should have called API during first resolution only
      // (3 calls: /home, /home/user, /home/user/files)
      expect(mockFilesListAll).toHaveBeenCalledTimes(3);
    });

    it('should cache intermediate path segments', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      await mapper.logicalPath_resolve('/home/user/files/data.txt');

      // Second call with common prefix should reuse cached segments
      await mapper.logicalPath_resolve('/home/user/other/data.txt');

      // First call: /home, /home/user, /home/user/files, /home/user/files/data.txt (4 calls)
      // Second call: /home/user/other, /home/user/other/data.txt (2 new calls)
      // But /home and /home/user are cached, so only 2 additional calls
      expect(mockFilesListAll).toHaveBeenCalledTimes(6);
    });

    it('should track cache hits and misses', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      // First call - cache miss
      await mapper.logicalPath_resolve('/home/user/files');
      let stats = mapper.stats_get();
      expect(stats.misses).toBe(1);
      expect(stats.hits).toBe(0);

      // Second call - exact cache hit
      await mapper.logicalPath_resolve('/home/user/files');
      stats = mapper.stats_get();
      expect(stats.hits).toBe(1);
      expect(stats.misses).toBe(1);
      expect(stats.hitRate).toBe(0.5);
    });
  });

  describe('Prefix Reuse (Key Optimization)', () => {
    it('should reuse cached prefix for new paths', async () => {
      // Setup: /home/user/public -> /SHARED link
      // Call sequence for /home/user/public/feed_4:
      // 1. Check /home (parent: /) → no links
      // 2. Check /home/user (parent: /home) → no links
      // 3. Check /home/user/public (parent: /home/user) → HAS LINK to /SHARED
      // 4. Check /SHARED/feed_4 (parent: /SHARED) → no links

      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [
          {
            fname: '/home/user/public.chrislink',
            path: '/SHARED'
          }
        ],
        selectedFields: []
      });
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });

      // First resolution: /home/user/public/feed_4
      const result1 = await mapper.logicalPath_resolve('/home/user/public/feed_4');
      expect(result1.ok).toBe(true);
      if (result1.ok) {
        expect(result1.value).toBe('/SHARED/feed_4');
      }

      const initialCallCount: number = mockFilesListAll.mock.calls.length;

      // Reset mock to verify no new API calls for cached prefix
      mockFilesListAll.mockClear();

      // Mock only the new suffix resolution
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });

      // Second resolution: /home/user/public/feed_5
      // Should reuse cached '/home/user/public' -> '/SHARED'
      const result2 = await mapper.logicalPath_resolve('/home/user/public/feed_5');
      expect(result2.ok).toBe(true);
      if (result2.ok) {
        expect(result2.value).toBe('/SHARED/feed_5');
      }

      // Should only check /SHARED/feed_5 (1 call), not re-walk /home/user/public
      expect(mockFilesListAll).toHaveBeenCalledTimes(1);
    });

    it('should demonstrate performance improvement with multiple similar paths', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      const basePath: string = '/home/user/feeds/feed_123/files';

      // Resolve 10 files in same directory
      for (let i: number = 0; i < 10; i++) {
        const result = await mapper.logicalPath_resolve(`${basePath}/file_${i}.dcm`);
        expect(result.ok).toBe(true);
      }

      // First file: 6 API calls (/home, /home/user, .../files, .../files/file_0.dcm)
      // Remaining 9 files: 1 call each (only the specific file)
      // Total: 6 + 9 = 15 calls
      // Without caching: 10 * 6 = 60 calls
      expect(mockFilesListAll.mock.calls.length).toBeLessThan(20);
    });
  });

  describe('Cache Invalidation', () => {
    it('should invalidate exact path', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      await mapper.logicalPath_resolve('/home/user/files');
      mapper.cache_invalidate('/home/user/files');

      mockFilesListAll.mockClear();
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      // Should re-resolve (not hit cache)
      await mapper.logicalPath_resolve('/home/user/files');
      expect(mockFilesListAll).toHaveBeenCalled();
    });

    it('should invalidate all paths with given prefix', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      // Cache multiple paths under /home/user/public
      await mapper.logicalPath_resolve('/home/user/public/feed_4');
      await mapper.logicalPath_resolve('/home/user/public/feed_5');
      await mapper.logicalPath_resolve('/home/user/private/feed_6');

      // Invalidate all /home/user/public paths
      mapper.cache_invalidate('/home/user/public');

      const stats = mapper.stats_get();
      // Should still have /home/user/private cached
      expect(stats.size).toBeGreaterThan(0);
    });

    it('should clear all cache', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      await mapper.logicalPath_resolve('/home/user/files');
      await mapper.logicalPath_resolve('/home/other/files');

      mapper.cache_clear();

      const stats = mapper.stats_get();
      expect(stats.size).toBe(0);
      expect(stats.hits).toBe(0);
      expect(stats.misses).toBe(0);
    });
  });

  describe('TTL Expiration', () => {
    it('should expire cached entries after TTL', async () => {
      // Use a short TTL for testing
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      await mapper.logicalPath_resolve('/home/user/files');

      // Manually expire by advancing time (mock Date.now)
      const realDateNow = Date.now.bind(global.Date);
      global.Date.now = jest.fn(() => realDateNow() + 31000); // 31 seconds later

      mockFilesListAll.mockClear();
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      // Should re-resolve (cache expired)
      await mapper.logicalPath_resolve('/home/user/files');
      expect(mockFilesListAll).toHaveBeenCalled();

      // Restore Date.now
      global.Date.now = realDateNow;
    });

    it('should not expire cached entries before TTL', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      await mapper.logicalPath_resolve('/home/user/files');

      // Advance time by only 10 seconds (well within 30s TTL)
      const realDateNow = Date.now.bind(global.Date);
      global.Date.now = jest.fn(() => realDateNow() + 10000);

      mockFilesListAll.mockClear();

      // Should hit cache
      const result = await mapper.logicalPath_resolve('/home/user/files');
      expect(result.ok).toBe(true);
      expect(mockFilesListAll).not.toHaveBeenCalled();

      // Restore Date.now
      global.Date.now = realDateNow;
    });
  });

  describe('Error Handling', () => {
    it('should handle API errors gracefully', async () => {
      // All API calls fail
      mockFilesListAll.mockRejectedValue(new Error('API unavailable'));

      const result = await mapper.logicalPath_resolve('/home/user/files');

      // Current implementation treats errors as warnings and continues
      // So the path is returned as-is (no links detected)
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/home/user/files');
      }
    });

    it('should continue resolution on link check failure', async () => {
      // First call succeeds
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });

      // Second call fails
      mockFilesListAll.mockRejectedValueOnce(new Error('Network error'));

      // Third call succeeds
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });

      // Should continue despite intermediate failure
      const result = await mapper.logicalPath_resolve('/home/user/files');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/home/user/files');
      }
    });

    it('leaves no error behind when a link probe cannot read a parent', async () => {
      // A shared feed's owner's home: the probe for links there is refused,
      // and the refusal must not mark the command the walk serves an error.
      mockFilesListAll.mockImplementation(async (_opts, _asset, parent) => {
        if (parent === '/home/owner') {
          errorStack.stack_push('error', 'could not initialize context folder:/home/owner for Links');
          return null;
        }
        return { tableData: [], selectedFields: [] };
      });
      const before: number = errorStack.checkpoint_mark();

      const result = await mapper.logicalPath_resolve('/home/owner/feeds/feed_1');

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/home/owner/feeds/feed_1');
      }
      expect(errorStack.checkpoint_drain(before)).toEqual([]);
      expect(mapper.blindParents_take()).toEqual(['/home/owner']);
      expect(mapper.blindParents_take()).toEqual([]);
    });

    it('names an unreadable parent again when a cached walk passes it', async () => {
      mockFilesListAll.mockImplementation(async (_opts, _asset, parent) => {
        if (parent === '/home/owner') throw new Error('403');
        return { tableData: [], selectedFields: [] };
      });
      await mapper.logicalPath_resolve('/home/owner/feeds');
      mapper.blindParents_take();

      await mapper.logicalPath_resolve('/home/owner/feeds');

      expect(mapper.blindParents_take()).toEqual(['/home/owner']);
    });

    it('names no parent when every probe could read', async () => {
      mockFilesListAll.mockResolvedValue({ tableData: [], selectedFields: [] });

      await mapper.logicalPath_resolve('/home/user/files');

      expect(mapper.blindParents_take()).toEqual([]);
    });

    it('should handle malformed link data', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [
          { fname: null, path: null }, // Null values
          { fname: '', path: '' }, // Empty strings
          { fname: 'nopath.chrislink' }, // Missing path field
          { fname: '/valid.chrislink', path: '/target' } // Valid entry
        ],
        selectedFields: []
      });

      // Should handle gracefully and treat invalid entries as non-links
      const result = await mapper.logicalPath_resolve('/home/valid');
      expect(result.ok).toBe(true);
    });
  });

  describe('Statistics', () => {
    it('should track cache size', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      await mapper.logicalPath_resolve('/home/user/files');

      const stats = mapper.stats_get();
      expect(stats.size).toBeGreaterThan(0);
    });

    it('should calculate hit rate correctly', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      // 1 miss
      await mapper.logicalPath_resolve('/home/user/files');

      // 1 hit
      await mapper.logicalPath_resolve('/home/user/files');

      const stats = mapper.stats_get();
      expect(stats.hits).toBe(1);
      expect(stats.misses).toBe(1);
      expect(stats.hitRate).toBe(0.5);
    });

    it('should handle zero lookups without division by zero', async () => {
      const stats = mapper.stats_get();
      expect(stats.hitRate).toBe(0);
      expect(stats.hits).toBe(0);
      expect(stats.misses).toBe(0);
    });
  });

  describe('Edge Cases', () => {
    it('should handle paths with double slashes', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      const result = await mapper.logicalPath_resolve('//home//user//files');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/home/user/files');
      }
    });

    it('should handle paths with trailing slashes', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      const result = await mapper.logicalPath_resolve('/home/user/files/');
      expect(result.ok).toBe(true);
      if (result.ok) {
        // Trailing slash should be normalized away
        expect(result.value).toBe('/home/user/files');
      }
    });

    it('should handle deeply nested paths', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      const deepPath: string = '/a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p';
      const result = await mapper.logicalPath_resolve(deepPath);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe(deepPath);
      }
    });

    it('should handle circular link detection (avoid infinite loops)', async () => {
      // Resolving: /home/user/a/c
      // Call sequence:
      // 1. Check /home (parent: /) → no links
      // 2. Check /home/user (parent: /home) → no links
      // 3. Check /home/user/a (parent: /home/user) → no links (we don't have circular links in parent dir)
      // 4. Check /home/user/a/c (parent: /home/user/a) → no links

      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });
      mockFilesListAll.mockResolvedValueOnce({
        tableData: [],
        selectedFields: []
      });

      // Current implementation doesn't encounter circular links in this scenario
      // because we check each path component in sequence, not recursively
      const result = await mapper.logicalPath_resolve('/home/user/a/c');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/home/user/a/c');
      }
    });
  });

  describe('Integration with logicalPath_resolve wrapper', () => {
    it('should be callable via wrapper function', async () => {
      mockFilesListAll.mockResolvedValue({
        tableData: [],
        selectedFields: []
      });

      const result = await logicalPath_resolve('/home/user/files');
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBe('/home/user/files');
      }
    });

    it('clears every mapping through linkCache_clear', async () => {
      mockFilesListAll.mockResolvedValue({ tableData: [], selectedFields: [] });
      await logicalPath_resolve('/home/user/files');
      expect(pathMapper_get().stats_get().size).toBeGreaterThan(0);
      linkCache_clear();
      expect(pathMapper_get().stats_get().size).toBe(0);
    });
  });

  describe('identity', () => {
    /** Where `/home/user/public` leads for whoever CUBE is answering now. */
    let publicTarget: string = '/SHARED';

    /** CUBE's links answer: `/home/user` holds one link, every other folder none. */
    function links_answer(...given: unknown[]): Promise<Awaited<ReturnType<typeof files_listAll>>> {
      const parent: unknown = given[2];
      const tableData: Array<Record<string, string>> = parent === '/home/user'
        ? [{ fname: '/home/user/public.chrislink', path: publicTarget }]
        : [];
      return Promise.resolve({ tableData, selectedFields: [] });
    }

    beforeEach(() => {
      publicTarget = '/SHARED';
      mockFilesListAll.mockImplementation(links_answer);
    });

    it('asks CUBE again after the identity changes, and follows the new answer', async () => {
      const first = await mapper.logicalPath_resolve('/home/user/public/data');
      expect(first).toEqual(Ok('/SHARED/data'));
      publicTarget = '/PUBLIC';
      identityEpoch_raise('b@http://cube.test/api/v1/');
      expect(mapper.stats_get().size).toBe(0);
      const asked: number = mockFilesListAll.mock.calls.length;
      const second = await mapper.logicalPath_resolve('/home/user/public/data');
      expect(second).toEqual(Ok('/PUBLIC/data'));
      expect(mockFilesListAll.mock.calls.length).toBeGreaterThan(asked);
    });

    it('neither reads nor leaves a mapping for work done as another user', async () => {
      await mapper.logicalPath_resolve('/home/user/public/data');
      const kept: number = mapper.stats_get().size;
      publicTarget = '/PUBLIC';
      const asked: number = mockFilesListAll.mock.calls.length;
      const elevated = await identityElevated_run({}, () => mapper.logicalPath_resolve('/home/user/public/data'));
      expect(elevated).toEqual(Ok('/PUBLIC/data'));
      expect(mockFilesListAll.mock.calls.length).toBeGreaterThan(asked);
      expect(mapper.stats_get().size).toBe(kept);
      const own = await mapper.logicalPath_resolve('/home/user/public/data');
      expect(own).toEqual(Ok('/SHARED/data'));
    });

    it('keeps nothing of a walk begun before the identity changed', async () => {
      let release: () => void = (): void => undefined;
      const held: Promise<void> = new Promise<void>((resolve: () => void): void => { release = resolve; });
      mockFilesListAll.mockImplementationOnce(async (...given: unknown[]) => {
        await held;
        return links_answer(...given);
      });
      const walk = identityScope_run(() => mapper.logicalPath_resolve('/home/user/public/data'));
      identityEpoch_raise('b@http://cube.test/api/v1/');
      release();
      expect(await walk).toEqual(Ok('/SHARED/data'));
      expect(mapper.stats_get().size).toBe(0);
      publicTarget = '/PUBLIC';
      const asked: number = mockFilesListAll.mock.calls.length;
      expect(await mapper.logicalPath_resolve('/home/user/public/data')).toEqual(Ok('/PUBLIC/data'));
      expect(mockFilesListAll.mock.calls.length).toBeGreaterThan(asked);
    });

    it('tells the new identity of no parent a probe held across the change could not read', async () => {
      let release: () => void = (): void => undefined;
      const held: Promise<void> = new Promise<void>((resolve: () => void): void => { release = resolve; });
      mockFilesListAll.mockImplementation(async (...given: unknown[]) => {
        if (given[2] === '/home/owner') {
          await held;
          throw new Error('403');
        }
        return links_answer(...given);
      });
      const walk = logicalPath_resolve('/home/owner/feeds');
      identityEpoch_raise('b@http://cube.test/api/v1/');
      release();
      await walk;
      expect(pathMapper_get().blindParents_take()).toEqual([]);
    });

    it('leaves the session no unreadable parent from work done as another user, and tells that work none', async () => {
      mockFilesListAll.mockImplementation(async (...given: unknown[]) => {
        if (given[2] === '/home/owner') throw new Error('403');
        return links_answer(...given);
      });
      const told: string[] = await identityElevated_run({}, async () => {
        await mapper.logicalPath_resolve('/home/owner/feeds');
        return mapper.blindParents_take();
      });
      expect(told).toEqual([]);
      expect(mapper.blindParents_take()).toEqual([]);
      await mapper.logicalPath_resolve('/home/owner/feeds');
      expect(identityElevated_run({}, () => mapper.blindParents_take())).toEqual([]);
      expect(mapper.blindParents_take()).toEqual(['/home/owner']);
    });

    it('keeps nothing of a call made outside any scope when the identity changes during it', async () => {
      let release: () => void = (): void => undefined;
      const held: Promise<void> = new Promise<void>((resolve: () => void): void => { release = resolve; });
      mockFilesListAll.mockImplementationOnce(async (...given: unknown[]) => {
        await held;
        return links_answer(...given);
      });
      const walk = logicalPath_resolve('/home/user/public/data');
      identityEpoch_raise('b@http://cube.test/api/v1/');
      release();
      await walk;
      expect(pathMapper_get().stats_get().size).toBe(0);
    });
  });
});
