/**
 * @file `df`: how full the disks of a VM or a cluster are, as the Linux
 * command says it of a machine. Each place is read where it stands: a VM over
 * its network's bastion, a cluster over its API. Nothing is changed or
 * started.
 *
 * A place that does not answer says why, and the others are still said; the
 * line then ends in an error, as the Linux command's does.
 *
 * Key components:
 * - dfCommand_make: the declaration.
 * - DfCommandContext: what it reads of the session.
 *
 * Typical usage:
 * ```ts
 * commands_register({ declarations: [dfCommand_make(context)] }, 'backend');
 * ```
 *
 * Dependencies: the disks' readers (`disks/`), the VMs', clusters' and ChRIS's stores.
 */
import { commandCancellation_enable, commandCancellation_signalGet, command_declare, type CommandArguments, type CommandDeclaration, type CommandGrammar } from '@fnndsc/brasa/core';
import { bytes_format, envelope_error, envelope_ok, STRATUS_DISKS_MODEL_KIND, type CommandEnvelope, type DiskPart, type DiskPlace, type DiskRow } from '@fnndsc/menu';
import chalk from 'chalk';

import type { VerifyReach } from './verify.js';
import type { ChrisStore } from '../chris/store.js';
import type { BuildCall, CloudBuilder } from '../cloud/builder.js';
import type { CloudDriver } from '../cloud/driver.js';
import type { ClusterRecord, ClusterStore } from '../cluster/state.js';
import { clusterDisks_read, type ClusterDisks } from '../disks/clusterDisks.js';
import { VM_DISKS_LINE, vmDisks_parse } from '../disks/vmDisks.js';
import type { NetStore } from '../net/state.js';
import { VM_KEYLESS, vmKeyless_is } from '../vm/keep.js';
import { vmRemote_open, type RemoteAnswer, type VmRemote } from '../vm/remote.js';
import type { VmRecord, VmStore } from '../vm/state.js';

/**
 * What `df` reads from the session.
 *
 * @example
 * ```ts
 * const context: DfCommandContext = { vms, nets, builder, driver, clusters, chris, reach };
 * ```
 */
export interface DfCommandContext {
  /** The VMs declared here. */
  readonly vms: VmStore;
  /** Their networks, whose bastions reach them. */
  readonly nets: NetStore;
  /** The cloud's build half, which opens the bastion's sessions; null when this cloud has none. */
  readonly builder: CloudBuilder | null;
  /** The clusters kept here. */
  readonly clusters: ClusterStore;
  /** The ChRIS on clusters, whose names stand for the cluster each is on. */
  readonly chris: ChrisStore;
  /** The cloud, which counts what file storage holds. */
  readonly driver: Pick<CloudDriver, 'fileSystemBytes_read'>;
  /** How a cluster's API is reached, or null when this session reaches none. */
  readonly reach: Pick<VerifyReach, 'kube_make'> | null;
  /** Reaches a VM; over its network's bastion when absent. */
  readonly remote_open?: (name: string, call: BuildCall) => Promise<VmRemote>;
  /** How long one place has to answer; two minutes when absent. */
  readonly waitMs?: number;
}

/** How long one place has to answer: a bastion session takes up to a minute to admit its first line. */
const PLACE_WAIT_MS: number = 120_000;

/** From how full a disk is said in yellow, and from how full in red, in percent. */
const FULL_WARN: number = 85;
const FULL_BAD: number = 95;

/** What `df` takes. */
const DF_GRAMMAR = {
  operands: [{ name: 'places', kind: 'diskPlace', optional: true, repeat: true, summary: 'VMs, clusters, or a ChRIS on a cluster; with none, every VM and cluster built' }],
  options: { humanReadable: { short: 'h', long: 'human-readable', summary: 'Sizes in units a person reads (212.0 GB); without it, 1K blocks' } },
} as const satisfies CommandGrammar;

