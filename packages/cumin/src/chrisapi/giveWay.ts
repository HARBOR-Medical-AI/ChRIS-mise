/**
 * @file Giving way: background reading of CUBE waits while a person is opening something.
 *
 * A session reads a good deal ahead of being asked: the index of jobs, what
 * each feed's data is, the list of studies. CUBE answers a handful of
 * requests at a time, so each of those reads stands in front of the one a
 * person is waiting for. A read a person waits for runs inside
 * {@link personRead_run}; a background walk calls {@link way_give} before
 * each of its steps.
 *
 * Key components:
 * - personRead_run: runs a read a person is waiting for.
 * - way_give: waits, within a limit, until no person is waiting.
 *
 * Typical usage:
 * ```ts
 * const series = await personRead_run((): Promise<StudySeries[]> => studySeries_fetch(uid, pacs));
 * ```
 *
 * Dependencies: none.
 *
 * @module
 */

/** How long after a person's read the way stays clear: opening a study is several reads, one after another. */
export const WAY_LINGER_MS: number = 3_000;

/** The longest one step gives way, so that a walk gets on under a person who never stops reading. */
export const WAY_WAIT_MAX_MS: number = 20_000;

/** How often a waiting walk looks again. */
const WAY_LOOK_MS: number = 250;

/** Reads a person is waiting for now. */
let waiting: number = 0;

/** When the last of them ended (epoch milliseconds). */
let endedAt: number = 0;

/**
 * Runs a read a person is waiting for, and keeps the way clear meanwhile.
 *
 * @template T - What the read gives.
 * @param read - The read.
 * @returns What it gave.
 *
 * @example
 * ```ts
 * const files = await personRead_run((): Promise<SeriesFile[]> => seriesFiles_fetch(folder));
 * ```
 */
export async function personRead_run<T>(read: () => Promise<T>): Promise<T> {
  waiting += 1;
  try {
    return await read();
  } finally {
    waiting -= 1;
    endedAt = Date.now();
  }
}

/**
 * Waits until no person is waiting for a read, or the limit is up.
 *
 * @param maxMs - The longest to wait.
 *
 * @example
 * ```ts
 * for (const feed of feeds) { await way_give(); await feed_read(feed); }
 * ```
 */
export async function way_give(maxMs: number = WAY_WAIT_MAX_MS): Promise<void> {
  const until: number = Date.now() + maxMs;
  while ((waiting > 0 || Date.now() - endedAt < WAY_LINGER_MS) && Date.now() < until) {
    await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, WAY_LOOK_MS); });
  }
}
