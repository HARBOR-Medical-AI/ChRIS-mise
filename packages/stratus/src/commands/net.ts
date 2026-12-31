/**
 * @file `net`: the networks a tenancy's VMs stand on (docs/stratus.adoc, D16).
 *
 * `net new <name> --cidr <range>` declares a network and builds nothing: on
 * a network already declared it compares, saying `unchanged` or the change.
 * `net plan [<name>]` says what the network is made of and, with the `tasks`
 * tier and a stack, plans it again (a network nobody changed reads nothing
 * to do). `net build <name>` plans as a task, says the plan's counts and
 * asks, then applies; a plan that touches what exists is refused unless
 * `--allow-alter` is given. `net teardown <name>` refuses while anything
 * stands on the network, then asks for the name typed back. A bare `net` is
 * `net status`.
 *
 * @module
 */
import { command_declare, YES_OPTION, repl_confirm, repl_question, type CommandArguments, type CommandDeclaration, type CommandGrammar } from '@fnndsc/brasa/core';
import { envelope_error, envelope_ok, LINE_DECLINED_MODEL_KIND, RUNNING_WORD, STRATUS_NET_STATUS_MODEL_KIND, STRATUS_PROMPT_PURPOSES, TORN_DOWN_WORD, type CommandEnvelope, type NetStatusRow } from '@fnndsc/menu';
import chalk from 'chalk';

import { job_runFollowed } from './build.js';
import { infraPlan_read, plan_count, planCounts_alter, planCounts_words, type CloudBuilder, type InfraPlan, type PlanCounts } from '../cloud/builder.js';
import type { CloudDriver } from '../cloud/driver.js';
import { NET_JOBS, netApplyRun_make, netPlanRun_make, netTeardownRun_make, standing_words, type NetDeps } from '../net/build.js';
import { admit_read, cidr_read, NET_RESOURCES, netSpec_diff, subnet_derive, type NetSpec } from '../net/spec.js';
import { NET_NAME, type NetRecord, type NetStore } from '../net/state.js';
import { TIER_REFUSAL, tasks_granted, tierRefusal_get } from '../tier.js';
import { netsFound_read, type FoundNet } from '../vm/found.js';

/** What `net` reads from the session. */
export interface NetCommandContext {
  readonly store: NetStore;
  readonly driver: CloudDriver;
  /** The cloud's build half, or null when it has none. */
  readonly builder: CloudBuilder | null;
  /** The session's region, or null when not connected. */
  readonly region: () => string | null;
  /** The mise bastion's public address as a /32. */
  readonly clientCidr_read: () => Promise<string>;
}

/** The kinds that stand on a network: while any is in its place, teardown refuses. */
const STANDING_KINDS: ReadonlyArray<string> = ['instances', 'volumes', 'loadbalancers', 'buckets'];

/**
 * A network's jobs' inputs, or why there are none.
 *
 * @param context - The session.
 * @returns The deps.
 */
function deps_make(context: NetCommandContext): NetDeps | { error: string } {
  if (context.builder === null) return { error: 'this cloud builds nothing yet' };
  return { store: context.store, builder: context.builder, driver: context.driver, clientCidr_read: context.clientCidr_read };
}

/**
 * Where a network stands, in a word.
 *
 * @param record - Its state.
 * @returns `declared`, `planned`, `built` or `gone`.
 */
function netState_word(record: NetRecord): string {
  if (record.built !== undefined) return 'built';
  if (record.gone !== undefined) return 'gone';
  if (record.stackRef !== undefined) return 'planned';
  return 'declared';
}

/**
 * A network's spec, read.
 *
 * @param context - The session.
 * @param name - The network; the only one when absent and there is one.
 * @param verb - The verb asking, for its refusals.
 * @returns Its name, record and spec, or why not.
 */
function net_need(context: NetCommandContext, name: string | undefined, verb: string): { name: string; record: NetRecord; spec: NetSpec } | { error: string } {
  const names: string[] = context.store.names_list();
  if (name === undefined) {
    if (names.length === 1) name = names[0] as string;
    else return { error: `net ${verb}: name the network (${names.length === 0 ? 'none declared: net new <name> --cidr <range>' : names.join(', ')})` };
  }
  const record: NetRecord | null = context.store.record_read(name);
  const read = context.store.spec_read(name);
  if (record === null || read === null) return { error: `net ${verb}: ${name}: no such network${names.length > 0 ? ` (${names.join(', ')})` : ''}` };
  if ('error' in read) return { error: `net ${verb}: ${name}: spec.yaml: ${read.error}` };
  return { name, record, spec: read.spec };
}

