/**
 * @jest-environment jsdom
 */
/**
 * @file The hosts of the script screen, the VM controller and the TD
 * controller: on a narrow display each runs its line as text, in its own
 * words; up, the VM's names are told after its open even when the screen
 * was left meanwhile; edits left unsaved are said and offered again; a
 * question asked while the screen is away waits for it and stands when it
 * opens; the line in flight is the screen's own while it runs.
 *
 * Seam: the screens are stand-ins that keep the hooks they are given and
 * record what is asked of them; the voice is silent.
 */
import { afterEach, describe, it, expect, jest } from '@jest/globals';
import type { ExecuteOutcome } from '../../src/calypso/client.js';

/** What a stand-in screen was asked to do, in order. */
const did: string[] = [];
/** The hooks the last screen was made with. */
let hooksGiven: { run: (line: string) => Promise<unknown>; leave: () => void } | null = null;
/** The open a stand-in screen holds until a test lets it end. */
let openRelease: () => void = (): void => undefined;
/** The draft a stand-in screen hands back when left. */
let draftHeld: { path: string; text: string; read: string; edits: number } | null = null;

/** A screen that draws nothing, keeps its hooks and records what is asked of it. */
class FakeScreen {
  public readonly root: HTMLElement = document.createElement('div');
  constructor(given: { run: (line: string) => Promise<unknown>; leave: () => void }) { hooksGiven = given; did.push('made'); }
  screen_show(): void { did.push('show'); }
  open(path: string): Promise<void> { did.push(`open ${path}`); return new Promise((resolve) => { openRelease = resolve; }); }
  vm_open(name: string): Promise<void> { did.push(`vm_open ${name}`); return new Promise((resolve) => { openRelease = resolve; }); }
  vms_get(): string[] { return ['store', 'lone']; }
  following_is(): boolean { return false; }
  ask_detach(): null { return null; }
  draft_detach(): typeof draftHeld { return draftHeld; }
  draft_offer(draft: { path: string }): void { did.push(`offered ${draft.path}`); }
  dispose(): void { did.push('dispose'); }
  frame_restore(): boolean { return false; }
  ask_take(message: string, _kind?: string, about?: { raise: string | null }): Promise<string | null> { did.push(`ask ${message}${about?.raise == null ? '' : ` · door for ${about.raise}`}`); return Promise.resolve('y'); }
  output_take(): void { /* nothing drawn */ }
  taskEnded_take(): void { /* nothing drawn */ }
  mode_refresh(): void { /* nothing drawn */ }
  view_get(): string { return ''; }
  vm_get(): string { return ''; }
  path_get(): string { return ''; }
  steps_get(): unknown[] { return []; }
  asking_is(): boolean { return false; }
}
jest.unstable_mockModule('../../src/features/vm/screen.js', () => ({ VmScreen: FakeScreen }));
jest.unstable_mockModule('../../src/features/script/screen.js', () => ({ ScriptScreen: FakeScreen }));
jest.unstable_mockModule('../../src/lcars/synth.js', () => ({ synthVoice: { preload: (): void => undefined, cue_play: (): void => undefined, pill_play: (): void => undefined } }));

const { vmController_wire } = await import('../../src/app/vmController.js');
const { ARGUS_RAISE_PURPOSE, raiseAsk_make } = await import('../../src/app/lineRun.js');
const { scriptScreen_wire } = await import('../../src/app/scriptScreen.js');
const { tdController_wire, CONTROLLER_MIN_WIDTH, TD_CONTROLLER_MIN_WIDTH } = await import('../../src/app/tdController.js');

/** The lines the client was asked, and the notes the terminal was given. */
const executed: string[] = [];
const notes: string[] = [];

/**
 * A host context whose client answers every line with the outcome given, or throws.
 *
 * @param outcome - What each line answers; an Error to throw it.
 * @returns The context.
 */
function context_make(outcome: ExecuteOutcome | Error): never {
  const client = {
    line_execute: async (line: string, options: { line_sent?: (id: string) => void }): Promise<ExecuteOutcome> => {
      executed.push(line);
      options.line_sent?.('id-1');
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
    stop_send: (): void => undefined,
  };
  return { client, manage_is: () => true, elevation_is: () => false, elevate_ask: async () => false, terminal: { line_note: (line: string): void => { notes.push(line); } } } as never;
}

const width_set = (value: number): void => { Object.defineProperty(window, 'innerWidth', { value, configurable: true }); };
const settle = async (rounds: number = 4): Promise<void> => { for (let i: number = 0; i < rounds; i++) await new Promise((resolve) => { setTimeout(resolve, 0); }); };
const escape_press = (): void => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); };

afterEach(() => {
  did.length = 0;
  executed.length = 0;
  notes.length = 0;
  draftHeld = null;
  for (let i: number = 0; i < 3; i++) escape_press();
});

