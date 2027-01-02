/**
 * @file One view of the reading screen: a cap with the series' name and the image's number, the image, and a rail at
 * its side to scroll by, for a mouse, a thumb or the keyboard.
 *
 * Key components:
 * - `ShownSeries`: a series a view shows, and the study it is of.
 * - `ReadingView`: the view. It draws its own words; the pixels are the stage's.
 *
 * Typical usage:
 * ```ts
 * const view: ReadingView = new ReadingView('view-0', hooks);
 * grid.append(view.root);
 * ```
 *
 * Dependencies: the wait readout (`../wait/progress.ts`), slice geometry (`geometry.ts`).
 *
 * @module
 */
import type { PacsHeldStudy, PacsStudySeries } from '@fnndsc/menu';

import type { SlicePlane } from './geometry.js';
import { series_name } from './hang.js';
import { el } from '../takeover/el.js';
import { WaitProgress } from '../wait/progress.js';

/**
 * A series a view shows.
 *
 * @example
 * ```ts
 * const shown: ShownSeries = { study: model.study, series: model.series[0] };
 * ```
 */
export interface ShownSeries {
  /** The study it is of. */
  study: PacsHeldStudy;
  /** The series. */
  series: PacsStudySeries;
}

/**
 * What a view asks of the stage.
 *
 * @example
 * ```ts
 * const view: ReadingView = new ReadingView('view-0', hooks);
 * ```
 */
export interface ViewHooks {
  /** The person pressed on this view. */
  view_activate: (view: ReadingView) => void;
  /** The person scrolled this view to a slice. */
  slice_want: (view: ReadingView, index: number) => void;
}

/**
 * What is written at a view's edges.
 *
 * @example
 * ```ts
 * view.edges_say({ top: 'A', left: 'R' });
 * ```
 */
export interface EdgeWords {
  /** The way its top faces. */
  top: string;
  /** The way its left side faces. */
  left: string;
}

/** How many slices a page key moves. */
const PAGE_SLICES: number = 10;

/**
 * One view.
 *
 * @example
 * ```ts
 * const view: ReadingView = new ReadingView('view-0', hooks);
 * ```
 */
export class ReadingView {
  /** The view, to be put in the grid. */
  public readonly root: HTMLElement = el('section', 'rd-view');
  /** Where the pixels are drawn. */
  public readonly pixels: HTMLDivElement = el('div', 'rd-pixels image-viewport');
  /** The lines and marks over the pixels. */
  public readonly marks: SVGSVGElement = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  /** What it shows, or null. */
  public shown: ShownSeries | null = null;
  /** Its images, in order. */
  public ids: string[] = [];
  /** The one on screen, from nought. */
  public index: number = 0;
  /** Where each slice lies, of those that have arrived. */
  public readonly planes: Map<number, SlicePlane> = new Map();
  /** Counts what was put on this view, so an answer for an earlier series is known as such. */
  public serial: number = 0;
  /** Whether an image of the series has reached the drawing library since the series was named. */
  public landed: boolean = false;
  private count: number = 0;
  private readonly name: HTMLElement = el('span', 'rd-cap-name');
  private readonly number: HTMLElement = el('span', 'rd-cap-number');
  private readonly rail: HTMLElement = el('div', 'rd-rail');
  private readonly loaded: HTMLElement = el('span', 'rd-rail-loaded');
  private readonly thumb: HTMLElement = el('i', 'rd-rail-thumb');
  private readonly window: HTMLElement = el('span', 'rd-words rd-words-window');
  private readonly top: HTMLElement = el('span', 'rd-words rd-words-top');
  private readonly left: HTMLElement = el('span', 'rd-words rd-words-left');
  private readonly fault: HTMLElement = el('p', 'rd-fault');
  private readonly wait: WaitProgress;

