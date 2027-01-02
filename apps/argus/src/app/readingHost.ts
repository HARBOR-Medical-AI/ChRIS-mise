/**
 * @file The reading screen, as the host wires it: one imaging study over ARGUS, given back on STUDIES or Esc.
 *
 * It opens from a study's row in STUDIES, from the dashboard's tile, and by the sentence `study <folder>`. Leaving it
 * for an analysis or for the image pane puts that pane on the page that was beneath.
 *
 * Key components:
 * - `readingHost_wire`: the screen's verbs, bound to a host.
 * - `ReadingHostModule`: the verbs.
 *
 * Typical usage:
 * ```ts
 * const reading: ReadingHostModule = readingHost_wire(context, hooks);
 * reading.open('/SERVICES/PACS/SITE/patient/study');
 * ```
 *
 * Dependencies: the screen (`../features/reading/screen.ts`), the host's context.
 *
 * @module
 */
import type { HostContext } from './hostContext.js';
import { takeover_release, takeoverEscape_install } from './screenHost.js';
import type { ExecuteOutcome } from '../calypso/client.js';
import { ReadingScreen } from '../features/reading/screen.js';
import { synthVoice } from '../lcars/synth.js';

/**
 * The verbs of a wired host.
 *
 * @example
 * ```ts
 * terminal.line_note(reading.study_open(folder));
 * ```
 */
export interface ReadingHostModule {
  /** Opens a study, by its folder or a path in it; answers what happened, for the console. */
  study_open: (which: string) => string;
  /** Whether the screen is up. */
  active_is: () => boolean;
}

/**
 * What the screen's wire asks of the surface.
 *
 * @example
 * ```ts
 * const reading: ReadingHostModule = readingHost_wire(context, hooks);
 * ```
 */
export interface ReadingHostHooks {
  /** The address that serves a file. */
  url_resolve: (path: string) => string;
  /** The person's home folder, or null when it is not known. */
  home_get: () => string | null;
  /** Puts the study list on the page. */
  studies_show: () => void;
  /** Opens a folder's images in the image pane, beside the study list. */
  image_open: (folder: string) => void;
  /** Opens the analyses on a folder, beside the study list. */
  process_open: (folder: string) => void;
}

/**
 * Wires the reading screen to a host.
 *
 * @param context - The client and the console, read when needed.
 * @param hooks - What it asks of the surface.
 * @returns The screen's verbs.
 *
 * @example
 * ```ts
 * s.reading = readingHost_wire(s.context, hooks);
 * ```
 */
export function readingHost_wire(context: Pick<HostContext, 'client' | 'terminal'>, hooks: ReadingHostHooks): ReadingHostModule {
  let screen: ReadingScreen | null = null;
  let titleBefore: string = document.title;
  let focusBefore: Element | null = null;

  const screen_close = (): void => {
    if (screen === null) return;
    screen.screen_dispose();
    screen = null;
    takeover_release(titleBefore);
    if (focusBefore instanceof HTMLElement) focusBefore.focus({ preventScroll: true });
  };

  takeoverEscape_install((): ReadingScreen | null => screen, screen_close);

  return {
    study_open: (which: string): string => {
      const folder: string = which.replace(/\/+$/, '');
      if (!folder.startsWith('/')) return 'study <folder>   (a study\'s folder in ChRIS; `pacs studies` names them)';
      if (screen !== null) screen_close();
      titleBefore = document.title;
      focusBefore = document.activeElement;
      const leave_then = (act: (path: string) => void) => (path: string): void => { screen_close(); hooks.studies_show(); act(path); };
      const opened: ReadingScreen = new ReadingScreen({
        line_ask: (line: string): Promise<ExecuteOutcome> => context.client.line_execute(line, { silent: true, observe: false }),
        url_resolve: (path: string): string => hooks.url_resolve(path),
        home_get: (): string | null => hooks.home_get(),
        file_put: async (path: string, body: Blob): Promise<number> => {
          try {
            return (await fetch(hooks.url_resolve(path), { method: 'POST', body })).status;
          } catch {
            return 0;
          }
        },
        screen_leave: screen_close,
        pane_open: (folder: string): void => { leave_then(hooks.image_open)(folder); },
        process_open: (folder: string): void => { leave_then(hooks.process_open)(folder); },
        line_note: (line: string): void => { context.terminal.line_note(line); },
        press_sound: (word: string): void => { synthVoice.pill_play(word); },
      });
      screen = opened;
      document.body.append(opened.root);
      document.body.dataset['takeover'] = 'study';
      document.title = 'ARGUS · STUDY';
      synthVoice.preload();
      synthVoice.cue_play('open');
      void opened.study_open(folder);
      return `study ${folder}`;
    },
    active_is: (): boolean => screen !== null,
  };
}
