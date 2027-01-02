/**
 * @file The frame of the reading screen: the patient on the left, the image tools on the right, and the words above
 * and below the images.
 *
 * Key components:
 * - `ReadingFrame`: the frame, with the places its parts go.
 * - `FrameHooks`: what its own controls ask of the screen.
 *
 * Typical usage:
 * ```ts
 * const frame: ReadingFrame = new ReadingFrame(rail.root, hooks);
 * frame.body.append(series.root, grid, measures.root);
 * ```
 *
 * Dependencies: a DOM, and the sheet `lcars/reading.css`.
 *
 * @module
 */
import { ACTIVITY_IDLE, activity_derive, type PacsHeldStudy } from '@fnndsc/menu';

import { study_name } from './hang.js';
import { aliveText_make } from '../../lcars/alive.js';
import { el } from '../takeover/el.js';

/**
 * What the frame's own controls ask of the screen.
 *
 * @example
 * ```ts
 * const frame: ReadingFrame = new ReadingFrame(rail.root, hooks);
 * ```
 */
export interface FrameHooks {
  /** Back to the study list. */
  screen_leave: () => void;
  /** A study of the patient's was pressed. */
  study_press: (study: PacsHeldStudy) => void;
  /** COMPARE was pressed. */
  compare_press: () => void;
  /** PROCESS was pressed. */
  process_press: () => void;
}

/**
 * Words for something still going on, which breathe until it is done.
 *
 * @param words - The words.
 * @returns The words, alive.
 *
 * @example
 * ```ts
 * status.replaceChildren(busyWords_make('READING 40 OF 261 IMAGES'));
 * ```
 */
function busyWords_make(words: string): HTMLElement {
  const now: number = Date.now();
  return aliveText_make(activity_derive({ ...ACTIVITY_IDLE, state: 'running', what: words, heardAt: now, followed: true }, now, { running: words }));
}

/**
 * How the patient's studies stand on the left.
 *
 * @example
 * ```ts
 * frame.studies_show(standing);
 * ```
 */
export interface StudiesStanding {
  /** The patient's studies, the latest first. */
  studies: ReadonlyArray<PacsHeldStudy>;
  /** The folders of those on screen. */
  shown: ReadonlySet<string>;
  /** Whether COMPARE waits for a study to be pressed. */
  picking: boolean;
  /** Whether two studies are side by side. */
  comparing: boolean;
}

/**
 * Makes a button.
 *
 * @param className - Its class.
 * @param word - The word on it.
 * @param press - What a press does.
 * @returns The button.
 */
function button_make(className: string, word: string, press: () => void): HTMLButtonElement {
  const button: HTMLButtonElement = el('button', className, word);
  button.type = 'button';
  button.addEventListener('click', press);
  return button;
}

/**
 * The frame of the reading screen.
 *
 * @example
 * ```ts
 * const frame: ReadingFrame = new ReadingFrame(rail.root, hooks);
 * ```
 */
export class ReadingFrame {
  /** The screen's root. */
  public readonly root: HTMLElement = el('div', 'rd-screen');
  /** Where the series, the images and the measurements go. */
  public readonly body: HTMLElement = el('div', 'rd-body');
  private readonly studies: HTMLElement = el('div', 'rd-studies');
  private readonly patient: HTMLElement = el('span', 'rd-top-patient');
  private readonly title: HTMLElement = el('span', 'rd-top-title');
  private readonly views: HTMLElement = el('span', 'rd-top-views');
  private readonly status: HTMLElement = el('span', 'rd-foot-status');
  private readonly tools: HTMLButtonElement;
  private readonly compare: HTMLButtonElement;

