/**
 * @file What a feed's data is, read once from the first file its root made.
 *
 * A feed begins from data — a DICOM series pulled from a PACS, a NIfTI
 * volume, a folder of JPEGs — and a space arranged by data needs to know
 * which, and for DICOM the modality and the series description. The index
 * learns it once per feed, after the topology sweep, from the root job's
 * output: the first file there, by name, descending into a folder when the
 * output is one; its extension names the format, and for DICOM one header
 * read gives the modality and description. The facts are persisted with the
 * feed's checkpoint shard, so a feed is read once, ever — never at view time.
 *
 * What cannot be known yet (a root still running, a read that failed) is
 * left unset and tried again on the next sweep; what is known to be absent
 * (no output, a root that failed) is recorded as `unknown`, with the reason.
 *
 * @module
 */
import { pacsSeriesFacts_fetch, procCache_get, status_isTerminal, way_give, type ProcCache, type ProcFeedDataFacts, type ProcInstance } from '@fnndsc/cumin';
import type { Result } from '@fnndsc/cumin';
import type { VFSItem } from '../vfs/provider.js';
import { dicomTag_find, type DicomTagSet } from '../dicom/tags.js';

/**
 * How many entries of each kind (folders, files, links) a level is read to:
 * the first data file is all that is wanted, and a full listing of a
 * five-thousand-file upload cost five pages before it was looked at.
 */
const DATA_LIST_LIMIT: number = 50;
/** How deep into nested folders the first file is looked for. */
const DATA_DEPTH_MAX: number = 3;
/**
 * This reader's version, written into every record it makes: facts from an
 * older reader are read again, so a better reading reaches feeds read before
 * it. Raise it whenever what is read, or how, changes.
 */
export const DATA_FACTS_READER: number = 2;
/** Unnamed files tried as DICOM before a feed's data is called other. */
const UNNAMED_TRIES: number = 3;
/** Reads of a DICOM-named file that fail before its feed is recorded without a header. */
const HEADER_TRIES_MAX: number = 3;
/** Failed header reads so far, by feed. */
const headerTries: Map<number, number> = new Map();
/** Feeds read at once, by a sweep and by loading feeds together: a feed costs a few CUBE round trips, and one at a time took three seconds each. */
export const DATA_FACTS_IN_FLIGHT: number = 4;
/**
 * How long one feed may take: a read that never answers (a link to a file
 * that went away, a stalled download) must not hold a worker for good —
 * four such hangs once stopped a whole sweep. The feed is tried again later.
 */
export const DATA_FACTS_FEED_MS: number = 45_000;
/**
 * The pause between a sweep's rounds. A sweep once ran a single round, and
 * every feed it could not answer yet — a header that failed once, a read
 * that ran out of time — stayed unread for as long as the daemon lived:
 * 199 of 709 feeds, found by watching the count stop.
 */
export const DATA_FACTS_ROUND_PAUSE_MS: number = 30_000;
/** Feeds being read now, whoever asked. */
let reading: number = 0;
/** Reads waiting for a place, the first to ask first. */
const readingNext: Array<() => void> = [];
/** Whether a sweep is under way: one at a time. */
let sweeping: boolean = false;
/** The sweep under way, for whoever must wait for every feed's facts. */
let sweepDone: Promise<number> = Promise.resolve(0);

/**
 * Settles when the facts sweep under way ends, at once when none is: what
 * is laid out by the data (DATA's hubs) waits for the facts it hangs on.
 *
 * @returns A promise settled with how many feeds the sweep read.
 */
export function procDataFacts_settled(): Promise<number> {
  return sweepDone;
}

/**
 * How the sweep reads: injected, so it is testable without a daemon, and so
 * the provider that owns output paths can hand its reader in.
 *
 * @property outputPath - A job's output folder, or null when it has none.
 * @property list - A folder's first entries; null when it is not there,
 *   `refused` when the store will not show it to this identity (a shared
 *   feed's data in someone else's uploads).
 * @property header - A DICOM file's tags, or null when it is not one.
 * @property series - What CUBE's own series record says of a series in its
 *   PACS store (modality, description), or null: asked before a header is
 *   read, since a record costs no file.
 */
