/**
 * @file Which ChRIS an account's line acts on, and how CUBE's container is
 * reached there: `chris user add`, `mod` and `rm`, `chris passwd` and `chris plugin sync` pick it
 * the same way. `--on` names a VM, a ChRIS on a cluster or the cluster it
 * stands on; without it, the only ChRIS this stratus deployed.
 *
 * Key components:
 * - `userTarget_resolve`: the ChRIS, checked and ready to be reached.
 * - `UserTarget`: what a line needs of it.
 *
 * Typical usage:
 * ```ts
 * const target = userTarget_resolve(context, 'chris user add', options.get('--on'));
 * if ('envelope' in target) return target.envelope;
 * ```
 *
 * Dependencies: the VMs' and the ChRIS's stores, and the runners in `chris/userRm.ts`.
 *
 * @module
 */

import { envelope_error, type CommandEnvelope } from '@fnndsc/menu';

import { deployDeps_make, type ChrisCommandContext } from './chris.js';
import type { ClusterChrisContext } from './chrisCluster.js';
import type { DeployDeps } from '../chris/deploy.js';
import { pluginRunnerCluster_make, pluginRunnerVm_make, type PluginRunnerMaker } from '../chris/plugins.js';
import type { ChrisRecord } from '../chris/store.js';
import { cubeRunnerCluster_make, cubeRunnerVm_make, type CubeRunnerMaker } from '../chris/userRm.js';
import { VM_KEYLESS, vmKeyless_is } from '../vm/keep.js';
import type { VmRecord } from '../vm/state.js';

/** What an account's line reads of `chris`'s context: the VMs and how one is reached, and the clusters. */
export type UserTargetContext = Pick<ChrisCommandContext, 'vms' | 'nets' | 'builder' | 'resolve' | 'status_get' | 'remote_open' | 'tickMs' | 'clusters'>;

/**
 * The ChRIS a line acts on: its name, where it stands, its address, and how its container is reached.
 *
 * @example
 * const target: UserTarget = { kind: 'cluster', name: 'blt', where: 'blt on the cluster harbor', url, runner };
 */
export interface UserTarget {
  /** What it stands on. */
  readonly kind: 'vm' | 'cluster';
  /** The ChRIS's name: the VM's, or the ChRIS's own on a cluster. */
  readonly name: string;
  /** Where it stands, in words. */
  readonly where: string;
  /** CUBE's API. */
  readonly url: string;
  /** How its container is reached. */
  readonly runner: CubeRunnerMaker;
  /** How the chell porter runs beside it is reached, or null when no porter runs there. */
  readonly chell: PluginRunnerMaker | null;
  /** The line that puts it up again, for a refusal to name. */
  readonly deploy: string;
}

/**
 * A refusal, as the checks hand it back.
 *
 * @example
 * const refused: Refused = { envelope: envelope_error('', undefined, 'chris user add: …') };
 */
export interface Refused {
  /** The refusal's envelope. */
  readonly envelope: CommandEnvelope;
}

/**
 * A refusal in a line's words.
 *
 * @param verb - The line's verb, `chris user rm`.
 * @param why - Why.
 * @returns The refusal.
 *
 * @example
 * refusal_make('chris user rm', 'no ChRIS deployed').envelope.renderedErr; // 'chris user rm: no ChRIS deployed\n'
 */
export function refusal_make(verb: string, why: string): Refused {
  return { envelope: envelope_error('', undefined, `${verb}: ${why}\n`) };
}

/** A VM's ChRIS that may be the line's. */
interface VmCandidate {
  /** On a VM. */
  readonly kind: 'vm';
  /** The VM's record. */
  readonly record: VmRecord;
}

/** A ChRIS on a cluster that may be the line's. */
interface ClusterCandidate {
  /** On a cluster. */
  readonly kind: 'cluster';
  /** The ChRIS's record. */
  readonly record: ChrisRecord;
}

/** A ChRIS that may be the line's: on a VM, or on a cluster. */
type Candidate = VmCandidate | ClusterCandidate;

/**
 * Every ChRIS this stratus deployed: each VM's, and each one kept on a cluster.
 *
 * @param context - The session.
 * @returns The candidates.
 */
function candidates_list(context: UserTargetContext): Candidate[] {
  const vms: Candidate[] = context.vms.names_list().map((name: string): VmRecord | null => context.vms.record_read(name))
    .filter((record): record is VmRecord => record?.chris !== undefined).map((record: VmRecord): Candidate => ({ kind: 'vm', record }));
  const store = context.clusters?.chris;
  const kept: Candidate[] = store === undefined ? [] : store.names_list().map((name: string): ChrisRecord | null => store.record_read(name))
    .filter((record): record is ChrisRecord => record?.target.kind === 'cluster').map((record: ChrisRecord): Candidate => ({ kind: 'cluster', record }));
  return [...vms, ...kept];
}

