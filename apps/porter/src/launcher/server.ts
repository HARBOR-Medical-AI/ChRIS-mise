/**
 * @file The berth launcher's API, for porter alone: local (a unix socket, or
 * loopback), every call carrying the secret both read from one file. It is
 * exactly start, stop and status of the berth for an identity; the launcher
 * fixes everything else.
 *
 *   POST /berths/start   {user, uid, gid, cubeUrl, token, cohort?}  → the berth, running
 *   POST /berths/start?follow=lines                        → the berth's log as it boots, then the answer (NDJSON)
 *   POST /berths/stop    {user, cubeUrl, restart?}         → {stopped}
 *   GET  /berths/status  [?user=…&cubeUrl=…]               → {berths: […]}
 *   GET  /berths/access?cubeUrl=…                          → {berths: […]}, each person's berth or kept home with its usage
 *
 * A start asked with `?follow=lines` is answered 200 at once with
 * `application/x-ndjson`: one `{"line", "channel"}` object a line of the
 * berth's log while it is waited for (its attach token taken out), then
 * `{"answer": {"status", "body"}}`, the answer a plain start gives. A porter
 * that does not ask gets the plain answer, as a launcher that does not know
 * the query gives it.
 *
 * @module
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { BerthKeeper } from './keeper.js';
import { BerthRefusal, cohort_refusal, type BerthAsk, type BerthState } from './launcher.js';

const startSchema = z.object({
  user: z.string().min(1),
  uid: z.number().int(),
  gid: z.number().int(),
  cubeUrl: z.string().min(1),
  token: z.string().min(1).nullable(),
  cohort: z.number().nullable().optional(),
}).strict();

const stopSchema = z.object({ user: z.string().min(1), cubeUrl: z.string().min(1), restart: z.boolean().optional() }).strict();

/**
 * Whether a request carries the secret, compared in constant time.
 *
 * @param header - Its `Authorization` header.
 * @param secret - The secret.
 * @returns True when it is `Bearer <secret>`.
 */
export function secret_matches(header: string | undefined, secret: string): boolean {
  if (header === undefined || !header.startsWith('Bearer ')) return false;
  const given: Buffer = Buffer.from(header.slice('Bearer '.length), 'utf-8');
  const held: Buffer = Buffer.from(secret, 'utf-8');
  return given.length === held.length && timingSafeEqual(given, held);
}

/**
 * A berth as the API answers it.
 *
 * @param berth - The berth.
 * @returns Its fields.
 */
function berth_render(berth: BerthState): Record<string, unknown> {
  return { identity: berth.identity, user: berth.user, state: berth.state, url: berth.url, token: berth.token, container: berth.container, cohort: berth.cohort, ...(berth.unread === undefined ? {} : { unread: berth.unread }) };
}

/**
 * A request's JSON body.
 *
 * @param req - The request.
 * @returns The parsed body.
 */
