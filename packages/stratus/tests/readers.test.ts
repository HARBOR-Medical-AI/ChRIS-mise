/**
 * @file What stratus did not write itself, read by its shape: a kept plan,
 * a keep in the tenancy, a verify, the platform manifests, ChRIS's secrets,
 * Red Hat's answers. Each reads a real-shaped document (synthetic values),
 * refuses a field of the wrong type by name (never quoting the document),
 * keeps the good rows of a list beside a malformed one, and takes the nulls
 * Red Hat answers today.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from '@jest/globals';
import { z } from 'zod';
import { infraPlan_read, type CloudBuilder } from '../src/cloud/builder.js';
import { ReadRefusal, json_read, jsonRows_read } from '../src/read.js';
import { verifyKept_read } from '../src/cluster/verify.js';
import { platformManifests_read } from '../src/installer/installer.js';
import { chrisSecretsSchema } from '../src/chris/compose.js';
import { clusterKept_read } from '../src/cluster/keep.js';
import { vmKept_read } from '../src/vm/keep.js';
import { NetStore } from '../src/net/state.js';
import { AssistedInstaller, ASSISTED_API, RED_HAT_SSO_URL, type InstallerFetch } from '../src/installer/assisted.js';
import { smokeVerdict_words } from '../src/kube/chris.js';
import { userAnswer_parse } from '../src/chris/users.js';

/** A plan as stratus keeps it after `vm build` plans: a create, a change with its leaves, a tag drift. */
const PLAN = {
  ref: 'ocid1.ormjob.oc1..plan-store',
  stackRef: 'ocid1.ormstack.oc1..store',
  rows: [
    { action: 'create', kind: 'instances', name: 'oci_core_instance.vm', type: 'oci_core_instance' },
    { action: 'change', kind: 'volumes', name: 'oci_core_volume.data', changes: [{ path: 'size_in_gbs', before: '50', after: '100' }, { path: 'freeform_tags.note', before: null, after: 'x' }] },
    { action: 'change', kind: 'vcns', name: 'oci_core_vcn.net', drift: true },
  ],
  createdBy: 'stratus',
};

/** The refusal a call throws. */
function refusal_get(call: () => unknown): ReadRefusal {
  try {
    call();
  } catch (error: unknown) {
    if (error instanceof ReadRefusal) return error;
    throw error;
  }
  throw new Error('nothing was refused');
}

