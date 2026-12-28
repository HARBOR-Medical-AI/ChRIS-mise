/**
 * @file `cluster new`, `cluster plan` and `cluster build`: making a cluster's
 * spec, saying what it would take and cost, and building it (docs/stratus.adoc,
 * D6, D7, D10).
 *
 * `cluster new` writes the spec and nothing else. `cluster plan` reads only,
 * without the `tasks` tier: the fit per availability domain, the hourly cost
 * from the price list, where the steps stand; it says by name that the
 * infrastructure plan needs the tier. `cluster build` starts the cluster's run
 * in the core's runner and follows it; the run stops before the first step
 * that bills, and the command asks the operator, with the plan's counts and
 * the cost, before it goes on. Ctrl-C stops following, not the build.
 *
 * @module
 */
import {
  commandCancellation_enable, commandCancellation_signalGet, JobRefusal, repl_confirm, repl_question, repl_questionHidden, runner_get, sink_dataLine, sink_get,
  type JobRecord, type JobRunner,
} from '@fnndsc/brasa/core';
import { CLUSTER_NAME, envelope_error, envelope_ok, LINE_DECLINED_MODEL_KIND, options_bind, STRATUS_CLUSTER_STATE_EVENT, STRATUS_PROMPT_PURPOSES, taskState_isOver, type BoundOptions, type CommandEnvelope, type OptionShape } from '@fnndsc/menu';
import chalk from 'chalk';

import { clusterKeep_persist } from './protect.js';
import type { VerifyReach } from './verify.js';
import type { ShownCluster } from '../cluster/view.js';
import { infraPlan_read, planCounts_alter, plan_count, planCounts_words, type CloudBuilder } from '../cloud/builder.js';
import type { CloudDriver, CloudPrice, CloudShape, FoundCluster } from '../cloud/driver.js';
import { foundCluster_describe, foundRecord_make } from '../cluster/found.js';
import { clusterHistory_append, clusterKept_write, clusterRestore_read, specKept_is, type ClusterRestore, type RestoreRead } from '../cluster/keep.js';
import { clusterSummary_read } from '../cluster/readout.js';
import { cost_words, familyShape_find, specCostWhole_compute, specFit_read, workersCost_compute, type SpecCost, type ZoneFit } from '../cluster/sizing.js';
import { clusterSpec_diff, fips_word, fipsChange_check, fipsFixed_read, SPEC_DEFAULT, specOptions_apply, type ClusterSpec } from '../cluster/spec.js';
import { CLUSTER_TAG, type ClusterEvent, type ClusterRecord, type ClusterStore } from '../cluster/state.js';
import { BUILD_STEPS, buildJob_id, buildRun_make, FIRST_BILLING_STEP, planRun_make, stepNext_find, STEPS_SOURCE, STEPS_WRITTEN, WORKERS_STEP, type BuildDeps } from '../cluster/steps.js';
import { workersInstalled_read, workersUnaccepted_count } from '../cluster/workers.js';
import type { InstallerAccountKeeper } from '../installer/account.js';
import { TIER_HELD, TIER_REFUSAL, tasks_granted, tierRefusal_get } from '../tier.js';
import type { ClusterTree } from '../vfs/clusters.js';

/** What the build verbs read from the session. */
export interface BuildCommandContext {
  readonly clusters: ClusterTree;
  readonly store: ClusterStore;
  readonly driver: CloudDriver;
  /** The session's region, or null when not connected. */
  readonly region: () => string | null;
  /** What the steps run over, or null when this cloud cannot build yet. */
  readonly deps: BuildDeps | null;
  /** The cloud's build half, for adopting and planning, or null when it has none. */
  readonly builder: CloudBuilder | null;
  /** How `verify` reaches a cluster; the network when absent. */
  readonly verifyReach?: VerifyReach;
  /** The DNS zone a new cluster's names live under when `--base-domain` is not given. */
  readonly baseDomain: string | null;
  /** Where the installer's account is kept; a build asks for it when it is missing. */
  readonly account?: InstallerAccountKeeper;
  /** The folder the clusters stand in (`/net/oci/<tenancy>/clusters`), for the state event's paths. */
  readonly clustersPath?: () => string;
}

/**
 * Shows a cluster as the host knows it, as a `stratus.cluster.state` event: at
 * a build's start, on each line it logs and before each question,
 * so a surface watching (the TD controller) redraws without asking.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @param asking - The question about to be put, or null.
 */
export function clusterState_show(context: BuildCommandContext, name: string, asking: string | null = null): void {
  const cluster: ShownCluster | null = context.clusters.cluster_read(name);
  if (cluster === null) return;
  sink_get().event_write?.(STRATUS_CLUSTER_STATE_EVENT, clusterSummary_read(context.store, context.clustersPath?.() ?? '', cluster, asking));
}

/** The options `cluster new` takes, each with a value. */
/** The options `cluster new` takes: the sizing ones, then the zone and the compartment, which are the cluster's for life. */
export const NEW_OPTIONS: ReadonlyArray<string> = ['--family', '--fips', '--plane', '--workers', '--data', '--database', '--queue', '--base-domain', '--compartment'];

/**
 * The sizing options alone, for a spec: the zone and the compartment are not sizes.
 *
 * @param options - `cluster new`'s options.
 * @returns Those that size.
 */
export function sizingOptions_pick(options: ReadonlyMap<string, string>): Map<string, string> {
  return new Map([...options].filter(([option]: [string, string]): boolean => option !== '--base-domain' && option !== '--compartment'));
}

/**
 * Reads `--name value` and `--name=value` pairs, bound as the engine binds
 * them (menu's `options_bind`): every option named takes a value, `--` ends
 * the options, and any other word that begins with a dash is refused.
 *
 * @param words - The words.
 * @param known - The options taken.
 * @returns The options and the other words, or the word refused.
 */
export function options_read(words: ReadonlyArray<string>, known: ReadonlyArray<string>): { options: Map<string, string>; rest: string[] } | { error: string } {
  const end: number = words.indexOf('--');
  const bound: BoundOptions = options_bind(words, known.map((option: string): OptionShape => ({ long: option.slice(2), value: true })));
  const unknown: string | undefined = bound.switches.length > 0
    ? `--${bound.switches[0]}`
    : words.slice(0, end === -1 ? words.length : end).find((word: string): boolean => /^-[^-]/.test(word) && bound.operands.includes(word));
  if (unknown !== undefined) return { error: `${unknown}: unknown option` };
  const options: Map<string, string> = new Map();
  for (const [name, values] of bound.values) {
    const value: string = values[values.length - 1] as string;
    if (value === '') return { error: `--${name} takes a value` };
    options.set(`--${name}`, value);
  }
  if (bound.wanting.length > 0) return { error: `--${bound.wanting[0]} takes a value` };
  return { options, rest: bound.operands };
}

/**
 * A spec in a line.
 *
 * @param spec - The spec.
 * @returns `E5 · plane 3 × 8 vCPU 24 GiB · …`.
 */
