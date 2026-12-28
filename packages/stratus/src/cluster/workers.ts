/**
 * @file Day-2 workers: machines added to an installed cluster, the build's
 * `workers` step, which `cluster grow` runs again after raising the spec's
 * worker count (docs/stratus.adoc, "Workers after the install").
 *
 * A single control-plane node installs alone (the Assisted Installer refuses
 * workers beside it at install time), so its workers join once it is
 * installed, on OpenShift 4.11 and later; the same path grows any cluster.
 * The step reaches the spec's worker count in batches, each the workers one
 * pass adds, and each idempotent, its progress kept in `workers.json` beside
 * the cluster's state:
 *
 * 1. At Red Hat, once per cluster: the installed cluster imported as a day-2
 *    cluster (`POST /v2/clusters/import`, kind `AddHostsCluster`) and its own
 *    infra-env, whose discovery image the added machines boot.
 * 2. The batch's image: that discovery image copied into the cluster's bucket
 *    behind a link (a secret, on this host).
 * 3. The batch's machines: the cloud's day-2 stack planned, refused if it
 *    touches what exists, and applied once (OCI: Oracle's `add-nodes`).
 * 4. The join: each host the infra-env registers is given the worker role and
 *    installed (`POST /v2/infra-envs/{id}/hosts/{id}/actions/install`) once it
 *    passes the checks; it writes itself to disk and asks the cluster for its
 *    certificates, two signing requests a node (its kubelet's client
 *    certificate, signed `kube-apiserver-client-kubelet` and asked by the
 *    machine-config node bootstrapper, then its serving one, signed
 *    `kubelet-serving` and asked by the node itself). Nothing approves them on
 *    a day-2 node, so the step does, for the batch's own hosts by name only,
 *    and the batch is done when each is a Ready node.
 *
 * Red Hat's steps: "Adding hosts with the API", and the approval of the
 * nodes' CSRs that follows,
 * https://docs.redhat.com/en/documentation/openshift_container_platform_installation/4.13/html/installing_openshift_container_platform_with_the_assisted_installer/expanding-the-cluster
 * Oracle's: https://docs.oracle.com/en-us/iaas/Content/openshift-on-oci/adding-nodes.htm
 *
 * Workers are only ever added: a spec asking fewer than the cluster has is refused.
 *
 * Key components:
 * - workersStep_run: the step.
 * - workersUnaccepted_count: the workers a run would bill for unasked, which stop it.
 * - hostNodes_read: the names a batch's hosts may join under.
 * - csrs_approve: the batch's nodes' certificate signing requests, approved by name.
 *
 * Typical usage:
 * ```ts
 * const note: string = await workersStep_run(call);
 * ```
 *
 * Dependencies: the cloud's builder, the installer, the installed cluster's Kubernetes API.
 *
 * @module
 */
import { z } from 'zod';

import { recordId_read } from './files.js';
import { workersInstalled_count, type ClusterSpec } from './spec.js';
import type { ClusterRecord, ClusterStore } from './state.js';
import { planCounts_alter, plan_count, planCounts_words, type BuildCall, type CloudBuilder, type InfraPlan, type WorkerImage } from '../cloud/builder.js';
import type { DayTwoImport, Installer, InstallerHost, InstallerIds } from '../installer/installer.js';
import type { KubeApi } from '../kube/kube.js';
import { json_read } from '../read.js';

/**
 * One batch of day-2 workers: one pass's machines, their hosts and their certificates.
 *
 * @example
 * const batch: WorkersBatch = { count: 2, hosts: {}, installing: [], approved: [] };
 */
export interface WorkersBatch {
  /** How many machines it adds. */
  count: number;
  /** The image the machines boot. */
  isoObject?: string;
  /** The image's link's id. */
  isoLinkId?: string;
  /** When the image's link ends, ISO 8601. */
  isoExpires?: string;
  /** The cloud's stack for it. */
  stackRef?: string;
  /** The stack's last plan. */
  planRef?: string;
  /** When its machines were made: billing for them since. */
  appliedAt?: string;
  /** The hosts that registered for it, the installer's id to the host's name. */
  hosts: Record<string, string>;
  /** The hosts whose install was started. */
  installing: string[];
  /** The signing requests approved for its nodes, by name. */
  approved: string[];
  /** When every one of its nodes was Ready. */
  joinedAt?: string;
}

/**
 * What `workers.json` holds: the day-2 cluster at the installer, and each batch.
 *
 * @example
 * const state: WorkersState = { clusterId: 'day2-1', infraEnvId: 'ie-2', version: '4.22.3', batches: [] };
 */
