/**
 * @jest-environment jsdom
 */
/**
 * @file The local door (tug's): a READ session raised by the person's YES, not a password, in the door's own place
 * and markup; and a stratus session entered at `?land=domains` asked to open on the Trusted Domains.
 *
 * @module
 */
import { describe, it, expect, afterEach } from '@jest/globals';

import { landing_isDomains } from '../../src/app/link.js';
import { RAISE_CONFIRM_PROSE, RAISE_CONFIRM_WORD, RAISE_PROSE, raiseBar_make, raiseBy_set, raiseProse_get, raiseTitle_derive } from '../../src/features/takeover/raise.js';

afterEach(() => { raiseBy_set('password'); });

describe('the local door', () => {
  it('draws YES · MANAGE and CANCEL with no field, and only YES sends the confirmation word', () => {
    raiseBy_set('confirm');
    expect(raiseTitle_derive('vm build store')).toBe('MANAGE, TO VM BUILD STORE');
    expect(raiseProse_get()).toBe(RAISE_CONFIRM_PROSE);
    const answers: string[] = [];
    const bar: HTMLElement = raiseBar_make('vm build store', (value: string): void => { answers.push(value); }, (): void => undefined, (): void => undefined);
    expect(bar.querySelector('input')).toBeNull();
    const pills: HTMLButtonElement[] = [...bar.querySelectorAll('button')];
    expect(pills.map((pill: HTMLButtonElement): string => pill.textContent ?? '')).toEqual(['YES · MANAGE', 'CANCEL']);
    pills[1]?.click();
    pills[0]?.click();
    expect(answers).toEqual(['', RAISE_CONFIRM_WORD]);
  });

  it('is the password door until the session says otherwise', () => {
    expect(raiseTitle_derive('vm build store')).toBe('YOUR PASSWORD, TO VM BUILD STORE');
    expect(raiseProse_get()).toBe(RAISE_PROSE);
    const bar: HTMLElement = raiseBar_make('vm build store', (): void => undefined, (): void => undefined, (): void => undefined);
    expect(bar.querySelector('input')?.type).toBe('password');
  });
});

describe('landing on the Trusted Domains', () => {
  it('is asked by land=domains, and by nothing else', () => {
    expect(landing_isDomains('?door&land=domains')).toBe(true);
    expect(landing_isDomains('?door')).toBe(false);
    expect(landing_isDomains('?land=files')).toBe(false);
  });
});