export function spec_line(spec: ClusterSpec): string {
  const workers: string = spec.workers.count === 0 ? 'workers 0 (compact)' : `workers ${spec.workers.count} × ${spec.workers.vcpu} vCPU ${spec.workers.ramGib} GiB`;
  const plane: string = `plane ${String(spec.controlPlane.count)} × ${String(spec.controlPlane.vcpu)} vCPU ${String(spec.controlPlane.ramGib)} GiB`;
  return `${spec.family} · ${plane} · ${workers} · ChRIS data ${String(spec.chris.dataGib)} GiB · FIPS ${fips_word(spec.fips)}`;
}

/**
 * The DNS zones the tenancy holds, by name; none when the cloud cannot say.
 *
 * @param context - The session.
 * @param region - The region the calls go through.
 * @returns The zones' names.
 */
export async function dnsZones_read(context: BuildCommandContext, region: string): Promise<string[]> {
  if (context.builder?.zones_list === undefined) return [];
  try {
    return await context.builder.zones_list(region);
  } catch {
    return [];
  }
}

/**
 * The zone a new cluster's names live under when none is named: the session's,
 * else the tenancy's only one; null when there is none, or several to choose
 * between.
 *
 * @param context - The session.
 * @param zones - The tenancy's zones.
 * @returns The zone, or null.
 */
export function baseDomain_default(context: BuildCommandContext, zones: ReadonlyArray<string>): string | null {
  return context.baseDomain ?? (zones.length === 1 ? zones[0] as string : null);
}

/**
 * `cluster new <name> [options]`. A cluster kept here is declared again
 * ({@link clusterNew_replay}); one kept here torn down starts over under its
 * name; one this host keeps no record of, which the tenancy keeps torn down
 * (built from another host, or this host's state lost), starts over from the
 * spec and zone the tenancy keeps ({@link clusterRestore_read}), the line's
 * options over them. One the tenancy keeps standing is refused: it is another
 * host's to build. The spec goes to the tenancy's keep too, with a line of
 * its history, so every host reads it.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @param options - Its options given, by flag (`--family` → `E5`).
 * @returns The envelope.
 */
export async function clusterNew_run(context: BuildCommandContext, name: string, options: ReadonlyMap<string, string>): Promise<CommandEnvelope> {
  if (!CLUSTER_NAME.test(name)) return envelope_error('', undefined, `cluster new: ${name}: a cluster's name is a DNS label: lower-case letters, digits and '-', starting with a letter, at most 54\n`);
  const kept: ClusterRecord | null = context.store.record_read(name);
  if (kept !== null && kept.gone === undefined) return clusterNew_replay(context, kept, options);
  const region: string | null = context.region();
  if (region === null) return envelope_error('', undefined, 'cluster new: not connected\n');
  const restore: RestoreRead = kept === null ? await clusterRestore_read(context.builder, name, region) : 'none';
  if (restore === 'standing') return envelope_error('', undefined, `cluster new: ${name}: the tenancy keeps a cluster of that name that is not torn down, built or declared from another host; cluster status ${name} shows it, and cluster adopt ${name} takes it here\n`);
  const restored: ClusterRestore | null = typeof restore === 'object' && 'spec' in restore ? restore : null;
  // Named, the zone must be one the tenancy holds; unnamed, the one the tenancy kept, else the session's or the tenancy's only one.
  const zone: ZoneFound | ZoneRefused = await baseDomain_resolve(context, region, options.get('--base-domain') ?? restored?.baseDomain);
  if ('error' in zone) return envelope_error('', undefined, `cluster new: ${zone.error}\n`);
  // Restored, its last sizes are the base; FIPS is off, as on every new spec (Red Hat's hosted installer cannot install it).
  const sized = specOptions_apply(restored === null ? SPEC_DEFAULT : { ...restored.spec, fips: SPEC_DEFAULT.fips }, sizingOptions_pick(options));
  if ('error' in sized) return envelope_error('', undefined, `cluster new: ${sized.error}\n`);
  return clusterNew_write(context, { name, region, baseDomain: zone.baseDomain, compartmentId: options.get('--compartment') }, sized.spec, { kept, restore, restored });
}

/** A zone found for a new cluster's names. */
interface ZoneFound {
  /** The zone. */
  readonly baseDomain: string;
}

/** Why no zone was found for a new cluster's names. */
interface ZoneRefused {
  /** Why, in the line's words. */
  readonly error: string;
}

/**
 * The DNS zone a new cluster's names go under, found where it lives (D14):
 * named, it must be one the tenancy holds; unnamed, the tenancy's only one.
 *
 * @param context - The session.
 * @param region - The region.
 * @param named - The zone the line names, or undefined.
 * @returns The zone, or why none is.
 */
async function baseDomain_resolve(context: BuildCommandContext, region: string, named: string | undefined): Promise<ZoneFound | ZoneRefused> {
  const zones: string[] = await dnsZones_read(context, region);
  if (named !== undefined && zones.length > 0 && !zones.includes(named)) return { error: `--base-domain ${named}: no such zone in the tenancy (${zones.join(', ')})` };
  const baseDomain: string | null = named ?? baseDomain_default(context, zones);
  if (baseDomain !== null) return { baseDomain };
  const why: string = zones.length === 0 ? 'the tenancy has no DNS zone' : `the tenancy has ${zones.length}: ${zones.join(', ')}`;
  return { error: `--base-domain <zone> is needed: the DNS zone for the cluster's names (${why})` };
}

/** What a new cluster starts from: a torn-down record kept here, or what the tenancy keeps of the name. */
interface ClusterNewFrom {
  /** This host's record of the name, torn down, or null. */
  readonly kept: ClusterRecord | null;
  /** What the tenancy's keep answered of the name. */
  readonly restore: RestoreRead;
  /** The spec and zone the tenancy keeps of a torn-down cluster, or null. */
  readonly restored: ClusterRestore | null;
}

/** Where a new cluster is made: its name, region, zone and the compartment a line names. */
interface ClusterPlace {
  /** The cluster's name. */
  readonly name: string;
  /** The region it is built in. */
  readonly region: string;
  /** The DNS zone its names go under. */
  readonly baseDomain: string;
  /** The compartment the line names, or undefined for its own. */
  readonly compartmentId: string | undefined;
}

/**
 * Writes a new cluster's record and spec; a torn-down cluster starts over
 * under its name, a new record and spec, its kept file system carried so the
 * rebuild mounts it again.
 *
 * @param context - The session.
 * @param place - Where it is made.
 * @param spec - Its spec.
 * @param from - What it starts from: this host's torn-down record, or what the tenancy keeps.
 * @returns The envelope.
 */
async function clusterNew_write(context: BuildCommandContext, place: ClusterPlace, spec: ClusterSpec, from: ClusterNewFrom): Promise<CommandEnvelope> {
  const record: ClusterRecord = newRecord_make(place, from);
  const last: string | null = from.kept === null ? null : context.store.record_renew(record, spec);
  if (from.kept === null) context.store.create(record, spec);
  clusterHistory_append(context.store, place.name, newHistory_word(from));
  const lines: string[] = [
    `${chalk.bold(place.name)}  ${place.name}.${place.baseDomain}  spec written: ${context.store.folder_derive(place.name)}/state.json`,
    `  ${spec_line(spec)}`,
    ...newFromLines_make(place.name, record.ids, last, from),
    chalk.gray(`Nothing is made in the tenancy until cluster build ${place.name}; cluster plan ${place.name} says what it takes and costs.`),
  ];
  return envelope_ok(`${lines.join('\n')}\n${await specKeep_say(context, place.name)}`);
}

