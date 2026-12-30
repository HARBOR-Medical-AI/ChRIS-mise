#!/usr/bin/env node
/**
 * @file `berth-launcher`: the one process on a spoke that holds the
 * container engine (docs/dev-bastion.adoc, stand-in, Q1). Porter asks it,
 * and nothing else may, to start, stop or report a user's berth.
 *
 * It reads:
 *   BERTH_LAUNCHER_SECRET_FILE  the secret porter carries (mode 0600; required)
 *   BERTH_LAUNCHER_LISTEN       a unix socket path, or host:port on loopback (required); in a pod, 0.0.0.0:port,
 *                               which a network policy opens to porter alone
 *   BERTH_RUNTIME               docker (a container a person, the default) or pods (a pod a person, on a cluster)
 *   BERTH_STORE                 with pods: where the shared store's folder of berths is mounted here
 *   BERTH_DOCKER_SOCKET         the engine's socket (/var/run/docker.sock)
 *   BERTH_IMAGE                 the berth image, pulled before each berth is made (mise-berth's latest by default)
 *   BERTH_PREFIX                what this spoke's berths are named with (mise-berth)
 *   BERTH_CUBE_NETWORK          cube-net, where every berth reaches the CUBE API (<prefix>-cube-net)
 *   BERTH_PORTER_CONTAINER      porter's container, joined to each berth's wire; unset when porter runs on the host
 *   BERTH_CUBE_HOST             CUBE's name, resolved to cube-net's gateway inside each berth; unset: by public DNS
 *   BERTH_POLICY_FILE           the spoke's policy (cpus, memoryGib, pids, holds); defaults when unset
 *   BERTH_PROFILE               the ChRIS profile the spoke runs, for its floor (minimal)
 *
 * Key components:
 * - `keeper_choose`: containers on a machine, or pods on a cluster.
 * - `launcher_start`: the process.
 *
 * Typical usage: `berth-launcher`, with the settings above in its environment.
 *
 * Dependencies: Docker's socket, or the cluster's API and the shared store.
 *
 * @module
 */

import { chmodSync, existsSync, unlinkSync } from 'node:fs';

import type { BerthLauncherEnv } from '@fnndsc/menu';

import { entry_isMain } from '../entry.js';
import { DockerSocket } from './docker.js';
import type { BerthKeeper } from './keeper.js';
import { KubeBerthLauncher } from './kubeLauncher.js';
import { KubePodsApi, kubeReach_read } from './kubePods.js';
import { BERTH_IMAGE_DEFAULT, BerthLauncher } from './launcher.js';
import { berthPolicy_read, type BerthPolicy } from './policy.js';
import { launcherSecret_read } from './secret.js';
import { launcherServer_create } from './server.js';

const LOOPBACK_LISTEN_RE: RegExp = /^(127\.0\.0\.1|localhost|::1):(\d+)$/;

/** Every address of a pod: taken only by the launcher of pods, whose network policy admits porter alone. */
const POD_LISTEN_RE: RegExp = /^(0\.0\.0\.0):(\d+)$/;

/** Whether this launcher's berths are pods, on a cluster. */
const PODS: boolean = process.env['BERTH_RUNTIME'] === 'pods';

/**
 * A listen address's host and port: loopback, or, for a launcher of pods, all of its pod's.
 *
 * @param listen - The address.
 * @returns The match, host first; null for a socket's path.
 */
function address_parse(listen: string): RegExpExecArray | null {
  return LOOPBACK_LISTEN_RE.exec(listen) ?? (PODS ? POD_LISTEN_RE.exec(listen) : null);
}

/**
 * Builds the launcher of a cluster's berths, a pod a person.
 *
 * @param env - Process environment.
 * @param policy - Berth policy.
 * @returns The launcher.
 * @throws {Error} When it is not in a pod, or no store is named.
 */
function kubeLauncher_build(env: BerthLauncherEnv, policy: BerthPolicy): KubeBerthLauncher {
  const store: string | undefined = env['BERTH_STORE'];
  if (store === undefined || store === '') throw new Error('BERTH_RUNTIME=pods needs BERTH_STORE: where the shared store is mounted');
  // The namespace runs every pod as one user, the launcher among them: the berths' files are its to make.
  const uid: number = process.getuid?.() ?? 0;
  if (uid === 0) throw new Error('berths never run as root, and they run as this launcher does');
  return new KubeBerthLauncher({ pods: new KubePodsApi(kubeReach_read()), policy, image: env['BERTH_IMAGE'] ?? BERTH_IMAGE_DEFAULT, prefix: env['BERTH_PREFIX'] ?? 'mise-berth', store, uid });
}

/**
 * Validates `BERTH_LAUNCHER_LISTEN` or exits with an operator-facing message.
 *
 * @param listen - Raw listen address.
 * @returns The validated listen address.
 */
function listen_validate(listen: string | undefined): string {
  if (listen === undefined || listen === '') {
    console.error('[!] berth-launcher: BERTH_LAUNCHER_LISTEN is required: a unix socket path, or 127.0.0.1:<port>');
    process.exit(1);
  }
  if (!address_parse(listen) && Buffer.byteLength(listen) > 100) {
    console.error(`[!] berth-launcher: ${listen}: a socket path longer than 100 bytes; give a shorter one`);
    process.exit(1);
  }
  return listen;
}

/**
 * Builds a `BerthLauncher` from the process environment and resolved policy.
 *
 * @param env - Process environment.
 * @param policy - Berth policy.
 * @returns The constructed launcher and berth prefix.
 */
