/**
 * @file Tests for the daemon's launch: what it reads of the launcher's options, and when.
 *
 * The launch is run whole over a stub engine and backend, with the parts that write the host (the berth record,
 * the attach note) or wait on it (a rival's probe, the code watch) stood in for, and node-pty's spawn stood in for
 * where a pty is offered. The stand-ins record what the launch did, in order.
 *
 * @module
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { BrasaEngine, Backend } from '@fnndsc/brasa/core';

import type { PtyProcess, PtySpawn } from '../src/daemon/terminals.js';

const berthActual = await import('../src/daemon/berth.js');
const rivalActual = await import('../src/daemon/rival.js');
const attachFileActual = await import('../src/daemon/attachFile.js');
const codeIdentityActual = await import('../src/daemon/codeIdentity.js');
const terminalsActual = await import('../src/daemon/terminals.js');

/** What the launch did, in order, as the stand-ins saw it. */
const events: string[] = [];
/** What stood in the turn after the berth was written: the attach note, and a SIGTERM handler. */
let afterBerth: { note: boolean; sigterm: boolean } | null = null;
/** How many SIGTERM handlers there were before the launch. */
let sigtermBefore: number = 0;
let mockRival: unknown = null;
let mockNotePath: string | null = null;
let mockClosingCause: string | null = null;
let mockCodeWatchReject: boolean = false;

/** A spawn that is never called: the launch only offers terminals with it. */
const spawnUnused: PtySpawn = (): PtyProcess => { throw new Error('no pty is started at launch'); };

jest.unstable_mockModule('../src/daemon/berth.js', () => ({
  ...berthActual,
  berth_write: (): void => {
    events.push('berth');
    queueMicrotask((): void => { afterBerth = { note: events.includes('note'), sigterm: process.listenerCount('SIGTERM') > sigtermBefore }; });
  },
  closing_take: (): string | null => mockClosingCause,
}));
jest.unstable_mockModule('../src/daemon/rival.js', () => ({ ...rivalActual, rival_read: async (): Promise<unknown> => mockRival }));
jest.unstable_mockModule('../src/daemon/attachFile.js', () => ({ ...attachFileActual, attachFile_write: (): string | null => { events.push('note'); return mockNotePath; } }));
jest.unstable_mockModule('../src/daemon/codeIdentity.js', () => ({
  ...codeIdentityActual,
  codeWatch_start: async (onStale?: (stale: boolean) => void) => {
    if (mockCodeWatchReject) throw new Error('no watch');
    onStale?.(false);
    return { check: async (): Promise<boolean> => false, stop: (): void => undefined };
  },
}));
jest.unstable_mockModule('../src/daemon/terminals.js', () => ({ ...terminalsActual, ptySpawn_load: async (): Promise<PtySpawn> => spawnUnused }));

const { daemon_launch } = await import('../src/daemon/launch.js');
const { backend_install } = await import('@fnndsc/brasa/core');

/** An engine that takes what the launch installs and runs nothing. */
const engine: BrasaEngine = {
  sink_install: (): void => undefined,
  surface_install: (): void => undefined,
  jobs_resume: (): number => 0,
  line_execute: async () => [],
  line_complete: async (prefix: string) => ({ candidates: [], prefix }),
} as unknown as BrasaEngine;

backend_install({ id: 'test', session: { identity_get: async () => ({ user: 'demo', where: 'test.invalid', connected: true }) } } as unknown as Backend);

/** Launcher options whose `surfaceLaunch` counts how often it is read, and whose `webRoot` read is recorded. */
function options_counted(): { options: { surfaceLaunch?: { command: string; args: string[] }; webRoot?: string | null }; reads: () => number } {
  let reads: number = 0;
  const options = {
    get surfaceLaunch(): { command: string; args: string[] } {
      reads += 1;
      return { command: 'chell', args: [] };
    },
    get webRoot(): null {
      events.push('webRoot');
      return null;
    },
  };
  return { options, reads: (): number => reads };
}

