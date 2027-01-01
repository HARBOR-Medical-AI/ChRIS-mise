/**
 * @file ChRIS on a cluster: the deploy, seed and smoke phases of `chris
 * deploy <name> --on <cluster>` (docs/stratus.adoc, D14 and d18-split), as
 * `harbor-oci` proved them on harbor, over the Kubernetes API where it used `oc`.
 *
 * Key components:
 * - ChrisCall: what a phase is handed.
 * - ChrisWork, chrisWork_cluster: the three phases and the admin's password, on a real cluster.
 *
 * Typical usage:
 * ```ts
 * const note: string = await chrisWork_cluster.deploy(call);
 * ```
 *
 * Dependencies: the cluster's Kubernetes API, and `helm` and `uv` on the host.
 *
 * Before the chart, the deploy makes CUBE's address ready
 * (`chris/address.ts`): its DNS record, and, when asked, a Let's Encrypt
 * certificate the chart's Route serves (`kube/certManager.ts`).
 *
 * Two things run on the host, as they did for `harbor-oci`: `helm`, which
 * renders and installs the fnndsc/chris chart, and `uv`, which installs
 * miniChRIS-OKD's `chris_smoke` journey into a virtualenv beside the cluster
 * and runs it unchanged. Both read the cluster's kubeconfig or passwords from
 * the host; nothing secret leaves it.
 *
 * On a cluster with a file store the shared storebase claim is ReadWriteMany
 * on `oci-fss`, bound to a volume over the cluster's kept file system
 * (`cluster/files.ts`), and every pod that mounts it, and every plugin job,
 * runs on any node. Elsewhere, and where a claim made before the file store
 * keeps its block volume, the claim is ReadWriteOnce: OCI block volumes are
 * bound to one availability domain, and each node sits in its own, so every
 * such pod is pinned to one node. The pin goes to the node with the most
 * unrequested CPU on the first deploy and never moves. Which of the two
 * follows the claim alone (`StorebaseStorage.shared`).
 *
 * @module
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ChrisPart, StudiesPlace } from '@fnndsc/menu';
import { z } from 'zod';

import { CUBE_TLS_SECRET } from './certManager.js';
import { KubeError, type KubeApi } from './kube.js';
import { object_find, pause_wait, project_ensure } from './objects.js';
import { PACS_DEPLOYMENTS, pacs_prepare, pacsHelm_args, pacsJourney_run } from './pacs.js';
import { oxidicom_restart, parts_derive } from './parts.js';
import { porter_ensure, porterJourney_run, PORTER_DEPLOYMENT } from './porter.js';
import { storebase_prepare } from './storebase.js';
import { cubeAddress_check, cubeAddress_ensure, type CubeAddress, type CubeAddressCheck } from '../chris/address.js';
import { DEPLOY_TASKS, deployTasks_derive, type DeployTasks } from '../chris/tasks.js';
import { profilePacs_is } from '../chris/profiles.js';
import { adminHome_say, adminHomeProgram_render, CUBE_PYTHON_PROGRAM, userAddProgram_render, userAnswer_parse, type UserAnswer } from '../chris/users.js';
import { storebaseStorage_ensure, type FilesHandle, type StorebaseStorage } from '../cluster/files.js';
import type { ClusterSpec } from '../cluster/spec.js';
import { cpuFree_read } from '../cluster/verify.js';

/** What is installed, and as whom the smoke journey logs in; `harbor-oci`'s pins. */
export interface ChrisRelease {
  readonly namespace: string;
  readonly release: string;
  readonly chartVersion: string;
  readonly chrisomaticImage: string;
  readonly testUser: string;
  /** A pip requirement for `chris_smoke`. */
  readonly smokeSource: string;
}

/** The release every cluster gets. */
export const CHRIS_RELEASE: ChrisRelease = {
  namespace: 'chris',
  release: 'chris',
  chartVersion: '1.3.0',
  chrisomaticImage: 'ghcr.io/fnndsc/chrisomatic:1.0.0',
  testUser: 'smoke',
  smokeSource: 'git+https://github.com/FNNDSC/miniChRIS-OKD@bc27e67faf76c859f0eb3365a52d58aa02834376#subdirectory=smoke',
};

/** The chart's repository: HARBOR-Medical-AI/charts publishes it on GitHub Pages (the repository moved there from FNNDSC/charts, whose Pages address now answers 404). */
const CHART_REPO: { name: string; url: string } = { name: 'fnndsc', url: 'https://harbor-medical-ai.github.io/charts' };

/** The chart's OpenShift values, shipped beside `dist/`. */
export const CHRIS_VALUES: string = fileURLToPath(new URL('../../chris/values-openshift.yaml', import.meta.url));

/** The label a node's name is selected by. */
const HOSTNAME_LABEL: string = 'kubernetes.io/hostname';

/** The superuser the chart makes, and the compute resource it registers. */
const CHRIS_SUPERUSER: string = 'chris';
const PFCON_NAME: string = 'innetwork';

/** The workloads a deploy waits on, heart (the migrations) first. */
const DEPLOYMENTS: ReadonlyArray<string> = ['heart', 'server', 'cache', 'worker-mains', 'worker-register', 'worker-heavy', 'worker-background', 'worker-periodic', 'pfcon', PORTER_DEPLOYMENT];
const STATEFULSETS: ReadonlyArray<string> = ['postgresql', 'rabbitmq', 'nats'];

/** The test user's password, under the cluster's `auth/`. */
export const TEST_PASSWORD_FILE: string = 'chris-test-password';

/** The router's CA, under the cluster's `auth/`, for the smoke journey's HTTPS. */
export const ROUTER_CA_FILE: string = 'router-ca.crt';

