/**
 * @file Bringing this host's cache of VMs in line with the tenancy
 * (docs/stratus.adoc, D16: the tenancy is the truth, a host's records its
 * cache): the VMs stratus built read in, those the tenancy moved past read
 * again or marked, and what runs of each (its size, ports, backups, OS) read
 * on every listing.
 *
 * Key components:
 * - VmTenancyContext: the stores, the cloud and the region a reading runs over.
 * - vmCache_reconcile: the cache brought in line with what the tenancy runs.
 * - vmStands_refresh: the tenancy searched, and the cache brought in line.
 *
 * Typical usage:
 * ```ts
 * const { notes } = await vmStands_refresh(context);
 * ```
 *
 * Dependencies: the VMs' finding, keeping and building (`found.ts`, `keep.ts`, `build.ts`).
 */
import { planFile_derive } from './build.js';
import { vmsFound_read, vmTakeover_run, type FoundVm } from './found.js';
import { vmChris_adopt, vmDeclared_adopt, vmKept_read, vmLock_adopt, type VmKept } from './keep.js';
import type { VmRecord, VmStore } from './state.js';
import type { CloudBuilder } from '../cloud/builder.js';
import type { CloudDriver, CloudInstance, CloudVolume } from '../cloud/driver.js';
import type { NetStore } from '../net/state.js';

/**
 * What reading the tenancy for VMs runs over: the session's stores, its cloud and its region.
 *
 * @example
 * ```ts
 * const context: VmTenancyContext = { store, nets, driver, builder, region: (): string => 'us-ashburn-1' };
 * ```
 */
export interface VmTenancyContext {
  /** The VMs this host keeps. */
  readonly store: VmStore;
  /** The networks this host keeps. */
  readonly nets: NetStore;
  /** The cloud's read half. */
  readonly driver: CloudDriver;
  /** The cloud's build half, or null when it has none. */
  readonly builder: CloudBuilder | null;
  /** The session's region, or null when not connected. */
  readonly region: () => string | null;
}

/**
 * Whether a VM has a plan waiting on its apply or a teardown step running on this host.
 *
 * @param store - The VM store.
 * @param name - The VM's name.
 * @returns True when busy.
 */
function vmAct_isBusy(store: VmStore, name: string): boolean {
  return store.file_read(name, planFile_derive('data')) !== null
    || store.file_read(name, planFile_derive('machine')) !== null
    || Object.values(store.record_read(name)?.teardown?.steps ?? {}).some((step): boolean => step.state === 'running');
}

/**
 * Runs a VM takeover from the tenancy into this host's cache, recording any refusal or error note.
 *
 * @param context - The session.
 * @param region - The region searched.
 * @param name - The VM's name.
 * @param notes - Where error notes are appended.
 * @returns True when the VM was taken into the cache.
 */
async function vmTakeover_try(context: VmTenancyContext, region: string, name: string, notes: string[]): Promise<boolean> {
  try {
    const took = await vmTakeover_run({ store: context.store, nets: context.nets, driver: context.driver, builder: context.builder, region }, name);
    if ('error' in took) { notes.push(took.error); return false; }
    return 'taken' in took;
  } catch (error: unknown) {
    notes.push(`${name}: not read from the tenancy (${error instanceof Error ? error.message : String(error)})`);
    return false;
  }
}

/**
 * Whether a running instance differs in id, vCPUs, or memory from what the cache last saw.
 *
 * @param seen - What the cache last saw.
 * @param instance - The running instance in the tenancy.
 * @returns True when the instance was rebuilt or resized.
 */
function instanceMoved_is(seen: NonNullable<VmRecord['seen']>, instance: CloudInstance): boolean {
  return seen.instanceId !== instance.id
    || (instance.vcpus !== undefined && seen.vcpus !== instance.vcpus)
    || (instance.memoryGib !== undefined && seen.memoryGib !== instance.memoryGib);
}

/**
 * Reconciles one cached VM record synchronously against what the tenancy runs, and reports whether a takeover is needed.
 *
 * @param store - The VM store.
 * @param name - The VM's name.
 * @param record - Its cached record.
 * @param there - Its entry in the tenancy search, or undefined when gone.
 * @returns True when the VM needs `vmTakeover_try` (never built here, or its running instance moved/resized).
 */
function cachedVm_reconcile(
  store: VmStore,
  name: string,
  record: VmRecord,
  there: FoundVm | undefined,
): boolean {
  const stands: boolean = record.built !== undefined || (record.dataOutputs !== undefined && record.gone === undefined);
  if (there === undefined) {
    if (stands) store.record_update(name, (current: VmRecord): void => {
      delete current.built; delete current.machineOutputs; delete current.machineStackRef; delete current.dataOutputs; delete current.dataStackRef; delete current.seen; delete current.machineGone;
      current.gone = new Date().toISOString();
    });
    return false;
  }
  const instance = there.instance;
  if (instance === null) {
    if (record.built !== undefined) store.record_update(name, (current: VmRecord): void => {
      delete current.built; delete current.machineOutputs; delete current.machineStackRef; delete current.seen;
      current.machineGone = new Date().toISOString();
    });
    return false;
  }
  if (record.built === undefined) return true;
  if (record.seen === undefined) {
    store.record_update(name, (current: VmRecord): void => { current.seen = { instanceId: instance.id, vcpus: instance.vcpus ?? 0, memoryGib: instance.memoryGib ?? 0 }; });
    return false;
  }
  return instanceMoved_is(record.seen, instance);
}

