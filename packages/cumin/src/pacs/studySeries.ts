/**
 * @file The series of one imaging study, asked of CUBE when the study is opened.
 *
 * The study index keeps a study's facts and only the ids of its series. This
 * asks for the series themselves, in one request, so a study that has since
 * been removed from CUBE is found gone.
 *
 * CUBE takes some milliseconds for each file it lists, and a study may have
 * thousands. So a series' files are listed when it is to be shown, and until
 * then it is asked only how many there are and which is in the middle.
 *
 * Key components:
 * - StudySeries: one series.
 * - studySeries_fetch: the series of a study.
 * - seriesPeek_fetch: how many files a series has, and its middle one.
 * - seriesFiles_fetch: every file of a series.
 *
 * Typical usage:
 * ```ts
 * const series: StudySeries[] = await studySeries_fetch('1.2.840.1', 'SITE');
 * ```
 *
 * Dependencies: the connected CUBE client.
 *
 * @module
 */
import { itemData_get, shape_build, type Client, type Shape } from '../chrisapi/adapter.js';
import { chrisConnection } from '../connect/chrisConnection.js';
import { pacsFileId_note } from './fileIds.js';

/** The most series asked for at once; a study with more is refused rather than shown in part. */
const STUDY_SERIES_MAX: number = 1000;

/** How many files one answer carries. */
const SERIES_FILES_PAGE: number = 500;

/** How many answers are waited for at once. */
const SERIES_PAGES_AT_ONCE: number = 4;

/** A file record of CUBE's. */
interface FileDetail {
  /** CUBE's id for it. */
  ['id']: number;
  /** Its path, unrooted. */
  ['fname']: string;
  /** Its size in bytes. */
  ['fsize']?: number | null;
}

/** What a file record must look like. */
const FILE_DETAIL_SHAPE: Shape<FileDetail> = shape_build<FileDetail>('a PACS file')(['id', 'number'], ['fname', 'string'], ['fsize', 'number?|null']);

/**
 * One file of a series.
 *
 * @example
 * ```ts
 * const bytes: number = file.size;
 * ```
 */
export interface SeriesFile {
  /** Its absolute ChRIS path. */
  readonly path: string;
  /** Its size in bytes, or 0 when CUBE does not say. */
  readonly size: number;
}

/** How oxidicom names a series' folder: the series number first. */
const SERIES_NUMBER_PATTERN: RegExp = /^(\d+)-/;

/**
 * A series' number in its study, read from its folder's name.
 *
 * @param leaf - The last part of the folder's path.
 * @returns The number, or null when the name has none.
 *
 * @example
 * ```ts
 * seriesNumber_parse('00003-T1-abcdef0'); // 3
 * ```
 */
export function seriesNumber_parse(leaf: string): number | null {
  const numbered: RegExpExecArray | null = SERIES_NUMBER_PATTERN.exec(leaf);
  return numbered === null ? null : Number(numbered[1]);
}

/** A series record of CUBE's, as far as opening it needs. */
interface SeriesDetail {
  /** When it was registered. */
  ['creation_date']: string;
  /** Where its files are. */
  ['folder_path']?: string | null;
  /** Its instance UID. */
  ['SeriesInstanceUID']?: string | null;
  /** Its description. */
  ['SeriesDescription']?: string | null;
  /** The protocol it was made with. */
  ['ProtocolName']?: string | null;
  /** The modality. */
  ['Modality']?: string | null;
}

/** What a series record must look like. */
const SERIES_DETAIL_SHAPE: Shape<SeriesDetail> = shape_build<SeriesDetail>('a PACS series')(
  ['creation_date', 'string'], ['folder_path', 'string?|null'], ['SeriesInstanceUID', 'string?|null'],
  ['SeriesDescription', 'string?|null'], ['ProtocolName', 'string?|null'], ['Modality', 'string?|null'],
);

/**
 * One series of a study.
 *
 * @example
 * ```ts
 * const shown: string = series.description;
 * ```
 */
export interface StudySeries {
  /** Its instance UID. */
  readonly seriesUID: string;
  /** Its number in the study, read from its folder's name; null when the name has none. */
  readonly number: number | null;
  /** Its description, or empty. */
  readonly description: string;
  /** The protocol it was made with, or empty. */
  readonly protocol: string;
  /** Its modality, or empty. */
  readonly modality: string;
  /** The folder its files are in, as an absolute ChRIS path. */
  readonly folder: string;
  /** When CUBE registered it, as an ISO timestamp. */
  readonly registeredAt: string;
}

/**
 * Turns one record of CUBE's into a series.
 *
 * @param record - The record.
 * @returns The series, or null when it names no folder.
 */
function studySeries_build(record: SeriesDetail): StudySeries | null {
  const folder: string = (record.folder_path ?? '').replace(/^\/+|\/+$/g, '');
  if (folder === '') return null;
  return {
    seriesUID: record.SeriesInstanceUID ?? '', number: seriesNumber_parse(folder.slice(folder.lastIndexOf('/') + 1)),
    description: record.SeriesDescription ?? '', protocol: record.ProtocolName ?? '', modality: record.Modality ?? '',
    folder: `/${folder}`, registeredAt: record.creation_date,
  };
}

/**
 * The series of a study, in the order of their numbers.
 *
 * @param studyUID - The study's instance UID.
 * @param pacs - The PACS it came from.
 * @returns Its series; none when CUBE no longer has the study.
 * @throws {Error} When nobody is connected, CUBE does not answer, or it lists fewer series than it counts.
 *
 * @example
 * ```ts
 * const series: StudySeries[] = await studySeries_fetch('1.2.840.1', 'SITE');
 * ```
 */
