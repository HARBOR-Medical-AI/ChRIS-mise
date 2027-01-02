/**
 * @file The series as the kernel knows it.
 *
 * A DICOM series in ChRIS is a folder of files. Files are the truth; a
 * viewer hides them. This module answers "what is this folder as a series"
 * without walking every file: the listing gives the count, the bytes and
 * the order (oxidicom names each file by its InstanceNumber, so the name
 * sorts the stack), and one header read gives identity, modality and
 * geometry. A full positional sort is a volume renderer's business and is
 * deferred to it.
 *
 * Headers read once are kept, keyed by path, so a tag listing that follows
 * a scroll costs nothing on the second visit. They are what one identity
 * was able to read: emptied when the identity changes, and neither read
 * nor kept by work done as another user (`sudo`) or begun under an
 * identity since replaced.
 *
 * @module
 */
import { Ok, Err, errorStack, identityCache_usable, identityChange_listen, identityEpoch_get, type Result } from '@fnndsc/cumin';
import { vfsDispatcher } from '../vfs/dispatcher.js';
import type { VFSItem } from '../vfs/provider.js';
import { fileContent_getBinary, fileContent_getBinaryStream } from '../files/index.js';
import { TRANSFER_SYNTAX_NAMES } from './dictionary.js';
import { dicomTags_read, dicomTag_find, type DicomTag, type DicomTagSet } from './tags.js';

/** How a folder is read; injected so the summary is testable without a daemon. */
export interface DicomFolderIO {
  list(path: string): Promise<Result<VFSItem[]>>;
  readBinary(path: string): Promise<Result<Buffer>>;
}

/** The real folder reader: the VFS for listings, CFS for bytes. */
export const dicomFolderIO_default: DicomFolderIO = {
  list: (path: string): Promise<Result<VFSItem[]>> => vfsDispatcher.list(path),
  readBinary: (path: string): Promise<Result<Buffer>> => fileContent_getBinary(path),
};

/** How a folder's files are ordered into a stack. */
export type DicomSeriesOrder = 'filename' | 'unknown';

/** The voxel grid, from one header. */
export interface DicomGeometry {
  rows: number;
  columns: number;
  /** Row and column spacing in mm. */
  pixelSpacing?: [number, number];
  sliceThickness?: number;
  spacingBetweenSlices?: number;
}

/** What one folder is as a series. */
export interface DicomSeriesSummary {
  path: string;
  seriesInstanceUID?: string;
  studyInstanceUID?: string;
  modality: string;
  seriesDescription: string;
  seriesNumber?: number;
  /** DICOM files in the folder. */
  instances: number;
  /** Frames in the header read; one for a classic single-frame file. */
  frames: number;
  order: DicomSeriesOrder;
  geometry?: DicomGeometry;
  transferSyntax?: { uid: string; name?: string };
  /** Sum of the folder's DICOM file sizes. */
  bytes: number;
  /** The file whose header answered, first in stack order. */
  header: string;
  /** Files ordered for a stack, first to last. */
  files: string[];
  /** Annotation files found for the series' UID. */
  annotations: string[];
}

/** Options for a series summary. */
export interface DicomSeriesOptions {
  /** Where annotation folders live; `<root>/<SeriesInstanceUID>` is listed when given. */
  annotationRoot?: string;
}

/** A folder's DICOM files, ordered. */
export interface DicomFolderListing {
  files: Array<{ path: string; size: number }>;
  order: DicomSeriesOrder;
}

/** Headers kept by path. Bounded; the oldest entry leaves first. */
const HEADER_CACHE_LIMIT: number = 4096;
const headerCache: Map<string, DicomTagSet> = new Map<string, DicomTagSet>();

/**
 * Reads one file's header through the cache.
 *
 * @param path - The file's VFS path.
 * @param io - The folder reader.
 * @returns The tag set, or an error when the file could not be read or parsed.
 */
