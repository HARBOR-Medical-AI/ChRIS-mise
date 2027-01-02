/**
 * @file The STUDIES pane: every imaging study in ChRIS, the latest first,
 * listed without a question and opened into the image pane.
 *
 * The person here wants to read a study that is already in ChRIS. They should
 * not have to ask a PACS for it or know which folder it is in.
 *
 * Key components:
 * - `StudiesPanel`: the pane's controller.
 * - `StudiesPanelHandlers`: what it asks of the surface.
 *
 * Typical usage:
 * ```ts
 * const panel: StudiesPanel = new StudiesPanel(mount, handlers);
 * panel.stage_enter();
 * ```
 *
 * Dependencies: the listing façade (`../roster/listing.ts`), the session's answer (`answer.ts`).
 */
import type { PacsHeldStudy, PacsStudiesModel } from '@fnndsc/menu';

import { studies_ask, type StudiesAnswer } from './answer.js';
import type { ExecuteOutcome } from '../../calypso/client.js';
import { pane_find } from '../../frame/dom.js';
import type { ListingStateParts } from '../roster/declaration.js';
import { Listing } from '../roster/listing.js';
import type { ListingAction, ListingTrait } from '../roster/row.js';
import { WaitProgress } from '../wait/progress.js';

/** How many studies the pane lists at once; FIND reaches the rest. */
export const STUDIES_SHOWN: number = 200;

/** How often the pane asks again while older studies are still being read. */
const STUDIES_TICK_MS: number = 10_000;

/** What is said when the question got no answer. */
export const STUDIES_FAILED: string = 'THE STUDIES COULD NOT BE READ · ASKING AGAIN EVERY TEN SECONDS';

/** What an account that may not read imaging is told. */
export const STUDIES_DENIED: string = 'THIS ACCOUNT MAY NOT READ IMAGING · A CHRIS ADMINISTRATOR ADDS IT TO THE GROUP pacs_users';

/**
 * What the pane asks of the surface.
 *
 * @example
 * ```ts
 * constructor(mount: HTMLElement, handlers: StudiesPanelHandlers) {
 * ```
 */
export interface StudiesPanelHandlers {
  /** Asks the session a line, quietly. */
  line_ask: (line: string) => Promise<ExecuteOutcome>;
  /** Opens a study's folder in an image pane. */
  study_open: (folderPath: string) => void;
  /** Opens a study's folder in a file browser. */
  files_open: (folderPath: string) => void;
  /** Whether the pane is on stage. */
  stage_has: () => boolean;
}

/**
 * One line across the field: what it is waiting for, or why it is empty.
 *
 * @param text - The line.
 * @returns The element.
 */
function note_make(text: string): HTMLElement {
  const note: HTMLDivElement = document.createElement('div');
  note.className = 'tags-note';
  note.textContent = text;
  return note;
}

/**
 * A text column of the list.
 *
 * @param key - The column's key.
 * @param label - Its cap.
 * @param width - Its track.
 * @param text - What a study reads under it.
 * @param shed - Where it stands when the pane is too narrow; absent, it never gives way.
 * @returns The column.
 */
function trait_make(key: string, label: string, width: string, text: (study: PacsHeldStudy) => string, shed?: number): ListingTrait<PacsHeldStudy> {
  return { key, label, className: `studies-${key}`, width, cell: text, ...(shed === undefined ? {} : { shed }) };
}

/**
 * The list's columns.
 *
 * @returns The columns, in cap order.
 */
