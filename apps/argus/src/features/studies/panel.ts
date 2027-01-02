/**
 * @file The STUDIES pane: what imaging ChRIS holds, listed without a question, the latest first.
 *
 * Two people come here. One wants to read a study that is already in ChRIS,
 * and should not have to ask a PACS for it or know which folder it is in:
 * STUDIES lists the studies, and READ opens one. The other wants a cohort of
 * one kind of scan: SERIES lists the series that carry a word, whichever
 * study they are in, and GATHER picks one.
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
 * Dependencies: the lists (`held.ts`), the session's answer (`answer.ts`).
 *
 * @module
 */
import type { PacsHeldSeries, PacsHeldStudy, PacsSeriesListModel, PacsStudiesModel } from '@fnndsc/menu';

import { series_ask, studies_ask, type HeldAnswer, type StudiesAnswer } from './answer.js';
import { HeldList, trait_make } from './held.js';
import type { ExecuteOutcome } from '../../calypso/client.js';
import { pane_find } from '../../frame/dom.js';
import type { ListingTrait } from '../roster/row.js';

/** How many rows a list shows at once; FIND reaches the rest. */
export const STUDIES_SHOWN: number = 200;

/** What the pane lists. */
export type StudiesMode = 'studies' | 'series';

/** What the search field looks in, by what the pane lists. */
const FIND_HINTS: Readonly<Record<StudiesMode, string>> = {
  studies: 'PATIENT, MRN, DATE, MODALITY OR DESCRIPTION',
  series: 'SERIES DESCRIPTION OR PROTOCOL, AND ALL THAT STUDIES LOOKS IN',
};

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
  /** Opens a study's folder, or one series of it, on the reading screen. */
  study_open: (folderPath: string) => void;
  /** Opens a study's folder in a file browser. */
  files_open: (folderPath: string) => void;
  /** Whether the pane is on stage. */
  stage_has: () => boolean;
  /** Whether the cohort holds a series. */
  gathered_is: (series: PacsHeldSeries) => boolean;
  /** Takes a series into the cohort, or out of it when it is there. */
  gather_toggle: (series: PacsHeldSeries) => void;
  /** Tells when the cohort changes; gives back what stops that. */
  cohort_watch: (changed: () => void) => () => void;
}

/**
 * A patient's name as it is read.
 *
 * @param name - It, as DICOM writes it.
 * @returns The name, its parts apart.
 */
function name_read(name: string): string {
  return name.replaceAll('^', ' ').trim();
}

/**
 * The columns of the list of studies.
 *
 * @returns The columns, in cap order.
 */
