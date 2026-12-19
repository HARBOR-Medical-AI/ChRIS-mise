/**
 * @file The parts of a script screen's frame its draws fill: the header in
 * the face, the body, the strip beside it where the engine asks, and the
 * log under them with the prompt a line is typed at.
 *
 * Key components:
 * - `ScreenParts`: the parts, as the screen holds them.
 * - `screenParts_build`: makes them into a frame, the prompt sending what is typed.
 *
 * Typical usage:
 * ```ts
 * this.parts = screenParts_build(this.frame, (typed: string): void => { void this.line_send(typed, null); });
 * ```
 *
 * Dependencies: the takeover frame, its element maker.
 *
 * @module
 */
import { el } from '../takeover/el.js';
import type { TakeoverFrame } from '../takeover/frame.js';

/**
 * The parts of the frame a script screen draws into.
 *
 * @example
 * ```ts
 * protected readonly parts: ScreenParts;
 * ```
 */
export interface ScreenParts {
  /** The header band, in the frame's face. */
  header: HTMLElement;
  /** The seat's body. */
  body: HTMLElement;
  /** Where the engine's question stands. */
  strip: HTMLElement;
  /** The log. */
  log: HTMLElement;
  /** The prompt's field. */
  input: HTMLInputElement;
  /** The prompt's label. */
  promptLabel: HTMLElement;
}

/**
 * Makes the screen's parts into its frame: header, body, strip, and the log with its prompt.
 *
 * @param frame - The frame.
 * @param typedSend - Sends a line typed at the prompt, trimmed and not empty.
 * @returns The parts.
 *
 * @example
 * ```ts
 * const parts: ScreenParts = screenParts_build(frame, (typed: string): void => { void screen.line_send(typed, null); });
 * ```
 */
export function screenParts_build(frame: TakeoverFrame, typedSend: (typed: string) => void): ScreenParts {
  const header: HTMLElement = el('header', 'tdc-header ss-header');
  frame.face.append(header);
  const body: HTMLElement = el('div', 'tdc-body ss-body');
  frame.body.append(body);
  const strip: HTMLElement = el('section', 'tdc-strip');
  strip.setAttribute('aria-label', 'Stratus asks');
  strip.hidden = true;
  frame.aside.append(strip);

  const foot: HTMLElement = el('section', 'tdc-foot');
  const log: HTMLElement = el('div', 'tdc-log');
  log.setAttribute('aria-live', 'polite');
  const line: HTMLElement = el('div', 'tdc-prompt');
  const promptLabel: HTMLElement = el('label', 'tdc-prompt-label', 'stratus ›');
  const input: HTMLInputElement = el('input', 'tdc-prompt-input');
  input.id = 'ss-prompt-input';
  promptLabel.setAttribute('for', input.id);
  input.placeholder = 'any command · play <script> --status · vm cost · scripts pull';
  input.spellcheck = false;
  input.autocomplete = 'off';
  input.addEventListener('keydown', (event: KeyboardEvent): void => {
    if (event.key !== 'Enter') return;
    const typed: string = input.value.trim();
    if (typed === '') return;
    input.value = '';
    typedSend(typed);
  });
  line.append(promptLabel, input);
  const logColumn: HTMLElement = el('div', 'tdc-log-column');
  logColumn.append(log, line);
  foot.append(logColumn);
  frame.log.append(foot);
  return { header, body, strip, log, input, promptLabel };
}
