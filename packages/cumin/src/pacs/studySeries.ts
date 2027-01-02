/**
 * @file The series of one imaging study, asked of CUBE when the study is opened.
 *
 * The study index keeps a study's facts and only the ids of its series. This
 * asks for the series themselves, in one request, so a study that has since
 * been removed from CUBE is found gone.
 *
 * Key components:
 * - StudySeries: one series.
 * - studySeries_fetch: the series of a study.
 *
 * Typical usage:
 * ```ts
 * const series: StudySeries[] = await studySeries_fetch('1.2.840.1', 'SITE');
 * ```
 *
 * Dependencies: the connected CUBE client.
 */
import { itemData_get, shape_build, type Client, type Shape } from '../chrisapi/adapter.js';
import { chrisConnection } from '../connect/chrisConnection.js';

/** The most series asked for at once; a study with more is refused rather than shown in part. */
const STUDY_SERIES_MAX: number = 1000;

/** How oxidicom names a series' folder: the series number first. */
const SERIES_NUMBER_PATTERN: RegExp = /^(\d+)-/;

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
  const numbered: RegExpExecArray | null = SERIES_NUMBER_PATTERN.exec(folder.slice(folder.lastIndexOf('/') + 1));
  return {
    seriesUID: record.SeriesInstanceUID ?? '', number: numbered === null ? null : Number(numbered[1]),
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
