/**
 * @file Filling the study index from CUBE's PACS series.
 *
 * CUBE sorts its series by PACS and patient alone, and leaves those of one
 * patient in no fixed order: read page after page, it repeats some series and
 * never lists others, however often it is asked. So nothing here is paged.
 * The walk goes by windows of the time CUBE registered a series, each small
 * enough to be answered whole, and one that is not is split. The latest
 * window comes first, so a list is useful as soon as it is in.
 *
 * The walk begins when somebody first asks for the list and not at sign-in,
 * since a CUBE of a hundred thousand series takes minutes to walk.
 *
 * Key components:
 * - studyIndex_ensure: the index restored, topped up, and its walk going on behind.
 * - studyWalk_settle: waits for the walk.
 * - seriesPage_fetch: the series of one window.
 *
 * Typical usage:
 * ```ts
 * const ready: Result<StudyIndexState> = await studyIndex_ensure(identity);
 * ```
 *
 * Dependencies: the connected CUBE client; the study index and its file.
 *
 * @module
 */
import { studyIndex_get, type SeriesRow, type StudyIndex } from '../cache/studyIndex.js';
import { studyCheckpoint_restore, studyCheckpoint_save } from '../cache/studyIndexCheckpoint.js';
import { itemData_get, shape_build, type Client, type Shape } from '../chrisapi/adapter.js';
import { way_give } from '../chrisapi/giveWay.js';
import { chrisConnection } from '../connect/chrisConnection.js';
import { identityChange_listen, identityScope_fork } from '../connect/identityEpoch.js';
import { errorStack } from '../error/errorStack.js';
import { Err, Ok, type Result } from '../utils/result.js';

/** The most series a window may hold: what is asked for at once. */
export const STUDY_WALK_PAGE: number = 500;

/** How full the walk aims to make a window: short of the most, so that few need splitting. */
const WINDOW_FULL_AIM: number = 0.6;

/** The most a window may widen, and the least it may narrow, from one to the next. */
const WINDOW_STEP_MAX: number = 4;

/** Milliseconds in a day. */
const DAY_MS: number = 24 * 60 * 60 * 1000;

/** How wide the first window is. */
const WINDOW_FIRST_MS: number = 7 * DAY_MS;

/**
 * How far before the latest series held a top-up begins. CUBE dates a series
 * when it begins to register it and shows it when it has finished, so one
 * dated earlier can appear later.
 */
const TOPUP_OVERLAP_MS: number = 15 * 60 * 1000;

/** A series record of CUBE's, as far as a study needs it. */
interface SeriesRecord {
  /** CUBE's id. */
  ['id']: number;
  /** When it was registered. */
  ['creation_date']: string;
  /** Where its files are. */
  ['folder_path']?: string | null;
  /** The PACS it came from. */
  ['pacs_identifier']?: string | null;
  /** The patient's identifier. */
  ['PatientID']?: string | null;
  /** The patient's name. */
  ['PatientName']?: string | null;
  /** The patient's birth date. */
  ['PatientBirthDate']?: string | null;
  /** The patient's sex. */
  ['PatientSex']?: string | null;
  /** The study's date. */
  ['StudyDate']?: string | null;
  /** The study's instance UID. */
  ['StudyInstanceUID']?: string | null;
  /** The study's description. */
  ['StudyDescription']?: string | null;
  /** The accession number. */
  ['AccessionNumber']?: string | null;
  /** The modality. */
  ['Modality']?: string | null;
  /** The series' instance UID. */
  ['SeriesInstanceUID']?: string | null;
  /** The series' description. */
  ['SeriesDescription']?: string | null;
  /** The protocol it was made with. */
  ['ProtocolName']?: string | null;
}

