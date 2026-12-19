/**
 * @file The backend descriptor a session over a cloud runs with.
 */
import { describe, it, expect } from '@jest/globals';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FakeDriver, fakeCloud_sample } from '../src/cloud/fake/driver.js';
import { stratusBackend_make } from '../src/backend.js';
import { ClusterStore } from '../src/cluster/state.js';
import { NetStore } from '../src/net/state.js';
import { VmStore } from '../src/vm/state.js';
import { ScriptLibrary } from '../src/scripts/library.js';
import { FileReadRefusal, type JobRecord } from '@fnndsc/brasa/core';
import { ansi_strip } from '@fnndsc/menu';
import { FakeBuildWorld, FakeCloudBuilder, FakeInstaller } from '../src/cloud/fake/builder.js';
import { STEPS_SOURCE } from '../src/cluster/steps.js';
import { STRATUS_ITEM_KINDS, stratusName_colorize, CONTAINER_TYPES, stateTone_paint } from '../src/vfs/look.js';
import { commandHolds_get, envelopeHandler_get } from '@fnndsc/brasa/core';
import { builtClusters_make } from './support/builtCluster.js';

/**
 * A network and a VM store in a fresh folder: a backend made here never reads or writes this host's.
 *
 * @returns The stores, for the backend's options.
 */
function keptRoots_isolate(): { nets: NetStore; vms: VmStore } {
  const root: string = mkdtempSync(path.join(tmpdir(), 'stratus-kept-'));
  return { nets: new NetStore(path.join(root, 'nets')), vms: new VmStore(path.join(root, 'vms')) };
}

