/**
 * @file The cloud driver's build half: what a cluster's steps ask of a cloud
 * (docs/stratus.adoc, D3). The read half is `driver.ts`; a cloud that cannot
 * build yet has a driver and no builder, and the build verbs say so.
 *
 * OCI's builder runs Terraform in Resource Manager: a plan is a plan job
 * read as JSON, an apply is an apply job. Its plan says which changes are
 * `Oracle-Tags` drift, so a re-plan can be read for real change (D6).
 *
 * @module
 */
import { Transform, type Readable, type TransformCallback } from 'node:stream';

import { CLUSTER_TEARDOWN_STEPS, progress_text, type ActivityCount, type ClusterTeardownStep } from '@fnndsc/menu';
import { z } from 'zod';

import type { ClusterSpec } from '../cluster/spec.js';
import type { PlatformManifest } from '../installer/installer.js';
import { json_read } from '../read.js';

/** One check the build makes before it starts. */
export interface PreflightCheck {
  name: string;
  ok: boolean;
  note: string;
}

/** One change a plan would make. */
export interface PlanRow {
  action: 'create' | 'change' | 'destroy';
  /** The neutral kind (`instances`, `loadbalancers`, …) or the cloud's own. */
  kind: string;
  name: string;
  /** A change the cloud makes to its own tags after an apply, not a real one. */
  drift?: boolean;
  /** The cloud's own type of the resource (`oci_core_instance`), when the plan says it. */
  type?: string;
  /** A change's leaves, as paths into the resource (`shape_config.ocpus`), each before and after; absent when the plan does not say. */
  changes?: ReadonlyArray<{ path: string; before: string | null; after: string | null }>;
}

/** An infrastructure plan, as the operator is asked about it. */
export interface InfraPlan {
  /** The cloud's handle on it, for the apply (OCI: the plan job's id). */
  ref: string;
  /** Each change. */
  rows: ReadonlyArray<PlanRow>;
  /** The stack the plan was made in, when the plan made one. */
  stackRef?: string;
}

/** One change of a plan as stratus reads it back from where it kept it; anything else the plan carries is kept. */
const planRowSchema = z.looseObject({
  action: z.enum(['create', 'change', 'destroy']),
  kind: z.string(),
  name: z.string(),
  drift: z.boolean().optional(),
  type: z.string().optional(),
  changes: z.array(z.looseObject({ path: z.string(), before: z.string().nullable(), after: z.string().nullable() })).optional(),
});

/** A plan as stratus reads it back: its handle, its rows, and the stack it was made in. */
const infraPlanSchema = z.looseObject({
  ref: z.string(),
  rows: z.array(planRowSchema),
  stackRef: z.string().optional(),
});

/**
 * Reads a plan kept on this host (`plan.json`) by its shape, whole: a plan
 * with one malformed row is refused, never counted short.
 *
 * @param text - The kept plan's text.
 * @param what - What it is, for the refusal (`store: plan.json`).
 * @returns The plan.
 * @throws {ReadRefusal} When it does not read as a plan.
 *
 * @example
 * ```ts
 * const plan: InfraPlan = infraPlan_read(planText, `${name}: plan.json`);
 * ```
 */
export function infraPlan_read(text: string, what: string): InfraPlan {
  return json_read(text, infraPlanSchema, what);
}

/** A plan's counts: a resource both destroyed and created is replaced, drift is apart from real change. */
export interface PlanCounts {
  create: number;
  replace: number;
  change: number;
  drift: number;
  destroy: number;
  /** The kinds replaced, for the line. */
  replacedKinds: string[];
}

/**
 * A plan's counts (D6).
 *
 * @param plan - The plan.
 * @returns Creations, replacements, real changes, drift, destructions.
 */