/**
 * A new cluster's first record: born protected, carrying a torn-down record's
 * kept file system and the history of what it starts from.
 *
 * @param place - Where it is made.
 * @param from - What it starts from.
 * @returns The record.
 */
function newRecord_make(place: ClusterPlace, from: ClusterNewFrom): ClusterRecord {
  const { name, region, baseDomain, compartmentId } = place;
  const ids: Record<string, string> = from.kept === null ? {} : filesIds_carry(from.kept);
  const history: ClusterEvent[] = [...(from.kept?.history ?? from.restored?.history ?? [])];
  return { name, created: new Date().toISOString(), region, baseDomain, steps: {}, ids, protected: true, ...(compartmentId !== undefined ? { compartmentId } : {}), ...(history.length > 0 ? { history } : {}) };
}

/**
 * The history line a new cluster's record begins with.
 *
 * @param from - What it starts from.
 * @returns `started over`, `started over from the spec the tenancy keeps`, or `declared`.
 */
function newHistory_word(from: ClusterNewFrom): string {
  if (from.kept !== null) return 'started over';
  return from.restored !== null ? 'started over from the spec the tenancy keeps' : 'declared';
}

/**
 * What `cluster new` says of what a new cluster started from: a torn-down
 * record here, the tenancy's keep, or a tenancy that did not answer.
 *
 * @param name - The cluster.
 * @param ids - Its record's ids.
 * @param last - Where a torn-down record's last state was kept, or null.
 * @param from - What it starts from.
 * @returns The lines; none for a plain new cluster.
 */
function newFromLines_make(name: string, ids: Readonly<Record<string, string>>, last: string | null, from: ClusterNewFrom): string[] {
  const lines: string[] = [];
  if (last !== null) lines.push(chalk.gray(`Started over: ${name} was torn down; its last state is kept in ${last}${Object.hasOwn(ids, 'fileSystemId') ? `, and the build mounts its kept file system ${ids['fileSystemId'] ?? ''} again` : ''}.`));
  if (from.restored !== null) lines.push(chalk.gray(restored_line(name, from.restored)));
  if (typeof from.restore === 'object' && 'unread' in from.restore) lines.push(chalk.yellow(`The tenancy did not answer (${from.restore.unread}), so nothing it keeps of ${name} was read: this spec is new.`));
  return lines;
}

/**
 * Writes a cluster's spec to the tenancy's keep, where the cloud keeps one,
 * and says where it is kept.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @returns The line, or nothing when this cloud keeps nothing in the tenancy.
 */
async function specKeep_say(context: BuildCommandContext, name: string): Promise<string> {
  return context.builder?.keep_write === undefined ? '' : await clusterKeep_persist(context, name, 'its spec', `cluster new ${name}`);
}

/**
 * What `cluster new` says of a cluster started over from what the tenancy keeps.
 *
 * @param name - The cluster.
 * @param restored - What the tenancy kept.
 * @returns The line.
 */
function restored_line(name: string, restored: ClusterRestore): string {
  const count: number = restored.history.length;
  const cube: string = restored.cubeHosts.length === 0 ? '' : `; CUBE was at ${restored.cubeHosts.join(', ')}`;
  return `Started over from the tenancy: ${name} was torn down ${restored.gone.slice(0, 16).replace('T', ' ')} UTC; its last spec and zone are the base, and ${String(count)} line${count === 1 ? '' : 's'} of its history ${count === 1 ? 'is' : 'are'} kept${cube}. A kept file system is found by its tag and mounted again.`;
}

/** The ids a torn-down cluster's record holds for the file system its teardown kept. */
const FILES_IDS: ReadonlyArray<string> = ['filesStackRef', 'fileSystemId', 'filesZone'];

/**
 * The file-system ids a torn-down cluster carries into its rebuild: the
 * teardown keeps the file system, so the rebuild mounts it again.
 *
 * @param kept - The torn-down cluster's record.
 * @returns The ids it holds of those.
 */
function filesIds_carry(kept: ClusterRecord): Record<string, string> {
  const ids: Record<string, string> = {};
  for (const key of FILES_IDS) {
    const value: string | undefined = Object.hasOwn(kept.ids, key) ? kept.ids[key] : undefined;
    if (value !== undefined) ids[key] = value;
  }
  return ids;
}

/**
 * `cluster new` on a cluster already kept: compares the spec asked with the
 * one kept, as `vm new` does (a script replays), the kept spec as the base so
 * an option left out keeps its value. A change rewrites the spec and marks it
 * declared, so the build has a change to plan. The zone and the compartment
 * are the cluster's for life: naming another is refused, since that would be
 * another cluster. FIPS is fixed once the installer has made the cluster
 * ({@link fipsChange_check}): another FIPS is refused, with no override. A
 * change goes to the tenancy's keep too.
 *
 * @param context - The session.
 * @param kept - The cluster's state.
 * @param options - The line's options.
 * @returns `unchanged`, or the changes.
 */
async function clusterNew_replay(context: BuildCommandContext, kept: ClusterRecord, options: ReadonlyMap<string, string>): Promise<CommandEnvelope> {
  const name: string = kept.name;
  const moved: string | null = replayPlace_refuse(kept, options);
  if (moved !== null) return envelope_error('', undefined, `cluster new: ${name}: ${moved}\n`);
  const keptSpec: ClusterSpec = context.store.spec_read(name)?.spec ?? SPEC_DEFAULT;
  const sized = specOptions_apply(keptSpec, sizingOptions_pick(options));
  if ('error' in sized) return envelope_error('', undefined, `cluster new: ${sized.error}\n`);
  const fixed: string | null = fipsChange_check(name, keptSpec.fips, sized.spec.fips, fipsFixed_read(kept));
  if (fixed !== null) return envelope_error('', undefined, `cluster new: ${fixed}\n`);
  const changes: string[] = clusterSpec_diff(keptSpec, sized.spec);
  if (changes.length === 0) return envelope_ok(`${name}: unchanged\n${await replayOwed_say(context, kept)}`);
  // The spec and its `declared`, one write.
  context.store.spec_declare(name, sized.spec);
  return envelope_ok(`${name}: ${changes.join(', ')}${replayNote_say(kept)}\n${await specKeep_say(context, name)}`);
}

/**
 * Why a replayed `cluster new` names another cluster: a zone or a compartment
 * other than the one the cluster has for life.
 *
 * @param kept - The cluster's state.
 * @param options - The line's options.
 * @returns Why, or null when the line names this cluster's own.
 */
function replayPlace_refuse(kept: ClusterRecord, options: ReadonlyMap<string, string>): string | null {
  const zone: string | undefined = options.get('--base-domain');
  if (zone !== undefined && zone !== kept.baseDomain) return `its names are under ${kept.baseDomain}; --base-domain ${zone} would make it a different cluster`;
  const compartment: string | undefined = options.get('--compartment');
  if (compartment !== undefined && compartment !== kept.compartmentId) return `it is in ${kept.compartmentId ?? 'its own compartment'}; --compartment ${compartment} would make it a different cluster`;
  return null;
}

/**
 * On an unchanged replay, writes a spec the tenancy does not hold yet
 * (declared in a READ session, or before specs were kept) to its keep.
 *
 * @param context - The session.
 * @param kept - The cluster's state.
 * @returns Where it is kept, or nothing when nothing is owed.
 */