describe('daemon_launch', () => {
  const stops: Array<() => Promise<void>> = [];
  const signalsBefore: Map<string, Array<(...args: unknown[]) => void>> = new Map(['SIGTERM', 'SIGINT'].map((signal: string) => [signal, process.listeners(signal as NodeJS.Signals) as Array<(...args: unknown[]) => void>]));
  let noPtyIncoming: string | undefined;

  beforeEach(() => {
    noPtyIncoming = process.env['CALYPSO_NO_PTY'];
    events.splice(0);
    afterBerth = null;
    sigtermBefore = process.listenerCount('SIGTERM');
    jest.spyOn(console, 'log').mockImplementation((): void => undefined);
  });

  afterEach(async () => {
    for (const stop of stops.splice(0)) await stop();
    for (const [signal, before] of signalsBefore) {
      for (const listener of process.listeners(signal as NodeJS.Signals)) if (!before.includes(listener as (...args: unknown[]) => void)) process.removeListener(signal, listener);
    }
    if (noPtyIncoming === undefined) delete process.env['CALYPSO_NO_PTY'];
    else process.env['CALYPSO_NO_PTY'] = noPtyIncoming;
    jest.restoreAllMocks();
  });

  it('with no terminals, never reads how a terminal\'s chell is run, and writes the note and takes SIGTERM in the berth\'s turn', async () => {
    process.env['CALYPSO_NO_PTY'] = '1';
    const { options, reads } = options_counted();
    const info = await daemon_launch(engine, undefined, options as never);
    stops.push((): Promise<void> => info.daemon.stop());
    expect(reads()).toBe(0);
    expect((info.daemon as unknown as { terminalsOff: string }).terminalsOff).toBe('setting');
    expect(afterBerth).toEqual({ note: true, sigterm: true });
  });

  it('reads how a terminal\'s chell is run once, when it offers terminals', async () => {
    process.env['CALYPSO_NO_PTY'] = '0';
    const { options, reads } = options_counted();
    const info = await daemon_launch(engine, undefined, options as never);
    stops.push((): Promise<void> => info.daemon.stop());
    expect(reads()).toBe(1);
  });

  it('reads the bundle the launcher found last, after the working directory is sampled', async () => {
    process.env['CALYPSO_NO_PTY'] = '1';
    const cwd = process.cwd.bind(process);
    jest.spyOn(process, 'cwd').mockImplementation((): string => { events.push('cwd'); return cwd(); });
    const { options } = options_counted();
    const info = await daemon_launch(engine, undefined, options as never);
    stops.push((): Promise<void> => info.daemon.stop());
    expect(events.indexOf('webRoot')).toBeGreaterThan(events.indexOf('cwd'));
    expect(events.indexOf('cwd')).toBeGreaterThanOrEqual(0);
  });

  it('runs beforeListen, logs elevation, handles SIGINT/SIGTERM, and refuses rivals or exposed hostControl', async () => {
    process.env['CALYPSO_NO_PTY'] = '1';
    process.env['CALYPSO_ELEVATION_URL'] = 'https://cube.example.org/api/v1/';
    process.env['CALYPSO_ELEVATION_USER'] = 'chris';
    mockNotePath = '/tmp/attach.txt';
    mockCodeWatchReject = true;
    const sigintAdded: Array<(...args: unknown[]) => void> = [];
    const sigtermAdded: Array<(...args: unknown[]) => void> = [];
    const onceSpy = jest.spyOn(process, 'once').mockImplementation(((event: string, listener: (...args: unknown[]) => void) => {
      if (event === 'SIGINT') sigintAdded.push(listener);
      if (event === 'SIGTERM') sigtermAdded.push(listener);
      return process;
    }) as typeof process.once);
    const beforeListen = jest.fn(async (): Promise<void> => { events.push('beforeListen'); });
    const info = await daemon_launch(engine, beforeListen, { webRoot: null });
    stops.push((): Promise<void> => info.daemon.stop());
    onceSpy.mockRestore();
    expect(beforeListen).toHaveBeenCalledTimes(1);
    expect(events.indexOf('beforeListen')).toBeLessThan(events.indexOf('berth'));
    expect(sigintAdded).toHaveLength(1);
    expect(sigtermAdded).toHaveLength(1);
    delete process.env['CALYPSO_ELEVATION_URL'];
    delete process.env['CALYPSO_ELEVATION_USER'];
    mockNotePath = null;
    mockCodeWatchReject = false;

    const exitCodes: Array<number | string | null | undefined> = [];
    const nonThrowingExit = jest.spyOn(process, 'exit').mockImplementation(((code?: string | number | null): never => {
      exitCodes.push(code);
      return undefined as never;
    }) as typeof process.exit);
    const announceSpy = jest.spyOn(info.daemon, 'closing_announce').mockResolvedValue(undefined);
    try {
      sigintAdded[0]?.();
      expect(exitCodes).toEqual([0]);
      mockClosingCause = 'restart';
      sigtermAdded[0]?.();
      await Promise.resolve();
      await Promise.resolve();
      expect(announceSpy).toHaveBeenCalledWith('restart');
      expect(exitCodes).toEqual([0, 0]);
    } finally {
      mockClosingCause = null;
      announceSpy.mockRestore();
      nonThrowingExit.mockRestore();
    }

    const errSpy = jest.spyOn(console, 'error').mockImplementation((): void => undefined);
    const exitSpy = jest.spyOn(process, 'exit').mockImplementation(((): never => { throw new Error('__EXIT__'); }) as typeof process.exit);
    try {
      mockRival = { state: 'live', berth: { identity: 'demo@test.invalid', url: 'ws://127.0.0.1:9', token: 't' } };
      await expect(daemon_launch(engine)).rejects.toThrow('__EXIT__');
      mockRival = null;

      process.env['CALYPSO_BIND'] = '0.0.0.0';
      await expect(daemon_launch(engine, undefined, { hostControl: { tiers: new Set(['shell']), exposed: false } })).rejects.toThrow('__EXIT__');
    } finally {
      delete process.env['CALYPSO_BIND'];
      mockRival = null;
      errSpy.mockRestore();
      exitSpy.mockRestore();
    }
  });
});
