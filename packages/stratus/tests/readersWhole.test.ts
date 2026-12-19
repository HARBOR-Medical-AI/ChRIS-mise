/**
 * @file What stratus reads is read whole before it acts on it: a keep's
 * deploy record and declaration by every field adoption hands the cache, a
 * kept record by its store's fields and its own name, Red Hat's and
 * GoDaddy's lists with no row of the asked name left unread, a refusal that
 * never quotes what else the answer held, a smoke verdict's null timing, a
 * verify whose unread checks are said, and every JSON answer parsed by name.
 * Synthetic values throughout.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, afterEach } from '@jest/globals';
import type { CloudBuilder } from '../src/cloud/builder.js';
import { KeepFault, keepFailure_describe } from '../src/cloud/keepFault.js';
import { ClusterStore } from '../src/cluster/state.js';
import { verifyKept_read } from '../src/cluster/verify.js';
import { goDaddy_make } from '../src/chris/registrar.js';
import { AssistedInstaller, ASSISTED_API, OCM_API, RED_HAT_SSO_URL, type InstallerFetch } from '../src/installer/assisted.js';
import { smokeVerdict_words } from '../src/kube/chris.js';
import { NetStore } from '../src/net/state.js';
import { vmKept_merge, vmKept_read, vmKept_restore, vmKept_write, type VmKept } from '../src/vm/keep.js';
import { VmStore } from '../src/vm/state.js';

/** A cloud whose vault holds the content given. */
const vault = (content: string): CloudBuilder => ({ keep_read: async (): Promise<string> => content }) as unknown as CloudBuilder;

/** A deploy's secrets as a keep holds them. */
const SECRETS = { djangoKey: 'd', postgresPassword: 'p', pfconSecretKey: 's', pfconPassword: 'f', adminPassword: 'a' };

/** A deploy's record as a keep holds it. */
const RECORD = { profile: 'minimal', compute: 'host', host: null, url: 'http://10.0.0.2:8000/api/v1/', deployed: '2026-12-01T00:00:00Z' };

/** A declaration as a keep holds it. */
const SPEC = { net: 'scratch', open: [443], vcpu: 2, memory: 16, disk: 50, data: 100, dataBackup: 'none', os: 'ubuntu-26.04' };

/** Folders made by a test, removed after it. */
const made: string[] = [];
afterEach((): void => { for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true }); });

/** A fresh folder. */
function folder_make(): string {
  const folder: string = mkdtempSync(join(tmpdir(), 'stratus-whole-'));
  made.push(folder);
  return folder;
}

