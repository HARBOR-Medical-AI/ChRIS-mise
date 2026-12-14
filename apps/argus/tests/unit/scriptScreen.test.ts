/**
 * @jest-environment jsdom
 */
/**
 * @file The script screen: the library listed from `ls /scripts`, a script
 * opened makes its lines the rail with each seat's state, a step's pill sends
 * its line as it stands after the form changed it, VM NEW's sliders come from
 * `vm limits` and re-ask `vm cost` (the newest answer wins, the price list's
 * read said), VM NEW holds its build (DECLARE, BUILD, and the note a
 * declaration not built wears), the engine's question stands on the strip,
 * and the user lines gather under USERS where ADD appends and sends.
 */
import { describe, it, expect } from '@jest/globals';
import type { QuietAnswer, ScriptHooks } from '../../src/features/script/hooks.js';
import { ScriptScreen } from '../../src/features/script/screen.js';
import { lineOption_get, type RunEnd } from '../../src/features/script/model.js';
import { args_tokenize } from '../../../../packages/brasa/src/lib/parser.js';
import { askAbout_read, AskKeeper, type LineInFlight } from '../../src/app/lineRun.js';
import type { SurfaceAsk } from '../../src/calypso/client.js';
import { textChunkings_list } from '@fnndsc/menu/ansi';

const STORE_TEXT: string = [
  'net new chrisproject-services --cidr 10.20.0.0/16',
  'vm new store --net chrisproject-services --open 80,443 --vcpu 2 --memory 8 --disk 50 --data 50 --data-backup daily --os ubuntu-26.04',
  'vm build store',
  'chris deploy store --profile minimal --compute NERC --host cube.chrisproject.org',
  'chris user add rudolph --email rudolph@example.org',
].join('\n');

const LIMITS = { shape: 'VM.Standard.E5.Flex', family: 'E5', vcpu: { min: 2, max: 252, step: 2 }, memory: { min: 1, max: 2098, perVcpu: { min: 0.5, max: 32 } }, disk: { min: 50, max: 32768 }, data: { min: 50, max: 32768 } };

/** The task running a line now, by line number, as `play --status` would carry it. */
let runningAt: Record<number, string> = {};

/** What `play --status` says of a line, by line number, beyond its state's usual word. */
let detailAt: Record<number, string> = {};
/** What `chris status` answers; null: no model (unread). */
let chrisRows: unknown[] | null = null;

/** The session's answers to the screen's quiet lines, as a fake stratus would give them. */
function answer_make(line: string, states: string[]): QuietAnswer {
  const envelope = (model: { kind: string; data: unknown }, rendered: string = ''): QuietAnswer => ({ envelopes: [{ rendered, model, status: 'ok' }] });
  if (line === 'ls /scripts') return envelope({ kind: 'fs.listing', data: [{ path: '/scripts', items: [{ name: 'chrisproject', type: 'source', status: 'cloned', title: 'git@github.com:HARBOR-Medical-AI/infra.git chrisproject' }, { name: 'mine', type: 'dir' }] }] });
  if (line === 'ls /scripts/chrisproject') return envelope({ kind: 'fs.listing', data: [{ path: '/scripts/chrisproject', items: [{ name: 'store.mise', type: 'script' }] }] });
  if (line === 'ls /scripts/mine') return envelope({ kind: 'fs.listing', data: [{ path: '/scripts/mine', items: [] }] });
  if (line.startsWith('cat ')) return { envelopes: [{ rendered: `${STORE_TEXT}\n`, status: 'ok' }] };
  if (line.startsWith('play ') && line.endsWith('--status')) {
    const lines = STORE_TEXT.split('\n').map((text: string, index: number) => ({ number: index + 1, text, state: states[index] ?? null, detail: detailAt[index + 1] ?? (states[index] === 'done' ? 'unchanged' : ''), ...(runningAt[index + 1] === undefined ? {} : { running: runningAt[index + 1] }) }));
    return envelope({ kind: 'manifest.status', data: { manifest: 'store', lines } });
  }
  if (line.startsWith('chris deploy ') && line.endsWith(' --plan') && chrisRows !== null && chrisRows.length === 0) return envelope({ kind: 'stratus.chris.plan', data: { vm: 'store', changes: ['a first deploy: CUBE (minimal) with its workers, Postgres, dragonfly, nats and pfcon are put up', 'compute NERC', 'CUBE at https://cube.chrisproject.org/'], restarts: [], sessions: null, asks: true, first: true } });
  if (line === 'chris status' && chrisRows !== null) return envelope({ kind: 'stratus.chris.status', data: { chris: chrisRows } });
  if (line === 'vm limits') return envelope({ kind: 'stratus.vm.limits', data: LIMITS });
  if (line === 'net status') return envelope({ kind: 'stratus.net.status', data: { read: '2026-11-05T06:10:00.000Z', nets: [{ name: 'chrisproject-services', state: 'built', cidr: '10.20.0.0/16', builtCidr: '10.20.0.0/16', stands: { cidr: '10.20.0.0/16', at: '2026-11-05T06:10:00.000Z' }, stack: { id: 'ocid1.ormstack.net', state: 'active' }, bastion: 'ocid1.bastion.net', admits: '134.174.21.21/32', subnet: 'ocid1.subnet.net' }] } });
  if (line.startsWith('vm cost')) {
    const memory: number = Number(line.match(/--memory (\d+)/)?.[1] ?? 8);
    const spec = { net: 'chrisproject-services', open: [80, 443], vcpu: 2, memory, disk: 50, data: 50, dataBackup: 'daily', os: 'ubuntu-26.04' };
    const cost = { machineHour: 0.04 + memory * 0.0015, dataHour: 0.003, currency: 'USD' };
    // Bare, each VM also priced as it runs, read from the tenancy: its machine torn down, only its kept data bills.
    const row = line === 'vm cost' ? { name: 'store', declared: true, spec, cost, changes: [], before: null, runs: { rate: { machineHour: 0, dataHour: 0.003, currency: 'USD' }, at: '2026-11-05T16:20:00.000Z' } } : { name: 'store', declared: true, spec, cost, changes: memory === 8 ? [] : [`memory 8 → ${memory}`], before: memory === 8 ? null : { machineHour: 0.052, dataHour: 0.003, currency: 'USD' } };
    return envelope({ kind: 'stratus.vm.cost', data: { vms: [row], pricesRead: '2026-11-04T23:41:00.000Z' } });
  }
  return { envelopes: [{ rendered: '', status: 'ok' }] };
}

/** A screen over hooks that record the lines sent and asked; with `held`, a sent line holds the lane until `release` is called; a line starting with one of `refused` ends in an error. */
function screen_make(states: string[] = ['done', 'done', 'done', 'done', 'ready'], held: boolean = false, manage: boolean | null = true, elevate: ((line: string) => Promise<boolean>) | null = null, refused: string[] = [], make: (hooks: ScriptHooks) => ScriptScreen = (hooks: ScriptHooks): ScriptScreen => new ScriptScreen(hooks)): { screen: ScriptScreen; sent: string[]; asked: string[]; hooks: ScriptHooks; release: () => void } {
  const sent: string[] = [];
  const asked: string[] = [];
  let releases: Array<() => void> = [];
  const hooks: ScriptHooks = {
    run: (line: string): Promise<boolean> => {
      sent.push(line);
      const clean: boolean = !refused.some((start: string): boolean => line.startsWith(start));
      return held ? new Promise((resolve: (clean: boolean) => void): void => { releases.push((): void => resolve(clean)); }) : Promise.resolve(clean);
    },
    ask: async (line: string): Promise<QuietAnswer> => { asked.push(line); return answer_make(line, states); },
    stop: (): void => { sent.push('<stop>'); },
    leave: (): void => { sent.push('<leave>'); },
    manage_is: (): boolean | null => manage,
    elevate_ask: elevate,
    voice: { pill: (): void => undefined, cue: (): void => undefined },
  };
  const screen: ScriptScreen = make(hooks);
  document.body.append(screen.root);
  screen.screen_show();
  return { screen, sent, asked, hooks, release: (): void => { const pending: Array<() => void> = releases; releases = []; for (const resolve of pending) resolve(); } };
}

const button_named = (root: HTMLElement, text: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll('button')].find((button: HTMLButtonElement): boolean => (button.textContent ?? '').trim() === text);

const settle = async (rounds: number = 6): Promise<void> => { for (let i: number = 0; i < rounds; i++) await new Promise((resolve) => { setTimeout(resolve, 0); }); };

