/**
 * @file ChRIS on a cluster: deploy (project, pin, helm,
 * rollouts), seed (secret, job, summary) and smoke (uv, then the journey)
 * over a scripted cluster and host, and the 429 a settling API answers.
 */
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KubeError, type KubeApi } from '../src/kube/kube.js';
import { busyWait_parse } from '../src/kube/kubeHttp.js';
import { CHRIS_RELEASE, CHRIS_VALUES, chrisomaticConfig_render, smokeVerdict_words, chrisWork_cluster, helmInstall_args, placement_args, rollout_done, TEST_PASSWORD_FILE, type ChrisCall, type HostResult, type HostRunOptions } from '../src/kube/chris.js';
import { SPEC_DEFAULT } from '../src/cluster/spec.js';
import { load } from 'js-yaml';

/** A cluster that answers from a table of paths, keeping what is made and deleted. */
class ScriptedKube implements KubeApi {
  readonly made: Array<{ path: string; body: unknown }> = [];
  readonly deleted: string[] = [];
  constructor(private readonly answers: Record<string, () => unknown>) {}
  async json_get(path: string): Promise<unknown> {
    const answer = this.answers[path];
    if (answer === undefined) throw new KubeError(404, `GET ${path}: HTTP 404`);
    return answer();
  }
  async text_get(path: string): Promise<string> {
    return String(await this.json_get(path));
  }
  async json_post(path: string, body: unknown): Promise<unknown> {
    this.made.push({ path, body });
    // A deployment made here rolls out at once.
    if (path.endsWith('/deployments')) this.answers[`${path}/${(body as { metadata: { name: string } }).metadata.name}`] = ROLLED;
    return body;
  }
  async delete(path: string): Promise<void> {
    this.deleted.push(path);
    throw new KubeError(404, `DELETE ${path}: HTTP 404`);
  }
}

const b64 = (text: string): string => Buffer.from(text).toString('base64');
const NODES = {
  items: ['a', 'b', 'c'].map((name: string) => ({
    metadata: { name: `quay-cp-${name}`, labels: { 'kubernetes.io/hostname': `quay-cp-${name}` } },
    status: { allocatable: { cpu: '8' } },
  })),
};
const PODS = { items: [{ spec: { nodeName: 'quay-cp-a', containers: [{ resources: { requests: { cpu: '6' } } }] }, status: { phase: 'Running' } }, { spec: { nodeName: 'quay-cp-c', containers: [{ resources: { requests: { cpu: '3' } } }] }, status: { phase: 'Running' } }] };
const ROLLED = (): unknown => ({ metadata: { generation: 1 }, spec: { replicas: 1 }, status: { observedGeneration: 1, updatedReplicas: 1, readyReplicas: 1 } });

