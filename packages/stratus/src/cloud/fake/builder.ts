/**
 * @file The fake cloud's build half and the fake installer, over one small
 * world they share: an apply boots the machines, which register with the
 * installer a moment later, and the install runs on a clock. Every wait is a
 * tick (none in tests), so `stratus --fake` shows a build moving.
 *
 * @module
 */
import type { ClusterSpec } from '../../cluster/spec.js';
import { specNodes_build, type SpecNode } from '../../cluster/spec.js';
import type { ClusterCreateRequest, DayTwoEnvRequest, DayTwoImport, DayTwoImportRequest, Installer, InstallerCredentials, InstallerEvent, InstallerHost, InstallerIds, InstallStatus, PlatformManifest } from '../../installer/installer.js';
import { jobWait_text, teardownStep_run, TransferWatch, transferSay_make,  type BuildCall, type CloudBuilder, type FilesPlaceRequest, type InfraOutputs, type InfraPlan, type ModulePlanRequest, type ModuleStackRead, type PlaceAnswer, type PlanRow, type PreflightCheck, type RecordUpsertRequest, type ShellSession, type ShellSessionRequest, type StackModule, type TeardownCall, type TeardownRequest, type TeardownStep, type IsoStoreRequest, type IsoStored, type WorkersApplyRequest, type WorkersPlanRequest } from '../builder.js';
import { FakeDayTwo } from './dayTwo.js';

/**
 * What a fake file-system stack's apply leaves, named as the OCI module's outputs are.
 *
 * @param owner - The cluster.
 * @returns The outputs.
 */
function filesOutputs_make(owner: string): Record<string, string> {
  return Object.fromEntries([['file_system_id', `ocid1.filesystem.oc1..fake-${owner}`], ['availability_domain', 'fake:AD-1']]);
}

/**
 * What a fake mount stack's apply leaves, named as the OCI module's outputs are.
 *
 * @param owner - The cluster.
 * @returns The outputs.
 */
function mountOutputs_make(owner: string): Record<string, string> {
  return Object.fromEntries([['mount_target_id', `ocid1.mounttarget.oc1..fake-${owner}`], ['mount_target_ip', '10.0.16.20'], ['export_path', `/${owner}-files`], ['vcn_cidr', '10.0.0.0/16']]);
}

/** What the fake network module makes, by kind, as the OCI module does. */
const NET_KINDS: ReadonlyArray<string> = ['networks', 'gateways', 'routetables', 'securitylists', 'subnets', 'bastions'];

/** What each module's stack makes, by kind, and what its apply leaves. */
const FAKE_MODULES: Readonly<Record<StackModule, { kinds: ReadonlyArray<string>; outputs: (owner: string) => Record<string, string> }>> = {
  net: { kinds: NET_KINDS, outputs: (owner: string): Record<string, string> => ({ vcn_id: `ocid1.vcn.oc1..fake-${owner}`, subnet_id: `ocid1.subnet.oc1..fake-${owner}`, bastion_id: `ocid1.bastion.oc1..fake-${owner}` }) },
  vmData: { kinds: ['volumes', 'backuppolicies', 'addresses'], outputs: (owner: string): Record<string, string> => ({ volume_id: `ocid1.volume.oc1..fake-${owner}`, availability_domain: 'fake:AD-1', public_ip_id: `ocid1.publicip.oc1..fake-${owner}`, public_ip: '203.0.113.10' }) },
  vmMachine: { kinds: ['securitygroups', 'instances', 'attachments'], outputs: (owner: string): Record<string, string> => ({ instance_id: `ocid1.instance.oc1..fake-${owner}`, image_id: 'ocid1.image.oc1..fake-ubuntu', private_ip: '10.40.0.10', private_ip_id: `ocid1.privateip.oc1..fake-${owner}` }) },
  clusterFiles: { kinds: ['filesystems'], outputs: filesOutputs_make },
  clusterMount: { kinds: ['securitygroups', 'mounttargets', 'exports', 'policies'], outputs: mountOutputs_make },
};

/**
 * One in-place change row on a fake stack's resource.
 *
 * @param type - The Terraform resource type.
 * @param kind - The neutral kind.
 * @param owner - Whose stack.
 * @param path - The attribute path changed.
 * @param from - Its value before.
 * @param to - Its value after.
 * @returns The plan row.
 */
function changeRow_make(type: string, kind: string, owner: string, path: string, from: string | null, to: string | null): PlanRow {
  return { action: 'change', kind, type, name: `${type}.${owner}`, changes: [{ path, before: from, after: to }] };
}

/**
 * The rows a fake `vmMachine` stack's plan writes for one changed input, or null when unrecognised.
 *
 * @param owner - Whose stack.
 * @param key - The input changed.
 * @param before - Its value applied.
 * @param after - Its value planned.
 * @returns The rows, or null.
 */
function fakeMachineChange_rows(owner: string, key: string, before: string | null, after: string | null): PlanRow[] | null {
  const half = (value: string | null): string | null => (value === null ? null : String(Number(value) / 2));
  if (key === 'vcpu') return [changeRow_make('oci_core_instance', 'instances', owner, 'shape_config.ocpus', half(before), half(after))];
  if (key === 'memory') return [changeRow_make('oci_core_instance', 'instances', owner, 'shape_config.memory_in_gbs', before, after)];
  if (key === 'disk') return [changeRow_make('oci_core_instance', 'instances', owner, 'source_details.boot_volume_size_in_gbs', before, after)];
  if (key === 'open') return [{ action: 'create', kind: 'securitygroups', type: 'oci_core_network_security_group_security_rule', name: `oci_core_network_security_group_security_rule.${owner}` }];
  if (key === 'os' || key === 'image') return ['destroy', 'create'].map((action): PlanRow => ({ action: action as PlanRow['action'], kind: 'instances', type: 'oci_core_instance', name: `oci_core_instance.${owner}` }));
  return null;
}

