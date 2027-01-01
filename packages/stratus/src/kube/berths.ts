/**
 * @file Berths on a cluster (docs/berths.adoc, "a berth on a cluster"): a pod
 * for each person who signs in, with a terminal, tools and files of their own.
 *
 * They live in a namespace that holds them and their launcher and nothing of
 * ChRIS's. OpenShift runs every pod of a namespace as one user of its own
 * range; this one's range is written with the namespace, the same on every
 * cluster, so homes on a store that outlives a cluster are still their
 * owner's on the next.
 *
 * Their files are the folder `berths` of ChRIS's shared store, mounted as
 * that folder alone: nothing here has a path to CUBE's files beside it. The
 * store trusts whoever reaches its address, so the network is the other half
 * of that wall: a berth reaches CUBE, the cluster's names and the internet, and
 * no other private address.
 *
 * Key components:
 * - `berthsObjects_build`: the namespace's objects.
 * - `berths_ensure`: them, made or brought to what they should be, and up.
 * - `berths_remove`: taken away, the files kept.
 * - `berthImage_fetch`: the image's newest build, by digest.
 *
 * Typical usage:
 * ```ts
 * const secret: string = await berths_ensure(call, files, version);
 * ```
 *
 * Dependencies: the cluster's Kubernetes API, and the image's registry.
 *
 * @module
 */

import { randomBytes } from 'node:crypto';

import { BERTH_IMAGE, BERTH_LAUNCHER_PORT, BERTH_LAUNCHER_SECRET_FILE, BERTH_LIMITS_DEFAULT, BERTH_POLICY_FILE, BERTH_STORE_CLAIM, type BerthLauncherEnv, type BerthLimits } from '@fnndsc/menu';
import { z } from 'zod';

import type { PlacedObject } from './certManager.js';
import type { ChrisCall } from './chris.js';
import { object_apply, object_find, pause_wait, type KubeObject } from './objects.js';
import { PORTER_APP, porterInstaller_build } from './porterInstall.js';
import { BERTHS_FOLDER } from './storebase.js';
import { CHRIS_IMAGES } from '../chris/profiles.js';
import { OCI_FILES_DRIVER, type FilesHandle } from '../cluster/files.js';
import { FILES_STORAGE_CLASS } from '../cluster/verify.js';
import { json_read } from '../read.js';

/** The secret porter carries to the launcher, under the ChRIS's `auth/`. */
export const BERTHS_SECRET_FILE: string = 'berth-launcher-secret';

/**
 * The one user of the berths' namespace, and the first of its range. OpenShift
 * gives namespaces ranges from 1000000000 up to 1999999999, so this one is never
 * given to another.
 */
export const BERTH_UID: number = 2_000_000_000;

/** What the launcher is named. */
const LAUNCHER: string = 'berth-launcher';

/** The label of every berth's pod, as the launcher writes it, and the prefix it writes. */
const BERTH_LABEL: string = 'org.fnndsc.mise.berth';
const BERTH_PREFIX: string = 'mise-berth';

/** Where the launcher's store and its two files are mounted. */
const STORE_MOUNT: string = '/berths';
const KEYS_MOUNT: string = '/run/launcher';

/** The job's image: a shell and coreutils. */
const FOLDER_IMAGE: string = 'registry.access.redhat.com/ubi9/ubi-minimal:latest';

/**
 * The namespace berths are in, beside a ChRIS's.
 *
 * @param namespace - The ChRIS's.
 * @returns Its name.
 *
 * @example
 * ```ts
 * berthsNamespace_derive('chris'); // 'chris-berths'
 * ```
 */
export const berthsNamespace_derive = (namespace: string): string => `${namespace}-berths`;

/**
 * Where porter reaches the launcher.
 *
 * @param namespace - The ChRIS's namespace.
 * @returns Its host and port.
 *
 * @example
 * ```ts
 * launcherAddress_derive('chris'); // 'berth-launcher.chris-berths.svc:4191'
 * ```
 */
