/**
 * @file `pacs studies`: the imaging studies ChRIS holds, with no PACS asked.
 *
 * `pacs query` asks a hospital's PACS what it has; this lists what is already
 * in ChRIS and can be opened now, from the session's study index.
 *
 * Key components:
 * - STUDIES_LIMIT: how many studies are shown when the line does not say.
 * - studiesModel_build: the studies that answer a question, the latest first.
 * - pacsStudies_run: the verb.
 *
 * Typical usage:
 * ```ts
 * const answer: CommandEnvelope = await pacsStudies_run(['brain'], undefined);
 * ```
 *
 * Dependencies: cumin's study index; the session's identity.
 *
 * @module
 */
import { chrisConnection, studyIndex_ensure, studyIndex_get, type Result, type StudyEntry, type StudyIndexState } from '@fnndsc/cumin';
import { identityEpoch_get, identityName_get } from '@fnndsc/cumin/identity-epoch';
import { errorStack } from '@fnndsc/fond';
import { PACS_STUDIES_MODEL_KIND, envelope_error, envelope_ok, type CommandEnvelope, type PacsHeldStudy, type PacsStudiesModel } from '@fnndsc/menu';
import chalk from 'chalk';

import { pacsRefusal_hint, pacsRefusal_is } from './pacsAccess.js';
import { exitCode_set } from '../../core/handlerRun.js';
import { sink_dataLine, sink_errLine } from '../../core/sink.js';

/** How many studies are shown when the line does not say. */
export const STUDIES_LIMIT: number = 100;

/**
 * Whether a study answers a question: every word of it is somewhere in the
 * study's patient, description, accession number, date, modalities or PACS.
 *
 * @param study - The study.
 * @param words - The question's words, in lower case.
 * @returns True when all of them are.
 */
function study_matches(study: StudyEntry, words: ReadonlyArray<string>): boolean {
  const text: string = [
    study.patientName, study.patientId, study.description, study.accession, study.date, study.modalities.join(' '), study.pacs,
  ].join('\n').toLowerCase();
  return words.every((word: string): boolean => text.includes(word));
}

/**
 * The studies that answer a question, the latest first, and how much of
 * ChRIS they were looked for in.
 *
 * @param studies - The studies held.
 * @param state - How much of ChRIS the index holds.
 * @param question - The words every study must contain; none for all.
 * @param limit - How many to give; 0 for all.
 * @returns The model.
 *
 * @example
 * ```ts
 * studiesModel_build(studyIndex_get().studies_all(), state, ['mr'], 100).matched;
 * ```
 */
export function studiesModel_build(studies: ReadonlyArray<StudyEntry>, state: StudyIndexState, question: ReadonlyArray<string>, limit: number): PacsStudiesModel {
  const words: string[] = question.map((word: string): string => word.toLowerCase());
  const matched: StudyEntry[] = studies
    .filter((study: StudyEntry): boolean => study_matches(study, words))
    .sort((a: StudyEntry, b: StudyEntry): number => b.date.localeCompare(a.date) || b.registeredAt.localeCompare(a.registeredAt) || a.studyUID.localeCompare(b.studyUID));
  const shown: StudyEntry[] = limit === 0 ? matched : matched.slice(0, limit);
  return {
    studies: shown.map((study: StudyEntry): PacsHeldStudy => ({
      studyUID: study.studyUID, server: study.pacs, patientId: study.patientId, patientName: study.patientName,
      birthDate: study.birthDate, sex: study.sex, date: study.date, description: study.description, accession: study.accession,
      modalities: study.modalities, seriesCount: study.seriesIds.length, folderPath: study.folder, registeredAt: study.registeredAt,
    })),
    matched: matched.length,
    held: studies.length,
    complete: state.complete,
    since: state.complete ? null : state.floor,
    failure: state.failure,
  };
}

/**
 * Prints the studies, then what the list leaves out.
 *
 * @param model - The studies.
 */
function studies_print(model: PacsStudiesModel): void {
  for (const study of model.studies) {
    const count: string = `${String(study.seriesCount)} series`;
    sink_dataLine(`${study.date.padEnd(10)}  ${chalk.cyan(study.patientId.padEnd(12))}  ${study.patientName.padEnd(24)}  ${study.modalities.join(',').padEnd(8)}  ${count.padStart(10)}  ${study.description}`);
  }
  if (model.studies.length < model.matched) {
    sink_dataLine(chalk.gray(`${String(model.studies.length)} of ${String(model.matched)} studies, the latest; --limit 0 lists them all`));
  } else if (model.matched === 0) {
    sink_dataLine(chalk.yellow(model.held === 0 ? 'ChRIS holds no studies.' : 'No study matches.'));
  }
  if (model.failure !== null) {
    sink_errLine(chalk.red(`pacs studies: reading older studies stopped: ${model.failure}. Run it again to go on.`));
  } else if (!model.complete) {
    sink_dataLine(chalk.gray(`Still reading older studies: so far those that reached ChRIS since ${(model.since ?? '').slice(0, 10)}`));
  }
}

/**
 * Who is signed in, whose index is read.
 *
 * A session begun from a saved login names nobody until the identity
 * changes: until then it is that login's. Never the selected context, which
 * outlives a logout.
 *
 * @returns `user@url`, or null when nobody is signed in.
 */
async function reader_name(): Promise<string | null> {
  return identityEpoch_get() > 0 ? identityName_get() : chrisConnection.savedLogin_name();
}

/**
 * Lists the studies ChRIS holds.
 *
 * @param question - The words every study must contain; none for all.
 * @param limitWord - How many to show, as typed; 0 for all.
 * @returns The listing, printed, and its model.
 *
 * @example
 * ```ts
 * await pacsStudies_run([], '0');
 * ```
 */
export async function pacsStudies_run(question: ReadonlyArray<string>, limitWord: string | undefined): Promise<CommandEnvelope> {
  const limit: number = limitWord === undefined ? STUDIES_LIMIT : Number(limitWord);
  const identity: string | null = await reader_name();
  const wrong: string | null = !Number.isInteger(limit) || limit < 0 ? `--limit takes a whole number, not '${limitWord ?? ''}'`
    : identity === null ? 'not connected to ChRIS' : null;
  if (wrong !== null || identity === null) {
    exitCode_set(1);
    return envelope_error('', undefined, `${chalk.red(`pacs studies: ${wrong ?? ''}`)}\n`);
  }
  const ready: Result<StudyIndexState> = await studyIndex_ensure(identity);
  if (!ready.ok) {
    const problem: string = errorStack.stack_pop()?.message ?? 'the studies could not be read';
    const { error_stripDebugPrefix } = await import('../utils.js');
    exitCode_set(1);
    // In the envelope, not on the stream: a pane that asked quietly reads why from it.
    return envelope_error('', undefined, `${chalk.red(`pacs ${error_stripDebugPrefix(problem)}`)}\n${pacsRefusal_is([problem]) ? pacsRefusal_hint() : ''}`);
  }
  const model: PacsStudiesModel = studiesModel_build(studyIndex_get().studies_all(), ready.value, question, limit);
  studies_print(model);
  return envelope_ok('', { kind: PACS_STUDIES_MODEL_KIND, data: model });
}