/** What a host command answered. */
export interface HostResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** How a host command is run. */
export interface HostRunOptions {
  readonly env?: Record<string, string>;
  readonly cwd?: string;
  /** Each line of its output, as it comes. */
  readonly line?: (text: string) => void;
  readonly signal?: AbortSignal;
  /** What it reads on stdin (a program, a password): never on its command line. */
  readonly stdin?: string;
}

/** Runs a command on the host, with no shell between. */
export type HostRun = (command: string, args: ReadonlyArray<string>, options?: HostRunOptions) => Promise<HostResult>;

/** How long the waits are, in milliseconds. */
export interface ChrisWaits {
  readonly pollMs: number;
  /** For every workload to roll out; the first pulls images and migrates the database. */
  readonly rolloutWaitMs: number;
  /** For the seed job. */
  readonly seedWaitMs: number;
  /** For public DNS to give CUBE's host the cluster's address, before a certificate is asked for: a person may be adding the record. */
  readonly dnsWaitMs: number;
  /** For the cert-manager operator to install cert-manager. */
  readonly operatorWaitMs: number;
  /** For Let's Encrypt to issue CUBE's certificate. */
  readonly certificateWaitMs: number;
}

/** `harbor-oci`'s waits, and the certificate's. */
export const CHRIS_WAITS: ChrisWaits = {
  pollMs: 5_000, rolloutWaitMs: 45 * 60_000, seedWaitMs: 15 * 60_000,
  dnsWaitMs: 30 * 60_000, operatorWaitMs: 15 * 60_000, certificateWaitMs: 15 * 60_000,
};

/**
 * porter as a deploy put it up.
 *
 * @example
 * ```ts
 * const kept: PorterKept = { url: 'https://porter.apps.harbor.example.org/', version: '0.15.2' };
 * ```
 */
export interface PorterKept {
  /** Where people sign in. */
  readonly url: string;
  /** The version of `@fnndsc/porter` it runs. */
  readonly version: string;
}

/** What a ChRIS step is handed. */
export interface ChrisCall {
  readonly kube: KubeApi;
  readonly host: HostRun;
  /** The kubeconfig's path on the host, for `helm`. */
  readonly kubeconfigPath: string;
  /** The cluster's folder, where the smoke virtualenv lives. */
  readonly folder: string;
  /** The CUBE's public host: the one `--cube-host` chose, else `cube.apps.<cluster>.<zone>` (`chris/address.ts`). */
  readonly cubeHost: string;
  /** The host people sign in at: the one `--porter-host` chose, else `porter.apps.<cluster>.<zone>`. */
  readonly porterHost: string;
  /** The cluster's addresses, how its records are written, and the certificate asked for. */
  readonly address: CubeAddress;
  readonly spec: ClusterSpec;
  /** What goes up: a profile of `CLUSTER_PROFILES`. */
  readonly profile: string;
  /** Where Orthanc keeps its studies, when the profile has one. */
  readonly studies: StudiesPlace;
  /** Whether each person who signs in gets a pod of their own; it needs the shared file store (`files`). */
  readonly berths: boolean;
  /** The berth image's newest build, by digest. */
  readonly berthImage_read: () => Promise<string>;
  /** The deploy's jobs, as they stand; absent, nothing is kept. */
  readonly tasks?: DeployTasks;
  /** Keeps which parts run, as the deploy sees them come up; absent, nothing is kept. */
  readonly parts_keep?: (parts: ChrisPart[]) => void;
  /** The version of porter npm names as its latest. */
  readonly porterLatest_read: () => Promise<string>;
  /** Keeps where porter answers and the version it runs, once the cluster took it; absent, nothing is kept. */
  readonly porter_keep?: (porter: PorterKept) => void;
  readonly release: ChrisRelease;
  /** The cluster's kept file system, when its build mounted one: the storebase claim goes on it. */
  readonly files?: FilesHandle;
  readonly waits: ChrisWaits;
  readonly secret_read: (file: string) => string | null;
  readonly secret_write: (file: string, text: string) => void;
  /** A secret's path on the host. */
  readonly secret_path: (file: string) => string;
  readonly log: (line: string) => void;
  readonly signal: AbortSignal;
}

/**
 * The three ChRIS phases, and the admin's password the chart made; the fake world answers them too.
 *
 * @example
 * ```ts
 * const work: ChrisWork = deps.chris ?? chrisWork_cluster;
 * ```
 */
export interface ChrisWork {
  deploy(call: ChrisCall): Promise<string>;
  seed(call: ChrisCall): Promise<string>;
  smoke(call: ChrisCall): Promise<string>;
  /** The chart's superuser password, read from its secret after a deploy; never logged. */
  adminPassword_read(call: ChrisCall): Promise<string>;
  /** Runs a program in CUBE's server pod with Django set up, the program on stdin (`cubePython_args`). */
  cubePython_run(call: ChrisCall, program: string): Promise<HostResult>;
  /** Runs a shell script, given on stdin, in porter's pod; `watch` sees its output as it comes. */
  porterShell_run(call: ChrisCall, script: string, watch?: (chunk: string) => void): Promise<HostResult>;
}

/**
 * Runs a command on the host: no shell, its output streamed by line.
 *
 * @param command - The program.
 * @param args - Its arguments.
 * @param options - Environment, folder, a line reader and a stop.
 * @returns Its exit code and output.
 */
