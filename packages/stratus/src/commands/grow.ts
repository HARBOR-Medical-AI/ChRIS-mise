/**
 * @file `cluster grow <name> --workers <count>[x<vCPU>/<GiB>]`: day-2 workers
 * added to an installed cluster (docs/stratus.adoc, "Workers after the install").
 *
 * Growing is the build's own `workers` step run again, not a second
 * mechanism: the verb raises the spec's worker count, asks with the cost of
 * the workers it adds, marks `workers` and `verify` not done, and follows the
 * cluster's build task through them. Workers are only added: a count below
 * the spec's is refused, and so is a size other than the workers the cluster
 * has. It needs MANAGE (the tasks tier), as every verb that bills does.
 *
 * Key components:
 * - clusterGrow_run: the verb.
 * - growWorkers_read, growAsk_check: the workers a line asks, and why a grow is refused.
 *
 * Typical usage:
 * ```ts
 * const envelope: CommandEnvelope = await clusterGrow_run(context, 'solo', '2');
 * ```
 *
 * Dependencies: the build verbs (`build.ts`) and the build's steps (`cluster/steps.ts`).
 *
 * @module
 */
import { runner_get, type JobRunner } from '@fnndsc/brasa/core';
import { envelope_error, envelope_ok, LINE_DECLINED_MODEL_KIND, type CommandEnvelope } from '@fnndsc/menu';
import chalk from 'chalk';

import { buildPass_follow, builtCluster_need, workersBill_confirm, type BuildCommandContext, type VerbRefusal } from './build.js';
import { poolArg_parse, spec_copy, specPlane_check, type ClusterSpec, type NodePool } from '../cluster/spec.js';
import type { ClusterRecord, StepRecord } from '../cluster/state.js';
import { stepNext_find, stepRecord_read, WORKERS_STEP, type BuildDeps } from '../cluster/steps.js';
import { workersInstalled_read } from '../cluster/workers.js';
import { tierRefusal_get } from '../tier.js';

/** A grow asked: the cluster, its spec now and the spec it grows to. */
interface GrowAsk {
  /** The cluster. */
  readonly name: string;
  /** Its state. */
  readonly record: ClusterRecord;
  /** Its spec now. */
  readonly spec: ClusterSpec;
  /** The spec it grows to. */
  readonly grown: ClusterSpec;
  /** What the build's steps run over. */
  readonly deps: BuildDeps;
  /** The session's tasks. */
  readonly runner: JobRunner;
}

/** A line answered before anything runs. */
interface GrowAnswer {
  /** The answer. */
  readonly envelope: CommandEnvelope;
}

/**
 * The workers a `--workers` value asks: a count alone keeps the workers'
 * size; `<count>x<vCPU>/<GiB>` names it.
 *
 * @param value - The value.
 * @param workers - The spec's workers now.
 * @returns The workers asked, or why the value does not read.
 *
 * @example
 * ```ts
 * growWorkers_read('5', spec.workers); // { ...spec.workers, count: 5 }
 * ```
 */
export function growWorkers_read(value: string, workers: NodePool): NodePool | VerbRefusal {
  if (/^\d+$/.test(value.trim())) return { ...workers, count: Number(value) };
  const pool = poolArg_parse(value);
  if (pool === null) return { error: `--workers takes <count> or <count>x<vCPU>/<GiB>, as 3 or 3x4/40, not '${value}'` };
  return { ...workers, ...pool };
}

/**
 * Why a grow is refused, before anything is asked: the workers asked fewer
 * than the spec's, the same, or of another size than those the cluster has.
 *
 * @param name - The cluster.
 * @param spec - Its spec now.
 * @param asked - The workers asked.
 * @returns The refusal, or null.
 *
 * @example
 * ```ts
 * growAsk_check('solo', spec, { ...spec.workers, count: 2 }); // 'solo has 3 workers; 2 is fewer: …'
 * ```
 */
export function growAsk_check(name: string, spec: ClusterSpec, asked: NodePool): string | null {
  const have: NodePool = spec.workers;
  if (asked.count < have.count) return `${name} has ${String(have.count)} workers; ${String(asked.count)} is fewer: workers are only added, never removed here`;
  if (asked.count === have.count) return `${name} has ${String(have.count)} workers already: nothing to add`;
  if (have.count > 0 && (asked.vcpu !== have.vcpu || asked.ramGib !== have.ramGib)) {
    return `${name}'s workers are ${String(have.vcpu)} vCPU ${String(have.ramGib)} GiB: workers are one size (--workers ${String(asked.count)} adds them at it)`;
  }
  const plane: string | null = specPlane_check({ ...spec, workers: asked });
  return plane === null ? null : `${name}: ${plane}`;
}

