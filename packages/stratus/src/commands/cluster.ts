/**
 * @file `cluster`: where each OpenShift cluster's build stands (docs/stratus.adoc, D7).
 *
 * `cluster status [<name>]` prints, per cluster, its address, its folder,
 * each step with its state and the evidence for it, and how many live
 * resources its compartment holds in the session's region. A bare `cluster`
 * is `cluster status` for every cluster. `new`, `plan`, `build` and `adopt`
 * are in `build.ts`, `verify` in `verify.ts`; any other verb is refused by name.
 *
 * Declared in one record (`clusterCommand_make`), its line parsed against the
 * grammar before anything here runs; `stratusCommands_make` registers it with
 * stratus's other commands, each declared in its own module.
 *
 * Key components:
 * - clusterStatus_read: one cluster's status lines and summary.
 * - recordStale_is, clusterRetirement_read: a record that missed its teardown, and one gone as history (retired or with leftovers).
 * - stratusCommands_make: the backend's commands.
 *
 * Typical usage:
 * ```ts
 * const { lines, summary } = await clusterStatus_read(context, cluster);
 * ```
 *
 * Dependencies: the session's cluster tree and records, the cloud driver's counts and prices.
 *
 * @module
 */
import chalk from 'chalk';
import { clusterConditionWord_render, envelope_error, envelope_ok, STRATUS_CLUSTERS_MODEL_KIND, type CommandEnvelope, type ClusterSummary, type ClustersModel } from '@fnndsc/menu';
import { command_declare, YES_OPTION, type AnyCommandDeclaration, type CommandArguments, type CommandDeclaration, type CommandGrammar, type CommandGroup } from '@fnndsc/brasa/core';
import { dfCommand_make, type DfCommandContext } from './df.js';
import { clusterGrow_run } from './grow.js';
import { hostCommand_make, type HostCommandContext } from './host.js';
import { clusterKeep_run, KEEPABLE_KINDS } from './keep.js';
import type { CloudDriver, ResourceCounts } from '../cloud/driver.js';
import { TEARDOWN_STEPS, type TeardownStep } from '../cloud/builder.js';
import { recordId_read } from '../cluster/files.js';
import type { ClusterRecord, TeardownRecord } from '../cluster/state.js';
import { foundCluster_make, foundClusters_describe } from '../cluster/found.js';
import { lastDone_find, type ShownCluster, type StepState } from '../cluster/view.js';
import type { ClusterTree } from '../vfs/clusters.js';
import { stateTone_paint } from '../vfs/look.js';
import { capacityCommand_make } from './capacity.js';
import { filesRate_words, spend_line, spend_read, type Spend } from '../cluster/spend.js';
import { spendCommand_make } from './spend.js';
import { clusterAdopt_run, clusterBuild_run, clusterNew_run, clusterPlan_run, type BuildCommandContext } from './build.js';
import { flags_map } from './declared.js';
import { clusterVerify_run, verifyReach_default } from './verify.js';
import { clusterTeardown_run } from './teardown.js';
import { clusterProtect_run } from './protect.js';
import { clusterKept_line, clusterKept_refresh, type KeptRefresh } from '../cluster/keep.js';
import { clusterSize_run } from './size.js';
import { clusterSummary_read } from '../cluster/readout.js';
import type { AnswerCache } from '../cache.js';
import { netCommand_make, type NetCommandContext } from './net.js';
import { vmCommand_make, type VmCommandContext } from './vm.js';
import { chrisCommand_make, type ChrisCommandContext } from './chris.js';
import { scriptsCommand_make, type ScriptsCommandContext } from './scripts.js';

/** What `cluster` reads from the session. */
export interface ClusterCommandContext {
  readonly clusters: ClusterTree;
  readonly driver: CloudDriver;
  /** The session's region, or null when not connected. */
  readonly region: () => string | null;
  /** The folder the clusters stand in (`/net/oci/<tenancy>/clusters`). */
  readonly clustersPath: () => string;
  /** What the build verbs run over; absent, `new`, `plan` and `build` refuse. */
  readonly build?: BuildCommandContext;
  /** Where `capacity` keeps the limits it read; absent, every ask reads the cloud. */
  readonly cache?: AnswerCache;
  /** What `df` reads; absent, the session has no `df`. */
  readonly df?: DfCommandContext;
  /** What `net` runs over; absent, the session has no `net`. */
  readonly net?: NetCommandContext;
  /** What `vm` runs over; absent, the session has no `vm`. */
  readonly vm?: VmCommandContext;
  /** What `chris` runs over; absent, the session has no `chris`. */
  readonly chris?: ChrisCommandContext;
  /** The library of scripts; absent, `scripts` is not a word. */
  readonly scripts?: ScriptsCommandContext;
  /** The hosts stratus did not build; absent, `host` is not a word. */
  readonly host?: HostCommandContext;
}

/** The order the counted kinds are said in. */
const COUNT_ORDER: ReadonlyArray<keyof ResourceCounts> = ['instances', 'networks', 'subnets', 'securitygroups', 'loadbalancers', 'volumes', 'buckets', 'dns'];

/**
 * A compartment's live resources, and the line that says them or why they
 * could not be counted.
 *
 * @param context - The session.
 * @param compartmentId - The compartment, from the cluster's settings.
 * @param known - Counts already read (a found cluster's), so the cloud is not asked twice.
 * @returns The counts (null when not counted) and the line.
 */