export function plan_count(plan: InfraPlan): PlanCounts {
  const rows: ReadonlyArray<PlanRow> = plan.rows;
  const created: Set<string> = new Set(rows.filter((row: PlanRow): boolean => row.action === 'create').map((row: PlanRow): string => row.name));
  const replaced: PlanRow[] = rows.filter((row: PlanRow): boolean => row.action === 'destroy' && created.has(row.name));
  const replacedNames: Set<string> = new Set(replaced.map((row: PlanRow): string => row.name));
  return {
    create: rows.filter((row: PlanRow): boolean => row.action === 'create' && !replacedNames.has(row.name)).length,
    replace: replaced.length,
    change: rows.filter((row: PlanRow): boolean => row.action === 'change' && row.drift !== true).length,
    drift: rows.filter((row: PlanRow): boolean => row.action === 'change' && row.drift === true).length,
    destroy: rows.filter((row: PlanRow): boolean => row.action === 'destroy' && !replacedNames.has(row.name)).length,
    replacedKinds: [...new Set(replaced.map((row: PlanRow): string => row.kind))].sort(),
  };
}

/**
 * Whether a plan touches anything that exists, drift aside: what an apply refuses unless asked by name.
 *
 * @param counts - The plan's counts.
 * @returns True when it replaces, changes or destroys.
 */
export function planCounts_alter(counts: PlanCounts): boolean {
  return counts.replace > 0 || counts.change > 0 || counts.destroy > 0;
}

/**
 * A plan's counts in a line.
 *
 * @param counts - The counts.
 * @returns `3 to create, 21 to replace (loadbalancers), 0 to change and 24 Oracle-Tags drift, 0 to destroy`.
 */
export function planCounts_words(counts: PlanCounts): string {
  const replace: string = counts.replace > 0 ? `, ${counts.replace} to replace (${counts.replacedKinds.join(', ')})` : '';
  const drift: string = counts.drift > 0 ? ` and ${counts.drift} Oracle-Tags drift` : '';
  return `${counts.create} to create${replace}, ${counts.change} to change${drift}, ${counts.destroy} to destroy`;
}

/**
 * What a Resource Manager job is doing now, in a line: its kind, its state and its last log line.
 *
 * @param kind - The job's kind (`destroy`, `apply`, `plan`).
 * @param state - Its state as Resource Manager says it (`IN_PROGRESS`).
 * @param last - Its last log line passed on, or null.
 * @returns `Resource Manager destroy job in progress · module.x: Destruction complete after 12s`.
 *
 * @example
 * ```ts
 * jobWait_text('destroy', 'ACCEPTED', null); // 'Resource Manager destroy job accepted, not started yet'
 * ```
 */
export function jobWait_text(kind: string, state: string, last: string | null): string {
  const said: string = state === 'ACCEPTED' ? 'accepted, not started yet' : state.toLowerCase().replaceAll('_', ' ');
  return `Resource Manager ${kind} job ${said}${last === null ? '' : ` · ${last}`}`;
}

/** What every builder call is given to report with and to stop on. */
export interface BuildCall {
  /** Writes a line to the step's log. */
  readonly log: (line: string) => void;
  /** Aborted when the operator asks the step to stop. */
  readonly signal: AbortSignal;
  /** Says what the step waits on now (a Resource Manager job's state and its last log line): kept on the step's record while it runs, for a surface to show between log lines. */
  readonly wait_say?: (text: string, said?: WaitSaid) => void;
}

/**
 * What a wait says beyond its line: how far it has come, and whether the line goes in the log.
 *
 * @example
 * ```ts
 * call.wait_say?.('210 of 1,100 MB · 270 KB/s', { progress: { current: 210, total: 1100, unit: 'MB' }, logged: false });
 * ```
 */
export interface WaitSaid {
  /** How far, counted, kept on the step's record beside the line. */
  readonly progress?: ActivityCount;
  /** Whether the line is written to the log too; true when absent. A line kept off the log still moves the step's record. */
  readonly logged?: boolean;
}

/** The addresses an apply leaves for the DNS records. */
export interface InfraOutputs {
  /** The API's load balancer address. */
  apiIp: string;
  /** The internal API's address. */
  apiIntIp: string;
  /** The applications' (`*.apps`) address. */
  appsIp: string;
  /** The stack's handle, for a later plan and the teardown. */
  stackRef: string;
  /** The platform manifests the stack made for the installer (OCI: its cloud controller and CSI driver). */
  manifests: PlatformManifest[];
}