/** A place asked about. */
interface PlaceAsked {
  /** Its name. */
  readonly name: string;
  /** What it is. */
  readonly kind: DiskPlace['kind'];
}

/**
 * Every VM and cluster that stands: built and not torn down.
 *
 * @param context - The session.
 * @returns The places.
 */
function places_list(context: DfCommandContext): PlaceAsked[] {
  const vms: PlaceAsked[] = context.vms.names_list().filter((name: string): boolean => {
    const record: VmRecord | null = context.vms.record_read(name);
    return record?.built !== undefined && record.machineGone === undefined && record.gone === undefined;
  }).map((name: string): PlaceAsked => ({ name, kind: 'vm' }));
  const clusters: PlaceAsked[] = context.clusters.names_list()
    .filter((name: string): boolean => context.clusters.record_read(name)?.gone === undefined && context.clusters.secret_read(name, 'kubeconfig') !== null)
    .map((name: string): PlaceAsked => ({ name, kind: 'cluster' }));
  return [...vms, ...clusters];
}

/**
 * The place a word names: a VM, a cluster, or the cluster a ChRIS is on.
 *
 * @param context - The session.
 * @param name - The word.
 * @returns The place, or null when nothing kept here has that name.
 */
function place_find(context: DfCommandContext, name: string): PlaceAsked | null {
  if (context.vms.record_read(name) !== null) return { name, kind: 'vm' };
  if (context.clusters.record_read(name) !== null) return { name, kind: 'cluster' };
  const target = context.chris.record_read(name)?.target;
  return target?.kind === 'cluster' ? { name: target.name, kind: 'cluster' } : null;
}

/** Takes a line said on the way to a VM, and says it nowhere: `df` answers with disks alone. */
function line_drop(): void { /* Said nowhere. */ }

/**
 * A VM's disks, over its bastion.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param signal - Aborted when the line is stopped or its time is up.
 * @returns Its disks.
 * @throws {Error} When the VM is not built, cannot be reached or does not answer.
 */
async function vmPlace_read(context: DfCommandContext, name: string, signal: AbortSignal): Promise<DiskPlace> {
  const record: VmRecord | null = context.vms.record_read(name);
  const { builder } = context;
  if (record?.built === undefined) throw new Error(`not built (vm build ${name})`);
  if (record.machineGone !== undefined || record.gone !== undefined) throw new Error('its machine was torn down');
  if (vmKeyless_is(context.vms, record)) throw new Error(VM_KEYLESS);
  if (builder === null) throw new Error('this session cannot reach VMs');
  const call: BuildCall = { log: line_drop, signal };
  const remote: VmRemote = await (context.remote_open?.(name, call) ?? vmRemote_open(name, { store: context.vms, nets: context.nets, builder }, call));
  const answer: RemoteAnswer = await remote.run(VM_DISKS_LINE);
  const rows: DiskRow[] = vmDisks_parse(answer.stdout);
  if (rows.length === 0) throw new Error(`it did not say how full its disks are: ${answer.stderr.trim().split('\n').at(-1) || `exit ${String(answer.code)}`}`);
  return { name, kind: 'vm', rows };
}

/**
 * A cluster's disks, over its API.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @returns Its disks, naming the nodes that did not answer.
 * @throws {Error} When the cluster is not installed, or its API does not answer.
 */
async function clusterPlace_read(context: DfCommandContext, name: string): Promise<DiskPlace> {
  const record: ClusterRecord | null = context.clusters.record_read(name);
  if (record?.gone !== undefined) throw new Error('it was torn down');
  const kubeconfig: string | null = context.clusters.secret_read(name, 'kubeconfig');
  if (record === null || kubeconfig === null) throw new Error(`not installed, or its kubeconfig is not kept here (cluster build ${name})`);
  if (context.reach === null) throw new Error('this session cannot reach clusters');
  const found: ClusterDisks = await clusterDisks_read(
    context.reach.kube_make(kubeconfig),
    (fileSystemId: string): Promise<number> => context.driver.fileSystemBytes_read(fileSystemId, record.region),
  );
  return { name, kind: 'cluster', rows: found.rows, ...(found.silent.length > 0 ? { why: `no answer from ${found.silent.join(', ')}` } : {}) };
}