async function replayOwed_say(context: BuildCommandContext, kept: ClusterRecord): Promise<string> {
  const owed: boolean = tasks_granted() && context.builder?.keep_write !== undefined && !specKept_is(kept);
  return owed ? await specKeep_say(context, kept.name) : '';
}

/**
 * What a changed replay adds about the cluster's standing: adopted, or already built.
 *
 * @param kept - The cluster's state.
 * @returns The note, or nothing.
 */
function replayNote_say(kept: ClusterRecord): string {
  if (kept.adopted !== undefined) return chalk.gray(`; adopted from ${kept.adopted.from}: stratus does not build on an adopted cluster`);
  return kept.steps[FIRST_BILLING_STEP]?.state === 'done' ? chalk.gray(`; already built: cluster build ${kept.name} plans the change and asks first`) : '';
}

/**
 * A cluster kept here, as a build verb takes it: shown, its record and its spec.
 *
 * @example
 * const need: BuiltCluster = { cluster, record, spec };
 */
export interface BuiltCluster {
  /** The cluster as the tree shows it. */
  readonly cluster: ShownCluster;
  /** Its state. */
  readonly record: ClusterRecord;
  /** Its spec. */
  readonly spec: ClusterSpec;
}

/**
 * Why a verb refuses, in its own words.
 *
 * @example
 * const refused: VerbRefusal = { error: 'cluster grow: which cluster? (solo, trial)' };
 */
export interface VerbRefusal {
  /** The refusal. */
  readonly error: string;
}

/**
 * A built cluster and its spec, or why the verb refuses it.
 *
 * @param context - The session.
 * @param verb - The verb, for the refusal.
 * @param name - The cluster's name, or undefined for the only one.
 * @returns The cluster, its record and its spec, or the refusal.
 */
export function builtCluster_need(context: BuildCommandContext, verb: string, name: string | undefined): BuiltCluster | VerbRefusal {
  const built: string[] = context.store.names_list();
  const chosen: string | undefined = name ?? (built.length === 1 ? built[0] : undefined);
  if (chosen === undefined) return { error: `cluster ${verb}: which cluster? (${built.join(', ') || 'none built here; cluster new <name>'})` };
  const cluster: ShownCluster | null = context.clusters.cluster_read(chosen);
  if (cluster === null) return { error: `cluster ${verb}: ${chosen}: no such cluster` };
  const record: ClusterRecord | null = context.store.record_read(chosen);
  const spec = context.store.spec_read(chosen);
  if (record === null || spec === null || spec.spec === null) return { error: `cluster ${verb}: ${chosen}: its spec.yaml cannot be read${spec?.error !== undefined ? ` (${spec.error})` : ''}` };
  return { cluster, record, spec: spec.spec };
}

/**
 * What a spec costs in this region, read now.
 *
 * @param context - The session.
 * @param region - The region.
 * @param spec - The spec.
 * @returns The cost, or null when the family is not priced.
 */
async function cost_read(context: BuildCommandContext, region: string, spec: ClusterSpec): Promise<SpecCost | null> {
  const shape: CloudShape | undefined = familyShape_find(await context.driver.shapes_list(region), spec.family);
  const prices: CloudPrice[] = await context.driver.prices_list();
  // Priced whole, as SIZE prices it: the question asks the consequence the offer showed.
  return specCostWhole_compute(spec, shape, prices, await context.driver.servicePrices_get());
}

/**
 * What a number of workers at the spec's size add to the bill, read now.
 *
 * @param context - The session.
 * @param region - The region.
 * @param spec - The spec.
 * @param count - How many workers.
 * @returns The cost, or null when the family is not priced.
 */
async function workersCost_read(context: BuildCommandContext, region: string, spec: ClusterSpec, count: number): Promise<SpecCost | null> {
  const shape: CloudShape | undefined = familyShape_find(await context.driver.shapes_list(region), spec.family);
  return workersCost_compute(spec, count, shape, await context.driver.prices_list(), await context.driver.servicePrices_get());
}

/**
 * Asks the operator to accept the cost of day-2 workers before any is made:
 * what they add an hour, and what the whole cluster then bills at. A yes is
 * kept as the worker count accepted (`workersAccepted`).
 *
 * @param context - The session.
 * @param line - The line asking (`cluster build trial`, `cluster grow trial`).
 * @param record - The cluster's state.
 * @param spec - The spec, at the worker count asked.
 * @param count - How many workers would be added.
 * @returns Whether the operator said yes.
 *
 * @example
 * ```ts
 * if (!await workersBill_confirm(context, `cluster grow ${name}`, record, spec, 2)) return declined;
 * ```
 */
export async function workersBill_confirm(context: BuildCommandContext, line: string, record: ClusterRecord, spec: ClusterSpec, count: number): Promise<boolean> {
  const added: SpecCost | null = await workersCost_read(context, record.region, spec, count);
  const whole: SpecCost | null = await cost_read(context, record.region, spec);
  const each: string = `${String(spec.workers.vcpu)} vCPU ${String(spec.workers.ramGib)} GiB each`;
  const question: string = `${line}: adds ${String(count)} day-2 worker${count === 1 ? '' : 's'} (${each}), billing ${added === null ? 'at an unpriced rate' : `+${cost_words(added)}`}; the cluster then bills at ${whole === null ? 'an unpriced rate' : cost_words(whole)}. Continue? [y/N]`;
  clusterState_show(context, record.name, question);
  const yes: boolean = await repl_confirm(question, { purpose: STRATUS_PROMPT_PURPOSES.clusterWorkersBill, subject: { cluster: record.name } });
  clusterState_show(context, record.name);
  if (yes) context.store.record_update(record.name, (current: ClusterRecord): void => { current.ids['workersAccepted'] = String(spec.workers.count); });
  return yes;
}

/**
 * Formats one availability domain's fit row for `cluster plan`.
 *
 * @param fit - The availability domain's fit.
 * @returns The formatted line.
 */
function zoneFit_line(fit: ZoneFit): string {
  const room_words = (needed: number, free: number | null, unit: string): string => `${String(needed)} of ${free === null ? '?' : String(free)} ${unit}`;
  const verdict: string = fit.fits === null ? chalk.gray('unknown') : fit.fits ? chalk.cyan('fits') : chalk.red('does not fit');
  return `  ${fit.zone.padEnd(24)} ${fit.nodes.join(' ').padEnd(28)} ${room_words(fit.coresNeeded, fit.coresFree, 'cores')}, ${room_words(fit.memoryNeeded, fit.memoryFree, 'GiB')}  ${verdict}`;
}

/**
 * Formats the infrastructure plan summary lines at the end of `cluster plan`.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @param record - Its record.
 * @returns The plan lines.
 */