/** What a series record must look like. */
const SERIES_RECORD_SHAPE: Shape<SeriesRecord> = shape_build<SeriesRecord>('a PACS series')(
  ['id', 'number'], ['creation_date', 'string'], ['folder_path', 'string?|null'], ['pacs_identifier', 'string?|null'],
  ['PatientID', 'string?|null'], ['PatientName', 'string?|null'], ['PatientBirthDate', 'string?|null'], ['PatientSex', 'string?|null'],
  ['StudyDate', 'string?|null'], ['StudyInstanceUID', 'string?|null'], ['StudyDescription', 'string?|null'],
  ['AccessionNumber', 'string?|null'], ['Modality', 'string?|null'],
  ['SeriesInstanceUID', 'string?|null'], ['SeriesDescription', 'string?|null'], ['ProtocolName', 'string?|null'],
);

/**
 * A span of registration times, both ends included; an end left out is open.
 *
 * @example
 * ```ts
 * const week: SeriesWindow = { from: '2026-12-25T00:00:00Z' };
 * ```
 */
export interface SeriesWindow {
  /** The earliest registration time. */
  readonly from?: string;
  /** The latest registration time. */
  readonly until?: string;
}

/**
 * CUBE's answer for a window.
 *
 * @example
 * ```ts
 * const whole: boolean = page.read >= page.total;
 * ```
 */
export interface SeriesPage {
  /** The series that name a study. */
  readonly rows: ReadonlyArray<SeriesRow>;
  /** How many records it gave, those that name no study included. */
  readonly read: number;
  /** How many series CUBE counts in the window. */
  readonly total: number;
}

/**
 * How much of CUBE the index holds.
 *
 * @example
 * ```ts
 * const state: StudyIndexState = studyIndexState_get();
 * ```
 */
export interface StudyIndexState {
  /** Whether everything CUBE holds has been read. */
  readonly complete: boolean;
  /** How far back it reaches, or null before the first window. */
  readonly floor: string | null;
  /** Series read. */
  readonly seriesHeld: number;
  /** Why the walk stopped short, or null. */
  readonly failure: string | null;
}

/**
 * A field of a record, empty when CUBE leaves it out.
 *
 * @param text - The field.
 * @returns Its text.
 */
function text_read(text: string | null | undefined): string {
  return text ?? '';
}

/**
 * Turns one record of CUBE's into a row.
 *
 * @param record - The record.
 * @returns The row, or null when it names no study or no folder.
 */
function seriesRow_build(record: SeriesRecord): SeriesRow | null {
  const studyUID: string = text_read(record.StudyInstanceUID).trim();
  const folder: string = text_read(record.folder_path).replace(/^\/+|\/+$/g, '');
  if (studyUID === '' || folder === '') return null;
  return {
    seriesId: record.id, registeredAt: record.creation_date, studyUID, folder: `/${folder}`,
    pacs: text_read(record.pacs_identifier), patientId: text_read(record.PatientID), patientName: text_read(record.PatientName),
    birthDate: text_read(record.PatientBirthDate), sex: text_read(record.PatientSex), date: text_read(record.StudyDate),
    description: text_read(record.StudyDescription), accession: text_read(record.AccessionNumber), modality: text_read(record.Modality),
    seriesUID: text_read(record.SeriesInstanceUID), seriesDescription: text_read(record.SeriesDescription), protocol: text_read(record.ProtocolName),
  };
}

/**
 * Asks CUBE for the series registered in a window, from the first.
 *
 * @param window - The window.
 * @param limit - How many to ask for.
 * @returns The answer.
 * @throws {Error} When nobody is connected or CUBE does not answer.
 *
 * @example
 * ```ts
 * const page: SeriesPage = await seriesPage_fetch({ from: '2026-12-25T00:00:00Z' }, 500);
 * ```
 */
