/**
 * @file The TD controller's model: an event merged over a read, the steps
 * as drawn, the condition's line, SINCE LAST COMMAND, SIZE's fit and cost,
 * the line COMMIT sends, and which lines open the controller.
 */
import { describe, it, expect } from '@jest/globals';
import { ACTIVITY_STALE_MS, activity_derive, CLUSTER_TEARDOWN_STEPS, type ClusterSizeModel, type ClusterSpecModel, type ClusterSummary } from '@fnndsc/menu';
import {
  classBadge_render, conditionWhy_derive, duration_text, nameRefusal_derive, newLine_build, noteShort_format, planWords_render,
  since_build, sizeCost_compute, sizeFit_compute, stepInFlight_is, stepLooks_build, summary_merge, teardownLooks_build, teardownWords_get, verifyWords_render, zoneShort_format,
} from '../../src/features/controller/model.js';
import { unbilled_is } from '../../src/features/controller/sections.js';

const SPEC: ClusterSpecModel = {
  family: 'E5',
  controlPlane: { count: 3, vcpu: 8, ramGib: 24, bootGib: 200, bootTier: 'ultra' },
  workers: { count: 0, vcpu: 8, ramGib: 32, bootGib: 120, bootTier: 'balanced' },
  chris: { dataGib: 20, databaseGib: 5, queueGib: 1 },
};

const cluster_make = (extra: Partial<ClusterSummary> = {}): ClusterSummary => ({
  name: 'quay', path: '/net/oci/fnndsc-bch/clusters/quay', cluster: 'quay.oci.example.org', lastDone: '05-infra-plan',
  steps: [
    { folder: '01-compartment', state: 'done', name: 'compartment', evidence: 'clusters/quay' },
    { folder: '02-infra-plan', state: 'done', name: 'infra-plan', evidence: '17 to create' },
    { folder: '03-infra-apply', state: 'not done', name: 'infra-apply', evidence: 'not run yet' },
    { folder: '04-dns', state: 'not done', name: 'dns', evidence: 'not run yet' },
  ],
  resources: { instances: 0 }, cost: { hourly: 0.71, soFar: 3, currency: 'USD' },
  condition: 'SIZING', billing: false, origin: 'built', protected: true, refused: {}, region: 'us-ashburn-1', compartment: 'ocid', gone: null,
  spec: SPEC, next: 'infra-apply', billingStep: 'infra-apply', running: null, plan: null, verify: null, asking: null,
  ...extra,
});

const SIZE: ClusterSizeModel = {
  region: 'us-ashburn-1', family: 'E5', families: ['E4', 'E5'], vcpuPerCore: 2, cores: { min: 1, max: 94 }, memoryGib: { min: 1, max: 1049 },
  zones: [{ zone: 'disG:US-ASHBURN-AD-1', coresFree: 100, memoryFree: 1000 }, { zone: 'disG:US-ASHBURN-AD-2', coresFree: 14, memoryFree: 1000 }, { zone: 'disG:US-ASHBURN-AD-3', coresFree: null, memoryFree: null }],
  price: { vcpuHour: 0.015, gibHour: 0.002, currency: 'USD' },
  services: { volumeGibMonth: 0.0255, vpuGibMonth: 0.0017, balancerHour: 0.0113, balancerMbpsHour: 0.0001 },
  start: SPEC, baseDomain: 'oci.example.org',
};