/**
 * Brings this host's cache in line with the tenancy (docs/stratus.adoc, D16:
 * the tenancy is the truth, a host's records its cache). A VM stratus built
 * that the cache lacks is read in from its stacks and the vault; a cached VM
 * the tenancy has moved past (its machine rebuilt, resized, or torn down from
 * another session) is read again or marked so. A VM made outside stratus
 * stays found, read and never acted on. A VM with an act in flight here (a
 * plan waiting on its apply, a teardown running) is left as it is.
 *
 * @param context - The session.
 * @param region - The region searched.
 * @param tenancy - Every VM the tenancy runs there.
 * @returns The VMs that stay found (not read into the cache), and a line for each the cache could not read.
 *
 * @example
 * ```ts
 * const { found, notes } = await vmCache_reconcile(context, region, await vmsFound_read(context.driver, region));
 * ```
 */
export async function vmCache_reconcile(context: VmTenancyContext, region: string, tenancy: ReadonlyArray<FoundVm>): Promise<{ found: FoundVm[]; notes: string[] }> {
  const notes: string[] = [];
  const found: FoundVm[] = [];
  const busy = (name: string): boolean => vmAct_isBusy(context.store, name);
  const byName: Map<string, FoundVm> = new Map(tenancy.map((vm: FoundVm): [string, FoundVm] => [vm.name, vm]));
  for (const vm of tenancy) {
    if (context.store.record_read(vm.name) !== null) continue;
    if (!vm.tagged || !await vmTakeover_try(context, region, vm.name, notes)) found.push(vm);
  }
  for (const name of context.store.names_list()) {
    const record: VmRecord | null = context.store.record_read(name);
    if (record === null || record.region !== region || busy(name)) continue;
    if (cachedVm_reconcile(context.store, name, record, byName.get(name))) {
      await vmTakeover_try(context, region, name, notes);
    }
  }
  await vmTruth_read(context, region, byName, busy);
  return { found, notes };
}

/**
 * Reads what runs of one cached VM (its instance sizes, boot and data volume sizes, open ports, backups, OS) and records `stands`.
 *
 * @param context - The session.
 * @param region - The region read.
 * @param name - The VM's name.
 * @param record - Its cached record.
 * @param instance - Its running instance, or null.
 * @param volumes - The volumes in its compartment.
 */
async function vmStands_record(
  context: VmTenancyContext,
  region: string,
  name: string,
  record: VmRecord,
  instance: CloudInstance | null,
  volumes: ReadonlyArray<CloudVolume>,
): Promise<void> {
  const volumeId: string | undefined = record.dataOutputs?.['volume_id'];
  const disk: number | null = instance === null ? null : volumes.find((volume: CloudVolume): boolean => volume.boot && volume.attachedTo === instance.id)?.sizeGib ?? null;
  const data: number | null = volumeId === undefined ? null : volumes.find((volume: CloudVolume): boolean => volume.id === volumeId)?.sizeGib ?? null;
  const facts = await vmFacts_read(context.driver, region, instance, volumeId === undefined || data === null ? null : volumeId);
  const at: string = new Date().toISOString();
  context.store.record_update(name, (current: VmRecord): void => {
    if (instance === null && data === null) delete current.stands;
    else current.stands = { at, vcpu: instance?.vcpus ?? null, memory: instance?.memoryGib ?? null, disk, data, ...facts };
  });
}

/**
 * Reads a VM's kept secret from the vault and adopts newer declarations, locks, and ChRIS records into the cache.
 *
 * @param context - The session.
 * @param name - The VM's name.
 * @param region - The region read.
 */
async function vmVault_adopt(context: VmTenancyContext, name: string, region: string): Promise<void> {
  try {
    const builder: CloudBuilder | null = context.builder;
    if (builder === null) return;
    const kept: VmKept | null = await vmKept_read(builder, name, region);
    vmDeclared_adopt(context.store, name, kept);
    vmLock_adopt(context.store, name, kept);
    vmChris_adopt(context.store, name, kept);
    context.store.record_update(name, (current: VmRecord): void => {
      if (kept?.declared === undefined) delete current.keptDeclared;
      else current.keptDeclared = kept.declared.at;
    });
  } catch {
    // The vault did not answer: what is kept stays as last read.
  }
}

