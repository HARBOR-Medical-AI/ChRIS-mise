/**
 * @file Singleton path mapper for logical-to-physical ChRIS path resolution.
 *
 * Maintains a cached mapping of logical paths to physical locations,
 * enabling incremental resolution by reusing cached path prefixes.
 *
 * Example:
 *   - First call: '/home/user/public/feed_4' → Full resolution, cache prefix
 *   - Second call: '/home/user/public/feed_5' → Reuse '/home/user/public', resolve only 'feed_5'
 *
 * This eliminates redundant tree walking and API calls for paths with common prefixes.
 *
 * What a link leads to is what one identity is shown: the mappings are the
 * session's identity's, emptied when it changes, and neither read nor kept
 * by work done as another user (`sudo`) or begun under an identity since
 * replaced.
 *
 * It is CUBE's own mechanics (a `.chrislink` is a file CUBE lists among a
 * folder's links), so it lives with the file reads. The kernel asks it
 * through one door: the ChRIS backend's link walk, which brasa's
 * `storePath_resolve` calls for every file command.
 *
 * @module
 */

import { Result, Ok, Err, errorStack, identityCache_usable, identityChange_listen, identityEpoch_get, type StackMessage } from '@fnndsc/cumin';
import { files_listAll } from './index.js';
import * as path from 'path';
import { listCache_get } from '@fnndsc/cumin';

/**
 * Where CUBE files imaging series. It makes every folder in it itself when a
 * series is registered, and no link stands there: a path in it is where it
 * says, and is not asked about.
 */
const PACS_ROOT: string = '/SERVICES/PACS/';

/**
 * Cached mapping entry with TTL metadata.
 */
interface CachedMapping {
  physicalPath: string;
  timestamp: number;
  ttl: number;
}

/**
 * Listing item from ChRIS filesystem.
 */
interface ListingItem {
  name: string;
  type?: string;
  target?: string;
  [key: string]: unknown;
}

/**
 * Statistics for cache performance monitoring.
 */
export interface CacheStats {
  hits: number;
  misses: number;
  size: number;
  hitRate: number;
}

/**
 * Result of finding the longest cached prefix for a logical path.
 */
interface PrefixMatch {
  prefixLogical: string;
  prefixPhysical: string;
  suffix: string;
}

/**
 * What the session's cached listing of a path's parent says of the path:
 * its target when it is a link with one, null when it is anything else,
 * and undefined when the parent is not cached as a list or does not hold
 * the name (hidden, or newly made), so CUBE is asked instead.
 *
 * @param candidateLogical - The logical path asked about.
 * @returns The link's target, null, or undefined when the cache cannot say.
 */
function cachedLink_find(candidateLogical: string): string | null | undefined {
  const logicalParent: string = path.dirname(candidateLogical);
  const itemName: string = path.basename(candidateLogical);

  const listCache = listCache_get();
  const cached = listCache.cache_get(logicalParent);

  if (!(cached && cached.data && Array.isArray(cached.data))) return undefined;
  const item: ListingItem | undefined = (cached.data as ListingItem[]).find((i: ListingItem) => i.name === itemName);
  if (!item) return undefined;
  // Found but not a link (or has no target): no link.
  return item.type === 'link' && item.target ? item.target : null;
}

/**
 * The target of one row of a parent's links when the row is the link at
 * the path asked: its `fname`, rooted and without CUBE's `.chrislink`
 * mark, is that path.
 *
 * @param linkRaw - One row of the parent's links.
 * @param normalizedCandidate - The path asked, rooted.
 * @returns The link's target, rooted, or null when the row is another's.
 */
function linkRow_resolve(linkRaw: Record<string, unknown>, normalizedCandidate: string): string | null {
  const linkFname: string = (linkRaw.fname as string) || '';
  const linkPath: string = (linkRaw.path as string) || '';

  const normalizedLinkFname: string = linkFname.startsWith('/')
    ? linkFname
    : `/${linkFname}`;

  if (!normalizedLinkFname.endsWith('.chrislink')) return null;
  const logicalPath: string = normalizedLinkFname.slice(0, -10);
  if (logicalPath !== normalizedCandidate) return null;
  return linkPath.startsWith('/') ? linkPath : `/${linkPath}`;
}

/** What asking a folder for its links came to. */
interface LinkProbe {
  /** Whether the folder's links could not be read. */
  refused: boolean;
  /** Its links, as CUBE lists them. */
  links: ReadonlyArray<Record<string, unknown>>;
}

/**
 * Joins a name to a rooted path.
 *
 * @param base - The path.
 * @param name - The name under it.
 * @returns The joined path.
 */