export const launcherAddress_derive = (namespace: string): string => `${LAUNCHER}.${berthsNamespace_derive(namespace)}.svc:${String(BERTH_LAUNCHER_PORT)}`;

/** The registry's token for a public image. */
const tokenSchema = z.object({ token: z.string().min(1) });

/**
 * What the berths' objects are made from.
 *
 * @example
 * ```ts
 * const ask: BerthsAsk = { release: CHRIS_RELEASE, files, version: '0.16.0', image: 'ghcr.io/x/mise-berth@sha256:…', secret, limits: BERTH_LIMITS_DEFAULT };
 * ```
 */
export interface BerthsAsk {
  /** The release they stand beside. */
  readonly release: ChrisCall['release'];
  /** The shared store. */
  readonly files: FilesHandle;
  /** The version of `@fnndsc/porter` whose launcher runs. */
  readonly version: string;
  /** The image, by digest. */
  readonly image: string;
  /** What porter carries to the launcher. */
  readonly secret: string;
  /** What one berth may use. */
  readonly limits: BerthLimits;
}

/**
 * The berth image's newest build, by its digest: every berth made until the
 * next deploy runs the same one, which the workers already hold.
 *
 * @returns `ghcr.io/<owner>/<name>@sha256:<digest>`.
 * @throws {Error} When the registry does not name it.
 *
 * @example
 * ```ts
 * await berthImage_fetch(); // 'ghcr.io/harbor-medical-ai/mise-berth@sha256:…'
 * ```
 */
