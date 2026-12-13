/**
 * @file `verify`: the kubeconfig read, the ten checks over a fake cluster
 * (healthy and not), the probe only under the tier, and `cluster verify`.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HeadlessSurface, surface_set, type CommandEnvelope } from '@fnndsc/brasa/core';
import { ansi_strip } from '@fnndsc/menu';
import { kubeconfig_read, KubeError, type KubeApi } from '../src/kube/kube.js';
import { FakeKube, verifyReach_fake, type FakeNode } from '../src/kube/fakeKube.js';
import { cpuFree_read, cpuQuantity_parse, verify_run, type VerifyContext } from '../src/cluster/verify.js';
import { FakeDriver, fakeCloud_sample } from '../src/cloud/fake/driver.js';
import { ClusterStore } from '../src/cluster/state.js';
import { SPEC_DEFAULT } from '../src/cluster/spec.js';
import { ClusterTree } from '../src/vfs/clusters.js';
import { type ClusterCommandContext } from '../src/commands/cluster.js';
import { cluster_run } from './support/commandRun.js';

const plain = (text: string | undefined): string => ansi_strip(text ?? '');
const NODES: FakeNode[] = [0, 1, 2].map((n: number): FakeNode => ({ name: `harbor-cp-${n}`, zone: `AD-${n + 1}`, shape: 'VM.Standard.E5.Flex' }));

/** A context over a cluster, the fake world's DNS and console. */
function context_of(kube: KubeApi, probe: boolean, extra: Partial<VerifyContext> = {}): VerifyContext {
  const reach = verifyReach_fake((): FakeNode[] => NODES);
  return {
    kube, resolve: reach.resolve, https_status: reach.https_status, cluster: 'harbor', baseDomain: 'oci.example.org', shape: 'VM.Standard.E5.Flex', expectedNodes: 3,
    addresses: { api: '10.0.0.10', apiInt: '10.0.0.11', apps: '10.0.0.12' }, probe, probeTimeoutMs: 1000, pollMs: 0, ...extra,
  };
}

describe('the kubeconfig', () => {
  it('reads the current context\'s server, CA and client, all decoded', () => {
    const b64 = (text: string): string => Buffer.from(text).toString('base64');
    const access = kubeconfig_read([
      'apiVersion: v1', 'current-context: admin', 'clusters:',
      '- name: other', '  cluster: {server: "https://other:6443"}',
      `- name: harbor`, `  cluster: {server: "https://api.harbor:6443/", certificate-authority-data: ${b64('CA')}}`,
      'contexts:', '- name: admin', '  context: {cluster: harbor, user: admin}',
      'users:', `- name: admin`, `  user: {client-certificate-data: ${b64('CERT')}, client-key-data: ${b64('KEY')}}`,
    ].join('\n'));
    expect(access).toEqual({ server: 'https://api.harbor:6443', ca: 'CA', cert: 'CERT', key: 'KEY', token: null });
    expect(kubeconfig_read('clusters:\n- name: a\n  cluster: {server: "https://a"}\nusers:\n- name: u\n  user: {token: t}\n')).toEqual({ server: 'https://a', ca: null, cert: null, key: null, token: 't' });
    expect(() => kubeconfig_read('# nothing\n')).toThrow('names no cluster server');
    expect(() => kubeconfig_read('contexts:\n- name: ctx\nclusters: []\n')).toThrow('names no cluster server');
    expect(new KubeError(404, 'gone').status).toBe(404);
  });
});