/**
 * One A record a cluster's zone is asked to hold.
 *
 * @example
 * ```ts
 * const request: RecordUpsertRequest = { baseDomain: 'oci.example.org', name: 'blt.oci.example.org', address: '203.0.113.12', compartmentId, region: 'us-ashburn-1' };
 * ```
 */
export interface RecordUpsertRequest {
  /** The cluster's zone. */
  readonly baseDomain: string;
  /** The record's fully qualified name, in the zone. */
  readonly name: string;
  /** The IPv4 address it answers. */
  readonly address: string;
  /** The cluster's compartment, where the zone is looked for when it is not found elsewhere. */
  readonly compartmentId: string;
  /** The cluster's region. */
  readonly region: string;
}

/** What a cluster's teardown removes, beside its stack. */
export interface TeardownRequest {
  readonly cluster: string;
  readonly region: string;
  readonly compartmentId: string;
  readonly baseDomain: string;
  /** The stack whose resources a destroy job removes, when one was made. */
  readonly stackRef?: string;
  /** The discovery image and its link, when the iso step ran. */
  readonly isoObject?: string;
  readonly isoLinkId?: string;
  /** Block volumes the cluster made that the stack never knew (its CSI claims). */
  readonly volumeIds: ReadonlyArray<string>;
  /** The stacks that added day-2 workers, as the record keeps them; the cloud's own tag finds any it lost. */
  readonly workerStackRefs?: ReadonlyArray<string>;
  /** The day-2 workers' discovery images and their links. */
  readonly workerImages?: ReadonlyArray<WorkerImage>;
  /** A records stratus wrote in the cluster's zone beyond its own (CUBE's public host, D20), removed with them. */
  readonly zoneRecords?: ReadonlyArray<string>;
}

/**
 * A day-2 batch's discovery image in the cluster's bucket, and its link.
 *
 * @example
 * const image: WorkerImage = { object: 'solo-workers-1.iso', linkId: 'par-2' };
 */
export interface WorkerImage {
  /** The image's object. */
  readonly object: string;
  /** Its link's id, when one was made. */
  readonly linkId?: string;
}

/**
 * Where a discovery image is put: the cluster's bucket, in its compartment.
 *
 * @example
 * const request: IsoStoreRequest = { cluster: 'solo', url, region: 'us-ashburn-1', compartmentId, object: 'solo-workers-1.iso' };
 */
export interface IsoStoreRequest {
  /** The cluster. */
  readonly cluster: string;
  /** The installer's address for the image. */
  readonly url: string;
  /** Where its calls go. */
  readonly region: string;
  /** The cluster's compartment. */
  readonly compartmentId: string;
  /** The object it is kept as; `<cluster>-discovery.iso` when absent. */
  readonly object?: string;
}

/**
 * A discovery image put where the machines boot from.
 *
 * @example
 * const stored: IsoStored = { object: 'solo-discovery.iso', expires: '2026-12-20T00:00:00.000Z', link, linkId: 'par-1' };
 */
export interface IsoStored {
  /** Its object. */
  readonly object: string;
  /** When its link ends, ISO 8601. */
  readonly expires: string;
  /** The link: a secret. */
  readonly link: string;
  /** The link's id, for its removal. */
  readonly linkId: string;
}

/**
 * A day-2 batch's plan, applied.
 *
 * @example
 * const request: WorkersApplyRequest = { cluster: 'solo', region: 'us-ashburn-1', stackRef, plan };
 */
export interface WorkersApplyRequest {
  /** The cluster. */
  readonly cluster: string;
  /** Where its calls go. */
  readonly region: string;
  /** The batch's stack. */
  readonly stackRef: string;
  /** Its plan. */
  readonly plan: InfraPlan;
}

/**
 * The teardown's steps (the menu contract's one list, which every surface draws), in the order they run; each lands on the record as it begins and ends. The kernel's
 * are `mount` (the file store's mount stack, before the cluster's stack, whose subnet it stands in), the
 * installer's, after the cloud's, and `files` last: the file system kept, or with `--all` destroyed. The
 * cloud's `workers` (the day-2 workers' stacks) goes before `destroy`: their instances stand in the cluster's
 * subnet and their backends in its load balancers.
 */
