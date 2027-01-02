/**
 * @file One list of what ChRIS holds, as the STUDIES pane shows it: asked of the session, kept up to date while older studies are still being read, and
 * honest about what it leaves out. The pane has two, of studies and of series.
 *
 * Key components:
 * - `HeldList`: the list.
 * - `HeldListParts`: what makes it a list of one thing or the other.
 *
 * Typical usage:
 * ```ts
 * const list: HeldList<PacsHeldStudy, PacsStudiesModel> = new HeldList(parts);
 * list.question_ask('brain mr');
 * ```
 *
 * Dependencies: the listing façade (`../roster/listing.ts`), the session's answer (`answer.ts`).
 *
 * @module
 */
import type { HeldAnswer } from './answer.js';
import type { ListingStateParts } from '../roster/declaration.js';
import { Listing } from '../roster/listing.js';
import type { ListingAction, ListingControl, ListingTrait } from '../roster/row.js';
import { WaitProgress } from '../wait/progress.js';

/** How often a list asks again while older studies are still being read. */
const HELD_TICK_MS: number = 10_000;

/** What is said when the question got no answer. */
export const STUDIES_FAILED: string = 'THE STUDIES COULD NOT BE READ · ASKING AGAIN EVERY TEN SECONDS';

/** What an account that may not read imaging is told. */
export const STUDIES_DENIED: string = 'THIS ACCOUNT MAY NOT READ IMAGING · A CHRIS ADMINISTRATOR ADDS IT TO THE GROUP pacs_users';

/**
 * What the session says of any such list.
 *
 * @example
 * ```ts
 * const all: boolean = model.complete;
 * ```
 */
export interface HeldModel {
  /** How many answer the question, those left out included. */
  matched: number;
  /** Whether everything ChRIS holds was looked through. */
  complete: boolean;
  /** While it was not: how far back that reaches. */
  since: string | null;
  /** Why reading older ones stopped short, or null. */
  failure: string | null;
}

/**
 * What makes a list one of studies, or of series.
 *
 * @example
 * ```ts
 * constructor(private readonly parts: HeldListParts<T, M>) {}
 * ```
 */
export interface HeldListParts<T, M extends HeldModel> {
  /** The pane. */
  pane: HTMLElement;
  /** The list's own part of it: the field and its frame. */
  body: HTMLElement;
  /** Where the rows stand in that. */
  field: HTMLElement;
  /** What is said under the search field. */
  said: HTMLElement;
  /** The prefix of the frame's blocks. */
  prefix: string;
  /** What one is called, and several. */
  names: readonly [one: string, several: string];
  /** The columns. */
  traits: ReadonlyArray<ListingTrait<T>>;
  /** The column the list is ordered by. */
  order: string;
  /** A row's identity. */
  key_get: (row: T) => string;
  /** The cell that acts on a row, and what pressing it does. */
  control: ListingControl<T>;
  /** What pressing that cell does. */
  row_act: (row: T) => void;
  /** A picked row's verbs. */
  actions: ReadonlyArray<ListingAction<T>>;
  /** Asks the session. */
  held_ask: (question: string) => Promise<HeldAnswer<M>>;
  /** The rows of an answer. */
  rows_read: (model: M) => ReadonlyArray<T>;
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
 * A text column of a list.
 *
 * @param key - The column's key.
 * @param label - Its cap.
 * @param width - Its track.
 * @param text - What a row reads under it.
 * @param shed - Where it stands when the pane is too narrow; absent, it never gives way.
 * @returns The column.
 *
 * @example
 * ```ts
 * trait_make('mrn', 'MRN', '8em', (study: PacsHeldStudy): string => study.patientId, 3);
 * ```
 */
export function trait_make<T>(key: string, label: string, width: string, text: (row: T) => string, shed?: number): ListingTrait<T> {
  return { key, label, className: `studies-${key}`, width, cell: text, ...(shed === undefined ? {} : { shed }) };
}

/**
 * A list of what ChRIS holds.
 *
 * @example
 * ```ts
 * new HeldList(parts).question_ask('');
 * ```
 */
export class HeldList<T, M extends HeldModel> {
  private readonly wait: WaitProgress;
  private readonly listing: Listing<T>;
  private readonly tick: ReturnType<typeof setInterval>;
  private model: M | null = null;
  private rows: ReadonlyArray<T> = [];
  /** The question the list answers. */
  private question: string = '';
  /** Counts the questions: an answer to an earlier one is dropped. */
  private serial: number = 0;
  private asking: boolean = false;
  /** Why there is nothing to show; empty when the session answered. */
  private refusal: string = '';

