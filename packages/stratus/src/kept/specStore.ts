/**
 * @file What a `new` line declares, kept on the host (docs/stratus.adoc,
 * D16): one folder per name, holding `state.json` (what was built, the
 * cloud's handles on it, and the spec the line declared, one document) and
 * the files a build leaves (`plan.json`). Networks, VMs and clusters keep
 * theirs the same way, each under its own root.
 *
 * The spec and the state are one document, so a declaration is one write:
 * there is no moment at which a spec and its `declared` disagree, and no
 * second write to roll back. Every writer of a record carries the spec the
 * document holds forward: a record written whole (a teardown's leftover, a
 * build's step) never drops it. Folders kept before the spec moved in hold
 * it in `spec.yaml`; `keptFolders_settle` folds it in at daemon start (one
 * way), and until a folder is settled its `spec.yaml` is read when the
 * document has no spec.
 *
 * Key components:
 * - KeptFolders: one folder per name, its document and its own files; a cluster's store is one.
 * - SpecStore: the same, with the spec a `new` line declares and its codec.
 * - keptFolders_settle: the one-way fold of a legacy `spec.yaml` into its document.
 * - KeptFileName: the files a kept folder holds beside its document.
 *
 * Typical usage:
 * ```ts
 * const nets: NetStore = new NetStore(netsRoot_derive());
 * nets.declare('scratch', { cidr: '10.0.0.0/16' }, 'ca-toronto-1');
 * ```
 *
 * Dependencies: the host's file system; fond's one record writer; zod and
 * stratus's reader, so a document that does not read is refused by its file,
 * never quoted.
 *
 * @module
 */
import * as fs from 'fs';
import * as path from 'path';

import { recordFile_write, type RecordWrite } from '@fnndsc/fond';
import { z } from 'zod';

import { issue_say, json_read, ReadRefusal } from '../read.js';

/** What every kept record carries. */
export interface KeptRecord {
  name: string;
  created: string;
  /** The region it is built in: the session's when it was declared. */
  region: string;
  /** When its spec was last declared; after `built`, the build has a change to plan. */
  declared?: string;
}

/**
 * What every kept record's `state.json` must read as: what it keeps, when it
 * was made, where, when last declared. The rest is the store's, kept.
 */
export const keptRecordSchema = z.looseObject({
  name: z.string(),
  created: z.string(),
  region: z.string(),
  declared: z.string().optional(),
});

/** What a document carries beside its record: the spec as its codec's text, when it holds one; the rest is the record's. */
const keptDocumentSchema = z.looseObject({ spec: z.string().optional() });

/** What every kept folder's record carries at least: the name it is kept under. */
export interface NamedRecord {
  /** The name it is kept under: its folder's. */
  name: string;
}

/** How a spec is written and read. */
export interface SpecCodec<Spec> {
  /** What is kept, in a word (`network`), for the refusals. */
  readonly noun: string;
  render(name: string, spec: Spec): string;
  parse(text: string): { spec: Spec } | { error: string };
}

/**
 * The files a kept folder holds beside its document: never `state.json`
 * (written only as the document) nor `spec.yaml` (a legacy file, folded in).
 */
export type KeptFileName = 'plan.json' | 'manifests.json' | 'verify.json' | 'workers.json' | `plan-${string}.json` | `ssh/${string}` | `auth/${string}`;

/** The document's file. */
const STATE_FILE: string = 'state.json';

/** Where a folder kept before the spec moved in held it. */
export const LEGACY_SPEC_FILE: string = 'spec.yaml';

/** A kept document: the record, and the spec it carries as its codec's text. */
interface KeptDocument<Record> {
  /** The record. */
  readonly record: Record;
  /** The spec as declared, or undefined for a document that carries none (not yet settled, or never declared). */
  readonly spec: string | undefined;
}