  /**
   * Makes the frame.
   *
   * @param rail - The image tools.
   * @param hooks - What its own controls ask of the screen.
   */
  constructor(rail: HTMLElement, private readonly hooks: FrameHooks) {
    this.root.id = 'reading-screen';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Imaging study');
    const back: HTMLButtonElement = button_make('rd-back', 'STUDIES', (): void => { this.hooks.screen_leave(); });
    back.title = 'Back to the list of studies (Esc)';
    const top: HTMLElement = el('header', 'rd-top');
    top.append(this.patient, this.title, el('span', 'rd-top-fill'), this.views);
    // A finger has little room beside the images: the tools begin folded there, and their corner opens them.
    const coarse: boolean = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 900;
    this.tools = button_make('rd-corner', 'TOOLS', (): void => { this.tools_fold(this.root.dataset['tools'] !== 'folded'); });
    const side: HTMLElement = el('nav', 'rd-side');
    side.setAttribute('aria-label', 'Patient');
    this.compare = button_make('rd-side-act', 'COMPARE', (): void => { this.hooks.compare_press(); });
    this.compare.title = 'Put another study of this patient beside this one';
    const process: HTMLButtonElement = button_make('rd-side-act', 'PROCESS', (): void => { this.hooks.process_press(); });
    process.title = 'Run an analysis on this study';
    side.append(this.studies, this.compare, process, el('div', 'rd-side-rest'));
    const foot: HTMLElement = el('footer', 'rd-foot');
    this.status.setAttribute('role', 'status');
    foot.append(el('span', 'rd-foot-fill'), this.status);
    this.root.append(back, top, this.tools, side, this.body, rail, el('div', 'rd-corner-low'), foot, el('div', 'rd-corner-low rd-corner-right'));
    this.compare.hidden = true;
    this.tools_fold(coarse);
  }

  /**
   * Folds the tools away, or brings them back.
   *
   * @param away - Whether they go.
   *
   * @example
   * ```ts
   * frame.tools_fold(true);
   * ```
   */
  public tools_fold(away: boolean): void {
    this.root.dataset['tools'] = away ? 'folded' : 'open';
    this.tools.setAttribute('aria-expanded', String(!away));
    this.tools.title = away ? 'Show the image tools' : 'Fold the image tools away';
  }

  /**
   * Names the patient and the study.
   *
   * @param study - The study, or null before it is read.
   *
   * @example
   * ```ts
   * frame.study_show(model.study);
   * ```
   */
  public study_show(study: PacsHeldStudy | null): void {
    this.patient.textContent = study === null ? '' : `${study.patientId || 'NO PATIENT ID'}${study.sex === '' ? '' : `  ${study.sex}`}`;
    this.title.textContent = study === null ? 'OPENING' : study_name(study);
  }

  /**
   * Shows the patient's studies, and what COMPARE would do.
   *
   * @param standing - How they stand.
   *
   * @example
   * ```ts
   * frame.studies_show({ studies, shown, picking: false, comparing: false });
   * ```
   */
  public studies_show(standing: StudiesStanding): void {
    this.studies.dataset['picking'] = String(standing.picking);
    this.studies.replaceChildren(...standing.studies.map((study: PacsHeldStudy): HTMLButtonElement => {
      const block: HTMLButtonElement = button_make('rd-study', '', (): void => { this.hooks.study_press(study); });
      const shown: boolean = standing.shown.has(study.folderPath);
      block.setAttribute('aria-pressed', String(shown));
      block.disabled = standing.picking && shown;
      block.append(el('span', 'rd-study-date', study.date === '' ? 'NO DATE' : study.date), el('span', 'rd-study-what', study_name(study)), el('span', 'rd-study-count', `${String(study.seriesCount)} SERIES`));
      return block;
    }));
    this.compare.hidden = standing.studies.length < 2;
    this.compare.textContent = standing.picking ? 'PRESS A STUDY' : standing.comparing ? 'END COMPARE' : 'COMPARE';
    this.compare.setAttribute('aria-pressed', String(standing.picking || standing.comparing));
  }

  /**
   * Says how many views there are, and whether they scroll together.
   *
   * @param words - The words.
   *
   * @example
   * ```ts
   * frame.views_say('2 VIEWS • SCROLL LINKED');
   * ```
   */
  public views_say(words: string): void {
    this.views.textContent = words;
  }

  /**
   * Says what is going on, below the images.
   *
   * @param words - The words.
   * @param busy - Whether it is still going on.
   *
   * @example
   * ```ts
   * frame.status_say('READING 40 OF 261 IMAGES', true);
   * ```
   */
  public status_say(words: string, busy: boolean): void {
    if (busy) this.status.replaceChildren(busyWords_make(words));
    else this.status.textContent = words;
  }
}
