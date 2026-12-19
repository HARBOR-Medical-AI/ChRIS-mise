/**
 * @jest-environment jsdom
 */
/**
 * @file The VM controller: its door lists every machine the tenancy runs with
 * + NEW, a found one among them; a machine opens on MACHINE, what it is; one
 * this session can only see stands with MACHINE and TEARDOWN alone, and acts
 * write no script. Opened on a machine the library declares, its
 * seats are that machine's lines in the controller's order with a TEARDOWN
 * seat of its own; the gutter wears a pill per machine and + NEW; a new
 * machine is named, committed (the script written, then declared) and
 * becomes a machine of the gutter; a CHRIS not in the script is appended by
 * RUN; a machine the host keeps with no script gets one synthesized and
 * written at its first act.
 */
import { afterEach, describe, it, expect, jest } from '@jest/globals';
import type { QuietAnswer, ScriptHooks } from '../../src/features/script/hooks.js';
import { VmScreen } from '../../src/features/vm/screen.js';
import { DOMAIN_GLYPHS, DOMAIN_TYPES, hostLocalName_pick } from '../../src/features/vm/machines.js';
import { leverFloor_derive, serviceDraft_why, vmServices_change, vmServices_read } from '../../src/features/vm/model.js';
import { chrisQuestion_plain } from '../../src/features/vm/run.js';
import type { AskAbout } from '../../src/features/script/model.js';
import { ARGUS_RAISE_PURPOSE, askAbout_read, raiseAsk_make } from '../../src/app/lineRun.js';
import type { SurfaceAsk } from '../../src/calypso/client.js';
import type { ScreenTimers } from '../../src/features/script/timers.js';

const STORE_TEXT: string = [
  'net new chrisproject-services --cidr 10.20.0.0/16',
  'net build chrisproject-services',
  'vm new store --net chrisproject-services --open 80,443 --vcpu 2 --memory 8 --disk 50 --data 50 --data-backup daily --os ubuntu-26.04',
  'vm build store',
  'chris deploy store --profile minimal --compute NERC --host cube.chrisproject.org',
  'chris user add rudolph --email rudolph@example.org --on store',
].join('\n');

const LIMITS = { shape: 'VM.Standard.E5.Flex', family: 'E5', vcpu: { min: 2, max: 252, step: 2 }, memory: { min: 1, max: 2098, perVcpu: { min: 0.5, max: 32 } }, disk: { min: 50, max: 32768 }, data: { min: 50, max: 32768 } };
const SPEC = { net: 'chrisproject-services', open: [80, 443], vcpu: 2, memory: 8, disk: 50, data: 50, dataBackup: 'daily', os: 'ubuntu-26.04' };

/** Rows a test adds to the session's VMs. */
let ROWS_MORE: unknown[] = [];

/** What the screen wrote with the editor's save line, by path: `cat` answers it as the host would. */
const WRITTEN: Map<string, string> = new Map();

/** What the tenancy runs of store, as `vm status` reads it; a test moves it to stand for a build's effect. */
/** CUBE's accounts as `chris status` reads them; a test may add one. */
let ACCOUNTS: Array<{ username: string; email: string; id?: number; groups?: string[] }> = [{ username: 'chris', email: 'dev@babyMRI.org', id: 1, groups: ['all_users', 'pacs_users'] }, { username: 'jennings', email: 'j@example.org', id: 4, groups: ['all_users'] }];
/** What porter's berths read as, spread into the live read: a test sets it to the older daemon's silence (`{}`) or to a porter that could not say. */
let BERTHS: Record<string, unknown> = { berths: [
  { user: 'chris', state: 'stopped', cohort: null, cpuPercent: null, memoryBytes: null, memoryLimitBytes: null },
  { user: 'jennings', state: 'running', cohort: 'none', cpuPercent: 3.2, memoryBytes: 220200960, memoryLimitBytes: 2147483648 },
], berthsWhy: null };
let STORE_RUNS = { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 50, data: 50 };

/** The session's answers: a library with store.mise, two machines kept (store from the script, lone from nothing). */
function answer_make(line: string, mine: string[]): QuietAnswer {
  const envelope = (model: { kind: string; data: unknown }, rendered: string = ''): QuietAnswer => ({ envelopes: [{ rendered, model, status: 'ok' }] });
  if (line === 'vm status') return envelope({ kind: 'stratus.vm.status', data: { vms: [
    { name: 'store', state: 'built', region: 'us-ashburn-1', stands: STORE_RUNS, declared: '2026-11-01T00:00:00Z', declaredKept: true, spec: SPEC, address: '203.0.113.10', inside: '10.20.0.5', protected: false, lock: { at: '2026-11-05T14:02:00.000Z', kept: true }, built: '2026-11-01T00:00:00Z', chris: { profile: 'minimal', compute: 'NERC', host: 'cube.chrisproject.org', url: 'https://cube.chrisproject.org/api/v1/', porter: null } },
    { name: 'lone', state: 'declared', region: 'us-ashburn-1', spec: { ...SPEC, vcpu: 4 }, address: null, inside: null, protected: true, built: null, chris: null },
    { name: 'web', state: 'found', region: 'us-ashburn-1', spec: null, address: '129.158.63.113', inside: '10.20.0.234', protected: true, built: null, chris: null,
      found: { state: 'running', instanceId: 'ocid1.instance.web', shape: 'VM.Standard.E5.Flex', vcpus: 2, memoryGib: 8, tagged: true, chris: { url: 'https://web.example.org/api/v1/', porter: null } } },
    ...ROWS_MORE,
  ] } });
  if (line === 'ls /scripts') return envelope({ kind: 'fs.listing', data: [{ path: '/scripts', items: [{ name: 'mine', type: 'dir' }, { name: 'chrisproject', type: 'source', status: 'cloned', title: 'git@github.com:HARBOR-Medical-AI/infra.git' }] }] });
  if (line === 'ls /scripts/mine') return envelope({ kind: 'fs.listing', data: [{ path: '/scripts/mine', items: mine.map((name: string) => ({ name, type: 'script' })) }] });
  if (line === 'ls /scripts/chrisproject') return envelope({ kind: 'fs.listing', data: [{ path: '/scripts/chrisproject', items: [{ name: 'store.mise', type: 'script' }] }] });
  if (line.startsWith('cat ')) return { envelopes: [{ rendered: WRITTEN.get(line.slice(4)) ?? `${STORE_TEXT}\n`, status: 'ok' }] };
  if (line.startsWith('play ') && line.endsWith('--status')) {
    const text: string = line.includes('store.mise') ? STORE_TEXT : '';
    const lines = text === '' ? [] : text.split('\n').map((each: string, index: number) => ({ number: index + 1, text: each, state: index < 5 ? 'done' : 'ready', detail: '' }));
    if (text === '') return { envelopes: [{ rendered: '', renderedErr: 'play: no such file\n', status: 'error' }] };
    return envelope({ kind: 'manifest.status', data: { manifest: 'store', lines } });
  }
  if (line === 'vm limits') return envelope({ kind: 'stratus.vm.limits', data: LIMITS });
  if (line === 'host status' && HOSTS_ANSWER !== null) return envelope({ kind: 'stratus.hosts', data: HOSTS_ANSWER });
  if (line === 'cluster status' && CLUSTERS_ANSWER !== null) return envelope({ kind: 'stratus.clusters', data: CLUSTERS_ANSWER });
  if (line === 'chris status store') return envelope({ kind: 'stratus.chris.status', data: { chris: [{ vm: 'store', profile: 'minimal', compute: 'NERC', url: 'https://cube.chrisproject.org/api/v1/', host: 'cube.chrisproject.org', porter: 'porter.chrisproject.org', deployed: '2026-11-05T04:04:12.000Z', image: 'ghcr.io/fnndsc/cube:6.11.0', porterVersion: '0.9.10', berths: true, berthLimits: { cpus: 2, memoryGib: 4 },
    live: { at: '2026-11-05T06:00:00.000Z', cube: { url: 'https://cube.chrisproject.org/api/v1/', status: 200, admin: true }, porter: { url: 'https://porter.chrisproject.org/healthz', status: 200, sessions: 2, version: '0.9.10' }, accounts: ACCOUNTS, accountsWhy: null, groups: ['all_users', 'pacs_users'], ...BERTHS } }] } });
  if (line.startsWith('chris deploy store') && line.endsWith('--plan')) return envelope({ kind: 'stratus.chris.plan', data: { vm: 'store', changes: line.includes('cube2') ? ['host cube.chrisproject.org → cube2.chrisproject.org'] : [], restarts: ['porter (0.9.10 → 0.9.11): its open sessions end'], sessions: 2, asks: true } });
  if (line === 'vm cost' && COST_ROWS !== null) return envelope({ kind: 'stratus.vm.cost', data: { vms: COST_ROWS } });
  if (line.startsWith('vm cost')) return envelope({ kind: 'stratus.vm.cost', data: { vms: [{ name: 'store', declared: true, spec: SPEC, cost: { machineHour: 0.052, dataHour: 0.003, currency: 'USD' }, changes: [], before: null }] } });
  return { envelopes: [{ rendered: '', status: 'ok' }] };
}

/** While set, `cluster status` answers these clusters; unset, it answers no model. */
let CLUSTERS_ANSWER: unknown = null;

/** While set, `host status` answers these hosts; unset, it answers no model. */
let HOSTS_ANSWER: unknown = null;

/** A host declared with `host new`, as `host status` reads it: Podman, one CUBE found on it. */
const LAB_HOST = {
  name: 'lab', reach: 'ssh', address: '10.0.0.5', user: 'ops', key: null, declared: '2026-12-12T15:00:00.000Z', read: '2026-12-12T19:43:00.000Z', reachable: true, why: null,
  engine: { name: 'podman', version: '5.2.0' },
  cubes: [{ host: 'lab', container: 'chris', image: 'ghcr.io/fnndsc/cube:6.11.0', version: '6.11.0', port: 8000, url: 'http://10.0.0.5:8000/api/v1/', status: 200, up: true, origin: 'found' }],
};

/** A host declared and not reached: it says why. */
const FAR_HOST = { ...LAB_HOST, name: 'far', address: 'unreachable.example.org', reachable: false, why: 'ssh: connect to host unreachable.example.org port 22: timed out', engine: null, cubes: [] };

/** While set, a `--plan` ask is not answered until it resolves. */
let planGate: Promise<void> | null = null;
/** While set, no price (`vm cost`) is answered until it resolves. */
let costGate: Promise<void> | null = null;
/** While set, the store's script is not read until it resolves. */
let storeGate: Promise<void> | null = null;
/** While set, the next roster asked for is not answered until it resolves. */
let rosterGate: Promise<void> | null = null;
/**
 * How the fake engine names and words its password questions; a test changes
 * these to ask a question that is not the row's, or to word it otherwise.
 */
const PASSWD_QUESTIONS: { restart: string; fresh: string; wording: string | null; about: ((line: string, account: string, vm: string) => AskAbout) | null } = {
  restart: 'stratus.chris.password.restart', fresh: 'stratus.chris.password.new', wording: null, about: null,
};

/** While set, no listing (a look for a machine's script) is answered until it resolves. */
let lookupGate: Promise<void> | null = null;

/** While set, a line run that starts with its word (`vm build`, `chris deploy`) does not end until the gate resolves. */
let runGate: { word: string; gate: Promise<void> } | null = null;

/** While set, `vm cost` answers these rows, each with what it runs and costs, in place of the one declared row. */
let COST_ROWS: unknown[] | null = null;

