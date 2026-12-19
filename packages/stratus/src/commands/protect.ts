/**
 * @file `cluster protect <name> on|off`: whether a cluster may be torn down.
 *
 * A cluster is born protected (docs/stratus.adoc, D14). Lifting it is a line
 * of its own, so tearing a tenant down takes two deliberate acts: this, and
 * teardown's name typed back. The tenancy keeps the lock (the vault's
 * `mise-cluster-<name>`, `cluster/keep.ts`), so a lock set on one host holds
 * on every host: a MANAGE session writes it there; a session below the tasks
 * tier sets it on this host only and says so. Bare, it says how the cluster
 * stands, as the tenancy keeps it.
 *
 * @module
 */
import { envelope_error, envelope_ok, type CommandEnvelope } from '@fnndsc/menu';
import chalk from 'chalk';

import type { BuildCommandContext } from './build.js';
import { clusterLock_refresh, clusterLock_write } from '../cluster/keep.js';
import type { ClusterRecord } from '../cluster/state.js';
import { lock_where } from '../kept/lock.js';
import { tasks_granted } from '../tier.js';

/**
 * `cluster protect <name> [on|off]`.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @param setting - `on` or `off`; none, say where it stands.
 * @returns The envelope.
 */
export async function clusterProtect_run(context: BuildCommandContext, name: string, setting: 'on' | 'off' | undefined): Promise<CommandEnvelope> {
  if (context.store.record_read(name) === null) return envelope_error('', undefined, `cluster protect: ${name}: no such cluster on this host\n`);
  if (setting === undefined) {
    const record: ClusterRecord = await clusterLock_refresh(context.builder, context.store, name);
    return envelope_ok(`${name}: ${record.protected !== false ? 'protected (teardown refused)' : 'not protected (teardown asks you to type its name)'} ${chalk.gray(lock_where(record, true))}\n`);
  }
  context.store.record_update(name, (current: ClusterRecord): void => { current.protected = setting === 'on'; current.protectedAt = new Date().toISOString(); });
  const said: string = setting === 'on'
    ? `${name}: protected; teardown is refused\n`
    : `${chalk.yellow(name)}: no longer protected; cluster teardown ${name} will ask you to type its name\n`;
  return envelope_ok(`${said}${await clusterKeep_persist(context, name, 'this lock', 'cluster protect')}`);
}

/**
 * Keeps what the record says of a cluster beyond its stacks (its lock, what is
 * kept on purpose) in the tenancy from a MANAGE session; below the tasks tier
 * it stays on this host and the line says so.
 *
 * @param context - The session.
 * @param name - The cluster whose record was just set.
 * @param what - What was set, in words (`the lock`, `what is kept`).
 * @param again - The line that keeps it in the tenancy once the tier is granted.
 * @returns A line saying where it is kept.
 * @example
 * const where: string = await clusterKeep_persist(context, 'harbor', 'what is kept', 'cluster keep harbor dns');
 */
export async function clusterKeep_persist(context: BuildCommandContext, name: string, what: string, again: string): Promise<string> {
  if (!tasks_granted() || context.builder?.keep_write === undefined) {
    return `${chalk.yellow(`kept on this host only; to keep ${what} in the tenancy, run ${again} again in a session with the tasks tier`)}\n`;
  }
  try {
    await clusterLock_write(context.builder, context.store, name, { log: (): void => undefined, signal: new AbortController().signal });
    return `${chalk.gray(`saved in the tenancy, so every session sees ${what}`)}\n`;
  } catch (error: unknown) {
    return `${chalk.yellow(`kept on this host only; saving it to the tenancy failed (${error instanceof Error ? error.message : String(error)})`)}\n`;
  }
}
