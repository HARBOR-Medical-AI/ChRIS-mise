/**
 * @file What of the /proc index is on disk, as every surface says it.
 *
 * Key components:
 * - procOnDisk_format: `1.3 MB · 5,035 feeds · 15:38`.
 *
 * Typical usage:
 * ```ts
 * row.value = `ON DISK ${procOnDisk_format(context.procOnDisk)}`;
 * ```
 *
 * Dependencies: `./bytes`. Times are the reader's local clock.
 *
 * @module
 */

import { bytes_format } from './bytes.js';

/**
 * What of the index is on disk.
 *
 * @example
 * ```ts
 * const kept: ProcOnDiskFacts = { bytes: 1_363_149, feeds: 5035, writtenAt: '2026-12-18T15:38:00Z' };
 * ```
 */
export interface ProcOnDiskFacts {
  /** Bytes of the roster and every feed's file. */
  bytes: number;
  /** Feeds whose file is on disk. */
  feeds: number;
  /** When the last write landed (ISO 8601). */
  writtenAt: string;
}

/**
 * The on-disk line: size, feeds saved, and the time of the last write, with
 * its day when that was not today.
 *
 * @param kept - What is on disk.
 * @param now - The reader's clock (tests).
 * @returns `1.3 MB · 5,035 feeds · 15:38`, or `… · Dec 17 15:38` for an earlier day.
 *
 * @example
 * ```ts
 * procOnDisk_format({ bytes: 1_363_149, feeds: 5035, writtenAt: new Date().toISOString() }); // '1.3 MB · 5,035 feeds · 15:38'
 * ```
 */
export function procOnDisk_format(kept: ProcOnDiskFacts, now: Date = new Date()): string {
  const at: Date = new Date(kept.writtenAt);
  const digits_pad = (n: number): string => String(n).padStart(2, '0');
  const clock: string = `${digits_pad(at.getHours())}:${digits_pad(at.getMinutes())}`;
  const sameDay: boolean = at.toDateString() === now.toDateString();
  const when: string = sameDay ? clock : `${at.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${clock}`;
  const feeds: string = `${kept.feeds.toLocaleString('en-US')} ${kept.feeds === 1 ? 'feed' : 'feeds'}`;
  return `${bytes_format(kept.bytes)} · ${feeds} · ${when}`;
}
