/**
 * @file A ChRIS on a cluster, by its own name (docs/stratus.adoc,
 * d18-split): `chris deploy <name> --on <cluster>` over a cluster built on
 * the fake cloud, its three phases in one task, its record and secrets kept
 * under its name on the host and in the tenancy's vault, a replay that asks
 * nothing, a failure that resumes at its phase, the refusals, `--plan`, and
 * the cluster's status naming the ChRIS on it.
 */
import type { Registrar, RegistrarRecord } from '../src/chris/registrar.js';
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferSink, HeadlessSurface, JobRunner, runner_get, runner_install, sink_set, surface_set, type PromptRequest } from '@fnndsc/brasa/core';
import { ansi_strip, STRATUS_CHRIS_PLAN_MODEL_KIND, type ChrisPlanModel } from '@fnndsc/menu';
import { FakeBuildWorld, FakeCloudBuilder, FakeInstaller } from '../src/cloud/fake/builder.js';
import { cubeDns_ensure, hostDns_ensure } from '../src/chris/address.js';
import { CHRIS_ADMIN_FILE } from '../src/chris/clusterRun.js';
import { chrisKeepName_derive, chrisKept_merge, type ChrisKept } from '../src/chris/keep.js';
import { ChrisStore, chrisRoot_derive, chrisStore_beside, type ChrisRecord } from '../src/chris/store.js';
import { CHRIS_JOBS } from '../src/chris/deploy.js';
import { clusterSummary_read } from '../src/cluster/readout.js';
import type { ClusterRecord, ClusterStore } from '../src/cluster/state.js';
import { STEPS_SOURCE, type BuildDeps } from '../src/cluster/steps.js';
import { builtCluster_read, type ShownCluster } from '../src/cluster/view.js';
import type { ChrisCommandContext } from '../src/commands/chris.js';
import { fakeChrisWork, verifyReach_fake } from '../src/kube/fakeKube.js';
import type { ChrisCall, ChrisWork, HostResult } from '../src/kube/chris.js';
import { NetStore } from '../src/net/state.js';
import { VmStore } from '../src/vm/state.js';
import { builtClusters_make } from './support/builtCluster.js';
import { chris_run } from './support/commandRun.js';

const plain = (text: string | undefined): string => ansi_strip(text ?? '');

/** The fake world's ChRIS, counting each phase and failing the seed as many times as told. */
class CountedWork implements ChrisWork {
  calls: string[] = [];
  seen: ChrisCall[] = [];
  seedFailures: number = 0;
  async deploy(call: ChrisCall): Promise<string> { this.calls.push('deploy'); this.seen.push(call); return fakeChrisWork.deploy(call); }
  async seed(call: ChrisCall): Promise<string> {
    this.calls.push('seed');
    if (this.seedFailures > 0) { this.seedFailures--; throw new Error('chrisomatic could not reach CUBE'); }
    return fakeChrisWork.seed(call);
  }
  async smoke(call: ChrisCall): Promise<string> { this.calls.push('smoke'); return fakeChrisWork.smoke(call); }
  async adminPassword_read(call: ChrisCall): Promise<string> { return fakeChrisWork.adminPassword_read(call); }
  async cubePython_run(call: ChrisCall, program: string): Promise<HostResult> { return fakeChrisWork.cubePython_run(call, program); }
}