/**
 * The rows a fake `vmData` stack's plan writes for one changed input, or null when unrecognised.
 *
 * @param owner - Whose stack.
 * @param key - The input changed.
 * @param before - Its value applied.
 * @param after - Its value planned.
 * @returns The rows, or null.
 */
function fakeDataChange_rows(owner: string, key: string, before: string | null, after: string | null): PlanRow[] | null {
  if (key === 'data') return [changeRow_make('oci_core_volume', 'volumes', owner, 'size_in_gbs', before, after)];
  if (key === 'dataBackup') return [{ action: after === 'daily' ? 'create' : 'destroy', kind: 'backuppolicies', type: 'oci_core_volume_backup_policy_assignment', name: `oci_core_volume_backup_policy_assignment.${owner}` }];
  return null;
}

/**
 * The rows OCI's plan writes for one input changed on a stack applied: a
 * VM's size is its instance's shape config and boot disk changed in place,
 * its data's size its volume's, a port a security rule made or removed, its
 * OS a machine replaced; anything else a change on the module's first kind.
 *
 * @param module - The module.
 * @param owner - Whose stack.
 * @param key - The input changed.
 * @param before - Its value applied.
 * @param after - Its value planned.
 * @returns The rows.
 */
function fakeChange_rows(module: StackModule, owner: string, key: string, before: string | null, after: string | null): PlanRow[] {
  const rows: PlanRow[] | null = module === 'vmMachine' ? fakeMachineChange_rows(owner, key, before, after)
    : module === 'vmData' ? fakeDataChange_rows(owner, key, before, after) : null;
  return rows ?? [{ action: 'change', kind: FAKE_MODULES[module].kinds[0] as string, name: `${owner} ${key}` }];
}

/** The fake discovery image's shape. */
interface FakeIso {
  /** Its size in bytes. */
  bytes: number;
  /** How many chunks it comes in. */
  chunks: number;
  /** How long a chunk takes on its own clock, ms. */
  chunkMs: number;
  /** How many chunks pass in a tick of real time. */
  chunksPerTick: number;
}

/** The fake discovery image: its size, the chunks it comes in, how long each takes on its own clock (5.5 MB/s), and how many pass in a tick of real time. */
export const FAKE_ISO: Readonly<FakeIso> = Object.freeze({ bytes: 1_100_000_000, chunks: 100, chunkMs: 2_000, chunksPerTick: 20 });

/** The zones the fake region has, as the fake driver names them. */
const FAKE_ZONES: ReadonlyArray<string> = ['AD-1', 'AD-2', 'AD-3'];

/** What the fake world keeps of one cluster. */
interface FakeCluster {
  name: string;
  hosts: InstallerHost[];
  /** When each booted machine registers, epoch ms. */
  pending: Array<{ host: InstallerHost; at: number }>;
  installStarted?: number;
}

/**
 * A fake day-2 workers' stack, as the fake tenancy holds it.
 *
 * @example
 * const stack: FakeWorkerStack = { cluster: 'solo', batch: 0, count: 1, compartmentId, applied: false };
 */
export interface FakeWorkerStack {
  /** Whose. */
  cluster: string;
  /** Which batch, from 0. */
  batch: number;
  /** How many machines it makes. */
  count: number;
  /** The compartment it stands in. */
  compartmentId: string;
  /** Whether its machines were made. */
  applied: boolean;
}

/**
 * The world the fake builder and installer share.
 */
export class FakeBuildWorld {
  private readonly clusters: Map<string, FakeCluster> = new Map();
  /** The compartments made, by cluster. */
  readonly compartments: Map<string, string> = new Map();
  /** What a cluster's build made in its compartment, by kind, as the fake tenancy counts it (`resources_search`). */
  readonly held: Map<string, Partial<Record<'instances' | 'loadbalancers' | 'volumes' | 'buckets', number>>> = new Map();
  /** The spec each compartment's cluster was planned at, so the fake tenancy lists its machines at their sizes (what a price is worked from). */
  readonly heldSpec: Map<string, ClusterSpec> = new Map();
  /** The DNS zones the tenancy holds. */
  readonly zones: string[] = ['fake.example'];
  /** The stacks the tenancy holds, by id, as `stack_describe` reads them back; a test seeds them. */
  readonly stacks: Map<string, { state: string; compartmentId: string; baseDomain: string | null; spec: ClusterSpec | null }> = new Map();
  /** How many resources each stack's state holds; a stack not named holds 17. */
  readonly stackResources: Map<string, number> = new Map();
  /** What the teardowns removed, a line each, for a test to read. */
  readonly removed: string[] = [];
  /** The places under the tenancy's root, by name: their id, their tags and how many things stand in them that no module stack made. A test seeds one to adopt. */
  readonly places: Map<string, { id: string; tags: Record<string, string>; others: number }> = new Map();
  /** The module stacks, by id: whose, in which place, the variables last planned and applied. */
  readonly moduleStacks: Map<string, { module: StackModule; owner: string; tag: string; placeId: string; planned: Record<string, string>; applied: Record<string, string> | null }> = new Map();
  /** The freeform tags put on each instance, by id. */
  readonly instanceTags: Map<string, Record<string, string>> = new Map();
  /** What the tenancy keeps for stratus, by name (the vault's secrets); a name dropped is gone at once here. */
  readonly kept: Map<string, string> = new Map();
  /** The single A records written in a cluster's zone (CUBE's public host): the name to its address. */
  readonly records: Map<string, string> = new Map();
  /** The reserved addresses pointed at a machine: the address's id to the private address's. */
  readonly addressPoints: Map<string, string> = new Map();
  /** The shell sessions opened, newest last. */
  readonly sessions: Array<{ bastionId: string; privateIp: string }> = [];
  /** Each cluster's day-2 workers: their hosts at the installer and their nodes' certificates. */
  readonly dayTwo: FakeDayTwo;
  /** The day-2 workers' stacks, by id: whose, which batch, how many machines, and whether applied. */
  readonly workerStacks: Map<string, FakeWorkerStack> = new Map();
  private serial: number = 0;

