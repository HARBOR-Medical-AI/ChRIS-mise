/**
 * @file The running tug's record: how a second `tug` finds the one already up and asks it for a fresh address.
 *
 * A tug that listens writes `tug.json` in its state folder (mode 0600, this account's own): its pid, its port, the
 * instance it is, and the key that asks it for a pass. A second `tug` reads it, asks the port whether that instance
 * answers, and, when it does, asks it for a pass with the key, then opens or prints that address instead of starting
 * another. Only this account can read the key, so only this account's `tug` gets a pass that way. A record whose tug
 * is gone is written over by the next one that starts.
 *
 * Key components:
 * - TugRecord: what the record holds.
 * - tugRecord_write, tugRecord_read: the record written and read back.
 * - tugRunning_ask: the address the running tug gives, or null when none answers.
 *
 * Typical usage:
 * ```ts
 * const url: string | null = await tugRunning_ask(stateDir);
 * ```
 *
 * Dependencies: node:fs (reads), fond's record writer, zod.
 *
 * @module
 */

import { lstatSync, readFileSync, type Stats } from 'node:fs';
import { join } from 'node:path';

import { recordFile_write } from '@fnndsc/fond';
import { z } from 'zod';

/** The record's file name, in the state folder (the session scan passes over files). */
export const TUG_RECORD: string = 'tug.json';

/** What the running tug's record holds. */
const tugRecordSchema = z.object({
  pid: z.number().int().positive(),
  port: z.number().int().positive(),
  instance: z.string().min(1),
  mint: z.string().min(32),
});

/** What the running tug's record holds: its pid, port, instance, and the key that asks it for a pass. */
export type TugRecord = z.infer<typeof tugRecordSchema>;

/**
 * Writes the running tug's record: owner only, replaced whole.
 *
 * @param stateDir - The state folder, settled.
 * @param record - The record.
 *
 * @example
 * ```ts
 * tugRecord_write(root, { pid: process.pid, port: 4182, instance, mint });
 * ```
 */
export function tugRecord_write(stateDir: string, record: TugRecord): void {
  recordFile_write(join(stateDir, TUG_RECORD), `${JSON.stringify(record)}\n`, { mode: 0o600, exact: true });
}

/**
 * Reads the running tug's record, when it is a file of this account's own that no other can read.
 *
 * @param stateDir - The state folder.
 * @returns The record, or null when there is none or it is not to be believed.
 *
 * @example
 * ```ts
 * const record: TugRecord | null = tugRecord_read(root);
 * ```
 */
export function tugRecord_read(stateDir: string): TugRecord | null {
  const file: string = join(stateDir, TUG_RECORD);
  try {
    const seen: Stats = lstatSync(file);
    if (!seen.isFile() || seen.uid !== process.getuid?.() || (seen.mode & 0o077) !== 0) return null;
    const parsed = tugRecordSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Asks the running tug, when one answers as its record says, for a fresh address.
 *
 * @param stateDir - The state folder.
 * @param fetcher - The fetch to use (a test's stand-in).
 * @returns The address with a fresh pass, or null when no tug answers as the record says.
 *
 * @example
 * ```ts
 * const url: string | null = await tugRunning_ask(root);
 * if (url !== null) console.log(url);
 * ```
 */
export async function tugRunning_ask(stateDir: string, fetcher: typeof fetch = fetch): Promise<string | null> {
  const record: TugRecord | null = tugRecord_read(stateDir);
  if (record === null) return null;
  const base: string = `http://127.0.0.1:${String(record.port)}`;
  try {
    const health: Response = await fetcher(`${base}/healthz`, { signal: AbortSignal.timeout(2000) });
    const said: unknown = await health.json();
    if (typeof said !== 'object' || said === null || !('instance' in said) || said.instance !== record.instance) return null;
    const minted: Response = await fetcher(`${base}/tug/pass`, { method: 'POST', headers: { authorization: `Bearer ${record.mint}` }, signal: AbortSignal.timeout(2000) });
    if (!minted.ok) return null;
    const answer: unknown = await minted.json();
    const url: unknown = typeof answer === 'object' && answer !== null && 'url' in answer ? answer.url : undefined;
    return typeof url === 'string' ? url : null;
  } catch {
    // Nothing listens, or something else does: no tug is up as the record says.
    return null;
  }
}