export const TEARDOWN_STEPS: typeof CLUSTER_TEARDOWN_STEPS = CLUSTER_TEARDOWN_STEPS;
/** One of the teardown's steps. */
export type TeardownStep = ClusterTeardownStep;

/** What a teardown step is reported as: `skipped` when there was nothing of it to remove. */
export type TeardownStepState = 'running' | 'done' | 'skipped' | 'failed';

/** The note on a step passed over because an earlier pass finished it: the record keeps that pass's time and words. */
export const EARLIER_PASS: string = 'done by an earlier pass';

/** What a teardown is given beyond a build call: each step's beginning and end, and the steps an earlier pass finished. */
export interface TeardownCall extends BuildCall {
  readonly step: (name: TeardownStep, state: TeardownStepState, note?: string) => void;
  readonly done: ReadonlySet<TeardownStep>;
}

/**
 * Runs one step of a teardown: passed over when an earlier pass finished it,
 * begun and ended on the call, failed with why when its work throws.
 *
 * @param call - The teardown's call.
 * @param name - The step.
 * @param work - Its work; answers what went, or null when there was nothing of it to remove.
 * @returns What went, or null.
 */
export async function teardownStep_run(call: TeardownCall, name: TeardownStep, work: () => Promise<string | null>): Promise<string | null> {
  if (call.done.has(name)) {
    call.step(name, 'done', EARLIER_PASS);
    return null;
  }
  call.step(name, 'running');
  try {
    const went: string | null = await work();
    call.step(name, went === null ? 'skipped' : 'done', went ?? 'nothing to remove');
    return went;
  } catch (error: unknown) {
    call.step(name, 'failed', error instanceof Error ? error.message : String(error));
    throw error;
  }
}

/**
 * A Terraform module the driver keeps, each made into a stack of its own (docs/stratus.adoc, D16, D19): `net` is a
 * network's; a VM has two, its data's (kept by a default teardown) and its machine's; a cluster's file store has two,
 * its file system's (kept by a default teardown) and its mount's.
 */
export type StackModule = 'net' | 'vmData' | 'vmMachine' | 'clusterFiles' | 'clusterMount';

/** A module's stack read back from the cloud: which module, its handle, and the inputs it was last given. */
export interface ModuleStackRead {
  /** Which module. */
  readonly module: StackModule;
  /** Its stack. */
  readonly stackRef: string;
  /** The inputs it was last given, in neutral words. */
  readonly inputs: Readonly<Record<string, string>>;
  /** What its last apply left (its Terraform state's outputs); empty when nothing was applied. */
  readonly outputs: Readonly<Record<string, string>>;
}

/**
 * What a module's stack belongs to, as the tag it carries (`mise-net=<name>`).
 *
 * @example
 * const owner: ModuleOwner = { tag: 'mise-net', name: 'lab' };
 */
export interface ModuleOwner {
  /** The tag's key. */
  readonly tag: string;
  /** The owner's name, the tag's value. */
  readonly name: string;
}

/**
 * A module's stack, planned: made in the place when it has no stack yet,
 * its variables set again when it has one.
 *
 * @example
 * const request: ModulePlanRequest = { module: 'net', owner: { tag: 'mise-net', name: 'lab' }, region: 'us-ashburn-1', placeId, inputs: { cidr: '10.40.0.0/16' } };
 */
export interface ModulePlanRequest {
  /** Which module. */
  readonly module: StackModule;
  /** What the stack belongs to. */
  readonly owner: ModuleOwner;
  /** Where its calls go. */
  readonly region: string;
  /** The place it is made in (OCI: a compartment). */
  readonly placeId: string;
  /** What the module is given, in neutral words (`net`: `cidr`, `clientCidr`); the driver lowers them to its own. */
  readonly inputs: Readonly<Record<string, string>>;
  /** Its stack, when one was made already. */
  readonly stackRef?: string;
}

/**
 * Where a cluster's kept file system is placed: its region.
 *
 * @example
 * const request: FilesPlaceRequest = { region: 'us-ashburn-1' };
 */
export interface FilesPlaceRequest {
  /** The region its calls go through. */
  readonly region: string;
}

/**
 * A place stratus keeps a network in, under the tenancy's root (OCI: a
 * compartment named as the network).
 */
