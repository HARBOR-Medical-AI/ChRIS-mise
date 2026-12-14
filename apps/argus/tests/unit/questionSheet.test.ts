/**
 * @jest-environment jsdom
 */
/**
 * @file The question sheet has one owner: a new question settles the one it
 * displaces as cancelled (null), whichever kind each is, and every caller
 * settles exactly once; the console's line is freed with it.
 */
import { describe, it, expect } from '@jest/globals';
import { question_stand, raiseSheet_ask, sessionSheet_ask } from '../../src/app/asks.js';
import { shareSheet_open, viewSheet_ask } from '../../src/app/shareView.js';
import type { ArgusTerminal } from '../../src/console/terminal.js';

/** A transcript whose question stands until it is settled; it counts what was open. */
function terminal_make(): { terminal: ArgusTerminal; open: () => boolean } {
  let pending: ((answer: string | null) => void) | null = null;
  const terminal = {
    ask_isOpen: (): boolean => pending !== null,
    ask_open: (): Promise<string | null> => new Promise((resolve) => { pending = resolve; }),
    ask_settle: (answer: string | null): boolean => { const one = pending; pending = null; one?.(answer); return one !== null; },
    ask_note: (): ((answer: string | null) => void) => (): void => undefined,
  } as unknown as ArgusTerminal;
  return { terminal, open: (): boolean => pending !== null };
}

/** Records each settlement of a caller's promise. */
function settlements_track(asked: Promise<string | null>, into: Array<string | null>): void {
  void asked.then((value: string | null): void => { into.push(value); });
}

const flush = async (): Promise<void> => { for (let i: number = 0; i < 4; i++) await Promise.resolve(); };

/** Presses the door's SWITCH TO MANAGE with a password. */
function door_answer(value: string): void {
  const door: HTMLElement = document.querySelector('.raise-sheet .vm-raise') as HTMLElement;
  (door.querySelector('#ss-errand-input') as HTMLInputElement).value = value;
  ([...door.querySelectorAll('button')].find((button) => button.textContent === 'SWITCH TO MANAGE') as HTMLButtonElement).click();
}

describe('the question sheet', () => {
  it('a door displaced by a door is settled as cancelled; the new one answers; one sheet stands', async () => {
    const first: Array<string | null> = [];
    const second: Array<string | null> = [];
    settlements_track(raiseSheet_ask('vm build store'), first);
    settlements_track(raiseSheet_ask('vm teardown store'), second);
    await flush();
    expect(first).toEqual([null]);
    expect(document.querySelectorAll('.question-sheet')).toHaveLength(1);
    door_answer('pw');
    await flush();
    expect(second).toEqual(['pw']);
    expect(first).toEqual([null]);
    expect(document.querySelectorAll('.question-sheet')).toHaveLength(0);
  });

  it('a door displaced by the session\'s question is settled; the session\'s answers once', async () => {
    const { terminal, open } = terminal_make();
    const door: Array<string | null> = [];
    const session: Array<string | null> = [];
    settlements_track(raiseSheet_ask('vm build store'), door);
    settlements_track(sessionSheet_ask(terminal, { kind: 'text', message: 'Name?' }), session);
    await flush();
    expect(door).toEqual([null]);
    expect(open()).toBe(true);
    terminal.ask_settle('store');
    await flush();
    expect(session).toEqual(['store']);
    expect(door).toEqual([null]);
    expect(document.querySelectorAll('.question-sheet')).toHaveLength(0);
  });

  it('the session\'s question displaced by a door is settled, its console line freed; the door answers once', async () => {
    const { terminal, open } = terminal_make();
    const session: Array<string | null> = [];
    const door: Array<string | null> = [];
    settlements_track(sessionSheet_ask(terminal, { kind: 'text', message: 'Name?' }), session);
    await flush();
    expect(open()).toBe(true);
    settlements_track(raiseSheet_ask('vm build store'), door);
    await flush();
    expect(session).toEqual([null]);
    expect(open()).toBe(false);
    door_answer('pw');
    await flush();
    expect(door).toEqual(['pw']);
    expect(session).toEqual([null]);
  });

  it('a displaced session sheet cancels only its own question: a pane\'s question survives, the console line is freed', async () => {
    const { terminal, open } = terminal_make();
    const session: Array<string | null> = [];
    const onPane: Array<string | null> = [];
    const door: Array<string | null> = [];
    const pane: HTMLElement = document.createElement('div');
    document.body.appendChild(pane);
    settlements_track(sessionSheet_ask(terminal, { kind: 'text', message: 'Name?' }), session);
    await flush();
    settlements_track(question_stand(terminal, pane, { kind: 'text', message: 'Title?' }), onPane);
    await flush();
    settlements_track(raiseSheet_ask('stratus oci manage'), door);
    await flush();
    expect(session).toEqual([null]);
    expect(open()).toBe(false);
    expect(onPane).toEqual([]);
    expect(pane.querySelector('.ask-bar')).not.toBeNull();
    (pane.querySelector('.ask-bar-field') as HTMLInputElement).value = 'mine';
    (pane.querySelector('.ask-bar-commit') as HTMLButtonElement).click();
    await flush();
    expect(onPane).toEqual(['mine']);
    door_answer('pw');
    await flush();
    expect(door).toEqual(['pw']);
    pane.remove();
  });

  it('a received view displacing the door settles the door; dismissing the view leaves no sheet', async () => {
    const door: Array<string | null> = [];
    settlements_track(raiseSheet_ask('stratus oci manage'), door);
    const viewed: Promise<boolean> = viewSheet_ask(['view runs'], new Map(), 'a link');
    await flush();
    expect(door).toEqual([null]);
    ([...document.querySelectorAll('.view-ask button')].find((button) => button.textContent === 'NOT NOW') as HTMLButtonElement).click();
    await expect(viewed).resolves.toBe(false);
    expect(document.querySelectorAll('.share-sheet')).toHaveLength(0);
  });

  it('the share sheet displacing the door settles the door', async () => {
    const door: Array<string | null> = [];
    settlements_track(raiseSheet_ask('stratus oci manage'), door);
    const sheet: HTMLElement = shareSheet_open('desktop clear', { writeText: async (): Promise<void> => undefined });
    await flush();
    expect(door).toEqual([null]);
    expect(document.querySelectorAll('.share-sheet')).toHaveLength(1);
    (sheet.querySelector('.share-close') as HTMLButtonElement).click();
    expect(document.querySelectorAll('.share-sheet')).toHaveLength(0);
  });
});
