/**
 * @file The commits of the script screen's seats (docs/stratus.adoc, D17; a-change-is-a-loop, clause 3): a line's pill, RUN under its line, and DECLARE beside BUILD on a seat that declares and builds; each says what it does, is held or asks the password where the session's door says so, and sends its line as typed. Built and held by the screen; reached through its face.
 *
 * Key components:
 * `LineRows`: a line's pill, RUN, DECLARE beside BUILD, the numbered line.
 *
 * Typical usage:
 * ```ts
 * const run: HTMLElement = this.rows.runRow_make(step, line);
 * ```
 *
 * Dependencies: the screen's face (`ScriptFace`).
 *
 * @module
 */
import type { ScriptFace } from './face.js';
import { lineYes_drop, type ScriptLine, type ScriptStep } from './model.js';
import { el } from '../takeover/el.js';
import { READ_ASKS, READ_HELD, type ReadHold } from '../takeover/tier.js';

/**
 * The commits a seat offers: a line's pill, RUN, and DECLARE beside BUILD, each sending its line as the operator could have typed it.
 *
 * @example
 * ```ts
 * protected readonly rows: LineRows = new LineRows(this.face);
 * ```
 */
export class LineRows {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: ScriptFace) {}

  /**
   * A pill that sends a line.
   *
   * @param label - Its word.
   * @param line - The line it sends.
   * @param step - The step whose body shows the output.
   * @param tone - How it is drawn.
   * @returns The pill.
   *
   * @example
   * ```ts
   * const on: HTMLButtonElement = this.face.rows.linePill_make('PROTECT · ON', `vm protect ${name} on`, step, 'quiet');
   * ```
   */
  public linePill_make(label: string, line: string, step: string | null, tone: 'plain' | 'bill' | 'destroy' | 'quiet' = 'plain'): HTMLButtonElement {
    // A line that would act, in a READ session: asked for the password first when the session can be raised, held when it cannot.
    const hold: ReadHold = this.face.hold_derive(line);
    const pill: HTMLButtonElement = el('button', `tdc-pill tdc-pill-${tone}${hold === 'asks' ? ' tdc-pill-asks' : ''}`, hold === 'held' ? `${label} · REFUSED` : label);
    pill.type = 'button';
    pill.title = hold === 'held' ? `refused: ${READ_HELD}` : hold === 'asks' ? `${READ_ASKS}: ${line}` : `runs: ${line}`;
    pill.disabled = hold === 'held' || this.face.acting_is();
    pill.addEventListener('click', (): void => { this.face.hooks.voice.pill(label); void this.line_sendRaised(line, step); });
    return pill;
  }

  /**
   * Sends a line, raising a READ session first when the line would act: the
   * password asked once, and the line sent only once the session is MANAGE.
   *
   * @param line - The line.
   * @param step - The step whose body shows the output.
   */
  private async line_sendRaised(line: string, step: string | null): Promise<void> {
    if (this.face.hold_derive(line) === 'asks' && this.face.hooks.elevate_ask !== null) {
      const raised: boolean = await this.face.hooks.elevate_ask(line);
      if (!raised) return;
    }
    await this.face.line_send(line, step);
  }

  /**
   * What a RUN pill says pressing it would do with a line, under the mode
   * the screen is in: refused, asking for the right to first, or sending.
   *
   * @param text - The line the pill sends.
   * @returns The pill's title.
   *
   * @example
   * run.title = this.runTitle_derive(line.text);
   */
  public runTitle_derive(text: string): string {
    const hold: ReadHold = this.face.hold_derive(text);
    return hold === 'held' ? `refused: ${READ_HELD}` : hold === 'asks' ? `${READ_ASKS}: ${text}` : `runs: ${text}`;
  }

  /**
   * What a BUILD pill says pressing it would do: the declaration sent and
   * then the build, or the refusal, as the build's line stands under the
   * mode the screen is in.
   *
   * @param declared - The declaring line.
   * @param built - The build's line.
   * @returns The pill's title.
   *
   * @example
   * build.title = this.buildTitle_derive(declared.text, built.text);
   */
  public buildTitle_derive(declared: string, built: string): string {
    const hold: ReadHold = this.face.hold_derive(built);
    return hold === 'held' ? `refused: ${READ_HELD}` : `runs: ${declared}, then ${built}${hold === 'asks' ? ` (${READ_ASKS})` : ''}`;
  }

  /**
   * Shuts a pill whose line still has a setting to fill in, and says which.
   *
   * @param pill - The pill.
   * @param word - Its word.
   */
  private needs_mark(pill: HTMLButtonElement, word: string): void {
    const missing: string[] = this.face.scriptSettings.missing_list();
    if (missing.length === 0) return;
    pill.disabled = true;
    pill.textContent = `${word} · NEEDS ${missing.join(', ')}`;
    pill.title = 'fill it in on SETTINGS first';
  }

  /**
   * The lines of a script that has settings, each as it will run with RUN
   * under it. No form edits them: a value is changed on SETTINGS, so the
   * script keeps its own words. A line marked `--yes` is sent without it,
   * so run alone it asks, and only the whole script answers for itself.
   *
   * @param step - The step.
   * @returns The blocks.
   *
   * @example
   * ```ts
   * form.append(...this.rows.settled_make(step));
   * ```
   */
  public settled_make(step: ScriptStep): HTMLElement[] {
    const answers: boolean = step.lines.some((line: ScriptLine): boolean => lineYes_drop(line.text) !== line.text);
    return [
      ...step.lines.flatMap((line: ScriptLine): HTMLElement[] => {
        const box: HTMLElement = this.lineBoxNumbered_make(line);
        // loop: ss-line-run
        const row: HTMLElement = this.runRow_make(step, { ...line, text: lineYes_drop(line.text) }, /^(?:cluster|vm) build\b/.test(line.text) ? 'bill' : 'plain');
        return [box, row];
      }),
      el('p', 'tdc-prose tdc-quiet', `The values in this line come from SETTINGS.${answers ? ' RUN here leaves off --yes, so it asks before it changes anything.' : ''}`),
    ];
  }

  public runRow_make(step: ScriptStep, line: ScriptLine, tone: 'plain' | 'bill' = 'plain', extra: HTMLElement[] = [], word: string = 'RUN'): HTMLElement {
    const commands: HTMLElement = el('div', 'tdc-commands');
    // The line is read when pressed, so an edit after the pill was drawn is what runs.
    const hold: ReadHold = this.face.hold_derive(line.text);
    const run: HTMLButtonElement = el('button', `tdc-pill tdc-pill-${tone} ss-run${hold === 'asks' ? ' tdc-pill-asks' : ''}`, hold === 'held' ? `${word} · REFUSED` : word);
    run.type = 'button';
    run.dataset['line'] = String(line.number);
    run.title = this.runTitle_derive(line.text);
    run.disabled = hold === 'held' || this.face.acting_is();
    run.addEventListener('click', (): void => { this.face.hooks.voice.pill(word); void this.line_sendRaised(line.text, step.key); });
    this.needs_mark(run, word);
    commands.append(run, ...extra);
    return commands;
  }

  /**
   * A declaring seat's pills: DECLARE sends the declaration alone, which
   * builds nothing; BUILD, in the billing tone, sends it and then its build,
   * whose plan, cost and question come before anything bills. Without a
   * build line under the seat, DECLARE alone.
   *
   * @param step - The seat.
   * @param declared - The declaration.
   * @param built - Its build line, or undefined.
   * @param extra - What stands after the pills (a teardown).
   * @returns The row.
   *
   * @example
   * ```ts
   * nodes.push(this.face.rows.declareRow_make(step, line, built));
   * ```
   */
  public declareRow_make(step: ScriptStep, declared: ScriptLine, built: ScriptLine | undefined, extra: HTMLElement[] = []): HTMLElement {
    // DECLARE writes a record only: its own quiet row, saying so, never beside the commit (the operator, 2026-11-05).
    const recordRow = (): HTMLElement => {
      // loop: ss-net-declare, ss-vm-declare
      const row: HTMLElement = this.runRow_make(step, declared, 'plain', [], 'DECLARE');
      row.classList.add('ss-record-only');
      row.prepend(el('span', 'tdc-commands-label', 'RECORD ONLY'));
      row.append(el('span', 'tdc-prose tdc-quiet', `records the declaration; builds and bills nothing${built !== undefined ? '. BUILD asks before it bills' : ''}`));
      return row;
    };
    if (built === undefined) {
      const row: HTMLElement = recordRow();
      row.append(...extra);
      return row;
    }
    const commands: HTMLElement = el('div', 'tdc-commands');
    commands.append(el('span', 'tdc-commands-label', 'THE COMMIT'));
    const hold: ReadHold = this.face.hold_derive(built.text);
    // loop: ss-net-build, ss-vm-build, vm-size-build
    const build: HTMLButtonElement = el('button', `tdc-pill tdc-pill-bill ss-build${hold === 'asks' ? ' tdc-pill-asks' : ''}`, hold === 'held' ? 'BUILD · REFUSED' : 'BUILD');
    build.type = 'button';
    build.dataset['line'] = String(declared.number);
    build.dataset['build'] = built.text;
    build.title = this.buildTitle_derive(declared.text, built.text);
    build.disabled = hold === 'held' || this.face.acting_is();
    build.addEventListener('click', (): void => { this.face.hooks.voice.pill('BUILD'); void this.face.declaredBuild_send(declared.text, built.text, step.key); });
    commands.append(build, ...extra);
    if (!this.face.offerDeclare_is()) return commands;
    const both: HTMLElement = el('div', 'ss-commit-rows');
    both.append(commands, recordRow());
    return both;
  }

  public lineBoxNumbered_make(line: ScriptLine): HTMLElement {
    const box: HTMLElement = this.face.lineBox_make(line);
    box.dataset['line'] = String(line.number);
    return box;
  }
}
