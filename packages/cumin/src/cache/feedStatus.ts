/**
 * @file How a feed stands, from the counts of its jobs: the one rule every
 * listing asks, so that none tells a feed as finished which another tells as
 * cancelled.
 *
 * Key components:
 * - feedStatus_deriveFromCounts: the rule.
 *
 * Typical usage:
 * ```ts
 * import { feedStatus_deriveFromCounts } from '@fnndsc/cumin/feed-status';
 * ```
 *
 * Dependencies: none, so a caller takes the rule without the cache.
 *
 * @module
 */
import type { ProcFeed } from './procCache';

/** The counts the rule reads. */
type FeedJobCounts = Pick<ProcFeed, 'erroredJobs' | 'startedJobs' | 'scheduledJobs' | 'createdJobs' | 'cancelledJobs'>;

/**
 * A feed's status from its job counts: an error anywhere is the feed's
 * error; else anything still moving is the feed moving; else a cancelled
 * job anywhere is the feed cancelled; else it finished. Every listing's rule.
 *
 * @param feed - The feed's counts.
 * @returns A DAG status word: `finishedWithError`, `started`, `scheduled`, `created`, `cancelled` or `finishedSuccessfully`.
 *
 * @example
 * ```ts
 * feedStatus_deriveFromCounts(feed); // 'cancelled'
 * ```
 */
export function feedStatus_deriveFromCounts(feed: FeedJobCounts): string {
  // The words are a node's own (the DAG status vocabulary), so a feed on
  // a surface wears the hue its jobs would.
  if (feed.erroredJobs > 0) return 'finishedWithError';
  if (feed.startedJobs > 0) return 'started';
  if (feed.scheduledJobs > 0) return 'scheduled';
  if (feed.createdJobs > 0) return 'created';
  // A cancelled job leaves work undone: a feed that has one did not finish successfully, however many others did.
  if (feed.cancelledJobs > 0) return 'cancelled';
  return 'finishedSuccessfully';
}
