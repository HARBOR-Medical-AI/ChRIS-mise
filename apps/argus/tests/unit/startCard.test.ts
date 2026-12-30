/**
 * @jest-environment jsdom
 */
/**
 * @file The card a page shows until its session is on the screen, over the page's own markup.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from '@jest/globals';

import { startCard_wire } from '../../src/app/startCard.js';

/** The page's markup, as a browser has it before any script has run. */
const PAGE: string = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

/** Whether an element of the page stands on the screen, by the class that takes a card off it. */
const stands_is = (id: string): boolean => document.getElementById(id)?.classList.contains('attach-hidden') === false;

/** An element's text, in single spaces. */
const text_read = (id: string): string => (document.getElementById(id)?.textContent ?? '').replace(/\s+/g, ' ').trim();

describe('the card before the session', () => {
  beforeEach((): void => { document.body.innerHTML = new DOMParser().parseFromString(PAGE, 'text/html').body.innerHTML; });

  it('before any script runs, the page says it is loading and shows no form', () => {
    expect(stands_is('attach-wait')).toBe(true);
    expect(text_read('attach-wait')).toContain('LOADING');
    expect(stands_is('attach-form')).toBe(false);
  });

  it('connecting: the waiting card alone; attached: neither card', () => {
    const card = startCard_wire('/login');
    card.wait_show();
    expect(text_read('attach-wait')).toContain('CONNECTING');
    expect(text_read('attach-wait')).not.toContain('LOADING');
    expect(stands_is('attach-form')).toBe(false);
    card.cards_hide();
    expect(stands_is('attach-wait')).toBe(false);
    expect(stands_is('attach-form')).toBe(false);
  });

  it('behind a door, a failure asks for no token: try again, or sign in again', () => {
    startCard_wire('/login').form_show('the daemon closed the connection');
    expect(stands_is('attach-form')).toBe(true);
    expect(stands_is('attach-wait')).toBe(false);
    expect(document.getElementById('attach-token')?.hidden).toBe(true);
    expect(text_read('attach-form')).not.toMatch(/token/i);
    expect(text_read('attach-submit')).toBe('TRY AGAIN');
    expect(document.getElementById('attach-login')?.getAttribute('href')).toBe('/login');
    expect(document.getElementById('attach-login')?.hidden).toBe(false);
    expect(text_read('attach-error')).toBe('the daemon closed the connection');
  });

  it('with no door, the form takes a token, and offers no sign-in', () => {
    startCard_wire(null).form_show('');
    expect(document.getElementById('attach-token')?.hidden).toBe(false);
    expect(text_read('attach-submit')).toBe('ATTACH');
    expect(document.getElementById('attach-login')?.hidden).toBe(true);
  });
});