export interface PlaceAnswer {
  /** Its id. */
  readonly id: string;
  /** Whether this call made it. */
  readonly made: boolean;
  /** Whether it carries the owner's tag already: made by stratus, or adopted before. */
  readonly tagged: boolean;
}

/**
 * A shell session asked of a network's managed bastion: a port forward to a
 * VM's SSH, admitting one public key, for a while.
 */
export interface ShellSessionRequest {
  /** Where its calls go. */
  readonly region: string;
  /** The bastion. */
  readonly bastionId: string;
  /** The VM's address inside the network. */
  readonly privateIp: string;
  /** The key the session admits (OpenSSH's line). */
  readonly publicKey: string;
  /** How long it lasts. */
  readonly ttlSeconds: number;
  /** What the session is named after. */
  readonly label: string;
}

/** A session opened: SSH reaches the VM as `<sessionId>@<host>` forwarding to its port 22. */
export interface ShellSession {
  readonly sessionId: string;
  readonly host: string;
}

/**
 * A batch of day-2 workers, planned: how many, at the spec's worker size, booted from the day-2 discovery image.
 *
 * @example
 * const request: WorkersPlanRequest = { cluster: 'solo', region: 'us-ashburn-1', compartmentId, spec, count: 2, batch: 0, isoLink, clusterStackRef };
 */
export interface WorkersPlanRequest {
  /** The cluster. */
  readonly cluster: string;
  /** Where its calls go. */
  readonly region: string;
  /** The cluster's compartment, where the batch's stack and machines go. */
  readonly compartmentId: string;
  /** The spec: the workers' family and size. */
  readonly spec: ClusterSpec;
  /** How many machines this batch adds. */
  readonly count: number;
  /** Which batch, from 0: what its stack is called after. */
  readonly batch: number;
  /** The day-2 discovery image's link; a secret. */
  readonly isoLink: string;
  /** The cluster's own stack, which holds its network. */
  readonly clusterStackRef: string;
  /** The batch's stack, when one was made already. */
  readonly stackRef?: string;
}

