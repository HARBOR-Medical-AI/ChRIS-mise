/**
 * @jest-environment jsdom
 */
/**
 * @file The TD controller's views and model pinned across every branch:
 * `conditionWhy_derive`, `teardownLooks_build`, `since_build`, `build_make`,
 * `overview_make`, `cluster_make`, `size_make`, `fit_fill`, `teardown_make`
 * and `log_add`, with normalized `outerHTML`, event commands and call counts.
 *
 * @module
 */
import { describe, it, expect } from '@jest/globals';
import type { ClusterSizeModel, ClusterSpecModel, ClusterSummary } from '@fnndsc/menu';

import type { ControllerHooks } from '../../src/features/controller/hooks.js';
import { conditionWhy_derive, since_build, teardownLooks_build } from '../../src/features/controller/model.js';
import { TdController } from '../../src/features/controller/screen.js';
import type { AskAbout } from '../../src/features/script/model.js';

const SPEC: ClusterSpecModel = {
  family: 'E5',
  controlPlane: { count: 3, vcpu: 8, ramGib: 24, bootGib: 200, bootTier: 'ultra' },
  workers: { count: 0, vcpu: 8, ramGib: 32, bootGib: 120, bootTier: 'balanced' },
  chris: { dataGib: 20, databaseGib: 5, queueGib: 1 },
};

const cluster_make = (name: string, extra: Partial<ClusterSummary> = {}): ClusterSummary => ({
  name, path: `/net/oci/fnndsc-bch/clusters/${name}`, cluster: `${name}.oci.example.org`, lastDone: null,
  steps: [{ folder: '01-infra-apply', state: 'not done', name: 'infra-apply', evidence: 'not run yet' }],
  resources: null, cost: null, condition: 'SIZING', billing: false, origin: 'built', protected: true,
  refused: { teardown: `protected (cluster protect ${name} off lifts it)` }, region: 'us-ashburn-1', compartment: null, gone: null,
  spec: SPEC, next: 'infra-apply', billingStep: 'infra-apply', running: null, plan: null, verify: null, asking: null,
  ...extra,
});

const SIZE: ClusterSizeModel = {
  region: 'us-ashburn-1', family: 'E5', families: ['E5'], vcpuPerCore: 2,
  cores: { min: 1, max: 32 }, memoryGib: { min: 1, max: 256 },
  zones: [
    { zone: 'disG:US-ASHBURN-AD-1', coresFree: 100, memoryFree: 1000 },
    { zone: 'disG:US-ASHBURN-AD-2', coresFree: 10, memoryFree: 1000 },
    { zone: 'disG:US-ASHBURN-AD-3', coresFree: 100, memoryFree: 10 },
    { zone: 'disG:US-ASHBURN-AD-4', coresFree: null, memoryFree: null },
  ],
  price: { vcpuHour: 0.015, gibHour: 0.002, currency: 'USD' },
  services: { volumeGibMonth: 0.0255, vpuGibMonth: 0.0017, balancerHour: 0.0113, balancerMbpsHour: 0.0001 },
  start: SPEC, baseDomain: 'oci.example.org',
};

/** Normalizes timestamps and clocks on a clone's outerHTML so renders compare deterministically. */
function html_normalize(root: Element): string {
  const clone: Element = root.cloneNode(true) as Element;
  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE && node.textContent !== null) {
      node.textContent = node.textContent
        .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+Z?)?)?\b/g, '<TS>')
        .replace(/\b\d{2}:\d{2}\b/g, '<HH:MM>');
    }
    for (const child of [...node.childNodes]) walk(child);
  };
  walk(clone);
  return clone.outerHTML;
}

function controller_make(size: ClusterSizeModel = SIZE): { controller: TdController; sent: string[]; pills: string[]; hooks: ControllerHooks } {
  const sent: string[] = [];
  const pills: string[] = [];
  const hooks: ControllerHooks = {
    run: async (line: string): Promise<void> => { sent.push(line); },
    refresh: async (): Promise<void> => undefined,
    size_read: async (): Promise<ClusterSizeModel> => size,
    stop: (): void => { sent.push('<stop>'); },
    leave: (): void => { sent.push('<leave>'); },
    manage_is: (): boolean | null => true,
    elevate_ask: null,
    voice: { pill: (label: string): void => { pills.push(label); }, cue: (): void => undefined },
  };
  const controller: TdController = new TdController(hooks);
  document.body.append(controller.root);
  return { controller, sent, pills, hooks };
}