/**
 * What the tenancy holds of each VM this host keeps, read on every listing
 * (the law a-change-is-a-loop, clause 1: render what stands, from its truth,
 * with its age): what runs (the instance's vCPUs and memory, the boot and
 * data volumes' sizes) as `stands`, and the declaration the vault keeps,
 * taken when newer than this host's and its time kept as `keptDeclared`.
 *
 * @param context - The session.
 * @param region - The region read.
 * @param byName - What the tenancy runs, by name.
 * @param busy - Whether a VM has an act in flight here (left as it is).
 */
async function vmTruth_read(context: VmTenancyContext, region: string, byName: ReadonlyMap<string, FoundVm>, busy: (name: string) => boolean): Promise<void> {
  const volumesBy: Map<string, Promise<CloudVolume[]>> = new Map();
  const volumes_get = (place: string): Promise<CloudVolume[]> => {
    let listed: Promise<CloudVolume[]> | undefined = volumesBy.get(place);
    if (listed === undefined) {
      // A cloud that does not list volumes leaves the sizes unread, never the listing broken.
      listed = Promise.resolve().then((): Promise<CloudVolume[]> => context.driver.volumes_list(place, region)).catch((): CloudVolume[] => []);
      volumesBy.set(place, listed);
    }
    return listed;
  };
  for (const name of context.store.names_list()) {
    const record: VmRecord | null = context.store.record_read(name);
    if (record === null || record.region !== region) continue;
    // What runs is read even while an act is in flight here (mid-build, its data may already stand and bill); only the
    // vault's declaration and lock wait for the act to end.
    const acting: boolean = busy(name);
    const instance = byName.get(name)?.instance ?? null;
    const volumes: CloudVolume[] = record.placeId === undefined ? [] : await volumes_get(record.placeId);
    await vmStands_record(context, region, name, record, instance, volumes);
    if (context.builder?.keep_read === undefined || acting) continue;
    await vmVault_adopt(context, name, region);
  }
}

/**
 * What else runs of a VM, read from the tenancy: the ports its security
 * groups open to the internet, its data volume's backups, the OS its image
 * is. A part the cloud does not answer reads null, never the declaration.
 *
 * @param driver - The cloud.
 * @param region - The region.
 * @param instance - Its machine, or null when none runs.
 * @param volumeId - Its data volume, or null when none stands.
 * @returns The open ports, the backups and the OS.
 */
async function vmFacts_read(driver: CloudDriver, region: string, instance: CloudInstance | null, volumeId: string | null): Promise<{ open: number[] | null; backup: string | null; os: string | null }> {
  const quietly = async <T>(read: () => Promise<T>): Promise<T | null> => { try { return await read(); } catch { return null; } };
  const open = async (): Promise<number[] | null> => {
    const groups: ReadonlyArray<string> | undefined = instance?.securityGroupIds;
    if (instance === null || groups === undefined) return null;
    const rules = await Promise.all(groups.map((group: string) => driver.ingress_list(group, region)));
    const ports: Set<number> = new Set();
    for (const rule of rules.flat()) {
      // Open to the internet: from anywhere, TCP's, a range small enough to be ports named (a wide range is not a script's --open).
      if (rule.source !== '0.0.0.0/0' || !rule.tcp || rule.ports === null || rule.ports.max - rule.ports.min > 64) continue;
      for (let port: number = rule.ports.min; port <= rule.ports.max; port++) ports.add(port);
    }
    return [...ports].sort((a: number, b: number): number => a - b);
  };
  const backup = async (): Promise<string | null> => {
    if (volumeId === null) return null;
    const read = await driver.backups_read(volumeId, region);
    return read === null ? 'none' : read.daily ? 'daily' : read.policy;
  };
  const os = async (): Promise<string | null> => (instance?.imageId === undefined || instance.imageId === '' ? null : await driver.image_read(instance.imageId, region));
  const [openRead, backupRead, osRead] = await Promise.all([quietly(open), quietly(backup), quietly(os)]);
  return { open: openRead, backup: backupRead, os: osRead };
}

/**
 * Reads what runs of every VM from the tenancy, as `vm status` does, so a
 * price of what runs is of what runs now.
 *
 * @param context - The session.
 * @returns A line for anything the tenancy did not answer, and when it answered (null when it did not).
 *
 * @example
 * ```ts
 * const { notes, at } = await vmStands_refresh(context);
 * ```
 */
export async function vmStands_refresh(context: VmTenancyContext): Promise<{ notes: string[]; at: string | null }> {
  const region: string | null = context.region();
  if (region === null) return { notes: ['not connected: could not read what runs'], at: null };
  try {
    const at: string = new Date().toISOString();
    return { notes: (await vmCache_reconcile(context, region, await vmsFound_read(context.driver, region))).notes, at };
  } catch (error: unknown) {
    return { notes: [`could not search the tenancy (${error instanceof Error ? error.message : String(error)}): showing what ran at the last read`], at: null };
  }
}