describe('the script screen', () => {
  it('reads the running line\'s output as one stream: an escape or a CRLF cut across chunks is never words', () => {
    const { screen } = screen_make();
    const text: string = '\x1b[32mdownloading😀\x1b[0m 3 of 9\r\nal\x1b]8;;https://x\x07most\x1b]8;;\x07 there\n';
    for (const chunks of textChunkings_list(text, 21)) {
      const said: string[] = [];
      (screen as unknown as { log_add: (text: string) => void }).log_add = (line: string): void => { said.push(line); };
      for (const chunk of chunks) screen.output_take(chunk);
      expect(said).toEqual(['downloading😀 3 of 9', 'almost there']);
    }
    screen.dispose();
    screen.root.remove();
  });

  it('opens on the library: the scripts listed with where each stands, and OPEN makes a script the rail', async () => {
    const { screen, asked } = screen_make();
    await screen.open('');
    await settle();
    expect(screen.view_get()).toBe('library');
    expect(asked).toEqual(expect.arrayContaining(['ls /scripts', 'ls /scripts/chrisproject', 'ls /scripts/mine', 'play /scripts/chrisproject/store.mise --status']));
    expect(screen.root.querySelector('.ss-script-name')?.textContent).toBe('store');
    expect(screen.root.querySelector('.ss-script-standing')?.textContent).toBe('4 DONE · 1 READY');
    expect(document.title).toBe('LIBRARY · SCRIPTS');
    button_named(screen.root, 'OPEN')?.click();
    await settle();
    expect(screen.path_get()).toBe('/scripts/chrisproject/store.mise');
    // VM NEW holds the build after it: one seat declares and builds.
    expect(screen.steps_get().map((step) => [step.label, step.state])).toEqual([['NET NEW', 'done'], ['VM NEW', 'done'], ['CHRIS DEPLOY', 'done'], ['USERS', 'ready']]);
    // The rail opens on the first step that needs the operator, and each seat wears its state.
    expect(screen.view_get()).toBe('users');
    expect([...screen.root.querySelectorAll('.takeover-gutter button[data-state]')].map((seat) => seat.getAttribute('data-state'))).toEqual(['done', 'done', 'done', 'ready']);
    expect(document.title).toBe('4 DONE · 1 READY · store');
    screen.dispose();
    screen.root.remove();
  });

  it('leaves the tab title alone once it is left: a read that answers late redraws nothing the page can see', () => {
    const { screen } = screen_make();
    screen.dispose();
    screen.root.remove();
    document.title = 'ARGUS';

    // What a late answer does: the screen draws again.
    screen.mode_refresh();

    expect(document.title).toBe('ARGUS');
  });

  it('a step\'s pill sends its line as the form left it, and the standing is read again after', async () => {
    const { screen, sent, asked } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    expect(screen.view_get()).toBe('line-1');
    expect(screen.root.querySelector('.ss-line-text')?.textContent).toBe('net new chrisproject-services --cidr 10.20.0.0/16');
    // What stands of the network, read from the tenancy, beside its line.
    await settle();
    const stands: string = screen.root.querySelector('.ss-col-side')?.textContent ?? '';
    expect(stands).toContain('THE NETWORK · AS IT STANDS');
    expect(stands).toContain('READ FROM THE TENANCY 06:10 UTC');
    expect(stands).toContain('10.20.0.0/16 (the VCN, read from the tenancy)');
    expect(stands).toContain('ACTIVE · ocid1.ormstack.net');
    expect(stands).toContain('admits 134.174.21.21/32');
    const cidr: HTMLInputElement | null = screen.root.querySelector('#ss-cidr-1');
    expect(cidr?.value).toBe('10.20.0.0/16');
    // The hand is in the field, as it is when a person types.
    cidr!.focus();
    cidr!.value = '10.30.0.0/16';
    cidr!.dispatchEvent(new Event('input'));
    expect(screen.root.querySelector('.ss-line-text')?.textContent).toBe('net new chrisproject-services --cidr 10.30.0.0/16');
    // The field is the one that was typed in, not one drawn in its place: what is being composed, undone or selected in it stays.
    expect(screen.root.querySelector('#ss-cidr-1')).toBe(cidr);
    // At the edit: the difference against what stands, beside the line, and SAVE at once; the field keeps the hand.
    expect(screen.root.querySelector('.ss-col-side')?.textContent).toContain('THIS LINE10.20.0.0/16 → 10.30.0.0/16: replaces the VCN and subnet and every machine on them (refused unless --allow-alter)');
    expect(button_named(screen.root, 'SAVE')).toBeDefined();
    expect(document.activeElement?.id).toBe('ss-cidr-1');
    asked.length = 0;
    // A declaration's pill says what it does: DECLARE.
    button_named(screen.root, 'DECLARE')?.click();
    await settle();
    expect(sent).toEqual(['net new chrisproject-services --cidr 10.30.0.0/16']);
    // Edited and not saved, the standing is read of the screen's own text, so the seat says the difference in the operator's direction.
    expect(asked.some((line: string): boolean => line.startsWith("play /scripts/chrisproject/store.mise --status --text='net new chrisproject-services --cidr 10.30.0.0/16"))).toBe(true);
    // Edited: the side column offers SAVE to the working copy.
    expect(screen.root.querySelector('.tdc-note-title')?.textContent).toBe('EDITED · NOT SAVED');
    button_named(screen.root, 'SAVE')?.click();
    await settle();
    expect(sent[1]?.startsWith("touch --withContents='net new chrisproject-services --cidr 10.30.0.0/16")).toBe(true);
    expect(sent[1]?.endsWith("' '/scripts/mine/store.mise'")).toBe(true);
    expect(screen.path_get()).toBe('/scripts/mine/store.mise');
    screen.dispose();
    screen.root.remove();
  });

  it('an option is typed where it stands: a space on the way to the next word is kept, and what is saved has it', async () => {
    const { screen, sent } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    const field: HTMLInputElement = screen.root.querySelector('#ss-cidr-1') as HTMLInputElement;
    field.focus();
    // The first keystroke: SAVE and the line's standing are current at once, and the field is still the field.
    field.value = 'two';
    field.setSelectionRange(3, 3);
    field.dispatchEvent(new Event('input'));
    expect(screen.root.querySelector('#ss-cidr-1')).toBe(field);
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(3);
    expect(button_named(screen.root, 'SAVE')).toBeDefined();
    expect(screen.root.querySelector('.tdc-chip')?.parentElement?.textContent).toContain('EDITED · NOT SAVED');
    expect(screen.root.querySelector(".ss-line[data-line='1'] .ss-line-state")?.textContent).toContain('EDITED');
    // A space typed before the next word: the field keeps it (it was lost at each keystroke, so no second word could follow).
    field.value = 'two ';
    field.dispatchEvent(new Event('input'));
    expect(field.value).toBe('two ');
    expect(screen.root.querySelector('.ss-line-text')?.textContent).toBe('net new chrisproject-services --cidr two');
    field.value = 'two words';
    field.dispatchEvent(new Event('input'));
    expect(field.value).toBe('two words');
    // The line, read as a line is read, holds the one value with its space: not two words that merely appear in it.
    const shown: string = screen.root.querySelector('.ss-line-text')?.textContent ?? '';
    expect(lineOption_get(shown, '--cidr')).toBe('two words');
    // Saved, the working copy holds that very line.
    button_named(screen.root, 'SAVE')?.click();
    await settle();
    // (The command quotes its contents for the shell; unquoted, they are the script's lines.)
    expect((sent.find((line: string): boolean => line.startsWith('touch --withContents=')) ?? '').replaceAll("'\\''", "'")).toContain(shown);
    screen.dispose();
    screen.root.remove();
  });

  it('two options edited on one line: each keeps what the other wrote, through a redraw and a save, and the kernel reads both back as typed', async () => {
    const { screen, sent } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-4"]')?.click();
    await settle();
    const field = (word: string): HTMLInputElement => screen.root.querySelector(`#ss-${word}-4`) as HTMLInputElement;
    const type = (word: string, value: string): void => { const input: HTMLInputElement = field(word); input.focus(); input.value = value; input.dispatchEvent(new Event('input')); };
    // A host with an apostrophe and a dollar in it, then the compute: the second edit must leave the first as it was written.
    type('host', "o'brien's $HOME box");
    type('compute', 'two words');
    const shown = (): string => [...screen.root.querySelectorAll('.ss-line-text')].map((one) => one.textContent ?? '').find((text: string): boolean => text.startsWith('chris deploy')) ?? '';
    expect(lineOption_get(shown(), '--host')).toBe("o'brien's $HOME box");
    expect(lineOption_get(shown(), '--compute')).toBe('two words');
    expect(lineOption_get(shown(), '--profile')).toBe('minimal');
    // The first field again, after the second: still one of each on the line.
    type('host', 'cube.example.org');
    expect(shown()).toBe("chris deploy store --profile minimal --compute 'two words' --host cube.example.org");
    type('host', "o'brien's $HOME box");
    // Drawn again from the line, each field shows what it holds.
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-4"]')?.click();
    await settle();
    expect(field('host').value).toBe("o'brien's $HOME box");
    expect(field('compute').value).toBe('two words');
    // Saved: the kernel reads the save line's content back as the script, and that script's line back as the two values.
    button_named(screen.root, 'SAVE')?.click();
    await settle();
    const save: string = sent.find((line: string): boolean => line.startsWith('touch --withContents=')) ?? '';
    const written: string = [...args_tokenize(save)][1]?.replace(/^--withContents=/, '') ?? '';
    const deploy: string = written.split('\n').find((line: string): boolean => line.startsWith('chris deploy')) ?? '';
    expect([...args_tokenize(deploy)]).toEqual(['chris', 'deploy', 'store', '--profile', 'minimal', '--compute', 'two words', '--host', "o'brien's $HOME box"]);
    screen.dispose();
    screen.root.remove();
  });

  it('a declaration whose verb is quoted is priced by a vm cost request, never by sending the declaration; an option typed like an option is its value', async () => {
    const { screen, asked, hooks } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    // The price is the screen's pricing's to ask (features/script/pricing.ts).
    const kept = (screen as unknown as { pricing: { stepCost_ask: (line: string) => void } }).pricing;
    const before: number = asked.length;
    kept.stepCost_ask("vm 'new' store --net chrisproject-services --disk 50");
    await new Promise((resolve) => { setTimeout(resolve, 160); });
    // The quiet request the screen made: the price of the declaration, with the declaration's own operands.
    expect(asked.slice(before)).toEqual(['vm cost store --net chrisproject-services --disk 50']);
    // A line that is no declaration asks for no price at all.
    const after: number = asked.length;
    kept.stepCost_ask('vm build store');
    await new Promise((resolve) => { setTimeout(resolve, 160); });
    expect(asked.slice(after)).toEqual([]);
    // Nor does a declaration with a second command or a redirect after it: nothing rides along with a price.
    for (const compound of ['vm new store --disk 50; rm -r /x', 'vm new store --disk 50 > /tmp/out']) {
      const at: number = asked.length;
      kept.stepCost_ask(compound);
      await new Promise((resolve) => { setTimeout(resolve, 160); });
      expect(asked.slice(at)).toEqual([]);
    }
    // The same punctuation inside a quoted operand is the operand's: one request, the operand as spelled.
    const quoted: number = asked.length;
    kept.stepCost_ask("vm new store --note 'a;b > c' --disk 50");
    await new Promise((resolve) => { setTimeout(resolve, 160); });
    expect(asked.slice(quoted)).toEqual(["vm cost store --note 'a;b > c' --disk 50"]);
    // From the field: a host typed as `--example` is the host's value on the line, read back and cleared whole.
    void hooks;
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-4"]')?.click();
    await settle();
    const host: HTMLInputElement = screen.root.querySelector('#ss-host-4') as HTMLInputElement;
    const shown = (): string => [...screen.root.querySelectorAll('.ss-line-text')].map((one) => one.textContent ?? '').find((text: string): boolean => text.startsWith('chris deploy')) ?? '';
    host.focus();
    host.value = '--example';
    host.dispatchEvent(new Event('input'));
    expect(shown()).toBe("chris deploy store --profile minimal --compute NERC --host '--example'");
    expect(lineOption_get(shown(), '--host')).toBe('--example');
    host.value = '';
    host.dispatchEvent(new Event('input'));
    expect(shown()).toBe('chris deploy store --profile minimal --compute NERC');
    screen.dispose();
    screen.root.remove();
  });

  it('VM NEW\'s sliders come from vm limits, move the line and re-ask vm cost; the cost column and the header show it', async () => {
    const { screen, asked } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
    await settle();
    expect(asked).toContain('vm limits');
    const memory: HTMLInputElement | null = screen.root.querySelector('#ss-slider-memory');
    expect(memory).not.toBeNull();
    expect(memory?.min).toBe('1');
    // Two vCPUs allow 64 GiB at most.
    expect(memory?.max).toBe('64');
    expect(memory?.value).toBe('8');
    memory!.value = '16';
    memory!.dispatchEvent(new Event('input'));
    expect(screen.root.querySelector('.ss-line-text')?.textContent).toContain('--memory 16');
    // The price is asked a moment after the last move.
    await new Promise((resolve) => { setTimeout(resolve, 400); });
    await settle();
    expect(asked.at(-1)).toBe('vm cost store --net chrisproject-services --open 80,443 --vcpu 2 --memory 16 --disk 50 --data 50 --data-backup daily --os ubuntu-26.04');
    expect(screen.root.querySelector('.ss-cost')?.textContent).toContain('memory 8 → 16');
    expect(screen.root.querySelector('.ss-cost')?.textContent).toContain('AS DECLARED');
    expect(screen.root.querySelector('.ss-header')?.textContent).toContain('THIS STEP');
    // What stands is what runs, with when it was read; the declaration is its own row, never priced as running.
    const head: string = screen.root.querySelector('.ss-header')?.textContent ?? '';
    expect(head).toContain('STANDS NOW$0.003/H · $2.19 A MONTH · READ 16:20');
    expect(head).toContain('AS DECLARED$0.055/H · $40.15 A MONTH · NOT WHAT RUNS');
    screen.dispose();
    screen.root.remove();
  });

  it('VM NEW holds its build: BUILD sends the declaration as shown and then the build, and a refused declaration builds nothing', async () => {
    const { screen, sent } = screen_make(['done', 'done', 'done', 'done', 'ready'], false, true, null, ['vm new']);
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
    await settle();
    // Both lines stand under the seat, and its pills are DECLARE and BUILD, the build in the billing tone.
    expect([...screen.root.querySelectorAll('.ss-line-text')].map((line) => line.textContent)).toEqual([expect.stringContaining('vm new store'), 'vm build store']);
    expect(button_named(screen.root, 'BUILD')?.classList.contains('tdc-pill-bill')).toBe(true);
    expect(button_named(screen.root, 'RUN')).toBeUndefined();
    const disk: HTMLInputElement = screen.root.querySelector('#ss-slider-disk') as HTMLInputElement;
    disk.value = '180';
    disk.dispatchEvent(new Event('input'));
    expect(button_named(screen.root, 'BUILD')?.title).toBe('sends: vm new store --net chrisproject-services --open 80,443 --vcpu 2 --memory 8 --disk 180 --data 50 --data-backup daily --os ubuntu-26.04, then vm build store');
    button_named(screen.root, 'BUILD')?.click();
    await settle();
    expect(sent).toEqual(['vm new store --net chrisproject-services --open 80,443 --vcpu 2 --memory 8 --disk 180 --data 50 --data-backup daily --os ubuntu-26.04']);
    // The refusal is said on the seat it was pressed on, with why, and stays there until the seat sends again.
    screen.output_take('vm new: store: the network is gone\n');
    const refusal: Element | null = screen.root.querySelector('.ss-note-refusal');
    expect(refusal?.querySelector('.tdc-note-title')?.textContent).toMatch(/^REFUSED · \d\d:\d\d$/);
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    expect(screen.root.querySelector('.ss-note-refusal')).toBeNull();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
    await settle();
    expect(screen.root.querySelector('.ss-note-refusal .tdc-note-title')?.textContent).toMatch(/^REFUSED · /);
    screen.dispose();
    screen.root.remove();
  });

  it('a build answered NO is not built here, though its line ran without error: what follows a line done does not follow a NO', async () => {
    const { screen, sent, hooks } = screen_make();
    // The session's own word for how each line ended: the build stopped at its question.
    hooks.run = async (line: string): Promise<RunEnd> => { sent.push(line); return { ok: true, declined: line === 'vm build store', why: [] }; };
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
    await settle();
    button_named(screen.root, 'BUILD')?.click();
    await settle();
    expect(sent.filter((line: string): boolean => line.startsWith('vm '))).toEqual([expect.stringContaining('vm new store'), 'vm build store']);
    const kept = screen as unknown as { builtHere: string | null; refusal: { declined: boolean; line: string } | null };
    expect(kept.builtHere).toBeNull();
    expect(kept.refusal).toMatchObject({ declined: true, line: 'vm build store' });
    // And a build that ran to its end is.
    hooks.run = async (line: string): Promise<RunEnd> => { sent.push(line); return { ok: true, declined: false, why: [] }; };
    button_named(screen.root, 'BUILD')?.click();
    await settle();
    expect(kept.builtHere).toBe('line-2');
    screen.dispose();
    screen.root.remove();
  });

  it('a refusal\'s reason is the session\'s own, never what the line happened to print on the way; with none given it says so', async () => {
    const { screen, sent, hooks } = screen_make();
    let why: string[] = ['the network is gone'];
    hooks.run = async (line: string): Promise<RunEnd> => { sent.push(line); screen.output_take('downloading 3 of 9\nalmost there\n'); return { ok: false, declined: false, why }; };
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    const kept = screen as unknown as { refusal: { why: string } | null; line_send: (line: string, step: string | null) => Promise<boolean> };
    await kept.line_send('net new chrisproject-services --cidr 10.20.0.0/16', 'line-1');
    expect(kept.refusal?.why).toBe('the network is gone');
    why = [];
    await kept.line_send('net new chrisproject-services --cidr 10.20.0.0/16', 'line-1');
    expect(kept.refusal?.why).toBe('the session refused it');
    screen.dispose();
    screen.root.remove();
  });

  it('a question its host placed with another line is not taken for the line this screen has in flight', async () => {
    const { screen, release } = screen_make(['done', 'done', 'ready', 'not yet', 'not yet'], true);
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-3"]')?.click();
    await settle();
    const kept = screen as unknown as { askLine: string | null; busy: { line: string } | null; line_send: (line: string, step: string | null) => Promise<boolean> };
    void kept.line_send('vm build store', 'line-3');
    await settle();
    expect(kept.busy?.line).toBe('vm build store');
    // Another line's question (a console line's, say), though it speaks of the same build: not this line's.
    void screen.ask_take('vm build store: Continue? [y/N]', 'confirm', { mine: false, line: null, purpose: 'stratus.vm.build', subject: { vm: 'store' }, raise: null });
    await settle();
    expect(kept.askLine).toBeNull();
    // The screen's own, as its host says: its line.
    void screen.ask_take('reworded entirely', 'confirm', { mine: true, line: 'vm build store', purpose: 'stratus.vm.build', subject: { vm: 'store' }, raise: null });
    await settle();
    expect(kept.askLine).toBe('vm build store');
    release();
    screen.dispose();
    screen.root.remove();
  });

  it('a declaration not built says so beside its price, with what a build would change; built, the note goes', async () => {
    detailAt = { 3: 'declared, not built: disk 50 → 180; the build plans and asks' };
    try {
      const { screen } = screen_make(['done', 'done', 'changed', 'done', 'ready']);
      await screen.open('/scripts/chrisproject/store.mise');
      await settle();
      expect(screen.steps_get()[1]?.state).toBe('changed');
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
      await settle();
      const note: HTMLElement | null = screen.root.querySelector('.tdc-col-cost .ss-note-declared');
      expect(note?.querySelector('.tdc-note-title')?.textContent).toBe('DECLARED · NOT BUILT');
      expect(note?.textContent).toContain('disk 50 → 180');
      expect(note?.textContent).toContain('BUILD applies it');
      screen.dispose();
      screen.root.remove();
      const { screen: built } = screen_make();
      await built.open('/scripts/chrisproject/store.mise');
      await settle();
      built.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
      await settle();
      expect(built.root.querySelector('.ss-note-declared')).toBeNull();
      built.dispose();
      built.root.remove();
    } finally {
      detailAt = {};
    }
  });

  it('the price list is read once and said so; an older price answering late never overwrites a newer', async () => {
    const { screen, hooks } = screen_make();
    const answered: Array<() => void> = [];
    const ask = hooks.ask;
    // The first price answers only when released, after the second has answered.
    hooks.ask = (line: string): Promise<QuietAnswer> => line.includes('--memory 16') ? new Promise((resolve) => { answered.push((): void => { void ask(line).then(resolve); }); }) : ask(line);
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
    await settle();
    const memory: HTMLInputElement = screen.root.querySelector('#ss-slider-memory') as HTMLInputElement;
    memory.value = '16';
    memory.dispatchEvent(new Event('input'));
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    memory.value = '24';
    memory.dispatchEvent(new Event('input'));
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    await settle();
    expect(screen.root.querySelector('.ss-cost')?.textContent).toContain('memory 8 → 24');
    for (const release of answered) release();
    await settle();
    expect(screen.root.querySelector('.ss-cost')?.textContent).toContain('memory 8 → 24');
    expect(screen.root.querySelector('.ss-cost')?.textContent).toContain('READ 23:41 UTC · KEPT FOR THE SESSION');
    screen.dispose();
    screen.root.remove();
  });

  it('the door is the page\'s own raise alone: a session\'s secret, alike in words and purpose, is the plain errand', async () => {
    const { screen } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    const session: Promise<string | null> = screen.ask_take('MANAGE · your password, for: vm build store · type it here', 'secret', { mine: false, line: null, purpose: 'argus.raise', subject: { line: 'vm build store' }, raise: null });
    expect(screen.root.querySelector('.vm-raise')).toBeNull();
    const plain: HTMLElement = screen.root.querySelector('.ss-body > .errand-bar') as HTMLElement;
    expect(plain.querySelector('.errand-caption')?.textContent).toBe('MANAGE · your password, for: vm build store · type it here');
    (plain.querySelector('#ss-errand-input') as HTMLInputElement).value = 'dummy';
    button_named(plain, 'SEND')?.click();
    expect(await session).toBe('dummy');
    const own: Promise<string | null> = screen.ask_take('MANAGE · your password, for: vm build store · type it here', 'secret', { mine: false, line: null, purpose: 'argus.raise', subject: { line: 'vm build store' }, raise: 'vm build store' });
    const door: HTMLElement = screen.root.querySelector('.vm-raise') as HTMLElement;
    expect(door.querySelector('.vm-raise-title')?.textContent).toBe('THIS NEEDS MANAGE MODE');
    expect(door.textContent).not.toContain('type it here');
    (door.querySelector('#ss-errand-input') as HTMLInputElement).value = 'dummy';
    button_named(door, 'SWITCH TO MANAGE')?.click();
    expect(await own).toBe('dummy');
    screen.dispose();
    screen.root.remove();
  });

  it('the strip reads what a question does from its purpose, never its words: the name field, its colour, its pill', async () => {
    const { screen } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    const strip: HTMLElement = screen.root.querySelector('.tdc-strip') as HTMLElement;
    // A teardown reworded entirely still asks the subject's name, in the destroying tone.
    const named: Promise<string | null> = screen.ask_take('Say it again, please.', 'text', { mine: false, line: null, purpose: 'stratus.vm.teardown', subject: { vm: 'store' }, raise: null });
    expect(strip.dataset['tone']).toBe('destroy');
    expect(strip.querySelector('.tdc-pair-label')?.textContent).toBe('NAME');
    expect((strip.querySelector('.tdc-strip-input') as HTMLInputElement).placeholder).toBe('store');
    expect(button_named(strip, 'DESTROY')?.disabled).toBe(true);
    button_named(strip, 'STOP')?.click();
    expect(await named).toBe('');
    // A question naming nothing, though its words say "type its name", "destroy" and "$1 an hour", is plain text in the plain tone.
    const unnamed: Promise<string | null> = screen.ask_take('Destroy it for $1 an hour? Type its name to go on:', 'text');
    expect(strip.dataset['tone']).toBe('plain');
    expect(strip.querySelector('.tdc-pair-label')?.textContent).toBe('ANSWER');
    expect(button_named(strip, 'SEND')).toBeDefined();
    button_named(strip, 'STOP')?.click();
    expect(await unnamed).toBe('');
    // rm -i's question is a removal by its purpose: the destroying tone and control, as before it was typed.
    const removal: Promise<string | null> = screen.ask_take("rm: remove 'notes.txt'? (y/n): ", 'confirm', { mine: false, line: null, purpose: 'fs.rm', subject: { path: 'notes.txt' }, raise: null });
    expect(strip.dataset['tone']).toBe('destroy');
    expect(button_named(strip, 'CONTINUE')?.className).toContain('tdc-pill-destroy');
    button_named(strip, 'STOP')?.click();
    expect(await removal).toBe('n');
    // A network built bills nothing, though its words say "bills": the plain tone.
    const net: Promise<string | null> = screen.ask_take('net build scratch: 6 to create. Nothing a network is made of bills. Continue? [y/N]', 'confirm', { mine: false, line: null, purpose: 'stratus.net.build', subject: { network: 'scratch' }, raise: null });
    expect(strip.dataset['tone']).toBe('plain');
    button_named(strip, 'STOP')?.click();
    expect(await net).toBe('n');
    screen.dispose();
    screen.root.remove();
  });

  it('the engine\'s question stands on the strip: CONTINUE sends y, a hidden word is typed unseen', async () => {
    const { screen } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    const answered: Promise<string | null> = screen.ask_take('store: build it at $0.052 an hour? [y/N] ', 'confirm', { mine: false, line: null, purpose: 'stratus.vm.build', subject: { vm: 'store' }, raise: null });
    expect(screen.asking_is()).toBe(true);
    const strip: HTMLElement | null = screen.root.querySelector('.tdc-strip');
    expect(strip?.hidden).toBe(false);
    expect(strip?.dataset['tone']).toBe('bill');
    button_named(strip as HTMLElement, 'CONTINUE')?.click();
    expect(await answered).toBe('y');
    expect(screen.asking_is()).toBe(false);
    // A hidden word goes through the errand's own bar across the body, not the strip; the field is emptied as it is read.
    const secret: Promise<string | null> = screen.ask_take('password for rudolph (empty: generate one): ', 'secret');
    expect(strip?.hidden).toBe(true);
    const bar: HTMLElement | null = screen.root.querySelector('.ss-body > .errand-bar');
    expect(bar?.querySelector('.errand-caption')?.textContent).toBe('password for rudolph (empty: generate one):');
    const input: HTMLInputElement | null = screen.root.querySelector('#ss-errand-input');
    expect(input?.type).toBe('password');
    expect(input?.classList.contains('errand-path')).toBe(true);
    input!.value = 'hunter2';
    input!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(await secret).toBe('hunter2');
    expect(input?.value).toBe('');
    expect(screen.root.querySelector('.ss-body > .errand-bar')).toBeNull();
    expect([...screen.root.querySelectorAll('.tdc-log-answer')].map((row) => row.textContent)).toEqual(['y', '(hidden)']);
    screen.dispose();
    screen.root.remove();
  });

  it('entered as READ, the header says so and every control that would act is held with the door as its reason; a VM declared or locked is held too; a network declared still runs', async () => {
    const { screen, sent } = screen_make(['done', 'done', 'ready', 'not yet', 'not yet'], false, false);
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    expect(screen.root.querySelector('.tdc-mode .tdc-condition-name')?.textContent).toBe('READ');
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
    await settle();
    // VM NEW's BUILD would act: held. Its DECLARE and the lock are kept in the tenancy, which READ would keep on this host
    // alone: held too (raised first where the session can be).
    const run: HTMLButtonElement | undefined = button_named(screen.root, 'BUILD · REFUSED');
    expect(run?.disabled).toBe(true);
    expect(run?.title).toContain('entered as READ');
    expect(run?.title).toContain('no door to check a password at');
    expect(button_named(screen.root, 'DECLARE · REFUSED')?.disabled).toBe(true);
    expect(button_named(screen.root, 'TEARDOWN · REFUSED')?.disabled).toBe(true);
    expect(button_named(screen.root, 'TEARDOWN · ALL · REFUSED')?.disabled).toBe(true);
    expect(button_named(screen.root, 'PROTECT · OFF · REFUSED')?.disabled).toBe(true);
    // NET NEW declares and builds nothing: DECLARE stands and sends.
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    button_named(screen.root, 'DECLARE')?.click();
    await settle();
    expect(sent).toEqual(['net new chrisproject-services --cidr 10.20.0.0/16']);
    // USERS: ADD is held by the door, not by the form.
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="users"]')?.click();
    await settle();
    expect(button_named(screen.root, 'ADD · REFUSED')?.disabled).toBe(true);
    // With MANAGE the chip says so and nothing is held by the door.
    const { screen: managed } = screen_make(['done', 'done', 'ready', 'not yet', 'not yet'], false, true);
    await managed.open('/scripts/chrisproject/store.mise');
    await settle();
    expect(managed.root.querySelector('.tdc-mode .tdc-condition-name')?.textContent).toBe('MANAGE');
    managed.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
    await settle();
    expect(button_named(managed.root, 'BUILD')?.disabled).toBe(false);
    screen.dispose(); screen.root.remove(); managed.dispose(); managed.root.remove();
  });

  it('entered as READ with a door, a control that would act asks the password first and sends only once MANAGE; refused, nothing is sent', async () => {
    const raised: string[] = [];
    let answer: boolean = false;
    const { screen, sent } = screen_make(['done', 'done', 'ready', 'not yet', 'not yet'], false, false, async (line: string): Promise<boolean> => { raised.push(line); return answer; });
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
    await settle();
    const run: HTMLButtonElement | undefined = button_named(screen.root, 'BUILD');
    expect(run?.disabled).toBe(false);
    expect(run?.classList.contains('tdc-pill-asks')).toBe(true);
    expect(run?.title).toContain('asks your password first');
    // The password is asked for the build before the declaration is sent: refused, nothing goes.
    run?.click();
    await settle();
    expect(raised).toEqual(['vm build store']);
    expect(sent).toEqual([]);
    answer = true;
    run?.click();
    await settle();
    expect(raised).toEqual(['vm build store', 'vm build store']);
    expect(sent).toEqual(['vm new store --net chrisproject-services --open 80,443 --vcpu 2 --memory 8 --disk 50 --data 50 --data-backup daily --os ubuntu-26.04', 'vm build store']);
    screen.dispose();
    screen.root.remove();
  });

  it('a step whose task runs is followed with wait: the rail opens on it, STOP FOLLOWING stops the follow and not the task, FOLLOW follows it again', async () => {
    runningAt = { 3: '/proc/steps/vm-store-apply-machine' };
    try {
      const { screen, sent, asked, release } = screen_make(['done', 'done', 'ready', 'not yet', 'not yet'], true);
      await screen.open('/scripts/chrisproject/store.mise');
      await settle();
      // The rail opens on the running step, the seat runs, and the session's own `wait` follows the task under the step.
      expect(screen.view_get()).toBe('line-2');
      expect(sent).toEqual(['wait /proc/steps/vm-store-apply-machine']);
      expect(screen.running_is()).toBe(true);
      expect(screen.following_is()).toBe(true);
      expect(screen.root.querySelector('.takeover-gutter button[data-view="line-2"]')?.classList.contains('ss-seat-running')).toBe(true);
      expect(screen.root.querySelector('.takeover-gutter button[data-view="line-2"] .ss-seat-mark')?.textContent).toBe('▶');
      expect(screen.root.querySelector('.tdc-condition-name')?.textContent).toBe('RUNNING');
      expect(screen.root.querySelector('.ss-note-running')?.textContent).toContain('/proc/steps/vm-store-apply-machine');
      // STOP FOLLOWING is the console's Ctrl-C: the stop is sent, the task is not touched.
      button_named(screen.root, 'STOP FOLLOWING')?.click();
      expect(sent).toEqual(['wait /proc/steps/vm-store-apply-machine', '<stop>']);
      release();
      await settle();
      // The lane is free, the task still runs: the header offers FOLLOW and does not follow unasked.
      expect(screen.running_is()).toBe(false);
      expect(sent.length).toBe(2);
      expect(screen.root.querySelector('.ss-header')?.textContent).toContain('not followed');
      button_named(screen.root, 'FOLLOW')?.click();
      await settle();
      expect(sent[2]).toBe('wait /proc/steps/vm-store-apply-machine');
      release();
      await settle();
      // The task's end, heard on the ambient channel, reads the standing again; the seat then reads what it is.
      runningAt = {};
      asked.length = 0;
      screen.taskEnded_take();
      await settle();
      expect(asked).toContain('play /scripts/chrisproject/store.mise --status');
      expect(screen.root.querySelector('.takeover-gutter button[data-view="line-2"] .ss-seat-mark')?.textContent).toBe('▸');
      expect(button_named(screen.root, 'FOLLOW')).toBeUndefined();
      screen.dispose();
      screen.root.remove();
    } finally {
      runningAt = {};
    }
  });

  it('leaving with a question standing carries it away unanswered: dispose never answers it, its keeper does', async () => {
    const { screen } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    let answered: string | null | undefined;
    void screen.ask_take('vm teardown store: remove its machine? Continue? [y/N]', 'confirm').then((value: string | null): void => { answered = value; });
    expect(screen.asking_is()).toBe(true);
    const carried = screen.ask_detach();
    expect(carried?.message).toBe('vm teardown store: remove its machine? Continue? [y/N]');
    expect(screen.asking_is()).toBe(false);
    screen.dispose();
    screen.root.remove();
    await settle();
    expect(answered).toBeUndefined();
    carried?.resolve('y');
    await settle();
    expect(answered).toBe('y');
  });

  it('a yes given here for a line this screen did not send reads RUNNING, with its commits shut, until its task is named, then follows it', async () => {
    try {
      const { screen, sent } = screen_make(['done', 'done', 'ready', 'not yet', 'not yet']);
      await screen.open('/scripts/chrisproject/store.mise');
      await settle();
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
      // The line is one sent before the screen was left: its host still holds it in flight, and says so.
      void screen.ask_take('vm build store: its data stands; the machine plan 3 to create. It bills: $0.052 an hour. Continue? [y/N]', 'confirm', { mine: true, line: 'vm build store', purpose: 'stratus.vm.build', subject: { vm: 'store' }, raise: null });
      await settle();
      button_named(screen.root, 'CONTINUE')?.click();
      await settle();
      // The daemon has not started the machine's task yet, and the standing still says READY: the line reads RUNNING all the same.
      const header = (): string => screen.root.querySelector('.ss-header')?.textContent ?? '';
      expect(header()).toContain('vm build store: answered yes, the act goes on');
      expect(button_named(screen.root, 'BUILD')?.disabled).toBe(true);
      expect(sent).toEqual([]);
      // Its task named by the next standing, the screen follows it.
      runningAt = { 3: '/proc/steps/vm-store-apply-machine' };
      await new Promise((resolve: (value: unknown) => void): void => { setTimeout(resolve, 1_700); });
      await settle();
      expect(sent).toEqual(['wait /proc/steps/vm-store-apply-machine']);
      screen.dispose();
      screen.root.remove();
    } finally {
      runningAt = {};
    }
  });

  it('leaving with edits not saved hands them to the host; the screen opened after lays them over the script and says they were kept', async () => {
    const { screen } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    expect(screen.draft_detach()).toBeNull();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    const cidr: HTMLInputElement | null = screen.root.querySelector('#ss-cidr-1');
    cidr!.value = '10.30.0.0/16';
    cidr!.dispatchEvent(new Event('input'));
    const draft = screen.draft_detach();
    expect(draft).toMatchObject({ path: '/scripts/chrisproject/store.mise', edits: 1 });
    expect(draft?.text.startsWith('net new chrisproject-services --cidr 10.30.0.0/16\n')).toBe(true);
    screen.dispose();
    screen.root.remove();
    const { screen: again } = screen_make();
    again.draft_offer(draft!);
    await again.open('/scripts/chrisproject/store.mise');
    await settle();
    again.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    expect(again.root.querySelector('.ss-line-text')?.textContent).toBe('net new chrisproject-services --cidr 10.30.0.0/16');
    expect(again.root.querySelector('.ss-note-draft')?.textContent).toMatch(/^UNSAVED EDITS KEPT · \d\d:\d\dThe edit you left with stands again, not saved: SAVE writes it to \/scripts\/mine\/store\.mise; nothing was built or billed\.$/);
    expect(button_named(again.root, 'SAVE')).toBeDefined();
    // Offered and opened elsewhere, the kept edits go back to the host as they came.
    const { screen: elsewhere } = screen_make();
    elsewhere.draft_offer(draft!);
    await elsewhere.open('');
    expect(elsewhere.draft_detach()).toEqual(draft);
    for (const one of [again, elsewhere]) { one.dispose(); one.root.remove(); }
  });

  it('a question standing when the screen is left is kept as it arrived and judged again when the screen opens: its own line still in flight owns it; the same line sent again under a new id does not', async () => {
    /** Leaves a screen with a build's question standing and opens another, as the host does, with the line then in flight. */
    const leave_return = async (flightOnReturn: LineInFlight | null): Promise<{ about: unknown; askLine: string | null }> => {
      const keeper: AskKeeper = new AskKeeper(60_000);
      const flight: LineInFlight = { id: 'argus-7', line: 'vm build store' };
      const request: SurfaceAsk = { message: 'reworded entirely', kind: 'confirm', executeId: 'argus-7', purpose: 'stratus.vm.build', subject: { vm: 'store' } };
      const { screen } = screen_make();
      await screen.open('/scripts/chrisproject/store.mise');
      await settle();
      // The host's ask: noted as it arrived, shown with whose it is now.
      keeper.standing_note(request);
      void screen.ask_take(request.message, request.kind, askAbout_read(request, flight));
      await settle();
      // The host's close: the standing question is kept, the screen goes.
      const standing = screen.ask_detach();
      keeper.standing_keep({ message: standing?.message ?? '', kind: standing?.kind ?? 'text' }, standing?.resolve ?? ((): void => undefined));
      screen.dispose();
      screen.root.remove();
      // The host's open: the kept question, read against the line in flight now.
      const { screen: again } = screen_make();
      await again.open('/scripts/chrisproject/store.mise');
      await settle();
      const waiting = keeper.held_take();
      expect(waiting?.request).toBe(request);
      void again.ask_take(waiting?.request.message ?? '', waiting?.request.kind ?? 'text', askAbout_read(waiting?.request ?? request, flightOnReturn));
      await settle();
      const kept = again as unknown as { ask: { about: unknown } | null; askLine: string | null };
      const seen = { about: kept.ask?.about, askLine: kept.askLine };
      again.dispose();
      again.root.remove();
      return seen;
    };
    // The same line, still in flight: the question is its own, over its line.
    expect(await leave_return({ id: 'argus-7', line: 'vm build store' })).toEqual({ about: { mine: true, line: 'vm build store', purpose: 'stratus.vm.build', subject: { vm: 'store' }, raise: null }, askLine: 'vm build store' });
    // The line ended while the screen was away and was sent again: the same words, a new id. The kept question is that one's no more.
    expect(await leave_return({ id: 'argus-12', line: 'vm build store' })).toEqual({ about: { mine: false, line: null, purpose: 'stratus.vm.build', subject: { vm: 'store' }, raise: null }, askLine: null });
    // Nothing in flight on return: nobody's.
    expect(await leave_return(null)).toMatchObject({ about: { mine: false, line: null }, askLine: null });
  });

  it('a question that arrives while the screen is still opening stays: the older one held for it is not replayed over it, and its answer is the operator\'s alone', async () => {
    const keeper: AskKeeper = new AskKeeper(60_000);
    const olderSaid: Array<string | null> = [];
    const newerSaid: Array<string | null> = [];
    const older: SurfaceAsk = { message: 'the older question', kind: 'confirm', executeId: 'argus-7' };
    const newer: SurfaceAsk = { message: 'the newer question', kind: 'confirm', executeId: 'argus-9' };
    keeper.held_keep({ request: older, answer_take: (value: string | null): void => { olderSaid.push(value); } });
    // The host publishes the screen and starts its open; before the open finishes, the newer question arrives.
    const { screen } = screen_make();
    const opening: Promise<void> = screen.open('/scripts/chrisproject/store.mise');
    keeper.standing_note(newer);
    void screen.ask_take(newer.message, newer.kind, askAbout_read(newer, null)).finally((): void => { keeper.standing_clear(newer); }).then((value: string | null): void => { newerSaid.push(value); });
    // The open finishes, and the host looks for a held question to show.
    await opening;
    await settle();
    const waiting = keeper.held_take();
    if (waiting !== null) void screen.ask_take(waiting.request.message, waiting.request.kind, askAbout_read(waiting.request, null));
    await settle();
    expect(waiting).toBeNull();
    expect(olderSaid).toEqual([null]);
    // The newer question still stands, untouched, and takes the operator's answer and nothing before it.
    expect(screen.root.querySelector('.tdc-strip-text')?.textContent).toBe('the newer question');
    expect(newerSaid).toEqual([]);
    button_named(screen.root, 'CONTINUE')?.click();
    await settle();
    expect(newerSaid).toEqual(['y']);
    screen.dispose();
    screen.root.remove();
  });

  it('a hidden word carried away stands again on the errand bar of the screen opened after, and its SEND answers the first ask', async () => {
    const { screen } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    let answered: string | null | undefined;
    void screen.ask_take('admin password for chris (empty: generate one):', 'secret').then((value: string | null): void => { answered = value; });
    const carried = screen.ask_detach();
    screen.dispose();
    screen.root.remove();
    const { screen: again } = screen_make();
    await again.open('/scripts/chrisproject/store.mise');
    await settle();
    void again.ask_take(carried?.message ?? '', carried?.kind ?? 'secret').then((value: string | null): void => carried?.resolve(value));
    await settle();
    const field: HTMLInputElement | null = again.root.querySelector('#ss-errand-input');
    expect(field).not.toBeNull();
    (field as HTMLInputElement).value = 'admin-pass';
    button_named(again.root, 'SEND')?.click();
    await settle();
    expect(answered).toBe('admin-pass');
    expect(again.asking_is()).toBe(false);
  });

  it('USERS gathers the user lines; ADD is held until a login and an address stand, then appends the line and sends it', async () => {
    const { screen, sent } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    expect(screen.view_get()).toBe('users');
    expect(screen.root.querySelectorAll('.ss-users .ss-line').length).toBe(1);
    expect(button_named(screen.root, 'ADD · NAME')?.disabled).toBe(true);
    const name: HTMLInputElement = screen.root.querySelector('#ss-user-name') as HTMLInputElement;
    // A name is an operand on `chris user add`: one that begins with a dash would read as an option there, so ADD is never offered for it.
    name.value = '--on';
    name.dispatchEvent(new Event('input'));
    expect(button_named(screen.root, 'ADD · NAME IS 4–32 OF A-Z 0-9 . @ + - _, NOT LEADING - OR @')?.disabled).toBe(true);
    name.value = 'jennings';
    name.dispatchEvent(new Event('input'));
    expect(button_named(screen.root, 'ADD · EMAIL')?.disabled).toBe(true);
    const email: HTMLInputElement = screen.root.querySelector('#ss-user-email') as HTMLInputElement;
    email.value = 'jennings@example.org';
    email.dispatchEvent(new Event('input'));
    const add: HTMLButtonElement | undefined = button_named(screen.root, 'ADD');
    expect(add?.disabled).toBe(false);
    expect(screen.root.querySelector('.ss-user-line')?.textContent).toBe('chris user add jennings --email jennings@example.org');
    // What ADD makes, and where, stands under it before the press; the engine's question is the confirm.
    expect(screen.root.querySelector('.ss-user-offer')?.textContent).toContain('ADD makes jennings (jennings@example.org) on');
    add?.click();
    await settle();
    // The line is saved to the working copy first, then run: the account it makes is always declared.
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatch(/^touch --withContents='[^']*chris user add jennings --email jennings@example.org\n' '\/scripts\/mine\/store\.mise'$/);
    expect(sent[1]).toBe('chris user add jennings --email jennings@example.org');
    // Saved, the screen reads its lines from the copy again (this fixture's copy answers the text it opened with) and owes no SAVE.
    expect(screen.root.textContent).not.toContain('NOT SAVED');
    screen.dispose();
    screen.root.remove();
  });

  it('a plan that comes back while an option is being typed is shown where it stands: the field is left as it is', async () => {
    chrisRows = [];
    try {
      const { screen, sent, hooks } = screen_make(['done', 'done', 'done', 'ready', 'not yet']);
      await screen.open('/scripts/chrisproject/store.mise');
      await settle();
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-4"]')?.click();
      await settle();
      // From here a plan is answered only when the test lets it be.
      const answer: ScriptHooks['ask'] = hooks.ask;
      const pending: Array<{ line: string; release: () => void }> = [];
      hooks.ask = (line: string): Promise<QuietAnswer> => line.endsWith(' --plan')
        ? new Promise((resolve: (answered: QuietAnswer) => void): void => { pending.push({ line, release: (): void => { void answer(line).then(resolve); } }); })
        : answer(line);
      const host: HTMLInputElement = screen.root.querySelector('#ss-host-4') as HTMLInputElement;
      host.focus();
      host.value = 'a.example.org';
      host.dispatchEvent(new Event('input'));
      host.value = 'b.example.org ';
      host.setSelectionRange(14, 14);
      host.dispatchEvent(new Event('input'));
      expect(pending.map((one) => lineOption_get(one.line.replace(/ --plan$/, ''), '--host'))).toEqual(['a.example.org', 'b.example.org']);
      expect(screen.root.querySelector('.ss-note-deploy')?.textContent).toContain('reading what a deploy would do');
      // The plan for what the line no longer says comes back first: nothing is shown of it, and nothing is drawn again.
      pending[0]?.release();
      await settle();
      expect(screen.root.querySelector('.ss-note-deploy')?.textContent).toContain('reading what a deploy would do');
      expect(screen.root.querySelector('#ss-host-4')).toBe(host);
      // The plan for the line as it stands: shown, and the field is the same field, with the hand where it was.
      pending[1]?.release();
      await settle();
      expect(screen.root.querySelector('.ss-note-deploy')?.textContent).toContain('DEPLOY WOULDa first deploy');
      expect(screen.root.querySelector('#ss-host-4')).toBe(host);
      expect(document.activeElement).toBe(host);
      expect(host.value).toBe('b.example.org ');
      expect(host.selectionStart).toBe(14);
      // SAVE stands on this seat too, and writes the line as edited.
      const shown: string = screen.root.querySelector(".ss-line[data-line='4'] .ss-line-text")?.textContent ?? '';
      expect(lineOption_get(shown, '--host')).toBe('b.example.org');
      button_named(screen.root, 'SAVE')?.click();
      await settle();
      expect(sent.find((line: string): boolean => line.startsWith('touch --withContents='))).toContain(shown);
      screen.dispose();
      screen.root.remove();
    } finally {
      chrisRows = null;
    }
  });

  it('a seat drawn again while an option is being typed gives the field back as it was left, space and all', async () => {
    const { screen } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    const field: HTMLInputElement = screen.root.querySelector('#ss-cidr-1') as HTMLInputElement;
    field.value = 'two ';
    field.dispatchEvent(new Event('input'));
    // Something else draws the whole seat (the mode changed, a standing came back).
    screen.mode_refresh();
    await settle();
    const again: HTMLInputElement = screen.root.querySelector('#ss-cidr-1') as HTMLInputElement;
    expect(again.value).toBe('two ');
    expect(lineOption_get(screen.root.querySelector('.ss-line-text')?.textContent ?? '', '--cidr')).toBe('two');
    screen.dispose();
    screen.root.remove();
  });

  it('what was typed into one script is not put into another, nor into the same one opened afresh or saved', async () => {
    const { screen } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    const typing = (): HTMLInputElement => screen.root.querySelector('#ss-cidr-1') as HTMLInputElement;
    // The value as it stood, with a space after it: trimmed, it is what the line (and the other script's line) says.
    typing().value = '10.20.0.0/16 ';
    typing().dispatchEvent(new Event('input'));
    // Another script, with the same option on the same line and the same value.
    await screen.open('/scripts/chrisproject/other.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    expect(screen.path_get()).toBe('/scripts/chrisproject/other.mise');
    expect(typing().value).toBe('10.20.0.0/16');
    // The first again, opened afresh: its field is as the script reads, not as it was left.
    typing().value = '10.20.0.0/16 ';
    typing().dispatchEvent(new Event('input'));
    await screen.open('/scripts/chrisproject/other.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    expect(typing().value).toBe('10.20.0.0/16');
    // And after a SAVE the field is what was saved.
    typing().value = '10.50.0.0/16 ';
    typing().dispatchEvent(new Event('input'));
    button_named(screen.root, 'SAVE')?.click();
    await settle();
    expect((screen.root.querySelector('#ss-cidr-1') as HTMLInputElement | null)?.value.endsWith(' ')).toBe(false);
    screen.dispose();
    screen.root.remove();
  });

  it('typing into the form of a script that is being replaced by another changes nothing of the other', async () => {
    const { screen, hooks } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    const first: HTMLInputElement = screen.root.querySelector('#ss-cidr-1') as HTMLInputElement;
    // The other script's text is held back: its open is under way, and the first one's form is still on the screen.
    const answer: ScriptHooks['ask'] = hooks.ask;
    let read: () => void = (): void => undefined;
    const held: Promise<void> = new Promise((resolve: () => void): void => { read = resolve; });
    hooks.ask = async (line: string): Promise<QuietAnswer> => { if (line.startsWith('cat ')) await held; return answer(line); };
    const opening: Promise<void> = screen.open('/scripts/chrisproject/other.mise');
    await settle();
    first.value = '10.20.0.0/16 ';
    first.dispatchEvent(new Event('input'));
    // Something draws the seat again during the wait (the mode changed): the field it makes is the first
    // script's still, and is no more open to an edit than the one it replaced.
    screen.mode_refresh();
    await settle();
    const redrawn: HTMLInputElement = screen.root.querySelector('#ss-cidr-1') as HTMLInputElement;
    expect(redrawn).not.toBe(first);
    expect(redrawn.disabled).toBe(true);
    redrawn.value = '10.99.0.0/16';
    redrawn.dispatchEvent(new Event('input'));
    read();
    await opening;
    await settle();
    expect(screen.path_get()).toBe('/scripts/chrisproject/other.mise');
    // The other script is as it was read: not edited, and nothing typed into the first is in its field.
    expect(screen.root.textContent).not.toContain('NOT SAVED');
    expect(button_named(screen.root, 'SAVE')).toBeUndefined();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    const opened: HTMLInputElement = screen.root.querySelector('#ss-cidr-1') as HTMLInputElement;
    expect(opened.value).toBe('10.20.0.0/16');
    // And the script that is now open is the operator's to edit.
    expect(opened.disabled).toBe(false);
    screen.dispose();
    screen.root.remove();
  });

  it('of two scripts opened one after the other, the later is the screen\'s, whichever is read first', async () => {
    const { screen, hooks } = screen_make();
    const answer: ScriptHooks['ask'] = hooks.ask;
    let slow: () => void = (): void => undefined;
    const held: Promise<void> = new Promise((resolve: () => void): void => { slow = resolve; });
    hooks.ask = async (line: string): Promise<QuietAnswer> => {
      // The first script's text is slow to come; the second's is its own text, told apart by its network.
      if (line === 'cat /scripts/chrisproject/store.mise') await held;
      const answered: QuietAnswer = await answer(line);
      if (line !== 'cat /scripts/chrisproject/other.mise') return answered;
      return { envelopes: [{ rendered: (answered.envelopes[0]?.rendered ?? '').replace('10.20.0.0/16', '10.77.0.0/16'), status: 'ok' }] } as QuietAnswer;
    };
    const first: Promise<void> = screen.open('/scripts/chrisproject/store.mise');
    await settle();
    await screen.open('/scripts/chrisproject/other.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    const field = (): HTMLInputElement => screen.root.querySelector('#ss-cidr-1') as HTMLInputElement;
    expect(field().value).toBe('10.77.0.0/16');
    // The second is the operator's to edit though the first is still out.
    expect(field().disabled).toBe(false);
    field().focus();
    field().value = '10.88.0.0/16';
    field().dispatchEvent(new Event('input'));
    expect(button_named(screen.root, 'SAVE')).toBeDefined();
    // The first comes back now: nothing of it is put on the screen.
    slow();
    await first;
    await settle();
    expect(screen.path_get()).toBe('/scripts/chrisproject/other.mise');
    expect(field().value).toBe('10.88.0.0/16');
    expect(field().disabled).toBe(false);
    expect(lineOption_get(screen.root.querySelector('.ss-line-text')?.textContent ?? '', '--cidr')).toBe('10.88.0.0/16');
    expect(button_named(screen.root, 'SAVE')).toBeDefined();
    screen.dispose();
    screen.root.remove();
  });

  it('the library opened after a script that is still being read stays the library when the script comes back', async () => {
    const { screen, hooks } = screen_make();
    const answer: ScriptHooks['ask'] = hooks.ask;
    let slow: () => void = (): void => undefined;
    const held: Promise<void> = new Promise((resolve: () => void): void => { slow = resolve; });
    hooks.ask = async (line: string): Promise<QuietAnswer> => { if (line.startsWith('cat ')) await held; return answer(line); };
    const script: Promise<void> = screen.open('/scripts/chrisproject/store.mise');
    await settle();
    await screen.open('');
    await settle();
    expect(screen.view_get()).toBe('library');
    slow();
    await script;
    await settle();
    expect(screen.view_get()).toBe('library');
    expect(screen.root.querySelector('.ss-script-name')).not.toBeNull();
    screen.dispose();
    screen.root.remove();
  });

  it('the library chosen from the rail while a second script is being read stays chosen when that script comes back', async () => {
    const { screen, hooks } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    const answer: ScriptHooks['ask'] = hooks.ask;
    let slow: () => void = (): void => undefined;
    const held: Promise<void> = new Promise((resolve: () => void): void => { slow = resolve; });
    hooks.ask = async (line: string): Promise<QuietAnswer> => { if (line.startsWith('cat ')) await held; return answer(line); };
    const second: Promise<void> = screen.open('/scripts/chrisproject/other.mise');
    await settle();
    // By the rail's own button, as a hand does it.
    const library: HTMLButtonElement | null = screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="library"]');
    expect(library).not.toBeNull();
    library?.click();
    await settle();
    expect(screen.view_get()).toBe('library');
    slow();
    await second;
    await settle();
    expect(screen.view_get()).toBe('library');
    expect(screen.root.querySelector('.ss-script-name')).not.toBeNull();
    // The script that was read is the one open, under the seat the operator chose.
    expect(screen.path_get()).toBe('/scripts/chrisproject/other.mise');
    screen.dispose();
    screen.root.remove();
  });

  it('a visit to the library leaves an open script\'s edits as they were', async () => {
    const { screen } = screen_make();
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    const field = (): HTMLInputElement => screen.root.querySelector('#ss-cidr-1') as HTMLInputElement;
    field().value = '10.60.0.0/16 ';
    field().dispatchEvent(new Event('input'));
    await screen.open('');
    await settle();
    expect(screen.view_get()).toBe('library');
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    // The edit stands, the field as it was left, and SAVE is still offered.
    expect(field().value).toBe('10.60.0.0/16 ');
    expect(field().disabled).toBe(false);
    expect(lineOption_get(screen.root.querySelector('.ss-line-text')?.textContent ?? '', '--cidr')).toBe('10.60.0.0/16');
    expect(button_named(screen.root, 'SAVE')).toBeDefined();
    screen.dispose();
    screen.root.remove();
  });

  it('an edit in READ leaves each pill saying what a pill drawn fresh would: refused, or asking first, never plainly "sends"', async () => {
    for (const elevate of [null, async (): Promise<boolean> => true]) {
      const { screen } = screen_make(['done', 'done', 'ready', 'not yet', 'not yet'], false, false, elevate);
      await screen.open('/scripts/chrisproject/store.mise');
      await settle();
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-2"]')?.click();
      await settle();
      const pills = (): string[] => [...screen.root.querySelectorAll<HTMLButtonElement>(".ss-run[data-line='2'], .ss-build[data-line='2']")].map((pill: HTMLButtonElement): string => pill.title);
      const before: string[] = pills();
      expect(before.length).toBeGreaterThan(0);
      // In READ these pills are refused, or ask for the right to first: none of them plainly sends.
      expect(before.some((title: string): boolean => /^sends: [^(]*$/.test(title))).toBe(false);
      const field: HTMLInputElement = screen.root.querySelector('#ss-open-2') as HTMLInputElement;
      field.focus();
      field.value = '8080';
      field.dispatchEvent(new Event('input'));
      const after: string[] = pills();
      expect(after.some((title: string): boolean => /^sends: [^(]*$/.test(title))).toBe(false);
      // And they are word for word what the seat says when it is drawn whole for the edited line.
      screen.mode_refresh();
      await settle();
      expect(after).toEqual(pills());
      screen.dispose();
      screen.root.remove();
    }
  });

  it('a deploy seat with no ChRIS deployed says so, with when it was read, and what the first deploy puts up before RUN', async () => {
    chrisRows = [];
    try {
      const { screen } = screen_make(['done', 'done', 'done', 'ready', 'not yet']);
      await screen.open('/scripts/chrisproject/store.mise');
      await settle();
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-4"]')?.click();
      await settle();
      const side: string = screen.root.querySelector('.ss-col-side')?.textContent ?? '';
      expect(side).toMatch(/THE CHRIS · AS IT RUNSREAD \d\d:\d\d UTC/);
      expect(side).toContain('none deployed on store');
      expect(side).toContain('DEPLOY WOULDa first deploy: CUBE (minimal) with its workers, Postgres, dragonfly, nats and pfcon are put upcompute NERCCUBE at https://cube.chrisproject.org/');
      expect(side).toContain('RUN asks here with all of it before anything is put up; the admin password is asked after the yes.');
      screen.dispose();
      screen.root.remove();
    } finally {
      chrisRows = null;
    }
  });

  it('USERS ADD is refused before the press when chris status reads no ChRIS, and says where to deploy one', async () => {
    chrisRows = [];
    try {
      const { screen, sent } = screen_make();
      await screen.open('/scripts/chrisproject/store.mise');
      await settle();
      const name: HTMLInputElement = screen.root.querySelector('#ss-user-name') as HTMLInputElement;
      name.value = 'jennings';
      name.dispatchEvent(new Event('input'));
      const email: HTMLInputElement = screen.root.querySelector('#ss-user-email') as HTMLInputElement;
      email.value = 'jennings@example.org';
      email.dispatchEvent(new Event('input'));
      expect(button_named(screen.root, 'ADD')).toBeUndefined();
      const refused: HTMLButtonElement | undefined = [...screen.root.querySelectorAll('button')].find((button: HTMLButtonElement): boolean => (button.textContent ?? '').startsWith('ADD · NO CHRIS'));
      expect(refused?.disabled).toBe(true);
      expect(screen.root.querySelector('.ss-user-offer')?.textContent).toContain('the line would be refused. Deploy one first, on the CHRIS DEPLOY seat.');
      refused?.click();
      await settle();
      expect(sent).toEqual([]);
      screen.dispose();
      screen.root.remove();
    } finally {
      chrisRows = null;
    }
  });
  it('PULL leaves its receipt in the library; SAVE then marks the library to be read again, and LIBRARY reads it with the receipt kept', async () => {
    const { screen, sent, asked } = screen_make();
    await screen.open('');
    await settle();
    button_named(screen.root, 'PULL')?.click();
    await settle();
    expect(sent).toEqual(['scripts pull']);
    const receipt = (): string => [...screen.root.querySelectorAll('.tdc-pair-label')].map((one) => one.textContent ?? '').find((one) => one.startsWith('PULLED · ')) ?? '';
    expect(receipt()).toMatch(/^PULLED · \d\d:\d\d$/);
    const pulledAt: string = receipt();
    // A script opened and edited, then saved: the library knows it is behind.
    button_named(screen.root, 'OPEN')?.click();
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    const cidr: HTMLInputElement | null = screen.root.querySelector('#ss-cidr-1');
    cidr!.value = '10.30.0.0/16';
    cidr!.dispatchEvent(new Event('input'));
    button_named(screen.root, 'SAVE')?.click();
    await settle();
    expect(screen.path_get()).toBe('/scripts/mine/store.mise');
    asked.length = 0;
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="library"]')?.click();
    await settle();
    // LIBRARY reads the library again, once, since SAVE wrote into it; the PULL's receipt stands as it was.
    expect(asked.filter((line: string): boolean => line === 'ls /scripts').length).toBe(1);
    expect(receipt()).toBe(pulledAt);
    // Shown again, the library is not read again: nothing changed it since.
    asked.length = 0;
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="library"]')?.click();
    await settle();
    expect(asked.filter((line: string): boolean => line === 'ls /scripts').length).toBe(0);
    screen.dispose();
    screen.root.remove();
  });
  it('a pill sends its line with the two arguments it was given, as the screen always did: nothing is added on the way', async () => {
    const counts: number[] = [];
    /** A screen that counts what its line_send is handed. */
    class Counting extends ScriptScreen {
      public override line_send(...args: Parameters<ScriptScreen['line_send']>): Promise<boolean> {
        counts.push(args.length);
        return super.line_send(...args);
      }
    }
    const { screen, sent } = screen_make(undefined, false, true, null, [], (hooks: ScriptHooks): ScriptScreen => new Counting(hooks));
    await screen.open('/scripts/chrisproject/store.mise');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    button_named(screen.root, 'DECLARE')?.click();
    await settle();
    expect(sent).toEqual(['net new chrisproject-services --cidr 10.20.0.0/16']);
    expect(counts[0]).toBe(2);
    screen.dispose();
    screen.root.remove();
  });

  it('a PULL\'s receipt takes its time before it reads what the PULL said, as it always did', async () => {
    const events: string[] = [];
    let recording: boolean = false;
    const iso = Date.prototype.toISOString;
    const trim = String.prototype.trim;
    const { screen, hooks } = screen_make();
    const run = hooks.run;
    hooks.run = async (line: string): Promise<boolean | RunEnd> => {
      if (line === 'scripts pull') { screen.output_take('Already up to date.\nfetched 2 sources\n'); }
      const ended = await run(line);
      if (line === 'scripts pull') recording = true;
      return ended;
    };
    Date.prototype.toISOString = function (this: Date): string { if (recording) events.push('time'); return iso.call(this); };
    String.prototype.trim = function (this: string): string { if (recording) events.push('trim'); return trim.call(this); };
    try {
      await screen.open('');
      await settle();
      button_named(screen.root, 'PULL')?.click();
      await settle();
    } finally {
      Date.prototype.toISOString = iso;
      String.prototype.trim = trim;
      recording = false;
    }
    // The line's own end is read first (its why, trimmed); then the receipt's time; then what it said, a line at a time.
    expect(events.slice(0, 2)).toEqual(['trim', 'time']);
    screen.dispose();
    screen.root.remove();
  });
});