/** A cloud's build half. */
export interface CloudBuilder {
  /**
   * A place of a name under the tenancy's root, made with the owner's tag
   * when there is none and waited on until it is usable. One that is there
   * is answered as it is; whether it may be adopted is the caller's to ask.
   */
  place_ensure?(request: { name: string; region: string; tag: string }, call: BuildCall): Promise<PlaceAnswer>;
  /** Puts the owner's tag on a place adopted. */
  place_tag?(request: { placeId: string; region: string; tag: string; name: string }, call: BuildCall): Promise<void>;
  /** Removes a place stratus made, or takes the owner's tag off one it adopted. Returns what was done, in a line. */
  place_release?(request: { placeId: string; region: string; tag: string; made: boolean }, call: BuildCall): Promise<string>;
  /** Plans a module's stack; the plan's `stackRef` is the stack, made or found. */
  modulePlan_run?(request: ModulePlanRequest, call: BuildCall): Promise<InfraPlan>;
  /** Applies a module's plan; answers the stack's outputs. */
  moduleApply_run?(request: { region: string; stackRef: string; plan: InfraPlan; label: string }, call: BuildCall): Promise<Record<string, string>>;
  /** Destroys what a module's stack holds, then the stack. Returns what went, a line each. */
  moduleDestroy_run?(request: { region: string; stackRef: string; label: string }, call: BuildCall): Promise<string[]>;
  /** Merges freeform tags onto a VM's instance: what was put on it (ChRIS's address), said where any session reading the tenancy finds it. */
  instance_tag?(request: { region: string; instanceId: string; tags: Readonly<Record<string, string>> }, call: BuildCall): Promise<void>;
  /** The module stacks a place holds for one owner, read back from the cloud in the words a plan was given (the inputs), for a session that keeps no record of them (a VM found in the tenancy, taken over on its first act). */
  moduleStacks_read?(request: { region: string; placeId: string; tag: string; owner: string }): Promise<ModuleStackRead[]>;
  /**
   * What the tenancy keeps for stratus by name (docs/stratus.adoc, D16): a
   * secret's content (a VM's SSH key and its ChRIS's passwords, as one JSON
   * text), read back by any session on any host that holds the tenancy's
   * credentials; null when none is kept. The host's copy is a cache of it.
   */
  keep_read?(request: { region: string; name: string }): Promise<string | null>;
  /** Writes what the tenancy keeps by name: a new version of it, the keep made first when the tenancy has none. */
  keep_write?(request: { region: string; name: string; content: string }, call: BuildCall): Promise<void>;
  /** Drops what the tenancy keeps by name (OCI: scheduled for deletion a day on); answers whether it was kept. */
  keep_drop?(request: { region: string; name: string }, call: BuildCall): Promise<boolean>;
  /**
   * The place a cluster's kept file system lives (OCI: the `clusters` compartment, beside the cluster's own, which
   * its teardown removes), made when missing; its id.
   */
  filesPlace_resolve?(request: FilesPlaceRequest, call: BuildCall): Promise<string>;
  /** The shape a VM is made of (D16: the driver chooses the family), for its price. */
  readonly vmShape?: string;
  /** Points a reserved public address at a machine's private one. */
  address_point?(request: { region: string; publicIpId: string; privateIpId: string }, call: BuildCall): Promise<void>;
  /** Opens a shell session on a network's managed bastion, waited on until it admits. */
  shellSession_open?(request: ShellSessionRequest, call: BuildCall): Promise<ShellSession>;
  /** Its id (`oci`, `fake`). */
  readonly id: string;
  /** The DNS zones the tenancy holds, by name: where a new cluster's names may live. */
  zones_list?(region: string): Promise<string[]>;
  /**
   * The cluster's own compartment, `clusters/<name>` under the tenancy, tagged
   * `mise-cluster=<name>`, made with its `clusters` parent when either is
   * missing and waited on until it is active. Answers the compartment's id,
   * and whether this call made it.
   */
  compartment_ensure?(request: { cluster: string; region: string }, call: BuildCall): Promise<{ id: string; made: boolean }>;
  /** Checks the tenancy can take the cluster: keys, limits, the tag namespace, the zone. */
  preflight(request: { cluster: string; spec: ClusterSpec; region: string; baseDomain: string; compartmentId: string }, call: BuildCall): Promise<PreflightCheck[]>;
  /** Puts the discovery image where the machines boot from: its object (`<cluster>-discovery.iso` unless named), a link to it (a secret) and the link's end. */
  iso_store(request: IsoStoreRequest, call: BuildCall): Promise<IsoStored>;
  /**
   * Plans day-2 workers for an installed cluster (OCI: Oracle's `add-nodes`
   * stack, one per batch): made in the cluster's compartment when the batch
   * has no stack yet, planned again in it when it has one. The plan's
   * `stackRef` is the stack.
   */
  workersPlan_run?(request: WorkersPlanRequest, call: BuildCall): Promise<InfraPlan>;
  /** Applies a day-2 workers' plan: the machines are made and boot the day-2 image. Billing for them starts here. */
  workersApply_run?(request: WorkersApplyRequest, call: BuildCall): Promise<void>;
  /** Plans the infrastructure: against the cluster's stack when it has one (adopted, or a re-plan), else in a new one. */
  infra_plan(request: { cluster: string; spec: ClusterSpec; region: string; isoObject: string; stackRef?: string; compartmentId?: string; baseDomain?: string; isoLink?: string }, call: BuildCall): Promise<InfraPlan>;
  /** Applies a plan. Billing starts here. */
  infra_apply(request: { cluster: string; plan: InfraPlan; region: string; stackRef?: string }, call: BuildCall): Promise<InfraOutputs>;
  /** Writes the cluster's records in its zone. */
  dns_upsert(request: { cluster: string; baseDomain: string; outputs: InfraOutputs; compartmentId: string; region: string }, call: BuildCall): Promise<string[]>;
  /** Writes one A record in a cluster's zone (CUBE's public host, when it lies there and outside `*.apps`); absent, this cloud writes none. */
  record_upsert?(request: RecordUpsertRequest, call: BuildCall): Promise<void>;
  /** Takes in infrastructure built elsewhere: a stack with its variables and its Terraform state; returns the stack's handle. */
  /** How many resources a stack's state holds: what a destroy job removes. */
  stackResources_count?(request: { region: string; stackRef: string }): Promise<number>;
  /**
   * Removes what a cluster built: the stack's resources (a destroy job), then
   * its records, image, link and volumes; then the stack itself, any block
   * volume still in its compartment carrying the attribution tag, and the
   * compartment with its image bucket when stratus made it (`clusters/<name>`),
   * else the cluster's tag off the compartment. Returns what went, a line each.
   */
  teardown_run?(request: TeardownRequest, call: TeardownCall): Promise<string[]>;
  /** A stack found in the tenancy, read back: its state, its compartment, and the zone and spec its variables say; absent, a found cluster adopts without a spec. */
  stack_describe?(stackId: string, region: string): Promise<{ state: string; compartmentId: string; baseDomain: string | null; spec: ClusterSpec | null }>;
}