  /**
   * @param tickMs - How long one tick of fake work takes.
   * @param applyTicks - How many ticks an apply takes: more, so a walk can leave and come back while one runs.
   */
  constructor(readonly tickMs: number = 0, readonly applyTicks: number = 3) {
    // A day-2 node joins its cluster's hosts: what the fake cluster lists as its nodes.
    this.dayTwo = new FakeDayTwo(tickMs, (cluster: string, host: InstallerHost): void => { this.cluster_resolve(cluster).hosts.push({ ...host, role: 'worker', ready: true, joined: true }); });
  }

  /**
   * Waits one tick, or several, unless stopped.
   *
   * @param ticks - How many.
   * @param signal - Stops the wait early.
   */
  async tick(ticks: number = 1, signal?: AbortSignal): Promise<void> {
    if (this.tickMs <= 0 || signal?.aborted === true) return;
    await new Promise<void>((resolve: () => void): void => {
      const timer: ReturnType<typeof setTimeout> = setTimeout(resolve, this.tickMs * ticks);
      signal?.addEventListener('abort', (): void => { clearTimeout(timer); resolve(); }, { once: true });
    });
  }

  /** A new id of a kind. */
  id_next(kind: string): string {
    this.serial++;
    return `fake-${kind}-${this.serial}`;
  }

  /** A cluster by name, made when first asked for. */
  cluster_resolve(name: string): FakeCluster {
    let cluster: FakeCluster | undefined = this.clusters.get(name);
    if (cluster === undefined) {
      cluster = { name, hosts: [], pending: [] };
      this.clusters.set(name, cluster);
    }
    return cluster;
  }

  /**
   * Boots a cluster's machines: each registers with the installer a few ticks apart.
   *
   * @param name - The cluster's name.
   * @param nodes - Its machines.
   */
  machines_boot(name: string, nodes: ReadonlyArray<SpecNode>): void {
    const cluster: FakeCluster = this.cluster_resolve(name);
    const now: number = Date.now();
    cluster.pending = nodes.map((node: SpecNode, index: number): { host: InstallerHost; at: number } => ({
      host: { id: `host-${node.name}`, name: node.name, zone: FAKE_ZONES[node.zoneIndex] ?? 'AD-1', role: 'auto', registered: '', ready: true },
      at: now + this.tickMs * (2 + index),
    }));
  }

  /**
   * The hosts registered by now.
   *
   * @param name - The cluster's name.
   * @returns The hosts.
   */
  hosts_now(name: string): InstallerHost[] {
    const cluster: FakeCluster = this.cluster_resolve(name);
    const now: number = Date.now();
    for (const entry of cluster.pending.filter((p): boolean => p.at <= now)) {
      cluster.hosts.push({ ...entry.host, registered: new Date(entry.at).toISOString() });
    }
    cluster.pending = cluster.pending.filter((p): boolean => p.at > now);
    return cluster.hosts.map((host: InstallerHost): InstallerHost => ({ ...host }));
  }
}

/** The fake cloud's build half. */
export class FakeCloudBuilder implements CloudBuilder {
  readonly id: string = 'fake';

  constructor(private readonly world: FakeBuildWorld) {}

  async zones_list(_region: string): Promise<string[]> {
    return [...this.world.zones];
  }

  async compartment_ensure(request: { cluster: string; region: string }, call: BuildCall): Promise<{ id: string; made: boolean }> {
    await this.world.tick(1, call.signal);
    const kept: string | undefined = this.world.compartments.get(request.cluster);
    if (kept !== undefined) return { id: kept, made: false };
    const id: string = `ocid1.compartment.oc1..fake-${request.cluster}`;
    this.world.compartments.set(request.cluster, id);
    call.log(`made the compartment clusters/${request.cluster}`);
    return { id, made: true };
  }

  /**
   * The fake tenancy's `clusters` compartment, where a cluster's kept file system lives.
   *
   * @param _request - The region, which the fake world has one of.
   * @param call - The step's log and stop.
   * @returns The compartment's id.
   *
   * @example
   * await builder.filesPlace_resolve({ region: 'us-ashburn-1' }, call); // 'ocid1.compartment.oc1..fake-clusters'
   */
  async filesPlace_resolve(_request: FilesPlaceRequest, call: BuildCall): Promise<string> {
    await this.world.tick(1, call.signal);
    return 'ocid1.compartment.oc1..fake-clusters';
  }

  async place_ensure(request: { name: string; region: string; tag: string }, call: BuildCall): Promise<PlaceAnswer> {
    await this.world.tick(1, call.signal);
    const kept = this.world.places.get(request.name);
    if (kept !== undefined) {
      call.log(`the compartment ${request.name} is there`);
      return { id: kept.id, made: false, tagged: kept.tags[request.tag] === request.name };
    }
    const id: string = `ocid1.compartment.oc1..fake-${request.name}`;
    this.world.places.set(request.name, { id, tags: { [request.tag]: request.name }, others: 0 });
    call.log(`made the compartment ${request.name}`);
    return { id, made: true, tagged: true };
  }

