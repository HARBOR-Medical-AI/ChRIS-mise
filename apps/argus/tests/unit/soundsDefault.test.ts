/**
 * @file Sound is off until it is asked for, and the choice is kept.
 *
 * @module
 * @jest-environment jsdom
 */
import { beforeEach, describe, expect, it } from '@jest/globals';

import { AUDIO_STORAGE_KEY, audioPill_wire } from '../../src/app/sounds.js';

describe('the AUDIO pill', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.body.innerHTML = '<button id="audio-pill"></button>';
    globalThis.fetch = (async (): Promise<unknown> => ({ ok: false })) as unknown as typeof fetch;
  });

  /** The pill, wired. */
  const pill_wire = (): HTMLElement => {
    audioPill_wire();
    return document.getElementById('audio-pill') as HTMLElement;
  };

  it('is off in a browser that never chose, and a press turns it on and keeps that', () => {
    const pill: HTMLElement = pill_wire();
    expect(pill.classList.contains('audio-off')).toBe(true);
    pill.click();
    expect(pill.classList.contains('audio-off')).toBe(false);
    expect(window.localStorage.getItem(AUDIO_STORAGE_KEY)).toBe('on');
  });

  it('is as it was left', () => {
    window.localStorage.setItem(AUDIO_STORAGE_KEY, 'on');
    expect(pill_wire().classList.contains('audio-off')).toBe(false);
    window.localStorage.setItem(AUDIO_STORAGE_KEY, 'off');
    expect(pill_wire().classList.contains('audio-off')).toBe(true);
  });
});