describe('a VM\'s keep', () => {
  it('refuses a deploy record or a declaration that is a list, or lacks a field adoption reads, naming the field', async () => {
    const keep = { vm: 'store', chris: { record: RECORD, secrets: SECRETS }, declared: { spec: SPEC, at: '2026-12-01T00:00:00Z' } };
    expect((await vmKept_read(vault(JSON.stringify(keep)), 'store', 'r'))?.chris?.record.deployed).toBe('2026-12-01T00:00:00Z');
    await expect(vmKept_read(vault(JSON.stringify({ ...keep, chris: { record: [], secrets: SECRETS } })), 'store', 'r')).rejects.toThrow('(chris.record:');
    await expect(vmKept_read(vault(JSON.stringify({ ...keep, declared: { spec: [], at: 'x' } })), 'store', 'r')).rejects.toThrow('(declared.spec:');
    const { deployed: _deployed, ...undated } = RECORD;
    await expect(vmKept_read(vault(JSON.stringify({ ...keep, chris: { record: undated, secrets: SECRETS } })), 'store', 'r')).rejects.toThrow('(chris.record.deployed:');
    await expect(vmKept_read(vault(JSON.stringify({ ...keep, declared: { spec: { ...SPEC, vcpu: '2' }, at: 'x' } })), 'store', 'r')).rejects.toThrow('(declared.spec.vcpu:');
  });

  it('keeps what it does not name, at every depth, through a read and a merge', async () => {
    const keep = {
      vm: 'store', later: 'top',
      ssh: { privateKey: 'k', publicKey: 'p', later: 'ssh' },
      chris: { record: { ...RECORD, later: 'record' }, secrets: { ...SECRETS, later: 'secrets' }, later: 'chris' },
      declared: { spec: { ...SPEC, later: 'spec' }, at: '2026-12-01T00:00:00Z', later: 'declared' },
      lock: { protected: true, at: '2026-12-01T00:00:00Z', later: 'lock' },
    };
    const read: VmKept | null = await vmKept_read(vault(JSON.stringify(keep)), 'store', 'r');
    expect(read).toEqual(keep);
    expect(vmKept_merge(read, { vm: 'store' })).toEqual(keep);
  });

  it('refuses a declaration its own spec.yaml could not read back, before the cache takes it', async () => {
    const vms: VmStore = new VmStore(folder_make());
    vms.declare('store', SPEC as never, 'r');
    vms.record_update('store', (current): void => { current.declared = '2026-11-01T00:00:00Z'; });
    const keep = { vm: 'store', declared: { spec: { ...SPEC, vcpu: 0 }, at: '2026-12-01T00:00:00Z' } };
    await expect(vmKept_read(vault(JSON.stringify(keep)), 'store', 'r')).rejects.toThrow('(declared.spec: ');
    await expect(vmKept_restore(vault(JSON.stringify(keep)), vms, 'store', 'r')).rejects.toThrow('(declared.spec: ');
    const kept = vms.spec_read('store');
    expect(kept !== null && 'spec' in kept ? kept.spec.vcpu : kept).toBe(2);
  });

  it('names the declaration\'s field that does not read and a fixed reason, never the value nor the parser\'s words', async () => {
    const declared = [{ ...SPEC, os: 'MARKER-OS-1' }, { ...SPEC, ssh: { port: 22, user: 'MARKER-USER-2', key: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA x', on: true } }];
    for (const spec of declared) {
      const error: unknown = await vmKept_read(vault(JSON.stringify({ vm: 'store', declared: { spec, at: '2026-12-01T00:00:00Z' } })), 'store', 'r').catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(KeepFault);
      for (const said of [(error as Error).message, keepFailure_describe(error)]) {
        expect(said).toContain('(declared.spec: ');
        expect(said).not.toMatch(/MARKER/);
      }
    }
  });

  it('is never written from a record whose lock does not read, so the vault\'s lock stands', async () => {
    const vms: VmStore = new VmStore(folder_make());
    vms.declare('store', SPEC as never, 'r');
    const file: string = join(vms.folder_derive('store'), 'state.json');
    writeFileSync(file, JSON.stringify({ name: 'store', created: 'c', region: 'r', declared: 'd', protected: true, protectedAt: 42 }));
    const writes: string[] = [];
    const builder = { keep_read: async (): Promise<string> => JSON.stringify({ vm: 'store', lock: { protected: true, at: '2026-12-01T00:00:00Z' } }), keep_write: async (asked: { name: string }): Promise<void> => { writes.push(asked.name); } } as unknown as CloudBuilder;
    await expect(vmKept_write(builder, vms, 'store', 'r', {} as never)).rejects.toThrow('(protectedAt: ');
    expect(writes).toEqual([]);
  });
});

describe('a record kept on this host', () => {
  it('is refused when it lacks a field its store reads, before anything reads it', () => {
    const root: string = folder_make();
    mkdirSync(join(root, 'demo'));
    writeFileSync(join(root, 'demo', 'state.json'), JSON.stringify({ name: 'demo' }));
    expect(() => new ClusterStore(root).record_read('demo')).toThrow(/state\.json: not readable as expected \(created: /);
    writeFileSync(join(root, 'demo', 'state.json'), JSON.stringify({ name: 'demo', created: 'c', region: 'r', baseDomain: 'x.org', steps: { cluster: { state: 'exploded' } }, ids: {} }));
    expect(() => new ClusterStore(root).record_read('demo')).toThrow('(steps.cluster.state: ');
  });

  it('is refused when it names another, so no change is written to that other\'s folder', () => {
    const root: string = folder_make();
    mkdirSync(join(root, 'alpha'));
    writeFileSync(join(root, 'alpha', 'state.json'), JSON.stringify({ name: 'beta', created: 'c', region: 'r' }));
    const nets: NetStore = new NetStore(root);
    expect(() => nets.record_read('alpha')).toThrow('(name: names another)');
    expect(() => nets.record_update('alpha', (): void => undefined)).toThrow('(name: names another)');
    expect(nets.names_list()).toEqual(['alpha']);
  });

  it('refuses a declaration over a record that does not read, its spec left as it was', () => {
    const nets: NetStore = new NetStore(folder_make());
    nets.declare('lab', { cidr: '10.20.0.0/16' }, 'r');
    const state: string = join(nets.folder_derive('lab'), 'state.json');
    const kept: { spec: string } = JSON.parse(readFileSync(state, 'utf-8')) as { spec: string };
    const broken: string = JSON.stringify({ name: 'lab', created: 'c', spec: kept.spec });
    writeFileSync(state, broken);
    expect(() => nets.declare('lab', { cidr: '10.30.0.0/16' }, 'r')).toThrow('(region: ');
    // The spec rides in the document: it is left byte for byte, and read only once the record reads again.
    expect(readFileSync(state, 'utf-8')).toBe(broken);
    expect(() => nets.spec_read('lab')).toThrow('(region: ');
    writeFileSync(state, JSON.stringify({ name: 'lab', created: 'c', region: 'r', spec: kept.spec }));
    expect(nets.spec_read('lab')).toEqual({ spec: { cidr: '10.20.0.0/16' } });
  });
});

describe('Red Hat', () => {
  /** A Red Hat answering from a table, the calls kept. */
  const redHat = (answers: Record<string, { status: number; body: unknown }>, calls: string[]): AssistedInstaller => {
    const fetchFn: InstallerFetch = async (url, init) => {
      const key: string = `${init?.method ?? 'GET'} ${url}`;
      calls.push(key);
      const answer = answers[key];
      if (answer === undefined) return { status: 404, text: async (): Promise<string> => '{}' };
      return { status: answer.status, text: async (): Promise<string> => JSON.stringify(answer.body) };
    };
    return new AssistedInstaller({ account: () => ({ clientId: 'i', clientSecret: 's' }), sshPublicKey: () => 'k', fetch: fetchFn });
  };
  const TOKEN = { [`POST ${RED_HAT_SSO_URL}`]: { status: 200, body: { access_token: 't', expires_in: 900 } } };

  it('refuses to make a cluster whose name it lists, even on a row without an id', async () => {
    const calls: string[] = [];
    const installer = redHat({ ...TOKEN, [`GET ${ASSISTED_API}/clusters`]: { status: 200, body: [{ name: 'trial', base_dns_domain: 'oci.example.org' }] } }, calls);
    await expect(installer.cluster_create({ name: 'trial', baseDomain: 'oci.example.org', version: '4.22', controlPlaneCount: 3, fips: false })).rejects.toThrow('already exists at Red Hat');
    expect(calls.filter((call: string): boolean => call.startsWith('POST ') && call !== `POST ${RED_HAT_SSO_URL}`)).toEqual([]);
    expect(calls).not.toContain(`POST ${OCM_API}/api/accounts_mgmt/v1/access_token`);
  });

  it('makes nothing when a listed row does not read: no pull secret is asked and nothing is posted', async () => {
    const calls: string[] = [];
    const installer = redHat({ ...TOKEN, [`GET ${ASSISTED_API}/clusters`]: { status: 200, body: [null] } }, calls);
    await expect(installer.cluster_create({ name: 'trial', baseDomain: 'oci.example.org', version: '4.22', controlPlaneCount: 3, fips: false })).rejects.toThrow('GET /clusters');
    expect(calls.filter((call: string): boolean => call.startsWith('POST ') && call !== `POST ${RED_HAT_SSO_URL}`)).toEqual([]);
  });

  it('refuses to make a cluster unless every listed row provably names another, in any case', async () => {
    const asked = { name: 'trial', baseDomain: 'oci.example.org', version: '4.22', controlPlaneCount: 3, fips: false };
    for (const row of [{ name: 'trial', base_dns_domain: { zone: 'oci.example.org' } }, { name: 'TRIAL', base_dns_domain: 'OCI.Example.org' }, { name: 7, base_dns_domain: 'oci.example.org' }]) {
      const calls: string[] = [];
      await expect(redHat({ ...TOKEN, [`GET ${ASSISTED_API}/clusters`]: { status: 200, body: [row] } }, calls).cluster_create(asked)).rejects.toThrow('already exists at Red Hat');
      expect(calls).not.toContain(`POST ${ASSISTED_API}/clusters`);
    }
    const calls: string[] = [];
    await redHat({ ...TOKEN, [`GET ${ASSISTED_API}/clusters`]: { status: 200, body: [{ name: 'other', base_dns_domain: { zone: 'x' } }, { name: 7, base_dns_domain: 'elsewhere.org' }] } }, calls).cluster_create(asked).catch((): void => undefined);
    // Both rows surely name another: the check passes and the pull secret is asked for.
    expect(calls).toContain(`POST ${OCM_API}/api/accounts_mgmt/v1/access_token`);
  });

  it('words a refusal by its reason alone, never by the rest of what it answered', async () => {
    const installer = redHat({ ...TOKEN, [`POST ${ASSISTED_API}/clusters/c-1/actions/install`]: { status: 400, body: { reason: 7, other: 'MARKER-SECRET' } } }, []);
    const refused: Error = await installer.install_start({ clusterId: 'c-1', infraEnvId: 'ie-1' }).catch((error: Error) => error) as Error;
    expect(refused.message).toBe('POST /clusters/c-1/actions/install: HTTP 400');
    const worded = redHat({ ...TOKEN, [`POST ${ASSISTED_API}/clusters/c-1/actions/install`]: { status: 409, body: { reason: 'not ready', other: 'MARKER-SECRET' } } }, []);
    await expect(worded.install_start({ clusterId: 'c-1', infraEnvId: 'ie-1' })).rejects.toThrow(/^POST \/clusters\/c-1\/actions\/install: HTTP 409: not ready$/);
  });
});

describe('GoDaddy', () => {
  /** GoDaddy answering a listing with the items given. */
  const goDaddy = (items: unknown[]): ReturnType<typeof goDaddy_make> => {
    const token: string = join(folder_make(), 'godaddy');
    writeFileSync(token, 'tok\n');
    const fetcher = (async (): Promise<Response> => new Response(JSON.stringify({ items }), { status: 200 })) as typeof fetch;
    return goDaddy_make(token, fetcher);
  };
  const ROW = { recordId: 'r-1', type: 'A', name: 'cube', data: '10.0.0.2', ttl: 600 };

  it('refuses a listing in which a record of the name does not read, and leaves out one surely of another', async () => {
    expect(await goDaddy([ROW, { ...ROW, name: 'other', ttl: 'x' }])?.records_list('example.org', 'cube')).toEqual([{ id: 'r-1', type: 'A', name: 'cube', data: '10.0.0.2', ttl: 600 }]);
    await expect(goDaddy([ROW, { ...ROW, recordId: 'r-2', ttl: '600' }])?.records_list('example.org', 'cube')).rejects.toThrow('record #2 cannot be read and may be this name\'s');
    await expect(goDaddy([{ recordId: 'r-3' }])?.records_list('example.org', 'cube')).rejects.toThrow('record #1 cannot be read and may be this name\'s');
  });

  it('takes a name in any case as the same name', async () => {
    await expect(goDaddy([{ recordId: 'r-4', type: 'CNAME', name: 'CUBE', ttl: 'x' }])?.records_list('example.org', 'cube')).rejects.toThrow('record #1 cannot be read and may be this name\'s');
    expect(await goDaddy([{ ...ROW, name: 'CUBE' }])?.records_list('example.org', 'cube')).toEqual([{ id: 'r-1', type: 'A', name: 'CUBE', data: '10.0.0.2', ttl: 600 }]);
  });
});

describe('what a remote program printed', () => {
  it('a smoke verdict with a null timing reads, as before', () => {
    expect(smokeVerdict_words('{"verdict":"pass","failed_step":null,"duration_s":null}')).toBe('pass · 0 steps');
    expect(smokeVerdict_words('{"verdict":"fail","failed_step":"login","steps":"three"}')).toBe('fail · 0 steps · failed at login');
  });
});

describe('a kept verify', () => {
  it('keeps the checks that read and says the one that does not as not readable', () => {
    const verify = verifyKept_read(JSON.stringify({ at: '2026-12-01T10:00:00Z', checks: [{ name: 'nodes', ok: true, detail: '6 ready', how: 'reads' }, { name: 'dns', ok: 'yes', detail: 'SECRET-DETAIL', how: 'reads' }] }), 'quay: verify.json');
    expect(verify.checks[0]).toEqual({ name: 'nodes', ok: true, detail: '6 ready', how: 'reads' });
    expect(verify.checks[1]).toMatchObject({ name: '#2', ok: null, how: 'reads' });
    expect(verify.checks[1]?.detail).toMatch(/^not readable: /);
    expect(JSON.stringify(verify)).not.toContain('SECRET-DETAIL');
  });
});