  async place_tag(request: { placeId: string; region: string; tag: string; name: string }, call: BuildCall): Promise<void> {
    const place = [...this.world.places.values()].find((entry): boolean => entry.id === request.placeId);
    if (place === undefined) throw new Error(`${request.placeId}: no such compartment`);
    place.tags[request.tag] = request.name;
    call.log(`compartment ${request.placeId} adopted: tagged ${request.tag}=${request.name}`);
  }

  async place_release(request: { placeId: string; region: string; tag: string; made: boolean }, _call: BuildCall): Promise<string> {
    const entry = [...this.world.places.entries()].find(([, place]): boolean => place.id === request.placeId);
    if (entry === undefined) return `the compartment ${request.placeId} was gone already`;
    if (!request.made) {
      delete entry[1].tags[request.tag];
      this.world.removed.push(`untag ${entry[0]}`);
      return `the compartment ${request.placeId} is kept (it was adopted, not made); its ${request.tag} tag is removed`;
    }
    this.world.places.delete(entry[0]);
    this.world.removed.push(`compartment ${entry[0]}`);
    return `the compartment ${request.placeId}: deletion requested (OCI removes it in its own time)`;
  }

  async modulePlan_run(request: ModulePlanRequest, call: BuildCall): Promise<InfraPlan> {
    await this.world.tick(2, call.signal);
    let stackRef: string | undefined = request.stackRef
      ?? [...this.world.moduleStacks.entries()].find(([, stack]): boolean => stack.module === request.module && stack.placeId === request.placeId && stack.owner === request.owner.name && stack.tag === request.owner.tag)?.[0];
    if (stackRef === undefined) {
      stackRef = `fake-stack-${request.module}-${request.owner.name}`;
      this.world.moduleStacks.set(stackRef, { module: request.module, owner: request.owner.name, tag: request.owner.tag, placeId: request.placeId, planned: {}, applied: null });
      call.log(`stack ${stackRef} made in ${request.placeId}`);
    }
    const stack = this.world.moduleStacks.get(stackRef);
    if (stack === undefined) throw new Error(`${stackRef}: no such stack`);
    stack.planned = { ...request.inputs };
    const rows: PlanRow[] = stack.applied === null
      ? FAKE_MODULES[request.module].kinds.map((kind: string): PlanRow => ({ action: 'create', kind, name: `${request.owner.name}-${kind}` }))
      : Object.keys(stack.planned).filter((key: string): boolean => stack.planned[key] !== stack.applied?.[key])
        .flatMap((key: string): PlanRow[] => fakeChange_rows(request.module, request.owner.name, key, stack.applied?.[key] ?? null, stack.planned[key] ?? null));
    call.log(`plan: ${rows.length} changes`);
    return { ref: `fake-plan-${stackRef}`, rows, stackRef };
  }

  async moduleApply_run(request: { region: string; stackRef: string; plan: InfraPlan; label: string }, call: BuildCall): Promise<Record<string, string>> {
    await this.world.tick(this.world.applyTicks, call.signal);
    const stack = this.world.moduleStacks.get(request.stackRef);
    if (stack === undefined) throw new Error(`${request.stackRef}: no such stack`);
    const outputs: Record<string, string> = FAKE_MODULES[stack.module].outputs(stack.owner);
    // An empty image asks for the newest; what was made from is what a later plan pins.
    stack.applied = { ...stack.planned, ...(stack.planned['image'] === '' ? { image: outputs['image_id'] ?? '' } : {}) };
    call.log(`apply: ${request.plan.rows.length} changes made`);
    return outputs;
  }

  async instance_tag(request: { region: string; instanceId: string; tags: Readonly<Record<string, string>> }, call: BuildCall): Promise<void> {
    this.world.instanceTags.set(request.instanceId, { ...(this.world.instanceTags.get(request.instanceId) ?? {}), ...request.tags });
    call.log(`tagged ${request.instanceId}`);
  }

  async moduleStacks_read(request: { region: string; placeId: string; tag: string; owner: string }): Promise<ModuleStackRead[]> {
    return [...this.world.moduleStacks.entries()]
      .filter(([, stack]): boolean => stack.placeId === request.placeId && stack.tag === request.tag && stack.owner === request.owner)
      .map(([stackRef, stack]): ModuleStackRead => ({ module: stack.module, stackRef, inputs: { ...(stack.applied ?? stack.planned) }, outputs: stack.applied === null ? {} : FAKE_MODULES[stack.module].outputs(stack.owner) }));
  }

  async keep_read(request: { region: string; name: string }): Promise<string | null> {
    return this.world.kept.get(request.name) ?? null;
  }

  async keep_write(request: { region: string; name: string; content: string }, call: BuildCall): Promise<void> {
    await this.world.tick(1, call.signal);
    this.world.kept.set(request.name, request.content);
    call.log(`saved ${request.name} in the tenancy`);
  }

  async keep_drop(request: { region: string; name: string }, call: BuildCall): Promise<boolean> {
    const had: boolean = this.world.kept.delete(request.name);
    if (had) call.log(`removed ${request.name} from the tenancy`);
    return had;
  }

  /**
   * A fake Resource Manager job's wait: a tick at a time, saying what it is doing as the real one's does.
   *
   * @param kind - The job's kind.
   * @param ticks - How many ticks it takes.
   * @param call - The step's call.
   */
  private async job_wait(kind: string, ticks: number, call: BuildCall): Promise<void> {
    for (let tick: number = 0; tick < ticks && !call.signal.aborted; tick++) {
      call.wait_say?.(jobWait_text(kind, tick === 0 ? 'ACCEPTED' : 'IN_PROGRESS', tick === 0 ? null : `${String(tick)} of ${String(ticks - 1)} destroyed`));
      await this.world.tick(1, call.signal);
    }
  }