function screen_make(mine: string[] = [], make: (hooks: ScriptHooks) => VmScreen = (hooks: ScriptHooks): VmScreen => new VmScreen(hooks)): { screen: VmScreen; sent: string[]; asked: string[]; fed: Array<string | null> } {
  WRITTEN.clear();
  const sent: string[] = [];
  const asked: string[] = [];
  const fed: Array<string | null> = [];
  let screen: VmScreen | null = null;
  const hooks: ScriptHooks = {
    run: async (line: string): Promise<boolean> => {
      sent.push(line);
      // `chris passwd` asks as the engine does: the admin's restart first, then the password hidden, twice.
      const passwd: RegExpMatchArray | null = line.match(/^chris passwd (\S+) --on (\S+)$/);
      if (passwd !== null && screen !== null) {
        const name: string = passwd[1] as string;
        // Each question is the line's own (the host knows it by the id it gave the line), and is named by the engine for what it is.
        const about = (purpose: string): AskAbout => ({ mine: true, line, purpose, subject: { vm: passwd[2] as string, account: name }, raise: null });
        if (name === 'chris') fed.push(await screen.ask_take(`chris passwd: chris on ${passwd[2]}: CUBE at https://cube.chrisproject.org/api/v1/ starts again to take the new password, and is down for a minute or so. Continue? [y/N]`, 'confirm', about(PASSWD_QUESTIONS.restart)));
        fed.push(await screen.ask_take(PASSWD_QUESTIONS.wording ?? `${name}'s new password (empty: generate one):`, 'secret', PASSWD_QUESTIONS.about?.(line, name, passwd[2] as string) ?? about(PASSWD_QUESTIONS.fresh)));
        fed.push(await screen.ask_take(`${name}'s new password, again:`, 'secret', PASSWD_QUESTIONS.about?.(line, name, passwd[2] as string) ?? about(PASSWD_QUESTIONS.fresh)));
      }
      const save: RegExpMatchArray | null = line.match(/^touch --withContents='([\s\S]*)' '([^']+)'$/);
      if (save !== null) WRITTEN.set(save[2] as string, (save[1] as string).replace(/'\\''/g, "'"));
      if (runGate !== null && line.startsWith(runGate.word)) await runGate.gate;
      return true;
    },
    ask: async (line: string): Promise<QuietAnswer> => {
      asked.push(line);
      // A plan is held back while a test holds the gate, to come back when the test lets it.
      if (planGate !== null && line.endsWith(' --plan')) await planGate;
      // And a price, while a test holds those.
      if (costGate !== null && line.startsWith('vm cost')) await costGate;
      // And so is the text of the store's script, while a test holds that one.
      if (storeGate !== null && line.startsWith('cat ') && line.includes('store')) await storeGate;
      // And a look for a machine's script, while a test holds those.
      if (lookupGate !== null && line.startsWith('ls ')) await lookupGate;
      // And the first roster asked for, while a test holds that (later asks for it are answered at once).
      if (rosterGate !== null && line === 'vm status') { const held: Promise<void> = rosterGate; rosterGate = null; await held; }
      return answer_make(line, mine);
    },
    stop: (): void => { sent.push('<stop>'); },
    leave: (): void => { sent.push('<leave>'); },
    manage_is: (): boolean | null => true,
    elevate_ask: null,
    voice: { pill: (): void => undefined, cue: (): void => undefined },
  };
  screen = make(hooks);
  document.body.append(screen.root);
  screen.screen_show();
  return { screen, sent, asked, fed };
}

const button_named = (root: HTMLElement, text: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll('button')].find((button: HTMLButtonElement): boolean => (button.textContent ?? '').trim() === text);
/** ITS USERS' rows, a cell each. */
const accountRows = (root: HTMLElement): string[][] => [...root.querySelectorAll('.vm-account-listing .listing-row')].map((row) => ['name', 'uid', 'gid', 'groups', 'email', 'password', 'access'].map((key) => row.querySelector(`.vm-cell-${key}`)?.textContent ?? ''));
/** ITS USERS' change block, a line each. */
const changeLines = (root: HTMLElement): string[] => [...root.querySelectorAll('.vm-account-change .vm-change-line')].map((line) => line.textContent ?? '');
const settle = async (rounds: number = 8): Promise<void> => { for (let i: number = 0; i < rounds; i++) await new Promise((resolve) => { setTimeout(resolve, 0); }); };

describe('the VM controller', () => {
  it('SIZE renders what runs beside each lever, offers BUILD alone, says what BUILD would do against what runs, and its receipt is what runs read back', async () => {
    STORE_RUNS = { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 50, data: 50 };
    try {
      const { screen } = screen_make();
      await screen.vm_open('store');
      await settle();
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-3"]')?.click();
      await settle();
      // What runs, read from the tenancy, beside the lever; the levers come before the lines.
      expect([...screen.root.querySelectorAll('.ss-slider-runs')].map((mark) => mark.textContent)).toEqual(['RUNS 2', 'RUNS 8 GiB', 'RUNS 50 GB', 'RUNS 50 GB']);
      expect(screen.root.querySelector('.vm-size .tdc-section-aside')?.textContent).toContain('RUNNING SIZE READ FROM THE TENANCY 04:48 UTC');
      expect(button_named(screen.root, 'DECLARE')).toBeUndefined();
      // Nothing differs from what runs: BUILD is not drawn.
      expect(button_named(screen.root, 'BUILD')?.hidden).toBe(true);
      // SIZE is one pane: no cost column, no log column (the operator, 2026-11-06).
      expect(screen.root.querySelector('.tdc-col-cost')).toBeNull();
      expect(screen.root.querySelector('.tdc-col-steplog')).toBeNull();
      expect(screen.root.querySelector('.vm-change-lines')?.textContent).toBe('nothing changes · the machine already runs at this size');
      expect(screen.root.querySelector('.vm-change')?.classList.contains('vm-change-none')).toBe(true);
      // Each lever's value is typed too: a number box in step with its slider, its range in its title.
      expect((screen.root.querySelector('#vm-number-disk') as HTMLInputElement).value).toBe('50');
      expect((screen.root.querySelector('#vm-number-disk') as HTMLInputElement).step).toBe('10');
      // The offer moved off what runs: the mark lights, and BUILD WOULD says the change and what it means.
      const disk: HTMLInputElement = screen.root.querySelector('#ss-slider-disk') as HTMLInputElement;
      disk.value = '180';
      disk.dispatchEvent(new Event('input'));
      expect(screen.root.querySelectorAll('.ss-slider-differs').length).toBe(1);
      expect(screen.root.querySelector('.vm-change-lines')?.textContent).toBe('boot disk 50 → 180 GB · grows online');
      expect((screen.root.querySelector('#vm-number-disk') as HTMLInputElement).value).toBe('180');
      // The script's line, edited, never says the standing it had before the edit.
      expect(screen.root.querySelector('.vm-size-lines .ss-line-changed .ss-line-detail')).toBeNull();
      // BUILD says what it does; the script's line says it is edited, never done.
      expect(screen.root.querySelector('.vm-build')?.textContent).toContain('BUILD · boot disk 50 → 180 GB');
      expect([...screen.root.querySelectorAll('.ss-line-state')].map((state) => state.textContent)).toContain('~ EDITED · NOT BUILT: BUILD saves it, then builds it');
      const memory: HTMLInputElement = screen.root.querySelector('#ss-slider-memory') as HTMLInputElement;
      memory.value = '16';
      memory.dispatchEvent(new Event('input'));
      // Several changes are listed one a line, and BUILD counts them.
      expect([...screen.root.querySelectorAll('.vm-change-line')].map((one) => one.textContent)).toEqual(['memory 8 → 16 GiB · reboots', 'boot disk 50 → 180 GB · grows online']);
      expect(screen.root.querySelector('.vm-build')?.textContent).toMatch(/^BUILD · 2 changes/);
      // A number typed moves its slider; one off the steps is said wrong and moves nothing.
      const typed = screen.root.querySelector('#vm-number-memory') as HTMLInputElement;
      typed.value = '15.5';
      typed.dispatchEvent(new Event('input'));
      expect(typed.classList.contains('vm-lever-wrong')).toBe(true);
      expect(memory.value).toBe('16');
      memory.value = '8';
      memory.dispatchEvent(new Event('input'));
      // BUILD sends the declaration then the build; once what runs reads back as offered, the note is the receipt.
      STORE_RUNS = { at: '2026-11-05T05:10:00.000Z', vcpu: 2, memory: 8, disk: 180, data: 50 };
      screen.root.querySelector<HTMLButtonElement>('.vm-build')?.click();
      await settle(1);
      // From the press the run alone speaks: PREPARE under way, the offer spent (no change block, no BUILD).
      expect(screen.root.querySelector('.vm-run .vm-run-step')?.textContent).toContain('PREPARE');
      expect(screen.root.querySelector('.vm-run')?.textContent).not.toContain('VM LOG');
      expect(screen.root.querySelector('.vm-change')).toBeNull();
      await settle(30);
      // The build is one run, its outcome said large; what runs is read back after.
      expect(screen.root.querySelector('.vm-run-outcome')?.textContent).toBe('BUILT · BOOT DISK 50 → 180 GB');
      expect(screen.root.querySelector('.vm-size .tdc-section-aside')?.textContent).toContain('RUNNING SIZE READ FROM THE TENANCY 05:10 UTC');
      // Built, and nothing is left to build: the offer does not return.
      expect(screen.root.querySelector('.vm-change')).toBeNull();
      screen.dispose();
      screen.root.remove();
    } finally {
      STORE_RUNS = { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 50, data: 50 };
    }
  });

  it('the password that raises a READ session is asked in plain words, in a field wide enough, SWITCH TO MANAGE or CANCEL', async () => {
    const { screen } = screen_make();
    await screen.vm_open('store');
    await settle();
    const answered: Promise<string | null> = screen.ask_take('MANAGE · your password, for: vm build store · this session was entered as READ; your password, checked at the door you logged in by, makes it MANAGE until you leave it (it crosses once, kept nowhere); NO, or nothing, keeps READ', 'secret', askAbout_read(raiseAsk_make('vm build store', 'MANAGE · your password, for: vm build store · this session was entered as READ; your password, checked at the door you logged in by, makes it MANAGE until you leave it (it crosses once, kept nowhere); NO, or nothing, keeps READ'), null));
    await settle();
    const bar: HTMLElement = screen.root.querySelector('.vm-raise') as HTMLElement;
    expect(bar.querySelector('.vm-raise-title')?.textContent).toBe('THIS NEEDS MANAGE MODE');
    expect(bar.textContent).toContain('vm build store changes the cloud and can bill. This session is in READ mode, which only looks.');
    expect(bar.textContent).toContain('Enter your ChRIS password to switch to MANAGE until you leave.');
    expect(bar.textContent).not.toContain('door you logged in by');
    const field: HTMLInputElement = bar.querySelector('#ss-errand-input') as HTMLInputElement;
    expect(field.type).toBe('password');
    field.value = 'a password';
    button_named(bar, 'SWITCH TO MANAGE')?.click();
    await expect(answered).resolves.toBe('a password');
    expect(field.value).toBe('');
    screen.dispose();
    screen.root.remove();
  });

  it('the door is drawn only for the question this page asked to raise: the session\'s own, alike in words and purpose, is a plain hidden question', async () => {
    const { screen } = screen_make();
    await screen.vm_open('store');
    await settle();
    // The session's question, worded and named as the raise is, with the line in its subject: a plain errand, no door.
    const session: SurfaceAsk = { message: 'MANAGE · your password, for: vm build store · this session was entered as READ; your password, checked at the door you logged in by, makes it MANAGE until you leave it (it crosses once, kept nowhere); NO, or nothing, keeps READ', kind: 'secret', purpose: ARGUS_RAISE_PURPOSE, subject: { line: 'vm build store' } };
    const fromSession: Promise<string | null> = screen.ask_take(session.message, session.kind, askAbout_read(session, null));
    await settle();
    expect(screen.root.querySelector('.vm-raise')).toBeNull();
    const plain: HTMLElement = screen.root.querySelector('.ss-body > .errand-bar') as HTMLElement;
    expect(plain.querySelector('.errand-caption')?.textContent).toBe(session.message);
    (plain.querySelector('#ss-errand-input') as HTMLInputElement).value = 'dummy';
    button_named(plain, 'SEND')?.click();
    await expect(fromSession).resolves.toBe('dummy');
    // This page's own, reworded entirely: the door, for the line it was marked with.
    const own: Promise<string | null> = screen.ask_take('reworded', 'secret', askAbout_read(raiseAsk_make('vm build store', 'reworded'), null));
    await settle();
    expect(screen.root.querySelector('.vm-raise .vm-raise-title')?.textContent).toBe('THIS NEEDS MANAGE MODE');
    button_named(screen.root.querySelector('.vm-raise') as HTMLElement, 'CANCEL')?.click();
    await expect(own).resolves.toBe('');
    screen.dispose();
    screen.root.remove();
  });

  it('a question is shown once, on the strip; the log carries its answer; the machines listing wears no index pill', async () => {
    const { screen } = screen_make();
    await screen.vm_open('store');
    await settle();
    const answered: Promise<string | null> = screen.ask_take('vm build store: boot disk 100 → 150 GB. Grown online, no reboot. $39.95 → $42.08 a month. A NO builds nothing. Continue? [y/N]', 'confirm', { mine: true, line: 'vm build store', purpose: 'stratus.vm.build', subject: { vm: 'store' }, raise: null });
    await settle();
    // On the screen the question is the act's, plain; its buttons say what each answer does.
    const strip: HTMLElement = screen.root.querySelector('.tdc-strip') as HTMLElement;
    expect(strip.querySelector('.tdc-strip-text')?.textContent).toBe('Resize store\'s boot disk 100 → 150 GB? Grown online, no reboot. $39.95 → $42.08 a month.');
    expect([...strip.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['YES · RESIZE', 'NO · BUILD NOTHING']);
    const log = (): string => [...screen.root.querySelectorAll('.tdc-log-line')].map((line) => line.textContent).join('\n');
    expect(log()).not.toContain('Continue? [y/N]');
    button_named(strip, 'NO · BUILD NOTHING')?.click();
    await expect(answered).resolves.toBe('n');
    expect(log()).toContain('vm build store: answered NO');
    await screen.vm_open('');
    await settle();
    const mount: HTMLElement = screen.root.querySelector('.vm-machines-listing') as HTMLElement;
    expect(mount.style.getPropertyValue('--roster-cols').startsWith('0px ')).toBe(true);
    screen.dispose();
    screen.root.remove();
  });

  it('CHRIS is one pane: the line beside what runs, what a replay does, RUN, and its accounts each with its host access', async () => {
    const { screen, asked } = screen_make();
    await screen.vm_open('store');
    await settle(12);
    expect(asked).toContain('chris status store');
    // USERS is no seat of its own: a ChRIS's accounts stand on CHRIS (the operator, 2026-11-07).
    expect(screen.root.querySelector('.takeover-gutter button[data-view="users"]')).toBeNull();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
    await settle(12);
    const pane: string = screen.root.querySelector('.vm-chris')?.textContent ?? '';
    expect(pane).toContain('THE CHRIS');
    expect(pane).toContain('READ 06:00 UTC');
    expect(pane).toContain('answers 200 · chris can sign in');
    expect(pane).toContain('answers 200 · 0.9.10 · 2 open');
    expect(screen.root.querySelectorAll('.ss-col-side')).toHaveLength(0);
    expect(asked.some((line: string): boolean => line.startsWith('chris deploy store') && line.endsWith('--plan'))).toBe(true);
    // Nothing differs from what runs: no change block; one quiet line on the deploy line, with a small REPLAY that still asks.
    expect(screen.root.querySelector('.ss-note-deploy')).toBeNull();
    expect(screen.root.querySelector('.vm-chris-change')).toBeNull();
    expect(screen.root.querySelector('.vm-replay-quiet span')?.textContent).toBe('nothing changes · a replay checks again and restarts porter; 2 porter sessions open now end');
    expect(screen.root.querySelector('.vm-chris-run')?.textContent).toBe('REPLAY');
    // Nothing edited: no edited chip on any seat.
    expect(screen.root.querySelector('.vm-chip-edited')).toBeNull();
    // ITS USERS is an ARGUS listing: CUBE's accounts with their id, the user-private group, groups and email; the password never shown.
    expect(accountRows(screen.root)).toEqual([
      ['chris · admin', '1', '1', 'all_users, pacs_users', 'dev@babyMRI.org', '•••• set', 'stopped · home kept'],
      ['jennings', '4', '4', 'all_users', 'j@example.org', '•••• set', 'running · 3% · 210 MiB / 2 GiB'],
      ['rudolph · added by its script line', '—', '—', 'all_users', 'rudolph@example.org', 'asked when it runs', 'none'],
    ]);
    // HOST ACCESS is shown and never a control: the listing says so, and the old promise of a next step is gone.
    expect(screen.root.querySelector('.vm-account-listing')?.textContent ?? '').toContain('HOST ACCESS');
    expect(screen.root.querySelector('.vm-access-note')?.textContent).toBe('You cannot start or stop a berth, or remove a user\'s home, from here yet.');
    expect(screen.root.querySelector('.vm-access-why')).toBeNull();
    expect(screen.root.querySelector('.vm-chris')?.textContent).not.toContain('is the next step');
    // The script's user line CUBE does not hold yet is a pending change of its own; APPLY names it.
    expect(changeLines(screen.root)).toEqual(['add user rudolph · from the script']);
    expect(screen.root.querySelector('.vm-account-apply')?.textContent).toBe('APPLY · add user rudolph · from the script');
    // The host's records cannot say a user was made: its line stands as they read it until CUBE holds the account.
    expect(screen.steps_get().find((step) => step.label === 'USERS')?.state).not.toBe('done');
    screen.dispose();
    screen.root.remove();
  });

  it('HOST ACCESS reads — and one quiet line says why when porter\'s berths were not read: a porter that cannot say, or a daemon from before they were read', async () => {
    const was = BERTHS;
    try {
      for (const [world, why] of [[{ berths: null, berthsWhy: 'porter 0.9.11 answers no berth status' }, 'Could not read HOST ACCESS: porter 0.9.11 answers no berth status.'], [{}, 'Could not read HOST ACCESS: this stratus daemon does not report them.']] as const) {
        BERTHS = world;
        const { screen } = screen_make();
        await screen.vm_open('store');
        await settle(12);
        screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
        await settle(12);
        expect(accountRows(screen.root).map((row) => row[6])).toEqual(['—', '—', '—']);
        expect(screen.root.querySelector('.vm-access-why')?.textContent).toBe(why);
        screen.dispose();
        screen.root.remove();
      }
    } finally {
      BERTHS = was;
    }
  });

  it('HOST ACCESS says berths are off when porter answered that it starts none: an answer, not a failed read', async () => {
    const was = BERTHS;
    try {
      BERTHS = { berths: null, berthsWhy: null, berthsOff: true };
      const { screen } = screen_make();
      await screen.vm_open('store');
      await settle(12);
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
      await settle(12);
      expect(accountRows(screen.root).map((row) => row[6])).toEqual(['—', '—', '—']);
      expect(screen.root.querySelector('.vm-access-why')?.textContent).toBe('berths are off');
      screen.dispose();
      screen.root.remove();
    } finally {
      BERTHS = was;
    }
  });

  it('a user line reads done once CUBE holds its account, as its accounts were read from it: the receipt of ADD is CHRIS', async () => {
    ACCOUNTS = [...ACCOUNTS, { username: 'rudolph', email: 'rudolph@example.org' }];
    try {
      const { screen } = screen_make();
      await screen.vm_open('store');
      await settle(12);
      const users = screen.steps_get().find((step) => step.label === 'USERS');
      expect(users?.state).toBe('done');
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
      await settle(12);
      expect(screen.root.querySelector('.vm-chris')?.textContent).toContain('in CUBE (checked 06:00 UTC)');
      screen.dispose();
      screen.root.remove();
    } finally {
      ACCOUNTS = ACCOUNTS.filter((one) => one.username !== 'rudolph');
    }
  });

  it('SIZE changed by a slider writes the script before it builds, a script from git to its working copy, so the declaration reads done', async () => {
    const { screen, sent } = screen_make();
    await screen.vm_open('store');
    await settle();
    expect(screen.path_get()).toBe('/scripts/chrisproject/store.mise');
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-3"]')?.click();
    await settle();
    // Nothing changed: BUILD is not drawn, nor a note under it (a button that cannot do anything is not offered).
    expect(screen.root.querySelector<HTMLButtonElement>('.vm-build')?.hidden).toBe(true);
    expect(screen.root.querySelector('.vm-commit-says')?.textContent).toBe('');
    const disk: HTMLInputElement = screen.root.querySelector('#ss-slider-disk') as HTMLInputElement;
    disk.value = '180';
    disk.dispatchEvent(new Event('input'));
    expect(screen.root.querySelector<HTMLButtonElement>('.vm-build')?.hidden).toBe(false);
    screen.root.querySelector<HTMLButtonElement>('.vm-build')?.click();
    await settle(20);
    expect(sent[0]?.startsWith("touch --withContents='net new chrisproject-services")).toBe(true);
    expect(sent[0]?.includes('--disk 180')).toBe(true);
    expect(sent[0]?.endsWith("' '/scripts/mine/store.mise'")).toBe(true);
    expect(sent[1]).toBe('vm new store --net chrisproject-services --open 80,443 --vcpu 2 --memory 8 --disk 180 --data 50 --data-backup daily --os ubuntu-26.04');
    expect(sent[2]).toBe('vm build store');
    expect(screen.path_get()).toBe('/scripts/mine/store.mise');
    screen.dispose();
    screen.root.remove();
  });

  it('opens on a machine the library declares: its lines as SIZE (holding its build), CHRIS, USERS, then TEARDOWN; a pill per machine and + NEW; the machine\'s facts in the header', async () => {
    const { screen, asked } = screen_make();
    await screen.vm_open('store');
    await settle();
    expect(asked).toContain('vm status');
    expect(screen.vm_get()).toBe('store');
    expect(screen.path_get()).toBe('/scripts/chrisproject/store.mise');
    expect(screen.steps_get().map((step) => step.label)).toEqual(['SPEC', 'SERVICES', 'CHRIS', 'USERS', 'TEARDOWN']);
    expect([...screen.root.querySelectorAll('.takeover-seat .tdc-cluster')].map((pill) => pill.textContent)).toEqual(['STORE', 'LONE', 'WEB', '+ NEW']);
    // The header is one band: which machine and its condition, the mode, its cost now, what runs, its lock.
    expect(screen.root.querySelector('.tdc-condition-label')?.textContent).toBe('STORE');
    expect(screen.root.querySelector('.tdc-condition-name')?.textContent).toBe('RUNNING');
    const band: string = screen.root.querySelector('.ss-header')?.textContent ?? '';
    expect(band).toContain('UNPROTECTED');
    expect(band).toContain('NOW');
    expect(band).not.toContain('203.0.113.10');
    expect(band).not.toContain('2 DONE');
    expect(document.title).toBe('RUNNING · store');
    // A machine opens on its SIZE: what runs, where it stands.
    expect(screen.view_get()).toBe('line-3');
    const size: string = screen.root.querySelector('.tdc-body')?.textContent ?? '';
    expect(size).toContain('THE SPEC');
    expect(size).toContain('203.0.113.10 · inside 10.20.0.5');
    expect(size).toContain('chrisproject-services');
    expect(size).not.toContain('WHAT CAN BE DONE');
    // SIZE holds the build: DECLARE and BUILD, and no undoing (TEARDOWN is its own seat here).
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-3"]')?.click();
    await settle();
    const body: HTMLElement = screen.root.querySelector('.tdc-body') as HTMLElement;
    expect(button_named(body, 'TEARDOWN')).toBeUndefined();
    expect(button_named(body, 'DECLARE')).toBeUndefined();
    expect(button_named(body, 'BUILD')?.hidden).toBe(true);
    expect(button_named(body, 'BUILD')?.title).toBe('runs: vm new store --net chrisproject-services --open 80,443 --vcpu 2 --memory 8 --disk 50 --data 50 --data-backup daily --os ubuntu-26.04, then vm build store');
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="teardown"]')?.click();
    await settle();
    expect(screen.root.querySelector('.tdc-note-title')?.textContent).toBe('UNPROTECTED');
    // Where the lock is kept and when it was set, read from the tenancy.
    expect(screen.root.querySelector('.ss-lock-where')?.textContent).toBe('KEPT IN THE TENANCY · SET 2026-11-05 14:02 UTC');
    // What each undoing stops billing, and what keeps billing, beside the pills.
    await settle(8);
    const guard: string = screen.root.querySelector('.ss-col-side')?.textContent ?? '';
    expect(guard).toContain('TEARDOWN STOPS');
    expect(guard).toContain('STILL BILLS');
    expect(guard).toContain('TEARDOWN · ALL STOPS');
    expect(button_named(body, 'TEARDOWN')?.title).toContain('vm teardown store');
    expect(button_named(body, 'TEARDOWN · ALL')?.title).toContain('--all');
    screen.dispose();
    screen.root.remove();
  });

  it('lists every Trusted Domain: the machines as VM, the clusters as OPENSHIFT once cluster status lands, a cluster row opening the cluster controller', async () => {
    CLUSTERS_ANSWER = { clusters: [
      { name: 'td', path: '/net/oci/t/clusters/td', cluster: 'td.oci.example.org', lastDone: '15-smoke', steps: [{ folder: '13-chris-deploy', name: 'chris-deploy', state: 'done' }], resources: null, condition: 'UP', cost: { hourly: 0.7, soFar: 1, currency: 'USD' }, billing: true },
      { name: 'old', path: '/net/oci/t/clusters/old', cluster: null, lastDone: null, steps: [], resources: null, condition: 'GONE' },
    ] };
    const opened: string[] = [];
    try {
      const { screen, sent } = screen_make([], (hooks: ScriptHooks): VmScreen => new VmScreen(hooks, (name: string): void => { opened.push(name); }));
      await screen.vm_open('');
      await settle();
      const rows: string[] = [...screen.root.querySelectorAll('.vm-row')].map((row) => row.textContent ?? '');
      expect(rows.filter((row: string): boolean => row.includes('OPENSHIFT'))).toHaveLength(2);
      expect(rows.find((row: string): boolean => row.includes('td.oci.example.org'))).toContain('DEPLOYED');
      expect(rows.find((row: string): boolean => row.includes('cube.chrisproject.org'))).toContain('VM');
      // Standing: three machines not gone and one cluster not GONE.
      expect(screen.root.querySelector('.tdc-condition-label')?.textContent).toBe('TRUSTED DOMAINS IN THE TENANCY');
      expect(screen.root.querySelector('.ss-stage-title, .takeover-stage-title')?.textContent ?? 'THE TRUSTED DOMAINS').toContain('TRUSTED DOMAINS');
      ([...screen.root.querySelectorAll<HTMLElement>('.vm-row')].find((row) => (row.textContent ?? '').includes('td.oci.example.org')))?.click();
      await settle();
      expect(sent).toContain('<leave>');
      expect(opened).toEqual(['td']);
      screen.dispose();
      screen.root.remove();
    } finally {
      CLUSTERS_ANSWER = null;
    }
  });

  it('a new machine: sized and priced before anything is sent, then BUILD, its one commit, writes its script, declares it and builds it; then it is a machine of the gutter', async () => {
    const { screen, sent, asked } = screen_make();
    await screen.vm_open('');
    await settle();
    // The door lists what is there, as a folder does; + NEW TRUSTED DOMAIN opens the new one's TYPE.
    expect(screen.view_get()).toBe('machines');
    expect([...screen.root.querySelectorAll('.takeover-gutter button')].map((seat) => seat.textContent?.trim())).toEqual(['TRUSTED DOMAINS', 'TYPE', 'LEAVE']);
    // The machines are an ARGUS listing: a row a machine, its columns read from the tenancy; no legend beside it.
    const listed: string[] = [...screen.root.querySelectorAll('.vm-row')].map((row) => row.textContent ?? '');
    expect(listed).toHaveLength(3);
    expect(listed[0]).toContain('RUNNING');
    expect(listed[0]).toContain('cube.chrisproject.org');
    expect(listed[2]).toContain('FOUND · RUNNING');
    expect(listed[2]).toContain('129.158.63.113');
    expect(listed[2]).toContain('web.example.org');
    expect(screen.root.querySelector('.tdc-body')?.textContent).not.toContain('WHAT A ROW OPENS');
    expect(screen.root.querySelector('.tdc-condition-label')?.textContent).toBe('TRUSTED DOMAINS IN THE TENANCY');
    button_named(screen.root, '+ NEW TRUSTED DOMAIN')?.click();
    await settle();
    expect(screen.view_get()).toBe('type');
    // VM on TYPE opens its NEW · SPEC, which then stands in the gutter.
    ([...screen.root.querySelectorAll<HTMLElement>('.vm-types-listing .vm-row')].find((row) => (row.textContent ?? '').includes('Compose')))?.click();
    await settle();
    expect(screen.view_get()).toBe('new');
    expect([...screen.root.querySelectorAll('.takeover-gutter button')].map((seat) => seat.textContent?.trim())).toEqual(['TRUSTED DOMAINS', 'TYPE', 'NEW · SPEC', 'LEAVE']);
    expect(screen.root.querySelector('.tdc-condition-name')?.textContent).toBe('NEW');
    const commit: HTMLButtonElement | undefined = button_named(screen.root, 'BUILD · NAME IT');
    expect(commit?.disabled).toBe(true);
    expect(commit?.classList.contains('tdc-pill-bill')).toBe(true);
    // The levers and the price stand before anything is sent: the disk moved, the line and the price follow; nothing was sent.
    const disk: HTMLInputElement = screen.root.querySelector('#ss-slider-disk') as HTMLInputElement;
    disk.value = '120';
    disk.dispatchEvent(new Event('input'));
    await new Promise((resolve) => { setTimeout(resolve, 300); });
    await settle();
    expect(asked.some((line: string): boolean => line.startsWith('vm cost unnamed') && line.includes('--disk 120'))).toBe(true);
    expect(screen.root.querySelector('.tdc-col-cost')?.textContent).toContain('AS SIZED');
    expect(sent).toEqual([]);
    const name: HTMLInputElement = screen.root.querySelector('#vm-new-name') as HTMLInputElement;
    name.value = 'Blt';
    name.dispatchEvent(new Event('input'));
    expect(button_named(screen.root, 'BUILD · NAME MUST BE A HOSTNAME')?.disabled).toBe(true);
    name.value = 'store';
    name.dispatchEvent(new Event('input'));
    expect(button_named(screen.root, 'BUILD · ALREADY IN THE TENANCY')?.disabled).toBe(true);
    name.value = 'web';
    name.dispatchEvent(new Event('input'));
    expect(button_named(screen.root, 'BUILD · ALREADY IN THE TENANCY')?.disabled).toBe(true);
    name.value = 'blt';
    name.dispatchEvent(new Event('input'));
    expect(screen.root.querySelector('.vm-new-line')?.textContent).toBe('vm new blt --net chrisproject-services --open 80,443 --vcpu 2 --memory 8 --disk 120 --data 50 --data-backup daily --os ubuntu-26.04');
    button_named(screen.root, 'BUILD')?.click();
    await settle(30);
    expect(sent[0]?.startsWith("touch --withContents='vm new blt --net chrisproject-services")).toBe(true);
    expect(sent[0]?.includes('--disk 120')).toBe(true);
    expect(sent[0]?.includes('vm build blt')).toBe(true);
    expect(sent[0]?.endsWith("' '/scripts/mine/blt.mise'")).toBe(true);
    expect(sent[1]).toBe('vm new blt --net chrisproject-services --open 80,443 --vcpu 2 --memory 8 --disk 120 --data 50 --data-backup daily --os ubuntu-26.04');
    expect(sent[2]).toBe('vm build blt');
    screen.dispose();
    screen.root.remove();
  });

  it('a machine the host keeps with no script gets its script from its record, written at the first act; CHRIS not in the script is appended by RUN', async () => {
    const { screen, sent, asked } = screen_make();
    await screen.vm_open('lone');
    await settle();
    expect(screen.path_get()).toBe('/scripts/mine/lone.mise');
    expect(screen.root.querySelector('.ss-header')?.textContent).toContain('SCRIPT NOT WRITTEN YET');
    // Not written yet, its lines' states are read from the screen's own text, so its seats wear them before the first act.
    expect(asked.some((line: string): boolean => line.startsWith("play /scripts/mine/lone.mise --status --text='vm new lone"))).toBe(true);
    // Read from its record, the script is not called edited.
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-1"]')?.click();
    await settle();
    expect([...screen.root.querySelectorAll('.tdc-body .tdc-note-title')].map((title) => title.textContent)).not.toContain('EDITED · NOT SAVED');
    expect(screen.steps_get().map((step) => [step.label, step.state])).toEqual([['SPEC', null], ['SERVICES', null], ['CHRIS', null], ['USERS', null], ['TEARDOWN', null]]);
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="chris"]')?.click();
    await settle();
    expect(screen.root.querySelector('.ss-line-text')?.textContent).toBe('chris deploy lone --profile minimal --compute lone');
    screen.root.querySelector<HTMLButtonElement>('.vm-chris-run')?.click();
    await settle(20);
    // The script is written first (declaration, build, the deploy after the build), then the deploy runs.
    expect(sent[0]?.startsWith("touch --withContents='vm new lone --net chrisproject-services --open 80,443 --vcpu 4")).toBe(true);
    expect(sent[0]?.includes('vm build lone\nchris deploy lone --profile minimal --compute lone')).toBe(true);
    expect(sent[1]).toBe('chris deploy lone --profile minimal --compute lone');
    // A user with no line yet, added on CHRIS, names the machine on screen, never leaving the kernel to pick the ChRIS (walked on the store 2026-11-05).
    [...screen.root.querySelectorAll<HTMLButtonElement>('.takeover-gutter button')].find((seat) => seat.textContent?.trim() === 'CHRIS')?.click();
    await settle();
    // No ChRIS runs there: no user is offered.
    expect(screen.root.querySelector('.vm-account-new')).toBeNull();
    screen.dispose();
    screen.root.remove();
  });

  it('TEARDOWN draws the kernel\'s steps as blocks, moved by the VM\'s event: the machine going then gone, the data staying', async () => {
    const { screen } = screen_make();
    await screen.vm_open('store');
    await settle();
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="teardown"]')?.click();
    await settle();
    const blocks = (): string[] => [...screen.root.querySelectorAll('.tdc-teardown-step')].map((block) => `${block.querySelector('.tdc-strip-word')?.textContent}[${[...block.classList].find((name) => name.startsWith('tdc-step-'))}]`);
    // Whether each part stands is read from the tenancy, with when.
    expect(blocks()).toEqual([`EXISTS · READ ${STORE_RUNS.at.slice(11, 16)}[tdc-step-stands]`, `EXISTS · READ ${STORE_RUNS.at.slice(11, 16)}[tdc-step-stands]`]);
    const row = (steps: Array<[string, string, string | null]>, stands: unknown = undefined) => ({
      name: 'store', state: 'built', region: 'us-ashburn-1', spec: SPEC, address: '203.0.113.10', inside: '10.20.0.5', protected: false, built: '2026-11-01T00:00:00Z', chris: null, stands,
      teardown: { started: '2026-11-04T04:00:00Z', steps: steps.map(([name, state, ended]) => ({ name, state, started: '2026-11-04T04:00:00Z', ended, note: null })) },
    }) as unknown as Parameters<VmScreen['row_take']>[0];
    // A step under way is the act's own word; a part the tenancy was not read for says the word is this host's record.
    screen.row_take(row([['machine', 'running', null], ['data', 'not done', null]]));
    expect(blocks()).toEqual(['GOING · FROM THIS HOST\'S RECORD[tdc-step-going]', 'EXISTS · FROM THIS HOST\'S RECORD[tdc-step-stands]']);
    screen.row_take(row([['machine', 'done', '2026-11-04T04:03:00Z'], ['data', 'kept', '2026-11-04T04:03:00Z']]));
    expect(blocks()).toEqual(['REMOVED · 04:03[tdc-step-gone]', 'STAYS · 04:03[tdc-step-skipped]']);
    // Read back from the tenancy: the machine is not there and the data is, said with when it was read.
    screen.row_take(row([['machine', 'done', '2026-11-04T04:03:00Z'], ['data', 'kept', '2026-11-04T04:03:00Z']], { at: '2026-11-04T04:05:00Z', vcpu: null, memory: null, disk: null, data: 50 }));
    expect(blocks()).toEqual(['REMOVED · READ 04:05[tdc-step-gone]', 'STAYS · READ 04:05[tdc-step-skipped]']);
    screen.dispose();
    screen.root.remove();
  });

  it('once the machine is gone, the guard offers only what is left to undo, and MACHINE says no machine; gone whole, nothing is offered', async () => {
    const { screen } = screen_make();
    await screen.vm_open('store');
    await settle();
    const kept = { name: 'store', state: 'data kept', region: 'us-ashburn-1', spec: SPEC, address: '203.0.113.10', inside: null, protected: false, built: null, chris: null,
      stands: { at: '2026-11-05T16:00:00.000Z', vcpu: null, memory: null, disk: null, data: 50, backup: 'daily', os: null, open: null } } as unknown as Parameters<VmScreen['row_take']>[0];
    screen.row_take(kept);
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="teardown"]')?.click();
    await settle(8);
    const guard: HTMLElement = screen.root.querySelector('.ss-col-side') as HTMLElement;
    expect(button_named(guard, 'TEARDOWN')).toBeUndefined();
    expect(button_named(guard, 'TEARDOWN · ALL')).toBeDefined();
    expect(guard.textContent).toContain('The machine is gone but its data is still there.');
    expect(guard.textContent).not.toContain('TEARDOWN STOPS');
    // SIZE says the machine is gone and its data stands: a build makes the machine over it.
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-3"]')?.click();
    await settle();
    expect(screen.root.querySelector('.vm-change-lines')?.textContent).toContain('creates the machine');
    expect(screen.root.querySelector('.vm-change-lines')?.textContent).toContain('on its existing data volume (50 GB)');
    screen.row_take({ ...kept, state: 'gone', stands: { ...(kept as unknown as { stands: object }).stands, data: null } } as unknown as Parameters<VmScreen['row_take']>[0]);
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="teardown"]')?.click();
    await settle();
    const none: HTMLElement = screen.root.querySelector('.ss-col-side') as HTMLElement;
    expect(none.querySelector('.tdc-note-title')?.textContent).toBe('NOTHING LEFT');
    expect(none.querySelectorAll('button')).toHaveLength(0);
    screen.dispose();
    screen.root.remove();
  });

  it('a machine another host built is read from the tenancy whole: every seat, its size changed here; one whose key the tenancy does not keep has only its facts and teardown', async () => {
    // Built by another host, read from the tenancy whole (its key kept there), and one the tenancy keeps no key for.
    ROWS_MORE = [
    { name: 'shared', state: 'built', region: 'us-ashburn-1', spec: SPEC, address: '203.0.113.11', inside: '10.20.0.6', protected: true, built: '2026-11-01T00:00:00Z', chris: null, takenFrom: '2026-11-04T10:00:00Z', keyless: false },
    { name: 'old', state: 'built', region: 'us-ashburn-1', spec: SPEC, address: '203.0.113.12', inside: '10.20.0.7', protected: true, built: '2026-10-01T00:00:00Z', chris: null, takenFrom: '2026-11-04T10:00:00Z', keyless: true },
    ];
    const { screen } = screen_make();
    await screen.vm_open('shared');
    await settle();
    expect(screen.steps_get().map((step) => step.label)).toEqual(['SPEC', 'SERVICES', 'CHRIS', 'USERS', 'TEARDOWN']);
    screen.dispose();
    screen.root.remove();
    const { screen: second } = screen_make();
    await second.vm_open('old');
    await settle();
    expect(second.steps_get().map((step) => step.label)).toEqual(['MACHINE', 'TEARDOWN']);
    expect(second.root.querySelector('.ss-header')?.textContent).toContain('NO SSH KEY IN THE TENANCY');
    expect(second.root.querySelector('.tdc-body')?.textContent).toContain('Run `vm build old` on the host that has the key to store it');
    second.dispose();
    second.root.remove();
    ROWS_MORE = [];
  });

  it('a machine found in the tenancy: what it is, and only its teardown; lifting its lock writes no script (the kernel takes it over)', async () => {
    const { screen, sent } = screen_make();
    await screen.vm_open('web');
    await settle();
    expect(screen.steps_get().map((step) => step.label)).toEqual(['MACHINE', 'TEARDOWN']);
    expect(screen.path_get()).toBe('');
    expect(screen.root.querySelector('.tdc-condition-name')?.textContent).toBe('FOUND · RUNNING');
    const facts: string = screen.root.querySelector('.tdc-body')?.textContent ?? '';
    expect(facts).toContain('Found: built by stratus, but its stacks are not on this host');
    expect(facts).toContain('VM.Standard.E5.Flex · 2 vCPU · 8 GiB');
    expect(facts).toContain('https://web.example.org/api/v1/ (from its instance tag)');
    expect(screen.root.querySelector('.ss-header')?.textContent).toContain('FOUND · NOT READ');
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="teardown"]')?.click();
    await settle();
    expect(screen.root.querySelector('.tdc-body .tdc-note-title')?.textContent).toBe('PROTECTED');
    button_named(screen.root.querySelector('.tdc-body') as HTMLElement, 'UNPROTECT')?.click();
    await settle(20);
    expect(sent).toEqual(['vm protect web off']);
    screen.dispose();
    screen.root.remove();
  });

  it('SERVICES: what the machine opens, a row each; ADD SERVICE writes public SSH on the line; BUILD says the change', async () => {
    STORE_RUNS = { ...STORE_RUNS, open: [80, 443] } as typeof STORE_RUNS;
    try {
      const { screen } = screen_make();
      await screen.vm_open('store');
      await settle(12);
      expect([...screen.root.querySelectorAll('.takeover-gutter button')].map((seat) => seat.textContent?.trim())).toEqual(['SPEC', 'SERVICES', 'CHRIS', 'TEARDOWN', 'LEAVE']);
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="services"]')?.click();
      await settle(12);
      const rows: string[] = [...screen.root.querySelectorAll('.vm-services-list .vm-service:not(.vm-service-head)')].map((row) => row.textContent ?? '');
      expect(rows).toHaveLength(2);
      expect(rows[0]).toContain('WEB80Caddy: CUBE answers 200');
      expect(rows[0]).toContain('OPEN');
      expect(screen.root.querySelector('.vm-services-change')?.textContent).toBe('nothing changes · the tenancy already opens what the line declares');
      // ADD SERVICE: public SSH for ops, its key pasted; the line carries it, and the change names it with the warning.
      [...screen.root.querySelectorAll<HTMLButtonElement>('.vm-service-add .tdc-family')].find((pill) => pill.textContent === 'PUBLIC SSH')?.click();
      await settle(2);
      const key = screen.root.querySelector<HTMLInputElement>('#vm-service-public-key') as HTMLInputElement;
      key.value = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKeyOnlyForTests op@pangea';
      key.dispatchEvent(new Event('input'));
      button_named(screen.root, 'ADD')?.click();
      await settle(4);
      const line: string = screen.root.querySelector('.vm-services .ss-line-text')?.textContent ?? '';
      expect(line).toContain("--ssh 2222 --ssh-user ops --ssh-key 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKeyOnlyForTests op@pangea'");
      expect(screen.root.querySelector('.vm-service-ssh')?.textContent).toContain('Anyone can try to connect, but only ops\'s key gets in, and ops has sudo');
      // The edit is SERVICES', and the chip names it there and on every seat.
      expect(screen.root.querySelector('.vm-chip-edited')?.textContent).toBe('SERVICES EDITED · NOT BUILT');
      const build = [...screen.root.querySelectorAll<HTMLButtonElement>('.vm-services-change button')][0];
      expect(build?.textContent).toBe('BUILD · public SSH on 2222 for ops');
      screen.dispose();
      screen.root.remove();
    } finally {
      STORE_RUNS = { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 50, data: 50 };
    }
  });

  it('the VM LOG is shut to its newest line until its strip is pressed', async () => {
    const { screen } = screen_make();
    await screen.vm_open('store');
    await settle(12);
    const stage = screen.root.querySelector('.takeover-stage') as HTMLElement;
    expect(stage.dataset['vmLog']).toBe('shut');
    (screen.root.querySelector('.vm-log-strip') as HTMLElement).click();
    expect(stage.dataset['vmLog']).toBe('open');
    screen.dispose();
    screen.root.remove();
  });

  it('services read off a line, and what they change against what runs', () => {
    const key: string = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKeyOnlyForTests op@pangea';
    expect(vmServices_read('vm new store --open 443,80', null)).toEqual({ open: [80, 443], ssh: null });
    expect(vmServices_change(vmServices_read('vm new store --open 80,443,8080', null), [80, 443], null)).toEqual(['open 8080']);
    expect(vmServices_change(vmServices_read('vm new store --open 80', null), [80, 443], null)).toEqual(['close 443']);
    const kept = { port: 2222, user: 'ops', key, on: true };
    expect(vmServices_change(vmServices_read('vm new store --open 80,443 --ssh off', kept), [80, 443, 2222], { ports: [80, 443, 2222], ssh: kept })).toEqual(['public SSH on 2222 closed']);
    expect(vmServices_change(vmServices_read('vm new store --open 80,443', kept), [80, 443, 2222], { ports: [80, 443, 2222], ssh: kept })).toEqual([]);
  });

  it('a deploy\'s question reads in the screen\'s words, its buttons saying what they do', () => {
    expect(chrisQuestion_plain('chris deploy store: as deployed; restarts CUBE and porter: their files are written again and Docker restarts what changed in them (this deploy\'s record keeps no versions to compare); no porter session is open now. A NO changes nothing. Continue? [y/N]')).toEqual({
      text: 'Replay ChRIS on store? It restarts CUBE and porter: their files are written again and Docker restarts what changed in them (this deploy\'s record keeps no versions to compare). No porter session is open now.',
      yes: 'YES · REPLAY', no: 'NO · CHANGE NOTHING',
    });
    expect(chrisQuestion_plain('chris deploy store: a first deploy: CUBE (minimal) with its workers, Postgres, dragonfly, nats and pfcon are put up, compute store; the admin password for chris is asked next, hidden (empty: one is generated). A NO changes nothing. Continue? [y/N]')?.yes).toBe('YES · DEPLOY');
    expect(chrisQuestion_plain('vm build store: boot disk 100 → 150 GB. Continue? [y/N]')).toBeNull();
  });

  it('a control offers only what can be done: the operator\'s case, disk 150 → 50 and data 50 → 150 on the store', async () => {
    STORE_RUNS = { ...STORE_RUNS, disk: 150, data: 50 };
    try {
      const { screen, sent } = screen_make();
      await screen.vm_open('store');
      await settle(12);
      // A disk only grows: what runs is the floor of its slider and its box, said ONLY GROWS; less is never offered.
      const disk: HTMLInputElement = screen.root.querySelector('#ss-slider-disk') as HTMLInputElement;
      const diskBox: HTMLInputElement = screen.root.querySelector('#vm-number-disk') as HTMLInputElement;
      expect(disk.min).toBe('150');
      expect(diskBox.min).toBe('150');
      expect(disk.value).toBe('150');
      expect(screen.root.querySelector('.vm-lever:has(#ss-slider-disk) .tdc-slider-ends')?.textContent).toContain('150 · ONLY GROWS');
      diskBox.value = '50';
      diskBox.dispatchEvent(new Event('input'));
      expect(diskBox.classList.contains('vm-lever-wrong')).toBe(true);
      expect(disk.value).toBe('150');
      // The data change builds alone; nothing is refused, BUILD carries it and its note is true.
      const data: HTMLInputElement = screen.root.querySelector('#vm-number-data') as HTMLInputElement;
      data.value = '150';
      data.dispatchEvent(new Event('input'));
      await settle(2);
      expect([...screen.root.querySelectorAll('.vm-change-line')].map((one) => one.textContent)).toEqual(['data volume 50 → 150 GB · grows online']);
      const build = screen.root.querySelector('.vm-build') as HTMLButtonElement;
      expect(build.disabled).toBe(false);
      expect(build.textContent).toMatch(/^BUILD · data volume 50 → 150 GB/);
      expect(screen.root.querySelector('.vm-commit-says')?.textContent).toMatch(/plans, then shows the cost and asks before anything bills$/);
      // The OS is fixed while the machine stands.
      expect((screen.root.querySelector('.vm-size input[id^="ss-os-"]') as HTMLInputElement).disabled).toBe(true);
      expect(sent.some((line: string): boolean => line.includes('--disk 50'))).toBe(false);
      screen.dispose();
      screen.root.remove();
    } finally {
      STORE_RUNS = { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 50, data: 50 };
    }
  });

  it('ADD SERVICE offers only what can be added and says why on itself; CHRIS offers only profiles that exist', async () => {
    expect(serviceDraft_why({ kind: 'CUSTOM', port: '22', user: 'ops', key: '' }, [80, 443], null)).toBe('22 IS SSH: ADD PUBLIC SSH');
    expect(serviceDraft_why({ kind: 'CUSTOM', port: '443', user: 'ops', key: '' }, [80, 443], null)).toBe('443 IS OPEN ALREADY');
    expect(serviceDraft_why({ kind: 'CUSTOM', port: '70000', user: 'ops', key: '' }, [], null)).toBe('A PORT IS 1–65535');
    expect(serviceDraft_why({ kind: 'SSH', port: '2222', user: 'root', key: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKey x' }, [], null)).toBe('A LINUX USER, NOT ROOT OR UBUNTU');
    expect(serviceDraft_why({ kind: 'SSH', port: '2222', user: 'ops', key: '-----BEGIN OPENSSH PRIVATE KEY-----' }, [], null)).toBe('THAT IS A PRIVATE KEY');
    expect(serviceDraft_why({ kind: 'SSH', port: '2222', user: 'ops', key: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIExampleKey x' }, [80, 443], null)).toBeNull();
    expect(leverFloor_derive('--disk', 50, 150)).toBe(150);
    expect(leverFloor_derive('--vcpu', 2, 4)).toBe(2);
    const { screen } = screen_make();
    await screen.vm_open('store');
    await settle(12);
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="services"]')?.click();
    await settle(4);
    // Both web ports are open: WEB is not offered; ADD is not drawn until the service can be added, what it needs said in its place.
    expect([...screen.root.querySelectorAll('.vm-service-add .tdc-family')].map((pill) => pill.textContent)).toEqual(['CUSTOM', 'PUBLIC SSH']);
    const add = screen.root.querySelector('.vm-service-add-go') as HTMLButtonElement;
    const needs = screen.root.querySelector('.vm-service-needs') as HTMLElement;
    expect(add.hidden).toBe(true);
    expect(needs.textContent).toBe('to add: a port');
    const port = screen.root.querySelector('#vm-service-port') as HTMLInputElement;
    port.value = '22';
    port.dispatchEvent(new Event('input'));
    expect(needs.textContent).toBe('to add: 22 is ssh: add public ssh');
    port.value = '8080';
    port.dispatchEvent(new Event('input'));
    expect(add.hidden).toBe(false);
    expect(add.disabled).toBe(false);
    expect(needs.hidden).toBe(true);
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
    await settle(8);
    // PROFILE is a listing of every profile stratus knows; complete is shown, never offered.
    const profiles = (): string[][] => [...screen.root.querySelectorAll('.vm-profile-listing .listing-row')].map((row) => ['name', 'puts', 'needs', 'state'].map((key) => row.querySelector(`.vm-cell-${key}`)?.textContent ?? ''));
    expect(profiles()).toEqual([
      ['MINIMAL', 'CUBE, workers, Postgres, Dragonfly, NATS, pfcon, Caddy', '2 vCPU · 4 GiB · data 50 GB', 'available · chosen'],
      ['COMPLETE', 'minimal + Orthanc, pfdcm, oxidicom (the PACS side)', 'minimum not set yet', 'not built yet'],
    ]);
    const complete: HTMLElement = [...screen.root.querySelectorAll<HTMLElement>('.vm-profile-listing .listing-row')][1] as HTMLElement;
    expect(complete.classList.contains('vm-row-unoffered')).toBe(true);
    complete.click();
    await settle();
    expect(screen.root.querySelector('.vm-chris .ss-line-text')?.textContent).not.toContain('--profile complete');
    screen.dispose();
    screen.root.remove();
  });

  it('ITS USERS: a new user with groups, a held account\'s groups and password, collected into one change block with one APPLY that runs each in turn', async () => {
    const { screen, sent } = screen_make();
    await screen.vm_open('store');
    await settle(12);
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
    await settle(12);
    const type = (id: string, value: string): void => { const input = screen.root.querySelector<HTMLInputElement>(`#vm-account-${id}`) as HTMLInputElement; input.value = value; input.dispatchEvent(new Event('input')); };
    // A new user is a new row; its groups are only the ones CUBE holds, all_users always on.
    button_named(screen.root, '+ NEW USER')?.click();
    await settle();
    // all_users is shown as every account's, never a button; the groups CUBE holds beside it are the choice.
    expect([...screen.root.querySelectorAll<HTMLElement>('.vm-account-groups .tdc-family')].map((pill) => `${pill.textContent}${pill.tagName === 'BUTTON' ? '' : ' (fixed)'}`)).toEqual(['all_users (fixed)', 'pacs_users']);
    type('name', 'ana');
    expect(changeLines(screen.root)).toContain('add user ana · groups all_users · not applied: a name is 4 to 32 letters, digits or . @ + - _, not beginning with - or @');
    type('name', 'ana.lima');
    type('email', 'j@example.org');
    expect(changeLines(screen.root)).toContain('add user ana.lima · groups all_users · not applied: j@example.org is jennings\'s already');
    type('email', 'ana@example.org');
    button_named(screen.root, 'pacs_users')?.click();
    await settle();
    // A held account's groups: pressed, edited, a pending change shown in its row (a password is set in its row, never here).
    const row = (name: string): HTMLElement => [...screen.root.querySelectorAll<HTMLElement>('.vm-account-listing .listing-row')].find((one) => one.querySelector('.vm-cell-name')?.textContent === name) as HTMLElement;
    row('jennings').click();
    await settle();
    button_named(screen.root, 'pacs_users')?.click();
    await settle();
    expect(accountRows(screen.root)[1]).toEqual(['jennings', '4', '4', 'all_users · + pacs_users', 'j@example.org', '•••• set', 'running · 3% · 210 MiB / 2 GiB']);
    expect(changeLines(screen.root)).toEqual([
      'add user rudolph · from the script',
      'add user ana.lima · groups all_users, pacs_users',
      'groups for jennings: + pacs_users',
    ]);
    const apply: HTMLButtonElement = screen.root.querySelector('.vm-account-apply') as HTMLButtonElement;
    expect(apply.textContent).toBe('APPLY · 3 changes');
    expect(screen.root.querySelector('.vm-account-change .vm-commit-says')?.textContent).toContain('a new user\'s password is asked there, hidden and typed twice, or left empty to generate one shown once');
    apply.click();
    await settle(40);
    // The new user's line is saved into the script first, then every change runs in turn, each naming the machine.
    expect(sent[0]?.startsWith('touch --withContents=')).toBe(true);
    expect(sent[0]).toContain('chris user add ana.lima --email ana@example.org --groups pacs_users --on store');
    expect(sent.slice(1)).toEqual([
      'chris user add rudolph --email rudolph@example.org --on store',
      'chris user add ana.lima --email ana@example.org --groups pacs_users --on store',
      'chris user mod jennings --groups pacs_users --on store',
    ]);
    expect([...screen.root.querySelectorAll('.vm-account-run .vm-change-line')].map((line) => line.textContent)).toEqual([
      'add user rudolph · from the script · done',
      'add user ana.lima · groups all_users, pacs_users · done',
      'groups for jennings: + pacs_users · done',
    ]);
    screen.dispose();
    screen.root.remove();
  });

  it('ITS USERS: an account the script declares has its line rewritten to the change before it runs, so a replay asks for what CUBE holds', async () => {
    ACCOUNTS = [...ACCOUNTS, { username: 'rudolph', email: 'rudolph@example.org', id: 3, groups: ['all_users'] }];
    try {
      const { screen, sent } = screen_make();
      await screen.vm_open('store');
      await settle(12);
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
      await settle(12);
      // Nothing pending: no APPLY, no change block, no note.
      expect(changeLines(screen.root).some((line) => /password/.test(line))).toBe(false);
      expect((screen.root.querySelector('.vm-account-change') as HTMLElement).hidden).toBe(true);
      ([...screen.root.querySelectorAll<HTMLElement>('.vm-account-listing .listing-row')].find((one) => one.querySelector('.vm-cell-name')?.textContent === 'rudolph') as HTMLElement).click();
      await settle();
      // A row with nothing changed offers no UNDO.
      expect(button_named(screen.root, 'UNDO ITS CHANGES')?.hidden).toBe(true);
      const email = screen.root.querySelector<HTMLInputElement>('#vm-account-email') as HTMLInputElement;
      email.value = 'rp@example.org';
      email.dispatchEvent(new Event('input'));
      button_named(screen.root, 'pacs_users')?.click();
      await settle();
      expect(changeLines(screen.root)).toEqual(['email for rudolph: rudolph@example.org → rp@example.org · groups + pacs_users']);
      expect(button_named(screen.root, 'UNDO ITS CHANGES')?.hidden).toBe(false);
      expect(screen.root.querySelector('.vm-account-change .vm-commit-says')?.textContent).toContain('if the script declares an account, its line is updated to match and saved first');
      (screen.root.querySelector('.vm-account-apply') as HTMLButtonElement).click();
      await settle(30);
      expect(sent[0]).toContain('chris user add rudolph --email rp@example.org --on store --groups pacs_users');
      expect(sent[1]).toBe('chris user mod rudolph --email rp@example.org --groups pacs_users --on store');
      screen.dispose();
      screen.root.remove();
    } finally {
      ACCOUNTS = ACCOUNTS.filter((one) => one.username !== 'rudolph');
    }
  });

  describe('the row answers the engine only for its own question', () => {
    /** Types a password for jennings twice, presses SET, and gives back what the row fed the engine and the screen. */
    async function password_set(): Promise<{ fed: Array<string | null>; screen: VmScreen; sent: string[] }> {
      const { screen, sent, fed } = screen_make();
      await screen.vm_open('store');
      await settle(12);
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
      await settle(12);
      const row: HTMLElement = [...screen.root.querySelectorAll<HTMLElement>('.vm-account-listing .listing-row')].find((one) => one.querySelector('.vm-cell-name')?.textContent === 'jennings') as HTMLElement;
      row.click();
      await settle();
      for (const id of ['password', 'retype']) {
        const input = screen.root.querySelector<HTMLInputElement>(`#vm-account-${id}`) as HTMLInputElement;
        input.value = 'a-secret-for-jennings';
        input.dispatchEvent(new Event('input'));
      }
      screen.root.querySelector<HTMLButtonElement>('.vm-password-set')?.click();
      await settle(20);
      return { fed, screen, sent };
    }
    afterEach((): void => { PASSWD_QUESTIONS.wording = null; PASSWD_QUESTIONS.about = null; });

    it('worded any way at all, the question named for this line, machine and account is answered from the row', async () => {
      PASSWD_QUESTIONS.wording = 'Enter the credential to be stored';
      const { fed, screen, sent } = await password_set();
      expect(sent).toEqual(['chris passwd jennings --on store']);
      expect(fed).toEqual(['a-secret-for-jennings', 'a-secret-for-jennings']);
      screen.dispose();
      screen.root.remove();
    });

    it.each([
      ['the same account on another machine', (line: string, account: string): AskAbout => ({ mine: true, line, purpose: 'stratus.chris.password.new', subject: { vm: 'web', account }, raise: null })],
      ['another account on this machine', (line: string, _account: string, vm: string): AskAbout => ({ mine: true, line, purpose: 'stratus.chris.password.new', subject: { vm, account: 'chris' }, raise: null })],
      ['another line on this surface', (_line: string, account: string, vm: string): AskAbout => ({ mine: false, line: null, purpose: 'stratus.chris.password.new', subject: { vm, account }, raise: null })],
      ['a question the engine did not name, in the old words', (line: string): AskAbout => ({ mine: true, line, purpose: null, subject: {}, raise: null })],
      ['a question named for something else', (line: string, account: string, vm: string): AskAbout => ({ mine: true, line, purpose: 'stratus.vm.build', subject: { vm, account }, raise: null })],
    ] as const)('a hidden question that is %s is not answered from the row: it stands for the operator, and the password goes nowhere', async (_what: string, about: (line: string, account: string, vm: string) => AskAbout) => {
      PASSWD_QUESTIONS.about = about;
      const { fed, screen } = await password_set();
      expect(fed).toEqual([]);
      // The question is the operator's: it stands on the errand bar, its field empty.
      const field: HTMLInputElement | null = screen.root.querySelector<HTMLInputElement>('.ss-errand-input');
      expect(field).not.toBeNull();
      expect(field?.value).toBe('');
      expect(screen.root.textContent).not.toContain('a-secret-for-jennings');
      screen.dispose();
      screen.root.remove();
    });
  });

  it('a password is set in its row: typed twice and matched as typed, SET in the row, the engine answered from it, never in the log, a line or the page after', async () => {
    const { screen, sent, fed } = screen_make();
    await screen.vm_open('store');
    await settle(12);
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
    await settle(12);
    const row = (name: string): HTMLElement => [...screen.root.querySelectorAll<HTMLElement>('.vm-account-listing .listing-row')].find((one) => one.querySelector('.vm-cell-name')?.textContent === name) as HTMLElement;
    const type = (id: string, value: string): void => { const input = screen.root.querySelector<HTMLInputElement>(`#vm-account-${id}`) as HTMLInputElement; input.value = value; input.dispatchEvent(new Event('input')); };
    const set = (): HTMLButtonElement | null => screen.root.querySelector<HTMLButtonElement>('.vm-password-set');
    row('jennings').click();
    await settle();
    // Masked, both; SET is not drawn until the two match and are long enough.
    expect([...screen.root.querySelectorAll<HTMLInputElement>('.vm-password-input')].map((input) => `${input.id}:${input.type}`)).toEqual(['vm-account-password:password', 'vm-account-retype:password']);
    expect(set()?.hidden).toBe(true);
    type('password', 'short');
    expect(screen.root.querySelector('.vm-password-check')?.textContent).toBe('at least 8 characters');
    type('password', 'a-secret-for-jennings');
    type('retype', 'a-secret-for-jenning');
    expect(screen.root.querySelector('.vm-password-check')?.textContent).toBe('the two differ');
    expect(set()?.hidden).toBe(true);
    type('retype', 'a-secret-for-jennings');
    expect(screen.root.querySelector('.vm-password-check')?.textContent).toBe('the two match');
    expect(set()?.hidden).toBe(false);
    expect(set()?.textContent).toBe('SET PASSWORD · jennings');
    // An ordinary account: set at the press, nothing asked on the strip; the row answers the engine's two hidden questions.
    set()?.click();
    await settle(20);
    expect(sent).toEqual(['chris passwd jennings --on store']);
    expect(fed).toEqual(['a-secret-for-jennings', 'a-secret-for-jennings']);
    expect((screen.root.querySelector('.tdc-strip') as HTMLElement).hidden).toBe(true);
    expect(accountRows(screen.root)[1]?.[5]).toMatch(/^password set · \d\d:\d\d$/);
    expect(screen.root.querySelector('.vm-password-receipt')?.textContent).toMatch(/^password set · \d\d:\d\d UTC$/);
    // Never in the log, the lines sent, or the page.
    const log: string = [...screen.root.querySelectorAll('.tdc-log-line')].map((line) => line.textContent).join('\n');
    expect(log).not.toContain('a-secret-for-jennings');
    expect(sent.join('\n')).not.toContain('a-secret-for-jennings');
    expect(screen.root.outerHTML).not.toContain('a-secret-for-jennings');
    expect([...screen.root.querySelectorAll<HTMLInputElement>('input')].some((input) => input.value === 'a-secret-for-jennings')).toBe(false);
    // The admin's: GENERATE fills both and shows it once; SET asks here, in the row; YES answers the engine's restart question from the row.
    row('chris · admin').click();
    await settle();
    expect(screen.root.querySelector('.vm-account-password')?.textContent).toContain('a new password for chris restarts CUBE; you are asked here first');
    button_named(screen.root, 'GENERATE')?.click();
    const made: string = (screen.root.querySelector<HTMLInputElement>('#vm-account-password') as HTMLInputElement).value;
    expect(made).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect((screen.root.querySelector<HTMLInputElement>('#vm-account-retype') as HTMLInputElement).value).toBe(made);
    expect(screen.root.querySelector('.vm-password-generated')?.textContent).toBe(`generated: ${made} · shown only once: save it now`);
    set()?.click();
    await settle();
    expect(sent).toHaveLength(1);
    expect(screen.root.querySelector('.vm-password-ask')?.textContent).toContain('CUBE restarts to apply it');
    button_named(screen.root, 'YES · SET AND RESTART CUBE')?.click();
    await settle(20);
    expect(sent.at(-1)).toBe('chris passwd chris --on store');
    expect(fed.slice(2)).toEqual(['y', made, made]);
    expect(screen.root.outerHTML).not.toContain(made);
    expect([...screen.root.querySelectorAll('.tdc-log-line')].map((line) => line.textContent).join('\n')).not.toContain(made);
    expect(screen.root.querySelector('.vm-password-receipt')?.textContent).toMatch(/^password set · \d\d:\d\d UTC · CUBE restarted with it$/);
    // Passwords are never in the change block.
    expect(changeLines(screen.root).some((line) => /password/.test(line))).toBe(false);
    screen.dispose();
    screen.root.remove();
  });

  it('a plan that comes back after the operator has moved to SPEC leaves the field under the hand as it is', async () => {
    let open: () => void = (): void => undefined;
    planGate = new Promise((resolve: () => void): void => { open = resolve; });
    try {
      const { screen, asked } = screen_make();
      await screen.vm_open('lone');
      await settle(12);
      const seat = (label: string): HTMLButtonElement | undefined => [...screen.root.querySelectorAll<HTMLButtonElement>('.takeover-gutter button[data-view]')].find((button: HTMLButtonElement): boolean => (button.textContent ?? '').includes(label));
      seat('CHRIS')?.click();
      await settle(12);
      expect(asked.some((line: string): boolean => line.endsWith(' --plan'))).toBe(true);
      const unread: string = screen.root.querySelector('.vm-chris-change')?.textContent ?? '';
      expect(unread).toContain('not read yet');
      // On to SPEC while the plan is still out, and into the OS field.
      seat('SPEC')?.click();
      await settle(12);
      const os: HTMLInputElement = screen.root.querySelector('input[id^="ss-os-"]') as HTMLInputElement;
      expect(os.disabled).toBe(false);
      os.focus();
      os.value = 'ubuntu-24.04 ';
      os.setSelectionRange(3, 9);
      os.dispatchEvent(new Event('input'));
      os.setSelectionRange(3, 9);
      // The plan comes back now.
      open();
      await settle(12);
      expect(screen.root.querySelector('input[id^="ss-os-"]')).toBe(os);
      expect(document.activeElement).toBe(os);
      expect(os.value).toBe('ubuntu-24.04 ');
      expect([os.selectionStart, os.selectionEnd]).toEqual([3, 9]);
      screen.dispose();
      screen.root.remove();
    } finally {
      planGate = null;
    }
  });

  it('a machine opened again, or its script written before a command, gives its fields as the script reads, not as they were left', async () => {
    const { screen, sent } = screen_make();
    const seat = (label: string): HTMLButtonElement | undefined => [...screen.root.querySelectorAll<HTMLButtonElement>('.takeover-gutter button[data-view]')].find((button: HTMLButtonElement): boolean => (button.textContent ?? '').includes(label));
    const os = (): HTMLInputElement => screen.root.querySelector('input[id^="ss-os-"]') as HTMLInputElement;
    await screen.vm_open('lone');
    await settle(12);
    seat('SPEC')?.click();
    await settle(12);
    const stood: string = os().value;
    // What stands, with a space after it: trimmed, it is what the line says, so only its being typed tells it apart.
    os().value = `${stood} `;
    os().dispatchEvent(new Event('input'));
    await screen.vm_open('lone');
    await settle(12);
    seat('SPEC')?.click();
    await settle(12);
    expect(os().value).toBe(stood);
    // Typed again, then a command that writes the script first.
    os().value = 'ubuntu-24.04 ';
    os().dispatchEvent(new Event('input'));
    const pill: HTMLButtonElement | undefined = [...screen.root.querySelectorAll<HTMLButtonElement>('button.ss-run, button.ss-build')].find((button: HTMLButtonElement): boolean => !button.disabled);
    expect(pill).toBeDefined();
    pill?.click();
    await settle(12);
    expect(sent.some((line: string): boolean => line.startsWith('touch --withContents='))).toBe(true);
    expect(os().value.endsWith(' ')).toBe(false);
    screen.dispose();
    screen.root.remove();
  });

  it('a screen left while a lever\'s price is being asked for asks for no further price, redraws nothing and arms no wait when it comes back', async () => {
    STORE_RUNS = { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 50, data: 50 };
    let priced: () => void = (): void => undefined;
    try {
      const { screen, asked } = screen_make();
      await screen.vm_open('store');
      await settle();
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-3"]')?.click();
      await settle();
      // Prices asked from here are held.
      costGate = new Promise<void>((resolve: () => void): void => { priced = resolve; });
      // Two levers move: each one's share of the change is priced, after the price as it runs.
      for (const [id, value] of [['#ss-slider-disk', '180'], ['#ss-slider-data', '120']] as const) {
        const lever: HTMLInputElement = screen.root.querySelector(id) as HTMLInputElement;
        lever.value = value;
        lever.dispatchEvent(new Event('input'));
      }
      const costsBefore: number = asked.filter((line: string): boolean => line.startsWith('vm cost')).length;
      // The lever's wait passes, and the first price (the line as it runs) is asked for and held.
      await new Promise((resolve) => { setTimeout(resolve, 220); });
      const costsHeld: number = asked.filter((line: string): boolean => line.startsWith('vm cost')).length;
      expect(costsHeld).toBeGreaterThan(costsBefore);
      const drawn: string = screen.root.innerHTML;
      screen.dispose();
      const inner = screen as unknown as { timers: ScreenTimers };
      // The held price comes back to a screen that has left.
      costGate = null;
      priced();
      await settle(12);
      await new Promise((resolve) => { setTimeout(resolve, 220); });
      expect(asked.filter((line: string): boolean => line.startsWith('vm cost')).length).toBe(costsHeld);
      expect(screen.root.innerHTML).toBe(drawn);
      expect(inner.timers.timer_runs('lever')).toBe(false);
      screen.root.remove();
    } finally {
      costGate = null;
      priced();
    }
  });

  it('a screen left while the price of a new machine is being asked for draws nothing when it comes back, and asks no price after', async () => {
    let priced: () => void = (): void => undefined;
    try {
      const { screen, asked } = screen_make();
      await screen.vm_open('lone');
      await settle(12);
      const held = screen as unknown as { pricing: { stepCost_ask: (line: string) => void }; timers: ScreenTimers };
      // The price is the screen's pricing's to ask (features/script/pricing.ts); the clocks are the screen's.
      const inner = { stepCost_ask: (line: string): void => { held.pricing.stepCost_ask(line); }, timers: held.timers };
      const costs = (): number => asked.filter((line: string): boolean => line.startsWith('vm cost')).length;
      costGate = new Promise<void>((resolve: () => void): void => { priced = resolve; });
      const before: number = costs();
      inner.stepCost_ask('vm new unnamed --disk 120');
      await new Promise((resolve) => { setTimeout(resolve, 160); });
      expect(costs()).toBe(before + 1);
      // Every node of the screen as it stands: a redraw would replace them, even with the same markup.
      const nodes: Element[] = [...screen.root.querySelectorAll('*')];
      screen.dispose();
      costGate = null;
      priced();
      await settle(12);
      expect([...screen.root.querySelectorAll('*')]).toEqual(nodes);
      expect([...screen.root.querySelectorAll('*')].every((node: Element, at: number): boolean => node === nodes[at])).toBe(true);
      // A command that ends after the close asks for no new price, and arms no wait for one.
      inner.stepCost_ask('vm new unnamed --disk 180');
      expect(inner.timers.timer_runs('cost')).toBe(false);
      await new Promise((resolve) => { setTimeout(resolve, 160); });
      expect(costs()).toBe(before + 1);
      screen.root.remove();
    } finally {
      costGate = null;
      priced();
    }
  });

  it('made, the screen has drawn nothing and runs no clock; shown, it is drawn with its machines; shown again, nothing changes', async () => {
    jest.useFakeTimers();
    let made: VmScreen;
    try {
      const before: number = jest.getTimerCount();
      const hooks: ScriptHooks = {
        run: async (): Promise<boolean> => true,
        ask: async (): Promise<QuietAnswer> => ({ envelopes: [] }),
        stop: (): void => undefined, leave: (): void => undefined, manage_is: (): boolean | null => true, elevate_ask: null,
        voice: { pill: (): void => undefined, cue: (): void => undefined },
      };
      made = new VmScreen(hooks);
      // Whole, and nothing of it drawn: no machines listing, no seat body, no clock.
      expect(made.root.querySelector('.vm-machines-listing')).toBeNull();
      expect(made.root.querySelector('.tdc-body')?.childElementCount).toBe(0);
      expect(jest.getTimerCount()).toBe(before);
      made.screen_show();
      expect(made.root.querySelector('.tdc-body')?.childElementCount).toBeGreaterThan(0);
      expect(jest.getTimerCount()).toBe(before + 1);
      const drawn: Element[] = [...made.root.querySelectorAll('.tdc-body *')];
      made.screen_show();
      expect([...made.root.querySelectorAll('.tdc-body *')].every((node: Element, at: number): boolean => node === drawn[at])).toBe(true);
      expect(jest.getTimerCount()).toBe(before + 1);
      made.dispose();
      expect(jest.getTimerCount()).toBe(before);
      // Left before it was ever shown, a screen shows nothing after.
      const never: VmScreen = new VmScreen(hooks);
      never.dispose();
      never.screen_show();
      expect(never.root.querySelector('.tdc-body')?.childElementCount).toBe(0);
      expect(jest.getTimerCount()).toBe(before);
    } finally {
      jest.useRealTimers();
    }
  });

  it('a screen left while a line is running, a lever is waiting and a standing is being watched has no clock left, and starts none after', async () => {
    const { screen } = screen_make();
    await screen.vm_open('lone');
    await settle(12);
    /** What starts the screen's clocks, reached as the screen reaches them; and the one holder they are all in. */
    // The run's clock is the build's to set (features/vm/build.ts); the screen's clocks are the screen's.
    const held = screen as unknown as {
      timers: ScreenTimers; answeredGoing: unknown;
      build: { runTick_set: (on: boolean) => void }; answeredGoing_poll: () => void;
    };
    const inner = {
      get timers(): ScreenTimers { return held.timers; },
      set answeredGoing(value: unknown) { held.answeredGoing = value; },
      runTick_set: (on: boolean): void => { held.build.runTick_set(on); },
      answeredGoing_poll: (): void => { held.answeredGoing_poll(); },
    };
    jest.useFakeTimers();
    try {
      const before: number = jest.getTimerCount();
      // A line that has been sent and has not come back: the run's clock ticks every second.
      inner.runTick_set(true);
      // A lever moved: its price is asked for after a wait.
      inner.timers.timeout_set('lever', 400, (): void => undefined);
      // A line answered yes: its standing is read again until it is seen running.
      inner.answeredGoing = 0;
      inner.answeredGoing_poll();
      expect(jest.getTimerCount()).toBe(before + 3);
      // One call leaves the screen: the VM screen's clocks and the script screen's are the same holder's.
      screen.dispose();
      expect(jest.getTimerCount()).toBe(before);
      expect(['header', 'run', 'lever', 'answered', 'cost', 'refresh'].filter((name: string): boolean => inner.timers.timer_runs(name))).toEqual([]);
      // The line comes back, or something asks again: nothing is started on a screen that has left.
      inner.runTick_set(true);
      inner.answeredGoing_poll();
      inner.timers.timeout_set('lever', 400, (): void => undefined);
      expect(jest.getTimerCount()).toBe(before);
    } finally {
      jest.useRealTimers();
    }
    screen.root.remove();
  });

  it('of two machines opened one after the other, the later is the screen\'s, though the first is read last', async () => {
    let slow: () => void = (): void => undefined;
    storeGate = new Promise((resolve: () => void): void => { slow = resolve; });
    try {
      const { screen } = screen_make();
      const first: Promise<void> = screen.vm_open('store');
      await settle(12);
      await screen.vm_open('lone');
      await settle(12);
      const path: string = screen.path_get();
      expect(path).toContain('lone');
      [...screen.root.querySelectorAll<HTMLButtonElement>('.takeover-gutter button[data-view]')].find((button: HTMLButtonElement): boolean => (button.textContent ?? '').includes('SPEC'))?.click();
      await settle(12);
      const os = (): HTMLInputElement => screen.root.querySelector('input[id^="ss-os-"]') as HTMLInputElement;
      // The later machine is the operator's to edit though the first is still out.
      expect(os().disabled).toBe(false);
      os().value = 'ubuntu-24.04';
      os().dispatchEvent(new Event('input'));
      slow();
      await first;
      await settle(12);
      // The first came back: the screen is still the later machine's, with its edit.
      expect(screen.path_get()).toBe(path);
      expect(os().value).toBe('ubuntu-24.04');
      expect(os().disabled).toBe(false);
      screen.dispose();
      screen.root.remove();
    } finally {
      storeGate = null;
    }
  });

  it('a machine whose roster is slow to come does not take the screen from one opened after it', async () => {
    const { screen } = screen_make();
    await screen.vm_open('');
    await settle(12);
    let slow: () => void = (): void => undefined;
    rosterGate = new Promise((resolve: () => void): void => { slow = resolve; });
    try {
      const first: Promise<void> = screen.vm_open('store');
      await settle(12);
      await screen.vm_open('lone');
      await settle(12);
      const path: string = screen.path_get();
      expect(path).toContain('lone');
      [...screen.root.querySelectorAll<HTMLButtonElement>('.takeover-gutter button[data-view]')].find((button: HTMLButtonElement): boolean => (button.textContent ?? '').includes('SPEC'))?.click();
      await settle(12);
      const os = (): HTMLInputElement => screen.root.querySelector('input[id^="ss-os-"]') as HTMLInputElement;
      os().value = 'ubuntu-24.04';
      os().dispatchEvent(new Event('input'));
      slow();
      await first;
      await settle(12);
      expect(screen.path_get()).toBe(path);
      expect(os().value).toBe('ubuntu-24.04');
      expect(os().disabled).toBe(false);
      screen.dispose();
      screen.root.remove();
    } finally {
      rosterGate = null;
    }
  });

  it('the door opened while vm status reads shows READING, never the script library, then the door', async () => {
    let answered: () => void = (): void => undefined;
    rosterGate = new Promise((resolve: () => void): void => { answered = resolve; });
    try {
      const { screen } = screen_make();
      const opening: Promise<void> = screen.vm_open('');
      await settle(12);
      expect(screen.view_get()).toBe('reading');
      expect(screen.root.querySelector('.vm-reading [role="status"]')?.textContent).toContain('READING THE TENANCY');
      expect(screen.root.textContent).not.toContain('IN THE LIBRARY');
      answered();
      await opening;
      await settle(12);
      expect(screen.view_get()).not.toBe('reading');
      expect(screen.root.querySelector('.vm-reading')).toBeNull();
      screen.dispose();
      screen.root.remove();
    } finally {
      rosterGate = null;
    }
  });

  it('while a machine is being read the controller shows READING with nothing to press, then opens that machine', async () => {
    const { screen } = screen_make();
    await screen.vm_open('lone');
    await settle(12);
    let found: () => void = (): void => undefined;
    lookupGate = new Promise((resolve: () => void): void => { found = resolve; });
    try {
      const second: Promise<void> = screen.vm_open('store');
      await settle(12);
      // While the store's script is still being looked for: the transient, no pane on the rail, no pill to press.
      expect(screen.view_get()).toBe('reading');
      expect(screen.root.querySelector('.vm-reading')?.textContent).toContain('READING THE TENANCY');
      expect(screen.root.querySelectorAll('.takeover-gutter button[data-view]').length).toBe(0);
      expect([...screen.root.querySelectorAll<HTMLButtonElement>('.takeover-seat-pill')].every((pill: HTMLButtonElement): boolean => pill.disabled)).toBe(true);
      found();
      await second;
      await settle(12);
      // The store is the machine open, with its own script and lines, and its fields are the operator's.
      expect(screen.path_get()).toBe('/scripts/chrisproject/store.mise');
      [...screen.root.querySelectorAll<HTMLButtonElement>('.takeover-gutter button[data-view]')].find((button: HTMLButtonElement): boolean => (button.textContent ?? '').includes('SPEC'))?.click();
      await settle(12);
      // The lines on the seat are the store's, none of them the machine's that was open before.
      const shown: string[] = [...screen.root.querySelectorAll('.ss-line-text')].map((line: Element): string => line.textContent ?? '');
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.every((text: string): boolean => text.includes('store') && !text.includes('lone'))).toBe(true);
      const fields: HTMLInputElement[] = [...screen.root.querySelectorAll<HTMLInputElement>('input')];
      expect(fields.length).toBeGreaterThan(0);
      expect(fields.some((input: HTMLInputElement): boolean => !input.disabled)).toBe(true);
      screen.dispose();
      screen.root.remove();
    } finally {
      lookupGate = null;
    }
  });

  it('a plan that comes back while CHRIS is showing is shown there at once', async () => {
    let open: () => void = (): void => undefined;
    planGate = new Promise((resolve: () => void): void => { open = resolve; });
    try {
      const { screen } = screen_make();
      await screen.vm_open('store');
      await settle(12);
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
      await settle(12);
      const unread: string = screen.root.querySelector('.vm-chris-change')?.textContent ?? '';
      expect(unread).toContain('not read yet');
      open();
      await settle(12);
      expect(screen.root.querySelector('.vm-chris-change')?.textContent ?? '').not.toBe(unread);
      screen.dispose();
      screen.root.remove();
    } finally {
      planGate = null;
    }
  });

  it('CHRIS settings are a listing: FIELD · SET TO · RUNS, a value edited in place, one the engine would refuse marked and never kept, a row that differs from what runs marked', async () => {
    const { screen } = screen_make();
    await screen.vm_open('store');
    await settle(12);
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
    await settle(12);
    const rows = (): string[][] => [...screen.root.querySelectorAll('.vm-setting-listing .listing-row')].map((row) => ['field', 'set', 'runs'].map((key) => row.querySelector(`.vm-cell-${key}`)?.textContent ?? ''));
    expect(rows()).toEqual([
      ['COMPUTE', 'NERC', 'NERC'],
      ['HOST', 'cube.chrisproject.org', 'cube.chrisproject.org'],
      ['PORTER', 'none · changes', 'porter.chrisproject.org'],
      ['BERTHS', 'off · changes', 'on'],
      ['BERTH CPU', '—', '2'],
      ['BERTH MEMORY', '—', '4 GiB'],
    ]);
    expect(screen.root.querySelectorAll('.vm-chris .tdc-name-row')).toHaveLength(0);
    const host = (): HTMLElement => [...screen.root.querySelectorAll<HTMLElement>('.vm-setting-listing .listing-row')][1] as HTMLElement;
    host().click();
    await settle();
    const input = screen.root.querySelector<HTMLInputElement>('#vm-setting-host') as HTMLInputElement;
    expect(input.value).toBe('cube.chrisproject.org');
    input.value = 'not a host';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    expect(input.classList.contains('vm-lever-wrong')).toBe(true);
    expect(screen.root.querySelector('.vm-setting-edit .vm-lever-hint')?.textContent).toBe('a host name, as cube.example.org');
    input.value = 'cube2.chrisproject.org';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    expect(rows()[1]).toEqual(['HOST', 'cube2.chrisproject.org · changes', 'cube.chrisproject.org']);
    expect(host().classList.contains('vm-setting-edited')).toBe(true);
    expect(screen.root.querySelector('.vm-chris .ss-line-text')?.textContent).toContain('--host cube2.chrisproject.org');
    // A setting that changes brings the change block; the quiet replay line goes.
    await settle(8);
    expect(screen.root.querySelector('.vm-chris-change')?.textContent).toContain('host cube.chrisproject.org → cube2.chrisproject.org');
    expect(screen.root.querySelector('.vm-replay-quiet')).toBeNull();
    screen.dispose();
    screen.root.remove();
  });
  it('the CHRIS band adds the count at the line\'s limits once they differ from what runs, and the settings refuse limits the machine cannot hold and BERTHS off beside limits', async () => {
    STORE_RUNS = { at: '2026-11-05T04:48:00.000Z', vcpu: 6, memory: 16, disk: 50, data: 50 };
    const { screen } = screen_make();
    await screen.vm_open('store');
    await settle(12);
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
    await settle(12);
    const aside = (): string => screen.root.querySelector('.vm-chris .tdc-section-aside')?.textContent ?? '';
    const row = (index: number): HTMLElement => [...screen.root.querySelectorAll<HTMLElement>('.vm-setting-listing .listing-row')][index] as HTMLElement;
    const edit = async (index: number, id: string, value: string): Promise<HTMLInputElement> => {
      row(index).click();
      await settle();
      const input = screen.root.querySelector<HTMLInputElement>(`#vm-setting-${id}`) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await settle();
      return input;
    };
    // The line puts no berths up, the machine runs them at 2 CPUs and 4 GiB: nothing to compare yet.
    expect(aside()).toBe('READ 06:00 UTC · HOLDS 3 BERTHS');
    await edit(2, 'porter', 'porter.chrisproject.org');
    // Berths on at the defaults (1 CPU, 2 GiB): the count at those limits is 6 by memory.
    expect(aside()).toBe('READ 06:00 UTC · HOLDS 3 BERTHS · 6 AFTER THE CHANGE');
    // Limits the machine cannot hold above the floor are refused, never kept.
    const refused = await edit(4, 'berth-cpus', '7');
    expect(refused.classList.contains('vm-lever-wrong')).toBe(true);
    expect(screen.root.querySelector('.vm-setting-edit .vm-lever-hint')?.textContent).toBe('--berth-cpus 7: this machine has 6 vCPU');
    refused.value = '2';
    refused.dispatchEvent(new Event('input'));
    refused.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    // BERTHS off beside a limit on the line is refused.
    const off = await edit(3, 'berths', 'off');
    expect(off.classList.contains('vm-lever-wrong')).toBe(true);
    expect(screen.root.querySelector('.vm-setting-edit .vm-lever-hint')?.textContent).toBe('clear BERTH CPU and BERTH MEMORY first');
    screen.dispose();
    screen.root.remove();
    STORE_RUNS = { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 50, data: 50 };
  });
  it('the CHRIS and SPEC bands say how many berths the machine holds: of the shape it stands in on CHRIS, of the shape the line declares on SPEC, and nothing when berths are off', async () => {
    STORE_RUNS = { at: '2026-11-05T04:48:00.000Z', vcpu: 6, memory: 16, disk: 50, data: 50 };
    const { screen } = screen_make();
    await screen.vm_open('store');
    await settle(12);
    // SPEC: the line declares 2 vCPU and 8 GiB, which holds one above the minimal profile's floor at 4 GiB a berth.
    expect(screen.root.querySelector('.vm-size .tdc-section-aside')?.textContent).toBe('RUNNING SIZE READ FROM THE TENANCY 04:48 UTC · HOLDS 1 BERTH');
    screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
    await settle(12);
    // CHRIS: the machine stands at 6 vCPU and 16 GiB: (16-4)/4 is 3; the CPUs do not count.
    expect(screen.root.querySelector('.vm-chris .tdc-section-aside')?.textContent).toBe('READ 06:00 UTC · HOLDS 3 BERTHS');
    screen.dispose();
    screen.root.remove();
    STORE_RUNS = { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 50, data: 50 };
  });
  describe('pins held through the split by owner', () => {
    const rate = (machineHour: number): { machineHour: number; dataHour: number; currency: string } => ({ machineHour, dataHour: 0, currency: 'USD' });
    const costRow = (name: string, machineHour: number): unknown => ({ name, declared: true, spec: SPEC, cost: rate(machineHour), changes: [], before: null, runs: { at: '2026-11-05T04:48:00.000Z', rate: rate(machineHour) } });
    const headCost = (root: HTMLElement): string => [...root.querySelectorAll('.tdc-header .tdc-head-section')].map((one) => one.textContent ?? '').find((one) => one.startsWith('COST')) ?? '';

    it('the header prices the machine shown alone; the listing prices every machine, its COST column repainted once prices are read', async () => {
      COST_ROWS = [costRow('store', 0.1), costRow('lone', 10)];
      try {
        const { screen } = screen_make();
        await screen.vm_open('store');
        await settle(12);
        const shown: string = headCost(screen.root);
        expect(shown).toContain('COST · LIST PRICE');
        COST_ROWS = [costRow('store', 0.1)];
        await screen.vm_open('store');
        await settle(12);
        // The machine shown is priced alone: another machine's rate never reaches its band.
        expect(headCost(screen.root)).toBe(shown);
        COST_ROWS = [costRow('store', 0.1), costRow('lone', 10)];
        await screen.vm_open('');
        await settle(4);
        screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="machines"]')?.click();
        await settle(12);
        expect(headCost(screen.root)).toContain('COST · EVERY MACHINE · LIST PRICE');
        expect(headCost(screen.root)).not.toBe(shown);
        // MACHINES' COST column wears the prices read after the listing was drawn.
        const costs: string[] = [...screen.root.querySelectorAll('.vm-machines-listing .listing-row .vm-cell-cost')].map((cell) => cell.textContent ?? '');
        expect(costs.filter((one: string): boolean => one.endsWith('/MO')).length).toBe(2);
        screen.dispose();
        screen.root.remove();
      } finally {
        COST_ROWS = null;
      }
    });

    it('BUILD on a machine keeps RUN and its plan; PROTECT and TEAR DOWN are TEARDOWN\'s alone', async () => {
      const { screen } = screen_make();
      await screen.vm_open('store');
      await settle(12);
      for (const key of ['line-3']) {
        screen.root.querySelector<HTMLButtonElement>(`.takeover-gutter button[data-view="${key}"]`)?.click();
        await settle(4);
        const words: string[] = [...screen.root.querySelectorAll('.tdc-body button')].map((button) => (button.textContent ?? '').trim());
        expect(words.some((word: string): boolean => /PROTECT|TEARDOWN/.test(word))).toBe(false);
      }
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="teardown"]')?.click();
      await settle(4);
      const teardown: string[] = [...screen.root.querySelectorAll('.tdc-body button')].map((button) => (button.textContent ?? '').trim());
      expect(teardown.some((word: string): boolean => /PROTECT|TEARDOWN/.test(word))).toBe(true);
      screen.dispose();
      screen.root.remove();
    });

    it('a build run moves on its own question and its answer; a question of another line moves nothing of it', async () => {
      let release: () => void = (): void => undefined;
      runGate = { word: 'vm build store', gate: new Promise<void>((resolve) => { release = resolve; }) };
      try {
        const { screen } = screen_make();
        await screen.vm_open('store');
        await settle(12);
        screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-3"]')?.click();
        await settle(4);
        const disk: HTMLInputElement = screen.root.querySelector('#ss-slider-disk') as HTMLInputElement;
        disk.value = '180';
        disk.dispatchEvent(new Event('input'));
        screen.root.querySelector<HTMLButtonElement>('.vm-build')?.click();
        await settle(12);
        const word = (name: string): string => [...screen.root.querySelectorAll('.vm-run .vm-run-step')].find((step) => step.querySelector('.tdc-strip-name')?.textContent === name)?.querySelector('.tdc-strip-word')?.textContent ?? '';
        const askName: string = [...screen.root.querySelectorAll('.vm-run .vm-run-step .tdc-strip-name')].map((one) => one.textContent ?? '').find((one) => /ASK/.test(one)) ?? '';
        expect(askName).toBe('ASKS');
        const before: string = word(askName);
        // Another line's question moves nothing of the run.
        const other: Promise<string | null> = screen.ask_take('another?', 'confirm', { mine: true, line: 'vm build lone', purpose: 'stratus.vm.build', subject: { vm: 'lone' }, raise: null });
        await settle(2);
        expect(word(askName)).toBe(before);
        button_named(screen.root, 'STOP')?.click();
        await other;
        // The run's own question: ASKING, then its answer moves it on.
        const asked: Promise<string | null> = screen.ask_take('go on?', 'confirm', { mine: true, line: 'vm build store', purpose: 'stratus.vm.build', subject: { vm: 'store' }, raise: null });
        await settle(2);
        expect(word(askName)).toBe('ASKING');
        const yes: HTMLButtonElement | undefined = [...screen.root.querySelectorAll<HTMLButtonElement>('.tdc-strip button')].find((button) => (button.textContent ?? '').trim() === 'CONTINUE');
        expect(yes).toBeDefined();
        yes?.click();
        await asked;
        await settle(2);
        expect(word(askName)).toBe('ANSWERED YES');
        release();
        await settle(30);
        expect(screen.root.querySelector('.vm-run-outcome')?.textContent).toBe('BUILT · BOOT DISK 50 → 180 GB');
        screen.dispose();
        screen.root.remove();
      } finally {
        runGate = null;
      }
    });
    it('a deploy run moves on its own question and its answer: ASKS then DEPLOY under way', async () => {
      let release: () => void = (): void => undefined;
      runGate = { word: 'chris deploy store', gate: new Promise<void>((resolve) => { release = resolve; }) };
      try {
        const { screen } = screen_make();
        await screen.vm_open('store');
        await settle(12);
        screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-5"]')?.click();
        await settle(12);
        button_named(screen.root, 'REPLAY')?.click();
        await settle(4);
        const word = (name: string): string => [...screen.root.querySelectorAll('.vm-run .vm-run-step')].find((step) => step.querySelector('.tdc-strip-name')?.textContent === name)?.querySelector('.tdc-strip-word')?.textContent ?? '';
        expect([word('ASKS'), word('DEPLOY')]).toEqual(['WAITING', 'WAITING']);
        const asked: Promise<string | null> = screen.ask_take('deploy?', 'confirm', { mine: true, line: 'chris deploy store --profile minimal --compute NERC --host cube.chrisproject.org', purpose: 'stratus.chris.deploy', subject: { vm: 'store' }, raise: null });
        await settle(2);
        expect([word('ASKS'), word('DEPLOY')]).toEqual(['ASKING', 'WAITING']);
        button_named(screen.root, 'CONTINUE')?.click();
        await asked;
        await settle(2);
        expect([word('ASKS'), word('DEPLOY')]).toEqual(['ANSWERED YES', 'UNDER WAY']);
        release();
        await settle(30);
        expect(screen.root.querySelector('.vm-run-outcome')?.textContent).toBe('REPLAYED · STORE\'S CHRIS');
        screen.dispose();
        screen.root.remove();
      } finally {
        runGate = null;
      }
    });
    it('a cost answer is read through the screen\'s own model_take: a teardown\'s bill and a lever\'s share of the change', async () => {
      const kinds: string[] = [];
      /** A controller whose model reading is overridden, as a screen built on it may. */
      class Spying extends VmScreen {
        protected override model_take<T>(answer: QuietAnswer, kind: string, parse: (data: unknown) => { success: boolean; data?: T }): T | null {
          kinds.push(kind);
          return super.model_take(answer, kind, parse);
        }
      }
      const { screen } = screen_make([], (hooks: ScriptHooks): VmScreen => new Spying(hooks));
      await screen.vm_open('store');
      await settle(12);
      kinds.length = 0;
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="teardown"]')?.click();
      await settle(12);
      expect(kinds).toContain('stratus.vm.cost');
      screen.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="line-3"]')?.click();
      await settle(12);
      kinds.length = 0;
      const disk: HTMLInputElement = screen.root.querySelector('#ss-slider-disk') as HTMLInputElement;
      disk.value = '180';
      disk.dispatchEvent(new Event('input'));
      await new Promise((resolve) => { setTimeout(resolve, 400); });
      await settle(12);
      expect(kinds.filter((kind: string): boolean => kind === 'stratus.vm.cost').length).toBeGreaterThan(0);
      screen.dispose();
      screen.root.remove();
    });
  });
});

