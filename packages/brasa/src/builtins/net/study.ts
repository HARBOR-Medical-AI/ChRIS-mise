/**
 * @file `pacs study`: one imaging study in ChRIS, its series, and the patient's other studies.
 *
 * Opening a study series by series means asking CUBE for each folder in turn.
 * CUBE's own record of a study's series says what each one is and where its
 * files are, so one request answers for the whole study, reports included.
 *
 * Key components:
 * - studyModel_build: the study as a surface is told of it.
 * - pacsStudy_run: the verb.
 *
 * Typical usage:
 * ```ts
 * const answer: CommandEnvelope = await pacsStudy_run('1.2.840.1');
 * ```
 *
 * Dependencies: cumin's study index and series request; `studies.ts`.
 */
import { studyIndex_get, studySeries_fetch, type StudyEntry, type StudyIndexState, type StudySeries } from '@fnndsc/cumin';
import { modality_hasImages, PACS_STUDY_MODEL_KIND, envelope_ok, type CommandEnvelope, type PacsStudyModel, type PacsStudySeries } from '@fnndsc/menu';
import chalk from 'chalk';

import { heldStudy_build, studies_compare, studies_ready, studies_refuse } from './studies.js';
import { sink_dataLine } from '../../core/sink.js';

/**
 * The study a word names: by its instance UID, or by its folder or any path in it.
 *
 * @param studies - The studies held.
 * @param which - The word.
 * @returns The study, or null.
 */
function study_find(studies: ReadonlyArray<StudyEntry>, which: string): StudyEntry | null {
  const path: string = `${which.replace(/\/+$/, '')}/`;
  return studies.find((study: StudyEntry): boolean => study.studyUID === which || path.startsWith(`${study.folder}/`)) ?? null;
}

/**
 * A study, its series, and the same patient's other studies.
 *
 * The same patient is the same identifier from the same PACS: two sites may
 * give one number to two people.
 *
 * @param study - The study.
 * @param series - Its series.
 * @param held - Every study held.
 * @param complete - Whether every study in ChRIS is among them.
 * @returns The model.
 *
 * @example
 * ```ts
 * studyModel_build(study, series, studyIndex_get().studies_all(), true).others.length;
 * ```
 */
export function studyModel_build(study: StudyEntry, series: ReadonlyArray<StudySeries>, held: ReadonlyArray<StudyEntry>, complete: boolean): PacsStudyModel {
  const others: StudyEntry[] = study.patientId === '' ? [] : held.filter((one: StudyEntry): boolean =>
    one.patientId === study.patientId && one.pacs === study.pacs && one.studyUID !== study.studyUID);
  return {
    study: { ...heldStudy_build(study), seriesCount: series.length },
    series: series.map((one: StudySeries): PacsStudySeries => ({
      seriesUID: one.seriesUID, number: one.number, description: one.description, protocol: one.protocol,
      modality: one.modality, images: modality_hasImages(one.modality), folderPath: one.folder, registeredAt: one.registeredAt,
    })),
    others: others.sort(studies_compare).map(heldStudy_build),
    othersComplete: complete,
  };
}

/**
 * Prints a study.
 *
 * @param model - The study.
 */
function study_print(model: PacsStudyModel): void {
  const { study } = model;
  sink_dataLine(`${study.date}  ${chalk.cyan(study.patientId)}  ${study.patientName}  ${study.description}`);
  for (const one of model.series) {
    sink_dataLine(`  ${String(one.number ?? '-').padStart(5)}  ${one.modality.padEnd(4)}  ${one.description}${one.images ? '' : chalk.gray('  no images')}`);
  }
  for (const other of model.others) sink_dataLine(chalk.gray(`  also ${other.date}  ${other.modalities.join(',')}  ${other.description}`));
  if (!model.othersComplete) sink_dataLine(chalk.gray('  Older studies are still being read: the patient may have more.'));
}

/**
 * Asks CUBE for a study's series.
 *
 * @param study - The study.
 * @returns The series, or why they could not be had.
 */
async function series_ask(study: StudyEntry): Promise<StudySeries[] | Error> {
  try {
    return await studySeries_fetch(study.studyUID, study.pacs);
  } catch (error: unknown) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * Answers what a study holds.
 *
 * @param which - The study: its instance UID, its folder, or a path in it.
 * @returns The study, printed, and its model.
 *
 * @example
 * ```ts
 * await pacsStudy_run('/SERVICES/PACS/SITE/patient/study');
 * ```
 */
export async function pacsStudy_run(which: string): Promise<CommandEnvelope> {
  // A study already in the index is asked about while the index is brought up to date, and not after.
  const known: StudyEntry | null = study_find(studyIndex_get().studies_all(), which);
  const asked: Promise<StudySeries[] | Error> | null = known === null ? null : series_ask(known);
  const ready: StudyIndexState | CommandEnvelope = await studies_ready('study');
  if ('status' in ready) return ready;
  const held: StudyEntry[] = studyIndex_get().studies_all();
  const study: StudyEntry | null = study_find(held, which);
  if (study === null) {
    return studies_refuse(`study: no study in ChRIS is ${which}${ready.complete ? '' : '. Older studies are still being read: try again later'}`);
  }
  const series: StudySeries[] | Error = await (asked ?? series_ask(study));
  if (series instanceof Error) return studies_refuse(`study: ${series.message}`);
  if (series.length === 0) return studies_refuse('study: this study is no longer in ChRIS');
  const model: PacsStudyModel = studyModel_build(study, series, held, ready.complete);
  study_print(model);
  return envelope_ok('', { kind: PACS_STUDY_MODEL_KIND, data: model });
}