/**
 * Paints a network's state in its status tone, in the words ARGUS reads a
 * Trusted Domain in (`@fnndsc/menu`): what stands reads RUNNING, what was torn
 * down TORN DOWN, the rest upper-cased.
 *
 * @param state - `declared`, `planned`, `built` or `gone`.
 * @returns The painted word.
 */
function netState_paint(state: string): string {
  if (state === 'built') return chalk.cyan(RUNNING_WORD);
  if (state === 'gone') return chalk.gray(TORN_DOWN_WORD);
  return chalk.yellow(state.toUpperCase());
}

/**
 * One network's lines.
 *
 * @param record - Its state.
 * @param spec - Its spec, or null when it does not read.
 * @param stands - What stands in the tenancy, or null.
 * @returns The lines.
 */
function netStatus_lines(record: NetRecord, spec: NetSpec | null, stands: NetStands | null): string[] {
  const state: string = netState_word(record);
  const specWords: string = spec === null ? chalk.red('spec.yaml cannot be read') : `${spec.cidr} (subnet ${subnet_derive(spec.cidr)})`;
  const lines: string[] = [`${chalk.bold(record.name)}  ${netState_paint(state)}  ${specWords}  ${record.region}`];
  if (record.placeId !== undefined) lines.push(`  place    ${record.placeId}${record.placeMade === false ? chalk.gray(' (adopted)') : ''}`);
  if (record.stackRef !== undefined) lines.push(`  stack    ${record.stackRef}`);
  if (stands !== null) lines.push(`  vcn      ${stands.cidr ?? chalk.yellow('the tenancy has no VCN for it')}${chalk.gray(`  (read from the tenancy ${stands.at.slice(11, 16)} UTC)`)}`);
  if (record.clientCidr !== undefined) lines.push(`  bastion  ${record.outputs?.['bastion_id'] ?? chalk.gray('not built')}, admitting ${record.clientCidr.split(',').join(', ')}`);
  if (record.outputs?.['subnet_id'] !== undefined) lines.push(`  subnet   ${record.outputs['subnet_id']}`);
  if (record.built !== undefined) lines.push(chalk.gray(`  built ${record.built}`));
  if (record.gone !== undefined) lines.push(chalk.gray(`  torn down ${record.gone}: net build ${record.name} builds it again`));
  return lines;
}

/** A network's VCN as the tenancy answers it: the range it holds, null when it holds none, and when it was read. */
interface NetStands {
  readonly cidr: string | null;
  readonly at: string;
}

/**
 * A kept network's VCN, read from the tenancy (a-change-is-a-loop, clause 1):
 * the range it was built with is the VCN's, not this host's record of it.
 *
 * @param context - The session.
 * @param record - Its state.
 * @returns What stands, or null when nothing of it is built or the cloud did not answer.
 */
async function netStands_read(context: NetCommandContext, record: NetRecord): Promise<NetStands | null> {
  const vcn: string | undefined = record.outputs?.['vcn_id'];
  if (record.placeId === undefined || vcn === undefined || record.gone !== undefined) return null;
  try {
    const networks = await context.driver.networks_list(record.placeId, record.region);
    const found = networks.find((network): boolean => network.id === vcn);
    return { cidr: found === undefined ? null : (found.cidrs ?? []).join(',') || null, at: new Date().toISOString() };
  } catch {
    return null;
  }
}

/**
 * Searches the tenancy for networks carrying stratus's tag.
 *
 * @param context - The session.
 * @param kept - The network names kept in this session.
 * @returns The tenancy's networks, those not kept here, when it was read, and why not when unsearched.
 */
