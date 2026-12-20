/**
 * @file OCI's build half: Terraform in Resource Manager (docs/stratus.adoc, D3).
 *
 * The stack is Oracle's own `oci-openshift` `create-cluster` release zip,
 * pinned by its digest, uploaded as a Resource Manager stack. A plan is a plan
 * job read back as JSON. Every wait polls the job and streams its log to the step's; a stop
 * asks Resource Manager to cancel the job without forcing it, and waits for
 * Terraform to finish its current operation.
 *
 * A new cluster's build, as `harbor-oci` proved it: preflight reads the
 * credential, the compartment, the attribution tag, the room per availability
 * domain, the load balancers free, the zone's delegation and the SSH key; the
 * discovery image is copied through this host into a private bucket and
 * linked for a week (the link is a secret); a new stack's variables come from
 * the spec (`stackVars.ts`); the apply's outputs give the load balancers'
 * addresses and the platform manifest; the three A records are replaced in
 * the zone. The cluster's stack makes the control plane alone (its compute
 * count 0), whatever its count; every worker joins after the install, through
 * Oracle's `add-nodes` stack (`workers.ts`).
 *
 * @module
 */
import { createHash } from 'node:crypto';
import { jobLogLine_keep } from './jobLog.js';
import { sshKeyFips_check, type ClusterSpec } from '../../cluster/spec.js';
import { jobWait_text, teardownStep_run, type BuildCall, type CloudBuilder, type FilesPlaceRequest, type InfraOutputs, type InfraPlan, type ModulePlanRequest, type ModuleStackRead, type PlaceAnswer, type PreflightCheck, type RecordUpsertRequest, type ShellSession, type ShellSessionRequest, type StackModule, type TeardownCall, type TeardownRequest, type IsoStoreRequest, type IsoStored, type WorkersApplyRequest, type WorkersPlanRequest } from '../builder.js';
import { filesModule_digest, filesModule_zip, filesVariables_build, mountVariables_build } from './modules/files.js';
import { netModule_digest, netModule_zip, netVariables_build } from './modules/net.js';
import { moduleInputs_raise, VM_SHAPE, vmDataVariables_build, vmMachineVariables_build, vmModule_digest, vmModule_zip } from './modules/vm.js';
import { Readable } from 'node:stream';
import { planRows_read } from './planRead.js';
import type { OciBuildApi } from './buildApi.js';
import { notFound } from './errors.js';
import { familyShape_resolve, stackSpec_derive, stackVariables_build } from './stackVars.js';
import { addNodesZip_fetch, workersApply_oci, workersPlan_oci, workersStacks_drop, type WorkersOci } from './workers.js';
import { CLUSTER_TAG } from '../../cluster/state.js';
import type { CloudDriver } from '../driver.js';
import { transfer_watch, transferSay_make } from '../transfer.js';
import { specFit_read } from '../../cluster/sizing.js';
import type { RmApi, RmJobRecord, RmOperation, RmStackRecord } from './rmApi.js';
import type { OciKeepApi } from './keepApi.js';

/** The stack release stratus builds with: Oracle's zip of `create-cluster`, pinned. */
export const STACK_RELEASE = {
  version: 'v1.6.1',
  url: 'https://github.com/oracle-quickstart/oci-openshift/releases/download/v1.6.1/create-cluster-v1.6.1.zip',
  sha256: 'a4c8a52dcc4ffc030e90b94e90553cc9294fbb87ed66fb6ac6fae2c573b14c8b',
} as const;

/** The freeform tag a cluster's stack carries, so a fresh bastion finds it (D4). */
export { CLUSTER_TAG };

/** A module stratus keeps as Terraform of its own: its stack's zip, and how its stack is called and described. */
interface ModuleEntry {
  /** The module's zip. */
  readonly zip: () => Buffer;
  /** Which release of it a stack runs. */
  readonly digest: () => string;
  /** What its stack is called after its owner (`<owner> · its data`). */
  readonly called: string;
  /** Its stack's description. */
  readonly description: (owner: string) => string;
  /** Its stack's variables, from the plan's request. */
  readonly variables: (request: ModulePlanRequest) => Record<string, string>;
}

/**
 * A cluster's file-store module as the table holds it: the kept file system's, or its mount's.
 *
 * @param which - The file system's module or the mount's.
 * @returns Its entry.
 */
function filesModule_entry(which: 'files' | 'mount'): ModuleEntry {
  const variables_build: typeof filesVariables_build = which === 'files' ? filesVariables_build : mountVariables_build;
  const zip_make = (): Buffer => filesModule_zip(which);
  const digest_make = (): string => filesModule_digest(which);
  const description_make = (owner: string): string => (which === 'files'
    ? `The cluster ${owner}'s file system, its ChRIS file store: kept when the cluster goes.`
    : `The cluster ${owner}'s mount target, NFS rules, export and file-storage policy.`);
  const request_lower = (request: ModulePlanRequest): Record<string, string> => variables_build({ name: request.owner.name, region: request.region, compartmentId: request.placeId, inputs: request.inputs });
  return { zip: zip_make, digest: digest_make, called: which === 'files' ? 'its file system' : 'its file mount', description: description_make, variables: request_lower };
}

