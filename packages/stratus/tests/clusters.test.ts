/**
 * @file A cluster built here as the tree shows it: settings, state, steps
 * from the build's record, credentials refused; the `clusters/` tree; and
 * `cluster status`.
 */
import { describe, it, expect } from '@jest/globals';
import type { VFSItem } from '@fnndsc/fond';
import { ansi_strip } from '@fnndsc/menu';
import { builtCluster_read, lastDone_find } from '../src/cluster/view.js';
import { BUILD_STEPS } from '../src/cluster/steps.js';
import type { ClusterStore } from '../src/cluster/state.js';
import { ClusterTree } from '../src/vfs/clusters.js';
import { TenancyProvider } from '../src/vfs/tenancy.js';
import { FakeDriver, fakeCloud_sample } from '../src/cloud/fake/driver.js';
import { clusterRetirement_read, clusterStatus_read, stratusCommands_make } from '../src/commands/cluster.js';
import type { ShownCluster } from '../src/cluster/view.js';
import type { CloudDriver, ResourceCounts } from '../src/cloud/driver.js';
import { builtClusters_make } from './support/builtCluster.js';
import { cluster_run } from './support/commandRun.js';

const NOW = new Date('2026-10-21T12:00:00Z');

describe('a cluster built here', () => {
  it('shows the settings it was built with, and its record as its state', () => {
    const cluster = builtCluster_read(builtClusters_make(), 'harbor');
    expect(cluster?.settings).toEqual({ CLUSTER_NAME: 'harbor', BASE_DOMAIN: 'oci.chrisproject.org', OCI_REGION: 'us-ashburn-1', OCI_COMPARTMENT_OCID: 'ocid1.compartment.oc1..harbor' });
    expect(cluster?.cluster).toBe('harbor.oci.chrisproject.org');
    expect(cluster?.origin).toBe('built');
    expect(cluster?.state?.['ids']).toEqual({ clusterId: 'cluster-1' });
    expect(JSON.stringify(cluster)).not.toContain('never shown');
  });

  it('reads each step from its record, not done where none is kept, in build order', () => {
    const cluster = builtCluster_read(builtClusters_make(), 'harbor');
    const steps = cluster?.steps ?? [];
    expect(steps.map((step) => step.folder)).toEqual(BUILD_STEPS.map((name, index) => `${String(index + 1).padStart(2, '0')}-${name}`));
    expect(steps[2]).toMatchObject({ folder: '03-cluster', state: 'done', evidence: 'Assisted Installer cluster cluster-1' });
    expect(steps.find((step) => step.name === 'dns')?.state).toBe('not done');
    expect(cluster !== null && lastDone_find(cluster)?.folder).toBe('11-run');
    expect(builtCluster_read(builtClusters_make(), 'nope')).toBeNull();
  });

  it('names the credentials by their host path only', () => {
    const store: ClusterStore = builtClusters_make();
    const auth: string = `${store.folder_derive('harbor')}/auth`;
    expect(builtCluster_read(store, 'harbor')?.secrets).toEqual([
      { name: 'kubeadmin-password', hostPath: `${auth}/kubeadmin-password` },
      { name: 'kubeconfig', hostPath: `${auth}/kubeconfig` },
    ]);
  });
});