describe('stratusBackend_make', () => {
  it('is the stratus backend over the driver, with the tenancy mounted and the look installed', async () => {
    const configDir = mkdtempSync(path.join(tmpdir(), 'stratus-backend-'));
    const made = stratusBackend_make({ ...keptRoots_isolate(), driver: new FakeDriver(fakeCloud_sample()), configDir, cacheLifeMs: 1000, store: new ClusterStore(path.join(configDir, 'clusters')) });
    expect(made.backend.id).toBe('stratus');
    const homeName: string = made.session.homeName;
    expect(made.backend.vfs?.structural).toEqual(['/', '/net', '/net/oci', '/scripts', '/home', `/home/${homeName}`, `/home/${homeName}/scripts`]);
    expect(made.backend.completion?.rootWords).toEqual(['net']);
    expect(made.backend.listingLook?.kinds.find((kind) => kind.type === 'compartment')).toMatchObject({ container: true });
    const net = await made.backend.vfs!.dispatcher.list('/net');
    expect(net.ok && net.value.map((item) => item.name)).toEqual(['oci']);
    const root = await made.backend.vfs!.dispatcher.list('/');
    expect(root.ok && root.value.map((item) => item.name).sort()).toEqual(['home', 'net', 'scripts']);
    await made.backend.session.init();
    expect(await made.backend.session.identity_get()).toEqual({ user: 'rudolph', where: 'fnndsc', connected: true });
    const tenancy = await made.backend.vfs!.dispatcher.list('/net/oci/fnndsc');
    expect(tenancy.ok && tenancy.value.map((item) => item.name)).toContain('harbor-oci');
    // Once the tenancy is known, it and its fixed folders are entered without asking.
    expect(made.backend.vfs?.structural).toEqual([
      '/', '/net', '/net/oci', '/scripts', '/home', '/home/rudolph', '/home/rudolph/scripts', '/net/oci/fnndsc', '/net/oci/fnndsc/regions', '/net/oci/fnndsc/clusters',
      ...['instances', 'networks', 'loadbalancers', 'volumes', 'buckets', 'dns'].map((kind) => `/net/oci/fnndsc/${kind}`),
    ]);
  });

  it('prompts with the user, the tenancy, the working directory or home, and the last command', async () => {
    const configDir = mkdtempSync(path.join(tmpdir(), 'stratus-backend-'));
    const made = stratusBackend_make({ ...keptRoots_isolate(), driver: new FakeDriver(fakeCloud_sample()), configDir, store: new ClusterStore(path.join(configDir, 'clusters')) });
    await made.backend.session.init();
    expect(await made.backend.prompt!()).toEqual({
      user: 'rudolph', uri: 'fnndsc', cwd: '/home/rudolph', home: '/home/rudolph', pacsserver: null, physicalMode: false, lastExitCode: 0, lastCommandDurationMs: 0,
      segments: expect.arrayContaining([expect.objectContaining({ key: 'cloud', value: 'OCI', tone: 'leader' }), expect.objectContaining({ key: 'cwd', value: '/home/rudolph' })]),
    });
    await made.backend.session.cwd_save('/net/oci/fnndsc/harbor-oci');
    // The home stays the home wherever the working directory goes.
    expect(await made.backend.prompt!({ lastExitCode: 1, lastCommandDurationMs: 42 })).toMatchObject({ cwd: '/net/oci/fnndsc/harbor-oci', home: '/home/rudolph', lastExitCode: 1, lastCommandDurationMs: 42 });
  });

  it('reads a file\'s bytes, refuses a missing one as 404 and any other failure as 403, and refuses a write in the mount\'s own words', async () => {
    const configDir = mkdtempSync(path.join(tmpdir(), 'stratus-backend-'));
    const library = new ScriptLibrary(configDir, path.join(configDir, 'state', 'scripts'));
    const mine: string = library.mine_derive();
    mkdirSync(mine, { recursive: true });
    writeFileSync(path.join(mine, 'there.mise'), 'net new n\n');
    mkdirSync(path.join(mine, 'folder'));
    const made = stratusBackend_make({ ...keptRoots_isolate(), driver: new FakeDriver(fakeCloud_sample()), configDir, store: new ClusterStore(path.join(configDir, 'clusters')), library });
    const files = made.backend.files!;
    expect((await files.read('/scripts/mine/there.mise')).toString()).toBe('net new n\n');
    /** How a read was refused: its class, status and words. */
    const refusal = async (at: string): Promise<unknown> => files.read(at).then((): null => null, (error: unknown): unknown => (error instanceof FileReadRefusal ? { refusal: true, status: error.status, message: error.message } : error));
    expect(await refusal('/scripts/mine/gone.mise')).toStrictEqual({ refusal: true, status: 404, message: 'cannot read /scripts/mine/gone.mise: ENOENT' });
    expect(await refusal('/scripts/mine/folder')).toStrictEqual({ refusal: true, status: 403, message: 'cannot read /scripts/mine/folder: EISDIR' });
    if (process.getuid?.() !== 0) {
      chmodSync(path.join(mine, 'there.mise'), 0o000);
      expect(await refusal('/scripts/mine/there.mise')).toStrictEqual({ refusal: true, status: 403, message: 'cannot read /scripts/mine/there.mise: /scripts/mine/there.mise: permission denied on the session\'s host' });
      chmodSync(path.join(mine, 'there.mise'), 0o600);
    }
    await files.write!('/scripts/mine/written.mise', Buffer.from('vm new v\n'));
    expect((await files.read('/scripts/mine/written.mise')).toString()).toBe('vm new v\n');
    await made.backend.session.init();
    await expect(files.write!('/net/oci/fnndsc/clusters/x.mise', Buffer.from('x'))).rejects.toThrow('cannot write /net/oci/fnndsc/clusters/x.mise: the cloud tree is read-only: change a cluster with the cluster command');
  });

  it('resumes a cluster\'s build only over a cloud with its build half and an installer, and only for a record naming its cluster', async () => {
    const configDir = mkdtempSync(path.join(tmpdir(), 'stratus-backend-'));
    const store = new ClusterStore(path.join(configDir, 'clusters'));
    const library = new ScriptLibrary(configDir, path.join(configDir, 'state', 'scripts'));
    const world = new FakeBuildWorld(0);
    const record = (data: Record<string, unknown>): JobRecord => ({ data } as unknown as JobRecord);
    const building = stratusBackend_make({ ...keptRoots_isolate(), driver: new FakeDriver(fakeCloud_sample()), configDir, store, library, builder: new FakeCloudBuilder(world), installer: new FakeInstaller(world) });
    const resume = building.backend.jobs?.[0]?.resume;
    expect(building.backend.jobs?.[0]?.id).toBe(STEPS_SOURCE);
    expect(typeof resume?.(record({ cluster: 'c' }))).toBe('function');
    expect(typeof resume?.(record({ cluster: 'c', through: 'install' }))).toBe('function');
    expect(resume?.(record({}))).toBeNull();
    const reading = stratusBackend_make({ ...keptRoots_isolate(), driver: new FakeDriver(fakeCloud_sample()), configDir, store, library, builder: new FakeCloudBuilder(world) });
    expect(reading.backend.jobs?.[0]?.resume?.(record({ cluster: 'c' }))).toBeNull();
    const withOptions = stratusBackend_make({
      ...keptRoots_isolate(), driver: new FakeDriver(fakeCloud_sample()), configDir, store, library,
      chrisReach: { remote_open: async (): Promise<never> => { throw new Error('unused'); }, resolve: async () => [], nameservers_get: async () => [], registrar: null, status_get: async () => null },
      account: { path: '/tmp/a', present: (): boolean => true, keep: (): void => undefined },
      verifyReach: { kube_make: (): never => { throw new Error('unused'); }, resolve: async () => [], https_status: async () => 200, probeTimeoutMs: 1, pollMs: 1 },
    });
    expect(withOptions.backend.id).toBe('stratus');
    const savedState = process.env['XDG_STATE_HOME'];
    const savedConfig = process.env['XDG_CONFIG_HOME'];
    try {
      process.env['XDG_CONFIG_HOME'] = '\0invalid';
      // When chrisReach is supplied, stratusBackend_make does not call goDaddy_make() or probe XDG_CONFIG_HOME.
      const withReach = stratusBackend_make({
        ...keptRoots_isolate(),
        configDir,
        driver: new FakeDriver(fakeCloud_sample()),
        chrisReach: {
          resolve: async () => [],
          nameservers_get: async () => [],
          registrar: null,
          status_get: async () => 200,
        },
      });
      expect(withReach.backend.id).toBe('stratus');
      process.env['XDG_STATE_HOME'] = path.join(configDir, 'xdg-state');
      process.env['XDG_CONFIG_HOME'] = path.join(configDir, 'xdg-config');
      const defaults = stratusBackend_make({ driver: new FakeDriver(fakeCloud_sample()) });
      const listing = await defaults.backend.vfs!.dispatcher.list('/scripts');
      expect(listing.ok && listing.value[0]?.owner).toBe('disconnected');
    } finally {
      if (savedState === undefined) delete process.env['XDG_STATE_HOME']; else process.env['XDG_STATE_HOME'] = savedState;
      if (savedConfig === undefined) delete process.env['XDG_CONFIG_HOME']; else process.env['XDG_CONFIG_HOME'] = savedConfig;
    }
  });

  it('prompts as disconnected when the credential does not work', async () => {
    const broken = new (class extends FakeDriver {
      override async identity_get(): Promise<never> { throw new Error('no key'); }
    })(fakeCloud_sample());
    const made = stratusBackend_make({ ...keptRoots_isolate(), driver: broken, configDir: mkdtempSync(path.join(tmpdir(), 'stratus-backend-')), store: new ClusterStore(mkdtempSync(path.join(tmpdir(), 'stratus-clusters-'))) });
    await made.backend.session.init();
    // The home is the host's: it stands with no cloud, named for the account the daemon runs as.
    const home: string = `/home/${made.session.homeName}`;
    expect(await made.backend.prompt!()).toMatchObject({ user: 'disconnected', uri: '', cwd: home, home, segments: [{ key: 'cloud', value: 'OCI ✗', tone: 'alert' }, { key: 'cwd', value: home }] });
  });
});

