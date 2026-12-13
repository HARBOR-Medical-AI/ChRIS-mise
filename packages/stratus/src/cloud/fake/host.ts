/**
 * @file Fake hosts, for tests and for `stratus --fake`: a reach that answers
 * a declared host's probe as a lab box running miniChRIS would, over "ssh"
 * (Docker, CUBE and its worker) and on the local engine's "socket" (Podman,
 * CUBE alone), with no ssh, no socket and no network. A host whose address
 * names it unreachable (`unreachable.example.org`) does not answer.
 *
 * Key components:
 * - hostReach_fake: the reach.
 * - FAKE_CUBE_IMAGE: the CUBE every fake host runs.
 *
 * Typical usage:
 * ```ts
 * const made = stratusBackend_make({ driver, hostReach: hostReach_fake() });
 * ```
 *
 * Dependencies: the probe's seam (`host/probe.ts`) and its header words (`host/engine.ts`).
 *
 * @module
 */
import { PROBE_ENGINE } from '../../host/engine.js';
import type { HostReach } from '../../host/probe.js';
import type { SocketAnswer } from '../../host/socket.js';
import type { DeclaredHost } from '../../host/state.js';
import type { RemoteAnswer } from '../../vm/remote.js';

/** The CUBE every fake host runs. */
export const FAKE_CUBE_IMAGE: string = 'fnndsc/cube:6.11.0';

/** What every fake CUBE answers. */
const FAKE_STATUS: number = 200;

/** The fake local engine's sockets: Docker's is not there, Podman's answers. */
const FAKE_SOCKETS = { docker: '/fake/docker.sock', podman: '/fake/podman.sock' } as const;

/** What `docker ps --format '{{json .}}'` prints on a fake lab box: CUBE's API, its worker and its database. */
const FAKE_DOCKER_PS: string = [
  `{"Command":"\\"/usr/local/bin/uvicorn …\\"","Image":"${FAKE_CUBE_IMAGE}","Names":"minichris-chris-1","Ports":"0.0.0.0:8000->8000/tcp, [::]:8000->8000/tcp","State":"running"}`,
  `{"Command":"\\"celery -A core work…\\"","Image":"${FAKE_CUBE_IMAGE}","Names":"minichris-worker-1","Ports":"","State":"running"}`,
  '{"Command":"\\"docker-entrypoint.s…\\"","Image":"postgres:16","Names":"minichris-db-1","Ports":"5432/tcp","State":"running"}',
].join('\n');

/** What the local Podman's API lists. */
const FAKE_API_CONTAINERS: string = `[{"Names":["/chris"],"Image":"docker.io/${FAKE_CUBE_IMAGE}","Command":"uvicorn config.asgi:application","Ports":[{"IP":"0.0.0.0","PrivatePort":8000,"PublicPort":8010,"Type":"tcp"}],"State":"running"}]`;

/**
 * A fake host's answer to the probe over ssh.
 *
 * @param host - The host.
 * @returns What ssh would carry back.
 */
function fakeSsh_run(host: DeclaredHost): Promise<RemoteAnswer> {
  const address: string = host.spec.address ?? '';
  if (address.includes('unreachable')) return Promise.resolve({ code: 255, stdout: '', stderr: `ssh: connect to host ${address} port 22: Connection timed out\n` });
  return Promise.resolve({ code: 0, stdout: `${PROBE_ENGINE} docker 27.3.1\n${FAKE_DOCKER_PS}\n`, stderr: '' });
}

/**
 * The fake local engine's socket: Podman's answers, Docker's is not there.
 *
 * @param socket - The socket.
 * @param path - The API path.
 * @returns Its answer.
 */
function fakeSocket_get(socket: string, path: string): Promise<SocketAnswer> {
  if (socket !== FAKE_SOCKETS.podman) return Promise.resolve({ error: 'ENOENT' });
  return Promise.resolve(path === '/version' ? { status: 200, body: '{"Version":"5.2.0"}' } : { status: 200, body: FAKE_API_CONTAINERS });
}

/**
 * The fake reach: every declared host answers but an unreachable one, and every CUBE answers 200.
 *
 * @returns The reach.
 *
 * @example
 * ```ts
 * const reach: HostReach = hostReach_fake();
 * ```
 */
export function hostReach_fake(): HostReach {
  return {
    refusal_get: (): string | null => null,
    ssh_run: (host: DeclaredHost): Promise<RemoteAnswer> => fakeSsh_run(host),
    socket_get: (socket: string, path: string): Promise<SocketAnswer> => fakeSocket_get(socket, path),
    sockets: [{ engine: 'docker', path: FAKE_SOCKETS.docker }, { engine: 'podman', path: FAKE_SOCKETS.podman }],
    status_get: (): Promise<number | null> => Promise.resolve(FAKE_STATUS),
  };
}
