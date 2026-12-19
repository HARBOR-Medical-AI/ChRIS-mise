/**
 * @file tug: porter's door in its stratus-only mode. Loopback only; a one-time pass taken for a Strict cookie; every
 * request held to tug's own loopback name and page; none of porter's ChRIS routes; the session started read-only with
 * a local door to MANAGE; a second `tug` finding the one up.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtempSync } from 'node:fs';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Berth, BootListener, BootReport, ElevationDoorInfo, SessionHost, StratusCredentials } from '../../src/host/sessionHost.js';
import { tugApp_build, type TugApp } from '../../src/tug/app.js';
import { host_isLoopback, tugArgs_parse, tugConfig_resolve, tugStateDir_resolve, type TugConfig } from '../../src/tug/config.js';
import { tugRequest_refusal } from '../../src/tug/guard.js';
import { TugPasses, TUG_PASS_MS } from '../../src/tug/pass.js';
import { tugRecord_read, tugRecord_write, tugRunning_ask } from '../../src/tug/record.js';

/** What tug asked its host to start. */
interface Begun {
  readonly identity: string;
  readonly configPath: string | null;
  readonly redhatAccount: string | null;
  readonly sshKey: string | null;
  readonly spend: boolean;
  readonly replace: boolean;
  readonly door: ElevationDoorInfo | undefined;
}

/** A host that records what tug asks of it, and answers its session as up once begun. */
class TugHost implements SessionHost {
  public begun: Begun[] = [];
  public up: Map<string, Berth> = new Map();
  async sessions_adopt(): Promise<Array<{ identity: string; berth: Berth; alive: boolean }>> { return []; }
  async find(identity: string): Promise<Berth | null> { return this.up.get(identity) ?? null; }
  async spawn(identity: string): Promise<Berth> { return { identity, url: 'ws://127.0.0.1:4444', token: 'A' }; }
  spawn_begin(): void { /* tug starts no ChRIS session */ }
  boot_follow(_identity: string, _listener: BootListener): { report: BootReport; release: () => void } | null { return null; }
  async evict(): Promise<boolean> { return true; }
  restart_begin(): undefined { return undefined; }
  stratus_begin(identity: string, creds: StratusCredentials, spend: boolean, replace: boolean, door?: ElevationDoorInfo): void {
    this.begun.push({ identity, configPath: creds.ociConfig, redhatAccount: creds.redhatAccount, sshKey: creds.sshKey, spend, replace, door });
    this.up.set(identity, { identity, url: 'ws://127.0.0.1:4444', token: 'A' });
  }
  stratus_armed(): boolean | null { return false; }
  stratus_refusal(): string | null { return null; }
}

const PORT: number = 4999;
const HOST_HEADER: string = `127.0.0.1:${String(PORT)}`;

let host: TugHost;
let tug: TugApp;
let config: TugConfig;

/**
 * A tug's facts over a fresh state folder.
 *
 * @param port - Its port.
 * @returns The facts.
 */
function config_make(port: number): TugConfig {
  return { host: '127.0.0.1', port, stateDir: mkdtempSync(join(tmpdir(), 'tug-')), ociConfig: null, stratusArgs: ['--fake'], user: 'me', home: '/home/me', stateHome: '/home/me/.local/state' };
}

/**
 * Takes a pass for the cookie, as the browser tug opened would.
 *
 * @param pass - The pass.
 * @returns The answer.
 */
function pass_present(pass: string): ReturnType<TugApp['app']['inject']> {
  return tug.app.inject({ method: 'GET', url: `/?token=${pass}`, headers: { host: HOST_HEADER } });
}

/**
 * The pass on an address tug made.
 *
 * @param address - The address.
 * @returns Its pass.
 */
function pass_read(address: string): string {
  return new URL(address).searchParams.get('token') ?? '';
}

beforeEach(async () => {
  host = new TugHost();
  config = config_make(PORT);
  tug = await tugApp_build({ config, host, installed: {} });
});

afterEach(async () => {
  await tug.app.close();
});

