/**
 * @file Day-2 workers over the fakes: a single node built with its workers
 * (COMPACT, 1 + 1), `cluster grow` adding more, the step repeating nothing,
 * the nodes' certificate requests approved by name, the cost asked, the
 * teardown taking them; and the OCI half's `add-nodes` stack.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferSink, HeadlessSurface, JobRunner, runner_install, sink_set, surface_set, type JobRecord, type PromptRequest } from '@fnndsc/brasa/core';
import { ansi_strip } from '@fnndsc/menu';
import { FakeDriver, fakeCloud_sample } from '../src/cloud/fake/driver.js';
import { FakeBuildWorld, FakeCloudBuilder, FakeInstaller } from '../src/cloud/fake/builder.js';
import { csrRequest_make } from '../src/cloud/fake/dayTwo.js';
import { ClusterStore, type ClusterRecord } from '../src/cluster/state.js';
import { FIPS_REFUSAL, SPEC_DEFAULT, type ClusterSpec } from '../src/cluster/spec.js';
import { buildRun_make, STEPS_SOURCE, teardownJob_id, type BuildDeps } from '../src/cluster/steps.js';
import { teardownRun_make } from '../src/cluster/teardown.js';
import { CLIENT_SIGNER, csrCommonName_read, csrNode_read, csrs_approve, hostNodes_read, NODE_BOOTSTRAPPER, SERVING_SIGNER, workersState_read, workersStep_run } from '../src/cluster/workers.js';
import { workersCost_compute } from '../src/cluster/sizing.js';
import { ClusterTree } from '../src/vfs/clusters.js';
import { fakeChrisWork, worldReach_make, FakeKube, type FakeNode } from '../src/kube/fakeKube.js';
import type { ClusterCommandContext } from '../src/commands/cluster.js';
import type { BuildCommandContext } from '../src/commands/build.js';
import { growAsk_check, growWorkers_read } from '../src/commands/grow.js';
import { cluster_run } from './support/commandRun.js';

const plain = (text: string | undefined): string => ansi_strip(text ?? '');

/** A surface that may start tasks and answers every question as told. */
class GrantedSurface extends HeadlessSurface {
  answers: string[] = [];
  asked: string[] = [];
  purposes: Array<string | undefined> = [];
  constructor(tasks: boolean) {
    super();
    (this.capabilities as { tasks?: boolean }).tasks = tasks;
  }
  override async prompt(request: PromptRequest): Promise<string> {
    this.asked.push(request.message);
    this.purposes.push(request.purpose);
    return this.answers.shift() ?? 'n';
  }
}