/**
 * The ChRIS `--on` names: a VM's, a ChRIS's on a cluster by its name, or the
 * one a cluster of that name carries; or the only one deployed.
 *
 * @param context - The session.
 * @param verb - The line's verb, for a refusal.
 * @param on - `--on`, when given.
 * @returns The ChRIS, or the refusal.
 */
function candidate_pick(context: UserTargetContext, verb: string, on: string | undefined): Candidate | Refused {
  const all: Candidate[] = candidates_list(context);
  if (on === undefined) {
    const only: Candidate | undefined = all.at(0);
    if (only === undefined) return refusal_make(verb, 'no ChRIS deployed (chris deploy <vm> --profile minimal)');
    if (all.length > 1) return refusal_make(verb, `stratus runs ${String(all.length)} ChRIS (${all.map((one: Candidate): string => one.record.name).join(', ')}); say which with --on`);
    return only;
  }
  const named: Candidate | undefined = all.find((one: Candidate): boolean => one.record.name === on)
    ?? all.find((one: Candidate): boolean => one.kind === 'cluster' && one.record.target.name === on);
  if (named !== undefined) return named;
  if (context.vms.record_read(on) !== null) return refusal_make(verb, `--on ${on}: no ChRIS deployed there (chris deploy ${on} --profile minimal)`);
  return refusal_make(verb, `--on ${on}: no VM, cluster or ChRIS by that name has a ChRIS this stratus deployed`);
}

/**
 * The line's ChRIS, and how its container is reached, checked: a VM's key
 * held and the cloud building; a cluster reached by this session.
 *
 * @param context - The session.
 * @param verb - The line's verb, for a refusal.
 * @param on - `--on`, when given.
 * @returns The target, or the refusal.
 *
 * @example
 * const target = userTarget_resolve(context, 'chris user add', 'harbor');
 */
export function userTarget_resolve(context: UserTargetContext, verb: string, on: string | undefined): UserTarget | Refused {
  const picked = candidate_pick(context, verb, on);
  if ('envelope' in picked) return picked;
  return picked.kind === 'vm' ? vmTarget_resolve(context, verb, picked.record) : clusterTarget_resolve(context, verb, picked.record);
}

/**
 * A VM's ChRIS as the line's target: its key held, the cloud building.
 *
 * @param context - The session.
 * @param verb - The line's verb, for a refusal.
 * @param record - The VM.
 * @returns The target, or the refusal.
 */
function vmTarget_resolve(context: UserTargetContext, verb: string, record: VmRecord): UserTarget | Refused {
  if (vmKeyless_is(context.vms, record)) return refusal_make(verb, `${record.name}: ${VM_KEYLESS}`);
  if (context.builder === null) return refusal_make(verb, 'this cloud builds nothing yet');
  const deps: DeployDeps = deployDeps_make(context, context.builder);
  const url: string = record.chris?.url ?? '?';
  return {
    kind: 'vm', name: record.name, where: record.name, url, runner: cubeRunnerVm_make(record.name, deps),
    chell: record.chris?.porter === undefined ? null : pluginRunnerVm_make(record.name, url, deps),
    deploy: `chris deploy ${record.name}`,
  };
}

/**
 * A ChRIS on a cluster as the line's target: the cluster reached by this session.
 *
 * @param context - The session.
 * @param verb - The line's verb, for a refusal.
 * @param record - The ChRIS.
 * @returns The target, or the refusal.
 */
function clusterTarget_resolve(context: UserTargetContext, verb: string, record: ChrisRecord): UserTarget | Refused {
  const cluster: string = record.target.name;
  const held: ClusterChrisContext | undefined = context.clusters;
  const reach = held?.deps?.reach;
  if (held === undefined || held.deps === null || reach === undefined) return refusal_make(verb, `${record.name}: on the cluster ${cluster}, which this session does not reach`);
  const deps = {
    clusters: held.clusters, chris: held.chris, builder: context.builder, reach,
    ...(held.deps.chris !== undefined ? { work: held.deps.chris } : {}),
    ...(held.deps.host !== undefined ? { host: held.deps.host } : {}),
  };
  return {
    kind: 'cluster', name: record.name, where: `${record.name} on the cluster ${cluster}`, url: record.url ?? '(no address yet)', runner: cubeRunnerCluster_make(deps, record.name, cluster),
    chell: record.porter === undefined ? null : pluginRunnerCluster_make(deps, record.name, cluster),
    deploy: `chris deploy ${record.name} --on ${cluster} --profile ${record.profile}`,
  };
}