  /**
   * Makes an empty view.
   *
   * @param id - The id the drawing library knows it by.
   * @param hooks - What it asks of the stage.
   */
  constructor(public readonly id: string, private readonly hooks: ViewHooks) {
    const cap: HTMLElement = el('div', 'rd-cap');
    cap.append(this.name, this.number);
    const image: HTMLElement = el('div', 'rd-image');
    this.marks.classList.add('rd-marks');
    this.fault.setAttribute('role', 'status');
    image.append(this.pixels, this.marks, this.top, this.left, this.window, this.fault);
    this.wait = new WaitProgress(image);
    this.rail.append(this.loaded, this.thumb);
    this.root.append(cap, image, this.rail);
    this.root.addEventListener('pointerdown', (): void => { this.hooks.view_activate(this); }, true);
    this.rail_wire();
    this.slice_show();
  }

  /**
   * Shows whether this is the view the tools act on.
   *
   * @param on - Whether it is.
   *
   * @example
   * ```ts
   * view.active_show(true);
   * ```
   */
  public active_show(on: boolean): void {
    this.root.dataset['active'] = String(on);
  }

  /**
   * Puts a series' name on the view, before any of its images is here.
   *
   * @param shown - The series, or null to empty the view.
   * @param dated - Whether the study's date leads the name, where two studies are side by side.
   *
   * @example
   * ```ts
   * view.series_name(shown, true);
   * ```
   */
  public series_put(shown: ShownSeries | null, dated: boolean): void {
    this.shown = shown;
    this.serial++;
    this.ids = [];
    this.index = 0;
    this.count = shown?.series.count ?? 0;
    this.planes.clear();
    this.fault_say('');
    this.window_say('');
    this.edges_say({ top: '', left: '' });
    this.marks.replaceChildren();
    this.landed = false;
    this.picture_show(false);
    this.name_show(dated);
    this.slice_show();
  }

  /**
   * Writes the series' name on the cap.
   *
   * @param dated - Whether the study's date leads it.
   *
   * @example
   * ```ts
   * view.name_show(false);
   * ```
   */
  public name_show(dated: boolean): void {
    const shown: ShownSeries | null = this.shown;
    this.name.textContent = shown === null ? '' : `${dated ? `${shown.study.date}  ` : ''}${series_name(shown.series)}`;
    this.rail.setAttribute('aria-label', `Images of ${this.name.textContent === '' ? 'this view' : this.name.textContent}`);
  }

  /**
   * Shows the picture, or hides it: until an image of the named series is drawn, what the drawing library still holds
   * is of the series before, and must not stand under this one's name.
   *
   * @param drawn - Whether the picture is of the series the view names.
   *
   * @example
   * ```ts
   * view.picture_show(true);
   * ```
   */
  public picture_show(drawn: boolean): void {
    this.root.dataset['drawn'] = String(drawn);
  }

  /**
   * Whether the picture is of the series the view names.
   *
   * @returns True once an image of it has been drawn.
   *
   * @example
   * ```ts
   * if (!view.picture_isShown()) return null;
   * ```
   */
  public picture_isShown(): boolean {
    return this.root.dataset['drawn'] === 'true';
  }

  /**
   * Gives the view its images.
   *
   * @param ids - The images, in order.
   * @param index - The one on screen.
   * @param count - How many the series has, when that is more than are given.
   *
   * @example
   * ```ts
   * view.images_put(ids, 40, ids.length);
   * ```
   */
  public images_put(ids: string[], index: number, count: number): void {
    this.ids = ids;
    this.index = index;
    this.count = count;
    this.slice_show();
  }

  /**
   * Says which image is on screen, on the cap and on the rail.
   *
   * @example
   * ```ts
   * view.slice_show();
   * ```
   */
  public slice_show(): void {
    // One image stands for the whole series until the rest are listed: its place among them is not yet known.
    const placed: boolean = this.ids.length === this.count && this.count > 0;
    this.number.textContent = this.count === 0 ? '' : placed ? `${String(this.index + 1)} / ${String(this.count)}` : `${String(this.count)} IMAGES`;
    const still: boolean = !placed || this.count < 2;
    this.rail.dataset['still'] = String(still);
    this.rail.tabIndex = still ? -1 : 0;
    this.rail.setAttribute('role', 'slider');
    this.rail.setAttribute('aria-orientation', 'vertical');
    this.rail.setAttribute('aria-valuemin', '1');
    this.rail.setAttribute('aria-valuemax', String(Math.max(1, this.count)));
    this.rail.setAttribute('aria-valuenow', String(this.index + 1));
    this.rail.style.setProperty('--at', String(this.count < 2 ? 0 : this.index / (this.count - 1)));
  }