describe('hosts, Trusted Domains on metal found and read-only', () => {
  const hostRows = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.vm-machines-listing .vm-row-kind-metal')];
  const cell = (row: HTMLElement | undefined, key: string): string => row?.querySelector(`.vm-cell-${key}`)?.textContent ?? '';

  afterEach(() => { HOSTS_ANSWER = null; });

  it('lists each declared host as METAL with its engine, the CUBE found on it, marked FOUND · READ ONLY, and an unreachable host with why', async () => {
    HOSTS_ANSWER = { hosts: [LAB_HOST, FAR_HOST] };
    const { screen } = screen_make();
    await screen.vm_open('');
    await settle();
    const [lab, far] = hostRows(screen.root);
    expect(cell(lab, 'name')).toBe('lab');
    expect(cell(lab, 'kind')).toBe('METAL · PODMAN');
    expect(cell(lab, 'state')).toBe('FOUND · READ ONLY');
    expect(cell(lab, 'address')).toBe('10.0.0.5');
    expect(cell(lab, 'chris')).toBe('UP · 6.11.0 · http://10.0.0.5:8000/api/v1/');
    // A host bills nothing: no money column of its own.
    expect(cell(lab, 'cost')).toBe('—');
    expect(cell(far, 'kind')).toBe('METAL');
    expect(cell(far, 'state')).toBe('UNREACHABLE');
    expect(cell(far, 'chris')).toContain('timed out');
    // Counted with the machines: three machines and two hosts.
    expect(screen.root.querySelector('.tdc-condition-name')?.textContent).toBe('5');
    screen.dispose();
    screen.root.remove();
  });

  it('a host row offers no lever, teardown or deploy, and a press on it opens nothing', async () => {
    HOSTS_ANSWER = { hosts: [LAB_HOST] };
    const opened: Array<[string, boolean]> = [];
    const { screen, sent, asked } = screen_make([], (hooks: ScriptHooks): VmScreen => new VmScreen(hooks, (name: string, onNew: boolean): void => { opened.push([name, onNew]); }));
    await screen.vm_open('');
    await settle();
    const row: HTMLElement | undefined = hostRows(screen.root)[0];
    expect(row?.querySelectorAll('button, input')).toHaveLength(0);
    expect(row?.title).toContain('Read only');
    const askedBefore: number = asked.length;
    row?.click();
    await settle();
    expect(screen.view_get()).toBe('machines');
    expect(screen.vm_get()).toBe('');
    expect(opened).toEqual([]);
    expect(sent).toEqual([]);
    expect(asked.slice(askedBefore)).toEqual([]);
    // No pill of its own in the gutter, so no seat (SPEC, CHRIS, TEARDOWN) to reach.
    expect([...screen.root.querySelectorAll('.takeover-seat-pill')].map((pill) => pill.textContent)).not.toContain('LAB');
    expect(screen.root.textContent).not.toMatch(/TEARDOWN|DEPLOY/);
    screen.dispose();
    screen.root.remove();
  });

  it('each Trusted Domain leads with its kind\'s glyph as the listing\'s control: a capsule on a machine and a cluster, bare on a host; the name stays plain', async () => {
    HOSTS_ANSWER = { hosts: [LAB_HOST] };
    CLUSTERS_ANSWER = { clusters: [{ name: 'td', path: '/net/oci/t/clusters/td', cluster: 'td.oci.example.org', lastDone: '15-smoke', steps: [], resources: null, condition: 'UP' }] };
    try {
      const { screen } = screen_make();
      await screen.vm_open('');
      await settle();
      const control = (kind: string): string[] => [...screen.root.querySelectorAll<HTMLElement>(`.vm-machines-listing .vm-row-kind-${kind}`)]
        .map((row: HTMLElement): string => `${row.querySelector('.listing-control')?.className ?? '-'}|${row.querySelector('.listing-control')?.textContent ?? ''}`);
      expect(new Set(control('vm'))).toEqual(new Set([`listing-control listing-control-glyph listing-capsule|${DOMAIN_GLYPHS.VM}`]));
      expect(control('openshift')).toEqual([`listing-control listing-control-glyph listing-capsule|${DOMAIN_GLYPHS.OPENSHIFT}`]);
      expect(control('metal')).toEqual([`listing-control listing-control-glyph|${DOMAIN_GLYPHS.METAL}`]);
      // The control leads the row, after the folded index; the name is a plain cell.
      const lab: HTMLElement | undefined = hostRows(screen.root)[0];
      expect([...(lab?.children ?? [])].slice(1, 3).map((cell: Element): string => cell.className)).toEqual(['listing-control listing-control-glyph', 'vm-cell-name']);
      expect(lab?.classList.contains('listing-activatable')).toBe(false);
      // NAME is pressable: a pill on a machine and a cluster, plain on a host.
      const name = (kind: string): string[] => [...screen.root.querySelectorAll<HTMLElement>(`.vm-machines-listing .vm-row-kind-${kind} .vm-cell-name`)]
        .map((cell: HTMLElement): string => (cell.querySelector('.listing-press') === null ? `plain ${cell.textContent ?? ''}` : `pill ${cell.querySelector('.listing-press')?.className ?? ''}`));
      expect(new Set(name('vm'))).toEqual(new Set(['pill listing-press listing-control-word listing-capsule']));
      expect(name('openshift')).toEqual(['pill listing-press listing-control-word listing-capsule']);
      expect(name('metal')).toEqual(['plain lab']);
      screen.dispose();
      screen.root.remove();
    } finally {
      CLUSTERS_ANSWER = null;
    }
  });

  it('a tenancy whose only Trusted Domains are hosts holds READING until host status answers, never showing TYPE', async () => {
    let answered: () => void = (): void => undefined;
    const hostsGate: Promise<void> = new Promise((resolve: () => void): void => { answered = resolve; });
    const made = screen_make([], (hooks: ScriptHooks): VmScreen => {
      const asked: ScriptHooks['ask'] = hooks.ask;
      hooks.ask = async (line: string): Promise<QuietAnswer> => {
        if (line === 'vm status') return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.vm.status', data: { vms: [] } } }] };
        if (line === 'cluster status') return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.clusters', data: { clusters: [] } } }] };
        if (line === 'host status') {
          await hostsGate;
          return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.hosts', data: { hosts: [LAB_HOST] } } }] };
        }
        return asked(line);
      };
      return new VmScreen(hooks, (): void => undefined);
    });
    const screen: VmScreen = made.screen;
    const views: string[] = [];
    const opening: Promise<void> = screen.vm_open('');
    for (let tick: number = 0; tick < 12; tick++) { await settle(1); views.push(screen.view_get()); }
    expect(screen.view_get()).toBe('reading');
    answered();
    await opening;
    await settle(12);
    views.push(screen.view_get());
    expect(views).not.toContain('type');
    expect(screen.view_get()).toBe('machines');
    expect(cell(hostRows(screen.root)[0], 'kind')).toBe('METAL · PODMAN');
    screen.dispose();
    screen.root.remove();
  });
});