function infraPlan_lines(context: BuildCommandContext, name: string, record: ClusterRecord): string[] {
  const lines: string[] = [];
  if (record.adopted !== undefined && record.ids['stackRef'] === undefined) {
    lines.push(chalk.gray(`plan  ${name} has no stack in Resource Manager: nothing to plan against`));
  }
  const planText: string | null = context.store.file_read(name, 'plan.json');
  if (planText !== null) {
    const counts = plan_count(infraPlan_read(planText, `${name}: plan.json`));
    lines.push(`plan  ${planCounts_words(counts)}${planCounts_alter(counts) ? chalk.red(' · an apply would change what exists, so it is refused') : ''}`);
    if (record.adopted !== undefined) lines.push(chalk.gray(`      adopted from ${record.adopted.from}: it can be planned against but never built on`));
  } else if (!tasks_granted() && record.adopted === undefined) {
    lines.push(chalk.gray(`plan  the infrastructure plan: ${TIER_REFUSAL}`));
  } else {
    lines.push(chalk.gray(`plan  not made yet: cluster build ${name} --through infra-plan makes it without billing anything`));
  }
  return lines;
}

/**
 * The line `cluster plan` says of the workers that join after the install
 * (day-2): how many, and what they add of the cost above; none when every
 * worker joins with the install.
 *
 * @param context - The session.
 * @param record - The cluster's state.
 * @param spec - Its spec.
 * @returns The lines.
 */
async function dayTwo_lines(context: BuildCommandContext, record: ClusterRecord, spec: ClusterSpec): Promise<string[]> {
  const later: number = spec.workers.count - workersInstalled_read(record, spec);
  if (later <= 0) return [];
  const added: SpecCost | null = await workersCost_read(context, record.region, spec, later);
  const why: string = spec.controlPlane.count === 1 ? 'a single node installs alone' : 'the control plane installs alone';
  return [`      ${String(later)} worker${later === 1 ? '' : 's'} join after the install (day-2: ${why})${added === null ? '' : `, ${chalk.yellow(`+${cost_words(added)}`)} of the cost above`}`];
}

/**
 * `cluster plan [<name>]`: the fit, the cost and the steps, read; the plan itself with the tier.
 *
 * @param context - The session.
 * @param named - The cluster, or none for the only one.
 * @returns The envelope.
 */
export async function clusterPlan_run(context: BuildCommandContext, named: string | undefined): Promise<CommandEnvelope> {
  const need = builtCluster_need(context, 'plan', named);
  if ('error' in need) return envelope_error('', undefined, `${need.error}\n`);
  const { cluster, record, spec } = need;
  const fits: ZoneFit[] = await specFit_read(context.driver, record.region, cluster.name, spec);
  const cost: SpecCost | null = await cost_read(context, record.region, spec);
  const next: string | null = stepNext_find(record);
  const lines: string[] = [
    `${chalk.bold(cluster.name)}  ${cluster.cluster ?? ''}`,
    `  ${spec_line(spec)}`,
    `fit, ${spec.family} per availability domain (${record.region}):`,
    ...fits.map(zoneFit_line),
    `cost  ${cost === null ? chalk.gray(`${spec.family} is not in the price list`) : chalk.yellow(cost_words(cost))}`,
    ...await dayTwo_lines(context, record, spec),
    `steps ${next === null ? 'every step done' : `next: ${next}`}`,
  ];
  if (record.ids['stackRef'] !== undefined && tasks_granted() && context.builder !== null) {
    const ran = await job_runFollowed(`${cluster.name}-plan`, `plan ${cluster.name}`, planRun_make(cluster.name, context.builder, context.store));
    if ('error' in ran) return envelope_error('', undefined, `cluster plan: ${ran.error}\n`);
  }
  lines.push(...infraPlan_lines(context, cluster.name, record));
  return envelope_ok(`${lines.join('\n')}\n`);
}

/**
 * Follows a run to its end, or until the operator stops following.
 *
 * @param runner - The runner.
 * @param id - The run's job id.
 * @param shown - Called after each line, to show the cluster again.
 * @returns Its record then.
 */
async function run_follow(runner: JobRunner, id: string, shown?: () => void): Promise<JobRecord | undefined> {
  commandCancellation_enable();
  const signal: AbortSignal | undefined = commandCancellation_signalGet();
  return runner.job_followAside(STEPS_SOURCE, id, (line: string): void => { sink_dataLine(line); shown?.(); }, signal);
}

/**
 * Starts a job and follows it to its end.
 *
 * @param id - Its id in the build steps' source.
 * @param label - What it is called.
 * @param run - Its work.
 * @param started - Called once the job has started, before it is followed (a state shown with the task in it).
 * @param shown - Called after each line it logs, and once it has ended or is no longer followed.
 * @returns Its record at the end, or why it did not start or end.
 */
export async function job_runFollowed(id: string, label: string, run: Parameters<JobRunner['job_start']>[3], started?: () => void, shown?: () => void): Promise<{ record: JobRecord } | { error: string }> {
  const runner: JobRunner | null = runner_get();
  if (runner === null) return { error: 'this session runs no tasks' };
  try {
    runner.job_start(STEPS_SOURCE, id, label, run);
  } catch (error: unknown) {
    return { error: error instanceof JobRefusal ? error.message : String(error) };
  }
  started?.();
  sink_dataLine(chalk.gray(`following /proc/${STEPS_SOURCE}/${id}; Ctrl-C stops following, not the task (wait ${id} follows it again)`));
  const ended: JobRecord | undefined = await run_follow(runner, id, shown);
  shown?.();
  if (ended === undefined) return { error: `/proc/${STEPS_SOURCE}/${id}: gone` };
  if (!taskState_isOver(ended.state)) return { error: `stopped following; /proc/${STEPS_SOURCE}/${id} keeps running` };
  if (ended.state !== 'done') return { error: `${id}: ${ended.state}${ended.outcome !== undefined ? `: ${ended.outcome}` : ''}` };
  return { record: ended };
}

/**
 * The question before the first billing step.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @param record - Its state.
 * @param spec - Its spec.
 * @returns The question.
 */
async function billing_question(context: BuildCommandContext, name: string, record: ClusterRecord, spec: ClusterSpec): Promise<string> {
  const planText: string | null = context.store.file_read(name, 'plan.json');
  const created: number = planText === null ? 0 : plan_count(infraPlan_read(planText, `${name}: plan.json`)).create;
  const cost: SpecCost | null = await cost_read(context, record.region, spec);
  return `${FIRST_BILLING_STEP} creates ${created} resources. Billing starts at ${cost === null ? 'an unpriced rate' : cost_words(cost)}. Continue? [y/N]`;
}

/**
 * The question before a build makes anything: what it makes before it
 * bills, and the rate it would bill at once built, priced as SIZE prices it.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @param record - Its state.
 * @param spec - Its spec.
 * @returns The question.
 */
async function makes_question(context: BuildCommandContext, name: string, record: ClusterRecord, spec: ClusterSpec): Promise<string> {
  const cost: SpecCost | null = await cost_read(context, record.region, spec);
  const rate: string = cost === null ? 'an unpriced rate' : cost_words(cost);
  return `cluster build ${name}: before anything bills, it makes the compartment clusters/${name}, the cluster and its infra-env at Red Hat, a discovery ISO with a public link valid seven days, and the infra plan; then it asks again before ${FIRST_BILLING_STEP}, which starts billing at ${rate}. Its spec is already written on this host (cluster new); a NO keeps it and makes nothing else. Continue? [y/N]`;
}

/**
 * The question before a build resumes once billing was accepted: the steps
 * left, the rate it bills on at, and what a step
 * stopped part way may have left running in the cloud.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @param record - Its state.
 * @param spec - Its spec.
 * @param next - The first step not done.
 * @param through - The last step asked for, when one was.
 * @returns The question.
 */