describe('the ten checks', () => {
  it('pass nine on a healthy cluster, and leave the probe to the tier', async () => {
    const checks = await verify_run(context_of(new FakeKube({ nodes: NODES }), false));
    expect(checks.map((check) => `${check.name}:${check.ok}`)).toEqual(['API:true', 'cluster version:true', 'nodes:true', 'OCI CCM:true', 'operators:true', 'storage class:true', 'DNS:true', 'console:true', 'CPU headroom:true', 'block volume:null']);
    expect(checks[9]).toMatchObject({ how: 'writes', detail: expect.stringContaining('needs MANAGE at the door') });
    expect(checks[8]?.detail).toBe('unrequested cores: 4.5 / 4.5 / 4.5 (a plugin job asks 2)');
    expect(cpuQuantity_parse('250m')).toBe(0.25);
    const sparseKube: KubeApi = {
      json_get: async (path: string) => path === '/api/v1/nodes'
        ? { items: [{ metadata: { name: 'n1' } }] }
        : { items: [{ status: { phase: 'Succeeded' } }, { status: { phase: 'Failed' } }, { spec: {} }, { spec: { nodeName: 'n1' } }, { spec: { nodeName: 'n1', containers: [{}] } }] },
      text_get: async () => '', json_post: async () => ({}), delete: async () => undefined,
    };
    expect(await cpuFree_read(sparseKube)).toEqual([{ name: 'n1', hostname: 'n1', cores: 0 }]);
    const emptyKube: KubeApi = { json_get: async () => ({}), text_get: async () => '', json_post: async () => ({}), delete: async () => undefined };
    expect(await cpuFree_read(emptyKube)).toEqual([]);
  });

  it('runs the probe under the tier, and deletes what it made', async () => {
    const kube: FakeKube = new FakeKube({ nodes: NODES });
    const checks = await verify_run(context_of(kube, true));
    expect(checks[9]).toMatchObject({ name: 'block volume', ok: true, detail: expect.stringContaining("pod Succeeded, read back 'stratus'") });
    expect(kube.made).toEqual(['/api/v1/namespaces', '/api/v1/namespaces/stratus-verify/persistentvolumeclaims', '/api/v1/namespaces/stratus-verify/pods']);
    expect(kube.deleted).toEqual(['/api/v1/namespaces/stratus-verify']);
    const failing = await verify_run(context_of(new FakeKube({ nodes: NODES, probeSucceeds: false }), true));
    expect(failing[9]?.ok).toBe(false);
  });

  it('fail each on its own, saying why', async () => {
    const checks = await verify_run(context_of(new FakeKube({ nodes: NODES.slice(0, 2), degraded: ['monitoring'] }), false, {
      shape: 'VM.Standard.E4.Flex', addresses: { api: '10.0.0.99' },
      https_status: async (): Promise<number> => 503,
    }));
    const byName = Object.fromEntries(checks.map((check) => [check.name, check]));
    expect(byName['nodes']).toMatchObject({ ok: false, detail: '2/3 Ready' });
    expect(byName['OCI CCM']).toMatchObject({ ok: false, detail: expect.stringContaining('harbor-cp-0 is VM.Standard.E5.Flex') });
    expect(byName['operators']).toMatchObject({ ok: false, detail: '5 operators, not settled: monitoring' });
    expect(byName['DNS']?.detail).toBe('api.harbor.oci.example.org -> 10.0.0.10 (wanted 10.0.0.99); api-int.harbor.oci.example.org: no address recorded; *.apps.harbor.oci.example.org: no address recorded');
    expect(byName['console']).toMatchObject({ ok: false, detail: 'https://console-openshift-console.apps.harbor.oci.example.org/ HTTP 503' });
    const broken: KubeApi = { json_get: async () => { throw new Error('connect ECONNREFUSED'); }, text_get: async () => 'not ok', json_post: async () => ({}), delete: async () => undefined };
    const down = await verify_run(context_of(broken, false));
    expect(down[0]).toMatchObject({ name: 'API', ok: false, detail: '/readyz not ok' });
    expect(down[1]).toMatchObject({ ok: false, detail: 'connect ECONNREFUSED' });
  });
});