  async moduleDestroy_run(request: { region: string; stackRef: string; label: string }, call: BuildCall): Promise<string[]> {
    await this.job_wait('destroy', 2, call);
    const stack = this.world.moduleStacks.get(request.stackRef);
    const gone: string[] = [];
    if (stack?.applied !== null && stack !== undefined) gone.push(`${FAKE_MODULES[stack.module].kinds.length} resources the stack held`);
    this.world.moduleStacks.delete(request.stackRef);
    this.world.removed.push(`stack ${request.stackRef}`);
    gone.push(`the stack ${request.stackRef}`);
    return gone;
  }

  readonly vmShape: string = 'VM.Standard.E5.Flex';

  async address_point(request: { region: string; publicIpId: string; privateIpId: string }, call: BuildCall): Promise<void> {
    await this.world.tick(1, call.signal);
    this.world.addressPoints.set(request.publicIpId, request.privateIpId);
    call.log(`address ${request.publicIpId} → ${request.privateIpId}`);
  }

  async shellSession_open(request: ShellSessionRequest, call: BuildCall): Promise<ShellSession> {
    await this.world.tick(1, call.signal);
    this.world.sessions.push({ bastionId: request.bastionId, privateIp: request.privateIp });
    return { sessionId: `ocid1.bastionsession.oc1..fake-${this.world.sessions.length}`, host: `host.bastion.${request.region}.fake.example` };
  }

  /**
   * A fake image's transfer: its bytes in chunks on a clock of their own (each chunk a few seconds of it), said
   * through the one transfer watch the real copy uses; a tick of real time every few chunks.
   *
   * @param call - The step.
   */
  private async isoTransfer_run(call: BuildCall): Promise<void> {
    let clock: number = Date.now();
    const watch: TransferWatch = new TransferWatch(FAKE_ISO.bytes, transferSay_make(call), (): number => clock);
    for (let chunk: number = 0; chunk < FAKE_ISO.chunks && !call.signal.aborted; chunk++) {
      clock += FAKE_ISO.chunkMs;
      watch.bytes_take(FAKE_ISO.bytes / FAKE_ISO.chunks);
      if ((chunk + 1) % FAKE_ISO.chunksPerTick === 0) await this.world.tick(1, call.signal);
    }
    watch.end_say();
  }

  async preflight(request: { cluster: string; spec: ClusterSpec; region: string; baseDomain: string; compartmentId: string }, call: BuildCall): Promise<PreflightCheck[]> {
    await this.world.tick(1, call.signal);
    const checks: PreflightCheck[] = [
      { name: 'credential', ok: true, note: 'the fake API key works' },
      { name: 'tag namespace', ok: true, note: 'mise-cluster exists' },
      { name: 'load balancers', ok: true, note: '3 needed, 7 free' },
      { name: 'zone', ok: true, note: `${request.baseDomain} resolves` },
    ];
    for (const check of checks) call.log(`${check.ok ? 'ok' : 'NO'}  ${check.name}: ${check.note}`);
    return checks;
  }

  /**
   * Stores the discovery image: the fake transfer runs first, its bytes reported as the real one's are.
   *
   * @param request - Where it goes.
   * @param call - The step.
   * @returns What was stored.
   *
   * @example
   * const stored: IsoStored = await builder.iso_store({ cluster: 'trial', compartmentId, url }, call);
   */
  async iso_store(request: IsoStoreRequest, call: BuildCall): Promise<IsoStored> {
    await this.isoTransfer_run(call);
    const object: string = request.object ?? `${request.cluster}-discovery.iso`;
    this.world.held.set(request.compartmentId, { ...this.world.held.get(request.compartmentId), buckets: 1 });
    call.log(`stored ${object} in stratus-iso, linked for 7 days`);
    return { object, expires: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(), link: `https://objectstorage.example/p/fake/${object}`, linkId: this.world.id_next('link') };
  }

  async infra_plan(request: { cluster: string; spec: ClusterSpec; region: string; isoObject: string; stackRef?: string; compartmentId?: string; baseDomain?: string; isoLink?: string }, call: BuildCall): Promise<InfraPlan> {
    await this.world.tick(3, call.signal);
    const planned: string | undefined = request.compartmentId ?? this.world.compartments.get(request.cluster);
    if (planned !== undefined) this.world.heldSpec.set(planned, request.spec);
    if (request.stackRef !== undefined) {
      // A built stack re-planned: nothing to make, OCI's own tags to strip.
      const drift: PlanRow[] = specNodes_build(request.cluster, request.spec, FAKE_ZONES.length).map((node: SpecNode): PlanRow => ({ action: 'change', kind: 'instances', name: node.name, drift: true }));
      call.log(`plan job done: 0 to create, ${drift.length} to change, 0 to destroy`);
      return { ref: this.world.id_next('plan'), rows: drift };
    }
    const nodes: SpecNode[] = specNodes_build(request.cluster, request.spec, FAKE_ZONES.length);
    const create = (kind: string, name: string): PlanRow => ({ action: 'create', kind, name });
    const rows: PlanRow[] = [
      ...nodes.map((node: SpecNode): PlanRow => create('instances', node.name)),
      ...nodes.map((node: SpecNode): PlanRow => create('volumes', `${node.name}-boot`)),
      create('loadbalancers', `${request.cluster}-api`), create('loadbalancers', `${request.cluster}-api-int`), create('loadbalancers', `${request.cluster}-apps`),
      create('networks', `${request.cluster}-vcn`),
      create('subnets', 'private'), create('subnets', 'private-ocp'), create('subnets', 'public'),
      create('securitygroups', 'cluster-lb'), create('securitygroups', 'cluster-controlplane'), create('securitygroups', 'cluster-compute'),
      create('image', `${request.cluster}-discovery`),
    ];
    call.log(`plan job done: ${rows.length} to create, 0 to change, 0 to destroy`);
    return { ref: this.world.id_next('plan'), rows, stackRef: this.world.id_next('stack') };
  }