/**
 * One place's disks, or why they are not known. Never rejects.
 *
 * @param context - The session.
 * @param place - The place.
 * @param stop - Aborted when the line is stopped.
 * @returns Its disks; none, and why, when it did not answer.
 */
async function place_read(context: DfCommandContext, place: PlaceAsked, stop: AbortSignal | undefined): Promise<DiskPlace> {
  const waitMs: number = context.waitMs ?? PLACE_WAIT_MS;
  const late: AbortSignal = AbortSignal.timeout(waitMs);
  const signal: AbortSignal = stop === undefined ? late : AbortSignal.any([stop, late]);
  const ended: Promise<never> = new Promise((_resolve, reject): void => {
    signal.addEventListener('abort', (): void => { reject(new Error(late.aborted ? `no answer in ${String(Math.round(waitMs / 1000))} seconds` : 'stopped')); }, { once: true });
  });
  try {
    return await Promise.race([place.kind === 'vm' ? vmPlace_read(context, place.name, signal) : clusterPlace_read(context, place.name), ended]);
  } catch (error: unknown) {
    const said: string = error instanceof Error ? error.message : String(error);
    return { ...place, rows: [], why: said.startsWith(`${place.name}: `) ? said.slice(place.name.length + 2) : said };
  }
}

/**
 * How full a disk is, as `df` counts it: of what an ordinary process may use, rounded up.
 *
 * @param row - The disk.
 * @returns The percentage, or null when it is not known.
 *
 * @example
 * ```ts
 * diskFull_derive({ where: '/', size: 100, used: 30, free: 60, grows: false, parts: [] }); // 34
 * ```
 */
export function diskFull_derive(row: DiskRow): number | null {
  if (row.used === null || row.free === null || row.used + row.free === 0) return null;
  return Math.ceil((row.used * 100) / (row.used + row.free));
}

/**
 * How full a disk is, in its color.
 *
 * @param row - The disk.
 * @returns The word.
 */
function full_word(row: DiskRow): string {
  if (row.grows) return 'grows';
  const full: number | null = diskFull_derive(row);
  if (full === null) return '-';
  const word: string = `${String(full)}%`;
  if (full >= FULL_BAD) return chalk.red(word);
  return full >= FULL_WARN ? chalk.yellow(word) : word;
}

/**
 * The lines of the places read, in columns.
 *
 * @param places - The places.
 * @param human - Whether sizes are in units a person reads.
 * @returns The lines, the heading first; none when no disk was read.
 */
function disks_lines(places: ReadonlyArray<DiskPlace>, human: boolean): string[] {
  const size_word = (bytes: number | null): string => {
    if (bytes === null) return '-';
    return human ? bytes_format(bytes) : String(Math.ceil(bytes / 1024));
  };
  const all: Array<[DiskPlace, DiskRow]> = places.flatMap((place: DiskPlace): Array<[DiskPlace, DiskRow]> => place.rows.map((row: DiskRow): [DiskPlace, DiskRow] => [place, row]));
  if (all.length === 0) return [];
  const nameWidth: number = Math.max('Name'.length, ...all.map(([place]): number => place.name.length));
  const whereWidth: number = Math.max('Where'.length, ...all.map(([, row]): number => row.where.length), ...all.flatMap(([, row]): number[] => row.parts.map((part: DiskPart): number => part.name.length + 2)));
  const line_make = (name: string, where: string, sizes: readonly [string, string, string], last: string): string =>
    `${name.padEnd(nameWidth)}  ${where.padEnd(whereWidth)}  ${sizes.map((size: string): string => size.padStart(12)).join('')}  ${last}`.trimEnd();
  return [
    line_make('Name', 'Where', [human ? 'Size' : '1K-blocks', 'Used', 'Free'], 'Use%'),
    ...all.flatMap(([place, row]): string[] => [
      line_make(place.name, row.where, [size_word(row.size), size_word(row.used), size_word(row.free)], row.why === undefined ? full_word(row) : chalk.gray(row.why)),
      ...row.parts.map((part: DiskPart): string => chalk.gray(line_make('', `  ${part.name}`, ['', size_word(part.used), ''], ''))),
    ]),
  ];
}

