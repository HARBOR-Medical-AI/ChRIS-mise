/**
 * @file The look a person has chosen: the theme, and how a theme that folds its controls folds them. Kept in the browser
 * always, and in the person's ChRIS home when the session has one, so that it follows them to another machine.
 *
 * Key components:
 * - `LookChoices`, `look_parse`: the choices, and how a kept copy is read back.
 * - `lookPills_wire`: the header's pills, one a choice.
 * - `lookHome_wire`: the copy in the person's home.
 *
 * Typical usage:
 * ```ts
 * const look: Look = lookPills_wire(themePill);
 * void lookHome_wire(look, host.session_run);
 * ```
 *
 * Dependencies: the page's local storage, the theme pill, and for the home copy the session's `cat` and `config write`.
 *
 * @module
 */

import { home_path } from '@fnndsc/menu';

import { sound_play } from './sounds.js';
import type { ThemePill } from './themePill.js';
import { element_require } from '../frame/dom.js';

/** How a fold moves. */
export type LookFold = 'peel' | 'hinge' | 'pleat';

/** How long a fold takes. */
export type LookPace = 'quick' | 'normal' | 'slow';

/** Whether controls that come out move the content aside or lie over it. */
export type LookReveal = 'push' | 'cover';

/**
 * The choices, as they are kept.
 *
 * @example
 * ```ts
 * const choices: LookChoices = { fold: 'peel', pace: 'normal', reveal: 'push' };
 * ```
 */
export interface LookChoices {
  /** How a fold moves. */
  readonly fold: LookFold;
  /** How long it takes. */
  readonly pace: LookPace;
  /** What controls do to the content as they come out. */
  readonly reveal: LookReveal;
}

/** Each choice's values, in the order its pill walks them; the first is the default. */
export const LOOK_VALUES: { readonly [Key in keyof LookChoices]: readonly LookChoices[Key][] } = {
  fold: ['peel', 'hinge', 'pleat'],
  pace: ['normal', 'slow', 'quick'],
  reveal: ['push', 'cover'],
};

/** What a person who has chosen nothing gets. */
export const LOOK_DEFAULT: LookChoices = { fold: 'peel', pace: 'normal', reveal: 'push' };

/** The localStorage key the choices are kept under. */
export const LOOK_STORAGE_KEY: string = 'argus-look';

/** Where the copy in the person's ChRIS home stands. */
export const LOOK_HOME_FILE: string = '.config/argus/look.json';

/** How long the choices rest before they are written home, ms: a pill walked through three values is one write. */
export const LOOK_WRITE_REST_MS: number = 900;

/**
 * A copy as kept: the choices, and the theme when one was chosen.
 *
 * @example
 * ```ts
 * const kept: LookKept = { choices: LOOK_DEFAULT, theme: 'pharos' };
 * ```
 */
export interface LookKept {
  /** The choices. */
  readonly choices: LookChoices;
  /** The theme's key, or null when the copy names none. */
  readonly theme: string | null;
}

/**
 * What a line run in the session came to, as far as this module reads it.
 *
 * @example
 * ```ts
 * const answer: LookAnswer = { ok: true, text: '{}' };
 * ```
 */
export interface LookAnswer {
  /** Whether the line was done. */
  readonly ok: boolean;
  /** What it printed. */
  readonly text: string;
}

/**
 * The look on the page.
 *
 * @example
 * ```ts
 * look.change_hear((): void => { void look.kept_get(); });
 * ```
 */
export interface Look {
  /** What is chosen now. */
  kept_get(): LookKept;
  /** Puts a kept copy on the page. */
  kept_apply(kept: LookKept): void;
  /** Hears each choice the person makes. */
  change_hear(heard: () => void): void;
}

/**
 * Reads one choice out of a kept copy.
 *
 * @param held - The value as kept.
 * @param values - What it may be.
 * @returns The value, or the default when the copy holds something else.
 */
function choice_read<Value extends string>(held: unknown, values: readonly Value[]): Value {
  return values.find((value: Value): boolean => value === held) ?? (values[0] as Value);
}

/**
 * The value after this one, round to the first again.
 *
 * @param held - The value now.
 * @param values - What it may be, in order.
 * @returns The next.
 */
function value_next<Value extends string>(held: Value, values: readonly Value[]): Value {
  return values[(values.indexOf(held) + 1) % values.length] ?? held;
}

/**
 * Reads a kept copy back.
 *
 * @param text - The copy's text.
 * @returns The choices and the theme, or null when the text is no copy of them.
 *
 * @example
 * ```ts
 * look_parse('{"fold":"pleat","theme":"pharos"}')?.choices.fold; // 'pleat'
 * ```
 */
export function look_parse(text: string): LookKept | null {
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof read !== 'object' || read === null || Array.isArray(read)) return null;
  const held: Partial<Record<string, unknown>> = read;
  return {
    choices: {
      fold: choice_read(held['fold'], LOOK_VALUES.fold),
      pace: choice_read(held['pace'], LOOK_VALUES.pace),
      reveal: choice_read(held['reveal'], LOOK_VALUES.reveal),
    },
    theme: typeof held['theme'] === 'string' ? held['theme'] : null,
  };
}