export async function seriesPage_fetch(window: SeriesWindow, limit: number): Promise<SeriesPage> {
  const client: Client | null = await chrisConnection.client_get();
  if (client === null) throw new Error('not connected to ChRIS');
  const page: Awaited<ReturnType<Client['getPACSSeriesList']>> = await client.getPACSSeriesList({
    ...(window.from === undefined ? {} : { ['min_creation_date']: window.from }),
    ...(window.until === undefined ? {} : { ['max_creation_date']: window.until }),
    limit, offset: 0,
  });
  const items = page.getItems() ?? [];
  const rows: SeriesRow[] = [];
  for (const item of items) {
    const record: SeriesRecord | null = itemData_get(item, SERIES_RECORD_SHAPE);
    const row: SeriesRow | null = record === null ? null : seriesRow_build(record);
    if (row !== null) rows.push(row);
  }
  return { rows, read: items.length, total: Math.max(page.totalCount, 0) };
}

/** What reading a window came to. */
interface WindowRead {
  /** Series the index did not hold. */
  readonly added: number;
  /** Series CUBE counts in the window. */
  readonly total: number;
}

/**
 * Reads every series of a window into the index, in halves when there are
 * more than one answer carries.
 *
 * @param index - The index to fill.
 * @param window - The window; one that may need splitting names where it begins.
 * @returns What it came to.
 * @throws {Error} When CUBE does not answer, or lists fewer series than it counts.
 */
async function window_read(index: StudyIndex, window: SeriesWindow): Promise<WindowRead> {
  const page: SeriesPage = await seriesPage_fetch(window, STUDY_WALK_PAGE);
  let added: number = 0;
  for (const row of page.rows) {
    if (index.series_note(row)) added += 1;
  }
  if (page.read >= page.total) return { added, total: page.total };
  const from: number = Date.parse(window.from ?? '');
  const middle: number = Math.floor((from + (window.until === undefined ? Date.now() : Date.parse(window.until))) / 2);
  if (page.total <= STUDY_WALK_PAGE || !(middle > from)) {
    throw new Error(`CUBE counts ${String(page.total)} series in a window and listed ${String(page.read)}`);
  }
  const split: string = new Date(middle).toISOString();
  // The later half first, so that what is read stays the latest. One registered at the split is in both, and is noted once.
  const later: WindowRead = await window_read(index, { ...window, from: split });
  const earlier: WindowRead = await window_read(index, { ...window, until: split });
  return { added: added + later.added + earlier.added, total: page.total };
}

/**
 * How wide to make the next window, from how full the last one was.
 *
 * @param width - How wide the last was, in milliseconds.
 * @param total - How many series it held.
 * @returns The width, in milliseconds.
 */
function windowWidth_derive(width: number, total: number): number {
  const factor: number = (STUDY_WALK_PAGE * WINDOW_FULL_AIM) / Math.max(total, 1);
  return Math.round(width * Math.min(Math.max(factor, 1 / WINDOW_STEP_MAX), WINDOW_STEP_MAX));
}

/** The walk going on behind, for the identity connected, or null. */
let walking: Promise<void> | null = null;

/** Why the last walk stopped short, or null. */
let failureLast: string | null = null;

/** The identity whose file has been looked for, or null. */
let restoredFor: string | null = null;

/** The index being made ready, shared by all who ask meanwhile, or null. */
let preparing: Promise<Result<StudyIndexState>> | null = null;

identityChange_listen((): void => {
  preparing = null;
  walking = null;
  failureLast = null;
  restoredFor = null;
});

/**
 * Walks back from where the index ends until nothing older is left, saving after each window.
 *
 * @param identity - Whose index it is.
 * @param index - The index.
 * @param windows - How many windows to read, when not all.
 */
