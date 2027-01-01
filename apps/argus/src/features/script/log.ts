/**
 * @file The log of the script screen (docs/stratus.adoc, D17): every line sent, printed, asked and answered, kept to its last lines, and what a line printed laid under the seat it was sent from, or under the seat whose task the screen follows. Built and held by the screen; reached through its face.
 *
 * Key components:
 * `ScriptLog`: the log's lines, and each seat's own.
 *
 * Typical usage:
 * ```ts
 * this.log.log_write('stratus> vm build store', 'sent');
 * ```
 *
 * Dependencies: the screen's face (`ScriptFace`).
 *
 * @module
 */
import type { ScriptFace } from './face.js';
import { SCRIPT_HEARD_KEY, type ScriptStep } from './model.js';
import { aliveHeard_mark } from '../../lcars/alive.js';
import { el } from '../takeover/el.js';
import { section_make } from '../takeover/sections.js';

/** How many log lines are kept. */
const LOG_LIMIT: number = 400;

/** How many lines of a step's output are shown in its box. */
const STEP_LOG_SHOWN: number = 80;

/**
 * Appends a line element to a log container, trimming oldest children past the limit and scrolling to the bottom.
 *
 * @param container - The container element.
 * @param line - The line element to append.
 * @param limit - Maximum number of child elements to keep.
 */
function logElement_append(container: HTMLElement, line: HTMLElement, limit: number): void {
  container.append(line);
  while (container.childElementCount > limit) container.firstElementChild?.remove();
  container.scrollTop = container.scrollHeight;
}

/**
 * The script screen's log, and what each line printed under its seat.
 *
 * @example
 * ```ts
 * protected readonly log: ScriptLog = new ScriptLog(this.face);
 * ```
 */
export class ScriptLog {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: ScriptFace) {}

  /**
   * Records a line printed while a step's command holds the lane, updating the live step log box if shown.
   *
   * @param step - The busy step key.
   * @param text - The printed line.
   */
  private busyStep_append(step: string, text: string): void {
    const lines: string[] = this.face.stepLogs.get(step) ?? [];
    lines.push(text);
    this.face.stepLogs.set(step, lines);
    if (this.face.view !== step) return;
    const box: HTMLElement | null = this.face.parts.body.querySelector('.tdc-steplog');
    if (box === null) return;
    box.querySelector('.tdc-quiet')?.remove();
    logElement_append(box, el('span', 'tdc-steplog-line', text), STEP_LOG_SHOWN);
  }

  /**
   * The log's own write: the line in the log, and what it printed under its seat.
   *
   * @param text - The line.
   * @param kind - What it is.
   *
   * @example
   * ```ts
   * this.log.log_write(text, kind);
   * ```
   */
  public log_write(text: string, kind: 'sent' | 'out' | 'ask' | 'answer' | 'note'): void {
    logElement_append(this.face.parts.log, el('span', `tdc-log-line tdc-log-${kind}`, text), LOG_LIMIT);
    if (kind !== 'out') return;
    aliveHeard_mark(SCRIPT_HEARD_KEY);
    if (this.face.busy !== null) {
      this.face.busyOut.push(text);
      if (this.face.busy.step !== null) this.busyStep_append(this.face.busy.step, text);
      return;
    }
    // A task followed with no line in this lane (its question answered here): what it prints lands under its seat.
    if (this.face.followStep !== null) {
      this.face.stepLogs.set(this.face.followStep, [...(this.face.stepLogs.get(this.face.followStep) ?? []), text].slice(-200));
    }
  }

  public stepLog_make(step: ScriptStep): HTMLElement {
    // What printed is dated with the line that printed it: an old answer never reads as what stands now.
    const from = this.face.stepLogFrom.get(step.key);
    const subtitle: string | undefined = this.face.busy?.step === step.key ? this.face.busy.line : from !== undefined ? `${from.line} · AT ${from.at.slice(11, 16)}` : undefined;
    const box: HTMLElement = section_make('OUTPUT', 'tdc-col-steplog', subtitle);
    const lines: HTMLElement = el('div', 'tdc-steplog');
    const shown: string[] = (this.face.stepLogs.get(step.key) ?? []).slice(-80);
    if (shown.length === 0) lines.append(el('span', 'tdc-quiet', step.running !== null ? `its task is running (${step.running}): press FOLLOW in the header to see its output here` : 'output appears here when you press RUN'));
    for (const one of shown) lines.append(el('span', 'tdc-steplog-line', one));
    box.append(lines);
    return box;
  }
}
