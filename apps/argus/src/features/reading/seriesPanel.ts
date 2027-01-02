/**
 * @file The series of the study on the reading screen, a small picture of each, two to a row. With two studies side
 * by side it lists both.
 *
 * Key components:
 * - `SeriesPanel`: the panel.
 * - `SeriesPanelHooks`: what it asks of the screen.
 *
 * Typical usage:
 * ```ts
 * panel.studies_show([model], new Set([folder]));
 * ```
 *
 * Dependencies: the `pacs.study` model (`@fnndsc/menu`).
 *
 * @module
 */
import type { PacsStudyModel, PacsStudySeries } from '@fnndsc/menu';

import { series_name } from './hang.js';
import type { ShownSeries } from './view.js';
import { el } from '../takeover/el.js';
import { WaitProgress } from '../wait/progress.js';

/** How many pictures are made at once. */
const PICTURES_AT_ONCE: number = 3;

/**
 * A picture still to be drawn.
 *
 * @example
 * ```ts
 * const next: PictureWanted | undefined = waiting.shift();
 * ```
 */
interface PictureWanted {
  /** The image it is of. */
  path: string;
  /** What it is drawn on. */
  canvas: HTMLCanvasElement;
}

/**
 * What the panel asks of the screen.
 *
 * @example
 * ```ts
 * const panel: SeriesPanel = new SeriesPanel(hooks);
 * ```
 */
export interface SeriesPanelHooks {
  /** The person pressed on a series. */
  series_open: (shown: ShownSeries) => void;
  /** Draws a file's image, small, on a canvas. */
  picture_draw: (canvas: HTMLCanvasElement, path: string) => Promise<void>;
}

/**
 * The series of the study on screen.
 *
 * @example
 * ```ts
 * const panel: SeriesPanel = new SeriesPanel(hooks);
 * ```
 */
export class SeriesPanel {
  /** The panel, to be put in the frame. */
  public readonly root: HTMLElement = el('section', 'rd-series');
  private readonly list: HTMLElement = el('div', 'rd-series-list');
  private readonly count: HTMLElement = el('span', 'rd-head-note');
  private readonly looking: HTMLElement = el('div', 'rd-wait');
  private readonly wait: WaitProgress = new WaitProgress(this.looking);
  private readonly cards: Map<string, HTMLButtonElement> = new Map();
  private readonly pictures: Map<string, HTMLCanvasElement> = new Map();
  private waiting: PictureWanted[] = [];
  private drawing: number = 0;
  private readonly seen: IntersectionObserver;

  /**
   * Makes an empty panel.
   *
   * @param hooks - What it asks of the screen.
   */
  constructor(private readonly hooks: SeriesPanelHooks) {
    this.root.setAttribute('aria-label', 'Series');
    const head: HTMLElement = el('div', 'rd-head');
    head.append(el('span', '', 'SERIES'), this.count);
    this.root.append(head, this.looking, this.list);
    // A picture costs one image: only those in sight are made.
    this.seen = new IntersectionObserver((entries: IntersectionObserverEntry[]): void => {
      for (const entry of entries) {
        if (!entry.isIntersecting || !(entry.target instanceof HTMLCanvasElement)) continue;
        this.seen.unobserve(entry.target);
        this.waiting.push({ path: entry.target.dataset['path'] ?? '', canvas: entry.target });
      }
      this.pictures_make();
    }, { root: this.list, rootMargin: '120px' });
  }

  /**
   * Lists the series of one study, or of two side by side.
   *
   * @param models - The studies.
   * @param shown - The folders of the series in the views.
   *
   * @example
   * ```ts
   * panel.studies_show([model], new Set());
   * ```
   */
  public studies_show(models: ReadonlyArray<PacsStudyModel>, shown: ReadonlySet<string>): void {
    this.cards.clear();
    this.waiting = [];
    const parts: HTMLElement[] = [];
    for (const model of models) {
      if (models.length > 1) parts.push(el('div', 'rd-series-study', model.study.date));
      for (const series of model.series) {
        const card: HTMLButtonElement = this.card_make({ study: model.study, series });
        this.cards.set(series.folderPath, card);
        parts.push(card);
      }
    }
    this.list.replaceChildren(...parts);
    this.count.textContent = String(models.reduce((sum: number, model: PacsStudyModel): number => sum + model.series.length, 0));
    this.shown_mark(shown);
  }

  /**
   * Shows that the series are still being counted and their pictures found, or that they no longer are.
   *
   * @param studies - How many studies are being looked at.
   *
   * @example
   * ```ts
   * panel.looking_show(1);
   * ```
   */
  public looking_show(studies: number): void {
    if (studies > 0) this.wait.show('FINDING PICTURES', null);
    else this.wait.hide();
  }

  /**
   * Marks the series in the views.
   *
   * @param shown - Their folders.
   *
   * @example
   * ```ts
   * panel.shown_mark(new Set([folder]));
   * ```
   */
  public shown_mark(shown: ReadonlySet<string>): void {
    for (const [folder, card] of this.cards) card.setAttribute('aria-pressed', String(shown.has(folder)));
  }

  /**
   * Makes no more pictures.
   *
   * @example
   * ```ts
   * panel.dispose();
   * ```
   */
  public panel_dispose(): void {
    this.seen.disconnect();
    this.waiting = [];
  }

  /**
   * A series' card.
   *
   * @param shown - The series, and its study.
   * @returns The card.
   */
  private card_make(shown: ShownSeries): HTMLButtonElement {
    const series: PacsStudySeries = shown.series;
    const card: HTMLButtonElement = el('button', 'rd-card');
    card.type = 'button';
    card.disabled = !series.images || series.count === 0;
    card.title = series_name(series);
    const face: HTMLElement = el('span', 'rd-card-face');
    if (card.disabled) face.append(el('span', 'rd-card-none', series.modality === '' ? 'NO IMAGES' : `${series.modality} · NO IMAGES`));
    else if (series.middle !== undefined && series.middle !== null) face.append(this.picture_get(series.middle));
    const facts: string[] = [
      ...(series.number === null ? [] : [`S: ${String(series.number)}`]),
      ...(series.count === undefined || card.disabled ? [] : [`${String(series.count)} ${series.count === 1 ? 'IMAGE' : 'IMAGES'}`]),
    ];
    card.append(face, el('span', 'rd-card-name', series_name(series)), el('span', 'rd-card-facts', facts.join('   ')));
    card.addEventListener('click', (): void => { this.hooks.series_open(shown); });
    return card;
  }

  /**
   * The canvas a file's picture is drawn on, kept so it is drawn once.
   *
   * @param path - The file.
   * @returns The canvas.
   */
  private picture_get(path: string): HTMLCanvasElement {
    const held: HTMLCanvasElement | undefined = this.pictures.get(path);
    if (held !== undefined) return held;
    const canvas: HTMLCanvasElement = el('canvas', 'rd-card-picture');
    canvas.width = 1;
    canvas.height = 1;
    canvas.dataset['path'] = path;
    this.pictures.set(path, canvas);
    this.seen.observe(canvas);
    return canvas;
  }

  /** Makes the pictures that wait, a few at once. */
  private pictures_make(): void {
    while (this.drawing < PICTURES_AT_ONCE) {
      const next: PictureWanted | undefined = this.waiting.shift();
      if (next === undefined) return;
      this.drawing++;
      // A card without its picture still opens its series, and the view says what is wrong with it.
      void this.hooks.picture_draw(next.canvas, next.path).catch((): void => undefined).finally((): void => { this.drawing--; this.pictures_make(); });
    }
  }
}
