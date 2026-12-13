/**
 * @file A cluster's file store over the fake cloud: the `files` build step
 * (made, then found again by a rebuild), the `oci-fss` class after the
 * install, verify's ReadWriteMany probe, ChRIS's claim on the kept file
 * system, the teardown that keeps it and records so, and `--all`, which
 * deletes it.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferSink, HeadlessSurface, JobRunner, runner_install, sink_set, surface_set, type JobRecord, type PromptRequest } from '@fnndsc/brasa/core';
import { ansi_strip } from '@fnndsc/menu';
import { FakeBuildWorld, FakeCloudBuilder, FakeInstaller } from '../src/cloud/fake/builder.js';
import { FakeDriver, fakeCloud_sample } from '../src/cloud/fake/driver.js';
import type { BuildCall } from '../src/cloud/builder.js';
import { clusterFiles_build, filesClaims_read, filesClass_ensure, filesHandle_read, filesKept_line, storebaseStorage_ensure } from '../src/cluster/files.js';
import { SPEC_DEFAULT } from '../src/cluster/spec.js';
import { ClusterStore, type ClusterRecord } from '../src/cluster/state.js';
import { buildJob_id, buildRun_make, STEPS_SOURCE, teardownJob_id, type BuildDeps } from '../src/cluster/steps.js';
import { teardownRun_make } from '../src/cluster/teardown.js';
import { filesRate_words } from '../src/cluster/spend.js';
import { FILES_STORAGE_CLASS, verify_run, type VerifyCheck, type VerifyContext } from '../src/cluster/verify.js';
import { servicePrices_map, SERVICE_PARTS } from '../src/cloud/oci/prices.js';
import { FakeKube, fakeChrisWork, verifyReach_fake } from '../src/kube/fakeKube.js';
import { KubeError, type KubeApi } from '../src/kube/kube.js';
import { ClusterTree } from '../src/vfs/clusters.js';
import type { ClusterCommandContext } from '../src/commands/cluster.js';
import type { BuildCommandContext } from '../src/commands/build.js';
import { cluster_run } from './support/commandRun.js';

const plain = (text: string | undefined): string => ansi_strip(text ?? '');

/** A surface that may or may not start tasks and answers each question as told. */
class AnsweringSurface extends HeadlessSurface {
  answers: string[] = [];
  asked: string[] = [];
  constructor(tasks: boolean) {
    super();
    (this.capabilities as { tasks?: boolean }).tasks = tasks;
  }
  override async prompt(request: PromptRequest): Promise<string> {
    this.asked.push(request.message);
    return this.answers.shift() ?? 'n';
  }
}

/** A cluster that answers what it is asked from a map of paths, and records what is made. */
class MapKube implements KubeApi {
  readonly made: Array<{ path: string; body: unknown }> = [];
  constructor(readonly objects: Map<string, unknown> = new Map()) {}
  async json_get(path: string): Promise<unknown> {
    if (!this.objects.has(path)) throw new KubeError(404, `GET ${path}: HTTP 404 not found`);
    return this.objects.get(path);
  }
  async text_get(): Promise<string> { return ''; }
  async json_post(path: string, body: unknown): Promise<unknown> { this.made.push({ path, body }); return body; }
  async delete(): Promise<void> { return undefined; }
}

/** A call that logs into a list. */
function call_make(lines: string[] = []): BuildCall {
  return { log: (line: string): void => { lines.push(line); }, signal: new AbortController().signal };
}