describe('the clusters tree', () => {
  const tree_make = (store: ClusterStore = builtClusters_make()): ClusterTree => new ClusterTree({ owner: (): string => 'rudolph', now: (): Date => NOW, store });
  const listed = async (tree: ClusterTree, segments: string[]): Promise<VFSItem[]> => {
    const node = tree.node_resolve(segments);
    if (node.kind !== 'listing') throw new Error(`not a listing: ${segments.join('/')}`);
    return node.list();
  };

  it('lists each cluster with its last step and its cluster, and a cluster\'s files, steps and auth', async () => {
    const tree = tree_make(builtClusters_make(['harbor', 'lab']));
    expect(await listed(tree, [])).toEqual([
      { name: 'harbor', type: 'cluster', size: 0, owner: 'rudolph', date: NOW.toISOString(), status: '11-run', title: 'harbor.oci.chrisproject.org' },
      { name: 'lab', type: 'cluster', size: 0, owner: 'rudolph', date: NOW.toISOString(), status: '11-run', title: 'lab.oci.chrisproject.org' },
    ]);
    expect((await listed(tree, ['harbor'])).map((item) => [item.name, item.type])).toEqual([
      ['spec.yaml', 'file'], ['settings', 'file'], ['state.json', 'file'], ['steps', 'kind'], ['auth', 'kind'],
    ]);
    expect((await listed(tree, ['harbor'])).find((item) => item.name === 'steps')?.size).toBe(BUILD_STEPS.length);
    const steps = await listed(tree, ['harbor', 'steps']);
    expect(steps[2]).toMatchObject({ name: '03-cluster', type: 'step', status: 'done', title: 'Assisted Installer cluster cluster-1' });
    expect((await listed(tree, ['harbor', 'steps', '03-cluster'])).map((item) => item.name)).toEqual(['state', 'evidence']);
  });

  it('reads the files and a step\'s fields; refuses a credential with its host path', async () => {
    const store: ClusterStore = builtClusters_make();
    const tree = tree_make(store);
    expect(tree.node_resolve(['harbor', 'spec.yaml'])).toMatchObject({ kind: 'file', text: expect.stringContaining('family: E5') });
    expect(tree.node_resolve(['harbor', 'settings'])).toMatchObject({ kind: 'file', text: expect.stringContaining('CLUSTER_NAME=harbor\n') });
    const state = tree.node_resolve(['harbor', 'state.json']);
    expect(state.kind === 'file' && JSON.parse(state.text).baseDomain).toBe('oci.chrisproject.org');
    expect(tree.node_resolve(['harbor', 'steps', '06-infra-apply', 'state'])).toEqual({ kind: 'file', text: 'done\n' });
    expect(tree.node_resolve(['harbor', 'auth', 'kubeconfig'])).toEqual({ kind: 'refused', errno: 'EACCES', reason: `secrets cannot be read here; this one is on the daemon's host at ${store.folder_derive('harbor')}/auth/kubeconfig` });
    expect((await listed(tree, ['harbor', 'auth'])).map((item) => [item.name, item.type])).toEqual([['kubeadmin-password', 'secret'], ['kubeconfig', 'secret']]);
  });

  it('answers what is not there as missing, and nothing at all with no store', async () => {
    const tree = tree_make();
    for (const missing of [['other'], ['harbor', 'nothing'], ['harbor', 'spec.yaml', 'x'], ['harbor', 'steps', '99-x'], ['harbor', 'steps', '03-cluster', 'x'], ['harbor', 'steps', '03-cluster', 'state', 'x'], ['harbor', 'auth', 'none'], ['harbor', 'auth', 'kubeconfig', 'x']]) {
      expect(tree.node_resolve(missing)).toEqual({ kind: 'missing' });
    }
    const bare = new ClusterTree({ owner: (): string => 'rudolph', now: (): Date => NOW });
    expect(await listed(bare, [])).toEqual([]);
    expect(bare.node_resolve(['harbor'])).toEqual({ kind: 'missing' });
  });

  it('stands under the tenancy\'s clusters/, with credentials refused EACCES through the provider', async () => {
    const store: ClusterStore = builtClusters_make();
    const tenancy = new TenancyProvider({ driver: new FakeDriver(fakeCloud_sample()), clusters: tree_make(store) });
    const listing = await tenancy.list('/net/oci/fnndsc/clusters');
    expect(listing.ok && listing.value.map((item) => item.name)).toEqual(['harbor']);
    expect(await tenancy.read('/net/oci/fnndsc/clusters/harbor/steps/11-run/state')).toEqual({ ok: true, value: 'done\n' });
    expect(await tenancy.read('/net/oci/fnndsc/clusters/harbor/auth/kubeadmin-password')).toEqual({ ok: false, errno: 'EACCES', reason: `secrets cannot be read here; this one is on the daemon's host at ${store.folder_derive('harbor')}/auth/kubeadmin-password` });
  });
});

