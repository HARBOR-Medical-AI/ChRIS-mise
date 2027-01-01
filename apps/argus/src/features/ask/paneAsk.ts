/**
 * @file A question the surface asks, materialized on the pane that asked it.
 *
 * A transient question has to appear where the hand that provoked it is.
 * The console was the one place every question went, and a console can be
 * closed: PROCESS on a cohort asked for a name into a drawer of zero
 * height, so the press looked dead, the surface sat waiting on a question
 * nobody could see, and the next press was refused because one was already
 * open. A question nobody can see is a question nobody can answer.
 *
 * So a question the SURFACE puts — a name for this cohort, a title for this
 * run, a name for this directory — opens on the pane that asked, as a bar
 * of its own across its head: the question stated, the value editable, one
 * verb that commits reading what it will do, and ABANDON beside it. A
 * yes/no is two capsules instead of a field. Esc abandons wherever the
 * hands are. The bar belongs to the question and leaves with it.
 *
 * The console still holds the exchange — the asking and the answer both go
 * to the transcript through `ask_note` — so the scrollback remains the
 * whole story of the session. What changed is where the operator answers,
 * not what the session records. A question the SESSION puts still belongs
 * in the console, since that is where the session speaks; the console
 * exposes itself to carry it.
 *
 * @module
 */

import { more_wire } from '../roster/more.js';

/** What kind of value answers a question. */
export type PaneAskKind = 'text' | 'secret' | 'confirm' | 'choose';

/** One offered answer of a `choose` question: a pill, dimmed when it already holds. */
export interface PaneAskChoice {
  /** What the question answers when the pill is pressed. */
  value: string;
  /** What the pill reads, when not the value itself (EVERYONE for `o::r`). */
  label?: string;
  /** Already true of the subject (a tag the feed wears): shown, dimmed, not pressable. */
  held?: boolean;
}

/**
 * A question put on a pane.
 */
export interface PaneAskRequest {
  /** The question's own words. */
  message: string;
  /** What kind of value answers it. */
  kind: PaneAskKind;
  /** A value to offer, for a kind that takes one. */
  suggest?: string;
  /** The committing verb's words, reading what it will do. */
  commit?: string;
  /** For `choose`: the answers offered as pills, beside a field that takes a new one. */
  choices?: ReadonlyArray<PaneAskChoice>;
  /** The closing capsule's words (ABANDON unless a question that is answered several times names its own end, DONE). */
  close?: string;
}

/** The questions open on the surface, oldest first; Esc abandons the last. */
const open: Array<() => void> = [];

/**
 * Abandons the most recent question a pane carries.
 *
 * @returns Whether there was one to abandon.
 */
export function paneAsk_abandon(): boolean {
  const last: (() => void) | undefined = open[open.length - 1];
  if (last === undefined) return false;
  last();
  return true;
}

/**
 * Where an ask bar stands: across the pane's head, under its title bar and
 * its drawer, above whatever field the pane holds.
 *
 * @param pane - The pane root.
 * @returns The element the bar is inserted before, or null for the end.
 */
function seat_find(pane: HTMLElement): Element | null {
  const drawer: Element | null = pane.querySelector(':scope > .pane-drawer');
  if (drawer !== null) return drawer.nextElementSibling;
  const bar: Element | null = pane.querySelector(':scope > .lcars-terminal-header-bar');
  return bar === null ? pane.firstElementChild : bar.nextElementSibling;
}

/** A question's bar, made: its caption, and YES and NO for a confirm, or its choices, a field and ANSWER; ABANDON. */
interface AskBar {
  /** The bar. */
  bar: HTMLElement;
  /** The answer typed (unused by a confirm). */
  field: HTMLInputElement;
  /** YES (a confirm's). */
  yes: HTMLButtonElement;
  /** NO (a confirm's). */
  no: HTMLButtonElement;
  /** ANSWER (the field's). */
  commit: HTMLButtonElement;
  /** ABANDON. */
  abandon: HTMLButtonElement;
}

/**
 * Makes a question's bar: the glyph and the caption, then YES and NO for a confirm, or the choices as pills with a
 * field and ANSWER for any other kind; ABANDON last.
 *
 * @param request - The question.
 * @returns The bar and its controls.
 */
