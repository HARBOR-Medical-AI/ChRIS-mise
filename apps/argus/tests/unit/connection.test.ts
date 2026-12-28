/**
 * @jest-environment jsdom
 */
/**
 * @file The connection to the session: what waited is told when it goes, the
 * page says so and attaches again in place, and a page that cannot go on is
 * loaded again.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { ANSWER_MS, ATTEMPT_MS, ConnectionWatch, QUIET_MS, type ConnectionHooks } from '../../src/app/connection.js';
import { ArgusClient, CONNECTION_LOST, type AttachInfo, type ClientHandlers } from '../../src/calypso/client.js';

/** A socket the test drives. */
class FakeSocket {
  public static made: FakeSocket[] = [];
  public onopen: (() => void) | null = null;
  public onmessage: ((event: { data: string }) => void) | null = null;
  public onclose: ((event: { reason: string; code: number }) => void) | null = null;
  public onerror: (() => void) | null = null;
  public sent: Array<Record<string, unknown>> = [];
  public closed: boolean = false;
  public constructor(public readonly url: string) { FakeSocket.made.push(this); }
  public send(text: string): void { this.sent.push(JSON.parse(text) as Record<string, unknown>); }
  public close(): void { this.closed = true; }
  /** The daemon says something. */
  public say(message: Record<string, unknown>): void { this.onmessage?.({ data: JSON.stringify(message) }); }
  /** The daemon answers the attach. */
  public ack(session: string = 's'): void { this.onopen?.(); this.say({ type: 'attached', session, protocolVersion: 1 }); }
  /** The far end goes. */
  public end(): void { this.onclose?.({ reason: '', code: 1006 }); }
}

const RealSocket = globalThis.WebSocket;
const socket_last = (): FakeSocket => FakeSocket.made[FakeSocket.made.length - 1] as FakeSocket;
const settle = async (): Promise<void> => { for (let turn = 0; turn < 8; turn++) await Promise.resolve(); };

/** A client attached over a fake socket. */
async function client_attach(handlers: ClientHandlers = {}): Promise<{ client: ArgusClient; socket: FakeSocket }> {
  const attaching = ArgusClient.session_attach('ws://127.0.0.1:9000', 'T', handlers);
  const socket: FakeSocket = socket_last();
  socket.ack();
  return { client: (await attaching).client, socket };
}

beforeEach((): void => { globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket; });
afterEach((): void => { globalThis.WebSocket = RealSocket; FakeSocket.made = []; document.body.innerHTML = ''; delete document.body.dataset['connection']; jest.useRealTimers(); });