describe('a cluster file store over the fakes', () => {
  let root: string;
  let store: ClusterStore;
  let world: FakeBuildWorld;
  let builder: FakeCloudBuilder;
  let deps: BuildDeps;
  let runner: JobRunner;
  let surface: AnsweringSurface;
  let context: ClusterCommandContext;

  const record_new = (name: string): void => {
    store.create({ name, created: '2026-12-13T00:00:00.000Z', region: 'us-ashburn-1', baseDomain: 'fake.example', steps: {}, ids: {}, billingAccepted: 'now', protected: false }, SPEC_DEFAULT);
  };
  const filesCall = (name: string, lines: string[] = []) => ({ ...call_make(lines), name, builder, store });
  const stacks = (module: string): string[] => [...world.moduleStacks.entries()].filter(([, stack]): boolean => stack.module === module).map(([id]): string => id);
  const build_run = async (name: string, through?: string): Promise<JobRecord> => runner.job_start(STEPS_SOURCE, buildJob_id(name), `build ${name}`, buildRun_make(name, through, deps)).finished;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stratus-files-'));
    store = new ClusterStore(join(root, 'clusters'));
    world = new FakeBuildWorld(0);
    builder = new FakeCloudBuilder(world);
    deps = {
      store, builder, installer: new FakeInstaller(world), zones: 3, version: '4.22', pollMs: 0, hostsWaitMs: 1000, installWaitMs: 1000, verifyWaitMs: 0,
      reach: verifyReach_fake((kubeconfig: string) => world.hosts_now(/cluster-([a-z0-9-]+)/.exec(kubeconfig)?.[1] ?? '').map((host) => ({ name: host.name, zone: host.zone, shape: 'VM.Standard.E5.Flex' }))),
      chris: fakeChrisWork,
    };
    surface = new AnsweringSurface(true);
    surface_set(surface);
    runner = new JobRunner(join(root, 'jobs'), [{ id: STEPS_SOURCE, label: 'build steps' }]);
    runner_install(runner);
    sink_set(new BufferSink());
    const driver: FakeDriver = new FakeDriver(fakeCloud_sample()).built_see(world);
    const clusters: ClusterTree = new ClusterTree({ owner: (): string => 'rudolph', now: (): Date => new Date('2026-12-13T12:00:00Z'), store });
    const build: BuildCommandContext = { clusters, store, driver, region: (): string => 'us-ashburn-1', deps, baseDomain: 'fake.example', builder };
    context = { clusters, driver, region: (): string => 'us-ashburn-1', clustersPath: (): string => '/net/oci/fnndsc/clusters', build };
  });
  afterEach(() => { runner_install(null); surface_set(new HeadlessSurface()); rmSync(root, { recursive: true, force: true }); });

  it('makes the file system outside the cluster and its mount inside, repeats nothing on a rerun, and a rebuild finds the file system kept', async () => {
    record_new('trial');
    expect((await build_run('trial', 'files')).state).toBe('done');
    const record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(record.steps['files']).toMatchObject({ state: 'done', note: 'made the file system ocid1.filesystem.oc1..fake-trial, mounted at 10.0.16.20:/trial-files' });
    expect(record.ids).toMatchObject({ fileSystemId: 'ocid1.filesystem.oc1..fake-trial', filesZone: 'fake:AD-1', mountTargetId: 'ocid1.mounttarget.oc1..fake-trial', mountTargetIp: '10.0.16.20', exportPath: '/trial-files', filesCidr: '10.0.0.0/16' });
    // The file system's stack stands in the clusters compartment, the mount's in the cluster's own.
    expect(world.moduleStacks.get(record.ids['filesStackRef'] as string)).toMatchObject({ module: 'clusterFiles', placeId: 'ocid1.compartment.oc1..fake-clusters', tag: 'mise-cluster-files' });
    expect(world.moduleStacks.get(record.ids['mountStackRef'] as string)).toMatchObject({ module: 'clusterMount', placeId: record.compartmentId, tag: 'mise-cluster-mount' });
    // A rerun of the step repeats nothing.
    expect(await clusterFiles_build(filesCall('trial'))).toBe('already made: ocid1.filesystem.oc1..fake-trial at 10.0.16.20:/trial-files');
    expect([stacks('clusterFiles').length, stacks('clusterMount').length]).toEqual([1, 1]);
    // A rebuild under the same name, its record new and its mount gone: the kept file system is found by its tag, not made again.
    world.moduleStacks.delete(record.ids['mountStackRef'] as string);
    store.record_update('trial', (current: ClusterRecord): void => { current.ids = {}; });
    const lines: string[] = [];
    expect(await clusterFiles_build(filesCall('trial', lines))).toBe('found the kept file system ocid1.filesystem.oc1..fake-trial, mounted at 10.0.16.20:/trial-files');
    expect(lines).toContain('found the kept file system ocid1.filesystem.oc1..fake-trial');
    expect([stacks('clusterFiles').length, stacks('clusterMount').length]).toEqual([1, 1]);
  });

  it('says a cloud with no module stacks makes no file store, and needs the compartment first', async () => {
    record_new('bare');
    const none = { ...filesCall('bare'), builder: { id: 'none' } as unknown as FakeCloudBuilder };
    expect(await clusterFiles_build(none)).toBe('this cloud makes no file store: every claim is a block volume');
    await expect(clusterFiles_build(filesCall('bare'))).rejects.toThrow('no compartment recorded');
  });

  it('runs the whole build to an eleven-check verify, the class made after the install', async () => {
    record_new('trial');
    expect((await build_run('trial')).state).toBe('done');
    const record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(record.steps['postinstall']?.note).toBe(`the storage class ${FILES_STORAGE_CLASS} is there`);
    expect(record.steps['verify']).toMatchObject({ state: 'done', note: '11 of 11 pass' });
  });

  it('makes the oci-fss class on the mount target after the install, Oracle\'s parameters, unless it is there', async () => {
    record_new('trial');
    store.record_update('trial', (current: ClusterRecord): void => {
      current.compartmentId = 'ocid1.compartment.oc1..c';
      Object.assign(current.ids, { mountTargetId: 'ocid1.mounttarget.oc1..m', filesZone: 'Uocm:US-ASHBURN-AD-1', filesCidr: '10.0.0.0/16' });
    });
    const kube: MapKube = new MapKube();
    const record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(await filesClass_ensure(kube, record)).toBe('made the storage class oci-fss (ReadWriteMany, on ocid1.mounttarget.oc1..m)');
    expect(kube.made).toEqual([{
      path: '/apis/storage.k8s.io/v1/storageclasses',
      body: {
        apiVersion: 'storage.k8s.io/v1', kind: 'StorageClass', metadata: { name: 'oci-fss' }, provisioner: 'fss.csi.oraclecloud.com',
        parameters: { availabilityDomain: 'US-ASHBURN-AD-1', mountTargetOcid: 'ocid1.mounttarget.oc1..m', compartmentOcid: 'ocid1.compartment.oc1..c', exportOptions: '[{"source":"10.0.0.0/16","requirePrivilegedSourcePort":false,"access":"READ_WRITE","identitySquash":"NONE"}]' },
        reclaimPolicy: 'Delete', volumeBindingMode: 'Immediate',
      },
    }]);
    kube.objects.set('/apis/storage.k8s.io/v1/storageclasses/oci-fss', {});
    expect(await filesClass_ensure(kube, record)).toBe('the storage class oci-fss is there');
    expect(await filesClass_ensure(kube, { ...record, ids: {} })).toBe('nothing to do after the install on this cloud');
  });

  it('probes a ReadWriteMany oci-fss claim on a cluster with a file store, binds it and deletes it again', async () => {
    const verify = async (kube: KubeApi, fileStore: boolean, probe: boolean): Promise<VerifyCheck | undefined> => {
      const verifyContext: VerifyContext = {
        kube, resolve: async (): Promise<string[]> => [], https_status: async (): Promise<number> => 200, cluster: 'trial', baseDomain: 'fake.example', shape: null,
        expectedNodes: 0, addresses: {}, probe, probeTimeoutMs: 20, pollMs: 0, fileStore,
      };
      return (await verify_run(verifyContext)).find((check: VerifyCheck): boolean => check.name === 'file store');
    };
    const kube: FakeKube = new FakeKube({ nodes: [] });
    expect(await verify(kube, true, true)).toMatchObject({ ok: true, how: 'writes', detail: expect.stringMatching(/^ReadWriteMany oci-fss claim Bound, \d+s$/) });
    expect(kube.made).toEqual(expect.arrayContaining(['/api/v1/namespaces', '/api/v1/namespaces/stratus-verify-files/persistentvolumeclaims']));
    expect(kube.deleted).toContain('/api/v1/namespaces/stratus-verify-files');
    expect(await verify(new FakeKube({ nodes: [], probeSucceeds: false }), true, true)).toMatchObject({ ok: false, detail: expect.stringMatching(/^ReadWriteMany oci-fss claim Pending/) });
    expect(await verify(new FakeKube({ nodes: [] }), true, false)).toMatchObject({ ok: null, detail: 'not run: it makes a ReadWriteMany oci-fss claim, which needs MANAGE at the door' });
    expect(await verify(new FakeKube({ nodes: [] }), false, true)).toBeUndefined();
  });

  it('puts ChRIS\'s file-store claim on the kept file system, and leaves one made on another class where it is', async () => {
    const lines: string[] = [];
    const kube: MapKube = new MapKube();
    const base = { kube, namespace: 'chris', claim: 'chris-storebase', gib: 20, log: (line: string): void => { lines.push(line); } };
    expect(await storebaseStorage_ensure(base)).toEqual({ shared: false, args: [] });
    const files = filesHandle_read({ ids: { fileSystemId: 'ocid1.filesystem.oc1..f', mountTargetIp: '10.0.16.20', exportPath: '/trial-files' } } as unknown as ClusterRecord);
    expect(files).toEqual({ volumeHandle: 'ocid1.filesystem.oc1..f:10.0.16.20:/trial-files' });
    expect(await storebaseStorage_ensure({ ...base, ...(files !== undefined ? { files } : {}) })).toEqual({ shared: true, args: ['--set-string', 'pfcon.storage.storageClass=oci-fss', '--set', 'pfcon.storage.accessModes={ReadWriteMany}'] });
    expect(kube.made).toEqual([{
      path: '/api/v1/persistentvolumes',
      body: {
        apiVersion: 'v1', kind: 'PersistentVolume', metadata: { name: 'chris-chris-storebase' },
        spec: {
          capacity: { storage: '20Gi' }, volumeMode: 'Filesystem', accessModes: ['ReadWriteMany'], persistentVolumeReclaimPolicy: 'Retain', storageClassName: 'oci-fss',
          claimRef: { namespace: 'chris', name: 'chris-storebase' }, csi: { driver: 'fss.csi.oraclecloud.com', volumeHandle: 'ocid1.filesystem.oc1..f:10.0.16.20:/trial-files' },
        },
      },
    }]);
    kube.objects.set('/api/v1/namespaces/chris/persistentvolumeclaims/chris-storebase', { spec: { storageClassName: 'oci-bv' } });
    expect(await storebaseStorage_ensure({ ...base, ...(files !== undefined ? { files } : {}) })).toEqual({ shared: false, args: [] });
    expect(lines.at(-1)).toBe('the file-store claim chris-storebase stays on oci-bv: it holds this ChRIS\'s files');
    expect(filesHandle_read({ ids: {} } as unknown as ClusterRecord)).toBeUndefined();
  });

  it('counts the file systems the CSI driver made for claims, never the retained volume over the kept one', async () => {
    const kube: MapKube = new MapKube(new Map([['/api/v1/persistentvolumes', { items: [
      { metadata: { name: 'csi-fss-1' }, spec: { persistentVolumeReclaimPolicy: 'Delete', csi: { driver: 'fss.csi.oraclecloud.com' } } },
      { metadata: { name: 'chris-chris-storebase' }, spec: { persistentVolumeReclaimPolicy: 'Retain', csi: { driver: 'fss.csi.oraclecloud.com' } } },
      { metadata: { name: 'csi-bv-1' }, spec: { persistentVolumeReclaimPolicy: 'Delete', csi: { driver: 'blockvolume.csi.oraclecloud.com' } } },
    ] }]]));
    expect(await filesClaims_read(kube)).toEqual(['csi-fss-1']);
  });

  it('tears the mount down first and keeps the file system on purpose, on the record and in the tenancy', async () => {
    record_new('trial');
    await build_run('trial', 'files');
    const built: ClusterRecord = store.record_read('trial') as ClusterRecord;
    const job: JobRecord = await runner.job_start(STEPS_SOURCE, teardownJob_id('trial'), 'teardown trial', teardownRun_make(store, builder, null, 'trial', [])).finished;
    expect(job.state).toBe('done');
    const record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(record.gone).toBeDefined();
    expect(record.teardown?.steps['mount']).toMatchObject({ state: 'done', note: `the file store's mount target, NFS rules, export and policy (${built.ids['mountStackRef'] ?? ''})` });
    expect(record.teardown?.steps['files']).toMatchObject({ state: 'skipped', note: 'kept on purpose: the file system ocid1.filesystem.oc1..fake-trial (cluster teardown trial --all removes it)' });
    expect(record.kept).toContain('filesystems');
    expect(record.ids['fileSystemId']).toBe('ocid1.filesystem.oc1..fake-trial');
    expect(record.ids['mountTargetId']).toBeUndefined();
    expect([stacks('clusterFiles').length, stacks('clusterMount').length]).toEqual([1, 0]);
    expect(JSON.parse(world.kept.get('mise-cluster-trial') as string)).toMatchObject({
      cluster: 'trial', kept: { kinds: ['filesystems'] }, files: { fileSystemId: 'ocid1.filesystem.oc1..fake-trial', stackRef: built.ids['filesStackRef'] },
    });
    expect(filesKept_line('trial', 'ocid1.filesystem.oc1..fake-trial')).toBe('the file system ocid1.filesystem.oc1..fake-trial is kept (OCI File Storage, billed by the GB it holds); a rebuild of trial mounts it again, cluster teardown trial --all deletes it');
  });

  it('with --all the teardown deletes the file system too', async () => {
    record_new('trial');
    await build_run('trial', 'files');
    const job: JobRecord = await runner.job_start(STEPS_SOURCE, teardownJob_id('trial'), 'teardown trial', teardownRun_make(store, builder, null, 'trial', [], new Set(), (): void => undefined, true)).finished;
    expect(job.state).toBe('done');
    const record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(record.teardown?.steps['files']?.state).toBe('done');
    expect(record.ids['fileSystemId']).toBeUndefined();
    expect(stacks('clusterFiles')).toEqual([]);
  });

  it('cluster teardown --all on a cluster torn down deletes its kept file system, with the tier and its name typed back', async () => {
    record_new('trial');
    await build_run('trial', 'files');
    await runner.job_start(STEPS_SOURCE, teardownJob_id('trial'), 'teardown trial', teardownRun_make(store, builder, null, 'trial', [])).finished;
    surface.answers = ['no'];
    expect(plain((await cluster_run(context, ['teardown', 'trial', '--all'])).rendered)).toBe("not deleted: 'no' is not trial\n");
    expect(surface.asked.at(-1)).toContain('Delete trial\'s kept file system ocid1.filesystem.oc1..fake-trial?');
    expect(stacks('clusterFiles')).toHaveLength(1);
    surface_set(new AnsweringSurface(false));
    expect((await cluster_run(context, ['teardown', 'trial', '--all'])).renderedErr).toContain('cluster teardown: trial: Operation not permitted');
    surface_set(surface);
    surface.answers = ['trial'];
    expect(plain((await cluster_run(context, ['teardown', 'trial', '--all'])).rendered)).toBe('trial: the file system ocid1.filesystem.oc1..fake-trial is deleted\n');
    expect(stacks('clusterFiles')).toEqual([]);
    const record: ClusterRecord = store.record_read('trial') as ClusterRecord;
    expect(record.kept ?? []).not.toContain('filesystems');
    expect(JSON.parse(world.kept.get('mise-cluster-trial') as string).files).toBeUndefined();
    // Without --all, a cluster torn down is torn down.
    expect(plain((await cluster_run(context, ['teardown', 'trial'])).rendered)).toMatch(/^trial: already torn down/);
  });

  it('prices the file store by its rate, from the list\'s part', () => {
    const parts: Map<string, number> = new Map([['B91961', 0.0255], ['B91962', 0.0017], ['B93030', 0.0113], ['B93031', 0.0001], [SERVICE_PARTS.fileGbMonth, 0.3]]);
    expect(servicePrices_map(parts)?.fileGbMonth).toBe(0.3);
    parts.delete(SERVICE_PARTS.fileGbMonth);
    expect(servicePrices_map(parts)?.fileGbMonth).toBeUndefined();
    expect(filesRate_words(0.3, 'USD')).toBe('file store $0.30 a GB-month as it fills');
    expect(filesRate_words(undefined, 'USD')).toBe('file store not priced (billed by the GB it holds)');
  });
});