function launcher_build(env: BerthLauncherEnv, policy: BerthPolicy): { /** Constructed berth launcher. */ launcher: BerthLauncher; /** Berth name prefix. */ prefix: string } {
  const prefix: string = env['BERTH_PREFIX'] ?? 'mise-berth';
  const porterContainer: string | undefined = env['BERTH_PORTER_CONTAINER'];
  const cubeHost: string | undefined = env['BERTH_CUBE_HOST'];
  const launcher: BerthLauncher = new BerthLauncher({
    docker: new DockerSocket(env['BERTH_DOCKER_SOCKET'] ?? '/var/run/docker.sock'),
    policy,
    image: env['BERTH_IMAGE'] ?? BERTH_IMAGE_DEFAULT,
    prefix,
    cubeNetwork: env['BERTH_CUBE_NETWORK'] ?? `${prefix}-cube-net`,
    porterContainer: porterContainer ? porterContainer : null,
    log: (line: string): void => { console.log(`[+] ${line}`); },
    ...(env['BERTH_PROFILE'] !== undefined ? { profile: env['BERTH_PROFILE'] } : {}),
    ...(cubeHost ? { cubeHost } : {}),
  });
  return { launcher, prefix };
}

/**
 * Logs the startup banner, capacity, and orphan cleanup once the server is listening.
 *
 * @param launcher - Constructed berth launcher.
 * @param env - Process environment.
 * @param listen - Bound listen address.
 * @param prefix - Berth name prefix.
 * @param policy - Berth policy.
 */
function listening_announce(launcher: BerthLauncher, env: BerthLauncherEnv, listen: string, prefix: string, policy: BerthPolicy): void {
  const porterWhere: string = env['BERTH_PORTER_CONTAINER'] ? ` (${env['BERTH_PORTER_CONTAINER']})` : ' (on the host)';
  const cubeNet: string = env['BERTH_CUBE_NETWORK'] ?? `${prefix}-cube-net`;
  const holdsSuffix: string = policy.holds !== null ? `, at most ${policy.holds}` : '';
  console.log(`[+] BERTH LAUNCHER on ${listen}: ${prefix} berths, each on its own wire with porter${porterWhere} and on ${cubeNet}; each ${policy.limits.cpus} CPU, ${policy.limits.memoryGib} GiB, ${policy.limits.pids} processes${holdsSuffix}`);
  void launcher.capacity_get().then((capacity: number): void => { console.log(`    this host holds ${capacity} berth${capacity === 1 ? '' : 's'}`); }, (): void => undefined);
  void launcher.orphans_clear().then(
    (removed: string[]): void => { if (removed.length > 0) console.log(`    removed what an earlier run left: ${removed.join(', ')}`); },
    (error: unknown): void => { console.error(`[!] orphans: ${error instanceof Error ? error.message : String(error)}`); },
  );
}

/**
 * Whoever keeps this launcher's berths, and what it says once it listens; or exits with why there is none.
 *
 * @param env - Process environment.
 * @param policy - Berth policy.
 * @param listen - Where it listens.
 * @returns The keeper and its words.
 */
function keeper_choose(env: BerthLauncherEnv, policy: BerthPolicy, listen: string): { /** Who keeps the berths. */ keeper: BerthKeeper; /** Says so. */ listening_say: () => void } {
  if (!PODS) {
    const { launcher, prefix } = launcher_build(env, policy);
    return { keeper: launcher, listening_say: (): void => { listening_announce(launcher, env, listen, prefix, policy); } };
  }
  try {
    const said: string = `[+] BERTH LAUNCHER on ${listen}: a pod for each person; each ${String(policy.limits.cpus)} CPU, ${String(policy.limits.memoryGib)} GiB`;
    return { keeper: kubeLauncher_build(env, policy), listening_say: (): void => { console.log(said); } };
  } catch (error: unknown) {
    console.error(`[!] berth-launcher: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

/** Starts the berth launcher CLI process. */
async function launcher_start(): Promise<void> {
  const env: BerthLauncherEnv = process.env;
  const rawListen: string | undefined = env['BERTH_LAUNCHER_LISTEN'];
  // A socket an earlier run left is removed first, so a launcher that stops below never looks as if it answers.
  if (rawListen && !address_parse(rawListen) && existsSync(rawListen)) unlinkSync(rawListen);
  let secret: string;
  let policy: BerthPolicy;
  try {
    secret = launcherSecret_read(env['BERTH_LAUNCHER_SECRET_FILE']);
    policy = berthPolicy_read(env['BERTH_POLICY_FILE'] ?? null);
  } catch (error: unknown) {
    console.error(`[!] berth-launcher: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
  const listen: string = listen_validate(rawListen);
  const { keeper, listening_say } = keeper_choose(env, policy, listen);
  const server = launcherServer_create(keeper, secret, (line: string): void => { console.log(`[+] ${line}`); });
  const hostPort: RegExpExecArray | null = address_parse(listen);
  if (hostPort !== null) {
    server.listen(Number(hostPort[2]), hostPort[1]);
  } else {
    if (existsSync(listen)) unlinkSync(listen);
    server.listen(listen, (): void => { chmodSync(listen, 0o600); });
  }
  server.on('listening', listening_say);
  const stop = (): void => { server.close(); process.exit(0); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

// Started as the program, through npm's bin link or by its own path; imported, it stays quiet.
if (entry_isMain(process.argv[1], import.meta.url)) void launcher_start();