/**
 * Each store's noun for its refusals, read only when one is made. Held beside
 * the store rather than on it: a store's type is its public members alone, so
 * an object holding them is a store (`ClusterStore` is taken by its shape).
 */
const RECORD_NOUNS: WeakMap<object, () => string> = new WeakMap();

/**
 * A kept folder's document, read by shape: its record (through the store's
 * schema, named by its folder) and the spec it carries. Module functions, not
 * members: a store is taken by its public shape, and a protected member would
 * make it nominal.
 *
 * @param folder - The kept folder.
 * @param name - The name it is kept under.
 * @param schema - What its record must read as.
 * @returns The document, or null when none is kept.
 * @throws {ReadRefusal} When it is not JSON, its spec is not text, its record does not read, or it names another: by its file, never quoted.
 */
function keptDocument_read<Record extends NamedRecord>(folder: string, name: string, schema: z.ZodType<Record>): KeptDocument<Record> | null {
  const file: string = path.join(folder, STATE_FILE);
  if (!fs.existsSync(file)) return null;
  const { spec, ...rest } = json_read(fs.readFileSync(file, 'utf-8'), keptDocumentSchema, file);
  const read = schema.safeParse(rest);
  if (!read.success) throw new ReadRefusal(file, issue_say(read.error));
  // A record naming another would be written back to that other's folder.
  if (read.data.name !== name) throw new ReadRefusal(file, 'name: names another');
  return { record: read.data, spec };
}

/**
 * The spec a kept folder's document carries, read only as far as a whole
 * record written over it needs: the spec it must carry forward.
 *
 * @param folder - The kept folder.
 * @returns The spec's text, or undefined when there is no document or it carries none.
 * @throws {ReadRefusal} When the document is not JSON or its spec is not text: a write over it would drop what it holds.
 */
function keptSpec_read(folder: string): string | undefined {
  const file: string = path.join(folder, STATE_FILE);
  if (!fs.existsSync(file)) return undefined;
  return json_read(fs.readFileSync(file, 'utf-8'), keptDocumentSchema, file).spec;
}

/**
 * Writes a kept folder's document whole: the record with the spec it carries, by fond's one writer.
 *
 * @param folder - The kept folder.
 * @param record - The record.
 * @param spec - The spec's text, or undefined for none.
 * @returns Whether the write is confirmed on disk.
 *
 * @example
 * ```ts
 * keptDocument_write(store.folder_derive('harbor'), record, specYaml_render(spec));
 * ```
 */