export async function studySeries_fetch(studyUID: string, pacs: string): Promise<StudySeries[]> {
  const client: Client | null = await chrisConnection.client_get();
  if (client === null) throw new Error('not connected to ChRIS');
  const page: Awaited<ReturnType<Client['getPACSSeriesList']>> = await client.getPACSSeriesList({
    ['StudyInstanceUID']: studyUID, ['pacs_identifier']: pacs, limit: STUDY_SERIES_MAX, offset: 0,
  });
  const items = page.getItems() ?? [];
  if (items.length < page.totalCount) throw new Error(`CUBE counts ${String(page.totalCount)} series in this study and listed ${String(items.length)}`);
  const series: StudySeries[] = [];
  for (const item of items) {
    const record: SeriesDetail | null = itemData_get(item, SERIES_DETAIL_SHAPE);
    const one: StudySeries | null = record === null ? null : studySeries_build(record);
    if (one !== null) series.push(one);
  }
  return series.sort((a: StudySeries, b: StudySeries): number =>
    (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER) || a.folder.localeCompare(b.folder));
}

/** Part of a series' files, as CUBE answered. */
interface FilesPage {
  /** The files. */
  readonly files: SeriesFile[];
  /** How many CUBE counts in the series. */
  readonly total: number;
}

/**
 * Asks CUBE for part of a series' files. They come by path, the last first.
 *
 * @param folder - The series' folder, as an absolute ChRIS path.
 * @param offset - How many files to pass over.
 * @param limit - How many to ask for.
 * @returns The files, and how many CUBE counts.
 * @throws {Error} When nobody is connected or CUBE does not answer.
 */
async function filesPage_fetch(folder: string, offset: number, limit: number): Promise<FilesPage> {
  const client: Client | null = await chrisConnection.client_get();
  if (client === null) throw new Error('not connected to ChRIS');
  const page: Awaited<ReturnType<Client['getPACSFiles']>> = await client.getPACSFiles({ fname: `${folder.replace(/^\/+|\/+$/g, '')}/`, limit, offset });
  const files: SeriesFile[] = [];
  for (const item of page.getItems() ?? []) {
    const record: FileDetail | null = itemData_get(item, FILE_DETAIL_SHAPE);
    if (record === null) continue;
    const path: string = `/${record.fname.replace(/^\/+/, '')}`;
    pacsFileId_note(path, record.id);
    files.push({ path, size: record.fsize ?? 0 });
  }
  return { files, total: Math.max(page.totalCount, 0) };
}

/**
 * What a series is at a glance.
 *
 * @example
 * ```ts
 * const shown: string | null = peek.middle;
 * ```
 */
export interface SeriesPeek {
  /** How many files it has. */
  readonly count: number;
  /** The path of the middle one by name, or null when it has none. */
  readonly middle: string | null;
}

/**
 * How many files a series has, and which is in the middle.
 *
 * @param folder - The series' folder, as an absolute ChRIS path.
 * @returns The count and the middle file.
 * @throws {Error} When nobody is connected or CUBE does not answer.
 *
 * @example
 * ```ts
 * const peek: SeriesPeek = await seriesPeek_fetch('/SERVICES/PACS/SITE/patient/study/00001-T1-abcdef0');
 * ```
 */
export async function seriesPeek_fetch(folder: string): Promise<SeriesPeek> {
  const first: FilesPage = await filesPage_fetch(folder, 0, 1);
  const middle: FilesPage = first.total < 3 ? first : await filesPage_fetch(folder, Math.floor(first.total / 2), 1);
  return { count: first.total, middle: middle.files[0]?.path ?? null };
}

/**
 * Every file of a series, in no order that means anything.
 *
 * CUBE orders files by their path, which no two share, so its pages neither
 * repeat nor miss one, and those after the first are asked for together.
 *
 * @param folder - The series' folder, as an absolute ChRIS path.
 * @returns Its files.
 * @throws {Error} When nobody is connected, CUBE does not answer, or it lists fewer files than it counts.
 *
 * @example
 * ```ts
 * const files: SeriesFile[] = await seriesFiles_fetch('/SERVICES/PACS/SITE/patient/study/00001-T1-abcdef0');
 * ```
 */
export async function seriesFiles_fetch(folder: string): Promise<SeriesFile[]> {
  const first: FilesPage = await filesPage_fetch(folder, 0, SERIES_FILES_PAGE);
  const files: SeriesFile[] = [...first.files];
  for (let begun: number = SERIES_FILES_PAGE; begun < first.total; begun += SERIES_FILES_PAGE * SERIES_PAGES_AT_ONCE) {
    const offsets: number[] = Array.from({ length: SERIES_PAGES_AT_ONCE }, (_: unknown, at: number): number => begun + at * SERIES_FILES_PAGE)
      .filter((offset: number): boolean => offset < first.total);
    const pages: FilesPage[] = await Promise.all(offsets.map((offset: number): Promise<FilesPage> => filesPage_fetch(folder, offset, SERIES_FILES_PAGE)));
    files.push(...pages.flatMap((page: FilesPage): SeriesFile[] => page.files));
  }
  if (files.length < first.total) throw new Error(`CUBE counts ${String(first.total)} files in this series and listed ${String(files.length)}`);
  return files;
}