describe('chris deploy <name> --on <cluster>', () => {
  let root: string;
  let clusters: ClusterStore;
  let chris: ChrisStore;
  let world: FakeBuildWorld;
  let work: CountedWork;
  let runner: JobRunner;
  let context: ChrisCommandContext;
  let surface: HeadlessSurface & { answers: string[]; asked: string[] };

  /** The cluster's build passed verify. */
  const verified = (name: string = 'harbor'): void => {
    clusters.record_update(name, (record: ClusterRecord): void => { record.steps['verify'] = { state: 'done', note: '10 of 10 pass' }; });
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stratus-chris-cluster-'));
    clusters = builtClusters_make(['harbor', 'quay']);
    chris = chrisStore_beside(clusters.root);
    world = new FakeBuildWorld(0);
    work = new CountedWork();
    const builder: FakeCloudBuilder = new FakeCloudBuilder(world);
    const deps: BuildDeps = { store: clusters, builder, installer: new FakeInstaller(world), zones: 3, version: '4.22', pollMs: 0, hostsWaitMs: 0, installWaitMs: 0, reach: verifyReach_fake(() => []), chris: work };
    context = {
      vms: new VmStore(join(root, 'vms')), nets: new NetStore(join(root, 'nets')), builder,
      resolve: async (): Promise<string[]> => [], nameservers_get: async (): Promise<string[]> => [], registrar: null, status_get: async (): Promise<number | null> => 200,
      clusters: { clusters, chris, deps },
    };
    surface = Object.assign(new HeadlessSurface(), { answers: [] as string[], asked: [] as string[] });
    (surface.capabilities as { tasks?: boolean }).tasks = true;
    surface.prompt = async (request: PromptRequest): Promise<string> => { surface.asked.push(request.message); return surface.answers.shift() ?? ''; };
    surface_set(surface);
    runner = new JobRunner(join(root, 'jobs'), [{ id: STEPS_SOURCE, label: 'steps' }]);
    runner_install(runner);
    sink_set(new BufferSink());
  });

  afterEach(() => {
    runner_install(null);
    surface_set(new HeadlessSurface());
    rmSync(root, { recursive: true, force: true });
    rmSync(join(clusters.root, '..'), { recursive: true, force: true });
  });

  it('keeps ChRIS by name beside the clusters', () => {
    expect(chrisRoot_derive({ XDG_STATE_HOME: '/s' })).toBe('/s/stratus/chris');
    expect(chris.root).toBe(join(clusters.root, '..', 'chris'));
  });

  it('deploys, seeds and smokes on a built cluster as one task, asked once, the record and its secrets kept by name here and in the tenancy', async () => {
    verified();
    surface.answers = ['y'];
    const answer = await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    expect(answer.renderedErr ?? '').toBe('');
    expect(plain(answer.rendered)).toContain('blt: ChRIS minimal on harbor at https://cube.apps.harbor.oci.chrisproject.org/api/v1/; deploy, seed, smoke done');
    expect(surface.asked).toHaveLength(1);
    expect(surface.asked[0]).toMatch(/^chris deploy blt --on harbor: a first deploy on harbor: the fnndsc\/chris chart 1\.3\.0 .*CUBE at https:\/\/cube\.apps\.harbor\.oci\.chrisproject\.org\/ with the router's own certificate\. A NO changes nothing\. Continue\? \[y\/N\]$/);
    expect(work.calls).toEqual(['deploy', 'seed', 'smoke']);
    const record: ChrisRecord = chris.record_read('blt') as ChrisRecord;
    expect(record).toMatchObject({ name: 'blt', target: { kind: 'cluster', name: 'harbor' }, profile: 'minimal', url: 'https://cube.apps.harbor.oci.chrisproject.org/api/v1/', chart: '1.3.0', deployed: expect.any(String) });
    expect(record.phases).toMatchObject({ deploy: { state: 'done' }, seed: { state: 'done', note: 'test user smoke (fake)' }, smoke: { state: 'done', note: 'the smoke journey passes as smoke (fake)' } });
    // The admin's password the chart made is the ChRIS's, owner-only, and never said.
    expect(chris.secret_read('blt', CHRIS_ADMIN_FILE)).toBe('fake-admin-password\n');
    expect(statSync(chris.secret_path('blt', CHRIS_ADMIN_FILE)).mode & 0o777).toBe(0o600);
    expect(chris.secret_read('blt', 'chris-test-password')).toBe('fake\n');
    expect(plain(answer.rendered)).not.toContain('fake-admin-password');
    const log: string = runner.log_read(STEPS_SOURCE, CHRIS_JOBS.deploy('blt'));
    expect(log).toContain('deploy: started');
    expect(log).toContain('deploy: release chris: fnndsc/chris 1.3.0 (fake)');
    expect(log).toContain('seed: done · test user smoke (fake)');
    expect(log).toContain('smoke: done · the smoke journey passes as smoke (fake)');
    expect(log).not.toContain('fake-admin-password');
    expect(runner.job_get(STEPS_SOURCE, CHRIS_JOBS.deploy('blt'))?.data['step']).toBe('smoke');
    // The tenancy keeps the record and its secrets under the ChRIS's name.
    const kept: ChrisKept = JSON.parse(world.kept.get(chrisKeepName_derive('blt')) as string) as ChrisKept;
    expect(kept.chris).toBe('blt');
    expect(kept.record.phases['smoke']?.state).toBe('done');
    expect(kept.secrets[CHRIS_ADMIN_FILE]).toBe('fake-admin-password\n');
    // The cluster names the ChRIS on it, and is SERVING by that ChRIS's smoke, not by a step of its build.
    const summary = clusterSummary_read(clusters, '/net/oci/fnndsc/clusters', builtCluster_read(clusters, 'harbor') as ShownCluster);
    expect(summary.chris).toEqual([expect.objectContaining({ name: 'blt', url: 'https://cube.apps.harbor.oci.chrisproject.org/api/v1/', condition: 'SERVING' })]);
    expect(summary.chris?.[0]?.phases.map((phase) => [phase.name, phase.state])).toEqual([['deploy', 'done'], ['seed', 'done'], ['smoke', 'done']]);
    expect(summary.steps.map((step) => step.name)).not.toContain('smoke');
  });

  it('shows the cluster again as each phase moves, and never says DEPLOYING while nothing deploys', async () => {
    verified();
    surface.answers = ['y'];
    const read = () => clusterSummary_read(clusters, '/net/oci/fnndsc/clusters', builtCluster_read(clusters, 'harbor') as ShownCluster).chris?.[0];
    const seen: string[] = [];
    context = { ...context, clusters: { ...(context.clusters as NonNullable<ChrisCommandContext['clusters']>), cluster_show: (name: string): void => { seen.push(`${name} ${read()?.condition ?? 'none'}`); } } };
    await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    expect(seen).toContain('harbor DEPLOYING');
    expect(seen.at(-1)).toBe('harbor SERVING');
    expect(read()?.profile).toBe('minimal');
    // Between two phases the task saves the last one's secrets and no phase runs: the deploy goes on, it did not stop.
    chris.record_update('blt', (record: ChrisRecord): void => { record.phases['smoke'] = { state: 'not done' }; });
    const runner = runner_get() as JobRunner;
    let end: () => void = (): void => undefined;
    runner.job_start(STEPS_SOURCE, 'chris-blt-deploy', 'deploy', (): Promise<void> => new Promise<void>((done): void => { end = done; }));
    expect(read()).toMatchObject({ condition: 'DEPLOYING', phases: [{ state: 'done' }, { state: 'done' }, { name: 'smoke', state: 'pending' }] });
    end();
    await new Promise((done): void => { setTimeout(done, 20); });
    expect(read()?.condition).toBe('PARTLY DEPLOYED');
    chris.record_update('blt', (record: ChrisRecord): void => { record.phases['smoke'] = { state: 'done' }; });
    // The session ended mid-phase: the record says seed runs, and no task does.
    chris.record_update('blt', (record: ChrisRecord): void => { record.phases['seed'] = { state: 'running' }; });
    expect(read()).toMatchObject({ condition: 'FAILED', phases: [{ state: 'done' }, { name: 'seed', state: 'failed', note: expect.stringContaining('interrupted when the session ended') }, { state: 'done' }] });
  });

  it('says a replay with nothing changed and asks nothing, runs nothing', async () => {
    verified();
    surface.answers = ['y'];
    await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    const asked: number = surface.asked.length;
    const again = await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    expect(plain(again.rendered)).toBe('chris deploy blt --on harbor: as deployed, deploy, seed, smoke done; nothing changed\n');
    expect(surface.asked).toHaveLength(asked);
    expect(work.calls).toEqual(['deploy', 'seed', 'smoke']);
    // The ChRIS's name finds its cluster on a replay without --on.
    expect(plain((await chris_run(context, ['deploy', 'blt', '--profile', 'minimal'])).rendered)).toBe('chris deploy blt --on harbor: as deployed, deploy, seed, smoke done; nothing changed\n');
  });

  it('fails at seed and resumes there, unasked, never deploying again', async () => {
    verified();
    work.seedFailures = 1;
    surface.answers = ['y'];
    const failed = await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    expect(failed.renderedErr).toBe('chris deploy: chris-blt-deploy: failed: seed: chrisomatic could not reach CUBE (chris deploy blt --on harbor resumes at seed)\n');
    expect(chris.record_read('blt')?.phases).toMatchObject({ deploy: { state: 'done' }, seed: { state: 'failed', note: 'chrisomatic could not reach CUBE' } });
    expect(clusterSummary_read(clusters, '/c', builtCluster_read(clusters, 'harbor') as ShownCluster)).toMatchObject({ chris: [{ name: 'blt', condition: 'FAILED' }] });
    const planned = await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal', '--plan']);
    expect(plain(planned.rendered)).toBe('chris deploy blt --on harbor: as deployed; nothing restarts; resumes at seed\n');
    const asked: number = surface.asked.length;
    const resumed = await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    expect(resumed.renderedErr ?? '').toBe('');
    expect(surface.asked).toHaveLength(asked);
    expect(work.calls).toEqual(['deploy', 'seed', 'seed', 'smoke']);
    expect(chris.record_read('blt')?.phases['smoke']?.state).toBe('done');
  });

  it('goes on from the deploy after a smoke that failed, unasked: only the deploy puts right what a smoke finds', async () => {
    verified();
    surface.answers = ['y'];
    const line: string[] = ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal'];
    await chris_run(context, line);
    chris.record_update('blt', (record: ChrisRecord): void => { record.phases.smoke = { state: 'failed', note: 'no image came' }; });
    expect(plain((await chris_run(context, [...line, '--plan'])).rendered)).toContain('resumes at deploy');
    expect(chris.record_read('blt')?.phases.smoke?.state).toBe('failed');
    const asked: number = surface.asked.length;
    await chris_run(context, line);
    expect(surface.asked).toHaveLength(asked);
    expect(work.calls).toEqual(['deploy', 'seed', 'smoke', 'deploy', 'seed', 'smoke']);
    expect(clusterSummary_read(clusters, '/c', builtCluster_read(clusters, 'harbor') as ShownCluster).chris?.[0]?.parts?.map((one) => [one.name, one.up])).toContainEqual(['CUBE', true]);
  });

  it('asks again and runs every phase when the profile changes', async () => {
    verified();
    surface.answers = ['y'];
    await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    chris.record_update('blt', (record: ChrisRecord): void => { record.profile = 'older'; });
    surface.answers = ['n'];
    const declined = await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    expect(surface.asked.at(-1)).toBe('chris deploy blt --on harbor: profile older → minimal; restarts porter when npm has a newer release than 0.0.0, which ends the sessions open in it; deploy, seed, smoke run again. A NO changes nothing. Continue? [y/N]');
    expect(declined.model).toMatchObject({ kind: 'line.declined', data: { line: 'chris deploy blt --on harbor' } });
    expect(chris.record_read('blt')?.profile).toBe('older');
    surface.answers = ['y'];
    await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    expect(work.calls).toEqual(['deploy', 'seed', 'smoke', 'deploy', 'seed', 'smoke']);
    expect(chris.record_read('blt')?.profile).toBe('minimal');
  });

  it('puts porter up on a ChRIS deployed before it was part of one, asking first, and keeps where people sign in', async () => {
    verified();
    surface.answers = ['y', 'y'];
    const line: string[] = ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal'];
    const first = await chris_run(context, line);
    expect(surface.asked[0]).toContain('porter at https://porter.apps.harbor.oci.chrisproject.org/, the web interface people sign in to with their ChRIS account; it keeps their sessions on a 50 GiB disk (billed as long as it stands)');
    expect(plain(first.rendered)).toContain('people sign in at https://porter.apps.harbor.oci.chrisproject.org/');
    const shown = () => clusterSummary_read(clusters, '/c', builtCluster_read(clusters, 'harbor') as ShownCluster).chris?.[0];
    expect(shown()?.porter).toBe('https://porter.apps.harbor.oci.chrisproject.org/');
    chris.record_update('blt', (record: ChrisRecord): void => { delete record.porter; });
    expect(shown()?.porter).toBeNull();
    await chris_run(context, line);
    expect(surface.asked.at(-1)).toMatch(/^chris deploy blt --on harbor: porter at https:\/\/porter\.apps\..*; nothing restarts; deploy, seed, smoke run again/);
    expect(chris.record_read('blt')).toMatchObject({ porter: 'https://porter.apps.harbor.oci.chrisproject.org/', porterVersion: '0.0.0' });
    // Its name is not CUBE's to take.
    expect((await chris_run(context, [...line, '--cube-host', 'porter'])).renderedErr).toContain('CUBE and the sign-in page need different names, and both would be porter.apps.harbor.oci.chrisproject.org');
  });

  it('puts the PACS side up with the complete profile, saying what it adds and bills, and keeps the studies when it goes back to minimal', async () => {
    verified();
    surface.answers = ['y', 'n', 'y'];
    await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'complete']);
    expect(surface.asked.at(-1)).toContain('profile minimal → complete, the PACS side: Orthanc, PFDCM and oxidicom, reached from inside the cluster only; Orthanc keeps its studies with CUBE\'s files and its index on a 50 GiB disk (the disk is billed as long as it stands)');
    await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'complete']);
    expect(work.seen.at(-1)?.profile).toBe('complete');
    surface.answers = ['n'];
    await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    expect(surface.asked.at(-1)).toContain('Orthanc, PFDCM and oxidicom stop; Orthanc\'s studies stay where they are');
  });

  it('places Orthanc\'s studies where the line says, grows their disk when asked, and never moves or shrinks them', async () => {
    verified();
    const line = (profile: string, ...rest: string[]): string[] => ['deploy', 'blt', '--on', 'harbor', '--profile', profile, ...rest];
    expect((await chris_run(context, line('minimal', '--studies', '200'))).renderedErr).toContain('the profile minimal has no Orthanc');
    for (const word of ['49', '1e3', 'mine', '40000']) expect((await chris_run(context, line('complete', '--studies', word))).renderedErr).toContain('a disk of its own of 50 to 32768 GiB');
    surface.answers = ['y', 'y', 'y', 'y'];
    await chris_run(context, line('complete', '--studies', '200'));
    expect(surface.asked.at(-1)).toContain('its studies on a 200 GiB disk');
    expect([chris.record_read('blt')?.studies, work.seen.at(-1)?.studies]).toEqual([200, 200]);
    // A replay without the option keeps them, and asks nothing.
    expect(plain((await chris_run(context, line('complete'))).rendered)).toContain('nothing changed');
    expect((await chris_run(context, line('complete', '--studies', '100'))).renderedErr).toContain('a disk never shrinks');
    expect((await chris_run(context, line('complete', '--studies', 'shared'))).renderedErr).toContain('does not move them');
    await chris_run(context, line('complete', '--studies', '300'));
    expect(surface.asked.at(-1)).toContain('the disk of Orthanc\'s studies 200 → 300 GiB');
    expect(work.seen.at(-1)?.studies).toBe(300);
    // A profile without Orthanc leaves them there for the next one with it.
    await chris_run(context, line('minimal'));
    expect(chris.record_read('blt')?.studies).toBe(300);
    await chris_run(context, line('complete'));
    expect(work.seen.at(-1)?.studies).toBe(300);
  });

  it('gives each person a berth on a cluster with a file store unless the line says off, asking before either changes, and refuses them on one without', async () => {
    verified();
    const line = (...rest: string[]): string[] => ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal', ...rest];
    expect((await chris_run(context, line('--berths', 'on'))).renderedErr).toContain('this cluster has none');
    expect((await chris_run(context, line('--berths', 'yes'))).renderedErr).toContain('--berths yes: on or off');
    clusters.record_update('harbor', (record: ClusterRecord): void => { Object.assign(record.ids, { fileSystemId: 'ocid1.filesystem.oc1..f', mountTargetIp: '10.0.16.20', exportPath: '/f' }); });
    surface.answers = ['y', 'y', 'y'];
    await chris_run(context, line());
    expect(surface.asked.at(-1)).toContain('a berth for each person who signs in');
    expect([chris.record_read('blt')?.berths, work.seen.at(-1)?.berths]).toEqual([true, true]);
    await chris_run(context, line('--berths', 'off'));
    expect(surface.asked.at(-1)).toMatch(/berths off: .* the folders are kept; restarts porter/);
    expect(work.seen.at(-1)?.berths).toBe(false);
    // Off stays off until the line says on.
    expect(plain((await chris_run(context, line())).rendered)).toContain('nothing changed');
    await chris_run(context, line('--berths', 'on'));
    expect(work.seen.at(-1)?.berths).toBe(true);
  });

  it('says with --plan what a first deploy would do, asking and making nothing', async () => {
    verified();
    const planned = await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal', '--plan']);
    expect(planned.model?.kind).toBe(STRATUS_CHRIS_PLAN_MODEL_KIND);
    expect(planned.model?.data as ChrisPlanModel).toMatchObject({ vm: 'blt', target: { kind: 'cluster', name: 'harbor' }, first: true, asks: true, restarts: [] });
    expect(plain(planned.rendered)).toMatch(/^chris deploy blt --on harbor: a first deploy on harbor: /);
    expect(surface.asked).toEqual([]);
    expect(chris.record_read('blt')).toBeNull();
    expect(work.calls).toEqual([]);
  });

  it('takes the cluster\'s name when the operand names a cluster and no VM', async () => {
    verified();
    surface.answers = ['y'];
    await chris_run(context, ['deploy', 'harbor', '--profile', 'minimal']);
    expect(chris.record_read('harbor')?.target).toEqual({ kind: 'cluster', name: 'harbor' });
    // An operand naming neither is a VM's deploy, refused as it always was.
    expect((await chris_run(context, ['deploy', 'nowhere', '--profile', 'minimal'])).renderedErr).toBe('chris deploy: nowhere: no such VM (vm new declares one)\n');
  });

  it('refuses in a plain sentence a cluster not built, not there, a second ChRIS, a VM\'s option, or a READ session', async () => {
    expect((await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal'])).renderedErr).toBe('chris deploy: harbor is not built: its verify has not passed (cluster build harbor)\n');
    expect((await chris_run(context, ['deploy', 'blt', '--on', 'nope', '--profile', 'minimal'])).renderedErr).toBe('chris deploy: --on nope: no such cluster (cluster new nope declares one)\n');
    verified();
    expect((await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--host', 'cube.example.org', '--profile', 'minimal'])).renderedErr).toBe('chris deploy: --host: this option is for VMs; on a cluster the chart sets CUBE\'s compute and admin, and --cube-host and --porter-host set its addresses\n');
    expect((await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'huge'])).renderedErr).toBe('chris deploy: --profile huge: one of minimal, complete\n');
    expect((await chris_run(context, ['deploy', 'Blt', '--on', 'harbor', '--profile', 'minimal'])).renderedErr).toContain('chris deploy: Blt: a ChRIS\'s name is');
    surface.answers = ['y'];
    await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal']);
    expect((await chris_run(context, ['deploy', 'other', '--on', 'harbor', '--profile', 'minimal'])).renderedErr).toBe('chris deploy: harbor already has the ChRIS blt, and a cluster can have only one\n');
    verified('quay');
    expect((await chris_run(context, ['deploy', 'blt', '--on', 'quay', '--profile', 'minimal'])).renderedErr).toBe('chris deploy: blt is on the cluster harbor, not on quay\n');
    (surface.capabilities as { tasks?: boolean }).tasks = false;
    expect((await chris_run(context, ['deploy', 'tld', '--on', 'quay', '--profile', 'minimal'])).renderedErr).toContain('entered as READ');
    expect(chris.record_read('tld')).toBeNull();
    expect((await chris_run({ ...context, clusters: undefined } as unknown as ChrisCommandContext, ['deploy', 'tld', '--on', 'quay', '--profile', 'minimal'])).renderedErr).toBe('chris deploy: --on quay: this session cannot reach that cluster\n');
  });

  it('keeps a chosen CUBE host and its certificate, hands them to the deploy, keeps them on a replay and asks when they change', async () => {
    verified();
    surface.answers = ['y'];
    const line: string[] = ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal'];
    const answer = await chris_run(context, [...line, '--cube-host', 'blt.chrisproject.org', '--acme-email', 'ops@example.org', '--issuer', 'staging']);
    expect(answer.renderedErr ?? '').toBe('');
    expect(surface.asked[0]).toContain('CUBE at https://blt.chrisproject.org/ with a Let\'s Encrypt staging certificate (account ops@example.org) from cert-manager');
    expect(chris.record_read('blt')).toMatchObject({ cubeHost: 'blt.chrisproject.org', acme: { email: 'ops@example.org', issuer: 'staging' }, url: 'https://blt.chrisproject.org/api/v1/' });
    expect(work.seen[0]?.cubeHost).toBe('blt.chrisproject.org');
    expect(work.seen[0]?.address).toMatchObject({ appsDomain: 'apps.harbor.oci.chrisproject.org', zone: 'oci.chrisproject.org', acme: { email: 'ops@example.org', issuer: 'staging' } });
    // A replay without the options keeps both and changes nothing: tenant.mise's replay without CUBE_HOST, ACME_EMAIL
    // or ISSUER is this line, each empty and its ${X:+…} leaving its option off.
    expect(plain((await chris_run(context, line)).rendered)).toBe('chris deploy blt --on harbor: as deployed, deploy, seed, smoke done; nothing changed\n');
    expect(chris.record_read('blt')).toMatchObject({ cubeHost: 'blt.chrisproject.org', acme: { email: 'ops@example.org', issuer: 'staging' } });
    // The production issuer for the same account, and the cluster's own host again, are a change: asked, then every phase runs.
    surface.answers = ['y'];
    await chris_run(context, [...line, '--cube-host', 'cube', '--issuer', 'production']);
    expect(surface.asked.at(-1)).toBe('chris deploy blt --on harbor: CUBE at https://blt.chrisproject.org/ with a Let\'s Encrypt staging certificate (account ops@example.org) from cert-manager → https://cube.apps.harbor.oci.chrisproject.org/ with a Let\'s Encrypt production certificate (account ops@example.org) from cert-manager; restarts porter when npm has a newer release than 0.0.0, which ends the sessions open in it; deploy, seed, smoke run again. A NO changes nothing. Continue? [y/N]');
    const record: ChrisRecord = chris.record_read('blt') as ChrisRecord;
    expect(record.cubeHost).toBeUndefined();
    expect(record.acme).toEqual({ email: 'ops@example.org', issuer: 'production' });
    expect(work.seen.at(-1)?.cubeHost).toBe('cube.apps.harbor.oci.chrisproject.org');
  });

  it('keeps a chosen sign-in name, asks when it changes, and refuses one that is CUBE\'s or that no certificate would cover', async () => {
    verified();
    const line: string[] = ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal'];
    surface.answers = ['y'];
    await chris_run(context, line);
    expect(work.seen[0]?.porterHost).toBe('porter.apps.harbor.oci.chrisproject.org');
    expect((await chris_run(context, [...line, '--porter-host', 'hub.example.org'])).renderedErr).toContain('--porter-host hub.example.org needs --acme-email');
    expect((await chris_run(context, [...line, '--porter-host', 'cube'])).renderedErr).toBe('chris deploy: --porter-host cube: CUBE and the sign-in page need different names, and both would be cube.apps.harbor.oci.chrisproject.org\n');
    expect((await chris_run(context, [...line, '--porter-host', 'Hub..org'])).renderedErr).toContain('--porter-host Hub..org: a host name');
    chris.record_update('blt', (record: ChrisRecord): void => { record.porter = 'https://porter.apps.harbor.oci.chrisproject.org/'; });
    surface.answers = ['y'];
    await chris_run(context, [...line, '--porter-host', 'hub.example.org', '--acme-email', 'ops@example.org']);
    expect(surface.asked.at(-1)).toContain('people sign in at https://hub.example.org/, no longer at https://porter.apps.harbor.oci.chrisproject.org/');
    expect(surface.asked.at(-1)).toContain('porter, which ends the sessions open in it');
    expect(work.seen.at(-1)?.porterHost).toBe('hub.example.org');
    expect(chris.record_read('blt')).toMatchObject({ porterHost: 'hub.example.org', acme: { email: 'ops@example.org' } });
    // A replay without the option keeps it and changes nothing; the cluster's own name again is a change, and leaves nothing kept.
    expect(plain((await chris_run(context, line)).rendered)).toContain('nothing changed');
    surface.answers = ['y'];
    await chris_run(context, [...line, '--porter-host', 'porter']);
    expect(chris.record_read('blt')?.porterHost).toBeUndefined();
  });

  it('points a name outside the zone at the cluster through the registrar, asked first, and keeps that it did', async () => {
    verified();
    clusters.record_update('harbor', (record: ClusterRecord): void => { record.ids['appsIp'] = '192.0.2.7'; });
    const acts: string[] = [];
    const registrar: Registrar = {
      id: 'GoDaddy', serves: (): boolean => true,
      records_list: async (): Promise<RegistrarRecord[]> => [{ id: 'r-1', type: 'CNAME', name: 'hub', data: 'old.example.net.', ttl: 3600 }],
      record_delete: async (zone: string, id: string): Promise<void> => { acts.push(`delete ${zone} ${id}`); },
      record_create: async (zone: string, record): Promise<void> => { acts.push(`create ${zone} ${record.type} ${record.name} ${record.data}`); },
    };
    const line: string[] = ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal', '--porter-host', 'hub.example.org', '--acme-email', 'ops@example.org'];
    surface.answers = ['y', 'y'];
    const answer = await chris_run({ ...context, registrar }, line);
    expect(surface.asked.at(-1)).toBe('chris deploy: at GoDaddy, in example.org: remove CNAME hub → old.example.net., add A hub → 192.0.2.7 (TTL 600)? [y/N]');
    expect(acts).toEqual(['delete example.org r-1', 'create example.org A hub 192.0.2.7']);
    expect(plain(answer.rendered)).toContain('hub.example.org points at 192.0.2.7 at GoDaddy');
    expect(clusters.record_read('harbor')?.cubeRecords).toEqual([{ name: 'hub.example.org', type: 'A', target: '192.0.2.7', written: false, registrar: 'GoDaddy', porter: true }]);
    // The run finds it written: it asks nobody to add it.
    const call: ChrisCall = work.seen[0] as ChrisCall;
    expect(await hostDns_ensure({ ...call, address: { ...call.address, addresses_resolve: async (): Promise<string[]> => ['192.0.2.7'] }, log: (): void => {} }, { host: 'hub.example.org', serves: 'porter' })).toBe('hub.example.org A 192.0.2.7 at GoDaddy');
  });

  it('writes the record of a host in the cluster\'s own zone through the cloud, and none for one outside it', async () => {
    verified();
    clusters.record_update('harbor', (record: ClusterRecord): void => { record.ids['appsIp'] = '10.0.0.12'; });
    surface.answers = ['y'];
    await chris_run(context, ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal', '--cube-host', 'blt.oci.chrisproject.org']);
    const call: ChrisCall = work.seen[0] as ChrisCall;
    const silent = { ...call, log: (): void => {} };
    expect(await cubeDns_ensure(silent)).toBe('blt.oci.chrisproject.org A 10.0.0.12');
    expect(world.records.get('blt.oci.chrisproject.org')).toBe('10.0.0.12');
    expect(await cubeDns_ensure({ ...silent, cubeHost: 'blt.chrisproject.org' })).toBe('blt.chrisproject.org outside oci.chrisproject.org, pointing at the cluster');
    expect(world.records.has('blt.chrisproject.org')).toBe(false);
    // The cluster keeps both, once each however often the deploy runs, so its teardown removes the one written and names the other.
    expect(await cubeDns_ensure(silent)).toBe('blt.oci.chrisproject.org A 10.0.0.12');
    expect(clusters.record_read('harbor')?.cubeRecords).toEqual([
      { name: 'blt.oci.chrisproject.org', type: 'A', target: '10.0.0.12', written: true },
      { name: 'blt.chrisproject.org', type: 'CNAME', target: 'cube.apps.harbor.oci.chrisproject.org', written: false },
    ]);
  });

  it('refuses a CUBE host that is no name, an email that is no address, an issuer without an account, and a cluster\'s options on a VM', async () => {
    verified();
    const line: string[] = ['deploy', 'blt', '--on', 'harbor', '--profile', 'minimal'];
    expect((await chris_run(context, [...line, '--cube-host', 'Blt_x'])).renderedErr).toBe('chris deploy: --cube-host Blt_x: a host name (blt.chrisproject.org), or one label for a host under apps.harbor.oci.chrisproject.org\n');
    expect((await chris_run(context, [...line, '--acme-email', 'ops'])).renderedErr).toBe('chris deploy: --acme-email ops: not an email address\n');
    expect((await chris_run(context, [...line, '--acme-email', 'ops@example.org', '--issuer', 'live'])).renderedErr).toBe('chris deploy: --issuer live: one of staging, production\n');
    expect((await chris_run(context, [...line, '--issuer', 'staging'])).renderedErr).toBe('chris deploy: --issuer staging needs --acme-email: the Let\'s Encrypt account to request the certificate with\n');
    expect((await chris_run(context, ['deploy', 'nowhere', '--profile', 'minimal', '--cube-host', 'blt.chrisproject.org'])).renderedErr).toBe('chris deploy: --cube-host: this option is for clusters; on a VM, --host names CUBE and Caddy gets its certificate\n');
    expect(chris.record_read('blt')).toBeNull();
  });

  it('merges the tenancy\'s keep with this host\'s: the newer deploy\'s record, every secret either holds', () => {
    const record = (deployed: string): ChrisRecord => ({ name: 'blt', created: '2026-12-01T00:00:00.000Z', target: { kind: 'cluster', name: 'harbor' }, profile: 'minimal', url: null, deployed, phases: {} });
    const vault: ChrisKept = { chris: 'blt', record: record('2026-12-02T00:00:00.000Z'), secrets: { 'admin-password': 'vault\n', 'router-ca.crt': 'ca' } };
    const here: ChrisKept = { chris: 'blt', record: record('2026-12-01T00:00:00.000Z'), secrets: { 'admin-password': 'here\n' } };
    expect(chrisKept_merge(vault, here)).toEqual({ chris: 'blt', record: vault.record, secrets: { 'admin-password': 'vault\n', 'router-ca.crt': 'ca' } });
    expect(chrisKept_merge(null, here)).toEqual(here);
    expect(chrisKept_merge(vault, { ...here, record: record('2026-12-03T00:00:00.000Z') }).secrets['admin-password']).toBe('here\n');
  });
});