  async infra_apply(request: { cluster: string; plan: InfraPlan; region: string; stackRef?: string }, call: BuildCall): Promise<InfraOutputs> {
    for (let i: number = 0; i < 4 && call.signal.aborted !== true; i++) {
      await this.world.tick(Math.max(1, Math.ceil(this.world.applyTicks / 3)), call.signal);
      call.log(`apply job: ${Math.round(((i + 1) / 4) * request.plan.rows.length)} of ${request.plan.rows.length} created`);
    }
    const nodes: SpecNode[] = request.plan.rows
      .filter((row: PlanRow): boolean => row.kind === 'instances')
      .map((row: PlanRow, index: number): SpecNode => ({ name: row.name, role: row.name.includes('-cp-') ? 'plane' : 'worker', vcpu: 0, ramGib: 0, zoneIndex: index % FAKE_ZONES.length }));
    this.world.machines_boot(request.cluster, nodes);
    const place: string | undefined = this.world.compartments.get(request.cluster);
    if (place !== undefined) this.world.held.set(place, { ...this.world.held.get(place), instances: nodes.length, loadbalancers: 3, volumes: nodes.length });
    return {
      apiIp: '10.0.0.10', apiIntIp: '10.0.0.11', appsIp: '10.0.0.12', stackRef: request.stackRef ?? request.plan.stackRef ?? this.world.id_next('stack'),
      manifests: [{ name: 'oci-dynamic-custom-manifest.yml', content: '# the fake cloud controller and CSI driver\n' }],
    };
  }

  async dns_upsert(request: { cluster: string; baseDomain: string; outputs: InfraOutputs; compartmentId: string; region: string }, call: BuildCall): Promise<string[]> {
    await this.world.tick(1, call.signal);
    const names: string[] = [`api.${request.cluster}.${request.baseDomain}`, `api-int.${request.cluster}.${request.baseDomain}`, `*.apps.${request.cluster}.${request.baseDomain}`];
    call.log(`upserted ${names.join(', ')}`);
    return names;
  }

  record_upsert(request: RecordUpsertRequest, call: BuildCall): Promise<void> {
    this.world.records.set(request.name, request.address);
    call.log(`upserted ${request.name} -> ${request.address}`);
    return Promise.resolve();
  }

  async stackResources_count(request: { region: string; stackRef: string }): Promise<number> {
    return this.world.stackResources.get(request.stackRef) ?? 17;
  }

  /**
   * Plans a batch of day-2 workers as Oracle's `add-nodes` would: its machines
   * named on from the cluster's compute nodes, their boot volumes, the day-2
   * image, and each machine's two ingress backends.
   *
   * @param request - The batch.
   * @param call - The step's log and stop.
   * @returns The plan, with its stack.
   *
   * @example
   * ```ts
   * const plan: InfraPlan = await builder.workersPlan_run(request, call);
   * ```
   */
  async workersPlan_run(request: WorkersPlanRequest, call: BuildCall): Promise<InfraPlan> {
    await this.world.tick(2, call.signal);
    const stackRef: string = request.stackRef ?? `fake-workers-${request.cluster}-${String(request.batch + 1)}`;
    const kept: FakeWorkerStack | undefined = this.world.workerStacks.get(stackRef);
    if (kept?.applied === true) return { ref: this.world.id_next('plan'), rows: [], stackRef };
    this.world.workerStacks.set(stackRef, { cluster: request.cluster, batch: request.batch, count: request.count, compartmentId: request.compartmentId, applied: false });
    const rows: PlanRow[] = this.workerNames_derive(request.cluster, request.batch, request.count).flatMap((name: string): PlanRow[] => [
      { action: 'create', kind: 'instances', name }, { action: 'create', kind: 'volumes', name: `${name}-boot` },
      { action: 'create', kind: 'backends', name: `${name}-ingress-http` }, { action: 'create', kind: 'backends', name: `${name}-ingress-https` },
    ]);
    rows.push({ action: 'create', kind: 'image', name: `${request.cluster}-day-2` });
    call.log(`workers plan job done: ${String(rows.length)} to create, 0 to change, 0 to destroy`);
    return { ref: this.world.id_next('plan'), rows, stackRef };
  }

  /**
   * The names a batch's machines take: `<cluster>-compute-<n>`, numbered on from the batches before it.
   *
   * @param cluster - The cluster.
   * @param batch - The batch.
   * @param count - How many.
   * @returns The names.
   */
  private workerNames_derive(cluster: string, batch: number, count: number): string[] {
    const before: number = [...this.world.workerStacks.values()].filter((stack: FakeWorkerStack): boolean => stack.cluster === cluster && stack.batch < batch).reduce((sum: number, stack: FakeWorkerStack): number => sum + stack.count, 0);
    return Array.from({ length: count }, (_unused: unknown, index: number): string => `${cluster}-compute-${String(before + index + 1)}`);
  }