  /**
   * Says how many of the view's images have arrived, as the rail's lighter part.
   *
   * @param share - From nought to one.
   *
   * @example
   * ```ts
   * view.loaded_show(0.4);
   * ```
   */
  public loaded_show(share: number): void {
    this.loaded.style.height = `${String(Math.round(share * 100))}%`;
    this.loaded.hidden = share >= 1;
  }

  /**
   * Says the range of values on screen.
   *
   * @param words - The words; empty for none.
   *
   * @example
   * ```ts
   * view.window_say('W: 1400  L: 700');
   * ```
   */
  public window_say(words: string): void {
    this.window.textContent = words;
  }

  /**
   * Says which way the image's edges face.
   *
   * @param words - The letters; empty where the file does not say.
   *
   * @example
   * ```ts
   * view.edges_say({ top: 'A', left: 'R' });
   * ```
   */
  public edges_say(words: EdgeWords): void {
    this.top.textContent = words.top;
    this.left.textContent = words.left;
  }

  /**
   * Says what went wrong, over the image.
   *
   * @param words - The words; empty takes them away.
   *
   * @example
   * ```ts
   * view.fault_say('3 OF 40 IMAGES COULD NOT BE READ');
   * ```
   */
  public fault_say(words: string): void {
    this.fault.textContent = words;
    this.fault.hidden = words === '';
  }

  /**
   * Shows what the view waits for, or that it no longer does.
   *
   * @param words - What it waits for, or null.
   *
   * @example
   * ```ts
   * view.wait_show('OPENING AX FLAIR');
   * ```
   */
  public wait_show(words: string | null): void {
    if (words === null) this.wait.hide();
    else this.wait.show(words, null);
  }

  /** The rail: a press or a drag goes to the slice at that height; the arrow, page, home and end keys move it. */
  private rail_wire(): void {
    const height_goto = (event: PointerEvent): void => {
      const box: DOMRect = this.rail.getBoundingClientRect();
      const share: number = Math.max(0, Math.min(1, (event.clientY - box.top) / Math.max(1, box.height)));
      this.slice_go(Math.round(share * (this.ids.length - 1)));
    };
    this.rail.addEventListener('pointerdown', (event: PointerEvent): void => {
      event.preventDefault();
      this.rail.setPointerCapture(event.pointerId);
      this.rail.focus({ preventScroll: true });
      height_goto(event);
    });
    this.rail.addEventListener('pointermove', (event: PointerEvent): void => {
      if (this.rail.hasPointerCapture(event.pointerId)) height_goto(event);
    });
    this.root.addEventListener('keydown', (event: KeyboardEvent): void => {
      const moves: ReadonlyMap<string, number> = new Map<string, number>([
        ['ArrowDown', this.index + 1], ['ArrowUp', this.index - 1], ['PageDown', this.index + PAGE_SLICES], ['PageUp', this.index - PAGE_SLICES], ['Home', 0], ['End', this.ids.length - 1],
      ]);
      const to: number | undefined = moves.get(event.key);
      if (to === undefined) return;
      event.preventDefault();
      this.slice_go(to);
    });
  }

  /**
   * Asks for a slice, when the view has all of its images and it is another.
   *
   * @param index - The slice.
   */
  private slice_go(index: number): void {
    const to: number = Math.max(0, Math.min(this.ids.length - 1, index));
    if (this.ids.length === this.count && to !== this.index) this.hooks.slice_want(this, to);
  }
}
