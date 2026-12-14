/**
 * @jest-environment jsdom
 */
/**
 * @file The door with no takeover standing: the console drawer opened,
 * closed or open alike; with the terminal console the page's own door on a
 * sheet over the stage (its transcript is hidden); with the transcript
 * console the transcript's door line. Never a plain hidden question.
 */
import { describe, it, expect } from '@jest/globals';
import { consoleRaise_ask } from '../../src/app/lineRun.js';
import type { AskRequest } from '../../src/console/terminal.js';

/** A transcript that records what it was asked. */
function transcript_make(asked: AskRequest[]): { ask_open: (request: AskRequest) => Promise<string | null> } {
  return { ask_open: async (request: AskRequest): Promise<string | null> => { asked.push(request); return 'pw'; } };
}

describe('the door with no takeover', () => {
  for (const closed of [true, false]) {
    it(`with the terminal console stands as the page's door on a sheet, the drawer ${closed ? 'opened' : 'kept open'}`, async () => {
      let drawerClosed: boolean = closed;
      const asked: AskRequest[] = [];
      const consoleMode = { terminal_is: (): boolean => true, question_sheet: async (): Promise<string | null> => 'a plain question' };
      const answered: Promise<string | null> = consoleRaise_ask({ consoleMode, consoleClosedSet: (value: boolean): void => { drawerClosed = value; }, terminal: transcript_make(asked) }, 'stratus oci manage', 'MANAGE · words the page never shows');
      expect(drawerClosed).toBe(false);
      const door: HTMLElement = document.querySelector('.raise-sheet .vm-raise') as HTMLElement;
      expect(door.querySelector('.vm-raise-title')?.textContent).toBe('THIS NEEDS MANAGE MODE');
      expect(door.textContent).not.toContain('words the page never shows');
      (door.querySelector('#ss-errand-input') as HTMLInputElement).value = 'secret';
      ([...door.querySelectorAll('button')].find((button) => button.textContent === 'SWITCH TO MANAGE') as HTMLButtonElement).click();
      expect(await answered).toBe('secret');
      expect(document.querySelector('.raise-sheet')).toBeNull();
      expect(asked).toEqual([]);
    });
  }

  it('with the transcript console is the transcript\'s door line, the drawer opened', async () => {
    let drawerClosed: boolean = true;
    const asked: AskRequest[] = [];
    expect(await consoleRaise_ask({ consoleMode: null, consoleClosedSet: (value: boolean): void => { drawerClosed = value; }, terminal: transcript_make(asked) }, 'vm build store', 'm')).toBe('pw');
    expect(drawerClosed).toBe(false);
    expect(asked).toEqual([{ message: 'm', kind: 'secret', focus: true, raise: 'vm build store' }]);
  });
});