export interface DataFactsIO {
  outputPath(instanceID: number): Promise<string | null>;
  list(path: string): Promise<VFSItem[] | null | 'refused'>;
  header(path: string): Promise<DicomTagSet | null>;
  series?(path: string): Promise<{ modality?: string; seriesDescription?: string } | null>;
}

/**
 * The feed a data path lies in, when it is another feed's output: the
 * feed's lineage. A feed's own output is not its source.
 *
 * @param path - Where the feed's data is.
 * @param self - The feed.
 * @returns The source feed, or undefined.
 */
export function sourceFeed_parse(path: string, self: number): number | undefined {
  const found: RegExpMatchArray | null = path.match(/(?:^|\/)feeds\/feed_(\d+)(?:\/|$)/);
  const id: number = found === null ? Number.NaN : Number(found[1]);
  return Number.isInteger(id) && id !== self ? id : undefined;
}

/**
 * The reader the daemon uses, given the provider's output-path reader.
 *
 * @param outputPath - Reads a job's output folder.
 * @returns The IO.
 */
export function dataFactsIO_build(outputPath: (instanceID: number) => Promise<string | null>): DataFactsIO {
  // The dispatcher and the DICOM reader are reached at call time: the /proc
  // provider that hands this reader in is itself one of the dispatcher's
  // providers, and a module-level import would close that circle.
  return {
    outputPath,
    list: async (path: string): Promise<VFSItem[] | null | 'refused'> => {
      const { vfsDispatcher } = await import('../vfs/dispatcher.js');
      // A projected folder (the PACS store, /proc) is its provider's to list.
      if (vfsDispatcher.path_isVirtual(path)) {
        const listed: Result<VFSItem[]> = await vfsDispatcher.list(path);
        return listed.ok ? listed.value : null;
      }
      return cfsFirstPage_list(path);
    },
    series: async (path: string): Promise<{ modality?: string; seriesDescription?: string } | null> => {
      try {
        return await pacsSeriesFacts_fetch(path);
      } catch {
        return null;
      }
    },
    header: async (path: string): Promise<DicomTagSet | null> => {
      // The start of the file, not all of it: a cine loop is hundreds of megabytes.
      const { dicomHeaderPrefix_get } = await import('../dicom/series.js');
      const read: Result<DicomTagSet> = await dicomHeaderPrefix_get(path);
      return read.ok ? read.value : null;
    },
  };
}

/**
 * The first page of a CFS folder's folders, files and links. A folder that
 * answers nothing is asked once, typed, whether it is empty, missing or
 * refused — only a refusal is worth saying so for.
 *
 * @param path - The folder.
 * @returns Its first entries, null when missing, or `refused`.
 */
async function cfsFirstPage_list(path: string): Promise<VFSItem[] | null | 'refused'> {
  const { files_list, files_listOutcome } = await import('../files/index.js');
  const { chrisRow_convertToItem } = await import('../vfs/providers/native.js');
  const bounded = { limit: DATA_LIST_LIMIT, offset: 0 };
  const kinds: Array<'dirs' | 'files' | 'links'> = ['dirs', 'files', 'links'];
  let pages;
  try {
    pages = await Promise.all(kinds.map((kind) => files_list(bounded, kind, path)));
  } catch {
    return 'refused';
  }
  const items: VFSItem[] = [];
  pages.forEach((page, index: number): void => {
    const type: 'dir' | 'file' | 'link' = kinds[index] === 'dirs' ? 'dir' : kinds[index] === 'files' ? 'file' : 'link';
    for (const row of page?.tableData ?? []) items.push(chrisRow_convertToItem(row as Parameters<typeof chrisRow_convertToItem>[0], type));
  });
  if (items.length > 0) return items;
  const outcome = await files_listOutcome(bounded, 'dirs', path);
  return outcome.kind === 'refused' ? 'refused' : outcome.kind === 'missing' ? null : [];
}

/**
 * The format a file's name says, or null when its name says nothing.
 *
 * @param name - The file's name.
 * @returns The format, or null.
 */