describe('the backend\'s clusters', () => {
  it('shows the daemon\'s clusters under the tenancy and registers cluster', async () => {
    const made = stratusBackend_make({ ...keptRoots_isolate(), driver: new FakeDriver(fakeCloud_sample()), configDir: mkdtempSync(path.join(tmpdir(), 'stratus-backend-')), store: builtClusters_make(['harbor']) });
    await made.backend.session.init();
    const listing = await made.backend.vfs!.dispatcher.list('/net/oci/fnndsc/clusters');
    expect(listing.ok && listing.value.map((item) => [item.name, item.owner])).toEqual([['harbor', 'rudolph']]);
    // The shipped manifest stands in the home, so `play ~/tenant.mise` finds it; the tree refuses a write.
    expect((await made.backend.files!.read('/home/rudolph/tenant.mise')).toString()).toContain('@param        NAME');
    await expect(made.backend.files!.read('/net/oci/fnndsc/clusters/nothing.mise')).rejects.toThrow('cannot read');
    await expect(made.backend.files!.write('/net/oci/fnndsc/clusters/x', Buffer.from(''))).rejects.toThrow('read-only');
    expect(made.clusters.cluster_read('harbor')?.cluster).toBe('harbor.oci.chrisproject.org');
    const answer = await envelopeHandler_get('cluster')!(['status']);
    expect(answer.rendered).toContain('harbor.oci.chrisproject.org');
    // The reads run beside any other line; `cluster` writes and holds the session.
    expect(commandHolds_get('capacity')).toEqual([]);
    expect(commandHolds_get('spend')).toEqual([]);
    expect(commandHolds_get('cluster')).toBeNull();
  });
});