async function resume_question(context: BuildCommandContext, name: string, record: ClusterRecord, spec: ClusterSpec, next: string, through: string | undefined): Promise<string> {
  const left: string[] = BUILD_STEPS.slice(BUILD_STEPS.indexOf(next), through === undefined ? undefined : BUILD_STEPS.indexOf(through) + 1);
  const cost: SpecCost | null = await cost_read(context, record.region, spec);
  const rate: string = cost === null ? 'an unpriced rate' : cost_words(cost);
  const stopped: string = record.steps[next]?.started !== undefined
    ? ` ${next} was stopped partway: a cloud job it started may still have run; the step checks what exists and makes only what is missing.`
    : '';
  return `cluster build ${name}: resumes at ${next}, ${left.length} step${left.length === 1 ? '' : 's'} left (${left.join(', ')}); what exists keeps billing at ${rate}.${stopped} A NO changes nothing. Continue? [y/N]`;
}

/**
 * Asks the operator to accept the pre-billing preparation steps when a build
 * starts from the beginning, and writes the protection lock to the tenancy.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @param record - Its record.
 * @param spec - Its spec.
 * @returns Null when accepted, or the declined envelope.
 */
async function buildPrepare_confirm(
  context: BuildCommandContext,
  name: string,
  record: ClusterRecord,
  spec: ClusterSpec,
): Promise<CommandEnvelope | null> {
  const question: string = await makes_question(context, name, record, spec);
  clusterState_show(context, name, question);
  const yes: boolean = await repl_confirm(question, { purpose: STRATUS_PROMPT_PURPOSES.clusterBuildPrepare, subject: { cluster: name } });
  clusterState_show(context, name);
  if (!yes) return envelope_ok(`${chalk.gray(`stopped before anything was made; its spec stays written on this host (cluster build ${name} asks again)`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line: `cluster build ${name}`, kept: 'its spec, on this host' } });
  context.store.record_update(name, (current: ClusterRecord): void => { current.buildAccepted = new Date().toISOString(); });
  // The lock it was born with is kept in the tenancy as the build is accepted, so every session reads it, not this host alone.
  if (context.builder?.keep_write !== undefined) {
    try {
      await clusterKept_write(context.builder, context.store, name, { log: (): void => undefined, signal: new AbortController().signal });
    } catch {
      // The vault did not take it: the lock stands on this host, and the guard says so.
    }
  }
  return null;
}

/**
 * Checks synchronously whether a build that has already accepted billing needs
 * to ask the operator before resuming.
 *
 * @param runner - The session's task runner.
 * @param name - The cluster.
 * @param record - Its record.
 * @param through - The last step to run, if given.
 * @returns The next step to ask about, or null when no resume prompt is needed.
 */
function resumeStep_needed(
  runner: JobRunner,
  name: string,
  record: ClusterRecord,
  through: string | undefined,
): string | null {
  const resumeNext: string | null = stepNext_find(record);
  const runningNow: JobRecord | undefined = runner.job_get(STEPS_SOURCE, buildJob_id(name));
  if (record.billingAccepted === undefined || resumeNext === null || (runningNow !== undefined && !taskState_isOver(runningNow.state))) return null;
  if (through !== undefined && BUILD_STEPS.indexOf(through) < BUILD_STEPS.indexOf(resumeNext)) return null;
  return resumeNext;
}

/**
 * Asks the operator to confirm resuming a build at `resumeNext`.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @param record - Its record.
 * @param spec - Its spec.
 * @param resumeNext - The step the build resumes at.
 * @param through - The last step to run, if given.
 * @returns Null when confirmed, or the declined envelope.
 */
async function buildResume_confirm(
  context: BuildCommandContext,
  name: string,
  record: ClusterRecord,
  spec: ClusterSpec,
  resumeNext: string,
  through: string | undefined,
): Promise<CommandEnvelope | null> {
  const question: string = await resume_question(context, name, record, spec, resumeNext, through);
  clusterState_show(context, name, question);
  const yes: boolean = await repl_confirm(question, { purpose: STRATUS_PROMPT_PURPOSES.clusterBuildResume, subject: { cluster: name } });
  clusterState_show(context, name);
  if (!yes) return envelope_ok(`${chalk.gray(`stopped before ${resumeNext}; nothing changed (cluster build ${name} asks again)`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line: `cluster build ${name}`, kept: `done through ${BUILD_STEPS[BUILD_STEPS.indexOf(resumeNext) - 1] ?? ''}` } });
  return null;
}

/**
 * Starts or attaches to a build job and follows it until it stops or finishes.
 *
 * @param context - The session.
 * @param runner - The session's task runner.
 * @param deps - The build dependencies.
 * @param name - The cluster.
 * @param through - The last step to run, if given.
 * @returns The finished job record, or the envelope to answer.
 */
export async function buildPass_follow(
  context: BuildCommandContext,
  runner: JobRunner,
  deps: BuildDeps,
  name: string,
  through: string | undefined,
): Promise<{ /** The finished job record. */ ended: JobRecord } | { /** The envelope to answer. */ envelope: CommandEnvelope }> {
  const id: string = buildJob_id(name);
  const running: JobRecord | undefined = runner.job_get(STEPS_SOURCE, id);
  if (running === undefined || taskState_isOver(running.state)) {
    try {
      runner.job_start(STEPS_SOURCE, id, `build ${name}`, buildRun_make(name, through, deps), { cluster: name, ...(through !== undefined ? { through } : {}) });
    } catch (error: unknown) {
      return { envelope: envelope_error('', undefined, `cluster build: ${error instanceof JobRefusal ? error.message : String(error)}\n`) };
    }
  }
  sink_dataLine(chalk.gray(`following /proc/${STEPS_SOURCE}/${id}; Ctrl-C stops following, not the build (wait ${id} follows it again)`));
  clusterState_show(context, name);
  // Shown again after each line; at the end, by the question that follows or by the next read.
  const ended: JobRecord | undefined = await run_follow(runner, id, (): void => clusterState_show(context, name));
  if (ended === undefined) return { envelope: envelope_error('', undefined, `cluster build: /proc/${STEPS_SOURCE}/${id}: gone\n`) };
  if (!taskState_isOver(ended.state)) return { envelope: envelope_ok(`${chalk.gray(`stopped following; the build goes on (wait ${id})`)}\n`) };
  if (ended.state !== 'done') return { envelope: envelope_error('', undefined, `cluster build: ${name}: ${ended.state}${ended.outcome !== undefined ? `: ${ended.outcome}` : ''}\n`) };
  return { ended };
}

/**
 * Formats the closing line of a completed `cluster build` pass.
 *
 * @param name - The cluster.
 * @param record - Its record at the end of the pass.
 * @returns The summary line.
 */
function buildEnd_summary(name: string, record: ClusterRecord): string {
  const next: string | null = stepNext_find(record);
  if (next === null) return `${name}: every step done`;
  const previous: string = BUILD_STEPS[BUILD_STEPS.indexOf(next) - 1] ?? '';
  return !STEPS_WRITTEN.includes(next)
    ? `${name}: built through ${previous}; this session cannot run ${next} or the steps after it yet`
    : `${name}: done through ${previous}; next: ${next}`;
}