async function netTenancy_search(
  context: NetCommandContext,
  kept: ReadonlyArray<string>,
): Promise<{ /** Networks not kept here. */ found: FoundNet[]; /** All networks found. */ tenancy: FoundNet[]; /** Read timestamp. */ read: string | null; /** Why not searched. */ unsearched: string | null }> {
  const region: string | null = context.region();
  if (region === null) return { found: [], tenancy: [], read: null, unsearched: 'not connected' };
  try {
    const tenancy: FoundNet[] = await netsFound_read(context.driver, region);
    const read: string = new Date().toISOString();
    const found: FoundNet[] = tenancy.filter((net: FoundNet): boolean => !kept.includes(net.name));
    return { found, tenancy, read, unsearched: null };
  } catch (error: unknown) {
    return { found: [], tenancy: [], read: null, unsearched: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * One network's status block in `net status`: found in the tenancy or kept here.
 *
 * @param context - The session.
 * @param name - The network.
 * @param foundBy - Found networks by name.
 * @param standing - What stands in the tenancy by name.
 * @returns The formatted block.
 */
function netStatus_block(
  context: NetCommandContext,
  name: string,
  foundBy: ReadonlyMap<string, FoundNet>,
  standing: ReadonlyMap<string, NetStands | null>,
): string {
  const seen: FoundNet | undefined = foundBy.get(name);
  if (seen !== undefined) {
    return [
      `${chalk.bold(name)}  ${chalk.magenta('found')}  ${chalk.gray('built by stratus, no record in this session')}`,
      `  ${seen.stack !== null ? `stack ${seen.stack.id} (${seen.stack.state})` : 'no stack'}${seen.compartmentId !== null ? `, compartment ${seen.compartmentId}` : ''}`,
    ].join('\n');
  }
  const read = context.store.spec_read(name);
  return netStatus_lines(context.store.record_read(name) as NetRecord, read !== null && 'spec' in read ? read.spec : null, standing.get(name) ?? null).join('\n');
}

/**
 * A network record's status state for the model row.
 *
 * @param record - The network's record, or null when found in the tenancy only.
 * @returns Its state label.
 */
function netRecordState_read(record: NetRecord | null): NetStatusRow['state'] {
  if (record === null) return 'found';
  if (record.gone !== undefined) return 'gone';
  return record.built !== undefined ? 'built' : 'declared';
}

/**
 * One network's status model row.
 *
 * @param context - The session.
 * @param name - The network.
 * @param stacks - The tenancy's network stacks by name.
 * @param standing - What stands in the tenancy by name.
 * @returns The model row.
 */
function netStatusRow_make(
  context: NetCommandContext,
  name: string,
  stacks: ReadonlyMap<string, FoundNet>,
  standing: ReadonlyMap<string, NetStands | null>,
): NetStatusRow {
  const record: NetRecord | null = context.store.record_read(name);
  const spec = context.store.spec_read(name);
  const stack = stacks.get(name)?.stack ?? null;
  const outputs: Readonly<Record<string, string>> = record?.outputs ?? {};
  return {
    name,
    state: netRecordState_read(record),
    cidr: spec !== null && 'spec' in spec ? spec.spec.cidr : null,
    builtCidr: record?.builtCidr ?? null,
    stands: standing.get(name) ?? null,
    stack: stack === null ? null : { id: stack.id, state: stack.state },
    bastion: outputs['bastion_id'] ?? null,
    admits: record?.clientCidr ?? null,
    subnet: outputs['subnet_id'] ?? null,
  };
}

/**
 * `net status [<name>…]`.
 *
 * @param context - The session.
 * @param names - The networks asked about; every one when none.
 * @returns The envelope.
 */
async function netStatus_run(context: NetCommandContext, names: ReadonlyArray<string>): Promise<CommandEnvelope> {
  // The tenancy is the truth about which networks stand (docs/stratus.adoc, D16): one carrying stratus's tag that
  // this session keeps no record of is listed as found, from the cloud.
  const kept: string[] = context.store.names_list();
  const { found, tenancy, read, unsearched } = await netTenancy_search(context, kept);
  const unsearchedLine: string = unsearched === null ? '' : `${chalk.yellow(`the tenancy was not searched for networks (${unsearched}): only those this session has records of are listed`)}\n`;
  const all: string[] = [...kept, ...found.map((net: FoundNet): string => net.name)];
  if (all.length === 0) return envelope_ok(`${unsearchedLine}no networks${unsearched === null ? ' here or in the tenancy' : ''}: net new <name> --cidr <range> declares one\n`, { kind: STRATUS_NET_STATUS_MODEL_KIND, data: { read, nets: [] } });
  const missing: string[] = names.filter((name: string): boolean => !all.includes(name));
  if (missing.length > 0) return envelope_error('', undefined, `net: ${missing.join(', ')}: no such network (${all.join(', ')})\n`);
  const foundBy: Map<string, FoundNet> = new Map(found.map((net: FoundNet): [string, FoundNet] => [net.name, net]));
  const standing: Map<string, NetStands | null> = new Map();
  for (const name of names.length === 0 ? kept : names.filter((one: string): boolean => kept.includes(one))) {
    standing.set(name, await netStands_read(context, context.store.record_read(name) as NetRecord));
  }
  const chosen: string[] = names.length === 0 ? all : [...names];
  const blocks: string[] = chosen.map((name: string): string => netStatus_block(context, name, foundBy, standing));
  const stacks: Map<string, FoundNet> = new Map(tenancy.map((net: FoundNet): [string, FoundNet] => [net.name, net]));
  const rows: NetStatusRow[] = chosen.map((name: string): NetStatusRow => netStatusRow_make(context, name, stacks, standing));
  return envelope_ok(`${unsearchedLine}${blocks.join('\n\n')}\n`, { kind: STRATUS_NET_STATUS_MODEL_KIND, data: { read, nets: rows } });
}

/**
 * The note appended when `net new` changes a built network's spec.
 *
 * @param name - The network.
 * @param kept - Its record.
 * @param beforeCidr - Its previous CIDR.
 * @param nextCidr - Its newly declared CIDR.
 * @param admitOnly - Whether the only change is the hosts its bastion admits.
 * @returns The note to append.
 */
function netNew_builtNote(name: string, kept: NetRecord, beforeCidr: string, nextCidr: string, admitOnly: boolean = false): string {
  if (kept.built === undefined) return '';
  if ((kept.builtCidr ?? beforeCidr) !== nextCidr) {
    return chalk.red('; a new CIDR on a built network replaces its VCN and subnet, and every machine on them: net build refuses it unless --allow-alter');
  }
  if (admitOnly) return chalk.gray(`; already built: net build ${name} plans the change; a new admit list changes only its bastion, and the apply asks for --allow-alter`);
  return chalk.gray(`; already built: net build ${name} plans the change and asks first`);
}

/**
 * Validates the network name and CIDR option for `net new`.
 *
 * @param name - The network name.
 * @param cidrText - Its range as typed, if given.
 * @param admitText - The hosts its bastion admits beside this one, as typed, if given.
 * @returns The validated spec, or the refusal envelope.
 */
function netNewSpec_read(name: string, cidrText: string | undefined, admitText: string | undefined): { /** The validated spec. */ spec: NetSpec } | { /** The refusal envelope. */ envelope: CommandEnvelope } {
  if (!NET_NAME.test(name)) return { envelope: envelope_error('', undefined, `net new: ${name}: a network's name is lower-case letters, digits and hyphens, starting with a letter\n`) };
  if (cidrText === undefined) return { envelope: envelope_error('', undefined, 'net new: --cidr <range> is needed (10.20.0.0/16)\n') };
  const cidr = cidr_read(cidrText);
  if ('error' in cidr) return { envelope: envelope_error('', undefined, `net new: --cidr ${cidr.error}\n`) };
  const admit = admit_read(admitText ?? '');
  if ('error' in admit) return { envelope: envelope_error('', undefined, `net new: ${admit.error}\n`) };
  return { spec: { cidr: cidr.cidr, ...(admit.admit.length > 0 ? { admit: admit.admit } : {}) } };
}

/**
 * `net new <name> --cidr <range> [--admit <hosts>]`: declares; on one declared, compares.
 *
 * @param context - The session.
 * @param name - The network.
 * @param cidrText - Its range as typed, if given.
 * @param admitText - The hosts its bastion admits beside this one, as typed, if given.
 * @returns The envelope.
 */
function netNew_run(context: NetCommandContext, name: string, cidrText: string | undefined, admitText: string | undefined): CommandEnvelope {
  const parsed = netNewSpec_read(name, cidrText, admitText);
  if ('envelope' in parsed) return parsed.envelope;
  const { spec } = parsed;
  const region: string | null = context.region();
  const kept: NetRecord | null = context.store.record_read(name);
  if (kept === null && region === null) return envelope_error('', undefined, 'net new: not connected: a network is built in the session\'s region\n');
  const before = context.store.spec_read(name);
  const beforeSpec: NetSpec | null = before !== null && 'spec' in before ? before.spec : null;
  const changes: string[] = beforeSpec !== null ? netSpec_diff(beforeSpec, spec) : [];
  if (kept !== null && beforeSpec !== null && changes.length === 0) return envelope_ok(`${name}: unchanged\n`);
  context.store.declare(name, spec, kept?.region ?? (region as string));
  if (kept === null) return envelope_ok(`${name}: declared, ${spec.cidr} in ${region}; net build ${name} builds it\n`);
  const admitOnly: boolean = changes.length > 0 && changes.every((change: string): boolean => change.startsWith('admit '));
  const built: string = netNew_builtNote(name, kept, beforeSpec !== null ? beforeSpec.cidr : spec.cidr, spec.cidr, admitOnly);
  return envelope_ok(`${name}: ${changes.join(', ')}${built}\n`);
}

/**
 * The plan kept, in a line, and whether an apply of it would be refused.
 *
 * @param context - The session.
 * @param name - The network.
 * @returns The plan's counts, or null when none is kept.
 */
function planKept_read(context: NetCommandContext, name: string): { plan: InfraPlan; counts: PlanCounts } | null {
  const text: string | null = context.store.file_read(name, 'plan.json');
  if (text === null) return null;
  const plan: InfraPlan = infraPlan_read(text, `${name}: plan.json`);
  return { plan, counts: plan_count(plan) };
}

/**
 * `net plan [<name>]`.
 *
 * @param context - The session.
 * @param named - The network, or none for the only one.
 * @returns The envelope.
 */
async function netPlan_run(context: NetCommandContext, named: string | undefined): Promise<CommandEnvelope> {
  const need = net_need(context, named, 'plan');
  if ('error' in need) return envelope_error('', undefined, `${need.error}\n`);
  const { name, record, spec } = need;
  const lines: string[] = [...netStatus_lines(record, spec, await netStands_read(context, record)), 'made of:', ...NET_RESOURCES.map((kind: string): string => `  ${kind}`), chalk.gray('cost  none: no part of a network is in the price list')];
  if (record.stackRef !== undefined && tasks_granted()) {
    const deps = deps_make(context);
    if ('error' in deps) return envelope_error('', undefined, `net plan: ${deps.error}\n`);
    const ran = await job_runFollowed(NET_JOBS.plan(name), `plan ${name}`, netPlanRun_make(name, deps));
    if ('error' in ran) return envelope_error('', undefined, `net plan: ${ran.error}\n`);
  }
  const kept = planKept_read(context, name);
  if (kept !== null) lines.push(`plan  ${planCounts_words(kept.counts)}${planCounts_alter(kept.counts) ? chalk.red(' · an apply would change what exists: refused unless --allow-alter') : ''}`);
  else if (record.stackRef !== undefined && !tasks_granted()) lines.push(chalk.gray(`plan  planning again: ${TIER_REFUSAL}`));
  else if (record.stackRef === undefined) lines.push(chalk.gray(`plan  not made yet: net build ${name} makes it and asks before it changes anything`));
  return envelope_ok(`${lines.join('\n')}\n`);
}

/**
 * Asks the operator to confirm a network's build plan before applying it.
 *
 * @param name - The network.
 * @param counts - The plan's counts.
 * @param made - Free resources already made to plan it.
 * @returns Null when confirmed, or the declined envelope when stopped.
 */
async function netBuild_confirm(name: string, counts: PlanCounts, made: ReadonlyArray<string>): Promise<CommandEnvelope | null> {
  const pronoun: string = made.length === 1 ? 'it' : 'them';
  const already: string = made.length === 0 ? '' : ` Already made, free, for the plan: ${made.join(', ')}; a NO leaves ${pronoun} in place, and a later build reuses ${pronoun}.`;
  const yes: boolean = await repl_confirm(`net build ${name}: ${planCounts_words(counts)}. No part of a network bills.${already} Continue? [y/N]`, { purpose: STRATUS_PROMPT_PURPOSES.netBuild, subject: { network: name } });
  if (yes) return null;
  const stopped: string = made.length === 0
    ? `stopped before the apply; nothing changed (net build ${name} plans and asks again)`
    : `stopped before the apply; nothing else was made (made, free, for the plan: ${made.join(', ')}; net build ${name} reuses ${pronoun})`;
  return envelope_ok(`${chalk.gray(stopped)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line: 'build' } });
}

/**
 * `net build <name> [--allow-alter]`: plans as a task, asks, applies.
 *
 * @param context - The session.
 * @param named - The network, or none for the only one.
 * @param allowAlter - An apply may touch what exists.
 * @returns The envelope.
 */
async function netBuild_run(context: NetCommandContext, named: string | undefined, allowAlter: boolean): Promise<CommandEnvelope> {
  const need = net_need(context, named, 'build');
  if ('error' in need) return envelope_error('', undefined, `${need.error}\n`);
  const refused: CommandEnvelope | null = tierRefusal_get('net build');
  if (refused !== null) return refused;
  const deps = deps_make(context);
  if ('error' in deps) return envelope_error('', undefined, `net build: ${deps.error}\n`);
  const name: string = need.name;
  const planned = await job_runFollowed(NET_JOBS.plan(name), `plan ${name}`, netPlanRun_make(name, deps));
  if ('error' in planned) return envelope_error('', undefined, `net build: ${planned.error}\n`);
  const kept = planKept_read(context, name);
  if (kept === null) return envelope_error('', undefined, `net build: ${name}: the plan left nothing to read\n`);
  const total: number = kept.counts.create + kept.counts.replace + kept.counts.change + kept.counts.destroy;
  if (total === 0) {
    context.store.file_remove(name, 'plan.json');
    return envelope_ok(`${name}: built; the plan has nothing to do\n`);
  }
  if (planCounts_alter(kept.counts) && !allowAlter) return envelope_error('', undefined, `net build: ${name}: the plan ${planCounts_words(kept.counts)}: it changes what exists, so it is refused unless net build ${name} --allow-alter\n`);
  const declined: CommandEnvelope | null = await netBuild_confirm(name, kept.counts, context.store.record_read(name)?.planMade ?? []);
  if (declined !== null) return declined;
  const applied = await job_runFollowed(NET_JOBS.apply(name), `apply ${name}`, netApplyRun_make(name, deps));
  if ('error' in applied) return envelope_error('', undefined, `net build: ${applied.error}\n`);
  // The receipt is what stands, read back: the VCN's range as the tenancy holds it after the apply.
  const after: NetRecord = context.store.record_read(name) as NetRecord;
  return envelope_ok(`${netStatus_lines(after, need.spec, await netStands_read(context, after)).join('\n')}\n`);
}

/**
 * `net teardown <name>`: refuses while anything stands on the network, then asks for its name.
 *
 * @param context - The session.
 * @param named - The network.
 * @returns The envelope.
 */
async function netTeardown_run(context: NetCommandContext, named: string): Promise<CommandEnvelope> {
  const need = net_need(context, named, 'teardown');
  if ('error' in need) return envelope_error('', undefined, `${need.error}\n`);
  const { name, record } = need;
  if (record.placeId === undefined && record.stackRef === undefined) return envelope_ok(`${name}: nothing of it is built\n`);
  const refused: CommandEnvelope | null = tierRefusal_get('net teardown');
  if (refused !== null) return refused;
  const deps = deps_make(context);
  if ('error' in deps) return envelope_error('', undefined, `net teardown: ${deps.error}\n`);
  if (record.placeId !== undefined) {
    const counts = await context.driver.resources_search(record.placeId, record.region);
    const standing = standing_words(Object.fromEntries(STANDING_KINDS.map((kind: string): [string, number] => [kind, (counts as Record<string, number | undefined>)[kind] ?? 0])));
    if (standing.total > 0) return envelope_error('', undefined, `net teardown: ${name}: Device or resource busy: ${standing.words} still use it; remove them first\n`);
  }
  const answer: string = (await repl_question(`Remove the network ${name}: its gateway, subnet and bastion${record.placeMade === true ? ', and its compartment' : ''}? Type the network's name to continue:`, { purpose: STRATUS_PROMPT_PURPOSES.netTeardown, subject: { network: name } })).trim();
  if (answer !== name) return envelope_ok(`${chalk.gray(`${answer === '' ? 'nothing typed' : `${answer} is not ${name}`}: nothing removed`)}\n`);
  const ran = await job_runFollowed(NET_JOBS.teardown(name), `teardown ${name}`, netTeardownRun_make(name, deps));
  if ('error' in ran) return envelope_error('', undefined, `net teardown: ${ran.error}\n`);
  return envelope_ok(`${name}: torn down; its spec stays (net build ${name} builds it again)\n`);
}

/** A network, as a line names it. */
const NETWORK_OPERAND = { name: 'name', kind: 'network', summary: 'The network' } as const;

/** What a `net` line may hold. */
const NET_GRAMMAR = {
  operands: [{ name: 'name', kind: 'network', optional: true, summary: 'A network: net <name> shows its status' }],
  bare: { summary: 'The status of every network declared here or found in the tenancy' },
  subcommands: {
    status: { summary: 'The state of each network', operands: [{ name: 'names', kind: 'network', optional: true, repeat: true, summary: 'The networks; none, every one' }] },
    new: {
      summary: 'Declare a network, or compare with its declaration; builds nothing',
      operands: [{ name: 'name', kind: 'word', summary: 'Its name: lower-case letters, digits and hyphens' }],
      options: {
        cidr: { long: 'cidr', summary: 'Its address range, /16 to /24 (10.20.0.0/16)', value: { name: 'range', kind: 'word' } },
        admit: { long: 'admit', summary: 'The public addresses its bastion admits beside the host that builds it, comma separated (134.174.21.22,73.167.233.252)', value: { name: 'hosts', kind: 'word' } },
      },
    },
    plan: { summary: 'What the network is made of; with the tasks tier, plan a built one again', operands: [{ ...NETWORK_OPERAND, optional: true, summary: 'The network; none, the only one' }] },
    build: {
      summary: 'Plan as a task, show the changes and ask, then apply',
      operands: [{ ...NETWORK_OPERAND, optional: true, summary: 'The network; none, the only one' }],
      options: { allowAlter: { long: 'allow-alter', summary: 'Let an apply change what exists' }, yes: YES_OPTION },
    },
    teardown: { summary: 'Remove a network nothing uses, after you type its name', operands: [NETWORK_OPERAND] },
  },
} as const satisfies CommandGrammar;

/**
 * Runs one `net` line.
 *
 * @param context - The session.
 * @param args - The line, parsed.
 * @returns The envelope.
 */
async function netLine_run(context: NetCommandContext, args: CommandArguments<typeof NET_GRAMMAR>): Promise<CommandEnvelope> {
  switch (args.subcommand) {
    case null: {
      const named: string | undefined = args.operands.name;
      if (named === undefined) return netStatus_run(context, []);
      if (context.store.names_list().includes(named)) return netStatus_run(context, [named]);
      return envelope_error('', undefined, `net: ${named}: not a net verb (net status, new, plan, build, teardown)\n`);
    }
    case 'status': return netStatus_run(context, args.operands.names);
    case 'new': return netNew_run(context, args.operands.name, args.options.cidr, args.options.admit);
    case 'plan': return await netPlan_run(context, args.operands.name);
    case 'build': return await netBuild_run(context, args.operands.name, args.options.allowAlter);
    case 'teardown': return await netTeardown_run(context, args.operands.name);
  }
}

/**
 * `net`: the declaration, over the session's networks.
 *
 * @param context - The session.
 * @returns The declaration.
 *
 * @example
 * ```ts
 * commands_register({ declarations: [netCommand_make(context)] }, 'backend');
 * ```
 */
export function netCommand_make(context: NetCommandContext): CommandDeclaration<typeof NET_GRAMMAR> {
  return command_declare({
    name: 'net',
    grammar: NET_GRAMMAR,
    help: {
      summary: 'Declare, build and tear down the networks VMs run on',
      category: 'Resources',
      description: 'net new declares a network and builds nothing; on a network already declared it compares, printing unchanged or the change (the one place where a replayed line wins over a refusal: the script is the source of truth). A network is defined by its address range (--cidr, /16 to /24); its subnet is the range\'s first /24. On OCI it is a compartment with its name under the tenancy\'s root, holding a VCN, an internet gateway, the default route and security list (SSH only from inside the network), one public subnet and an OCI Bastion admitting only this host\'s public address, read when it is built. A compartment of that name that holds nothing is adopted; one that holds anything is refused. net plan says what the network is made of and, with the tasks tier, plans a built one again. net build plans as a task (/proc/steps/net-<name>-plan), shows the changes and asks, then applies; a plan that changes what exists is refused unless --allow-alter. net teardown is refused while instances, volumes, load balancers or buckets remain in its compartment; it asks you to type the name, then destroys the stack and removes the compartment it made (an adopted compartment stays and loses its tag). No part of a network bills. net <name> is that network\'s status.',
      examples: ['net new chrisproject-services --cidr 10.20.0.0/16', 'net plan chrisproject-services', 'net build chrisproject-services', 'net', 'net teardown scratch'],
    },
    handler: (args): Promise<CommandEnvelope> => netLine_run(context, args),
  });
}
