/**
 * @file The session's home, `/home/<user>`: what this stratus host keeps for
 * the person. `scripts/` is the library's own folder, reached by two paths;
 * `vms/`, `clusters/` and `chris/` hold one read-only file per record, the
 * status verb's words for it; `tenant.mise` stands at the top.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ansi_strip } from '@fnndsc/menu';
import type { VFSItem } from '@fnndsc/fond';
import { FakeDriver, fakeCloud_sample } from '../src/cloud/fake/driver.js';
import { stratusBackend_make, type StratusBackend } from '../src/backend.js';
import { NetStore } from '../src/net/state.js';
import { VmStore } from '../src/vm/state.js';
import type { VmSpec } from '../src/vm/spec.js';
import { ScriptLibrary } from '../src/scripts/library.js';
import { ScriptsProvider } from '../src/vfs/scripts.js';
import { HomeProvider } from '../src/vfs/home.js';
import { chrisStore_beside } from '../src/chris/store.js';
import { clusterRecord_lines } from '../src/commands/cluster.js';
import { vmStatus_lines } from '../src/commands/vm.js';
import { builtClusters_make } from './support/builtCluster.js';

/** A VM's spec, as `vm new` writes it. */
const SPEC: VmSpec = { net: 'scratch', open: [80, 443], vcpu: 2, memory: 8, disk: 50, data: 50, dataBackup: 'daily', os: 'ubuntu-26.04' };

/**
 * The names a listing holds.
 *
 * @param listing - The listing's answer.
 * @returns Its names, or null when it failed.
 */
function names_of(listing: { ok: boolean; value?: VFSItem[] }): string[] | null {
  return listing.ok && listing.value !== undefined ? listing.value.map((item: VFSItem): string => item.name) : null;
}

