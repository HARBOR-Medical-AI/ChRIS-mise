/**
 * @file The local container engine's API socket: where Docker and Podman
 * answer their API on this host, and one read-only GET of it. Reading the
 * socket starts no program; what may read it is the probe's to ask
 * (`host/probe.ts`, behind the session's program grant).
 *
 * Key components:
 * - EngineSocket: an engine and the socket it answers on.
 * - engineSockets_derive: the sockets to try, Docker's first.
 * - engineSocket_get: one GET, its status and body, or why it was not read.
 *
 * Typical usage:
 * ```ts
 * const answer: SocketAnswer = await engineSocket_get('/var/run/docker.sock', '/version');
 * ```
 *
 * Dependencies: Node's HTTP client over a Unix socket.
 *
 * @module
 */
import { request, type IncomingMessage } from 'node:http';

import type { EngineName } from './engine.js';

/**
 * An engine and the socket it answers its API on.
 *
 * @example
 * ```ts
 * const socket: EngineSocket = { engine: 'docker', path: '/var/run/docker.sock' };
 * ```
 */
export interface EngineSocket {
  /** The engine. */
  readonly engine: EngineName;
  /** The socket's path on this host. */
  readonly path: string;
}

/**
 * What a GET on a socket answered: its status and body, or why there was no answer.
 *
 * @example
 * ```ts
 * const answer: SocketAnswer = { status: 200, body: '{"Version":"27.3.1"}' };
 * ```
 */
export type SocketAnswer = SocketReply | SocketFault;

/** A socket's answer: its HTTP status and body. */
interface SocketReply {
  /** The HTTP status. */
  readonly status: number;
  /** The body, as text. */
  readonly body: string;
}

/** Why a socket gave no answer. */
interface SocketFault {
  /** The system's code (`ENOENT`, `EACCES`), or what stopped the read. */
  readonly error: string;
}

/** How long a socket has to answer, in milliseconds. */
const SOCKET_WAIT_MS: number = 5_000;

/** The most of a body read: an engine's listing is far smaller. */
const BODY_MOST: number = 4 * 1024 * 1024;

/**
 * The sockets to try on this host, in order: Docker's (`DOCKER_HOST` when it
 * names a Unix socket), then Podman's, rootless and then the system's.
 *
 * @param env - The environment.
 * @returns The sockets.
 *
 * @example
 * ```ts
 * engineSockets_derive({ XDG_RUNTIME_DIR: '/run/user/1000' }); // docker /var/run/docker.sock, podman /run/user/1000/podman/podman.sock, podman /run/podman/podman.sock
 * ```
 */
export function engineSockets_derive(env: NodeJS.ProcessEnv): EngineSocket[] {
  const dockerHost: string = env['DOCKER_HOST'] ?? '';
  const sockets: EngineSocket[] = [{ engine: 'docker', path: dockerHost.startsWith('unix://') ? dockerHost.slice('unix://'.length) : '/var/run/docker.sock' }];
  const runtime: string | undefined = env['XDG_RUNTIME_DIR'];
  if (runtime !== undefined && runtime !== '') sockets.push({ engine: 'podman', path: `${runtime}/podman/podman.sock` });
  sockets.push({ engine: 'podman', path: '/run/podman/podman.sock' });
  return sockets;
}

/**
 * One GET on an engine's socket.
 *
 * @param socket - The socket's path.
 * @param path - The API path (`/version`, `/containers/json`).
 * @returns The status and body, or why it was not read (the system's code, never more).
 *
 * @example
 * ```ts
 * await engineSocket_get('/var/run/docker.sock', '/containers/json'); // { status: 200, body: '[…]' }
 * await engineSocket_get('/nowhere.sock', '/version');                // { error: 'ENOENT' }
 * ```
 */
export function engineSocket_get(socket: string, path: string): Promise<SocketAnswer> {
  return new Promise((resolve: (answer: SocketAnswer) => void): void => {
    const asked = request({ socketPath: socket, path, method: 'GET', timeout: SOCKET_WAIT_MS }, (answer: IncomingMessage): void => {
      let body: string = '';
      answer.setEncoding('utf8');
      answer.on('data', (chunk: string): void => {
        body += chunk;
        if (body.length > BODY_MOST) { answer.destroy(new Error('answer too long')); }
      });
      answer.on('end', (): void => { resolve({ status: answer.statusCode ?? 0, body }); });
      answer.on('error', (error: Error): void => { resolve({ error: error.message }); });
    });
    asked.on('timeout', (): void => { asked.destroy(new Error(`no answer in ${String(SOCKET_WAIT_MS / 1000)} s`)); });
    asked.on('error', (error: NodeJS.ErrnoException): void => { resolve({ error: error.code ?? error.message }); });
    asked.end();
  });
}
