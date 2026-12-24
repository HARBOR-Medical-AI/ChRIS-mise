/**
 * @file Building a cluster over the fake cloud and the fake installer: its
 * state on the host, the steps' run in the core's runner, and the verbs
 * `cluster new`, `cluster plan` and `cluster build`.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferSink, HeadlessSurface, JobRunner, runner_install, sink_set, surface_set, type CommandEnvelope, type JobRecord, type PromptRequest } from '@fnndsc/brasa/core';
import { FakeDriver, fakeCloud_sample } from '../src/cloud/fake/driver.js';
import { FakeBuildWorld, FakeCloudBuilder, FakeInstaller } from '../src/cloud/fake/builder.js';
import { TIER_REFUSAL } from '../src/tier.js';
import type { BuildCall, CloudBuilder, InfraPlan, PreflightCheck, TeardownStep } from '../src/cloud/builder.js';
import { planCounts_alter, plan_count, planCounts_words, TEARDOWN_STEPS, teardownStep_run } from '../src/cloud/builder.js';
import { teardownRun_make } from '../src/cluster/teardown.js';
import { ClusterStore, clustersRoot_derive, clustersRoot_settle, type ClusterEvent, type ClusterRecord } from '../src/cluster/state.js';
import { CLUSTER_HISTORY_MAX, CLUSTER_KEEP_BYTES_MAX, clusterHistory_append, clusterKept_write, history_merge } from '../src/cluster/keep.js';
import { FIPS_REFUSAL, SPEC_DEFAULT, specOptions_apply, type ClusterSpec } from '../src/cluster/spec.js';
import { BUILD_STEPS, buildJob_id, buildRun_make, stepNext_find, STEPS_SOURCE, teardownJob_id, type BuildDeps } from '../src/cluster/steps.js';
import { cost_words, familyShape_find, specCost_compute, specFit_read } from '../src/cluster/sizing.js';
import { builtCluster_read, type ShownCluster } from '../src/cluster/view.js';
import { condition_derive, clusterReadout_build, clusterRun_derive, planSummary_build, refusals_derive, summarySteps_map, teardownSummary_build } from '../src/cluster/readout.js';
import { ClusterTree } from '../src/vfs/clusters.js';
import { FakeKube, fakeChrisWork, verifyReach_fake } from '../src/kube/fakeKube.js';
import type { KubeApi } from '../src/kube/kube.js';
import { type ClusterCommandContext } from '../src/commands/cluster.js';
import { options_read, spec_line, type BuildCommandContext } from '../src/commands/build.js';
import { lineStatusProviders_make } from '../src/commands/lineStatus.js';
import { NetStore } from '../src/net/state.js';
import { VmStore } from '../src/vm/state.js';
import type { LineStatusProvider } from '@fnndsc/brasa/core';
import { ansi_strip, CLUSTER_TEARDOWN_STEPS, STRATUS_CLUSTER_SIZE_MODEL_KIND, STRATUS_CLUSTER_STATE_EVENT, type ClusterSizeModel, type ClusterSummary, type ClustersModel } from '@fnndsc/menu';
import { cluster_run } from './support/commandRun.js';

const plain = (text: string | undefined): string => ansi_strip(text ?? '');

/** A surface that may start tasks and answers every question as told. */
class GrantedSurface extends HeadlessSurface {
  answers: string[] = [];
  asked: string[] = [];
  /** What each question was for and about, in order. */
  about: Array<{ purpose?: string; subject?: Record<string, string> }> = [];
  constructor(tasks: boolean) {
    super();
    (this.capabilities as { tasks?: boolean }).tasks = tasks;
  }
  override async prompt(request: PromptRequest): Promise<string> {
    this.asked.push(request.message);
    this.about.push({ ...(request.purpose !== undefined ? { purpose: request.purpose } : {}), ...(request.subject !== undefined ? { subject: request.subject } : {}) });
    return this.answers.shift() ?? 'n';
  }
}

