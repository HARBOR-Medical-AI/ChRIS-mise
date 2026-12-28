/**
 * @jest-environment jsdom
 */
/**
 * @file The log of a screen that takes over, as a drawer: its strip's end opens and shuts it, its strip sizes it,
 * what the operator chose is kept, and a line that fails while it is shut is said on the strip's end.
 */
import { beforeEach, describe, expect, it } from '@jest/globals';

import { takeoverFrame_build, type TakeoverFrame } from '../../src/features/takeover/frame.js';
import { LOG_BODY_KEEP_REM, LOG_MIN_REM, logDrawerState_read } from '../../src/features/takeover/logDrawer.js';

/** The body's height on the screen the test plays. */
const BODY_PX: number = 500;

/** A frame whose log is a drawer (or stands), its body and log measured as a screen would. */
function bench_make(drawer: boolean = true): { frame: TakeoverFrame; stage: HTMLElement; end: HTMLElement; bar: HTMLElement; drag: (from: number, to: number) => void } {
  const frame: TakeoverFrame = takeoverFrame_build({
    id: 'td-test', className: 'td-test', brand: { name: 'TEST', sub: 'FRAME', mark: false }, banner: 'TEST', views: [], leave: { label: 'LEAVE' },
    stage: { title: 'STAGE', note: '' }, log: { title: 'LOG', note: 'TYPE BELOW', drawer }, labels: { views: 'Views', log: 'Log' },
  }, (): void => undefined, (): void => undefined);
  document.body.append(frame.root);
  const stage = frame.root.querySelector('.takeover-stage') as HTMLElement;
  const height_get = (): number => stage.dataset['log'] === 'shut' ? 0 : Number.parseInt(stage.style.getPropertyValue('--takeover-log') || '150', 10);
  frame.log.getBoundingClientRect = (): DOMRect => ({ height: height_get() }) as DOMRect;
  frame.body.getBoundingClientRect = (): DOMRect => ({ height: BODY_PX - height_get() }) as DOMRect;
  const bar = frame.logTitle.parentElement as HTMLElement;
  bar.setPointerCapture = (): void => undefined;
  const pointer = (type: string, clientY: number): void => { bar.dispatchEvent(Object.assign(new MouseEvent(type, { clientY, button: 0 }), { pointerId: 1 })); };
  return {
    frame, stage, bar, end: bar.parentElement?.lastElementChild as HTMLElement,
    drag: (from: number, to: number): void => { pointer('pointerdown', from); pointer('pointermove', to); pointer('pointerup', to); },
  };
}

beforeEach((): void => { window.localStorage.clear(); document.body.innerHTML = ''; });

describe('the log as a drawer', () => {
  it('stands open until the operator shuts it, and its strip\'s end shuts and opens it', () => {
    const { frame, stage, end } = bench_make();
    expect(stage.dataset['log']).toBe('open');
    end.click();
    expect(stage.dataset['log']).toBe('shut');
    expect(end.getAttribute('aria-expanded')).toBe('false');
    // Nothing of the log is reached while it is shut, and its strip says nothing.
    expect(frame.log.hasAttribute('inert')).toBe(true);
    expect(frame.logNote.textContent).toBe('');
    end.click();
    expect(stage.dataset['log']).toBe('open');
    expect(frame.log.hasAttribute('inert')).toBe(false);
    expect(frame.logNote.textContent).toBe('TYPE BELOW');
  });

  it('keeps what the operator chose for the next screen', () => {
    const first = bench_make();
    first.drag(400, 300);
    first.end.click();
    const second = bench_make();
    expect(second.stage.dataset['log']).toBe('shut');
    second.end.click();
    expect(second.stage.style.getPropertyValue('--takeover-log')).toBe('250px');
  });

  it('is sized by its strip, never past the prompt\'s room or the body\'s', () => {
    const { stage, drag } = bench_make();
    drag(400, 350);
    expect(stage.style.getPropertyValue('--takeover-log')).toBe('200px');
    drag(400, 2000);
    expect(stage.style.getPropertyValue('--takeover-log')).toBe(`${String(LOG_MIN_REM * 16)}px`);
    drag(400, -2000);
    expect(stage.style.getPropertyValue('--takeover-log')).toBe(`${String(BODY_PX - LOG_BODY_KEEP_REM * 16)}px`);
    expect(stage.dataset['logDrag']).toBeUndefined();
  });

  it('a press on the strip that does not move changes nothing; pulling a shut log up opens it', () => {
    const { stage, end, drag } = bench_make();
    drag(400, 401);
    expect(logDrawerState_read()).toEqual({ open: true, height: null });
    end.click();
    drag(400, 480);
    expect(stage.dataset['log']).toBe('shut');
    drag(400, 240);
    expect(stage.dataset['log']).toBe('open');
    expect(stage.style.getPropertyValue('--takeover-log')).toBe('160px');
  });

  it('is sized by the arrow keys on its strip', () => {
    const { stage, bar } = bench_make();
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(stage.style.getPropertyValue('--takeover-log')).toBe('174px');
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(stage.style.getPropertyValue('--takeover-log')).toBe('150px');
  });

  it('says a failure on the strip while it is shut, until it is opened; open, the log says it itself', () => {
    const { frame, stage, end } = bench_make();
    frame.logDrawer?.failure_mark();
    expect(stage.dataset['logFailed']).toBeUndefined();
    end.click();
    frame.logDrawer?.failure_mark();
    expect(stage.dataset['logFailed']).toBe('yes');
    expect(frame.logNote.textContent).toBe('A LINE FAILED');
    end.click();
    expect(stage.dataset['logFailed']).toBeUndefined();
  });

  it('is open at the screen\'s own height when what was kept cannot be read', () => {
    window.localStorage.setItem('argus.takeoverLog', '{broken');
    expect(logDrawerState_read()).toEqual({ open: true, height: null });
  });

  it('leaves a log that is no drawer as it was: a passive end, no state', () => {
    const { frame, stage, end } = bench_make(false);
    expect(frame.logDrawer).toBeNull();
    expect(stage.dataset['log']).toBeUndefined();
    expect(end.tagName).toBe('DIV');
  });
});
