/**
 * @file The strip of the script screen (docs/stratus.adoc, D17; a-change-is-a-loop, clause 4): the question the engine put, standing with its answers until it is answered, and the errand pane in the body where a secret is typed. Built and held by the screen; reached through its face; a screen built on this one sets the strip's words its way after it is drawn.
 *
 * Key components:
 * `ScreenStrip`: the strip's question and its answers, the errand pane.
 *
 * Typical usage:
 * ```ts
 * this.strip.strip_paint();
 * ```
 *
 * Dependencies: the screen's face (`ScriptFace`).
 *
 * @module
 */
import type { ScriptFace } from './face.js';
import type { OpenAsk } from './hooks.js';
import { askEffect_derive, askForm_derive, type AskEffect } from './model.js';
import { el } from '../takeover/el.js';
import { raiseBar_make } from '../takeover/raise.js';

/**
 * The script screen's strip, where the engine's question stands, and the errand pane a secret is asked in.
 *
 * @example
 * ```ts
 * protected readonly strip: ScreenStrip = new ScreenStrip(this.face);
 * ```
 */
export class ScreenStrip {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: ScriptFace) {}

  /**
   * The strip's own drawing: the question standing, or nothing.
   *
   * @example
   * ```ts
   * this.strip.strip_paint();
   * ```
   */
  public strip_paint(): void {
    const strip: HTMLElement = this.face.parts.strip;
    strip.replaceChildren();
    // A hidden word is asked on the errand bar (body_draw), never on the strip.
    strip.hidden = this.face.ask === null || this.face.ask.kind === 'secret';
    if (this.face.ask === null || this.face.ask.kind === 'secret') return;
    const ask: OpenAsk = this.face.ask;
    // What a yes does, and the name typed back, are the question's purpose's (STRATUS_PROMPTS), never its words.
    const form = askForm_derive(ask.about, ask.kind);
    const effect: AskEffect = askEffect_derive(ask.about);
    const destroying: boolean = effect.effect === 'destroys';
    const billing: boolean = effect.effect === 'bills';
    strip.dataset['tone'] = destroying ? 'destroy' : billing ? 'bill' : 'plain';
    const words: HTMLElement = el('div', 'tdc-strip-words');
    words.append(el('span', 'tdc-strip-title', 'STRATUS ASKS'), el('span', 'tdc-strip-text', ask.message));
    strip.append(words);
    if (form === 'yes-no') {
      this.yesNoPills_append(strip, ask, destroying, billing);
      return;
    }
    this.inputPrompt_append(strip, ask, form, effect, destroying);
  }

  /**
   * Appends the CONTINUE and STOP pills for a yes-or-no prompt on the strip.
   *
   * @param strip - The strip element receiving the buttons.
   * @param ask - The active question.
   * @param destroying - Whether a positive answer destroys resources.
   * @param billing - Whether a positive answer incurs billing.
   */
  private yesNoPills_append(strip: HTMLElement, ask: OpenAsk, destroying: boolean, billing: boolean): void {
    // loop: confirm
    const go: HTMLButtonElement = el('button', `tdc-pill ${destroying ? 'tdc-pill-destroy' : billing ? 'tdc-pill-bill' : 'tdc-pill-plain'}`, 'CONTINUE');
    go.type = 'button';
    go.addEventListener('click', (): void => { this.face.hooks.voice.pill('CONTINUE'); this.face.log_add('y', 'answer'); ask.answer('y'); });
    const stop: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', 'STOP');
    stop.type = 'button';
    stop.addEventListener('click', (): void => { this.face.hooks.voice.pill('STOP'); this.face.log_add('n', 'answer'); ask.answer('n'); });
    strip.append(go, stop);
  }

  /**
   * Appends the text input, submit pill, and stop pill for an open or name-confirmation prompt.
   *
   * @param strip - The strip element receiving the input controls.
   * @param ask - The active question.
   * @param form - Whether the prompt asks for a resource name or free text.
   * @param effect - The derived effect and target name of the prompt.
   * @param destroying - Whether the prompt confirms a destructive action.
   */
  private inputPrompt_append(strip: HTMLElement, ask: OpenAsk, form: 'name' | 'text', effect: AskEffect, destroying: boolean): void {
    const input: HTMLInputElement = el('input', 'tdc-strip-input');
    input.id = 'ss-strip-input';
    input.type = ask.kind === 'secret' ? 'password' : 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    if (form === 'name') input.placeholder = effect.name ?? '';
    const label: HTMLElement = el('label', 'tdc-pair-label', form === 'name' ? 'NAME' : ask.kind === 'secret' ? 'HIDDEN' : 'ANSWER');
    label.setAttribute('for', input.id);
    // loop: confirm
    const send: HTMLButtonElement = el('button', `tdc-pill ${destroying ? 'tdc-pill-destroy' : 'tdc-pill-plain'}`, form === 'name' ? 'DESTROY' : 'SEND');
    send.type = 'button';
    const answer = (): void => {
      if (send.disabled) return;
      this.face.hooks.voice.pill(send.textContent ?? '');
      this.face.log_add(ask.kind === 'secret' ? '(hidden)' : input.value, 'answer');
      ask.answer(input.value);
    };
    if (form === 'name') {
      send.disabled = true;
      input.addEventListener('input', (): void => { send.disabled = input.value.trim() === ''; });
    }
    send.addEventListener('click', answer);
    input.addEventListener('keydown', (event: KeyboardEvent): void => { if (event.key === 'Enter') answer(); });
    const stop: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', 'STOP');
    stop.type = 'button';
    stop.addEventListener('click', (): void => { this.face.hooks.voice.pill('STOP'); this.face.log_add('(declined)', 'answer'); ask.answer(''); });
    strip.append(label, input, send, stop);
    queueMicrotask((): void => input.focus());
  }

  /**
   * A hidden word asked stands as an errand bar across the top of the body, whichever view shows; the strip is for words seen.
   *
   * @example
   * ```ts
   * this.strip.errand_place();
   * ```
   */
  public errand_place(): void {
    if (this.face.ask === null || this.face.ask.kind !== 'secret') return;
    this.face.parts.body.prepend(this.face.errand_make(this.face.ask));
  }

  /**
   * The errand pane's own make: a secret asked in the pane, as the script screen draws it. The
   * question this page asked to raise the session (`about.raise`) is the door instead, in the
   * page's own words (takeover/raise.ts).
   *
   * @param ask - The question standing.
   * @returns The pane.
   *
   * @example
   * ```ts
   * return this.strip.errandPlain_make(ask);
   * ```
   */
  public errandPlain_make(ask: OpenAsk): HTMLElement {
    if (ask.about.raise !== null) return raiseBar_make(ask.about.raise, ask.answer, (label: string): void => { this.face.hooks.voice.pill(label); }, (text: string): void => { this.face.log_add(text, 'answer'); });
    const bar: HTMLElement = el('div', 'errand-bar ss-errand');
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Enter a secret');
    const caption: HTMLElement = el('span', 'errand-caption', ask.message.trim());
    const field: HTMLInputElement = el('input', 'errand-path ss-errand-input');
    field.id = 'ss-errand-input';
    field.type = 'password';
    field.autocomplete = 'new-password';
    field.spellcheck = false;
    field.setAttribute('aria-label', 'Secret');
    const commit: HTMLButtonElement = el('button', 'pacs-capsule errand-commit', 'SEND');
    commit.type = 'button';
    const stop: HTMLButtonElement = el('button', 'pacs-capsule ss-errand-stop', 'STOP');
    stop.type = 'button';
    const answer = (): void => {
      const value: string = field.value;
      field.value = '';
      this.face.hooks.voice.pill('SEND');
      this.face.log_add('(hidden)', 'answer');
      ask.answer(value);
    };
    commit.addEventListener('click', answer);
    field.addEventListener('keydown', (event: KeyboardEvent): void => { if (event.key === 'Enter') answer(); });
    stop.addEventListener('click', (): void => { field.value = ''; this.face.hooks.voice.pill('STOP'); this.face.log_add('(declined)', 'answer'); ask.answer(''); });
    bar.append(caption, field, commit, stop);
    queueMicrotask((): void => field.focus());
    return bar;
  }
}
