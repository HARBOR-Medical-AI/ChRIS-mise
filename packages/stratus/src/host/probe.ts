/**
 * @file Reading a declared host, read-only (docs/stratus.adoc, "A host with
 * Docker is any host"): whether it answers, its container engine and the
 * CUBEs running there, each asked over HTTP at its address. A host over ssh
 * runs one probe script (`sh -s`, the script on stdin) with ssh's batch mode,
 * so nothing ever prompts; the local host's engine is read on its API socket,
 * so no program is started here. No credential is ever sent to a CUBE: any
 * HTTP answer says it is up. A CUBE found this way was not deployed by
 * stratus, which holds no secret for it and offers no verb that changes it.
 *
 * Key components:
 * - HostReach: the seam a host is reached through (ssh, the engine's socket, HTTP).
 * - hostSummary_read: one host, read now.
 * - hostRecordSummary_make: one host as its record alone says it.
 * - hostReach_default: the real reach, behind the session's program grant.
 *
 * Typical usage:
 * ```ts
 * const summary: HostSummary = await hostSummary_read(host, hostReach_default(hosts), new Date());
 * ```
 *
 * Dependencies: ssh on this host (through `vm/remote.ts`), the engine's socket
 * (`host/socket.ts`), and the parsers of what an engine lists (`host/engine.ts`).
 *
 * @module
 */
import { hostProcess_refusal } from '@fnndsc/brasa/core';
import type { FoundCube, HostSummary } from '@fnndsc/menu';

import { cubes_find, engineApi_parse, json_try, probeAnswer_parse, PROBE_ENGINE, PROBE_REFUSED, type EngineCube, type ProbeAnswer } from './engine.js';
import { engineSocket_get, engineSockets_derive, type EngineSocket, type SocketAnswer } from './socket.js';
import type { DeclaredHost, HostStore } from './state.js';
import { urlStatus_get } from '../chris/outside.js';
import { sshOption_write } from '../vm/quoting.js';
import { sshRemote_make, type RemoteAnswer } from '../vm/remote.js';

/**
 * How hosts are reached: the seam tests and the fake cloud fill.
 *
 * @example
 * ```ts
 * const reach: HostReach = { refusal_get: () => null, ssh_run, socket_get, sockets: [], status_get: async () => 200 };
 * ```
 */
export interface HostReach {
  /** Why hosts may not be read from this session, or null when they may. */
  readonly refusal_get: () => string | null;
  /** Runs the probe script on a host over ssh, the script on stdin. */
  readonly ssh_run: (host: DeclaredHost, script: string) => Promise<RemoteAnswer>;
  /** GETs a path from a container engine's API socket on this host. */
  readonly socket_get: (socket: string, path: string) => Promise<SocketAnswer>;
  /** The local engine sockets, in the order they are tried. */
  readonly sockets: ReadonlyArray<EngineSocket>;
  /** The HTTP status a URL answers with, or null when nothing answers. */
  readonly status_get: (url: string) => Promise<number | null>;
}

/** The address the local host's CUBEs are reached at. */
export const LOCAL_ADDRESS: string = 'localhost';

/** How long a host over ssh has to answer the whole probe, in milliseconds. */
const SSH_WAIT_MS: number = 20_000;

/**
 * The probe a host over ssh runs: the first of docker and podman that lists
 * its containers says so on a header line, its version, then its listing;
 * one present that would not list (no permission, no daemon) says why.
 */
export const PROBE_SCRIPT: string = [
  'listing() { if [ "$1" = docker ]; then docker ps --format \'{{json .}}\'; else podman ps --format json; fi; }',
  'version() { if [ "$1" = docker ]; then docker version --format \'{{.Server.Version}}\'; else podman version --format \'{{.Client.Version}}\'; fi; }',
  'for engine in docker podman; do',
  '  command -v "$engine" >/dev/null 2>&1 || continue',
  '  if listed=$(listing "$engine" 2>&1); then',
  `    printf '${PROBE_ENGINE} %s %s\\n' "$engine" "$(version "$engine" 2>/dev/null)"`,
  '    printf \'%s\\n\' "$listed"',
  '    exit 0',
  '  fi',
  `  printf '${PROBE_REFUSED} %s %s\\n' "$engine" "$(printf '%s\\n' "$listed" | head -n 1)"`,
  'done',
  `printf '${PROBE_ENGINE} none\\n'`,
  '',
].join('\n');