describe('cluster verify', () => {
  let root: string;
  let store: ClusterStore;
  let context: ClusterCommandContext;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stratus-verify-'));
    store = new ClusterStore(join(root, 'clusters'));
    const clusters: ClusterTree = new ClusterTree({ owner: (): string => 'r', now: (): Date => new Date(), store });
    const driver: FakeDriver = new FakeDriver(fakeCloud_sample());
    const verifyReach = verifyReach_fake((): FakeNode[] => NODES);
    context = { clusters, driver, region: (): string => 'us-ashburn-1', clustersPath: (): string => '/d', build: { clusters, store, driver, region: (): string => 'us-ashburn-1', deps: null, builder: null, baseDomain: 'oci.example.org', verifyReach } };
    store.create({ name: 'harbor', created: 'now', region: 'us-ashburn-1', baseDomain: 'oci.example.org', steps: {}, ids: { apiIp: '10.0.0.10', apiIntIp: '10.0.0.11', appsIp: '10.0.0.12' } }, SPEC_DEFAULT);
    surface_set(new HeadlessSurface());
  });
  afterEach(() => { surface_set(new HeadlessSurface()); rmSync(root, { recursive: true, force: true }); });

  it('runs the checks through the kubeconfig on the host and keeps the result as the verify step', async () => {
    expect((await cluster_run(context, ['verify', 'harbor'])).renderedErr).toBe('cluster verify: harbor: no kubeconfig yet: its cluster is not installed\n');
    store.secret_write('harbor', 'kubeconfig', 'clusters:\n- name: h\n  cluster: {server: "https://api"}\n');
    const verified: CommandEnvelope = await cluster_run(context, ['verify']);
    expect(verified.status).toBe('ok');
    expect(plain(verified.rendered)).toContain('✓ API              /readyz ok');
    expect(plain(verified.rendered)).toContain('· block volume');
    expect(plain(verified.rendered)).toContain('verify: 9 of 10 pass, 1 not run (needs MANAGE at the door)');
    expect(store.record_read('harbor')?.steps['verify']).toMatchObject({ state: 'done', note: '9 of 10 pass, 1 not run (needs MANAGE at the door)' });
    const granted: HeadlessSurface = new HeadlessSurface();
    (granted.capabilities as { tasks?: boolean }).tasks = true;
    surface_set(granted);
    expect(plain((await cluster_run(context, ['verify', 'harbor'])).rendered)).toContain('verify: 10 of 10 pass');
  });

  it('fails when a check fails, and refuses what it cannot verify', async () => {
    const emptyStore = new ClusterStore(join(root, 'empty'));
    const emptyTree = new ClusterTree({ owner: (): string => 'r', now: (): Date => new Date(), store: emptyStore });
    expect((await cluster_run({ ...context, clusters: emptyTree, build: { ...context.build!, clusters: emptyTree, store: emptyStore } }, ['verify'])).renderedErr).toBe('cluster verify: which cluster? (none kept here)\n');
    const ghostTree = { cluster_read: () => ({ name: 'ghost', root: '/r', spec: null, settings: {}, state: null, secrets: [], cluster: null, origin: 'built', steps: [] }), clusters_read: () => [] } as unknown as ClusterTree;
    expect((await cluster_run({ ...context, clusters: ghostTree, build: { ...context.build!, clusters: ghostTree } }, ['verify', 'ghost'])).renderedErr).toBe('cluster verify: ghost: no such cluster\n');
    store.secret_write('harbor', 'kubeconfig', 'clusters:\n- name: h\n  cluster: {server: "https://api"}\n');
    const sick: ClusterCommandContext = { ...context, build: { ...context.build!, verifyReach: { ...context.build!.verifyReach!, https_status: async () => 500 } } };
    const failed: CommandEnvelope = await cluster_run(sick, ['verify', 'harbor']);
    expect(failed.status).toBe('error');
    expect(plain(failed.rendered)).toContain('verify: 8 of 10 pass, 1 fail');
    expect(store.record_read('harbor')?.steps['verify']?.state).toBe('failed');
    // Offline region, missing shapes, or unreadable spec still run the checks.
    const offline: ClusterCommandContext = { ...context, region: () => null, build: { ...context.build!, region: () => null } };
    expect((await cluster_run(offline, ['verify', 'harbor'])).status).toBe('ok');
    const shapelessDriver = { ...context.driver, shapes_list: async () => [] } as unknown as FakeDriver;
    expect((await cluster_run({ ...context, driver: shapelessDriver, build: { ...context.build!, driver: shapelessDriver } }, ['verify', 'harbor'])).status).toBe('ok');
    const specNullStore = Object.assign(Object.create(store) as ClusterStore, { spec_read: () => null });
    expect((await cluster_run({ ...context, build: { ...context.build!, store: specNullStore } }, ['verify', 'harbor'])).status).toBe('error');
    expect((await cluster_run(context, ['verify', 'nope'])).renderedErr).toBe('cluster verify: nope: no such cluster\n');
    expect((await cluster_run(context, ['verify', '-x'])).renderedErr).toBe("cluster: verify: invalid option -- 'x'; usage: cluster verify [name]\n");
    store.create({ name: 'other', created: 'now', region: 'r', baseDomain: 'b', steps: {}, ids: {} }, SPEC_DEFAULT);
    expect((await cluster_run(context, ['verify'])).renderedErr).toBe('cluster verify: which cluster? (harbor, other)\n');
  });
});