/**
 * A refusal of `cluster grow`, as its envelope.
 *
 * @param why - Why.
 * @returns The answer.
 */
function growRefusal_make(why: string): GrowAnswer {
  return { envelope: envelope_error('', undefined, `cluster grow: ${why}\n`) };
}

/**
 * The grow a line asks, or the envelope that refuses it.
 *
 * @param context - The session.
 * @param named - The cluster.
 * @param value - `--workers`' value.
 * @returns The grow, or the refusal.
 */
function growAsk_read(context: BuildCommandContext, named: string | undefined, value: string | undefined): GrowAsk | GrowAnswer {
  const need = builtCluster_need(context, 'grow', named);
  if ('error' in need) return { envelope: envelope_error('', undefined, `${need.error}\n`) };
  const name: string = need.cluster.name;
  if (value === undefined) return growRefusal_make(`${name}: --workers <count> is needed: how many workers it has once grown`);
  const asked: NodePool | VerbRefusal = growWorkers_read(value, need.spec.workers);
  if ('error' in asked) return growRefusal_make(asked.error);
  if (need.record.adopted !== undefined) return growRefusal_make(`${name}: adopted from ${need.record.adopted.from}: building on it is refused until it is allowed by name`);
  if (need.record.gone !== undefined) return growRefusal_make(`${name} was torn down: cluster new makes another`);
  const installed: StepRecord | undefined = stepRecord_read(need.record, 'run');
  if (installed?.state !== 'done') return growRefusal_make(`${name} is not installed yet: cluster build ${name} installs it, and adds the spec's workers after (cluster new ${name} --workers ${value} sets them)`);
  const refused: string | null = growAsk_check(name, need.spec, asked);
  if (refused !== null) return growRefusal_make(refused);
  if (context.deps === null) return growRefusal_make('this cloud\'s build steps are not written yet; stratus --fake builds over the fake cloud');
  const runner: JobRunner | null = runner_get();
  if (runner === null) return growRefusal_make('this session runs no tasks');
  const grown: ClusterSpec = spec_copy(need.spec);
  grown.workers = asked;
  return { name, record: need.record, spec: need.spec, grown, deps: context.deps, runner };
}

/**
 * Writes a grow accepted: the install's worker count pinned (from the spec
 * before it grows), the spec at the new count, and `workers` and `verify`
 * marked not done, so the build's run takes them again.
 *
 * @param context - The session.
 * @param ask - The grow.
 */
function grow_record(context: BuildCommandContext, ask: GrowAsk): void {
  const note: string = `cluster grow: ${String(ask.spec.workers.count)} → ${String(ask.grown.workers.count)} workers`;
  context.store.record_update(ask.name, (current: ClusterRecord): void => {
    current.ids['installWorkers'] ??= String(workersInstalled_read(current, ask.spec));
  });
  context.store.spec_declare(ask.name, ask.grown);
  context.store.record_update(ask.name, (current: ClusterRecord): void => {
    current.steps[WORKERS_STEP] = { state: 'not done', note };
    current.steps['verify'] = { state: 'not done', note };
  });
}

/**
 * `cluster grow <name> --workers <count>[x<vCPU>/<GiB>]`.
 *
 * @param context - The session.
 * @param named - The cluster, or none for the only one.
 * @param value - `--workers`' value.
 * @returns The envelope.
 *
 * @example
 * ```ts
 * await clusterGrow_run(context, 'solo', '2');
 * ```
 */
export async function clusterGrow_run(context: BuildCommandContext, named: string | undefined, value: string | undefined): Promise<CommandEnvelope> {
  const tier: CommandEnvelope | null = tierRefusal_get('cluster grow', named);
  if (tier !== null) return tier;
  const ask: GrowAsk | GrowAnswer = growAsk_read(context, named, value);
  if ('envelope' in ask) return ask.envelope;
  const have: string = String(ask.spec.workers.count);
  const added: number = ask.grown.workers.count - ask.spec.workers.count;
  if (!await workersBill_confirm(context, `cluster grow ${ask.name}`, ask.record, ask.grown, added)) {
    return envelope_ok(`${chalk.gray(`${ask.name} keeps its ${have} workers; nothing changed (cluster grow ${ask.name} asks again)`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line: `cluster grow ${ask.name}`, kept: `${have} workers` } });
  }
  grow_record(context, ask);
  const pass = await buildPass_follow(context, ask.runner, ask.deps, ask.name, undefined);
  if ('envelope' in pass) return pass.envelope;
  const next: string | null = stepNext_find(context.store.record_read(ask.name) as ClusterRecord);
  const count: string = String(ask.grown.workers.count);
  return envelope_ok(`${ask.name}: ${next === null ? `grown to ${count} workers; every step done` : `${count} workers asked; stopped before ${next}`}\n`);
}