describe('tug binds loopback only', () => {
  it('refuses any address that is not this machine\'s loopback, before a port is opened', () => {
    for (const host of ['0.0.0.0', '::', '192.168.1.5', 'example.org', '10.0.0.1']) {
      expect(host_isLoopback(host)).toBe(false);
      expect(() => tugConfig_resolve({ mode: 'serve', fake: true, host }, {}, '/home/me', 'me')).toThrow(/loopback only/);
    }
    for (const host of ['127.0.0.1', '127.1.2.3', '::1', '[::1]', 'localhost']) expect(host_isLoopback(host)).toBe(true);
    expect(tugConfig_resolve({ mode: 'serve', fake: true }, {}, '/home/me', 'me')).toMatchObject({ host: '127.0.0.1', port: 4182, ociConfig: null, stratusArgs: ['--fake'] });
  });

  it('reads its line, refusing an unknown word by name, and keeps its state apart from porter\'s', () => {
    expect(tugArgs_parse(['--port', '4190', '--fake'])).toEqual({ mode: 'serve', port: 4190, fake: true });
    expect(tugArgs_parse(['--bind', 'x'])).toEqual({ refusal: "unknown word '--bind'" });
    expect(tugArgs_parse(['--port', 'nine'])).toEqual({ refusal: '--port is not a port: nine' });
    expect(tugArgs_parse(['--help'])).toEqual({ mode: 'help' });
    expect(tugStateDir_resolve({ XDG_STATE_HOME: '/s' }, '/home/me')).toBe('/s/tug');
    expect(tugStateDir_resolve({}, '/home/me')).toBe('/home/me/.local/state/tug');
    // The session's records are the operator's own stratus records; only tug's door state is under tug/.
    expect(tugConfig_resolve({ mode: 'serve', fake: true }, { XDG_STATE_HOME: '/s' }, '/home/me', 'me')).toMatchObject({ stateDir: '/s/tug', stateHome: '/s' });
    expect(tugConfig_resolve({ mode: 'serve', fake: true }, {}, '/home/me', 'me').stateHome).toBe('/home/me/.local/state');
    expect(() => tugConfig_resolve({ mode: 'serve', fake: false, ociConfig: '/nowhere/config' }, {}, '/home/me', 'me')).toThrow(/no such file/);
  });
});

describe('the pass, taken once for the cookie', () => {
  it('sets an HttpOnly, SameSite=Strict cookie, sends the browser on with the pass gone, and refuses a second use', async () => {
    const pass: string = pass_read(tug.address_mint());
    const first = await pass_present(pass);
    expect(first.statusCode).toBe(303);
    expect(first.headers.location).toBe(`/greet/${tug.session.key}`);
    expect(String(first.headers.location)).not.toContain('token');
    expect(first.headers['referrer-policy']).toBe('no-referrer');
    const cookie: string = String(first.headers['set-cookie']);
    expect(cookie).toMatch(/^tug_session=/);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    const again = await pass_present(pass);
    expect(again.statusCode).toBe(401);
    expect(again.headers['set-cookie']).toBeUndefined();
    // The cookie lets the browser in: the greet, then the session itself.
    const jar: string = cookie.split(';')[0] ?? '';
    expect((await tug.app.inject({ method: 'GET', url: `/greet/${tug.session.key}`, headers: { host: HOST_HEADER, cookie: jar } })).statusCode).toBe(200);
    expect((await tug.app.inject({ method: 'GET', url: '/', headers: { host: HOST_HEADER, cookie: jar } })).statusCode).toBe(302);
    // With neither, the door says how to get in.
    expect((await tug.app.inject({ method: 'GET', url: '/', headers: { host: HOST_HEADER } })).statusCode).toBe(401);
  });

  it('refuses a pass it never made, and one past its ten minutes', () => {
    let now: number = 1_000;
    const passes: TugPasses = new TugPasses(() => now);
    const pass: string = passes.pass_mint();
    expect(passes.pass_take('not-a-pass')).toBe(false);
    now += TUG_PASS_MS;
    expect(passes.pass_take(pass)).toBe(false);
  });
});

