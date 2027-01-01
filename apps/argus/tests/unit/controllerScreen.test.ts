/**
 * @jest-environment jsdom
 */
/**
 * @file The TD controller's screen: a pill per cluster and NEW, a pill that
 * sends its line, an event redrawing the condition and the title, the
 * engine's question answered on the strip by a pill or a typed name, the
 * lock and the refusals drawn, and BUILD (a new cluster's one commit) held until the name is a free DNS
 * label.
 */
import { describe, it, expect } from '@jest/globals';
import { CLUSTER_TEARDOWN_STEPS, type ClusterSizeModel, type ClusterSpecModel, type ClusterSummary } from '@fnndsc/menu';
import type { ControllerHooks } from '../../src/features/controller/hooks.js';
import { TdController } from '../../src/features/controller/screen.js';
import { textChunkings_list } from '@fnndsc/menu/ansi';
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
  region: 'us-ashburn-1', family: 'E5', families: ['E5'], vcpuPerCore: 2, cores: null, memoryGib: null,
  zones: [{ zone: 'AD-1', coresFree: 100, memoryFree: 1000 }], price: null, services: null, start: SPEC, baseDomain: 'oci.example.org',
};

/** A controller over hooks that record the lines sent. */
function controller_make(size: ClusterSizeModel = SIZE, manage: boolean | null = true, elevate: ((line: string) => Promise<boolean>) | null = null): { controller: TdController; sent: string[]; cues: string[]; hooks: ControllerHooks } {
  const sent: string[] = [];
  const cues: string[] = [];
  const hooks: ControllerHooks = {
    run: async (line: string): Promise<void> => { sent.push(line); },
    refresh: async (): Promise<void> => undefined,
    chris_read: async (): Promise<null> => null,
    size_read: async (): Promise<ClusterSizeModel> => size,
    stop: (): void => { sent.push('<stop>'); },
    leave: (): void => { sent.push('<leave>'); },
    manage_is: (): boolean | null => manage,
    elevate_ask: elevate,
    voice: { pill: (): void => undefined, cue: (name: string): void => { cues.push(name); } },
  };
  const controller: TdController = new TdController(hooks);
  document.body.append(controller.root);
  return { controller, sent, cues, hooks };
}

const button_named = (root: HTMLElement, text: string): HTMLButtonElement | undefined =>
  [...root.querySelectorAll('button')].find((button: HTMLButtonElement): boolean => (button.textContent ?? '').trim() === text);

const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