function askBar_make(request: PaneAskRequest): AskBar {
  const bar: HTMLElement = document.createElement('div');
  bar.className = request.kind === 'choose' ? 'ask-bar ask-bar-choose' : 'ask-bar';
  const glyph: HTMLElement = document.createElement('span');
  glyph.className = 'ask-bar-glyph';
  glyph.textContent = '?';
  const caption: HTMLElement = document.createElement('span');
  caption.className = 'ask-bar-caption';
  caption.textContent = request.message.trim();
  bar.append(glyph, caption);

  const field: HTMLInputElement = document.createElement('input');
  const yes: HTMLButtonElement = document.createElement('button');
  const no: HTMLButtonElement = document.createElement('button');
  const commit: HTMLButtonElement = document.createElement('button');
  const abandon: HTMLButtonElement = document.createElement('button');
  abandon.className = 'pacs-capsule ask-bar-abandon';
  abandon.textContent = request.close ?? 'ABANDON';
  abandon.title = 'abandon the question (Esc)';

  if (request.kind === 'confirm') {
    yes.className = 'pacs-capsule ask-bar-yes';
    yes.textContent = 'YES';
    no.className = 'pacs-capsule ask-bar-no';
    no.textContent = 'NO';
    bar.append(yes, no, abandon);
  } else {
    // A choice is a pill that answers on a press; the field beside them
    // takes an answer none of them is.
    for (const choice of request.choices ?? []) {
      const pill: HTMLButtonElement = document.createElement('button');
      pill.className = `pacs-capsule ask-bar-choice${choice.held === true ? ' ask-bar-held' : ''}`;
      pill.textContent = choice.label ?? choice.value;
      pill.dataset['value'] = choice.value;
      pill.disabled = choice.held === true;
      bar.append(pill);
    }
    field.className = 'ask-bar-field';
    field.spellcheck = false;
    if (request.kind === 'secret') field.type = 'password';
    else if (request.suggest !== undefined) field.value = request.suggest;
    commit.className = 'pacs-capsule ask-bar-commit';
    commit.textContent = request.commit ?? 'ANSWER';
    bar.append(field, commit, abandon);
  }
  return { bar, field, yes, no, commit, abandon };
}

/**
 * Opens a question on a pane and waits for its answer.
 *
 * One at a time per pane: a second question on a pane already carrying one
 * is refused rather than stacked, as the console refuses a second.
 *
 * @param pane - The pane root the question belongs to.
 * @param request - The question.
 * @param withdrawn - Aborted when its asker no longer wants the answer: this bar alone is abandoned.
 * @returns The answer, `'y'` or `'n'` for a confirm, null when abandoned.
 */
export function paneAsk_open(pane: HTMLElement, request: PaneAskRequest, withdrawn?: AbortSignal): Promise<string | null> {
  if (withdrawn?.aborted === true || pane.querySelector(':scope > .ask-bar') !== null) return Promise.resolve(null);

  const { bar, field, yes, no, commit, abandon } = askBar_make(request);

  const seat: Element | null = seat_find(pane);
  if (seat === null) pane.appendChild(bar);
  else pane.insertBefore(bar, seat);
  // The bar is exposed rather than simply present: a band that arrives
  // under the hand that provoked it, the way the drawer glides. Motion is
  // still a verb — this one is the answer to a press.
  window.requestAnimationFrame((): void => bar.classList.add('ask-bar-shown'));
  const standing: AbortController = new AbortController();
  more_wire(bar, { signal: standing.signal });

  return new Promise((resolve: (answer: string | null) => void): void => {
    let settled: boolean = false;
    const settle = (answer: string | null): void => {
      if (settled) return;
      settled = true;
      const index: number = open.indexOf(close);
      if (index >= 0) open.splice(index, 1);
      standing.abort();
      bar.remove();
      resolve(answer);
    };
    const close = (): void => settle(null);
    open.push(close);
    withdrawn?.addEventListener('abort', close, { once: true });

    const typed = (): void => {
      const wanted: string = field.value.trim();
      settle(wanted === '' ? null : wanted);
    };
    commit.addEventListener('click', typed);
    for (const pill of bar.querySelectorAll<HTMLButtonElement>('.ask-bar-choice')) {
      pill.addEventListener('click', (): void => settle(pill.dataset['value'] ?? null));
    }
    yes.addEventListener('click', (): void => settle('y'));
    no.addEventListener('click', (): void => settle('n'));
    abandon.addEventListener('click', close);
    bar.addEventListener('keydown', (event: KeyboardEvent): void => {
      // The bar owns its own keys: Enter answers, Esc abandons, and neither
      // reaches the stage behind it while a question is standing.
      if (event.key === 'Escape') { event.stopPropagation(); close(); return; }
      if (request.kind === 'confirm') {
        // A hand already on the keys should not have to reach for the
        // mouse, as the console's own confirm has always allowed.
        if (event.key === 'y' || event.key === 'Y') { event.stopPropagation(); settle('y'); }
        else if (event.key === 'n' || event.key === 'N') { event.stopPropagation(); settle('n'); }
        else if (event.key === 'Enter' && event.target === no) { event.stopPropagation(); settle('n'); }
        else if (event.key === 'Enter') { event.stopPropagation(); settle('y'); }
        return;
      }
      if (event.key === 'Enter') { event.stopPropagation(); typed(); }
    });
    if (request.kind === 'confirm') yes.focus();
    else { field.focus(); field.select(); }
  });
}
