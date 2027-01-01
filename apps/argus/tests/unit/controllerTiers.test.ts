/**
 * @jest-environment jsdom
 */
/**
 * @file SIZE's tiers: a pill per tier that sets the levers, CUSTOM once a
 * lever moves off one, the tiers stratus cannot build greyed and pressing
 * nothing; each block's plain line; Red Hat's least and the suggested value
 * marked on the levers, from the one minimum stratus refuses below. FIPS at
 * the tier row's end: pressed OFF and back on a new cluster while stratus
 * offers it, OFF and pressing nothing with the reason while stratus refuses
 * it, shown and never pressed on a standing one.
 */
import { describe, it, expect } from '@jest/globals';
import { CLUSTER_NODE_MINIMUMS, type ClusterSizeModel, type ClusterSpecModel, type ClusterSummary } from '@fnndsc/menu';
import type { ControllerHooks } from '../../src/features/controller/hooks.js';
import { CLUSTER_TIERS, fipsPill_text, tier_apply, TIER_CUSTOM, tierKey_derive, tierShape_render, TIER_START, spec_copy, type ClusterTier } from '../../src/features/controller/model.js';
import { TdController } from '../../src/features/controller/screen.js';

const START: ClusterSpecModel = {
  family: 'E5',
  fips: true,
  controlPlane: { count: 3, vcpu: 8, ramGib: 24, bootGib: 200, bootTier: 'ultra' },
  workers: { count: 0, vcpu: 8, ramGib: 32, bootGib: 120, bootTier: 'balanced' },
  chris: { dataGib: 20, databaseGib: 5, queueGib: 1 },
};

const SIZE: ClusterSizeModel = {
  region: 'us-ashburn-1', family: 'E5', families: ['E5'], vcpuPerCore: 2, cores: null, memoryGib: null,
  zones: [{ zone: 'AD-1', coresFree: 400, memoryFree: 4000 }], price: { vcpuHour: 0.015, gibHour: 0.002, currency: 'USD' },
  services: { volumeGibMonth: 0.0255, vpuGibMonth: 0.0017, balancerHour: 0.0113, balancerMbpsHour: 0.0001 }, start: START, baseDomain: 'oci.example.org',
};

const tier_get = (key: string): ClusterTier => CLUSTER_TIERS.find((tier: ClusterTier): boolean => tier.key === key) as ClusterTier;

const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

/**
 * A controller on NEW · SIZE, `cluster size` answered.
 *
 * @param size - What `cluster size` answers.
 * @returns The controller and its body.
 */
async function sizeNew_open(size: ClusterSizeModel = SIZE): Promise<{ controller: TdController; body: HTMLElement }> {
  const hooks: ControllerHooks = {
    run: async (): Promise<boolean> => true,
    refresh: async (): Promise<void> => undefined,
    size_read: async (): Promise<ClusterSizeModel> => size,
    stop: (): void => undefined,
    leave: (): void => undefined,
    manage_is: (): boolean | null => true,
    elevate_ask: null,
    voice: { pill: (): void => undefined, cue: (): void => undefined },
  };
  const controller: TdController = new TdController(hooks);
  document.body.append(controller.root);
  controller.cluster_choose('', true);
  await flush();
  return { controller, body: controller.root.querySelector('.tdc-body') as HTMLElement };
}

/** The lit tier pill's word. */
const lit = (body: HTMLElement): string | null => body.querySelector('.tdc-tier.tdc-family-on')?.textContent ?? null;

/** A lever's value as shown. */
const value = (body: HTMLElement, id: string): string | null => body.querySelector(`#tdc-${id}`)?.closest('.tdc-slider')?.querySelector('.tdc-slider-value')?.textContent ?? null;

/** A tier's pill. */
const pill = (body: HTMLElement, word: string): HTMLElement | undefined => [...body.querySelectorAll<HTMLElement>('.tdc-tier')].find((one: HTMLElement): boolean => one.textContent === word);

