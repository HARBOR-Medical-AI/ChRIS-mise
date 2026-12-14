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
import { RAISE_CONFIRM_WORD, raiseBar_make, raiseBy_set, raiseHow_say, raiseNeed_say } from '../../src/features/takeover/raise.js';

afterEach(() => { raiseBy_set('password'); });

describe('the local door', () => {
  it('says what the line does and that READ only looks, offers SWITCH TO MANAGE with no field, and only it sends the confirmation word', () => {
    raiseBy_set('confirm');
    const answers: string[] = [];
    const bar: HTMLElement = raiseBar_make('vm build walk2', (value: string): void => { answers.push(value); }, (): void => undefined, (): void => undefined);
    expect(bar.querySelector('.vm-raise-title')?.textContent).toBe('THIS NEEDS MANAGE MODE');
    expect(bar.querySelector('.vm-raise-need')?.textContent).toBe('vm build walk2 changes the cloud and can bill. This session is in READ mode, which only looks.');
    expect(bar.querySelector('.vm-raise-need code')?.textContent).toBe('vm build walk2');
    expect(bar.querySelector('.vm-raise-how')?.textContent).toBe('Switch to MANAGE until you leave? No password is needed: you started tug on this machine.');
    expect(bar.querySelector('input')).toBeNull();
    const pills: HTMLButtonElement[] = [...bar.querySelectorAll('button')];
    expect(pills.map((pill: HTMLButtonElement): string => pill.textContent ?? '')).toEqual(['SWITCH TO MANAGE', 'CANCEL']);
    pills[1]?.click();
    pills[0]?.click();
    expect(answers).toEqual(['', RAISE_CONFIRM_WORD]);
  });

  it('is the password door until the session says otherwise: the same title and first line, the password asked on the second', () => {
    expect(raiseNeed_say('vm build store')).toBe('vm build store changes the cloud and can bill. This session is in READ mode, which only looks.');
    expect(raiseHow_say()).toBe('Enter your ChRIS password to switch to MANAGE until you leave.');
    const answers: string[] = [];
    const bar: HTMLElement = raiseBar_make('vm build store', (value: string): void => { answers.push(value); }, (): void => undefined, (): void => undefined);
    expect(bar.querySelector('.vm-raise-title')?.textContent).toBe('THIS NEEDS MANAGE MODE');
    const field: HTMLInputElement | null = bar.querySelector('input');
    expect(field?.type).toBe('password');
    (field as HTMLInputElement).value = 'secret';
    ([...bar.querySelectorAll('button')].find((pill: HTMLButtonElement): boolean => pill.textContent === 'SWITCH TO MANAGE') as HTMLButtonElement).click();
    expect(answers).toEqual(['secret']);
    expect(field?.value).toBe('');
  });
});

describe('landing on the Trusted Domains', () => {
  it('is asked by land=domains, and by nothing else', () => {
    expect(landing_isDomains('?door&land=domains')).toBe(true);
    expect(landing_isDomains('?door')).toBe(false);
    expect(landing_isDomains('?land=files')).toBe(false);
  });
});
