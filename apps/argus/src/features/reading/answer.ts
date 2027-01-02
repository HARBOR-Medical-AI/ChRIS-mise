/**
 * @file The session's answers the reading screen is made from: a study, and one series' images.
 *
 * Key components:
 * - `study_ask`: a study, its series, and the patient's other studies.
 * - `images_ask`: the files of one series, in the order they are scrolled through.
 *
 * Typical usage:
 * ```ts
 * const model: PacsStudyModel = await study_ask(hooks.ask, folder, false);
 * ```
 *
 * Dependencies: the `pacs.study` and `pacs.series` models (`@fnndsc/menu`).
 *
 * @module
 */
import {
  ansi_strip, PACS_SERIES_MODEL_KIND, PACS_STUDY_MODEL_KIND, pacsSeriesModelSchema, pacsStudyModelSchema, path_quote,
  type PacsSeriesModel, type PacsStudyModel, type WireEnvelope,
} from '@fnndsc/menu';

import type { ExecuteOutcome } from '../../calypso/client.js';

/** Asks the session a line, quietly. */
export type LineAsk = (line: string) => Promise<ExecuteOutcome>;

/**
 * What the session said in place of an answer.
 *
 * @param outcome - The line's outcome.
 * @returns Its first line, without the command's own name.
 */
function refusal_read(outcome: ExecuteOutcome): string {
  const said: string = outcome.envelopes.map((envelope: WireEnvelope): string => envelope.renderedErr ?? '').join('\n');
  const first: string = ansi_strip(said).trim().split('\n')[0] ?? '';
  return first.replace(/^(study|series|studies):\s*/, '') || 'the session gave no answer';
}

/**
 * Asks for a study.
 *
 * @param ask - Asks the session a line, quietly.
 * @param which - The study's folder, or a path in it.
 * @param look - Whether to count each series' images and name its middle one, which takes longer.
 * @returns The study.
 * @throws {Error} With the session's own words when it has no such study or could not read it.
 *
 * @example
 * ```ts
 * const model: PacsStudyModel = await study_ask(hooks.ask, folder, false);
 * ```
 */
export async function study_ask(ask: LineAsk, which: string, look: boolean): Promise<PacsStudyModel> {
  const outcome: ExecuteOutcome = await ask(look ? `pacs study ${path_quote(which)} --look` : `pacs study ${path_quote(which)}`);
  for (const envelope of outcome.envelopes) {
    if (envelope.model?.kind !== PACS_STUDY_MODEL_KIND) continue;
    const parsed = pacsStudyModelSchema.safeParse(envelope.model.data);
    if (parsed.success) return parsed.data;
  }
  throw new Error(refusal_read(outcome));
}

/**
 * Asks for the files of one series.
 *
 * @param ask - Asks the session a line, quietly.
 * @param folder - The series' folder.
 * @returns The files, in the order they are scrolled through.
 * @throws {Error} With the session's own words when it has no images or could not be read.
 *
 * @example
 * ```ts
 * const files: string[] = await images_ask(hooks.ask, series.folderPath);
 * ```
 */
export async function images_ask(ask: LineAsk, folder: string): Promise<string[]> {
  const outcome: ExecuteOutcome = await ask(`pacs series ${path_quote(folder)}`);
  for (const envelope of outcome.envelopes) {
    if (envelope.model?.kind !== PACS_SERIES_MODEL_KIND) continue;
    const parsed = pacsSeriesModelSchema.safeParse(envelope.model.data);
    const model: PacsSeriesModel | undefined = parsed.data;
    if (model !== undefined) return model.files;
  }
  throw new Error(refusal_read(outcome));
}