describe('Host and Origin', () => {
  it('refuses a request that names another host, or comes from another page', async () => {
    expect((await tug.app.inject({ method: 'GET', url: '/healthz', headers: { host: `rebound.example:${String(PORT)}` } })).statusCode).toBe(403);
    expect((await tug.app.inject({ method: 'GET', url: '/healthz', headers: { host: '127.0.0.1:4180' } })).statusCode).toBe(403);
    expect((await tug.app.inject({ method: 'GET', url: '/healthz', headers: { host: HOST_HEADER, origin: 'https://evil.example' } })).statusCode).toBe(403);
    expect((await tug.app.inject({ method: 'GET', url: '/healthz', headers: { host: `localhost:${String(PORT)}`, origin: `http://localhost:${String(PORT)}` } })).statusCode).toBe(200);
    // A change on the cookie must say where it came from.
    expect(tugRequest_refusal({ host: HOST_HEADER }, 'POST', PORT, true)).toMatch(/does not say where it came from/);
    expect(tugRequest_refusal({ host: HOST_HEADER }, 'POST', PORT, false)).toBeNull();
    expect(tugRequest_refusal({ host: HOST_HEADER, origin: ['http://127.0.0.1:4999', 'http://127.0.0.1:4999'] }, 'GET', PORT, false)).not.toBeNull();
  });
});

describe('none of porter\'s ChRIS routes', () => {
  it('serves no CUBE login, no door tokens, no device codes, no berths and no switch', async () => {
    const asked: Array<[ 'GET' | 'POST' | 'DELETE', string ]> = [
      ['POST', '/login'], ['GET', '/device'], ['POST', '/auth/device'], ['GET', '/auth/tokens'], ['DELETE', '/auth/token'], ['GET', '/berths'], ['POST', '/switch'],
    ];
    for (const [method, url] of asked) {
      const answer = await tug.app.inject({ method, url, headers: { host: HOST_HEADER, origin: `http://${HOST_HEADER}` } });
      expect([url, answer.statusCode]).toEqual([url, 404]);
    }
  });
});

describe('the tier', () => {
  it('starts the session read-only, with this machine as its door, raised only by the person\'s confirmation', async () => {
    tug.session_begin();
    tug.session_begin();
    expect(host.begun).toEqual([{ identity: 'stratus:oci@me@tug', configPath: null, redhatAccount: null, sshKey: null, spend: false, replace: false, door: { confirm: true, user: 'me' } }]);
    // A restart is read-only too: MANAGE is never carried over a new daemon.
    const cookie: string = String((await pass_present(pass_read(tug.address_mint()))).headers['set-cookie']).split(';')[0] ?? '';
    const restarted = await tug.app.inject({ method: 'POST', url: '/restart', headers: { host: HOST_HEADER, origin: `http://${HOST_HEADER}`, cookie, accept: 'application/json' } });
    expect(restarted.json()).toMatchObject({ state: 'restarting' });
    expect(host.begun.at(-1)).toMatchObject({ spend: false, replace: true, door: { confirm: true, user: 'me' } });
  });
});

describe('a second tug', () => {
  let probe: Server;

  /**
   * A port nothing listens on now.
   *
   * @returns The port.
   */
  async function port_free(): Promise<number> {
    probe = createServer();
    await new Promise<void>((resolve: () => void): void => { probe.listen(0, '127.0.0.1', resolve); });
    const port: number = (probe.address() as AddressInfo).port;
    await new Promise<void>((resolve: () => void): void => { probe.close((): void => { resolve(); }); });
    return port;
  }

  it('finds the tug up through its record, and is given a fresh address whose pass lets a browser in', async () => {
    await tug.app.close();
    const port: number = await port_free();
    config = config_make(port);
    tug = await tugApp_build({ config, host, installed: {} });
    await tug.app.listen({ host: '127.0.0.1', port });
    expect(await tugRunning_ask(config.stateDir)).toBeNull();
    tugRecord_write(config.stateDir, { pid: process.pid, port, instance: tug.instance, mint: tug.mintKey });
    expect(tugRecord_read(config.stateDir)?.instance).toBe(tug.instance);
    const address: string | null = await tugRunning_ask(config.stateDir);
    expect(address).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${String(port)}/\\?token=`));
    const taken = await tug.app.inject({ method: 'GET', url: `/?token=${pass_read(address ?? '')}`, headers: { host: `127.0.0.1:${String(port)}` } });
    expect(taken.statusCode).toBe(303);
    // Without the record's key, no pass is given; a record naming another instance finds nothing.
    const refused: Response = await fetch(`http://127.0.0.1:${String(port)}/tug/pass`, { method: 'POST', headers: { authorization: 'Bearer wrong' } });
    expect(refused.status).toBe(401);
    tugRecord_write(config.stateDir, { pid: process.pid, port, instance: 'another', mint: tug.mintKey });
    expect(await tugRunning_ask(config.stateDir)).toBeNull();
  });
});
