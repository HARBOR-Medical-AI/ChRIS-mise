/**
 * @jest-environment jsdom
 */
/**
 * @file The VM controller's model, run and seat owners pinned across every
 * branch: `vmServices_read`, `vmServices_change`, `serviceDraft_why`,
 * `profileRows_derive`, `accountChanges_derive`, `settingRows_derive`,
 * `settingValue_why`, `buildRun_end`, `buildQuestion_plain`, `VmAccounts`,
 * `VmBuild` (including `preparing_word` lazy evaluation), `ChrisDeploy`,
 * `VmMachines`, `VmNew`, `VmPasswords`, `VmServices`, `VmTeardown` and
 * `VmScreen`, with normalized `outerHTML`, skipped effects and call counts.
 *
 * @module
 */
import { describe, it, expect, jest } from '@jest/globals';
import type { ChrisPlanModel, ChrisStatusRow, VmCostRow, VmLimitsModel, VmStatusRow } from '@fnndsc/menu';

import type { QuietAnswer, ScriptHooks } from '../../src/features/script/hooks.js';
import { lines_build, type ScriptStep } from '../../src/features/script/model.js';
import {
  accountChanges_derive,
  ALL_USERS_GROUP,
  profileRows_derive,
  serviceDraft_why,
  settingRows_derive,
  settingValue_why,
  vmServices_change,
  vmServices_read,
} from '../../src/features/vm/model.js';
import { buildQuestion_plain, buildRun_ask, buildRun_end, buildRun_start, buildRun_step } from '../../src/features/vm/run.js';
import { VmScreen } from '../../src/features/vm/screen.js';

const LIMITS: VmLimitsModel = {
  shape: 'VM.Standard.E5.Flex',
  family: 'E5',
  vcpu: { min: 2, max: 252, step: 2 },
  memory: { min: 1, max: 2098, perVcpu: { min: 0.5, max: 32 } },
  disk: { min: 50, max: 32768 },
  data: { min: 50, max: 32768 },
};

const SPEC = { net: 'chrisproject-services', open: [80, 443], vcpu: 2, memory: 8, disk: 50, data: 50, dataBackup: 'daily', os: 'ubuntu-26.04' };

/** Normalizes timestamps, durations and generated draft keys on a clone's outerHTML. */
function html_normalize(root: Element): string {
  const clone: Element = root.cloneNode(true) as Element;
  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE && node.textContent !== null) {
      node.textContent = node.textContent
        .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+Z?)?)?\b/g, '<TS>')
        .replace(/\b\d{2}:\d{2}\b/g, '<HH:MM>')
        .replace(/\b\d+ m \d{2} s\b/g, '<DUR>')
        .replace(/\b\d+ s\b/g, '<DUR>');
    }
    for (const child of [...node.childNodes]) walk(child);
  };
  walk(clone);
  return clone.outerHTML;
}

describe('VM model and run branch pins', () => {
  it('covers vmServices_read, vmServices_change and serviceDraft_why across all options and fallbacks', () => {
    expect(vmServices_read('vm new s --open none', null)).toEqual({ open: [], ssh: null });
    expect(vmServices_read('vm new s --ssh off', null)).toEqual({
      open: [],
      ssh: { port: null, user: 'ops', key: null, keyFile: null, on: false },
    });
    expect(vmServices_read('vm new s', { port: 2222, user: 'ana', key: 'ssh-ed25519 AAA', on: true })).toEqual({
      open: [],
      ssh: { port: 2222, user: 'ana', key: 'ssh-ed25519 AAA', keyFile: null, on: true },
    });
    expect(vmServices_read('vm new s', { port: 2222, user: 'ana', key: 'ssh-ed25519 AAA', on: undefined as unknown as boolean }).ssh?.on).toBe(false);
    expect(vmServices_read('vm new s --ssh 2222 --ssh-key-file ~/.ssh/id.pub', { port: 2222, user: 'ana', key: 'ssh-ed25519 AAA', on: true }).ssh?.key).toBeNull();

    // vmServices_change
    expect(vmServices_change(
      { open: [80], ssh: { port: 2222, user: 'ops', key: 'k', keyFile: null, on: true } },
      [80, 2222],
      null,
    )).toEqual(['public SSH on 2222 for ops']);
    expect(vmServices_change(
      { open: [], ssh: { port: null, user: 'ops', key: null, keyFile: null, on: true } },
      null,
      null,
    )).toEqual(['public SSH on ? for ops']);
    expect(vmServices_change(
      { open: [], ssh: { port: 2223, user: 'ana', key: 'k2', keyFile: null, on: true } },
      [2222],
      { ssh: { port: 2222, user: 'ops', key: 'k1', on: true } },
    )).toEqual(['public SSH 2222 → 2223', "public SSH's user ops → ana", "ana's key replaced"]);
    expect(vmServices_change(
      { open: [], ssh: { port: null, user: 'ops', key: null, keyFile: null, on: true } },
      [2222],
      { ssh: { port: 2222, user: 'ops', key: 'k1', on: true } },
    )).toEqual(['public SSH 2222 → ?']);

    // serviceDraft_why
    expect(serviceDraft_why({ kind: 'WEB', port: '80', user: 'ops', key: '' }, [], null)).toBeNull();
    expect(serviceDraft_why({ kind: 'WEB', port: '443', user: 'ops', key: '' }, [], null)).toBeNull();
    expect(serviceDraft_why({ kind: 'WEB', port: '8080', user: 'ops', key: '' }, [], null)).toBe('WEB IS 80 OR 443');
    expect(serviceDraft_why({ kind: 'SSH', port: '2222', user: '', key: 'not-a-key' }, [], null)).toBe('NOT A PUBLIC KEY (ssh-ed25519 …) OR A .pub PATH');
    expect(serviceDraft_why({ kind: 'SSH', port: '2222', user: '', key: 'PRIVATE KEY' }, [], null)).toBe('THAT IS A PRIVATE KEY');
    expect(serviceDraft_why({ kind: 'SSH', port: '2222', user: 'root', key: '' }, [], null)).toBe('A LINUX USER, NOT ROOT OR UBUNTU');
    expect(serviceDraft_why({ kind: 'SSH', port: '2222', user: 'ops', key: '~/.ssh/id_ed25519.pub' }, [], null)).toBeNull();
  });

  it('covers profileRows_derive, accountChanges_derive, settingRows_derive and settingValue_why', () => {
    const offers = [
      { name: 'minimal', summary: 'min', built: true, floor: { vcpu: 2, memory: 4, data: 50 } },
      { name: 'heavy', summary: 'hvy', built: true, floor: { vcpu: 8, memory: 32, data: 200 } },
      { name: 'future', summary: 'fut', built: false, floor: null },
    ];
    const rows = profileRows_derive(offers, { at: '2026-11-05T00:00:00Z', vcpu: 4, memory: 8, disk: 50, data: 50 }, 'future');
    expect(rows[0]?.state).toBe('available');
    expect(rows[1]?.state).toBe('too small: 4 of 8 vCPU, 8 of 32 GiB, data 50 of 200 GB');
    expect(rows[2]?.state).toBe('not built yet');

    // accountChanges_derive
    const held = [
      { username: 'chris', email: 'dev@babymri.org', id: 1, groups: [ALL_USERS_GROUP, 'pacs_users'] },
      { username: 'noemail', email: '', id: 2, groups: [ALL_USERS_GROUP] },
    ];
    const drafts = [
      { key: 'd1', name: 'chris', email: 'c@x.org', groups: [ALL_USERS_GROUP] },
      { key: 'd2', name: 'dup.user', email: '', groups: [ALL_USERS_GROUP] },
      { key: 'd3', name: 'dup.user', email: 'bad-email', groups: [ALL_USERS_GROUP] },
      { key: 'd4', name: 'valid.user', email: 'bad-email', groups: [ALL_USERS_GROUP] },
    ];
    const edits = new Map([
      ['chris', { groups: [ALL_USERS_GROUP] }],
      ['noemail', { email: 'not-an-email', groups: [ALL_USERS_GROUP] }],
    ]);
    const derived = accountChanges_derive(held, edits, drafts, 'store');
    expect(derived.map((d) => d.why)).toEqual([
      'chris is an account already',
      'dup.user is written twice',
      'dup.user is written twice',
      'bad-email is not an email address',
      null,
      'not-an-email is not an email address',
    ]);
    expect(derived[4]?.line).toBe('chris user mod chris --groups all_users --on store');
    expect(derived[5]?.words).toContain('email for noemail: (none) → not-an-email');

    const conflictEdits = new Map([
      ['noemail', { email: 'dev@babymri.org' }],
      ['chris', { groups: [ALL_USERS_GROUP, 'pacs_users'] }],
    ]);
    const conflictDerived = accountChanges_derive(held, conflictEdits, [{ key: 'd5', name: '', email: 'a@b.org', groups: [] }], 'store');
    expect(conflictDerived[0]?.why).toBe('a name');
    expect(conflictDerived[1]?.why).toBe("dev@babymri.org is chris's already");
    expect(conflictDerived).toHaveLength(2);

    // settingRows_derive with null host and porter on runs
    const sRows = settingRows_derive('chris deploy store', 'store', { compute: 'store', host: null, porter: null, berths: false, berthLimits: null });
    expect(sRows.map((r) => r.runs)).toEqual(['store', 'by address', 'none', 'off', '—', '—']);

    // settingValue_why
    expect(settingValue_why('--host', '', 'chris deploy store --porter p.example.org')).toBe('porter needs a host: clear PORTER first');
    expect(settingValue_why('--host', '', 'chris deploy store')).toBeNull();
    expect(settingValue_why('--porter', '', 'chris deploy store --berth-memory 4')).toBe('berths need a porter: clear BERTHS, BERTH CPU and BERTH MEMORY first');
    expect(settingValue_why('--porter', '', 'chris deploy store')).toBeNull();
    expect(settingValue_why('--compute', 'NERC_1', 'chris deploy store')).toBeNull();
    expect(settingValue_why('--compute', '-bad', 'chris deploy store')).toBe('a name of letters, digits, . _ -');
    expect(settingValue_why('--porter', 'p.example.org', 'chris deploy store')).toBe('porter needs a HOST first');
    expect(settingValue_why('--porter', 'cube.example.org', 'chris deploy store --host cube.example.org')).toBe("porter needs a name of its own, not CUBE's");
    expect(settingValue_why('--porter', 'p.example.org', 'chris deploy store --host cube.example.org')).toBeNull();
  });

  it('covers buildRun_end when failing during ask and buildQuestion_plain non-resizing change variants', () => {
    const asking = buildRun_ask(buildRun_start('store', '', 0));
    const failedAtAsk = buildRun_end(asking, { tone: 'failed', why: 'lost' }, '2026-11-06T21:50:00Z');
    expect(failedAtAsk.phases.ask).toBe('skipped');

    expect(buildQuestion_plain('vm build store: backups none → daily. Continue? [y/N]')).toEqual({
      text: "Change store's backups none → daily?",
      yes: 'YES · CHANGE',
      no: 'NO · BUILD NOTHING',
    });
    expect(buildQuestion_plain('vm build store: open 80 → 80,443, backups none → daily. Continue? [y/N]')).toEqual({
      text: 'Change store: open 80 → 80,443, backups none → daily?',
      yes: 'YES · CHANGE',
      no: 'NO · BUILD NOTHING',
    });
    expect(buildQuestion_plain('vm build store: . Continue? [y/N]')).toEqual({
      text: 'Build store: ?',
      yes: 'YES · BUILD',
      no: 'NO · BUILD NOTHING',
    });
  });
});