function child_join(base: string, name: string): string {
  return base === '/' ? `/${name}` : `${base}/${name}`;
}

/**
 * Asks CUBE for the links in a folder. Never rejects.
 *
 * The probe is a side question: a folder this identity may not read (a
 * shared feed's owner's home, walked on the way to the feed) says so on the
 * error stack, and that refusal would mark the command it serves an error
 * though its answer came. It runs on a stack of its own, so that probes side
 * by side do not take each other's refusals, and the refusal is its answer.
 *
 * @param folder - The folder's physical path.
 * @returns Its links, or that they could not be read.
 */
function links_probe(folder: string): Promise<LinkProbe> {
  return errorStack.scope_run(async (): Promise<LinkProbe> => {
    const mark: number = errorStack.checkpoint_mark();
    try {
      const listed: Awaited<ReturnType<typeof files_listAll>> = await files_listAll({ limit: 1000, offset: 0 }, 'links', folder);
      const said: StackMessage[] = errorStack.checkpoint_drain(mark);
      const refused: boolean = listed === null && said.some((message: StackMessage): boolean => message.type === 'error');
      return { refused, links: listed?.tableData ?? [] };
    } catch {
      return { refused: true, links: [] };
    }
  });
}

/**
 * Asks the folders of a path for their links, all at once. Most paths hold
 * no link, and then every answer is used; below a link the answers are of
 * folders the path does not lead through, and are dropped.
 *
 * A name the session's own listings answer for is not asked about, and a
 * link they hold is followed.
 *
 * @param physical - Where the walk stands, physically.
 * @param logical - Where it stands, logically.
 * @param parts - The names still to walk.
 * @param probes - The probes under way, by the folder asked; those begun here are added.
 */
function linksAhead_probe(physical: string, logical: string, parts: readonly string[], probes: Map<string, Promise<LinkProbe>>): void {
  let folder: string = physical;
  let named: string = logical;
  for (const part of parts) {
    named = child_join(named, part);
    const known: string | null | undefined = cachedLink_find(named);
    if (known === undefined && !probes.has(folder)) probes.set(folder, links_probe(folder));
    folder = known ?? child_join(folder, part);
  }
}

/**
 * Singleton PathMapper class for logical-to-physical path resolution.
 *
 * Maintains hierarchical cache of path mappings to minimize repeated
 * link resolution operations.
 *
 * @example
 * ```typescript
 * const mapper = PathMapper.instance_get();
 *
 * // First resolution
 * const result1 = await mapper.logicalPath_resolve('/home/user/public/feed_4');
 * // → Resolves /home/user/public → /SHARED, then feed_4
 * // → Caches intermediate mappings
 *
 * // Second resolution - prefix reuse
 * const result2 = await mapper.logicalPath_resolve('/home/user/public/feed_5');
 * // → Reuses cached '/home/user/public' → '/SHARED'
 * // → Resolves only 'feed_5'
 * ```
 */
export class PathMapper {
  private static instance: PathMapper | null = null;
  private cache: Map<string, CachedMapping> = new Map();
  private readonly defaultTTL: number = 30000; // 30 seconds
  private stats: { hits: number; misses: number } = { hits: 0, misses: 0 };
  /** Walked paths whose parent could not be asked for links, by the parent. */
  private blind: Map<string, string> = new Map();
  /** Parents found blind by resolutions since the last {@link blindParents_take}. */
  private blindSeen: Set<string> = new Set();

  /**
   * Private constructor enforces singleton pattern.
   */
  private constructor() {}

  /**
   * Gets the singleton PathMapper instance.
   *
   * @returns The singleton PathMapper instance.
   */
  static instance_get(): PathMapper {
    if (!PathMapper.instance) {
      PathMapper.instance = new PathMapper();
    }
    return PathMapper.instance;
  }

  /**
   * Resets the singleton instance (for testing).
   *
   * @internal
   */
  static instance_reset(): void {
    PathMapper.instance = null;
  }