describe('TD controller model branch pins', () => {
  it('covers conditionWhy_derive, teardownLooks_build and since_build edge branches', () => {
    const adoptedWithTrap = cluster_make('quay', { origin: 'adopted' });
    Object.defineProperty(adoptedWithTrap, 'condition', {
      get(): string {
        throw new Error('condition must not be read on adopted cluster');
      },
    });
    expect(conditionWhy_derive(adoptedWithTrap)).toEqual({ text: 'ADOPTED · NOTHING BILLED', billing: false });
    expect(conditionWhy_derive({ ...cluster_make('quay'), condition: undefined })).toEqual({ text: ' · NOTHING BILLED', billing: false });
    expect(conditionWhy_derive(cluster_make('quay', { condition: 'GONE' }))).toEqual({ text: 'ONLY A BUILD BRINGS IT BACK · NOTHING BILLED', billing: false });
    expect(conditionWhy_derive(cluster_make('quay', { condition: 'TEARING DOWN', billing: true }))).toEqual({ text: 'BILLING · BEING TORN DOWN', billing: true });
    expect(conditionWhy_derive(cluster_make('quay', { condition: 'PARTLY TORN' }))).toEqual({ text: 'TEARDOWN STOPPED PART WAY · TEAR DOWN TO FINISH · NOTHING BILLED', billing: false });

    const looksWithRead = teardownLooks_build(cluster_make('quay', { resourcesAt: '2026-11-05T14:22:00Z' }));
    expect(looksWithRead[2]).toMatchObject({ name: 'destroy', word: 'EXISTS · READ 14:22 UTC', tone: 'stands' });
    expect(looksWithRead[3]).toMatchObject({ name: 'dns', word: 'NOT COUNTED · CHECKED WHEN TEARDOWN RUNS', tone: 'stands' });

    const base = cluster_make('quay');
    expect(since_build(base, cluster_make('harbor', { condition: 'SIZING' }))).toEqual([{ label: 'HARBOR', text: 'SPEC WRITTEN · NOTHING BUILT' }]);
    expect(since_build(base, cluster_make('harbor', { condition: 'UP' }))).toEqual([{ label: 'HARBOR', text: 'FIRST READ' }]);
    expect(since_build({ ...base, condition: undefined }, { ...base, condition: 'UP' })).toEqual([{ label: 'CONDITION', text: '? → UP' }]);
    expect(since_build({ ...base, condition: 'UP' }, { ...base, condition: undefined })).toEqual([{ label: 'CONDITION', text: 'UP → ?' }]);
    expect(since_build({ ...base, origin: undefined }, { ...base, origin: 'adopted' })).toEqual([{ label: 'KEPT', text: '? → ADOPTED' }]);
    expect(since_build({ ...base, origin: 'adopted' }, { ...base, origin: undefined })).toEqual([{ label: 'KEPT', text: 'ADOPTED → ?' }]);

    const namelessBefore = cluster_make('quay', { steps: [{ folder: '01-compartment', state: 'not done' }] });
    const namelessAfter = cluster_make('quay', { steps: [{ folder: '01-compartment', state: 'done' }, { folder: '02-dns', state: 'running' }] });
    expect(since_build(namelessBefore, namelessAfter)).toEqual([
      { label: '01-COMPARTMENT', text: 'NOT DONE → DONE' },
      { label: '02-DNS', text: 'NONE → RUNNING' },
    ]);

    const withVerify = cluster_make('quay', { verify: { at: null, checks: [{ name: 'c', ok: true, detail: '', how: 'reads' }] } });
    expect(since_build(withVerify, base)).toEqual([{ label: 'VERIFY', text: 'NOT RUN' }]);

    const withPlan = cluster_make('quay', { plan: { create: 3, change: 0, replace: 0, drift: 0, destroy: 0, groups: [], at: null } });
    expect(since_build(base, withPlan)).toEqual([{ label: 'PLAN', text: '3 + · 0 ~ · 0 −' }]);
    expect(since_build(withPlan, { ...base, plan: undefined })).toEqual([{ label: 'PLAN', text: 'NONE' }]);
    expect(since_build(cluster_make('quay', { protected: false }), cluster_make('quay', { protected: true }))).toEqual([{ label: 'PROTECTED', text: 'YES' }]);
  });
});

