/**
 * @file The look a person chose: the pills, the browser's copy, and the copy in their ChRIS home.
 * @jest-environment jsdom
 */
import { jest } from '@jest/globals';

import { LOOK_DEFAULT, LOOK_STORAGE_KEY, LOOK_WRITE_REST_MS, look_format, look_parse, lookHome_wire, lookPills_wire, type Look, type LookAnswer } from '../../src/app/look.js';
import { themePill_wire, type ThemePill } from '../../src/app/themePill.js';

/** The page's pills, wired. */
function look_make(): { look: Look; theme: ThemePill } {
  document.body.innerHTML = ['theme-pill', 'look-fold', 'look-pace', 'look-reveal'].map((id: string): string => `<button id="${id}"></button>`).join('');
  const theme: ThemePill = themePill_wire();
  return { look: lookPills_wire(theme), theme };
}

/** Presses a pill. */
function pill_press(id: string): void {
  document.getElementById(id)!.click();
}

beforeEach((): void => {
  // A press sounds, and the sound's bank is fetched: there is none here.
  globalThis.fetch = (): Promise<Response> => Promise.reject(new Error('no bank'));
  window.localStorage.clear();
  jest.useFakeTimers();
});
afterEach((): void => { jest.useRealTimers(); });

describe('the kept copy', () => {
  it('reads back what it wrote', () => {
    const kept = { choices: { fold: 'pleat', pace: 'slow', reveal: 'cover' }, theme: 'pharos' } as const;
    expect(look_parse(look_format(kept))).toEqual(kept);
  });

  it('takes the default for a value it does not know, and refuses what is no copy', () => {
    expect(look_parse('{"fold":"origami"}')).toEqual({ choices: LOOK_DEFAULT, theme: null });
    for (const text of ['', 'cat: no such file', '[]', 'null', '7']) expect(look_parse(text)).toBeNull();
  });
});

describe('the pills', () => {
  it('walk their values, wear them on the root element and keep them in this browser', () => {
    look_make();
    pill_press('look-fold');
    expect(document.documentElement.dataset['lookFold']).toBe('hinge');
    expect(document.getElementById('look-fold')!.textContent).toBe('FOLD HINGE');
    expect(look_parse(window.localStorage.getItem(LOOK_STORAGE_KEY) ?? '')?.choices.fold).toBe('hinge');
    expect(look_make().look.kept_get().choices.fold).toBe('hinge');
  });
});

describe('the copy in the person\'s home', () => {
  it('is put on as the session opens, the theme with it', async () => {
    const { look, theme } = look_make();
    await lookHome_wire(look, (): Promise<LookAnswer> => Promise.resolve({ ok: true, text: '{"theme":"pharos","fold":"pleat"}' }));
    expect(theme.scheme_get()).toBe('pharos');
    expect(document.documentElement.dataset['lookFold']).toBe('pleat');
  });

  it('is written once for a run of presses, with what the last one left', async () => {
    const lines: string[] = [];
    const { look } = look_make();
    await lookHome_wire(look, (line: string): Promise<LookAnswer> => { lines.push(line); return Promise.resolve({ ok: false, text: '' }); });
    pill_press('look-fold');
    pill_press('look-fold');
    pill_press('theme-pill');
    jest.advanceTimersByTime(LOOK_WRITE_REST_MS);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^cat .*\.config\/argus\/look\.json$/);
    const written: RegExpExecArray | null = /^config write \S+look\.json (\S+)$/.exec(lines[1]!);
    expect(look_parse(window.atob(written![1]!))).toEqual(look.kept_get());
    expect(look.kept_get().choices.fold).toBe('pleat');
  });

  it('never undoes a choice made while it was being read', async () => {
    let answer_give: (answer: LookAnswer) => void = (): void => undefined;
    const { look } = look_make();
    const wired: Promise<void> = lookHome_wire(look, (line: string): Promise<LookAnswer> => (line.startsWith('cat') ? new Promise((resolve): void => { answer_give = resolve; }) : Promise.resolve({ ok: true, text: '' })));
    pill_press('look-fold');
    answer_give({ ok: true, text: '{"fold":"pleat"}' });
    await wired;
    expect(look.kept_get().choices.fold).toBe('hinge');
  });
});
