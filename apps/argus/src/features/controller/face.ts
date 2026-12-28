/**
 * @file The TD controller's face: what the owners it holds (SIZE, TEARDOWN,
 * OVERVIEW with CLUSTER and CHRIS, BUILD) read of it, live, and do on it.
 * Each read is a getter over the controller's own field at the moment it is
 * read, never a copy; each act is the controller's own method. Two fields
 * are written through it, each by name: `current` and `view` (a cluster
 * just declared is chosen, on SIZE).
 *
 * Key components:
 * - `TdFace`: what an owner may read and do.
 *
 * Typical usage:
 * ```ts
 * const sizing: TdSizing = new TdSizing(face);
 * ```
 *
 * Dependencies: the controller builds its face (`TdController`), the owners take it.
 *
 * @module
 */
import type { ClusterSummary } from '@fnndsc/menu';

import { TdBuildRun } from './build.js';
import type { TdChris } from './chris.js';
import type { ControllerHooks, TdReceipt, TdParts } from './hooks.js';
import type { TdRouteMap } from './map.js';
import type { ClusterHeard, ControllerView } from './model.js';
import { TdTeardown } from './teardown.js';
import type { TdUsers } from './users.js';
import type { ReadHold } from '../takeover/tier.js';

/**
 * What the TD controller's owners read of it and do on it.
 *
 * @example
 * ```ts
 * private readonly face: TdFace = TdController.face_make(this);
 * ```
 */
export interface TdFace {
  /** The screen's TdBuildRun. */
  readonly buildRun: TdBuildRun;
  /** The screen's busy. */
  readonly busy: string | null;
  /** The screen's TdChris: the settings of a ChRIS on a cluster, and the line they make. */
  readonly chris: TdChris;
  /** The cluster on the screen, or null on NEW. */
  readonly cluster_get: () => ClusterSummary | null;
  /** The screen's clusters. */
  readonly clusters: Map<string, ClusterSummary>;
  /** The screen's current. */
  current: string;
  /** Whether the line on the lane follows this cluster's task (its build, its teardown, or a wait on either). */
  readonly following_is: (name: string) => boolean;
  /** When a cluster was last heard, and whether its task is followed from here: what its activities go stale by. */
  readonly heard_get: (cluster: ClusterSummary) => ClusterHeard;
  /** The screen's header_draw. */
  readonly header_draw: () => void;
  /** How a control that sends these lines is drawn in a READ session (asks, held, or null), by the first line that would act. */
  readonly hold_derive: (...lines: string[]) => ReadHold;
  /** Raises a READ session for a line that would act, before anything is sent; true when the line may be sent. */
  readonly raise_take: (line: string) => Promise<boolean>;
  /** The host's verbs. */
  readonly hooks: ControllerHooks;
  /** The screen's linePill_make. */
  /** What the cluster costs, as rows for the body (the header's COST is supplemental). */
  readonly costRows_get: (cluster: ClusterSummary) => Array<[string, string]>;
  readonly linePill_make: (label: string, line: string, tone?: 'plain' | 'bill' | 'destroy' | 'quiet', refusedFor?: string) => HTMLButtonElement;
  /** The screen's line_send. */
  readonly line_send: (line: string) => Promise<void>;
  /** The screen's TdRouteMap. */
  readonly map: TdRouteMap;
  /** Writes a note into the domain log. */
  readonly note_add: (text: string) => void;
  /** The names of the clusters drawn. */
  readonly names_get: () => string[];
  /** The screen's parts. */
  readonly parts: TdParts;
  /** The last PLAN's answer, with when: its receipt stands in the panel, not only in the log. */
  readonly planned: TdReceipt | null;
  /** The screen's runRefusal_get. */
  readonly runRefusal_get: (cluster: ClusterSummary) => string | null;
  /** The screen's screen_draw. */
  readonly screen_draw: () => void;
  /** The last SPEND's answer, with when: a read whose answer stands in the panel, not only in the log. */
  readonly spent: TdReceipt | null;
  /** The lines of the build or plan running, for BUILD's log. */
  readonly stepLog: string[];
  /** The screen's stepLogLine. */
  readonly stepLogLine: string | null;
  /** The screen's TdTeardown. */
  readonly teardown: TdTeardown;
  /** The screen's TdUsers: the accounts of the ChRIS on a cluster. */
  readonly users: TdUsers;
  /** The screen's view. */
  view: ControllerView;
  /** The screen's view_show. */
  readonly view_show: (view: ControllerView) => void;
}