describe('the TD controller model', () => {
  it('merges an event over a read, keeping the counts and the cost an event lacks', () => {
    const read: ClusterSummary = cluster_make();
    const shown: ClusterSummary = { ...cluster_make({ condition: 'BUILDING', resources: null }), cost: undefined };
    const merged: ClusterSummary = summary_merge(read, shown);
    expect(merged.condition).toBe('BUILDING');
    expect(merged.resources).toEqual({ instances: 0 });
    expect(merged.cost).toEqual({ hourly: 0.71, soFar: 3, currency: 'USD' });
    expect(summary_merge(undefined, shown)).toBe(shown);
    expect(summary_merge(read, { ...shown, cost: null }).cost).toBeNull();
  });

  it('draws a step in flight only while the build\'s task runs it, with its clock and its wait', () => {
    const steps: ClusterSummary['steps'] = [
      { folder: '01-compartment', state: 'done', name: 'compartment', evidence: 'clusters/quay' },
      { folder: '02-hosts', state: 'running', name: 'hosts', evidence: 'not run yet', started: '2026-12-18T14:00:00Z', waiting: 'waiting for discovery: 1 of 3 hosts registered, 0 ready' },
    ];
    const live: ClusterSummary = cluster_make({ steps, running: { job: 'quay-build', step: 'hosts', since: '2026-12-18T14:00:00Z' } });
    expect(stepInFlight_is(live, 'hosts')).toBe(true);
    expect(stepInFlight_is(live, 'compartment')).toBe(false);
    const now: number = Date.parse('2026-12-18T14:03:12Z');
    const hosts = stepLooks_build(live, { heardAt: now, followed: false })[1];
    expect([hosts?.word, hosts?.tone, hosts?.activity.state, hosts?.activity.since, hosts?.activity.waiting]).toEqual(['RUNNING', 'running', 'running', '2026-12-18T14:00:00Z', 'waiting for discovery: 1 of 3 hosts registered, 0 ready']);
    expect(stepLooks_build(live)[0]?.activity.state).toBe('done');
    // Drawn now, it breathes with its clock; not heard for the threshold, the one stale rule says LAST HEARD and it stands still.
    const drawn = activity_derive(hosts?.activity as NonNullable<typeof hosts>['activity'], now);
    expect([drawn.word, drawn.clock, drawn.breathes]).toEqual(['RUNNING', '3:12', true]);
    const stale = activity_derive(hosts?.activity as NonNullable<typeof hosts>['activity'], now + ACTIVITY_STALE_MS);
    expect([stale.word, stale.breathes]).toEqual(['LAST HEARD RUNNING', false]);
    // The record says it runs and no task does (the task died mid-step), or a teardown runs: never RUNNING.
    const orphan = stepLooks_build(cluster_make({ steps, running: null }))[1];
    expect([orphan?.word, orphan?.activity.state, orphan?.activity.reason]).toEqual(['NOTHING IS RUNNING IT', 'failed', 'no task runs this step']);
    expect(stepLooks_build(cluster_make({ steps, running: { job: 'quay-teardown', step: 'teardown', since: null } }))[1]?.tone).toBe('unknown');
    // A task between steps runs none of them.
    expect(stepInFlight_is(cluster_make({ steps, running: { job: 'quay-build', step: null, since: null } }), 'hosts')).toBe(false);
  });

  it('draws the image copy\'s count on its step, and keeps it live while its reports keep it heard', () => {
    const steps: ClusterSummary['steps'] = [
      { folder: '04-iso', state: 'running', name: 'iso', evidence: 'not run yet', started: '2026-12-19T14:00:00Z', waiting: '210 of 1,100 MB · 270 KB/s', progress: { current: 210, total: 1100, unit: 'MB' } },
    ];
    const live: ClusterSummary = cluster_make({ steps, running: { job: 'quay-build', step: 'iso', since: '2026-12-19T14:00:00Z' } });
    const start: number = Date.parse('2026-12-19T14:13:00Z');
    // A report a minute, each one heard: well past the three minutes, it still breathes and says how far.
    for (let minute: number = 0; minute <= 10; minute++) {
      const heardAt: number = start + minute * 60_000;
      const iso = stepLooks_build(live, { heardAt, followed: true })[0];
      const drawn = activity_derive(iso?.activity as NonNullable<typeof iso>['activity'], heardAt + 59_000);
      expect([drawn.state, drawn.breathes, drawn.detail, drawn.count, drawn.fraction]).toEqual(['running', true, '210 of 1,100 MB · 270 KB/s', '210 of 1,100 MB', 210 / 1100]);
    }
    // Done, its count is history: the tile reads DONE alone.
    const done = stepLooks_build(cluster_make({ steps: [{ ...steps[0] as ClusterSummary['steps'][number], state: 'done' }] }))[0];
    expect(done?.activity.progress).toBeNull();
  });

  it('draws every teardown step stratus runs, in its order, and a step it has no words for', () => {
    // Before a teardown has started: the contract's one list, which stratus runs (its TEARDOWN_STEPS is this list).
    expect(teardownLooks_build(cluster_make()).map((look) => look.name)).toEqual([...CLUSTER_TEARDOWN_STEPS]);
    expect(teardownLooks_build(cluster_make()).every((look) => look.tone === 'stands' && look.activity.state === 'idle')).toBe(true);
    // Under way: the kernel's record, whatever its names; one this screen has no words for is still drawn.
    const kept = [...CLUSTER_TEARDOWN_STEPS, 'later'].map((name: string) => ({ name, state: name === 'mount' ? 'running' : 'not done', started: name === 'mount' ? '2026-12-18T14:00:00Z' : null, ended: null, note: null, waiting: name === 'mount' ? 'Resource Manager destroy job in progress' : null }));
    const looks = teardownLooks_build(cluster_make({ teardown: { started: '2026-12-18T14:00:00Z', steps: kept } }), { heardAt: 1, followed: true });
    expect(looks.map((look) => look.name)).toEqual([...CLUSTER_TEARDOWN_STEPS, 'later']);
    expect([looks[0]?.word, looks[0]?.activity.state, looks[0]?.activity.since, looks[0]?.activity.waiting, looks[0]?.activity.followed]).toEqual(['REMOVING', 'running', '2026-12-18T14:00:00Z', 'Resource Manager destroy job in progress', true]);
    expect(looks.at(-1)?.what).toBe('the later step');
    for (const name of CLUSTER_TEARDOWN_STEPS) expect(teardownWords_get(name)[0]).not.toMatch(/^the \S+ step$/);
  });

  it('draws each step, the next one asking while the engine asks', () => {
    expect(stepLooks_build(cluster_make()).map((look) => `${look.n} ${look.name} ${look.word} ${look.tone}${look.billFrom ? ' $' : ''}`)).toEqual([
      '01 compartment DONE done', '02 infra-plan DONE done', '03 infra-apply NEXT next $', '04 dns NOT DONE later',
    ]);
    expect(stepLooks_build(cluster_make({ asking: 'Continue? [y/N]' }))[2]?.word).toBe('ASKING');
    // Beside the record's word, what the tenancy holds of what each step makes, as its compartment was counted.
    const counted = (resources: Record<string, number>): Array<[string, string | null, boolean]> =>
      stepLooks_build(cluster_make({ resources, resourcesAt: '2026-11-05T14:00:00Z' })).map((look): [string, string | null, boolean] => [look.name, look.held, look.unheld]);
    expect(counted({ instances: 3, loadbalancers: 1, dns: 1 })).toEqual([['compartment', 'EXISTS', false], ['infra-plan', null, false], ['infra-apply', 'LIVE: 3 INSTANCES · 1 BALANCER', false], ['dns', null, false]]);
    // A step done of which the tenancy holds nothing is the disagreement, drawn so.
    const done: ClusterSummary = cluster_make({ resources: {}, resourcesAt: '2026-11-05T14:00:00Z', steps: [{ folder: '01-compartment', name: 'compartment', state: 'done' }, { folder: '02-infra-apply', name: 'infra-apply', state: 'done' }] });
    expect(stepLooks_build(done).map((look) => [look.held, look.unheld])).toEqual([['EXISTS', false], ['NONE LIVE', true]]);
    expect(stepLooks_build(cluster_make({ resources: null }))[0]?.held).toBeNull();
    // Torn down whole, a step that was done does not stand: said so, never DONE.
    expect(stepLooks_build(cluster_make({ condition: 'GONE' }))[0]?.word).toBe('REMOVED');
    // Adopted: where it is kept moved, though nothing in the cloud did; said since the last command.
    expect(since_build(cluster_make({ origin: 'found' }), cluster_make({ origin: 'adopted' }))).toContainEqual({ label: 'KEPT', text: 'FOUND → ADOPTED' });
    const odd: ClusterSummary = cluster_make({ steps: [{ folder: '01-a', state: 'running' }, { folder: '02-b', state: 'failed' }, { folder: '03-c', state: 'expired' }, { folder: '04-d', state: 'unknown' }], running: { job: 'quay-build', step: 'a', since: null } });
    expect(stepLooks_build(odd).map((look) => `${look.name} ${look.tone}`)).toEqual(['a running', 'b failed', 'c expired', 'd unknown']);
    expect(noteShort_format('done before adoption (harbor-oci: done, Terraform state holds 79 resources)')).toBe('Terraform state holds 79 resources');
    expect(noteShort_format('x'.repeat(80))).toHaveLength(60);
  });

  it('says what a cluster is and whether money runs', () => {
    expect(classBadge_render(cluster_make({ origin: 'found' }))).toBe('FOUND · NOT ADOPTED');
    expect(classBadge_render(cluster_make({ origin: 'adopted' }))).toBe('ADOPTED · PLANS ONLY');
    // Built here is the usual case: no badge, torn down or standing.
    expect(classBadge_render(cluster_make({ gone: '2026-10-23' }))).toBeNull();
    expect(classBadge_render(cluster_make())).toBeNull();
    expect(conditionWhy_derive(cluster_make())).toEqual({ text: 'NOTHING BUILT · NOTHING BILLED', billing: false });
    expect(conditionWhy_derive(cluster_make({ origin: 'adopted', billing: true, condition: 'UP' }))).toEqual({ text: 'BILLING · ADOPTED', billing: true });
    expect(conditionWhy_derive(cluster_make({ billing: true, condition: 'BUILDING' }))).toEqual({ text: 'BILLING · BUILDING', billing: true });
    expect(conditionWhy_derive(cluster_make({ condition: 'PLANNED', next: 'infra-apply', billingStep: 'infra-apply' }))).toEqual({ text: 'PLANNED · NOTHING BUILT · NOTHING BILLED', billing: false });
    expect(conditionWhy_derive(cluster_make({ condition: 'PARTLY BUILT', next: 'iso', billingStep: 'infra-apply' }))).toEqual({ text: 'NOT FINISHED · NOTHING BILLED', billing: false });
    expect(conditionWhy_derive(cluster_make({ condition: 'PARTLY BUILT', billing: true, next: 'dns', billingStep: 'infra-apply' }))).toEqual({ text: 'BILLING · NOT FINISHED', billing: true });
  });

  it('says what changed since the last command, at most three rows', () => {
    const before: ClusterSummary = cluster_make();
    expect(since_build(null, before)).toEqual([{ label: '', text: 'FIRST READ' }]);
    expect(since_build(before, before)).toEqual([{ label: '', text: 'NO CHANGE' }]);
    const after: ClusterSummary = cluster_make({
      condition: 'BUILDING',
      steps: before.steps.map((step) => step.name === 'infra-apply' ? { ...step, state: 'running' } : step),
      verify: { at: null, checks: [{ name: 'API', ok: true, detail: '', how: 'reads' }] },
    });
    expect(since_build(before, after)).toEqual([
      { label: 'CONDITION', text: 'SIZING → BUILDING' },
      { label: 'INFRA-APPLY', text: 'NOT DONE → RUNNING' },
      { label: 'VERIFY', text: '1 OF 1 PASS' },
    ]);
    expect(since_build(before, cluster_make({ protected: false }))).toEqual([{ label: 'PROTECTED', text: 'NO' }]);
    expect(since_build(before, cluster_make({ cost: { hourly: 1.2, soFar: 3, currency: 'USD' } }))).toEqual([{ label: 'PER HOUR', text: '$0.71 → $1.20' }]);
  });

  it('says verify and a plan in a phrase, drift apart', () => {
    expect(verifyWords_render([{ ok: true }, { ok: false }, { ok: null }])).toBe('1 OF 3 PASS · 1 FAIL · 1 NOT RUN');
    expect(planWords_render({ create: 52, replace: 0, change: 0, drift: 0, destroy: 0, groups: [], at: null })).toBe('52 + · 0 ~ · 0 −');
    expect(planWords_render({ create: 0, replace: 0, change: 0, drift: 6, destroy: 0, groups: [], at: null })).toBe('0 + · 6 ~ TAG DRIFT · 0 −');
    expect(planWords_render({ create: 0, replace: 21, change: 0, drift: 24, destroy: 0, groups: [], at: null })).toBe('0 + · 21 ~ · 24 ~ TAG DRIFT · 0 −');
  });

  it('fits a spec per zone, the tightest marked, unknown where the cloud does not say', () => {
    const fits = sizeFit_compute(SIZE, { ...SPEC, workers: { ...SPEC.workers, count: 2 } }, 'quay');
    expect(fits.map((fit) => [zoneShort_format(fit.zone), fit.nodes, fit.coresNeeded, fit.fits, fit.tightest])).toEqual([
      ['AD-1', ['quay-cp-0', 'quay-w-0'], 8, true, false],
      ['AD-2', ['quay-cp-1', 'quay-w-1'], 8, true, true],
      ['AD-3', ['quay-cp-2'], 4, null, false],
    ]);
    expect(sizeFit_compute(SIZE, { ...SPEC, controlPlane: { ...SPEC.controlPlane, vcpu: 32 } }, 'q')[1]?.fits).toBe(false);
  });

  it('prices a spec by what bills, and says what is not priced', () => {
    const cost = sizeCost_compute(SIZE, SPEC);
    expect(cost.rows.map((row) => row.what)).toEqual(['COMPUTE · 24 vCPU', 'MEMORY · 72 GiB', 'BOOT VOLUMES · 600 GiB', 'CHRIS VOLUMES · 26 GiB', 'LOAD BALANCERS · 3']);
    expect(cost.rows[0]?.hourly).toBeCloseTo(0.36);
    expect(cost.rows[1]?.hourly).toBeCloseTo(0.144);
    expect(cost.rows[2]?.hourly).toBeCloseTo((600 * (0.0255 + 30 * 0.0017)) / 730);
    expect(cost.rows[4]?.hourly).toBeCloseTo(3 * (0.0113 + 10 * 0.0001));
    expect(cost.hourly).toBeCloseTo(cost.rows.reduce((sum, row) => sum + (row.hourly ?? 0), 0));
    expect(cost.filesGbMonth).toBeNull();
    // With a file store priced, ChRIS's files bill as they fill: their rate is said and the sum leaves them out.
    const services = { volumeGibMonth: 0.0255, vpuGibMonth: 0.0017, balancerHour: 0.0113, balancerMbpsHour: 0.0001, fileGbMonth: 0.3 };
    const filed = sizeCost_compute({ ...SIZE, services }, SPEC);
    expect(filed.rows[3]?.what).toBe('CHRIS VOLUMES · 6 GiB');
    expect(filed.filesGbMonth).toBe(0.3);
    expect(filed.hourly).toBeLessThan(cost.hourly ?? 0);
    const unpriced = sizeCost_compute({ ...SIZE, price: null, services: null }, SPEC);
    expect(unpriced.hourly).toBeNull();
    expect(unpriced.rows.every((row) => row.hourly === null)).toBe(true);
  });

  it('knows a cluster nothing bills for yet, built in part or not at all', () => {
    expect(unbilled_is(cluster_make())).toBe(true);
    expect(unbilled_is(cluster_make({ running: { job: 'quay-build', step: 'iso', since: null } as ClusterSummary['running'] }))).toBe(true);
    for (const extra of [{ billing: true }, { condition: 'GONE' }, { origin: 'found' }, { origin: 'adopted' }] as Array<Partial<ClusterSummary>>) expect(unbilled_is(cluster_make(extra))).toBe(false);
  });

  it('commits a spec as cluster new with only what differs from the start', () => {
    expect(newLine_build('quay', SPEC, SPEC)).toBe('cluster new quay');
    expect(newLine_build('quay', { ...SPEC, family: 'E4', workers: { ...SPEC.workers, count: 2 }, chris: { dataGib: 100, databaseGib: 10, queueGib: 2 } }, SPEC))
      .toBe('cluster new quay --family E4 --workers 2x8/32 --data 100 --database 10 --queue 2');
    expect(newLine_build('quay', { ...SPEC, controlPlane: { ...SPEC.controlPlane, vcpu: 16 } }, SPEC)).toBe('cluster new quay --plane 3x16/24');
    expect(nameRefusal_derive('', [])).toBe('NAME IT FIRST');
    expect(nameRefusal_derive('Quay', [])).toContain('STARTING WITH A LETTER');
    expect(nameRefusal_derive('harbor', ['harbor'])).toBe('HARBOR IS TAKEN');
    expect(nameRefusal_derive('quay', ['harbor'])).toBeNull();
  });

  it('says how long a wait has been', () => {
    expect(duration_text(42_000)).toBe('42s');
    expect(duration_text(12 * 60_000)).toBe('12m');
    expect(duration_text(190 * 60_000)).toBe('3h 10m');
    expect(duration_text(52 * 3_600_000)).toBe('2d 4h');
  });
});
