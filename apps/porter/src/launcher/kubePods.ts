/**
 * @file The Kubernetes API as the berth launcher speaks it, from inside its
 * own pod: its one namespace's pods made, read and deleted, a pod's log
 * followed, and a command run in a pod with its input on stdin, so a token
 * handed to a berth is never a command line, an environment variable or an
 * object the cluster stores.
 *
 * The pod's service account is read at each call, since the cluster renews it.
 *
 * Key components:
 * - `KubePods`: what the launcher calls; a test gives its own.
 * - `KubePodsApi`: it, over HTTPS and a WebSocket.
 * - `execFrame_take`: one frame of a command's stream.
 *
 * Typical usage:
 * ```ts
 * const pods: KubePods = new KubePodsApi(kubeReach_read());
 * const answer: KubeAnswer = await pods.api_call('GET', '/pods');
 * ```
 *
 * Dependencies: `ws`, for the command's stream.
 *
 * @module
 */

import { readFileSync } from 'node:fs';
import type { ClientRequest, IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';

import { WebSocket } from 'ws';

import type { ExecAnswer, LogFollow, LogLineSink } from './docker.js';

/** Where a pod finds its service account. */
const ACCOUNT_DIR: string = '/var/run/secrets/kubernetes.io/serviceaccount';

/** How long the API has for one call, in ms. */
const CALL_MS: number = 30_000;

/** The stream protocol a command is run over: a byte naming the channel, then its data. */
const EXEC_PROTOCOL: string = 'v4.channel.k8s.io';

/** The channels of a command's stream. */
const CHANNEL = { stdin: 0, stdout: 1, stderr: 2, status: 3 } as const;

/**
 * The API's answer: its status and its parsed body (null when empty, the text when not JSON).
 *
 * @example
 * ```ts
 * const answer: KubeAnswer = { status: 200, body: { kind: 'Pod' } };
 * ```
 */
export interface KubeAnswer {
  /** The HTTP status; 0 when none came. */
  readonly status: number;
  /** The body. */
  readonly body: unknown;
}

/**
 * How the launcher reaches the API.
 *
 * @example
 * ```ts
 * const reach: KubeReach = kubeReach_read();
 * ```
 */
export interface KubeReach {
  /** The API's address. */
  readonly server: string;
  /** The authority its certificate is signed by, PEM. */
  readonly ca: string;
  /** The namespace the berths are in. */
  readonly namespace: string;
  /** Reads the service account's token as it stands now. */
  readonly token_read: () => string;
}

/**
 * The launcher's namespace, as it acts in it.
 *
 * @example
 * ```ts
 * const pods: KubePods = new KubePodsApi(kubeReach_read());
 * ```
 */
export interface KubePods {
  /** One call under the namespace (`/pods`, `/pods/<name>`). */
  api_call(method: string, path: string, body?: unknown): Promise<KubeAnswer>;
  /** One read of the pods' usage, as the cluster's metrics give it. */
  usage_read(pod: string): Promise<KubeAnswer>;
  /** Runs a command in a pod's container, one line on its stdin. */
  command_run(pod: string, container: string, cmd: ReadonlyArray<string>, stdinLine: string | null): Promise<ExecAnswer>;
  /** Follows a pod's log, from its first line or from now. */
  logs_follow(pod: string, container: string, fromStart: boolean, onLine: LogLineSink): LogFollow;
}

/**
 * How a pod reaches its cluster's API, from its service account.
 *
 * @param env - The environment; the process's by default.
 * @param folder - Where the service account is mounted.
 * @returns The reach.
 * @throws {Error} Outside a pod, or in one with no service account.
 *
 * @example
 * ```ts
 * kubeReach_read().namespace; // 'chris-berths'
 * ```
 */
export function kubeReach_read(env: NodeJS.ProcessEnv = process.env, folder: string = ACCOUNT_DIR): KubeReach {
  const host: string | undefined = env['KUBERNETES_SERVICE_HOST'];
  if (host === undefined || host === '') throw new Error('berths as pods need a launcher in a pod: KUBERNETES_SERVICE_HOST is not set');
  const port: string = env['KUBERNETES_SERVICE_PORT'] ?? '443';
  return {
    server: `https://${host.includes(':') ? `[${host}]` : host}:${port}`,
    ca: readFileSync(`${folder}/ca.crt`, 'utf-8'),
    namespace: readFileSync(`${folder}/namespace`, 'utf-8').trim(),
    token_read: (): string => readFileSync(`${folder}/token`, 'utf-8').trim(),
  };
}

/**
 * What a command has said so far.
 *
 * @example
 * ```ts
 * const heard: ExecHeard = { stdout: [], stderr: [], code: null };
 * ```
 */
export interface ExecHeard {
  /** Its stdout. */
  stdout: Buffer[];
  /** Its stderr. */
  stderr: Buffer[];
  /** Its exit code, once the API said how it ended. */
  code: number | null;
}

/**
 * The exit code in the API's last word on a command: a Status, `Success`, or
 * a `NonZeroExitCode` failure whose cause carries the code.
 *
 * @param text - The Status, as JSON.
 * @returns The code; 1 for a failure that names none.
 *
 * @example
 * ```ts
 * exitCode_parse('{"status":"Success"}'); // 0
 * ```
 */
export function exitCode_parse(text: string): number {
  try {
    const said = JSON.parse(text) as { /** `Success` or `Failure`. */ status?: string; /** Why. */ details?: { /** Each cause. */ causes?: Array<{ /** Its kind. */ reason?: string; /** Its value. */ message?: string }> } };
    if (said.status === 'Success') return 0;
    const code: number = Number(said.details?.causes?.find((one): boolean => one.reason === 'ExitCode')?.message);
    return Number.isInteger(code) && code > 0 ? code : 1;
  } catch {
    return 1;
  }
}

/**
 * Takes one frame of a command's stream: a byte naming the channel, then its data.
 *
 * @param heard - What was heard so far, added to.
 * @param frame - The frame.
 *
 * @example
 * ```ts
 * execFrame_take(heard, Buffer.from([1, 104, 105])); // heard.stdout holds 'hi'
 * ```
 */
export function execFrame_take(heard: ExecHeard, frame: Buffer): void {
  const data: Buffer = frame.subarray(1);
  if (frame[0] === CHANNEL.stdout) heard.stdout.push(data);
  else if (frame[0] === CHANNEL.stderr) heard.stderr.push(data);
  else if (frame[0] === CHANNEL.status) heard.code = exitCode_parse(data.toString('utf-8'));
}

/**
 * A body's text as the API answered it.
 *
 * @param text - The text.
 * @returns Its JSON, null when empty, else the text.
 */
function body_parse(text: string): unknown {
  if (text === '') return null;
  try { return JSON.parse(text); } catch { return text; }
}

/**
 * The API over HTTPS, as the pod's service account.
 *
 * @example
 * ```ts
 * await new KubePodsApi(kubeReach_read()).api_call('GET', '/pods');
 * ```
 */
export class KubePodsApi implements KubePods {
  private readonly reach: KubeReach;
  /** The namespace's path. */
  private readonly root: string;

  /**
   * @param reach - How it is reached.
   */
  constructor(reach: KubeReach) {
    this.reach = reach;
    this.root = `/api/v1/namespaces/${reach.namespace}`;
  }

  /** @inheritdoc */
  public api_call(method: string, path: string, body?: unknown): Promise<KubeAnswer> {
    return this.answer_take(method, `${this.root}${path}`, body);
  }

  /** @inheritdoc */
  public usage_read(pod: string): Promise<KubeAnswer> {
    return this.answer_take('GET', `/apis/metrics.k8s.io/v1beta1/namespaces/${this.reach.namespace}/pods/${pod}`);
  }

  /**
   * One call, whole.
   *
   * @param method - The method.
   * @param path - The path, from the server's root.
   * @param body - A JSON body, or none.
   * @returns The answer.
   */
  private answer_take(method: string, path: string, body?: unknown): Promise<KubeAnswer> {
    const payload: string | null = body === undefined ? null : JSON.stringify(body);
    return new Promise((resolve: (answer: KubeAnswer) => void, reject: (error: Error) => void): void => {
      const req: ClientRequest = httpsRequest(new URL(path, this.reach.server), {
        method, ca: this.reach.ca, timeout: CALL_MS,
        headers: { ...this.headers_make(), ...(payload === null ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }) },
      }, (res: IncomingMessage): void => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer): void => { chunks.push(chunk); });
        res.on('error', reject);
        res.on('end', (): void => { resolve({ status: res.statusCode ?? 0, body: body_parse(Buffer.concat(chunks).toString('utf-8')) }); });
      });
      req.on('timeout', (): void => { req.destroy(new Error(`the cluster's API did not answer ${method} ${path} in ${String(CALL_MS / 1000)} s`)); });
      req.on('error', reject);
      req.end(payload ?? undefined);
    });
  }

  /**
   * What every call carries: who asks.
   *
   * @returns The headers.
   */
  private headers_make(): Record<string, string> {
    return { accept: 'application/json, */*', authorization: `Bearer ${this.reach.token_read()}` };
  }

  /** @inheritdoc */
  public command_run(pod: string, container: string, cmd: ReadonlyArray<string>, stdinLine: string | null): Promise<ExecAnswer> {
    const query: URLSearchParams = new URLSearchParams({ container, stdout: 'true', stderr: 'true', ...(stdinLine === null ? {} : { stdin: 'true' }) });
    for (const word of cmd) query.append('command', word);
    const url: string = `${this.reach.server.replace(/^http/, 'ws')}${this.root}/pods/${pod}/exec?${query.toString()}`;
    return new Promise((resolve: (answer: ExecAnswer) => void, reject: (error: Error) => void): void => {
      const heard: ExecHeard = { stdout: [], stderr: [], code: null };
      const socket: WebSocket = new WebSocket(url, EXEC_PROTOCOL, { ca: this.reach.ca, headers: this.headers_make(), handshakeTimeout: CALL_MS });
      const late: NodeJS.Timeout = setTimeout((): void => { socket.terminate(); reject(new Error(`the command in ${pod} did not end in ${String(CALL_MS / 1000)} s`)); }, CALL_MS);
      socket.on('open', (): void => { if (stdinLine !== null) socket.send(Buffer.concat([Buffer.from([CHANNEL.stdin]), Buffer.from(`${stdinLine}\n`)])); });
      socket.on('message', (data: Buffer): void => { execFrame_take(heard, data); });
      // The refusal of an upgrade is said by its status alone: its body may quote the address asked.
      socket.on('error', (error: Error): void => { clearTimeout(late); reject(error); });
      socket.on('close', (): void => {
        clearTimeout(late);
        if (heard.code === null) { reject(new Error(`the command in ${pod} broke off before it ended`)); return; }
        resolve({ code: heard.code, stdout: Buffer.concat(heard.stdout).toString('utf-8'), stderr: Buffer.concat(heard.stderr).toString('utf-8') });
      });
    });
  }

  /** @inheritdoc */
  public logs_follow(pod: string, container: string, fromStart: boolean, onLine: LogLineSink): LogFollow {
    let settled_mark: () => void = (): void => undefined;
    const ended: Promise<void> = new Promise((resolve: () => void): void => { settled_mark = resolve; });
    const path: string = `${this.root}/pods/${pod}/log?follow=true&container=${container}${fromStart ? '' : '&sinceSeconds=1'}`;
    const req: ClientRequest = httpsRequest(new URL(path, this.reach.server), { ca: this.reach.ca, headers: this.headers_make() }, (res: IncomingMessage): void => {
      if (res.statusCode !== 200) { res.resume(); settled_mark(); return; }
      let partial: string = '';
      res.setEncoding('utf-8');
      res.on('data', (text: string): void => {
        const lines: string[] = (partial + text).split('\n');
        partial = lines.pop() ?? '';
        for (const line of lines) onLine(line.replace(/\r$/, ''), 'out');
      });
      res.on('close', (): void => { if (partial !== '') onLine(partial, 'out'); settled_mark(); });
      res.on('error', settled_mark);
    });
    req.on('error', settled_mark);
    req.end();
    return { stop: (): void => { req.destroy(); settled_mark(); }, ended };
  }
}