function traits_declare(): ReadonlyArray<ListingTrait<PacsHeldStudy>> {
  return [
    trait_make('patient', 'PATIENT', 'minmax(8em, 1fr)', (study: PacsHeldStudy): string => study.patientName.replaceAll('^', ' ').trim()),
    trait_make('mrn', 'MRN', '8em', (study: PacsHeldStudy): string => study.patientId, 3),
    trait_make('date', 'STUDY DATE', '7em', (study: PacsHeldStudy): string => study.date),
    trait_make('description', 'DESCRIPTION', 'minmax(10em, 2fr)', (study: PacsHeldStudy): string => study.description),
    trait_make('modality', 'MODALITY', '6em', (study: PacsHeldStudy): string => study.modalities.join(' ')),
    trait_make('accession', 'ACCESSION', '8em', (study: PacsHeldStudy): string => study.accession, 1),
    {
      ...trait_make('series', 'SERIES', '5em', (study: PacsHeldStudy): string => String(study.seriesCount), 2),
      compare: (study: PacsHeldStudy): number => study.seriesCount,
    },
  ];
}

/**
 * The STUDIES pane's controller.
 *
 * @example
 * ```ts
 * new StudiesPanel(mount, handlers).stage_enter();
 * ```
 */
export class StudiesPanel {
  private readonly handlers: StudiesPanelHandlers;
  private readonly find: HTMLInputElement;
  private readonly said: HTMLElement;
  private readonly wait: WaitProgress;
  private readonly listing: Listing<PacsHeldStudy>;
  private readonly tick: ReturnType<typeof setInterval>;
  private model: PacsStudiesModel | null = null;
  /** The question the list on stage answers. */
  private question: string = '';
  /** Counts the questions: an answer to an earlier one is dropped. */
  private serial: number = 0;
  private asking: boolean = false;
  /** Why there are no studies to show; empty when the session answered. */
  private refusal: string = '';

  /**
   * @param mount - The stamped pane element.
   * @param handlers - What it asks of the surface.
   */
  constructor(mount: HTMLElement, handlers: StudiesPanelHandlers) {
    this.handlers = handlers;
    this.find = pane_find(mount, '.studies-find', 'studies pane') as HTMLInputElement;
    this.said = pane_find(mount, '.studies-said', 'studies pane');
    this.wait = new WaitProgress(pane_find(mount, '.studies-body', 'studies pane'));
    const form: HTMLElement = pane_find(mount, '.studies-form', 'studies pane');
    form.addEventListener('submit', (event: Event): void => {
      event.preventDefault();
      this.find_run(this.find.value);
    });
    this.listing = new Listing<PacsHeldStudy>({
      mount: pane_find(mount, '.studies-panel', 'studies pane'),
      traits: traits_declare(),
      key: (study: PacsHeldStudy): string => study.studyUID,
      chrome: { root: mount, prefix: 'studies' },
      caps: 'root',
      defaultSort: { key: 'date', dir: 'desc' },
      // The READ cell opens the study; the rest of the row picks it, and its
      // verbs come out on the frame.
      control: { width: '4.6em', face: 'word', text_read: (): string => 'READ' },
      activate: (study: PacsHeldStudy): void => { this.study_read(study); },
      actions: {
        of: (): ReadonlyArray<ListingAction<PacsHeldStudy>> => [
          { label: 'READ', run: (study: PacsHeldStudy): void => { this.study_read(study); } },
          { label: 'FILES', run: (study: PacsHeldStudy): void => { this.handlers.files_open(study.folderPath); } },
        ],
      },
      row: { className: (): string => 'studies-row' },
      state: (parts: ListingStateParts): string => this.stateLine_compose(parts),
      empty: (): HTMLElement => note_make(this.refusal !== '' ? this.refusal : this.question === '' ? 'NO STUDIES IN CHRIS YET' : `NO STUDY HOLDS “${this.question}”`),
      refresh: (): void => { void this.studies_refresh(false); },
    });
    // Older studies arrive while the list is read, and a session that gave no answer may give one later; an unattended pane asks nothing.
    // timer: a question asked again on a beat, not a clock a person reads.
    this.tick = setInterval((): void => {
      if ((this.model?.complete === false || this.refusal === STUDIES_FAILED) && !this.asking && this.handlers.stage_has() && document.visibilityState === 'visible') void this.studies_refresh(true);
    }, STUDIES_TICK_MS);
  }

  /**
   * The pane came on stage: it asks for the studies that arrived since.
   *
   * @example
   * ```ts
   * panel.stage_enter();
   * ```
   */
  public stage_enter(): void {
    void this.studies_refresh(this.model !== null);
  }