  async workersApply_run(request: WorkersApplyRequest, call: BuildCall): Promise<void> {
    await this.world.tick(this.world.applyTicks, call.signal);
    const stack: FakeWorkerStack | undefined = this.world.workerStacks.get(request.stackRef);
    if (stack === undefined) throw new Error(`${request.stackRef}: no such stack`);
    stack.applied = true;
    this.world.dayTwo.machines_boot(request.cluster, this.workerNames_derive(request.cluster, stack.batch, stack.count));
    const instances: number = (this.world.held.get(stack.compartmentId)?.instances ?? 0) + stack.count;
    const volumes: number = (this.world.held.get(stack.compartmentId)?.volumes ?? 0) + stack.count;
    this.world.held.set(stack.compartmentId, { ...this.world.held.get(stack.compartmentId), instances, volumes });
    call.log(`workers apply job: ${String(request.plan.rows.length)} created`);
  }

  /**
   * The teardown's `workers` step in the fake tenancy: every workers' stack of the cluster, recorded or found by its tag.
   *
   * @param request - The teardown.
   * @returns What went, or null when there were none.
   */
  private workerStacks_drop(request: TeardownRequest): string | null {
    const found: string[] = [...this.world.workerStacks.entries()].filter(([, stack]): boolean => stack.cluster === request.cluster).map(([id]): string => id);
    const stacks: string[] = [...new Set([...(request.workerStackRefs ?? []), ...found])].filter((id: string): boolean => this.world.workerStacks.has(id));
    for (const id of stacks) this.world.workerStacks.delete(id);
    return stacks.length === 0 ? null : `${String(stacks.length)} day-2 workers' stack${stacks.length === 1 ? '' : 's'} and their machines`;
  }

  async teardown_run(request: TeardownRequest, call: TeardownCall): Promise<string[]> {
    const gone: string[] = [];
    // One tick a step, each kept on the record as the real cloud's are.
    const step_run = async (name: TeardownStep, work: () => string | null, job: boolean = false): Promise<void> => {
      const went: string | null = await teardownStep_run(call, name, async (): Promise<string | null> => {
        // The stack's destroy is a Resource Manager job, as long as an apply: it says what it is doing while it runs.
        if (job) await this.job_wait('destroy', this.world.applyTicks, call);
        else await this.world.tick(1, call.signal);
        return work();
      });
      if (went === null) return;
      gone.push(went);
      call.log(`removed ${went}`);
    };
    const held = (change: Partial<Record<'instances' | 'loadbalancers' | 'volumes' | 'buckets', number>>): void => {
      this.world.held.set(request.compartmentId, { ...this.world.held.get(request.compartmentId), ...change });
    };
    await step_run('workers', (): string | null => this.workerStacks_drop(request));
    await step_run('destroy', (): string | null => { held({ instances: 0, loadbalancers: 0, volumes: 0 }); return request.stackRef === undefined ? null : `the stack's resources (${request.stackRef})`; }, request.stackRef !== undefined);
    await step_run('dns', (): string | null => {
      if (request.baseDomain === '') return null;
      for (const name of request.zoneRecords ?? []) this.world.records.delete(name);
      return `${String(3 + (request.zoneRecords?.length ?? 0))} DNS records`;
    });
    await step_run('image', (): string | null => {
      held({ buckets: 0 });
      const images: string[] = [...(request.isoObject !== undefined ? [request.isoObject] : []), ...(request.workerImages ?? []).map((image): string => image.object)];
      return images.length === 0 ? null : images.length === 1 ? `the image ${images[0] ?? ''} and its link` : `the images ${images.join(', ')} and their links`;
    });
    await step_run('volumes', (): string | null => request.volumeIds.length === 0 ? null : `${request.volumeIds.length} volumes the cluster made`);
    await step_run('stack', (): string | null => {
      if (request.stackRef === undefined) return null;
      this.world.stacks.delete(request.stackRef);
      this.world.stackResources.set(request.stackRef, 0);
      return 'the stack itself';
    });
    await step_run('compartment', (): string | null => {
      if (this.world.compartments.get(request.cluster) !== request.compartmentId) return null;
      this.world.compartments.delete(request.cluster);
      return `the compartment clusters/${request.cluster}`;
    });
    this.world.removed.push(...gone);
    return gone;
  }

  async stack_describe(stackId: string, _region: string): Promise<{ state: string; compartmentId: string; baseDomain: string | null; spec: ClusterSpec | null }> {
    const kept = this.world.stacks.get(stackId);
    if (kept === undefined) throw new Error(`${stackId}: no such stack`);
    return { ...kept };
  }
}

/** How the fake installer names a day-2 cluster: `day2-<name>`. */
const DAY_TWO_PREFIX: string = 'day2-';

/** The fake installer. */
export class FakeInstaller implements Installer {
  readonly id: string = 'fake';
  private readonly roles: Map<string, 'master' | 'worker'> = new Map();
  readonly deleted: string[] = [];
  /** Each cluster asked for, by name, and the control-plane count it was asked with. */
  readonly created: Map<string, number> = new Map();
  /** Each cluster asked for, by name, and whether it was asked for in FIPS mode. */
  readonly fips: Map<string, boolean> = new Map();
  /** Each cluster imported as a day-2 cluster, by name, in order. */
  readonly imported: string[] = [];
  /**
   * The next install start to refuse, by cluster name, and the message its
   * event log says it with: the install is put back to `ready` at once, as
   * Red Hat's hosted installer does when it cannot write the install config.
   * A refusal is used once; the start after it installs.
   */
  readonly refusals: Map<string, string> = new Map();
  /** Each cluster's event log, by name, newest first. */
  readonly events: Map<string, InstallerEvent[]> = new Map();

  constructor(private readonly world: FakeBuildWorld, private readonly installTicks: number = 6) {}