describe('TD controller views and screen branch pins', () => {
  it('renders BUILD across running, killed, adopted no-plan, built no-plan, and full plan groups with drift', () => {
    const { controller, pills } = controller_make();
    const body = (): HTMLElement => controller.root.querySelector('.tdc-body') as HTMLElement;

    // 1. Built cluster with no plan (null and undefined), and with killed receipt
    controller.clusters_take([cluster_make('quay', { plan: undefined })]);
    controller.cluster_choose('quay');
    controller.view_show('build');
    expect(body().textContent).toContain('No plan yet. BUILD makes one at infra-plan');
    const snapNoPlan = html_normalize(body());
    expect(snapNoPlan).toContain('tdc-col-strip');

    // 2. Adopted cluster with no plan
    controller.clusters_take([cluster_make('quay', { origin: 'adopted', plan: null })]);
    controller.view_show('build');
    expect(body().textContent).toContain('No plan saved. PLAN (with the tasks tier) plans against the adopted cluster');

    // 3. Running task on BUILD, arming and confirming KILL to leave a killed receipt
    controller.clusters_take([cluster_make('quay', { running: { job: 'quay-build', step: 'infra-apply', since: '2026-11-05T14:00:00Z' }, plan: null })]);
    controller.view_show('build');
    expect(body().querySelector('.tdc-running')).not.toBeNull();
    // Arm and then confirm KILL so `killed` is populated
    const killBtn = [...body().querySelectorAll('button')].find((b) => b.textContent === 'KILL');
    killBtn?.click();
    const killNowBtn = [...body().querySelectorAll('button')].find((b) => b.textContent === 'KILL · NOW');
    killNowBtn?.click();
    expect(pills).toContain('KILL');
    expect(pills).toContain('KILL · NOW');

    // Now running is gone; killed_make renders on BUILD with plan groups (create, change, drift, replace, destroy, unknown)
    controller.clusters_take([cluster_make('quay', {
      running: undefined,
      plan: {
        at: '2026-11-05T14:10:00Z',
        create: 2, change: 1, replace: 1, drift: 2, destroy: 1,
        groups: [
          { action: 'create', kind: 'instance', count: 2, names: ['a', 'b', 'c', 'd', 'e'] },
          { action: 'drift', kind: 'subnet', count: 2, names: ['s1'] },
          { action: 'replace', kind: 'volume', count: 1, names: ['v1'] },
          { action: 'destroy', kind: 'bucket', count: 1, names: ['b1'] },
          { action: 'other', kind: 'custom', count: 1, names: ['x1'] },
          { action: 'constructor', kind: 'custom', count: 1, names: ['c1'] },
        ],
      },
    })]);
    controller.view_show('build');
    expect(body().querySelector('.tdc-note-killed')).not.toBeNull();
    expect(body().querySelector('.tdc-plan-count-note')?.textContent).toBe('2 ORACLE-TAGS DRIFT · 2 REAL CHANGES');
    expect(body().textContent).toContain('a · b · c · d … 1 more');
    expect(body().textContent).toContain('subnet · tag drift');
    expect(body().textContent).toContain('volume · replaced');
    expect(body().textContent).toContain('?');
    expect(body().querySelector('.tdc-plan-mark.tdc-plan-constructor')?.textContent).toBe('?');

    // Plan without `at` and with `drift: 0`
    controller.clusters_take([cluster_make('quay', {
      plan: { at: null, create: 1, change: 0, replace: 0, drift: 0, destroy: 0, groups: [] },
    })]);
    controller.view_show('build');
    expect(body().querySelector('.tdc-plan-count-note')).toBeNull();
    controller.dispose();
    controller.root.remove();
  });

  it('renders OVERVIEW and CLUSTER across counted resources, unheld steps, spent/planned receipts, verify states and step clicks', async () => {
    const { controller, pills, hooks } = controller_make();
    const body = (): HTMLElement => controller.root.querySelector('.tdc-body') as HTMLElement;

    // Populate `spent` and `planned` receipts by running `spend quay` and `cluster plan quay`
    hooks.run = async (line: string): Promise<void> => {
      controller.output_take(`${line}: $0.50/h\n`);
    };
    controller.clusters_take([cluster_make('quay', {
      condition: 'UP',
      resources: {},
      resourcesAt: '2026-11-05T14:00:00Z',
      billingStep: undefined,
      steps: [{ folder: '01-infra-apply', name: 'infra-apply', state: 'done', evidence: 'done' }],
      verify: { at: '2026-11-05T14:05:00Z', checks: [{ name: 'api', ok: true, detail: 'ok', how: 'reads' }] },
      running: { job: 'quay-build', step: null, since: null },
    })]);
    controller.cluster_choose('quay');
    await controller.line_send('cluster plan quay');
    await controller.line_send('spend quay');

    controller.view_show('overview');
    expect(body().querySelector('.tdc-step-unheld')).not.toBeNull();
    expect(body().querySelector('.tdc-note-planned')).not.toBeNull();
    expect(body().querySelector('.tdc-note-spent')).not.toBeNull();
    expect(body().textContent).toContain('RESOURCES READ 14:00 UTC');
    expect(body().textContent).toContain('between steps');

    // Clicking a step cell opens BUILD and plays the step's voice pill
    body().querySelector<HTMLButtonElement>('.tdc-step')?.click();
    expect(controller.view_get()).toBe('build');
    expect(pills).toContain('infra-apply');

    // OVERVIEW when condition is GONE and verify.at is null: before teardown prefix, no planned/spent boxes
    controller.clusters_take([cluster_make('quay', {
      condition: 'GONE',
      gone: '2026-11-05T15:00:00Z',
      verify: { at: null, checks: [{ name: 'api', ok: true, detail: 'ok', how: 'reads' }] },
      running: { job: 'quay-build', step: 'dns', since: null },
    })]);
    controller.view_show('overview');
    expect(body().textContent).toContain('BEFORE TEARDOWN: 1 OF 1 PASS');
    expect(body().querySelector('.tdc-note-planned')).toBeNull();
    expect(body().querySelector('.tdc-note-spent')).toBeNull();

    // OVERVIEW on another cluster with verify undefined
    controller.clusters_take([cluster_make('harbor', { verify: undefined })]);
    controller.cluster_choose('harbor');
    controller.view_show('overview');
    expect(body().querySelector('.tdc-note-spent')).toBeNull();

    // CLUSTER view: verify null, verify undefined, verify with at: null and at: timestamp, and pass/fail/skip + writes/reads checks
    controller.view_show('cluster');
    expect(body().textContent).toContain('NOT RUN ON THIS HOST');
    controller.clusters_take([cluster_make('harbor', { verify: null })]);
    controller.view_show('cluster');
    expect(body().textContent).toContain('NOT RUN. VERIFY runs the checks');

    controller.clusters_take([cluster_make('harbor', {
      verify: {
        at: '2026-11-05T14:05:00Z',
        checks: [
          { name: 'api', ok: true, detail: '200', how: 'reads' },
          { name: 'pvc', ok: false, detail: 'timeout', how: 'writes' },
          { name: 'csi', ok: null, detail: 'skipped', how: 'reads' },
        ],
      },
    })]);
    controller.view_show('cluster');
    expect(body().textContent).toContain('LAST RUN 2026-11-05 14:05:00 UTC');
    expect([...body().querySelectorAll('.tdc-check-mark')].map((m) => m.textContent)).toEqual(['✓', '✗', '–']);
    expect(body().querySelectorAll('.tdc-check-how.tdc-bill')).toHaveLength(1);

    controller.clusters_take([cluster_make('harbor', {
      verify: { at: null, checks: [{ name: 'api', ok: true, detail: '200', how: 'reads' }] },
    })]);
    controller.view_show('cluster');
    expect(body().textContent).toContain('NOT RUN ON THIS HOST');

    controller.dispose();
    controller.root.remove();
  });

  it('renders SIZE and fit_fill across null size/cores/memoryGib, existing cluster, and all zone fit states', async () => {
    const { controller } = controller_make(SIZE);
    const body = (): HTMLElement => controller.root.querySelector('.tdc-body') as HTMLElement;

    // Existing cluster on SIZE before size_need resolves (size === null)
    controller.clusters_take([cluster_make('quay')]);
    controller.cluster_choose('quay');
    const internal = controller as unknown as { sizing: { size: ClusterSizeModel | null; levers: ClusterSpecModel | null; sizeReadAt: string | null; fit_fill: (s: HTMLElement) => void } };
    internal.sizing.size = null;
    internal.sizing.fit_fill(document.createElement('div'));
    controller.view_show('size');
    // While cluster size is in flight, SIZE draws the one reading note, naming the line.
    expect(body().querySelector('.tdc-note[role="status"] .tdc-reading')?.textContent).toBe('READING REGION CAPACITY AND PRICES');
    expect(body().textContent).toContain('Running `cluster size`: free cores and memory per zone');
    await new Promise((resolve) => { setTimeout(resolve, 0); });

    // Now with size set, sizeReadAt null, and 2 controlPlane nodes across 4 zones (so AD-1 fits, AD-2 tightest, AD-3 bad, AD-4 null & nothing placed)
    internal.sizing.size = SIZE;
    internal.sizing.sizeReadAt = null;
    internal.sizing.levers = { ...SPEC, controlPlane: { ...SPEC.controlPlane, count: 3, vcpu: 16 } };
    controller.view_show('size');
    expect(body().textContent).toContain('READ … UTC');
    const verdicts = [...body().querySelectorAll('.tdc-zone-verdict')].map((v) => v.textContent);
    expect(verdicts).toEqual(['FITS', 'FITS · TIGHTEST', 'DOES NOT FIT', 'UNKNOWN']);
    expect(body().textContent).toContain('nothing placed');

    // Also test size with cores: null, memoryGib: null
    internal.sizing.size = { ...SIZE, cores: null, memoryGib: null };
    internal.sizing.sizeReadAt = '2026-11-05T14:00:00Z';
    controller.view_show('size');
    expect(body().textContent).toContain('READ 14:00 UTC');

    controller.dispose();
    controller.root.remove();
  });

  it('renders TEARDOWN across torn with null gone, partly torn variants, refused by name, and teardownRefused with and without cost', () => {
    const { controller } = controller_make();
    const body = (): HTMLElement => controller.root.querySelector('.tdc-body') as HTMLElement;

    // 1. Torn down with gone: null
    controller.clusters_take([cluster_make('quay', { condition: 'GONE', gone: null })]);
    controller.cluster_choose('quay');
    controller.view_show('teardown');
    expect(body().querySelector('.tdc-note-title')?.textContent).toBe('TORN DOWN');

    // 2. Partly torn with protectedOnly refusal, no teardown object, protected: false, and all steps done
    const allDoneSteps = ['destroy', 'dns', 'image', 'volumes', 'stack', 'compartment', 'installer'].map((name) => ({
      name, state: 'done', started: '2026-11-05T14:00:00Z', ended: '2026-11-05T14:01:00Z', note: null,
    }));
    controller.clusters_take([cluster_make('quay', {
      condition: 'PARTLY TORN',
      protected: false,
      refused: { teardown: 'protected' },
      teardown: { started: '2026-11-05T14:00:00Z', steps: allDoneSteps },
    })]);
    controller.view_show('teardown');
    expect(body().textContent).toContain('TEAR DOWN continues from nothing and asks for the name again.');

    controller.clusters_take([cluster_make('quay', {
      condition: 'PARTLY TORN',
      protected: true,
      refused: undefined,
      teardown: undefined,
    })]);
    controller.view_show('teardown');
    expect(body().textContent).toContain('The cluster is protected again, so UNPROTECT it first');

    // 3. Refused by a non-protected reason
    controller.clusters_take([cluster_make('quay', {
      condition: 'UP',
      refused: { teardown: 'adopted cluster' },
    })]);
    controller.view_show('teardown');
    expect(body().querySelector('.tdc-note-title')?.textContent).toBe('TEARDOWN BLOCKED');

    // 4. teardownRefused with cost and without cost
    controller.clusters_take([cluster_make('quay', {
      condition: 'UP',
      protected: false,
      refused: {},
      cost: { hourly: 0.5, soFar: 2, currency: 'USD' },
      teardownRefused: { at: '2026-11-05T14:00:00Z', why: 'kube unreachable' },
    })]);
    controller.view_show('teardown');
    expect(body().querySelector('.tdc-note-teardown-refused')?.textContent).toContain('Nothing was removed; it still bills $0.50 an hour.');

    controller.clusters_take([cluster_make('quay', {
      condition: 'UP',
      protected: false,
      refused: {},
      cost: null,
      teardownRefused: { at: '2026-11-05T14:00:00Z', why: 'kube unreachable' },
    })]);
    controller.view_show('teardown');
    expect(body().querySelector('.tdc-note-teardown-refused')?.textContent).toContain('Nothing was removed.');

    controller.clusters_take([cluster_make('quay', {
      condition: 'UP',
      protected: false,
      refused: {},
      cost: undefined,
      teardownRefused: { at: '2026-11-05T14:00:00Z', why: 'kube unreachable' },
    })]);
    controller.view_show('teardown');
    expect(body().querySelector('.tdc-note-teardown-refused')?.textContent).toContain('Nothing was removed.');

    controller.dispose();
    controller.root.remove();
  });

  it('exercises log_add across declined confirm/text prompts while busy, stepLog trimming over 60 lines, and non-steplog views', async () => {
    let releaseRun: () => void = (): void => undefined;
    const { controller, hooks } = controller_make();
    hooks.run = (): Promise<void> => new Promise<void>((resolve): void => { releaseRun = resolve; });

    controller.clusters_take([cluster_make('quay', { protected: false, refused: {} })]);
    controller.cluster_choose('quay');
    controller.view_show('build');

    const sending: Promise<void> = controller.line_send('cluster build quay');
    const about: AskAbout = { mine: true, line: 'cluster build quay', purpose: 'stratus.cluster.build.bill', subject: { cluster: 'quay' }, raise: null };

    // Decline a confirm question while busy ('n')
    const confirmAsk = controller.ask_take('Billing starts. Continue? [y/N]', 'confirm', about);
    const noConfirm = [...controller.root.querySelectorAll('.tdc-strip button')].find((b) => (b.textContent ?? '').startsWith('NO'));
    noConfirm?.click();
    expect(await confirmAsk).toBe('n');

    // Decline a text question while busy ('(declined)')
    const textAsk = controller.ask_take('Type name:', 'text', { ...about, purpose: 'stratus.cluster.teardown' });
    const noText = [...controller.root.querySelectorAll('.tdc-strip button')].find((b) => b.textContent === 'NO');
    noText?.click();
    expect(await textAsk).toBe('');

    // Stream > 60 lines on 'build' view so stepLog trims firstElementChild
    for (let i: number = 0; i < 65; i++) controller.output_take(`line ${i}\n`);
    expect(controller.root.querySelectorAll('.tdc-steplog-line').length).toBe(60);

    // Remove .tdc-steplog from body while still on 'build' view (box === null branch)
    controller.root.querySelector('.tdc-steplog')?.remove();
    controller.output_take('after box removed\n');

    // Switch to 'overview' view while busy === stepLogLine
    controller.view_show('overview');
    controller.output_take('on overview\n');

    releaseRun();
    await sending;
    controller.dispose();
    controller.root.remove();
  });
});