export async function berthImage_fetch(): Promise<string> {
  const slash: number = BERTH_IMAGE.indexOf('/');
  const colon: number = BERTH_IMAGE.lastIndexOf(':');
  const [registry, repository, tag]: [string, string, string] = [BERTH_IMAGE.slice(0, slash), BERTH_IMAGE.slice(slash + 1, colon), BERTH_IMAGE.slice(colon + 1)];
  const signal: AbortSignal = AbortSignal.timeout(30_000);
  const granted: Response = await fetch(`https://${registry}/token?scope=${encodeURIComponent(`repository:${repository}:pull`)}`, { signal });
  if (!granted.ok) throw new Error(`${registry} did not let the berth image be read: HTTP ${String(granted.status)}`);
  const { token } = json_read(await granted.text(), tokenSchema, `${registry}'s token`);
  const found: Response = await fetch(`https://${registry}/v2/${repository}/manifests/${tag}`, {
    method: 'HEAD', signal,
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.oci.image.manifest.v1+json' },
  });
  const digest: string = found.headers.get('docker-content-digest') ?? '';
  if (!found.ok || !/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error(`${registry} did not name the berth image's newest build: HTTP ${String(found.status)}`);
  return `${registry}/${repository}@${digest}`;
}

/**
 * The namespace, with the user its pods run as.
 *
 * @param name - Its name.
 * @returns It.
 */
function namespace_build(name: string): PlacedObject {
  return {
    collection: '/api/v1/namespaces',
    object: {
      apiVersion: 'v1', kind: 'Namespace',
      metadata: {
        name, labels: { 'pod-security.kubernetes.io/enforce': 'restricted' },
        annotations: {
          'openshift.io/description': 'a pod for each person signed in to ChRIS',
          'openshift.io/sa.scc.uid-range': `${String(BERTH_UID)}/10000`,
          'openshift.io/sa.scc.supplemental-groups': `${String(BERTH_UID)}/10000`,
          'openshift.io/sa.scc.mcs': 's0:c1022,c1021',
        },
      },
    } as KubeObject,
  };
}

/**
 * The shared store's folder of berths, as a volume and the claim on it.
 *
 * @param ask - The store.
 * @param namespace - The berths' namespace.
 * @returns Both.
 */
function store_build(ask: BerthsAsk, namespace: string): PlacedObject[] {
  const spec = { accessModes: ['ReadWriteMany'], storageClassName: FILES_STORAGE_CLASS };
  const volume: string = `${namespace}-${BERTH_STORE_CLAIM}`;
  return [
    {
      collection: '/api/v1/persistentvolumes',
      object: {
        apiVersion: 'v1', kind: 'PersistentVolume', metadata: { name: volume },
        spec: {
          ...spec, capacity: { storage: '1Gi' }, volumeMode: 'Filesystem', persistentVolumeReclaimPolicy: 'Retain',
          claimRef: { namespace, name: BERTH_STORE_CLAIM }, csi: { driver: OCI_FILES_DRIVER, volumeHandle: `${ask.files.volumeHandle}/${BERTHS_FOLDER}` },
        },
      },
    },
    {
      collection: `/api/v1/namespaces/${namespace}/persistentvolumeclaims`,
      object: { apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: { name: BERTH_STORE_CLAIM, namespace }, spec: { ...spec, volumeName: volume, resources: { requests: { storage: '1Gi' } } } },
    },
  ];
}

/**
 * What the launcher may do: this namespace's pods, and nothing of the cluster's or of ChRIS's.
 *
 * @param namespace - The berths' namespace.
 * @returns Its account, its role and the one given to the other.
 */
function rights_build(namespace: string): PlacedObject[] {
  const metadata = { name: LAUNCHER, namespace };
  const rbac: string = `/apis/rbac.authorization.k8s.io/v1/namespaces/${namespace}`;
  return [
    { collection: `/api/v1/namespaces/${namespace}/serviceaccounts`, object: { apiVersion: 'v1', kind: 'ServiceAccount', metadata } },
    {
      collection: `${rbac}/roles`,
      object: {
        apiVersion: 'rbac.authorization.k8s.io/v1', kind: 'Role', metadata,
        rules: [
          { apiGroups: [''], resources: ['pods'], verbs: ['get', 'list', 'create', 'delete'] },
          { apiGroups: [''], resources: ['pods/log'], verbs: ['get'] },
          { apiGroups: [''], resources: ['pods/exec'], verbs: ['get', 'create'] },
          { apiGroups: ['metrics.k8s.io'], resources: ['pods'], verbs: ['get'] },
        ],
      },
    },
    {
      collection: `${rbac}/rolebindings`,
      object: {
        apiVersion: 'rbac.authorization.k8s.io/v1', kind: 'RoleBinding', metadata,
        roleRef: { apiGroup: 'rbac.authorization.k8s.io', kind: 'Role', name: LAUNCHER }, subjects: [{ kind: 'ServiceAccount', name: LAUNCHER, namespace }],
      },
    },
  ];
}

/** Every address that is not the internet's: private networks, carriers', this machine's own, and link-local, where a cloud answers for a machine's own identity. */
const PRIVATE_RANGES: ReadonlyArray<string> = ['10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16'];

/**
 * Who reaches whom: porter alone comes in, to the launcher and to a berth;
 * a berth goes out to CUBE, to the cluster's names and to the internet. It has
 * no way to the store's address, to another berth, to the rest of ChRIS, to
 * the cluster's machines or to the cloud's metadata service.
 *
 * @param ask - The release.
 * @param namespace - The berths' namespace.
 * @returns The two policies.
 */
function network_build(ask: BerthsAsk, namespace: string): PlacedObject[] {
  const collection: string = `/apis/networking.k8s.io/v1/namespaces/${namespace}/networkpolicies`;
  const chris_reach = (name: string): Record<string, unknown> => ({
    namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': ask.release.namespace } },
    podSelector: { matchLabels: { 'app.kubernetes.io/instance': ask.release.release, 'app.kubernetes.io/name': name } },
  });
  const names = ['openshift-dns', 'kube-system'].map((space: string) => ({ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': space } } }));
  return [
    {
      collection,
      object: { apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata: { name: 'porter-alone', namespace }, spec: { podSelector: {}, policyTypes: ['Ingress'], ingress: [{ from: [chris_reach('porter')] }] } },
    },
    {
      collection,
      object: {
        apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata: { name: 'berth-ways-out', namespace },
        spec: {
          podSelector: { matchLabels: { [BERTH_LABEL]: BERTH_PREFIX } }, policyTypes: ['Egress'],
          egress: [
            { to: [chris_reach('chris-server')], ports: [{ protocol: 'TCP', port: 8000 }] },
            { to: [{ ipBlock: { cidr: '0.0.0.0/0', except: PRIVATE_RANGES } }] },
            { to: names, ports: [53, 5353].flatMap((port: number) => ['UDP', 'TCP'].map((protocol: string) => ({ protocol, port }))) },
          ],
        },
      },
    },
  ];
}

/** A container that may do nothing its image does not need. */
const CLOSED = { allowPrivilegeEscalation: false, capabilities: { drop: ['ALL'] } } as const;

/** A pod under the namespace's user. */
const POD_SECURITY = { runAsNonRoot: true, runAsUser: BERTH_UID, seccompProfile: { type: 'RuntimeDefault' } } as const;

/**
 * The launcher: its deployment and the address porter calls.
 *
 * @param ask - What it is made from.
 * @param namespace - The berths' namespace.
 * @returns Both.
 */
function launcher_build(ask: BerthsAsk, namespace: string): PlacedObject[] {
  const labels: Record<string, string> = { 'app.kubernetes.io/name': LAUNCHER };
  const metadata = { name: LAUNCHER, namespace };
  const env: BerthLauncherEnv = {
    BERTH_RUNTIME: 'pods', BERTH_STORE: STORE_MOUNT, BERTH_IMAGE: ask.image, BERTH_PREFIX,
    BERTH_LAUNCHER_LISTEN: `0.0.0.0:${String(BERTH_LAUNCHER_PORT)}`,
    BERTH_LAUNCHER_SECRET_FILE: `${KEYS_MOUNT}/${BERTH_LAUNCHER_SECRET_FILE}`, BERTH_POLICY_FILE: `${KEYS_MOUNT}/${BERTH_POLICY_FILE}`,
  };
  return [
    {
      collection: `/api/v1/namespaces/${namespace}/secrets`,
      object: { apiVersion: 'v1', kind: 'Secret', metadata, data: { secret: Buffer.from(ask.secret).toString('base64') } },
    },
    {
      collection: `/api/v1/namespaces/${namespace}/services`,
      object: { apiVersion: 'v1', kind: 'Service', metadata, spec: { selector: labels, ports: [{ name: 'http', port: BERTH_LAUNCHER_PORT, protocol: 'TCP', targetPort: 'http' }] } },
    },
    {
      collection: `/apis/apps/v1/namespaces/${namespace}/deployments`,
      object: {
        apiVersion: 'apps/v1', kind: 'Deployment', metadata,
        spec: {
          // One at a time: two would each start a berth for one person.
          replicas: 1, strategy: { type: 'Recreate' }, selector: { matchLabels: labels },
          template: {
            metadata: { labels },
            spec: {
              serviceAccountName: LAUNCHER, enableServiceLinks: false, securityContext: POD_SECURITY,
              initContainers: [porterInstaller_build(ask.version, { secret: LAUNCHER, policy: JSON.stringify({ cpus: ask.limits.cpus, memoryGib: ask.limits.memoryGib }) })],
              containers: [{
                name: LAUNCHER, image: `${CHRIS_IMAGES.node}-slim`, command: ['node', `${PORTER_APP}/node_modules/@fnndsc/porter/dist/launcher/main.js`],
                env: Object.entries(env).map(([name, value]: [string, string]) => ({ name, value })),
                ports: [{ name: 'http', containerPort: BERTH_LAUNCHER_PORT, protocol: 'TCP' }],
                readinessProbe: { tcpSocket: { port: 'http' }, periodSeconds: 5 },
                securityContext: CLOSED, resources: { requests: { cpu: '50m', memory: '256Mi' }, limits: { memory: '1Gi' } },
                volumeMounts: [
                  { name: 'app', mountPath: PORTER_APP, subPath: 'app', readOnly: true }, { name: 'app', mountPath: KEYS_MOUNT, subPath: 'keys', readOnly: true },
                  { name: 'store', mountPath: STORE_MOUNT },
                ],
              }],
              volumes: [{ name: 'app', emptyDir: {} }, { name: 'store', persistentVolumeClaim: { claimName: BERTH_STORE_CLAIM } }],
            },
          },
        },
      },
    },
  ];
}

/**
 * The image held on every worker, so the first sign-in after a deploy does not wait for its download.
 *
 * @param ask - The image.
 * @param namespace - The berths' namespace.
 * @returns The daemon set.
 */
function imageHold_build(ask: BerthsAsk, namespace: string): PlacedObject {
  const labels: Record<string, string> = { 'app.kubernetes.io/name': 'berth-image' };
  return {
    collection: `/apis/apps/v1/namespaces/${namespace}/daemonsets`,
    object: {
      apiVersion: 'apps/v1', kind: 'DaemonSet', metadata: { name: 'berth-image', namespace },
      spec: {
        selector: { matchLabels: labels },
        template: {
          metadata: { labels },
          spec: {
            automountServiceAccountToken: false, enableServiceLinks: false, terminationGracePeriodSeconds: 1, securityContext: POD_SECURITY,
            containers: [{ name: 'hold', image: ask.image, command: ['sleep', 'infinity'], securityContext: { ...CLOSED, readOnlyRootFilesystem: true }, resources: { requests: { cpu: '1m', memory: '8Mi' }, limits: { memory: '32Mi' } } }],
          },
        },
      },
    },
  };
}

/**
 * The berths' objects, in the order they are made.
 *
 * @param ask - What they are made from.
 * @returns Each with its collection.
 *
 * @example
 * ```ts
 * berthsObjects_build(ask)[0]?.object.kind; // 'Namespace'
 * ```
 */
export function berthsObjects_build(ask: BerthsAsk): PlacedObject[] {
  const namespace: string = berthsNamespace_derive(ask.release.namespace);
  return [namespace_build(namespace), ...store_build(ask, namespace), ...rights_build(namespace), ...network_build(ask, namespace), ...launcher_build(ask, namespace), imageHold_build(ask, namespace)];
}

/**
 * The job that makes the folder `berths` in ChRIS's store, as ChRIS's own
 * user: open to the group every pod is in, for the launcher to make each
 * person's in it, and closed to everyone else.
 *
 * @param release - The release whose store it is.
 * @returns The job.
 *
 * @example
 * ```ts
 * berthsFolder_build(CHRIS_RELEASE).metadata.name; // 'chris-berths-folder'
 * ```
 */
export function berthsFolder_build(release: ChrisCall['release']): KubeObject {
  return {
    apiVersion: 'batch/v1', kind: 'Job', metadata: { name: `${release.release}-berths-folder`, namespace: release.namespace },
    spec: {
      backoffLimit: 2, activeDeadlineSeconds: 600,
      template: {
        spec: {
          restartPolicy: 'Never', automountServiceAccountToken: false, securityContext: { runAsNonRoot: true, seccompProfile: { type: 'RuntimeDefault' } },
          containers: [{
            name: 'folder', image: FOLDER_IMAGE, command: ['/bin/sh', '-ec', `mkdir -p /storebase/${BERTHS_FOLDER} && chmod 2770 /storebase/${BERTHS_FOLDER}`],
            securityContext: CLOSED, resources: { requests: { cpu: '10m', memory: '32Mi' }, limits: { memory: '128Mi' } },
            volumeMounts: [{ name: 'storebase', mountPath: '/storebase' }],
          }],
          volumes: [{ name: 'storebase', persistentVolumeClaim: { claimName: `${release.release}-storebase` } }],
        },
      },
    },
  };
}

/**
 * Looks until something holds.
 *
 * @param call - The step.
 * @param late - What to say when it does not in time.
 * @param look - One look.
 * @throws {Error} When it does not in time, or the deploy was stopped.
 */
async function holds_wait(call: ChrisCall, late: string, look: () => Promise<boolean>): Promise<void> {
  const deadline: number = Date.now() + call.waits.rolloutWaitMs;
  while (!await look()) {
    if (call.signal.aborted) throw new Error('stopped while the berths were being put up');
    if (Date.now() >= deadline) throw new Error(late);
    await pause_wait(call.waits.pollMs, call.signal);
  }
}

/**
 * Makes the folder `berths` in ChRIS's store, and takes the job away again.
 *
 * @param call - The step, once the chart's claim is bound.
 * @throws {Error} When it is not made.
 */
async function folder_ensure(call: ChrisCall): Promise<void> {
  const job: KubeObject = berthsFolder_build(call.release);
  const collection: string = `/apis/batch/v1/namespaces/${call.release.namespace}/jobs`;
  const path: string = `${collection}/${job.metadata.name}`;
  const job_drop = async (): Promise<void> => {
    if (await object_find(call.kube, path) !== null) await call.kube.delete(`${path}?propagationPolicy=Foreground`);
    await holds_wait(call, `the job ${job.metadata.name} is still there: delete it, then deploy again`, async (): Promise<boolean> => await object_find(call.kube, path) === null);
  };
  await job_drop();
  await call.kube.json_post(collection, job);
  await holds_wait(call, 'the folder for berths was not made in time', async (): Promise<boolean> => {
    const status = (await call.kube.json_get(path) as { /** Its status. */ status?: { /** How it ended. */ conditions?: ReadonlyArray<{ /** `Complete` or `Failed`. */ type?: string; /** `True` once it holds. */ status?: string }> } }).status;
    if (status?.conditions?.some((one): boolean => one.type === 'Failed' && one.status === 'True') === true) throw new Error('the folder for berths could not be made in ChRIS\'s file store');
    return status?.conditions?.some((one): boolean => one.type === 'Complete' && one.status === 'True') === true;
  });
  await job_drop();
}

/**
 * The secret porter carries to the launcher: the one kept with the ChRIS, or a new one kept there.
 *
 * @param call - The step.
 * @returns The secret.
 */
function secret_ensure(call: ChrisCall): string {
  const held: string = call.secret_read(BERTHS_SECRET_FILE)?.trim() ?? '';
  if (held !== '') return held;
  const made: string = randomBytes(32).toString('hex');
  call.secret_write(BERTHS_SECRET_FILE, `${made}\n`);
  return made;
}

/** A daemon set's or a deployment's status, as far as the wait reads it. */
interface Rolled {
  /** Its metadata. */
  readonly metadata?: { /** What was last asked of it. */ readonly generation?: number };
  /** Its status. */
  readonly status?: {
    /** What it has seen of that. */ readonly observedGeneration?: number;
    /** A deployment's ready pods. */ readonly readyReplicas?: number;
    /** A deployment's pods of the newest kind. */ readonly updatedReplicas?: number;
    /** The machines a daemon set is for. */ readonly desiredNumberScheduled?: number;
    /** Those with its newest pod. */ readonly updatedNumberScheduled?: number;
    /** Those where it runs. */ readonly numberReady?: number;
  };
}

/**
 * Whether the launcher, or the image on every worker, is up as last asked.
 *
 * @param found - It, or null.
 * @returns True when it is.
 *
 * @example
 * ```ts
 * rolled_check(null); // false
 * ```
 */
export function rolled_check(found: Rolled | null): boolean {
  const said = found?.status;
  const count_get = (key: keyof NonNullable<Rolled['status']>): number => said?.[key] ?? 0;
  if (said === undefined || count_get('observedGeneration') < (found?.metadata?.generation ?? 1)) return false;
  if (said.desiredNumberScheduled === undefined) return count_get('readyReplicas') >= 1 && count_get('updatedReplicas') >= 1;
  const machines: number = count_get('desiredNumberScheduled');
  return machines > 0 && count_get('updatedNumberScheduled') >= machines && count_get('numberReady') >= machines;
}

/**
 * How many workers hold the newest berth image, in words. A worker that
 * is still downloading it is the one whose pod is not ready.
 *
 * @param found - What puts the image on every worker, or null.
 * @returns The words.
 *
 * @example
 * ```ts
 * imageReach_words({ status: { desiredNumberScheduled: 3, updatedNumberScheduled: 2, numberReady: 2 } }); // '… 1 of 3 done'
 * ```
 */
export function imageReach_words(found: Rolled | null): string {
  const { desiredNumberScheduled: machines = 0, updatedNumberScheduled: updated = 0, numberReady: ready = 0 } = found?.status ?? {};
  return `Downloading the berth image to each machine, several GB each: ${String(Math.max(0, updated - (machines - ready)))} of ${String(machines)} done`;
}

/**
 * Puts berths up beside a ChRIS: the folder in its store, the namespace and
 * what is in it, then waits until the launcher runs and every worker holds the image.
 *
 * @param call - The step, once the chart's claim is bound.
 * @param files - The shared store.
 * @param version - The version of porter whose launcher runs.
 * @returns The secret porter carries to the launcher.
 * @throws {Error} When the registry names no image, the cluster refuses an object, or it is not up in time.
 *
 * @example
 * ```ts
 * const secret: string = await berths_ensure(call, files, '0.16.0');
 * ```
 */
export async function berths_ensure(call: ChrisCall, files: FilesHandle, version: string): Promise<string> {
  const secret: string = secret_ensure(call);
  const image: string = await call.berthImage_read();
  call.log('making the folder for people\'s files in the shared file store');
  await folder_ensure(call);
  const namespace: string = berthsNamespace_derive(call.release.namespace);
  for (const one of berthsObjects_build({ release: call.release, files, version, image, secret, limits: BERTH_LIMITS_DEFAULT })) {
    // A claim that stands is never changed, and neither is a namespace's user.
    if (['Namespace', 'PersistentVolume', 'PersistentVolumeClaim'].includes(one.object.kind) && await object_find(call.kube, `${one.collection}/${one.object.metadata.name}`) !== null) continue;
    await object_apply(call.kube, one.collection, one.object);
  }
  call.log(`starting the berth launcher and downloading the berth image ${image} to every worker (several GB each, the first time)`);
  const workloads: string = `/apis/apps/v1/namespaces/${namespace}`;
  call.tasks?.wait_say('Starting the launcher, which makes each person\'s pod');
  await holds_wait(call, 'the berth launcher did not start in time', async (): Promise<boolean> => rolled_check(await object_find(call.kube, `${workloads}/deployments/${LAUNCHER}`) as Rolled | null));
  await holds_wait(call, 'the berth image did not reach every worker in time', async (): Promise<boolean> => {
    const found = await object_find(call.kube, `${workloads}/daemonsets/berth-image`) as Rolled | null;
    call.tasks?.wait_say(imageReach_words(found));
    return rolled_check(found);
  });
  call.log(`berths are up: each person who signs in gets a pod of their own, ${String(BERTH_LIMITS_DEFAULT.cpus)} CPU and ${String(BERTH_LIMITS_DEFAULT.memoryGib)} GiB`);
  return secret;
}

/**
 * Takes berths away: every pod and the launcher go with their namespace, and
 * the volume that led to the files; the files stay in the shared store.
 *
 * @param call - The step.
 *
 * @example
 * ```ts
 * await berths_remove(call);
 * ```
 */
export async function berths_remove(call: ChrisCall): Promise<void> {
  const namespace: string = berthsNamespace_derive(call.release.namespace);
  const paths: string[] = [`/api/v1/namespaces/${namespace}`, `/api/v1/persistentvolumes/${namespace}-${BERTH_STORE_CLAIM}`];
  let was: boolean = false;
  for (const path of paths) {
    if (await object_find(call.kube, path) === null) continue;
    was = true;
    await call.kube.delete(path);
    await holds_wait(call, `${path.split('/').at(-1) ?? path} is still there: delete it, then deploy again`, async (): Promise<boolean> => await object_find(call.kube, path) === null);
  }
  if (was) call.log('berths are off: their pods are gone, and everyone\'s files are kept in the shared file store');
}