describe('cluster status', () => {
  const context_make = (names: ReadonlyArray<string>, driver: CloudDriver = new FakeDriver(fakeCloud_sample()), region: string | null = 'us-ashburn-1') => ({
    clusters: new ClusterTree({ owner: (): string => 'rudolph', now: (): Date => NOW, store: builtClusters_make(names) }),
    driver,
    region: (): string | null => region,
    clustersPath: (): string => '/net/oci/fnndsc/clusters',
  });

  it('prints each cluster: cluster, every step with its state and evidence, and the compartment\'s live resources', async () => {
    const context = context_make(['harbor']);
    const answer = await cluster_run(context, []);
    expect(answer.status).toBe('ok');
    const text: string = ansi_strip(answer.rendered);
    expect(text.split('\n')[0]).toBe('harbor  FAILED  harbor.oci.chrisproject.org');
    expect(text.split('\n')[1]).toMatch(/^record {7}\/.*\/clusters\/harbor$/);
    expect(text).toContain('  03-cluster      done      Assisted Installer cluster cluster-1');
    expect(text).toContain('  12-postinstall  failed    the console did not answer');
    expect(text).toContain('compartment  3 instances, 1 networks, 3 subnets, 2 securitygroups, 2 loadbalancers, 5 volumes, 1 buckets, 1 dns (us-ashburn-1)');
    expect((await cluster_run(context, ['status', 'harbor'])).rendered).toBe(answer.rendered);
    expect(answer.model).toMatchObject({
      kind: 'stratus.clusters',
      data: { clusters: [{
        name: 'harbor', path: '/net/oci/fnndsc/clusters/harbor', cluster: 'harbor.oci.chrisproject.org', lastDone: '11-run',
        steps: expect.arrayContaining([expect.objectContaining({ folder: '03-cluster', name: 'cluster', state: 'done' }), expect.objectContaining({ folder: '08-dns', state: 'not done' })]),
        resources: { instances: 3, networks: 1, subnets: 3, securitygroups: 2, loadbalancers: 2, volumes: 5, buckets: 1, dns: 1 },
        origin: 'built', protected: true, region: 'us-ashburn-1', compartment: 'ocid1.compartment.oc1..harbor',
      }] },
    });
  });

  it('says why a compartment was not counted', async () => {
    const failing = new (class extends FakeDriver {
      override async resources_search(): Promise<ResourceCounts> { throw new Error('throttled'); }
    })(fakeCloud_sample());
    const failed = await cluster_run(context_make(['harbor'], failing), []);
    expect(ansi_strip(failed.rendered)).toContain('compartment  not counted: throttled');
    expect((failed.model?.data as { clusters: Array<{ resources: unknown }> }).clusters[0]?.resources).toBeNull();
    expect(ansi_strip((await cluster_run(context_make(['harbor'], undefined, null), [])).rendered)).toContain('compartment  not counted: not connected');
    const quiet = new (class extends FakeDriver {
      override async resources_search(): Promise<ResourceCounts> { return {}; }
    })(fakeCloud_sample());
    expect(ansi_strip((await cluster_run(context_make(['harbor'], quiet), [])).rendered)).toContain('compartment  nothing live (us-ashburn-1)');
  });

  it('reads a kept cluster GONE when its record says it stands and the tenancy holds nothing of it (#1632), writing nothing', async () => {
    const quiet = new (class extends FakeDriver {
      override async resources_search(): Promise<ResourceCounts> { return { instances: 0, buckets: 1, dns: 1 }; }
    })(fakeCloud_sample());
    const context = context_make(['harbor'], quiet);
    const answer = await cluster_run(context, []);
    expect(ansi_strip(answer.rendered)).toContain('gone         none of its machines, volumes or networks are live in the tenancy: it was torn down from another session or host, and this record was not updated');
    expect(answer.model).toMatchObject({ data: { clusters: [{ name: 'harbor', condition: 'GONE', billing: false, lastDone: '11-run' }] } });
    // The record still reads as it was: the read wrote nothing.
    expect(builtCluster_read(builtClusters_make(['harbor']), 'harbor')?.state?.['gone']).toBeUndefined();
    // Not counted, or something of it live: the record's word stands.
    const counted = await cluster_run(context_make(['harbor']), []);
    expect(counted.model).toMatchObject({ data: { clusters: [{ name: 'harbor', billing: true }] } });
    expect(ansi_strip(counted.rendered)).not.toContain('missed its teardown');
    expect(ansi_strip((await cluster_run(context_make(['harbor'], undefined, null), [])).rendered)).not.toContain('missed its teardown');
  });

  it('reads a cluster GONE with parts left as its leftovers, and retired once what is left is kept on purpose (cluster keep), writing only this host\'s record', async () => {
    const quiet = new (class extends FakeDriver {
      override async resources_search(): Promise<ResourceCounts> { return { instances: 0, buckets: 1, dns: 1 }; }
    })(fakeCloud_sample());
    // A session that builds: keep writes the record the status reads.
    const store: ClusterStore = builtClusters_make(['harbor']);
    const clusters = new ClusterTree({ owner: (): string => 'rudolph', now: (): Date => NOW, store });
    const context = { ...context_make(['harbor'], quiet), clusters, build: { clusters, store, driver: quiet, region: (): string => 'us-ashburn-1', builder: null } as never };
    const before = await cluster_run(context, []);
    expect(before.model).toMatchObject({ data: { clusters: [{ name: 'harbor', condition: 'GONE', leftovers: { buckets: 1, dns: 1 }, retired: false }] } });
    expect(ansi_strip(before.rendered)).toContain('leftovers    1 buckets, 1 dns still in its compartment');
    expect(ansi_strip((await cluster_run(context, ['keep', 'harbor'])).rendered)).toBe('harbor: nothing kept on purpose\n');
    expect(ansi_strip((await cluster_run(context, ['keep', 'harbor', 'dns'])).rendered)).toContain('kept on purpose: dns');
    expect((await cluster_run(context, [])).model).toMatchObject({ data: { clusters: [{ name: 'harbor', kept: ['dns'], leftovers: { buckets: 1 }, retired: false }] } });
    await cluster_run(context, ['keep', 'harbor', 'dns', 'buckets']);
    const after = await cluster_run(context, []);
    expect(after.model).toMatchObject({ data: { clusters: [{ name: 'harbor', kept: ['dns', 'buckets'], leftovers: {}, retired: true }] } });
    expect(ansi_strip(after.rendered)).toContain('retired      nothing remains in the tenancy except what is kept on purpose (dns, buckets)');
    expect((await cluster_run(context, ['keep', 'harbor', 'none', 'dns'])).renderedErr).toBe('cluster keep: none cannot be combined with other kinds: it keeps nothing\n');
    await cluster_run(context, ['keep', 'harbor', 'none']);
    expect((await cluster_run(context, [])).model).toMatchObject({ data: { clusters: [{ name: 'harbor', retired: false }] } });
    // A cluster that stands is never retired, whatever is kept.
    expect(clusterRetirement_read({ name: 'x', path: '', cluster: null, lastDone: null, steps: [], resources: null, condition: 'UP' }, { buckets: 1 }, ['buckets'])).toEqual({ kept: ['buckets'] });
    expect(clusterRetirement_read({ name: 'x', path: '', cluster: null, lastDone: null, steps: [], resources: null, condition: 'GONE' }, null, [])).toEqual({ leftovers: null, retired: false });
  });

  it('says when the daemon has no clusters, refuses an unknown one by name, and a verb not yet written', async () => {
    const none = await cluster_run(context_make([]), []);
    expect(none.rendered).toBe('no clusters here or in the tenancy: cluster new <name> makes one\n');
    expect(none.model).toEqual({ kind: 'stratus.clusters', data: { clusters: [] } });
    const context = context_make(['harbor']);
    expect((await cluster_run(context, ['status', 'nope'])).renderedErr).toBe('cluster: nope: no such cluster (harbor)\n');
    expect((await cluster_run(context, ['harbor'])).rendered).toBe((await cluster_run(context, ['status', 'harbor'])).rendered);
    const emptyContext = context_make([]);
    expect((await cluster_run(emptyContext, ['status', 'nope'])).rendered).toBe('no clusters here or in the tenancy: cluster new <name> makes one\n');
    const customCluster: ShownCluster = { name: 'bare', root: '/r/bare', spec: null, settings: {}, state: { gone: '2026-10-20T00:00:00Z' }, secrets: [], cluster: null, origin: 'built', steps: [] };
    const customTree = { clusters_read: () => [customCluster], cluster_read: () => customCluster } as unknown as ClusterTree;
    expect(ansi_strip((await clusterStatus_read({ ...emptyContext, clusters: customTree }, customCluster)).lines.join('\n'))).toContain('bare  SIZING  (no cluster name in its settings)\ntorn down    /r/bare');
    const foundBare: ShownCluster = { name: 'fbare', root: '/r/fbare', spec: null, settings: {}, state: null, secrets: [], cluster: null, origin: 'found', steps: [], found: { condition: 'PARTLY BUILT', stack: null, compartmentId: null, baseDomain: null, spec: null, stackResources: null, resources: null } };
    expect(ansi_strip((await clusterStatus_read({ ...emptyContext, clusters: customTree }, foundBare)).lines.join('\n'))).toContain('found        no stack; not adopted: cluster adopt fbare adds it here');
    expect((await cluster_run(context, ['harbor', 'x'])).renderedErr).toContain("cluster: unexpected operand 'x'");
    expect((await cluster_run(context, ['rename'])).renderedErr).toBe('cluster: rename: not a cluster verb (cluster status, new, size, plan, build, adopt, verify, protect, teardown, keep)\n');
  });

  it('is one of the backend\'s two commands, with its help in the Resources category', async () => {
    const group = stratusCommands_make(context_make([]));
    expect(Object.keys(group)).toEqual(['declarations']);
    expect((group.declarations ?? []).map((declaration) => declaration.name)).toEqual(['cluster', 'capacity', 'spend']);
    const cluster = group.declarations?.[0];
    expect(cluster?.help.category).toBe('Resources');
    expect(cluster?.grammar).not.toBe('expression');
    expect((await (cluster as { handler: (args: unknown) => Promise<{ status: string }> }).handler({ subcommand: null, operands: {}, options: {}, expanded: {} })).status).toBe('ok');
  });
});
