/**
 * @file The study index on disk, so that the walk of CUBE is paid for once.
 *
 * One file for each identity, readable by its owner alone (0600, in a 0700
 * folder) and replaced whole: it names patients. The walk saves after each
 * window it reads, so nothing needs watching and a session that ends, or
 * changes identity, loses a window at most.
 *
 * Key components:
 * - studyCheckpointPath_get: where an identity's file is.
 * - studyCheckpoint_restore: reads it into the index.
 * - studyCheckpoint_save: writes it.
 *
 * Typical usage:
 * ```ts
 * await studyCheckpoint_restore(identity);
 * await studyCheckpoint_save(identity);
 * ```
 *
 * Dependencies: fond's XDG folders; the query index's checkpoint, whose writer and reader it shares.
 *
 * @module
 */
import { createHash } from 'crypto';
import { join } from 'path';

import { xdgDir_resolve } from '@fnndsc/fond';

import { checkpoint_text, snapshot_write } from './queryIndexCheckpoint';
import { studyIndex_get, type SeriesEntry, type StudyEntry, type StudyIndexSnapshot } from './studyIndex';
import { identityCache_usable, identityEpoch_get } from '../connect/identityEpoch';

/** The file's format; a file of another is not read. */
const STUDY_INDEX_SCHEMA: number = 2;

/** The file: the index, and whose it is. */
interface StudyCheckpointFile extends StudyIndexSnapshot {
  /** The file's format. */
  readonly schemaVersion: number;
  /** The identity whose index it is. */
  readonly identity: string;
}

/** The text fields every study has. */
const STUDY_TEXTS: ReadonlyArray<keyof StudyEntry> = [
  'pacs', 'studyUID', 'patientId', 'patientName', 'birthDate', 'sex', 'date', 'description', 'accession', 'folder', 'registeredAt',
];

/** The text fields every series has. */
const SERIES_TEXTS: ReadonlyArray<keyof SeriesEntry> = ['uid', 'description', 'protocol', 'modality', 'leaf'];

/**
 * Whether a value read back is a series.
 *
 * @param value - The value.
 * @returns True when it has all of a series' fields.
 */
function series_check(value: unknown): value is SeriesEntry {
  if (typeof value !== 'object' || value === null) return false;
  const series: Partial<SeriesEntry> = value;
  return typeof series.id === 'number' && SERIES_TEXTS.every((name: keyof SeriesEntry): boolean => typeof series[name] === 'string');
}

/**
 * Whether a value read back is a study.
 *
 * @param value - The value.
 * @returns True when it has all of a study's fields.
 */
function study_check(value: unknown): value is StudyEntry {
  if (typeof value !== 'object' || value === null) return false;
  const study: Partial<StudyEntry> = value;
  return STUDY_TEXTS.every((name: keyof StudyEntry): boolean => typeof study[name] === 'string')
    && Array.isArray(study.modalities) && study.modalities.every((one: unknown): boolean => typeof one === 'string')
    && Array.isArray(study.series) && study.series.every(series_check);
}

/**
 * Whether a value read back is this identity's index, whole.
 *
 * @param value - The value.
 * @param identity - The identity.
 * @returns True when it can be taken into the index.
 */
function file_check(value: unknown, identity: string): value is StudyCheckpointFile {
  if (typeof value !== 'object' || value === null) return false;
  const file: Partial<StudyCheckpointFile> = value;
  return file.schemaVersion === STUDY_INDEX_SCHEMA && file.identity === identity && typeof file.complete === 'boolean'
    && (file.floor === null || (typeof file.floor === 'string' && !Number.isNaN(Date.parse(file.floor))))
    && Array.isArray(file.studies) && file.studies.every(study_check);
}

/**
 * Where an identity's study index is kept. The name does not say whose it is.
 *
 * @param identity - The identity, as `user@cube`.
 * @param root - The folder, when not the session's own cache.
 * @returns The path.
 *
 * @example
 * ```ts
 * studyCheckpointPath_get('ann@https://cube/api/v1/', '/tmp/x'); // '/tmp/x/pacs-studies-…-v2.json'
 * ```
 */
export function studyCheckpointPath_get(identity: string, root: string = join(xdgDir_resolve('cache'), 'chell', 'vfs')): string {
  const key: string = createHash('sha256').update(identity).digest('hex').slice(0, 16);
  return join(root, `pacs-studies-${key}-v${String(STUDY_INDEX_SCHEMA)}.json`);
}

/**
 * Reads an identity's study index from disk into the session's.
 *
 * A file that is missing, damaged or another identity's costs a walk and is no error.
 *
 * @param identity - The identity.
 * @param root - The folder, when not the session's own cache.
 * @returns True when the index was taken from the file.
 *
 * @example
 * ```ts
 * const restored: boolean = await studyCheckpoint_restore(identity);
 * ```
 */
export async function studyCheckpoint_restore(identity: string, root?: string): Promise<boolean> {
  const began: number = identityEpoch_get();
  try {
    const raw: unknown = JSON.parse(await checkpoint_text(studyCheckpointPath_get(identity, root)));
    // Someone else connected while the disk was read: this is not theirs.
    if (!file_check(raw, identity) || began !== identityEpoch_get() || !identityCache_usable()) return false;
    studyIndex_get().snapshot_restore(raw);
    return true;
  } catch {
    return false;
  }
}

/**
 * Writes the session's study index to its identity's file.
 *
 * @param identity - The identity.
 * @param root - The folder, when not the session's own cache.
 * @returns When the file is in place; at once, writing nothing, for work that is not the session's own.
 *
 * @example
 * ```ts
 * await studyCheckpoint_save(identity);
 * ```
 */
export async function studyCheckpoint_save(identity: string, root?: string): Promise<void> {
  if (!identityCache_usable()) return;
  const path: string = studyCheckpointPath_get(identity, root);
  const text: string = JSON.stringify({ schemaVersion: STUDY_INDEX_SCHEMA, identity, ...studyIndex_get().snapshot_create() });
  await snapshot_write(path, text);
}