  /**
   * Resolves a logical path to its physical location.
   *
   * Uses cached path prefixes when available, resolving only the
   * uncached suffix to minimize API calls.
   *
   * @param logicalPath - The logical path to resolve.
   * @returns Result containing the physical path, or Err on failure.
   *
   * @example
   * ```typescript
   * const mapper = PathMapper.instance_get();
   *
   * // First call: full resolution
   * const result1 = await mapper.logicalPath_resolve('/home/user/public/feed_4');
   * // → Resolves /home/user/public → /SHARED, then feed_4
   * // → Caches: '/home/user/public' → '/SHARED'
   * // → Caches: '/home/user/public/feed_4' → '/SHARED/feed_4'
   *
   * // Second call: prefix reuse
   * const result2 = await mapper.logicalPath_resolve('/home/user/public/feed_5');
   * // → Reuses cached '/home/user/public' → '/SHARED'
   * // → Resolves only 'feed_5'
   * ```
   */
  async logicalPath_resolve(logicalPath: string): Promise<Result<string>> {
    // 1. Validate input
    if (!logicalPath || typeof logicalPath !== 'string') {
      errorStack.stack_push('error', 'Invalid path: path must be a non-empty string');
      return Err();
    }

    // 2. Normalize path
    const normalizedPath: string = logicalPath.startsWith('/')
      ? logicalPath
      : `/${logicalPath}`;

    if (normalizedPath.startsWith(PACS_ROOT)) return Ok(`/${normalizedPath.split('/').filter((name: string): boolean => name !== '').join('/')}`);

    // The identity this walk is begun under: what it finds is kept only while that is still who is connected.
    const began: number = identityEpoch_get();

    // 3. Check exact cache hit
    const exactMatch: string | null = this.cache_get(normalizedPath);
    if (exactMatch !== null) {
      this.stats.hits++;
      this.blind_note(normalizedPath, began);
      return Ok(exactMatch);
    }

    // 4. Find longest cached prefix
    const prefixMatch: PrefixMatch = this.longestCachedPrefix_find(normalizedPath);

    // 5. Resolve suffix incrementally
    const resolvedPhysical: Result<string> = await this.suffix_resolve(
      prefixMatch.suffix,
      prefixMatch.prefixPhysical,
      prefixMatch.prefixLogical,
      began
    );

    this.blind_note(normalizedPath, began);
    if (!resolvedPhysical.ok) {
      this.stats.misses++;
      return Err();
    }

    // 6. Cache the full resolution
    this.cache_set(normalizedPath, resolvedPhysical.value, began);
    this.stats.misses++;

    return Ok(resolvedPhysical.value);
  }

  /**
   * Finds the longest cached prefix of a logical path.
   *
   * Walks up the path hierarchy to find the deepest cached mapping,
   * returning the cached physical prefix and remaining suffix.
   *
   * @param logicalPath - The full logical path.
   * @returns Object with cached prefix and remaining suffix.
   *
   * @example
   * ```typescript
   * // Cache contains: '/home/user/public' → '/SHARED'
   * const result = mapper.longestCachedPrefix_find('/home/user/public/feed_4/files');
   * // Returns:
   * // {
   * //   prefixLogical: '/home/user/public',
   * //   prefixPhysical: '/SHARED',
   * //   suffix: 'feed_4/files'
   * // }
   * ```
   */
  private longestCachedPrefix_find(logicalPath: string): PrefixMatch {
    const parts: string[] = logicalPath.split('/').filter((p: string) => p.length > 0);

    // Walk down from full path to root
    for (let i: number = parts.length; i >= 0; i--) {
      const candidatePrefix: string = i === 0
        ? '/'
        : '/' + parts.slice(0, i).join('/');

      const cached: string | null = this.cache_get(candidatePrefix);

      if (cached !== null) {
        const suffixParts: string[] = parts.slice(i);
        const suffix: string = suffixParts.join('/');

        return {
          prefixLogical: candidatePrefix,
          prefixPhysical: cached,
          suffix: suffix
        };
      }
    }

    // No cached prefix found, start from root
    return {
      prefixLogical: '/',
      prefixPhysical: '/',
      suffix: parts.join('/')
    };
  }

