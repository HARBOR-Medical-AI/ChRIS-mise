/**
 * @file The deploy contract between stratus and porter: the environment
 * stratus writes into `porter.env` and `launcher.env`, and porter and its
 * berth launcher read back, with the port and the launcher's file names.
 *
 * Stratus writes these on one side, porter reads them on the other; a name
 * spelled two ways would leave porter on its default without a word. Both
 * sides type their pairs and reads by the names here, so a rename that
 * misses one side does not compile.
 *
 * Key components:
 * - PORTER_ENV_NAMES, PorterEnv: the names a porter reads, and no others.
 * - BERTH_LAUNCHER_ENV_NAMES, BerthLauncherEnv: the names the berth launcher reads.
 * - PORTER_DEFAULT_PORT: the port a porter answers on when told none.
 * - BERTH_IMAGE, BERTH_LAUNCHER_PORT: what a berth runs, and where a launcher in a pod answers.
 * - BERTH_LAUNCHER_SECRET_FILE, BERTH_POLICY_FILE: the launcher's files, by name.
 *
 * Typical usage:
 * ```ts
 * const pairs: Array<[PorterEnvName, string]> = [['PORTER_PORT', String(PORTER_DEFAULT_PORT)]];
 * ```
 *
 * Dependencies: none.
 *
 * @module
 */

/** The environment variables a porter reads, and no others. */
export const PORTER_ENV_NAMES = [
  'PORTER_CUBE_URL',
  'PORTER_STATE_DIR',
  'PORTER_HOST',
  'PORTER_PORT',
  'PORTER_TRUSTED_PROXIES',
  'PORTER_PUBLIC_ORIGIN',
  'PORTER_CHELL',
  'PORTER_SECRET',
  'PORTER_COOKIE_HOURS',
  'PORTER_IDLE_HOURS',
  'PORTER_TOKEN_DAYS',
  'PORTER_TOKENS_FILE',
  'PORTER_SOUNDS_DIR',
  'PORTER_BERTHS',
  'PORTER_LAUNCHER',
  'PORTER_LAUNCHER_SECRET_FILE',
] as const;

/** One of the names a porter reads. */
export type PorterEnvName = (typeof PORTER_ENV_NAMES)[number];

/** A porter's environment, as far as it reads it. */
export type PorterEnv = Partial<Record<PorterEnvName, string>>;

/** The environment variables the berth launcher reads, and no others. */
export const BERTH_LAUNCHER_ENV_NAMES = [
  'BERTH_LAUNCHER_SECRET_FILE',
  'BERTH_LAUNCHER_LISTEN',
  'BERTH_DOCKER_SOCKET',
  'BERTH_IMAGE',
  'BERTH_PREFIX',
  'BERTH_CUBE_NETWORK',
  'BERTH_PORTER_CONTAINER',
  'BERTH_CUBE_HOST',
  'BERTH_POLICY_FILE',
  'BERTH_PROFILE',
  'BERTH_RUNTIME',
  'BERTH_STORE',
] as const;

/** One of the names the berth launcher reads. */
export type BerthLauncherEnvName = (typeof BERTH_LAUNCHER_ENV_NAMES)[number];

/** The berth launcher's environment, as far as it reads it. */
export type BerthLauncherEnv = Partial<Record<BerthLauncherEnvName, string>>;

/** The image a berth runs: a tag that moves at every build of it on main. */
export const BERTH_IMAGE: string = 'ghcr.io/harbor-medical-ai/mise-berth:latest';

/** The claim on the shared store a cluster's berths keep their files in. */
export const BERTH_STORE_CLAIM: string = 'berths';

/** The port the berth launcher answers porter on when it is a pod. */
export const BERTH_LAUNCHER_PORT: number = 4191;

/** The port a porter answers on when told none, and the one a stratus deploy gives it. */
export const PORTER_DEFAULT_PORT: number = 4180;

/** The file holding the secret porter carries to the berth launcher. */
export const BERTH_LAUNCHER_SECRET_FILE: string = 'launcher.secret';

/** The file holding a spoke's berth policy (cpus, memoryGib, pids, holds). */
export const BERTH_POLICY_FILE: string = 'policy.json';
