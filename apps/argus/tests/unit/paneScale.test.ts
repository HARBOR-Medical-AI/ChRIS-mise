/**
 * @file A pane's scale: what a field shows of what it holds, written on its pane.
 * @jest-environment jsdom
 */
import { fieldScale_set, paneScale_clear, paneScale_set } from '../../src/frame/paneScale.js';

/** A pane with two fields in it. */
function pane_make(): { pane: HTMLElement; first: HTMLElement; second: HTMLElement } {
  document.body.innerHTML = '<div class="workspace-pane"><div id="a"></div><div id="b"></div></div>';
  return {
    pane: document.querySelector<HTMLElement>('.workspace-pane')!,
    first: document.querySelector<HTMLElement>('#a')!,
    second: document.querySelector<HTMLElement>('#b')!,
  };
}

/** Gives a field the measures a laid-out page would. */
function field_measure(field: HTMLElement, scrollTop: number, clientHeight: number, scrollHeight: number): void {
  for (const [name, value] of Object.entries({ scrollTop, clientHeight, scrollHeight })) {
    Object.defineProperty(field, name, { value, configurable: true });
  }
}

describe('a pane says what it shows of what it holds', () => {
  it('writes the stretch on the pane, whichever part of it measures', () => {
    const { pane, first } = pane_make();
    paneScale_set(first, { from: 0, to: 88 / 176 });
    expect(pane.dataset['scale']).toBe('');
    expect(pane.style.getPropertyValue('--scale-from')).toBe('0.00%');
    expect(pane.style.getPropertyValue('--scale-to')).toBe('50.00%');
  });

  it('reads a scrolling field: the rows in view of the rows held', () => {
    const { pane, first } = pane_make();
    field_measure(first, 100, 200, 400);
    fieldScale_set(first);
    expect(pane.style.getPropertyValue('--scale-from')).toBe('25.00%');
    expect(pane.style.getPropertyValue('--scale-to')).toBe('75.00%');
  });

  it('keeps the scale when a field that did not measure it leaves, and loses it when the one that did leaves', () => {
    const { pane, first, second } = pane_make();
    paneScale_set(first, { from: 0, to: 1 });
    paneScale_clear(second);
    expect(pane.dataset['scale']).toBe('');
    field_measure(first, 0, 0, 0);
    fieldScale_set(first);
    expect(pane.dataset['scale']).toBeUndefined();
    expect(pane.style.getPropertyValue('--scale-to')).toBe('');
  });

  it('says nothing for a field outside a pane', () => {
    document.body.innerHTML = '<div id="a"></div>';
    const field: HTMLElement = document.querySelector<HTMLElement>('#a')!;
    expect((): void => paneScale_set(field, { from: 0, to: 1 })).not.toThrow();
    expect(field.dataset['scale']).toBeUndefined();
  });
});
