/**
 * @file The reading screen: one imaging study, full screen, with every series in reach. It opens on the first series
 * with images, shows up to four views, and puts two studies of a patient side by side.
 *
 * The person here reads scans. They press a study and expect the images, with the tools of any image viewer about
 * them, and the patient's earlier studies one press away.
 *
 * Key components:
 * - `ReadingScreen`: the screen.
 * - `ReadingHooks`: what it asks of the surface.
 *
 * Typical usage:
 * ```ts
 * const screen: ReadingScreen = new ReadingScreen(hooks);
 * document.body.append(screen.root);
 * await screen.open(folderPath);
 * ```
 *
 * Dependencies: the session's `pacs study` and `pacs series` (`answer.ts`), the images (`stage.ts`).
 *
 * @module
 */
import type { PacsHeldStudy, PacsStudyModel, PacsStudySeries } from '@fnndsc/menu';

import { images_ask, study_ask, type LineAsk } from './answer.js';
import { ReadingFrame } from './frame.js';
import { frames_count, series_follow, series_match, series_name, series_pick } from './hang.js';
import { measurementsCsv_build, type Measurement, type MeasurementLine } from './measurement.js';
import { MeasurePanel } from './measurePanel.js';
import { SeriesReports, type SeriesImages } from './reports.js';
import { SeriesPanel } from './seriesPanel.js';
import { MEASURE_TOOLS, ReadingStage, type ReadingTool } from './stage.js';
import { thumbnail_draw } from './thumbnail.js';
import { ToolRail, type RailChoice, type RailKey } from './toolRail.js';
import type { ReadingView, ShownSeries } from './view.js';
import { cornerstone_load } from '../image/cornerstoneLoad.js';
import { WINDOW_LEVEL_PRESETS, type WindowLevelPreset } from '../image/engine.js';
import { el } from '../takeover/el.js';
import { WaitProgress } from '../wait/progress.js';

/** How many images a second PLAY shows. */
const PLAY_RATE: number = 10;

/**
 * A measuring tool, as MEASURE offers it.
 *
 * @example
 * ```ts
 * const choice: MeasureChoice = { tool: 'length', word: 'LENGTH' };
 * ```
 */
interface MeasureChoice {
  /** The tool. */
  tool: ReadingTool;
  /** Its word. */
  word: string;
}

/** The words of the measuring tools, as MEASURE offers them. */
const MEASURE_CHOICES: ReadonlyArray<MeasureChoice> = [
  { tool: 'length', word: 'LENGTH' }, { tool: 'angle', word: 'ANGLE' }, { tool: 'oval', word: 'OVAL' },
  { tool: 'area', word: 'AREA' }, { tool: 'arrow', word: 'ARROW' }, { tool: 'cobb', word: 'COBB ANGLE' },
];

/**
 * Where an image came from.
 *
 * @example
 * ```ts
 * const origin: ImageOrigin | undefined = this.origin.get(imageId);
 * ```
 */
interface ImageOrigin {
  /** Its file. */
  path: string;
  /** Its series, and that series' study. */
  shown: ShownSeries;
  /** Its place in the series, from nought. */
  index: number;
}

/**
 * What the screen asks of the surface.
 *
 * @example
 * ```ts
 * const screen: ReadingScreen = new ReadingScreen(hooks);
 * ```
 */
export interface ReadingHooks {
  /** Asks the session a line, quietly. */
  line_ask: LineAsk;
  /** The address that serves a file. */
  url_resolve: (path: string) => string;
  /** Writes a file; answers the status. */
  file_put: (path: string, body: Blob) => Promise<number>;
  /** The person's home folder, or null when it is not known. */
  home_get: () => string | null;
  /** Gives the screen back. */
  screen_leave: () => void;
  /** Gives the screen back and opens a series in the image pane, which has three planes and 3D. */
  pane_open: (folder: string) => void;
  /** Gives the screen back and opens the analyses on a folder. */
  process_open: (folder: string) => void;
  /** Writes a line on the console. */
  line_note: (line: string) => void;
  /** Sounds a press. */
  press_sound: (word: string) => void;
}