describe('a client whose connection goes', () => {
  it('tells every line and completion that waited that no answer will come, and the page once', async () => {
    let closed: number = 0;
    const { client, socket } = await client_attach({ close_handle: (): void => { closed++; } });
    const line = client.line_execute('cluster status', { silent: true });
    const completion = client.line_complete('cl');
    const raise = client.elevate('secret');
    socket.end();
    await expect(line).rejects.toThrow(CONNECTION_LOST);
    await expect(completion).rejects.toThrow(CONNECTION_LOST);
    expect(await raise).toEqual({ granted: false, reason: CONNECTION_LOST });
    client.connection_drop();
    expect(closed).toBe(1);
  });

  it('refuses at once what is asked while it is gone', async () => {
    const { client, socket } = await client_attach();
    socket.end();
    const before: number = socket.sent.length;
    await expect(client.line_execute('ls')).rejects.toThrow(CONNECTION_LOST);
    await expect(client.line_complete('l')).rejects.toThrow(CONNECTION_LOST);
    expect(await client.elevate('secret')).toEqual({ granted: false, reason: CONNECTION_LOST });
    expect(socket.sent).toHaveLength(before);
  });

  it('gives up a quiet socket that never said it closed: nothing it says later is heard', async () => {
    const got: string[] = [];
    const { client, socket } = await client_attach({ output_receive: (_channel: string, chunk: string): void => { got.push(chunk); } });
    client.connection_drop();
    expect(socket.closed).toBe(true);
    socket.say({ type: 'output', id: 'x', channel: 'data', chunk: 'late' });
    expect(got).toEqual([]);
  });

  it('attaches again in place: claims and watches declared again, the session\'s past passed over, its present heard', async () => {
    const seen: string[] = [];
    const { client, socket } = await client_attach({ session_receive: (_surface: string, envelope: { rendered: string }): void => { seen.push(envelope.rendered); } } as ClientHandlers);
    client.claims_send([{ subject: 'pane' }]);
    client.watch_send('/proc/jobs/feed_1');
    client.watch_send('/proc/jobs/feed_2');
    client.unwatch_send('/proc/jobs/feed_2');
    socket.end();
    const restoring = client.connection_restore();
    const fresh: FakeSocket = socket_last();
    expect(fresh).not.toBe(socket);
    fresh.ack();
    expect((await restoring).session).toBe('s');
    expect(fresh.sent.slice(1)).toEqual([{ type: 'surfaceClaims', claims: [{ subject: 'pane' }] }, { type: 'watch', subject: '/proc/jobs/feed_1' }]);
    const session = (rendered: string): Record<string, unknown> => ({ type: 'session', surface: 'other', envelope: { status: 'ok', rendered } });
    fresh.say(session('past'));
    fresh.say({ type: 'stale', stale: false });
    fresh.say(session('present'));
    expect(seen).toEqual(['present']);
    const line = client.line_execute('ls');
    const id: unknown = fresh.sent[fresh.sent.length - 1]?.['id'];
    fresh.say({ type: 'result', id, envelopes: [] });
    expect((await line).envelopes).toEqual([]);
  });

  it('a restore given up rejects, and an answer that comes after it is not taken', async () => {
    const { client, socket } = await client_attach();
    socket.end();
    const restoring = client.connection_restore();
    const slow: FakeSocket = socket_last();
    client.restore_abandon();
    await expect(restoring).rejects.toThrow('given up');
    slow.ack();
    await expect(client.line_execute('ls')).rejects.toThrow(CONNECTION_LOST);
  });
});

/** A watch over a client the test plays, at a time the test sets. */
function watch_make(options: { unsaved?: string[]; asked?: boolean } = {}): {
  watch: ConnectionWatch; calls: string[]; tick: (ms: number) => void; hear: () => void;
  answer: (attach: Partial<AttachInfo> | null) => Promise<void>; notice: () => string;
} {
  let now: number = 1_000_000;
  jest.useFakeTimers({ now });
  const calls: string[] = [];
  let heardAt: number = now;
  let resolve: (attach: AttachInfo) => void = (): void => undefined;
  let reject: (error: Error) => void = (): void => undefined;
  const hooks: ConnectionHooks = {
    session: 's', restored_take: (): void => { calls.push('restored'); }, unsaved_list: (): string[] => options.unsaved ?? [], page_reload: (): void => { calls.push('reload'); },
  };
  const watch: ConnectionWatch = new ConnectionWatch({
    connection_drop: (): void => { calls.push('drop'); watch.lost_take(); },
    connection_restore: (): Promise<AttachInfo> => { calls.push('restore'); return new Promise((yes, no): void => { resolve = yes; reject = no; }); },
    heardAt_get: (): number => heardAt,
    line_complete: async (): Promise<never> => { calls.push('ask'); throw new Error('no'); },
    questions_stand: (): boolean => options.asked ?? false,
    restore_abandon: (): void => { calls.push('abandon'); reject(new Error('given up')); },
  }, hooks);
  return {
    watch, calls,
    tick: (ms: number): void => { for (let gone = 0; gone < ms; gone += 1000) { now += 1000; jest.setSystemTime(now); watch.clock_tick(now); } },
    hear: (): void => { heardAt = now; },
    answer: async (attach): Promise<void> => { if (attach === null) reject(new Error('refused')); else resolve({ session: 's', protocolVersion: 1, ...attach } as AttachInfo); await settle(); },
    notice: (): string => document.querySelector('.connection-lost')?.textContent ?? '',
  };
}

