/**
 * @file ChRIS's file store made writable to ChRIS, before the chart first
 * mounts it. OpenShift runs ChRIS's pods as a UID of their namespace's own
 * range; a new File Storage export belongs to root, and the CSI driver hands
 * a ReadWriteMany volume to nobody (its `fsGroupPolicy` is
 * `ReadWriteOnceWithFSType`), so CUBE could not write one file on it. One
 * short job, in a namespace of its own that goes when it ends, mounts the
 * file system as root and gives it to ChRIS's UID: the top directory alone
 * on a new one, and what an earlier cluster's ChRIS left on a kept one, whose
 * UID was another.
 *
 * Key components:
 * - `storebase_prepare`: the job, run and taken away again.
 * - `storebasePrepare_script`: what it runs.
 *
 * Typical usage:
 * ```ts
 * await storebase_prepare({ kube, namespace: 'chris', claim: 'chris-storebase', files, waits, signal, log });
 * ```
 *
 * Dependencies: the cluster's Kubernetes API; the UBI minimal image.
 *
 * @module
 */

import type { KubeApi } from './kube.js';
import { object_find, pause_wait } from './objects.js';
import type { BuildCall } from '../cloud/builder.js';
import { OCI_FILES_DRIVER, type FilesHandle } from '../cluster/files.js';

/** The namespace the job runs in, and the name of all it makes. */
export const STOREBASE_PREPARE: string = 'stratus-storebase';

/**
 * The store's folder of berths, each person's files in one of its own
 * (`berths.ts`). They belong to the berths' user, the same on every cluster,
 * so a store kept from an earlier one changes the folder's owner and nothing in it.
 */
export const BERTHS_FOLDER: string = 'berths';

/** The job's image: a shell and coreutils. */
const PREPARE_IMAGE: string = 'registry.access.redhat.com/ubi9/ubi-minimal:latest';

/** How long the job may take: a kept store's files change owner one by one. */
const PREPARE_DEADLINE_SECONDS: number = 3600;

/** The annotation a namespace's UID range is on, `<first>/<count>`; the restricted SCC runs its pods as the first. */
const UID_RANGE: string = 'openshift.io/sa.scc.uid-range';

/**
 * What the preparation is handed.
 *
 * @example
 * const call: StorebasePrepareCall = { kube, namespace: 'chris', claim: 'chris-storebase', files, waits: { pollMs: 5000, prepareWaitMs: 60_000 }, signal, log };
 */
export interface StorebasePrepareCall extends Pick<BuildCall, 'log' | 'signal'> {
  /** The cluster. */
  readonly kube: KubeApi;
  /** ChRIS's namespace, whose UID the store goes to. */
  readonly namespace: string;
  /** The claim the chart makes on the store. */
  readonly claim: string;
  /** The file store. */
  readonly files: FilesHandle;
  /** How often to look, and for how long. */
  readonly waits: {
    /** Between two looks. */
    readonly pollMs: number;
    /** For the job, and for what it made to go. */
    readonly prepareWaitMs: number;
  };
}

/** A job's status, as far as the wait reads it. */
interface JobSeen {
  /** Its status. */
  readonly status?: {
    /** Its terminal conditions. */
    readonly conditions?: ReadonlyArray<{ /** `Complete` or `Failed`. */ readonly type?: string; /** `True` once it holds. */ readonly status?: string }>;
  };
}

/**
 * What the job runs. What is inside goes first and the top directory last, so
 * a job stopped part way is seen as not done, and a store already ChRIS's own
 * is left alone. `.snapshot` is File Storage's own and read-only.
 *
 * @param uid - The UID ChRIS's pods run as.
 * @returns The shell script.
 *
 * @example
 * storebasePrepare_script(1000650000).includes('chown 1000650000:0 /storebase'); // true
 */
export function storebasePrepare_script(uid: number): string {
  const owner: string = `${String(uid)}:0`;
  return [
    'cd /storebase',
    `if [ "$(stat -c %u .)" != "${String(uid)}" ]; then`,
    '  for entry in * .[!.]*; do',
    '    if [ "$entry" = .snapshot ]; then continue; fi',
    '    if [ ! -e "$entry" ] && [ ! -L "$entry" ]; then continue; fi',
    `    if [ "$entry" = ${BERTHS_FOLDER} ]; then chown -h ${owner} "$entry"; continue; fi`,
    `    chown -Rh ${owner} "$entry"`,
    '  done',
    'fi',
    'chmod 2770 /storebase',
    `chown ${owner} /storebase`,
    'chmod g+s /storebase',
    'ls -ldn /storebase',
  ].join('\n');
}