describe('the tiers, as declared', () => {
  it('offers every tier; every worker is 8 vCPU and 40 GiB', () => {
    expect(CLUSTER_TIERS.map((tier: ClusterTier): string => tier.label)).toEqual(['COMPACT', 'BASIC', 'STANDARD']);
    expect(CLUSTER_TIERS.every((tier: ClusterTier): boolean => tier.unbuilt === null)).toBe(true);
    expect(CLUSTER_TIERS.every((tier: ClusterTier): boolean => tier.workers.vcpu === 8 && tier.workers.ramGib === 40)).toBe(true);
    expect(tierShape_render(tier_get('standard'))).toBe('3 × 8 vCPU / 24 GiB · 3 WORKERS × 8 vCPU / 40 GiB');
    expect(tierShape_render(tier_get('compact'))).toBe('1 × 8 vCPU / 24 GiB · 1 WORKER × 8 vCPU / 40 GiB');
  });

  it('sets a spec\'s pools to a tier, keeping its family and volumes, and reads a spec back as its tier or CUSTOM', () => {
    const spec: ClusterSpecModel = spec_copy(START);
    expect(tierKey_derive(spec)).toBe(TIER_CUSTOM);
    tier_apply(spec, tier_get('standard'));
    expect(spec).toMatchObject({ family: 'E5', controlPlane: { count: 3, vcpu: 8, ramGib: 24, bootGib: 200 }, workers: { count: 3, vcpu: 8, ramGib: 40, bootGib: 120 }, chris: START.chris });
    expect(tierKey_derive(spec)).toBe('standard');
    spec.workers.count = 4;
    expect(tierKey_derive(spec)).toBe(TIER_CUSTOM);
  });
});

