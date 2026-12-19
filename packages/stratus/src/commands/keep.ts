/**
 * @file `cluster keep <name> [kinds...]`: what is left in a torn-down
 * cluster's compartment on purpose.
 *
 * A teardown can leave parts of a cluster behind for a reason: the DNS zone
 * its names lived under, which the next cluster on the same domain takes, or a
 * bucket kept for its contents. Kept on purpose, they do not hold the cluster
 * out of retirement: a cluster GONE with nothing left but what is kept is
 * retired, listed apart as history; one with more left reads its leftovers.
 * The tenancy keeps the word beside the cluster's lock (`cluster/keep.ts`), so
 * every host reads the same: a MANAGE session writes it there, a session below
 * the tasks tier keeps it on this host only and says so. Bare, it says what is
 * kept and where.
 *
 * Key components:
 * - KEEPABLE_KINDS: what a teardown can leave on purpose.
 * - clusterKeep_run: `cluster keep`.
 *
 * Typical usage:
 * ```ts
 * const answer: CommandEnvelope = await clusterKeep_run(context, 'harbor', ['dns', 'buckets']);
 * ```
 *
 * Dependencies: the session's cluster records (`cluster/state.ts`), the tenancy's vault (`cluster/keep.ts`).
 */
import { envelope_error, envelope_ok, type CommandEnvelope } from '@fnndsc/menu';

import type { BuildCommandContext } from './build.js';
import { clusterKeep_persist } from './protect.js';
import type { ResourceKind } from '../cloud/driver.js';
import type { FILES_KIND } from '../cluster/files.js';
import { clusterLock_refresh } from '../cluster/keep.js';
import type { ClusterRecord } from '../cluster/state.js';

/** The kinds a teardown can leave on purpose: what its compartment can still hold after it, and its file system (kept by every teardown but `--all`, outside the compartment). */
export const KEEPABLE_KINDS: ReadonlyArray<ResourceKind | typeof FILES_KIND> = ['dns', 'buckets', 'networks', 'subnets', 'securitygroups', 'loadbalancers', 'volumes', 'instances', 'filesystems'];

/**
 * `cluster keep <name> [kinds...]`.
 *
 * @param context - The session.
 * @param name - The cluster.
 * @param kinds - The kinds kept, `none` for none; absent, say what is kept.
 * @returns The envelope.
 * @example
 * await clusterKeep_run(context, 'harbor', ['dns', 'buckets']);
 */
export async function clusterKeep_run(context: BuildCommandContext, name: string, kinds: ReadonlyArray<string> | undefined): Promise<CommandEnvelope> {
  if (context.store.record_read(name) === null) return envelope_error('', undefined, `cluster keep: ${name}: no such cluster on this host\n`);
  if (kinds === undefined || kinds.length === 0) {
    const record: ClusterRecord = await clusterLock_refresh(context.builder, context.store, name);
    const kept: string[] = record.kept ?? [];
    const where: string = record.keptAt === undefined ? '' : record.keptHeld === record.keptAt ? ' (kept in the tenancy)' : ' (this host only)';
    return envelope_ok(`${name}: ${kept.length === 0 ? 'nothing kept on purpose' : `kept on purpose: ${kept.join(', ')}`}${where}\n`);
  }
  if (kinds.includes('none') && kinds.length > 1) return envelope_error('', undefined, `cluster keep: none cannot be combined with other kinds: it keeps nothing\n`);
  const next: string[] = kinds.includes('none') ? [] : [...new Set(kinds)];
  context.store.record_update(name, (current: ClusterRecord): void => { current.kept = next; current.keptAt = new Date().toISOString(); });
  const said: string = `${name}: ${next.length === 0 ? 'nothing kept on purpose' : `kept on purpose: ${next.join(', ')}`}\n`;
  return envelope_ok(`${said}${await clusterKeep_persist(context, name, 'this list', `cluster keep ${name} ${kinds.join(' ')}`)}`);
}