/**
 * All the preparation makes but its namespace, in the order it is made: a
 * volume over the store with a claim on it, an account allowed to run as root, and the job.
 *
 * @param call - The preparation.
 * @param uid - The UID ChRIS's pods run as.
 * @returns Each object with the path it is made under.
 */
function prepareObjects_make(call: StorebasePrepareCall, uid: number): Array<{ /** Where it is made. */ readonly path: string; /** The object. */ readonly body: unknown }> {
  const name: string = STOREBASE_PREPARE;
  const metadata = { name, namespace: name };
  const claim = { accessModes: ['ReadWriteMany'], storageClassName: '' };
  return [
    {
      path: '/api/v1/persistentvolumes',
      body: {
        apiVersion: 'v1', kind: 'PersistentVolume', metadata: { name },
        spec: {
          ...claim, capacity: { storage: '1Gi' }, volumeMode: 'Filesystem', persistentVolumeReclaimPolicy: 'Retain',
          claimRef: { namespace: name, name }, csi: { driver: OCI_FILES_DRIVER, volumeHandle: call.files.volumeHandle },
        },
      },
    },
    {
      path: `/api/v1/namespaces/${name}/persistentvolumeclaims`,
      body: { apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata, spec: { ...claim, volumeName: name, resources: { requests: { storage: '1Gi' } } } },
    },
    { path: `/api/v1/namespaces/${name}/serviceaccounts`, body: { apiVersion: 'v1', kind: 'ServiceAccount', metadata } },
    {
      path: `/apis/rbac.authorization.k8s.io/v1/namespaces/${name}/rolebindings`,
      body: {
        apiVersion: 'rbac.authorization.k8s.io/v1', kind: 'RoleBinding', metadata,
        roleRef: { apiGroup: 'rbac.authorization.k8s.io', kind: 'ClusterRole', name: 'system:openshift:scc:anyuid' },
        subjects: [{ kind: 'ServiceAccount', name, namespace: name }],
      },
    },
    {
      path: `/apis/batch/v1/namespaces/${name}/jobs`,
      body: {
        apiVersion: 'batch/v1', kind: 'Job', metadata,
        spec: {
          backoffLimit: 2, activeDeadlineSeconds: PREPARE_DEADLINE_SECONDS,
          template: {
            metadata: { annotations: { 'openshift.io/required-scc': 'anyuid' } },
            spec: {
              serviceAccountName: name, automountServiceAccountToken: false, restartPolicy: 'Never', securityContext: { runAsUser: 0 },
              containers: [{
                name: 'prepare', image: PREPARE_IMAGE, command: ['/bin/sh', '-ec', storebasePrepare_script(uid)],
                resources: { requests: { cpu: '50m', memory: '64Mi' }, limits: { memory: '256Mi' } },
                volumeMounts: [{ name: 'storebase', mountPath: '/storebase' }],
              }],
              volumes: [{ name: 'storebase', persistentVolumeClaim: { claimName: name } }],
            },
          },
        },
      },
    },
  ];
}

/**
 * Looks until an answer comes, at the preparation's pace.
 *
 * @param call - The preparation.
 * @param late - What to say when none came in time.
 * @param look - One look; null for not yet.
 * @returns The answer.
 * @throws {Error} When none came in time, or the deploy was stopped.
 */
async function answer_wait<T>(call: StorebasePrepareCall, late: string, look: () => Promise<T | null>): Promise<T> {
  const deadline: number = Date.now() + call.waits.prepareWaitMs;
  for (;;) {
    const found: T | null = await look();
    if (found !== null) return found;
    if (call.signal.aborted) throw new Error('stopped while the file store was being prepared');
    if (Date.now() >= deadline) throw new Error(late);
    await pause_wait(call.waits.pollMs, call.signal);
  }
}

/**
 * Takes away all a preparation made, this one's or one that never ended, and
 * waits until its namespace is gone, so the store is unmounted before the chart mounts it.
 *
 * @param call - The preparation; a stopped deploy still sends the deletes.
 */
