/**
 * @file Which series goes where when a study opens, and what each is called.
 *
 * Key components:
 * - `series_name`, `study_name`: what each is called on the screen.
 * - `series_pick`: the series a study opens on.
 * - `series_follow`: the series that fill the other views.
 * - `series_match`: the same kind of series in another study.
 *
 * Typical usage:
 * ```ts
 * const first: PacsStudySeries | null = series_pick(model.series);
 * ```
 *
 * Dependencies: the `pacs.study` model (`@fnndsc/menu`).
 *
 * @module
 */
import type { PacsHeldStudy, PacsStudySeries } from '@fnndsc/menu';

/** Names a scanner gives the quick images it plans the scan with. */
const PLANNING_NAME: RegExp = /\b(loc|locali[sz]er|scout|survey|topogram|3[- ]?plane)\b/i;

/**
 * What a series is called on the screen.
 *
 * @param series - The series.
 * @returns Its description, else its protocol, else its number or modality.
 *
 * @example
 * ```ts
 * cap.textContent = series_name(series);
 * ```
 */
export function series_name(series: PacsStudySeries): string {
  const words: string = (series.description.trim() || series.protocol.trim()).replace(/[_\s]+/g, ' ');
  if (words !== '') return words.toUpperCase();
  return series.number === null ? series.modality.toUpperCase() || 'SERIES' : `SERIES ${String(series.number)}`;
}

/**
 * What a study is called on the screen.
 *
 * @param study - The study.
 * @returns Its description, else its modalities.
 *
 * @example
 * ```ts
 * title.textContent = study_name(model.study);
 * ```
 */
export function study_name(study: PacsHeldStudy): string {
  return (study.description.trim() || study.modalities.join(' ') || 'STUDY').toUpperCase();
}

/**
 * The series a study opens on: the first with images, past the quick ones
 * the scan was planned with.
 *
 * @param series - The study's series, in order.
 * @returns The series, or null when none has images.
 *
 * @example
 * ```ts
 * const first: PacsStudySeries | null = series_pick(model.series);
 * ```
 */
export function series_pick(series: ReadonlyArray<PacsStudySeries>): PacsStudySeries | null {
  const shown: PacsStudySeries[] = series.filter((one: PacsStudySeries): boolean => one.images && one.count !== 0);
  return shown.find((one: PacsStudySeries): boolean => !PLANNING_NAME.test(series_name(one))) ?? shown[0] ?? null;
}

/**
 * The series that fill the views after the first.
 *
 * @param series - The study's series, in order.
 * @param shown - The folders of those already shown.
 * @param count - How many are wanted.
 * @returns At most that many: those after the last one shown first, then from the start.
 *
 * @example
 * ```ts
 * const rest: PacsStudySeries[] = series_follow(model.series, ['/a'], 3);
 * ```
 */
export function series_follow(series: ReadonlyArray<PacsStudySeries>, shown: ReadonlyArray<string>, count: number): PacsStudySeries[] {
  const last: number = Math.max(-1, ...shown.map((folder: string): number => series.findIndex((one: PacsStudySeries): boolean => one.folderPath === folder)));
  return [...series.slice(last + 1), ...series.slice(0, last + 1)]
    .filter((one: PacsStudySeries): boolean => one.images && one.count !== 0 && !shown.includes(one.folderPath))
    .slice(0, count);
}

/**
 * The words of a name, without the order they stand in.
 *
 * @param name - The name.
 * @returns The words.
 */
function words_get(name: string): Set<string> {
  return new Set(name.toLowerCase().split(/[^a-z0-9]+/).filter((word: string): boolean => word !== ''));
}

/**
 * The series of another study most like one: the same modality, and the
 * most words of its name in common.
 *
 * @param series - The other study's series.
 * @param like - The series to match.
 * @returns The series, or the one that study would open on when none is like it.
 *
 * @example
 * ```ts
 * const before: PacsStudySeries | null = series_match(other.series, shown);
 * ```
 */
export function series_match(series: ReadonlyArray<PacsStudySeries>, like: PacsStudySeries): PacsStudySeries | null {
  const wanted: Set<string> = words_get(series_name(like));
  let best: PacsStudySeries | null = null;
  let most: number = 0;
  for (const one of series) {
    if (!one.images || one.count === 0 || one.modality !== like.modality) continue;
    const held: Set<string> = words_get(series_name(one));
    const shared: number = [...wanted].filter((word: string): boolean => held.has(word)).length;
    const score: number = shared / Math.max(1, wanted.size + held.size - shared);
    if (score > most) { best = one; most = score; }
  }
  return best ?? series_pick(series);
}

/**
 * How many images one file holds, by its own record.
 *
 * @param record - The file's parsed record, as the loader leaves it on the image.
 * @returns The count; 1 for a file that says nothing of frames.
 *
 * @example
 * ```ts
 * frames_count({ NumberOfFrames: 20 }); // 20
 * ```
 */
export function frames_count(record: unknown): number {
  if (typeof record !== 'object' || record === null || !('NumberOfFrames' in record)) return 1;
  const count: number = Number(Array.isArray(record.NumberOfFrames) ? record.NumberOfFrames[0] : record.NumberOfFrames);
  return Number.isInteger(count) && count > 1 ? count : 1;
}