/** The modules stratus keeps as Terraform of its own, each its stack's zip and how its stack is called. */
const MODULES: Readonly<Record<StackModule, ModuleEntry>> = {
  net: {
    zip: netModule_zip, digest: netModule_digest, called: 'a network',
    description: (owner: string): string => `The network ${owner}: its VCN, gateway, subnet and bastion.`,
    variables: (request: ModulePlanRequest): Record<string, string> => netVariables_build({ name: request.owner.name, cidr: request.inputs['cidr'] ?? '', region: request.region, compartmentId: request.placeId, clientCidr: request.inputs['clientCidr'] ?? '' }),
  },
  vmData: {
    zip: (): Buffer => vmModule_zip('data'), digest: (): string => vmModule_digest('data'), called: 'its data',
    description: (owner: string): string => `The VM ${owner}'s data: its volume, backups and reserved address, kept when the machine goes.`,
    variables: (request: ModulePlanRequest): Record<string, string> => vmDataVariables_build({ name: request.owner.name, region: request.region, compartmentId: request.placeId, data: request.inputs['data'] ?? '', backup: request.inputs['dataBackup'] ?? 'none' }),
  },
  vmMachine: {
    zip: (): Buffer => vmModule_zip('machine'), digest: (): string => vmModule_digest('machine'), called: 'its machine',
    description: (owner: string): string => `The VM ${owner}'s machine: its instance, boot disk, security group and the data volume's attachment.`,
    variables: (request: ModulePlanRequest): Record<string, string> => vmMachineVariables_build({ name: request.owner.name, region: request.region, compartmentId: request.placeId, inputs: request.inputs }),
  },
  clusterFiles: filesModule_entry('files'),
  clusterMount: filesModule_entry('mount'),
};

/** How long a discovery image's link lasts, in days. */
const ISO_LINK_DAYS: number = 7;

/** The job states that will not change again. */
const JOB_OVER: ReadonlyArray<string> = ['SUCCEEDED', 'FAILED', 'CANCELED'];

/** How the OCI builder is made. */
export interface OciBuilderOptions {
  /** Resource Manager in a region. */
  readonly rm: (region: string) => RmApi;
  /** The stack's zip, as fetched; `fetch` of {@link STACK_RELEASE} when absent. */
  readonly zip_fetch?: () => Promise<Buffer>;
  /** How often a job is asked again, in milliseconds. */
  readonly pollMs?: number;
  /** How long a call may answer not found for something just made before the step fails; ten minutes when absent. */
  readonly visibleWaitMs?: number;
  /** The build's other OCI calls in a region; absent, only stack reads and re-plans work. */
  readonly api?: (region: string) => OciBuildApi;
  /** What the tenancy keeps for stratus (its vault) in a region; absent, nothing is kept in the tenancy. */
  readonly keep?: (region: string) => OciKeepApi;
  /** The read driver, for the fit per availability domain. */
  readonly driver?: CloudDriver;
  /** The nodes' SSH public key, read on the host, or null when there is none. */
  readonly sshPublicKey?: () => string | null;
  /** The file {@link sshPublicKey} reads, named when it is missing so the operator knows where the key belongs. */
  readonly sshKeyPath?: string;
  /** A zone's name servers from a resolver outside the tenancy. */
  readonly nameservers_resolve?: (zone: string) => Promise<string[]>;
  /** Fetches the discovery image: its bytes as a stream, and their length when known. */
  readonly iso_fetch?: (url: string) => Promise<{ body: Readable; length?: number }>;
  /** The bucket the discovery images live in. */
  readonly bucket?: string;
  /** The `add-nodes` stack's zip, as fetched; `fetch` of its pinned release when absent. */
  readonly addNodesZip_fetch?: () => Promise<Buffer>;
}

/** The bucket the discovery images live in, one object per cluster. */
export const ISO_BUCKET: string = 'stratus-iso';

/**
 * Says where the nodes' SSH public key belongs when it is missing, so the operator can put it there.
 *
 * @param path - The file stratus reads it from, when known.
 * @returns The line, naming the file and what it takes.
 *
 * @example
 * ```ts
 * sshKeyMissing_describe('/var/lib/porter/creds/ab12/ssh/nodes.pub');
 * // 'no public key at /var/lib/porter/creds/ab12/ssh/nodes.pub: put there the OpenSSH public key (one line, as ssh-ed25519 …; RSA or ECDSA for a FIPS cluster) the cluster's nodes will trust'
 * ```
 */
export function sshKeyMissing_describe(path: string | undefined): string {
  const where: string = path === undefined ? 'on the host' : `at ${path}`;
  return `no public key ${where}: put there the OpenSSH public key (one line, as ssh-ed25519 …; RSA or ECDSA for a FIPS cluster) the cluster's nodes will trust`;
}

/**
 * Fetches a discovery image as a stream.
 *
 * @param url - Its address.
 * @returns Its bytes and their length.
 */
export async function iso_fetch(url: string): Promise<{ body: Readable; length?: number }> {
  const response: Response = await fetch(url, { redirect: 'follow' });
  if (!response.ok || response.body === null) throw new Error(`the discovery image: HTTP ${response.status}`);
  const length: number = Number(response.headers.get('content-length') ?? NaN);
  return { body: Readable.from(response.body as AsyncIterable<Uint8Array>), ...(Number.isFinite(length) ? { length } : {}) };
}

/**
 * Fetches the pinned stack zip and checks its digest.
 *
 * @returns The zip.
 * @throws Error - When the download fails or the digest is not the pinned one.
 */
export async function stackZip_fetch(): Promise<Buffer> {
  const response: Response = await fetch(STACK_RELEASE.url);
  if (!response.ok) throw new Error(`stack ${STACK_RELEASE.version}: HTTP ${response.status} from ${STACK_RELEASE.url}`);
  const zip: Buffer = Buffer.from(await response.arrayBuffer());
  return stackZip_check(zip);
}

/**
 * Checks a zip against the pinned digest.
 *
 * @param zip - The zip.
 * @returns It, when it is the pinned one.
 * @throws Error - When it is not.
 */
export function stackZip_check(zip: Buffer): Buffer {
  const digest: string = createHash('sha256').update(zip).digest('hex');
  if (digest !== STACK_RELEASE.sha256) throw new Error(`stack ${STACK_RELEASE.version}: sha256 ${digest} is not the pinned ${STACK_RELEASE.sha256}`);
  return zip;
}

/**
 * Waits a poll, unless stopped.
 *
 * @param ms - How long.
 * @param signal - Stops it.
 */