async function prepared_remove(call: StorebasePrepareCall): Promise<void> {
  const namespace: string = `/api/v1/namespaces/${STOREBASE_PREPARE}`;
  const volume: string = `/api/v1/persistentvolumes/${STOREBASE_PREPARE}`;
  for (const path of [namespace, volume]) if (await object_find(call.kube, path) !== null) await call.kube.delete(path);
  await answer_wait(call, `the namespace ${STOREBASE_PREPARE} is still there: delete it, then deploy again`, async (): Promise<true | null> =>
    await object_find(call.kube, namespace) === null && await object_find(call.kube, volume) === null ? true : null);
}

/**
 * The UID OpenShift runs the pods of ChRIS's namespace as.
 *
 * @param call - The preparation.
 * @returns The UID.
 */
async function namespaceUid_read(call: StorebasePrepareCall): Promise<number> {
  return await answer_wait(call, `OpenShift gave the namespace ${call.namespace} no UID range`, async (): Promise<number | null> => {
    const found = await object_find(call.kube, `/api/v1/namespaces/${call.namespace}`) as { /** Its metadata. */ metadata?: { /** Its annotations. */ annotations?: Record<string, string> } } | null;
    const first: string = (found?.metadata?.annotations?.[UID_RANGE] ?? '').split('/')[0] ?? '';
    return /^[1-9]\d*$/.test(first) ? Number(first) : null;
  });
}

/**
 * Gives ChRIS's file store to the UID its pods run as, once: a claim the
 * chart already made says an earlier deploy did it, and nothing is touched.
 *
 * @param call - The preparation.
 * @throws {Error} When the job fails or does not end: the store could not be mounted or changed.
 *
 * @example
 * await storebase_prepare({ kube, namespace: 'chris', claim: 'chris-storebase', files, waits, signal, log });
 */
export async function storebase_prepare(call: StorebasePrepareCall): Promise<void> {
  if (await object_find(call.kube, `/api/v1/namespaces/${call.namespace}/persistentvolumeclaims/${call.claim}`) !== null) return;
  const uid: number = await namespaceUid_read(call);
  await prepared_remove(call);
  call.log(`giving the file store to ChRIS's user (${String(uid)}): a new one belongs to root`);
  try {
    await call.kube.json_post('/api/v1/namespaces', { apiVersion: 'v1', kind: 'Namespace', metadata: { name: STOREBASE_PREPARE, labels: { 'pod-security.kubernetes.io/enforce': 'baseline' } } });
    for (const made of prepareObjects_make(call, uid)) await call.kube.json_post(made.path, made.body);
    const job: string = `/apis/batch/v1/namespaces/${STOREBASE_PREPARE}/jobs/${STOREBASE_PREPARE}`;
    const ended: string = await answer_wait(call, 'the file store was not prepared in time: check that the workers reach its mount target over NFS', async (): Promise<string | null> => {
      const seen = await call.kube.json_get(job) as JobSeen;
      return seen.status?.conditions?.find((one): boolean => one.status === 'True' && (one.type === 'Complete' || one.type === 'Failed'))?.type ?? null;
    });
    if (ended === 'Failed') throw new Error(`the file store could not be given to ChRIS's user: ${await prepareFault_read(call)}`);
  } finally {
    await prepared_remove(call);
  }
  call.log('the file store is ChRIS\'s to write');
}

/**
 * The last line the job's pod printed, for its failure's reason.
 *
 * @param call - The preparation.
 * @returns The line, or that there was none.
 */
async function prepareFault_read(call: StorebasePrepareCall): Promise<string> {
  const pods: string = `/api/v1/namespaces/${STOREBASE_PREPARE}/pods`;
  try {
    const found = await call.kube.json_get(pods) as { /** The pods. */ items?: Array<{ /** One's metadata. */ metadata: { /** Its name. */ name: string } }> };
    const pod: string | undefined = found.items?.at(-1)?.metadata.name;
    const text: string = pod === undefined ? '' : await call.kube.text_get(`${pods}/${pod}/log?tailLines=5`);
    return text.trim().split('\n').at(-1) || 'its job said nothing';
  } catch {
    return 'its job left no log';
  }
}