export interface WorkersState {
  /** The day-2 cluster at the installer. */
  clusterId?: string;
  /** Its infra-env. */
  infraEnvId?: string;
  /** The OpenShift version it was made at. */
  version?: string;
  /** Each batch, in order. */
  batches: WorkersBatch[];
}

/**
 * What a teardown removes of a cluster's day-2 workers.
 *
 * @example
 * const went: WorkersTeardown = { stackRefs: ['stack-2'], images: [{ object: 'solo-workers-1.iso' }], installer: null };
 */
export interface WorkersTeardown {
  /** Their stacks. */
  readonly stackRefs: string[];
  /** Their images. */
  readonly images: WorkerImage[];
  /** The day-2 cluster at the installer, when one was made. */
  readonly installer: InstallerIds | null;
}

/** `workers.json`, read back: what the step reads; the rest kept. */
const workersStateSchema = z.looseObject({
  clusterId: z.string().optional(),
  infraEnvId: z.string().optional(),
  version: z.string().optional(),
  batches: z.array(z.looseObject({
    count: z.number(), isoObject: z.string().optional(), isoLinkId: z.string().optional(), isoExpires: z.string().optional(),
    stackRef: z.string().optional(), planRef: z.string().optional(), appliedAt: z.string().optional(),
    hosts: z.record(z.string(), z.string()), installing: z.array(z.string()), approved: z.array(z.string()), joinedAt: z.string().optional(),
  })),
});

/** A certificate signing request as the step reads it from the cluster; the rest kept and sent back with its approval. */
const csrSchema = z.looseObject({
  metadata: z.looseObject({ name: z.string() }),
  spec: z.looseObject({ signerName: z.string().optional(), username: z.string().optional(), request: z.string().optional() }),
  status: z.looseObject({ conditions: z.array(z.looseObject({ type: z.string().optional() })).optional() }).optional(),
});

/** A certificate signing request, as the step reads it. */
export type KubeCsr = z.infer<typeof csrSchema>;

/** A node as the step reads it: its name, and whether it is Ready. */
const nodeSchema = z.looseObject({
  metadata: z.looseObject({ name: z.string().optional() }).optional(),
  status: z.looseObject({ conditions: z.array(z.looseObject({ type: z.string().optional(), status: z.string().optional() })).optional() }).optional(),
});

/** The file the step keeps beside the cluster's state. */
const WORKERS_FILE = 'workers.json';

/** The signer of a kubelet's client certificate, asked by the node bootstrapper. */
export const CLIENT_SIGNER: string = 'kubernetes.io/kube-apiserver-client-kubelet';

/** The signer of a kubelet's serving certificate, asked by the node itself. */
export const SERVING_SIGNER: string = 'kubernetes.io/kubelet-serving';

/** Who asks a new node's client certificate on OpenShift: the machine-config operator's node bootstrapper. */
export const NODE_BOOTSTRAPPER: string = 'system:serviceaccount:openshift-machine-config-operator:node-bootstrapper';

/** The name a node's certificates are asked for: `system:node:<name>`. */
const NODE_PREFIX: string = 'system:node:';

/** Where a cluster's certificate signing requests are listed. */
const CSR_PATH: string = '/apis/certificates.k8s.io/v1/certificatesigningrequests';

/** A day's milliseconds: an image link that ends sooner is made again before the machines boot from it. */
const LINK_MARGIN_MS: number = 24 * 3600 * 1000;

/**
 * A cluster's day-2 workers' state, as kept.
 *
 * @param store - The clusters.
 * @param name - The cluster.
 * @returns The state; none kept reads as no batches.
 *
 * @example
 * ```ts
 * workersState_read(store, 'solo').batches.length;
 * ```
 */
export function workersState_read(store: ClusterStore, name: string): WorkersState {
  const text: string | null = store.file_read(name, WORKERS_FILE);
  return text === null ? { batches: [] } : json_read(text, workersStateSchema, `${name}: ${WORKERS_FILE}`);
}

/**
 * Keeps a cluster's day-2 workers' state.
 *
 * @param store - The clusters.
 * @param name - The cluster.
 * @param state - The state.
 */