export const hostRun_spawn: HostRun = (command, args, options = {}) => new Promise((resolve, reject): void => {
  const child = spawn(command, [...args], { cwd: options.cwd, env: { ...process.env, ...options.env }, stdio: [options.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], ...(options.signal !== undefined ? { signal: options.signal } : {}) });
  if (options.stdin !== undefined) child.stdin?.end(options.stdin);
  const out: string[] = [];
  const err: string[] = [];
  const lines = (into: string[]) => {
    let rest: string = '';
    return (chunk: Buffer): void => {
      const text: string = rest + chunk.toString('utf-8');
      into.push(chunk.toString('utf-8'));
      const parts: string[] = text.split('\n');
      rest = parts.pop() ?? '';
      for (const part of parts) if (part.trim() !== '') options.line?.(part);
    };
  };
  child.stdout?.on('data', lines(out));
  child.stderr?.on('data', lines(err));
  child.on('error', reject);
  child.on('close', (code: number | null): void => resolve({ code: code ?? 1, stdout: out.join(''), stderr: err.join('') }));
});

/**
 * Deletes a path's object; one already gone is no error.
 *
 * @param kube - The cluster.
 * @param path - The path.
 */
async function object_remove(kube: KubeApi, path: string): Promise<void> {
  try {
    await kube.delete(path);
  } catch (error: unknown) {
    if (!(error instanceof KubeError && error.status === 404)) throw error;
  }
}

/**
 * Runs a host command that must succeed.
 *
 * @param call - The step.
 * @param command - The program.
 * @param args - Its arguments.
 * @param options - As for `HostRun`.
 * @returns Its standard output.
 * @throws Error - When it exits other than 0, with its last words.
 */
async function host_need(call: ChrisCall, command: string, args: ReadonlyArray<string>, options: HostRunOptions = {}): Promise<string> {
  const result: HostResult = await call.host(command, args, { signal: call.signal, ...options });
  if (result.code !== 0) throw new Error(`${command} ${args[0] ?? ''} exited ${result.code}: ${(result.stderr || result.stdout).trim().split('\n').slice(-3).join(' · ')}`);
  return result.stdout;
}

/**
 * The node ChRIS is pinned to: the pin a deploy already made, else the node
 * with the most unrequested CPU.
 *
 * @param call - The step.
 * @returns The node's hostname label.
 */
async function pinNode_choose(call: ChrisCall): Promise<string> {
  const pfcon = await object_find(call.kube, `/apis/apps/v1/namespaces/${call.release.namespace}/deployments/${call.release.release}-pfcon`) as { spec?: { template?: { spec?: { nodeSelector?: Record<string, string> } } } } | null;
  const kept: string | undefined = pfcon?.spec?.template?.spec?.nodeSelector?.[HOSTNAME_LABEL];
  if (kept !== undefined) {
    call.log(`kept ChRIS on ${kept} (its volume cannot move)`);
    return kept;
  }
  const free = await cpuFree_read(call.kube);
  const best = [...free].sort((a, b): number => b.cores - a.cores)[0];
  if (best === undefined) throw new Error('the cluster has no nodes to pin ChRIS to');
  call.log(`pinned ChRIS to the node with the most free CPU: ${free.map((node): string => `${node.hostname} ${node.cores.toFixed(1)}`).join(', ')}`);
  return best.hostname;
}

/**
 * The chart's values that place ChRIS's pods. Pinned to a node: the chart's
 * RWO workaround (fnndsc/chris `values.yaml`, "Use inter-pod affinity
 * as a workaround for using a ReadWriteOnce PersistentVolumeClaim";
 * `_cube_snippets.tpl` `cube.podAffinityWorkaround` gives CUBE's pods a
 * required pod affinity to pfcon on `kubernetes.io/hostname`; chrisproject.org
 * `run/helm.md`, "RWO Volume Workarounds"), pfcon's node selector, and the
 * plugin jobs' through `pfcon.jobs.nodeSelector`: pfcon is one
 * container that makes the plugin Jobs (and each job's copy, upload and
 * delete Jobs) itself, and the pfcon chart hands that selector to it
 * as `NODE_SELECTOR`. Free: the workaround off and
 * no selector, so every pod and plugin job lands on any worker.
 *
 * @param node - The pinned node, or null when the storebase claim is shared.
 * @returns The `helm` arguments.
 *
 * @example
 * placement_args(null); // ['--set', 'cube.enablePodAffinityWorkaround=false']
 */
export function placement_args(node: string | null): string[] {
  if (node === null) return ['--set', 'cube.enablePodAffinityWorkaround=false'];
  return [
    '--set', 'cube.enablePodAffinityWorkaround=true',
    '--set-string', `pfcon.nodeSelector.kubernetes\\.io/hostname=${node}`,
    '--set-string', `pfcon.jobs.nodeSelector.kubernetes\\.io/hostname=${node}`,
  ];
}

/**
 * The `helm upgrade --install` arguments: the pinned chart, the OpenShift
 * values, CUBE's host and, when it carries a trusted certificate, the
 * secret its Route serves it from (the chart hands `route.tls` to the Route
 * whole; `kube/certManager.ts`), the placement and the spec's sizes. The
 * host is the one place CUBE's public address enters the chart: CUBE
 * allows any host and any origin, and makes its URLs from the forwarded
 * host (`chris/values-openshift.yaml`).
 *
 * @param call - The step; without `address`, CUBE keeps the router's certificate.
 * @param node - The pinned node, or null when the storebase claim is shared.
 * @param storage - The storebase claim's class and access, when it goes on the file store.
 * @returns The arguments after `helm`.
 */
export function helmInstall_args(call: Pick<ChrisCall, 'kubeconfigPath' | 'release' | 'cubeHost' | 'spec' | 'profile' | 'studies'> & { /** The certificate asked for, when there is an address. */ readonly address?: Pick<CubeAddress, 'acme'> }, node: string | null, storage: ReadonlyArray<string> = []): string[] {
  const sizes: Array<[string, number]> = [
    ['pfcon.storage.size', call.spec.chris.dataGib],
    ['postgresql.primary.persistence.size', call.spec.chris.databaseGib],
    ['rabbitmq.persistence.size', call.spec.chris.queueGib],
  ];
  return [
    `--kubeconfig=${call.kubeconfigPath}`, 'upgrade', '--install', call.release.release, `${CHART_REPO.name}/chris`,
    '--version', call.release.chartVersion, '--namespace', call.release.namespace, '--values', CHRIS_VALUES,
    '--set-string', `route.host=${call.cubeHost}`,
    ...(call.address?.acme != null ? ['--set-string', `route.tls.externalCertificate.name=${CUBE_TLS_SECRET}`] : []),
    ...placement_args(node),
    ...sizes.flatMap(([key, gib]): string[] => ['--set-string', `${key}=${gib}Gi`]),
    ...(profilePacs_is(call.profile) ? pacsHelm_args(call.studies, call.release.release, node) : []),
    ...storage,
  ];
}

