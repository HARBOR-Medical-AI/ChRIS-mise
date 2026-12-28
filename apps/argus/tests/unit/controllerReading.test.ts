/**
 * @jest-environment jsdom
 */
/**
 * @file The reading states on the OpenShift route: what the TD controller and
 * the VM controller say while a read they wait on is in flight. One note
 * (`readingNote_make`) for every one of them: the controller's first read of
 * the clusters, a line sent and the clusters read again after it, `cluster
 * size` and a family's re-read on SIZE, and the VM controller's READING THE
 * TENANCY.
 */
import { describe, it, expect, jest } from '@jest/globals';
import { ACTIVITY_STALE_MS, CLUSTER_TEARDOWN_STEPS, type ClusterSizeModel, type ClusterSpecModel, type ClusterSummary } from '@fnndsc/menu';
import type { ControllerHooks } from '../../src/features/controller/hooks.js';
import { readingSaid_derive } from '../../src/features/controller/model.js';
import { TdController } from '../../src/features/controller/screen.js';
import { aliveClock } from '../../src/lcars/alive.js';
import { readingNote_make } from '../../src/features/takeover/sections.js';
import { readingTransient_make } from '../../src/features/vm/machines.js';

const SPEC: ClusterSpecModel = {
  family: 'E5',
  controlPlane: { count: 3, vcpu: 8, ramGib: 24, bootGib: 200, bootTier: 'ultra' },
  workers: { count: 0, vcpu: 8, ramGib: 32, bootGib: 120, bootTier: 'balanced' },
  chris: { dataGib: 20, databaseGib: 5, queueGib: 1 },
};

const SIZE: ClusterSizeModel = {
  region: 'us-ashburn-1', family: 'E5', families: ['E5', 'E4'], vcpuPerCore: 2, cores: null, memoryGib: null,
  zones: [{ zone: 'AD-1', coresFree: 100, memoryFree: 1000 }], price: { vcpuHour: 0.015, gibHour: 0.002, currency: 'USD' }, services: null, start: SPEC, baseDomain: 'oci.example.org',
};

const cluster_make = (name: string): ClusterSummary => ({
  name, path: `/net/oci/fnndsc-bch/clusters/${name}`, cluster: `${name}.oci.example.org`, lastDone: null,
  steps: [{ folder: '01-infra-apply', state: 'not done', name: 'infra-apply', evidence: 'not run yet' }],
  resources: null, cost: null, condition: 'SIZING', billing: false, origin: 'built', protected: true,
  refused: {}, region: 'us-ashburn-1', compartment: null, gone: null,
  spec: SPEC, next: 'infra-apply', billingStep: 'infra-apply', running: null, plan: null, verify: null, asking: null,
});

/** A promise and the hand that settles it. */
interface Gate<T> {
  promise: Promise<T>;
  open: (value: T) => void;
}

/**
 * A gate: a read held in flight until the test opens it.
 *
 * @returns The gate.
 */
function gate_make<T>(): Gate<T> {
  let open: (value: T) => void = (): void => undefined;
  const promise: Promise<T> = new Promise((resolve: (value: T) => void): void => { open = resolve; });
  return { promise, open };
}

const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

/** The reading note's title in a root, or null when none stands. */
const readingTitle = (root: HTMLElement): string | null => root.querySelector('.tdc-note[role="status"] .tdc-note-title.tdc-reading')?.textContent ?? null;

/** The header's reading row, or null. */
const headReading = (root: HTMLElement): string | null => root.querySelector('.tdc-since-reading')?.textContent ?? null;

