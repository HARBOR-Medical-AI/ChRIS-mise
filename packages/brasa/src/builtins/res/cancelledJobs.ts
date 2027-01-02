/**
 * @file What a listing says of a feed's cancelled jobs: how many, and why.
 *
 * Key components:
 * - cancelled_lines: the lines.
 *
 * Typical usage:
 * ```ts
 * for (const line of cancelled_lines(2, 6, jobs)) sink_dataLine(line);
 * ```
 *
 * Dependencies: menu's words for CUBE's error codes.
 *
 * @module
 */
import { jobCancelled_say } from '@fnndsc/menu';

/**
 * What is known of a cancelled job: its id, and CUBE's code when it was read.
 *
 * @example
 * ```ts
 * const job: CancelledJob = { id: 8, errorCode: 'CODE01' };
 * ```
 */
export interface CancelledJob {
  /** The job. */
  id: number;
  /** CUBE's error code, empty when it gave none; absent when unknown. */
  errorCode?: string;
}

/**
 * A feed's cancelled jobs in words: how many of how many, and why, each
 * reason once with the jobs it holds for.
 *
 * @param count - How many were cancelled.
 * @param total - How many jobs the feed has.
 * @param jobs - Those of them that are known.
 * @returns Lines, the count first; none when nothing was cancelled.
 *
 * @example
 * ```ts
 * cancelled_lines(2, 6, [{ id: 8, errorCode: 'CODE01' }]); // ['2 of 6 jobs were cancelled', '8: ChRIS could not start it (CODE01)']
 * ```
 */
export function cancelled_lines(count: number, total: number, jobs: ReadonlyArray<CancelledJob>): string[] {
  if (count === 0) return [];
  const reasons: Map<string, number[]> = new Map();
  for (const job of jobs) {
    if (job.errorCode === undefined) continue;
    const why: string = jobCancelled_say(job.errorCode);
    reasons.set(why, [...(reasons.get(why) ?? []), job.id]);
  }
  const ids_say = (ids: number[]): string => `${ids.slice(0, 5).join(', ')}${ids.length > 5 ? ` and ${String(ids.length - 5)} more` : ''}`;
  return [
    `${String(count)} of ${String(total)} job${total === 1 ? '' : 's'} ${count === 1 ? 'was' : 'were'} cancelled`,
    ...[...reasons].map(([why, ids]: [string, number[]]): string => `${ids_say(ids)}: ${why}`),
  ];
}
