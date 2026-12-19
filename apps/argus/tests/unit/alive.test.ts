/**
 * @jest-environment jsdom
 *
 * @file The activity mark: each form puts its three facts on one element, the page has one clock that moves every mark and turns one not heard for the threshold stale in place, and the stylesheet alone moves anything, nothing under reduced motion.
 */
import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ACTIVITY_IDLE, ACTIVITY_STALE_MS, activity_derive, type Activity, type ActivityLook } from '@fnndsc/menu';

import { aliveBar_make, aliveClock, aliveClock_subscribe, aliveHeard_get, aliveHeard_mark, alivePill_make, aliveRow_make, aliveState_set, aliveText_make, aliveTile_make, aliveValue_make } from '../../src/lcars/alive.js';

const NOW: number = Date.parse('2026-12-19T15:10:00Z');
const running: Activity = { ...ACTIVITY_IDLE, state: 'running', what: 'destroy', since: '2026-12-19T15:07:46Z', heardAt: NOW, waiting: 'Resource Manager destroy job in progress' };
const look_at = (activity: Activity, words: Record<string, string> = {}): ActivityLook => activity_derive(activity, NOW, words);
const line_read = (node: Element): string => [...node.querySelectorAll('.alive-label, .alive-word, .alive-what, .alive-at, .alive-clock')].map((part: Element): string => part.textContent ?? '').filter((part: string): boolean => part !== '').join(' · ');

describe('the activity mark\'s forms', () => {
  beforeEach(() => { jest.useFakeTimers({ now: NOW }); });
  afterEach(() => { document.body.replaceChildren(); aliveClock.clock_tick(); jest.useRealTimers(); });

  it('puts the three facts on each form, and its hue', () => {
    const row: HTMLElement = aliveRow_make(look_at(running, { running: 'REMOVING' }), 'the stack\'s resources', { hue: '--tdc-destroy', how: 'a destroy job', className: 'tdc-strip-step', parts: { name: 'tdc-strip-name' } });
    expect([row.className, row.dataset['alive'], row.dataset['aliveSince'], row.dataset['aliveHeard'], row.style.getPropertyValue('--alive-hue')]).toEqual(['alive alive-row tdc-strip-step', 'running', running.since, String(NOW), 'var(--tdc-destroy)']);
    expect([line_read(row), row.querySelector('.alive-detail')?.textContent, row.querySelector('.alive-name')?.classList.contains('tdc-strip-name')]).toEqual(['REMOVING · 2:14', 'Resource Manager destroy job in progress', true]);
    expect(row.getAttribute('aria-label')).toBe('the stack\'s resources, REMOVING, 15:07 UTC, 2:14, Resource Manager destroy job in progress');
  });

  it('draws a tile, a pill, a value, a text and a bar', () => {
    const tile: HTMLElement = aliveTile_make(look_at(running), 'hosts', { tag: 'button', how: 'not run yet' });
    expect([tile.tagName, tile.querySelector('.alive-name')?.textContent, tile.querySelector('.alive-detail')?.textContent, line_read(tile)]).toEqual(['BUTTON', 'hosts', running.waiting, 'RUNNING · 2:14']);
    const pill: HTMLElement = alivePill_make(look_at(running), 'BUILD', { what: 'HOSTS' });
    expect([pill.tagName, line_read(pill)]).toEqual(['BUTTON', 'BUILD · RUNNING · HOSTS · 2:14']);
    const value: HTMLElement = aliveValue_make(look_at(running), { at: true });
    expect([value.tagName, line_read(value), value.querySelector('.alive-detail')?.textContent]).toEqual(['SPAN', 'RUNNING · 15:07 UTC · 2:14', running.waiting]);
    expect(line_read(aliveText_make(look_at(running)))).toBe('RUNNING · 2:14');
    const counted: HTMLElement = aliveBar_make(look_at({ ...running, progress: { current: 1, total: 4, unit: null } }));
    expect([counted.dataset['alivePace'], (counted.querySelector('.alive-fill') as HTMLElement).style.width]).toEqual(['no', '25%']);
    expect(aliveBar_make(look_at(running)).dataset['alivePace']).toBe('yes');
    // Ended, there is no clock to move: no since on it.
    const gone: HTMLElement = aliveRow_make(look_at({ ...running, state: 'done', endedAt: '2026-12-19T15:09:50Z' }, { done: 'GONE' }), 'mount', { at: true });
    expect([gone.dataset['alive'], gone.dataset['aliveSince'], line_read(gone)]).toEqual(['done', undefined, 'GONE · 15:09 UTC · TOOK 2 m 04 s']);
  });

  it('moves a mark to its end in place, landing once', () => {
    const row: HTMLElement = aliveRow_make(look_at(running), 'destroy');
    aliveState_set(row, look_at({ ...running, state: 'done', endedAt: '2026-12-19T15:09:00Z' }, { done: 'GONE' }));
    expect([row.dataset['alive'], row.dataset['aliveLand'], row.dataset['aliveSince'], line_read(row)]).toEqual(['done', 'yes', undefined, 'GONE · TOOK 1 m 14 s']);
    aliveState_set(row, look_at({ ...running, state: 'done', endedAt: '2026-12-19T15:09:00Z' }, { done: 'GONE' }));
    expect(row.dataset['aliveLand']).toBeUndefined();
  });
});