/**
 * The reading screen.
 *
 * @example
 * ```ts
 * const screen: ReadingScreen = new ReadingScreen(hooks);
 * ```
 */
export class ReadingScreen {
  /** The screen, to be put on the page. */
  public readonly root: HTMLElement;
  private readonly frame: ReadingFrame;
  private readonly rail: ToolRail;
  private readonly grid: HTMLElement = el('div', 'rd-grid');
  private readonly stage: ReadingStage;
  private readonly series: SeriesPanel;
  private readonly measures: MeasurePanel;
  private readonly reports: SeriesReports;
  private readonly fault: HTMLElement = el('p', 'rd-refused');
  private readonly wait: WaitProgress = new WaitProgress(this.grid);
  /** The study being read. */
  private model: PacsStudyModel | null = null;
  /** The one beside it, or null. */
  private other: PacsStudyModel | null = null;
  private picking: boolean = false;
  private playing: number | null = null;
  private disposed: boolean = false;
  /** Counts the studies asked for, so an answer for an earlier one is known as such. */
  private serial: number = 0;
  /** How many studies are being looked at for their counts and pictures. */
  private looking: number = 0;
  /** The images of each series that has been listed, by its folder. */
  private readonly images: Map<string, Promise<string[]>> = new Map();
  /** The file and series of each image, by image id. */
  private readonly origin: Map<string, ImageOrigin> = new Map();

  /**
   * Makes the screen, with nothing on it.
   *
   * @param hooks - What it asks of the surface.
   */
  constructor(private readonly hooks: ReadingHooks) {
    this.rail = new ToolRail((key: RailKey): void => { this.key_press(key); });
    this.frame = new ReadingFrame(this.rail.root, {
      screen_leave: (): void => { this.hooks.screen_leave(); },
      study_press: (study: PacsHeldStudy): void => { void this.study_press(study); },
      compare_press: (): void => { this.compare_press(); },
      process_press: (): void => { if (this.model !== null) this.hooks.process_open(this.model.study.folderPath); },
    });
    this.root = this.frame.root;
    this.stage = new ReadingStage(this.grid, {
      active_changed: (): void => { this.standing_show(); },
      images_changed: (): void => { this.status_show(); },
      measurements_changed: (): void => { this.measures_show(); },
      words_ask: (): Promise<string> => this.measures.words_ask(),
    });
    this.series = new SeriesPanel({
      series_open: (shown: ShownSeries): void => { this.series_press(shown); },
      picture_draw: (canvas: HTMLCanvasElement, path: string): Promise<void> => this.picture_draw(canvas, path),
    });
    this.measures = new MeasurePanel({
      image_goto: (line: MeasurementLine): void => { void this.measurement_goto(line); },
      line_remove: (line: MeasurementLine): void => { this.stage.measurement_remove(line.measurement.id); },
      lines_save: (): Promise<string> => this.reports.reports_save(this.measured_list()),
      lines_export: (): void => { this.file_give(new Blob([measurementsCsv_build(this.lines_make())], { type: 'text/csv' }), 'measurements.csv'); },
    });
    this.reports = new SeriesReports(this.stage, {
      home_get: (): string | null => hooks.home_get(),
      url_resolve: (path: string): string => hooks.url_resolve(path),
      file_put: (path: string, body: Blob): Promise<number> => hooks.file_put(path, body),
      line_note: (line: string): void => { hooks.line_note(line); },
    });
    this.fault.setAttribute('role', 'alert');
    this.fault.hidden = true;
    this.frame.body.append(this.series.root, this.grid, this.fault, this.measures.root);
    this.frame.study_show(null);
    this.standing_show();
  }