/**
 * Answers `df`.
 *
 * @param context - The session.
 * @param names - The places named, or none for every one.
 * @param human - Whether sizes are in units a person reads.
 * @returns The envelope, with the `stratus.disks` model.
 */
async function df_answer(context: DfCommandContext, names: ReadonlyArray<string>, human: boolean): Promise<CommandEnvelope> {
  const found: Array<PlaceAsked | null> = names.map((name: string): PlaceAsked | null => place_find(context, name));
  const unknown: string[] = names.filter((_name: string, index: number): boolean => found[index] === null);
  if (unknown.length > 0) return envelope_error('', undefined, unknown.map((name: string): string => `df: ${name}: no VM, cluster or ChRIS by that name here\n`).join(''));
  // Two names may stand for one place: a cluster, and the ChRIS on it.
  const named: PlaceAsked[] = [...new Map(found.filter((place): place is PlaceAsked => place !== null).map((place: PlaceAsked): [string, PlaceAsked] => [`${place.kind} ${place.name}`, place])).values()];
  const asked: PlaceAsked[] = names.length > 0 ? named : places_list(context);
  if (asked.length === 0) return envelope_ok('no VM or cluster is built here\n', { kind: STRATUS_DISKS_MODEL_KIND, data: { places: [] } });
  commandCancellation_enable();
  const stop: AbortSignal | undefined = commandCancellation_signalGet();
  const places: DiskPlace[] = await Promise.all(asked.map((place: PlaceAsked): Promise<DiskPlace> => place_read(context, place, stop)));
  const model = { kind: STRATUS_DISKS_MODEL_KIND, data: { places } };
  const text: string = disks_lines(places, human).map((line: string): string => `${line}\n`).join('');
  const failed: string = places.filter((place: DiskPlace): boolean => place.why !== undefined).map((place: DiskPlace): string => `df: ${place.name}: ${place.why ?? ''}\n`).join('');
  if (failed === '') return envelope_ok(text, model);
  return { ...envelope_error(text, undefined, failed), model };
}

/**
 * `df [-h] [<place>…]`: the declaration. It reads and changes nothing of the
 * session, so it holds nothing and runs beside any line.
 *
 * @param context - The session.
 * @returns The declaration.
 *
 * @example
 * ```ts
 * commands_register({ declarations: [dfCommand_make(context)] }, 'backend');
 * ```
 */
export function dfCommand_make(context: DfCommandContext): CommandDeclaration<typeof DF_GRAMMAR> {
  const line_answer = (args: CommandArguments<typeof DF_GRAMMAR>): Promise<CommandEnvelope> => df_answer(context, args.operands.places, args.options.humanReadable);
  return command_declare({
    name: 'df',
    grammar: DF_GRAMMAR,
    help: {
      summary: 'How full the disks of a VM or a cluster are',
      category: 'Resources',
      description: 'For each VM or cluster named (or, with none, every one built), how big each disk is, how much is used and how much is free. A VM says its system disk and its data disk, with what Docker keeps there: images, ChRIS\'s files, the database. A cluster says each volume claim and each node\'s own disk; a claim on file storage says `grows`, having no size to fill, and what it holds as the cloud last counted it, up to an hour or so ago. It changes nothing and starts nothing. In a session on a ChRIS, du says how much a folder holds.',
      examples: ['df -h', 'df -h store'],
    },
    holds: [],
    handler: line_answer,
  });
}