export async function dicomHeader_get(path: string, io: DicomFolderIO = dicomFolderIO_default): Promise<Result<DicomTagSet>> {
  const began: number = identityEpoch_get();
  const cached: DicomTagSet | undefined = identityCache_usable() ? headerCache.get(path) : undefined;
  if (cached !== undefined) return Ok(cached);
  const bytes: Result<Buffer> = await io.readBinary(path);
  if (!bytes.ok) return Err();
  const parsed: Result<DicomTagSet> = dicomTags_read(bytes.value);
  if (!parsed.ok) return Err();
  // Kept only for the identity the read was made as, while it is still the one connected.
  if (!identityCache_usable() || began !== identityEpoch_get()) return parsed;
  if (headerCache.size >= HEADER_CACHE_LIMIT) {
    const oldest: string | undefined = headerCache.keys().next().value;
    if (oldest !== undefined) headerCache.delete(oldest);
  }
  headerCache.set(path, parsed.value);
  return parsed;
}

/** How much of a file's start is read for its header alone: every tag before the pixels, in any file seen so far. */
export const DICOM_HEADER_PREFIX_BYTES: number = 2 * 1024 * 1024;

/**
 * Reads a DICOM file's header from the start of the file alone: the
 * download stops after {@link DICOM_HEADER_PREFIX_BYTES} and the parse at
 * the pixel data. A cine loop of hundreds of megabytes costs two.
 *
 * @param path - The file.
 * @returns The tags before the pixels, or an error when the prefix is not DICOM.
 */
export async function dicomHeaderPrefix_get(path: string): Promise<Result<DicomTagSet>> {
  const opened = await fileContent_getBinaryStream(path);
  if (!opened.ok) return Err();
  const stream: unknown = opened.value.stream;
  let prefix: Buffer;
  if (Buffer.isBuffer(stream)) {
    prefix = stream.subarray(0, DICOM_HEADER_PREFIX_BYTES);
  } else if (stream !== null && typeof stream === 'object' && Symbol.asyncIterator in stream) {
    const chunks: Buffer[] = [];
    let read: number = 0;
    for await (const chunk of stream as AsyncIterable<Buffer | Uint8Array | string>) {
      const piece: Buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      chunks.push(piece);
      read += piece.length;
      if (read >= DICOM_HEADER_PREFIX_BYTES) break;
    }
    // Leaving the loop early ends the download; say so to a stream that asks.
    (stream as { destroy?: () => void }).destroy?.();
    prefix = Buffer.concat(chunks).subarray(0, DICOM_HEADER_PREFIX_BYTES);
  } else {
    return Err();
  }
  return dicomTags_read(prefix, true);
}

/**
 * Forgets every cached header.
 */
export function dicomHeaderCache_clear(): void {
  headerCache.clear();
}

// A header is what one identity could read: at a change of identity every one goes.
identityChange_listen((): void => { headerCache.clear(); });

/**
 * A file of a folder.
 *
 * @example
 * ```ts
 * const file: NamedFile = { name: '1-a.dcm' };
 * ```
 */
export interface NamedFile {
  /** Its name. */
  name: string;
}

/**
 * A folder's DICOM files in stack order.
 *
 * @example
 * ```ts
 * const stack: DicomStack<VFSItem> = dicomStack_order(items);
 * ```
 */
export interface DicomStack<Item> {
  /** The files, ordered. */
  items: Item[];
  /** What the order is. */
  order: DicomSeriesOrder;
}

/**
 * Puts the DICOM files among a folder's files in stack order, and leaves out the rest.
 *
 * Order is `filename` when every file starts with a number and a dash
 * (oxidicom's `<InstanceNumber>-<SOPInstanceUID>.dcm`), sorted by that number;
 * otherwise `unknown`, sorted by name.
 *
 * @param items - The folder's files.
 * @returns The DICOM files, ordered, and what the order is.
 *
 * @example
 * ```ts
 * dicomStack_order([{ name: '2-b.dcm' }, { name: '1-a.dcm' }]).items[0]?.name; // '1-a.dcm'
 * ```
 */
export function dicomStack_order<Item extends NamedFile>(items: ReadonlyArray<Item>): DicomStack<Item> {
  const entries: Item[] = items.filter((item: Item): boolean => /\.dcm$/i.test(item.name));
  const numbered: boolean = entries.length > 0 && entries.every((item: Item): boolean => /^\d+-/.test(item.name));
  entries.sort((a: Item, b: Item): number =>
    numbered ? parseInt(a.name, 10) - parseInt(b.name, 10) || a.name.localeCompare(b.name) : a.name.localeCompare(b.name));
  return { items: entries, order: numbered ? 'filename' : 'unknown' };
}