describe('day-2 workers over the fakes', () => {
  let root: string;
  let store: ClusterStore;
  let world: FakeBuildWorld;
  let installer: FakeInstaller;
  let deps: BuildDeps;
  let runner: JobRunner;
  let surface: GrantedSurface;
  let context: ClusterCommandContext;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stratus-workers-'));
    store = new ClusterStore(join(root, 'clusters'));
    world = new FakeBuildWorld(0);
    installer = new FakeInstaller(world);
    deps = {
      store, builder: new FakeCloudBuilder(world), installer, zones: 3, version: '4.22', pollMs: 0, hostsWaitMs: 1000, installWaitMs: 1000, verifyWaitMs: 0,
      reach: worldReach_make(world), chris: fakeChrisWork,
    };
    surface = new GrantedSurface(true);
    surface_set(surface);
    runner = new JobRunner(join(root, 'jobs'), [{ id: STEPS_SOURCE, label: 'build steps' }]);
    runner_install(runner);
    sink_set(new BufferSink());
    const driver: FakeDriver = new FakeDriver(fakeCloud_sample()).built_see(world);
    const clusters: ClusterTree = new ClusterTree({ owner: (): string => 'rudolph', now: (): Date => new Date('2026-12-13T12:00:00Z'), store });
    const build: BuildCommandContext = { clusters, store, driver, region: (): string => 'us-ashburn-1', deps, baseDomain: 'fake.example' };
    context = { clusters, driver, region: (): string => 'us-ashburn-1', clustersPath: (): string => '/net/oci/fnndsc/clusters', build };
  });
  afterEach(() => { runner_install(null); surface_set(new HeadlessSurface()); rmSync(root, { recursive: true, force: true }); });

  /** Builds a single node with the given workers, answering yes to the two questions a build asks. */
  const solo_build = async (workers: string): Promise<string> => {
    expect((await cluster_run(context, ['new', 'solo', '--plane', '1x8/24', '--workers', workers])).status).toBe('ok');
    surface.answers = ['y', 'y'];
    return plain((await cluster_run(context, ['build', 'solo'])).rendered);
  };

  it('builds COMPACT end to end: the single node installs alone, then its worker joins as a day-2 worker, its certificates approved', async () => {
    expect(await solo_build('1x4/40')).toBe('solo: every step done\n');
    // Two questions only: what a build makes, and billing, whose cost carried the worker.
    expect(surface.purposes).toEqual(['stratus.cluster.build.prepare', 'stratus.cluster.build.bill']);
    expect(surface.asked[1]).toMatch(/\(compute and memory \(12 vCPU, 64 GiB\)/);
    expect(installer.created.get('solo')).toBe(1);
    // Asked for with FIPS off, the default; FIPS on is refused, and cluster grow never asks.
    expect(installer.fips.get('solo')).toBe(false);
    expect((await cluster_run(context, ['new', 'solo', '--fips', 'on'])).renderedErr).toBe(`cluster new: --fips on is refused: ${FIPS_REFUSAL}\n`);
    expect(store.spec_read('solo')?.spec?.fips).toBe(false);
    const record: ClusterRecord = store.record_read('solo') as ClusterRecord;
    expect(record.ids).toMatchObject({ installWorkers: '0', workersAccepted: '1' });
    // The install's plan held the node alone; the worker came by its own stack.
    expect(record.steps['hosts']?.note).toBe('1 of 1 hosts registered and ready');
    expect(installer.imported).toEqual(['solo']);
    const state = workersState_read(store, 'solo');
    expect(state).toMatchObject({ clusterId: 'day2-solo', infraEnvId: 'day2env-solo', version: '4.22.3' });
    expect(state.batches).toEqual([expect.objectContaining({
      count: 1, stackRef: 'fake-workers-solo-1', isoObject: 'solo-workers-1.iso', hosts: { 'host-solo-compute-1': 'solo-compute-1' },
      installing: ['host-solo-compute-1'], approved: ['csr-solo-compute-1-client', 'csr-solo-compute-1-serving'], joinedAt: expect.any(String),
    })]);
    expect(record.steps['workers']?.note).toBe('1 workers: solo-compute-1 joined');
    expect(store.secret_read('solo', 'workers-iso-link-1')).toContain('solo-workers-1.iso');
    // verify counts the spec: one node and one worker, both Ready.
    expect(record.steps['verify']).toMatchObject({ state: 'done' });
    expect(JSON.parse(store.file_read('solo', 'verify.json') as string).checks.find((check: { name: string }) => check.name === 'nodes')).toMatchObject({ ok: true, detail: '2/2 Ready' });
  });

  it('builds BASIC (1 + 2) as one batch of two', async () => {
    expect(await solo_build('2x4/40')).toBe('solo: every step done\n');
    expect(workersState_read(store, 'solo').batches.map((batch) => [batch.count, Object.values(batch.hosts).sort()])).toEqual([[2, ['solo-compute-1', 'solo-compute-2']]]);
  });

  /** Builds a three-node control plane with the given workers, answering yes to the two questions a build asks. */
  const standard_build = async (workers: string): Promise<string> => {
    expect((await cluster_run(context, ['new', 'std', '--plane', '3x8/24', '--workers', workers])).status).toBe('ok');
    surface.answers = ['y', 'y'];
    return plain((await cluster_run(context, ['build', 'std'])).rendered);
  };

  it('builds STANDARD (3 + 3) the same way: the control plane installs alone, then its workers join, then verify counts 6', async () => {
    expect(await standard_build('3x4/40')).toBe('std: every step done\n');
    expect(surface.purposes).toEqual(['stratus.cluster.build.prepare', 'stratus.cluster.build.bill']);
    const record: ClusterRecord = store.record_read('std') as ClusterRecord;
    expect(installer.created.get('std')).toBe(3);
    expect(record.ids).toMatchObject({ installWorkers: '0', workersAccepted: '3' });
    // The install took the control plane alone: its plan made no worker, and three hosts registered.
    expect(JSON.parse(store.file_read('std', 'plan.json') as string).rows.filter((row: { kind: string; name: string }) => row.kind === 'instances').map((row: { name: string }) => row.name)).toEqual(['std-cp-0', 'std-cp-1', 'std-cp-2']);
    expect(record.steps['hosts']?.note).toBe('3 of 3 hosts registered and ready');
    expect(record.steps['workers']?.note).toBe('3 workers: std-compute-1, std-compute-2, std-compute-3 joined');
    expect(JSON.parse(store.file_read('std', 'verify.json') as string).checks.find((check: { name: string }) => check.name === 'nodes')).toMatchObject({ ok: true, detail: '6/6 Ready' });
  });

  it('cluster grow adds to a three-node cluster through the same step', async () => {
    expect(await standard_build('0x4/40')).toBe('std: every step done\n');
    expect(store.record_read('std')?.steps['workers']?.note).toBe('no day-2 workers: 0 installed with the cluster');
    surface.answers = ['y'];
    expect(plain((await cluster_run(context, ['grow', 'std', '--workers', '2x4/40'])).rendered)).toBe('std: grown to 2 workers; every step done\n');
    expect(workersState_read(store, 'std').batches.map((batch) => Object.values(batch.hosts).sort())).toEqual([['std-compute-1', 'std-compute-2']]);
    expect(JSON.parse(store.file_read('std', 'verify.json') as string).checks.find((check: { name: string }) => check.name === 'nodes')).toMatchObject({ detail: '5/5 Ready' });
  });

  it('an older cluster installed with its workers keeps them: grow pins them and adds beyond', async () => {
    expect(await standard_build('0x4/40')).toBe('std: every step done\n');
    // As a cluster planned before the count was pinned, with two workers installed with it.
    store.spec_declare('std', { ...(store.spec_read('std')?.spec as ClusterSpec), workers: { ...SPEC_DEFAULT.workers, count: 2, vcpu: 4, ramGib: 40 } });
    store.record_update('std', (record: ClusterRecord): void => { delete record.ids['installWorkers']; delete record.ids['workersAccepted']; });
    surface.answers = ['y'];
    await cluster_run(context, ['grow', 'std', '--workers', '3']);
    const record: ClusterRecord = store.record_read('std') as ClusterRecord;
    expect(record.ids['installWorkers']).toBe('2');
    expect(surface.asked.at(-1)).toMatch(/^cluster grow std: adds 1 day-2 worker /);
    expect(workersState_read(store, 'std').batches.map((batch) => batch.count)).toEqual([1]);
    expect(record.steps['workers']?.note).toBe('3 workers: std-compute-1 joined');
  });

  it('the workers step creates once, then reuses: run again it repeats nothing', async () => {
    await solo_build('1x4/40');
    store.record_update('solo', (record: ClusterRecord): void => { record.steps['workers'] = { state: 'not done' }; });
    const again: JobRecord = await runner.job_start(STEPS_SOURCE, 'again', 'again', buildRun_make('solo', 'workers', deps)).finished;
    expect(again.state).toBe('done');
    expect(store.record_read('solo')?.steps['workers']?.note).toBe('1 workers: 1 joined after the install');
    expect(installer.imported).toEqual(['solo']);
    expect([...world.workerStacks.keys()]).toEqual(['fake-workers-solo-1']);
    expect(workersState_read(store, 'solo').batches).toHaveLength(1);
  });

  it('a spec raised outside grow stops before the workers step until the cost is accepted', async () => {
    await solo_build('1x4/40');
    expect(plain((await cluster_run(context, ['new', 'solo', '--workers', '2x4/40'])).rendered)).toContain('workers 1x4/40 → 2x4/40');
    store.record_update('solo', (record: ClusterRecord): void => { record.steps['workers'] = { state: 'not done' }; record.steps['verify'] = { state: 'not done' }; });
    surface.answers = ['y', 'n'];
    expect(plain((await cluster_run(context, ['build', 'solo'])).rendered)).toBe('stopped before workers; no worker is added (cluster build solo asks again)\n');
    expect(surface.purposes.at(-1)).toBe('stratus.cluster.workers.bill');
    expect(surface.asked.at(-1)).toMatch(/^cluster build solo: adds 1 day-2 worker \(4 vCPU 40 GiB each\), billing \+\$0\.\d+ an hour \(1 worker: compute and memory \(4 vCPU, 40 GiB\), 120 GiB of boot volume\); the cluster then bills at \$/);
    expect(world.workerStacks.size).toBe(1);
  });

  it('cluster grow takes a three-node cluster from 3 workers to 5: one more batch, asked with its cost, verified at the new count', async () => {
    expect((await cluster_run(context, ['new', 'std', '--plane', '3x8/24', '--workers', '3x4/40'])).status).toBe('ok');
    surface.answers = ['y', 'y'];
    await cluster_run(context, ['build', 'std']);
    surface.answers = ['y'];
    const grown = await cluster_run(context, ['grow', 'std', '--workers', '5']);
    expect(plain(grown.rendered)).toBe('std: grown to 5 workers; every step done\n');
    expect(surface.purposes.at(-1)).toBe('stratus.cluster.workers.bill');
    expect(surface.asked.at(-1)).toMatch(/^cluster grow std: adds 2 day-2 workers \(4 vCPU 40 GiB each\), billing \+\$\d\.\d\d an hour \(2 workers: compute and memory \(8 vCPU, 80 GiB\)/);
    const state = workersState_read(store, 'std');
    expect(state.batches.map((batch) => batch.count)).toEqual([3, 2]);
    expect(Object.values(state.batches[1]?.hosts ?? {}).sort()).toEqual(['std-compute-4', 'std-compute-5']);
    expect(installer.imported).toEqual(['std']);
    const record: ClusterRecord = store.record_read('std') as ClusterRecord;
    expect(record.ids['workersAccepted']).toBe('5');
    expect(record.steps['workers']?.note).toBe('5 workers: std-compute-4, std-compute-5 joined');
    expect(JSON.parse(store.file_read('std', 'verify.json') as string).checks.find((check: { name: string }) => check.name === 'nodes')).toMatchObject({ detail: '8/8 Ready' });
    expect(store.spec_read('std')?.spec?.workers.count).toBe(5);
  });

  it('refuses a third worker on a single control-plane node, at cluster new and at cluster grow, even asked again', async () => {
    const ceiling: string = 'a single control-plane node takes at most 2 workers (Red Hat\'s tested maximum), not 3: for more, build a STANDARD cluster (3 control-plane nodes); the file store keeps ChRIS\'s files across the rebuild';
    expect((await cluster_run(context, ['new', 'solo', '--plane', '1x8/24', '--workers', '3x4/40'])).renderedErr).toContain(ceiling);
    expect(await solo_build('2x4/40')).toBe('solo: every step done\n');
    expect((await cluster_run(context, ['grow', 'solo', '--workers', '3'])).renderedErr).toBe(`cluster grow: solo: ${ceiling}\n`);
    expect(store.spec_read('solo')?.spec?.workers.count).toBe(2);
  });

  it('cluster grow refuses fewer workers, the same count, another size, a cluster not installed, and a READ session', async () => {
    expect((await cluster_run(context, ['new', 'std', '--plane', '3x8/24', '--workers', '3x4/40'])).status).toBe('ok');
    expect((await cluster_run(context, ['grow', 'std', '--workers', '5'])).renderedErr).toBe('cluster grow: std is not installed yet: cluster build std installs it, and adds the spec\'s workers after (cluster new std --workers 5 sets them)\n');
    surface.answers = ['y', 'y'];
    await cluster_run(context, ['build', 'std']);
    expect((await cluster_run(context, ['grow', 'std', '--workers', '2'])).renderedErr).toBe('cluster grow: std has 3 workers; 2 is fewer: workers are only added, never removed here\n');
    expect((await cluster_run(context, ['grow', 'std', '--workers', '3'])).renderedErr).toBe('cluster grow: std has 3 workers already: nothing to add\n');
    expect((await cluster_run(context, ['grow', 'std', '--workers', '5x8/32'])).renderedErr).toBe('cluster grow: std\'s workers are 4 vCPU 40 GiB: all workers are one size (--workers 5 adds them at that size)\n');
    expect((await cluster_run(context, ['grow', 'std', '--workers', 'many'])).renderedErr).toBe('cluster grow: --workers takes <count> or <count>x<vCPU>/<GiB>, as 3 or 3x4/40, not \'many\'\n');
    expect((await cluster_run(context, ['grow', 'std'])).renderedErr).toBe('cluster grow: std: --workers <count> is needed: how many workers it has once grown\n');
    // A no to the cost changes nothing.
    surface.answers = ['n'];
    expect(plain((await cluster_run(context, ['grow', 'std', '--workers', '4'])).rendered)).toBe('std keeps its 3 workers; nothing changed (cluster grow std asks again)\n');
    expect(store.spec_read('std')?.spec?.workers.count).toBe(3);
    surface_set(new GrantedSurface(false));
    expect((await cluster_run(context, ['grow', 'std', '--workers', '4'])).renderedErr).toMatch(/^cluster grow: std: Operation not permitted: entered as READ/);
    // The step itself refuses a spec asking fewer than the cluster has.
    surface_set(surface);
    store.spec_declare('std', { ...(store.spec_read('std')?.spec as ClusterSpec), workers: { ...SPEC_DEFAULT.workers, count: 1, vcpu: 4, ramGib: 40 } });
    store.record_update('std', (record: ClusterRecord): void => { record.steps['workers'] = { state: 'not done' }; });
    const refused: JobRecord = await runner.job_start(STEPS_SOURCE, 'fewer', 'fewer', buildRun_make('std', 'workers', deps)).finished;
    expect(refused.outcome).toContain('workers: the spec asks for 1 workers and the cluster has 3: stratus only adds workers, it never removes them');
  });

  it('reads a --workers value as a count at the size kept, or a size of its own', () => {
    expect(growWorkers_read('5', { ...SPEC_DEFAULT.workers, count: 3, vcpu: 4, ramGib: 40 })).toMatchObject({ count: 5, vcpu: 4, ramGib: 40 });
    expect(growWorkers_read('2x4/40', SPEC_DEFAULT.workers)).toMatchObject({ count: 2, vcpu: 4, ramGib: 40 });
    // A cluster with no workers yet takes any size.
    expect(growAsk_check('solo', SPEC_DEFAULT, { ...SPEC_DEFAULT.workers, count: 2, vcpu: 4, ramGib: 40 })).toBeNull();
  });

  it('a teardown takes the day-2 workers: their stacks before the cluster\'s, their images, and the day-2 cluster at the installer', async () => {
    await solo_build('1x4/40');
    const torn: JobRecord = await runner.job_start(STEPS_SOURCE, teardownJob_id('solo'), 'teardown solo', teardownRun_make(store, deps.builder, installer, 'solo', [])).finished;
    expect(torn.state).toBe('done');
    const steps = store.record_read('solo')?.teardown?.steps ?? {};
    expect(steps['workers']).toMatchObject({ state: 'done', note: '1 day-2 workers\' stack and their machines' });
    expect(steps['image']?.note).toBe('the images solo-discovery.iso, solo-workers-1.iso and their links');
    expect(steps['installer']?.note).toBe('the installer\'s cluster and infra-env, the day-2 cluster and its infra-env');
    expect(world.workerStacks.size).toBe(0);
    expect(installer.deleted).toEqual(['day2-solo', 'cluster-solo']);
  });

  it('a teardown finds a workers\' stack the record lost, by the cloud\'s own word', async () => {
    await solo_build('1x4/40');
    store.file_write('solo', 'workers.json', '{"batches":[]}\n');
    await runner.job_start(STEPS_SOURCE, teardownJob_id('solo'), 'teardown solo', teardownRun_make(store, deps.builder, installer, 'solo', [])).finished;
    expect(world.workerStacks.size).toBe(0);
  });

  it('cluster plan prices the day-2 workers of a single node', async () => {
    expect((await cluster_run(context, ['new', 'solo', '--plane', '1x8/24', '--workers', '2x4/40'])).status).toBe('ok');
    expect(plain((await cluster_run(context, ['plan', 'solo'])).rendered)).toMatch(/\n {6}2 workers join after the install \(day-2: a single node installs alone\), \+\$\d\.\d\d an hour \(2 workers: compute and memory \(8 vCPU, 80 GiB\), 240 GiB of boot volume\) of the cost above\n/);
  });
});