export function dataFormat_deriveFromName(name: string): Exclude<ProcFeedDataFacts['format'], 'other' | 'unknown'> | null {
  const lower: string = name.toLowerCase();
  if (/\.(dcm|dicom|ima)$/.test(lower)) return 'dicom';
  if (/\.nii(\.gz)?$/.test(lower)) return 'nifti';
  if (/\.mgz$/.test(lower)) return 'mgz';
  if (/\.jpe?g$/.test(lower)) return 'jpeg';
  if (/\.png$/.test(lower)) return 'png';
  return null;
}

/** A name that is not data: a hidden file, or the sidecars a job leaves beside its output. */
function name_isSidecar(name: string): boolean {
  return name.startsWith('.') || /\.(json|txt|log|csv|md|xml)$/i.test(name);
}

/** The files a level offers as its data: one named, or a few unnamed to try. */
interface DataCandidates {
  files: Array<{ path: string; name: string; linked: boolean }>;
}

/** Why a feed's data cannot be found, and where the walk stopped when that says whose it is. */
interface DataAbsent {
  /** Why, in words. */
  reason: string;
  /** The folder the walk could not read, when that says whose data it is. */
  path?: string;
}

/** The folder the walk for data goes on into, when a level offers none. */
interface DataLevelNext {
  /** The folder's path, without a trailing slash. */
  next: string;
}

/** Whose work a feed began from: another feed whose output its data is. */
interface DataLineage {
  /** The source feed; absent when the data is no other feed's output. */
  sourceFeed?: number;
}

/**
 * Whether a listed entry may be data: a file or a link (a copy job's output
 * is often links to what it copied, a file or a whole folder), not a sidecar.
 *
 * @param item - The entry.
 * @returns True when it may be data.
 */
function item_isData(item: VFSItem): boolean {
  return (item.type === 'file' || item.type === 'link') && !name_isSidecar(item.name);
}

/**
 * Orders two entries by name, numbers within names numerically.
 *
 * @param a - One entry.
 * @param b - The other.
 * @returns Negative, zero or positive, as `Array.prototype.sort` takes.
 */
function itemNames_compare(a: VFSItem, b: VFSItem): number {
  return a.name.localeCompare(b.name, undefined, { numeric: true });
}

/**
 * Where an entry's data is read from: a link, named by its own name, is
 * read or descended into through its target; anything else at its place.
 *
 * @param at - The folder listed.
 * @param item - The entry.
 * @returns The path to read.
 */
function itemPath_resolve(at: string, item: VFSItem): string {
  return item.type === 'link' && item.target !== undefined ? item.target : `${at}/${item.name}`;
}

/**
 * Reads one level of the walk for a feed's data: a file whose name says its
 * format, else a few plain files, else a link whose name says nothing (a
 * folder when its target lists, else a file), else the first folder to go
 * on into.
 *
 * @param at - The folder, without a trailing slash.
 * @param io - How to read.
 * @returns The files found, why there are none, the folder to go on into,
 *   or null when the folder is not there.
 */
async function dataLevel_read(at: string, io: DataFactsIO): Promise<DataCandidates | DataAbsent | DataLevelNext | null> {
  const items: VFSItem[] | null | 'refused' = await io.list(at);
  if (items === null) return null;
  if (items === 'refused') return { reason: `its data is in ${at}, which this identity may not read`, path: at };
  const data: VFSItem[] = items.filter(item_isData).sort(itemNames_compare);
  // A file whose name says its format, plain or linked.
  const named: VFSItem | undefined = data.find((item: VFSItem): boolean => dataFormat_deriveFromName(item.name) !== null);
  if (named !== undefined) return { files: [{ path: itemPath_resolve(at, named), name: named.name, linked: named.type === 'link' }] };
  // Plain files whose names say nothing (DICOM named by UID, no extension): a few are tried.
  const plain: VFSItem[] = data.filter((item: VFSItem): boolean => item.type === 'file').slice(0, UNNAMED_TRIES);
  if (plain.length > 0) return { files: plain.map((item: VFSItem) => ({ path: itemPath_resolve(at, item), name: item.name, linked: false })) };
  // A link whose name says nothing: a folder when its target lists, else a file.
  const link: VFSItem | undefined = data.find((item: VFSItem): boolean => item.type === 'link');
  if (link !== undefined) {
    const target: string = itemPath_resolve(at, link);
    const inside: VFSItem[] | null | 'refused' = await io.list(target);
    if (inside === 'refused') return { reason: `its data is linked from ${target}, which this identity may not read`, path: target };
    if (inside === null) return { files: [{ path: target, name: link.name, linked: true }] };
    return { next: target.replace(/\/$/, '') };
  }
  const folders: VFSItem[] = items.filter((item: VFSItem): boolean => item.type === 'dir' && !item.name.startsWith('.')).sort(itemNames_compare);
  const next: VFSItem | undefined = folders[0];
  if (next === undefined) return { reason: 'its first job left no data files' };
  return { next: `${at}/${next.name}` };
}