/**
 * Runs the build job across its pre-billing and billing passes, asking the
 * billing question before `infra-apply` when the run stops there.
 *
 * @param context - The session.
 * @param runner - The session's task runner.
 * @param deps - The build dependencies.
 * @param name - The cluster.
 * @param initialRecord - Its record before the loop starts.
 * @param spec - Its spec.
 * @param through - The last step to run, if given.
 * @returns The envelope.
 */
async function buildLoop_run(
  context: BuildCommandContext,
  runner: JobRunner,
  deps: BuildDeps,
  name: string,
  initialRecord: ClusterRecord,
  spec: ClusterSpec,
  through: string | undefined,
): Promise<CommandEnvelope> {
  // A resume past the billing step builds on, bills on and may make an account: it asks first, with what is left
  // (a-change-is-a-loop, clause 4). A build already running is followed in the same turn, not asked again.
  const resumeNext: string | null = resumeStep_needed(runner, name, initialRecord, through);
  if (resumeNext !== null) {
    const resumeDeclined: CommandEnvelope | null = await buildResume_confirm(context, name, initialRecord, spec, resumeNext, through);
    if (resumeDeclined !== null) return resumeDeclined;
  }
  for (;;) {
    const pass = await buildPass_follow(context, runner, deps, name, through);
    if ('envelope' in pass) return pass.envelope;
    const stoppedBefore: string | undefined = pass.ended.data['stoppedBefore'] as string | undefined;
    const record: ClusterRecord = context.store.record_read(name) as ClusterRecord;
    const asked: CommandEnvelope | 'go on' | null = await billStop_ask(context, record, spec, stoppedBefore, through);
    if (asked === 'go on') continue;
    return asked ?? envelope_ok(`${buildEnd_summary(name, record)}\n`);
  }
}

/**
 * Where a build's run stopped before a step that bills unasked (its first
 * billing step, or day-2 workers beyond those accepted), the question that
 * step waits on.
 *
 * @param context - The session.
 * @param record - The cluster's state.
 * @param spec - Its spec.
 * @param stoppedBefore - The step the run stopped before, if it did.
 * @param through - The last step asked for, if given.
 * @returns `go on` after a yes, the envelope after a no, or null when the run did not stop to ask.
 */
async function billStop_ask(context: BuildCommandContext, record: ClusterRecord, spec: ClusterSpec, stoppedBefore: string | undefined, through: string | undefined): Promise<CommandEnvelope | 'go on' | null> {
  const name: string = record.name;
  if (stoppedBefore === FIRST_BILLING_STEP && record.billingAccepted === undefined && (through === undefined || BUILD_STEPS.indexOf(through) >= BUILD_STEPS.indexOf(FIRST_BILLING_STEP))) {
    const question: string = await billing_question(context, name, record, spec);
    clusterState_show(context, name, question);
    const yes: boolean = await repl_confirm(question, { purpose: STRATUS_PROMPT_PURPOSES.clusterBuildBill, subject: { cluster: name } });
    clusterState_show(context, name);
    if (!yes) return envelope_ok(`${chalk.gray(`stopped before ${FIRST_BILLING_STEP}; nothing bills (cluster build ${name} asks again)`)}\n`);
    // The cost asked was the whole spec's, its day-2 workers among it: they are accepted with it.
    context.store.record_update(name, (current: ClusterRecord): void => { current.billingAccepted = new Date().toISOString(); current.ids['workersAccepted'] = String(spec.workers.count); });
    return 'go on';
  }
  const unaccepted: number = stoppedBefore === WORKERS_STEP ? workersUnaccepted_count(context.store, record, spec) : 0;
  if (unaccepted === 0) return null;
  if (await workersBill_confirm(context, `cluster build ${name}`, record, spec, unaccepted)) return 'go on';
  return envelope_ok(`${chalk.gray(`stopped before ${WORKERS_STEP}; no worker is added (cluster build ${name} asks again)`)}\n`);
}

/**
 * `cluster build [<name>] [--through <step>]`.
 *
 * @param context - The session.
 * @param named - The cluster, or none for the only one.
 * @param through - The last step to run, if given.
 * @returns The envelope.
 */
export async function clusterBuild_run(context: BuildCommandContext, named: string | undefined, through: string | undefined): Promise<CommandEnvelope> {
  if (through !== undefined && !BUILD_STEPS.includes(through)) return envelope_error('', undefined, `cluster build: --through ${through}: no such step (${BUILD_STEPS.join(' ')})\n`);
  const need = builtCluster_need(context, 'build', named);
  if ('error' in need) return envelope_error('', undefined, `${need.error}\n`);
  if (need.record.adopted !== undefined) return envelope_error('', undefined, `cluster build: ${need.cluster.name}: adopted from ${need.record.adopted.from}: stratus does not build on an adopted cluster\n`);
  if (context.deps === null) return envelope_error('', undefined, 'cluster build: stratus cannot build on this cloud yet; stratus --fake builds on the fake cloud\n');
  const runner: JobRunner | null = runner_get();
  if (runner === null) return envelope_error('', undefined, 'cluster build: this session runs no tasks\n');
  const name: string = need.cluster.name;
  // READ asks nothing and writes nothing, here or in the tenancy (the preparation question, the accepted build, the
  // lock kept in the vault, the installer's account, billing accepted, a step started): a build already running is
  // only watched; any other is refused.
  const refused: CommandEnvelope | null = tierRefusal_get('cluster build');
  if (refused !== null) {
    const runningAlready: JobRecord | undefined = runner.job_get(STEPS_SOURCE, buildJob_id(name));
    return runningAlready === undefined || taskState_isOver(runningAlready.state) ? refused : await clusterBuild_watch(context, runner, name);
  }
  const asked: string | null = await account_askWhenMissing(context, need.record, through);
  if (asked !== null) return envelope_error('', undefined, `cluster build: ${asked}\n`);
  // Nothing is made before the operator has seen all of it (AEGIS a-change-is-a-loop, clause 4): the free things a
  // build makes before it bills (the compartment, the records at Red Hat, the discovery ISO and its public link, the
  // plan) are asked once, up front, with the rate the build would bill at; billing is asked again, with the plan's count.
  if (need.record.gone !== undefined) return envelope_error('', undefined, `cluster build: ${name} was torn down: cluster new makes another\n`);
  if (need.record.buildAccepted === undefined && stepNext_find(need.record) === BUILD_STEPS[0]) {
    const prepDeclined: CommandEnvelope | null = await buildPrepare_confirm(context, name, need.record, need.spec);
    if (prepDeclined !== null) return prepDeclined;
  }
  return buildLoop_run(context, runner, context.deps, name, need.record, need.spec, through);
}

/**
 * A READ session's `cluster build` on a build already running: it is
 * followed and its end said, and nothing else happens: no question, no
 * record changed, nothing started or resumed (that needs MANAGE).
 *
 * @param context - The session.
 * @param runner - The session's tasks.
 * @param name - The cluster.
 * @returns The envelope.
 *
 * @example
 * ```ts
 * return await clusterBuild_watch(context, runner, name);
 * ```
 */