describe('the watch over the connection', () => {
  it('says the connection is lost over whatever is on screen, attaches again, and takes the notice down', async () => {
    const bench = watch_make();
    bench.tick(1000);
    bench.watch.lost_take();
    expect(bench.notice()).toContain('Connection lost.');
    expect(document.body.dataset['connection']).toBe('lost');
    bench.tick(1000);
    expect(bench.calls).toEqual(['restore']);
    await bench.answer({});
    expect(bench.calls).toEqual(['restore', 'restored']);
    expect(bench.notice()).toBe('');
    expect(document.body.dataset['connection']).toBeUndefined();
  });

  it('waits longer after each attempt that fails, and a press tries at once', async () => {
    const bench = watch_make();
    bench.tick(1000);
    bench.watch.lost_take();
    bench.tick(1000);
    await bench.answer(null);
    bench.tick(1000);
    expect(bench.calls).toEqual(['restore']);
    bench.tick(1000);
    expect(bench.calls).toEqual(['restore', 'restore']);
    await bench.answer(null);
    [...document.querySelectorAll('button')].find((each): boolean => each.textContent === 'try now')?.click();
    expect(bench.calls).toEqual(['restore', 'restore', 'restore']);
    await bench.answer(null);
    expect(bench.notice()).toContain('You may have to log in again.');
  });

  it('gives up an attempt that is never answered, and makes another', async () => {
    const bench = watch_make();
    bench.tick(1000);
    bench.watch.lost_take();
    bench.tick(1000 + ATTEMPT_MS);
    expect(bench.calls).toEqual(['restore', 'abandon']);
    await settle();
    bench.tick(2000);
    expect(bench.calls).toEqual(['restore', 'abandon', 'restore']);
  });

  it('asks a session that has gone quiet, keeps it when it answers, and gives it up when it does not', () => {
    const bench = watch_make();
    bench.tick(QUIET_MS);
    expect(bench.calls).toEqual(['ask']);
    bench.hear();
    bench.tick(1000);
    bench.tick(QUIET_MS);
    expect(bench.calls).toEqual(['ask', 'ask']);
    bench.tick(ANSWER_MS);
    expect(bench.calls.slice(0, 3)).toEqual(['ask', 'ask', 'drop']);
    expect(bench.notice()).toContain('Connection lost.');
  });

  it('a page that slept asks at once, and is given its time to be answered', () => {
    const bench = watch_make();
    bench.tick(1000);
    const later: number = Date.now() + 3_600_000;
    jest.setSystemTime(later);
    bench.watch.clock_tick(later);
    expect(bench.calls).toEqual(['ask']);
    bench.watch.clock_tick(later + ANSWER_MS - 5000);
    expect(bench.calls).not.toContain('drop');
  });

  it('loads the page again when the session is another one, or a question of the session\'s stood here', async () => {
    const other = watch_make();
    other.tick(1000);
    other.watch.lost_take();
    other.tick(1000);
    await other.answer({ session: 'another' });
    expect(other.calls).toEqual(['restore', 'reload']);
    const asked = watch_make({ asked: true });
    asked.tick(1000);
    asked.watch.lost_take();
    asked.tick(1000);
    await asked.answer({});
    expect(asked.calls).toEqual(['restore', 'reload']);
  });

  it('never loads the page again over unsaved edits: it says why, and leaves the press to the person', async () => {
    const bench = watch_make({ unsaved: ['/home/a.txt'] });
    bench.tick(1000);
    bench.watch.lost_take();
    bench.tick(1000);
    await bench.answer({ session: 'another' });
    expect(bench.calls).toEqual(['restore']);
    expect(bench.notice()).toContain('The session was restarted');
    [...document.querySelectorAll('button')].find((each): boolean => each.textContent === 'reload')?.click();
    expect(bench.calls).toEqual(['restore', 'reload']);
  });

  it('a daemon that said it is going is not attached to again', () => {
    const bench = watch_make();
    bench.watch.closing_take();
    bench.watch.lost_take();
    bench.tick(5000);
    expect(bench.calls).toEqual(['abandon']);
    expect(bench.notice()).toBe('');
  });
});