/** A workload's rollout, as far as the wait reads it. */
interface Workload {
  metadata?: { generation?: number };
  spec?: { replicas?: number };
  status?: { observedGeneration?: number; replicas?: number; updatedReplicas?: number; readyReplicas?: number; availableReplicas?: number };
}

/**
 * Whether a workload has rolled out: its generation seen, every replica
 * updated and ready, and none of the older ones left. While an older one is
 * left the ready count may be its, and the new one failing.
 *
 * @param workload - The deployment or stateful set.
 * @returns True when done.
 */
export function rollout_done(workload: Workload | null): boolean {
  if (workload === null) return false;
  const want: number = workload.spec?.replicas ?? 1;
  const status = workload.status ?? {};
  return (status.observedGeneration ?? 0) >= (workload.metadata?.generation ?? 1)
    && (status.updatedReplicas ?? 0) >= want && (status.readyReplicas ?? 0) >= want
    && (status.replicas ?? 0) <= (status.updatedReplicas ?? 0);
}

/**
 * Every workload of a release, by name, with the collection it is in.
 *
 * @param call - The step.
 * @returns Them.
 */
function workloads_list(call: ChrisCall): Map<string, string> {
  return new Map([
    ...[...DEPLOYMENTS, ...(profilePacs_is(call.profile) ? PACS_DEPLOYMENTS : [])].map((name: string): [string, string] => [name, 'deployments']),
    ...STATEFULSETS.map((name: string): [string, string] => [name, 'statefulsets']),
  ]);
}

/**
 * Whether one of a release's workloads has rolled out.
 *
 * @param call - The step.
 * @param name - The workload, after `<release>-`.
 * @param kind - The collection it is in.
 * @returns True when it has.
 */
async function workload_check(call: ChrisCall, name: string, kind: string): Promise<boolean> {
  return rollout_done(await object_find(call.kube, `/apis/apps/v1/namespaces/${call.release.namespace}/${kind}/${call.release.release}-${name}`) as Workload | null);
}

/**
 * Keeps which parts run as the deploy begins, berths still to come: until
 * then what is shown is the last deploy's list, which names nothing new.
 *
 * @param call - The step.
 */
async function partsBefore_keep(call: ChrisCall): Promise<void> {
  const up: Set<string> = new Set();
  for (const [name, kind] of workloads_list(call)) if (await workload_check(call, name, kind)) up.add(name);
  call.parts_keep?.(parts_derive(call.profile, (name: string): boolean => up.has(name), berthsPart_derive(call, false)));
}

/**
 * Berths as a part: whether they run, or null for a ChRIS without them.
 *
 * @param call - The step.
 * @param up - Whether they run, when it has them.
 * @returns It.
 */
function berthsPart_derive(call: ChrisCall, up: boolean): boolean | null {
  return call.berths && call.files !== undefined ? up : null;
}

/**
 * Waits for every workload to roll out, saying each as it does and keeping which parts run.
 *
 * @param call - The step, once berths are up when it has them.
 */
async function rollouts_wait(call: ChrisCall): Promise<void> {
  const pending: Map<string, string> = workloads_list(call);
  const parts_say = (): void => {
    const parts: ChrisPart[] = parts_derive(call.profile, (name: string): boolean => !pending.has(name), berthsPart_derive(call, true));
    call.parts_keep?.(parts);
    const missing: string[] = parts.filter((part: ChrisPart): boolean => !part.up).map((part: ChrisPart): string => part.name);
    if (missing.length > 0) call.tasks?.wait_say(`Waiting for ${missing.join(', ')}`);
  };
  parts_say();
  const deadline: number = Date.now() + call.waits.rolloutWaitMs;
  while (!call.signal.aborted) {
    for (const [name, kind] of [...pending]) {
      if (!await workload_check(call, name, kind)) continue;
      pending.delete(name);
      parts_say();
      call.log(`${call.release.release}-${name} rolled out`);
    }
    if (pending.size === 0) return;
    if (Date.now() >= deadline) throw new Error(`${[...pending.keys()].map((name: string): string => `${call.release.release}-${name}`).join(', ')} not rolled out after ${String(Math.round(call.waits.rolloutWaitMs / 60_000))} minutes`);
    await pause_wait(call.waits.pollMs * 2, call.signal);
  }
}

/**
 * A secret's key, decoded.
 *
 * @param kube - The cluster.
 * @param namespace - Its namespace.
 * @param name - The secret.
 * @param key - The key.
 * @returns The value.
 * @throws Error - When it has none.
 */
async function secretValue_read(kube: KubeApi, namespace: string, name: string, key: string): Promise<string> {
  const secret = await kube.json_get(`/api/v1/namespaces/${namespace}/secrets/${name}`) as { data?: Record<string, string> };
  const value: string | undefined = secret.data?.[key];
  if (value === undefined) throw new Error(`secret ${namespace}/${name} has no ${key}`);
  return Buffer.from(value, 'base64').toString('utf-8');
}