describe('the session\'s home', () => {
  let root: string;
  let made: StratusBackend;

  beforeEach(async () => {
    root = mkdtempSync(path.join(tmpdir(), 'stratus-home-'));
    const store = builtClusters_make(['harbor']);
    const vms: VmStore = new VmStore(path.join(root, 'vms'));
    vms.declare('store', SPEC, 'us-ashburn-1');
    vms.declare('web', SPEC, 'us-ashburn-1');
    vms.record_update('store', (record): void => {
      record.chris = { profile: 'minimal', compute: 'store', host: 'cube.example.org', url: 'https://cube.example.org/api/v1/', deployed: '2026-11-04T00:00:00Z' };
    });
    chrisStore_beside(store.root).create({
      name: 'blt', created: '2026-12-01T00:00:00Z', target: { kind: 'cluster', name: 'harbor' }, profile: 'complete', url: 'https://blt.example.org/api/v1/', deployed: '2026-12-01T01:00:00Z', chart: '1.0.8',
      phases: { deploy: { state: 'done', note: 'installed' }, seed: { state: 'failed', note: 'chrisomatic stopped' } },
    });
    const library: ScriptLibrary = new ScriptLibrary(path.join(root, 'config'), path.join(root, 'state', 'scripts'));
    made = stratusBackend_make({ driver: new FakeDriver(fakeCloud_sample()), configDir: path.join(root, 'config'), store, nets: new NetStore(path.join(root, 'nets')), vms, library });
    await made.backend.session.init();
  });

  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  it('is /home/<user>, where /home lists the one home and the home its folders, scripts and the tenant\'s manifest', async () => {
    const dispatcher = made.backend.vfs!.dispatcher;
    expect(await made.backend.session.home_get()).toBe('/home/rudolph');
    expect(names_of(await dispatcher.list('/home'))).toEqual(['rudolph']);
    expect(names_of(await dispatcher.list('/home/rudolph'))).toEqual(['chris', 'clusters', 'hosts', 'scripts', 'tenant.mise', 'vms']);
    // The folders of records count what they hold; the manifest reads as a file, so `play ~/tenant.mise` finds it.
    const home = await dispatcher.list('/home/rudolph');
    expect(home.ok && home.value.map((item: VFSItem): string => `${item.name} ${item.type} ${item.type === 'dir' ? item.size : ''}`.trim())).toEqual(['chris dir 2', 'clusters dir 1', 'hosts dir 0', 'scripts dir 0', 'tenant.mise file', 'vms dir 2']);
    expect((await made.backend.files!.read('/home/rudolph/tenant.mise')).toString()).toContain('@param        NAME');
    // Another person's home is none of this session's.
    expect((await dispatcher.list('/home/someone')).ok).toBe(false);
  });

  it('holds the library\'s own folder as scripts/: a write through either path lands in the same place', async () => {
    const files = made.backend.files!;
    await files.write!('/home/rudolph/scripts/a.mise', Buffer.from('vm new a\n'));
    expect((await files.read('/scripts/mine/a.mise')).toString()).toBe('vm new a\n');
    await files.write!('/scripts/mine/deep/b.mise', Buffer.from('net new b\n'));
    expect((await files.read('/home/rudolph/scripts/deep/b.mise')).toString()).toBe('net new b\n');
    const dispatcher = made.backend.vfs!.dispatcher;
    expect(names_of(await dispatcher.list('/home/rudolph/scripts'))).toEqual(names_of(await dispatcher.list('/scripts/mine')));
    expect(names_of(await dispatcher.list('/home/rudolph/scripts'))).toEqual(['a.mise', 'deep']);
    // A copy inside the home writes only into scripts/.
    expect(await dispatcher.cp('/home/rudolph/vms/store', '/home/rudolph/scripts/store.txt', {})).toEqual({ ok: true, value: true });
    expect((await files.read('/scripts/mine/store.txt')).toString()).toContain('store  declared');
    expect(await files.standing!('/home/rudolph/scripts/gone.mise')).toBe('absent');
  });

  it('shows each VM as the record half of vm status, without colours', async () => {
    const text: string = (await made.backend.files!.read('/home/rudolph/vms/store')).toString();
    const record = made.vms.record_read('store');
    const read = made.vms.spec_read('store');
    expect(text).toBe(`${ansi_strip(vmStatus_lines(made.vms, record!, read !== null && 'spec' in read ? read.spec : null).join('\n'))}\n`);
    expect(text).toMatch(/^store {2}declared {2}protected/);
    expect(text).toContain('  declared  2 vCPU · 8 GiB · disk 50 GB · data 50 GB (daily backups) · ubuntu-26.04 · open 80,443 · on scratch');
    expect(text).not.toContain('\u001b');
  });

  it('shows each cluster as the record half of cluster status, and never a secret', async () => {
    const dispatcher = made.backend.vfs!.dispatcher;
    const text: string = (await made.backend.files!.read('/home/rudolph/clusters/harbor')).toString();
    expect(text).toBe(`${ansi_strip(clusterRecord_lines(made.clusters.cluster_read('harbor')!).join('\n'))}\n`);
    expect(text.split('\n')[0]).toBe('harbor  harbor.oci.chrisproject.org');
    expect(text).toMatch(/postinstall\s+failed\s+the console did not answer/);
    expect(text).not.toContain('never shown');
    expect(names_of(await dispatcher.list('/home/rudolph/clusters'))).toEqual(['harbor']);
    // A record is a file: nothing is under it, its auth/ least of all.
    expect((await dispatcher.list('/home/rudolph/clusters/harbor')).ok).toBe(false);
    await expect(made.backend.files!.read('/home/rudolph/clusters/harbor/auth/kubeadmin-password')).rejects.toThrow('ENOENT');
  });

  it('shows each ChRIS: a VM\'s by its deploy\'s header, one on a cluster by its record and phases', async () => {
    const files = made.backend.files!;
    expect(names_of(await made.backend.vfs!.dispatcher.list('/home/rudolph/chris'))).toEqual(['blt', 'store']);
    expect((await files.read('/home/rudolph/chris/store')).toString()).toBe('store  minimal  https://cube.example.org/api/v1/  compute store  deployed 2026-11-04T00:00:00Z\n');
    expect((await files.read('/home/rudolph/chris/blt')).toString()).toBe([
      'blt  complete  https://blt.example.org/api/v1/  on cluster harbor  deployed 2026-12-01T01:00:00Z (chart 1.0.8)',
      '  deploy  done      installed',
      '  seed    failed    chrisomatic stopped',
      '  smoke   not done',
      '',
    ].join('\n'));
    // A VM with no ChRIS on it is not a ChRIS.
    await expect(files.read('/home/rudolph/chris/web')).rejects.toThrow('ENOENT');
  });

  it('refuses a write outside scripts/ as read-only, in the words of what changes it', async () => {
    const files = made.backend.files!;
    await expect(files.write!('/home/rudolph/vms/store', Buffer.from('x'))).rejects.toThrow('cannot write /home/rudolph/vms/store: ~/vms holds this host\'s records, read-only here: a record changes through vm');
    await expect(files.write!('/home/rudolph/clusters/new', Buffer.from('x'))).rejects.toThrow('a record changes through cluster');
    await expect(files.write!('/home/rudolph/chris', Buffer.from('x'))).rejects.toThrow('a record changes through chris deploy');
    await expect(files.write!('/home/rudolph/notes.txt', Buffer.from('x'))).rejects.toThrow('a script is written under ~/scripts/');
    await expect(files.write!('/home/someone/notes.txt', Buffer.from('x'))).rejects.toThrow('read-only');
    const written = await made.backend.vfs!.dispatcher.write('/home/rudolph/vms/store', 'x');
    expect(written.ok === false && written.errno).toBe('EROFS');
    expect(await made.backend.vfs!.dispatcher.cp('/home/rudolph/vms/store', '/home/rudolph/vms/copy', {})).toMatchObject({ ok: false, errno: 'EROFS' });
  });

  it('proves absent what the home does not hold, so a checkout under the host\'s home is read from its disk', async () => {
    const files = made.backend.files!;
    expect(await files.standing!('/home/rudolph/src/infra/store.mise')).toBe('absent');
    expect(await files.standing!('/home/rudolph/vms/gone')).toBe('absent');
    expect(await files.standing!('/home/rudolph/tenant.mise/x')).toBe('absent');
    expect(await files.standing!('/home/rudolph/vms')).toBe('unknown');
    expect(await files.standing!('/home/rudolph/vms/store')).toBe('unknown');
    expect(await files.standing!('/home')).toBe('unknown');
  });

  it('answers a folder read as a folder, a file listing as not a folder, and enters its fixed folders without asking', async () => {
    const home = new HomeProvider({ home_get: (): string => 'ada', scripts: new ScriptsProvider(new ScriptLibrary(path.join(root, 'c2'), path.join(root, 's2')), (): string => 'ada'), shelves: [], manifests: [], owner_get: (): string => 'ada', clock_read: (): Date => new Date('2026-12-12T00:00:00Z') });
    expect(await home.readBinary('/home/ada')).toMatchObject({ ok: false, errno: 'EISDIR' });
    expect(await home.read('/home/ada/nothing')).toMatchObject({ ok: false, errno: 'ENOENT' });
    expect(await home.list('/home')).toEqual({ ok: true, value: [{ name: 'ada', type: 'dir', size: 0, owner: 'ada', date: '2026-12-12T00:00:00.000Z' }] });
    expect(made.backend.vfs?.structural).toEqual(expect.arrayContaining(['/home', '/home/rudolph', '/home/rudolph/scripts']));
  });
});
