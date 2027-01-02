/**
 * @file A series of the session's index of ChRIS, as the surfaces are told of it, and found again by its folder.
 *
 * It stands apart from `pacs series` so that a verb handed rows of that list (`gather add`) reaches them without
 * loading the verb and all that fills the index.
 *
 * Key components:
 * - heldSeries_build: one series' facts.
 * - heldSeries_find: the series that stand at some folders.
 *
 * Typical usage:
 * ```ts
 * const known: Map<string, PacsHeldSeries> = heldSeries_find(folders);
 * ```
 *
 * Dependencies: cumin's study index.
 *
 * @module
 */
import { seriesNumber_parse, studyIndex_get, type SeriesEntry, type StudyEntry } from '@fnndsc/cumin';
import type { PacsHeldSeries } from '@fnndsc/menu';

/**
 * A series of the index as a surface is told of it.
 *
 * @param study - Its study.
 * @param series - The series.
 * @returns Its facts.
 *
 * @example
 * ```ts
 * heldSeries_build(study, study.series[0]).folderPath;
 * ```
 */
export function heldSeries_build(study: StudyEntry, series: SeriesEntry): PacsHeldSeries {
  return {
    seriesUID: series.uid, number: seriesNumber_parse(series.leaf), description: series.description, protocol: series.protocol,
    modality: series.modality, folderPath: `${study.folder}/${series.leaf}`, studyUID: study.studyUID, server: study.pacs,
    patientId: study.patientId, patientName: study.patientName, date: study.date, studyDescription: study.description,
  };
}

/**
 * The series the session's index holds at some folders, asking ChRIS nothing.
 *
 * @param folders - The folders, as absolute ChRIS paths.
 * @returns Those that are series, by folder.
 *
 * @example
 * ```ts
 * heldSeries_find(['/SERVICES/PACS/SITE/p/s/00001-T1-abcdef0']).size;
 * ```
 */
export function heldSeries_find(folders: ReadonlyArray<string>): Map<string, PacsHeldSeries> {
  const wanted: Map<string, Set<string>> = new Map();
  for (const folder of folders) {
    const cut: number = folder.lastIndexOf('/');
    const parent: string = folder.slice(0, Math.max(cut, 0));
    wanted.set(parent, (wanted.get(parent) ?? new Set<string>()).add(folder.slice(cut + 1)));
  }
  const found: Map<string, PacsHeldSeries> = new Map();
  if (wanted.size === 0) return found;
  for (const study of studyIndex_get().studies_all()) {
    const leaves: Set<string> | undefined = wanted.get(study.folder);
    if (leaves === undefined) continue;
    for (const one of study.series) {
      if (leaves.has(one.leaf)) found.set(`${study.folder}/${one.leaf}`, heldSeries_build(study, one));
    }
  }
  return found;
}