async function clusterBuild_watch(context: BuildCommandContext, runner: JobRunner, name: string): Promise<CommandEnvelope> {
  const id: string = buildJob_id(name);
  sink_dataLine(chalk.gray(`following /proc/${STEPS_SOURCE}/${id} (entered as READ: you can watch it here, not resume it); Ctrl-C stops following, not the build`));
  const ended: JobRecord | undefined = await run_follow(runner, id, (): void => { clusterState_show(context, name); });
  if (ended === undefined) return envelope_error('', undefined, `cluster build: /proc/${STEPS_SOURCE}/${id}: gone\n`);
  if (!taskState_isOver(ended.state)) return envelope_ok(`${chalk.gray(`stopped following; the build goes on (wait ${id})`)}\n`);
  if (ended.state !== 'done') return envelope_error('', undefined, `cluster build: ${name}: ${ended.state}${ended.outcome !== undefined ? `: ${ended.outcome}` : ''}\n`);
  const stoppedBefore: string | undefined = ended.data['stoppedBefore'] as string | undefined;
  return envelope_ok(`${name}: the build ${stoppedBefore === undefined || stoppedBefore === '' ? 'ended' : `stopped before ${stoppedBefore}`}; continuing needs MANAGE (${TIER_HELD})\n`);
}

/**
 * Asks for the installer's account when the build will need it and the host
 * has none: the id in the open, the secret hidden, kept on the host only.
 *
 * @param context - The session.
 * @param record - The cluster's state.
 * @param through - The last step asked for, when one was.
 * @returns Why the build cannot go on, or null when it can.
 */
async function account_askWhenMissing(context: BuildCommandContext, record: ClusterRecord, through: string | undefined): Promise<string | null> {
  const account: InstallerAccountKeeper | undefined = context.account;
  if (account === undefined || account.present()) return null;
  const next: string | null = stepNext_find(record);
  const needs: boolean = next !== null && BUILD_STEPS.indexOf(next) <= BUILD_STEPS.indexOf('cluster')
    && (through === undefined || BUILD_STEPS.indexOf(through) >= BUILD_STEPS.indexOf('cluster'));
  if (!needs) return null;
  sink_dataLine(chalk.yellow(`The build needs Red Hat's service account (console.redhat.com, Service Accounts); none is kept in ${account.path}.`));
  clusterState_show(context, record.name, 'Red Hat service account client id:');
  const clientId: string = (await repl_question('Red Hat service account client id:')).trim();
  if (clientId === '') return 'no client id given; nothing saved or started';
  const secret: string = (await repl_questionHidden('Its client secret:')).trim();
  if (secret === '') return 'no secret given; nothing saved or started';
  account.keep(clientId, secret);
  sink_dataLine(chalk.gray(`saved to ${account.path} (mode 600), on this host only`));
  return null;
}

/**
 * Searches the tenancy for a tagged cluster to adopt and verifies its stack
 * can be read when one exists.
 *
 * @param context - The session's build half.
 * @param name - The cluster.
 * @param region - The session's region.
 * @returns The found cluster, or the refusal envelope.
 */
async function adoptTarget_find(
  context: BuildCommandContext,
  name: string,
  region: string,
): Promise<{ /** The found cluster. */ found: FoundCluster } | { /** The refusal envelope. */ envelope: CommandEnvelope }> {
  let found: FoundCluster | undefined;
  try {
    found = (await context.driver.clusters_find(CLUSTER_TAG, region)).find((entry: FoundCluster): boolean => entry.name === name);
  } catch (error: unknown) {
    return { envelope: envelope_error('', undefined, `cluster adopt: could not search the tenancy: ${error instanceof Error ? error.message : String(error)}\n`) };
  }
  if (found === undefined) return { envelope: envelope_error('', undefined, `cluster adopt: ${name}: nothing in the tenancy is tagged ${CLUSTER_TAG}=${name}\n`) };
  if (found.stack !== null && context.builder?.stack_describe !== undefined) {
    // The stack's variables are the spec and the zone; a stack that cannot be read is not adopted blind.
    try {
      await context.builder.stack_describe(found.stack.id, region);
    } catch (error: unknown) {
      return { envelope: envelope_error('', undefined, `cluster adopt: ${name}: its stack ${found.stack.id} could not be read: ${error instanceof Error ? error.message : String(error)}\n`) };
    }
  }
  return { found };
}

/**
 * Formats the confirmation lines after adopting a cluster from the tenancy.
 *
 * @param folder - The cluster's state folder on this host.
 * @param name - The cluster.
 * @param found - The tenancy search match.
 * @param described - The described cluster.
 * @param compartmentId - Its compartment OCID, if any.
 * @returns The lines.
 */
function adoptedLines_make(
  folder: string,
  name: string,
  found: FoundCluster,
  described: ShownCluster,
  compartmentId: string | undefined,
): string[] {
  const instances: number = described.found?.resources?.instances ?? 0;
  const hasSpec: boolean = described.found?.spec !== null && described.found?.spec !== undefined;
  const stackWords: string = found.stack !== null ? `stack ${found.stack.id} (${found.stack.state})` : 'no stack';
  const compartmentWords: string = compartmentId !== undefined ? `, compartment ${compartmentId}` : '';
  return [
    `${chalk.bold(name)}  adopted from the tenancy: ${stackWords}${compartmentWords}`,
    `  saved here: its record${hasSpec ? ' and the spec from its stack' : ' and the default spec (its stack has no sizes)'} in ${folder}; ${instances > 0 ? `${instances} instances live, so it bills` : 'nothing live'}`,
    chalk.gray(`  its kubeconfig and CUBE token are not in the cloud: copy them into ${folder}/auth/ before cluster verify or attach`),
  ];
}

/**
 * `cluster adopt <name>`: adopts a cluster found in the tenancy by its tag (docs/stratus.adoc, D15):
 * writes its folder from what the cloud says — its stack and compartment,
 * the zone and spec read back from the stack's variables — and no secrets,
 * which no cloud read recovers. Reads only, so no tier is needed; from then
 * on the cluster is adopted, planned against and never built on.
 *
 * @param context - The session's build half.
 * @param name - The cluster.
 * @returns The envelope.
 */
export async function clusterAdopt_run(context: BuildCommandContext, name: string): Promise<CommandEnvelope> {
  if (!CLUSTER_NAME.test(name)) return envelope_error('', undefined, `cluster adopt: ${name}: a cluster's name is a DNS label\n`);
  const region: string | null = context.region();
  if (region === null) return envelope_error('', undefined, 'cluster adopt: not connected: the tenancy cannot be searched\n');
  const kept: ClusterRecord | null = context.store.record_read(name);
  if (kept !== null) return kept.adopted === undefined ? envelope_error('', undefined, `cluster adopt: ${name}: a cluster of that name was built here\n`) : envelope_ok(`${name}: already adopted${kept.ids['stackRef'] !== undefined ? `; its stack is ${kept.ids['stackRef']}` : ''}\n`);
  const target = await adoptTarget_find(context, name, region);
  if ('envelope' in target) return target.envelope;
  const { found } = target;
  const described: ShownCluster = await foundCluster_describe(found, context.driver, context.builder);
  const record: ClusterRecord = foundRecord_make(described, new Date().toISOString(), true);
  context.store.create(record, described.found?.spec ?? SPEC_DEFAULT);
  const lines: string[] = adoptedLines_make(context.store.folder_derive(name), name, found, described, record.compartmentId);
  return envelope_ok(`${lines.join('\n')}\n`);
}
