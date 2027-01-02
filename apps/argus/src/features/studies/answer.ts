/**
 * @file The session's answer to `pacs studies` and `pacs series`, read for the screens that show it: the STUDIES pane and the dashboard's tile.
 *
 * Key components:
 * - `studies_ask`, `series_ask`: ask the session, and give what ChRIS holds or the reason there is none.
 * - `HeldAnswer`: either.
 *
 * Typical usage:
 * ```ts
 * const answer: StudiesAnswer = await studies_ask(hooks.ask, 'brain mr', 200);
 * ```
 *
 * Dependencies: the `pacs.studies` and `pacs.series` models (`@fnndsc/menu`).
 *
 * @module
 */
import {
  ansi_strip, PACS_SERIES_LIST_MODEL_KIND, PACS_STUDIES_MODEL_KIND, pacsSeriesListModelSchema, pacsStudiesModelSchema, path_quote,
  type PacsSeriesListModel, type PacsStudiesModel, type WireEnvelope,
} from '@fnndsc/menu';

import type { ExecuteOutcome } from '../../calypso/client.js';

/** What ChRIS holds, or why it cannot be shown: this account may not read it, or the question failed. */
export type HeldAnswer<M> = HeldGiven<M> | HeldRefusal;

/** The studies ChRIS holds, or why they cannot be shown. */
export type StudiesAnswer = HeldAnswer<PacsStudiesModel>;

/** The session gave its list. */
interface HeldGiven<M> {
  /** That it did. */
  kind: 'held';
  /** The list. */
  model: M;
}

/** The session gave none. */
interface HeldRefusal {
  /** Why: this account may not read imaging, or the question failed. */
  kind: 'denied' | 'failed';
  /** What the session said of it; empty when it said nothing. */
  reason: string;
}

/** Asks the session a line, quietly. */
type LineAsk = (line: string) => Promise<ExecuteOutcome>;

/**
 * The line that asks for studies or series.
 *
 * @param verb - Which of the two.
 * @param question - The words each must hold, as typed; empty for all.
 * @param limit - How many to give.
 * @returns The line.
 *
 * @example
 * ```ts
 * heldLine_build('studies', 'brain mr', 200); // pacs studies 'brain' 'mr' --limit 200
 * ```
 */
export function heldLine_build(verb: 'studies' | 'series', question: string, limit: number): string {
  // A word that begins with a dash would be read as an option.
  const words: string[] = question.split(/\s+/).map((word: string): string => word.replace(/^-+/, '')).filter((word: string): boolean => word !== '');
  return [`pacs ${verb}`, ...words.map((word: string): string => path_quote(word)), `--limit ${String(limit)}`].join(' ');
}

/**
 * Reads the studies out of the envelopes a line answered with.
 *
 * @param envelopes - The line's envelopes.
 * @returns The studies, or null when none of them carries any.
 *
 * @example
 * ```ts
 * studiesModel_read(outcome.envelopes)?.matched;
 * ```
 */
export function studiesModel_read(envelopes: ReadonlyArray<WireEnvelope>): PacsStudiesModel | null {
  for (const envelope of envelopes) {
    if (envelope.model?.kind !== PACS_STUDIES_MODEL_KIND) continue;
    const parsed = pacsStudiesModelSchema.safeParse(envelope.model.data);
    if (parsed.success) return parsed.data;
  }
  return null;
}

/**
 * Reads the series out of the envelopes a line answered with.
 *
 * @param envelopes - The line's envelopes.
 * @returns The series, or null when none of them carries any.
 *
 * @example
 * ```ts
 * seriesModel_read(outcome.envelopes)?.matched;
 * ```
 */
export function seriesModel_read(envelopes: ReadonlyArray<WireEnvelope>): PacsSeriesListModel | null {
  for (const envelope of envelopes) {
    if (envelope.model?.kind !== PACS_SERIES_LIST_MODEL_KIND) continue;
    const parsed = pacsSeriesListModelSchema.safeParse(envelope.model.data);
    if (parsed.success) return parsed.data;
  }
  return null;
}

/**
 * Asks the session a line and reads its list.
 *
 * @param ask - Asks the session a line, quietly.
 * @param line - The line.
 * @param modelRead - Reads the list out of the answer.
 * @returns The list, or why there is none.
 */
async function held_ask<M>(ask: LineAsk, line: string, modelRead: (envelopes: ReadonlyArray<WireEnvelope>) => M | null): Promise<HeldAnswer<M>> {
  try {
    const outcome: ExecuteOutcome = await ask(line);
    const model: M | null = modelRead(outcome.envelopes);
    if (model !== null) return { kind: 'held', model };
    const said: string = outcome.envelopes.map((envelope: WireEnvelope): string => `${envelope.rendered} ${envelope.renderedErr ?? ''}`).join(' ');
    const reason: string = ansi_strip(said).trim().split('\n')[0] ?? '';
    return { kind: said.includes('pacs_users') ? 'denied' : 'failed', reason };
  } catch (error: unknown) {
    return { kind: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Asks the session for studies.
 *
 * @param ask - Asks the session a line, quietly.
 * @param question - The words a study must hold, as typed; empty for all.
 * @param limit - How many to give.
 * @returns The studies, or why there are none.
 *
 * @example
 * ```ts
 * const answer: StudiesAnswer = await studies_ask(hooks.ask, '', 200);
 * ```
 */
export function studies_ask(ask: LineAsk, question: string, limit: number): Promise<StudiesAnswer> {
  return held_ask(ask, heldLine_build('studies', question, limit), studiesModel_read);
}

/**
 * Asks the session for series, whichever study they are in.
 *
 * @param ask - Asks the session a line, quietly.
 * @param question - The words a series must carry, as typed; empty for all.
 * @param limit - How many to give.
 * @returns The series, or why there are none.
 *
 * @example
 * ```ts
 * const answer: HeldAnswer<PacsSeriesListModel> = await series_ask(hooks.ask, 'mprage', 200);
 * ```
 */
export function series_ask(ask: LineAsk, question: string, limit: number): Promise<HeldAnswer<PacsSeriesListModel>> {
  return held_ask(ask, heldLine_build('series', question, limit), seriesModel_read);
}