describe('TYPE, a new Trusted Domain\'s first decision', () => {
  /** A screen over an empty tenancy: no machine, no cluster. */
  const emptyScreen_make = (opened: Array<[string, boolean]> = []): { screen: VmScreen; sent: string[] } => {
    const made = screen_make([], (hooks: ScriptHooks): VmScreen => {
      const answered: ScriptHooks['ask'] = hooks.ask;
      hooks.ask = async (line: string): Promise<QuietAnswer> => (line === 'vm status' ? { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.vm.status', data: { vms: [] } } }] } : answered(line));
      return new VmScreen(hooks, (name: string, onNew: boolean): void => { opened.push([name, onNew]); });
    });
    return { screen: made.screen, sent: made.sent };
  };
  const typeRows = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('.vm-types-listing .vm-row')];
  const typeRow = (root: HTMLElement, label: string): HTMLElement | undefined => typeRows(root).find((row: HTMLElement): boolean => row.querySelector('.vm-cell-name')?.textContent === label);

  it('an empty tenancy opens on TYPE, named for what it asks', async () => {
    const { screen } = emptyScreen_make();
    await screen.vm_open('');
    await settle();
    expect(screen.view_get()).toBe('type');
    expect([...screen.root.querySelectorAll('.takeover-gutter button')].map((seat) => seat.textContent?.trim())).toEqual(['TYPE', 'LEAVE']);
    expect(screen.root.querySelector('.tdc-condition-label')?.textContent).toBe('A NEW TRUSTED DOMAIN');
    expect(screen.root.textContent).toContain('WHAT KIND OF TRUSTED DOMAIN');
    screen.dispose();
    screen.root.remove();
  });

  it('with no machine, the door holds READING until cluster status answers: a tenancy of clusters alone never shows TYPE', async () => {
    let answered: () => void = (): void => undefined;
    const clustersGate: Promise<void> = new Promise((resolve: () => void): void => { answered = resolve; });
    const made = screen_make([], (hooks: ScriptHooks): VmScreen => {
      const asked: ScriptHooks['ask'] = hooks.ask;
      hooks.ask = async (line: string): Promise<QuietAnswer> => {
        if (line === 'vm status') return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.vm.status', data: { vms: [] } } }] };
        if (line === 'cluster status') {
          await clustersGate;
          return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.clusters', data: { clusters: [{ name: 'td', path: '/net/oci/t/clusters/td', cluster: 'td.oci.example.org', lastDone: '15-smoke', steps: [], resources: null, condition: 'UP' }] } } }] };
        }
        return asked(line);
      };
      return new VmScreen(hooks, (): void => undefined);
    });
    const screen: VmScreen = made.screen;
    const views: string[] = [];
    const opening: Promise<void> = screen.vm_open('');
    for (let tick: number = 0; tick < 12; tick++) { await settle(1); views.push(screen.view_get()); }
    expect(screen.view_get()).toBe('reading');
    answered();
    await opening;
    await settle(12);
    views.push(screen.view_get());
    expect(views).not.toContain('type');
    expect(screen.view_get()).toBe('machines');
    screen.dispose();
    screen.root.remove();
  });

  it('lists exactly the declared types, each with what it is and what runs ChRIS on it', async () => {
    const { screen } = emptyScreen_make();
    await screen.vm_open('');
    await settle();
    const rows: HTMLElement[] = typeRows(screen.root);
    expect(rows.map((row: HTMLElement): string => row.querySelector('.vm-cell-name')?.textContent ?? '')).toEqual(DOMAIN_TYPES.map((type) => type.label));
    expect(rows.map((row: HTMLElement): string => row.querySelector('.vm-cell-runs')?.textContent ?? '')).toEqual(['Compose', 'Kubernetes', 'Docker / Podman']);
    expect(rows.map((row: HTMLElement): string => row.querySelector('.vm-cell-what')?.textContent ?? '')).toEqual(DOMAIN_TYPES.map((type) => type.what));
    // Each type's TYPE is the listing's pill, the TRUSTED DOMAINS name's capsule; the command-line note is gone.
    expect(rows.map((row: HTMLElement): string => row.querySelector('.vm-cell-name .listing-press.listing-capsule')?.textContent ?? '')).toEqual(['VM', 'OPENSHIFT', 'HOST']);
    expect(screen.root.querySelector('.vm-types')?.textContent).not.toContain('declared on the command line');
    screen.dispose();
    screen.root.remove();
  });

  it('HOST declares this machine at a press, reads the hosts again, and shows TRUSTED DOMAINS with it', async () => {
    const { screen, sent } = emptyScreen_make();
    try {
      await screen.vm_open('');
      await settle();
      HOSTS_ANSWER = { hosts: [{ ...LAB_HOST, name: 'local', reach: 'local', address: 'localhost', user: null }] };
      typeRow(screen.root, 'HOST')?.querySelector<HTMLButtonElement>('.listing-press')?.click();
      await settle(16);
      expect(sent).toEqual(['host new local --local']);
      expect(screen.view_get()).toBe('machines');
      expect([...screen.root.querySelectorAll('.vm-machines-listing .vm-row-kind-metal .vm-cell-name')].map((cell) => cell.textContent)).toEqual(['local']);
    } finally {
      HOSTS_ANSWER = null;
      screen.dispose();
      screen.root.remove();
    }
  });

  it('HOST on a machine declared already stands greyed, says as what, wears no pill, and a press sends nothing', async () => {
    HOSTS_ANSWER = { hosts: [{ ...LAB_HOST, name: 'laptop', reach: 'local', address: 'localhost', user: null }] };
    const { screen, sent } = emptyScreen_make();
    try {
      await screen.vm_open('');
      await settle();
      button_named(screen.root, 'TYPE')?.click();
      await settle();
      const host: HTMLElement | undefined = typeRow(screen.root, 'HOST');
      expect(host?.classList.contains('vm-row-unoffered')).toBe(true);
      expect(host?.classList.contains('listing-activatable')).toBe(false);
      expect(host?.querySelector('.vm-cell-what')?.textContent).toBe('declared as laptop');
      expect(host?.querySelector('.listing-press')).toBeNull();
      host?.click();
      await settle();
      expect(sent).toEqual([]);
      expect(screen.view_get()).toBe('type');
    } finally {
      HOSTS_ANSWER = null;
      screen.dispose();
      screen.root.remove();
    }
  });

  it('HOST names this machine local, or local-2 when a host reached over ssh holds the name', () => {
    expect(hostLocalName_pick([])).toBe('local');
    expect(hostLocalName_pick([{ ...LAB_HOST, name: 'local' }, { ...LAB_HOST, name: 'local-2' }] as unknown as Parameters<typeof hostLocalName_pick>[0])).toBe('local-3');
  });

  it('VM opens the new machine\'s NEW · SPEC', async () => {
    const { screen, sent } = emptyScreen_make();
    await screen.vm_open('');
    await settle();
    typeRow(screen.root, 'VM')?.click();
    await settle();
    expect(screen.view_get()).toBe('new');
    expect(screen.root.querySelector('#vm-new-name')).not.toBeNull();
    expect([...screen.root.querySelectorAll('.takeover-gutter button')].map((seat) => seat.textContent?.trim())).toEqual(['TYPE', 'NEW · SPEC', 'LEAVE']);
    expect(sent).not.toContain('<leave>');
    screen.dispose();
    screen.root.remove();
  });

  it('OPENSHIFT leaves this controller and opens the cluster controller on its NEW', async () => {
    const opened: Array<[string, boolean]> = [];
    const { screen, sent } = emptyScreen_make(opened);
    await screen.vm_open('');
    await settle();
    typeRow(screen.root, 'OPENSHIFT')?.click();
    await settle();
    expect(sent).toEqual(['<leave>']);
    expect(opened).toEqual([['', true]]);
    screen.dispose();
    screen.root.remove();
  });
});
