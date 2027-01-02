/**
 * @file `pacs series`: the series ChRIS holds, found across studies by what they are called.
 *
 * A cohort begins as a word for a kind of scan ("mprage"): every series that carries it, whichever study it is in, is
 * listed, and the ones wanted are gathered. The rows are numbered and can be piped, so
 * `pacs series mprage | grep sag | gather add` picks from the list, and so does `gather add` with the numbers.
 *
 * Key components:
 * - pacsSeriesList_run: the verb.
 * - seriesListModel_build: what it found.
 *
 * Typical usage:
 * ```ts
 * const answer: CommandEnvelope = await pacsSeriesList_run(['mprage'], undefined);
 * ```
 *
 * Dependencies: cumin's study index; `studies.ts`.
 *
 * @module
 */
import { studyIndex_get, type SeriesEntry, type StudyEntry, type StudyIndexState } from '@fnndsc/cumin';
import { PACS_SERIES_LIST_MODEL_KIND, envelope_ok, type CommandEnvelope, type PacsHeldSeries, type PacsSeriesListModel } from '@fnndsc/menu';
import chalk from 'chalk';

import { heldSeries_build } from './heldSeries.js';
import { limit_read, studies_compare, studies_ready, studies_refuse, studyText_build, unread_print } from './studies.js';
import { sink_dataLine } from '../../core/sink.js';
import { answerNumbering_derive, handleWords_map, numberedFooter_render, type NumberedHandle } from '../../session/answer.js';

/** A study, and those of its series that answer a question. */
interface StudyMatch {
  /** The study. */
  study: StudyEntry;
  /** The series, in the order of their numbers. */
  series: SeriesEntry[];
}

/**
 * The series of one study that answer a question: each word is in the series' own text or in its study's.
 *
 * @param study - The study.
 * @param words - The question's words, in lower case.
 * @returns The series, in the order of their numbers.
 */
function studySeries_match(study: StudyEntry, words: ReadonlyArray<string>): SeriesEntry[] {
  const studyText: string = studyText_build(study);
  // What the study does not say, its series must.
  const left: string[] = words.filter((word: string): boolean => !studyText.includes(word));
  return study.series
    .filter((one: SeriesEntry): boolean => {
      const text: string = `${one.description}\n${one.protocol}\n${one.modality}`.toLowerCase();
      return left.every((word: string): boolean => text.includes(word));
    })
    .sort((a: SeriesEntry, b: SeriesEntry): number => a.leaf.localeCompare(b.leaf));
}

/**
 * The series that answer a question, those of the latest study first, and how much of ChRIS they were looked for in.
 *
 * @param studies - The studies held.
 * @param state - How much of ChRIS the index holds.
 * @param question - The words every series must carry, itself or in its study; none for all.
 * @param limit - How many to give; 0 for all.
 * @returns The model.
 *
 * @example
 * ```ts
 * seriesListModel_build(studyIndex_get().studies_all(), state, ['mprage'], 100).matched;
 * ```
 */
export function seriesListModel_build(studies: ReadonlyArray<StudyEntry>, state: StudyIndexState, question: ReadonlyArray<string>, limit: number): PacsSeriesListModel {
  const words: string[] = question.map((word: string): string => word.toLowerCase());
  const found: StudyMatch[] = studies
    .map((study: StudyEntry) => ({ study, series: studySeries_match(study, words) }))
    .filter((one): boolean => one.series.length > 0)
    .sort((a, b): number => studies_compare(a.study, b.study));
  const matched: number = found.reduce((sum: number, one): number => sum + one.series.length, 0);
  const shown: PacsHeldSeries[] = [];
  for (const { study, series } of found) {
    if (limit !== 0 && shown.length >= limit) break;
    shown.push(...series.slice(0, limit === 0 ? undefined : limit - shown.length).map((one: SeriesEntry): PacsHeldSeries => heldSeries_build(study, one)));
  }
  return {
    series: shown, matched, studies: found.length, held: studies.reduce((sum: number, study: StudyEntry): number => sum + study.series.length, 0),
    complete: state.complete, since: state.complete ? null : state.floor, failure: state.failure,
  };
}

/**
 * Prints the series under their studies, each with the handle it is picked by, then what the list leaves out.
 *
 * @param model - The series.
 */
function seriesList_print(model: PacsSeriesListModel): void {
  const numbered: NumberedHandle[] = answerNumbering_derive(PACS_SERIES_LIST_MODEL_KIND, model) ?? [];
  const handles: Map<string, string> = handleWords_map(numbered);
  let study: string = '';
  for (const one of model.series) {
    if (one.studyUID !== study) {
      study = one.studyUID;
      sink_dataLine(`${one.date.padEnd(10)}  ${chalk.cyan(one.patientId.padEnd(12))}  ${one.patientName.padEnd(24)}  ${one.studyDescription}`);
    }
    sink_dataLine(`  ${chalk.yellow((handles.get(`SER:${one.folderPath}`) ?? '').padEnd(8))}  ${String(one.number ?? '-').padStart(5)}  ${one.modality.padEnd(4)}  ${one.description}${one.protocol === '' || one.protocol === one.description ? '' : chalk.gray(`  ${one.protocol}`)}`);
  }
  if (model.series.length < model.matched) {
    sink_dataLine(chalk.gray(`${String(model.series.length)} of ${String(model.matched)} series in ${String(model.studies)} studies, the latest; --limit 0 lists them all`));
  } else if (model.matched === 0) {
    sink_dataLine(chalk.yellow(model.held === 0 ? 'ChRIS holds no series.' : 'No series matches.'));
  }
  if (numbered.length > 0) sink_dataLine(chalk.gray(numberedFooter_render(numbered)));
  unread_print('series', model);
}

/**
 * Lists the series ChRIS holds that carry every word of a question.
 *
 * @param question - The words; none for every series.
 * @param limitWord - How many to show, as typed; 0 for all.
 * @returns The listing, printed, and its model.
 *
 * @example
 * ```ts
 * await pacsSeriesList_run(['mprage', 'sag'], '0');
 * ```
 */
export async function pacsSeriesList_run(question: ReadonlyArray<string>, limitWord: string | undefined): Promise<CommandEnvelope> {
  const limit: number | null = limit_read(limitWord);
  if (limit === null) return studies_refuse(`series: --limit takes a whole number, not '${limitWord ?? ''}'`);
  const ready: StudyIndexState | CommandEnvelope = await studies_ready('series');
  if ('status' in ready) return ready;
  const model: PacsSeriesListModel = seriesListModel_build(studyIndex_get().studies_all(), ready, question, limit);
  seriesList_print(model);
  return envelope_ok('', { kind: PACS_SERIES_LIST_MODEL_KIND, data: model });
}
