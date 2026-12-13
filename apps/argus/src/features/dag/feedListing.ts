/**
 * @file The RUNS roster as a listing: its traits, its key, the verbs a feed
 * offers, what pressing and indicating a feed does, how a row is drawn
 * (live, arrived, NEW) and what the state line says (the roster's own line
 * when the graph is not shown).
 *
 * Key components:
 * - `feedListing_make`: the roster's listing, declared over the panel's face.
 *
 * Typical usage:
 * ```ts
 * this.listing = feedListing_make(this.face, this.feedList, paneRootEl, verbs);
 * ```
 *
 * Dependencies: the listing façade (roster/listing.ts), the roster's traits (roster.ts), the panel's face.
 *
 * @module
 */
import type { FeedListEntry } from '@fnndsc/menu';

import type { DagFace, DagPanelHandlers } from './face.js';
import { FEED_CONTROL, FEED_TRAITS } from './roster.js';
import type { ListingStateParts } from '../roster/declaration.js';
import { Listing } from '../roster/listing.js';
import type { ListingAction } from '../roster/row.js';

/**
 * The RUNS roster declared into the listing façade.
 *
 * @param face - The panel, as its owners reach it.
 * @param mount - Where the listing draws.
 * @param paneRootEl - The pane, whose chrome the listing finds; null when it has none.
 * @param verbs - The verbs a feed offers, when the host gives any.
 * @returns The listing.
 *
 * @example
 * ```ts
 * this.listing = feedListing_make(this.face, this.feedList, paneRootEl, verbs);
 * ```
 */
export function feedListing_make(face: DagFace, mount: HTMLElement, paneRootEl: HTMLElement | null, verbs: DagPanelHandlers['feed_verbs']): Listing<FeedListEntry> {
  return new Listing<FeedListEntry>({
    mount,
    traits: FEED_TRAITS,
    key: (feed: FeedListEntry): string => String(feed.id),
    chrome: paneRootEl === null ? undefined : { root: paneRootEl, prefix: 'runs' },
    // Declared verbs ride the frame's row zone on indication; a roster
    // given none keeps its single click. OPEN is the control either way.
    actions: verbs === undefined ? undefined : { of: (feed: FeedListEntry): ReadonlyArray<ListingAction<FeedListEntry>> => verbs(feed) },
    control: FEED_CONTROL,
    terms: [{ key: 'tag', value: (feed: FeedListEntry): string => (feed.tags ?? []).join(' ') }],
    activate: (feed: FeedListEntry): void => face.feed_activate(feed),
    indicated: (feed: FeedListEntry): void => face.handlers.feed_indicated?.(feed),
    row: {
      // Row state is not a column: a feed's status and its arrival mark
      // the row, they do not sit under a cap.
      className: (feed: FeedListEntry): string =>
        `feedlist-row feedlist-${feed.status}${face.arrivals.has(feed.id) ? ' feedlist-arrived' : ''}${feed.new === true ? ' feedlist-new' : ''}`,
      decorate: (element: HTMLElement, feed: FeedListEntry): void => {
        element.dataset['feed'] = String(feed.id);
        // NEW since the last visit: who shared it rides beside the title.
        if (feed.new === true) {
          const mark: HTMLSpanElement = document.createElement('span');
          mark.className = 'feedlist-newmark';
          mark.textContent = `NEW · FROM ${feed.owner.toUpperCase()}`;
          element.querySelector('.feedlist-title')?.append(mark);
        }
        element.title = verbs === undefined
          ? 'enter the feed (Esc returns to this list)'
          : 'click to indicate, double-click to enter (Esc returns to this list)';
      },
    },
    // The bar is the graph's while a graph is on stage (LIVE / SETTLED /
    // STALE); the listing's summary is written only while the roster is.
    state: (parts: ListingStateParts): string | null =>
      face.canvas.style.display === 'block' ? null : [parts.filter, (parts.shed ?? 0) > 0 ? `${parts.shed} COLUMN${parts.shed === 1 ? '' : 'S'} HIDDEN` : '', face.rosterLine.rosterCheck_line() || face.rosterLine.newCount_line()].filter(Boolean).join(' · '),
    // REFRESH: ask CUBE for the feed list again, now. The walk runs off
    // the lane and the bar says so (a-share-is-seen-on-the-next-look).
    refresh: (): void => face.handlers.command_run('proc feeds --fresh'),
    // A filter that matches nothing says so; one that names a feed by id
    // asks the session for it (a-share-is-seen-on-the-next-look).
    filteredEmpty: (text: string): HTMLElement => face.rosterLine.filterMiss_note(text),
    defaultSort: { key: 'createdAt', dir: 'desc' },
  });
}