/**
 * What reading a host's engine found: whether the host answered, and the probe's answer.
 */
interface EngineRead {
  /** Whether the host answered at all. */
  readonly reachable: boolean;
  /** The engine's answer; its `why` says why the host or its engine was not read. */
  readonly answer: ProbeAnswer;
}

/**
 * A host over ssh, read with the probe script.
 *
 * @param host - The host.
 * @param reach - How it is reached.
 * @returns What it answered; exit 255 with no header is ssh's own failure, the host not reached.
 */
async function sshEngine_read(host: DeclaredHost, reach: HostReach): Promise<EngineRead> {
  const answer: RemoteAnswer = await reach.ssh_run(host, PROBE_SCRIPT);
  if (!answer.stdout.includes(PROBE_ENGINE)) {
    const said: string = answer.stderr.trim().split('\n').at(-1) ?? '';
    return { reachable: false, answer: { engine: null, why: said !== '' ? said : `ssh exited ${String(answer.code)}`, containers: [] } };
  }
  return { reachable: true, answer: probeAnswer_parse(answer.stdout) };
}

/**
 * The local host's engine, read on its API socket: the first socket that answers.
 *
 * @param reach - How it is reached.
 * @returns What it answered; the local host is always reached.
 */
async function localEngine_read(reach: HostReach): Promise<EngineRead> {
  const refused: string[] = [];
  for (const socket of reach.sockets) {
    const version: SocketAnswer = await reach.socket_get(socket.path, '/version');
    if ('error' in version || version.status !== 200) {
      refused.push(`${socket.engine} (${socket.path}): ${'error' in version ? version.error : `answered ${String(version.status)}`}`);
      continue;
    }
    const listing: SocketAnswer = await reach.socket_get(socket.path, '/containers/json');
    const said: unknown = 'error' in listing ? null : json_try(listing.body);
    return { reachable: true, answer: { engine: { name: socket.engine, version: versionField_read(json_try(version.body)) }, why: null, containers: engineApi_parse(said) } };
  }
  return { reachable: true, answer: { engine: null, why: refused.length > 0 ? refused.join('; ') : 'no docker or podman socket to read', containers: [] } };
}

/**
 * The engine's version from its `/version` answer.
 *
 * @param value - The parsed body.
 * @returns Its `Version`, or null.
 */
function versionField_read(value: unknown): string | null {
  const version: unknown = typeof value === 'object' && value !== null && 'Version' in value ? value.Version : null;
  return typeof version === 'string' ? version : null;
}

/**
 * An address as a URL's host: an IPv6 address in brackets.
 *
 * @param address - The address.
 * @returns It, for a URL.
 */
function urlHost_make(address: string): string {
  return address.includes(':') ? `[${address}]` : address;
}

/**
 * One host as its record alone says it, before it is read.
 *
 * @param host - The host.
 * @returns Its summary, `read` null.
 *
 * @example
 * ```ts
 * hostRecordSummary_make(host); // { name: 'titan', reach: 'ssh', address: 'titan.example.org', read: null, reachable: null, … }
 * ```
 */
export function hostRecordSummary_make(host: DeclaredHost): HostSummary {
  return {
    name: host.name, reach: host.spec.reach, address: host.spec.address ?? LOCAL_ADDRESS, user: host.spec.user ?? null, key: host.spec.key ?? null,
    declared: host.declared, read: null, reachable: null, why: null, engine: null, cubes: [],
  };
}

/**
 * A CUBE found on a host, asked over HTTP at its address with no credential.
 *
 * @param host - The host's summary.
 * @param cube - The CUBE, as its engine lists it.
 * @param reach - How it is asked.
 * @returns It, found and read-only.
 */