describe('the day-2 nodes\' certificate requests', () => {
  const pending = (name: string, signer: string, username: string, commonName: string) => ({ metadata: { name }, spec: { signerName: signer, username, request: csrRequest_make(commonName) }, status: {} });

  it('reads the node a request is for: a client one by its common name, a serving one by its asker, both agreeing', () => {
    expect(csrCommonName_read(csrRequest_make('system:node:solo-compute-1'))).toBe('system:node:solo-compute-1');
    expect(csrCommonName_read(Buffer.from('not a request').toString('base64'))).toBeNull();
    expect(csrNode_read(pending('a', CLIENT_SIGNER, NODE_BOOTSTRAPPER, 'system:node:w1'))).toBe('w1');
    expect(csrNode_read(pending('b', SERVING_SIGNER, 'system:node:w1', 'system:node:w1'))).toBe('w1');
    // Asked by anyone else, for another name, of another signer, or answered already: not a new node's.
    expect(csrNode_read(pending('c', CLIENT_SIGNER, 'system:admin', 'system:node:w1'))).toBeNull();
    expect(csrNode_read(pending('d', SERVING_SIGNER, 'system:node:w1', 'system:node:w2'))).toBeNull();
    expect(csrNode_read(pending('e', 'kubernetes.io/legacy-unknown', 'system:node:w1', 'system:node:w1'))).toBeNull();
    expect(csrNode_read(pending('f', CLIENT_SIGNER, NODE_BOOTSTRAPPER, 'cluster-admin'))).toBeNull();
    expect(csrNode_read({ ...pending('g', CLIENT_SIGNER, NODE_BOOTSTRAPPER, 'system:node:w1'), status: { conditions: [{ type: 'Denied' }] } })).toBeNull();
  });

  it('approves the batch\'s own nodes\' requests and no other\'s', async () => {
    const csrs = [pending('mine', CLIENT_SIGNER, NODE_BOOTSTRAPPER, 'system:node:w1'), pending('theirs', CLIENT_SIGNER, NODE_BOOTSTRAPPER, 'system:node:stranger')];
    const approved: string[] = [];
    const kube: FakeKube = new FakeKube({ nodes: [], signing: { csrs_list: (): unknown[] => csrs, csr_approve: (name: string): void => { approved.push(name); } } });
    expect(await csrs_approve(kube, new Set(['w1']))).toEqual([{ csr: 'mine', node: 'w1' }]);
    expect(approved).toEqual(['mine']);
    expect(kube.made).toEqual(['/apis/certificates.k8s.io/v1/certificatesigningrequests/mine/approval']);
    await expect(csrs_approve({ json_get: async () => ({ items: [] }), text_get: async () => '', json_post: async () => ({}), delete: async () => undefined }, new Set(['w1']))).rejects.toThrow('this session cannot approve a certificate signing request');
  });
});