describe('what is read, said', () => {
  it('names the first read, a line that reads, a line that waits, and the read after a line; nothing while a build is drawn', () => {
    expect(readingSaid_derive({ opening: true, busy: null, reading: null })?.title).toBe('READING THE TENANCY');
    expect(readingSaid_derive({ opening: false, busy: 'cluster quay', reading: null })).toMatchObject({ title: 'READING · cluster quay', word: 'READING', line: 'cluster quay' });
    expect(readingSaid_derive({ opening: false, busy: 'spend quay', reading: null })?.word).toBe('READING');
    expect(readingSaid_derive({ opening: false, busy: 'cluster plan quay', reading: null })).toMatchObject({ title: 'WAITING · cluster plan quay', word: 'WAITING' });
    expect(readingSaid_derive({ opening: false, busy: 'cluster new quay --workers 2x8/32', reading: null })?.word).toBe('WAITING');
    expect(readingSaid_derive({ opening: false, busy: null, reading: 'cluster plan quay' })).toMatchObject({ title: 'READING THE CLUSTERS AGAIN', line: 'the clusters again, after cluster plan quay' });
    for (const followed of ['cluster build quay', 'cluster teardown quay', 'play ~/tenant.mise --param NAME=quay', 'wait quay-build', 'kill quay-build']) {
      expect(readingSaid_derive({ opening: false, busy: followed, reading: null })).toBeNull();
    }
    expect(readingSaid_derive({ opening: false, busy: null, reading: null })).toBeNull();
  });

  it('draws one note, a polite live region, the VM controller\'s READING THE TENANCY among them', () => {
    const note: HTMLElement = readingNote_make('READING X', 'x: y');
    expect(note.className).toBe('tdc-note');
    expect(note.getAttribute('role')).toBe('status');
    expect(note.getAttribute('aria-live')).toBe('polite');
    expect([...note.children].map((child: Element): string => child.className)).toEqual(['tdc-note-title tdc-reading', 'tdc-prose tdc-quiet']);
    const [pane] = readingTransient_make();
    expect(readingTitle(pane as HTMLElement)).toBe('READING THE TENANCY');
    expect((pane as HTMLElement).querySelector('.tdc-note')?.outerHTML).toBe(readingNote_make('READING THE TENANCY', (pane as HTMLElement).querySelector('.tdc-prose')?.textContent ?? '').outerHTML);
  });
});

