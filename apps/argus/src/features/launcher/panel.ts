/**
 * @file The LAUNCHER: where a session begins when nothing is open.
 *
 * A first screen has three questions to answer — where am I, what can I do,
 * what happens next — and the resting workspace answered none of them at
 * once: a gutter, a header of instruments, a half-open console and a file
 * listing all said "start here", so none of them did.
 *
 * The launcher answers them as blocks, which is what this frame is made of.
 * One block per domain, each carrying what that domain holds right now and
 * ending in the verb that opens it. A block's rows are doors: pressing one
 * lands exactly there, so the screen is a set of ways back into recent work
 * rather than a menu of places to go hunting.
 *
 * Every colour here is a palette token, and the type on it is the frame's
 * own black-on-hue, so the smoke suite's contrast gate holds it to WCAG AA
 * in all five schemes like any other surface. Nothing is faded to make it
 * look quiet: a translucent chevron is a failed pairing waiting to happen.
 *
 * @module
 */
import { more_wire } from '../roster/more.js';
import type { TileAbout } from './about.js';

/** One row of a tile: a thing that exists, and what pressing it opens. */
export interface LauncherRow {
  /** What the row reads. */
  text: string;
  /** Marked as arrived since the operator was last here. */
  arrived?: boolean;
  /** Carries the error hue: something on it failed. */
  errored?: boolean;
  /** What a press does; a row without one is a readout. */
  open?: () => void;
}

/** One figure on a tile's head: a count, a state, or a filter. */
export interface LauncherFigure {
  text: string;
  /** Carries the error hue (and, with `open`, filters to it). */
  errored?: boolean;
  open?: () => void;
}

/** One domain's block. */
export interface LauncherTile {
  /** Stable identity, and the gutter number it answers to. */
  key: string;
  name: string;
  /** The palette token the block is painted in, e.g. `--harvestgold`. */
  hue: string;
  /** The keyboard numeral that presses it. */
  numeral: string;
  figures: ReadonlyArray<LauncherFigure>;
  rows: ReadonlyArray<LauncherRow>;
  /** What the block's own press does, read as the verb it is. */
  verb: string;
  enter: () => void;
  /** What the tile is for, in plain words (about.ts). */
  about?: TileAbout;
  /** Takes two columns wherever it stands (the first block always does). */
  wide?: boolean;
}

/** What the launcher asks of the surface. */
export interface LauncherHost {
  /** The tiles to paint, in reading order; the first is the wide block. */
  tiles: () => Promise<ReadonlyArray<LauncherTile>>;
  /**
   * Called before any press acts: the dashboard alone on the screen steps
   * aside for the full surface (the pane the press opens has a frame again).
   */
  leave?: () => void;
  /** Whether a session starts here, and setting it. */
  startHere_get: () => boolean;
  startHere_set: (on: boolean) => void;
}

/** The launcher pane. */
export class LauncherPanel {
  private readonly grid: HTMLElement;
  private readonly startHere: HTMLButtonElement;
  private readonly host: LauncherHost;
  /** Painting is asynchronous; a later paint must not be overtaken by an earlier. */
  private paintId: number = 0;

  /**
   * @param mount - The pane root, stamped from `tpl-pane-launcher`.
   * @param host - The surface's answers.
   */
  constructor(mount: HTMLElement, host: LauncherHost) {
    this.host = host;
    this.grid = mount.querySelector<HTMLElement>('.launcher-grid') as HTMLElement;
    // The grid scrolls on a short screen without a scrollbar and says what
    // it holds; its chip sits after the grid, not in a cell of it.
    more_wire(this.grid, { rows: '.launcher-tile', measures: true, mount: this.grid.parentElement ?? this.grid });
    // On a phone the tiles stand in one column and the body scrolls instead
    // of the grid (.launcher-body): wired too, and only the one that
    // overflows speaks.
    const body: HTMLElement | null = mount.querySelector<HTMLElement>('.launcher-body');
    if (body !== null) {
      more_wire(body, {
        rows: '.launcher-tile',
        scrolls: (): boolean => /auto|scroll/.test(getComputedStyle(body).overflowY),
      });
    }
    this.startHere = mount.querySelector<HTMLButtonElement>('.launcher-start') as HTMLButtonElement;
    this.startHere.addEventListener('click', (): void => {
      this.host.startHere_set(!this.host.startHere_get());
      this.startHere_render();
    });
    this.startHere_render();
  }

  /** Repaints from the surface's current facts. */
  public render(): void {
    const id: number = ++this.paintId;
    void this.host.tiles()
      .then((tiles: ReadonlyArray<LauncherTile>): void => {
        if (id !== this.paintId || !this.grid.isConnected) return;
        this.grid.replaceChildren(...tiles.map((tile: LauncherTile, index: number): HTMLElement =>
          this.tile_build(tile, index === 0 || tile.wide === true)));
        this.startHere_render();
      })
      .catch((): void => {
        // A session that cannot answer yet is not a reason to show nothing:
        // the blocks still say what they are and still open their domains.
        if (id !== this.paintId || !this.grid.isConnected) return;
        this.grid.replaceChildren();
      });
  }