/**
 * Lists a folder's DICOM files in stack order (`dicomStack_order`).
 *
 * @param folder - The folder's VFS path.
 * @param io - The folder reader.
 * @returns The ordered files with sizes, or an error when the folder cannot be listed.
 */
export async function dicomFolder_list(folder: string, io: DicomFolderIO = dicomFolderIO_default): Promise<Result<DicomFolderListing>> {
  const listing: Result<VFSItem[]> = await io.list(folder);
  if (!listing.ok) return Err();
  const base: string = folder.endsWith('/') ? folder.slice(0, -1) : folder;
  const stack: DicomStack<VFSItem> = dicomStack_order(listing.value.filter((item: VFSItem): boolean => item.type === 'file'));
  return Ok({
    files: stack.items.map((item: VFSItem): { path: string; size: number } => ({ path: `${base}/${item.name}`, size: item.size })),
    order: stack.order,
  });
}

/**
 * Picks at most `cap` files spread evenly across the stack, always keeping
 * the first and the last.
 *
 * @param files - The ordered files.
 * @param cap - The most to keep.
 * @returns The chosen files, in order.
 */
export function dicomFiles_sample<T>(files: T[], cap: number): T[] {
  if (cap <= 0) return [];
  if (files.length <= cap) return files;
  if (cap === 1) return [files[0]];
  const chosen: T[] = [];
  const step: number = (files.length - 1) / (cap - 1);
  for (let i = 0; i < cap; i++) chosen.push(files[Math.round(i * step)]);
  return chosen;
}

/**
 * Summarizes a folder as a series from its listing and one header.
 *
 * @param folder - The folder's VFS path.
 * @param options - Where to look for annotations.
 * @param io - The folder reader.
 * @returns The summary; an error when the folder cannot be listed, holds no
 *   DICOM files, or its first file cannot be read.
 */
export async function dicomSeries_summarize(
  folder: string,
  options: DicomSeriesOptions = {},
  io: DicomFolderIO = dicomFolderIO_default,
): Promise<Result<DicomSeriesSummary>> {
  const listed: Result<DicomFolderListing> = await dicomFolder_list(folder, io);
  if (!listed.ok || listed.value.files.length === 0) return Err();
  const files: Array<{ path: string; size: number }> = listed.value.files;
  const header: Result<DicomTagSet> = await dicomHeader_get(files[0].path, io);
  if (!header.ok) return Err();
  const summary: DicomSeriesSummary = seriesSummary_build(folder, listed.value, header.value);

  const seriesInstanceUID: string | undefined = summary.seriesInstanceUID;
  if (options.annotationRoot !== undefined && seriesInstanceUID !== undefined) {
    const found: string[] | null = await seriesAnnotations_list(options.annotationRoot, seriesInstanceUID, io);
    if (found !== null) summary.annotations = found;
  }
  return Ok(summary);
}

/**
 * A series summary from its listing and its first file's header, before
 * any annotations are looked for: what the header does not say is left
 * out, or defaulted (modality OT, no description, one frame).
 *
 * @param folder - The folder's VFS path.
 * @param listing - The folder's DICOM files in stack order; at least one.
 * @param header - The first file's header.
 * @returns The summary, its annotations empty.
 */
function seriesSummary_build(folder: string, listing: DicomFolderListing, header: DicomTagSet): DicomSeriesSummary {
  const files: DicomFolderListing['files'] = listing.files;
  const tags: DicomTag[] = header.tags;
  const seriesInstanceUID: string | undefined = tagText_find(tags, 'SeriesInstanceUID');
  return {
    path: folder,
    ...(seriesInstanceUID !== undefined ? { seriesInstanceUID } : {}),
    ...(tagText_find(tags, 'StudyInstanceUID') !== undefined ? { studyInstanceUID: tagText_find(tags, 'StudyInstanceUID') } : {}),
    modality: tagText_find(tags, 'Modality') ?? 'OT',
    seriesDescription: tagText_find(tags, 'SeriesDescription') ?? '',
    ...(tagNumber_find(tags, 'SeriesNumber') !== undefined ? { seriesNumber: tagNumber_find(tags, 'SeriesNumber') } : {}),
    instances: files.length,
    frames: tagNumber_find(tags, 'NumberOfFrames') ?? 1,
    order: listing.order,
    ...(geometry_extract(tags) !== undefined ? { geometry: geometry_extract(tags) } : {}),
    ...transferSyntaxField_build(header.transferSyntaxUID),
    bytes: files.reduce((total: number, file: { size: number }): number => total + file.size, 0),
    header: files[0].path,
    files: files.map((file: { path: string }): string => file.path),
    annotations: [],
  };
}