/**
 * The chrisomatic config the seed job runs: the compute resource the chart
 * registers (re-declared with its own credentials, so a
 * re-run converges), and the smoke journey's plugins. YAML strings are
 * written as JSON strings, which YAML reads the same.
 *
 * @param values - The addresses and credentials.
 * @returns The config's text.
 *
 * @example
 * ```ts
 * chrisomaticConfig_render({ cubeUrl, superuserPassword, pfconUrl, pfconUser, pfconPassword }); // 'version: 1.2\n…'
 * ```
 */
export function chrisomaticConfig_render(values: { cubeUrl: string; superuserPassword: string; pfconUrl: string; pfconUser: string; pfconPassword: string }): string {
  const q = (text: string): string => JSON.stringify(text);
  return [
    'version: 1.2',
    'on:',
    `  cube_url: ${q(values.cubeUrl)}`,
    '  chris_superuser:',
    `    username: ${q(CHRIS_SUPERUSER)}`,
    `    password: ${q(values.superuserPassword)}`,
    'cube:',
    '  compute_resource:',
    `    - name: ${q(PFCON_NAME)}`,
    `      url: ${q(values.pfconUrl)}`,
    `      username: ${q(values.pfconUser)}`,
    `      password: ${q(values.pfconPassword)}`,
    `      description: ${q('Kubernetes cluster compute resource')}`,
    '      innetwork: true',
    '  plugins:',
    `    - name: ${q('pl-dircopy')}`,
    `      version: ${q('3.0.0')}`,
    `    - name: ${q('pl-simpledsapp')}`,
    `      version: ${q('2.1.5')}`,
    '',
  ].join('\n');
}

/**
 * The seed job: chrisomatic once over the config in its secret.
 *
 * @param release - The release.
 * @param timeoutSeconds - Its deadline.
 * @returns The Job.
 */
export function seedJob_build(release: ChrisRelease, timeoutSeconds: number): unknown {
  const labels: Record<string, string> = { 'app.kubernetes.io/name': 'chrisomatic', 'app.kubernetes.io/instance': release.release };
  return {
    apiVersion: 'batch/v1', kind: 'Job',
    metadata: { name: `${release.release}-seed`, namespace: release.namespace, labels: { ...labels, 'app.kubernetes.io/part-of': 'chris' } },
    spec: {
      // chrisomatic is idempotent and cheap: fail once, read why, run the step again.
      backoffLimit: 0,
      activeDeadlineSeconds: timeoutSeconds,
      template: {
        metadata: { labels },
        spec: {
          restartPolicy: 'Never',
          containers: [{
            name: 'chrisomatic', image: release.chrisomaticImage, command: ['chrisomatic', '/etc/chrisomatic/chrisomatic.yml'],
            resources: { requests: { cpu: '100m', memory: '256Mi' }, limits: { cpu: '1', memory: '512Mi' } },
            volumeMounts: [{ name: 'config', mountPath: '/etc/chrisomatic', readOnly: true }],
          }],
          volumes: [{ name: 'config', secret: { secretName: `${release.release}-seed-config` } }],
        },
      },
    },
  };
}

/** The verdict `chris_smoke` prints last: its verdict read by type, the rest only when it is of the type the words use (a null timing is no timing). */
const smokeVerdictSchema = z.looseObject({
  verdict: z.string(),
  failed_step: z.unknown().optional(),
  duration_s: z.unknown().optional(),
  steps: z.unknown().optional(),
});

/**
 * The journey's last line in a few words: `chris_smoke` ends with its verdict
 * as JSON (`pass · 7 steps · 17 s`, or the step that failed); any other line
 * is kept as it is.
 *
 * @param line - The last line it printed.
 * @returns The words.
 */
export function smokeVerdict_words(line: string): string {
  let data: unknown;
  try {
    data = JSON.parse(line) as unknown;
  } catch {
    return line;
  }
  // Read by its shape: a line that is no verdict is kept as it is.
  const read = smokeVerdictSchema.safeParse(data);
  if (!read.success) return line;
  const verdict = read.data;
  const steps: number = Array.isArray(verdict.steps) ? verdict.steps.length : 0;
  const failed: string = typeof verdict.failed_step === 'string' ? ` · failed at ${verdict.failed_step}` : '';
  const seconds: string = typeof verdict.duration_s === 'number' ? ` · ${Math.round(verdict.duration_s)} s` : '';
  return `${verdict.verdict} · ${steps} step${steps === 1 ? '' : 's'}${failed}${seconds}`;
}

/**
 * Reads the test user's password from the host store, or generates and saves one.
 *
 * @param call - The step call.
 * @returns The test user's password.
 */
function testPassword_ensure(call: ChrisCall): string {
  const held: string | null = call.secret_read(TEST_PASSWORD_FILE)?.trim() ?? null;
  if (held !== null && held !== '') return held;
  const made: string = randomBytes(18).toString('base64url');
  call.secret_write(TEST_PASSWORD_FILE, `${made}\n`);
  call.log(`made the test user's password, saved on this host (auth/${TEST_PASSWORD_FILE})`);
  return made;
}

/**
 * The `kubectl` arguments that run a program, given on stdin, in CUBE's
 * server pod with Django set up: CUBE's own user model, as a VM's deploy
 * reaches it through `docker compose exec` (`chris/users.ts`). Nothing
 * secret is on the line; the program, with its password, is on stdin.
 *
 * @param call - The step: the kubeconfig's path and the release.
 * @returns The arguments.
 *
 * @example
 * cubePython_args(call); // ['--kubeconfig', '…/auth/kubeconfig', '--namespace', 'chris', 'exec', '-i', 'deployment/chris-server', '-c', 'server', '--', 'python', '-c', '…']
 */
export function cubePython_args(call: Pick<ChrisCall, 'kubeconfigPath' | 'release'>): string[] {
  return ['--kubeconfig', call.kubeconfigPath, '--namespace', call.release.namespace, 'exec', '-i', `deployment/${call.release.release}-server`, '-c', 'server', '--', 'python', '-c', CUBE_PYTHON_PROGRAM];
}