describe('a kept plan', () => {
  it('reads whole, its rows and anything else it carries kept', () => {
    const plan = infraPlan_read(JSON.stringify(PLAN), 'store: data-plan.json');
    expect(plan.rows.map((row) => row.action)).toEqual(['create', 'change', 'change']);
    expect(plan.rows[1]?.changes?.[1]).toEqual({ path: 'freeform_tags.note', before: null, after: 'x' });
    expect(plan.stackRef).toBe('ocid1.ormstack.oc1..store');
  });

  it('is refused by name, the field said, when a row does not read, and when it is no JSON', () => {
    const bad = refusal_get(() => infraPlan_read(JSON.stringify({ ...PLAN, rows: [{ ...PLAN.rows[0], action: 'explode' }] }), 'store: data-plan.json'));
    expect(bad.message).toMatch(/^store: data-plan\.json: not readable as expected \(rows\.0\.action: /);
    expect(refusal_get(() => infraPlan_read('{"ref": "secret-sauce"', 'store: plan.json')).message).toBe('store: plan.json: not readable as expected (not JSON)');
    expect(refusal_get(() => infraPlan_read(JSON.stringify({ rows: [] }), 'x: plan.json')).message).toContain('ref:');
  });
});

describe('a list read row by row', () => {
  it('keeps the rows that read and names the one that does not', () => {
    const read = jsonRows_read(JSON.stringify([{ id: 'h-1' }, { id: 7 }, { id: 'h-3' }]), ASSISTED_ROW, 'hosts');
    expect(read.kept).toEqual([{ id: 'h-1' }, { id: 'h-3' }]);
    expect(read.skipped.map((why: string): string => why.split(':')[0] ?? '')).toEqual(['#2']);
    expect(refusal_get(() => jsonRows_read('{"id":"h-1"}', ASSISTED_ROW, 'hosts')).message).toBe('hosts: not readable as expected (not a list)');
  });
});

/** One row the list test reads. */
const ASSISTED_ROW = z.object({ id: z.string() });

describe('records kept here', () => {
  it('a verify reads with its checks, and one of the wrong shape is refused by name', () => {
    const verify = verifyKept_read(JSON.stringify({ at: '2026-12-01T10:00:00Z', checks: [{ name: 'nodes', ok: true, detail: '6 ready', how: 'reads' }] }), 'quay: verify.json');
    expect(verify.at).toBe('2026-12-01T10:00:00Z');
    expect(() => verifyKept_read(JSON.stringify({ at: 3, checks: [] }), 'quay: verify.json')).toThrow('quay: verify.json: not readable as expected (at: ');
  });

  it('the platform manifests read whole, or not at all', () => {
    expect(platformManifests_read(JSON.stringify([{ name: 'oci-ccm.yml', content: 'kind: x' }]), 'quay: manifests.json')).toEqual([{ name: 'oci-ccm.yml', content: 'kind: x' }]);
    expect(() => platformManifests_read(JSON.stringify([{ name: 'a.yml', content: 'x' }, { name: 'b.yml' }]), 'quay: manifests.json')).toThrow('1.content');
  });

  it('ChRIS\'s secrets read, and a refusal never quotes them', () => {
    const secrets = { djangoKey: 'd-SECRET', postgresPassword: 'p-SECRET', pfconSecretKey: 's', pfconPassword: 'f', adminPassword: 'a', porterSecret: 'ps' };
    expect(json_read(JSON.stringify(secrets), chrisSecretsSchema, 'store: chris.json')).toEqual(secrets);
    const refused = refusal_get(() => json_read(JSON.stringify({ ...secrets, adminPassword: 42 }), chrisSecretsSchema, 'store: chris.json'));
    expect(refused.message).toContain('adminPassword');
    expect(refused.message).not.toContain('SECRET');
  });
});

describe('a state kept on this host', () => {
  it('reads whole, and one that is no object naming what it keeps is refused by its file, never quoted', () => {
    const root: string = mkdtempSync(join(tmpdir(), 'stratus-state-'));
    try {
      const store: NetStore = new NetStore(root);
      const state = (name: string, text: string): string => {
        mkdirSync(join(root, name), { recursive: true });
        writeFileSync(join(root, name, 'state.json'), text);
        return join(root, name, 'state.json');
      };
      state('good', JSON.stringify({ name: 'good', created: 'then', region: 'us-ashburn-1', placeId: 'p-1' }));
      expect(store.record_read('good')).toMatchObject({ name: 'good', placeId: 'p-1' });
      const nameless: string = state('nameless', JSON.stringify({ created: 'then', region: 'r', key: 'SECRET' }));
      expect(refusal_get(() => store.record_read('nameless')).message).toBe(`${nameless}: not readable as expected (name: Invalid input: expected string, received undefined)`);
      const torn: string = state('torn', '{"name": "torn", "key": "SECRET"');
      const refused: Error = refusal_get(() => store.record_read('torn'));
      expect(refused.message).toBe(`${torn}: not readable as expected (not JSON)`);
      expect(refused.message).not.toContain('SECRET');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('keeps in the tenancy', () => {
  /** A builder whose vault holds the one text given. */
  const vault = (content: string): CloudBuilder => ({ keep_read: async (): Promise<string> => content }) as unknown as CloudBuilder;

  it('a cluster\'s keep reads with its lock, and one of the wrong shape is refused by the secret\'s name', async () => {
    expect(await clusterKept_read(vault(JSON.stringify({ cluster: 'quay', lock: { protected: true, at: '2026-12-01T00:00:00Z' } })), 'quay', 'r')).toEqual({ cluster: 'quay', lock: { protected: true, at: '2026-12-01T00:00:00Z' } });
    await expect(clusterKept_read(vault(JSON.stringify({ cluster: 'quay', lock: { protected: 'yes', at: 'x' } })), 'quay', 'r')).rejects.toThrow('mise-cluster-quay: not readable as expected (lock.protected:');
  });

  it('a VM\'s keep reads with its key and ChRIS, and a malformed one is refused without its secrets', async () => {
    const keep = { vm: 'store', ssh: { privateKey: 'PRIVATE-KEY', publicKey: 'ssh-ed25519 AAAA' }, chris: { record: { profile: 'minimal', compute: 'host', host: null, url: 'u', deployed: 'd' }, secrets: { djangoKey: 'd', postgresPassword: 'p', pfconSecretKey: 's', pfconPassword: 'f', adminPassword: 'a' } }, lock: { protected: false, at: '2026-12-01T00:00:00Z' } };
    expect((await vmKept_read(vault(JSON.stringify(keep)), 'store', 'r'))?.ssh?.publicKey).toBe('ssh-ed25519 AAAA');
    const bad = vmKept_read(vault(JSON.stringify({ ...keep, chris: { ...keep.chris, secrets: { djangoKey: 'd' } } })), 'store', 'r');
    await expect(bad).rejects.toThrow("mise-vm-store: the tenancy's secret is not a VM record");
    await expect(vmKept_read(vault(JSON.stringify({ ...keep, ssh: { privateKey: 3, publicKey: 'p' } })), 'store', 'r')).rejects.not.toThrow('PRIVATE-KEY');
  });
});

describe('Red Hat\'s answers', () => {
  /** A Red Hat that answers each address with the body given. */
  const redHat = (answers: Record<string, unknown>): AssistedInstaller => {
    const fetchFn: InstallerFetch = async (url: string) => {
      if (url === RED_HAT_SSO_URL) return { status: 200, text: async (): Promise<string> => JSON.stringify({ access_token: 't', expires_in: 900 }) };
      return { status: 200, text: async (): Promise<string> => JSON.stringify(answers[url] ?? null) };
    };
    return new AssistedInstaller({ account: () => ({ clientId: 'i', clientSecret: 's' }), sshPublicKey: () => 'k', fetch: fetchFn });
  };
  const IDS = { clusterId: 'c-1', infraEnvId: 'ie-1' };

  it('takes the nulls a new cluster answers today: no status words, no progress yet', async () => {
    const installer = redHat({ [`${ASSISTED_API}/clusters/c-1`]: { id: 'c-1', status: 'insufficient', status_info: null, progress: null } });
    expect(await installer.install_status(IDS)).toEqual({ state: 'pending', percent: 0, note: 'insufficient: insufficient', phase: 'insufficient' });
    const later = redHat({ [`${ASSISTED_API}/clusters/c-1`]: { id: 'c-1', status: 'installing', status_info: 'Installing', progress: { total_percentage: null } } });
    expect(await later.install_status(IDS)).toEqual({ state: 'installing', percent: 0, note: 'Installing', phase: 'installing' });
  });

  it('a cluster answer of the wrong shape is refused by name', async () => {
    await expect(redHat({ [`${ASSISTED_API}/clusters/c-1`]: { status: 7 } }).install_status(IDS)).rejects.toThrow('GET /clusters/…: not readable as expected (status:');
  });

  it('the hosts read row by row: one that does not read is left out, the rest drawn', async () => {
    const installer = redHat({ [`${ASSISTED_API}/infra-envs/ie-1/hosts`]: [
      { id: 'h-1', requested_hostname: 'quay-cp-1.quay.example.org', status: 'known', role: 'master', created_at: '2026-12-01T00:00:00Z' },
      { id: 'h-2', status: 42 },
      { id: 'h-3', requested_hostname: null, status: 'discovering', role: null, created_at: null },
    ] });
    expect((await installer.hosts_list(IDS)).map((host) => `${host.name}:${host.role}:${String(host.ready)}`)).toEqual(['h-3:auto:false', 'quay-cp-1:master:true']);
  });
});

describe('what a remote program printed', () => {
  it('a smoke verdict reads by its shape; any other line is kept as it is', () => {
    expect(smokeVerdict_words(JSON.stringify({ verdict: 'pass', failed_step: null, duration_s: 17.2, steps: [{ name: 'a', ok: true }] }))).toBe('pass · 1 step · 17 s');
    expect(smokeVerdict_words(JSON.stringify({ verdict: 3 }))).toBe('{"verdict":3}');
    expect(smokeVerdict_words('not json')).toBe('not json');
  });

  it('a user program\'s answer reads its value by shape, and refuses one of the wrong type', () => {
    expect(userAnswer_parse('… \nstratus-user exists "a@b.org"\n')).toEqual({ kind: 'exists', email: 'a@b.org' });
    expect(userAnswer_parse('stratus-user no-group ["lab","pacs"]\n')).toEqual({ kind: 'noGroup', groups: ['lab', 'pacs'] });
    expect(() => userAnswer_parse('stratus-user no-group [1]\n')).toThrow('chris user: the groups missing: not readable as expected (0:');
  });
});