/**
 * A summary's transfer syntax field: its UID, and its name when the
 * dictionary has one; nothing when the header carries no file meta.
 *
 * @param uid - The header's transfer syntax UID, if any.
 * @returns The field to spread into a summary, or an empty object.
 */
function transferSyntaxField_build(uid: string | undefined): Pick<DicomSeriesSummary, 'transferSyntax'> {
  if (uid === undefined) return {};
  return {
    transferSyntax: {
      uid,
      ...(TRANSFER_SYNTAX_NAMES[uid] !== undefined ? { name: TRANSFER_SYNTAX_NAMES[uid] } : {}),
    },
  };
}

/**
 * A series' annotation files, under a folder named by its UID below the
 * annotation root.
 *
 * Most series have no annotations, and the folder that would hold them
 * does not exist. Asking is how we find out — so the listing's failure is
 * an ANSWER here, not a fault: left on the stack it made a perfectly good
 * `dcm series` readout exit non-zero, which stopped any manifest that read
 * a header.
 *
 * @param annotationRoot - Where annotations are kept, with or without a trailing slash.
 * @param seriesInstanceUID - The series.
 * @param io - The folder reader.
 * @returns The files' paths, sorted, or null when the folder could not be listed.
 */
async function seriesAnnotations_list(annotationRoot: string, seriesInstanceUID: string, io: DicomFolderIO): Promise<string[] | null> {
  const root: string = annotationRoot.endsWith('/') ? annotationRoot.slice(0, -1) : annotationRoot;
  const mark: number = errorStack.checkpoint_mark();
  const found: Result<VFSItem[]> = await io.list(`${root}/${seriesInstanceUID}`);
  if (!found.ok) {
    errorStack.checkpoint_drain(mark);
    return null;
  }
  return found.value
    .filter((item: VFSItem): boolean => item.type === 'file')
    .map((item: VFSItem): string => `${root}/${seriesInstanceUID}/${item.name}`)
    .sort();
}

/**
 * A tag's text, or nothing when absent or empty.
 */
function tagText_find(tags: DicomTag[], name: string): string | undefined {
  const tag: DicomTag | undefined = dicomTag_find(tags, name);
  return tag === undefined || tag.value === '' ? undefined : tag.value;
}

/**
 * A tag's first value as a number, or nothing when absent or not numeric.
 */
function tagNumber_find(tags: DicomTag[], name: string): number | undefined {
  const text: string | undefined = tagText_find(tags, name);
  if (text === undefined) return undefined;
  const parsed: number = Number(text.split('\\')[0]);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * The voxel grid from a header, when it has one.
 */
function geometry_extract(tags: DicomTag[]): DicomGeometry | undefined {
  const rows: number | undefined = tagNumber_find(tags, 'Rows');
  const columns: number | undefined = tagNumber_find(tags, 'Columns');
  if (rows === undefined || columns === undefined) return undefined;
  const geometry: DicomGeometry = { rows, columns };
  const spacing: string | undefined = tagText_find(tags, 'PixelSpacing');
  if (spacing !== undefined) {
    const parts: number[] = spacing.split('\\').map(Number);
    if (parts.length === 2 && parts.every(Number.isFinite)) geometry.pixelSpacing = [parts[0], parts[1]];
  }
  const thickness: number | undefined = tagNumber_find(tags, 'SliceThickness');
  if (thickness !== undefined) geometry.sliceThickness = thickness;
  const between: number | undefined = tagNumber_find(tags, 'SpacingBetweenSlices');
  if (between !== undefined) geometry.spacingBetweenSlices = between;
  return geometry;
}