function studyTraits_declare(): ReadonlyArray<ListingTrait<PacsHeldStudy>> {
  return [
    trait_make('patient', 'PATIENT', 'minmax(8em, 1fr)', (study: PacsHeldStudy): string => name_read(study.patientName)),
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
 * The columns of the list of series.
 *
 * @returns The columns, in cap order.
 */
function seriesTraits_declare(): ReadonlyArray<ListingTrait<PacsHeldSeries>> {
  return [
    trait_make('description', 'SERIES', 'minmax(12em, 2fr)', (series: PacsHeldSeries): string => series.description),
    trait_make('protocol', 'PROTOCOL', 'minmax(8em, 1fr)', (series: PacsHeldSeries): string => series.protocol, 1),
    trait_make('modality', 'MODALITY', '6em', (series: PacsHeldSeries): string => series.modality, 3),
    trait_make('patient', 'PATIENT', 'minmax(8em, 1fr)', (series: PacsHeldSeries): string => name_read(series.patientName)),
    trait_make('mrn', 'MRN', '8em', (series: PacsHeldSeries): string => series.patientId, 4),
    trait_make('date', 'STUDY DATE', '7em', (series: PacsHeldSeries): string => series.date),
    trait_make('study', 'STUDY', 'minmax(8em, 1fr)', (series: PacsHeldSeries): string => series.studyDescription, 2),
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
  private readonly find: HTMLInputElement;
  private readonly modes: ReadonlyArray<HTMLButtonElement>;
  private readonly bodies: Readonly<Record<StudiesMode, HTMLElement>>;
  private readonly studies: HeldList<PacsHeldStudy, PacsStudiesModel>;
  private readonly series: HeldList<PacsHeldSeries, PacsSeriesListModel>;
  private readonly cohortUnwatch: () => void;
  private mode: StudiesMode = 'studies';

  /**
   * @param mount - The stamped pane element.
   * @param handlers - What it asks of the surface.
   */
  constructor(private readonly mount: HTMLElement, private readonly handlers: StudiesPanelHandlers) {
    const part_find = (selector: string): HTMLElement => pane_find(mount, selector, 'studies pane');
    this.find = part_find('.studies-find') as HTMLInputElement;
    this.bodies = { studies: part_find('.studies-body'), series: part_find('.found-body') };
    this.modes = [...mount.querySelectorAll<HTMLButtonElement>('.studies-mode')];
    for (const button of this.modes) {
      button.addEventListener('click', (): void => {
        this.mode_set(button.dataset['mode'] === 'series' ? 'series' : 'studies');
        this.find_run(this.find.value);
      });
    }
    part_find('.studies-form').addEventListener('submit', (event: Event): void => {
      event.preventDefault();
      this.find_run(this.find.value);
    });
    this.studies = this.studies_make();
    this.series = this.series_make();
    this.cohortUnwatch = handlers.cohort_watch((): void => { this.series.rows_show(); });
    this.mode_set('studies');
  }

  /**
   * The pane came on stage: it asks for what arrived since.
   *
   * @example
   * ```ts
   * panel.stage_enter();
   * ```
   */
  public stage_enter(): void {
    this.list_get().stage_enter();
  }

  /**
   * Lists what holds every word of a question.
   *
   * @param question - The words, as typed; empty for all.
   *
   * @example
   * ```ts
   * panel.find_run('brain mr');
   * ```
   */
  public find_run(question: string): void {
    this.find.value = question.trim();
    this.list_get().question_ask(this.find.value);
  }

  /**
   * Shows studies the session already gave.
   *
   * @param model - The studies.
   *
   * @example
   * ```ts
   * panel.studies_present(model);
   * ```
   */
  public studies_present(model: PacsStudiesModel): void {
    this.mode_set('studies');
    this.studies.model_show(model);
  }

  /**
   * Shows series the session already gave.
   *
   * @param model - The series.
   *
   * @example
   * ```ts
   * panel.series_present(model);
   * ```
   */
  public series_present(model: PacsSeriesListModel): void {
    this.mode_set('series');
    this.series.model_show(model);
  }

  /**
   * The pane is gone: nothing more is asked.
   *
   * @example
   * ```ts
   * panel.panel_dispose();
   * ```
   */
  public panel_dispose(): void {
    this.cohortUnwatch();
    this.studies.list_dispose();
    this.series.list_dispose();
  }

  /**
   * The list on stage.
   *
   * @returns The list.
   */
  private list_get(): Pick<HeldList<unknown, PacsStudiesModel>, 'stage_enter' | 'question_ask'> {
    return this.mode === 'series' ? this.series : this.studies;
  }

  /**
   * Puts one list on stage.
   *
   * @param mode - Which.
   */
  private mode_set(mode: StudiesMode): void {
    this.mode = mode;
    this.bodies.studies.hidden = mode !== 'studies';
    this.bodies.series.hidden = mode !== 'series';
    this.find.placeholder = FIND_HINTS[mode];
    for (const button of this.modes) {
      const lit: boolean = button.dataset['mode'] === mode;
      button.classList.toggle('pacs-capsule-off', !lit);
      button.setAttribute('aria-pressed', String(lit));
    }
  }

  /**
   * Makes the list of studies: READ opens one.
   *
   * @returns The list.
   */
  private studies_make(): HeldList<PacsHeldStudy, PacsStudiesModel> {
    const { handlers } = this;
    const study_read = (study: PacsHeldStudy): void => { handlers.study_open(study.folderPath); };
    return new HeldList({
      pane: this.mount, body: this.bodies.studies, field: pane_find(this.mount, '.studies-panel', 'studies pane'), said: pane_find(this.mount, '.studies-said', 'studies pane'),
      prefix: 'studies', names: ['STUDY', 'STUDIES'], traits: studyTraits_declare(), order: 'date',
      key_get: (study: PacsHeldStudy): string => study.studyUID,
      control: { width: '4.6em', face: 'word', text_read: (): string => 'READ' },
      row_act: (study: PacsHeldStudy): void => { study_read(study); },
      actions: [
        { label: 'READ', run: study_read },
        { label: 'FILES', run: (study: PacsHeldStudy): void => { handlers.files_open(study.folderPath); } },
      ],
      held_ask: (question: string): Promise<StudiesAnswer> => studies_ask(handlers.line_ask, question, STUDIES_SHOWN),
      rows_read: (model: PacsStudiesModel): ReadonlyArray<PacsHeldStudy> => model.studies,
      stage_has: (): boolean => handlers.stage_has(),
    });
  }

  /**
   * Makes the list of series: GATHER picks one for the cohort, and READ shows it in its study.
   *
   * @returns The list.
   */
  private series_make(): HeldList<PacsHeldSeries, PacsSeriesListModel> {
    const { handlers } = this;
    const series_gather = (series: PacsHeldSeries): void => { handlers.gather_toggle(series); };
    return new HeldList({
      pane: this.mount, body: this.bodies.series, field: pane_find(this.mount, '.found-panel', 'studies pane'), said: pane_find(this.mount, '.studies-said', 'studies pane'),
      prefix: 'found', names: ['SERIES', 'SERIES'], traits: seriesTraits_declare(), order: 'date',
      key_get: (series: PacsHeldSeries): string => series.folderPath,
      control: {
        width: '7em', face: 'word',
        text_read: (series: PacsHeldSeries): string => (handlers.gathered_is(series) ? 'GATHERED' : 'GATHER'),
        kind_read: (series: PacsHeldSeries): string => (handlers.gathered_is(series) ? 'gathered' : 'gather'),
      },
      row_act: (series: PacsHeldSeries): void => { series_gather(series); },
      actions: [
        { label: 'GATHER', run: series_gather, selected: handlers.gathered_is },
        { label: 'READ', run: (series: PacsHeldSeries): void => { handlers.study_open(series.folderPath); } },
        { label: 'FILES', run: (series: PacsHeldSeries): void => { handlers.files_open(series.folderPath); } },
      ],
      held_ask: (question: string): Promise<HeldAnswer<PacsSeriesListModel>> => series_ask(handlers.line_ask, question, STUDIES_SHOWN),
      rows_read: (model: PacsSeriesListModel): ReadonlyArray<PacsHeldSeries> => model.series,
      stage_has: (): boolean => handlers.stage_has(),
    });
  }
}