describe('the page\'s one clock', () => {
  beforeEach(() => { jest.useFakeTimers({ now: NOW }); });
  afterEach(() => { document.body.replaceChildren(); aliveClock.clock_tick(); jest.useRealTimers(); });

  it('is a single timer however many marks there are, and stops when none tick', () => {
    const set = jest.spyOn(globalThis, 'setInterval');
    for (let i: number = 0; i < 5; i++) document.body.append(aliveRow_make(look_at(running), `row ${String(i)}`), aliveTile_make(look_at(running), `tile ${String(i)}`));
    expect(set).toHaveBeenCalledTimes(1);
    expect(aliveClock.running).toBe(true);
    jest.advanceTimersByTime(3000);
    expect([...document.querySelectorAll('.alive-clock')].map((clock: Element): string => clock.textContent ?? '')).toEqual(Array.from({ length: 10 }, (): string => '2:17'));
    document.body.replaceChildren();
    jest.advanceTimersByTime(1000);
    expect(aliveClock.running).toBe(false);
    set.mockRestore();
  });

  it('turns a mark not heard for the threshold stale in place, followed or not; one heard by its key between draws stays live', () => {
    const quiet: HTMLElement = aliveRow_make(look_at({ ...running, followed: true }), 'destroy', { staleWord: 'LAST HEARD REMOVING' });
    const followed: HTMLElement = aliveRow_make(look_at({ ...running, followed: true }), 'dns', { key: 'heard-dns' });
    document.body.append(quiet, followed);
    jest.advanceTimersByTime(ACTIVITY_STALE_MS - 1000);
    aliveHeard_mark('heard-dns');
    jest.advanceTimersByTime(1000);
    expect([quiet.dataset['alive'], line_read(quiet)]).toEqual(['stale', 'LAST HEARD REMOVING · 3 MIN AGO']);
    expect([followed.dataset['alive'], line_read(followed)]).toEqual(['running', 'RUNNING · 5:14']);
    jest.advanceTimersByTime(60_000);
    expect(line_read(quiet)).toBe('LAST HEARD REMOVING · 4 MIN AGO');
  });

  it('runs a surface\'s logic on its tick, pauses while the page is hidden, and moves at once on return', () => {
    const ticks: number[] = [];
    const stop: () => void = aliveClock_subscribe((now: number): void => { ticks.push(now); });
    jest.advanceTimersByTime(2000);
    expect(ticks).toEqual([NOW + 1000, NOW + 2000]);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: (): string => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    jest.advanceTimersByTime(5000);
    expect(ticks).toHaveLength(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: (): string => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(ticks).toHaveLength(3);
    jest.advanceTimersByTime(1000);
    expect(ticks).toHaveLength(4);
    stop();
  });

  it('keeps when each piece of work was last heard, by key', () => {
    expect(aliveHeard_get('never')).toBe(0);
    aliveHeard_mark('quay', 42);
    expect(aliveHeard_get('quay')).toBe(42);
    aliveHeard_mark('quay');
    expect(aliveHeard_get('quay')).toBe(NOW);
  });
});

describe('the stylesheet', () => {
  const css: string = readFileSync(new URL('../../src/lcars/alive.css', import.meta.url), 'utf8');

  it('is where every busy motion is chosen, from data-alive', () => {
    expect([...css.matchAll(/@keyframes ([a-z-]+)/g)].map((m: RegExpMatchArray): string => m[1] ?? '')).toEqual(['alive-breathe-fill', 'alive-breathe-glow', 'alive-breathe-ink', 'alive-pace', 'alive-land']);
    for (const m of css.matchAll(/([^{}]+)\{[^}]*animation:\s*(?!none)[a-z]/g)) expect(m[1]).toMatch(/data-alive/);
    // The breath is #1679's: black to a tint of the hue under a held outline, 0.9 s each way.
    expect(css).toContain('@keyframes alive-breathe-fill { from { background: #000; } to { background: color-mix(in srgb, var(--alive-hue) 38%, #000); } }');
    expect(css).toContain('--alive-period: 0.9s');
  });

  it('moves nothing under reduced motion, and keeps a still tint', () => {
    const reduced: string = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toContain('.alive[data-alive], .alive[data-alive] * { animation: none !important; }');
    expect(reduced).toContain('color-mix(in srgb, var(--alive-hue) 20%, #000)');
  });
});