/*
 * A long transfer that reports itself: the discovery image's bytes, as they pass
 * from Red Hat to the cloud's object store, counted and said at a bounded rate
 * so the step stays heard (law a-busy-thing-shows-it-is-alive).
 */

/** The shortest time between two reports, in milliseconds. */
export const TRANSFER_REPORT_MS: number = 5_000;

/** A log line goes out at each step of this fraction of the whole. */
export const TRANSFER_LOG_STEP: number = 0.05;

/** The longest time between two log lines, in milliseconds: well under the three-minute stale rule. */
export const TRANSFER_LOG_MS: number = 60_000;

/** Bytes in a megabyte, and in a kilobyte. */
const MB_BYTES: number = 1_000_000;
const KB_BYTES: number = 1_000;

/** Milliseconds in a second. */
const SECOND_MS: number = 1_000;

/**
 * One report of a transfer: how far, in words and counted, and whether it goes in the log.
 *
 * @example
 * ```ts
 * const report: TransferReport = { text: '210 of 1,100 MB · 270 KB/s', count: { current: 210, total: 1100, unit: 'MB' }, logged: true };
 * ```
 */
export interface TransferReport {
  /** The line: `210 of 1,100 MB · 270 KB/s`. */
  readonly text: string;
  /** How far, in whole megabytes. */
  readonly count: ActivityCount;
  /** Whether the line goes in the log as well as on the step. */
  readonly logged: boolean;
}

/** Where a report goes. */
export type TransferSay = (report: TransferReport) => void;

/**
 * Bytes a second, in words.
 *
 * @param bytesPerSecond - The rate.
 * @returns `270 KB/s`, `2.4 MB/s`.
 *
 * @example
 * ```ts
 * rate_text(270_000); // '270 KB/s'
 * ```
 */
export function rate_text(bytesPerSecond: number): string {
  if (bytesPerSecond >= MB_BYTES) return `${(bytesPerSecond / MB_BYTES).toFixed(1)} MB/s`;
  return `${Math.round(bytesPerSecond / KB_BYTES).toLocaleString('en-US')} KB/s`;
}

/**
 * Counts a transfer's bytes and says how far it has come when a report is due:
 * once at the start, then no more often than every five seconds, a log line on
 * each twentieth of the whole or once a minute, and once at the end.
 *
 * @example
 * ```ts
 * const watch: TransferWatch = new TransferWatch(1_100_000_000, (report: TransferReport): void => { console.log(report.text); });
 * watch.bytes_take(65_536);
 * watch.end_say();
 * ```
 */
export class TransferWatch {
  /** The transfer's length in bytes, or null when not known. */
  private readonly total: number | null;
  /** Where each report goes. */
  private readonly say: TransferSay;
  /** The clock, epoch milliseconds. */
  private readonly now: () => number;
  /** When the watch began. */
  private readonly startAt: number;
  /** Bytes so far. */
  private bytes: number = 0;
  /** When the last report went. */
  private reportAt: number;
  /** How many bytes had passed at the last report. */
  private reportBytes: number = 0;
  /** When the last log line went. */
  private loggedAt: number;
  /** Which twentieth of the whole the last log line was in. */
  private loggedStep: number = 0;