  /**
   * Lists the studies that hold every word of a question.
   *
   * @param question - The words, as typed; empty for all.
   *
   * @example
   * ```ts
   * panel.find_run('brain mr');
   * ```
   */
  public find_run(question: string): void {
    this.question = question.trim();
    this.find.value = this.question;
    void this.studies_refresh(false);
  }

  /**
   * Shows an answer the session already gave.
   *
   * @param model - The studies.
   *
   * @example
   * ```ts
   * panel.model_show(model);
   * ```
   */
  public model_show(model: PacsStudiesModel): void {
    this.model = model;
    this.refusal = '';
    this.said.textContent = model.studies.length < model.matched
      ? `THE LATEST ${model.studies.length.toLocaleString('en-US')} OF ${model.matched.toLocaleString('en-US')} · FIND REACHES THE REST`
      : '';
    this.listing.rows_set([{ key: 'studies', rows: model.studies }], { field: `studies ${this.question}` });
  }

  /**
   * The pane is gone: nothing more is asked.
   *
   * @example
   * ```ts
   * panel.dispose();
   * ```
   */
  public dispose(): void {
    this.serial++;
    clearInterval(this.tick);
  }

  /**
   * Opens a study in an image pane.
   *
   * @param study - The study.
   */
  private study_read(study: PacsHeldStudy): void {
    this.handlers.study_open(study.folderPath);
    this.listing.activation_settle();
  }

  /**
   * Asks for the studies and shows them.
   *
   * @param quiet - Whether the list on stage is only being brought up to date: no wait is shown, and a failure leaves it as it is.
   */
  private async studies_refresh(quiet: boolean): Promise<void> {
    const mine: number = ++this.serial;
    this.asking = true;
    if (!quiet) this.wait.show('READING THE STUDIES IN CHRIS', null);
    const answer: StudiesAnswer = await studies_ask(this.handlers.line_ask, this.question, STUDIES_SHOWN);
    if (mine !== this.serial) return;
    this.asking = false;
    this.wait.hide();
    if (answer.kind === 'studies') {
      this.answer_adopt(answer.model, quiet);
      return;
    }
    if (quiet) return;
    this.model = null;
    this.refusal = answer.kind === 'denied' ? STUDIES_DENIED : STUDIES_FAILED;
    this.said.textContent = answer.kind === 'failed' ? answer.reason : '';
    this.listing.rows_set([{ key: 'studies', rows: [] }], { field: 'studies' });
  }

  /**
   * Shows an answer, leaving the rows alone while the person has one picked
   * or when they are the same studies.
   *
   * @param model - The studies.
   * @param quiet - Whether the list was only being brought up to date.
   */
  private answer_adopt(model: PacsStudiesModel, quiet: boolean): void {
    const same: boolean = this.model !== null && this.model.matched === model.matched && this.model.studies[0]?.studyUID === model.studies[0]?.studyUID;
    if (quiet && (same || this.listing.indicated_get() !== null)) {
      this.model = { ...model, studies: this.model?.studies ?? model.studies };
      this.listing.state_refresh();
      return;
    }
    this.model_show(model);
  }

  /**
   * The bar's words: how many studies, and how far back they go while older
   * ones are still being read.
   *
   * @param parts - The listing's own parts.
   * @returns The line.
   */
  private stateLine_compose(parts: ListingStateParts): string {
    const model: PacsStudiesModel | null = this.model;
    if (model === null) return parts.filter;
    const words: string[] = [parts.filter !== '' ? parts.filter : `${model.matched.toLocaleString('en-US')} ${model.matched === 1 ? 'STUDY' : 'STUDIES'}`];
    if (model.failure !== null) words.push('OLDER ONES NOT READ · REFRESH GOES ON');
    else if (!model.complete) words.push(`STILL READING · BACK TO ${(model.since ?? '').slice(0, 10)}`);
    return words.join(' · ');
  }
}
