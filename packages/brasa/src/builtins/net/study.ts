/**
 * @file `pacs study`: one imaging study in ChRIS, its series, and the patient's other studies.
 *
 * Opening a study series by series means asking CUBE for each folder in turn.
 * CUBE's own record of a study's series says what each one is and where its
 * files are, so one request answers for the whole study, reports included.
 *
 * Key components:
 * - studyModel_build: the study as a surface is told of it.
 * - pacsStudy_run: `pacs study`.
 * - pacsSeries_run: `pacs series`, one series' files in the order they are scrolled through.
 *
 * Typical usage:
 * ```ts
 * const answer: CommandEnvelope = await pacsStudy_run('1.2.840.1', false);
 * ```
 *
 * Dependencies: cumin's study index and series request; `studies.ts`.
 *
 * @module
 */
import { personRead_run, seriesFiles_fetch, seriesPeek_fetch, studyIndex_get, studyIndexState_get, studySeries_fetch, type SeriesFile, type SeriesPeek, type StudyEntry, type StudyIndexState, type StudySeries } from '@fnndsc/cumin';
import { modality_hasImages, PACS_SERIES_MODEL_KIND, PACS_STUDY_MODEL_KIND, envelope_ok, type CommandEnvelope, type PacsSeriesModel, type PacsStudyModel, type PacsStudySeries } from '@fnndsc/menu';
import { dicomStack_order } from '@fnndsc/salsa';
import chalk from 'chalk';

import { heldStudy_build, studies_compare, studies_ready, studies_refuse } from './studies.js';
import { sink_dataLine } from '../../core/sink.js';

/** How many series are looked at together. */
const LOOKS_AT_ONCE: number = 6;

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
    sink_dataLine(`  ${String(one.number ?? '-').padStart(5)}  ${one.modality.padEnd(4)}  ${one.description}${one.count === undefined ? '' : chalk.gray(`  ${String(one.count)} images`)}${one.images ? '' : chalk.gray('  no images')}`);
  }
  for (const other of model.others) sink_dataLine(chalk.gray(`  also ${other.date}  ${other.modalities.join(',')}  ${other.description}`));
  if (!model.othersComplete) sink_dataLine(chalk.gray('  Older studies are still being read: the patient may have more.'));
}

/**
 * Looks at each series that has images: how many, and which is in the
 * middle. One that cannot be looked at keeps its place without them.
 *
 * @param series - The study's series.
 * @returns The series, with what the look found.
 */
async function series_look(series: ReadonlyArray<PacsStudySeries>): Promise<PacsStudySeries[]> {
  const looked: PacsStudySeries[] = [...series];
  const waiting: Array<[number, PacsStudySeries]> = [...series.entries()].filter(([, one]: [number, PacsStudySeries]): boolean => one.images);
  const series_take = async (): Promise<void> => {
    for (let next: [number, PacsStudySeries] | undefined = waiting.shift(); next !== undefined; next = waiting.shift()) {
      const [at, one]: [number, PacsStudySeries] = next;
      try {
        const peek: SeriesPeek = await seriesPeek_fetch(one.folderPath);
        looked[at] = { ...one, count: peek.count, middle: peek.middle };
      } catch {
        // Its name and modality still stand: a thumbnail is not worth refusing the study for.
      }
    }
  };
  await Promise.all(Array.from({ length: LOOKS_AT_ONCE }, series_take));
  return looked;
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
 * @param look - Whether each series' images are counted and its middle one named.
 * @returns The study, printed, and its model.
 *
 * @example
 * ```ts
 * await pacsStudy_run('/SERVICES/PACS/SITE/patient/study', true);
 * ```
 */
export function pacsStudy_run(which: string, look: boolean): Promise<CommandEnvelope> {
  return personRead_run((): Promise<CommandEnvelope> => study_answer(which, look));
}

/**
 * Answers what a study holds, while the way is kept clear for it.
 *
 * @param which - The study.
 * @param look - Whether each series' images are counted and its middle one named.
 * @returns The study, printed, and its model.
 */
async function study_answer(which: string, look: boolean): Promise<CommandEnvelope> {
  // A study already in the index is answered from it, and the index is brought up to date behind.
  const known: StudyEntry | null = study_find(studyIndex_get().studies_all(), which);
  const asked: Promise<StudySeries[] | Error> | null = known === null ? null : series_ask(known);
  const topped: Promise<StudyIndexState | CommandEnvelope> = studies_ready('study');
  const ready: StudyIndexState | CommandEnvelope = known === null ? await topped : studyIndexState_get();
  if ('status' in ready) return ready;
  const held: StudyEntry[] = studyIndex_get().studies_all();
  const study: StudyEntry | null = study_find(held, which);
  if (study === null) {
    return studies_refuse(`study: no study in ChRIS is ${which}${ready.complete ? '' : '. Older studies are still being read: try again later'}`);
  }
  const series: StudySeries[] | Error = await (asked ?? series_ask(study));
  if (series instanceof Error) return studies_refuse(`study: ${series.message}`);
  if (series.length === 0) return studies_refuse('study: this study is no longer in ChRIS');
  const named: PacsStudyModel = studyModel_build(study, series, held, ready.complete);
  const model: PacsStudyModel = look ? { ...named, series: await series_look(named.series) } : named;
  study_print(model);
  return envelope_ok('', { kind: PACS_STUDY_MODEL_KIND, data: model });
}

/**
 * Lists one series' files in the order they are scrolled through.
 *
 * @param folder - The series' folder, as an absolute ChRIS path.
 * @returns The files, printed, and their model.
 *
 * @example
 * ```ts
 * await pacsSeries_run('/SERVICES/PACS/SITE/patient/study/00001-T1-abcdef0');
 * ```
 */
export async function pacsSeries_run(folder: string): Promise<CommandEnvelope> {
  const place: string = folder.replace(/\/+$/, '');
  let files: SeriesFile[];
  try {
    files = await personRead_run((): Promise<SeriesFile[]> => seriesFiles_fetch(place));
  } catch (error: unknown) {
    return studies_refuse(`series: ${error instanceof Error ? error.message : String(error)}`);
  }
  const stack = dicomStack_order(files.map((file: SeriesFile) => ({ ...file, name: file.path.slice(file.path.lastIndexOf('/') + 1) })));
  if (stack.items.length === 0) return studies_refuse(`series: ChRIS has no images in ${place}`);
  const model: PacsSeriesModel = {
    folderPath: place, files: stack.items.map((file): string => file.path), order: stack.order,
    bytes: stack.items.reduce((sum: number, file): number => sum + file.size, 0),
  };
  for (const path of model.files) sink_dataLine(path);
  return envelope_ok('', { kind: PACS_SERIES_MODEL_KIND, data: model });
}