async function windows_walk(identity: string, index: StudyIndex, windows: number = Number.POSITIVE_INFINITY): Promise<void> {
  let width: number = WINDOW_FIRST_MS;
  let sparse: boolean = true;
  for (let read: number = 0; read < windows && !index.complete_is(); read += 1) {
    // The first window is what the person waits for; the older ones are not.
    if (read > 0 || index.floor_get() !== null) await way_give();
    const floor: string | null = index.floor_get();
    const until: SeriesWindow = floor === null ? {} : { until: floor };
    // What is left is counted when the last window held little: a walk among many series is not near its end.
    const last: boolean = sparse && (await seriesPage_fetch(until, 1)).total <= STUDY_WALK_PAGE;
    const from: string = new Date((floor === null ? Date.now() : Date.parse(floor)) - width).toISOString();
    const came: WindowRead = await window_read(index, last ? until : { ...until, from });
    index.floor_set(from, last);
    sparse = came.total < STUDY_WALK_PAGE / WINDOW_STEP_MAX;
    width = windowWidth_derive(width, came.total);
    await studyCheckpoint_save(identity);
  }
}

/**
 * Begins the walk behind, unless it is going on or over.
 *
 * @param identity - Whose index it is.
 * @param index - The index.
 */
function walk_begin(identity: string, index: StudyIndex): void {
  if (walking !== null || index.complete_is()) return;
  failureLast = null;
  const walk: Promise<void> = identityScope_fork((): Promise<void> => windows_walk(identity, index))
    .catch((error: unknown): void => { if (walking === walk) failureLast = error instanceof Error ? error.message : String(error); })
    .finally((): void => { if (walking === walk) walking = null; });
  walking = walk;
}

/**
 * Makes the study index ready to list from: restored from disk, topped up
 * with what arrived since, and its walk of older studies going on behind.
 *
 * A first call ever waits for the latest window alone.
 *
 * @param identity - The identity connected, as `user@cube`.
 * @returns How much the index holds, or Err with the reason on the stack.
 *
 * @example
 * ```ts
 * const ready: Result<StudyIndexState> = await studyIndex_ensure('ann@https://cube/api/v1/');
 * ```
 */
export function studyIndex_ensure(identity: string): Promise<Result<StudyIndexState>> {
  if (preparing !== null) return preparing;
  const begun: Promise<Result<StudyIndexState>> = index_prepare(identity).finally((): void => { if (preparing === begun) preparing = null; });
  preparing = begun;
  return begun;
}

/**
 * Restores the index, tops it up, and begins its walk.
 *
 * @param identity - Whose index it is.
 * @returns How much it holds, or Err with the reason on the stack.
 */
async function index_prepare(identity: string): Promise<Result<StudyIndexState>> {
  const index: StudyIndex = studyIndex_get();
  try {
    if (restoredFor !== identity) {
      await studyCheckpoint_restore(identity);
      restoredFor = identity;
    }
    const newest: string | null = index.newest_get();
    if (index.floor_get() === null) {
      if (walking === null) await windows_walk(identity, index, 1);
    } else {
      const since: string | null = newest ?? index.floor_get();
      const from: string = new Date(Date.parse(since ?? '') - TOPUP_OVERLAP_MS).toISOString();
      const came: WindowRead = await window_read(index, { from });
      if (came.added > 0) await studyCheckpoint_save(identity);
    }
  } catch (error: unknown) {
    errorStack.stack_push('error', `studies: ${error instanceof Error ? error.message : String(error)}`);
    return Err();
  }
  walk_begin(identity, index);
  return Ok(studyIndexState_get());
}

/**
 * How much of CUBE the index holds now.
 *
 * @returns The state.
 *
 * @example
 * ```ts
 * studyIndexState_get().complete;
 * ```
 */
export function studyIndexState_get(): StudyIndexState {
  const index: StudyIndex = studyIndex_get();
  return { complete: index.complete_is(), floor: index.floor_get(), seriesHeld: index.series_count(), failure: failureLast };
}

/**
 * Waits for the walk going on behind, if there is one.
 *
 * @returns When it has ended, whichever way.
 *
 * @example
 * ```ts
 * await studyWalk_settle();
 * ```
 */
export async function studyWalk_settle(): Promise<void> {
  await walking;
}