describe('SIZE with tiers', () => {
  it('opens NEW on STANDARD, its values in the levers, every lever editable', async () => {
    const { controller, body } = await sizeNew_open();
    expect(lit(body)).toBe('STANDARD');
    expect([['pv', '8'], ['pr', '24'], ['wc', '3'], ['wv', '8'], ['wr', '40']].map(([id]) => [id, value(body, id as string)])).toEqual([['pv', '8'], ['pr', '24'], ['wc', '3'], ['wv', '8'], ['wr', '40']]);
    for (const id of ['pv', 'pr', 'wc', 'wv', 'wr', 'cd', 'cb']) expect((body.querySelector(`#tdc-${id}`) as HTMLInputElement).disabled).toBe(false);
    expect([...body.querySelectorAll('.tdc-tier')].map((one: Element): string => one.textContent ?? '')).toEqual(['COMPACT', 'BASIC', 'STANDARD', 'CUSTOM']);
    expect(body.querySelector('.tdc-commit-line')?.textContent).toBe('cluster new <name> --workers 3x8/40');
    controller.dispose(); controller.root.remove();
  });

  it('a lever moved turns the tier to CUSTOM; a tier pressed sets the levers again, and fit and cost follow', async () => {
    const { controller, body } = await sizeNew_open();
    const rate = (): string => body.querySelector('.tdc-cost-rows .tdc-cost-rate.tdc-bill')?.textContent ?? '';
    const standardRate: string = rate();
    const workers: HTMLInputElement = body.querySelector('#tdc-wc') as HTMLInputElement;
    workers.value = '6';
    workers.dispatchEvent(new Event('input'));
    expect(lit(body)).toBe('CUSTOM');
    expect(rate()).not.toBe(standardRate);
    expect(body.querySelector('.tdc-zone-nodes')?.textContent).toContain('new-w-5');
    pill(body, 'STANDARD')?.click();
    expect(lit(body)).toBe('STANDARD');
    expect(value(body, 'wc')).toBe('3');
    expect(rate()).toBe(standardRate);
    controller.dispose(); controller.root.remove();
  });

  it('COMPACT is offered: pressing it sets one control-plane node and one worker, and BUILD sends them', async () => {
    const { controller, body } = await sizeNew_open();
    const compact: HTMLElement | undefined = pill(body, 'COMPACT');
    expect(compact?.classList.contains('vm-row-unoffered')).toBe(false);
    compact?.click();
    expect(lit(body)).toBe('COMPACT');
    expect(value(body, 'pc')).toBe('1');
    expect(value(body, 'wc')).toBe('1');
    expect(body.querySelector('.tdc-commit-line')?.textContent).toBe('cluster new <name> --plane 1x8/24 --workers 1x8/40');
    controller.dispose(); controller.root.remove();
  });

  it('prices every tier from the price list on its line, says what each block sizes, and marks Red Hat\'s least and the suggestion', async () => {
    const { controller, body } = await sizeNew_open();
    const lines: string[] = [...body.querySelectorAll('.tdc-tier-lines .tdc-pair-value')].map((one: Element): string => one.textContent ?? '');
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(line).toMatch(/ · \$\d+\.\d+ AN HOUR · /);
    expect([...body.querySelectorAll('.tdc-lever-what')].map((one: Element): string => one.textContent ?? '')).toEqual([
      expect.stringContaining('OpenShift\'s control plane is 1 or 3 nodes, never 2'),
      expect.stringContaining('FreeSurfer-class plugins need 16 GiB each, so size memory first'),
      expect.stringContaining('DATA holds its files and feeds'),
    ]);
    const plane: HTMLElement = (body.querySelector('#tdc-pv') as HTMLElement).closest('.tdc-slider') as HTMLElement;
    expect(plane.querySelector('.tdc-slider-ends span')?.textContent).toBe(`${CLUSTER_NODE_MINIMUMS.controlPlane.vcpu} · RED HAT MIN`);
    expect(plane.querySelector('.tdc-slider-mark-suggested')?.textContent).toBe('SUGGESTED 8');
    const memory: HTMLInputElement = body.querySelector('#tdc-wr') as HTMLInputElement;
    expect(Number(memory.min)).toBe(CLUSTER_NODE_MINIMUMS.workers.ramGib);
    expect(Number(memory.max)).toBeGreaterThanOrEqual(128);
    controller.dispose(); controller.root.remove();
  });

  it('a standing cluster\'s tier is shown, never pressed', async () => {
    const { controller, body } = await sizeNew_open();
    const spec: ClusterSpecModel = spec_copy(START);
    tier_apply(spec, tier_get('standard'));
    const cluster = { name: 'quay', path: '/net/oci/t/clusters/quay', cluster: null, lastDone: null, steps: [], resources: null, cost: null, condition: 'UP', billing: true, origin: 'built', protected: true, refused: {}, region: 'us-ashburn-1', compartment: null, gone: null, spec, next: null, billingStep: 'infra-apply', running: null, plan: null, verify: null, asking: null } as unknown as ClusterSummary;
    controller.clusters_take([cluster]);
    controller.cluster_choose('quay');
    controller.view_show('size');
    expect(lit(body)).toBe('STANDARD');
    expect((pill(body, 'STANDARD') as HTMLButtonElement).disabled).toBe(true);
    controller.dispose(); controller.root.remove();
  });

  it('FIPS stands ON with the tier pills; pressed it turns OFF and BUILD sends --fips off, and pressed again ON', async () => {
    const { controller, body } = await sizeNew_open();
    const fips = (): HTMLButtonElement => body.querySelector('.tdc-tiers .tdc-fips') as HTMLButtonElement;
    expect(fips().textContent).toBe('FIPS: ON');
    expect(fips().classList.contains('tdc-family')).toBe(true);
    expect(fips().classList.contains('tdc-fips-off')).toBe(false);
    expect(fips().disabled).toBe(false);
    expect(body.querySelector('.tdc-commit-line')?.textContent).toBe('cluster new <name> --workers 3x8/40');
    fips().click();
    expect(fips().textContent).toBe('FIPS: OFF');
    expect(fips().classList.contains('tdc-fips-off')).toBe(true);
    expect(body.querySelector('.tdc-commit-line')?.textContent).toBe('cluster new <name> --fips off --workers 3x8/40');
    // A tier pressed keeps FIPS as it stands; it is not a size.
    pill(body, 'COMPACT')?.click();
    expect(fips().textContent).toBe('FIPS: OFF');
    fips().click();
    expect(fips().textContent).toBe('FIPS: ON');
    expect(body.querySelector('.tdc-commit-line')?.textContent).toBe('cluster new <name> --plane 1x8/24 --workers 1x8/40');
    expect(fipsPill_text(false)).toBe('FIPS: OFF');
    controller.dispose(); controller.root.remove();
  });

  it('FIPS that stratus refuses stands OFF, greyed, with the reason as its title, and pressing it changes nothing', async () => {
    const reason: string = "Red Hat's hosted Assisted Installer cannot install a FIPS cluster (see issue #1681)";
    const { controller, body } = await sizeNew_open({ ...SIZE, start: { ...START, fips: false }, fipsRefused: reason });
    const fips = (): HTMLButtonElement => body.querySelector('.tdc-tiers .tdc-fips') as HTMLButtonElement;
    expect(fips().textContent).toBe('FIPS: OFF');
    expect(fips().classList.contains('tdc-fips-off')).toBe(true);
    expect(fips().classList.contains('vm-row-unoffered')).toBe(true);
    expect(fips().disabled).toBe(true);
    expect(fips().title).toBe(`FIPS on is not offered: ${reason}`);
    fips().click();
    expect(fips().textContent).toBe('FIPS: OFF');
    expect(body.querySelector('.tdc-commit-line')?.textContent).toBe('cluster new <name> --workers 3x8/40');
    controller.dispose(); controller.root.remove();
  });

  it('a standing cluster\'s FIPS is shown as it was installed, never pressed, on SIZE and OVERVIEW', async () => {
    const { controller, body } = await sizeNew_open();
    const spec: ClusterSpecModel = { ...spec_copy(START), fips: false };
    tier_apply(spec, tier_get('standard'));
    const cluster = { name: 'quay', path: '/net/oci/t/clusters/quay', cluster: null, lastDone: null, steps: [], resources: null, cost: null, condition: 'UP', billing: true, origin: 'built', protected: true, refused: {}, region: 'us-ashburn-1', compartment: null, gone: null, spec, next: null, billingStep: 'infra-apply', running: null, plan: null, verify: null, asking: null } as unknown as ClusterSummary;
    controller.clusters_take([cluster]);
    controller.cluster_choose('quay');
    controller.view_show('size');
    const fips: HTMLButtonElement = body.querySelector('.tdc-tiers .tdc-fips') as HTMLButtonElement;
    expect(fips.textContent).toBe('FIPS: OFF');
    expect(fips.disabled).toBe(true);
    fips.click();
    expect((body.querySelector('.tdc-tiers .tdc-fips') as HTMLElement).textContent).toBe('FIPS: OFF');
    controller.view_show('overview');
    const pairs: string[] = [...body.querySelectorAll('.tdc-col-spec .tdc-pair-label')].map((one: Element): string => one.textContent ?? '');
    const values: string[] = [...body.querySelectorAll('.tdc-col-spec .tdc-pair-value')].map((one: Element): string => one.textContent ?? '');
    expect(values[pairs.indexOf('FIPS')]).toBe('OFF · SET AT INSTALL');
    // + NEW from a standing cluster's SIZE keeps its sizes on the levers, never its FIPS: a new cluster opens ON.
    controller.view_show('size');
    ([...controller.root.querySelectorAll<HTMLButtonElement>('.tdc-cluster')].find((one: HTMLButtonElement): boolean => one.textContent === '+ NEW'))?.click();
    expect((body.querySelector('.tdc-tiers .tdc-fips') as HTMLButtonElement).textContent).toBe('FIPS: ON');
    expect((body.querySelector('.tdc-tiers .tdc-fips') as HTMLButtonElement).disabled).toBe(false);
    controller.dispose(); controller.root.remove();
  });

  it('BUILD AGAIN before the region is read still opens on the torn-down cluster\'s own spec, never the new-cluster default', async () => {
    let answer: (size: ClusterSizeModel) => void = (): void => undefined;
    const hooks: ControllerHooks = {
      run: async (): Promise<boolean> => true,
      refresh: async (): Promise<void> => undefined,
      size_read: (): Promise<ClusterSizeModel> => new Promise((resolve) => { answer = resolve; }),
      stop: (): void => undefined,
      leave: (): void => undefined,
      manage_is: (): boolean | null => true,
      elevate_ask: null,
      voice: { pill: (): void => undefined, cue: (): void => undefined },
    };
    const controller: TdController = new TdController(hooks);
    document.body.append(controller.root);
    const spec: ClusterSpecModel = { ...spec_copy(START), fips: false, chris: { dataGib: 670, databaseGib: 60, queueGib: 1 } };
    tier_apply(spec, tier_get('basic'));
    const cluster = { name: 'blt', path: '/net/oci/t/clusters/blt', cluster: null, lastDone: null, steps: [], resources: null, cost: null, condition: 'GONE', billing: false, origin: 'built', protected: true, refused: {}, region: 'us-ashburn-1', compartment: null, gone: '2026-12-19T03:34:23.745Z', spec, next: null, billingStep: 'infra-apply', running: null, plan: null, verify: null, asking: null } as unknown as ClusterSummary;
    controller.clusters_take([cluster]);
    controller.cluster_choose('blt');
    controller.view_show('overview');
    ([...controller.root.querySelectorAll<HTMLButtonElement>('.tdc-next .tdc-pill')].find((one: HTMLButtonElement): boolean => one.textContent === 'BUILD AGAIN'))?.click();
    // The region answers only now, after SIZE opened.
    answer(SIZE);
    await flush();
    const body: HTMLElement = controller.root.querySelector('.tdc-body') as HTMLElement;
    expect(lit(body)).toBe('BASIC');
    expect(value(body, 'cd')).toBe('670');
    expect(value(body, 'cb')).toBe('60');
    expect(body.querySelector('.tdc-commit-line')?.textContent).toBe('cluster new blt --fips off --plane 1x8/24 --workers 2x8/40 --data 670 --database 60');
    controller.dispose(); controller.root.remove();
  });

  it('a torn-down cluster offers BUILD AGAIN, which opens SIZE with everything as it was: sizes, FIPS, CUBE address; levers move; BUILD sends cluster new <name>', async () => {
    const reason: string = "Red Hat's hosted Assisted Installer cannot install a FIPS cluster (see issue #1681)";
    const { controller, body } = await sizeNew_open({ ...SIZE, start: { ...START, fips: false }, fipsRefused: reason });
    const spec: ClusterSpecModel = { ...spec_copy(START), fips: true };
    tier_apply(spec, tier_get('basic'));
    const cluster = { name: 'blt', path: '/net/oci/t/clusters/blt', cluster: null, lastDone: null, steps: [], resources: null, cost: null, condition: 'GONE', billing: false, origin: 'built', protected: true, refused: {}, region: 'us-ashburn-1', compartment: null, gone: '2026-12-19T03:34:23.745Z', spec, next: null, billingStep: 'infra-apply', running: null, plan: null, verify: null, asking: null, cubeHost: 'blt.example.org' } as unknown as ClusterSummary;
    controller.clusters_take([cluster]);
    controller.cluster_choose('blt');
    controller.view_show('overview');
    const again: HTMLButtonElement | undefined = [...body.ownerDocument.querySelectorAll<HTMLButtonElement>('.tdc-next .tdc-pill')].find((one: HTMLButtonElement): boolean => one.textContent === 'BUILD AGAIN');
    expect(again).toBeDefined();
    expect([...body.querySelectorAll('.tdc-commands .tdc-pill')].map((one: Element): string => one.textContent ?? '')).toEqual([]);
    again?.click();
    expect(body.querySelector('.tdc-col-levers .tdc-section-title')?.textContent).toContain('BLT AGAIN');
    expect(lit(body)).toBe('BASIC');
    expect((pill(body, 'STANDARD') as HTMLButtonElement).disabled).toBe(false);
    expect((body.querySelector('#tdc-new-cube-host') as HTMLInputElement).value).toBe('blt.example.org');
    // FIPS as it was: ON, and while stratus refuses it the pill turns it off and never back on, BUILD held until then.
    const fips = (): HTMLButtonElement => body.querySelector('.tdc-tiers .tdc-fips') as HTMLButtonElement;
    const build = (): HTMLButtonElement => body.ownerDocument.querySelector('.takeover-actions .tdc-pill-bill') as HTMLButtonElement;
    expect(fips().textContent).toBe('FIPS: ON');
    expect(fips().disabled).toBe(false);
    expect(fips().title).toBe(`FIPS on cannot be installed now: ${reason}. BUILD is held while it is on.`);
    expect(build().textContent).toBe('BUILD · FIPS ON IS REFUSED');
    expect(build().disabled).toBe(true);
    fips().click();
    expect(fips().textContent).toBe('FIPS: OFF');
    // A torn-down cluster that was FIPS on may go back to it, and BUILD is held again.
    expect(fips().disabled).toBe(false);
    fips().click();
    expect(fips().textContent).toBe('FIPS: ON');
    expect(build().textContent).toBe('BUILD · FIPS ON IS REFUSED');
    fips().click();
    expect(fips().textContent).toBe('FIPS: OFF');
    expect(body.querySelector('.tdc-commit-line')?.textContent).toBe('cluster new blt --plane 1x8/24 --workers 2x8/40');
    expect([...body.querySelectorAll('.tdc-commit-line')].map((one: Element): string => one.textContent ?? '')[1]).toBe('play ~/tenant.mise --param NAME=blt --param CUBE_HOST=blt.example.org');
    expect(build().textContent).toBe('BUILD');
    // Off its SIZE, its name and CUBE address are not left as the next new cluster's.
    ([...controller.root.querySelectorAll<HTMLButtonElement>('.tdc-cluster')].find((one: HTMLButtonElement): boolean => one.textContent === '+ NEW'))?.click();
    expect((body.querySelector('#tdc-new-name') as HTMLInputElement).value).toBe('');
    expect(body.querySelector('#tdc-new-cube-host')).toBeNull();
    expect((body.querySelector('#tdc-new-sign-in') as HTMLInputElement).value).toBe('');
    controller.dispose(); controller.root.remove();
  });
});