  /**
   * Opens a study.
   *
   * @param which - The study's folder, or a series' folder or a file in it.
   *
   * @example
   * ```ts
   * await screen.open('/SERVICES/PACS/SITE/patient/study');
   * ```
   */
  public async study_open(which: string): Promise<void> {
    this.frame.status_say('OPENING', true);
    this.wait.show('OPENING THE STUDY', null);
    try {
      const stage: Promise<void> = this.stage.stage_open();
      // Its failure is met below; until then it must not count as one nobody took.
      stage.catch((): void => undefined);
      const model: PacsStudyModel = await this.study_read(which);
      await stage;
      if (this.disposed) return;
      this.wait.hide();
      this.stage.views_set(1);
      const named: PacsStudySeries | undefined = model.series.find((series: PacsStudySeries): boolean => series.images && `${which}/`.startsWith(`${series.folderPath}/`));
      this.study_show(model, named ?? null);
    } catch (error: unknown) {
      this.refusal_show(error);
    }
  }

  /**
   * Takes back what stands over the images, one thing at a time: a question, a tool's choices, a study to be picked.
   *
   * @returns Whether anything did.
   *
   * @example
   * ```ts
   * if (!screen.frame_restore()) leave();
   * ```
   */
  public frame_restore(): boolean {
    if (this.measures.words_answer('') || this.rail.choices_close()) return true;
    if (!this.picking) return false;
    this.picking = false;
    this.standing_show();
    return true;
  }

  /**
   * Lets everything go.
   *
   * @example
   * ```ts
   * screen.dispose();
   * ```
   */
  public screen_dispose(): void {
    this.disposed = true;
    this.play_stop();
    this.measures.words_answer('');
    this.series.panel_dispose();
    this.stage.stage_dispose();
    this.root.remove();
  }

  /**
   * Reads a study's names, and then, behind the screen, how many images each series has and a picture of it.
   *
   * @param which - The study's folder, or a path in it.
   * @returns The study, by name.
   */
  private async study_read(which: string): Promise<PacsStudyModel> {
    const model: PacsStudyModel = await study_ask(this.hooks.line_ask, which, false);
    this.series.looking_show(++this.looking);
    void study_ask(this.hooks.line_ask, model.study.folderPath, true).finally((): void => { this.series.looking_show(--this.looking); }).then((looked: PacsStudyModel): void => { this.look_take(looked); }, (error: unknown): void => {
      // The names and the images stand without it; the pictures do not.
      this.hooks.line_note(`study: pictures of the series not made: ${error instanceof Error ? error.message : String(error)}`);
    });
    return model;
  }

  /**
   * Takes what a look at a study's series found.
   *
   * @param looked - The study, with a count of each series' images and its middle one.
   */
  private look_take(looked: PacsStudyModel): void {
    if (this.disposed) return;
    if (this.model?.study.folderPath === looked.study.folderPath) this.model = looked;
    else if (this.other?.study.folderPath === looked.study.folderPath) this.other = looked;
    else return;
    for (const view of this.stage.views) {
      const found: PacsStudySeries | undefined = looked.series.find((series: PacsStudySeries): boolean => series.folderPath === view.shown?.series.folderPath);
      if (found === undefined || view.shown === null) continue;
      view.shown = { ...view.shown, series: found };
      if (view.ids.length === 0) void this.middle_show(view);
    }
    this.series_list();
  }

  /**
   * Puts a study on the screen.
   *
   * @param model - The study.
   * @param first - The series to open on, or null for the first with images.
   */
  private study_show(model: PacsStudyModel, first: PacsStudySeries | null): void {
    this.model = model;
    this.frame.study_show(model.study);
    const opened: PacsStudySeries | null = first ?? series_pick(model.series);
    this.fault.hidden = opened !== null;
    if (opened === null) this.fault.textContent = 'NO IMAGES IN THIS STUDY · IT HOLDS ONLY REPORTS OR MARKINGS';
    const wanted: PacsStudySeries[] = opened === null ? [] : [opened, ...series_follow(model.series, [opened.folderPath], this.stage.views.length - 1)];
    this.stage.views.forEach((view: ReadingView, at: number): void => {
      const series: PacsStudySeries | undefined = wanted[at];
      void this.series_open(view, series === undefined ? null : { study: model.study, series });
    });
    this.series_list();
    this.standing_show();
    this.measures_show();
  }