/**
 * Makes the test user the smoke journey signs in as, inside CUBE's server
 * pod: sign-up is off on every deploy, so no account is made through CUBE's
 * public registration endpoint. One there already is left as it is.
 *
 * @param call - The step.
 * @param password - The test user's password, kept on the host.
 * @throws {Error} When CUBE does not make it, with what it said.
 */
async function testUser_ensure(call: ChrisCall, password: string): Promise<void> {
  const username: string = call.release.testUser;
  const program: string = userAddProgram_render({ username, email: `${username}@${call.release.release}.${call.release.namespace}.svc`, password });
  const answer: UserAnswer | null = userAnswer_parse(await host_need(call, 'kubectl', cubePython_args(call), { stdin: program }));
  if (answer?.kind !== 'added' && answer?.kind !== 'exists') throw new Error(`CUBE did not create the test user ${username}: ${answer === null ? 'no answer' : answer.kind}`);
  call.log(answer.kind === 'added' ? `created the test user ${username} in CUBE's server pod` : `the test user ${username} already exists`);
}

/**
 * Replaces the seed config secret and seed job, waiting for any prior seed job to clear first.
 *
 * @param call - The step call.
 * @param namespace - The release's namespace.
 * @param release - The release's name.
 * @param config - The rendered chrisomatic YAML.
 * @returns The seed job's API path.
 */
async function seedJob_replace(call: ChrisCall, namespace: string, release: string, config: string): Promise<string> {
  // The config carries credentials: it goes into a secret, never to disk.
  const secrets: string = `/api/v1/namespaces/${namespace}/secrets`;
  await object_remove(call.kube, `${secrets}/${release}-seed-config`);
  await call.kube.json_post(secrets, { apiVersion: 'v1', kind: 'Secret', metadata: { name: `${release}-seed-config` }, stringData: { 'chrisomatic.yml': config } });
  const jobs: string = `/apis/batch/v1/namespaces/${namespace}/jobs`;
  const job: string = `${jobs}/${release}-seed`;
  await object_remove(call.kube, `${job}?propagationPolicy=Background`);
  const goneBy: number = Date.now() + 120_000;
  while (await object_find(call.kube, job) !== null) {
    if (Date.now() >= goneBy) throw new Error(`the last seed job ${release}-seed is still there after two minutes`);
    await pause_wait(call.waits.pollMs, call.signal);
  }
  await call.kube.json_post(jobs, seedJob_build(call.release, Math.round(call.waits.seedWaitMs / 1000)));
  call.log('seed job started: chrisomatic registers the compute resource and the smoke plugins');
  return job;
}

const KUBE_INT32_MAX: number = 2_147_483_647;

/**
 * Reads a Kubernetes int32 job counter as a nonnegative integer, or `null` when supplied and malformed.
 *
 * @param count - Raw counter from the job status payload.
 * @returns The nonnegative int32 count (0 when omitted), or `null` when malformed.
 */
function jobCount_read(count: unknown): number | null {
  if (count === undefined) return 0;
  return typeof count === 'number' && Number.isInteger(count) && count >= 0 && count <= KUBE_INT32_MAX ? count : null;
}

/**
 * Reports whether the job status carries a terminal `Failed=True` condition.
 *
 * @param conditions - Raw conditions array from the job status payload.
 * @returns True when any condition has `type === 'Failed'` and `status === 'True'`.
 */
function jobCondition_isFailed(conditions: unknown): boolean {
  if (!Array.isArray(conditions)) return false;
  return conditions.some((c: unknown): boolean => typeof c === 'object' && c !== null && (c as { /** Condition type. */ type?: unknown }).type === 'Failed' && (c as { /** Condition status. */ status?: unknown }).status === 'True');
}

/**
 * Classifies a seed job's status counts as `'succeeded'`, `'failed'`, or `'pending'`.
 *
 * @param rawSucceeded - Raw succeeded counter from the job status payload.
 * @param rawFailed - Raw failed counter from the job status payload.
 * @param conditions - Optional raw conditions array from the job status payload.
 * @returns The classification of the seed job status.
 */
function jobOutcome_classify(rawSucceeded: unknown, rawFailed: unknown, conditions?: unknown): 'succeeded' | 'failed' | 'pending' {
  const succeeded: number | null = jobCount_read(rawSucceeded);
  const failed: number | null = jobCount_read(rawFailed);
  if (succeeded === null || failed === null || jobCondition_isFailed(conditions) || failed > 0) return 'failed';
  return succeeded > 0 ? 'succeeded' : 'pending';
}

/**
 * Polls the seed job until it succeeds, fails, or reaches its deadline.
 *
 * @param call - The step call.
 * @param job - The seed job's API path.
 * @returns The job's final status counts.
 */
async function seedJob_wait(call: ChrisCall, job: string): Promise<{ /** Succeeded pods. */ succeeded?: number; /** Failed pods. */ failed?: number }> {
  const deadline: number = Date.now() + call.waits.seedWaitMs;
  let status: { /** Succeeded pods. */ succeeded?: number; /** Failed pods. */ failed?: number } = {};
  while (!call.signal.aborted && Date.now() < deadline) {
    const raw = (await call.kube.json_get(job) as { /** Job status. */ status?: { /** Succeeded pods. */ succeeded?: unknown; /** Failed pods. */ failed?: unknown; /** Job conditions. */ conditions?: unknown } }).status ?? {};
    const outcome: 'succeeded' | 'failed' | 'pending' = jobOutcome_classify(raw.succeeded, raw.failed, raw.conditions);
    if (outcome === 'failed') return { succeeded: 0, failed: 1 };
    status = { succeeded: jobCount_read(raw.succeeded) ?? 0, failed: 0 };
    if (outcome === 'succeeded') break;
    await pause_wait(call.waits.pollMs, call.signal);
  }
  return status;
}