describe('the TD controller screen', () => {
  it('reads the running line\'s output as one stream: an escape or a CRLF cut across chunks is never words', () => {
    const { controller } = controller_make();
    const text: string = '\x1b[32mdownloading😀\x1b[0m 3 of 9\r\nal\x1b]8;;https://x\x07most\x1b]8;;\x07 there\n';
    for (const chunks of textChunkings_list(text, 21)) {
      const said: string[] = [];
      (controller as unknown as { log_add: (text: string) => void }).log_add = (line: string): void => { said.push(line); };
      for (const chunk of chunks) controller.output_take(chunk);
      expect(said).toEqual(['downloading😀 3 of 9', 'almost there']);
    }
    controller.dispose();
    controller.root.remove();
  });

  it('draws a pill per cluster and NEW, and a pill sends its line', async () => {
    const { controller, sent } = controller_make();
    controller.clusters_take([cluster_make('harbor', { origin: 'adopted', condition: 'UP', billing: true, refused: { build: 'adopted from ~/h', teardown: 'adopted, not built here' } }), cluster_make('quay')]);
    controller.cluster_choose('harbor');
    expect([...controller.root.querySelectorAll('.tdc-cluster')].map((pill) => pill.textContent)).toEqual(['HARBOR', 'QUAY', '+ NEW']);
    expect(controller.root.querySelector('.tdc-chip-class')?.textContent).toBe('ADOPTED · PLANS ONLY');
    expect(controller.root.querySelector('.tdc-condition-why')?.textContent).toBe('BILLING · ADOPTED');
    expect(document.title).toBe('RUNNING · harbor');
    // An adopted cluster's BUILD is drawn and refused, never pressed.
    const build: HTMLButtonElement | undefined = button_named(controller.root, 'BUILD · REFUSED');
    expect(build?.disabled).toBe(true);
    button_named(controller.root, 'PLAN')?.click();
    await flush();
    expect(sent).toEqual(['cluster plan harbor']);
    button_named(controller.root, 'QUAY')?.click();
    await flush();
    expect(sent.at(-1)).toBe('cluster quay');
    expect(controller.cluster_get()?.name).toBe('quay');
    controller.dispose();
    controller.root.remove();
  });

  it('entered as READ, the header says so and BUILD, ADOPT and TEAR DOWN are held with the door as their reason; PLAN and VERIFY stand', async () => {
    const { controller } = controller_make(SIZE, false);
    // A cluster with a step built: PLAN, VERIFY and BUILD are its actions (a spec with nothing built offers BUILD alone).
    controller.clusters_take([cluster_make('quay', { protected: false, refused: {}, steps: [{ folder: '01-infra-apply', state: 'done', name: 'infra-apply', evidence: 'made' }], condition: 'PARTLY BUILT' })]);
    controller.cluster_choose('quay');
    expect(controller.root.querySelector('.tdc-mode .tdc-mode-name')?.textContent).toBe('READ');
    const build: HTMLButtonElement | undefined = button_named(controller.root, 'BUILD · REFUSED');
    expect(build?.disabled).toBe(true);
    expect(build?.title).toContain('refused: entered as READ');
    expect(button_named(controller.root, 'PLAN')?.disabled).toBe(false);
    expect(button_named(controller.root, 'VERIFY')?.disabled).toBe(false);
    controller.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="teardown"]')?.click();
    expect(button_named(controller.root, 'TEAR DOWN · REFUSED')?.title).toContain('cannot check a password');
    // Setting the lock is kept in the tenancy, which READ would keep on this host alone: held too.
    expect(button_named(controller.root, 'PROTECT · REFUSED')?.disabled).toBe(true);
    // Where the lock is kept, and when it was set: this host's alone says how the tenancy comes to keep it.
    controller.cluster_take(cluster_make('quay', { protected: false, refused: {}, lock: { at: '2026-11-05T14:02:00.000Z', kept: false } }));
    expect(controller.root.querySelector('.ss-lock-where')?.textContent).toBe('THIS HOST ONLY · SET 2026-11-05 14:02 UTC (A MANAGE SESSION SAVES IT TO THE TENANCY)');
    // A found cluster's ADOPT is held the same way, by the kernel's reason when it carries one.
    controller.clusters_take([cluster_make('harbor', { origin: 'found', condition: 'UP', billing: true, protected: true, refused: { adopt: 'entered as READ; MANAGE asks your password once' } })]);
    controller.cluster_choose('harbor');
    controller.root.querySelector<HTMLButtonElement>('.takeover-gutter button[data-view="overview"]')?.click();
    expect(button_named(controller.root, 'ADOPT · REFUSED')?.title).toBe('refused: entered as READ; MANAGE asks your password once');
    // With MANAGE, the chip says so and nothing is held by the door.
    const { controller: managed } = controller_make(SIZE, true);
    managed.clusters_take([cluster_make('quay', { protected: false, refused: {} })]);
    managed.cluster_choose('quay');
    expect(managed.root.querySelector('.tdc-mode .tdc-mode-name')?.textContent).toBe('MANAGE');
    expect([...managed.root.querySelectorAll<HTMLButtonElement>('.tdc-pill')].find((pill: HTMLButtonElement): boolean => pill.textContent === 'BUILD')?.disabled).toBe(false);
    controller.dispose(); controller.root.remove(); managed.dispose(); managed.root.remove();
  });

  it('entered as READ with a door, BUILD asks the password first and sends only once MANAGE', async () => {
    const raised: string[] = [];
    const { controller, sent } = controller_make(SIZE, false, async (line: string): Promise<boolean> => { raised.push(line); return true; });
    controller.clusters_take([cluster_make('quay', { protected: false, refused: {} })]);
    controller.cluster_choose('quay');
    // The pill, not the gutter's BUILD seat.
    const build: HTMLButtonElement | undefined = [...controller.root.querySelectorAll<HTMLButtonElement>('.tdc-pill')].find((pill: HTMLButtonElement): boolean => pill.textContent === 'BUILD');
    expect(build?.disabled).toBe(false);
    expect(build?.classList.contains('tdc-pill-asks')).toBe(true);
    build?.click();
    await flush();
    expect(raised).toEqual(['cluster build quay']);
    expect(sent).toEqual(['cluster build quay']);
    controller.dispose();
    controller.root.remove();
  });

  it('redraws from an event, keeping the cost a read gave', () => {
    const { controller, cues } = controller_make();
    controller.clusters_take([cluster_make('quay', { cost: { hourly: 0.71, soFar: 2, currency: 'USD' } })]);
    controller.cluster_choose('quay');
    controller.cluster_take({ ...cluster_make('quay', { condition: 'BUILDING', running: { job: 'quay-build', step: 'infra-apply', since: null } }), cost: undefined });
    expect(controller.root.querySelector('.tdc-condition-name')?.textContent).toBe('BUILDING');
    expect(controller.cluster_get()?.cost?.hourly).toBe(0.71);
    controller.cluster_take({ ...cluster_make('quay', { condition: 'FAILED', steps: [{ folder: '01-infra-apply', state: 'failed', name: 'infra-apply' }] }), cost: undefined });
    expect(cues).toContain('redalert');
    controller.dispose();
    controller.root.remove();
  });

  it('shows the teardown running on its seat, feeds its log, and says torn down when it ends', async () => {
    const { controller, sent, cues } = controller_make();
    controller.clusters_take([cluster_make('quay', { condition: 'UP', protected: false, refused: {}, cost: { hourly: 0.61, soFar: 3, currency: 'USD' } })]);
    controller.cluster_choose('quay');
    controller.view_show('teardown');
    // What a teardown stops billing stands beside its pills.
    expect(controller.root.querySelector('.tdc-body')?.textContent).toContain('TEAR DOWN STOPS$445 A MONTH · $0.61 AN HOUR');
    // The teardown's task arrives by an event: the condition, the RUNNING box with its clock and KILL, and FOLLOW by the job id.
    const body: HTMLElement = controller.root.querySelector('.tdc-body') as HTMLElement;
    const line_read = (node: Element | null): string => [...(node?.querySelectorAll('.alive-word, .alive-at, .alive-clock') ?? [])].map((part: Element): string => part.textContent ?? '').filter((part: string): boolean => part !== '').join(' · ');
    const blocks = (): string[] => [...body.querySelectorAll('.tdc-teardown-step')].map((block: Element): string => `${line_read(block)}[${[...block.classList].find((name: string): boolean => name.startsWith('tdc-step-')) ?? (block as HTMLElement).dataset['alive']}]`);
    const standing = (name: string): string => `NOT COUNTED · ${['destroy', 'stack', 'compartment'].includes(name) ? 'NOT READ' : 'CHECKED WHEN TEARDOWN RUNS'}[tdc-step-stands]`;
    // Before: every removal the kernel runs stands; what the compartment's count reads says it was not read, the rest that the line counts it.
    expect(blocks()).toEqual(CLUSTER_TEARDOWN_STEPS.map(standing));
    const steps = (states: Record<string, string>): NonNullable<ClusterSummary['teardown']> => ({ started: '2026-11-03T14:54:55.990Z', steps: CLUSTER_TEARDOWN_STEPS.map((name: string) => ({ name, state: states[name] ?? 'not done', started: states[name] === 'running' ? new Date(Date.now() - 134_000).toISOString() : null, ended: states[name] === 'done' ? '2026-11-03T15:06:27.000Z' : null, note: states[name] === 'done' ? 'went' : null, waiting: states[name] === 'running' ? 'Resource Manager destroy job in progress · module.x: Destroying...' : null })) });
    controller.cluster_take({ ...cluster_make('quay', { condition: 'TEARING DOWN', protected: false, refused: {}, running: { job: 'quay-teardown', step: 'workers', since: '2026-11-03T14:54:55.990Z' }, teardown: steps({ mount: 'done', workers: 'running' }) }), cost: undefined });
    expect(controller.root.querySelector('.tdc-condition-name')?.textContent).toBe('TEARING DOWN');
    expect(controller.root.querySelector('.tdc-condition-why')?.textContent).toContain('BEING TORN DOWN');
    // Under way: every step the kernel runs, in its order; the one removed now is the activity mark, breathing red, its clock ticking, its job's wait in place of how.
    expect(blocks()).toEqual(['REMOVED · 15:06 UTC[tdc-step-gone]', 'REMOVING · 2:14[running]', ...CLUSTER_TEARDOWN_STEPS.slice(2).map(standing)]);
    const removing: HTMLElement = body.querySelectorAll<HTMLElement>('.tdc-teardown-step')[1] as HTMLElement;
    expect([removing.dataset['alive'], removing.style.getPropertyValue('--alive-hue'), removing.querySelector('.tdc-teardown-how')?.textContent]).toEqual(['running', 'var(--tdc-destroy)', 'Resource Manager destroy job in progress · module.x: Destroying...']);
    expect(body.querySelector('.tdc-running .tdc-section-title, .tdc-running h3, .tdc-running')?.textContent).toContain('RUNNING · WORKERS');
    // SINCE is the mark's value: the word, when it started, its clock, and what the step waits on beneath.
    const since: HTMLElement | null = body.querySelector('.tdc-running .alive-value');
    expect(line_read(since)).toMatch(/^RUNNING · 14:54 UTC · \d+:\d\d:\d\d$/);
    expect(since?.querySelector('.alive-detail')?.textContent).toBe('Resource Manager destroy job in progress · module.x: Destroying...');
    // KILL asks in place: the first press says what stopping part way leaves; KEEP IT RUNNING disarms it; the second press sends.
    button_named(body, 'KILL')?.click();
    expect(controller.root.querySelector('.tdc-running .tdc-note-title')?.textContent).toBe('KILL STOPS IT PART WAY');
    expect(sent.some((line: string): boolean => line.startsWith('kill '))).toBe(false);
    button_named(controller.root.querySelector('.tdc-body') as HTMLElement, 'KEEP IT RUNNING')?.click();
    expect(button_named(controller.root.querySelector('.tdc-body') as HTMLElement, 'KILL')).toBeDefined();
    expect(button_named(controller.root.querySelector('.tdc-body') as HTMLElement, 'KILL · NOW')).toBeUndefined();
    expect(button_named(body, 'TEAR DOWN')).toBeUndefined();
    button_named(body, 'FOLLOW')?.click();
    await flush();
    expect(sent.at(-1)).toBe('wait quay-teardown');
    // The line on the lane feeds THE STEP'S LOG on this seat too.
    const line: Promise<void> = controller.line_send('cluster teardown quay');
    controller.output_take('14:54:56 Resource Manager destroy job ocid1.ormjob\n');
    expect([...body.querySelectorAll('.tdc-steplog-line')].map((one: Element): string => one.textContent ?? '')).toEqual(['14:54:56 Resource Manager destroy job ocid1.ormjob']);
    await line;
    // Stopped part way (killed, or the daemon gone): PARTLY TORN, what went GONE on the left, TEAR DOWN resumes.
    controller.cluster_take({ ...cluster_make('quay', { condition: 'PARTLY TORN', protected: false, refused: { build: 'torn down part way: cluster teardown quay finishes it' }, teardown: steps({ mount: 'done', workers: 'failed' }) }), cost: undefined });
    expect(controller.root.querySelector('.tdc-condition-name')?.textContent).toBe('PARTLY TORN');
    expect(blocks()).toEqual(['REMOVED · 15:06 UTC[tdc-step-gone]', 'FAILED[tdc-step-failed]', ...CLUSTER_TEARDOWN_STEPS.slice(2).map(standing)]);
    expect(body.querySelector('.tdc-note-title')?.textContent).toBe('STOPPED PART WAY');
    expect(body.querySelector('.tdc-note .tdc-prose')?.textContent).toContain('continues from the day-2 workers');
    expect(button_named(body, 'TEAR DOWN')).toBeDefined();
    // It ends: GONE, said in the log with a cue, and the seat says TORN DOWN with when; every block gone or nothing.
    controller.cluster_take({ ...cluster_make('quay', { condition: 'GONE', gone: '2026-11-03T15:20:00.000Z', refused: { build: 'torn down', teardown: 'already torn down' }, teardown: steps({ mount: 'skipped', workers: 'skipped', destroy: 'done', dns: 'done', image: 'skipped', volumes: 'done', stack: 'done', compartment: 'done', installer: 'skipped', files: 'done' }) }), cost: undefined });
    const gone: string = 'REMOVED · 15:06 UTC[tdc-step-gone]';
    const nothing: string = 'NOTHING[tdc-step-skipped]';
    expect(blocks()).toEqual([nothing, nothing, gone, gone, nothing, gone, gone, gone, nothing, gone]);
    expect(cues).toContain('ack');
    expect([...controller.root.querySelectorAll('.tdc-log-note')].map((one: Element): string => one.textContent ?? '')).toContain('quay: torn down; nothing of it bills');
    expect(controller.root.querySelector('.tdc-body .tdc-note-title')?.textContent).toBe('TORN DOWN');
    expect(controller.root.querySelector('.tdc-body .tdc-note .tdc-prose')?.textContent).toContain('2026-11-03 15:20');
    // The read after the line no longer lists it (history, not a cluster): the seat keeps it GONE until another is chosen.
    controller.clusters_take([]);
    expect(controller.cluster_get()?.name).toBe('quay');
    expect(controller.root.querySelector('.tdc-condition-name')?.textContent).toBe('TORN DOWN');
    expect(controller.root.querySelector('.tdc-body .tdc-note-title')?.textContent).toBe('TORN DOWN');
    // Torn down, the build's count is history, never drawn as standing.
    expect([...controller.root.querySelectorAll('.tdc-chip')].map((chip) => chip.textContent).find((text) => /OF \d+ DONE/.test(text ?? ''))).toMatch(/^WAS \d+ OF \d+ DONE · ALL REMOVED$/);
    controller.dispose();
    controller.root.remove();
  });

  it('opens on NEW when asked, whatever clusters it holds, as TYPE\'s OPENSHIFT asks it to', () => {
    const { controller } = controller_make();
    controller.clusters_take([cluster_make('quay')]);
    controller.cluster_choose('', true);
    expect(controller.cluster_get()).toBeNull();
    expect(controller.view_get()).toBe('size');
    controller.cluster_choose('');
    expect(controller.cluster_get()?.name).toBe('quay');
    controller.dispose();
    controller.root.remove();
  });

  it('the three questions of a cluster build, as stratus asks them: making free things is YES, resuming and starting billing are YES · BILL', async () => {
    const { controller } = controller_make();
    controller.clusters_take([cluster_make('quay', { protected: false, refused: {} })]);
    controller.cluster_choose('quay');
    const asks: Array<[string, string, string]> = [
      ['stratus.cluster.build.prepare', 'cluster build quay: before anything bills it makes the compartment clusters/quay, the cluster and its infra-env at Red Hat, a discovery ISO with a public link valid seven days, and the infra plan; then it asks again before infra-apply, which starts billing at $0.50 an hour. Already written: its spec, on this host (cluster new); a NO keeps it and makes nothing else. Continue? [y/N]', 'YES'],
      ['stratus.cluster.build.resume', 'cluster build quay: resumes at install, 3 steps left (install, run, verify); what stands bills on at $0.50 an hour. A NO changes nothing. Continue? [y/N]', 'YES · BILL'],
      ['stratus.cluster.build.bill', 'infra-apply creates 17 resources. Billing starts at $0.50 an hour. Continue? [y/N]', 'YES · BILL'],
      // A machine's host settings alone bill nothing: plain YES.
      ['stratus.vm.build.host', 'vm build store: its firewall admits 80,443. Nothing bills. A NO changes nothing on the machine. Continue? [y/N]', 'YES'],
    ];
    for (const [purpose, words, pill] of asks) {
      const asked: Promise<string | null> = controller.ask_take(words, 'confirm', { mine: false, line: null, purpose, subject: { cluster: 'quay' }, raise: null });
      const strip: HTMLElement = controller.root.querySelector('.tdc-strip') as HTMLElement;
      expect([purpose, strip.getAttribute('data-tone'), button_named(controller.root, pill) !== undefined]).toEqual([purpose, pill === 'YES' ? 'plain' : 'bill', true]);
      button_named(controller.root, pill)?.click();
      expect(await asked).toBe('y');
    }
    controller.dispose();
    controller.root.remove();
  });

  it('the door is the page\'s own raise alone: a session\'s secret, alike in words and purpose, is a plain hidden field', async () => {
    const { controller } = controller_make();
    controller.clusters_take([cluster_make('quay', { protected: false, refused: {} })]);
    controller.cluster_choose('quay');
    const session: Promise<string | null> = controller.ask_take('MANAGE · your password, for: vm build store · type it here', 'secret', { mine: false, line: null, purpose: 'argus.raise', subject: { line: 'cluster build quay' }, raise: null });
    expect(controller.root.querySelector('.vm-raise')).toBeNull();
    const field: HTMLInputElement = controller.root.querySelector('.tdc-strip-input') as HTMLInputElement;
    expect(field.type).toBe('password');
    field.value = 'dummy';
    button_named(controller.root, 'SEND')?.click();
    expect(await session).toBe('dummy');
    const own: Promise<string | null> = controller.ask_take('MANAGE · your password, for: vm build store · type it here', 'secret', { mine: false, line: null, purpose: 'argus.raise', subject: { line: 'cluster build quay' }, raise: 'cluster build quay' });
    const door: HTMLElement = controller.root.querySelector('.tdc-strip .vm-raise') as HTMLElement;
    expect(door.querySelector('.vm-raise-title')?.textContent).toBe('THIS NEEDS MANAGE MODE');
    expect(door.textContent).not.toContain('type it here');
    (door.querySelector('#ss-errand-input') as HTMLInputElement).value = 'dummy';
    button_named(door, 'SWITCH TO MANAGE')?.click();
    expect(await own).toBe('dummy');
    controller.dispose();
    controller.root.remove();
  });

  it('answers the billing question by a pill and the teardown question by the name typed back', async () => {
    const { controller } = controller_make();
    controller.clusters_take([cluster_make('quay', { protected: false, refused: {} })]);
    controller.cluster_choose('quay');
    const about = (purpose: string): AskAbout => ({ mine: false, line: null, purpose, subject: { cluster: 'quay' }, raise: null });
    const billing: Promise<string | null> = controller.ask_take('infra-apply creates 17 resources. Billing starts at $0.50 an hour. Continue? [y/N]', 'confirm', about('stratus.cluster.build.bill'));
    expect(controller.root.querySelector('.tdc-strip')?.getAttribute('data-tone')).toBe('bill');
    button_named(controller.root, 'YES · BILL')?.click();
    expect(await billing).toBe('y');
    expect((controller.root.querySelector('.tdc-strip') as HTMLElement).hidden).toBe(true);
    const named: Promise<string | null> = controller.ask_take('Reworded entirely: what goes, and go on?', 'text', about('stratus.cluster.teardown'));
    expect(controller.root.querySelector('.tdc-strip')?.getAttribute('data-tone')).toBe('destroy');
    const destroy: HTMLButtonElement | undefined = button_named(controller.root, 'DESTROY');
    const input: HTMLInputElement = controller.root.querySelector('.tdc-strip-input') as HTMLInputElement;
    expect(destroy?.disabled).toBe(true);
    input.value = 'qua';
    input.dispatchEvent(new Event('input'));
    expect(destroy?.disabled).toBe(true);
    input.value = 'quay';
    input.dispatchEvent(new Event('input'));
    expect(destroy?.disabled).toBe(false);
    destroy?.click();
    expect(await named).toBe('quay');
    controller.dispose();
    controller.root.remove();
  });

  it('shows a found cluster as the cloud says it, with ADOPT; one with nothing left offers REMOVE WHAT IS LEFT and no lock', async () => {
    const { controller, sent } = controller_make();
    const why: string = 'found in the tenancy, not adopted: cluster adopt harbor first';
    controller.clusters_take([
      cluster_make('harbor', { origin: 'found', condition: 'UP', billing: true, protected: true, refused: { plan: why, verify: why, build: why, teardown: why }, steps: [{ folder: '01-compartment', state: 'done', name: 'compartment', evidence: 'found ocid1.compartment.oc1..h' }, { folder: '06-infra-apply', state: 'done', name: 'infra-apply', evidence: '3 instances live in its compartment' }, { folder: '10-run', state: 'unknown', name: 'run', evidence: 'the cloud does not say; adopt it and verify to know' }] }),
      cluster_make('quay', { origin: 'found', condition: 'GONE', billing: false, cluster: null, compartment: 'ocid1.compartment.oc1..q', resources: { buckets: 1 }, refused: { plan: 'gone', verify: 'gone', build: 'gone' } }),
    ]);
    controller.cluster_choose('harbor');
    expect(controller.root.querySelector('.tdc-chip-class')?.textContent).toBe('FOUND · NOT ADOPTED');
    expect([...controller.root.querySelectorAll('.tdc-chip')].map((chip) => chip.textContent)).toContain('2 OF 3 DONE · FROM THE CLOUD');
    expect([...controller.root.querySelectorAll('.tdc-head-value')].map((value) => value.textContent)).toContain('harbor.oci.example.org');
    button_named(controller.root, 'ADOPT')?.click();
    await flush();
    expect(sent).toEqual(['cluster adopt harbor']);
    controller.cluster_choose('quay');
    expect(controller.root.querySelector('.tdc-chip-class')?.textContent).toBe('FOUND · NOTHING LEFT');
    expect(controller.root.querySelector('.tdc-lock')).toBeNull();
    expect(controller.root.querySelector('.tdc-condition-why')?.textContent).toBe('ONLY A BUILD BRINGS IT BACK · NOTHING BILLED');
    expect(controller.root.querySelector('.tdc-note-found')?.textContent).toContain('its compartment (with 1 buckets)');
    expect(button_named(controller.root, 'ADOPT')).toBeUndefined();
    controller.view_show('teardown');
    expect(controller.root.querySelector('.tdc-lock')).toBeNull();
    button_named(controller.root, 'REMOVE WHAT IS LEFT')?.click();
    await flush();
    expect(sent.at(-1)).toBe('cluster teardown quay');
    controller.dispose();
    controller.root.remove();
  });

  it('shows the lock, and lifting it is a line of its own', async () => {
    const { controller, sent } = controller_make();
    controller.clusters_take([cluster_make('quay')]);
    controller.cluster_choose('quay');
    controller.view_show('teardown');
    expect(controller.root.querySelector('.tdc-lock')?.textContent).toBe('PROTECTED');
    expect(button_named(controller.root, 'TEAR DOWN')).toBeUndefined();
    button_named(controller.root, 'UNPROTECT')?.click();
    await flush();
    expect(sent).toEqual(['cluster protect quay off']);
    controller.clusters_take([cluster_make('quay', { protected: false, refused: {} })]);
    button_named(controller.root, 'TEAR DOWN')?.click();
    await flush();
    expect(sent.at(-1)).toBe('cluster teardown quay');
    controller.dispose();
    controller.root.remove();
  });

  it('holds BUILD until the new name is a free DNS label, then writes the spec and plays the tenant', async () => {
    const { controller, sent, hooks } = controller_make();
    controller.clusters_take([cluster_make('harbor')]);
    // The session's read after `cluster new`: the spec written, quay is kept.
    const run = hooks.run;
    hooks.run = async (line: string): Promise<void> => {
      await run(line);
      if (line.startsWith('cluster new ')) controller.clusters_take([cluster_make('harbor'), cluster_make('quay')]);
    };
    button_named(controller.root, '+ NEW')?.click();
    await flush();
    expect(controller.view_get()).toBe('size');
    const commit = (): HTMLButtonElement | undefined => [...controller.root.querySelectorAll('.takeover-actions button')].find((b) => (b.textContent ?? '').startsWith('BUILD')) as HTMLButtonElement | undefined;
    expect(commit()?.textContent).toBe('BUILD · NAME IT FIRST');
    const name: HTMLInputElement = controller.root.querySelector('#tdc-new-name') as HTMLInputElement;
    name.value = 'harbor';
    name.dispatchEvent(new Event('input'));
    expect(commit()?.textContent).toBe('BUILD · HARBOR IS TAKEN');
    name.value = 'quay';
    name.dispatchEvent(new Event('input'));
    expect(commit()?.disabled).toBe(false);
    expect([...controller.root.querySelectorAll('.tdc-commit-line')].map((line) => line.textContent)).toEqual(['cluster new quay --workers 3x8/40', 'play ~/tenant.mise --param NAME=quay']);
    commit()?.click();
    await flush();
    await flush();
    expect(sent).toEqual(['cluster new quay --workers 3x8/40', 'play ~/tenant.mise --param NAME=quay']);
    expect(controller.cluster_get()?.name).toBe('quay');
    // The build's first question stands over what was sized: the view stays on SIZE until it is answered.
    expect(controller.view_get()).toBe('size');
    controller.dispose();
    controller.root.remove();
  });

  it('entered as READ with a door, the new cluster\'s BUILD asks the password first, before the spec is written, and builds once MANAGE', async () => {
    const raised: string[] = [];
    let grant: boolean = false;
    const { controller, sent, hooks } = controller_make(SIZE, false, async (line: string): Promise<boolean> => { raised.push(line); return grant; });
    controller.clusters_take([cluster_make('harbor')]);
    const run = hooks.run;
    hooks.run = async (line: string): Promise<void> => {
      await run(line);
      if (line.startsWith('cluster new ')) controller.clusters_take([cluster_make('harbor'), cluster_make('quay')]);
    };
    button_named(controller.root, '+ NEW')?.click();
    await flush();
    const name: HTMLInputElement = controller.root.querySelector('#tdc-new-name') as HTMLInputElement;
    name.value = 'quay';
    name.dispatchEvent(new Event('input'));
    const commit = (): HTMLButtonElement | undefined => [...controller.root.querySelectorAll('.takeover-actions button')].find((b) => (b.textContent ?? '').startsWith('BUILD')) as HTMLButtonElement | undefined;
    // MODE stands in the head, and the frame wears the same pill for when the head is rolled away; the door's ask is its title.
    expect(controller.root.querySelector('.tdc-head-condition .tdc-mode')?.getAttribute('title')).toContain('asks your password first');
    const away: HTMLElement | null = controller.root.querySelector('.takeover-mode-away .tdc-mode');
    expect(away?.dataset['mode']).toBe('READ');
    expect(away?.title).toBe('entered as READ, so nothing outside this host changes; a control that makes a change asks your password first and switches this session to MANAGE');
    // Drawn dashed, the ask in its title, and pressable.
    expect(commit()?.textContent).toBe('BUILD');
    expect(commit()?.disabled).toBe(false);
    expect(commit()?.classList.contains('tdc-pill-asks')).toBe(true);
    expect(commit()?.title).toBe('asks your password first: this session becomes MANAGE, then the line is sent: cluster new quay --workers 3x8/40, then play ~/tenant.mise --param NAME=quay');
    // CANCEL at the door: nothing is sent, the spec is not written, SIZE stands as it was.
    commit()?.click();
    await flush();
    expect(raised).toEqual(['play ~/tenant.mise --param NAME=quay']);
    expect(sent).toEqual([]);
    expect(controller.view_get()).toBe('size');
    expect(commit()?.textContent).toBe('BUILD');
    // The password given: the spec is written, then the tenant plays.
    grant = true;
    commit()?.click();
    await flush();
    await flush();
    expect(raised).toEqual(['play ~/tenant.mise --param NAME=quay', 'play ~/tenant.mise --param NAME=quay']);
    expect(sent).toEqual(['cluster new quay --workers 3x8/40', 'play ~/tenant.mise --param NAME=quay']);
    expect(controller.cluster_get()?.name).toBe('quay');
    controller.dispose();
    controller.root.remove();
  });

  it('entered as READ with no door, the new cluster\'s BUILD reads REFUSED with the reason and is never pressed', async () => {
    const { controller, sent } = controller_make(SIZE, false, null);
    controller.clusters_take([cluster_make('harbor')]);
    button_named(controller.root, '+ NEW')?.click();
    await flush();
    const name: HTMLInputElement = controller.root.querySelector('#tdc-new-name') as HTMLInputElement;
    name.value = 'quay';
    name.dispatchEvent(new Event('input'));
    const build: HTMLButtonElement | undefined = button_named(controller.root, 'BUILD · REFUSED');
    expect(build?.disabled).toBe(true);
    expect(build?.title).toContain('refused: entered as READ');
    expect(build?.title).toContain('cannot check a password');
    expect(controller.root.querySelector<HTMLElement>('.takeover-mode-away .tdc-mode')?.title).toContain('cannot check a password');
    build?.click();
    await flush();
    expect(sent).toEqual([]);
    controller.dispose();
    controller.root.remove();
  });

  it('offers SIGN-IN ADDRESS beside NAME, the cluster\'s own host its placeholder, and plays the tenant with the address and its certificate\'s email', async () => {
    const { controller, sent, hooks } = controller_make();
    controller.clusters_take([cluster_make('harbor')]);
    const run = hooks.run;
    hooks.run = async (line: string): Promise<void> => {
      await run(line);
      if (line.startsWith('cluster new ')) controller.clusters_take([cluster_make('harbor'), cluster_make('blt')]);
    };
    button_named(controller.root, '+ NEW')?.click();
    await flush();
    const name: HTMLInputElement = controller.root.querySelector('#tdc-new-name') as HTMLInputElement;
    const signIn: HTMLInputElement = controller.root.querySelector('#tdc-new-sign-in') as HTMLInputElement;
    const email: HTMLInputElement = controller.root.querySelector('#tdc-new-email') as HTMLInputElement;
    expect(controller.root.querySelector('#tdc-new-cube-host')).toBeNull();
    expect(signIn.closest('.tdc-name-row')?.querySelector('label')?.textContent).toBe('SIGN-IN ADDRESS');
    name.value = 'blt';
    name.dispatchEvent(new Event('input'));
    expect(signIn.placeholder).toMatch(/^porter\.apps\.blt\./);
    const commit = (): HTMLButtonElement | undefined => [...controller.root.querySelectorAll('.takeover-actions button')].find((b) => (b.textContent ?? '').startsWith('BUILD')) as HTMLButtonElement | undefined;
    signIn.value = 'blt';
    signIn.dispatchEvent(new Event('input'));
    expect(commit()?.textContent).toBe('BUILD · SIGN-IN ADDRESS MUST BE A HOST NAME, SUCH AS hub.example.org');
    signIn.value = 'blt.chrisproject.org';
    signIn.dispatchEvent(new Event('input'));
    expect(commit()?.textContent).toBe('BUILD · ENTER A CERTIFICATE EMAIL');
    email.value = 'ops@example.org';
    email.dispatchEvent(new Event('input'));
    expect([...controller.root.querySelectorAll('.tdc-commit-line')].map((line) => line.textContent)).toEqual(['cluster new blt --workers 3x8/40', 'play ~/tenant.mise --param NAME=blt --param PORTER_HOST=blt.chrisproject.org --param ACME_EMAIL=ops@example.org']);
    commit()?.click();
    await flush();
    await flush();
    expect(sent).toEqual(['cluster new blt --workers 3x8/40', 'play ~/tenant.mise --param NAME=blt --param PORTER_HOST=blt.chrisproject.org --param ACME_EMAIL=ops@example.org']);
    controller.dispose();
    controller.root.remove();
  });

  it('holds BUILD until a zone is chosen when the tenancy holds several, and names the one chosen', async () => {
    const { controller, sent } = controller_make({ ...SIZE, baseDomain: null, dnsZones: ['lab.example.org', 'oci.example.org'] });
    controller.clusters_take([cluster_make('harbor')]);
    button_named(controller.root, '+ NEW')?.click();
    await flush();
    const name: HTMLInputElement = controller.root.querySelector('#tdc-new-name') as HTMLInputElement;
    name.value = 'quay';
    name.dispatchEvent(new Event('input'));
    const commit = (): HTMLButtonElement | undefined => [...controller.root.querySelectorAll('.takeover-actions button')].find((b) => (b.textContent ?? '').startsWith('BUILD')) as HTMLButtonElement | undefined;
    expect(commit()?.textContent).toBe('BUILD · NO ZONE');
    expect(commit()?.disabled).toBe(true);
    button_named(controller.root, 'oci.example.org')?.click();
    expect(controller.root.querySelector('.tdc-commit-line')?.textContent).toBe('cluster new quay --base-domain oci.example.org --workers 3x8/40');
    expect(commit()?.disabled).toBe(false);
    commit()?.click();
    await flush();
    expect(sent[0]).toBe('cluster new quay --base-domain oci.example.org --workers 3x8/40');
    controller.dispose();
    controller.root.remove();
  });
});