  /**
   * Whether what was being opened in a view no longer matters: the screen closed, or the view took another series.
   *
   * @param view - The view.
   * @param serial - Its serial when the opening began.
   * @returns True when it does not.
   */
  private opening_isOver(view: ReadingView, serial: number): boolean {
    return this.disposed || view.serial !== serial;
  }

  /**
   * Opens a series in a view: its name at once, its middle image as soon as that is known, then all of them.
   *
   * @param view - The view.
   * @param shown - The series, or null to empty the view.
   */
  private async series_open(view: ReadingView, shown: ShownSeries | null): Promise<void> {
    this.play_stop();
    view.series_put(shown, this.other !== null);
    this.standing_show();
    if (shown === null) return;
    const serial: number = view.serial;
    view.wait_show(`OPENING ${series_name(shown.series)}`);
    try {
      let listed: boolean = false;
      // The middle image ends the wait for an image; the list of the rest may still be on its way.
      const first: Promise<void> = this.middle_show(view).then((): void => {
        if (!listed && view.ids.length > 0 && !this.opening_isOver(view, serial)) view.wait_show(`LISTING ${series_name(shown.series)}`);
      });
      const ids: string[] = await this.images_get(shown);
      listed = true;
      await first;
      if (this.opening_isOver(view, serial)) return;
      const middle: number = view.ids.length === 1 ? ids.indexOf(view.ids[0] ?? '') : -1;
      await this.stage.images_show(view, ids, middle >= 0 ? middle : Math.floor(ids.length / 2), ids.length);
      if (this.opening_isOver(view, serial)) return;
      this.status_show();
      await this.reports.report_restore(this.series_images(shown, ids));
    } catch (error: unknown) {
      if (this.opening_isOver(view, serial)) return;
      view.wait_show(null);
      view.fault_say(`COULD NOT OPEN THIS SERIES · ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Shows a series' middle image, once a look at the study has named it, while the rest are listed.
   *
   * @param view - The view.
   */
  private async middle_show(view: ReadingView): Promise<void> {
    const series: PacsStudySeries | undefined = view.shown?.series;
    // One file may be many images: which of them is the middle is known once it is read.
    if (series === undefined || series.middle === undefined || series.middle === null || (series.count ?? 0) < 2 || view.ids.length > 0) return;
    try {
      await this.stage.images_show(view, [this.imageId_build(series.middle)], 0, series.count ?? 0);
    } catch {
      // The whole series follows, and says what is wrong with it.
    }
  }

  /**
   * The images of a series, listed once.
   *
   * @param shown - The series.
   * @returns Their ids, in order.
   */
  private images_get(shown: ShownSeries): Promise<string[]> {
    const folder: string = shown.series.folderPath;
    const held: Promise<string[]> | undefined = this.images.get(folder);
    if (held !== undefined) return held;
    const asked: Promise<string[]> = images_ask(this.hooks.line_ask, folder).then(async (files: string[]): Promise<string[]> => {
      const only: string | undefined = files.length === 1 ? files[0] : undefined;
      const ids: string[] = only === undefined ? files.map((file: string): string => this.imageId_build(file)) : await this.frames_list(only);
      ids.forEach((id: string, index: number): void => { this.origin.set(id, { path: only ?? files[index] ?? '', shown, index }); });
      return ids;
    });
    // A failure is not kept: pressing the series again asks again.
    asked.catch((): void => { this.images.delete(folder); });
    this.images.set(folder, asked);
    return asked;
  }

  /**
   * The images in one file: a file of an echo or an enhanced scan holds many.
   *
   * @param file - The file.
   * @returns Their ids, in order.
   */
  private async frames_list(file: string): Promise<string[]> {
    const id: string = this.imageId_build(file);
    const { core } = await cornerstone_load();
    const image: object = await core.imageLoader.loadAndCacheImage(id);
    const count: number = frames_count('data' in image ? image.data : null);
    return count > 1 ? Array.from({ length: count }, (_: unknown, at: number): string => `${id}&frame=${String(at + 1)}`) : [id];
  }

  /**
   * The id the drawing library knows a file's image by.
   *
   * @param path - The file.
   * @returns The id.
   */
  private imageId_build(path: string): string {
    return `wadouri:${new URL(this.hooks.url_resolve(path), location.href).href}`;
  }

  /**
   * Draws a small picture of a file's image.
   *
   * @param canvas - Where.
   * @param path - The file.
   */
  private async picture_draw(canvas: HTMLCanvasElement, path: string): Promise<void> {
    const { core } = await cornerstone_load();
    if (this.disposed) return;
    thumbnail_draw(canvas, await core.imageLoader.loadAndCacheImage(this.imageId_build(path)));
  }

  /**
   * A press on a series: it goes in the active view.
   *
   * @param shown - The series.
   */
  private series_press(shown: ShownSeries): void {
    const view: ReadingView | null = this.stage.active;
    if (view === null) return;
    this.hooks.press_sound('SERIES');
    void this.series_open(view, shown);
  }

  /**
   * A press on one of the patient's studies: it is read in place of this one, or beside it when COMPARE asked for one.
   *
   * @param study - The study.
   */
  private async study_press(study: PacsHeldStudy): Promise<void> {
    this.hooks.press_sound('STUDY');
    if (this.picking) { await this.compare_start(study); return; }
    if (this.other === null && this.model?.study.folderPath === study.folderPath) return;
    const serial: number = ++this.serial;
    this.compare_end();
    this.wait.show(`OPENING ${study.date}`, null);
    try {
      const model: PacsStudyModel = await this.study_read(study.folderPath);
      if (this.disposed || serial !== this.serial) return;
      this.wait.hide();
      this.study_show(model, null);
    } catch (error: unknown) {
      if (serial === this.serial) this.refusal_show(error);
    }
  }

  /** COMPARE: with one other study it opens at once; with more, one is to be pressed; side by side, it ends. */
  private compare_press(): void {
    const { model } = this;
    if (model === null) return;
    this.hooks.press_sound('COMPARE');
    if (this.other !== null) { this.compare_end(); this.study_show(model, this.stage.active?.shown?.study.folderPath === model.study.folderPath ? this.stage.active.shown.series : null); return; }
    const only: PacsHeldStudy | undefined = model.others.length === 1 ? model.others[0] : undefined;
    if (only !== undefined) { void this.compare_start(only); return; }
    this.picking = !this.picking;
    this.standing_show();
  }

  /**
   * Puts another study beside this one: the older on the left, the same series in each, scrolling together.
   *
   * @param study - The other study.
   */
  private async compare_start(study: PacsHeldStudy): Promise<void> {
    this.picking = false;
    const { model } = this;
    const serial: number = ++this.serial;
    const now: PacsStudySeries | null = this.stage.active?.shown?.series ?? (model === null ? null : series_pick(model.series));
    if (model === null || now === null) { this.wait.hide(); this.standing_show(); return; }
    this.wait.show(`OPENING ${study.date}`, null);
    this.standing_show();
    try {
      const other: PacsStudyModel = await this.study_read(study.folderPath);
      if (this.disposed || serial !== this.serial) return;
      this.wait.hide();
      this.pair_show(other, { study: model.study, series: now });
    } catch (error: unknown) {
      if (this.disposed || serial !== this.serial) return;
      this.wait.hide();
      this.status_show();
      this.frame.status_say(`${study.date} COULD NOT BE OPENED · ${error instanceof Error ? error.message : String(error)}`, false);
    }
  }

  /**
   * Shows two studies side by side, the older on the left, scrolling together.
   *
   * @param other - The other study.
   * @param now - The series of this one.
   */
  private pair_show(other: PacsStudyModel, now: ShownSeries): void {
    this.other = other;
    this.stage.views_set(2);
    const like: PacsStudySeries | null = series_match(other.series, now.series);
    const pair: Array<ShownSeries | null> = [like === null ? null : { study: other.study, series: like }, now];
    if (other.study.date > now.study.date) pair.reverse();
    this.stage.link_set(true);
    this.stage.active_set(this.stage.views[pair.indexOf(now)] ?? null);
    this.stage.views.forEach((view: ReadingView, at: number): void => { void this.series_open(view, pair[at] ?? null); });
    this.series_list();
    this.standing_show();
  }

  /** Ends the comparison, leaving one view. */
  private compare_end(): void {
    this.picking = false;
    if (this.other === null) return;
    this.other = null;
    this.stage.link_set(false);
    this.stage.views_set(1);
  }

  /**
   * A press on the tool rail.
   *
   * @param key - The seat.
   */
  private key_press(key: RailKey): void {
    this.hooks.press_sound(key.toUpperCase());
    if (key !== 'measure' && key !== 'layout' && key !== 'more') this.rail.choices_close();
    const acts: ReadonlyMap<RailKey, () => void> = new Map<RailKey, () => void>([
      ['wl', (): void => { this.tool_take('wl'); }],
      ['zoom', (): void => { this.tool_take('zoom'); }],
      ['pan', (): void => { this.tool_take('pan'); }],
      ['cross', (): void => { this.tool_take(this.stage.tool === 'cross' ? 'wl' : 'cross'); }],
      ['turn', (): void => { this.stage.image_turn(); }],
      ['link', (): void => { this.stage.link_set(!this.stage.linked); this.standing_show(); }],
      ['reset', (): void => { this.stage.image_reset(); }],
      ['capture', (): void => { void this.picture_save(); }],
      ['measure', (): void => { this.rail.choices_toggle('measure', MEASURE_CHOICES.map((one): RailChoice => ({ word: one.word, lit: this.stage.tool === one.tool, choice_run: (): void => { this.tool_take(one.tool); } }))); }],
      ['layout', (): void => { this.rail.choices_toggle('layout', [1, 2, 4].map((count: number): RailChoice => ({ word: count === 1 ? '1 VIEW' : `${String(count)} VIEWS`, lit: this.stage.views.length === count, choice_run: (): void => { this.layout_set(count); } }))); }],
      ['more', (): void => { this.rail.choices_toggle('more', this.more_list()); }],
    ]);
    acts.get(key)?.();
  }

  /**
   * What MORE offers for the active view.
   *
   * @returns The choices.
   */
  private more_list(): RailChoice[] {
    const shown: ShownSeries | null = this.stage.active?.shown ?? null;
    if (shown === null) return [];
    const presets: WindowLevelPreset[] = WINDOW_LEVEL_PRESETS.filter((preset: WindowLevelPreset): boolean => preset.modalities.includes(shown.series.modality.toUpperCase()));
    return [
      { word: 'MIRROR', lit: false, choice_run: (): void => { this.stage.image_mirror(); } },
      { word: 'INVERT', lit: false, choice_run: (): void => { this.stage.image_invert(); } },
      ...((this.stage.active?.ids.length ?? 0) < 2 ? [] : [{ word: this.playing === null ? 'PLAY' : 'STOP', lit: this.playing !== null, choice_run: (): void => { this.play_toggle(); } }]),
      ...presets.map((preset: WindowLevelPreset): RailChoice => ({ word: `CT ${preset.name.toUpperCase()}`, lit: false, choice_run: (): void => { this.stage.window_set(preset.lower, preset.upper); } })),
      { word: '3 PLANES AND 3D', lit: false, choice_run: (): void => { this.hooks.pane_open(shown.series.folderPath); } },
    ];
  }

  /**
   * Takes a tool in hand.
   *
   * @param tool - The tool.
   */
  private tool_take(tool: ReadingTool): void {
    this.stage.tool_set(tool);
    this.standing_show();
    this.measures_show();
  }

  /**
   * Shows a number of views; new ones take the series that follow those shown.
   *
   * @param count - How many.
   */
  private layout_set(count: number): void {
    this.stage.views_set(count);
    const { model } = this;
    const empty: ReadingView[] = this.stage.views.filter((view: ReadingView): boolean => view.shown === null);
    if (model !== null && empty.length > 0) {
      const rest: PacsStudySeries[] = series_follow(model.series, [...this.shown_get()], empty.length);
      empty.forEach((view: ReadingView, at: number): void => { const series: PacsStudySeries | undefined = rest[at]; if (series !== undefined) void this.series_open(view, { study: model.study, series }); });
    }
    this.standing_show();
    this.measures_show();
  }

  /** Plays the active view's images in turn, or stops. */
  private play_toggle(): void {
    if (this.playing !== null) { this.play_stop(); return; }
    const view: ReadingView | null = this.stage.active;
    if (view === null) return;
    // timer: PLAY shows the next image, as many times a second as a film of them wants.
    this.playing = window.setInterval((): void => {
      if (view.ids.length > 1) this.stage.slice_set(view, (view.index + 1) % view.ids.length);
    }, 1000 / PLAY_RATE);
  }

  /** Plays no more. */
  private play_stop(): void {
    if (this.playing !== null) window.clearInterval(this.playing);
    this.playing = null;
  }

  /** Saves the active view as a picture on this computer. */
  private async picture_save(): Promise<void> {
    const view: ReadingView | null = this.stage.active;
    const picture: Blob | null = await this.stage.picture_take();
    if (view?.shown === null || view === null || picture === null) { this.frame.status_say('NO IMAGE TO CAPTURE YET', false); return; }
    // The name carries the series and the image, never the patient.
    const name: string = `${series_name(view.shown.series).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${String(view.index + 1)}.png`;
    this.file_give(picture, name);
    this.frame.status_say(`CAPTURED ${name.toUpperCase()}`, false);
  }

  /**
   * Gives the person a file to keep.
   *
   * @param body - What is in it.
   * @param name - What it is called.
   */
  private file_give(body: Blob, name: string): void {
    const url: string = URL.createObjectURL(body);
    const link: HTMLAnchorElement = el('a', '');
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout((): void => { URL.revokeObjectURL(url); }, 10_000);
  }

  /**
   * Shows the image a measurement is on: in a view that has its series, else in the active one.
   *
   * @param line - The measurement.
   */
  private async measurement_goto(line: MeasurementLine): Promise<void> {
    const from = this.origin.get(line.measurement.imageId);
    if (from === undefined) return;
    let view: ReadingView | null = this.stage.views.find((one: ReadingView): boolean => one.ids.includes(line.measurement.imageId)) ?? null;
    if (view === null) {
      view = this.stage.active;
      if (view === null) return;
      await this.series_open(view, from.shown);
    }
    this.stage.active_set(view);
    this.stage.slice_set(view, from.index);
  }

  /**
   * The measurements on the studies on screen, in words.
   *
   * @returns The lines, in the order they were drawn.
   */
  private lines_make(): MeasurementLine[] {
    const studies: Set<string> = new Set([this.model, this.other].map((model: PacsStudyModel | null): string => model?.study.folderPath ?? ''));
    return this.stage.measurements_list(new Set(this.origin.keys())).flatMap((measurement: Measurement): MeasurementLine[] => {
      const from = this.origin.get(measurement.imageId);
      if (from === undefined || !studies.has(from.shown.study.folderPath)) return [];
      return [{ study: from.shown.study.date, series: series_name(from.shown.series), slice: from.index + 1, measurement }];
    });
  }

  /**
   * The series that carry a measurement.
   *
   * @returns Each, with its images.
   */
  private measured_list(): SeriesImages[] {
    const found: Map<string, ShownSeries> = new Map();
    for (const line of this.lines_make()) {
      const from = this.origin.get(line.measurement.imageId);
      if (from !== undefined) found.set(from.shown.series.folderPath, from.shown);
    }
    return [...found.values()].map((shown: ShownSeries): SeriesImages => this.series_images(shown, [...this.origin].filter(([, from]): boolean => from.shown.series.folderPath === shown.series.folderPath).map(([id]): string => id)));
  }

  /**
   * A series, with the file of each of its images.
   *
   * @param shown - The series.
   * @param ids - Its images.
   * @returns Both.
   */
  private series_images(shown: ShownSeries, ids: ReadonlyArray<string>): SeriesImages {
    return { shown, paths: new Map(ids.map((id: string): [string, string] => [id, this.origin.get(id)?.path ?? ''])) };
  }

  /**
   * The folders of the series in the views.
   *
   * @returns The folders.
   */
  private shown_get(): Set<string> {
    return new Set(this.stage.views.flatMap((view: ReadingView): string[] => (view.shown === null ? [] : [view.shown.series.folderPath])));
  }

  /** Lists the series of the studies on screen. */
  private series_list(): void {
    const models: PacsStudyModel[] = [this.model, this.other].filter((model: PacsStudyModel | null): model is PacsStudyModel => model !== null);
    models.sort((a: PacsStudyModel, b: PacsStudyModel): number => a.study.date.localeCompare(b.study.date));
    this.series.studies_show(models, this.shown_get());
  }

  /** Lists the measurements. */
  private measures_show(): void {
    if (!this.disposed) this.measures.lines_show(this.lines_make(), MEASURE_TOOLS.includes(this.stage.tool));
  }

  /** Shows how everything stands: the lit tools, the studies, the series in the views, and how many views there are. */
  private standing_show(): void {
    const { tool, linked, views } = this.stage;
    const lit: Set<RailKey> = new Set();
    lit.add(tool === 'wl' || tool === 'zoom' || tool === 'pan' || tool === 'cross' ? tool : 'measure');
    if (linked) lit.add('link');
    this.rail.lit_set(lit);
    this.series.shown_mark(this.shown_get());
    for (const view of views) view.name_show(this.other !== null);
    const count: number = Math.max(1, views.length);
    this.frame.views_say(`${count === 1 ? '1 VIEW' : `${String(count)} VIEWS`}${linked && count > 1 ? ' • SCROLL LINKED' : ''}`);
    const { model } = this;
    const studies: PacsHeldStudy[] = model === null ? [] : [model.study, ...model.others].sort((a: PacsHeldStudy, b: PacsHeldStudy): number => b.date.localeCompare(a.date));
    this.frame.studies_show({ studies, shown: new Set([model?.study.folderPath ?? '', this.other?.study.folderPath ?? '']), picking: this.picking, comparing: this.other !== null });
    this.status_show();
  }

  /** Says how much of what the views show has arrived. */
  private status_show(): void {
    if (this.model === null) return;
    let here: number = 0;
    let wanted: number = 0;
    for (const view of this.stage.views) {
      const count = this.stage.images_count(view);
      here += count.here;
      wanted += view.ids.length - count.given;
    }
    if (here < wanted) this.frame.status_say(`READING ${String(here)} OF ${String(wanted)} IMAGES`, true);
    else this.frame.status_say(`${String(this.model.series.length)} SERIES`, false);
  }

  /**
   * Says why a study could not be opened.
   *
   * @param error - What was thrown.
   */
  private refusal_show(error: unknown): void {
    if (this.disposed) return;
    const why: string = error instanceof Error ? error.message : String(error);
    this.wait.hide();
    this.fault.hidden = false;
    this.fault.textContent = `THE STUDY COULD NOT BE OPENED · ${why}`;
    this.frame.status_say('NOT OPENED', false);
    this.hooks.line_note(`study: ${why}`);
  }
}