  /**
   * Resolves a path suffix by checking each component for links.
   *
   * Walks the suffix path, checking each component to see if it's a link.
   * The folders are asked together and their answers read in order; a link
   * moves the walk, and the folders past it are asked again from there.
   * Caches intermediate mappings along the way for future prefix reuse.
   *
   * @param suffix - The path suffix to resolve (e.g., 'feed_4/files').
   * @param physicalBase - The physical base path to build upon.
   * @param logicalBase - The logical base path (for caching intermediate results).
   * @param began - The identity epoch the resolution was begun under.
   * @returns Result containing the resolved physical path.
   */
  private async suffix_resolve(
    suffix: string,
    physicalBase: string,
    logicalBase: string,
    began: number
  ): Promise<Result<string>> {
    if (!suffix || suffix.length === 0) {
      return Ok(physicalBase);
    }

    const parts: string[] = suffix.split('/').filter((p: string) => p.length > 0);
    let physicalCurrent: string = physicalBase;
    let logicalCurrent: string = logicalBase;
    const probes: Map<string, Promise<LinkProbe>> = new Map();
    linksAhead_probe(physicalCurrent, logicalCurrent, parts, probes);

    for (let i: number = 0; i < parts.length; i++) {
      const part: string = parts[i];

      const candidatePhysical: string = child_join(physicalCurrent, part);
      const candidateLogical: string = child_join(logicalCurrent, part);

      try {
        const linkTarget: string | null = await this.link_checkAndResolve(candidatePhysical, candidateLogical, began, probes);

        if (linkTarget) {
          // It's a link! Jump to target
          physicalCurrent = linkTarget;
          logicalCurrent = candidateLogical;
          linksAhead_probe(physicalCurrent, logicalCurrent, parts.slice(i + 1), probes);

          // Cache this intermediate mapping
          this.cache_set(candidateLogical, linkTarget, began);
        } else {
          // Not a link, continue building path
          physicalCurrent = candidatePhysical;
          logicalCurrent = candidateLogical;

          // Cache this intermediate mapping
          this.cache_set(candidateLogical, candidatePhysical, began);
        }
      } catch (error: unknown) {
        // Link resolution failed - log warning but continue
        const msg: string = error instanceof Error ? error.message : String(error);
        errorStack.stack_push(
          'warning',
          `Failed to check if '${candidatePhysical}' is a link: ${msg}. Treating as regular path.`
        );
        // Assume it's not a link and continue
        physicalCurrent = candidatePhysical;
        logicalCurrent = candidateLogical;
        this.cache_set(candidateLogical, candidatePhysical, began);
      }
    }

    return Ok(physicalCurrent);
  }

  /**
   * Checks if a path is a link and returns its target.
   *
   * Optimizes resolution by checking ListCache first. If the parent directory
   * is cached, we can determine if the candidate is a link without an API call.
   * Falls back to API (fetching all links in parent) if not cached.
   *
   * @param candidatePhysical - The physical path to check.
   * @param candidateLogical - The logical path (used for cache lookup).
   * @param began - The identity epoch the resolution was begun under.
   * @param probes - The folders already being asked.
   * @returns The link target if it's a link, null otherwise.
   */
  private async link_checkAndResolve(
    candidatePhysical: string, candidateLogical: string, began: number, probes: ReadonlyMap<string, Promise<LinkProbe>>
  ): Promise<string | null> {
    // 1. Fast Path: Check ListCache using logical path
    const fromCache: string | null | undefined = cachedLink_find(candidateLogical);
    if (fromCache !== undefined) return fromCache;

    // 2. Slow Path: Check API using physical path
    const parts: string[] = candidatePhysical.split('/');
    parts.pop(); // Remove filename
    const parentDir: string = parts.join('/') || '/';

    const normalizedCandidate: string = candidatePhysical.startsWith('/')
      ? candidatePhysical
      : `/${candidatePhysical}`;

    // A refusal is kept here: the walk goes on as written, and a command whose answer then fails can say
    // which parent's links went unchecked (blindParents_take).
    const probe: LinkProbe = await (probes.get(parentDir) ?? links_probe(parentDir));
    // What a probe could not read is the session's identity's diagnosis only when the walk is its current work.
    const noted: boolean = this.walk_current(began);
    if (probe.refused) {
      if (noted) this.blind.set(candidateLogical, parentDir);
      return null;
    }
    if (noted) this.blind.delete(candidateLogical);

    for (const linkRaw of probe.links) {
      const target: string | null = linkRow_resolve(linkRaw, normalizedCandidate);
      if (target !== null) return target;
    }

    return null;
  }

  /**
   * Records the parents a resolution of this path walked past without
   * seeing their links.
   *
   * @param logicalPath - The path just resolved.
   * @param began - The identity epoch the resolution was begun under.
   */
  private blind_note(logicalPath: string, began: number): void {
    if (!this.walk_current(began)) return;
    for (const [walked, parent] of this.blind) {
      if (logicalPath === walked || logicalPath.startsWith(walked + '/')) {
        this.blindSeen.add(parent);
      }
    }
  }

  /**
   * The parents whose links could not be read by the resolutions since the
   * last call, emptied by the call. A command whose answer failed reports
   * them: a link in one of them, had it been seen, would have led elsewhere.
   *
   * Work done as another user, or begun under an identity since replaced,
   * is told none and empties nothing: they are the session's identity's.
   *
   * @returns The parents, in the order first met.
   */
  blindParents_take(): string[] {
    if (!identityCache_usable()) return [];
    const parents: string[] = [...this.blindSeen];
    this.blindSeen.clear();
    return parents;
  }