describe('the screens\' hosts', () => {
  it('on a narrow display each runs its line as text, in its own words, and says a failure', async () => {
    width_set(CONTROLLER_MIN_WIDTH - 1);
    const answer: ExecuteOutcome = { envelopes: [{ rendered: 'one\n', renderedErr: 'two\n' }] } as never;
    const vm = vmController_wire(context_make(answer), () => undefined);
    const script = scriptScreen_wire(context_make(answer));
    const td = tdController_wire(context_make(answer), () => undefined);
    expect(await vm.open('my vm')).toBe(`vm: the controller needs a display at least ${CONTROLLER_MIN_WIDTH} px wide; this one is ${CONTROLLER_MIN_WIDTH - 1}, so the line runs as text\none\ntwo`);
    expect(await vm.open('')).toContain('so the line runs as text');
    expect(await script.open('/scripts/mine/a b.mise')).toBe(`scripts: the screen needs a display at least ${CONTROLLER_MIN_WIDTH} px wide; this one is ${CONTROLLER_MIN_WIDTH - 1}, so the line runs as text\none\ntwo`);
    expect(await script.open('')).toContain('scripts: the screen needs');
    // The TD controller takes a phone: only a narrower screen than one is refused.
    width_set(TD_CONTROLLER_MIN_WIDTH - 1);
    expect(await td.open('east')).toBe(`cluster: the controller needs a screen at least ${TD_CONTROLLER_MIN_WIDTH} px wide; this one is ${TD_CONTROLLER_MIN_WIDTH - 1}, so the line runs as text\none\ntwo`);
    expect(executed).toEqual(["vm status 'my vm'", 'vm status', "play '/scripts/mine/a b.mise' --status", 'scripts', 'cluster east']);
    width_set(CONTROLLER_MIN_WIDTH - 1);
    const failing = vmController_wire(context_make(new Error('no session')), () => undefined);
    expect(await failing.open('store')).toBe(`vm: the controller needs a display at least ${CONTROLLER_MIN_WIDTH} px wide; this one is ${CONTROLLER_MIN_WIDTH - 1}, so the line runs as text\nno session`);
    width_set(CONTROLLER_MIN_WIDTH);
  });

  it('the VM\'s names are told once its open ends, though the screen was left meanwhile', async () => {
    width_set(CONTROLLER_MIN_WIDTH);
    const seen: string[][] = [];
    const vm = vmController_wire(context_make({ envelopes: [] } as never), (names: string[]) => { seen.push(names); });
    expect(await vm.open('store')).toBe('vm: the VM controller takes the display on store (Esc or LEAVE gives it back)');
    expect(vm.active_is()).toBe(true);
    escape_press();
    expect(vm.active_is()).toBe(false);
    openRelease();
    await settle();
    expect(seen).toEqual([['store', 'lone']]);
    expect(did).toEqual(['made', 'show', 'vm_open store', 'dispose']);
  });

  it('edits left unsaved are said in the console and offered to the screen when it opens again', async () => {
    width_set(CONTROLLER_MIN_WIDTH);
    const script = scriptScreen_wire(context_make({ envelopes: [] } as never));
    await script.open('/scripts/mine/store.mise');
    draftHeld = { path: '/scripts/mine/store.mise', text: 'x', read: 'y', edits: 2 };
    escape_press();
    expect(notes).toEqual(['scripts: /scripts/mine/store.mise: 2 edits not saved, kept: they stand again when it opens, until SAVE']);
    draftHeld = null;
    await script.open('/scripts/mine/store.mise');
    expect(did).toContain('offered /scripts/mine/store.mise');
    escape_press();
    const vm = vmController_wire(context_make({ envelopes: [] } as never), () => undefined);
    await vm.open('store');
    draftHeld = { path: '/scripts/mine/store.mise', text: 'x', read: 'y', edits: 1 };
    escape_press();
    expect(notes.at(-1)).toBe('vm: /scripts/mine/store.mise: an edit not saved, kept: they stand again when it opens, until SAVE');
  });

  it('only the question this page asked to raise is the door, held or standing; the session\'s own, alike in words and purpose, never is', async () => {
    width_set(CONTROLLER_MIN_WIDTH);
    const words: string = 'MANAGE · your password, for: vm build store · keeps READ';
    const vm = vmController_wire(context_make({ envelopes: [] } as never), () => undefined);
    // Asked while the screen is away, both are held; the session's is restored first, as a plain question.
    const session: Promise<string | null> = vm.ask({ message: words, kind: 'secret', purpose: ARGUS_RAISE_PURPOSE, subject: { line: 'vm build store' } });
    await vm.open('store');
    openRelease();
    await settle();
    expect(await session).toBe('y');
    expect(did).toContain(`ask ${words}`);
    expect(did.some((entry: string): boolean => entry.includes('door for'))).toBe(false);
    // This page's own, standing: the door.
    expect(await vm.ask(raiseAsk_make('vm build store', words))).toBe('y');
    expect(did.at(-1)).toBe(`ask ${words} · door for vm build store`);
    // Left, its own is held, and stands again as the door when the screen opens: the mark travels with the question.
    escape_press();
    did.length = 0;
    const held: Promise<string | null> = vm.ask(raiseAsk_make('vm build store', words));
    expect(did).toEqual([]);
    await vm.open('store');
    openRelease();
    await settle();
    expect(await held).toBe('y');
    expect(did).toContain(`ask ${words} · door for vm build store`);
  });

  it('a question asked while the screen is away waits for it and stands once it opens; the line in flight is the screen\'s own', async () => {
    width_set(CONTROLLER_MIN_WIDTH);
    const vm = vmController_wire(context_make({ envelopes: [] } as never), () => undefined);
    const held: Promise<string | null> = vm.ask({ message: 'go on?', kind: 'confirm' } as never);
    expect(vm.running_is()).toBe(false);
    await vm.open('store');
    expect(did).not.toContain('ask go on?');
    openRelease();
    await settle();
    expect(did).toContain('ask go on?');
    expect(await held).toBe('y');
    let owned: boolean = false;
    const ran: Promise<unknown> = (hooksGiven as { run: (line: string) => Promise<unknown> }).run('vm build store');
    owned = vm.line_owns('id-1');
    expect(owned).toBe(true);
    await ran;
    expect(vm.line_owns('id-1')).toBe(false);
    expect(vm.running_is()).toBe(false);
  });
});