  /**
   * Starts a watch, and says so.
   *
   * @param total - The transfer's length in bytes, or null when not known.
   * @param say - Where each report goes.
   * @param now - The clock, epoch milliseconds.
   */
  constructor(total: number | null, say: TransferSay, now: () => number = Date.now) {
    this.total = total;
    this.say = say;
    this.now = now;
    this.startAt = now();
    this.reportAt = this.startAt;
    this.loggedAt = this.startAt;
    this.report_send(this.startAt, true, null);
  }

  /**
   * Counts bytes that passed, and reports when one is due.
   *
   * @param count - How many.
   *
   * @example
   * watch.bytes_take(chunk.length);
   */
  bytes_take(count: number): void {
    this.bytes += count;
    const at: number = this.now();
    if (at - this.reportAt < TRANSFER_REPORT_MS) return;
    const step: number = this.step_derive();
    this.report_send(at, step > this.loggedStep || at - this.loggedAt >= TRANSFER_LOG_MS, (this.bytes - this.reportBytes) / ((at - this.reportAt) / SECOND_MS));
  }

  /**
   * Says the end in the log: how much passed, and how fast on the whole.
   *
   * @example
   * watch.end_say(); // 'iso: 1,100 of 1,100 MB in 3 m 20 s · 5.5 MB/s'
   */
  end_say(): void {
    const at: number = this.now();
    const took: number = (at - this.startAt) / SECOND_MS;
    this.report_send(at, true, took > 0 ? this.bytes / took : null);
  }

  /**
   * Which twentieth of the whole the bytes so far are in; 0 when the whole is not known.
   *
   * @returns The step.
   */
  private step_derive(): number {
    return this.total === null || this.total <= 0 ? 0 : Math.floor(this.bytes / this.total / TRANSFER_LOG_STEP);
  }

  /**
   * Sends one report.
   *
   * @param at - Its time.
   * @param logged - Whether it goes in the log.
   * @param rate - Bytes a second, or null when not yet known.
   */
  private report_send(at: number, logged: boolean, rate: number | null): void {
    const count: ActivityCount = { current: Math.floor(this.bytes / MB_BYTES), total: this.total === null ? null : Math.round(this.total / MB_BYTES), unit: 'MB' };
    const text: string = rate === null ? progress_text(count) : `${progress_text(count)} · ${rate_text(rate)}`;
    this.reportAt = at;
    this.reportBytes = this.bytes;
    if (logged) { this.loggedAt = at; this.loggedStep = this.step_derive(); }
    this.say({ text, count, logged });
  }
}

/**
 * A stream that passes a transfer's bytes through, counting them, and says the end when they have all passed.
 *
 * @param body - The bytes.
 * @param total - Their length, or null when not known.
 * @param say - Where each report goes.
 * @param now - The clock, epoch milliseconds.
 * @returns The same bytes, counted on the way.
 *
 * @example
 * ```ts
 * await api.object_put(bucket, object, transfer_watch(image.body, image.length ?? null, transferSay_make(call)), image.length);
 * ```
 */
export function transfer_watch(body: Readable, total: number | null, say: TransferSay, now: () => number = Date.now): Readable {
  const watch: TransferWatch = new TransferWatch(total, say, now);
  // Node's stream calls these by its own names; each passes the bytes on and counts them.
  const chunk_pass = (chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback): void => {
    watch.bytes_take(chunk.length);
    done(null, chunk);
  };
  const end_pass = (done: TransformCallback): void => {
    watch.end_say();
    done();
  };
  const counted: Transform = new Transform({ transform: chunk_pass, flush: end_pass });
  body.on('error', (error: Error): void => { counted.destroy(error); });
  return body.pipe(counted);
}

/**
 * Where a step's transfer reports go: its wait, which keeps the line and the count on the step's record (and logs
 * the line when the report says so), or its log alone when the step has no wait.
 *
 * @param call - The step.
 * @returns Where each report goes.
 *
 * @example
 * ```ts
 * const say: TransferSay = transferSay_make(call);
 * ```
 */
export function transferSay_make(call: BuildCall): TransferSay {
  return (report: TransferReport): void => {
    if (call.wait_say !== undefined) call.wait_say(report.text, { progress: report.count, logged: report.logged });
    else if (report.logged) call.log(report.text);
  };
}
