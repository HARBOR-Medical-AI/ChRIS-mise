/**
 * @file One imaging study as an envelope payload: its series, and the patient's other studies.
 *
 * `pacs study` answers with it. A reading screen draws its thumbnails and the
 * patient's studies from it, before any image has been read.
 *
 * Key components:
 * - pacsStudyModelSchema: what `pacs study` answers.
 * - modality_hasImages: whether a series of a modality has images to show.
 *
 * Typical usage:
 * ```ts
 * const opened: PacsStudyModel = pacsStudyModelSchema.parse(envelope.model?.data);
 * ```
 *
 * Dependencies: zod; the held study's schema (`pacs.ts`).
 */
import { z } from 'zod';

import { pacsHeldStudySchema } from './pacs.js';

/** The DICOM modalities that hold no image: reports, presentation states, key notes, plans, registrations, sound and waveforms. */
const IMAGELESS_MODALITIES: ReadonlySet<string> = new Set([
  'AU', 'DOC', 'ECG', 'EPS', 'FID', 'HD', 'KO', 'PLAN', 'PR', 'REG', 'RTPLAN', 'RTRECORD', 'RTSTRUCT', 'RWV', 'SR',
]);

/**
 * Whether a series of a modality has images to show. One that CUBE has no
 * modality for may have them.
 *
 * @param modality - The modality, in any case.
 * @returns False for reports, markings, plans and the like.
 *
 * @example
 * ```ts
 * modality_hasImages('SR'); // false
 * ```
 */
export function modality_hasImages(modality: string): boolean {
  return !IMAGELESS_MODALITIES.has(modality.trim().toUpperCase());
}

/** One series of a study in ChRIS. */
export const pacsStudySeriesSchema = z.object({
  /** Its instance UID, or empty. */
  seriesUID: z.string(),
  /** Its number in the study, or null when ChRIS does not know it. */
  number: z.number().nullable(),
  /** Its description, or empty. */
  description: z.string(),
  /** The protocol it was made with, or empty. */
  protocol: z.string(),
  /** Its modality, or empty. */
  modality: z.string(),
  /** Whether it has images to show. */
  images: z.boolean(),
  /** The folder its files are in. */
  folderPath: z.string(),
  /** When CUBE registered it, as an ISO timestamp. */
  registeredAt: z.string(),
});

/** The `pacs.study` model: a study, its series, and the patient's other studies. */
export const pacsStudyModelSchema = z.object({
  /** The study. */
  study: pacsHeldStudySchema,
  /** Its series, in the order of their numbers. */
  series: z.array(pacsStudySeriesSchema),
  /** The same patient's other studies in ChRIS, the latest first. */
  others: z.array(pacsHeldStudySchema),
  /** Whether those are all of them; false while older studies are still being read. */
  othersComplete: z.boolean(),
});

/** One series of a study in ChRIS. */
export type PacsStudySeries = z.infer<typeof pacsStudySeriesSchema>;
/** A study, its series, and the patient's other studies. */
export type PacsStudyModel = z.infer<typeof pacsStudyModelSchema>;

/** The model's envelope kind. */
export const PACS_STUDY_MODEL_KIND = 'pacs.study' as const;
