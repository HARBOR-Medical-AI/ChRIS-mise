/**
 * @file `df`: a VM's disks over its bastion, a cluster's over its API, each
 * place on its own, what does not answer named beside what does.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ansi_strip, disksModelSchema, type CommandEnvelope, type DiskPlace } from '@fnndsc/menu';
import { chrisStore_beside } from '../src/chris/store.js';
import { FakeBuildWorld, FakeCloudBuilder } from '../src/cloud/fake/builder.js';
import { FakeChrisVm } from '../src/cloud/fake/chris.js';
import type { ClusterStore } from '../src/cluster/state.js';
import { diskFull_derive, type DfCommandContext } from '../src/commands/df.js';
import { dockerSize_parse, VM_DISKS_LINE, vmDisks_parse } from '../src/disks/vmDisks.js';
import { FakeKube, type FakeClusterOptions } from '../src/kube/fakeKube.js';
import { NetStore } from '../src/net/state.js';
import { VmStore, type VmRecord } from '../src/vm/state.js';
import { builtClusters_make } from './support/builtCluster.js';
import { df_run } from './support/commandRun.js';

const plain = (text: string | undefined): string => ansi_strip(text ?? '');
const places_of = (answer: CommandEnvelope): DiskPlace[] => disksModelSchema.parse(answer.model?.data).places;
const NODES: FakeClusterOptions['nodes'] = [{ name: 'cp-0', zone: 'AD-1', shape: 'E5' }, { name: 'worker-0', zone: 'AD-2', shape: 'E5' }];

describe('what a VM prints of its disks', () => {
  it('reads Docker\'s sizes, decimal, and no size as none', () => {
    expect([dockerSize_parse('1.5GB'), dockerSize_parse('212kB'), dockerSize_parse('0B'), dockerSize_parse('N/A')]).toEqual([1.5e9, 212_000, 0, null]);
  });

  it('says a VM with no data disk its one disk once, Docker\'s parts on it', () => {
    const rows = vmDisks_parse(`Mounted on 1B-blocks Used Avail\n/ 100 40 50\n/ 100 40 50\non\timages\t/\non\tvolumes\t/\npart\tImages\t10B\npart\tother_volume\t20B\npart\t${'a1b2'.repeat(16)}\t5B\npart\tspare\tN/A\n`);
    expect(rows).toEqual([{ where: '/', size: 100, used: 40, free: 50, grows: false, parts: [{ name: 'other_volume', used: 20 }, { name: 'images', used: 10 }, { name: 'unnamed volume a1b2a1b2a1b2', used: 5 }] }]);
    expect(vmDisks_parse('')).toEqual([]);
  });

  it('counts how full as df does: of what an ordinary process may use, rounded up', () => {
    const [row] = vmDisks_parse('/ 100 30 60\n');
    expect(diskFull_derive(row)).toBe(34);
    expect(diskFull_derive({ ...row, free: null })).toBeNull();
    expect(diskFull_derive({ ...row, used: 0, free: 0 })).toBeNull();
  });
});

describe('df', () => {
  let root: string;
  let machine: FakeChrisVm;
  let clusters: ClusterStore;
  let context: DfCommandContext;
  const vm_keep = (name: string, more: Partial<VmRecord> = {}): void => {
    mkdirSync(join(root, 'vms', name), { recursive: true });
    context.vms.record_write({ name, created: '2026-12-01T00:00:00.000Z', region: 'us-ashburn-1', ...more } as VmRecord);
    context.vms.key_ensure(name);
  };
  const context_make = (options: Partial<FakeClusterOptions> = {}): DfCommandContext => ({
    vms: new VmStore(join(root, 'vms')), nets: new NetStore(join(root, 'nets')), builder: new FakeCloudBuilder(new FakeBuildWorld(0)),
    clusters, chris: chrisStore_beside(clusters.root), driver: { fileSystemBytes_read: async (): Promise<number> => 212 * 2 ** 30 }, reach: { kube_make: () => new FakeKube({ nodes: NODES, ...options }) },
    remote_open: async () => machine,
  });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stratus-df-'));
    machine = new FakeChrisVm();
    clusters = builtClusters_make(['harbor']);
    clusters.secret_write('harbor', 'kubeconfig', 'fake');
    context = context_make();
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    rmSync(join(clusters.root, '..'), { recursive: true, force: true });
  });

  it('says a VM\'s system and data disks, and what Docker keeps, with one line that changes nothing', async () => {
    vm_keep('store', { built: '2026-12-01T00:00:00.000Z' });
    const answer = await df_run(context, ['-h', 'store']);
    expect(answer.status).toBe('ok');
    expect(plain(answer.rendered).split('\n')).toEqual([
      'Name   Where                  Size        Used        Free  Use%',
      'store  /                   50.0 GB     31.0 GB     19.0 GB  62%',
      '         images                        17.1 GB',
      '         containers                   202.2 MB',
      'store  /srv/data          670.0 GB    212.0 GB    458.0 GB  32%',
      '         ChRIS files                  187.2 GB',
      '         database                       6.4 GB',
      '         porter                        39.3 MB',
      '',
    ]);
    expect(machine.lines).toEqual([VM_DISKS_LINE]);
    expect(plain((await df_run(context, ['store'])).rendered)).toContain('1K-blocks');
    expect(plain((await df_run(context, ['store'])).rendered)).toContain('52428800');
  });

  it('says a cluster\'s claims and nodes: file storage grows, a full disk its percentage, an unmounted claim why', async () => {
    const answer = await df_run(context, ['-h', 'harbor']);
    expect(answer.status).toBe('ok');
    expect(plain(answer.rendered).split('\n').map((line: string): string => line.replace(/ +/g, ' '))).toEqual([
      'Name Where Size Used Free Use%',
      'harbor chris-berths/berths - - - counted in chris/chris-storebase',
      'harbor chris/chris-storebase - 212.0 GB - grows',
      'harbor chris/data-chris-postgresql-0 50.0 GB 45.0 GB 5.0 GB 90%',
      'harbor chris/spare - - - nothing has it mounted',
      'harbor chris/asked - - - no volume yet',
      'harbor node cp-0 120.0 GB 48.0 GB 72.0 GB 40%',
      'harbor node worker-0 120.0 GB 48.0 GB 72.0 GB 40%',
      '',
    ]);
  });

  it('says when the cloud does not count the file storage', async () => {
    const answer = await df_run({ ...context, driver: { fileSystemBytes_read: async () => { throw new Error('not allowed'); } } }, ['-h', 'harbor']);
    expect(plain(answer.rendered)).toMatch(/chris\/chris-storebase .*the cloud did not say how much it holds/);
  });

  it('takes a ChRIS\'s name for its cluster, and reads a place named twice once', async () => {
    context.chris.create({ name: 'blt', created: '2026-12-01T00:00:00.000Z', target: { kind: 'cluster', name: 'harbor' }, profile: 'minimal', url: null, phases: {} });
    expect(places_of(await df_run(context, ['blt', 'harbor'])).map((place) => place.name)).toEqual(['harbor']);
  });

  it('with no name, reads all that stands and leaves out what was never built or was torn down', async () => {
    vm_keep('store', { built: '2026-12-01T00:00:00.000Z' });
    vm_keep('declared');
    vm_keep('old', { built: '2026-12-01T00:00:00.000Z', machineGone: '2026-12-02T00:00:00.000Z' });
    expect(places_of(await df_run(context, [])).map((place) => place.name)).toEqual(['store', 'harbor']);
  });

  it('names what did not answer, and still says the rest', async () => {
    vm_keep('store', { built: '2026-12-01T00:00:00.000Z' });
    vm_keep('declared');
    context = { ...context_make({ silent: ['worker-0'] }), waitMs: 1000, remote_open: async () => { throw new Error('store: ssh through the bastion was not accepted'); } };
    const answer = await df_run(context, ['store', 'declared', 'harbor']);
    expect(answer.status).toBe('error');
    expect(plain(answer.renderedErr)).toBe('df: store: ssh through the bastion was not accepted\ndf: declared: not built (vm build declared)\ndf: harbor: no answer from worker-0\n');
    expect(plain(answer.rendered)).toContain('node cp-0');
    expect(places_of(answer)).toHaveLength(3);
  });

  it('gives up on a VM that never answers', async () => {
    vm_keep('store', { built: '2026-12-01T00:00:00.000Z' });
    const answer = await df_run({ ...context, waitMs: 20, remote_open: () => new Promise(() => undefined) }, ['store']);
    expect(plain(answer.renderedErr)).toBe('df: store: no answer in 0 seconds\n');
    expect(answer.rendered).toBe('');
  });

  it('says why a place cannot be read: torn down, no kubeconfig, no reach, nothing said', async () => {
    vm_keep('old', { built: '2026-12-01T00:00:00.000Z', machineGone: '2026-12-02T00:00:00.000Z' });
    vm_keep('store', { built: '2026-12-01T00:00:00.000Z' });
    machine.failing.add(VM_DISKS_LINE);
    expect(plain((await df_run(context, ['old', 'store'])).renderedErr)).toBe('df: old: its machine was torn down\ndf: store: it did not say how full its disks are: it failed\n');
    expect(plain((await df_run({ ...context, builder: null }, ['store'])).renderedErr)).toContain('this session cannot reach VMs');
    expect(plain((await df_run({ ...context, reach: null }, ['harbor'])).renderedErr)).toContain('this session cannot reach clusters');
    const bare = builtClusters_make(['bare']);
    rmSync(join(bare.folder_derive('bare'), 'auth', 'kubeconfig'));
    expect(plain((await df_run({ ...context, clusters: bare }, ['bare'])).renderedErr)).toContain('its kubeconfig is not kept here');
    rmSync(join(bare.root, '..'), { recursive: true, force: true });
  });

  it('refuses a name nothing has, and says when nothing is built', async () => {
    const refused = await df_run(context, ['nowhere']);
    expect(plain(refused.renderedErr)).toBe('df: nowhere: no VM, cluster or ChRIS by that name here\n');
    clusters.record_update('harbor', (record): void => { record.gone = '2026-12-02T00:00:00.000Z'; });
    expect((await df_run(context, [])).rendered).toBe('no VM or cluster is built here\n');
    expect(plain((await df_run(context, ['harbor'])).renderedErr)).toContain('it was torn down');
  });
});