describe('building a cluster over the fakes', () => {
  let root: string;
  let store: ClusterStore;
  let deps: BuildDeps;
  let runner: JobRunner;
  let surface: GrantedSurface;
  let sink: BufferSink;
  let context: ClusterCommandContext;

  const record_new = (name: string, spec: ClusterSpec = SPEC_DEFAULT): void => {
    store.create({ name, created: '2026-10-22T00:00:00.000Z', region: 'us-ashburn-1', baseDomain: 'fake.example', steps: {}, ids: {} }, spec);
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stratus-build-'));
    store = new ClusterStore(join(root, 'clusters'));
    const world: FakeBuildWorld = new FakeBuildWorld(0);
    deps = {
      store, builder: new FakeCloudBuilder(world), installer: new FakeInstaller(world), zones: 3, version: '4.22', pollMs: 0, hostsWaitMs: 1000, installWaitMs: 1000, verifyWaitMs: 0,
      reach: verifyReach_fake((kubeconfig: string) => world.hosts_now(/cluster-([a-z0-9-]+)/.exec(kubeconfig)?.[1] ?? '').map((host) => ({ name: host.name, zone: host.zone, shape: 'VM.Standard.E5.Flex' }))),
      chris: fakeChrisWork,
    };
    surface = new GrantedSurface(true);
    surface_set(surface);
    runner = new JobRunner(join(root, 'jobs'), [{ id: STEPS_SOURCE, label: 'build steps' }]);
    runner_install(runner);
    sink = new BufferSink();
    sink_set(sink);
    // The fake tenancy answers what the fake builder made: a cluster's machines, counted and priced as they run.
    const driver: FakeDriver = new FakeDriver(fakeCloud_sample()).built_see(world);
    const clusters: ClusterTree = new ClusterTree({ owner: (): string => 'rudolph', now: (): Date => new Date('2026-10-22T12:00:00Z'), store });
    const build: BuildCommandContext = { clusters, store, driver, region: (): string => 'us-ashburn-1', deps, baseDomain: 'fake.example' };
    context = { clusters, driver, region: (): string => 'us-ashburn-1', clustersPath: (): string => '/net/oci/fnndsc/clusters', build };
  });
  afterEach(() => { runner_install(null); surface_set(new HeadlessSurface()); rmSync(root, { recursive: true, force: true }); });

  it('keeps the lock in the tenancy: one set on one host holds on another, and stops its teardown there', async () => {
    const world: FakeBuildWorld = new FakeBuildWorld(0);
    const builder: FakeCloudBuilder = new FakeCloudBuilder(world);
    const here: ClusterCommandContext = { ...context, build: { ...context.build!, builder } };
    const otherStore: ClusterStore = new ClusterStore(join(root, 'clusters-there'));
    const otherTree: ClusterTree = new ClusterTree({ owner: (): string => 'rudolph', now: (): Date => new Date('2026-10-22T12:00:00Z'), store: otherStore });
    const there: ClusterCommandContext = { ...context, clusters: otherTree, build: { ...context.build!, clusters: otherTree, store: otherStore, builder } };
    record_new('trial');
    otherStore.create({ name: 'trial', created: '2026-10-22T00:00:00.000Z', region: 'us-ashburn-1', baseDomain: 'fake.example', steps: {}, ids: { stackRef: 'stack-1' }, protected: false, protectedAt: '2026-10-23T00:00:00.000Z' }, SPEC_DEFAULT);
    // Locked here (as born, then set again): the vault keeps it; the other host, which holds it lifted and older, takes it.
    expect(plain((await cluster_run(here, ['protect', 'trial', 'on'])).rendered)).toBe('trial: protected; teardown is refused\nsaved in the tenancy, so every session sees this lock\n');
    expect(JSON.parse(world.kept.get('mise-cluster-trial') as string)).toEqual({ cluster: 'trial', lock: { protected: true, at: expect.any(String) }, declared: { spec: expect.stringContaining('family: E5'), baseDomain: 'fake.example', created: '2026-10-22T00:00:00.000Z', at: '2026-10-22T00:00:00.000Z' } });
    expect((await cluster_run(there, ['teardown', 'trial'])).renderedErr).toBe('cluster teardown: trial: Operation not permitted: protected (run cluster protect trial off first)\n');
    expect(otherStore.record_read('trial')?.protected).toBe(true);
    const summary = ((await cluster_run(there, ['status', 'trial'])).model as ClustersModel).data.clusters[0];
    expect(summary?.lock).toEqual({ at: expect.any(String), kept: true });
    expect(plain((await cluster_run(there, ['protect', 'trial'])).rendered)).toMatch(/^trial: protected \(teardown refused\) \(kept in the tenancy, set /);
  });

  it('keeps what a teardown left on purpose in the tenancy, beside the lock: named on one host, every host reads it', async () => {
    const world: FakeBuildWorld = new FakeBuildWorld(0);
    const builder: FakeCloudBuilder = new FakeCloudBuilder(world);
    const here: ClusterCommandContext = { ...context, build: { ...context.build!, builder } };
    const otherStore: ClusterStore = new ClusterStore(join(root, 'clusters-there'));
    const otherTree: ClusterTree = new ClusterTree({ owner: (): string => 'rudolph', now: (): Date => new Date('2026-10-22T12:00:00Z'), store: otherStore });
    const there: ClusterCommandContext = { ...context, clusters: otherTree, build: { ...context.build!, clusters: otherTree, store: otherStore, builder } };
    record_new('trial');
    otherStore.create({ name: 'trial', created: '2026-10-22T00:00:00.000Z', region: 'us-ashburn-1', baseDomain: 'fake.example', steps: {}, ids: { stackRef: 'stack-1' } }, SPEC_DEFAULT);
    expect(plain((await cluster_run(here, ['keep', 'trial', 'dns', 'buckets'])).rendered)).toBe('trial: kept on purpose: dns, buckets\nsaved in the tenancy, so every session sees this list\n');
    expect(JSON.parse(world.kept.get('mise-cluster-trial') as string)).toMatchObject({ cluster: 'trial', kept: { kinds: ['dns', 'buckets'], at: expect.any(String) } });
    // The other host held nothing of it: its status reads the vault's word into its record.
    await cluster_run(there, ['status', 'trial']);
    expect(otherStore.record_read('trial')?.kept).toEqual(['dns', 'buckets']);
    expect(plain((await cluster_run(there, ['keep', 'trial'])).rendered)).toBe('trial: kept on purpose: dns, buckets (kept in the tenancy)\n');
    // Below the tasks tier the word stays on this host, and says so.
    surface_set(new GrantedSurface(false));
    expect(plain((await cluster_run(there, ['keep', 'trial', 'dns'])).rendered)).toBe('trial: kept on purpose: dns\nkept on this host only; to keep this list in the tenancy, run cluster keep trial dns again in a session with the tasks tier\n');
  });

  it('keeps the spec, the zone and a short history in the tenancy: a host with no record of a torn-down cluster starts it over from them', async () => {
    const world: FakeBuildWorld = new FakeBuildWorld(0);
    const builder: FakeCloudBuilder = new FakeCloudBuilder(world);
    const host = (folder: string): { store: ClusterStore; context: ClusterCommandContext } => {
      const hostStore: ClusterStore = folder === '' ? store : new ClusterStore(join(root, folder));
      const tree: ClusterTree = new ClusterTree({ owner: (): string => 'rudolph', now: (): Date => new Date('2026-10-22T12:00:00Z'), store: hostStore });
      return { store: hostStore, context: { ...context, clusters: tree, build: { ...context.build!, clusters: tree, store: hostStore, builder } } };
    };
    const vault = (): Record<string, unknown> => JSON.parse(world.kept.get('mise-cluster-blt') as string) as Record<string, unknown>;
    const here = host('');
    expect(plain((await cluster_run(here.context, ['new', 'blt', '--workers', '2x8/32'])).rendered)).toContain('saved in the tenancy, so every session sees its spec\n');
    expect(vault()).toMatchObject({ cluster: 'blt', declared: { spec: expect.stringContaining('count: 2'), baseDomain: 'fake.example' }, history: [{ what: 'declared' }] });
    // A build's pass: a line at its start and its end, and its end writes the keep.
    await runner.job_start(STEPS_SOURCE, buildJob_id('blt'), 'build blt', buildRun_make('blt', 'compartment', { ...deps, store, builder })).finished;
    expect((vault()['history'] as Array<{ what: string }>).map((line) => line.what)).toEqual(['declared', 'build started at compartment', 'build stopped before preflight']);
    // The status says where the spec and the history are kept, and how many lines.
    expect(plain((await cluster_run(here.context, ['status', 'blt'])).rendered)).toMatch(/spec kept in the tenancy \(as of .+ UTC\); history: 3 lines kept \(the newest 20 at most\), last .+ build stopped before preflight/);
    // Torn down: the keep says when, so another host may start it over; secrets never go there.
    store.secret_write('blt', 'kubeconfig', 'secret-kubeconfig');
    await runner.job_start(STEPS_SOURCE, teardownJob_id('blt'), 'teardown blt', teardownRun_make(store, builder, null, 'blt', [])).finished;
    expect(vault()).toMatchObject({ declared: { gone: expect.any(String) } });
    expect((vault()['history'] as Array<{ what: string }>).slice(-2).map((line) => line.what)).toEqual(['teardown started', 'torn down']);
    expect(world.kept.get('mise-cluster-blt')).not.toContain('secret-kubeconfig');
    // Another host, with no record of blt: cluster new takes the tenancy's spec and zone as the base, its options over them.
    const there = host('clusters-there');
    const made: string = plain((await cluster_run(there.context, ['new', 'blt', '--data', '40'])).rendered);
    expect(made).toContain('blt  blt.fake.example  spec written');
    expect(made).toContain('Started over from the tenancy: blt was torn down');
    expect(made).toContain('5 lines of its history are kept');
    expect(there.store.spec_read('blt')?.spec?.workers.count).toBe(2);
    expect(there.store.spec_read('blt')?.spec?.chris.dataGib).toBe(40);
    expect(there.store.record_read('blt')?.history?.at(-1)?.what).toBe('started over from the spec the tenancy keeps');
    expect(vault()).toMatchObject({ declared: { created: there.store.record_read('blt')?.created } });
    expect((vault()['declared'] as Record<string, unknown>)['gone']).toBeUndefined();
    // A third host is refused: the tenancy now keeps blt standing, the other host's to build.
    expect((await cluster_run(host('clusters-third').context, ['new', 'blt'])).renderedErr).toContain('cluster new: blt: the tenancy keeps a cluster of that name that is not torn down');
    // A copy of the same build on a fourth host takes a spec declared since on the other host: the newer wins.
    const fourth = host('clusters-fourth');
    cpSync(there.store.folder_derive('blt'), fourth.store.folder_derive('blt'), { recursive: true });
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(plain((await cluster_run(there.context, ['new', 'blt', '--data', '60'])).rendered)).toContain('data 40 → 60 GiB');
    await cluster_run(fourth.context, ['status', 'blt']);
    expect(fourth.store.spec_read('blt')?.spec?.chris.dataGib).toBe(60);
    // The vault does not answer: the copy kept here is used, and the status says so.
    const silent: FakeCloudBuilder = Object.assign(Object.create(builder) as FakeCloudBuilder, { keep_read: async (): Promise<string | null> => { throw new Error('vault down'); } });
    const unreached: ClusterCommandContext = { ...fourth.context, build: { ...fourth.context.build!, builder: silent } };
    expect(plain((await cluster_run(unreached, ['status', 'blt'])).rendered)).toContain('spec on this host only: the tenancy did not answer, so this is the copy kept here');
    expect(fourth.store.spec_read('blt')?.spec?.chris.dataGib).toBe(60);
  });

  it('bounds the history and the keep\'s size: the newest lines kept, the keep well under what the vault takes', async () => {
    const lines: ClusterEvent[] = Array.from({ length: 25 }, (_unused: unknown, index: number): ClusterEvent => ({ at: `2026-12-19T00:00:${String(index).padStart(2, '0')}.000Z`, what: `line ${String(index)}` }));
    expect(history_merge(lines.slice(0, 15), lines.slice(10))).toEqual(lines.slice(-CLUSTER_HISTORY_MAX));
    const world: FakeBuildWorld = new FakeBuildWorld(0);
    const builder: FakeCloudBuilder = new FakeCloudBuilder(world);
    record_new('big');
    for (const line of lines) clusterHistory_append(store, 'big', `${line.what} ${'x'.repeat(1000)}`, line.at);
    expect(store.record_read('big')?.history).toHaveLength(CLUSTER_HISTORY_MAX);
    await clusterKept_write(builder, store, 'big', { log: (): void => undefined, signal: new AbortController().signal });
    const content: string = world.kept.get('mise-cluster-big') as string;
    expect(Buffer.byteLength(content, 'utf-8')).toBeLessThanOrEqual(CLUSTER_KEEP_BYTES_MAX);
    const kept: ClusterEvent[] = (JSON.parse(content) as { history: ClusterEvent[] }).history;
    expect(kept.length).toBeLessThan(CLUSTER_HISTORY_MAX);
    expect(kept.at(-1)?.what).toContain('line 24');
  });

  it('moves the folder clusters were kept in as domains, once, and never over one already there', () => {
    const base: string = mkdtempSync(join(tmpdir(), 'stratus-settle-'));
    try {
      const root: string = join(base, 'stratus', 'clusters');
      expect(clustersRoot_settle(root)).toBe(false);
      mkdirSync(join(base, 'stratus', 'domains', 'harbor'), { recursive: true });
      writeFileSync(join(base, 'stratus', 'domains', 'harbor', 'state.json'), '{}');
      expect(clustersRoot_settle(root)).toBe(true);
      expect(existsSync(join(root, 'harbor', 'state.json'))).toBe(true);
      expect(existsSync(join(base, 'stratus', 'domains'))).toBe(false);
      mkdirSync(join(base, 'stratus', 'domains'));
      expect(clustersRoot_settle(root)).toBe(false);
      expect(existsSync(join(base, 'stratus', 'domains'))).toBe(true);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  it('keeps a cluster on the host: spec, state, secrets, files', () => {
    expect(clustersRoot_derive({ XDG_STATE_HOME: '/s' })).toBe('/s/stratus/clusters');
    record_new('trial');
    expect(store.names_list()).toEqual(['trial']);
    expect(() => record_new('trial')).toThrow('already kept');
    expect(store.spec_read('trial')?.spec).toEqual(SPEC_DEFAULT);
    expect(statSync(join(store.folder_derive('trial'), 'state.json')).mode & 0o777).toBe(0o600);
    store.secret_write('trial', 'kubeconfig', 'secret');
    expect(store.secrets_list('trial')).toEqual([{ name: 'kubeconfig', hostPath: join(store.folder_derive('trial'), 'auth', 'kubeconfig') }]);
    store.file_write('trial', 'plan.json', '{}');
    expect(store.file_read('trial', 'plan.json')).toBe('{}');
    expect(store.file_read('trial', 'nope')).toBeNull();
    expect(store.record_read('nope')).toBeNull();
    expect(store.spec_read('nope')).toBeNull();
    expect(() => store.record_update('nope', () => {})).toThrow('no such cluster');
    expect(new ClusterStore(join(root, 'none')).names_list()).toEqual([]);
  });

  it('tears down step by step on the record; stopped part way it reads PARTLY TORN, and the next pass resumes from the first step not done', async () => {
    record_new('trial');
    store.record_update('trial', (record: ClusterRecord): void => { record.billingAccepted = 'now'; });
    await runner.job_start(STEPS_SOURCE, buildJob_id('trial'), 'build trial', buildRun_make('trial', undefined, deps)).finished;
    const shown: string[] = [];
    // The first pass: the destroy is done, then the cloud fails at the records.
    const failing: CloudBuilder = {
      id: deps.builder.id,
      teardown_run: async (_request, call): Promise<string[]> => {
        await teardownStep_run(call, 'destroy', async (): Promise<string | null> => 'the stack');
        await teardownStep_run(call, 'dns', async (): Promise<string | null> => { throw new Error('zone unreachable'); });
        return [];
      },
    } as unknown as CloudBuilder;
    const first: JobRecord = await runner.job_start(STEPS_SOURCE, teardownJob_id('trial'), 'teardown trial', teardownRun_make(store, failing, null, 'trial', [], new Set(), (): void => { shown.push('shown'); })).finished;
    expect(first.state).toBe('failed');
    let record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(record.gone).toBeUndefined();
    expect(record.teardown?.steps['destroy']).toMatchObject({ state: 'done', note: 'the stack' });
    expect(record.teardown?.steps['dns']).toMatchObject({ state: 'failed', note: 'zone unreachable' });
    expect(shown.length).toBeGreaterThanOrEqual(5);
    const partly = clusterReadout_build(context.clusters.cluster_read('trial') as ShownCluster, store, first);
    expect(partly.condition).toBe('PARTLY TORN');
    expect(partly.billing).toBe(false);
    expect(partly.refused['build']).toBe('partly torn down: cluster teardown trial finishes it');
    expect(partly.teardown?.steps.map((step): string => `${step.name}:${step.state}`)).toEqual(['mount:skipped', 'workers:not done', 'destroy:done', 'dns:failed', 'image:not done', 'volumes:not done', 'stack:not done', 'compartment:not done', 'installer:not done', 'files:not done']);
    // The second pass passes over what is done and runs the rest to GONE.
    const done: Set<TeardownStep> = new Set(['destroy']);
    const second: JobRecord = await runner.job_start(STEPS_SOURCE, teardownJob_id('trial'), 'teardown trial', teardownRun_make(store, deps.builder, deps.installer, 'trial', [], done)).finished;
    expect(second.state).toBe('done');
    record = store.record_read('trial') as ClusterRecord;
    expect(record.gone).toBeDefined();
    // The step passed over keeps the earlier pass's words and time.
    expect(record.teardown?.steps['destroy']).toMatchObject({ state: 'done', note: 'the stack' });
    expect(record.teardown?.steps['dns']?.state).toBe('done');
    expect(['done', 'skipped']).toContain(record.teardown?.steps['installer']?.state);
    expect(clusterReadout_build(context.clusters.cluster_read('trial') as ShownCluster, store, second).condition).toBe('GONE');
    // CUBE's own host survives the teardown on the record, so a rebuild can be given it again.
    expect(clusterReadout_build(context.clusters.cluster_read('trial') as ShownCluster, store, second).cubeHost).toBeNull();
    store.record_update('trial', (kept: ClusterRecord): void => { kept.cubeRecords = [{ name: 'trial.example.org', type: 'CNAME', target: 'cube.apps.trial.fake.example', written: false }]; });
    expect(clusterReadout_build(context.clusters.cluster_read('trial') as ShownCluster, store, second).cubeHost).toBe('trial.example.org');
  });

  it('runs the one teardown list every surface draws', () => {
    expect(TEARDOWN_STEPS).toBe(CLUSTER_TEARDOWN_STEPS);
  });

  it('keeps what a teardown step waits on while it runs, passes it to the readout, and drops it when the step ends', async () => {
    record_new('trial');
    store.record_update('trial', (record: ClusterRecord): void => { record.billingAccepted = 'now'; });
    await runner.job_start(STEPS_SOURCE, buildJob_id('trial'), 'build trial', buildRun_make('trial', undefined, deps)).finished;
    const seen: Array<string | null> = [];
    const waiting: CloudBuilder = {
      id: deps.builder.id,
      teardown_run: async (_request, call): Promise<string[]> => {
        await teardownStep_run(call, 'destroy', async (): Promise<string | null> => {
          call.wait_say?.('Resource Manager destroy job in progress · module.x: Destroying...');
          call.wait_say?.('Resource Manager destroy job in progress · module.x: Destroying...');
          const summary = teardownSummary_build(store.record_read('trial'));
          seen.push(summary?.steps.find((step): boolean => step.name === 'destroy')?.waiting ?? null);
          return 'the stack';
        });
        // Said between steps, it lands nowhere.
        call.wait_say?.('between steps');
        return [];
      },
    } as unknown as CloudBuilder;
    let shown: number = 0;
    await runner.job_start(STEPS_SOURCE, teardownJob_id('trial'), 'teardown trial', teardownRun_make(store, waiting, null, 'trial', [], new Set(), (): void => { shown++; })).finished;
    expect(seen).toEqual(['Resource Manager destroy job in progress · module.x: Destroying...']);
    const record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(record.teardown?.steps['destroy']).toMatchObject({ state: 'done', note: 'the stack' });
    expect(record.teardown?.steps['destroy']?.waiting).toBeUndefined();
    expect(teardownSummary_build(record)?.steps.every((step): boolean => step.waiting === null)).toBe(true);
    expect(shown).toBeGreaterThan(0);
  });

  it('lands a step an earlier pass did without keeping it (an empty stack read before steps were kept)', async () => {
    record_new('trial');
    store.record_update('trial', (record: ClusterRecord): void => { record.billingAccepted = 'now'; });
    await runner.job_start(STEPS_SOURCE, buildJob_id('trial'), 'build trial', buildRun_make('trial', undefined, deps)).finished;
    const job: JobRecord = await runner.job_start(STEPS_SOURCE, teardownJob_id('trial'), 'teardown trial', teardownRun_make(store, deps.builder, deps.installer, 'trial', [], new Set(['destroy']))).finished;
    expect(job.state).toBe('done');
    const record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(record.teardown?.steps['destroy']).toMatchObject({ state: 'done', note: 'done by an earlier pass' });
    expect(record.teardown?.steps['destroy']?.ended).toBeDefined();
    expect(record.gone).toBeDefined();
  });

  it('runs to the first billing step, then from it once accepted, to the end of the steps it has', async () => {
    record_new('trial');
    const first: JobRecord = await runner.job_start(STEPS_SOURCE, buildJob_id('trial'), 'build trial', buildRun_make('trial', undefined, deps)).finished;
    expect(first.state).toBe('done');
    expect(first.data['stoppedBefore']).toBe('infra-apply');
    expect(stepNext_find(store.record_read('trial') as ClusterRecord)).toBe('infra-apply');
    const planned: InfraPlan = JSON.parse(store.file_read('trial', 'plan.json') as string) as InfraPlan;
    expect(plan_count(planned)).toEqual({ create: 17, replace: 0, change: 0, drift: 0, destroy: 0, replacedKinds: [] });
    store.record_update('trial', (record: ClusterRecord): void => { record.billingAccepted = 'now'; });
    const second: JobRecord = await runner.job_start(STEPS_SOURCE, buildJob_id('trial'), 'build trial', buildRun_make('trial', undefined, deps)).finished;
    expect(second.data['stoppedBefore']).toBeUndefined();
    const record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(stepNext_find(record)).toBeNull();
    expect(record.steps['verify']).toMatchObject({ state: 'done', note: '11 of 11 pass' });
    // The build ends at verify: ChRIS on it is chris deploy's, and the build touches none of it.
    expect(Object.keys(record.steps)).not.toContain('chris-deploy');
    expect(record.ids['cubeUrl']).toBeUndefined();
    expect(record.steps['run']).toMatchObject({ state: 'done', note: 'installed; the kubeconfig and the kubeadmin password are saved on this host' });
    expect(record.ids).toMatchObject({ clusterId: 'cluster-trial', infraEnvId: 'infraenv-trial', isoObject: 'trial-discovery.iso' });
    expect(store.secrets_list('trial').map((secret) => secret.name)).toEqual(['iso-link', 'kubeadmin-password', 'kubeconfig']);
    expect(runner.log_read(STEPS_SOURCE, buildJob_id('trial'))).toContain('trial-cp-2 registered');
  });

  it('says how far the image copy has come in the log, bounded, and keeps the count on the step while it runs', async () => {
    record_new('trial');
    await runner.job_start(STEPS_SOURCE, 'a', 'a', buildRun_make('trial', 'iso', deps)).finished;
    const lines: string[] = runner.log_read(STEPS_SOURCE, 'a').split('\n')
      .map((line: string): string => line.replace(/^\d\d:\d\d:\d\d /, '')).filter((line: string): boolean => /^iso: [\d,]+ of 1,100 MB/.test(line));
    expect(lines[0]).toBe('iso: 0 of 1,100 MB');
    expect(lines.at(-1)).toBe('iso: 1,100 of 1,100 MB · 5.5 MB/s');
    // A line on each twentieth at most, the start and the end: the fake's hundred chunks never flood the log.
    expect(lines.length).toBeLessThanOrEqual(22);
    const record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(record.steps['iso']?.progress).toEqual({ current: 1100, total: 1100, unit: 'MB' });
    const iso = (): ClusterSummary['steps'][number] | undefined => summarySteps_map(builtCluster_read(store, 'trial') as ShownCluster, store.record_read('trial')).find((step) => step.name === 'iso');
    expect(iso()?.progress).toBeNull();
    store.record_update('trial', (kept: ClusterRecord): void => { kept.steps['iso'] = { ...kept.steps['iso'], state: 'running' }; });
    expect(iso()).toMatchObject({ waiting: '1,100 of 1,100 MB · 5.5 MB/s', progress: { current: 1100, total: 1100, unit: 'MB' } });
  });

  it('fails the run at the first read after the installer refuses the install, in its own words, and a build again starts it again', async () => {
    record_new('trial');
    store.record_update('trial', (record: ClusterRecord): void => { record.billingAccepted = 'now'; });
    const installer: FakeInstaller = deps.installer as FakeInstaller;
    installer.refusals.set('trial', 'failed generating install config: error running openshift-install manifests, level=warning msg=Found override for release image\nlevel=error msg=failed to create install config: invalid "install-config.yaml" file: fips: Forbidden: target cluster is in FIPS mode\nlevel=error msg=To obtain a suitable binary <TRUNCATED>: exit status 3. Please retry later');
    let reads: number = 0;
    const counting: FakeInstaller = Object.assign(Object.create(installer) as FakeInstaller, {
      install_status: async (ids: { clusterId: string; infraEnvId: string }) => { reads += 1; return await installer.install_status(ids); },
    });
    const failed: JobRecord = await runner.job_start(STEPS_SOURCE, buildJob_id('trial'), 'build trial', buildRun_make('trial', undefined, { ...deps, installer: counting })).finished;
    const why: string = 'the installer refused the install and put the cluster back to ready: failed to create install config: invalid "install-config.yaml" file: fips: Forbidden: target cluster is in FIPS mode; fix that, then run cluster build trial to start the install again';
    expect(failed).toMatchObject({ state: 'failed', outcome: `run: ${why}` });
    // One read before the start, one after: the refusal is never waited on.
    expect(reads).toBe(2);
    const record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(record.steps['run']).toMatchObject({ state: 'failed', note: why });
    expect(record.ids['installStarted']).toBeUndefined();
    // The cause fixed, the build again starts the install again and finishes it.
    const again: JobRecord = await runner.job_start(STEPS_SOURCE, buildJob_id('trial'), 'build trial', buildRun_make('trial', undefined, deps)).finished;
    expect(again.state).toBe('done');
    expect(store.record_read('trial')?.steps['run']).toMatchObject({ state: 'done', note: 'installed; the kubeconfig and the kubeadmin password are saved on this host' });
    expect(runner.log_read(STEPS_SOURCE, buildJob_id('trial'))).toContain('run: install started');
  });

  it('fails the run when the installer puts a started install back with no reason in its log, or to insufficient', async () => {
    record_new('quiet');
    store.record_update('quiet', (record: ClusterRecord): void => {
      for (const step of ['compartment', 'preflight', 'cluster', 'iso', 'infra-plan', 'infra-apply', 'files', 'dns', 'manifests', 'hosts']) record.steps[step] = { state: 'done' };
      record.ids['clusterId'] = 'cluster-quiet';
      record.ids['infraEnvId'] = 'infraenv-quiet';
      record.ids['installStarted'] = new Date().toISOString();
      record.billingAccepted = 'now';
    });
    const back = (phase: string): FakeInstaller => Object.assign(Object.create(deps.installer) as FakeInstaller, {
      install_status: async () => ({ state: phase === 'ready' ? 'ready' : 'pending', percent: 0, note: phase, phase }),
      events_list: async () => [],
    });
    const failed: JobRecord = await runner.job_start(STEPS_SOURCE, 'q1', 'q1', buildRun_make('quiet', 'run', { ...deps, installer: back('ready') })).finished;
    expect(failed.outcome).toBe('run: the installer put the cluster back to ready after the install started, and its event log does not say why; run cluster build quiet to start the install again');
    store.record_update('quiet', (record: ClusterRecord): void => { record.ids['installStarted'] = new Date().toISOString(); });
    const short: JobRecord = await runner.job_start(STEPS_SOURCE, 'q2', 'q2', buildRun_make('quiet', 'run', { ...deps, installer: back('insufficient') })).finished;
    expect(short.outcome).toContain('run: the installer put the cluster back to insufficient after the install started');
  });

  it('builds a single-node cluster: one node asked of the installer, one registered, verify expecting one', async () => {
    record_new('solo', { ...SPEC_DEFAULT, controlPlane: { ...SPEC_DEFAULT.controlPlane, count: 1 } });
    store.record_update('solo', (record: ClusterRecord): void => { record.billingAccepted = 'now'; });
    const job: JobRecord = await runner.job_start(STEPS_SOURCE, buildJob_id('solo'), 'build solo', buildRun_make('solo', undefined, deps)).finished;
    expect(job.state).toBe('done');
    expect([...(deps.installer as FakeInstaller).created]).toEqual([['solo', 1]]);
    const log: string = runner.log_read(STEPS_SOURCE, buildJob_id('solo'));
    expect(log).toContain('solo-cp-0 registered');
    expect(log).not.toContain('solo-cp-1');
    expect(store.record_read('solo')?.steps['verify']).toMatchObject({ state: 'done', note: '11 of 11 pass' });
  });

  it('verifies a new cluster until it settles, and fails it when it never does', async () => {
    record_new('trial');
    store.record_update('trial', (record: ClusterRecord): void => { record.billingAccepted = 'now'; });
    const reach = deps.reach as NonNullable<BuildDeps['reach']>;
    const nodes = [0, 1, 2].map((index: number) => ({ name: `trial-cp-${index}`, zone: `AD-${index + 1}`, shape: 'VM.Standard.E5.Flex' }));
    // The operators are still rolling at the first ask, settled at the second.
    let asks: number = 0;
    const settling = (): KubeApi => {
      const degraded: FakeKube = new FakeKube({ nodes, degraded: ['kube-apiserver'] });
      const healthy: FakeKube = new FakeKube({ nodes });
      return {
        json_get: (path: string) => (path.endsWith('/clusteroperators') && ++asks <= 1 ? degraded : healthy).json_get(path),
        text_get: (path: string) => healthy.text_get(path),
        json_post: (path: string, body: unknown) => healthy.json_post(path, body),
        delete: (path: string) => healthy.delete(path),
      };
    };
    const settles: BuildDeps = { ...deps, verifyWaitMs: 60_000, reach: { ...reach, kube_make: settling } };
    const job: JobRecord = await runner.job_start(STEPS_SOURCE, buildJob_id('trial'), 'build trial', buildRun_make('trial', 'verify', settles)).finished;
    expect(job.state).toBe('done');
    expect(store.record_read('trial')?.steps['verify']).toMatchObject({ state: 'done', note: '11 of 11 pass' });
    expect(runner.log_read(STEPS_SOURCE, buildJob_id('trial'))).toContain('verify: 10 of 11 pass, 1 fail; the cluster may still be settling, checking again: operators: 5 operators, not settled: kube-apiserver');
    // A cluster that never settles fails the step when its time is up.
    store.record_update('trial', (record: ClusterRecord): void => { record.steps['verify'] = { state: 'not done' }; });
    const never: BuildDeps = { ...deps, verifyWaitMs: 0, reach: { ...reach, kube_make: (): KubeApi => new FakeKube({ nodes, degraded: ['etcd'] }) } };
    const failed: JobRecord = await runner.job_start(STEPS_SOURCE, buildJob_id('trial'), 'build trial', buildRun_make('trial', 'verify', never)).finished;
    expect(failed.state).toBe('failed');
    expect(store.record_read('trial')?.steps['verify']).toMatchObject({ state: 'failed', note: '10 of 11 pass, 1 fail after 0 minutes: operators: 5 operators, not settled: etcd' });
  });

  it('stops where it was asked to, and a step already done repeats nothing', async () => {
    record_new('trial');
    const run: JobRecord = await runner.job_start(STEPS_SOURCE, 'a', 'a', buildRun_make('trial', 'cluster', deps)).finished;
    expect(run.data['stoppedBefore']).toBe('iso');
    store.record_update('trial', (record: ClusterRecord): void => { record.steps['cluster'] = { state: 'not done' }; });
    await runner.job_start(STEPS_SOURCE, 'b', 'b', buildRun_make('trial', 'cluster', deps)).finished;
    expect(store.record_read('trial')?.steps['cluster']?.note).toBe('already made: cluster-trial');
    store.record_update('trial', (record: ClusterRecord): void => {
      for (const s of BUILD_STEPS) if (s !== 'postinstall') record.steps[s] = { state: 'done' };
      record.ids['clusterId'] = 'cluster-trial';
      record.ids['infraEnvId'] = 'infraenv-trial';
      record.billingAccepted = 'now';
    });
    // A record a build wrote while ChRIS was among its steps still reads: the steps it no longer has are kept and never run.
    store.record_update('trial', (record: ClusterRecord): void => { record.steps['chris-seed'] = { state: 'failed', note: 'from an older build' }; });
    const throughLast: JobRecord = await runner.job_start(STEPS_SOURCE, 'c', 'c', buildRun_make('trial', 'postinstall', deps)).finished;
    expect(throughLast.data['stoppedBefore']).toBe('');
    expect(stepNext_find(store.record_read('trial') as ClusterRecord)).toBeNull();
    expect(builtCluster_read(store, 'trial')?.steps.map((step) => step.name)).toEqual([...BUILD_STEPS]);
  });

  it('fails a step that fails, saying why, and refuses a plan that alters what exists', async () => {
    record_new('trial');
    const refusing: CloudBuilder = Object.assign(Object.create(deps.builder) as CloudBuilder, {
      preflight: async (): Promise<PreflightCheck[]> => [{ name: 'quota', ok: false, note: 'no E5 cores left' }],
    });
    const failed: JobRecord = await runner.job_start(STEPS_SOURCE, 'a', 'a', buildRun_make('trial', undefined, { ...deps, builder: refusing })).finished;
    expect(failed).toMatchObject({ state: 'failed', outcome: 'preflight: preflight: quota: no E5 cores left' });
    expect(store.record_read('trial')?.steps['preflight']?.state).toBe('failed');
    const altering: CloudBuilder = Object.assign(Object.create(deps.builder) as CloudBuilder, {
      infra_plan: async (_r: unknown, _c: BuildCall): Promise<InfraPlan> => ({ ref: 'p', rows: [{ action: 'change', kind: 'instances', name: 'x' }, { action: 'change', kind: 'instances', name: 'y', drift: true }] }),
    });
    const refused: JobRecord = await runner.job_start(STEPS_SOURCE, 'b', 'b', buildRun_make('trial', undefined, { ...deps, builder: altering })).finished;
    expect(refused.outcome).toBe('infra-plan: the plan would change existing resources (0 to create, 1 to change and 1 Oracle-Tags drift, 0 to destroy); nothing was applied');
    expect(plan_count({ ref: 'p', rows: [{ action: 'change', kind: 'i', name: 'y', drift: true }, { action: 'destroy', kind: 'i', name: 'z' }] })).toEqual({ create: 0, replace: 0, change: 0, drift: 1, destroy: 1, replacedKinds: [] });
    const replacing = plan_count({ ref: 'p', rows: [{ action: 'destroy', kind: 'loadbalancers', name: 'b' }, { action: 'create', kind: 'loadbalancers', name: 'b' }, { action: 'create', kind: 'instances', name: 'n' }] });
    expect(planCounts_words(replacing)).toBe('1 to create, 1 to replace (loadbalancers), 0 to change, 0 to destroy');
    expect(planCounts_alter(replacing)).toBe(true);
  });

  it('a run with no spec, or no cluster, fails saying so', async () => {
    expect((await runner.job_start(STEPS_SOURCE, 'a', 'a', buildRun_make('ghost', undefined, deps)).finished).outcome).toBe('ghost: its spec.yaml cannot be read');
  });

  it('stops when asked, leaving the step not done', async () => {
    record_new('slow');
    const world: FakeBuildWorld = new FakeBuildWorld(40);
    const slow: BuildDeps = { ...deps, builder: new FakeCloudBuilder(world), installer: new FakeInstaller(world) };
    const { finished } = runner.job_start(STEPS_SOURCE, 'slow', 'slow', buildRun_make('slow', undefined, slow));
    setTimeout(() => runner.job_stop(STEPS_SOURCE, 'slow'), 10);
    expect((await finished).state).toBe('cancelled');
    expect(store.record_read('slow')?.steps['compartment']).toMatchObject({ state: 'not done', note: 'stopped when asked' });
  });

  it('times a host wait and an install out', async () => {
    record_new('stuck');
    store.record_update('stuck', (record: ClusterRecord): void => {
      for (const step of ['preflight', 'cluster', 'iso', 'infra-plan', 'infra-apply', 'files', 'dns', 'manifests']) record.steps[step] = { state: 'done' };
      record.ids['clusterId'] = 'cluster-stuck';
      record.ids['infraEnvId'] = 'infraenv-stuck';
    });
    const failed: JobRecord = await runner.job_start(STEPS_SOURCE, 'a', 'a', buildRun_make('stuck', undefined, { ...deps, hostsWaitMs: -1 })).finished;
    expect(failed.outcome).toBe('hosts: 0 of 3 hosts registered, 0 ready, after 0 minutes');
    // What the step waited on is kept on its record, and said only while it runs.
    expect(store.record_read('stuck')?.steps['hosts']?.waiting).toBe('waiting for discovery: 0 of 3 hosts registered, 0 ready');
    const waited = (): ClusterSummary['steps'][number] | undefined => summarySteps_map(builtCluster_read(store, 'stuck') as ShownCluster, store.record_read('stuck')).find((step) => step.name === 'hosts');
    expect(waited()?.waiting).toBeNull();
    store.record_update('stuck', (record: ClusterRecord): void => { record.steps['hosts'] = { ...record.steps['hosts'], state: 'running' }; });
    expect(waited()?.waiting).toBe('waiting for discovery: 0 of 3 hosts registered, 0 ready');
    // Hosts step with worker node, zoneless host, role already matching, and repeated ready count:
    const workerSpec: ClusterSpec = { ...SPEC_DEFAULT, workers: { ...SPEC_DEFAULT.workers, count: 1 } };
    record_new('worked', workerSpec);
    store.record_update('worked', (record: ClusterRecord): void => {
      for (const step of ['compartment', 'preflight', 'cluster', 'iso', 'infra-plan', 'infra-apply', 'files', 'dns', 'manifests']) record.steps[step] = { state: 'done' };
      record.ids['clusterId'] = 'cluster-worked';
      record.ids['infraEnvId'] = 'infraenv-worked';
      record.billingAccepted = 'now';
    });
    let hostPolls: number = 0;
    const customInstaller = Object.assign(Object.create(deps.installer) as FakeInstaller, {
      hosts_list: async () => {
        hostPolls += 1;
        const base = [
          { id: 'h0', name: 'worked-cp-0', zone: '', role: 'master' as const, registered: 'now', ready: false },
          { id: 'h1', name: 'worked-cp-1', zone: 'AD-2', role: 'auto' as const, registered: 'now', ready: false },
          { id: 'h2', name: 'worked-cp-2', zone: 'AD-3', role: 'auto' as const, registered: 'now', ready: false },
          { id: 'hw', name: 'worked-w-0', zone: 'AD-1', role: 'worker' as const, registered: 'now', ready: false },
        ];
        return hostPolls < 3 ? base : base.map((h) => ({ ...h, ready: true }));
      },
    });
    const hostsDone: JobRecord = await runner.job_start(STEPS_SOURCE, 'hw', 'hw', buildRun_make('worked', 'hosts', { ...deps, installer: customInstaller })).finished;
    expect(hostsDone.state).toBe('done');
    // buildRun_make guard clauses: adopted, gone, aborted at start, disappearing record, and string throw:
    store.record_update('worked', (rec: ClusterRecord): void => { rec.adopted = { from: 'tenancy', at: 'now' }; });
    expect((await runner.job_start(STEPS_SOURCE, 'ad', 'ad', buildRun_make('worked', undefined, deps)).finished).outcome).toContain('was adopted: stratus does not build on an adopted cluster');
    store.record_update('worked', (rec: ClusterRecord): void => { delete rec.adopted; rec.gone = 'now'; });
    expect((await runner.job_start(STEPS_SOURCE, 'gn', 'gn', buildRun_make('worked', undefined, deps)).finished).outcome).toContain('was torn down: run cluster new to make a new one');
    store.record_update('worked', (rec: ClusterRecord): void => { delete rec.gone; });
    const abortedCtrl: AbortController = new AbortController();
    abortedCtrl.abort();
    await buildRun_make('worked', undefined, deps)({ signal: abortedCtrl.signal, data: {}, progress_set: (): void => undefined, log_write: (): void => undefined, data_set: (): void => undefined });
    let readCount: number = 0;
    const vanishingStore = Object.assign(Object.create(store) as ClusterStore, {
      record_read: (name: string) => (++readCount <= 2 ? store.record_read(name) : null),
    });
    await expect(buildRun_make('worked', undefined, { ...deps, store: vanishingStore })({ signal: new AbortController().signal, data: {}, progress_set: (): void => undefined, log_write: (): void => undefined, data_set: (): void => undefined })).rejects.toThrow('worked: no such cluster');
    store.record_update('worked', (rec: ClusterRecord): void => { delete rec.steps['compartment']; delete rec.compartmentId; });
    const stringThrowingBuilder = Object.assign(Object.create(deps.builder) as FakeCloudBuilder, { compartment_ensure: async () => { throw 'string compartment fault'; } });
    expect((await runner.job_start(STEPS_SOURCE, 'st', 'st', buildRun_make('worked', undefined, { ...deps, builder: stringThrowingBuilder })).finished).outcome).toBe('compartment: string compartment fault');
  });

  it('shows a built cluster as every cluster is shown', () => {
    record_new('trial');
    const view = builtCluster_read(store, 'trial');
    expect(view).toMatchObject({ name: 'trial', origin: 'built', cluster: 'trial.fake.example', settings: { CLUSTER_NAME: 'trial', BASE_DOMAIN: 'fake.example' } });
    expect(view?.steps[0]).toEqual({ folder: '01-compartment', name: 'compartment', state: 'not done', evidence: 'not run yet' });
    expect(view?.steps[10]?.evidence).toBe('not run yet');
    expect(builtCluster_read(store, 'nope')).toBeNull();
  });

  it('reads what a spec needs and costs', async () => {
    const driver: FakeDriver = new FakeDriver(fakeCloud_sample());
    const spec: ClusterSpec = (specOptions_apply(SPEC_DEFAULT, new Map([['--workers', '2x8/32']])) as { spec: ClusterSpec }).spec;
    const shape = familyShape_find(await driver.shapes_list('us-ashburn-1'), 'e5');
    const cost = specCost_compute(spec, shape, await driver.prices_list());
    expect(cost?.hourly).toBeCloseTo(40 * 0.015 + 136 * 0.002);
    expect(cost_words(cost!)).toBe('$0.87 an hour (compute and memory (40 vCPU, 136 GiB); volumes and load balancers are not priced yet)');
    expect(cost_words({ hourly: 1, currency: 'EUR', covers: 'x' })).toBe('EUR 1.00 an hour (x)');
    expect(specCost_compute(spec, undefined, [])).toBeNull();
    const fits = await specFit_read(driver, 'us-ashburn-1', 'trial', spec);
    expect(fits[0]).toMatchObject({ zone: 'Uocm:US-ASHBURN-AD-1', nodes: ['trial-cp-0', 'trial-w-0'], coresNeeded: 8, coresFree: 9238, memoryNeeded: 56 });
  });

  it('cluster new writes a spec and nothing else, and refuses what it cannot take', async () => {
    const made: CommandEnvelope = await cluster_run(context, ['new', 'trial', '--workers', '2x8/32', '--data=100']);
    expect(plain(made.rendered)).toContain('trial  trial.fake.example  spec written');
    expect(plain(made.rendered)).toContain('workers 2 × 8 vCPU 32 GiB · ChRIS data 100 GiB');
    // A kept cluster declared again compares, as a script replays: unchanged, or the change written and said.
    expect(plain((await cluster_run(context, ['new', 'trial'])).rendered)).toBe('trial: unchanged\n');
    expect(plain((await cluster_run(context, ['new', 'trial', '--workers', '2x8/32', '--data', '100'])).rendered)).toBe('trial: unchanged\n');
    expect(store.record_read('trial')?.declared).toBeUndefined();
    expect(plain((await cluster_run(context, ['new', 'trial', '--data', '200', '--plane', '3x8/32'])).rendered)).toBe('trial: plane 3x8/24 → 3x8/32, data 100 → 200 GiB\n');
    expect(store.spec_read('trial')?.spec?.chris.dataGib).toBe(200);
    expect(store.spec_read('trial')?.spec?.workers.count).toBe(2);
    expect(store.record_read('trial')?.declared).toMatch(/^2026|^20\d\d/);
    expect((await cluster_run(context, ['new', 'trial', '--base-domain', 'other.example'])).renderedErr).toBe('cluster new: trial: its names are under fake.example; --base-domain other.example would make it a different cluster\n');
    expect((await cluster_run(context, ['new', 'trial', '--compartment', 'ocid1.compartment.oc1..other'])).renderedErr).toBe('cluster new: trial: it is in its own compartment; --compartment ocid1.compartment.oc1..other would make it a different cluster\n');
    expect((await cluster_run(context, ['new', 'Trial'])).renderedErr).toContain("a cluster's name is a DNS label");
    expect((await cluster_run(context, ['new'])).renderedErr).toContain('cluster: new: missing operand <name>; usage: cluster new [--family <family>]');
    expect((await cluster_run(context, ['new', 'x', '--colour', 'red'])).renderedErr).toContain("unrecognized option '--colour'");
    expect((await cluster_run(context, ['new', 'x', '--workers'])).renderedErr).toContain("option '--workers' wants a value (<nodes>)");
    expect((await cluster_run(context, ['new', 'x', '--plane', '2x8/24'])).renderedErr).toContain('the control plane is 1 or 3 nodes, not 2: etcd needs most of its members up');
    const unanchored: ClusterCommandContext = { ...context, build: { ...context.build!, baseDomain: null } };
    expect((await cluster_run(unanchored, ['new', 'y'])).renderedErr).toContain('--base-domain <zone> is needed: the DNS zone for the cluster\'s names (the tenancy has no DNS zone)');
    const offline: ClusterCommandContext = { ...context, build: { ...context.build!, region: (): null => null } };
    expect((await cluster_run(offline, ['new', 'y'])).renderedErr).toBe('cluster new: not connected\n');
    expect(options_read(['a', '--x=1'], ['--x'])).toEqual({ options: new Map([['--x', '1']]), rest: ['a'] });
    expect(spec_line(SPEC_DEFAULT)).toBe('E5 · plane 3 × 8 vCPU 24 GiB · workers 0 (compact) · ChRIS data 20 GiB · FIPS off');
  });

  it('makes a new cluster FIPS off by default, refuses FIPS on with the reason, and fixes FIPS once the installer made the cluster', async () => {
    const providers: Map<string, LineStatusProvider> = new Map(lineStatusProviders_make({ nets: new NetStore(join(root, 'nets')), vms: new VmStore(join(root, 'vms')), clusters: store, runner: (): JobRunner => runner }).map((provider: LineStatusProvider): [string, LineStatusProvider] => [provider.verb, provider]));
    const read = async (line: string): Promise<string> => { const answer = await (providers.get('cluster') as LineStatusProvider).read(line.split(' ')); return answer === null ? '—' : `${answer.state}${answer.detail === '' ? '' : ` (${answer.detail})`}`; };
    // A new cluster's spec starts from the default: FIPS off, written as a line of its own.
    expect(plain((await cluster_run(context, ['new', 'trial'])).rendered)).toContain('· FIPS off');
    expect(store.spec_read('trial')?.spec?.fips).toBe(false);
    expect(store.spec_read('trial')?.text).toMatch(/^fips: off\b/m);
    expect((await cluster_run(context, ['new', 'other', '--fips', 'maybe'])).renderedErr).toContain("--fips");
    // FIPS on is refused, new or kept, and nothing is written: the hosted installer cannot install it.
    const fipsOn: string = `--fips on is refused: ${FIPS_REFUSAL}`;
    expect((await cluster_run(context, ['new', 'other', '--fips', 'on'])).renderedErr).toBe(`cluster new: ${fipsOn}\n`);
    expect(store.record_read('other')).toBeNull();
    expect((await cluster_run(context, ['new', 'trial', '--fips', 'on'])).renderedErr).toBe(`cluster new: ${fipsOn}\n`);
    expect(store.spec_read('trial')?.spec?.fips).toBe(false);
    expect(await read('cluster new trial --fips on')).toBe(`ready (${fipsOn})`);
    // A spec kept with FIPS on (an earlier stratus wrote it) turns off like any other change, until the installer makes it.
    record_new('older', { ...SPEC_DEFAULT, fips: true });
    expect(plain((await cluster_run(context, ['new', 'older', '--fips', 'off'])).rendered)).toBe('older: fips on → off\n');
    record_new('made', { ...SPEC_DEFAULT, fips: true });
    store.record_update('made', (record: ClusterRecord): void => { record.ids['clusterId'] = 'cluster-made'; });
    const refusal: string = "made: FIPS is set at install, and made was installed with FIPS on; FIPS off needs a rebuild (the cluster's file store keeps ChRIS's files across a rebuild)";
    expect((await cluster_run(context, ['new', 'made', '--fips', 'off'])).renderedErr).toBe(`cluster new: ${refusal}\n`);
    expect(await read('cluster new made --fips off')).toBe(`ready (${refusal}; this line is refused)`);
    expect(plain((await cluster_run(context, ['new', 'trial', '--fips', 'off'])).rendered)).toBe('trial: unchanged\n');
    expect(plain((await cluster_run(context, ['new', 'trial', '--data', '40'])).rendered)).toBe('trial: data 20 → 40 GiB\n');
  });

  it('starts a torn-down cluster over under its name: a new record and spec, FIPS off, its kept file system carried, its last state kept beside it', async () => {
    const providers: Map<string, LineStatusProvider> = new Map(lineStatusProviders_make({ nets: new NetStore(join(root, 'nets')), vms: new VmStore(join(root, 'vms')), clusters: store, runner: (): JobRunner => runner }).map((provider: LineStatusProvider): [string, LineStatusProvider] => [provider.verb, provider]));
    const read = async (line: string): Promise<string> => { const answer = await (providers.get('cluster') as LineStatusProvider).read(line.split(' ')); return answer === null ? '—' : `${answer.state}${answer.detail === '' ? '' : ` (${answer.detail})`}`; };
    record_new('again', { ...SPEC_DEFAULT, fips: true });
    store.record_update('again', (record: ClusterRecord): void => {
      Object.assign(record.ids, { clusterId: 'cluster-again', stackRef: 'stack-1', fileSystemId: 'fs-1', filesZone: 'AD-1', filesStackRef: 'files-1' });
      record.gone = '2026-12-19T03:34:23.745Z';
      record.kept = ['filesystems'];
    });
    expect(await read('cluster new again --workers 2x8/32')).toBe('ready (torn down; this line starts it over)');
    const made: string = plain((await cluster_run(context, ['new', 'again', '--workers', '2x8/32'])).rendered);
    expect(made).toContain('again  again.fake.example  spec written');
    expect(made).toContain('Started over: again was torn down; its last state is kept in');
    expect(made).toContain('the build mounts its kept file system fs-1 again');
    const renewed: ClusterRecord | null = store.record_read('again');
    expect(renewed?.gone).toBeUndefined();
    expect(renewed?.kept).toBeUndefined();
    expect(renewed?.ids).toEqual({ fileSystemId: 'fs-1', filesZone: 'AD-1', filesStackRef: 'files-1' });
    expect(renewed?.protected).toBe(true);
    expect(store.spec_read('again')?.spec?.fips).toBe(false);
    expect(store.spec_read('again')?.spec?.workers.count).toBe(2);
    expect(existsSync(join(store.folder_derive('again'), 'torn-down-2026-12-19T03-34-23-745Z.json'))).toBe(true);
    // Once started over it stands as a kept cluster again: the line replays.
    expect(plain((await cluster_run(context, ['new', 'again', '--workers', '2x8/32'])).rendered)).toBe('again: unchanged\n');
    expect(() => store.record_renew({ ...(renewed as ClusterRecord) }, SPEC_DEFAULT)).toThrow('again: only a cluster torn down is started over');
  });

  it('reads where a cluster script\'s lines stand, from the record alone: new, plan, build, verify', async () => {
    const providers: Map<string, LineStatusProvider> = new Map(lineStatusProviders_make({ nets: new NetStore(join(root, 'nets')), vms: new VmStore(join(root, 'vms')), clusters: store, runner: (): JobRunner => runner }).map((provider: LineStatusProvider): [string, LineStatusProvider] => [provider.verb, provider]));
    const read = async (line: string): Promise<string> => { const answer = await (providers.get('cluster') as LineStatusProvider).read(line.split(' ')); return answer === null ? '—' : `${answer.state}${answer.detail === '' ? '' : ` (${answer.detail})`}${answer.running === undefined ? '' : ` [${answer.running}]`}`; };
    expect(await read('cluster status')).toBe('—');
    expect(await read('cluster new trial --data 100')).toBe('ready');
    expect(await read('cluster plan trial')).toBe('not yet (trial: not declared (cluster new trial))');
    expect(await read('cluster build trial')).toBe('not yet (trial: not declared (cluster new trial))');
    expect(await read('cluster verify trial')).toBe('not yet (trial: not declared (cluster new trial))');
    await cluster_run(context, ['new', 'trial', '--data', '100']);
    expect(await read('cluster new trial --data 100')).toBe('done (unchanged)');
    expect(await read('cluster new trial')).toBe('done (unchanged)');
    expect(await read('cluster new trial --data 200')).toBe('changed (data 100 → 200 GiB)');
    expect(await read('cluster new trial --base-domain other.example')).toBe('ready (--base-domain other.example: its names are under fake.example, so this line is refused)');
    expect(await read('cluster plan trial')).toBe('ready');
    expect(await read('cluster build trial')).toBe('ready (next: compartment)');
    expect(await read('cluster verify trial')).toBe('not yet (trial: not installed (cluster build trial))');
    // Built through the install in the fake cloud: plan done, build done, verify ready; then declared again, each has a change.
    surface.answers = ['y', 'y'];
    await cluster_run(context, ['build', 'trial', '--through', 'run']);
    expect(await read('cluster plan trial')).toMatch(/^done \(planned \d{4}-\d\d-\d\d\)$/);
    expect(await read('cluster build trial')).toBe('ready (next: postinstall)');
    expect(await read('cluster verify trial')).toBe('ready');
    // The resume past billing asks first, naming what is left and the rate; NO changes nothing.
    surface.answers = ['n'];
    expect((await cluster_run(context, ['build', 'trial'])).model).toMatchObject({ kind: 'line.declined' });
    expect(surface.about.at(-1)).toEqual({ purpose: 'stratus.cluster.build.resume', subject: { cluster: 'trial' } });
    expect(surface.asked.at(-1)).toMatch(/^cluster build trial: resumes at postinstall, 3 steps left \(postinstall, workers, verify\); what exists keeps billing at .+\. A NO changes nothing\. Continue\? \[y\/N\]$/);
    expect(await read('cluster build trial')).toBe('ready (next: postinstall)');
    surface.answers = ['y'];
    await cluster_run(context, ['build', 'trial']);
    expect(await read('cluster build trial')).toBe('done (every step done)');
    expect(await read('cluster verify trial')).toMatch(/^done \(/);
    await cluster_run(context, ['new', 'trial', '--data', '200']);
    expect(await read('cluster plan trial')).toBe('changed (declared again since it was planned)');
    expect(await read('cluster build trial')).toBe('changed (declared again since it was built; the build plans and asks)');
    expect(await read('cluster verify trial')).toBe('changed (declared again since it was verified)');
    // An adopted cluster reads done through what was done before it was adopted, and its build is refused by name.
    store.record_update('trial', (record: ClusterRecord): void => { record.adopted = { from: '/co', at: 'now' }; delete record.declared; delete record.steps['verify']; });
    expect(await read('cluster build trial')).toBe('ready (adopted from /co: stratus does not build on an adopted cluster)');
    expect(await read('cluster')).toBe('—');
    expect(await read('cluster constructor trial')).toBe('—');
    expect(await read('cluster new trial --unknown')).toBe('ready');
    expect(await read('cluster new trial --compartment ocid1.compartment.oc1..other')).toBe('ready (--compartment ocid1.compartment.oc1..other: it is in ocid1.compartment.oc1..fake-trial, so this line is refused)');
    store.record_update('trial', (record: ClusterRecord): void => { delete record.compartmentId; });
    expect(await read('cluster new trial --compartment ocid1.compartment.oc1..other')).toBe('ready (--compartment ocid1.compartment.oc1..other: it is in its own compartment, so this line is refused)');
    expect(await read('cluster new trial --plane 2x8/24')).toBe('ready (--plane: the control plane is 1 or 3 nodes, not 2: etcd needs most of its members up, so 3 survive losing one, and 2 stop when either fails)');
    store.record_update('trial', (record: ClusterRecord): void => {
      delete record.adopted;
      for (const s of ['compartment', 'preflight', 'cluster', 'iso', 'infra-plan']) record.steps[s] = { state: 'done' };
      delete record.steps['infra-apply'];
    });
    expect(await read('cluster plan trial')).toBe('done (planned)');
    const origClusterRecordRead = store.record_read.bind(store);
    store.record_read = ((name: string) => {
      const rec = origClusterRecordRead(name);
      return rec === null ? null : { ...rec, declared: 200 as unknown as string, steps: { ...rec.steps, 'infra-plan': { state: 'done', ended: 100 as unknown as string } } };
    }) as typeof store.record_read;
    expect(await read('cluster plan trial')).toBe('changed (declared again since it was planned)');
    store.record_read = origClusterRecordRead;
    expect(await read('cluster build trial')).toBe('ready (next: infra-apply (bills; asks first))');
    store.record_update('trial', (record: ClusterRecord): void => {
      for (const s of BUILD_STEPS) record.steps[s] = { state: 'done' };
      record.steps['verify'] = { state: 'failed', note: '1 fail' };
    });
    expect(await read('cluster verify trial')).toBe('ready (last verify failed: 1 fail)');
    store.record_update('trial', (record: ClusterRecord): void => { record.steps['verify'] = { state: 'failed' }; });
    expect(await read('cluster verify trial')).toBe('ready (last verify failed: )');
  });

  it('cluster new and cluster size find the zone where it lives: the tenancy\'s only one, else one named', async () => {
    const world: FakeBuildWorld = new FakeBuildWorld(0);
    world.zones.splice(0, world.zones.length, 'oci.example.org');
    const zoned: ClusterCommandContext = { ...context, build: { ...context.build!, baseDomain: null, builder: new FakeCloudBuilder(world) } };
    expect(plain((await cluster_run(zoned, ['new', 'quay'])).rendered)).toContain('quay  quay.oci.example.org  spec written');
    expect(store.record_read('quay')?.baseDomain).toBe('oci.example.org');
    const sized: ClusterSizeModel = (await cluster_run(zoned, ['size'])).model?.data as ClusterSizeModel;
    expect(sized).toMatchObject({ baseDomain: 'oci.example.org', dnsZones: ['oci.example.org'] });
    expect((await cluster_run(zoned, ['new', 'pier', '--base-domain', 'elsewhere.org'])).renderedErr).toBe('cluster new: --base-domain elsewhere.org: no such zone in the tenancy (oci.example.org)\n');
    world.zones.push('lab.example.org');
    expect((await cluster_run(zoned, ['new', 'pier'])).renderedErr).toContain('(the tenancy has 2: oci.example.org, lab.example.org)');
    expect((await cluster_run(zoned, ['size'])).model?.data).toMatchObject({ baseDomain: null, dnsZones: ['oci.example.org', 'lab.example.org'] });
    expect(plain((await cluster_run(zoned, ['size'])).rendered)).toContain('names under: none chosen; set one with cluster new --base-domain (oci.example.org, lab.example.org)');
    expect(plain((await cluster_run(zoned, ['new', 'pier', '--base-domain', 'lab.example.org'])).rendered)).toContain('pier.lab.example.org');
  });

  it('cluster plan reads only, and says the plan itself needs the tier', async () => {
    record_new('trial');
    surface_set(new GrantedSurface(false));
    const plan: string = plain((await cluster_run(context, ['plan', 'trial'])).rendered);
    expect(plan).toContain('fit, E5 per availability domain (us-ashburn-1):');
    // Priced whole, as SIZE prices it: compute and memory, the boot and ChRIS volumes, the load balancers.
    expect(plan).toMatch(/\$0\.6\d an hour/);
    expect(plan).toContain('steps next: compartment');
    expect(plan).toContain('the infrastructure plan: entered as READ, so nothing outside this host changes');
    surface_set(surface);
    expect(plain((await cluster_run(context, ['plan'])).rendered)).toContain('cluster build trial --through infra-plan makes it');
    store.file_write('trial', 'plan.json', JSON.stringify({ ref: 'p', rows: [{ action: 'create', kind: 'i', name: 'a' }, { action: 'change', kind: 'i', name: 'b', drift: true }] }));
    expect(plain((await cluster_run(context, ['plan', 'trial'])).rendered)).toContain('plan  1 to create, 0 to change and 1 Oracle-Tags drift, 0 to destroy');
    store.file_write('trial', 'plan.json', JSON.stringify({ ref: 'p', rows: [{ action: 'destroy', kind: 'i', name: 'a' }] }));
    store.record_update('trial', (rec: ClusterRecord): void => { rec.adopted = { from: '/co', at: 'now' }; });
    const adoptedPlan = plain((await cluster_run(context, ['plan', 'trial'])).rendered);
    expect(adoptedPlan).toContain('an apply would change what exists, so it is refused');
    expect(adoptedPlan).toContain('adopted from /co: it can be planned against but never built on');
    expect(adoptedPlan).toContain('trial has no stack in Resource Manager: nothing to plan against');
    store.record_update('trial', (rec: ClusterRecord): void => { delete rec.adopted; });
    const unpricedDriver = Object.assign(Object.create(context.driver) as FakeDriver, { prices_list: async () => [] });
    expect(plain((await cluster_run({ ...context, driver: unpricedDriver, build: { ...context.build!, driver: unpricedDriver } }, ['plan', 'trial'])).rendered)).toContain('E5 is not in the price list');
    store.record_update('trial', (rec: ClusterRecord): void => { rec.ids['stackRef'] = 's-1'; rec.ids['isoObject'] = 'iso.img'; });
    const planBuilder = Object.assign(Object.create(deps.builder) as FakeCloudBuilder, { infra_plan: async () => ({ ref: 'p-1', rows: [] }) });
    expect(plain((await cluster_run({ ...context, build: { ...context.build!, builder: planBuilder } }, ['plan', 'trial'])).rendered)).toContain('plan  0 to create, 0 to change, 0 to destroy');
    expect((await cluster_run(context, ['plan', 'nope'])).renderedErr).toBe('cluster plan: nope: no such cluster\n');
    expect((await cluster_run(context, ['plan', '-x'])).renderedErr).toBe("cluster: plan: invalid option -- 'x'; usage: cluster plan [name]\n");
    record_new('other');
    expect((await cluster_run(context, ['plan'])).renderedErr).toBe('cluster plan: which cluster? (other, trial)\n');
  });

  it('cluster build asks before billing, follows the run, and says where it stopped', async () => {
    record_new('trial');
    // Asked first what a build makes before it bills, and at what rate it would bill: no, and nothing is made.
    surface.answers = ['n'];
    const untouched: CommandEnvelope = await cluster_run(context, ['build', 'trial']);
    expect(plain(untouched.rendered)).toBe('stopped before anything was made; its spec stays written on this host (cluster build trial asks again)\n');
    expect(surface.about[0]).toEqual({ purpose: 'stratus.cluster.build.prepare', subject: { cluster: 'trial' } });
    expect(surface.asked[0]).toMatch(/^cluster build trial: before anything bills, it makes the compartment clusters\/trial, the cluster and its infra-env at Red Hat, a discovery ISO with a public link valid seven days, and the infra plan; then it asks again before infra-apply, which starts billing at \$0\.6\d an hour \(compute and memory \(24 vCPU, 72 GiB\), the boot and ChRIS volumes, and 3 load balancers; ChRIS's files on the file store at \$0\.30 a GB-month as they fill\)\. Its spec is already written on this host \(cluster new\); a NO keeps it and makes nothing else\. Continue\? \[y\/N\]$/);
    expect(sink.text_get()).not.toContain('compartment: started');
    expect(store.record_read('trial')?.buildAccepted).toBeUndefined();
    // Yes, then no at billing: what is free is made, nothing bills; the billing question prices what SIZE priced.
    surface.answers = ['y', 'n'];
    const declined: CommandEnvelope = await cluster_run(context, ['build', 'trial']);
    expect(plain(declined.rendered)).toBe('stopped before infra-apply; nothing bills (cluster build trial asks again)\n');
    expect(surface.about.at(-1)).toEqual({ purpose: 'stratus.cluster.build.bill', subject: { cluster: 'trial' } });
    expect(surface.asked.at(-1)).toMatch(/^infra-apply creates 17 resources\. Billing starts at \$0\.6\d an hour \(compute and memory \(24 vCPU, 72 GiB\), the boot and ChRIS volumes, and 3 load balancers; ChRIS's files on the file store at \$0\.30 a GB-month as they fill\)\. Continue\? \[y\/N\]$/);
    expect(sink.text_get()).toContain('infra-plan: done');
    // Asked once: the build goes on to billing's question alone.
    surface.answers = ['y'];
    const built: CommandEnvelope = await cluster_run(context, ['build', 'trial']);
    expect(plain(built.rendered)).toBe('trial: every step done\n');
    expect(store.record_read('trial')?.billingAccepted).toBeDefined();
    const status = await cluster_run(context, ['status', 'trial']);
    expect(plain(status.rendered)).toContain('record       ');
    // A cluster built here is priced as it runs, from its record's compartment: its machines, read from the tenancy.
    expect((status.model as ClustersModel).data.clusters[0]?.cost?.hourly).toBeGreaterThan(0.5);
  });

  it('cluster build shows its cluster as a state event at each line and before it asks', async () => {
    record_new('trial');
    const shown: Array<{ kind: string; data: ClusterSummary }> = [];
    sink.event_write = (kind: string, data: unknown): void => { shown.push({ kind, data: data as ClusterSummary }); };
    context = { ...context, build: { ...context.build!, clustersPath: (): string => '/net/oci/fnndsc/clusters' } };
    surface.answers = ['y', 'n'];
    await cluster_run(context, ['build', 'trial']);
    expect(shown.length).toBeGreaterThan(3);
    expect(shown.every((event) => event.kind === STRATUS_CLUSTER_STATE_EVENT && event.data.name === 'trial' && event.data.resources === null && event.data.cost === undefined)).toBe(true);
    expect(shown.some((event) => event.data.condition === 'BUILDING' && event.data.running?.job === 'trial-build')).toBe(true);
    // Two questions, each standing on the cluster while it is asked: what a build makes, then billing.
    expect(shown.find((event) => event.data.condition === 'ASKING')?.data.asking).toContain('before anything bills, it makes the compartment');
    const asking = shown.findLast((event) => event.data.condition === 'ASKING');
    expect(asking?.data.asking).toContain('infra-apply creates 17 resources');
    expect(asking?.data.path).toBe('/net/oci/fnndsc/clusters/trial');
    const last: ClusterSummary = (shown.at(-1) as { data: ClusterSummary }).data;
    expect(last.condition).toBe('PLANNED');
    expect(last.asking).toBeNull();
    expect(last.next).toBe('infra-apply');
    expect(last.steps.find((step) => step.name === 'infra-plan')).toMatchObject({ state: 'done', started: expect.any(String), ended: expect.any(String) });
  });

  it('cluster status carries what the controller draws', async () => {
    record_new('trial');
    const before: ClusterSummary = ((await cluster_run(context, ['status', 'trial'])).model?.data as ClustersModel).clusters[0] as ClusterSummary;
    expect(before).toMatchObject({ condition: 'SIZING', billing: false, origin: 'built', protected: true, gone: null, region: 'us-ashburn-1', next: 'compartment', billingStep: 'infra-apply', running: null, plan: null, verify: null, asking: null });
    expect(before.refused).toEqual({ teardown: 'protected: cluster protect trial off allows teardown' });
    expect(before.spec).toEqual(SPEC_DEFAULT);
    expect(before.steps[0]).toEqual({ folder: '01-compartment', state: 'not done', name: 'compartment', evidence: 'not run yet', started: null, ended: null, waiting: null, progress: null });
    surface.answers = ['y', 'y'];
    await cluster_run(context, ['build', 'trial']);
    store.file_write('trial', 'verify.json', JSON.stringify({ at: '2026-10-23T00:00:00.000Z', checks: [{ name: 'API', ok: true, detail: '/readyz ok', how: 'reads' }] }));
    const after: ClusterSummary = ((await cluster_run(context, ['status', 'trial'])).model?.data as ClustersModel).clusters[0] as ClusterSummary;
    // Built through verify with no ChRIS on it: up, not serving (SERVING is a ChRIS's smoke passing, chris deploy's).
    expect(after).toMatchObject({ condition: 'UP', billing: true, next: null, chris: [] });
    // Built here, its compartment is counted in the tenancy, with when.
    expect(after.resources).not.toBeNull();
    expect(after.resourcesAt).toEqual(expect.any(String));
    expect(after.plan).toMatchObject({ create: 17, change: 0, drift: 0, destroy: 0, at: expect.any(String) });
    expect(after.verify?.checks).toEqual([{ name: 'API', ok: true, detail: '/readyz ok', how: 'reads' }]);
  });

  it('cluster size reads what a new cluster is sized against, and refuses what it cannot', async () => {
    const sized = await cluster_run(context, ['size']);
    const model: ClusterSizeModel = sized.model?.data as ClusterSizeModel;
    expect(sized.model?.kind).toBe(STRATUS_CLUSTER_SIZE_MODEL_KIND);
    expect(model).toMatchObject({ region: 'us-ashburn-1', family: 'E5', baseDomain: 'fake.example', start: SPEC_DEFAULT });
    expect(model.families).toContain('E5');
    expect(model.zones).toHaveLength(3);
    expect(model.price).toMatchObject({ currency: 'USD' });
    expect(plain(sized.rendered)).toContain('starts from: E5');
    expect((await cluster_run(context, ['size', '--family', 'Z9'])).renderedErr).toContain('Z9: no such family');
    expect((await cluster_run(context, ['size', 'x'])).renderedErr).toBe("cluster: size: unexpected operand 'x'; usage: cluster size [--family <family>]\n");
    expect((await cluster_run({ ...context, build: { ...context.build!, region: (): null => null } }, ['size'])).renderedErr).toBe('cluster size: not connected\n');
  });

  it('a first build in READ is refused before anything is asked or written, here or in the tenancy', async () => {
    const world: FakeBuildWorld = new FakeBuildWorld(0);
    const builder: FakeCloudBuilder = new FakeCloudBuilder(world);
    const keeps: string[] = [];
    const keep_write = builder.keep_write.bind(builder);
    builder.keep_write = async (...args: Parameters<FakeCloudBuilder['keep_write']>): ReturnType<FakeCloudBuilder['keep_write']> => { keeps.push(args[0].name); return keep_write(...args); };
    const here: ClusterCommandContext = { ...context, build: { ...context.build!, builder } };
    record_new('fresh');
    const before: string = JSON.stringify(store.record_read('fresh'));
    const read: GrantedSurface = new GrantedSurface(false);
    read.answers = ['y', 'y', 'y'];
    surface_set(read);
    expect((await cluster_run(here, ['build', 'fresh'])).renderedErr).toBe(`cluster build: ${TIER_REFUSAL}\n`);
    expect(read.asked).toEqual([]);
    expect(JSON.stringify(store.record_read('fresh'))).toBe(before);
    expect(store.record_read('fresh')?.buildAccepted).toBeUndefined();
    expect(keeps).toEqual([]);
    expect(world.kept.size).toBe(0);
  });

  it('in READ a build already running is only watched: no account asked or kept, no billing recorded, nothing started', async () => {
    record_new('fresh');
    // A build started from MANAGE elsewhere, running, that will stop at the billing boundary.
    let release: () => void = (): void => undefined;
    const held: Promise<void> = new Promise((resolve) => { release = resolve; });
    runner.job_start(STEPS_SOURCE, 'fresh-build', 'build fresh', async (job): Promise<void> => { await held; job.data_set('stoppedBefore', 'infra-apply'); }, { cluster: 'fresh' });
    const kept: string[] = [];
    const updates: string[] = [];
    const starts: string[] = [];
    const account = { path: '/nowhere/service-account.env', present: (): boolean => false, keep: (id: string): void => { kept.push(id); } };
    const update = store.record_update.bind(store);
    store.record_update = ((name: string, change: (record: ClusterRecord) => void): void => { updates.push(name); update(name, change); }) as typeof store.record_update;
    const start = runner.job_start.bind(runner);
    runner.job_start = ((...args: Parameters<JobRunner['job_start']>): ReturnType<JobRunner['job_start']> => { starts.push(args[1]); return start(...args); }) as typeof runner.job_start;
    const read: GrantedSurface = new GrantedSurface(false);
    read.answers = ['client-id', 'client-secret', 'y', 'y'];
    surface_set(read);
    const here: ClusterCommandContext = { ...context, build: { ...context.build!, account } };
    const watched: Promise<{ rendered: string; renderedErr?: string }> = cluster_run(here, ['build', 'fresh']);
    release();
    const answer = await watched;
    expect(plain(answer.rendered)).toContain('fresh: the build stopped before infra-apply; continuing needs MANAGE');
    expect(read.asked).toEqual([]);
    expect(kept).toEqual([]);
    expect(updates).toEqual([]);
    expect(starts).toEqual([]);
    expect(store.record_read('fresh')?.billingAccepted).toBeUndefined();
  });

  it('cluster build stops where asked, and refuses what it cannot do', async () => {
    record_new('trial');
    surface.answers = ['y'];
    expect(plain((await cluster_run(context, ['build', 'trial', '--through', 'cluster'])).rendered)).toBe('trial: done through cluster; next: iso\n');
    expect((await cluster_run(context, ['build', 'trial', '--through', 'nope'])).renderedErr).toContain('--through nope: no such step');
    expect((await cluster_run(context, ['build', 'trial', '--colour'])).renderedErr).toContain("unrecognized option '--colour'");
    expect((await cluster_run(context, ['build', 'a', 'b'])).renderedErr).toContain("unexpected operand 'b'; usage: cluster build");
    surface_set(new GrantedSurface(false));
    expect((await cluster_run(context, ['build', 'trial'])).renderedErr).toBe(`cluster build: ${TIER_REFUSAL}\n`);
    surface_set(surface);
    expect((await cluster_run(context, ['build', 'nope'])).renderedErr).toBe('cluster build: nope: no such cluster\n');
    store.record_update('trial', (rec: ClusterRecord): void => { rec.adopted = { from: '/co', at: 'now' }; });
    expect((await cluster_run(context, ['build', 'trial'])).renderedErr).toBe('cluster build: trial: adopted from /co: stratus does not build on an adopted cluster\n');
    store.record_update('trial', (rec: ClusterRecord): void => { delete rec.adopted; delete rec.steps['cluster']; });
    const missingAccount = { path: '/tmp/sa', present: (): boolean => false, keep: (): void => undefined };
    surface.answers = [''];
    expect((await cluster_run({ ...context, build: { ...context.build!, account: missingAccount } }, ['build', 'trial'])).renderedErr).toBe('cluster build: no client id given; nothing saved or started\n');
    // Teardown volume read refusal, resume banner, spend stops, and decline:
    store.record_update('trial', (rec: ClusterRecord): void => {
      rec.protected = false;
      rec.ids = { stackRef: 's-1', isoObject: 'iso.img', clusterId: 'c-1' };
      rec.compartmentId = 'ocid1.compartment.oc1..harbor';
      rec.teardown = { started: '2026-11-01T10:00:00Z', steps: { destroy: { state: 'done', ended: '2026-11-01T10:05:00Z' } } };
    });
    store.secret_write('trial', 'kubeconfig', 'clusters:\n- name: h\n  cluster: {server: "https://api"}\n');
    surface.answers = ['no'];
    const tdDeclined = await cluster_run({ ...context, build: { ...context.build!, builder: deps.builder } }, ['teardown', 'trial']);
    expect(plain(tdDeclined.rendered)).toBe("not torn down: 'no' is not trial\n");
    expect(surface.asked.at(-1)).toContain('stops billing');
    // Volume read failure when stack is not empty:
    store.record_update('trial', (rec: ClusterRecord): void => { delete rec.teardown; });
    const badKubeReach = { ...verifyReach_fake(() => []), kube_make: () => ({ json_get: async () => { throw new Error('kube down'); }, text_get: async () => '', json_post: async () => ({}), delete: async () => undefined }) };
    expect((await cluster_run({ ...context, build: { ...context.build!, builder: deps.builder, verifyReach: badKubeReach } }, ['teardown', 'trial'])).renderedErr).toContain('cannot read the cluster\'s volumes (kube down): refused, because they could be left billing');
    // Teardown with null gone and disconnected region, and order of cluster/record reads before unsupported builder check:
    const origRecordRead2 = store.record_read.bind(store);
    store.record_read = ((name: string) => {
      const rec = origRecordRead2(name);
      return rec === null ? null : { ...rec, gone: null as unknown as string };
    }) as typeof store.record_read;
    expect(plain((await cluster_run({ ...context, build: { ...context.build!, builder: deps.builder, region: (): null => null } }, ['teardown', 'trial'])).rendered)).toBe('trial: already torn down (); nothing of it remains in the tenancy\n');
    store.record_read = origRecordRead2;
    const readOrder: string[] = [];
    const tracedClusters = Object.assign(Object.create(context.clusters) as typeof context.clusters, {
      cluster_read: (n: string) => { readOrder.push(`cluster:${n}`); return context.clusters.cluster_read(n); },
    });
    const tracedStore = Object.assign(Object.create(store) as ClusterStore, {
      record_read: (n: string) => { readOrder.push(`record:${n}`); return store.record_read(n); },
    });
    expect((await cluster_run({ ...context, clusters: tracedClusters, build: { ...context.build!, clusters: tracedClusters, store: tracedStore, builder: null } }, ['teardown', 'trial'])).renderedErr).toBe('cluster teardown: this cloud cannot tear a cluster down yet\n');
    expect(readOrder).toEqual(['cluster:trial', 'record:trial']);
    // Unbuilt / noBuilder / noRunner / noBuild checks last:
    const unbuildable: ClusterCommandContext = { ...context, build: { ...context.build!, deps: null } };
    expect((await cluster_run(unbuildable, ['build', 'trial'])).renderedErr).toContain('stratus cannot build on this cloud yet');
    runner_install(null);
    expect((await cluster_run(context, ['build', 'trial'])).renderedErr).toBe('cluster build: this session runs no tasks\n');
    const noBuild: ClusterCommandContext = { ...context, build: undefined };
    expect((await cluster_run(noBuild, ['new', 'x'])).renderedErr).toBe('cluster: new: this session builds no clusters\n');
  });
});

describe("the installer's account", () => {
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'stratus-account-')); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('is kept on the host, mode 600, and never replaced from a question', async () => {
    const { fileAccount_make } = await import('../src/installer/account.js');
    const { serviceAccount_read } = await import('../src/installer/assisted.js');
    const { readFileSync } = await import('node:fs');
    const account = fileAccount_make(join(root, 'ocm', 'service-account.env'));
    expect(account.present()).toBe(false);
    account.keep('abc', 's3');
    expect(account.present()).toBe(true);
    expect(statSync(account.path).mode & 0o777).toBe(0o600);
    expect(serviceAccount_read(readFileSync(account.path, 'utf-8'))).toEqual({ clientId: 'abc', clientSecret: 's3' });
    expect(() => account.keep('x', 'y')).toThrow('already exists');
  });

  it('makes every missing folder above it 700, as porter\'s per-person creds tree needs', async () => {
    const { fileAccount_make } = await import('../src/installer/account.js');
    const account = fileAccount_make(join(root, 'creds', 'ab12', 'redhat', 'service-account.env'));
    account.keep('abc', 's3');
    for (const folder of ['creds', 'creds/ab12', 'creds/ab12/redhat']) expect(statSync(join(root, folder)).mode & 0o777).toBe(0o700);
    expect(statSync(account.path).mode & 0o777).toBe(0o600);
  });
});

describe('the controller readout', () => {
  const cluster_with = (states: Record<string, string>): ShownCluster => ({
    name: 'd', root: '/r', spec: null, settings: {}, state: null, secrets: [], cluster: 'd.example', origin: 'built',
    steps: Object.entries(states).map(([name, state], index) => ({ folder: `${index}-${name}`, name, state, evidence: '' })),
  });
  const record_of = (extra: Partial<ClusterRecord> = {}): ClusterRecord => ({ name: 'd', created: '', region: 'r', baseDomain: 'example', steps: {}, ids: {}, ...extra });

  it('says where a cluster stands in one word', () => {
    expect(condition_derive(cluster_with({ run: 'not done' }), record_of(), null, false)).toBe('SIZING');
    expect(condition_derive(cluster_with({ run: 'done' }), record_of(), null, false)).toBe('UP');
    expect(condition_derive(cluster_with({ 'infra-plan': 'done', run: 'not done' }), record_of(), null, false)).toBe('PLANNED');
    // SERVING is read from a ChRIS on it whose smoke passed, never from a step of the build.
    expect(condition_derive(cluster_with({ run: 'done', smoke: 'done' }), record_of(), null, false)).toBe('UP');
    expect(condition_derive(cluster_with({ run: 'done' }), record_of(), null, false, true)).toBe('SERVING');
    expect(condition_derive(cluster_with({ run: 'failed' }), record_of(), null, false)).toBe('FAILED');
    expect(condition_derive(cluster_with({ run: 'running' }), record_of(), null, false)).toBe('BUILDING');
    expect(condition_derive(cluster_with({ run: 'failed' }), record_of(), 'build', false)).toBe('BUILDING');
    expect(condition_derive(cluster_with({ run: 'done' }), record_of(), 'build', true)).toBe('ASKING');
    expect(condition_derive(cluster_with({ run: 'done' }), record_of({ gone: 'x' }), null, true)).toBe('GONE');
    expect(condition_derive(cluster_with({ run: 'done' }), null, null, false)).toBe('UP');
    expect(condition_derive({ ...cluster_with({}), origin: 'found' }, null, null, false)).toBe('PARTLY BUILT');
    expect(condition_derive(cluster_with({ 'infra-apply': 'done' }), record_of({ adopted: { from: 'the tenancy', at: 'now' } }), null, false)).toBe('UP');
    expect(condition_derive(cluster_with({ 'infra-apply': 'done' }), record_of({ steps: { 'infra-apply': { state: 'done', started: 'now' } } }), null, false)).toBe('PARTLY BUILT');
    // A teardown under way is said before the steps, the question or the lock; gone only once it ends.
    expect(condition_derive(cluster_with({ run: 'done' }), record_of(), 'teardown', true, true)).toBe('TEARING DOWN');
  });

  it('reads the teardown as the running task, one step of its own', () => {
    const store = { record_read: (): ClusterRecord => record_of(), file_read: (): null => null, spec_read: (): null => null, folder_derive: (): string => '/nowhere' } as unknown as ClusterStore;
    const job = { id: 'd-teardown', source: 'steps', label: 'teardown d', state: 'running', started: '2026-11-03T14:54:55.990Z', data: {} } as unknown as JobRecord;
    const readout = clusterReadout_build(cluster_with({ run: 'done' }), store, job);
    expect(readout.condition).toBe('TEARING DOWN');
    expect(readout.running).toEqual({ job: 'd-teardown', step: 'teardown', since: '2026-11-03T14:54:55.990Z' });
    expect(clusterRun_derive({ ...job, state: 'done' } as JobRecord)).toBeNull();
    expect(clusterRun_derive({ ...job, id: 'd-build' } as JobRecord)).toBe('build');
  });

  it('says a kept verify that does not read as kept and unread, never as none', () => {
    const store_with = (verifyText: string | null): ClusterStore => ({ record_read: (): ClusterRecord => record_of(), file_read: (_name: string, file: string): string | null => (file === 'verify.json' ? verifyText : null), spec_read: (): null => null, folder_derive: (): string => '/nowhere' }) as unknown as ClusterStore;
    const unread = clusterReadout_build(cluster_with({ run: 'done' }), store_with('{"at":"x","checks":{}}'), undefined).verify;
    expect(unread?.checks).toEqual([expect.objectContaining({ name: 'verify.json', ok: null, how: 'reads' })]);
    expect(unread?.checks[0]?.detail).toMatch(/^not readable: checks: /);
    expect(clusterReadout_build(cluster_with({ run: 'done' }), store_with(null), undefined).verify).toBeNull();
  });

  it('names what is refused on each kind of cluster', () => {
    expect(refusals_derive(cluster_with({}), null)).toEqual({ build: 'not recorded on this host', teardown: 'not recorded on this host' });
    // An adopted cluster is torn down as a built one is: the lock is its only guard.
    expect(refusals_derive(cluster_with({}), record_of({ adopted: { from: '~/h', at: '' } }))).toEqual({ build: 'adopted from ~/h', teardown: 'protected: cluster protect d off allows teardown' });
    expect(refusals_derive(cluster_with({}), record_of({ adopted: { from: '~/h', at: '' }, protected: false }))).toEqual({ build: 'adopted from ~/h' });
    expect(refusals_derive(cluster_with({}), record_of({ gone: 'x' }))).toEqual({ build: 'torn down', teardown: 'already torn down' });
    expect(refusals_derive(cluster_with({}), record_of({ protected: false }))).toEqual({});
  });

  it('names no next step on a cluster not built on here', () => {
    const root: string = mkdtempSync(join(tmpdir(), 'stratus-readout-'));
    const store: ClusterStore = new ClusterStore(root);
    store.create(record_of({ adopted: { from: '~/h', at: '' } }), SPEC_DEFAULT);
    expect(clusterReadout_build(cluster_with({ run: 'done' }), store, undefined).next).toBeNull();
    store.record_update('d', (record: ClusterRecord): void => { delete record.adopted; });
    expect(clusterReadout_build(cluster_with({ run: 'done' }), store, undefined).next).toBe('compartment');
    rmSync(root, { recursive: true, force: true });
  });

  it('groups a plan by action and kind, a replacement once, drift apart', () => {
    const summary = planSummary_build({ ref: 'p', rows: [
      { action: 'create', kind: 'instances', name: 'a' },
      { action: 'create', kind: 'loadbalancers', name: 'lb' },
      { action: 'destroy', kind: 'loadbalancers', name: 'lb' },
      { action: 'change', kind: 'instances', name: 'b', drift: true },
      { action: 'change', kind: 'instances', name: 'c' },
      { action: 'destroy', kind: 'volumes', name: 'v' },
    ] }, null);
    expect(summary).toMatchObject({ create: 1, replace: 1, change: 1, drift: 1, destroy: 1, at: null });
    expect(summary.groups).toEqual([
      { action: 'create', kind: 'instances', count: 1, names: ['a'] },
      { action: 'replace', kind: 'loadbalancers', count: 1, names: ['lb'] },
      { action: 'drift', kind: 'instances', count: 1, names: ['b'] },
      { action: 'change', kind: 'instances', count: 1, names: ['c'] },
      { action: 'destroy', kind: 'volumes', count: 1, names: ['v'] },
    ]);
  });
});