function poll_wait(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve: () => void): void => {
    const timer: ReturnType<typeof setTimeout> = setTimeout(resolve, ms);
    signal.addEventListener('abort', (): void => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

/** The tag namespace the stack attributes what it makes with: one per tenancy. */
export const TAG_NAMESPACE: string = 'openshift-tags';

/** The compartment every built cluster's own compartment sits in, under the tenancy root. */
export const CLUSTERS_COMPARTMENT: string = 'clusters';

/** How far a job's log has been passed on: how many lines, and the last one kept. */
interface LogFollowed {
  /** How many of the log's lines were read. */
  readonly shown: number;
  /** The last line passed on, or null before any. */
  readonly last: string | null;
}

/** OCI's build half, over Resource Manager. */
export class OciBuilder implements CloudBuilder {
  readonly id: string = 'oci';
  private zip: Buffer | null = null;
  private addNodesZip: Buffer | null = null;

  constructor(private readonly options: OciBuilderOptions) {}

  /** The stack's zip, fetched once. */
  private async zip_get(): Promise<Buffer> {
    if (this.zip === null) this.zip = await (this.options.zip_fetch ?? stackZip_fetch)();
    return this.zip;
  }

  /**
   * Runs a job to its end: its log streamed to the step's, a stop passed on
   * as a cancel that is never forced.
   *
   * @param rm - Resource Manager.
   * @param stackId - The stack.
   * @param operation - What the job does.
   * @param name - What the job is called.
   * @param call - The step's log and stop.
   * @returns The job at its end.
   * @throws Error - When it failed or was cancelled.
   */
  async job_run(rm: RmApi, stackId: string, operation: RmOperation, name: string, call: BuildCall): Promise<RmJobRecord> {
    let job: RmJobRecord = await rm.job_create(stackId, operation, name);
    call.log(`Resource Manager ${operation.kind} job ${job.id}`);
    let followed: LogFollowed = { shown: 0, last: null };
    let cancelAsked: boolean = false;
    for (;;) {
      if (call.signal.aborted && !cancelAsked) {
        cancelAsked = true;
        call.log(`asking Resource Manager to cancel ${job.id}; Terraform finishes its current operation first`);
        await rm.job_cancel(job.id);
      }
      job = await rm.job_get(job.id);
      followed = await this.log_follow(rm, job.id, followed, call);
      if (JOB_OVER.includes(job.state)) break;
      // Between log lines, what the job is doing now: a destroy that logs nothing for minutes still says it runs.
      call.wait_say?.(jobWait_text(operation.kind, job.state, followed.last));
      await poll_wait(this.options.pollMs ?? 10_000, call.signal);
    }
    if (job.state !== 'SUCCEEDED') throw new Error(`Resource Manager ${operation.kind} job ${job.id}: ${job.state}${job.failure !== undefined ? `: ${job.failure}` : ''}`);
    return job;
  }

  /**
   * Passes on the lines of a job's log not yet shown. A log read while the
   * job writes it can fail (Resource Manager pages a log that grows); the
   * log is only ever shown, so a failed read is skipped and read again on
   * the next poll, never the job's failure.
   *
   * @param rm - Resource Manager.
   * @param jobId - The job.
   * @param followed - How many lines were passed on already, and the last one kept.
   * @param call - The step's log.
   * @returns How many lines have been passed on now, and the last one kept.
   */
  private async log_follow(rm: RmApi, jobId: string, followed: LogFollowed, call: BuildCall): Promise<LogFollowed> {
    let lines: string[];
    try {
      lines = await rm.jobLog_read(jobId);
    } catch {
      return followed;
    }
    let last: string | null = followed.last;
    for (const line of lines.slice(followed.shown)) {
      // What every Terraform run says (its set-up, each resource refreshed) is left in Resource Manager; what this job does is passed on.
      const kept: string | null = jobLogLine_keep(line);
      if (kept !== null) { call.log(kept); last = kept; }
    }
    return { shown: Math.max(followed.shown, lines.length), last };
  }

  /**
   * A stack found in the tenancy, read back: its state, its compartment, and
   * the zone and spec its variables say.
   *
   * @param stackId - The stack.
   * @param region - Its region.
   * @returns What it says.
   */
  async stack_describe(stackId: string, region: string): Promise<{ state: string; compartmentId: string; baseDomain: string | null; spec: ClusterSpec | null }> {
    const stack: RmStackRecord = await this.options.rm(region).stack_get(stackId);
    const read = stackSpec_derive(stack.variables);
    return { state: stack.state.toLowerCase(), compartmentId: stack.compartmentId, baseDomain: read.baseDomain, spec: read.spec };
  }

  /**
   * The build's other calls in a region.
   *
   * @param region - The region.
   * @returns The calls.
   * @throws Error - When the builder was made without them.
   */
  private api_resolve(region: string): OciBuildApi {
    if (this.options.api === undefined) throw new Error('this builder can only read stacks and plan them again');
    return this.options.api(region);
  }

  async zones_list(region: string): Promise<string[]> {
    return await this.api_resolve(region).zoneNames_list();
  }

  /**
   * The cluster's compartment, `clusters/<name>` under the tenancy root.
   * Compartments are free; making one is still a change to the tenancy, so
   * it runs in the build (the `tasks` tier), never at `cluster new`.
   *
   * @param request - The cluster, and the region its calls go through.
   * @param call - The step's log and stop.
   * @returns The compartment's id, and whether this call made it.
   */
  async compartment_ensure(request: { cluster: string; region: string }, call: BuildCall): Promise<{ id: string; made: boolean }> {
    const api: OciBuildApi = this.api_resolve(request.region);
    const tenancy = await api.tenancy_get();
    const parent = await api.compartmentChild_ensure(tenancy.id, CLUSTERS_COMPARTMENT, 'The OpenShift clusters stratus builds, one compartment each', { 'mise-role': 'clusters' });
    call.log(parent.made ? `made the compartment ${CLUSTERS_COMPARTMENT} under ${tenancy.name}` : `${CLUSTERS_COMPARTMENT} is there`);
    await this.compartment_awaitActive(api, parent.id, call);
    // A compartment just made may answer not found for a while, even after it reads ACTIVE.
    const own = await this.notFound_outwait(() => api.compartmentChild_ensure(parent.id, request.cluster, `The OpenShift cluster ${request.cluster}`, { 'mise-cluster': request.cluster }), `${CLUSTERS_COMPARTMENT} is not yet usable`, call);
    call.log(own.made ? `made the compartment ${CLUSTERS_COMPARTMENT}/${request.cluster}` : `${CLUSTERS_COMPARTMENT}/${request.cluster} is there`);
    await this.compartment_awaitActive(api, own.id, call);
    return own;
  }

  /**
   * The `clusters` compartment under the tenancy root, where a cluster's kept
   * file system lives: beside the cluster's own compartment, which its
   * teardown removes.
   *
   * @param request - The region its calls go through.
   * @param call - The step's log and stop.
   * @returns The compartment's id.
   *
   * @example
   * const placeId: string = await builder.filesPlace_resolve({ region: 'us-ashburn-1' }, call);
   */
  async filesPlace_resolve(request: FilesPlaceRequest, call: BuildCall): Promise<string> {
    const api: OciBuildApi = this.api_resolve(request.region);
    const tenancy = await api.tenancy_get();
    const parent = await api.compartmentChild_ensure(tenancy.id, CLUSTERS_COMPARTMENT, 'The OpenShift clusters stratus builds, one compartment each', { 'mise-role': 'clusters' });
    await this.compartment_awaitActive(api, parent.id, call);
    return parent.id;
  }

  /**
   * Runs a call again while the cloud answers not found, for a bounded time:
   * what was just made is not at once visible everywhere.
   *
   * @param run - The call.
   * @param waiting - What the log says while it waits.
   * @param call - The step's log and stop.
   * @returns What the call answered.
   */
  private async notFound_outwait<T>(run: () => Promise<T>, waiting: string, call: BuildCall): Promise<T> {
    const pollMs: number = this.options.pollMs ?? 10_000;
    const until: number = Date.now() + (this.options.visibleWaitMs ?? 600_000);
    for (;;) {
      try {
        return await run();
      } catch (error: unknown) {
        if (!notFound(error) || Date.now() >= until || call.signal.aborted) throw error;
        call.log(`${waiting}; waiting`);
        await poll_wait(pollMs, call.signal);
      }
    }
  }

  /**
   * Waits until a compartment is active: a new one takes a moment to be usable.
   *
   * @param api - The build calls.
   * @param id - The compartment.
   * @param call - The step's log and stop.
   */
  private async compartment_awaitActive(api: OciBuildApi, id: string, call: BuildCall): Promise<void> {
    for (;;) {
      const state: string = await this.notFound_outwait(() => api.compartmentState_get(id), `${id} is not yet found`, call);
      if (state === 'ACTIVE') return;
      if (call.signal.aborted) throw new Error(`stopped while ${id} was ${state}`);
      call.log(`compartment ${state.toLowerCase()}; waiting`);
      await poll_wait(this.options.pollMs ?? 5000, call.signal);
    }
  }

  async preflight(request: { cluster: string; spec: ClusterSpec; region: string; baseDomain: string; compartmentId: string }, call: BuildCall): Promise<PreflightCheck[]> {
    const api: OciBuildApi = this.api_resolve(request.region);
    const checks: PreflightCheck[] = [];
    const check = async (name: string, run: () => Promise<{ ok: boolean; note: string }>): Promise<void> => {
      let result: { ok: boolean; note: string };
      try { result = await run(); } catch (error: unknown) { result = { ok: false, note: error instanceof Error ? error.message : String(error) }; }
      checks.push({ name, ...result });
      call.log(`${result.ok ? 'ok' : 'NO'}  ${name}: ${result.note}`);
    };
    await check('credential', async () => { const tenancy = await api.tenancy_get(); return { ok: true, note: `the API key works for ${tenancy.name}` }; });
    await check('compartment', async () => {
      if (request.compartmentId === '') return { ok: false, note: 'none set: name one with cluster new --compartment <ocid>' };
      const state: string = await api.compartmentState_get(request.compartmentId);
      return { ok: state.toUpperCase() === 'ACTIVE', note: state.toLowerCase() };
    });
    await check('attribution tag', async () => {
      const home: string | null = await api.tagNamespaceCompartment_find(TAG_NAMESPACE);
      const ok: boolean = home !== null && await api.tag_exists(home, TAG_NAMESPACE, 'openshift-resource');
      return { ok, note: ok ? `${TAG_NAMESPACE}.openshift-resource exists${home === request.compartmentId ? '' : ', shared from another compartment'}` : `${TAG_NAMESPACE}.openshift-resource is missing in the tenancy` };
    });
    await check('spec', async () => {
      familyShape_resolve(request.spec.family);
      const later: string = request.spec.workers.count > 0 ? `, then ${String(request.spec.workers.count)} day-2 workers` : '';
      return { ok: true, note: `${request.spec.family}: the install makes the ${String(request.spec.controlPlane.count)}-node control plane${later}` };
    });
    await check('room', async () => {
      if (this.options.driver === undefined) return { ok: false, note: 'no cloud driver here to read the limits' };
      const fits = await specFit_read(this.options.driver, request.region, request.cluster, request.spec);
      const short = fits.filter((fit): boolean => fit.fits !== true);
      return { ok: short.length === 0, note: short.length === 0 ? `fits all ${fits.length} availability domains` : `does not fit, or the limits are unknown, in ${short.map((fit) => fit.zone).join(', ')}` };
    });
    await check('load balancers', async () => {
      const free: number | null = await api.limitFree_get('load-balancer', 'lb-flexible-count');
      return { ok: free !== null && free >= 3, note: `3 needed, ${free ?? 'unknown'} free` };
    });
    await check('zone', async () => {
      const zoneHome: string | null = await api.zoneCompartment_find(request.baseDomain);
      if (zoneHome === null) return { ok: false, note: `no zone ${request.baseDomain} in the tenancy` };
      const served: string[] = await api.zoneNameservers_get(request.baseDomain, zoneHome);
      const resolved: string[] = this.options.nameservers_resolve === undefined ? [] : (await this.options.nameservers_resolve(request.baseDomain)).map((name: string): string => name.replace(/\.$/, '')).sort();
      const same: boolean = served.length > 0 && JSON.stringify(served) === JSON.stringify(resolved);
      return { ok: same, note: same ? `${request.baseDomain} is delegated to OCI's name servers` : `${request.baseDomain} is not delegated to OCI: OCI's name servers are ${served.join(' ') || 'none'}, public DNS names ${resolved.join(' ') || 'none'}` };
    });
    await check('SSH key', async () => {
      const key: string | null = this.options.sshPublicKey?.() ?? null;
      if (key === null || key.trim() === '') return { ok: false, note: sshKeyMissing_describe(this.options.sshKeyPath) };
      // FIPS allows RSA and ECDSA keys only: Red Hat refuses any other at install, after the machines bill.
      const refused: string | null = request.spec.fips ? sshKeyFips_check(key) : null;
      const where: string = this.options.sshKeyPath === undefined ? '' : ` (${this.options.sshKeyPath})`;
      return refused === null ? { ok: true, note: 'present' } : { ok: false, note: `${refused}${where}` };
    });
    return checks;
  }

  async iso_store(request: IsoStoreRequest, call: BuildCall): Promise<IsoStored> {
    const api: OciBuildApi = this.api_resolve(request.region);
    const bucket: string = this.options.bucket ?? ISO_BUCKET;
    const object: string = request.object ?? `${request.cluster}-discovery.iso`;
    await api.bucket_ensure(bucket, request.compartmentId);
    // A bucket just made may refuse an object as not found for a while; the image is a stream, so each try fetches it again.
    await this.notFound_outwait(async (): Promise<void> => {
      const image = await (this.options.iso_fetch ?? iso_fetch)(request.url);
      call.log(`copying the discovery image into ${bucket}/${object}${image.length !== undefined ? ` (${Math.round(image.length / 1_048_576)} MiB)` : ''}`);
      // A gigabyte at a few hundred KB/s takes an hour: the transfer says how far it has come, so the step is never silent.
      await api.object_put(bucket, object, transfer_watch(image.body, image.length ?? null, transferSay_make(call)), image.length);
    }, `${bucket} is not yet usable`, call);
    const expires: Date = new Date(Date.now() + ISO_LINK_DAYS * 24 * 3600 * 1000);
    const link = await api.link_create(bucket, object, `${object}-link`, expires);
    call.log(`linked until ${expires.toISOString().slice(0, 10)}`);
    return { object, expires: expires.toISOString(), link: link.url, linkId: link.id };
  }

  async infra_plan(request: { cluster: string; spec: ClusterSpec; region: string; isoObject: string; stackRef?: string; compartmentId?: string; baseDomain?: string; isoLink?: string }, call: BuildCall): Promise<InfraPlan> {
    const rm: RmApi = this.options.rm(request.region);
    let stackRef: string | undefined = request.stackRef;
    let made: string | undefined;
    if (stackRef === undefined) {
      if (request.compartmentId === undefined || request.baseDomain === undefined || request.isoLink === undefined || request.isoLink === '') throw new Error('a new stack needs the compartment, the zone and the image\'s link');
      const sshPublicKey: string | null = this.options.sshPublicKey?.() ?? null;
      if (sshPublicKey === null) throw new Error(`SSH key: ${sshKeyMissing_describe(this.options.sshKeyPath)}`);
      const api: OciBuildApi = this.api_resolve(request.region);
      const tenancyId: string = (await api.tenancy_get()).id;
      const tagHome: string | null = await api.tagNamespaceCompartment_find(TAG_NAMESPACE);
      const variables: Record<string, string> = stackVariables_build({
        cluster: request.cluster, spec: request.spec, tenancyId, compartmentId: request.compartmentId, region: request.region,
        ...(tagHome !== null ? { tagNamespaceCompartmentId: tagHome } : {}),
        baseDomain: request.baseDomain, isoLink: request.isoLink, sshPublicKey: sshPublicKey.trim(),
      });
      const stack = await rm.stack_create({
        compartmentId: request.compartmentId,
        displayName: `${request.cluster} · an OpenShift cluster`,
        description: `The ${request.cluster} cluster's infrastructure, oci-openshift ${STACK_RELEASE.version}, built by stratus.`,
        zipBase64: (await this.zip_get()).toString('base64'),
        variables,
        tags: { [CLUSTER_TAG]: request.cluster },
      });
      call.log(`stack ${stack.id} made in ${request.compartmentId}`);
      stackRef = stack.id;
      made = stack.id;
    }
    const job: RmJobRecord = await this.job_run(rm, stackRef, { kind: 'plan' }, `${request.cluster}: plan`, call);
    return { ref: job.id, rows: planRows_read(await rm.jobPlan_read(job.id)), ...(made !== undefined ? { stackRef: made } : {}) };
  }

  async infra_apply(request: { cluster: string; plan: InfraPlan; region: string; stackRef?: string }, call: BuildCall): Promise<InfraOutputs> {
    const stackRef: string | undefined = request.stackRef ?? request.plan.stackRef;
    if (stackRef === undefined) throw new Error('no stack to apply in');
    const rm: RmApi = this.options.rm(request.region);
    const job: RmJobRecord = await this.job_run(rm, stackRef, { kind: 'apply', planJobId: request.plan.ref }, `${request.cluster}: apply`, call);
    const outputs: Record<string, string> = await rm.jobOutputs_read(job.id);
    const need = (key: string): string => {
      const value: string | undefined = outputs[key];
      if (value === undefined || value === '') throw new Error(`the apply left no ${key}`);
      return value;
    };
    return {
      stackRef,
      apiIp: need('open_shift_api_lb_addr'),
      apiIntIp: need('open_shift_api_int_lb_addr'),
      appsIp: need('open_shift_apps_lb_addr'),
      manifests: [{ name: 'oci-dynamic-custom-manifest.yml', content: need('dynamic_custom_manifest') }],
    };
  }

  async dns_upsert(request: { cluster: string; baseDomain: string; outputs: InfraOutputs; compartmentId: string; region: string }, call: BuildCall): Promise<string[]> {
    const api: OciBuildApi = this.api_resolve(request.region);
    const cluster: string = `${request.cluster}.${request.baseDomain}`;
    const records: Array<[string, string]> = [[`api.${cluster}`, request.outputs.apiIp], [`api-int.${cluster}`, request.outputs.apiIntIp], [`*.apps.${cluster}`, request.outputs.appsIp]];
    // The zone is shared and lives where it was made, not in the cluster's own compartment.
    const zoneHome: string = (await api.zoneCompartment_find(request.baseDomain)) ?? request.compartmentId;
    for (const [name, address] of records) {
      await api.record_upsert(request.baseDomain, name, address, zoneHome);
      call.log(`${name} -> ${address}`);
    }
    return records.map(([name]: [string, string]): string => name);
  }

  async record_upsert(request: RecordUpsertRequest, call: BuildCall): Promise<void> {
    const api: OciBuildApi = this.api_resolve(request.region);
    const zoneHome: string = (await api.zoneCompartment_find(request.baseDomain)) ?? request.compartmentId;
    await api.record_upsert(request.baseDomain, request.name, request.address, zoneHome);
    call.log(`${request.name} -> ${request.address}`);
  }

  /**
   * The day-2 calls in a region: Resource Manager, the build calls, the pinned `add-nodes` zip.
   *
   * @param region - The region.
   * @returns The calls.
   */
  private workersOci_make(region: string): WorkersOci {
    return {
      rm: this.options.rm(region), api: this.api_resolve(region), tagNamespace: TAG_NAMESPACE,
      zip_read: async (): Promise<Buffer> => {
        if (this.addNodesZip === null) this.addNodesZip = await (this.options.addNodesZip_fetch ?? addNodesZip_fetch)();
        return this.addNodesZip;
      },
      job_run: (rm: RmApi, stackId: string, operation: RmOperation, name: string, call: BuildCall): Promise<RmJobRecord> => this.job_run(rm, stackId, operation, name, call),
    };
  }

  async workersPlan_run(request: WorkersPlanRequest, call: BuildCall): Promise<InfraPlan> {
    return workersPlan_oci(this.workersOci_make(request.region), request, call);
  }

  async workersApply_run(request: WorkersApplyRequest, call: BuildCall): Promise<void> {
    await workersApply_oci(this.workersOci_make(request.region), request, call);
  }

  async stackResources_count(request: { region: string; stackRef: string }): Promise<number> {
    return this.options.rm(request.region).stackResources_count(request.stackRef);
  }

  /**
   * Removes a cluster's discovery images and their links: the install's, and each batch of day-2 workers'.
   *
   * @param api - The build calls.
   * @param bucket - The images' bucket.
   * @param request - The teardown.
   * @returns What went, or null when there was none.
   */
  private async images_drop(api: OciBuildApi, bucket: string, request: TeardownRequest): Promise<string | null> {
    if (request.isoObject === undefined && request.isoLinkId !== undefined) await api.link_delete(bucket, request.isoLinkId);
    const images = [...(request.isoObject !== undefined ? [{ object: request.isoObject, linkId: request.isoLinkId }] : []), ...(request.workerImages ?? [])];
    for (const image of images) {
      if (image.linkId !== undefined) await api.link_delete(bucket, image.linkId);
      await api.object_delete(bucket, image.object);
    }
    if (images.length === 0) return null;
    return images.length === 1 ? `the image ${images[0]?.object ?? ''} and its link` : `the images ${images.map((image): string => image.object).join(', ')} and their links`;
  }

  async teardown_run(request: TeardownRequest, call: TeardownCall): Promise<string[]> {
    const api: OciBuildApi = this.api_resolve(request.region);
    const gone: string[] = [];
    const went = (what: string | null): void => { if (what !== null) gone.push(what); };
    // Each removal is a step of the teardown, kept on the record as it begins and ends (TEARDOWN_STEPS, in this order).
    // The day-2 workers first: their machines stand in the cluster's subnet, their backends in its load balancers.
    went(await teardownStep_run(call, 'workers', (): Promise<string | null> => workersStacks_drop(this.workersOci_make(request.region), { cluster: request.cluster, compartmentId: request.compartmentId, stackRefs: request.workerStackRefs ?? [] }, call)));
    went(await teardownStep_run(call, 'destroy', async (): Promise<string | null> => {
      if (request.stackRef === undefined) return null;
      await this.job_run(this.options.rm(request.region), request.stackRef, { kind: 'destroy' }, `${request.cluster}: destroy`, call);
      return `the stack's resources (${request.stackRef})`;
    }));
    const cluster: string = `${request.cluster}.${request.baseDomain}`;
    went(await teardownStep_run(call, 'dns', async (): Promise<string | null> => {
      if (request.baseDomain === '') {
        call.log('no DNS zone known: no records to remove');
        return null;
      }
      const zoneHome: string = (await api.zoneCompartment_find(request.baseDomain)) ?? request.compartmentId;
      const names: string[] = [`api.${cluster}`, `api-int.${cluster}`, `*.apps.${cluster}`, ...request.zoneRecords ?? []];
      for (const name of names) {
        await api.record_delete(request.baseDomain, name, zoneHome);
        call.log(`record ${name} removed`);
      }
      return `${String(names.length)} DNS records`;
    }));
    const bucket: string = this.options.bucket ?? ISO_BUCKET;
    went(await teardownStep_run(call, 'image', (): Promise<string | null> => this.images_drop(api, bucket, request)));
    went(await teardownStep_run(call, 'volumes', async (): Promise<string | null> => {
      for (const volumeId of request.volumeIds) {
        await api.volume_delete(volumeId);
        call.log(`volume ${volumeId} removed`);
      }
      // Block volumes the cluster could not name (no kubeconfig here, or made
      // after it was read): what is left in the cluster's compartment carrying
      // the attribution tag namespace is the cluster's, the compartment being
      // the cluster's own.
      const compartment = await api.compartment_describe(request.compartmentId);
      const isOwnCompartment: boolean = compartment.name === request.cluster && compartment.parentName === CLUSTERS_COMPARTMENT;
      const left = isOwnCompartment
        ? (await api.volumes_list(request.compartmentId)).filter((volume): boolean => !request.volumeIds.includes(volume.id) && Object.keys(volume.tags).some((key: string): boolean => key.startsWith(`${TAG_NAMESPACE}.`)))
        : [];
      for (const volume of left) {
        await api.volume_delete(volume.id);
        call.log(`removed volume ${volume.name} (${volume.id}), left in the compartment with the attribution tag`);
      }
      const counted: string[] = [];
      if (request.volumeIds.length > 0) counted.push(`${request.volumeIds.length} volumes the cluster made`);
      if (left.length > 0) counted.push(`${left.length} volumes left in the compartment with the attribution tag`);
      return counted.length === 0 ? null : counted.join('; ');
    }));
    // The stack carried the cluster's tag: left, the cluster would be found again.
    went(await teardownStep_run(call, 'stack', async (): Promise<string | null> => {
      if (request.stackRef === undefined) return null;
      await this.options.rm(request.region).stack_delete(request.stackRef);
      return 'the stack itself';
    }));
    // The compartment: `clusters/<name>` is stratus's own, and the image bucket
    // in it went with the cluster; another's (harbor-oci's) keeps itself and
    // everything in it, and only loses the tag.
    went(await teardownStep_run(call, 'compartment', async (): Promise<string | null> => {
      const compartment = await api.compartment_describe(request.compartmentId);
      if (compartment.name === request.cluster && compartment.parentName === CLUSTERS_COMPARTMENT) {
        const removed: string[] = [];
        if (await api.bucket_remove(bucket, request.compartmentId)) removed.push(`the image bucket ${bucket}`);
        try {
          await api.compartment_delete(request.compartmentId);
          removed.push(`the compartment ${CLUSTERS_COMPARTMENT}/${request.cluster}`);
        } catch (error: unknown) {
          call.log(`the compartment ${CLUSTERS_COMPARTMENT}/${request.cluster} stays: ${error instanceof Error ? error.message : String(error)}`);
        }
        return removed.length === 0 ? null : removed.join('; ');
      }
      if (compartment.tags[CLUSTER_TAG] !== request.cluster) return null;
      await api.compartment_tagRemove(request.compartmentId, CLUSTER_TAG);
      return `the tag ${CLUSTER_TAG}=${request.cluster} off the compartment ${compartment.name}`;
    }));
    return gone;
  }

  /**
   * A network's compartment, named as the network, under the tenancy's root.
   * Made with the network's tag when there is none; one that is there is
   * answered with whether it carries the tag, and whether it may be adopted
   * (it must hold nothing) is the caller's to ask.
   *
   * @param request - The name, the region, the tag.
   * @param call - The step's log and stop.
   * @returns The compartment.
   */
  async place_ensure(request: { name: string; region: string; tag: string }, call: BuildCall): Promise<PlaceAnswer> {
    const api: OciBuildApi = this.api_resolve(request.region);
    const tenancy = await api.tenancy_get();
    const place = await api.compartmentChild_ensure(tenancy.id, request.name, `The network ${request.name} and what stands on it, built by stratus`, { [request.tag]: request.name });
    call.log(place.made ? `made the compartment ${request.name} under ${tenancy.name}` : `the compartment ${request.name} is there`);
    await this.compartment_awaitActive(api, place.id, call);
    const tagged: boolean = place.made || (await api.compartment_describe(place.id)).tags[request.tag] === request.name;
    return { id: place.id, made: place.made, tagged };
  }

  async place_tag(request: { placeId: string; region: string; tag: string; name: string }, call: BuildCall): Promise<void> {
    await this.api_resolve(request.region).compartment_tagSet(request.placeId, request.tag, request.name);
    call.log(`compartment ${request.placeId} adopted: tagged ${request.tag}=${request.name}`);
  }

  async place_release(request: { placeId: string; region: string; tag: string; made: boolean }, call: BuildCall): Promise<string> {
    const api: OciBuildApi = this.api_resolve(request.region);
    if (!request.made) {
      await api.compartment_tagRemove(request.placeId, request.tag);
      return `the compartment ${request.placeId} is kept (it was adopted, not made); its ${request.tag} tag is removed`;
    }
    try {
      await api.compartment_delete(request.placeId);
    } catch (error: unknown) {
      call.log(`the compartment ${request.placeId} stays: ${error instanceof Error ? error.message : String(error)}`);
      return `the compartment ${request.placeId} stays: ${error instanceof Error ? error.message : String(error)}`;
    }
    return `the compartment ${request.placeId}: deletion requested (OCI removes it in its own time)`;
  }

  /**
   * Plans a module's stack. A stack already tagged for the owner in the
   * place is the one an earlier plan made, and is reused: the module's zip
   * and variables are set on it again, so a newer release of the module
   * shows as the plan's changes.
   *
   * @param request - The module, its owner, the place, its variables.
   * @param call - The step's log and stop.
   * @returns The plan, with its stack.
   */
  async modulePlan_run(request: ModulePlanRequest, call: BuildCall): Promise<InfraPlan> {
    const rm: RmApi = this.options.rm(request.region);
    const module = MODULES[request.module];
    const zipBase64: string = module.zip().toString('base64');
    const variables: Record<string, string> = module.variables(request);
    let stackRef: string | undefined = request.stackRef;
    if (stackRef === undefined) {
      const found = (await rm.stacks_tagged(request.placeId, request.owner.tag)).filter((stack): boolean => stack.tagValue === request.owner.name && stack.state === 'ACTIVE' && stack.displayName.endsWith(`· ${module.called}`));
      if (found.length > 1) throw new Error(`${found.length} stacks in ${request.placeId} are tagged ${request.owner.tag}=${request.owner.name}: ${found.map((stack) => stack.id).join(', ')}`);
      stackRef = found[0]?.id;
      if (stackRef !== undefined) call.log(`stack ${stackRef} is already tagged ${request.owner.tag}=${request.owner.name}: planning it again`);
    }
    if (stackRef === undefined) {
      const stack = await rm.stack_create({
        compartmentId: request.placeId,
        displayName: `${request.owner.name} · ${module.called}`,
        description: `${module.description(request.owner.name)} Built by stratus, module ${request.module} ${module.digest()}.`,
        zipBase64,
        variables,
        tags: { [request.owner.tag]: request.owner.name },
      });
      stackRef = stack.id;
      call.log(`stack ${stackRef} made in ${request.placeId}`);
    } else {
      await rm.stack_update(stackRef, { zipBase64, variables });
    }
    const job: RmJobRecord = await this.job_run(rm, stackRef, { kind: 'plan' }, `${request.owner.name}: plan`, call);
    return { ref: job.id, rows: planRows_read(await rm.jobPlan_read(job.id)), stackRef };
  }

  async moduleApply_run(request: { region: string; stackRef: string; plan: InfraPlan; label: string }, call: BuildCall): Promise<Record<string, string>> {
    const rm: RmApi = this.options.rm(request.region);
    const job: RmJobRecord = await this.job_run(rm, request.stackRef, { kind: 'apply', planJobId: request.plan.ref }, `${request.label}: apply`, call);
    return await rm.jobOutputs_read(job.id);
  }

  async instance_tag(request: { region: string; instanceId: string; tags: Readonly<Record<string, string>> }, call: BuildCall): Promise<void> {
    await this.api_resolve(request.region).instance_tagsMerge(request.instanceId, request.tags);
    call.log(`tagged ${request.instanceId}: ${Object.entries(request.tags).map(([key, value]): string => `${key}=${value}`).join(', ')}`);
  }

  async moduleStacks_read(request: { region: string; placeId: string; tag: string; owner: string }): Promise<ModuleStackRead[]> {
    // The stacks carrying the owner's tag in its place, each read whole for its variables, which are lowered back to
    // the words a plan was given: a VM's size in vCPUs, its OS as `<name>-<version>`, its backup word.
    const rm: RmApi = this.options.rm(request.region);
    const tagged = (await rm.stacks_tagged(request.placeId, request.tag))
      .filter((stack): boolean => stack.tagValue === request.owner && !/^(deleted|deleting)$/i.test(stack.state));
    const read: ModuleStackRead[] = [];
    for (const summary of tagged) {
      const variables: Record<string, string> = (await rm.stack_get(summary.id)).variables;
      const inputs = moduleInputs_raise(variables);
      if (inputs !== null) read.push({ module: inputs.module, stackRef: summary.id, inputs: inputs.inputs, outputs: await rm.stackOutputs_read(summary.id) });
    }
    return read;
  }

  async moduleDestroy_run(request: { region: string; stackRef: string; label: string }, call: BuildCall): Promise<string[]> {
    const rm: RmApi = this.options.rm(request.region);
    const held: number = await rm.stackResources_count(request.stackRef);
    const gone: string[] = [];
    if (held > 0) {
      await this.job_run(rm, request.stackRef, { kind: 'destroy' }, `${request.label}: destroy`, call);
      gone.push(`${held} resources the stack held`);
    }
    await rm.stack_delete(request.stackRef);
    gone.push(`the stack ${request.stackRef}`);
    return gone;
  }

  async keep_read(request: { region: string; name: string }): Promise<string | null> {
    if (this.options.keep === undefined) return null;
    return await this.options.keep(request.region).secret_read(request.name);
  }

  async keep_write(request: { region: string; name: string; content: string }, call: BuildCall): Promise<void> {
    if (this.options.keep === undefined) throw new Error('this builder keeps nothing in the tenancy');
    await this.options.keep(request.region).secret_write(request.name, request.content, call.log);
    call.log(`saved the secret ${request.name} in the tenancy's vault mise`);
  }

  async keep_drop(request: { region: string; name: string }, call: BuildCall): Promise<boolean> {
    if (this.options.keep === undefined) return false;
    const dropped: boolean = await this.options.keep(request.region).secret_drop(request.name);
    if (dropped) call.log(`the secret ${request.name} is scheduled for deletion in a day`);
    return dropped;
  }

  readonly vmShape: string = VM_SHAPE;

  async address_point(request: { region: string; publicIpId: string; privateIpId: string }, call: BuildCall): Promise<void> {
    await this.api_resolve(request.region).publicIp_assign(request.publicIpId, request.privateIpId);
    call.log(`the reserved address ${request.publicIpId} points at ${request.privateIpId}`);
  }

  /**
   * Opens a port-forwarding session on the network's OCI Bastion to the VM's
   * SSH and waits until it admits; a session takes about a minute.
   *
   * @param request - The bastion, the VM's address, the key, how long.
   * @param call - The step's log and stop.
   * @returns The session and the bastion's SSH host.
   * @throws Error - When the session fails or is not active in five minutes.
   */
  async shellSession_open(request: ShellSessionRequest, call: BuildCall): Promise<ShellSession> {
    const api: OciBuildApi = this.api_resolve(request.region);
    const sessionId: string = await api.bastionSession_create({ bastionId: request.bastionId, privateIp: request.privateIp, port: 22, publicKey: request.publicKey, ttlSeconds: request.ttlSeconds, name: `${request.label}-${Date.now()}` });
    call.log(`requested bastion session ${sessionId}`);
    const until: number = Date.now() + 5 * 60_000;
    for (;;) {
      const state: string = await api.bastionSession_state(sessionId);
      if (state === 'ACTIVE') break;
      if (state === 'FAILED' || state === 'DELETED' || state === 'DELETING') throw new Error(`bastion session ${sessionId}: ${state}`);
      if (Date.now() > until) throw new Error(`bastion session ${sessionId}: still ${state} after five minutes`);
      await poll_wait(this.options.pollMs ?? 5000, call.signal);
    }
    return { sessionId, host: `host.bastion.${request.region}.oci.oraclecloud.com` };
  }
}