describe('the names day-2 hosts join under', () => {
  const DOMAIN: string = '.privateocp.openshiftvcn.oraclevcn.com';
  const node = (name: string): FakeNode => ({ name, zone: 'AD-1', shape: 'VM.Standard.E5.Flex' });

  it('takes a host by its own name and in the cluster\'s nodes\' domain, and in no other', async () => {
    const kube: FakeKube = new FakeKube({ nodes: [node(`solo-cp-1${DOMAIN}`)] });
    expect([...await hostNodes_read(kube, ['solo-compute-1'])]).toEqual(['solo-compute-1', `solo-compute-1${DOMAIN}`]);
    expect([...await hostNodes_read(new FakeKube({ nodes: [node('solo-cp-1')] }), ['solo-compute-1'])]).toEqual(['solo-compute-1']);
  });

  it('joins hosts first seen under their network address, whose nodes carry whole names (as on OCI, 2026-12-28)', async () => {
    const spec: ClusterSpec = { ...SPEC_DEFAULT, workers: { ...SPEC_DEFAULT.workers, count: 1 } };
    const files: Map<string, string> = new Map();
    const store = {
      record_read: () => ({ name: 'solo', ids: { installWorkers: '0' }, steps: {} }),
      file_read: (_name: string, file: string): string | null => files.get(file) ?? null,
      file_write: (_name: string, file: string, text: string): void => { files.set(file, text); },
    } as unknown as ClusterStore;
    // The run before stopped here: the machine is made, its host installing, recorded under its network address.
    store.file_write('solo', 'workers.json', JSON.stringify({ clusterId: 'day2', infraEnvId: 'env', version: '4.22', batches: [{ count: 1, hosts: { h1: '02-00-17-27-8b-83' }, installing: ['h1'], approved: [], appliedAt: '2026-12-28T14:21:56Z' }] }));
    const nodes: FakeNode[] = [node(`solo-cp-1${DOMAIN}`)];
    const asks = (name: string, commonName: string) => ({ metadata: { name }, spec: { signerName: CLIENT_SIGNER, username: NODE_BOOTSTRAPPER, request: csrRequest_make(commonName) }, status: {} });
    const approved: string[] = [];
    const kube = new FakeKube({ nodes, signing: {
      csrs_list: (): unknown[] => approved.length > 0 ? [] : [asks('mine', `system:node:solo-compute-1${DOMAIN}`), asks('foreign', 'system:node:solo-compute-1.elsewhere.example')],
      csr_approve: (name: string): void => { approved.push(name); nodes.push(node(`solo-compute-1${DOMAIN}`)); },
    } });
    const installer = { id: 'stub', hosts_list: async () => [{ id: 'h1', name: 'solo-compute-1', zone: '', role: 'worker', registered: '', ready: false }] };
    const said: string[] = [];
    const note: string = await workersStep_run({
      name: 'solo', spec, store, builder: {}, installer, kube_make: () => kube, log: (line: string): void => { said.push(line); },
      signal: new AbortController().signal, pollMs: 0, hostsWaitMs: 500, installWaitMs: 500, progress_set: (): void => undefined,
    } as unknown as Parameters<typeof workersStep_run>[0]);
    expect(note).toBe('1 workers: solo-compute-1 joined');
    expect(approved).toEqual(['mine']);
    expect(said).toEqual([`solo-compute-1${DOMAIN}: certificate request mine approved`]);
    expect(workersState_read(store, 'solo').batches[0]).toMatchObject({ hosts: { h1: 'solo-compute-1' }, approved: ['mine'], joinedAt: expect.any(String) });
  });
});