/**
 * Writes a copy out.
 *
 * @param kept - The choices and the theme.
 * @returns The text to keep.
 *
 * @example
 * ```ts
 * look_format({ choices: LOOK_DEFAULT, theme: 'pharos' });
 * ```
 */
export function look_format(kept: LookKept): string {
  return `${JSON.stringify({ ...(kept.theme === null ? {} : { theme: kept.theme }), ...kept.choices }, null, 2)}\n`;
}

/**
 * Wires the header's pills, one a choice: each press walks to the next value, which the page wears at once as
 * `data-look-…` on its root element and this browser keeps.
 *
 * @param theme - The theme pill, whose choice is kept with these.
 * @returns The look, for the copy in the person's home.
 *
 * @example
 * ```ts
 * const look: Look = lookPills_wire(themePill_wire());
 * ```
 */
export function lookPills_wire(theme: Pick<ThemePill, 'scheme_get' | 'scheme_set' | 'change_hear'>): Look {
  const root: HTMLElement = document.documentElement;
  const hearers: Array<() => void> = [];
  let choices: LookChoices = LOOK_DEFAULT;
  const look_paint = (): void => {
    root.dataset['lookFold'] = choices.fold;
    root.dataset['lookPace'] = choices.pace;
    root.dataset['lookReveal'] = choices.reveal;
    element_require('look-fold').textContent = `FOLD ${choices.fold.toUpperCase()}`;
    element_require('look-pace').textContent = `SPEED ${choices.pace.toUpperCase()}`;
    element_require('look-reveal').textContent = `CONTROLS ${choices.reveal.toUpperCase()}`;
  };
  const look_keep = (): void => {
    try {
      window.localStorage.setItem(LOOK_STORAGE_KEY, look_format({ choices, theme: null }));
    } catch {
      // A browser without storage still wears the choice until the page is left.
    }
  };
  try {
    choices = look_parse(window.localStorage.getItem(LOOK_STORAGE_KEY) ?? '')?.choices ?? LOOK_DEFAULT;
  } catch {
    choices = LOOK_DEFAULT;
  }
  look_paint();
  /**
   * Wires one pill to walk its choice on by one.
   *
   * @param id - The pill's id.
   * @param walked - The choices with this pill's own moved on.
   */
  const pill_wire = (id: string, walked: () => LookChoices): void => {
    element_require(id).addEventListener('click', (): void => {
      choices = walked();
      look_paint();
      look_keep();
      sound_play('audio2');
      for (const hearer_call of hearers) hearer_call();
    });
  };
  pill_wire('look-fold', (): LookChoices => ({ ...choices, fold: value_next(choices.fold, LOOK_VALUES.fold) }));
  pill_wire('look-pace', (): LookChoices => ({ ...choices, pace: value_next(choices.pace, LOOK_VALUES.pace) }));
  pill_wire('look-reveal', (): LookChoices => ({ ...choices, reveal: value_next(choices.reveal, LOOK_VALUES.reveal) }));
  return {
    kept_get: (): LookKept => ({ choices, theme: theme.scheme_get() }),
    kept_apply: (kept: LookKept): void => {
      choices = kept.choices;
      look_paint();
      look_keep();
      if (kept.theme !== null) theme.scheme_set(kept.theme);
    },
    change_hear: (heard: () => void): void => {
      hearers.push(heard);
      theme.change_hear(heard);
    },
  };
}

/**
 * Keeps the look in the person's ChRIS home: the copy there is put on as the session opens, and written again after each
 * choice. A choice made while the copy was still being read stands, and is what gets written. A home that cannot be
 * read or written costs nothing: this browser's own copy is what the page wears.
 *
 * @param look - The look on the page.
 * @param lineRun - Runs a line in the session, quietly.
 *
 * @example
 * ```ts
 * void lookHome_wire(look, host.session_run);
 * ```
 */
export async function lookHome_wire(look: Look, lineRun: (line: string) => Promise<LookAnswer>): Promise<void> {
  const file: string = home_path(LOOK_HOME_FILE);
  const presses: string[] = [];
  let resting: ReturnType<typeof setTimeout> | null = null;
  look.change_hear((): void => {
    presses.push(look_format(look.kept_get()));
    if (resting !== null) clearTimeout(resting);
    resting = setTimeout((): void => {
      resting = null;
      void lineRun(`config write ${file} ${window.btoa(look_format(look.kept_get()))}`);
    }, LOOK_WRITE_REST_MS);
  });
  const answer: LookAnswer = await lineRun(`cat ${file}`);
  if (presses.length > 0 || !answer.ok) return;
  const kept: LookKept | null = look_parse(answer.text);
  if (kept !== null) look.kept_apply(kept);
}

/** The look, wired at page boot. */
export let look: Look | null = null;

/**
 * Keeps the look the page wired at boot.
 *
 * @param wired - The look.
 *
 * @example
 * ```ts
 * look_set(lookPills_wire(theme));
 * ```
 */
export function look_set(wired: Look): void {
  look = wired;
}