  /**
   * @param parts - What makes it this list.
   */
  constructor(private readonly parts: HeldListParts<T, M>) {
    this.wait = new WaitProgress(parts.body);
    this.listing = new Listing<T>({
      mount: parts.field,
      traits: parts.traits,
      key: parts.key_get,
      chrome: { root: parts.pane, prefix: parts.prefix },
      caps: 'root',
      defaultSort: { key: parts.order, dir: 'desc' },
      // The first cell acts on the row; the rest of it picks the row, and its verbs come out on the frame.
      control: parts.control,
      activate: (row: T): void => { parts.row_act(row); this.listing.activation_settle(); },
      actions: { of: (): ReadonlyArray<ListingAction<T>> => parts.actions },
      row: { className: (): string => 'studies-row' },
      state: (said: ListingStateParts): string | null => (parts.body.hidden ? null : this.stateLine_compose(said)),
      empty: (): HTMLElement => note_make(this.refusal !== '' ? this.refusal : this.question === '' ? `NO ${parts.names[1]} IN CHRIS YET` : `NO ${parts.names[0]} HOLDS “${this.question}”`),
      refresh: (): void => { void this.list_refresh(false); },
    });
    // Older studies arrive while the list is read, and a session that gave no answer may give one later; an unattended pane asks nothing.
    // timer: a question asked again on a beat, not a clock a person reads.
    this.tick = setInterval((): void => {
      const wanted: boolean = this.model?.complete === false || this.refusal === STUDIES_FAILED;
      if (wanted && !this.asking && !parts.body.hidden && parts.stage_has() && document.visibilityState === 'visible') void this.list_refresh(true);
    }, HELD_TICK_MS);
  }

  /**
   * The list came on stage: it asks for what arrived since.
   *
   * @example
   * ```ts
   * list.stage_enter();
   * ```
   */
  public stage_enter(): void {
    void this.list_refresh(this.model !== null);
  }

  /**
   * Lists what holds every word of a question.
   *
   * @param question - The words, as typed; empty for all.
   *
   * @example
   * ```ts
   * list.question_ask('brain mr');
   * ```
   */
  public question_ask(question: string): void {
    this.question = question;
    void this.list_refresh(false);
  }

  /**
   * Shows an answer the session already gave.
   *
   * @param model - The answer.
   *
   * @example
   * ```ts
   * list.model_show(model);
   * ```
   */
  public model_show(model: M): void {
    this.model = model;
    this.rows = this.parts.rows_read(model);
    this.refusal = '';
    this.parts.said.textContent = this.rows.length < model.matched
      ? `THE LATEST ${this.rows.length.toLocaleString('en-US')} OF ${model.matched.toLocaleString('en-US')} · FIND REACHES THE REST`
      : '';
    this.rows_show();
  }

  /**
   * Draws the rows again: what a row says of itself has changed.
   *
   * @example
   * ```ts
   * cohort.watch((): void => { list.rows_show(); });
   * ```
   */
  public rows_show(): void {
    this.listing.rows_set([{ key: 'studies', rows: this.rows }], { field: `studies ${this.question}` });
  }

  /**
   * The pane is gone: nothing more is asked.
   *
   * @example
   * ```ts
   * list.dispose();
   * ```
   */
  public list_dispose(): void {
    this.serial++;
    clearInterval(this.tick);
  }

  /**
   * Asks the session and shows what it holds.
   *
   * @param quiet - Whether the list on stage is only being brought up to date: no wait is shown, and a failure leaves it as it is.
   */
  private async list_refresh(quiet: boolean): Promise<void> {
    const mine: number = ++this.serial;
    this.asking = true;
    if (!quiet) this.wait.show(`READING THE ${this.parts.names[1]} IN CHRIS`, null);
    const answer: HeldAnswer<M> = await this.parts.held_ask(this.question);
    if (mine !== this.serial) return;
    this.asking = false;
    this.wait.hide();
    if (answer.kind === 'held') {
      this.answer_adopt(answer.model, quiet);
      return;
    }
    if (quiet) return;
    this.model = null;
    this.rows = [];
    this.refusal = answer.kind === 'denied' ? STUDIES_DENIED : STUDIES_FAILED;
    this.parts.said.textContent = answer.kind === 'failed' ? answer.reason : '';
    this.rows_show();
  }

  /**
   * Shows an answer, leaving the rows alone while the person has one picked
   * or when they are the same rows.
   *
   * @param model - The answer.
   * @param quiet - Whether the list was only being brought up to date.
   */
  private answer_adopt(model: M, quiet: boolean): void {
    const [first]: ReadonlyArray<T> = this.parts.rows_read(model);
    const [held]: ReadonlyArray<T> = this.rows;
    const same: boolean = this.model?.matched === model.matched && first !== undefined && held !== undefined && this.parts.key_get(held) === this.parts.key_get(first);
    if (quiet && (same || this.listing.indicated_get() !== null)) {
      this.model = model;
      this.listing.state_refresh();
      return;
    }
    this.model_show(model);
  }

  /**
   * The bar's words: how many, and how far back they go while older ones
   * are still being read.
   *
   * @param parts - The listing's own parts.
   * @returns The line.
   */
  private stateLine_compose(parts: ListingStateParts): string {
    const model: M | null = this.model;
    if (model === null) return parts.filter;
    const words: string[] = [parts.filter !== '' ? parts.filter : `${model.matched.toLocaleString('en-US')} ${this.parts.names[model.matched === 1 ? 0 : 1]}`];
    if (model.failure !== null) words.push('OLDER ONES NOT READ · REFRESH GOES ON');
    else if (!model.complete) words.push(`STILL READING · BACK TO ${(model.since ?? '').slice(0, 10)}`);
    return words.join(' · ');
  }
}
