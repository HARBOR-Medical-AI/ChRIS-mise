/**
 * @file The session's answer to `pacs studies`, read for the screens that show it: the STUDIES pane and the dashboard's tile.
 *
 * Key components:
 * - `studies_ask`: asks the session, and gives the studies or the reason there are none.
 * - `StudiesAnswer`: either.
 *
 * Typical usage:
 * ```ts
 * const answer: StudiesAnswer = await studies_ask(hooks.ask, 'brain mr', 200);
 * ```
 *
 * Dependencies: the `pacs.studies` model (`@fnndsc/menu`).
 */
import { ansi_strip, PACS_STUDIES_MODEL_KIND, pacsStudiesModelSchema, path_quote, type PacsStudiesModel, type WireEnvelope } from '@fnndsc/menu';

import type { ExecuteOutcome } from '../../calypso/client.js';

/** The studies ChRIS holds, or why they cannot be shown: this account may not read them, or the question failed. */
export type StudiesAnswer = StudiesHeld | StudiesRefusal;

/** The session gave its studies. */
interface StudiesHeld {
  /** That it did. */
  kind: 'studies';
  /** The studies. */
  model: PacsStudiesModel;
}

/** The session gave none. */
interface StudiesRefusal {
  /** Why: this account may not read imaging, or the question failed. */
  kind: 'denied' | 'failed';
  /** What the session said of it; empty when it said nothing. */
  reason: string;
}

/**
 * The line that asks for studies.
 *
 * @param question - The words a study must hold, as typed; empty for all.
 * @param limit - How many to give.
 * @returns The line.
 *
 * @example
 * ```ts
 * studiesLine_build('brain mr', 200); // pacs studies 'brain' 'mr' --limit 200
 * ```
 */
export function studiesLine_build(question: string, limit: number): string {
  // A word that begins with a dash would be read as an option.
  const words: string[] = question.split(/\s+/).map((word: string): string => word.replace(/^-+/, '')).filter((word: string): boolean => word !== '');
  return ['pacs studies', ...words.map((word: string): string => path_quote(word)), `--limit ${String(limit)}`].join(' ');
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
export async function studies_ask(ask: (line: string) => Promise<ExecuteOutcome>, question: string, limit: number): Promise<StudiesAnswer> {
  try {
    const outcome: ExecuteOutcome = await ask(studiesLine_build(question, limit));
    const model: PacsStudiesModel | null = studiesModel_read(outcome.envelopes);
    if (model !== null) return { kind: 'studies', model };
    const said: string = outcome.envelopes.map((envelope: WireEnvelope): string => `${envelope.rendered} ${envelope.renderedErr ?? ''}`).join(' ');
    const reason: string = ansi_strip(said).trim().split('\n')[0] ?? '';
    return { kind: said.includes('pacs_users') ? 'denied' : 'failed', reason };
  } catch (error: unknown) {
    return { kind: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
}