  async cluster_create(request: ClusterCreateRequest): Promise<InstallerIds> {
    await this.world.tick(1);
    this.created.set(request.name, request.controlPlaneCount);
    this.fips.set(request.name, request.fips);
    this.world.cluster_resolve(request.name);
    return { clusterId: `cluster-${request.name}`, infraEnvId: `infraenv-${request.name}` };
  }

  async isoUrl_get(ids: InstallerIds): Promise<{ url: string; expires: string }> {
    return { url: `https://installer.example/${ids.infraEnvId}/discovery.iso`, expires: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString() };
  }

  async manifests_upload(_ids: InstallerIds, _manifests: ReadonlyArray<PlatformManifest>): Promise<void> {
    await this.world.tick(1);
  }

  async hosts_list(ids: InstallerIds): Promise<InstallerHost[]> {
    const hosts: InstallerHost[] = ids.clusterId.startsWith(DAY_TWO_PREFIX)
      ? this.world.dayTwo.hosts_now(ids.clusterId.slice(DAY_TWO_PREFIX.length))
      : this.world.hosts_now(ids.clusterId.replace(/^cluster-/, ''));
    return hosts.map((host: InstallerHost): InstallerHost => ({ ...host, role: this.roles.get(host.name) ?? host.role }));
  }

  async dayTwo_import(ids: InstallerIds, request: DayTwoImportRequest): Promise<DayTwoImport> {
    await this.world.tick(1);
    if (!ids.clusterId.startsWith('cluster-')) throw new Error(`${ids.clusterId}: no such cluster`);
    this.imported.push(request.name);
    return { clusterId: `${DAY_TWO_PREFIX}${request.name}`, version: '4.22.3' };
  }

  async dayTwoEnv_create(request: DayTwoEnvRequest): Promise<string> {
    await this.world.tick(1);
    return `day2env-${request.name}`;
  }

  host_install(ids: InstallerIds, host: InstallerHost): Promise<void> {
    this.world.dayTwo.host_install(ids.clusterId.slice(DAY_TWO_PREFIX.length), host.id);
    return Promise.resolve();
  }

  async role_set(_ids: InstallerIds, host: InstallerHost, role: 'master' | 'worker'): Promise<void> {
    this.roles.set(host.name, role);
  }

  /**
   * Starts the install, or refuses it once as {@link refusals} says: then the cluster stands ready again and its
   * event log says why.
   *
   * @param ids - The cluster's ids.
   *
   * @example
   * ```ts
   * installer.refusals.set('trial', 'fips: Forbidden');
   * await installer.install_start({ clusterId: 'cluster-trial', infraEnvId: 'infraenv-trial' });
   * ```
   */
  async install_start(ids: InstallerIds): Promise<void> {
    const name: string = ids.clusterId.replace(/^cluster-/, '');
    const refusal: string | undefined = this.refusals.get(name);
    const at: string = new Date().toISOString();
    if (refusal === undefined) {
      this.world.cluster_resolve(name).installStarted = Date.now();
      this.event_add(name, { at, severity: 'info', name: 'cluster_status_updated', message: 'Updated status of the cluster to preparing-for-installation' });
      return;
    }
    // Refused while it prepares: the cluster stands ready again, and only its event log says why.
    this.refusals.delete(name);
    this.event_add(name, { at, severity: 'warning', name: 'prepare_installation_failed', message: `Failed to prepare the installation due to an unexpected error: ${refusal}` });
    this.event_add(name, { at, severity: 'info', name: 'cluster_status_updated', message: 'Updated status of the cluster to ready' });
  }

  /**
   * Writes one event at the head of a cluster's log.
   *
   * @param name - The cluster.
   * @param event - The event.
   */
  private event_add(name: string, event: InstallerEvent): void {
    this.events.set(name, [event, ...(this.events.get(name) ?? [])]);
  }

  /**
   * The cluster's event log, newest first.
   *
   * @param ids - The cluster's ids.
   * @param limit - At most this many.
   * @returns The events.
   *
   * @example
   * ```ts
   * const events: InstallerEvent[] = await installer.events_list({ clusterId: 'cluster-trial', infraEnvId: 'infraenv-trial' }, 50);
   * ```
   */
  events_list(ids: InstallerIds, limit: number): Promise<InstallerEvent[]> {
    return Promise.resolve((this.events.get(ids.clusterId.replace(/^cluster-/, '')) ?? []).slice(0, limit));
  }

  async install_status(ids: InstallerIds): Promise<InstallStatus> {
    const started: number | undefined = this.world.cluster_resolve(ids.clusterId.replace(/^cluster-/, '')).installStarted;
    if (started === undefined) return { state: 'ready', percent: 0, note: 'ready to install', phase: 'ready' };
    const span: number = Math.max(this.world.tickMs * this.installTicks, 1);
    const percent: number = this.world.tickMs <= 0 ? 100 : Math.min(100, Math.round(((Date.now() - started) / span) * 100));
    return percent >= 100 ? { state: 'installed', percent: 100, note: 'installed' } : { state: 'installing', percent, note: percent < 50 ? 'writing the image to disk' : 'waiting for the control plane' };
  }

  async kubeconfig_get(ids: InstallerIds): Promise<string> {
    return `# the fake cluster ${ids.clusterId}'s kubeconfig\napiVersion: v1\nkind: Config\n`;
  }

  async credentials_get(ids: InstallerIds): Promise<InstallerCredentials> {
    return { username: 'kubeadmin', password: 'fake-password', consoleUrl: `https://console.apps.${ids.clusterId}.fake.example` };
  }

  async cluster_delete(ids: InstallerIds): Promise<void> {
    this.deleted.push(ids.clusterId);
  }
}