describe('ChRIS on a cluster', () => {
  let root: string;
  let secrets: Map<string, string>;
  let ran: Array<{ command: string; args: ReadonlyArray<string>; env?: Record<string, string>; stdin?: string }>;
  let answers: Map<string, HostResult>;
  let log: string[];

  const call_make = (kube: KubeApi): ChrisCall => ({
    kube,
    host: async (command: string, args: ReadonlyArray<string>, options?: HostRunOptions): Promise<HostResult> => {
      ran.push({ command, args, ...(options?.env !== undefined ? { env: options.env } : {}), ...(options?.stdin !== undefined ? { stdin: options.stdin } : {}) });
      // uv makes the virtualenv's python.
      if (command === 'uv' && args[0] === 'venv') { mkdirSync(join(String(args[3]), 'bin'), { recursive: true }); writeFileSync(join(String(args[3]), 'bin', 'python'), ''); }
      const answer: HostResult = answers.get(command) ?? { code: 0, stdout: '', stderr: '' };
      for (const line of answer.stdout.split('\n')) if (line !== '') options?.line?.(line);
      return answer;
    },
    kubeconfigPath: '/host/quay/auth/kubeconfig',
    folder: root,
    cubeHost: 'cube.apps.quay.oci.example.org',
    porterHost: 'porter.apps.quay.oci.example.org',
    address: {
      appsDomain: 'apps.quay.oci.example.org', zone: 'oci.example.org', appsIp: '10.0.0.12', acme: null,
      addresses_resolve: async (): Promise<string[]> => ['10.0.0.12'], issuer_read: async (): Promise<string | null> => 'CN=ingress-operator@1700000000',
    },
    spec: SPEC_DEFAULT,
    profile: 'minimal',
    studies: 'shared',
    porterLatest_read: async (): Promise<string> => '0.15.2',
    release: CHRIS_RELEASE,
    waits: { pollMs: 0, rolloutWaitMs: 1000, seedWaitMs: 1000, dnsWaitMs: 0, operatorWaitMs: 0, certificateWaitMs: 0 },
    secret_read: (file: string): string | null => secrets.get(file) ?? null,
    secret_write: (file: string, text: string): void => { secrets.set(file, text); },
    secret_path: (file: string): string => `/host/quay/auth/${file}`,
    log: (line: string): void => { log.push(line); },
    signal: new AbortController().signal,
  });

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stratus-chris-'));
    secrets = new Map();
    ran = [];
    answers = new Map();
    // CUBE's server pod makes the test user (kubectl exec); its answer line, as users.ts's program prints it.
    answers.set('kubectl', { code: 0, stdout: 'stratus-user added\nstratus-home group all_users\n', stderr: '' });
    log = [];
  });
  afterEach(() => { rmSync(root, { recursive: true, force: true }); });

  it('deploys: the project made and no image mirror, pinned to the freest node, the chart installed, every workload waited on', async () => {
    const apps: string = '/apis/apps/v1/namespaces/chris';
    const kube: ScriptedKube = new ScriptedKube({
      '/api/v1/nodes': () => NODES,
      '/api/v1/pods': () => PODS,
      ...Object.fromEntries(['heart', 'server', 'cache', 'worker-mains', 'worker-register', 'worker-heavy', 'worker-background', 'worker-periodic'].map((name: string) => [`${apps}/deployments/chris-${name}`, ROLLED])),
      ...Object.fromEntries(['postgresql', 'rabbitmq', 'nats'].map((name: string) => [`${apps}/statefulsets/chris-${name}`, ROLLED])),
    });
    // pfcon is read twice: for a pin (none yet), then for its rollout.
    let pfconReads: number = 0;
    const pfcon = (): unknown => { if (pfconReads++ === 0) throw new KubeError(404, 'none'); return ROLLED(); };
    (kube as unknown as { answers: Record<string, () => unknown> }).answers[`${apps}/deployments/chris-pfcon`] = pfcon;
    const note: string = await chrisWork_cluster.deploy(call_make(kube));
    expect(note).toBe('fnndsc/chris 1.3.0 at https://cube.apps.quay.oci.example.org/api/v1/, pinned to quay-cp-b, with the web interface');
    expect(kube.made.map((entry) => entry.path.split('/').at(-1))).toEqual(['projectrequests', 'persistentvolumeclaims', 'secrets', 'networkpolicies', 'services', 'routes', 'deployments']);
    expect(log).toContain('chris-porter rolled out');
    expect(ran.map((entry) => entry.args[0])).toEqual(['repo', '--kubeconfig=/host/quay/auth/kubeconfig']);
    expect(log).toContain('chris-pfcon rolled out');
    expect(log.some((line: string): boolean => line.startsWith('pinned ChRIS to the node with the most free CPU: quay-cp-a 2.0, quay-cp-b 8.0, quay-cp-c 5.0'))).toBe(true);
  });

  /**
   * A cluster with a file store, ready for a deploy: pfcon and the rest
   * rolled out, the storebase claim as given.
   *
   * @param claimClass - The class of a storebase claim already made, or null for none.
   * @returns The cluster.
   */
  const filesCluster_make = (claimClass: string | null): ScriptedKube => {
    const apps: string = '/apis/apps/v1/namespaces/chris';
    return new ScriptedKube({
      '/api/v1/namespaces/chris': () => ({ metadata: { annotations: { 'openshift.io/sa.scc.uid-range': '1000650000/10000' } } }),
      '/apis/batch/v1/namespaces/stratus-storebase/jobs/stratus-storebase': () => ({ status: { conditions: [{ type: 'Complete', status: 'True' }] } }),
      ...(claimClass !== null ? { '/api/v1/namespaces/chris/persistentvolumeclaims/chris-storebase': () => ({ spec: { storageClassName: claimClass } }) } : {}),
      [`${apps}/deployments/chris-pfcon`]: () => ({ ...(ROLLED() as object), spec: { replicas: 1, template: { spec: { nodeSelector: { 'kubernetes.io/hostname': 'quay-cp-a' } } } } }),
      ...Object.fromEntries(['heart', 'server', 'cache', 'worker-mains', 'worker-register', 'worker-heavy', 'worker-background', 'worker-periodic'].map((name: string) => [`${apps}/deployments/chris-${name}`, ROLLED])),
      ...Object.fromEntries(['postgresql', 'rabbitmq', 'nats'].map((name: string) => [`${apps}/statefulsets/chris-${name}`, ROLLED])),
    });
  };
  const FILES = { volumeHandle: 'ocid1.filesystem.oc1..f:10.0.16.20:/quay-files' };

  it('frees every pod and plugin job on a ReadWriteMany storebase: no pod affinity, no node pin', async () => {
    const kube: ScriptedKube = filesCluster_make(null);
    const note: string = await chrisWork_cluster.deploy({ ...call_make(kube), files: FILES });
    expect(note).toBe('fnndsc/chris 1.3.0 at https://cube.apps.quay.oci.example.org/api/v1/, on any node, with the web interface');
    const helm: ReadonlyArray<string> = ran.find((entry) => entry.args[0] === '--kubeconfig=/host/quay/auth/kubeconfig')?.args ?? [];
    expect(helm).toEqual(expect.arrayContaining(['cube.enablePodAffinityWorkaround=false', 'pfcon.storage.storageClass=oci-fss', 'pfcon.storage.accessModes={ReadWriteMany}']));
    expect(helm.some((arg: string): boolean => arg.includes('nodeSelector') || arg.includes('NODE_SELECTOR'))).toBe(false);
    expect(log.some((line: string): boolean => line.startsWith('pin'))).toBe(false);
    // The store is ChRIS's to write before the chart mounts it.
    expect(kube.made.some((entry): boolean => entry.path === '/apis/batch/v1/namespaces/stratus-storebase/jobs')).toBe(true);
    expect(log).toContain('giving the file store to ChRIS\'s user (1000650000): a new one belongs to root');
  });

  it('keeps the pin and the pod affinity for a storebase claim kept on a ReadWriteOnce block volume', async () => {
    const kube: ScriptedKube = filesCluster_make('oci-bv');
    const note: string = await chrisWork_cluster.deploy({ ...call_make(kube), files: FILES });
    expect(note).toBe('fnndsc/chris 1.3.0 at https://cube.apps.quay.oci.example.org/api/v1/, pinned to quay-cp-a, with the web interface');
    const helm: ReadonlyArray<string> = ran.find((entry) => entry.args[0] === '--kubeconfig=/host/quay/auth/kubeconfig')?.args ?? [];
    expect(helm).toEqual(expect.arrayContaining([
      'cube.enablePodAffinityWorkaround=true', 'pfcon.nodeSelector.kubernetes\\.io/hostname=quay-cp-a', 'pfcon.jobs.nodeSelector.kubernetes\\.io/hostname=quay-cp-a',
    ]));
    expect(helm.some((arg: string): boolean => arg.includes('oci-fss'))).toBe(false);
    expect(log).toContain('kept ChRIS on quay-cp-a (its volume cannot move)');
    expect(kube.made.some((entry): boolean => entry.path.includes('stratus-storebase'))).toBe(false);
  });

  it('keeps a pin a deploy already made, and builds helm\'s arguments from the spec', async () => {
    const args: string[] = helmInstall_args({ kubeconfigPath: '/k', release: CHRIS_RELEASE, cubeHost: 'cube.apps.quay.x', spec: SPEC_DEFAULT, profile: 'minimal' }, 'quay-cp-c');
    expect(args).toEqual([
      '--kubeconfig=/k', 'upgrade', '--install', 'chris', 'fnndsc/chris', '--version', '1.3.0', '--namespace', 'chris', '--values', CHRIS_VALUES,
      '--set-string', 'route.host=cube.apps.quay.x',
      '--set', 'cube.enablePodAffinityWorkaround=true',
      '--set-string', 'pfcon.nodeSelector.kubernetes\\.io/hostname=quay-cp-c',
      '--set-string', 'pfcon.jobs.nodeSelector.kubernetes\\.io/hostname=quay-cp-c',
      '--set-string', 'pfcon.storage.size=20Gi', '--set-string', 'postgresql.primary.persistence.size=5Gi', '--set-string', 'rabbitmq.persistence.size=1Gi',
    ]);
    // fnndsc/chris 1.3.0 fails its render on any pfcon.pman key: pfcon makes the plugin Jobs itself.
    expect(args.some((arg: string): boolean => arg.includes('pman'))).toBe(false);
    expect(placement_args(null).some((arg: string): boolean => arg.includes('pman') || arg.includes('nodeSelector'))).toBe(false);
    expect(CHRIS_VALUES.endsWith('chris/values-openshift.yaml')).toBe(true);
    expect(readFileSync(CHRIS_VALUES, 'utf-8')).not.toMatch(/^\s*pman:/m);
    expect(readFileSync(CHRIS_VALUES, 'utf-8')).not.toMatch(/^\s*enablePodAffinityWorkaround:/m);
    // Sign-up is off on a cluster as on a VM: CUBE's public registration endpoint makes no account.
    expect((load(readFileSync(CHRIS_VALUES, 'utf-8')) as { cube: { config: Record<string, string> } }).cube.config['DISABLE_USER_ACCOUNT_CREATION']).toBe('true');
    expect(rollout_done(null)).toBe(false);
    expect(rollout_done({ metadata: { generation: 2 }, spec: { replicas: 1 }, status: { observedGeneration: 1, updatedReplicas: 1, readyReplicas: 1 } })).toBe(false);
    expect(rollout_done(ROLLED() as never)).toBe(true);
    // An upgrade whose new pod keeps failing: the one ready is the old one.
    expect(rollout_done({ metadata: { generation: 2 }, spec: { replicas: 1 }, status: { observedGeneration: 2, replicas: 2, updatedReplicas: 1, readyReplicas: 1 } })).toBe(false);
  });

  it('seeds through chrisomatic in a job, its config in a secret, and says the summary', async () => {
    const kube: ScriptedKube = new ScriptedKube({
      '/api/v1/namespaces/chris/secrets/chris-chris-backend': () => ({ data: { CHRIS_SUPERUSER_PASSWORD: b64('su"pw') } }),
      '/api/v1/namespaces/chris/secrets/chris-pfcon': () => ({ data: { PFCON_USER: b64('pfcon'), PFCON_PASSWORD: b64('pfpw') } }),
      '/apis/batch/v1/namespaces/chris/jobs/chris-seed': () => ({ status: { succeeded: 1 } }),
      [`/api/v1/namespaces/chris/pods?labelSelector=${encodeURIComponent('job-name=chris-seed')}`]: () => ({ items: [{ metadata: { name: 'chris-seed-x' } }] }),
      '/api/v1/namespaces/chris/pods/chris-seed-x/log?tailLines=60': () => 'working\n──── Summary: ────\n 3 created, 1 unchanged ──\n',
    });
    // The job is gone at once after its delete: the first read after it is the new one's.
    let jobReads: number = 0;
    (kube as unknown as { answers: Record<string, () => unknown> }).answers['/apis/batch/v1/namespaces/chris/jobs/chris-seed'] = () => { if (jobReads++ === 0) throw new KubeError(404, 'gone'); return { status: { succeeded: 1 } }; };
    const note: string = await chrisWork_cluster.seed(call_make(kube));
    expect(note).toBe('test user smoke, compute resource innetwork, pl-dircopy and pl-simpledsapp · 3 created, 1 unchanged');
    expect(secrets.get(TEST_PASSWORD_FILE)?.trim().length).toBeGreaterThan(20);
    const secret = kube.made.find((entry) => entry.path === '/api/v1/namespaces/chris/secrets')?.body as { stringData: Record<string, string> };
    expect(secret.stringData['chrisomatic.yml']).toContain('password: "su\\"pw"');
    expect(kube.made.map((entry) => entry.path)).toEqual(['/api/v1/namespaces/chris/secrets', '/apis/batch/v1/namespaces/chris/jobs']);
    expect(kube.deleted).toEqual(['/api/v1/namespaces/chris/secrets/chris-seed-config', '/apis/batch/v1/namespaces/chris/jobs/chris-seed?propagationPolicy=Background']);
    // Sign-up is off: the test user is made in CUBE's server pod, its program (and password) on stdin, never on the line; chrisomatic makes no user.
    const made = ran.find((entry) => entry.command === 'kubectl');
    expect(made?.args).toEqual(['--kubeconfig', '/host/quay/auth/kubeconfig', '--namespace', 'chris', 'exec', '-i', 'deployment/chris-server', '-c', 'server', '--', 'python', '-c', 'import django, sys; django.setup(); exec(sys.stdin.read())']);
    const password: string = secrets.get(TEST_PASSWORD_FILE)?.trim() ?? '';
    expect(made?.args.join(' ')).not.toContain(password);
    expect(made?.stdin).toContain('UserProxy.objects.create_user');
    const carried: string = /b64decode\('([^']+)'\)/.exec(made?.stdin ?? '')?.[1] ?? '';
    expect(JSON.parse(Buffer.from(carried, 'base64').toString('utf-8'))).toMatchObject({ username: 'smoke', password });
    expect(secret.stringData['chrisomatic.yml']).not.toContain('users:');
    expect(log).toContain('created the test user smoke in CUBE\'s server pod');
    // CUBE makes its admin with no groups and no home.
    expect(log).toContain('set up chris\'s account: group all_users');
    // CUBE refusing the account stops the seed before chrisomatic runs.
    answers.set('kubectl', { code: 0, stdout: 'stratus-user email-taken "other"\n', stderr: '' });
    await expect(chrisWork_cluster.seed(call_make(kube))).rejects.toThrow('CUBE did not create the test user smoke: emailTaken');
    answers.set('kubectl', { code: 0, stdout: 'stratus-user exists "smoke@chris.chris.svc"\nstratus-home group all_users\n', stderr: '' });
    // A second seed keeps the password it made.
    const kept: string | undefined = secrets.get(TEST_PASSWORD_FILE);
    jobReads = 0;
    await chrisWork_cluster.seed(call_make(kube));
    expect(secrets.get(TEST_PASSWORD_FILE)).toBe(kept);
    // Old job lingers once before disappearing, status is empty once, and log has no Summary:
    let lingerReads: number = 0;
    const lingeringKube: ScriptedKube = new ScriptedKube({
      '/api/v1/namespaces/chris/secrets/chris-chris-backend': () => ({ data: { CHRIS_SUPERUSER_PASSWORD: b64('pw') } }),
      '/api/v1/namespaces/chris/secrets/chris-pfcon': () => ({ data: { PFCON_USER: b64('pfcon'), PFCON_PASSWORD: b64('pfpw') } }),
      '/apis/batch/v1/namespaces/chris/jobs/chris-seed': () => {
        lingerReads += 1;
        if (lingerReads === 1) return {};
        if (lingerReads === 2) throw new KubeError(404, 'gone');
        if (lingerReads === 3) return {};
        return { status: { succeeded: 1 } };
      },
      [`/api/v1/namespaces/chris/pods?labelSelector=${encodeURIComponent('job-name=chris-seed')}`]: () => ({ items: [] }),
    });
    expect(await chrisWork_cluster.seed(call_make(lingeringKube))).toBe('test user smoke, compute resource innetwork, pl-dircopy and pl-simpledsapp');
    // Seed job fails and logs last lines:
    let failReads: number = 0;
    const failingKube: ScriptedKube = new ScriptedKube({
      '/api/v1/namespaces/chris/secrets/chris-chris-backend': () => ({ data: { CHRIS_SUPERUSER_PASSWORD: b64('pw') } }),
      '/api/v1/namespaces/chris/secrets/chris-pfcon': () => ({ data: { PFCON_USER: b64('pfcon'), PFCON_PASSWORD: b64('pfpw') } }),
      '/apis/batch/v1/namespaces/chris/jobs/chris-seed': () => { if (failReads++ === 0) throw new KubeError(404, 'gone'); return { status: { failed: 1 } }; },
      [`/api/v1/namespaces/chris/pods?labelSelector=${encodeURIComponent('job-name=chris-seed')}`]: () => ({ items: [{ metadata: { name: 'chris-seed-f' } }] }),
      '/api/v1/namespaces/chris/pods/chris-seed-f/log?tailLines=60': () => 'line 1\n\nline 2\n',
    });
    await expect(chrisWork_cluster.seed(call_make(failingKube))).rejects.toThrow('the seed job failed');
    expect(log).toContain('chrisomatic: line 2');
    // Seed job fails with a malformed string-valued succeeded counter ("0") or out-of-range int32 / Failed condition:
    let malformedReads: number = 0;
    const malformedKube: ScriptedKube = new ScriptedKube({
      '/api/v1/namespaces/chris/secrets/chris-chris-backend': () => ({ data: { CHRIS_SUPERUSER_PASSWORD: b64('pw') } }),
      '/api/v1/namespaces/chris/secrets/chris-pfcon': () => ({ data: { PFCON_USER: b64('pfcon'), PFCON_PASSWORD: b64('pfpw') } }),
      '/apis/batch/v1/namespaces/chris/jobs/chris-seed': () => { if (malformedReads++ === 0) throw new KubeError(404, 'gone'); return { status: { succeeded: '0', failed: 1 } }; },
      [`/api/v1/namespaces/chris/pods?labelSelector=${encodeURIComponent('job-name=chris-seed')}`]: () => ({ items: [] }),
    });
    await expect(chrisWork_cluster.seed(call_make(malformedKube))).rejects.toThrow('the seed job failed');
    let overflowReads: number = 0;
    const overflowKube: ScriptedKube = new ScriptedKube({
      '/api/v1/namespaces/chris/secrets/chris-chris-backend': () => ({ data: { CHRIS_SUPERUSER_PASSWORD: b64('pw') } }),
      '/api/v1/namespaces/chris/secrets/chris-pfcon': () => ({ data: { PFCON_USER: b64('pfcon'), PFCON_PASSWORD: b64('pfpw') } }),
      '/apis/batch/v1/namespaces/chris/jobs/chris-seed': () => {
        if (overflowReads++ === 0) throw new KubeError(404, 'gone');
        return { status: { succeeded: 2_147_483_648, failed: 1, conditions: [{ type: 'Failed', status: 'True' }] } };
      },
      [`/api/v1/namespaces/chris/pods?labelSelector=${encodeURIComponent('job-name=chris-seed')}`]: () => ({ items: [] }),
    });
    await expect(chrisWork_cluster.seed(call_make(overflowKube))).rejects.toThrow('the seed job failed');
    // Seed job times out:
    let timeoutReads: number = 0;
    const timeoutKube: ScriptedKube = new ScriptedKube({
      '/api/v1/namespaces/chris/secrets/chris-chris-backend': () => ({ data: { CHRIS_SUPERUSER_PASSWORD: b64('pw') } }),
      '/api/v1/namespaces/chris/secrets/chris-pfcon': () => ({ data: { PFCON_USER: b64('pfcon'), PFCON_PASSWORD: b64('pfpw') } }),
      '/apis/batch/v1/namespaces/chris/jobs/chris-seed': () => { if (timeoutReads++ === 0) throw new KubeError(404, 'gone'); return {}; },
      [`/api/v1/namespaces/chris/pods?labelSelector=${encodeURIComponent('job-name=chris-seed')}`]: () => ({}),
    });
    await expect(chrisWork_cluster.seed({ ...call_make(timeoutKube), waits: { ...call_make(timeoutKube).waits, seedWaitMs: -1 } })).rejects.toThrow('the seed job did not finish in 0 minutes');
    // Old seed job never disappears within two minutes:
    let clock: number = 1000;
    const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => { clock += 200_000; return clock; });
    const stuckOldKube: ScriptedKube = new ScriptedKube({
      '/api/v1/namespaces/chris/secrets/chris-chris-backend': () => ({ data: { CHRIS_SUPERUSER_PASSWORD: b64('pw') } }),
      '/api/v1/namespaces/chris/secrets/chris-pfcon': () => ({ data: { PFCON_USER: b64('pfcon'), PFCON_PASSWORD: b64('pfpw') } }),
      '/apis/batch/v1/namespaces/chris/jobs/chris-seed': () => ({}),
    });
    await expect(chrisWork_cluster.seed(call_make(stuckOldKube))).rejects.toThrow('the last seed job chris-seed is still there after two minutes');
    nowSpy.mockRestore();
  });

  it('writes the chrisomatic config as YAML that quotes every value', () => {
    const text: string = chrisomaticConfig_render({ cubeUrl: 'http://s/api/v1/', superuserPassword: 'a: b', pfconUrl: 'http://p/', pfconUser: 'u', pfconPassword: 'p#x' });
    expect(text).toContain('    password: "a: b"');
    expect(text).toContain('      password: "p#x"');
    expect(text).toContain('    - name: "pl-simpledsapp"');
  });

  it('smokes: chris_smoke installed with uv once, then run with the CUBE, the user and the router\'s CA', async () => {
    const kube: ScriptedKube = new ScriptedKube({ '/api/v1/namespaces/openshift-ingress-operator/secrets/router-ca': () => ({ data: { 'tls.crt': b64('CA') } }) });
    await expect(chrisWork_cluster.smoke(call_make(kube))).rejects.toThrow('no test user yet');
    secrets.set(TEST_PASSWORD_FILE, 'pw\n');
    answers.set(join(root, 'smoke-venv', 'bin', 'python'), { code: 0, stdout: 'login ok\nfeed made\nstratus-porter {"failed": null, "why": null, "seconds": 9}\nPASS\n', stderr: '' });
    expect(await chrisWork_cluster.smoke(call_make(kube))).toBe('the smoke journey passes as smoke · PASS · the test user signed in at porter.apps.quay.oci.example.org in 9 s');
    expect(ran.map((entry) => `${entry.command.split('/').pop() ?? ''} ${entry.args[0] ?? ''}`)).toEqual(['uv venv', 'uv pip', 'python -m', 'python -']);
    expect(ran[3]?.env).toEqual({ PORTER_URL: 'https://porter.apps.quay.oci.example.org/', CHRIS_SMOKE_USER: 'smoke', CHRIS_SMOKE_PASSWORD_FILE: '/host/quay/auth/chris-test-password', SMOKE_CA_BUNDLE: '/host/quay/auth/router-ca.crt' });
    expect(ran[2]?.env).toEqual({ CUBE_URL: 'https://cube.apps.quay.oci.example.org/api/v1/', CHRIS_SMOKE_USER: 'smoke', CHRIS_SMOKE_PASSWORD_FILE: '/host/quay/auth/chris-test-password', SMOKE_CA_BUNDLE: '/host/quay/auth/router-ca.crt' });
    expect(secrets.get('router-ca.crt')).toBe('CA');
    expect(log).toContain('smoke: feed made');
    answers.set(join(root, 'smoke-venv', 'bin', 'python'), { code: 1, stdout: 'FAIL: plugin did not finish\n', stderr: '' });
    await expect(chrisWork_cluster.smoke(call_make(kube))).rejects.toThrow('the smoke journey found ChRIS broken: FAIL: plugin did not finish');
    // The second and third runs found the virtualenv made.
    expect(ran.filter((entry) => entry.command === 'uv')).toHaveLength(2);
  });

  it('says the journey\'s verdict in a few words', () => {
    expect(smokeVerdict_words('{"verdict": "pass", "exit_code": 0, "failed_step": null, "duration_s": 17.4, "steps": [{"name": "a", "ok": true}, {"name": "b", "ok": true}]}')).toBe('pass · 2 steps · 17 s');
    expect(smokeVerdict_words('{"verdict": "fail", "failed_step": "authenticate", "duration_s": 2, "steps": [{"name": "authenticate", "ok": false}]}')).toBe('fail · 1 step · failed at authenticate · 2 s');
    expect(smokeVerdict_words('PASS')).toBe('PASS');
  });

  it('waits as long as a 429 asks, within a second and ten', () => {
    expect(busyWait_parse('{"kind":"Status","code":429,"details":{"retryAfterSeconds":1}}')).toBe(1000);
    expect(busyWait_parse('{"details":{"retryAfterSeconds":60}}')).toBe(10_000);
    expect(busyWait_parse('not json')).toBe(2000);
  });
});
