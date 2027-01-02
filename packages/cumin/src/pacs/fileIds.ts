/**
 * @file The ids of imaging files a series listing has just named.
 *
 * CUBE gives a file's bytes by its id, and finding an id from a path takes a
 * listing of the whole folder. Opening a series has already listed it, ids
 * included; they are kept here for a while, so that each image scrolled to
 * is one request and not a listing of its thousand neighbours first. An id
 * grants nothing: CUBE checks who asks when the bytes are asked for.
 *
 * Key components:
 * - pacsFileId_note: keeps a file's id.
 * - pacsFileId_get: a kept id, or null.
 *
 * Typical usage:
 * ```ts
 * const id: number | null = pacsFileId_get('/SERVICES/PACS/SITE/patient/study/series/0001.dcm');
 * ```
 *
 * Dependencies: the identity epoch, which empties it.
 *
 * @module
 */
import { identityChange_listen } from '../connect/identityEpoch.js';

/** How long an id is kept: a study deleted and received again has new ones. */
export const FILE_ID_KEEP_MS: number = 30 * 60 * 1000;

/** The most ids kept; the first noted are the first dropped. */
export const FILE_IDS_MAX: number = 50_000;

/** A kept id. */
interface KeptId {
  /** The id. */
  readonly id: number;
  /** When it was noted (epoch milliseconds). */
  readonly at: number;
}

/** The ids, by absolute path. */
const ids: Map<string, KeptId> = new Map();

identityChange_listen((): void => { ids.clear(); });

/**
 * Keeps a file's id.
 *
 * @param path - The file's absolute ChRIS path.
 * @param id - Its id.
 *
 * @example
 * ```ts
 * pacsFileId_note('/SERVICES/PACS/SITE/patient/study/series/0001.dcm', 42);
 * ```
 */
export function pacsFileId_note(path: string, id: number): void {
  ids.delete(path);
  ids.set(path, { id, at: Date.now() });
  if (ids.size <= FILE_IDS_MAX) return;
  const oldest: string | undefined = ids.keys().next().value;
  if (oldest !== undefined) ids.delete(oldest);
}

/**
 * A file's id, when a listing named it lately.
 *
 * @param path - The file's absolute ChRIS path.
 * @returns The id, or null.
 *
 * @example
 * ```ts
 * const id: number | null = pacsFileId_get('/SERVICES/PACS/SITE/patient/study/series/0001.dcm');
 * ```
 */
export function pacsFileId_get(path: string): number | null {
  const kept: KeptId | undefined = ids.get(path);
  if (kept === undefined) return null;
  if (Date.now() - kept.at < FILE_ID_KEEP_MS) return kept.id;
  ids.delete(path);
  return null;
}