export function keptDocument_write(folder: string, record: object, spec: string | undefined): RecordWrite {
  const value: object = spec === undefined ? record : { ...record, spec };
  return recordFile_write(path.join(folder, STATE_FILE), `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Removes a kept folder's legacy `spec.yaml`; one not there is no error.
 *
 * @param folder - The kept folder.
 * @returns What was thrown, or null when it is gone.
 */
function legacySpec_retire(folder: string): unknown {
  try {
    fs.rmSync(path.join(folder, LEGACY_SPEC_FILE), { force: true });
    return null;
  } catch (error: unknown) {
    return error;
  }
}

/**
 * Writes a declaration: the document whole with its new spec and, once that
 * write is confirmed on disk, retires a legacy `spec.yaml` it supersedes, so
 * the folder is never left holding two specs that disagree. A legacy file not
 * removed (an unconfirmed commit, a failed removal) stays for the settle.
 *
 * @param folder - The kept folder.
 * @param record - The record.
 * @param spec - The spec's text.
 * @returns Whether the write is confirmed on disk.
 *
 * @example
 * ```ts
 * keptDeclaration_write(store.folder_derive('harbor'), record, specYaml_render(spec));
 * ```
 */
export function keptDeclaration_write(folder: string, record: object, spec: string): RecordWrite {
  const written: RecordWrite = keptDocument_write(folder, record, spec);
  if (written.durable) legacySpec_retire(folder);
  return written;
}

/**
 * The folders a daemon keeps one kind of thing in, on its host: one folder
 * per name, its document in `state.json` written whole and owner-only, its
 * own files beside it. A change to a record not kept is refused in the kind's noun.
 *
 * @example
 * ```ts
 * class LogStore extends KeptFolders<KeptRecord> { constructor(root: string) { super(root, (): string => 'log', keptRecordSchema); } }
 * ```
 */
export abstract class KeptFolders<Record extends { name: string }> {
  /**
   * @param root - The folder they live in.
   * @param recordNoun - What is kept, in a word (`cluster`, `network`), for the refusals; read only when one is made.
   * @param recordSchema - What its `state.json` must read as: every field the store reads, by type; the rest kept.
   */
  constructor(readonly root: string, recordNoun: () => string, readonly recordSchema: z.ZodType<Record>) {
    RECORD_NOUNS.set(this, recordNoun);
  }

  /**
   * One's folder.
   *
   * @param name - Its name.
   * @returns Its folder.
   */
  folder_derive(name: string): string {
    return path.join(this.root, name);
  }

  /** The names kept, sorted. */
  names_list(): string[] {
    if (!fs.existsSync(this.root)) return [];
    return fs.readdirSync(this.root).filter((name: string): boolean => fs.existsSync(path.join(this.root, name, STATE_FILE))).sort();
  }

  /**
   * One's state.
   *
   * @param name - Its name.
   * @returns Its record, or null when none is kept.
   * @throws {ReadRefusal} When its `state.json` does not read as the store's record, or names another: refused by the file, never quoted.
   */
  record_read(name: string): Record | null {
    return keptDocument_read(this.folder_derive(name), name, this.recordSchema)?.record ?? null;
  }

  /**
   * Saves one's state, carrying forward the spec its document holds: a record
   * written whole (a teardown's leftover, a build's step) never drops it.
   *
   * @param record - Its record.
   * @returns Whether the write is confirmed on disk.
   * @throws {ReadRefusal} When the document it replaces is not JSON or its spec is not text: left as it is.
   *
   * @example
   * ```ts
   * store.record_write({ ...leftover, created: kept.created });
   * ```
   */
  record_write(record: Record): RecordWrite {
    return keptDocument_write(this.folder_derive(record.name), record, keptSpec_read(this.folder_derive(record.name)));
  }

  /**
   * Changes one's state and saves it.
   *
   * @param name - Its name.
   * @param change - What to change.
   * @returns The record as saved.
   * @throws Error - When none is kept.
   * @throws {ReadRefusal} When its document does not read: left as it is.
   */
  record_update(name: string, change: (record: Record) => void): Record {
    const kept: KeptDocument<Record> | null = keptDocument_read(this.folder_derive(name), name, this.recordSchema);
    if (kept === null) throw new Error(`${name}: no such ${RECORD_NOUNS.get(this)?.() ?? 'record'}`);
    const record: Record = kept.record;
    change(record);
    keptDocument_write(this.folder_derive(record.name), record, kept.spec);
    return record;
  }

  /**
   * The text of one's spec: the document's, or, in a folder not yet settled, its `spec.yaml`.
   *
   * @param name - Its name.
   * @returns The text, or null when none is kept.
   * @throws {ReadRefusal} When its document does not read.
   *
   * @example
   * ```ts
   * const text: string | null = store.specText_read('web');
   * ```
   */
  specText_read(name: string): string | null {
    const document: KeptDocument<Record> | null = keptDocument_read(this.folder_derive(name), name, this.recordSchema);
    if (document?.spec !== undefined) return document.spec;
    const legacy: string = path.join(this.folder_derive(name), LEGACY_SPEC_FILE);
    return fs.existsSync(legacy) ? fs.readFileSync(legacy, 'utf-8') : null;
  }

  /**
   * Writes one of its own files (`plan.json`), whole.
   *
   * @param name - Its name.
   * @param file - The file's name in its folder.
   * @param text - Its content.
   */
  file_write(name: string, file: KeptFileName, text: string): void {
    recordFile_write(path.join(this.folder_derive(name), file), text);
  }

  /**
   * Reads one of its own files.
   *
   * @param name - Its name.
   * @param file - The file's name in its folder.
   * @returns Its content, or null when it is not there.
   */
  file_read(name: string, file: KeptFileName): string | null {
    const where: string = path.join(this.folder_derive(name), file);
    return fs.existsSync(where) ? fs.readFileSync(where, 'utf-8') : null;
  }

  /**
   * Removes one of its own files; one not there is no error. Its document
   * is removed only by `record_forget`.
   *
   * @param name - Its name.
   * @param file - The file's name in its folder.
   *
   * @example
   * ```ts
   * store.file_remove('web', 'plan.json');
   * ```
   */
  file_remove(name: string, file: KeptFileName | 'state.json'): void {
    fs.rmSync(path.join(this.folder_derive(name), file), { force: true });
  }

  /**
   * Forgets one: its document goes, so the name is no longer kept; the
   * folder's own files stay where they are. One not kept is no error.
   *
   * @param name - Its name.
   *
   * @example
   * ```ts
   * hosts.record_forget('titan');
   * ```
   */
  record_forget(name: string): void {
    this.file_remove(name, 'state.json');
  }
}

/**
 * How a declaration is kept: when it was made, and what else its one write carries.
 *
 * @example
 * ```ts
 * const how: DeclareOptions<VmRecord> = { at: kept.declared.at };
 * ```
 */
export interface DeclareOptions<Record> {
  /** When it was declared (now, by default); a declaration adopted from elsewhere keeps its own. */
  readonly at?: string;
  /** What else the same write changes (a found VM's built spec, its lock). */
  readonly record_change?: (record: Record) => void;
  /**
   * True for a declaration read from elsewhere (the tenancy, the vault) rather than made here: it never removes a
   * legacy `spec.yaml`, which stays for the operator and the settle; only a declaration made here retires one.
   */
  readonly adopted?: boolean;
}

/** The things of one kind this daemon declares and builds, on its host. */
export class SpecStore<Spec, Record extends KeptRecord> extends KeptFolders<Record> {
  /**
   * @param root - The folder they live in.
   * @param codec - How their spec is written and read.
   * @param recordSchema - What a record's `state.json` must read as.
   */
  constructor(root: string, protected readonly codec: SpecCodec<Spec>, recordSchema: z.ZodType<Record>) {
    // The codec's noun, read only when a refusal says it.
    super(root, (): string => codec.noun, recordSchema);
  }

  /**
   * Declares one: its spec and its state in one write, its first state when it has none.
   *
   * @param name - Its name.
   * @param spec - Its spec.
   * @param region - The region a new one is built in.
   * @param options - When it was declared, and what else the write changes.
   * @returns Its record.
   * @throws {ReadRefusal} When its kept record does not read; its document is then left as it was.
   *
   * @example
   * ```ts
   * nets.declare('scratch', { cidr: '10.0.0.0/16' }, 'ca-toronto-1');
   * ```
   */
  declare(name: string, spec: Spec, region: string, options: DeclareOptions<Record> = {}): Record {
    // The kept record is read first: one that does not read refuses the declaration before anything is written.
    const kept: Record | null = this.record_read(name);
    fs.mkdirSync(this.folder_derive(name), { recursive: true, mode: 0o700 });
    const at: string = options.at ?? new Date().toISOString();
    const record = (kept !== null ? { ...kept, declared: at } : { name, created: at, region, declared: at }) as Record;
    options.record_change?.(record);
    const folder: string = this.folder_derive(record.name);
    if (options.adopted === true) keptDocument_write(folder, record, this.codec.render(name, spec));
    else keptDeclaration_write(folder, record, this.codec.render(name, spec));
    return record;
  }

  /**
   * One's spec.
   *
   * @param name - Its name.
   * @returns The spec, or why it does not read, or null when none is kept.
   *
   * @example
   * ```ts
   * const read = vms.spec_read('web');
   * ```
   */
  spec_read(name: string): ReturnType<SpecCodec<Spec>['parse']> | null {
    const text: string | null = this.specText_read(name);
    return text === null ? null : this.codec.parse(text);
  }
}

/**
 * What settling one folder found: what it did, or why it left the folder as it was.
 *
 * @example
 * ```ts
 * const report: SettleReport = { folder: 'web', outcome: 'conflict', detail: 'spec.yaml differs from the spec state.json holds; both kept' };
 * ```
 */
export interface SettleReport {
  /** The folder's name. */
  readonly folder: string;
  /** What happened. */
  readonly outcome: 'folded' | 'cleared' | 'unconfirmed' | 'failed' | 'conflict';
  /** In words, for the daemon's log. */
  readonly detail: string;
}

/** A legacy `spec.yaml` whose bytes are not UTF-8 text: folded, it would not hold them. */
class LegacyBytesRefusal extends Error {}

/**
 * A legacy `spec.yaml`'s text, only when its bytes are exactly UTF-8 text:
 * text that a fold would write back as other bytes is refused, never folded.
 *
 * @param file - The legacy file.
 * @returns Its text.
 * @throws {LegacyBytesRefusal} When its bytes do not survive a round trip through UTF-8.
 */
function legacyText_read(file: string): string {
  const bytes: Buffer = fs.readFileSync(file);
  const text: string = bytes.toString('utf-8');
  if (!Buffer.from(text, 'utf-8').equals(bytes)) throw new LegacyBytesRefusal(file);
  return text;
}

/**
 * Why a settle left a folder as it was, in words that never quote it.
 *
 * @param error - What was thrown.
 * @returns The words.
 */
function settleWhy_say(error: unknown): string {
  if (error instanceof ReadRefusal) return `${STATE_FILE} does not read (${error.why})`;
  if (error instanceof LegacyBytesRefusal) return `${LEGACY_SPEC_FILE} is not UTF-8 text`;
  const code: unknown = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return typeof code === 'string' ? code : 'an error';
}

/**
 * After a fold confirmed on disk, removes the folder's legacy `spec.yaml`
 * only when the document, read back, holds its exact bytes as they stand on
 * disk now.
 *
 * @param store - The store.
 * @param folder - The folder's name, as enumerated.
 * @param outcome - What the fold was, when the legacy file goes.
 * @returns What was done.
 */
function foldedLegacy_retire<Record extends NamedRecord>(store: KeptFolders<Record>, folder: string, outcome: 'folded' | 'cleared'): SettleReport {
  const legacyPath: string = path.join(store.root, folder, LEGACY_SPEC_FILE);
  // Only bytes the document now holds exactly are removed, read back from it.
  let settled: string | undefined;
  try {
    settled = keptDocument_read(path.join(store.root, folder), folder, store.recordSchema)?.spec;
  } catch (error: unknown) {
    return { folder, outcome: 'conflict', detail: `${settleWhy_say(error)} after the fold; ${LEGACY_SPEC_FILE} kept` };
  }
  // The legacy bytes as they stand on disk now, against the spec the document holds, encoded as it is written.
  let onDisk: Buffer;
  try {
    onDisk = fs.readFileSync(legacyPath);
  } catch (error: unknown) {
    return { folder, outcome: 'unconfirmed', detail: `spec folded into ${STATE_FILE}; ${LEGACY_SPEC_FILE} not read again (${settleWhy_say(error)}), kept` };
  }
  if (settled === undefined || !onDisk.equals(Buffer.from(settled, 'utf-8'))) return { folder, outcome: 'conflict', detail: `${STATE_FILE} does not hold ${LEGACY_SPEC_FILE}'s bytes; both kept` };
  const kept: unknown = legacySpec_retire(path.join(store.root, folder));
  if (kept !== null) return { folder, outcome: 'unconfirmed', detail: `spec folded into ${STATE_FILE}; ${LEGACY_SPEC_FILE} not removed (${settleWhy_say(kept)}), cleared at the next start` };
  return { folder, outcome, detail: `${LEGACY_SPEC_FILE} folded into ${STATE_FILE}` };
}

/**
 * Settles one folder (see {@link keptFolders_settle}).
 *
 * @param store - The store.
 * @param folder - The folder's name, as enumerated.
 * @returns What was done, or null when there was nothing to settle.
 */
function folder_settle<Record extends NamedRecord>(store: KeptFolders<Record>, folder: string): SettleReport | null {
  const statePath: string = path.join(store.root, folder, STATE_FILE);
  const legacyPath: string = path.join(store.root, folder, LEGACY_SPEC_FILE);
  if (!fs.existsSync(statePath) || !fs.existsSync(legacyPath)) return null;
  let document: KeptDocument<Record> | null;
  let legacy: string;
  try {
    // Read as the store reads it, by the folder's own name: a document that would not read now is never rewritten.
    document = keptDocument_read(path.join(store.root, folder), folder, store.recordSchema);
    legacy = legacyText_read(legacyPath);
  } catch (error: unknown) {
    return { folder, outcome: 'conflict', detail: `${settleWhy_say(error)}; both kept as they are` };
  }
  if (document === null) return null;
  if (document.spec !== undefined && document.spec !== legacy) return { folder, outcome: 'conflict', detail: `${LEGACY_SPEC_FILE} differs from the spec ${STATE_FILE} holds; both kept` };
  let written: RecordWrite;
  try {
    // The document as it stands, every field kept, with the legacy text; a folder already folded is written again only to confirm its commit.
    const raw: z.infer<typeof keptDocumentSchema> = json_read(fs.readFileSync(statePath, 'utf-8'), keptDocumentSchema, statePath);
    written = recordFile_write(statePath, `${JSON.stringify({ ...raw, spec: legacy }, null, 2)}\n`);
  } catch (error: unknown) {
    return { folder, outcome: 'failed', detail: `spec not folded (${settleWhy_say(error)}); both kept as they were, tried again at the next start` };
  }
  if (!written.durable) return { folder, outcome: 'unconfirmed', detail: `spec folded into ${STATE_FILE}, but the commit is not confirmed on disk; ${LEGACY_SPEC_FILE} kept` };
  return foldedLegacy_retire(store, folder, document.spec === undefined ? 'folded' : 'cleared');
}

/**
 * Folds every legacy `spec.yaml` under a store's folder into its document,
 * once, at daemon start (one way). Each folder is settled by the name it is
 * enumerated under and read as the store reads it: a document that names
 * another, that does not read as the store's record, or whose spec differs
 * from the legacy file, is reported (never quoted) and left as it is, both
 * files kept. A legacy file is removed only when the document, read back
 * after a commit confirmed on disk, holds its exact bytes.
 *
 * @param store - The store.
 * @returns One report per folder it did or refused something in.
 *
 * @example
 * ```ts
 * for (const report of keptFolders_settle(vms)) console.warn(`${report.folder}: ${report.detail}`);
 * ```
 */
export function keptFolders_settle<Record extends NamedRecord>(store: KeptFolders<Record>): SettleReport[] {
  if (!fs.existsSync(store.root)) return [];
  const reports: SettleReport[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(store.root, { withFileTypes: true });
  } catch (error: unknown) {
    // A root that cannot be listed is said, and nothing in it is touched; the other stores settle on.
    return [{ folder: '.', outcome: 'failed', detail: `not listed (${settleWhy_say(error)}); nothing settled here` }];
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const report: SettleReport | null = folder_settle(store, entry.name);
    if (report !== null) reports.push(report);
  }
  return reports;
}
