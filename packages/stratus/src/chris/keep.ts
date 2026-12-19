/**
 * @file What the tenancy keeps of a ChRIS (docs/stratus.adoc, d18-split):
 * its record and its secrets, as one secret in the tenancy's vault,
 * `mise-chris-<name>`. The tenancy is the truth; this host's folder for the
 * ChRIS is a cache of it, so a session on any host that holds the tenancy's
 * credentials knows what the ChRIS is and can reach it as its admin.
 *
 * A write merges with what the vault holds: of two records the newer deploy
 * wins, and a secret the vault holds that this host lacks is never dropped.
 * Nothing here is ever logged: a refusal names the secret, never its content.
 *
 * Key components:
 * - ChrisKept: what one ChRIS's secret holds.
 * - chrisKept_read, chrisKept_merge, chrisKept_write: read back, merged, written.
 *
 * Typical usage:
 * ```ts
 * await chrisKept_write(builder, chris, 'blt', 'us-ashburn-1', call);
 * ```
 *
 * Dependencies: the cloud's vault (`CloudBuilder.keep_read`, `keep_write`) and the ChRIS kept on the host.
 */
import { z } from 'zod';

import { chrisStoreRecordSchema, type ChrisRecord, type ChrisStore } from './store.js';
import type { BuildCall, CloudBuilder } from '../cloud/builder.js';
import { KeepFault } from '../cloud/keepFault.js';
import { issue_say } from '../read.js';

/**
 * What one ChRIS's secret holds.
 *
 * @example
 * ```ts
 * const kept: ChrisKept = { chris: 'blt', record, secrets: { 'admin-password': '…' } };
 * ```
 */
export interface ChrisKept {
  /** Whose it is. */
  readonly chris: string;
  /** Its record. */
  readonly record: ChrisRecord;
  /** Its secrets, by file name under its `auth/`. */
  readonly secrets: Readonly<Record<string, string>>;
}

/** A ChRIS's keep as the vault holds it, read back by its shape; what it does not name is kept. */
const chrisKeptSchema = z.looseObject({
  chris: z.string(),
  record: chrisStoreRecordSchema,
  secrets: z.record(z.string(), z.string()),
});

/**
 * The secret's name in the tenancy's vault.
 *
 * @param name - The ChRIS.
 * @returns `mise-chris-<name>`.
 *
 * @example
 * ```ts
 * chrisKeepName_derive('blt'); // 'mise-chris-blt'
 * ```
 */
export function chrisKeepName_derive(name: string): string {
  return `mise-chris-${name}`;
}

/**
 * The vault's keep of a ChRIS, read and checked.
 *
 * @param builder - The cloud.
 * @param name - The ChRIS.
 * @param region - The region its vault is in.
 * @returns The keep, or null when the vault keeps nothing of it (or this cloud keeps nothing).
 * @throws {KeepFault} When the secret is not a ChRIS's keep; never quoting what it holds.
 *
 * @example
 * ```ts
 * const kept: ChrisKept | null = await chrisKept_read(builder, 'blt', 'us-ashburn-1');
 * ```
 */
export async function chrisKept_read(builder: CloudBuilder, name: string, region: string): Promise<ChrisKept | null> {
  if (builder.keep_read === undefined) return null;
  const content: string | null = await builder.keep_read({ region, name: chrisKeepName_derive(name) });
  if (content === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(content) as unknown;
  } catch {
    // The parser's own words quote what it could not parse, and that is a secret.
    throw new KeepFault(`${chrisKeepName_derive(name)}: the tenancy's secret is not a readable record`);
  }
  const read = chrisKeptSchema.safeParse(data);
  if (!read.success) throw new KeepFault(`${chrisKeepName_derive(name)}: the tenancy's secret is not a ChRIS record (${issue_say(read.error)})`);
  if (read.data.chris !== name) throw new KeepFault(`${chrisKeepName_derive(name)}: the tenancy's secret is not a ChRIS record (it names another ChRIS)`);
  return read.data;
}

/**
 * Two keeps of one ChRIS as one: the newer deploy's record (this host's on a
 * tie), and every secret either holds, the newer record's side over the other's.
 *
 * @param vault - What the vault holds, or null.
 * @param here - What this host holds.
 * @returns The keep to write.
 *
 * @example
 * ```ts
 * const kept: ChrisKept = chrisKept_merge(await chrisKept_read(builder, 'blt', region), here);
 * ```
 */
export function chrisKept_merge(vault: ChrisKept | null, here: ChrisKept): ChrisKept {
  if (vault === null) return here;
  const hereWhen: string = here.record.deployed ?? here.record.created;
  const vaultWhen: string = vault.record.deployed ?? vault.record.created;
  const hereNewer: boolean = hereWhen >= vaultWhen;
  const secrets: Record<string, string> = hereNewer ? { ...vault.secrets, ...here.secrets } : { ...here.secrets, ...vault.secrets };
  return { ...vault, ...here, chris: here.chris, record: hereNewer ? here.record : vault.record, secrets };
}

/**
 * Writes a ChRIS's record and secrets to the tenancy, merged with what the vault holds.
 *
 * @param builder - The cloud.
 * @param store - The ChRIS kept on this host.
 * @param name - The ChRIS; its record must exist.
 * @param region - The region its vault is in.
 * @param call - The run's log and stop.
 * @returns True when kept; false when this cloud keeps nothing.
 * @throws {Error} When no record of it is kept here, or the vault refuses.
 *
 * @example
 * ```ts
 * await chrisKept_write(builder, chris, 'blt', 'us-ashburn-1', { log, signal });
 * ```
 */
export async function chrisKept_write(builder: CloudBuilder, store: ChrisStore, name: string, region: string, call: BuildCall): Promise<boolean> {
  if (builder.keep_write === undefined) return false;
  const record: ChrisRecord | null = store.record_read(name);
  if (record === null) throw new Error(`${name}: no such ChRIS`);
  const here: ChrisKept = { chris: name, record, secrets: store.secrets_read(name) };
  const kept: ChrisKept = chrisKept_merge(await chrisKept_read(builder, name, region), here);
  await builder.keep_write({ region, name: chrisKeepName_derive(name), content: JSON.stringify(kept) }, call);
  return true;
}