async function compartment_count(context: ClusterCommandContext, compartmentId: string | undefined, known: ResourceCounts | null = null): Promise<{ counts: ResourceCounts | null; line: string }> {
  const region: string | null = context.region();
  if (compartmentId === undefined) return { counts: null, line: 'compartment  not in the cluster\'s settings' };
  if (region === null) return { counts: null, line: 'compartment  not counted: not connected' };
  try {
    const counts: ResourceCounts = known ?? await context.driver.resources_search(compartmentId, region);
    const said: string[] = COUNT_ORDER.filter((kind): boolean => (counts[kind] ?? 0) > 0).map((kind): string => `${counts[kind]} ${kind}`);
    return { counts, line: `compartment  ${said.length > 0 ? said.join(', ') : 'nothing live'} (${region})` };
  } catch (error: unknown) {
    return { counts: null, line: `compartment  not counted: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/**
 * What a torn-down cluster costs: nothing an hour, and, when its teardown kept
 * its file system, that the file system still bills per GB it holds.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @param gone - When it was torn down.
 * @returns The cost line.
 */
function goneCost_line(context: ClusterCommandContext, name: string, gone: string): string {
  const record: ClusterRecord | null = context.build?.store.record_read(name) ?? null;
  const kept: string | undefined = record === null ? undefined : recordId_read(record, 'fileSystemId');
  const when: string = gone.slice(0, 16).replace('T', ' ');
  if (kept === undefined) return `cost         nothing: torn down ${when}`;
  return `cost         nothing an hour: torn down ${when}; its kept file system ${kept} still bills per GB it holds (cluster teardown ${name} --all deletes it)`;
}

/**
 * What a cluster costs, and the line that says it or why it is not priced.
 *
 * @param context - The session.
 * @param cluster - The cluster.
 * @returns The spend (null when not priced) and the line.
 */
async function clusterCost_read(context: ClusterCommandContext, cluster: ShownCluster): Promise<{ spend: Spend | null; line: string }> {
  // A cluster's compartment is in its settings, else in its record: either way it is priced as it runs.
  const compartmentId: string | undefined = cluster.settings['OCI_COMPARTMENT_OCID'] ?? (cluster.state as { compartmentId?: string } | null)?.compartmentId;
  const region: string | null = cluster.settings['OCI_REGION'] ?? context.region();
  // Torn down, its machines bill nothing, never said at the rate it ran at; a file system its teardown kept still bills by what it holds.
  const gone: string | undefined = (cluster.state as { gone?: string } | null)?.gone;
  if (gone !== undefined) return { spend: { items: [], hourly: 0, soFar: 0, currency: 'USD', unpriced: 0 }, line: goneCost_line(context, cluster.name, gone) };
  if (compartmentId === undefined || region === null) return { spend: null, line: 'cost         not priced: no compartment known' };
  try {
    const spend: Spend = await spend_read(context.driver, compartmentId, region, new Date());
    // A file store lives outside the compartment and bills by what it holds: its rate, said beside the sum.
    const record: ClusterRecord | null = context.build?.store.record_read(cluster.name) ?? null;
    const files: boolean = record !== null && recordId_read(record, 'fileSystemId') !== undefined;
    return { spend, line: `cost         ${spend_line(spend)}${files ? `; ${filesRate_words(spend.fileGbMonth, spend.currency)}` : ''}` };
  } catch (error: unknown) {
    return { spend: null, line: `cost         not priced: ${error instanceof Error ? error.message : String(error)}` };
  }
}


export { foundCluster_make };

/**
 * The clusters the tenancy holds that this session keeps nothing of: found by
 * the tag on their stacks and compartments and read from the cloud
 * (docs/stratus.adoc, D15). The tenancy is the truth about its clusters; the
 * folder is what this host knows of each.
 *
 * @param context - The session.
 * @param kept - The clusters kept in the folder.
 * @returns The found clusters, and why the tenancy was not searched when it was not.
 */
async function foundClusters_read(context: ClusterCommandContext, kept: ReadonlyArray<ShownCluster>): Promise<{ clusters: ShownCluster[]; unsearched: string | null }> {
  const region: string | null = context.region();
  if (region === null) return { clusters: [], unsearched: 'not connected' };
  try {
    return { clusters: await foundClusters_describe(context.driver, context.build?.builder ?? null, region, kept.map((cluster: ShownCluster): string => cluster.name)), unsearched: null };
  } catch (error: unknown) {
    return { clusters: [], unsearched: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * One cluster's status: its lines, and its summary for the model.
 *
 * @param context - The session.
 * @param cluster - The cluster.
 * @returns The lines and the summary.
 */
/**
 * The teardown's steps as lines, once one has started: each where it stands, in the order they run.
 *
 * @param cluster - The cluster.
 * @param width - The build steps' folder width, matched.
 * @returns The lines, none when no teardown has started.
 */
function teardownLines_make(cluster: ShownCluster, width: number): string[] {
  const teardown: TeardownRecord | undefined = (cluster.state as { teardown?: TeardownRecord } | null)?.teardown;
  if (teardown === undefined) return [];
  return [
    `  teardown ${chalk.gray(`started ${teardown.started.slice(0, 16).replace('T', ' ')}`)}`,
    ...TEARDOWN_STEPS.map((name: TeardownStep): string => {
      const step = teardown.steps[name];
      const state: string = step?.state ?? 'not done';
      return `  ${`− ${name}`.padEnd(width)}  ${stateTone_paint(state, state.padEnd(8))}  ${chalk.gray(step?.note ?? '')}`;
    }),
  ];
}

/**
 * A tenancy-found cluster's origin line in `cluster status`.
 *
 * @param cluster - The cluster.
 * @returns The second line of its status block.
 */
function foundOrigin_line(cluster: ShownCluster): string {
  const found = cluster.found;
  const stackPart: string = found?.stack !== null && found?.stack !== undefined ? `stack ${found.stack.id} (${found.stack.state})` : 'no stack';
  const compartmentPart: string = found?.compartmentId !== null && found?.compartmentId !== undefined ? `, compartment ${found.compartmentId}` : '';
  const onward: string = found?.condition === 'GONE'
    ? `only its tag remains: cluster teardown ${cluster.name} removes that`
    : `not adopted: cluster adopt ${cluster.name} adds it here`;
  return `found        ${stackPart}${compartmentPart}; ${onward}`;
}

/**
 * The word `cluster status` heads a cluster's block with, in the words ARGUS
 * reads a Trusted Domain in (`clusterConditionWord_render`): one found in the
 * tenancy and not adopted says so.
 *
 * @param origin - Built here, adopted, or found in the tenancy.
 * @param condition - Its condition, when read.
 * @returns The word, empty when there is none to say.
 *
 * @example
 * clusterHeadWord_render('found', 'GONE'); // 'TORN DOWN · NOT ADOPTED'
 */
export function clusterHeadWord_render(origin: ShownCluster['origin'], condition: ClusterSummary['condition']): string {
  if (condition === undefined) return origin === 'found' ? 'FOUND · NOT ADOPTED' : '';
  const word: string = clusterConditionWord_render(condition);
  return origin === 'found' ? `${word} · NOT ADOPTED` : word;
}

/**
 * Paints the head word in its tone: what runs cyan, what was torn down gray, the rest yellow.
 *
 * @param condition - The condition.
 * @param word - The word.
 * @returns The painted word.
 */
function clusterWord_paint(condition: ClusterSummary['condition'], word: string): string {
  if (condition === 'UP' || condition === 'SERVING') return chalk.cyan(word);
  return condition === 'GONE' ? chalk.gray(word) : chalk.yellow(word);
}

/**
 * A cluster's origin line in `cluster status`: found in the tenancy, adopted,
 * torn down, or the record kept here.
 *
 * @param cluster - The cluster.
 * @returns The second line of its status block.
 */
function clusterOrigin_line(cluster: ShownCluster): string {
  if (cluster.origin === 'found') return foundOrigin_line(cluster);
  const state = cluster.state as { /** When adopted. */ adopted?: unknown; /** When torn down. */ gone?: unknown } | null;
  const tag: string = state?.adopted !== undefined ? 'adopted    ' : state?.gone !== undefined ? 'torn down  ' : 'record     ';
  return `${tag}  ${cluster.root}`;
}

/** What a cluster's teardown removes: a bucket or the DNS zone left in its compartment is not the cluster. */
const CLUSTER_OWN_KINDS: ReadonlyArray<keyof ResourceCounts> = ['instances', 'networks', 'subnets', 'securitygroups', 'loadbalancers', 'volumes'];

/**
 * Whether a kept cluster's record missed its teardown: the record says its
 * machines were made and stand, the tenancy was counted, and nothing of it is
 * live there (#1632): no machine, volume, load balancer or network of it (a
 * teardown leaves a bucket and the DNS zone, and its record still says gone).
 * A host can keep more than one record set (a porter
 * door's stratus session, a daemon started by hand), and a teardown writes
 * only the set it ran from; another host's record misses it the same way.
 *
 * @param summary - The cluster's summary, as its record reads.
 * @param counts - Its compartment's live resources, or null when not counted.
 * @returns True when the record stands for a cluster the tenancy no longer holds.
 * @example
 * recordStale_is({ ...summary, origin: 'built', billing: true, condition: 'UP' }, {}); // true
 */
export function recordStale_is(summary: ClusterSummary, counts: ResourceCounts | null): boolean {
  if (counts === null || summary.origin === 'found' || summary.billing !== true) return false;
  // A cluster in flight, or one this record already knows gone, is said as it is.
  if (summary.condition === 'GONE' || summary.condition === 'TEARING DOWN' || summary.condition === 'BUILDING') return false;
  return CLUSTER_OWN_KINDS.every((kind: keyof ResourceCounts): boolean => (counts[kind] ?? 0) === 0);
}

/**
 * Where a cluster GONE stands as history: what of it is still live in its
 * compartment and not kept on purpose (`cluster keep`), and whether it is
 * retired, nothing left but what is kept. One left with parts that still bill
 * or wait on a clean-up reads its leftovers; a retired one is listed apart.
 *
 * @param summary - The cluster's summary.
 * @param counts - Its compartment's live resources, or null when not counted.
 * @param kept - The kinds kept on purpose.
 * @returns The fields that say so; none for a cluster not GONE.
 * @example
 * clusterRetirement_read({ ...summary, condition: 'GONE' }, { buckets: 1, dns: 1 }, ['dns']); // { kept: ['dns'], leftovers: { buckets: 1 }, retired: false }
 */
export function clusterRetirement_read(summary: ClusterSummary, counts: ResourceCounts | null, kept: ReadonlyArray<string>): Pick<ClusterSummary, 'kept' | 'leftovers' | 'retired'> {
  const keptField: Pick<ClusterSummary, 'kept'> = kept.length === 0 ? {} : { kept: [...kept] };
  if (summary.condition !== 'GONE') return keptField;
  if (counts === null) return { ...keptField, leftovers: null, retired: false };
  const leftovers: Record<string, number> = Object.fromEntries(Object.entries(counts).filter(([kind, count]: [string, number | undefined]): boolean => (count ?? 0) > 0 && !kept.includes(kind)));
  return { ...keptField, leftovers, retired: Object.keys(leftovers).length === 0 };
}

/**
 * The line a cluster GONE ends its status with: retired, or its leftovers and how to settle them.
 *
 * @param name - The cluster.
 * @param retirement - Where it stands as history.
 * @param kept - The kinds kept on purpose.
 * @returns The line, or none for a cluster not GONE.
 * @example
 * retirementLines_make('harbor', { leftovers: { buckets: 1 }, retired: false }, []); // ['leftovers    1 buckets still in its compartment: ...']
 */
function retirementLines_make(name: string, retirement: Pick<ClusterSummary, 'leftovers' | 'retired'>, kept: ReadonlyArray<string>): string[] {
  if (retirement.retired === true) return [`retired      nothing remains in the tenancy${kept.length === 0 ? '' : ` except what is kept on purpose (${kept.join(', ')})`}`];
  if (retirement.leftovers == null || Object.keys(retirement.leftovers).length === 0) return [];
  const left: string = Object.entries(retirement.leftovers).map(([kind, count]: [string, number]): string => `${String(count)} ${kind}`).join(', ');
  return [`leftovers    ${left} still in its compartment: remove them, or mark them as kept (cluster keep ${name} <kind>)`];
}

/**
 * Reads a cluster's status against the tenancy as history: a record that missed its teardown reads GONE (the read
 * writes nothing), and one GONE reads retired or its leftovers.
 *
 * @param lines - Its status lines so far.
 * @param summary - Its summary, as its record reads.
 * @param counts - Its compartment's live resources, or null when not counted.
 * @param build - What the session builds over, whose record says what is kept on purpose; absent, nothing is.
 * @returns The lines and summary, as the tenancy has them.
 * @example
 * clusterHistory_apply(lines, summary, { buckets: 1 }, context.build);
 */
function clusterHistory_apply(lines: string[], summary: ClusterSummary, counts: ResourceCounts | null, build: ClusterCommandContext['build']): Awaited<ReturnType<typeof clusterStatus_read>> {
  const kept: ReadonlyArray<string> = build?.store.record_read(summary.name)?.kept ?? [];
  // What the tenancy holds outweighs a record that missed a teardown: the read says so and writes nothing.
  const stale: boolean = recordStale_is(summary, counts);
  const said: string[] = stale ? [...lines, `gone         none of its machines, volumes or networks are live in the tenancy: it was torn down from another session or host, and this record was not updated`] : lines;
  const read: ClusterSummary = stale ? { ...summary, condition: 'GONE', billing: false } : summary;
  const retirement: Pick<ClusterSummary, 'kept' | 'leftovers' | 'retired'> = clusterRetirement_read(read, counts, kept);
  return { lines: [...said, ...retirementLines_make(read.name, retirement, kept)], summary: { ...read, ...retirement } };
}

/**
 * A cluster's lines as its record holds them, the first half of its
 * `cluster status` block: its name and its condition (when given), where it
 * came from, each step and any teardown. What the tenancy is asked (its live
 * resources, its cost) follows in `clusterStatus_read`; this reads nothing but
 * the record.
 *
 * @param cluster - The cluster.
 * @param condition - Its condition, read by the caller; left out, the head says none.
 * @returns The lines.
 *
 * @example
 * ```ts
 * clusterRecord_lines(cluster, 'UP'); // ['harbor  RUNNING  harbor.oci.chrisproject.org', 'record       …', '  01-compartment  done  …']
 * ```
 */
export function clusterRecord_lines(cluster: ShownCluster, condition?: ClusterSummary['condition']): string[] {
  const width: number = Math.max(0, ...cluster.steps.map((step: StepState): number => step.folder.length));
  const word: string = clusterHeadWord_render(cluster.origin, condition);
  return [
    `${chalk.bold(cluster.name)}  ${word === '' ? '' : `${clusterWord_paint(condition, word)}  `}${cluster.cluster ?? '(no cluster name in its settings)'}`,
    clusterOrigin_line(cluster),
    ...cluster.steps.map((step: StepState): string => `  ${step.folder.padEnd(width)}  ${stateTone_paint(step.state, step.state.padEnd(8))}  ${chalk.gray(step.evidence)}`),
    ...teardownLines_make(cluster, width),
  ];
}

/**
 * Reads the tenancy's keep of a cluster built here into its record (its lock,
 * its spec, its history), and says where its spec and history are kept.
 *
 * @param context - The session.
 * @param cluster - The cluster.
 * @returns The line, or none for a cluster not kept here or a cloud that keeps nothing in the tenancy.
 */
async function clusterKeptLine_read(context: ClusterCommandContext, cluster: ShownCluster): Promise<string[]> {
  const build: BuildCommandContext | undefined = context.build;
  if (cluster.origin !== 'built' || build === undefined || build.store.record_read(cluster.name) === null) return [];
  const refreshed: KeptRefresh = await clusterKept_refresh(build.builder, build.store, cluster.name);
  return build.builder?.keep_read === undefined ? [] : [chalk.gray(`  ${clusterKept_line(refreshed.record, refreshed.reached)}`)];
}

/**
 * A cluster's `cluster status` block and summary: its record's lines, then
 * its compartment's live resources and its cost, read from the tenancy, and
 * where it stands as history.
 *
 * @param context - The session.
 * @param cluster - The cluster.
 * @returns The lines and the summary.
 *
 * @example
 * ```ts
 * const read = await clusterStatus_read(context, cluster);
 * ```
 */
export async function clusterStatus_read(context: ClusterCommandContext, cluster: ShownCluster): Promise<{ /** Its block's lines. */ lines: string[]; /** Its summary. */ summary: ClusterSummary }> {
  const found = cluster.found;
  // A cluster's compartment is in its settings, else in its record: either way it is counted in the tenancy.
  const compartmentId: string | undefined = cluster.settings['OCI_COMPARTMENT_OCID'] ?? (cluster.state as { compartmentId?: string } | null)?.compartmentId;
  // The lock as the tenancy keeps it (a lock set on another host holds here), read before the summary draws it.
  const keptLine: string[] = await clusterKeptLine_read(context, cluster);
  const [compartment, cost] = await Promise.all([compartment_count(context, compartmentId, found?.resources ?? null), clusterCost_read(context, cluster)]);
  const countedAt: string = new Date().toISOString();
  const read: ClusterSummary = clusterSummary_read(context.build?.store ?? null, context.clustersPath(), cluster);
  const lines: string[] = [...clusterRecord_lines(cluster, read.condition), ...keptLine, compartment.line, cost.line];
  const summary: ClusterSummary = {
    ...read,
    resources: compartment.counts === null ? null : { ...compartment.counts },
    resourcesAt: compartment.counts === null ? null : countedAt,
    cost: cost.spend === null ? null : { hourly: cost.spend.hourly, soFar: cost.spend.soFar, currency: cost.spend.currency },
  };
  return clusterHistory_apply(lines, summary, compartment.counts, context.build);
}

/**
 * The summary rows for clusters torn down whole and gone from the tenancy.
 *
 * @param context - The session.
 * @param history - The clusters torn down whole.
 * @returns Their model summaries, with zero cost and no live resources.
 */
function clusterHistory_rows(context: ClusterCommandContext, history: ReadonlyArray<ShownCluster>): ClusterSummary[] {
  return history.map((cluster: ShownCluster): ClusterSummary => ({
    ...clusterSummary_read(context.build?.store ?? null, context.clustersPath(), cluster),
    resources: null,
    resourcesAt: null,
    cost: { hourly: 0, soFar: 0, currency: 'USD' },
    // Torn down whole and gone from the tenancy: nothing of it stands or bills.
    retired: true,
  }));
}

/**
 * Answers `cluster <name>` or `cluster status <name>` when the sole named
 * cluster was torn down whole and is no longer in the tenancy.
 *
 * @param context - The session.
 * @param names - The clusters named.
 * @param history - The clusters torn down whole.
 * @param all - The clusters standing or found.
 * @returns The envelope when a gone cluster was asked by name, else null.
 */
function goneCluster_answer(
  context: ClusterCommandContext,
  names: ReadonlyArray<string>,
  history: ReadonlyArray<ShownCluster>,
  all: ReadonlyArray<ShownCluster>,
): CommandEnvelope | null {
  const wentNamed: string | undefined = names.length === 1 ? names[0] : undefined;
  const went: ShownCluster | undefined = history.find((cluster: ShownCluster): boolean => cluster.name === wentNamed);
  if (went === undefined || all.some((cluster: ShownCluster): boolean => cluster.name === went.name)) return null;
  const gone: string = ((went.state as { /** When torn down. */ gone?: string } | null)?.gone ?? '').slice(0, 16).replace('T', ' ');
  return envelope_ok(
    `${chalk.bold(went.name)}  torn down completely ${gone}; nothing remains or bills (the record stays in ${went.root})\n`,
    { kind: STRATUS_CLUSTERS_MODEL_KIND, data: { clusters: clusterHistory_rows(context, history).filter((row: ClusterSummary): boolean => row.name === went.name) } },
  );
}

/**
 * The status of every cluster, or of those named: those kept here and those
 * the tenancy holds, a cluster torn down whole said in a line of its own.
 *
 * @param context - The session.
 * @param names - The clusters named; none, every one.
 * @param byName - The line was `cluster <name>`, which is also where a word that names nothing is refused.
 * @returns The envelope.
 */
async function clusterStatus_answer(context: ClusterCommandContext, names: ReadonlyArray<string>, byName: boolean): Promise<CommandEnvelope> {
  const kept: ShownCluster[] = context.clusters.clusters_read();
  const torn = (cluster: ShownCluster): boolean => (cluster.state as { gone?: unknown } | null)?.gone !== undefined;
  const standing: ShownCluster[] = kept.filter((cluster: ShownCluster): boolean => !torn(cluster));
  const found = await foundClusters_read(context, standing);
  const foundNames: Set<string> = new Set(found.clusters.map((cluster: ShownCluster): string => cluster.name));
  const history: ShownCluster[] = kept.filter((cluster: ShownCluster): boolean => torn(cluster) && !foundNames.has(cluster.name));
  const all: ShownCluster[] = [...standing, ...found.clusters];
  const historyLine: string = history.length === 0 ? '' : `\n${chalk.gray(`torn down: ${history.map((cluster: ShownCluster): string => cluster.name).join(', ')} (the record stays in ${history.map((cluster: ShownCluster): string => cluster.root).join(', ')})`)}`;
  const wentAnswer: CommandEnvelope | null = goneCluster_answer(context, names, history, all);
  if (wentAnswer !== null) return wentAnswer;
  if (byName && !all.some((cluster: ShownCluster): boolean => cluster.name === names[0])) {
    return envelope_error('', undefined, `cluster: ${names[0] ?? ''}: not a cluster verb (cluster status, new, size, plan, build, adopt, verify, protect, teardown, keep)\n`);
  }
  if (all.length === 0) return envelope_ok(`no clusters${found.unsearched === null ? ' here or in the tenancy' : ` here (the tenancy was not searched: ${found.unsearched})`}: cluster new <name> makes one${historyLine}\n`, { kind: STRATUS_CLUSTERS_MODEL_KIND, data: { clusters: names.length === 0 ? clusterHistory_rows(context, history) : [] } });
  const chosen: ShownCluster[] = names.length === 0 ? all : all.filter((cluster: ShownCluster): boolean => names.includes(cluster.name));
  const missing: string[] = names.filter((name: string): boolean => !all.some((cluster: ShownCluster): boolean => cluster.name === name));
  if (missing.length > 0) return envelope_error('', undefined, `cluster: ${missing.join(', ')}: no such cluster (${all.map((cluster: ShownCluster): string => cluster.name).join(', ')})\n`);
  const blocks: string[] = [];
  const model: ClustersModel = { clusters: [] };
  for (const cluster of chosen) {
    const read = await clusterStatus_read(context, cluster);
    blocks.push(read.lines.join('\n'));
    model.clusters.push(read.summary);
  }
  if (found.unsearched !== null && names.length === 0) blocks.push(chalk.gray(`the tenancy was not searched for clusters: ${found.unsearched}`));
  if (names.length === 0) model.clusters.push(...clusterHistory_rows(context, history));
  return envelope_ok(`${blocks.join('\n\n')}${historyLine}\n`, { kind: STRATUS_CLUSTERS_MODEL_KIND, data: model });
}

/** A cluster, as a line names it. */
const CLUSTER_OPERAND = { name: 'name', kind: 'cluster', summary: 'The cluster' } as const;

/** The same, left out for the only one. */
const ONLY_CLUSTER_OPERAND = { name: 'name', kind: 'cluster', optional: true, summary: 'The cluster; none, the only one' } as const;

/** `cluster new`'s options, by property, and the flag each is. */
const NEW_FLAGS: Readonly<Record<string, string>> = {
  family: '--family', fips: '--fips', plane: '--plane', workers: '--workers', data: '--data', database: '--database', queue: '--queue', baseDomain: '--base-domain', compartment: '--compartment',
};

/** What a `cluster` line may hold. */
const CLUSTER_GRAMMAR = {
  operands: [{ name: 'name', kind: 'cluster', optional: true, summary: 'A cluster: cluster <name> shows its status' }],
  bare: { summary: 'The status of every cluster built here or found in the tenancy' },
  subcommands: {
    status: { summary: 'Each cluster\'s steps, its compartment\'s live resources and its cost', operands: [{ name: 'names', kind: 'cluster', optional: true, repeat: true, summary: 'The clusters; none, every one' }] },
    new: {
      summary: 'Write a cluster\'s spec and nothing else, or compare with the saved one',
      operands: [{ name: 'name', kind: 'word', summary: 'Its name, a DNS label' }],
      options: {
        family: { long: 'family', summary: 'The shape family (E5)', value: { name: 'family', kind: 'word' } },
        fips: { long: 'fips', summary: 'FIPS mode, on or off (off); on is refused until a FIPS install route is proven; set at install, never changed after', value: { name: 'setting', kind: 'enum', values: ['on', 'off'] } },
        plane: { long: 'plane', summary: 'The control plane, count x vCPU / GiB (3x8/24)', value: { name: 'nodes', kind: 'word' } },
        workers: { long: 'workers', summary: 'The workers, count x vCPU / GiB (2x8/32)', value: { name: 'nodes', kind: 'word' } },
        data: { long: 'data', summary: 'ChRIS\'s data, in GiB', value: { name: 'GiB', kind: 'word' } },
        database: { long: 'database', summary: 'The database\'s volume, in GiB', value: { name: 'GiB', kind: 'word' } },
        queue: { long: 'queue', summary: 'The queue\'s volume, in GiB', value: { name: 'GiB', kind: 'word' } },
        baseDomain: { long: 'base-domain', summary: 'The DNS zone the cluster\'s names are under', value: { name: 'zone', kind: 'word' } },
        compartment: { long: 'compartment', summary: 'The compartment it is built in', value: { name: 'ocid', kind: 'word' } },
      },
    },
    size: { summary: 'What the region has room for, for a new cluster', options: { family: { long: 'family', summary: 'The shape family (default E5)', value: { name: 'family', kind: 'word' } } } },
    plan: { summary: 'Whether the spec fits, what it costs, and the state of its steps', operands: [ONLY_CLUSTER_OPERAND] },
    build: {
      summary: 'Run the steps from the first one not done, as a task, asking before the first that bills',
      operands: [ONLY_CLUSTER_OPERAND],
      options: { through: { long: 'through', summary: 'Stop after this step', value: { name: 'step', kind: 'word' } }, yes: YES_OPTION },
    },
    grow: {
      summary: 'Add day-2 workers to an installed cluster, showing their cost and asking first',
      operands: [ONLY_CLUSTER_OPERAND],
      options: { workers: { long: 'workers', summary: 'The workers it has once grown: a count (5), or count x vCPU / GiB (2x4/40)', value: { name: 'nodes', kind: 'word' } }, yes: YES_OPTION },
    },
    adopt: {
      summary: 'Add a cluster found in the tenancy by its tag to this host',
      operands: [{ ...CLUSTER_OPERAND, kind: 'word' }],
    },
    verify: { summary: 'Run the ten checks against the cluster through its kubeconfig', operands: [ONLY_CLUSTER_OPERAND] },
    protect: {
      summary: 'Show whether teardown is blocked, or set it',
      operands: [CLUSTER_OPERAND, { name: 'setting', kind: 'enum', values: ['on', 'off'], optional: true, summary: 'on blocks teardown; off allows it, after you type the name' }],
    },
    teardown: {
      summary: 'Remove an unprotected cluster after you type its name; its file system is kept',
      operands: [CLUSTER_OPERAND],
      options: { all: { long: 'all', summary: 'Its file system too (on a torn-down cluster, the file system its teardown kept), after you type its name' } },
    },
    keep: {
      summary: 'Show what a teardown deliberately leaves in place, or set it',
      operands: [CLUSTER_OPERAND, { name: 'kinds', kind: 'enum', values: [...KEEPABLE_KINDS, 'none'], optional: true, repeat: true, summary: 'The kinds kept (dns, buckets, ...); none keeps nothing' }],
    },
  },
} as const satisfies CommandGrammar;

/** The build verbs' lines. */
type BuildLine = Exclude<CommandArguments<typeof CLUSTER_GRAMMAR>, { readonly subcommand: null | 'status' }>;

/**
 * The cluster a build verb's line names, if any.
 *
 * @param args - The line.
 * @returns The name, or undefined.
 */
function buildLine_named(args: BuildLine): string | undefined {
  return args.subcommand === 'size' ? undefined : args.operands.name;
}

/**
 * Runs one build verb's line over the session's builds.
 *
 * @param context - The session.
 * @param build - What the build verbs run over.
 * @param args - The line.
 * @returns The envelope.
 */
async function buildLine_run(context: ClusterCommandContext, build: BuildCommandContext, args: BuildLine): Promise<CommandEnvelope> {
  switch (args.subcommand) {
    case 'new': return clusterNew_run(build, args.operands.name, flags_map(args.options, NEW_FLAGS));
    case 'size': return clusterSize_run(build, args.options.family);
    case 'plan': return clusterPlan_run(build, args.operands.name);
    case 'build': return clusterBuild_run(build, args.operands.name, args.options.through);
    case 'grow': return clusterGrow_run(build, args.operands.name, args.options.workers);
    case 'adopt': return clusterAdopt_run(build, args.operands.name);
    case 'verify': return clusterVerify_run(build, build.verifyReach ?? verifyReach_default(), args.operands.name);
    case 'protect': return clusterProtect_run(build, args.operands.name, args.operands.setting);
    case 'teardown': return clusterTeardown_run(build, args.operands.name, args.options.all);
    case 'keep': return clusterKeep_run(build, args.operands.name, args.operands.kinds);
  }
}

/**
 * Runs one `cluster` line.
 *
 * @param context - The session.
 * @param args - The line, parsed.
 * @returns The envelope.
 */
async function clusterLine_run(context: ClusterCommandContext, args: CommandArguments<typeof CLUSTER_GRAMMAR>): Promise<CommandEnvelope> {
  if (args.subcommand === null) return clusterStatus_answer(context, args.operands.name === undefined ? [] : [args.operands.name], args.operands.name !== undefined);
  if (args.subcommand === 'status') return clusterStatus_answer(context, args.operands.names, false);
  if (context.build === undefined) return envelope_error('', undefined, `cluster: ${args.subcommand}: this session builds no clusters\n`);
  // A cluster found in the tenancy and not adopted answers reads and `adopt`
  // only; one with nothing left of it but its tag takes `teardown` too, which
  // removes that (docs/stratus.adoc, D15).
  const named: string | undefined = buildLine_named(args);
  const kept: ShownCluster[] = context.clusters.clusters_read();
  if (args.subcommand !== 'adopt' && named !== undefined && !kept.some((cluster: ShownCluster): boolean => cluster.name === named)) {
    const found = await foundClusters_read(context, kept);
    const match: ShownCluster | undefined = found.clusters.find((cluster: ShownCluster): boolean => cluster.name === named);
    if (match !== undefined && !(args.subcommand === 'teardown' && match.found?.condition === 'GONE')) {
      return envelope_error('', undefined, `cluster ${args.subcommand}: ${named}: ${match.found?.condition === 'GONE' ? 'only its tag remains in the tenancy: cluster teardown ' + named + ' removes that' : `found in the tenancy but not adopted: run cluster adopt ${named} first`}\n`);
    }
  }
  return buildLine_run(context, context.build, args);
}

/**
 * `cluster`: the declaration, over the session's clusters.
 *
 * @param context - The session.
 * @returns The declaration.
 *
 * @example
 * ```ts
 * commands_register({ declarations: [clusterCommand_make(context)] }, 'backend');
 * ```
 */
export function clusterCommand_make(context: ClusterCommandContext): CommandDeclaration<typeof CLUSTER_GRAMMAR> {
  return command_declare({
    name: 'cluster',
    grammar: CLUSTER_GRAMMAR,
    help: {
      summary: 'Make, plan and build OpenShift clusters, and see the state of each',
      category: 'Resources',
      description: 'cluster status prints each cluster (those built here, and those found in the tenancy by their tag) with its address, each build step with its state and the evidence for it, and its compartment\'s live resources in the session\'s region. A bare cluster is cluster status for every cluster, and cluster <name> is that one\'s. cluster new writes a cluster\'s spec and nothing else (--family E5, --fips on or off (on: OpenShift installs in FIPS mode; it is set at install and cannot be changed once the cluster is installed), --plane 3x8/24 or 1x8/24 (the control plane is 1 or 3 nodes), --workers 2x8/32 as count x vCPU / GiB, --data, --database, --queue in GiB, --base-domain zone). The control plane installs alone, one node or three, and every worker joins it after the install as a day-2 worker: cluster new solo --plane 1x8/24 --workers 1x4/40 builds a single node and then adds one worker, in the same build. cluster size shows what the region has room for: each availability domain\'s free cores and memory for the family, its price, and the spec a new cluster starts from. cluster plan only reads: whether the spec fits each availability domain, what it costs an hour, and the state of the steps; the infrastructure plan needs MANAGE at the door (the tasks tier). cluster build runs the steps from the first not done as a task (/proc/steps/<name>-build) and follows it; before the first step that bills it asks, with the plan\'s counts and the cost, and before its workers step adds day-2 workers it asks with what they add. Ctrl-C stops following, not the build: wait <name>-build follows it again, kill <name>-build asks it to stop. cluster grow <name> --workers N adds day-2 workers to an installed cluster until it has N (a count keeps their size; 2x4/40 names it): it asks with their cost, then runs the build\'s workers and verify steps again; workers are only added, so a count below the spec\'s is refused. It needs MANAGE, as cluster build does. cluster adopt adds a cluster found in the tenancy by its tag to this host, from what the cloud reports about it; an adopted cluster can be planned against but is never built on. A new cluster is protected: cluster teardown is refused until you run cluster protect <name> off, and then it still asks you to type the name. A teardown keeps the cluster\'s file system (its ChRIS file store), which a rebuild of the same name mounts again: cluster new on a torn-down cluster starts it over under its name, with a new spec (FIPS off), its last state kept beside it as torn-down-<when>.json; cluster teardown <name> --all takes it too, and on a cluster already torn down deletes the file system its teardown kept. The tenancy keeps each cluster\'s spec, its zone and a short history (its builds and teardowns) beside its lock, never its secrets: on a host with no record of a torn-down cluster, cluster new <name> starts it over from them. cluster keep records, on this host, what is deliberately left in a torn-down cluster\'s compartment (a DNS zone the next cluster reuses, a bucket kept for its contents): a cluster GONE with nothing left but what is kept is retired, and one with more left shows its leftovers. cluster verify runs ten checks against the cluster through its kubeconfig, which stays on the host: nine read, and the block-volume probe, which makes a claim and a pod, runs only with the tasks tier, as does the file-store probe (a ReadWriteMany oci-fss claim) on a cluster with a file store. The cluster\'s files are under ~ (clusters/<name>/); its credentials stay on the host.',
      examples: ['cluster', 'cluster size', 'cluster new trial --workers 2x8/32 --data 100', 'cluster new solo --plane 1x8/24 --workers 1x4/40', 'cluster plan trial', 'cluster build trial --through infra-plan', 'cluster build trial', 'cluster grow solo --workers 2', 'cluster adopt harbor', 'cluster verify harbor', 'cluster protect quay off', 'cluster keep harbor dns buckets', 'cat ~/harbor/steps/05-infra-apply/evidence'],
    },
    handler: (args): Promise<CommandEnvelope> => clusterLine_run(context, args),
  });
}

/**
 * The stratus backend's commands, each declared in one record: `cluster`,
 * `capacity`, `spend` and, when the session has them, `df`, `net`, `vm`,
 * `chris`, `scripts` and `host`.
 *
 * @param context - The session.
 * @returns The group to register as the backend's.
 *
 * @example
 * ```ts
 * commands_register(stratusCommands_make(context), 'backend');
 * ```
 */
export function stratusCommands_make(context: ClusterCommandContext): CommandGroup {
  const declarations: AnyCommandDeclaration[] = [clusterCommand_make(context), capacityCommand_make(context), spendCommand_make(context)];
  if (context.df !== undefined) declarations.push(dfCommand_make(context.df));
  if (context.net !== undefined) declarations.push(netCommand_make(context.net));
  if (context.vm !== undefined) declarations.push(vmCommand_make(context.vm));
  if (context.chris !== undefined) declarations.push(chrisCommand_make(context.chris));
  if (context.scripts !== undefined) declarations.push(scriptsCommand_make(context.scripts));
  if (context.host !== undefined) declarations.push(hostCommand_make(context.host));
  return { declarations };
}