describe('what day-2 workers cost', () => {
  it('prices the workers added: compute, memory and boot volume', () => {
    const spec: ClusterSpec = { ...SPEC_DEFAULT, workers: { ...SPEC_DEFAULT.workers, count: 0, vcpu: 4, ramGib: 40 } };
    const shape = { name: 'VM.Standard.E5.Flex', family: 'E5', flexible: true, vcpuPerCore: 2 } as unknown as Parameters<typeof workersCost_compute>[2];
    const prices = [{ shape: 'VM.Standard.E5.Flex', vcpuHour: 0.015, gibHour: 0.002, currency: 'USD' }] as unknown as Parameters<typeof workersCost_compute>[3];
    const cost = workersCost_compute(spec, 2, shape, prices, null);
    expect(cost).toEqual({ hourly: 8 * 0.015 + 80 * 0.002, currency: 'USD', covers: '2 workers: compute and memory (8 vCPU, 80 GiB)' });
    const services = { volumeGibMonth: 0.0255, vpuGibMonth: 0.0017, balancerHour: 0.0113, balancerMbpsHour: 0.0001 } as unknown as Parameters<typeof workersCost_compute>[4];
    const whole = workersCost_compute(spec, 2, shape, prices, services);
    expect(whole?.hourly).toBeCloseTo(8 * 0.015 + 80 * 0.002 + (240 * (0.0255 + 10 * 0.0017)) / 730, 6);
    expect(whole?.covers).toBe('2 workers: compute and memory (8 vCPU, 80 GiB), 240 GiB of boot volume');
    expect(workersCost_compute(spec, 2, undefined, prices, null)).toBeNull();
  });
});