describe('the TD controller while it reads', () => {
  /**
   * A controller whose reads the test holds open.
   *
   * @param size - How `cluster size` answers, by family.
   * @returns The controller and the gates.
   */
  function controller_make(size: (family?: string) => Promise<ClusterSizeModel | null>): { controller: TdController; run: Gate<boolean>[]; refresh: Gate<void>[] } {
    const run: Gate<boolean>[] = [];
    const refresh: Gate<void>[] = [];
    const hooks: ControllerHooks = {
      run: (): Promise<boolean> => { const one: Gate<boolean> = gate_make<boolean>(); run.push(one); return one.promise; },
      refresh: (): Promise<void> => { const one: Gate<void> = gate_make<void>(); refresh.push(one); return one.promise; },
      chris_read: async (): Promise<null> => null,
      size_read: size,
      stop: (): void => undefined,
      leave: (): void => undefined,
      manage_is: (): boolean | null => true,
      elevate_ask: null,
      voice: { pill: (): void => undefined, cue: (): void => undefined },
    };
    const controller: TdController = new TdController(hooks);
    document.body.append(controller.root);
    return { controller, run, refresh };
  }

  it('opens on the read of the clusters, never on NO CLUSTER CHOSEN, until they arrive', () => {
    const { controller } = controller_make(async (): Promise<ClusterSizeModel> => SIZE);
    const body: HTMLElement = controller.root.querySelector('.tdc-body') as HTMLElement;
    expect(body.dataset['view']).toBe('reading');
    expect(readingTitle(body)).toBe('READING THE TENANCY');
    expect(body.textContent).not.toContain('NO CLUSTER CHOSEN');
    expect(headReading(controller.root)).toBe('cluster status');
    controller.clusters_take([cluster_make('quay')]);
    expect(readingTitle(body)).toBeNull();
    expect(body.dataset['view']).toBe('overview');
    controller.dispose(); controller.root.remove();
  });

  it('says a line in flight, then the clusters read again after it, at the head of the view and in the header', async () => {
    const { controller, run, refresh } = controller_make(async (): Promise<ClusterSizeModel> => SIZE);
    controller.clusters_take([cluster_make('quay')]);
    controller.cluster_choose('quay');
    const body: HTMLElement = controller.root.querySelector('.tdc-body') as HTMLElement;
    const sending: Promise<void> = controller.line_send('cluster plan quay');
    expect(readingTitle(body)).toBe('WAITING · cluster plan quay');
    // At the head of the view's first section, under its title.
    expect(body.querySelector('section')?.children[1]?.getAttribute('role')).toBe('status');
    expect(headReading(controller.root)).toBe('cluster plan quay');
    run[0]?.open(true);
    await flush();
    expect(readingTitle(body)).toBe('READING THE CLUSTERS AGAIN');
    expect(headReading(controller.root)).toBe('the clusters again, after cluster plan quay');
    refresh[0]?.open();
    await sending;
    expect(readingTitle(body)).toBeNull();
    expect(headReading(controller.root)).toBeNull();
    controller.dispose(); controller.root.remove();
  });

  it('a build is drawn as it runs, never covered by a note', async () => {
    const { controller, run, refresh } = controller_make(async (): Promise<ClusterSizeModel> => SIZE);
    controller.clusters_take([cluster_make('quay')]);
    controller.cluster_choose('quay');
    const sending: Promise<void> = controller.line_send('cluster build quay');
    expect(readingTitle(controller.root.querySelector('.tdc-body') as HTMLElement)).toBeNull();
    run[0]?.open(true);
    await flush();
    refresh[0]?.open();
    await sending;
    controller.dispose(); controller.root.remove();
  });

  it('SIZE reads what a cluster is sized against, and a family pressed reads again: fit and cost wait, BUILD is held', async () => {
    const reads: Gate<ClusterSizeModel | null>[] = [];
    const { controller } = controller_make((): Promise<ClusterSizeModel | null> => { const one: Gate<ClusterSizeModel | null> = gate_make<ClusterSizeModel | null>(); reads.push(one); return one.promise; });
    controller.cluster_choose('', true);
    const body: HTMLElement = controller.root.querySelector('.tdc-body') as HTMLElement;
    expect(readingTitle(body)).toBe('READING REGION CAPACITY AND PRICES');
    expect(headReading(controller.root)).toBe('cluster size');
    reads[0]?.open(SIZE);
    await flush();
    expect(readingTitle(body)).toBeNull();
    expect(body.querySelectorAll('.tdc-zone').length).toBe(1);
    expect(body.querySelector('.tdc-cost-rows')).not.toBeNull();
    // E4 pressed: its read in flight, the E5 fit and price are not drawn as E4's.
    [...body.querySelectorAll<HTMLButtonElement>('.tdc-family')].find((pill: HTMLButtonElement): boolean => pill.textContent === 'E4')?.click();
    expect(reads.length).toBe(2);
    expect(body.querySelectorAll('.tdc-zone').length).toBe(0);
    expect(body.querySelector('.tdc-cost-rows')).toBeNull();
    expect(body.querySelectorAll('.tdc-note[role="status"]').length).toBe(2);
    expect(body.querySelector('.tdc-col-fit .tdc-section-aside')?.textContent).toBe('FROM us-ashburn-1 · READING');
    expect(body.ownerDocument.querySelector('.takeover-actions .tdc-pill-bill')?.textContent).toBe('BUILD · READING');
    expect(headReading(controller.root)).toBe('cluster size --family E4');
    reads[1]?.open({ ...SIZE, family: 'E4' });
    await flush();
    expect(readingTitle(body)).toBeNull();
    expect(body.querySelectorAll('.tdc-zone').length).toBe(1);
    controller.dispose(); controller.root.remove();
  });

  it('a cluster size that answers nothing is said, and SIZE asks again', async () => {
    let asked: number = 0;
    const { controller } = controller_make(async (): Promise<ClusterSizeModel | null> => { asked++; return asked === 1 ? null : SIZE; });
    controller.cluster_choose('', true);
    await flush();
    const body: HTMLElement = controller.root.querySelector('.tdc-body') as HTMLElement;
    expect(body.querySelector('.tdc-note-refused .tdc-note-title')?.textContent).toBe('NOT READ');
    controller.view_show('size');
    await flush();
    expect(asked).toBe(2);
    expect(body.querySelector('.tdc-note-refused')).toBeNull();
    expect(body.querySelectorAll('.tdc-zone').length).toBe(1);
    controller.dispose(); controller.root.remove();
  });
});

