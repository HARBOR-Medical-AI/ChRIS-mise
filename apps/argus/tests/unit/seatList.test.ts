/**
 * @jest-environment jsdom
 */
import { describe, expect, it } from '@jest/globals';
import { seatList_draw } from '../../src/features/takeover/seatList.js';

/** A pill, the one the screen is on or not. */
function pill_make(name: string, current: boolean = false): HTMLElement {
  const pill: HTMLElement = document.createElement('button');
  pill.textContent = name;
  pill.setAttribute('aria-current', String(current));
  return pill;
}

/** Draws HUB and SPOKE with one of them current, and says which were brought into view. */
function drawn_note(seat: HTMLElement, current: string): string[] {
  const shown: string[] = [];
  const pills: HTMLElement[] = ['HUB', 'SPOKE'].map((name: string): HTMLElement => {
    const pill: HTMLElement = pill_make(name, name === current);
    pill.scrollIntoView = (): void => { shown.push(name); };
    return pill;
  });
  seatList_draw(seat, pills, pill_make('+ NEW'));
  return shown;
}

describe('the list in the head', () => {
  it('keeps + NEW out of the part that scrolls', () => {
    const seat: HTMLElement = document.createElement('div');
    drawn_note(seat, 'HUB');
    expect([...seat.children].map((child) => child.textContent)).toEqual(['HUBSPOKE', '+ NEW']);
  });

  it('stays where it was scrolled to when drawn again, and shows the current one only when it changes', () => {
    const seat: HTMLElement = document.createElement('div');
    expect(drawn_note(seat, 'HUB')).toEqual(['HUB']);
    (seat.firstElementChild as HTMLElement).scrollTop = 40;
    expect(drawn_note(seat, 'HUB')).toEqual([]);
    expect(seat.firstElementChild?.scrollTop).toBe(40);
    expect(drawn_note(seat, 'SPOKE')).toEqual(['SPOKE']);
  });
});