function body_read(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve: (value: unknown) => void, reject: (error: Error) => void): void => {
    const chunks: Buffer[] = [];
    let size: number = 0;
    req.on('data', (chunk: Buffer): void => {
      size += chunk.length;
      if (size > 64 * 1024) { reject(new BerthRefusal(413, 'the ask is too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', (): void => {
      try { resolve(chunks.length === 0 ? {} : JSON.parse(Buffer.concat(chunks).toString('utf-8'))); } catch { reject(new BerthRefusal(400, 'the ask is not JSON')); }
    });
    req.on('error', reject);
  });
}

/**
 * A start answered as the berth boots: its log a line at a time, then the answer.
 *
 * @param launcher - The launcher.
 * @param ask - The start.
 * @param res - The response, taken over here.
 * @param log - One line per act.
 */
async function start_follow(launcher: BerthKeeper, ask: BerthAsk, res: ServerResponse, log: (line: string) => void): Promise<void> {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  const send = (body: unknown): void => { if (!res.writableEnded) res.write(`${JSON.stringify(body)}\n`); };
  try {
    const berth: BerthState = await launcher.berth_start(ask, (line: string, channel: 'out' | 'err'): void => { send({ line, channel }); });
    log(`${berth.user}: berth running at ${berth.url ?? '?'} (cohort ${berth.cohort})`);
    send({ answer: { status: 200, body: berth_render(berth) } });
  } catch (error: unknown) {
    const status: number = error instanceof BerthRefusal ? error.status : 500;
    const message: string = error instanceof Error ? error.message : String(error);
    log(`refused: ${message}`);
    send({ answer: { status, body: { error: message } } });
  }
  res.end();
}

/**
 * Writes a JSON response with `status` and `body`.
 *
 * @param res - HTTP response.
 * @param status - HTTP status code.
 * @param body - JSON-serializable body.
 */
function jsonAnswer_write(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/**
 * Handles `POST /berths/start`.
 *
 * @param launcher - Berth launcher.
 * @param req - Incoming HTTP request.
 * @param res - HTTP response.
 * @param url - Parsed request URL.
 * @param log - Line logger.
 */
async function startRoute_handle(
  launcher: BerthKeeper,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  log: (line: string) => void,
): Promise<void> {
  const ask = startSchema.safeParse(await body_read(req));
  if (!ask.success) throw new BerthRefusal(400, 'start wants {user, uid, gid, cubeUrl, token} and at most a cohort');
  const cohortRefused: BerthRefusal | null = cohort_refusal(ask.data.cohort);
  if (cohortRefused !== null) throw cohortRefused;
  if (url.searchParams.get('follow') === 'lines') { await start_follow(launcher, ask.data, res, log); return; }
  const berth: BerthState = await launcher.berth_start(ask.data);
  log(`${berth.user}: berth running at ${berth.url ?? '?'} (cohort ${berth.cohort})`);
  jsonAnswer_write(res, 200, berth_render(berth));
}

/**
 * Handles `POST /berths/stop`.
 *
 * @param launcher - Berth launcher.
 * @param req - Incoming HTTP request.
 * @param res - HTTP response.
 * @param log - Line logger.
 */
async function stopRoute_handle(
  launcher: BerthKeeper,
  req: IncomingMessage,
  res: ServerResponse,
  log: (line: string) => void,
): Promise<void> {
  const ask = stopSchema.safeParse(await body_read(req));
  if (!ask.success) throw new BerthRefusal(400, 'stop wants {user, cubeUrl} and at most restart');
  const stopped: boolean = await launcher.berth_stop(ask.data.user, ask.data.cubeUrl, ask.data.restart === true);
  log(`${ask.data.user}: berth ${stopped ? 'stopped; its volumes kept' : 'was not running'}`);
  jsonAnswer_write(res, 200, { stopped });
}

/**
 * Handles `GET /berths/status`.
 *
 * @param launcher - Berth launcher.
 * @param res - HTTP response.
 * @param url - Parsed request URL.
 */
async function statusRoute_handle(
  launcher: BerthKeeper,
  res: ServerResponse,
  url: URL,
): Promise<void> {
  const user: string | null = url.searchParams.get('user');
  const cubeUrl: string | null = url.searchParams.get('cubeUrl');
  const berths: BerthState[] = await launcher.berths_read(user !== null && cubeUrl !== null ? { user, cubeUrl } : null);
  jsonAnswer_write(res, 200, { berths: berths.map(berth_render), capacity: await launcher.capacity_get() });
}

/**
 * Validates and returns the `cubeUrl` query parameter for `GET /berths/access`.
 *
 * @param url - Parsed request URL.
 * @returns Non-empty `cubeUrl` query parameter.
 * @throws {BerthRefusal} Synchronously when `cubeUrl` is missing or empty.
 */
function accessCubeUrl_require(url: URL): string {
  const cubeUrl: string | null = url.searchParams.get('cubeUrl');
  if (cubeUrl === null || cubeUrl === '') throw new BerthRefusal(400, 'access wants ?cubeUrl=<the CUBE whose people are read>');
  return cubeUrl;
}

/**
 * Dispatches and settles a single authenticated launcher HTTP request.
 *
 * @param launcher - Berth launcher.
 * @param req - Incoming HTTP request.
 * @param res - HTTP response.
 * @param url - Parsed request URL.
 * @param log - Line logger.
 */
async function launcherRequest_dispatch(
  launcher: BerthKeeper,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  log: (line: string) => void,
): Promise<void> {
  try {
    const key: string = `${req.method ?? ''} ${url.pathname}`;
    if (key === 'POST /berths/start') { await startRoute_handle(launcher, req, res, url, log); return; }
    if (key === 'POST /berths/stop') { await stopRoute_handle(launcher, req, res, log); return; }
    if (key === 'GET /berths/status') { await statusRoute_handle(launcher, res, url); return; }
    if (key === 'GET /berths/access') {
      const cubeUrl: string = accessCubeUrl_require(url);
      jsonAnswer_write(res, 200, { berths: await launcher.access_read(cubeUrl) });
      return;
    }
    jsonAnswer_write(res, 404, { error: 'the launcher knows start, stop, status and access' });
  } catch (error: unknown) {
    const status: number = error instanceof BerthRefusal ? error.status : 500;
    const message: string = error instanceof Error ? error.message : String(error);
    log(`refused: ${message}`);
    jsonAnswer_write(res, status, { error: message });
  }
}

/**
 * The launcher's API server.
 *
 * @param launcher - The launcher.
 * @param secret - What every call carries.
 * @param log - One line per act.
 * @returns The server, not yet listening.
 */
export function launcherServer_create(launcher: BerthKeeper, secret: string, log: (line: string) => void = (): void => undefined): Server {
  return createServer((req: IncomingMessage, res: ServerResponse): void => {
    if (!secret_matches(req.headers.authorization, secret)) {
      jsonAnswer_write(res, 401, { error: 'the launcher answers porter alone' });
      return;
    }
    const url: URL = new URL(req.url ?? '/', 'http://launcher');
    void launcherRequest_dispatch(launcher, req, res, url, log);
  });
}
