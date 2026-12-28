/**
 * @file What the TD controller is given by its host, and the key its rail
 * gives a cluster not yet declared.
 *
 * Key components:
 * - `ControllerHooks`: the host's verbs (run, refresh, size, stop, leave, the door, the voice).
 * - `NEW_KEY`: the rail's key for a new cluster.
 * - `TdReceipt`, `TdParts`: a read's receipt, and the controller's parts.
 *
 * Typical usage:
 * ```ts
 * const controller: TdController = new TdController(hooks);
 * ```
 *
 * Dependencies: `@fnndsc/menu` (a cluster's size).
 *
 * @module
 */
import type { ChrisStatusRow, ClusterSizeModel } from '@fnndsc/menu';

import type { ControllerView } from './model.js';

/** The NEW pill's key among the clusters. */
export const NEW_KEY: string = '';

/**
 * What the controller needs from its host.
 *
 * @example
 * ```ts
 * constructor(private readonly hooks: ControllerHooks) {
 * ```
 */
export interface ControllerHooks {
  /** Runs an operator's line (it may ask); its output arrives through `output_take`; resolves when it ends. */
  /** Runs a line; false when the session refused it (an older host answers nothing, read as taken). */
  run: (line: string) => Promise<boolean | void>;
  /** Reads the clusters again after a line ran (the tenancy is searched, so seconds pass); the clusters arrive through `clusters_take`. */
  refresh: () => Promise<void>;
  /** Reads `cluster size` quietly; null when it did not answer the model. */
  size_read: (family?: string) => Promise<ClusterSizeModel | null>;
  /** Reads `chris status` of one ChRIS quietly; null when it did not answer the model. */
  chris_read: (name: string) => Promise<ChrisStatusRow | null>;
  /** Stops following the running line (the build goes on as its task). */
  stop: () => void;
  /** Gives the screen back. */
  leave: () => void;
  /** The answer at the cloud door: MANAGE (true), READ (false), or null when there is no door. */
  manage_is: () => boolean | null;
  /** Asks the person's password and raises a READ session for a line that would act; null when the session cannot be raised. */
  elevate_ask: ((line: string) => Promise<boolean>) | null;
  /** How the screen is heard. */
  voice: { pill: (label: string) => void; cue: (name: string) => void };
}

/**
 * What a read (PLAN, SPEND) last said of a cluster, with when: its receipt stands in the panel.
 *
 * @example
 * ```ts
 * private planned: TdReceipt | null = null;
 * ```
 */
export interface TdReceipt {
  /** The cluster. */
  cluster: string;
  /** When, ISO. */
  at: string;
  /** What it said. */
  said: string[];
}

/**
 * The parts of the TD controller's frame its draws fill.
 *
 * @example
 * ```ts
 * private readonly parts: TdParts;
 * ```
 */
export interface TdParts {
  /** The clusters' pills. */
  pills: HTMLElement;
  /** The header band. */
  header: HTMLElement;
  /** The views' seats, by view. */
  views: Map<ControllerView, HTMLButtonElement>;
  /** The view's body. */
  body: HTMLElement;
  /** Under the body and over the log: the card with what comes next. */
  dock: HTMLElement;
  /** Where the engine's question stands. */
  strip: HTMLElement;
  /** The log. */
  log: HTMLElement;
  /** The prompt's field. */
  input: HTMLInputElement;
  /** The prompt's label. */
  promptLabel: HTMLElement;
}
