/**
 * @file What the berth launcher's API asks of whoever keeps the berths: one
 * container a person on a machine (`launcher.ts`), one pod a person on a
 * cluster (`kubeLauncher.ts`). The API and porter know neither.
 *
 * Key components:
 * - `BerthKeeper`: starts, stops and reports berths.
 *
 * Typical usage:
 * ```ts
 * const server: Server = launcherServer_create(keeper, secret);
 * ```
 *
 * Dependencies: none; types only.
 *
 * @module
 */

import type { LogLineSink } from './docker.js';
import type { BerthAsk, BerthState } from './launcher.js';
import type { BerthAccess } from '../host/sessionHost.js';

/**
 * Whoever starts, stops and reports the berths of one ChRIS.
 *
 * @example
 * ```ts
 * const keeper: BerthKeeper = new KubeBerthLauncher(options);
 * ```
 */
export interface BerthKeeper {
  /** Starts a person's berth, or gives the one running their new token; each line of its log is told as it boots. */
  berth_start(ask: BerthAsk, onLine?: LogLineSink): Promise<BerthState>;
  /** Stops a person's berth, their files kept; `restart` keeps the login held for the start that follows. */
  berth_stop(user: string, cubeUrl: string, restart?: boolean): Promise<boolean>;
  /** A person's berth as it stands, or everyone's. */
  berths_read(who: { /** The CUBE user. */ user: string; /** The CUBE. */ cubeUrl: string } | null): Promise<BerthState[]>;
  /** Every person of one CUBE with a berth up or a home kept. */
  access_read(cubeUrl: string): Promise<BerthAccess[]>;
  /** How many berths there is room for; null when the cluster decides as each is placed. */
  capacity_get(): Promise<number | null>;
}