/**
 * The first data file under a folder: by name, a file whose name says its
 * format first, else the first file at all, descending into the first
 * folder when a level holds no file.
 *
 * @returns The file's path and name, or a reason when there is none.
 */
async function dataFile_find(folder: string, io: DataFactsIO): Promise<DataCandidates | DataAbsent | null> {
  let at: string = folder.replace(/\/$/, '');
  for (let depth = 0; depth <= DATA_DEPTH_MAX; depth++) {
    const level: DataCandidates | DataAbsent | DataLevelNext | null = await dataLevel_read(at, io);
    if (level === null || !('next' in level)) return level;
    at = level.next;
  }
  return { reason: `no data file within ${DATA_DEPTH_MAX} folders of its first job's output` };
}

/**
 * A feed's first root job: the lowest-numbered job with no parent.
 *
 * @param feedID - The feed.
 * @param cache - The index.
 * @returns The root, or undefined when the feed has no jobs.
 */
function feedRoot_find(feedID: number, cache: ProcCache): ProcInstance | undefined {
  const roots: ProcInstance[] = cache.feedInstanceIDs_get(feedID)
    .map((id: number): ProcInstance | undefined => cache.instance_get(id))
    .filter((inst: ProcInstance | undefined): inst is ProcInstance => inst !== undefined && inst.parentID === null)
    .sort((a: ProcInstance, b: ProcInstance): number => a.id - b.id);
  return roots[0];
}

/**
 * Whose work a feed began from, by where its data lies.
 *
 * @param path - Where the data lies, if known.
 * @param feedID - The feed itself, never its own source.
 * @returns The source feed as a fact, or nothing.
 */
function dataLineage_derive(path: string | undefined, feedID: number): DataLineage {
  const source: number | undefined = path === undefined ? undefined : sourceFeed_parse(path, feedID);
  return source === undefined ? {} : { sourceFeed: source };
}

/**
 * The first header that reads among a level's files, tried in order.
 *
 * @param files - The files to try.
 * @param io - How to read.
 * @returns The header, or null when none reads.
 */
async function candidateHeader_read(files: DataCandidates['files'], io: DataFactsIO): Promise<DicomTagSet | null> {
  let header: DicomTagSet | null = null;
  for (const file of files) {
    header = await io.header(file.path);
    if (header !== null) break;
  }
  return header;
}

/**
 * What a feed's data is when no header read: a link that cannot be read
 * here, a file of a format the index does not name, or, when its name
 * says DICOM, nothing yet until the header has had its tries.
 *
 * @param feedID - The feed, whose failed tries are counted.
 * @param first - The first candidate file.
 * @param named - The format its name says, if any.
 * @param from - Its lineage.
 * @returns The facts, or null to try again later.
 */
function headerMissing_settle(feedID: number, first: DataCandidates['files'][number], named: string | null, from: DataLineage): ProcFeedDataFacts | null {
  if (named !== 'dicom') {
    return first.linked
      ? { format: 'unknown', reason: `its data is linked from ${first.path}, which cannot be read here`, ...from }
      : { format: 'other', reason: `its first file, ${first.name}, is not a format the index names`, ...from };
  }
  const tries: number = (headerTries.get(feedID) ?? 0) + 1;
  headerTries.set(feedID, tries);
  // Its name already says DICOM: record that, and why there is no modality.
  return tries < HEADER_TRIES_MAX ? null : { format: 'dicom', reason: `the header of its first file, ${first.name}, could not be read`, ...from };
}