function workersState_write(store: ClusterStore, name: string, state: WorkersState): void {
  store.file_write(name, WORKERS_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

/**
 * How many workers a cluster has had added after its install, joined or on their way.
 *
 * @param state - The day-2 workers' state.
 * @returns The count.
 *
 * @example
 * ```ts
 * workersAdded_count({ batches: [{ count: 2, hosts: {}, installing: [], approved: [] }] }); // 2
 * ```
 */
export function workersAdded_count(state: WorkersState): number {
  return state.batches.reduce((sum: number, batch: WorkersBatch): number => sum + batch.count, 0);
}

/**
 * How many workers the operator has accepted the cost of: the count a billing
 * question was answered at (`workersAccepted`), and never fewer than those
 * installed with the cluster and those whose machines are made already.
 *
 * @param record - The cluster's state.
 * @param spec - Its spec.
 * @param state - Its day-2 workers' state.
 * @returns The count.
 *
 * @example
 * ```ts
 * workersAccepted_count(record, spec, workersState_read(store, record.name));
 * ```
 */
export function workersAccepted_count(record: ClusterRecord, spec: ClusterSpec, state: WorkersState): number {
  const made: number = state.batches.filter((batch: WorkersBatch): boolean => batch.appliedAt !== undefined).reduce((sum: number, batch: WorkersBatch): number => sum + batch.count, 0);
  const floor: number = workersInstalled_read(record, spec) + made;
  const answered: string | undefined = recordId_read(record, 'workersAccepted');
  const accepted: number = answered === undefined ? 0 : Number(answered);
  return Number.isInteger(accepted) ? Math.max(accepted, floor) : floor;
}

/**
 * How many of a cluster's workers joined with its install, from its record:
 * the count pinned when its infrastructure was planned (0 for every cluster
 * planned since workers are always added after); a cluster planned before
 * anything was pinned keeps the workers it was installed with.
 *
 * @param record - The cluster's state.
 * @param spec - Its spec.
 * @returns The workers installed with it.
 *
 * @example
 * ```ts
 * const install: ClusterSpec = specInstall_derive(spec, workersInstalled_read(record, spec));
 * ```
 */
export function workersInstalled_read(record: Pick<ClusterRecord, 'ids' | 'steps'>, spec: ClusterSpec): number {
  const planned: boolean = Object.hasOwn(record.steps, 'infra-plan') && record.steps['infra-plan'].state === 'done';
  return workersInstalled_count(spec, recordId_read(record, 'installWorkers'), planned);
}

/**
 * The day-2 workers a run would bill for that the operator has not accepted:
 * what the `workers` step stops before until the foreground asks.
 *
 * @param store - The clusters.
 * @param record - The cluster's state.
 * @param spec - Its spec.
 * @returns How many, 0 when none.
 *
 * @example
 * ```ts
 * if (workersUnaccepted_count(store, record, spec) > 0) context.data_set('stoppedBefore', 'workers');
 * ```
 */
export function workersUnaccepted_count(store: ClusterStore, record: ClusterRecord, spec: ClusterSpec): number {
  return Math.max(0, spec.workers.count - workersAccepted_count(record, spec, workersState_read(store, record.name)));
}

/**
 * What a cluster's teardown removes of its day-2 workers: their stacks, their
 * images, and the day-2 cluster at the installer.
 *
 * @param store - The clusters.
 * @param name - The cluster.
 * @returns The stacks, the images and the installer's ids, when any.
 *
 * @example
 * ```ts
 * const workers: WorkersTeardown = workersTeardown_read(store, 'solo');
 * ```
 */
export function workersTeardown_read(store: ClusterStore, name: string): WorkersTeardown {
  const state: WorkersState = workersState_read(store, name);
  return {
    stackRefs: state.batches.flatMap((batch: WorkersBatch): string[] => (batch.stackRef === undefined ? [] : [batch.stackRef])),
    images: state.batches.flatMap((batch: WorkersBatch): WorkerImage[] => (batch.isoObject === undefined ? [] : [{ object: batch.isoObject, ...(batch.isoLinkId !== undefined ? { linkId: batch.isoLinkId } : {}) }])),
    installer: state.clusterId !== undefined && state.infraEnvId !== undefined ? { clusterId: state.clusterId, infraEnvId: state.infraEnvId } : null,
  };
}

/** A DER element's content: where it begins, and how long it is. */
interface DerContent {
  /** Where the content begins. */
  readonly start: number;
  /** How many bytes it holds. */
  readonly length: number;
}

/**
 * Reads the length of a DER element at an offset.
 *
 * @param der - The bytes.
 * @param at - Where the length begins.
 * @returns The content's place, or null when the length does not read.
 */
function derLength_read(der: Buffer, at: number): DerContent | null {
  const first: number | undefined = der.at(at);
  if (first === undefined) return null;
  if (first < 0x80) return { length: first, start: at + 1 };
  const bytes: number = first & 0x7f;
  if (bytes === 0 || bytes > 3) return null;
  let length: number = 0;
  for (let i: number = 1; i <= bytes; i++) length = (length << 8) | (der.at(at + i) ?? 0);
  return { length, start: at + 1 + bytes };
}

/** A common name's attribute in DER: the OID 2.5.4.3. */
const CN_OID: Buffer = Buffer.from([0x06, 0x03, 0x55, 0x04, 0x03]);

/** The string types a common name is written in: UTF8String, PrintableString, IA5String. */
const CN_STRING_TAGS: ReadonlyArray<number> = [0x0c, 0x13, 0x16];

/**
 * The common name a certificate signing request asks for: the first CN in
 * its subject, read from the PEM's DER.
 *
 * @param request - The request as a CSR object carries it: base64 of the PEM.
 * @returns The name, or null when it holds none.
 *
 * @example
 * ```ts
 * csrCommonName_read(csr.spec.request); // 'system:node:solo-compute-1'
 * ```
 */
export function csrCommonName_read(request: string): string | null {
  const pem: string = Buffer.from(request, 'base64').toString('utf-8');
  const der: Buffer = Buffer.from(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''), 'base64');
  const at: number = der.indexOf(CN_OID);
  if (at < 0 || !CN_STRING_TAGS.includes(der.at(at + CN_OID.length) ?? -1)) return null;
  const content: DerContent | null = derLength_read(der, at + CN_OID.length + 1);
  if (content === null || content.start + content.length > der.length) return null;
  return der.subarray(content.start, content.start + content.length).toString('utf-8');
}

/**
 * Whom a request asks for: a serving certificate is asked by the node itself,
 * and names it; a client one is asked by the node bootstrapper and names the
 * node in its subject. Anything else asks for no node.
 *
 * @param csr - The request.
 * @returns `system:node:<name>`, or null.
 */
function csrAsked_read(csr: KubeCsr): string | null {
  const named: string | null = csrCommonName_read(csr.spec.request ?? '');
  if (csr.spec.signerName === SERVING_SIGNER) return named === csr.spec.username ? named : null;
  if (csr.spec.signerName === CLIENT_SIGNER && csr.spec.username === NODE_BOOTSTRAPPER) return named;
  return null;
}

/**
 * The node a pending certificate signing request is for, when it is one a
 * new node asks: its client certificate (asked by the node bootstrapper, for
 * `system:node:<name>`) or its serving one (asked by `system:node:<name>`
 * for itself).
 *
 * @param csr - The request.
 * @returns The node's name, or null when it is anything else or already answered.
 *
 * @example
 * ```ts
 * csrNode_read(csr); // 'solo-compute-1'
 * ```
 */
export function csrNode_read(csr: KubeCsr): string | null {
  const answered: boolean = (csr.status?.conditions ?? []).some((condition): boolean => condition.type === 'Approved' || condition.type === 'Denied');
  const asked: string | null = answered ? null : csrAsked_read(csr);
  return asked?.startsWith(NODE_PREFIX) === true ? asked.slice(NODE_PREFIX.length) : null;
}

/**
 * A signing request approved: its name, and the node it is for.
 *
 * @example
 * const approved: CsrApproved = { csr: 'csr-7xk2p', node: 'solo-compute-1' };
 */
export interface CsrApproved {
  /** The request. */
  readonly csr: string;
  /** Its node. */
  readonly node: string;
}

/**
 * Approves the pending signing requests of the named nodes, and no other's.
 *
 * @param kube - The installed cluster.
 * @param nodes - The batch's hosts' names.
 * @returns The requests approved now.
 * @throws {Error} When the session cannot replace an object on the cluster.
 *
 * @example
 * ```ts
 * const approved: CsrApproved[] = await csrs_approve(kube, new Set(['solo-compute-1']));
 * ```
 */
export async function csrs_approve(kube: KubeApi, nodes: ReadonlySet<string>): Promise<CsrApproved[]> {
  if (kube.json_put === undefined) throw new Error('this session cannot approve a certificate signing request');
  const listed = z.looseObject({ items: z.array(z.unknown()).optional() }).parse(await kube.json_get(CSR_PATH));
  const approved: CsrApproved[] = [];
  for (const item of listed.items ?? []) {
    const read = csrSchema.safeParse(item);
    if (!read.success) continue;
    const csr: KubeCsr = read.data;
    const node: string | null = csrNode_read(csr);
    if (node === null || !nodes.has(node)) continue;
    const conditions = [...(csr.status?.conditions ?? []), { type: 'Approved', status: 'True', reason: 'StratusDayTwoWorker', message: `stratus approved the day-2 worker ${node}`, lastUpdateTime: new Date().toISOString() }];
    await kube.json_put(`${CSR_PATH}/${csr.metadata.name}/approval`, { ...csr, status: { ...csr.status, conditions } });
    approved.push({ csr: csr.metadata.name, node });
  }
  return approved;
}

/**
 * The names a batch's hosts may join under. A node is named as its host
 * says, which on a cloud network is the whole name
 * (`solo-compute-1.privateocp.openshiftvcn.oraclevcn.com`), while the
 * installer's host is known by its first label. The domains taken are those
 * the cluster's own nodes stand in, so no other name is let in.
 *
 * @param kube - The installed cluster.
 * @param hosts - The batch's hosts' names.
 * @returns Each host's name, alone and in each of the nodes' domains.
 *
 * @example
 * ```ts
 * await hostNodes_read(kube, ['solo-compute-1']); // Set { 'solo-compute-1', 'solo-compute-1.sub.vcn.oraclevcn.com' }
 * ```
 */
export async function hostNodes_read(kube: KubeApi, hosts: ReadonlyArray<string>): Promise<Set<string>> {
  const listed = z.looseObject({ items: z.array(nodeSchema).optional() }).safeParse(await kube.json_get('/api/v1/nodes'));
  const standing: string[] = (listed.success ? listed.data.items ?? [] : []).map((node): string => node.metadata?.name ?? '');
  const domains: Set<string> = new Set(standing.filter((name: string): boolean => name.includes('.')).map((name: string): string => name.slice(name.indexOf('.'))));
  return new Set(hosts.flatMap((host: string): string[] => [host, ...[...domains].map((domain: string): string => `${host}${domain}`)]));
}

/**
 * How many of the named nodes are Ready.
 *
 * @param kube - The installed cluster.
 * @param nodes - The names.
 * @returns The count.
 *
 * @example
 * ```ts
 * await nodesReady_count(kube, new Set(['solo-compute-1'])); // 1
 * ```
 */
export async function nodesReady_count(kube: KubeApi, nodes: ReadonlySet<string>): Promise<number> {
  const listed = z.looseObject({ items: z.array(nodeSchema).optional() }).safeParse(await kube.json_get('/api/v1/nodes'));
  const items = listed.success ? listed.data.items ?? [] : [];
  return items.filter((node): boolean => nodes.has(node.metadata?.name ?? '')
    && (node.status?.conditions ?? []).some((condition): boolean => condition.type === 'Ready' && condition.status === 'True')).length;
}

/**
 * What the `workers` step runs over.
 *
 * @example
 * const call: WorkersCall = { name, spec, store, builder, installer, kube_make, log, signal, pollMs: 60_000, hostsWaitMs, installWaitMs, progress_set };
 */
export interface WorkersCall extends BuildCall {
  /** The cluster. */
  readonly name: string;
  /** Its spec: the worker count reached. */
  readonly spec: ClusterSpec;
  /** The clusters. */
  readonly store: ClusterStore;
  /** The cloud's build half. */
  readonly builder: CloudBuilder;
  /** The installer. */
  readonly installer: Installer;
  /** The installed cluster, through its kubeconfig. */
  readonly kube_make: () => KubeApi;
  /** How often a wait asks again, in milliseconds. */
  readonly pollMs: number;
  /** How long the hosts have to register, in milliseconds. */
  readonly hostsWaitMs: number;
  /** How long they then have to join, in milliseconds. */
  readonly installWaitMs: number;
  /** The step's progress: Ready nodes of the batch. */
  readonly progress_set: (current: number, total: number) => void;
}

/**
 * Waits a poll, unless stopped.
 *
 * @param ms - How long.
 * @param signal - Stops it.
 * @returns When the poll is over.
 */
function poll_wait(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve: () => void): void => {
    const timer: ReturnType<typeof setTimeout> = setTimeout(resolve, ms);
    signal.addEventListener('abort', (): void => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

/**
 * The cluster's state, read now.
 *
 * @param call - The step.
 * @returns The record.
 * @throws {Error} When the cluster is gone.
 */
function record_need(call: WorkersCall): ClusterRecord {
  const record: ClusterRecord | null = call.store.record_read(call.name);
  if (record === null) throw new Error(`${call.name}: no such cluster`);
  return record;
}

/**
 * The installed cluster imported at the installer as a day-2 cluster, once, and kept.
 *
 * @param call - The step.
 * @param state - The day-2 state, written as it is made.
 * @returns The day-2 cluster and the version it runs.
 * @throws {Error} When the installer cannot add hosts, or the cluster was never made there.
 */
async function dayTwoCluster_ensure(call: WorkersCall, state: WorkersState): Promise<DayTwoImport> {
  if (state.clusterId !== undefined && state.version !== undefined) return { clusterId: state.clusterId, version: state.version };
  const record: ClusterRecord = record_need(call);
  const clusterId: string | undefined = recordId_read(record, 'clusterId');
  const infraEnvId: string | undefined = recordId_read(record, 'infraEnvId');
  if (call.installer.dayTwo_import === undefined) throw new Error(`the installer ${call.installer.id} cannot add hosts to an installed cluster`);
  if (clusterId === undefined || infraEnvId === undefined) throw new Error('no installer ids recorded: the cluster step is not done');
  const imported = await call.installer.dayTwo_import({ clusterId, infraEnvId }, { name: call.name, baseDomain: record.baseDomain });
  Object.assign(state, { clusterId: imported.clusterId, version: imported.version });
  workersState_write(call.store, call.name, state);
  call.log(`installer: day-2 cluster ${imported.clusterId}, OpenShift ${imported.version}`);
  return imported;
}

/**
 * The day-2 cluster and its infra-env at the installer, made once and kept.
 *
 * @param call - The step.
 * @param state - The day-2 state, written as each is made.
 * @returns Their ids.
 * @throws {Error} When the installer cannot add hosts.
 */
async function dayTwo_ensure(call: WorkersCall, state: WorkersState): Promise<InstallerIds> {
  const made: DayTwoImport = await dayTwoCluster_ensure(call, state);
  if (state.infraEnvId !== undefined) return { clusterId: made.clusterId, infraEnvId: state.infraEnvId };
  if (call.installer.dayTwoEnv_create === undefined) throw new Error(`the installer ${call.installer.id} cannot add hosts to an installed cluster`);
  const infraEnvId: string = await call.installer.dayTwoEnv_create({ clusterId: made.clusterId, name: call.name, version: made.version });
  state.infraEnvId = infraEnvId;
  workersState_write(call.store, call.name, state);
  call.log(`installer: day-2 infra-env ${infraEnvId}`);
  return { clusterId: made.clusterId, infraEnvId };
}

/**
 * The file a batch's image link is kept in, on this host.
 *
 * @param index - The batch, from 0.
 * @returns `workers-iso-link-<n>`.
 */
function batchLink_file(index: number): string {
  return `workers-iso-link-${String(index + 1)}`;
}

/**
 * A batch's image: the day-2 discovery image copied where its machines boot
 * from, behind a link; made again when the link ends within a day. Nothing
 * once the machines are made.
 *
 * @param call - The step.
 * @param state - The day-2 state.
 * @param batch - The batch.
 * @param ids - The day-2 cluster's ids.
 */
async function batchImage_ensure(call: WorkersCall, state: WorkersState, batch: WorkersBatch, ids: InstallerIds): Promise<void> {
  const index: number = state.batches.indexOf(batch);
  if (batch.appliedAt !== undefined) return;
  const linked: boolean = call.store.secret_read(call.name, batchLink_file(index)) !== null;
  if (batch.isoObject !== undefined && linked && Date.parse(batch.isoExpires ?? '') - Date.now() > LINK_MARGIN_MS) return;
  const record: ClusterRecord = record_need(call);
  const image = await call.installer.isoUrl_get(ids);
  const stored = await call.builder.iso_store({ cluster: call.name, url: image.url, region: record.region, compartmentId: record.compartmentId ?? '', object: `${call.name}-workers-${String(index + 1)}.iso` }, call);
  // The link opens the image to anyone holding it: a secret, kept on the host.
  call.store.secret_write(call.name, batchLink_file(index), stored.link);
  Object.assign(batch, { isoObject: stored.object, isoLinkId: stored.linkId, isoExpires: stored.expires });
  workersState_write(call.store, call.name, state);
  call.log(`the day-2 image ${stored.object}, linked until ${stored.expires.slice(0, 10)}`);
}

/**
 * Plans a batch's machines in the cloud's day-2 stack, recording the stack
 * as soon as it is known, and refuses a plan that touches what exists.
 *
 * @param call - The step.
 * @param state - The day-2 state.
 * @param batch - The batch.
 * @returns The plan.
 * @throws {Error} When the cloud cannot add workers, or the plan alters what exists.
 */
async function batchPlan_make(call: WorkersCall, state: WorkersState, batch: WorkersBatch): Promise<InfraPlan> {
  if (call.builder.workersPlan_run === undefined) throw new Error(`the cloud ${call.builder.id} cannot add workers to a cluster`);
  const record: ClusterRecord = record_need(call);
  const clusterStackRef: string | undefined = recordId_read(record, 'stackRef');
  if (clusterStackRef === undefined) throw new Error('no stack recorded: the infra-apply step is not done');
  const index: number = state.batches.indexOf(batch);
  const plan: InfraPlan = await call.builder.workersPlan_run({
    cluster: call.name, region: record.region, compartmentId: record.compartmentId ?? '', spec: call.spec, count: batch.count, batch: index,
    isoLink: call.store.secret_read(call.name, batchLink_file(index)) ?? '', clusterStackRef, ...(batch.stackRef !== undefined ? { stackRef: batch.stackRef } : {}),
  }, call);
  Object.assign(batch, { planRef: plan.ref, ...(plan.stackRef !== undefined ? { stackRef: plan.stackRef } : {}) });
  workersState_write(call.store, call.name, state);
  const counts = plan_count(plan);
  if (planCounts_alter(counts)) throw new Error(`the workers' plan would change existing resources (${planCounts_words(counts)}); nothing was applied`);
  call.log(`workers plan: ${planCounts_words(counts)}`);
  return plan;
}

/**
 * A batch's machines: the cloud's day-2 stack planned and applied once.
 * Billing for them starts here.
 *
 * @param call - The step.
 * @param state - The day-2 state.
 * @param batch - The batch.
 * @throws {Error} When the cloud cannot add workers.
 */
async function batchMachines_ensure(call: WorkersCall, state: WorkersState, batch: WorkersBatch): Promise<void> {
  if (batch.appliedAt !== undefined) return;
  if (call.builder.workersApply_run === undefined) throw new Error(`the cloud ${call.builder.id} cannot add workers to a cluster`);
  const plan: InfraPlan = await batchPlan_make(call, state, batch);
  if (call.signal.aborted || batch.stackRef === undefined) return;
  await call.builder.workersApply_run({ cluster: call.name, region: record_need(call).region, stackRef: batch.stackRef, plan }, call);
  const at: string = new Date().toISOString();
  batch.appliedAt = at;
  workersState_write(call.store, call.name, state);
  call.log(`${String(batch.count)} machine${batch.count === 1 ? '' : 's'} made; billing since ${at.slice(0, 16)}`);
}

/**
 * Takes the hosts the day-2 infra-env registered that no batch holds yet into
 * this one, until it holds as many as it adds.
 *
 * @param state - The day-2 state.
 * @param batch - The batch.
 * @param hosts - The hosts registered.
 * @returns The hosts taken now.
 */
function batchHosts_claim(state: WorkersState, batch: WorkersBatch, hosts: ReadonlyArray<InstallerHost>): InstallerHost[] {
  const held: Set<string> = new Set(state.batches.flatMap((entry: WorkersBatch): string[] => Object.keys(entry.hosts)));
  const taken: InstallerHost[] = [];
  for (const host of hosts) {
    if (Object.keys(batch.hosts).length >= batch.count) break;
    if (held.has(host.id)) continue;
    batch.hosts[host.id] = host.name;
    taken.push(host);
  }
  return taken;
}

/**
 * One look at a batch's hosts: new ones taken in and made workers, those that
 * pass the installer's checks installed, once each.
 *
 * @param call - The step.
 * @param state - The day-2 state.
 * @param batch - The batch.
 * @param ids - The day-2 cluster's ids.
 * @throws {Error} When a host's install failed, or the installer cannot install one.
 */
async function batchHosts_advance(call: WorkersCall, state: WorkersState, batch: WorkersBatch, ids: InstallerIds): Promise<void> {
  const hosts: InstallerHost[] = await call.installer.hosts_list(ids);
  // A host registers under its network address and takes its own name after: the name kept is the one it has now.
  for (const host of hosts) if (host.id in batch.hosts) batch.hosts[host.id] = host.name;
  for (const host of batchHosts_claim(state, batch, hosts)) call.log(`${host.name} registered for the day-2 workers`);
  for (const host of hosts.filter((entry: InstallerHost): boolean => entry.id in batch.hosts && !batch.installing.includes(entry.id))) {
    if (host.failed !== undefined) throw new Error(`${host.name}: its install ended in status ${host.failed}`);
    if (host.role !== 'worker') await call.installer.role_set(ids, host, 'worker');
    if (!host.ready) continue;
    if (call.installer.host_install === undefined) throw new Error(`the installer ${call.installer.id} cannot install a day-2 host`);
    await call.installer.host_install(ids, host);
    batch.installing.push(host.id);
    call.log(`${host.name}: install started`);
  }
  workersState_write(call.store, call.name, state);
}

/**
 * Approves the batch's nodes' pending signing requests, each said and kept.
 *
 * @param call - The step.
 * @param kube - The installed cluster.
 * @param batch - The batch.
 * @param nodes - Its hosts' names.
 */
async function batchCsrs_approve(call: WorkersCall, kube: KubeApi, batch: WorkersBatch, nodes: ReadonlySet<string>): Promise<void> {
  if (nodes.size === 0) return;
  for (const approved of await csrs_approve(kube, nodes)) {
    batch.approved.push(approved.csr);
    call.log(`${approved.node}: certificate request ${approved.csr} approved`);
  }
}

/**
 * Waits for a batch's hosts to register, installs them, approves their nodes'
 * signing requests, and ends when every one is a Ready node.
 *
 * @param call - The step.
 * @param state - The day-2 state.
 * @param batch - The batch.
 * @param ids - The day-2 cluster's ids.
 * @returns The batch's nodes, or null when stopped.
 * @throws {Error} When the hosts do not join in time.
 */
async function batchJoin_wait(call: WorkersCall, state: WorkersState, batch: WorkersBatch, ids: InstallerIds): Promise<string[] | null> {
  const kube: KubeApi = call.kube_make();
  const waitMs: number = call.hostsWaitMs + call.installWaitMs;
  const deadline: number = Date.now() + waitMs;
  let seen: number = -1;
  while (!call.signal.aborted) {
    await batchHosts_advance(call, state, batch, ids);
    const hosts: string[] = Object.values(batch.hosts);
    const nodes: Set<string> = await hostNodes_read(kube, hosts);
    await batchCsrs_approve(call, kube, batch, nodes);
    workersState_write(call.store, call.name, state);
    const ready: number = await nodesReady_count(kube, nodes);
    if (ready !== seen) { call.progress_set(ready, batch.count); seen = ready; }
    if (hosts.length >= batch.count && ready >= batch.count) {
      batch.joinedAt = new Date().toISOString();
      workersState_write(call.store, call.name, state);
      return hosts.sort();
    }
    if (Date.now() >= deadline) throw new Error(`${String(hosts.length)} of ${String(batch.count)} day-2 hosts registered, ${String(ready)} Ready, after ${String(Math.round(waitMs / 60_000))} minutes`);
    await poll_wait(call.pollMs, call.signal);
  }
  return null;
}

/**
 * The workers the spec asks beyond what the cluster has, as a new batch; or
 * why the spec asks fewer.
 *
 * @param call - The step.
 * @param state - The day-2 state, a batch added to it when more are asked.
 * @returns How many workers joined with the install.
 * @throws {Error} When the spec asks fewer workers than the cluster has.
 */
function batchNeed_add(call: WorkersCall, state: WorkersState): number {
  const installed: number = workersInstalled_read(record_need(call), call.spec);
  const had: number = installed + workersAdded_count(state);
  const goal: number = call.spec.workers.count;
  if (goal < had) throw new Error(`the spec asks for ${String(goal)} workers and the cluster has ${String(had)}: stratus only adds workers, it never removes them`);
  if (goal > had) {
    state.batches.push({ count: goal - had, hosts: {}, installing: [], approved: [] });
    workersState_write(call.store, call.name, state);
    call.log(`${String(goal - had)} day-2 worker${goal - had === 1 ? '' : 's'} to add (${String(had)} now)`);
  }
  return installed;
}

/**
 * The `workers` step: the spec's worker count reached by day-2 workers, batch
 * by batch, each repeating nothing a pass before it did.
 *
 * @param call - The step.
 * @returns The step's note.
 *
 * @example
 * ```ts
 * const note: string = await workersStep_run(call);
 * ```
 */
export async function workersStep_run(call: WorkersCall): Promise<string> {
  const state: WorkersState = workersState_read(call.store, call.name);
  const installed: number = batchNeed_add(call, state);
  const open: WorkersBatch[] = state.batches.filter((batch: WorkersBatch): boolean => batch.joinedAt === undefined);
  const total: string = String(installed + workersAdded_count(state));
  if (open.length === 0) {
    const added: number = workersAdded_count(state);
    return added === 0 ? `no day-2 workers: ${String(installed)} installed with the cluster` : `${total} workers: ${String(added)} joined after the install`;
  }
  const ids: InstallerIds = await dayTwo_ensure(call, state);
  const joined: string[] = [];
  for (const batch of open) {
    await batchImage_ensure(call, state, batch, ids);
    await batchMachines_ensure(call, state, batch);
    if (call.signal.aborted) return 'stopped while adding workers';
    const nodes: string[] | null = await batchJoin_wait(call, state, batch, ids);
    if (nodes === null) return 'stopped while the workers join';
    joined.push(...nodes);
  }
  return `${total} workers: ${joined.join(', ')} joined`;
}