async function foundCube_read(host: HostSummary, cube: EngineCube, reach: HostReach): Promise<FoundCube> {
  const url: string | null = cube.port === null ? null : `http://${urlHost_make(host.address)}:${String(cube.port)}/api/v1/`;
  const status: number | null = url === null ? null : await reach.status_get(url);
  return { host: host.name, container: cube.container, image: cube.image, version: cube.version, port: cube.port, url, status, up: status !== null, origin: 'found' };
}

/**
 * One host, read now: whether it answers, its engine, and each CUBE running there, asked at its address.
 *
 * @param host - The host.
 * @param reach - How it is reached.
 * @param now - When it is read.
 * @returns Its summary; a session that may not read hosts says why, read null.
 *
 * @example
 * ```ts
 * const summary: HostSummary = await hostSummary_read(host, reach, new Date());
 * ```
 */
export async function hostSummary_read(host: DeclaredHost, reach: HostReach, now: Date): Promise<HostSummary> {
  const record: HostSummary = hostRecordSummary_make(host);
  const refused: string | null = reach.refusal_get();
  if (refused !== null) return { ...record, why: refused };
  const read: EngineRead = host.spec.reach === 'local' ? await localEngine_read(reach) : await sshEngine_read(host, reach);
  const summary: HostSummary = { ...record, read: now.toISOString(), reachable: read.reachable, why: read.answer.why, engine: read.answer.engine === null ? null : { ...read.answer.engine } };
  const cubes: FoundCube[] = await Promise.all(cubes_find(read.answer.containers).map((cube: EngineCube): Promise<FoundCube> => foundCube_read(summary, cube, reach)));
  return { ...summary, cubes };
}

/**
 * Every host, read now, side by side.
 *
 * @param hosts - The hosts.
 * @param reach - How they are reached.
 * @returns Their summaries, in the order given.
 *
 * @example
 * ```ts
 * const summaries: HostSummary[] = await hostSummaries_read(store.hosts_list(), reach);
 * ```
 */
export function hostSummaries_read(hosts: ReadonlyArray<DeclaredHost>, reach: HostReach): Promise<HostSummary[]> {
  const now: Date = new Date();
  return Promise.all(hosts.map((host: DeclaredHost): Promise<HostSummary> => hostSummary_read(host, reach, now)));
}

/**
 * `ssh`'s arguments that reach a declared host: batch mode (added by the
 * remote), the key it names and no other, its host key learned once and kept
 * in its folder.
 *
 * @param hosts - The hosts kept, for the folder.
 * @param host - The host.
 * @returns The arguments, the destination last.
 *
 * @example
 * ```ts
 * sshHostArgs_build(hosts, host); // ['-o', 'StrictHostKeyChecking=accept-new', '-o', 'UserKnownHostsFile=…', 'rudolph@titan.example.org']
 * ```
 */
export function sshHostArgs_build(hosts: HostStore, host: DeclaredHost): string[] {
  const key: string[] = host.spec.key === undefined ? [] : ['-o', sshOption_write('IdentityFile', host.spec.key), '-o', 'IdentitiesOnly=yes'];
  return ['-o', 'StrictHostKeyChecking=accept-new', '-o', sshOption_write('UserKnownHostsFile', hosts.knownHosts_derive(host.name)), ...key, `${host.spec.user ?? ''}@${host.spec.address ?? ''}`];
}

/**
 * The real reach: ssh for a host over ssh, the engine's socket for the local
 * host, HTTP for a CUBE; asked only when the session may start programs on
 * its host.
 *
 * @param hosts - The hosts kept.
 * @returns The reach.
 *
 * @example
 * ```ts
 * const reach: HostReach = hostReach_default(hosts);
 * ```
 */
export function hostReach_default(hosts: HostStore): HostReach {
  return {
    refusal_get: (): string | null => hostProcess_refusal('host status (ssh, the local container engine)'),
    ssh_run: (host: DeclaredHost, script: string): Promise<RemoteAnswer> => sshRemote_make(sshHostArgs_build(hosts, host), AbortSignal.timeout(SSH_WAIT_MS)).run('sh -s', script),
    socket_get: (socket: string, path: string): Promise<SocketAnswer> => engineSocket_get(socket, path),
    sockets: engineSockets_derive(process.env),
    status_get: (url: string): Promise<number | null> => urlStatus_get(url),
  };
}