/**
 * A DICOM feed's facts from a header: its modality and series description,
 * each only when not blank.
 *
 * @param header - The header read.
 * @param from - The feed's lineage.
 * @returns The facts.
 */
function headerFacts_build(header: DicomTagSet, from: DataLineage): ProcFeedDataFacts {
  const facts: ProcFeedDataFacts = { format: 'dicom', ...from };
  const modality: string | undefined = dicomTag_find(header.tags, 'Modality')?.value.trim();
  const description: string | undefined = dicomTag_find(header.tags, 'SeriesDescription')?.value.trim();
  if (modality !== undefined && modality.length > 0) facts.modality = modality;
  if (description !== undefined && description.length > 0) facts.seriesDescription = description;
  return facts;
}

/**
 * Reads what one feed's data is.
 *
 * @param feedID - The feed.
 * @param io - How to read.
 * @param cache - The index.
 * @returns The facts; null when they cannot be known yet (the topology not
 *   loaded, the root still running, a read that failed) — try again later.
 */
export async function feedDataFacts_read(feedID: number, io: DataFactsIO, cache: ProcCache = procCache_get()): Promise<ProcFeedDataFacts | null> {
  if (!cache.topologyLoaded_has(feedID)) return null;
  const root: ProcInstance | undefined = feedRoot_find(feedID, cache);
  if (root === undefined) return { format: 'unknown', reason: 'the feed has no jobs' };
  if (root.status !== 'finishedSuccessfully') {
    return status_isTerminal(root.status ?? '') ? { format: 'unknown', reason: 'its first job did not finish well' } : null;
  }
  const output: string | null = await io.outputPath(root.id);
  if (output === null) return null;
  const found = await dataFile_find(output, io);
  if (found === null) return null;
  // Where the data lies says whose work it began from.
  if ('reason' in found) return { format: 'unknown', reason: found.reason, ...dataLineage_derive(found.path, feedID) };
  const first = found.files[0] as { path: string; name: string; linked: boolean };
  const from = dataLineage_derive(first.path, feedID);
  const named = dataFormat_deriveFromName(first.name);
  if (named !== null && named !== 'dicom') return { format: named, ...from };
  // A series in CUBE's PACS store is described by CUBE's own record: no file read.
  const recorded = io.series === undefined ? null : await io.series(first.path);
  if (recorded !== null) return { format: 'dicom', ...recorded, ...from };
  // A DICOM file often carries no extension: names that say nothing are
  // tried as DICOM, a few of them, before the data is called other.
  const header: DicomTagSet | null = await candidateHeader_read(found.files, io);
  if (header === null) return headerMissing_settle(feedID, first, named, from);
  headerTries.delete(feedID);
  return headerFacts_build(header, from);
}

/**
 * Reads the data facts of every feed that has none yet — the index's quiet
 * tail after the topology sweep. A few feeds are read at once
 * ({@link DATA_FACTS_IN_FLIGHT}), which is the throttle. What cannot be
 * known yet is tried again in the next round, after a pause: rounds go on
 * while one records something, and at least until a failing header has had
 * all its tries, so a feed is left unread only while it truly cannot be read.
 *
 * @param io - How to read.
 * @param pauseMs - The pause between rounds.
 * @returns How many feeds were read.
 */
export async function procDataFacts_sweep(io: DataFactsIO, pauseMs: number = DATA_FACTS_ROUND_PAUSE_MS): Promise<number> {
  if (sweeping) return 0;
  sweeping = true;
  const run: Promise<number> = dataFactsRounds_run(io, pauseMs);
  sweepDone = run.catch((): number => 0);
  return run;
}