describe('a followed teardown that ends', () => {
  const teardown = (states: Record<string, string>, since: string): NonNullable<ClusterSummary['teardown']> => ({
    started: since,
    steps: CLUSTER_TEARDOWN_STEPS.map((name: string) => ({ name, state: states[name] ?? 'not done', started: states[name] === undefined ? null : since, ended: states[name] === 'done' ? new Date().toISOString() : null, note: null, waiting: states[name] === 'running' ? 'Resource Manager destroy job in progress' : null })),
  });
  const rows = (root: HTMLElement): string[] => [...root.querySelectorAll<HTMLElement>('.tdc-teardown-step')].map((row: HTMLElement): string => `${row.dataset['alive'] ?? ''}:${row.querySelector('.alive-word')?.textContent ?? ''}`);
  const hooks_make = (run: Gate<boolean>[], counts: { stops: number; reads: number }): ControllerHooks => ({
    run: (): Promise<boolean> => { const one: Gate<boolean> = gate_make<boolean>(); run.push(one); return one.promise; },
    refresh: async (): Promise<void> => { counts.reads++; },
    chris_read: async (): Promise<null> => null,
    size_read: async (): Promise<null> => null,
    stop: (): void => { counts.stops++; run.at(-1)?.open(true); },
    leave: (): void => undefined,
    manage_is: (): boolean | null => true,
    elevate_ask: null,
    voice: { pill: (): void => undefined, cue: (): void => undefined },
  });

  it('is drawn GONE within seconds when its line never comes back: the follow is stopped, the clusters read again, nothing reloaded', async () => {
    // The page clock is one for the page: stopped with nothing on it, so it starts again on the fake timers.
    document.body.replaceChildren();
    aliveClock.clock_tick();
    jest.useFakeTimers({ now: Date.parse('2026-12-19T03:23:00Z') });
    const run: Gate<boolean>[] = [];
    const counts = { stops: 0, reads: 0 };
    const controller: TdController = new TdController(hooks_make(run, counts));
    document.body.append(controller.root);
    const since: string = new Date().toISOString();
    const tearing: ClusterSummary = { ...cluster_make('blt'), condition: 'TEARING DOWN', protected: false, running: { job: 'blt-teardown', step: 'destroy', since }, teardown: teardown({ mount: 'done', workers: 'done', destroy: 'running' }, since) };
    controller.clusters_take([tearing]);
    controller.cluster_choose('blt');
    controller.view_show('teardown');
    void controller.line_send('wait blt-teardown');
    controller.cluster_take(tearing);
    const body: HTMLElement = controller.root.querySelector('.tdc-body') as HTMLElement;
    expect(rows(body).slice(0, 3)).toEqual(['done:REMOVED', 'done:REMOVED', 'running:REMOVING']);
    await jest.advanceTimersByTimeAsync(1000);
    // The task ends: the record says GONE, every step done, and the line that follows it never comes back.
    const steps: Record<string, string> = Object.fromEntries(CLUSTER_TEARDOWN_STEPS.map((name: string): [string, string] => [name, 'done']));
    controller.cluster_take({ ...cluster_make('blt'), condition: 'GONE', gone: new Date().toISOString(), protected: false, running: null, teardown: teardown(steps, since) });
    expect(rows(body).every((row: string): boolean => row === 'done:REMOVED')).toBe(true);
    expect(body.querySelector('.tdc-running')).toBeNull();
    // Within a few seconds the follow is stopped, the line returns, and the clusters are read again.
    await jest.advanceTimersByTimeAsync(6000);
    expect(counts.stops).toBe(1);
    expect(counts.reads).toBeGreaterThan(0);
    expect(controller.root.textContent).not.toContain('STOP FOLLOWING');
    controller.dispose(); controller.root.remove();
    jest.useRealTimers();
  });

  it('reads LAST HEARD, never RUNNING, when the followed task says nothing for three minutes; SINCE stops counting', async () => {
    // The page clock is one for the page: stopped with nothing on it, so it starts again on the fake timers.
    document.body.replaceChildren();
    aliveClock.clock_tick();
    jest.useFakeTimers({ now: Date.parse('2026-12-19T03:23:00Z') });
    const controller: TdController = new TdController(hooks_make([], { stops: 0, reads: 0 }));
    document.body.append(controller.root);
    const since: string = new Date().toISOString();
    const tearing: ClusterSummary = { ...cluster_make('blt'), condition: 'TEARING DOWN', protected: false, running: { job: 'blt-teardown', step: 'destroy', since }, teardown: teardown({ destroy: 'running' }, since) };
    controller.clusters_take([tearing]);
    controller.cluster_choose('blt');
    controller.view_show('teardown');
    void controller.line_send('wait blt-teardown');
    const body: HTMLElement = controller.root.querySelector('.tdc-body') as HTMLElement;
    await jest.advanceTimersByTimeAsync(ACTIVITY_STALE_MS + 1000);
    const removing: HTMLElement = body.querySelectorAll<HTMLElement>('.tdc-teardown-step')[2] as HTMLElement;
    expect([removing.dataset['alive'], removing.querySelector('.alive-word')?.textContent, removing.querySelector('.alive-clock')?.textContent]).toEqual(['stale', 'LAST HEARD REMOVING', '3 MIN AGO']);
    const sinceValue: HTMLElement = body.querySelector('.tdc-running .alive-value') as HTMLElement;
    expect([sinceValue.dataset['alive'], sinceValue.querySelector('.alive-clock')?.textContent]).toEqual(['stale', '3 MIN AGO']);
    controller.dispose(); controller.root.remove();
    jest.useRealTimers();
  });

  it('draws the image copy\'s count on the iso tile and the BUILD pill, and never LAST HEARD while its reports arrive', async () => {
    document.body.replaceChildren();
    aliveClock.clock_tick();
    jest.useFakeTimers({ now: Date.parse('2026-12-19T14:00:00Z') });
    const controller: TdController = new TdController(hooks_make([], { stops: 0, reads: 0 }));
    document.body.append(controller.root);
    const since: string = new Date().toISOString();
    const copying = (megabytes: number): ClusterSummary => ({
      ...cluster_make('blt'), condition: 'BUILDING', running: { job: 'blt-build', step: 'iso', since },
      steps: [{ folder: '04-iso', state: 'running', name: 'iso', evidence: 'not run yet', started: since, waiting: `${String(megabytes)} of 1,100 MB · 270 KB/s`, progress: { current: megabytes, total: 1100, unit: 'MB' } }],
    });
    controller.clusters_take([copying(0)]);
    controller.cluster_choose('blt');
    const tile = (): HTMLElement => controller.root.querySelector('.tdc-step') as HTMLElement;
    const pill = (): HTMLElement => controller.root.querySelector('.alive-pill') as HTMLElement;
    // A report a minute, each one an event: ten minutes on, the tile still breathes and says how far.
    for (let minute: number = 1; minute <= 10; minute++) {
      await jest.advanceTimersByTimeAsync(60_000);
      controller.cluster_take({ ...copying(minute * 16), cost: undefined });
    }
    await jest.advanceTimersByTimeAsync(59_000);
    expect([tile().dataset['alive'], tile().querySelector('.alive-detail')?.textContent]).toEqual(['running', '160 of 1,100 MB · 270 KB/s']);
    expect([pill().dataset['alive'], pill().querySelector('.alive-what')?.textContent, pill().querySelector('.alive-count')?.textContent]).toEqual(['running', 'ISO', '160 OF 1,100 MB']);
    // Silent for the threshold, the one stale rule holds as ever.
    await jest.advanceTimersByTimeAsync(ACTIVITY_STALE_MS);
    expect([tile().dataset['alive'], pill().dataset['alive']]).toEqual(['stale', 'stale']);
    controller.dispose(); controller.root.remove();
    jest.useRealTimers();
  });
});