  /**
   * Gets a cached mapping if it exists and hasn't expired.
   *
   * @param logicalPath - The logical path to look up.
   * @returns The cached physical path, or null if not cached or expired.
   */
  private cache_get(logicalPath: string): string | null {
    // Work done as another user, or begun under an identity since replaced, walks CUBE itself.
    if (!identityCache_usable()) return null;
    const cached: CachedMapping | undefined = this.cache.get(logicalPath);

    if (!cached) {
      return null;
    }

    const now: number = Date.now();
    const age: number = now - cached.timestamp;

    if (age > cached.ttl) {
      // Expired, remove from cache
      this.cache.delete(logicalPath);
      return null;
    }

    return cached.physicalPath;
  }

  /**
   * Caches a logical-to-physical path mapping.
   *
   * Kept only from the session's own identity's work, and only when the
   * identity has not changed since the resolution began.
   *
   * @param logicalPath - The logical path.
   * @param physicalPath - The corresponding physical path.
   * @param began - The identity epoch the resolution was begun under.
   */
  private cache_set(logicalPath: string, physicalPath: string, began: number): void {
    if (!this.walk_current(began)) return;
    this.cache.set(logicalPath, {
      physicalPath,
      timestamp: Date.now(),
      ttl: this.defaultTTL
    });
  }

  /**
   * Whether a resolution may still change what the session's identity is
   * told: it is not another user's work, and the identity has not changed
   * since it began.
   *
   * @param began - The identity epoch the resolution was begun under.
   * @returns True while the resolution is the session's current work.
   */
  private walk_current(began: number): boolean {
    return identityCache_usable() && identityEpoch_get() === began;
  }

  /**
   * Invalidates all cached mappings with a given logical path prefix.
   *
   * Call this when links are created/deleted/modified.
   *
   * @param logicalPathPrefix - The logical path prefix to invalidate.
   *
   * @example
   * ```typescript
   * // Link changed: /home/user/public → /SHARED becomes → /PUBLIC
   * mapper.cache_invalidate('/home/user/public');
   * // Invalidates:
   * //   - /home/user/public
   * //   - /home/user/public/feed_4
   * //   - /home/user/public/feed_5
   * //   - ... etc
   * ```
   */
  cache_invalidate(logicalPathPrefix: string): void {
    const keysToDelete: string[] = [];

    for (const [key] of this.cache) {
      if (key === logicalPathPrefix || key.startsWith(logicalPathPrefix + '/')) {
        keysToDelete.push(key);
      }
    }

    for (const key of keysToDelete) {
      this.cache.delete(key);
      this.blind.delete(key);
    }
  }

  /**
   * Clears all cached mappings.
   */
  cache_clear(): void {
    this.cache.clear();
    this.blind.clear();
    this.blindSeen.clear();
    this.stats = { hits: 0, misses: 0 };
  }

  /**
   * Gets cache statistics.
   *
   * @returns Cache statistics including hit rate and size.
   */
  stats_get(): CacheStats {
    const total: number = this.stats.hits + this.stats.misses;
    const hitRate: number = total === 0 ? 0 : this.stats.hits / total;

    return {
      hits: this.stats.hits,
      misses: this.stats.misses,
      size: this.cache.size,
      hitRate
    };
  }
}

/**
 * Convenience function to get the singleton PathMapper instance.
 *
 * @returns The singleton PathMapper instance.
 */
export function pathMapper_get(): PathMapper {
  return PathMapper.instance_get();
}

/**
 * Resolves a logical path to its physical path by following links.
 *
 * Delegates to the PathMapper singleton, which uses hierarchical caching to
 * optimize repeated resolutions with common prefixes.
 *
 * @param logicalPath - The logical (apparent) path the user sees/navigates.
 * @returns A Result containing the physical path, or Err if path is invalid.
 *
 * @example
 * ```ts
 * await logicalPath_resolve('/home/user/public/data'); // Ok('/PUBLIC/data') where public -> /PUBLIC
 * ```
 */
export async function logicalPath_resolve(logicalPath: string): Promise<Result<string>> {
  return pathMapper_get().logicalPath_resolve(logicalPath);
}

/**
 * Clears the path mapping cache. Useful when links are created/deleted.
 *
 * @example
 * ```ts
 * linkCache_clear();
 * ```
 */
export function linkCache_clear(): void {
  pathMapper_get().cache_clear();
}

// Where a link leads is what one identity is shown: at a change of identity every mapping goes.
identityChange_listen((): void => { linkCache_clear(); });