describe('VM owners and screen branch pins', () => {
  function harness_make(opts: {
    vms?: VmStatusRow[];
    chris?: ChrisStatusRow | null;
    manage?: boolean | null;
    elevate?: ((line: string) => Promise<boolean>) | null;
    runOk?: boolean;
  } = {}): { screen: VmScreen; sent: string[]; pills: string[] } {
    const sent: string[] = [];
    const pills: string[] = [];
    const vms: VmStatusRow[] = opts.vms ?? [
      {
        name: 'store', state: 'built', region: 'us-ashburn-1',
        stands: { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 100, data: 50, os: 'ubuntu-26.04', open: [80, 443], backup: 'daily' },
        declared: '2026-11-01T00:00:00Z', declaredKept: true, spec: SPEC,
        address: '203.0.113.10', inside: '10.20.0.5', protected: false, built: '2026-11-01T00:00:00Z',
        chris: { profile: 'minimal', compute: 'NERC', host: 'cube.chrisproject.org', url: 'https://cube.chrisproject.org/api/v1/', porter: 'porter.chrisproject.org' },
      },
    ];
    const hooks: ScriptHooks = {
      run: async (line: string): Promise<boolean> => { sent.push(line); return opts.runOk ?? true; },
      ask: async (line: string): Promise<QuietAnswer> => {
        if (line === 'vm status') return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.vm.status', data: { vms } } }] };
        if (line === 'vm limits') return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.vm.limits', data: LIMITS } }] };
        if (line.startsWith('chris status ')) {
          return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.chris.status', data: { chris: opts.chris ? [opts.chris] : [] } } }] };
        }
        return { envelopes: [{ rendered: '', status: 'ok' }] };
      },
      stop: (): void => { sent.push('<stop>'); },
      leave: (): void => { sent.push('<leave>'); },
      manage_is: (): boolean | null => opts.manage === undefined ? true : opts.manage,
      elevate_ask: opts.elevate ?? null,
      voice: { pill: (label: string): void => { pills.push(label); }, cue: (): void => undefined },
    };
    const screen = new VmScreen(hooks);
    document.body.append(screen.root);
    screen.screen_show();
    return { screen, sent, pills };
  }

  it('pins VmBuild.run_make lazy evaluation of preparing_word (M5A2) and all run_make, size_make, lever_make and change_redraw states', async () => {
    const { screen } = harness_make();
    await screen.vm_open('store');
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    const internal = screen as unknown as {
      vm: string;
      path: string;
      steps: ScriptStep[];
      view: string;
      busy: { line: string; step: string | null; since: number } | null;
      pricing: { limits: VmLimitsModel | null; stepCost: VmCostRow | null; runsCost: { key: string; row: VmCostRow | null } | null };
      build: {
        run: ReturnType<typeof buildRun_start> | null;
        leverCosts: { key: string; deltas: Map<string, number | null> } | null;
        preparing_word: () => string;
        run_make: (run: ReturnType<typeof buildRun_start>) => HTMLElement;
        size_make: (step: ScriptStep) => HTMLElement;
        change_redraw: () => void;
      };
    };
    internal.vm = 'store';
    internal.pricing.limits = LIMITS;

    const spy = jest.spyOn(internal.build, 'preparing_word');

    // 1. prepare is 'going': preparing_word is called exactly ONCE across the 8 phases
    const runGoing = { ...buildRun_start('store', 'disk 50 → 100 GB', 1000), said: 'plan: 1 to create' };
    const domGoing = internal.build.run_make(runGoing);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(domGoing.querySelector('.vm-run-said')?.textContent).toBe('plan: 1 to create');

    // 2. prepare is 'done', plan-data is 'going': preparing_word is called 0 times!
    spy.mockClear();
    const runPlan = buildRun_step(runGoing, { vm: 'store', step: 'plan-data', state: 'begun' });
    internal.build.run_make(runPlan);
    expect(spy).toHaveBeenCalledTimes(0);

    // 3. ask is 'going': preparing_word is called 0 times, and vm-run-said is suppressed while asking
    spy.mockClear();
    const runAsking = buildRun_ask(
      buildRun_step(buildRun_step(runPlan, { vm: 'store', step: 'plan-data', state: 'done', said: '1 to create' }), { vm: 'store', step: 'plan-machine', state: 'done' }),
    );
    const domAsking = internal.build.run_make(runAsking);
    expect(spy).toHaveBeenCalledTimes(0);
    expect(domAsking.querySelector('.vm-run-said')).toBeNull();

    // 4. Short outcome (declined after plan-machine done, and failed step)
    const runDeclined = buildRun_end(
      { ...runAsking, phases: { ...runAsking.phases, ask: 'skipped', 'apply-data': 'failed' } },
      { tone: 'declined', why: '' },
      '2026-11-05T14:00:00Z',
    );
    const domDeclined = internal.build.run_make(runDeclined);
    const stepWords = [...domDeclined.querySelectorAll('.vm-run-step .tdc-strip-word')].map((w) => w.textContent);
    expect(stepWords).toEqual(['DONE', 'DONE', 'DONE', 'ANSWERED NO', 'FAILED', 'NOT DONE', 'NOT DONE', 'NOT DONE']);

    // 5. size_make, lever_make, change_redraw edge branches
    internal.vms_read;
    (screen as unknown as { vms: VmStatusRow[] }).vms = [{
      name: 'store', state: 'built', region: 'us-ashburn-1',
      stands: { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 100, data: 50, os: 'ubuntu-26.04', open: [80, 443], backup: 'daily' },
      declared: '2026-11-01T00:00:00Z', declaredKept: true, spec: SPEC,
      address: '203.0.113.10', inside: '10.20.0.5', protected: false, built: '2026-11-01T00:00:00Z', chris: null,
    }];
    internal.path = '';
    const line = { number: 1, text: 'vm new store --vcpu 4 --memory 4 --disk 50 --data 100 --data-backup none --os ubuntu-24.04', state: 'changed' as const, detail: '', running: null };
    const buildLine = { number: 2, text: 'vm build store', state: 'changed' as const, detail: '', running: null };
    const step: ScriptStep = { key: 'line-1', label: 'SPEC', kind: 'vm new', lines: [line, buildLine], state: 'changed', running: null };
    internal.steps = [step];
    internal.view = 'line-1';
    internal.build.run = runDeclined;

    const sizePane = internal.build.size_make(step);
    const body = screen.root.querySelector('.tdc-body') as HTMLElement;
    body.replaceChildren(sizePane);
    // Disk was 50 < 100 floor, so lever_make raised it to 100 and set ONLY GROWS
    expect(line.text).toContain('--disk 100');
    expect(sizePane.textContent).toContain('100 · ONLY GROWS');
    expect(sizePane.textContent).toContain('RUNS UBUNTU-26.04');

    // Type below floor on disk (80 < 100), and invalid value on unitless vcpu
    const diskInput = sizePane.querySelector<HTMLInputElement>('#vm-number-disk') as HTMLInputElement;
    diskInput.value = '80';
    diskInput.dispatchEvent(new Event('input'));
    expect(sizePane.textContent).toContain('100 runs: only grows');

    const vcpuInput = sizePane.querySelector<HTMLInputElement>('#vm-number-vcpu') as HTMLInputElement;
    vcpuInput.value = '3';
    vcpuInput.dispatchEvent(new Event('input'));
    expect(sizePane.textContent).toContain('2–64, steps of 2');
    vcpuInput.value = '4';
    vcpuInput.dispatchEvent(new Event('change'));
    const memInput = sizePane.querySelector<HTMLInputElement>('#vm-number-memory') as HTMLInputElement;
    memInput.value = '8';
    memInput.dispatchEvent(new Event('change'));

    // Set leverCosts with positive, negative, zero and null shares, and stepCost/runsCost for monthPair_get
    const costRate = (m: number): VmCostRow => ({
      name: 'store', declared: true, spec: SPEC,
      cost: { machineHour: m / 730, dataHour: 0, currency: 'USD' },
      changes: [], before: null,
    });
    internal.pricing.stepCost = costRate(50);
    internal.pricing.runsCost = { key: 'store@2026-11-05T04:48:00.000Z', row: costRate(40) };
    internal.build.leverCosts = {
      key: 'k',
      deltas: new Map<string, number | null>([
        ['--vcpu', -5],
        ['--memory', -5],
        ['--disk', 0],
        ['--data', null],
        ['--data-backup', 2],
      ]),
    };
    line.text = 'vm new store --vcpu 4 --memory 4 --disk 80 --data 100 --data-backup none --os ubuntu-24.04';
    (screen as unknown as { edited: boolean }).edited = false;
    // Also add a .vm-lever-delta without data-word and check dataset fallbacks
    const bareDelta = document.createElement('span');
    bareDelta.className = 'vm-lever-delta';
    sizePane.append(bareDelta);
    const buildBtn = sizePane.querySelector<HTMLButtonElement>('.vm-build');
    if (buildBtn !== null) delete buildBtn.dataset['build'];
    body.replaceChildren(sizePane);
    internal.build.change_redraw();
    expect(body.querySelector('.vm-change-declared')?.textContent).toContain('declared already, kept in the tenancy');
    expect(body.querySelector('.vm-commit-says')?.textContent).toContain('is left out');

    // size_make and change_redraw with nameless line and no built line (build === null in change_redraw)
    const namelessLine = { number: 1, text: 'vm new', state: null, detail: '', running: null };
    const namelessStep: ScriptStep = { key: 'line-1', label: 'SPEC', kind: 'vm new', lines: [namelessLine], state: null, running: null };
    internal.steps = [namelessStep];
    internal.build.run = null;
    const namelessPane = internal.build.size_make(namelessStep);
    namelessPane.querySelector('.vm-change-means')?.remove();
    body.replaceChildren(namelessPane);
    internal.build.change_redraw();
    internal.steps = [step];
    if (buildBtn !== null) buildBtn.dataset['build'] = 'vm build store';
    body.replaceChildren(sizePane);

    // No change in cost when pair.then === pair.now, and no refused changes so priced string is shown on BUILD
    line.text = 'vm new store --vcpu 4 --memory 8 --disk 100 --data 100 --data-backup daily --os ubuntu-26.04';
    internal.build.change_redraw();
    expect(sizePane.querySelector('.vm-build')?.textContent).toContain('+$10.00 a month');

    internal.pricing.stepCost = costRate(40);
    internal.build.change_redraw();
    expect(sizePane.querySelector('.vm-change-money')?.textContent).toContain('no change in cost: $40.00 a month');

    // READ held and READ asks and busy disabled on BUILD
    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => false;
    internal.build.change_redraw();
    expect(sizePane.querySelector('.vm-commit-says')?.textContent).toContain('this session can only read');

    (screen as unknown as { hooks: ScriptHooks }).hooks.elevate_ask = async (): Promise<boolean> => true;
    internal.build.change_redraw();
    expect(sizePane.querySelector('.vm-commit-says')?.textContent).toContain('asks your password first');

    internal.busy = { line: 'vm build store', step: 'line-1', since: 0 };
    internal.build.change_redraw();
    expect(sizePane.querySelector('.vm-commit-says')?.textContent).toBe('');

    // Early return when view has no step
    internal.view = 'nonexistent';
    internal.build.change_redraw();

    screen.dispose();
    screen.root.remove();
  });

  it('pins ChrisDeploy across chris_make, chrisChange_make and chrisRun_send states', async () => {
    const { screen, pills } = harness_make({ runOk: false });
    const internal = screen as unknown as {
      vm: string;
      path: string;
      vms: VmStatusRow[];
      chrisRow: ChrisStatusRow | null;
      steps: ScriptStep[];
      refusal: { view: string; line: string; at: string; why: string; declined: boolean } | null;
      chrisSeat: { chrisPlans: Map<string, ChrisPlanModel | null>; chrisPlan_ask: (t: string) => void };
      deploy: {
        chrisRun: unknown;
        chris_make: (step: ScriptStep) => HTMLElement;
        chrisChange_make: (step: ScriptStep, line: ScriptStep['lines'][0]) => HTMLElement;
        chrisRun_send: (step: ScriptStep, line: ScriptStep['lines'][0], label: string, asks: boolean) => Promise<void>;
      };
    };
    internal.vm = 'store';
    internal.path = '';
    const line = { number: 1, text: 'chris deploy store --profile minimal --compute NERC', state: 'ready' as const, detail: '', running: '/proc/steps/job-1' };
    const step: ScriptStep = { key: 'chris', label: 'CHRIS', kind: 'chris deploy', lines: [line], state: 'ready', running: '/proc/steps/job-1' };
    internal.steps = [step];

    // 1. chris !== null, live === null, image !== null, porterVersion === null
    internal.chrisRow = {
      vm: 'store', profile: 'minimal', compute: 'NERC', url: 'https://cube.example.org/api/v1/',
      host: 'cube.example.org', porter: null, deployed: '2026-11-05T04:00:00Z',
      image: 'ghcr.io/fnndsc/cube:6.11.0', porterVersion: null, live: null,
    };
    const pane1 = internal.deploy.chris_make(step);
    expect(pane1.textContent).toContain('NOT READ');
    expect(pane1.textContent).toContain('none deployed');
    expect(pane1.textContent).toContain("CUBE's accounts were not read.");

    // 2. live with cube.status === null, porter.status === null, accountsWhy set
    internal.chrisRow = {
      ...internal.chrisRow,
      porter: 'porter.example.org',
      image: null,
      live: {
        at: '2026-11-05T06:00:00Z',
        cube: { url: 'https://cube.example.org/api/v1/', status: null, admin: null },
        porter: { url: 'https://porter.example.org/healthz', status: null, sessions: null, version: null },
        accounts: null,
        accountsWhy: '403 Forbidden',
      },
    };
    const pane2 = internal.deploy.chris_make(step);
    expect(pane2.textContent).toContain('does not answer');
    expect(pane2.textContent).toContain("CUBE's accounts were not read: 403 Forbidden.");

    // 3. live with cube.admin === false, porter.version === null && porter.sessions === null, then cube.admin === null and live.porter === null
    internal.chrisRow = {
      ...internal.chrisRow,
      profile: null as unknown as string,
      live: {
        at: '2026-11-05T06:00:00Z',
        cube: { url: 'https://cube.example.org/api/v1/', status: 200, admin: false },
        porter: { url: 'https://porter.example.org/healthz', status: 200, sessions: null, version: null },
        accounts: [{ username: 'u1', email: 'u1@x.org' }],
        accountsWhy: null,
      },
    };
    const pane3 = internal.deploy.chris_make(step);
    expect(pane3.textContent).toContain('chris does not sign in');
    expect(pane3.textContent).toContain('RUNS NONE');

    internal.chrisRow = {
      ...internal.chrisRow,
      live: {
        at: '2026-11-05T06:00:00Z',
        cube: { url: 'https://cube.example.org/api/v1/', status: 200, admin: null },
        porter: null,
        accounts: null,
        accountsWhy: null,
      },
    };
    expect(internal.deploy.chris_make(step).textContent).toContain('answers 200');

    // chris === null and vmRow_get() === null, with line lacking --profile
    internal.chrisRow = null;
    internal.vms = [];
    line.text = 'chris deploy store';
    internal.chrisSeat.chrisPlans.clear();
    expect(internal.deploy.chris_make(step).textContent).toContain('NONE DEPLOYED');
    internal.chrisSeat.chrisPlans.clear();
    internal.deploy.chrisChange_make(step, line);

    // 4. chrisChange_make across unread + held, first deploy, restarts with 0/1/2 sessions, and quiet plan
    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => false;
    internal.chrisSeat.chrisPlans.set(line.text, null);
    const heldUnread = internal.deploy.chrisChange_make(step, line);
    expect(heldUnread.textContent).toContain('this session can only read');

    internal.chrisSeat.chrisPlans.set(line.text, {
      vm: 'store', first: true, changes: ['a first deploy: CUBE on store'], restarts: ['CUBE and porter'], sessions: 0, asks: true,
    });
    const heldPlan = internal.deploy.chrisChange_make(step, line);
    expect(heldPlan.textContent).toContain('no porter session is open now');
    expect(heldPlan.textContent).toContain('this session can only read');

    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => true;
    internal.chrisSeat.chrisPlans.set(line.text, {
      vm: 'store', first: false, changes: [], restarts: ['porter (0.9.10 → 0.9.11)'], sessions: 1, asks: true,
    });
    const oneSession = internal.deploy.chrisChange_make(step, line);
    expect(oneSession.textContent).toContain('1 porter session open now ends');

    internal.chrisSeat.chrisPlans.set(line.text, {
      vm: 'store', first: false, changes: [], restarts: [], sessions: null, asks: false,
    });
    const quietChange = internal.deploy.chrisChange_make(step, line);
    expect(quietChange.textContent).toContain('nothing changes: what runs is what this line deploys');
    quietChange.querySelector<HTMLButtonElement>('button')?.click();
    expect(pills).toContain('REPLAY');

    // 5. chrisRun_send: elevate_ask false, asks=false, declined, failed
    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => false;
    (screen as unknown as { hooks: ScriptHooks }).hooks.elevate_ask = async (): Promise<boolean> => false;
    await internal.deploy.chrisRun_send(step, line, 'DEPLOY · puts CUBE up', true);

    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => true;
    (screen as unknown as { hooks: ScriptHooks }).hooks.run = async (): Promise<boolean> => {
      screen.output_take('chris deploy: refused by host\n');
      return false;
    };
    await internal.deploy.chrisRun_send(step, line, 'DEPLOY · puts CUBE up', false);
    expect((internal.deploy.chrisRun as { outcome: { words: string } }).outcome.words).toBe('FAILED · refused by host');

    (screen as unknown as { hooks: ScriptHooks }).hooks.run = async (): Promise<boolean> => {
      internal.deploy.chrisRun = { ...(internal.deploy.chrisRun as object), ask: 'going' };
      internal.refusal = { view: 'chris', line: line.text, at: '2026-11-05T06:00:00Z', why: '', declined: true };
      return true;
    };
    await internal.deploy.chrisRun_send(step, line, 'CHANGE · host', true);
    expect((internal.deploy.chrisRun as { outcome: { words: string } }).outcome.words).toBe('STOPPED BEFORE THE DEPLOY · NOTHING CHANGED');

    (screen as unknown as { hooks: ScriptHooks }).hooks.run = async (): Promise<boolean> => {
      internal.deploy.chrisRun = { ...(internal.deploy.chrisRun as object), ask: 'going' };
      return true;
    };
    internal.refusal = null;
    await internal.deploy.chrisRun_send(step, line, 'CUSTOM', false);
    expect((internal.deploy.chrisRun as { outcome: { words: string } }).outcome.words).toBe("DONE · STORE'S CHRIS");

    // chrisRun_send when failed with empty refusal.why, and when chrisRun is cleared during line_send
    const origSend = screen.line_send.bind(screen);
    screen.line_send = async (): Promise<boolean> => {
      internal.refusal = null;
      return false;
    };
    await internal.deploy.chrisRun_send(step, line, 'DEPLOY', false);
    expect((internal.deploy.chrisRun as { outcome: { words: string } }).outcome.words).toBe('FAILED · the session refused it');
    screen.line_send = origSend;

    (screen as unknown as { hooks: ScriptHooks }).hooks.run = async (): Promise<boolean> => {
      internal.deploy.chrisRun = null;
      return true;
    };
    await internal.deploy.chrisRun_send(step, line, 'DEPLOY', false);
    expect(internal.deploy.chrisRun).toBeNull();

    screen.dispose();
    screen.root.remove();
  });

  it('pins VmMachines.facts_make, VmNew.newCommit_redraw, VmServices, VmTeardown, VmAccounts, VmPasswords and VmScreen branches', async () => {
    const { screen, pills } = harness_make();
    const internal = screen as unknown as {
      vm: string;
      path: string;
      vms: VmStatusRow[];
      chrisRow: ChrisStatusRow | null;
      steps: ScriptStep[];
      lines: ScriptStep['lines'];
      edited: boolean;
      unsaved: boolean;
      stoodFor: Map<number, string>;
      followDeclined: boolean;
      busy: { line: string; step: string | null; since: number } | null;
      refusal: { view: string; line: string; at: string; why: string; declined: boolean } | null;
      machines: { facts_make: () => HTMLElement[] };
      newMachine: { newForm: { name: string; net: string }; newCommit_redraw: (btn: HTMLButtonElement) => void };
      services: {
        services_make: (step: ScriptStep) => HTMLElement;
        serviceRow_make: (line: ScriptStep['lines'][0], port: number, open: number[], runs: number[] | null) => HTMLElement;
        sshRow_make: (line: ScriptStep['lines'][0], ssh: { port: number | null; user: string; key: string | null; keyFile: string | null; on: boolean }, row: VmStatusRow | null) => HTMLElement;
      };
      teardown: { teardown_make: () => HTMLElement[] };
      accounts: {
        accountContext: unknown;
        accountEdits: Map<string, { email?: string; groups?: string[] }>;
        accountDrafts: Array<{ key: string; name: string; email: string; groups: string[] }>;
        accountOpen: string | null;
        accountRun: unknown;
        accounts_make: (...args: unknown[]) => HTMLElement[];
        accountRows_set: () => void;
        accountChange_fill: () => void;
        accounts_apply: (changes: unknown[]) => Promise<void>;
      };
      passwords: {
        passwordDrafts: Map<string, { typed: string; again: string; generated: string | null }>;
        passwordRuns: Map<string, { state: 'confirm' | 'setting' | 'set' | 'failed' | 'declined'; at: string; why: string }>;
        passwordSet_make: (name: string) => HTMLElement[];
        passwordSet_send: (name: string) => Promise<void>;
      };
      rail_draw: () => void;
      header_draw: () => void;
      bandRunning_make: () => HTMLElement;
      editedSeats_get: () => string[];
      declaredBuild_send: (declared: string, built: string, step: string) => Promise<void>;
    };

    // 1. VmMachines.facts_make: null row, found untagged with nulls, keyless with spec and chris
    internal.vm = 'ghost';
    internal.vms = [];
    const factsNull = internal.machines.facts_make()[0] as HTMLElement;
    expect(factsNull.textContent).toContain('The tenancy runs no machine called ghost.');

    internal.vm = 'found-vm';
    internal.vms = [{
      name: 'found-vm', state: 'found', region: 'us-ashburn-1', spec: null,
      address: null, inside: null, protected: false, built: null, chris: null,
      found: { state: undefined as unknown as string, instanceId: 'ocid1.vm', shape: null as unknown as string, vcpus: null as unknown as number, memoryGib: null as unknown as number, tagged: false },
    }];
    const factsFound = internal.machines.facts_make()[0] as HTMLElement;
    expect(factsFound.textContent).toContain('Made outside stratus');

    internal.vm = 'keyless-vm';
    internal.vms = [{
      name: 'keyless-vm', state: 'built', keyless: true, region: 'us-ashburn-1', spec: SPEC,
      address: '1.2.3.4', inside: '10.0.0.2', protected: true, built: '2026-11-01T00:00:00Z',
      chris: { profile: 'minimal', compute: 'NERC', host: 'cube.example.org', url: 'https://cube.example.org/api/v1/', porter: null },
    }];
    const factsKeyless = internal.machines.facts_make()[0] as HTMLElement;
    expect(factsKeyless.textContent).toContain('Read from the tenancy, which keeps no SSH key for it');
    expect(factsKeyless.textContent).toContain('https://cube.example.org/api/v1/');

    internal.vms = [{
      name: 'keyless-vm', state: 'declared', keyless: true, region: 'us-ashburn-1', spec: null,
      address: null, inside: null, protected: false, built: null, chris: null,
    }];
    expect(internal.machines.facts_make()[0]?.textContent).toContain('—');

    // 2. VmNew.newCommit_redraw: empty net and unpriced
    const btn = document.createElement('button');
    internal.newMachine.newForm = { name: 'fresh', net: '' };
    internal.newMachine.newCommit_redraw(btn);
    expect(btn.textContent).toBe('BUILD · NETWORK');
    internal.newMachine.newForm = { name: 'fresh', net: 'net-a' };
    internal.newMachine.newCommit_redraw(btn);
    expect(btn.textContent).toBe('BUILD · PRICING');

    // 3. VmServices: services_make, serviceRow_make, sshRow_make
    internal.vm = 'store';
    internal.path = '';
    const srvLine = { number: 1, text: 'vm new', state: 'done' as const, detail: '', running: null };
    const srvStep: ScriptStep = { key: 'services', label: 'SERVICES', kind: 'vm new', lines: [srvLine], state: 'done', running: null };
    internal.steps = [srvStep];
    (screen as unknown as { build: { run: unknown } }).build.run = buildRun_start('store', 'open 80', 1000);
    const srvPane = internal.services.services_make(srvStep);
    expect(srvPane.textContent).toContain('Nothing is open to the internet');
    expect(srvPane.textContent).toContain('NOT WRITTEN YET');

    // services_make when build.run has ended and words.length > 0
    internal.vms = [{
      name: 'store', state: 'built', region: 'us-ashburn-1',
      stands: { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 100, data: 50, os: 'ubuntu-26.04', open: [80], backup: 'daily' },
      declared: '2026-11-01T00:00:00Z', declaredKept: true, spec: SPEC,
      address: '203.0.113.10', inside: '10.20.0.5', protected: false, built: '2026-11-01T00:00:00Z', chris: null,
    }];
    srvLine.text = 'vm new store --net n --open 80,443';
    (screen as unknown as { build: { run: unknown } }).build.run = buildRun_end(buildRun_start('store', 'open 80', 1000), { tone: 'done', why: '' }, '2026-11-05T05:00:00Z');
    expect(internal.services.services_make(srvStep).querySelector('.vm-services-change')).not.toBeNull();

    // serviceRow_make with live null, cube null, porter null/status null/status 200, runs null/open/not open, and REMOVE 1 vs 2 ports
    internal.chrisRow = {
      vm: 'store', profile: 'minimal', compute: 'NERC', url: 'https://cube.example.org/api/v1/',
      host: 'cube.example.org', porter: 'porter.example.org', deployed: '2026-11-05T04:00:00Z',
      image: null, porterVersion: null, live: null,
    };
    const rowLiveNull = internal.services.serviceRow_make(srvLine, 80, [80], null);
    expect(rowLiveNull.textContent).toContain('Caddy: CUBE (not read) · porter (not read)');
    rowLiveNull.querySelector<HTMLButtonElement>('.vm-service-remove')?.click();
    expect(srvLine.text).toContain('--open none');

    internal.chrisRow = {
      ...internal.chrisRow,
      live: {
        at: '2026-11-05T06:00:00Z',
        cube: { url: 'https://cube.example.org/api/v1/', status: null, admin: null },
        porter: { url: 'https://porter.example.org/healthz', status: null, sessions: null, version: null },
        accounts: null, accountsWhy: null,
      },
    };
    const rowNoAnswer = internal.services.serviceRow_make(srvLine, 80, [80, 443], [443]);
    expect(rowNoAnswer.textContent).toContain('Caddy: CUBE does not answer · porter does not answer');
    expect(rowNoAnswer.textContent).toContain('NOT OPEN YET');
    rowNoAnswer.querySelector<HTMLButtonElement>('.vm-service-remove')?.click();
    expect(srvLine.text).toContain('--open 443');

    internal.chrisRow = { ...internal.chrisRow, porter: null };
    const rowNoPorter = internal.services.serviceRow_make(srvLine, 80, [80], [80]);
    expect(rowNoPorter.textContent).toContain('OPEN');

    // sshRow_make: host null, host.on true, host.on false; keyFile, key null, key with/without comment; CLOSE and OPEN clicks
    const ssh1 = internal.services.sshRow_make(
      srvLine,
      { port: 2222, user: 'ops', key: null, keyFile: '~/.ssh/id.pub', on: true },
      { ...internal.vms[0]!, host: { ssh: { port: 2222, user: 'ops', key: 'k', on: true } } },
    );
    expect(ssh1.textContent).toContain('SET UP · OPEN ON 2222');
    expect(ssh1.textContent).toContain('key from ~/.ssh/id.pub');
    ssh1.querySelector<HTMLButtonElement>('.vm-service-remove')?.click();
    expect(srvLine.text).toContain('--ssh off');

    const ssh2 = internal.services.sshRow_make(
      srvLine,
      { port: null, user: 'ops', key: null, keyFile: null, on: false },
      { ...internal.vms[0]!, host: { ssh: { port: 2222, user: 'ops', key: 'k', on: false } } },
    );
    expect(ssh2.textContent).toContain('SET UP · CLOSED (ops KEPT)');
    expect(ssh2.textContent).toContain('no key');
    expect(ssh2.querySelector<HTMLButtonElement>('.vm-service-remove')?.hidden).toBe(true);

    const ssh3 = internal.services.sshRow_make(
      srvLine,
      { port: 2222, user: 'ops', key: 'ssh-ed25519 AAAA1234567890 ops@host', keyFile: null, on: false },
      null,
    );
    expect(ssh3.textContent).toContain('NOT SET UP YET');
    expect(ssh3.textContent).toContain('(ops@host)');
    ssh3.querySelector<HTMLButtonElement>('.vm-service-remove')?.click();
    expect(srvLine.text).toContain('--ssh 2222');

    const ssh4 = internal.services.sshRow_make(
      srvLine,
      { port: null, user: 'ops', key: 'ssh-ed25519', keyFile: null, on: true },
      null,
    );
    expect(ssh4.textContent).toContain('port ?');

    // 4. VmTeardown.teardown_make: row null, failed step, data kept, nothing stands (with and without stands)
    internal.vm = 'missing';
    internal.vms = [];
    const tdNull = internal.teardown.teardown_make();
    expect(tdNull[1]?.textContent).toContain('NOT KEPT HERE');

    internal.vm = 'store';
    internal.vms = [{
      name: 'store', state: 'declared', region: 'us-ashburn-1', spec: SPEC,
      stands: { at: '2026-11-05T04:48:00Z', vcpu: null, memory: null, disk: null, data: null },
      address: null, inside: null, protected: false, built: null, chris: null,
      teardown: { started: '2026-11-05T04:00:00Z', steps: [{ name: 'machine', state: 'failed', started: '2026-11-05T04:00:00Z', ended: null, note: 'err' }] },
    }];
    const tdNone = internal.teardown.teardown_make();
    expect(tdNone[0]?.textContent).toContain('FAILED');
    expect(tdNone[1]?.textContent).toContain('NOTHING OF IT STANDS');
    expect(tdNone[1]?.textContent).toContain('as read 04:48 UTC');

    internal.vms = [{
      name: 'store', state: 'declared', region: 'us-ashburn-1', spec: SPEC,
      address: null, inside: null, protected: false, built: null, chris: null,
    }];
    expect(internal.teardown.teardown_make()[1]?.textContent).toContain('NOTHING OF IT STANDS');

    internal.vms = [{
      name: 'store', state: 'data kept', region: 'us-ashburn-1', spec: SPEC,
      address: null, inside: null, protected: false, built: null, chris: null,
    }];
    expect(internal.teardown.teardown_make()[1]?.textContent).toContain('The machine is gone; its data stands.');

    // 5. VmAccounts & VmPasswords edge branches
    internal.accounts.accountChange_fill();
    internal.accounts.accountContext = null;
    internal.accounts.accountRows_set();
    await internal.accounts.accounts_apply([]);

    internal.accounts.accountEdits.set('gone-user', { email: 'x@y.org' });
    internal.accounts.accountEdits.set('chris', { email: 'dev@babyMRI.org', groups: [ALL_USERS_GROUP] });
    internal.accounts.accountEdits.set('jennings', { email: 'new@example.org' });
    internal.accounts.accountOpen = 'nonexistent';
    const accNodes = internal.accounts.accounts_make(
      srvStep,
      [
        { username: 'chris', email: 'dev@babyMRI.org', id: null, groups: [ALL_USERS_GROUP] },
        { username: 'jennings', email: '', id: 4, groups: [ALL_USERS_GROUP] },
        { username: 'plain', email: '', id: 5, groups: [ALL_USERS_GROUP] },
      ],
      [ALL_USERS_GROUP],
      {
        key: 'users', label: 'USERS', kind: 'users', state: null, running: null,
        lines: [
          { number: 10, text: 'chris user add', state: 'ready', detail: '', running: null },
          { number: 11, text: 'chris user add bob', state: 'ready', detail: '', running: null },
        ],
      },
      null,
      null,
    );
    expect(accNodes.length).toBeGreaterThan(0);
    // Activate rows on accountListing: lined row, toggling a held row open then closed, and busy held row
    (screen as unknown as { view: string }).view = 'machines';
    const accListMount = accNodes[0] as HTMLElement;
    const rowNamed = (label: string): HTMLElement | undefined =>
      [...accListMount.querySelectorAll<HTMLElement>('.listing-row')].find((r) => (r.querySelector('.vm-cell-name')?.textContent ?? '').startsWith(label));
    rowNamed('bob')?.click();
    expect(internal.accounts.accountOpen).toBeNull();
    rowNamed('chris')?.click();
    expect(internal.accounts.accountOpen).toBe('chris');
    internal.accounts.accountRows_set();
    rowNamed('chris')?.click();
    expect(internal.accounts.accountOpen).toBeNull();
    internal.accounts.accountRows_set();
    internal.busy = { line: 'x', step: null, since: 0 };
    rowNamed('chris')?.click();
    expect(internal.accounts.accountOpen).toBeNull();
    internal.busy = null;
    expect(internal.accounts.accountEdits.has('gone-user')).toBe(false);
    expect(internal.accounts.accountEdits.has('chris')).toBe(false);
    expect(internal.accounts.accountEdits.has('jennings')).toBe(true);
    expect(internal.accounts.accountOpen).toBeNull();

    // accountChange_fill with ongoing run, failed run, held session, asks session, and multiple refused drafts
    internal.accounts.accountRun = {
      vm: 'store',
      changes: [{ words: 'c1', state: 'going' }, { words: 'c2', state: 'skipped' }],
      outcome: null,
    };
    internal.accounts.accountChange_fill();
    internal.accounts.accountRun = {
      vm: 'store',
      changes: [{ words: 'c1', state: 'failed' }],
      outcome: { tone: 'failed', words: 'c1: refused' },
    };
    internal.accounts.accountDrafts = [
      { key: 'k1', name: '', email: '', groups: [] },
      { key: 'k2', name: 'bad', email: '', groups: [] },
    ];
    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => false;
    (screen as unknown as { hooks: ScriptHooks }).hooks.elevate_ask = null;
    internal.accounts.accountChange_fill();
    (screen as unknown as { hooks: ScriptHooks }).hooks.elevate_ask = async (): Promise<boolean> => false;
    internal.accounts.accountChange_fill();
    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => true;
    internal.accounts.accountContext = { ...(internal.accounts.accountContext as object), users: undefined };
    internal.accounts.accountDrafts = [{ key: 'k3', name: 'valid.name', email: 'v@x.org', groups: [ALL_USERS_GROUP] }];
    internal.accounts.accountChange_fill();

    // accounts_apply: elevate_ask false, then elevate_ask true, then declined/failed changes
    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => false;
    (screen as unknown as { hooks: ScriptHooks }).hooks.elevate_ask = async (): Promise<boolean> => false;
    await internal.accounts.accounts_apply([{ account: 'jennings', words: 'email', line: 'chris user mod jennings --email a@b.org --on store', why: null, declares: false }]);
    (screen as unknown as { hooks: ScriptHooks }).hooks.elevate_ask = async (): Promise<boolean> => true;
    await internal.accounts.accounts_apply([{ account: 'jennings', words: 'email', line: 'chris user mod jennings --email a@b.org --on store', why: null, declares: false }]);
    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => true;
    (screen as unknown as { hooks: ScriptHooks }).hooks.run = async (): Promise<boolean> => {
      screen.output_take('boom\n');
      return false;
    };
    await internal.accounts.accounts_apply([
      { account: 'jennings', words: 'c1', line: 'chris user mod jennings --email a@b.org --on store', why: null, declares: false },
      { account: 'chris', words: 'c2', line: 'chris user mod chris --email c@b.org --on store', why: null, declares: false },
    ]);
    expect((internal.accounts.accountRun as { outcome: { words: string } }).outcome.words).toContain('c1: refused (boom); what came after was not done');

    // VmPasswords: setting, declined, failed receipts, elevate_ask false
    internal.passwords.passwordRuns.set('chris', { state: 'setting', at: '2026-11-05T06:00:00Z', why: '' });
    expect(internal.passwords.passwordSet_make('chris').map((n) => n.textContent).join(' ')).toContain('CUBE is starting again');
    internal.passwords.passwordRuns.set('chris', { state: 'declined', at: '2026-11-05T06:00:00Z', why: '' });
    expect(internal.passwords.passwordSet_make('chris').map((n) => n.textContent).join(' ')).toContain('NO: the password was not changed');
    internal.passwords.passwordRuns.set('chris', { state: 'failed', at: '2026-11-05T06:00:00Z', why: 'bad pw' });
    expect(internal.passwords.passwordSet_make('chris').map((n) => n.textContent).join(' ')).toContain('not set: bad pw');

    internal.passwords.passwordDrafts.set('jennings', { typed: 'valid-password-123', again: 'valid-password-123', generated: null });
    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => false;
    (screen as unknown as { hooks: ScriptHooks }).hooks.elevate_ask = null;
    expect(internal.passwords.passwordSet_make('jennings').map((n) => n.textContent).join(' ')).toContain('this session can only read');
    (screen as unknown as { hooks: ScriptHooks }).hooks.elevate_ask = async (): Promise<boolean> => false;
    expect(internal.passwords.passwordSet_make('jennings').map((n) => n.textContent).join(' ')).toContain('asks your password first');
    await internal.passwords.passwordSet_send('jennings');
    expect(internal.passwords.passwordRuns.has('jennings')).toBe(false);

    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => true;
    await internal.passwords.passwordSet_send('jennings');
    expect(internal.passwords.passwordRuns.get('jennings')?.state).toBe('failed');

    // 6. VmScreen: header_draw, bandRunning_make, rail_draw, editedSeats_get, declaredBuild_send
    internal.vm = '';
    internal.vms = [internal.vms[0]!];
    (screen as unknown as { view: string }).view = 'machines';
    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => null;
    internal.header_draw();
    expect(screen.root.querySelector('.tdc-condition-label')?.textContent).toBe('TRUSTED DOMAIN IN THE TENANCY');

    internal.vm = 'store';
    (screen as unknown as { build: { run: unknown } }).build.run = null;
    internal.busy = null;
    internal.steps = [{ key: 'line-1', label: 'SPEC', kind: 'vm new', lines: [], state: 'ready', running: '/proc/steps/vm-store' }];
    internal.followDeclined = false;
    expect(internal.bandRunning_make().textContent).toContain('following');
    internal.followDeclined = true;
    const bandFollow = internal.bandRunning_make();
    expect(bandFollow.textContent).toContain('not followed: FOLLOW follows it');
    bandFollow.querySelector<HTMLButtonElement>('button')?.click();
    expect(pills).toContain('FOLLOW');

    internal.busy = { line: 'wait /proc/steps/vm-store', step: 'line-1', since: 0 };
    const bandStop = internal.bandRunning_make();
    bandStop.querySelector<HTMLButtonElement>('button')?.click();
    expect(pills).toContain('STOP FOLLOWING');
    internal.busy = null;

    internal.rail_draw();
    const seatPills = [...screen.root.querySelectorAll<HTMLButtonElement>('.takeover-seat-pill')];
    seatPills[0]?.click();
    seatPills.at(-1)?.click();

    internal.edited = true;
    internal.lines = lines_build('net new n --cidr 10.0.0.0/16', []);
    internal.stoodFor = new Map([[1, 'net new old --cidr 10.0.0.0/16']]);
    expect(internal.editedSeats_get()).toEqual(['THE SCRIPT']);

    // declaredBuild_send when !building, when elevate_ask is false, when specLine has refused changes, and when declaration fails
    await internal.declaredBuild_send('net new n', 'net build n', 'line-1');
    internal.vm = 'store';
    internal.vms = [{
      name: 'store', state: 'built', region: 'us-ashburn-1',
      stands: { at: '2026-11-05T04:48:00.000Z', vcpu: 2, memory: 8, disk: 100, data: 50, os: 'ubuntu-26.04', open: [80, 443], backup: 'daily' },
      declared: '2026-11-01T00:00:00Z', declaredKept: true, spec: SPEC,
      address: '203.0.113.10', inside: '10.20.0.5', protected: false, built: '2026-11-01T00:00:00Z', chris: null,
    }];
    const specLineObj = { number: 1, text: 'vm new store --vcpu 4 --memory 8 --disk 80 --data 50 --os ubuntu-24.04', state: 'changed' as const, detail: '', running: null };
    internal.steps = [{ key: 'line-1', label: 'SPEC', kind: 'vm new', lines: [specLineObj], state: 'changed', running: null }];

    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => false;
    (screen as unknown as { hooks: ScriptHooks }).hooks.elevate_ask = async (): Promise<boolean> => false;
    await internal.declaredBuild_send(specLineObj.text, 'vm build store', 'line-1');

    (screen as unknown as { hooks: ScriptHooks }).hooks.manage_is = (): boolean | null => true;
    (screen as unknown as { hooks: ScriptHooks }).hooks.run = async (): Promise<boolean> => false;
    internal.unsaved = false;
    internal.edited = false;
    await internal.declaredBuild_send(specLineObj.text, 'vm build store', 'line-1');
    expect((screen as unknown as { build: { run: { outcome: { tone: string } } } }).build.run.outcome.tone).toBe('failed');
    expect(specLineObj.text).toContain('--disk 100');
    expect(specLineObj.text).toContain('--os ubuntu-26.04');

    // line_send when save fails, and when building declined/failed
    internal.unsaved = true;
    internal.path = '/scripts/mine/store.mise';
    expect(await screen.line_send('vm build store', 'line-1')).toBe(false);

    internal.unsaved = false;
    (screen as unknown as { logOpen: boolean }).logOpen = false;
    (screen as unknown as { build: { run: unknown } }).build.run = buildRun_start('store', 'vCPU 2 → 4', 1000);
    (screen as unknown as { hooks: ScriptHooks }).hooks.run = async (): Promise<boolean> => {
      screen.output_take('vm build: shape unavailable\n');
      return false;
    };
    expect(await screen.line_send('vm build store', 'line-1')).toBe(false);
    expect((screen as unknown as { build: { run: { outcome: { words: string } } } }).build.run.outcome.words).toBe('FAILED · shape unavailable');

    (screen as unknown as { build: { run: unknown } }).build.run = buildRun_start('store', 'vCPU 2 → 4', 1000);
    (screen as unknown as { hooks: ScriptHooks }).hooks.run = async (): Promise<boolean> => {
      internal.refusal = { view: 'line-1', line: 'vm build store', at: '2026-11-05T06:00:00Z', why: '', declined: true };
      return true;
    };
    expect(await screen.line_send('vm build store', 'line-1')).toBe(true);
    expect((screen as unknown as { build: { run: { outcome: { tone: string } } } }).build.run.outcome.tone).toBe('declined');

    // accounts_apply when declined, when mod has neither --email nor --groups, when declaring on empty lines, and when failing without refusal.why
    internal.lines = [];
    (screen as unknown as { hooks: ScriptHooks }).hooks.run = async (): Promise<boolean> => true;
    await internal.accounts.accounts_apply([
      { account: 'newbie', words: 'add newbie', line: 'chris user add newbie --email n@x.org --on store', why: null, declares: true },
    ]);
    internal.lines = lines_build('chris user add jennings --email j@example.org --groups pacs_users --on store', []);
    await internal.accounts.accounts_apply([
      { account: 'jennings', words: 'noop', line: 'chris user mod jennings --on store', why: null, declares: false },
    ]);
    const origLineSend = screen.line_send.bind(screen);
    screen.line_send = async (): Promise<boolean> => {
      internal.refusal = null;
      return false;
    };
    await internal.accounts.accounts_apply([
      { account: 'jennings', words: 'c1', line: 'chris user mod jennings --on store', why: null, declares: false },
    ]);
    expect((internal.accounts.accountRun as { outcome: { words: string } }).outcome.words).toBe('c1: refused; what came after was not done');
    screen.line_send = origLineSend;

    internal.lines = lines_build('chris user add jennings --email j@example.org --groups pacs_users --on store', []);
    (screen as unknown as { hooks: ScriptHooks }).hooks.run = async (l: string): Promise<boolean> => {
      if (l.startsWith('touch ')) return false;
      internal.refusal = { view: 'chris', line: l, at: '2026-11-05T06:00:00Z', why: '', declined: true };
      return true;
    };
    await internal.accounts.accounts_apply([
      { account: 'jennings', words: 'c1', line: 'chris user mod jennings --email a@b.org --groups all_users --on store', why: null, declares: false },
    ]);
    // Save failed so edited stayed true and accounts_apply returned before starting accountRun
    expect(internal.edited).toBe(true);

    // Now let save succeed and the mod be declined
    (screen as unknown as { hooks: ScriptHooks }).hooks.run = async (l: string): Promise<boolean> => {
      if (!l.startsWith('touch ')) internal.refusal = { view: 'chris', line: l, at: '2026-11-05T06:00:00Z', why: '', declined: true };
      return true;
    };
    await internal.accounts.accounts_apply([
      { account: 'jennings', words: 'c1', line: 'chris user mod jennings --email a2@b.org --groups all_users --on store', why: null, declares: false },
    ]);
    expect((internal.accounts.accountRun as { outcome: { tone: string } }).outcome.tone).toBe('declined');

    // passwordSet_send: missing draft early return, declined, and scrollIntoView
    await internal.passwords.passwordSet_send('no-such-draft');
    internal.passwords.passwordDrafts.set('jennings', { typed: 'valid-password-123', again: 'valid-password-123', generated: null });
    const scrollSpy = jest.fn();
    HTMLElement.prototype.scrollIntoView = scrollSpy;
    (screen as unknown as { view: string }).view = 'chris';
    internal.steps = [{ key: 'chris', label: 'CHRIS', kind: 'chris deploy', lines: [{ number: 1, text: 'chris deploy store --profile minimal --compute NERC', state: 'done', detail: '', running: null }], state: 'done', running: null }];
    const activeChris: ChrisStatusRow = {
      vm: 'store', profile: 'minimal', compute: 'NERC', url: 'https://cube.example.org/api/v1/',
      host: 'cube.example.org', porter: null, deployed: '2026-11-05T04:00:00Z',
      image: null, porterVersion: null,
      live: {
        at: '2026-11-05T06:00:00Z',
        cube: { url: 'https://cube.example.org/api/v1/', status: 200, admin: true },
        porter: null,
        accounts: [{ username: 'jennings', email: 'j@example.org', id: 4, groups: [ALL_USERS_GROUP] }],
        accountsWhy: null,
      },
    };
    internal.chrisRow = activeChris;
    (screen as unknown as { hooks: ScriptHooks }).hooks.ask = async (l: string): Promise<QuietAnswer> => {
      if (l === 'vm status') return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.vm.status', data: { vms: internal.vms } } }] };
      if (l.startsWith('chris status ')) return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.chris.status', data: { chris: [activeChris] } } }] };
      return { envelopes: [{ rendered: '', status: 'ok' }] };
    };
    await internal.passwords.passwordSet_send('jennings');
    expect(internal.passwords.passwordRuns.get('jennings')?.state).toBe('declined');
    expect(scrollSpy).toHaveBeenCalled();

    // passwordSet_send and declaredBuild_send when line_send fails with refusal === null
    const savedLineSend = screen.line_send.bind(screen);
    screen.line_send = async (): Promise<boolean> => {
      internal.refusal = null;
      return false;
    };
    internal.passwords.passwordDrafts.set('jennings', { typed: 'valid-password-123', again: 'valid-password-123', generated: null });
    await internal.passwords.passwordSet_send('jennings');
    expect(internal.passwords.passwordRuns.get('jennings')?.why).toBe('the session refused it');
    await internal.declaredBuild_send('vm new store', 'vm build store', 'line-1');
    expect((screen as unknown as { build: { run: { outcome: { words: string } } } }).build.run.outcome.words).toBe('FAILED · the declaration was refused');
    screen.line_send = savedLineSend;

    // vm_open('') when vms is empty, and vm_open('unknown') when row is undefined, plus found/keyless header_draw & rail_draw
    internal.vms = [
      {
        name: 'found-untagged', state: 'found', region: 'us-ashburn-1', spec: null,
        address: null, inside: null, protected: false, built: null, chris: null,
        found: { state: undefined as unknown as string, instanceId: 'ocid1.vm', shape: 'E5', vcpus: 2, memoryGib: 8, tagged: false },
      },
      {
        name: 'keyless-vm', state: 'built', keyless: true, region: 'us-ashburn-1', spec: SPEC,
        address: null, inside: null, protected: true, built: '2026-11-01T00:00:00Z', chris: null,
      },
    ];
    internal.vm = 'found-untagged';
    internal.header_draw();
    expect(screen.root.querySelector('.tdc-chips')?.textContent).toContain('MADE OUTSIDE STRATUS');
    internal.vm = 'keyless-vm';
    internal.header_draw();
    expect(screen.root.querySelector('.tdc-chips')?.textContent).toContain('NO SSH KEY IN THE TENANCY');
    internal.rail_draw();

    (screen as unknown as { hooks: ScriptHooks }).hooks.ask = async (): Promise<QuietAnswer> => ({
      envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.vm.status', data: { vms: [] } } }],
    });
    await screen.vm_open('');
    // An empty tenancy opens on TYPE, the new Trusted Domain's first decision.
    expect(screen.view_get()).toBe('type');
    await screen.vm_open('unknown');
    expect(screen.path_get()).toBe('/scripts/mine/unknown.mise');

    // Interrupting vm_open during status_read and during vmScript_find
    let resolvePlay: () => void = (): void => undefined;
    (screen as unknown as { hooks: ScriptHooks }).hooks.ask = async (l: string): Promise<QuietAnswer> => {
      if (l.startsWith('play ')) await new Promise<void>((r): void => { resolvePlay = r; });
      return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.vm.status', data: { vms: [] } } }] };
    };
    const openUnknown = screen.vm_open('unknown2');
    await new Promise((r) => { setTimeout(r, 10); });
    const openOther = screen.vm_open('');
    resolvePlay();
    await openUnknown;
    await openOther;

    let resolveLs: () => void = (): void => undefined;
    (screen as unknown as { hooks: ScriptHooks }).hooks.ask = async (l: string): Promise<QuietAnswer> => {
      if (l.startsWith('ls ')) await new Promise<void>((r): void => { resolveLs = r; });
      return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.vm.status', data: { vms: [] } } }] };
    };
    const openLs = screen.vm_open('unknown3');
    await new Promise((r) => { setTimeout(r, 10); });
    const openAfterLs = screen.vm_open('');
    resolveLs();
    await openLs;
    await openAfterLs;

    // row_take updating the VM while ls /scripts awaits in vm_open synthesizes from the updated row
    const initialFresh: VmStatusRow = {
      name: 'fresh', state: 'built', region: 'us-ashburn-1',
      spec: { ...SPEC, vcpu: 2, memory: 8 },
      address: null, inside: null, protected: false, built: '2026-11-01T00:00:00Z', chris: null,
    };
    let finishFreshLs: () => void = (): void => undefined;
    (screen as unknown as { hooks: ScriptHooks }).hooks.ask = async (l: string): Promise<QuietAnswer> => {
      if (l === 'vm status') {
        return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'stratus.vm.status', data: { vms: [initialFresh] } } }] };
      }
      if (l.startsWith('ls ')) {
        await new Promise<void>((r): void => { finishFreshLs = r; });
        return { envelopes: [{ rendered: '', status: 'ok', model: { kind: 'fs.listing', data: [] } }] };
      }
      return { envelopes: [{ rendered: '', status: 'ok' }] };
    };
    const openFresh = screen.vm_open('fresh');
    await new Promise((r) => { setTimeout(r, 10); });
    screen.row_take({ ...initialFresh, spec: { ...SPEC, vcpu: 16, memory: 64 } });
    finishFreshLs();
    await openFresh;
    expect(internal.lines.map((l) => l.text).join('\n')).toContain('--vcpu 16 --memory 64');

    expect(html_normalize(screen.root)).toContain('vm-band');
    screen.dispose();
    screen.root.remove();
  });
});