/**
 * Reads the seed pod's log and returns the step's summary, or throws with the last log lines when the job did not succeed.
 *
 * @param call - The step call.
 * @param namespace - The release's namespace.
 * @param release - The release's name.
 * @param status - The seed job's status counts.
 * @param status.succeeded - Pods that succeeded.
 * @param status.failed - Pods that failed.
 * @returns The step's completion note.
 */
async function seedResult_summarize(
  call: ChrisCall,
  namespace: string,
  release: string,
  status: { /** Succeeded pods. */ succeeded?: number; /** Failed pods. */ failed?: number },
): Promise<string> {
  const pods = await call.kube.json_get(`/api/v1/namespaces/${namespace}/pods?labelSelector=${encodeURIComponent(`job-name=${release}-seed`)}`) as { /** Pod items. */ items?: Array<{ /** Pod metadata. */ metadata: { /** Pod name. */ name: string } }> };
  const pod: string | undefined = pods.items?.[0]?.metadata.name;
  const logText: string = pod === undefined ? '' : await call.kube.text_get(`/api/v1/namespaces/${namespace}/pods/${pod}/log?tailLines=60`).catch((): string => '');
  const outcome: 'succeeded' | 'failed' | 'pending' = jobOutcome_classify(status.succeeded, status.failed);
  if (outcome !== 'succeeded') {
    for (const line of logText.trim().split('\n').slice(-10)) if (line.trim() !== '') call.log(`chrisomatic: ${line}`);
    throw new Error(`the seed job ${outcome === 'failed' ? 'failed' : `did not finish in ${Math.round(call.waits.seedWaitMs / 60_000)} minutes`}`);
  }
  const summary: string = logText.includes('Summary:') ? (logText.split('Summary:').pop() ?? '').replace(/[─\s]+/g, ' ').trim() : '';
  return `test user ${call.release.testUser}, compute resource ${PFCON_NAME}, pl-dircopy and pl-simpledsapp${summary !== '' ? ` · ${summary}` : ''}`;
}

/**
 * After the chart, when CUBE carries a trusted certificate: its host
 * resolves to the cluster and serves a certificate the router's CA did not sign.
 *
 * @param call - The step call.
 * @returns A note to add to the deploy's; empty without a trusted certificate.
 * @throws {Error} When the host does not resolve to the cluster or serves the router's certificate.
 */
async function trustedAddress_confirm(call: ChrisCall): Promise<string> {
  if (call.address.acme === null) return '';
  call.tasks?.task_start(DEPLOY_TASKS.check);
  const found: CubeAddressCheck = await cubeAddress_check(call.cubeHost, call.address);
  if (!found.ok) throw new Error(`CUBE's address: ${found.detail}`);
  call.log(`address: ${found.detail}`);
  const signIn: CubeAddressCheck = await cubeAddress_check(call.porterHost, call.address);
  if (!signIn.ok) throw new Error(`the sign-in address: ${signIn.detail}`);
  call.log(`address: ${signIn.detail}`);
  return `, with a Let's Encrypt ${call.address.acme.issuer} certificate`;
}

/**
 * What the smoke journey trusts CUBE's certificate by: the router's CA, read
 * from the cluster and kept with the ChRIS, while CUBE carries the router's
 * certificate; the system's CAs once it carries Let's Encrypt's; nothing
 * under Let's Encrypt's staging directory, whose roots no system trusts, said so in the log.
 *
 * @param call - The step call.
 * @returns The journey's environment for it.
 * @throws {Error} When the router keeps no CA.
 */
async function smokeTrust_env(call: ChrisCall): Promise<Record<string, string>> {
  const issuer = call.address.acme?.issuer ?? null;
  if (issuer === 'production') return {};
  if (issuer === 'staging') {
    call.log('the certificate is from Let\'s Encrypt staging, which no system trusts: the smoke journey skips certificate checks');
    return { SMOKE_INSECURE: 'true' };
  }
  const routerCa = await call.kube.json_get('/api/v1/namespaces/openshift-ingress-operator/secrets/router-ca') as { /** The secret's keys, base64. */ data?: Record<string, string> };
  const ca: string | undefined = routerCa.data?.['tls.crt'];
  if (ca === undefined) throw new Error('the router has no CA to trust');
  call.secret_write(ROUTER_CA_FILE, Buffer.from(ca, 'base64').toString('utf-8'));
  return { SMOKE_CA_BUNDLE: call.secret_path(ROUTER_CA_FILE) };
}