  /** Presses the tile a numeral names, for the keyboard. */
  public numeral_press(numeral: string): boolean {
    const tile: HTMLElement | null = this.grid.querySelector<HTMLElement>(`[data-numeral="${numeral}"]`);
    if (tile === null) return false;
    tile.click();
    return true;
  }

  /** The START HERE capsule reads its own state, as every mode control does. */
  private startHere_render(): void {
    const on: boolean = this.host.startHere_get();
    this.startHere.textContent = on ? 'START HERE · ON' : 'START HERE · OFF';
    this.startHere.classList.toggle('pacs-capsule-off', !on);
  }

  /**
   * Builds a figure chip or button on a tile's head bar.
   *
   * @param figure - The figure declaration.
   * @returns The figure element.
   */
  private figure_build(figure: LauncherFigure): HTMLElement {
    const chip: HTMLElement = document.createElement(figure.open === undefined ? 'span' : 'button');
    chip.className = `launcher-figure${figure.errored === true ? ' launcher-figure-errored' : ''}`;
    chip.textContent = figure.text;
    if (figure.open !== undefined) {
      const figure_open: () => void = figure.open;
      chip.addEventListener('click', (event: Event): void => { event.stopPropagation(); this.host.leave?.(); figure_open(); });
    }
    return chip;
  }

  /**
   * Builds one row inside a tile's rows list: a dot, the label, and an
   * action chevron when the row opens a place.
   *
   * @param row - The row declaration.
   * @returns The row element.
   */
  private tileRow_build(row: LauncherRow): HTMLElement {
    const element: HTMLElement = document.createElement(row.open === undefined ? 'span' : 'button');
    element.className = `launcher-row${row.arrived === true ? ' launcher-row-arrived' : ''}`;
    const dot: HTMLElement = document.createElement('span');
    dot.className = `launcher-dot${row.errored === true ? ' launcher-dot-errored' : ''}`;
    const text: HTMLElement = document.createElement('span');
    text.className = 'launcher-row-text';
    text.textContent = row.text;
    element.append(dot, text);
    if (row.open !== undefined) {
      const row_open: () => void = row.open;
      const go: HTMLElement = document.createElement('span');
      go.className = 'launcher-go';
      go.textContent = '›';
      element.appendChild(go);
      element.addEventListener('click', (event: Event): void => { event.stopPropagation(); this.host.leave?.(); row_open(); });
    }
    return element;
  }

  /**
   * One block: its name and figures on a bar, its rows beneath, the verb at
   * its foot. The first block is wide, because the domain with the most to
   * say should say it.
   *
   * @param tile - The domain's facts.
   * @param wide - Whether this block takes two columns.
   * @returns The block.
   */
  private tile_build(tile: LauncherTile, wide: boolean): HTMLElement {
    const block: HTMLButtonElement = document.createElement('button');
    block.className = `launcher-tile${wide ? ' launcher-tile-wide' : ''}`;
    block.style.setProperty('--tile-hue', `var(${tile.hue})`);
    block.dataset['numeral'] = tile.numeral;
    block.title = tile.verb;
    block.addEventListener('click', (event: Event): void => {
      // A press inside a row or a figure is that row's, not the block's.
      if (event.target instanceof Element && event.target.closest('.launcher-row, .launcher-figure') !== null) return;
      this.host.leave?.();
      tile.enter();
    });

    const head: HTMLElement = document.createElement('span');
    head.className = 'launcher-head';
    const name: HTMLElement = document.createElement('span');
    name.className = 'launcher-name';
    name.textContent = tile.name;
    const numeral: HTMLElement = document.createElement('span');
    numeral.className = 'launcher-numeral';
    numeral.textContent = tile.numeral;
    head.append(name);
    for (const figure of tile.figures) head.appendChild(this.figure_build(figure));
    head.appendChild(numeral);

    const rule: HTMLElement = document.createElement('span');
    rule.className = 'launcher-rule';

    const rows: HTMLElement = document.createElement('span');
    rows.className = 'launcher-rows';
    for (const row of tile.rows) rows.appendChild(this.tileRow_build(row));

    const verb: HTMLElement = document.createElement('span');
    verb.className = 'launcher-verb';
    verb.textContent = tile.verb;

    block.append(head, rule);
    if (tile.about !== undefined) block.appendChild(about_build(tile.about));
    block.append(rows, verb);
    return block;
  }
}

/**
 * A tile's plain-words description: its paragraph, its list, its tail.
 *
 * @param about - The description.
 * @returns The element.
 */
function about_build(about: TileAbout): HTMLElement {
  const block: HTMLElement = document.createElement('span');
  block.className = 'launcher-about';
  const text: HTMLElement = document.createElement('span');
  text.className = 'launcher-about-text';
  text.textContent = about.text;
  block.appendChild(text);
  if (about.list !== undefined && about.list.length > 0) {
    const list: HTMLElement = document.createElement('span');
    list.className = 'launcher-about-list';
    for (const line of about.list) {
      const item: HTMLElement = document.createElement('span');
      item.className = 'launcher-about-item';
      item.textContent = line;
      list.appendChild(item);
    }
    block.appendChild(list);
  }
  if (about.tail !== undefined) {
    const tail: HTMLElement = document.createElement('span');
    tail.className = 'launcher-about-text';
    tail.textContent = about.tail;
    block.appendChild(tail);
  }
  return block;
}
