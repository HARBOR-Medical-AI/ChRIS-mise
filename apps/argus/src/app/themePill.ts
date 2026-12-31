/**
 * @file The theme pill: the LCARS schemes a session may wear, the one each kind of session keeps, and the pill that cycles them.
 *
 * Key components:
 * - `themePill_wire`, `themePill_set`, `themePill`: the pill and the one the page keeps.
 * - `LCARS_SCHEMES`: the schemes a session may wear.
 *
 * Typical usage:
 * ```ts
 * themePill_set(themePill_wire());
 * ```
 *
 * Dependencies: the page's local storage and its `data-theme`.
 *
 * @module
 */
import { sound_play } from './sounds.js';
import { element_require } from '../frame/dom.js';

/**
 * The themes the pill cycles through: four schemes of the imported look,
 * and PHAROS, the house visual language in its clinical palette (docs/pharos.adoc),
 * which is not a scheme of that look but a theme of its own on the same
 * tokens.
 */
export const LCARS_SCHEMES: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'lower-decks', label: 'LOWER DECKS' },
  { key: 'gold', label: 'CERRITOS GOLD' },
  { key: 'medical', label: 'MEDICAL' },
  { key: 'nemesis', label: 'NEMESIS' },
  { key: 'pharos', label: 'PHAROS' },
];

/**
 * The session a theme is kept for: a ChRIS session and a stratus session
 * each keep their own choice in this browser, so neither leaks into the
 * other. ChRIS starts in MEDICAL (sickbay); the cloud starts in LOWER DECKS.
 */
export type ThemeSession = 'chris' | 'stratus';

/** The localStorage key remembering the theme, by session. */
export const LCARS_STORAGE_KEYS: Readonly<Record<ThemeSession, string>> = { chris: 'argus-theme', stratus: 'argus-theme-stratus' };

/** The key a ChRIS choice was remembered under before the attribute was renamed. */
export const LCARS_STORAGE_KEY_FORMER: string = 'argus-lcars';

/** The scheme a browser that has never chosen one starts in, by session. */
export const LCARS_DEFAULT_KEYS: Readonly<Record<ThemeSession, string>> = { chris: 'medical', stratus: 'lower-decks' };

/** Scheme keys that were renamed, so a remembered choice survives. */
export const LCARS_RENAMED: Readonly<Record<string, string>> = { sickbay: 'medical' };

/** The theme pill, once wired: told which session the page runs over, once that is known. */
export interface ThemePill {
  /** Paints the theme this session keeps (its own remembered choice, else its own default). */
  session_set(session: ThemeSession): void;
  /** The theme on the page, by its key. */
  scheme_get(): string;
  /** Puts a theme on, by its key, and keeps it for this session; an unknown key changes nothing. */
  scheme_set(key: string): void;
  /** Hears each press that changes the theme. */
  change_hear(heard: () => void): void;
}

/**
 * Wires the theme pill: each press advances to the next theme. The theme
 * is one declaration (`data-theme` on the root element); the palettes and
 * the ornament live in CSS. The choice persists per browser and per session:
 * the page boots as a ChRIS session and is told otherwise once the backend
 * has answered.
 *
 * @returns The pill, to be told the session.
 *
 * @example
 * ```ts
 * themePill_set(themePill_wire());
 * ```
 */
export function themePill_wire(): ThemePill {
  const pill: HTMLElement = element_require('theme-pill');
  let session: ThemeSession = 'chris';
  let index: number = 0;
  const hearers: Array<() => void> = [];
  const index_read = (): number => {
    const fallback: number = Math.max(LCARS_SCHEMES.findIndex((scheme): boolean => scheme.key === LCARS_DEFAULT_KEYS[session]), 0);
    try {
      const saved: string | null = window.localStorage.getItem(LCARS_STORAGE_KEYS[session]) ?? (session === 'chris' ? window.localStorage.getItem(LCARS_STORAGE_KEY_FORMER) : null);
      // A remembered scheme survives its own renaming; a browser that never
      // chose gets the session's default rather than whichever scheme is listed first.
      const wanted: string | null = saved === null ? null : (LCARS_RENAMED[saved] ?? saved);
      const found: number = LCARS_SCHEMES.findIndex((scheme): boolean => scheme.key === wanted);
      return found >= 0 ? found : fallback;
    } catch {
      return fallback;
    }
  };
  // The scheme lives on the root element: the theme's derived variables
  // (--panel-4-color and kin) are resolved where they are defined — :root —
  // so a body-level override would leave them holding the original palette.
  const root: HTMLElement = document.documentElement;
  const paint = (): void => {
    const scheme = LCARS_SCHEMES[index] ?? LCARS_SCHEMES[0]!;
    if (scheme.key === 'lower-decks') {
      delete root.dataset['theme'];
    } else {
      root.dataset['theme'] = scheme.key;
    }
    pill.textContent = scheme.label;
  };
  const scheme_keep = (): void => {
    try {
      window.localStorage.setItem(LCARS_STORAGE_KEYS[session], LCARS_SCHEMES[index]?.key ?? 'lower-decks');
    } catch {
      // A browser without storage still gets the session-long choice.
    }
  };
  index = index_read();
  paint();
  pill.addEventListener('click', (): void => {
    index = (index + 1) % LCARS_SCHEMES.length;
    paint();
    scheme_keep();
    for (const hearer_call of hearers) hearer_call();
    sound_play('audio2');
  });
  return {
    session_set: (wanted: ThemeSession): void => {
      if (wanted === session) return;
      session = wanted;
      index = index_read();
      paint();
    },
    scheme_get: (): string => LCARS_SCHEMES[index]?.key ?? LCARS_DEFAULT_KEYS[session],
    scheme_set: (key: string): void => {
      const found: number = LCARS_SCHEMES.findIndex((scheme): boolean => scheme.key === key);
      if (found < 0 || found === index) return;
      index = found;
      paint();
      scheme_keep();
    },
    change_hear: (heard: () => void): void => { hearers.push(heard); },
  };
}

/** The theme pill, wired at page boot; told the session once the backend has answered. */
export let themePill: ThemePill | null = null;

/**
 * Keeps the theme pill the page wired at boot.
 *
 * @param pill - The pill.
 *
 * @example
 * ```ts
 * themePill_set(themePill_wire());
 * ```
 */
export function themePill_set(pill: ThemePill): void {
  themePill = pill;
}