/** ChRIS on a real cluster. */
export const chrisWork_cluster: ChrisWork = {
  async deploy(call: ChrisCall): Promise<string> {
    call.tasks?.plan_take(deployTasks_derive(call));
    call.tasks?.task_start(DEPLOY_TASKS.addresses);
    await project_ensure(call.kube, call.release.namespace, call.log);
    await partsBefore_keep(call);
    call.log(`address: ${await cubeAddress_ensure(call)}`);
    call.tasks?.task_start(DEPLOY_TASKS.storage);
    const storage: StorebaseStorage = await storebaseStorage_ensure({
      kube: call.kube, namespace: call.release.namespace, claim: `${call.release.release}-storebase`, gib: call.spec.chris.dataGib, log: call.log,
      ...(call.files !== undefined ? { files: call.files } : {}),
    });
    if (storage.shared && call.files !== undefined) {
      await storebase_prepare({
        kube: call.kube, namespace: call.release.namespace, claim: `${call.release.release}-storebase`, files: call.files,
        waits: { pollMs: call.waits.pollMs, prepareWaitMs: call.waits.rolloutWaitMs }, signal: call.signal, log: call.log,
      });
    }
    const node: string | null = storage.shared ? null : await pinNode_choose(call);
    if (node === null) call.log('no pin: the storebase claim is ReadWriteMany, so its pods and plugin jobs run on any node');
    call.tasks?.task_start(DEPLOY_TASKS.chris);
    if (profilePacs_is(call.profile)) await pacs_prepare(call);
    await host_need(call, 'helm', ['repo', 'add', CHART_REPO.name, CHART_REPO.url, '--force-update']);
    await host_need(call, 'helm', helmInstall_args(call, node, storage.args), { line: (text: string): void => call.log(`helm: ${text}`) });
    call.log(`release ${call.release.release}: fnndsc/chris ${call.release.chartVersion}; waiting for the rollouts (the first pulls images and migrates the database)`);
    await porter_ensure(call);
    call.tasks?.task_start(DEPLOY_TASKS.parts);
    await rollouts_wait(call);
    if (profilePacs_is(call.profile)) await oxidicom_restart(call);
    const trusted: string = await trustedAddress_confirm(call);
    return `fnndsc/chris ${call.release.chartVersion} at https://${call.cubeHost}/api/v1/, ${node === null ? 'on any node' : `pinned to ${node}`}${trusted}${profilePacs_is(call.profile) ? ', with the web interface, Orthanc, PFDCM and oxidicom' : ', with the web interface'}`;
  },

  async seed(call: ChrisCall): Promise<string> {
    const { namespace, release } = call.release;
    await testUser_ensure(call, testPassword_ensure(call));
    // CUBE makes its admin with no groups and no home folder.
    call.log(adminHome_say(await call.host('kubectl', cubePython_args(call), { signal: call.signal, stdin: adminHomeProgram_render() })));
    const config: string = chrisomaticConfig_render({
      cubeUrl: `http://${release}-server.${namespace}.svc:8000/api/v1/`,
      superuserPassword: await secretValue_read(call.kube, namespace, `${release}-chris-backend`, 'CHRIS_SUPERUSER_PASSWORD'),
      pfconUrl: `http://${release}-pfcon.${namespace}.svc:5005/api/v1/`,
      pfconUser: await secretValue_read(call.kube, namespace, `${release}-pfcon`, 'PFCON_USER'),
      pfconPassword: await secretValue_read(call.kube, namespace, `${release}-pfcon`, 'PFCON_PASSWORD'),
    });
    const job: string = await seedJob_replace(call, namespace, release, config);
    const status = await seedJob_wait(call, job);
    return seedResult_summarize(call, namespace, release, status);
  },

  async smoke(call: ChrisCall): Promise<string> {
    if (call.secret_read(TEST_PASSWORD_FILE) === null) throw new Error('no test user yet: the seed phase has not run');
    const venv: string = join(call.folder, 'smoke-venv');
    const python: string = join(venv, 'bin', 'python');
    const stamp: string = join(venv, '.stratus-source');
    if (!existsSync(python) || !existsSync(stamp) || readFileSync(stamp, 'utf-8') !== call.release.smokeSource) {
      call.log(`installing chris_smoke from ${call.release.smokeSource}`);
      await host_need(call, 'uv', ['venv', '--quiet', '--allow-existing', venv]);
      await host_need(call, 'uv', ['pip', 'install', '--quiet', '--python', python, call.release.smokeSource]);
      mkdirSync(venv, { recursive: true });
      writeFileSync(stamp, call.release.smokeSource);
    }
    const asUser: Record<string, string> = { CHRIS_SMOKE_USER: call.release.testUser, CHRIS_SMOKE_PASSWORD_FILE: call.secret_path(TEST_PASSWORD_FILE), ...await smokeTrust_env(call) };
    const result: HostResult = await call.host(python, ['-m', 'chris_smoke'], {
      cwd: call.folder,
      signal: call.signal,
      line: (text: string): void => call.log(`smoke: ${text}`),
      env: { CUBE_URL: `https://${call.cubeHost}/api/v1/`, ...asUser },
    });
    const last: string = smokeVerdict_words(result.stdout.trim().split('\n').pop() ?? '');
    if (result.code === 1) throw new Error(`the smoke journey found ChRIS broken: ${last}`);
    if (result.code !== 0) throw new Error(`the smoke journey could not start (exit ${result.code}): ${(result.stderr.trim().split('\n').pop() ?? last)}`);
    const signedIn: string = await porterJourney_run(call, python, asUser);
    const pacs: string = profilePacs_is(call.profile) ? ` · ${await pacsJourney_run(call, (program: string): Promise<HostResult> => chrisWork_cluster.cubePython_run(call, program))}` : '';
    return `the smoke journey passes as ${call.release.testUser}${last !== '' ? ` · ${last}` : ''} · ${signedIn}${pacs}`;
  },

  async adminPassword_read(call: ChrisCall): Promise<string> {
    return secretValue_read(call.kube, call.release.namespace, `${call.release.release}-chris-backend`, 'CHRIS_SUPERUSER_PASSWORD');
  },

  cubePython_run(call: ChrisCall, program: string): Promise<HostResult> {
    return call.host('kubectl', cubePython_args(call), { signal: call.signal, stdin: program });
  },

  porterShell_run(call: ChrisCall, script: string, watch?: (chunk: string) => void): Promise<HostResult> {
    const { namespace, release } = call.release;
    const args: string[] = ['--kubeconfig', call.kubeconfigPath, '--namespace', namespace, 'exec', '-i', `deployment/${release}-${PORTER_DEPLOYMENT}`, '-c', 'porter', '--', 'sh', '-s'];
    const line_pass = (text: string): void => { watch?.(`${text}\n`); };
    return call.host('kubectl', args, { signal: call.signal, stdin: script, line: line_pass });
  },
};