/** Every round of one sweep, until a round records nothing and every header has had its tries. */
async function dataFactsRounds_run(io: DataFactsIO, pauseMs: number): Promise<number> {
  const cache: ProcCache = procCache_get();
  let read: number = 0;
  try {
    for (let round = 1; ; round += 1) {
      const recorded: number = await dataFactsRound_run(io, cache);
      read += recorded;
      const unread: boolean = cache.feedIDs_get().some((feedID: number): boolean => !dataFacts_current(cache, feedID));
      if (!unread || (recorded === 0 && round >= HEADER_TRIES_MAX)) break;
      await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, pauseMs); });
    }
  } finally {
    sweeping = false;
  }
  return read;
}

/**
 * One round of a sweep: every feed without facts, newest first.
 *
 * @param io - How to read.
 * @param cache - The index.
 * @returns How many feeds were read.
 */
async function dataFactsRound_run(io: DataFactsIO, cache: ProcCache): Promise<number> {
  let read: number = 0;
  // Newest first: the work an operator is looking at now is read first.
  const queue: number[] = cache.feedIDs_get().filter((feedID: number): boolean => !dataFacts_current(cache, feedID)).sort((a: number, b: number): number => b - a);
  const worker = async (): Promise<void> => {
    for (let feedID = queue.shift(); feedID !== undefined; feedID = queue.shift()) {
      if (await procDataFacts_feed(feedID, io, cache)) read += 1;
    }
  };
  await Promise.all(Array.from({ length: DATA_FACTS_IN_FLIGHT }, worker));
  return read;
}

/**
 * Reads one feed's data facts, if it has none yet: a feed whose topology
 * just loaded need not wait for the next sweep.
 *
 * @param feedID - The feed.
 * @param io - How to read.
 * @param cache - The index.
 * @returns Whether facts were recorded.
 */
export async function procDataFacts_feed(feedID: number, io: DataFactsIO, cache: ProcCache = procCache_get()): Promise<boolean> {
  if (dataFacts_current(cache, feedID)) return false;
  // The sweep and every feed just loaded share the same few places: a load of all feeds once put a read behind each.
  if (reading >= DATA_FACTS_IN_FLIGHT) await new Promise<void>((resolve: () => void): void => { readingNext.push(resolve); });
  else reading += 1;
  try {
    await way_give();
    return dataFacts_current(cache, feedID) ? false : await dataFacts_record(feedID, io, cache);
  } finally {
    // A place is handed on, not given up, while another read waits for it.
    const place_hand: (() => void) | undefined = readingNext.shift();
    if (place_hand === undefined) reading -= 1;
    else place_hand();
  }
}

/**
 * Reads one feed's data facts within its time, and records them.
 *
 * @param feedID - The feed.
 * @param io - How to read.
 * @param cache - The index.
 * @returns Whether facts were recorded.
 */
async function dataFacts_record(feedID: number, io: DataFactsIO, cache: ProcCache): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abandoned: boolean = false;
  // A read out of time stops at its next step. Left to run, each one went on asking CUBE behind the worker that had moved on.
  const step_bound = <T>(step: (path: string) => Promise<T>): ((path: string) => Promise<T>) => (path: string): Promise<T> =>
    abandoned ? Promise.reject(new Error('the read ran out of time')) : step(path);
  const bounded: DataFactsIO = {
    ...io,
    list: step_bound((path: string): Promise<VFSItem[] | null | 'refused'> => io.list(path)),
    header: step_bound((path: string): Promise<DicomTagSet | null> => io.header(path)),
  };
  try {
    const late: Promise<null> = new Promise<null>((resolve: (value: null) => void): void => {
      timer = setTimeout((): void => { abandoned = true; resolve(null); }, DATA_FACTS_FEED_MS);
    });
    const facts: ProcFeedDataFacts | null = await Promise.race([feedDataFacts_read(feedID, bounded, cache), late]);
    if (facts === null) return false;
    cache.dataFacts_set(feedID, { ...facts, reader: DATA_FACTS_READER });
    return true;
  } catch {
    // A read that throws is a read that failed: the next round tries again.
    return false;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Whether a feed's facts were written by this reader: none, or an older reader's, are read again. */
function dataFacts_current(cache: ProcCache, feedID: number): boolean {
  return cache.dataFacts_read(feedID)?.reader === DATA_FACTS_READER;
}