describe('the stratus look', () => {
  it('marks containers, regions, zones, clusters as containers and colours by state first', () => {
    for (const type of CONTAINER_TYPES) expect(STRATUS_ITEM_KINDS.find((kind) => kind.type === type)).toMatchObject({ mark: 'c', container: true });
    expect(STRATUS_ITEM_KINDS.find((kind) => kind.type === 'shape')).toMatchObject({ container: true });
    const sizeColumn = STRATUS_ITEM_KINDS.find((kind) => kind.type === 'compartment')!.sizeColumn!;
    const plainColumn = (text: string | null): string | null => (text === null ? null : ansi_strip(text));
    expect(plainColumn(sizeColumn({ name: 'a', type: 'compartment', size: 0, owner: 'o', date: '', status: 'active' }))).toBe('active      ');
    expect(plainColumn(sizeColumn({ name: 'a', type: 'compartment', size: 0, owner: 'o', date: '', status: 'odd' }))).toBe('odd         ');
    for (const type of ['instance', 'network', 'subnet', 'securitygroup', 'loadbalancer', 'volume', 'bucket', 'dnszone', 'kind']) {
      expect(STRATUS_ITEM_KINDS.find((kind) => kind.type === type)).toMatchObject({ container: true });
    }
    expect(STRATUS_ITEM_KINDS.find((kind) => kind.type === 'object')?.container).toBeUndefined();
    expect(STRATUS_ITEM_KINDS.find((kind) => kind.type === 'step')).toMatchObject({ mark: 'S', container: true });
    expect(STRATUS_ITEM_KINDS.find((kind) => kind.type === 'secret')).toMatchObject({ mark: '!' });
    for (const state of ['done', 'unknown', 'expired', 'not done']) expect(ansi_strip(stateTone_paint(state, state))).toBe(state);
    const count = STRATUS_ITEM_KINDS.find((kind) => kind.type === 'kind')!.sizeColumn!;
    expect(count({ name: 'instances', type: 'kind', size: 3, owner: 'o', date: '' })).toBeNull();
    expect(count({ name: 'instances', type: 'kind', size: 0, owner: 'o', date: '', status: 'uncounted' })).toBe('-       ');
    expect(ansi_strip(stratusName_colorize('instances', 'kind'))).toBe('instances');
    expect(sizeColumn({ name: 'a', type: 'compartment', size: 0, owner: 'o', date: '' })).toBeNull();
    for (const [type, status] of [['compartment', 'active'], ['instance', 'stopped'], ['instance', 'PROVISIONING'], ['instance', 'failed'], ['compartment', undefined], ['region', undefined], ['cluster', undefined], ['shape', undefined], ['file', undefined], ['instance', 'odd']] as const) {
      expect(ansi_strip(stratusName_colorize('x', type, status))).toBe('x');
    }
  });
});
