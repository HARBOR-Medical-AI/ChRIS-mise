/**
 * @file The images of the reading screen: every view on one Cornerstone engine, the tools that act on them, scrolling
 * that is linked by place in the patient, the lines each slice makes across the others, and the measurements drawn.
 *
 * Key components:
 * - `ReadingTool`, `READING_TOOLS`: what the main mouse button or one finger does.
 * - `ReadingStage`: the views and everything done to them.
 *
 * Typical usage:
 * ```ts
 * const stage: ReadingStage = new ReadingStage(grid, hooks);
 * await stage.open();
 * ```
 *
 * Dependencies: `@cornerstonejs/core` and `/tools` by way of `../image/cornerstoneLoad.ts`.
 *
 * @module
 */
import { SliceFiller } from './filler.js';
import { distance_get, facing_say, normal_get, planeCross_find, planes_areParallel, slice_find, slicePlane_read, type SlicePlane, type Vector } from './geometry.js';
import { measurement_read, type Measurement } from './measurement.js';
import { ReadingView, type ShownSeries } from './view.js';
import { cornerstone_load, toolConfig_derive, type Loaded } from '../image/cornerstoneLoad.js';
import { cornerstoneContexts_find, glContexts_lose, type GlContext } from '../image/glContexts.js';

/** What the main mouse button or one finger does. */
export type ReadingTool = 'wl' | 'zoom' | 'pan' | 'length' | 'angle' | 'oval' | 'area' | 'arrow' | 'cobb' | 'cross';

/** The drawing library's tool for each; the crosshair is the stage's own. */
const LIBRARY_TOOLS: Readonly<Record<Exclude<ReadingTool, 'cross'>, string>> = {
  wl: 'WindowLevel', zoom: 'Zoom', pan: 'Pan', length: 'Length', angle: 'Angle', oval: 'EllipticalROI', area: 'PlanarFreehandROI', arrow: 'ArrowAnnotate', cobb: 'CobbAngle',
};

/** The library's tool that scrolls a stack. */
const SCROLL_TOOL: string = 'StackScroll';

/** The tools that draw a measurement. */
export const MEASURE_TOOLS: ReadonlyArray<ReadingTool> = ['length', 'angle', 'oval', 'area', 'arrow', 'cobb'];

/** A view's stack of images, in the drawing library. */
type StackViewport = import('@cornerstonejs/core').Types.IStackViewport;
/** What draws every view. */
type Engine = import('@cornerstonejs/core').RenderingEngine;
/** The tools the views share. */
type ToolGroup = NonNullable<ReturnType<Loaded['tools']['ToolGroupManager']['getToolGroup']>>;

/**
 * Where the crosshair is.
 *
 * @example
 * ```ts
 * const cross: CrossPlace = { at: [0, 0, 12], frame };
 * ```
 */
interface CrossPlace {
  /** Its place in the patient. */
  at: Vector;
  /** The scanner coordinate system that place is in. */
  frame: string;
}

/**
 * The drawing library, and what draws every view.
 *
 * @example
 * ```ts
 * const parts: StageParts | null = stage.parts_get();
 * ```
 */
export interface StageParts {
  /** The library. */
  libraries: Loaded;
  /** What draws. */
  engine: Engine;
}

/**
 * What the library says of a view that shows another image.
 *
 * @example
 * ```ts
 * const { imageId }: NewImage = event.detail;
 * ```
 */
interface NewImage {
  /** The image. */
  imageId: string;
}

/**
 * A range of grey.
 *
 * @example
 * ```ts
 * const range: GreyRange = { lower: 0, upper: 80 };
 * ```
 */
interface GreyRange {
  /** What is drawn black. */
  lower: number;
  /** What is drawn white. */
  upper: number;
}

/**
 * What the library says of a view whose window changed.
 *
 * @example
 * ```ts
 * const { range }: NewWindow = event.detail;
 * ```
 */
interface NewWindow {
  /** The window, by its ends. */
  range: GreyRange;
}

/**
 * How much of a view's series is here.
 *
 * @example
 * ```ts
 * const { here, given }: ImagesCount = stage.images_count(view);
 * ```
 */
export interface ImagesCount {
  /** How many of its images are here. */
  here: number;
  /** How many could not be read. */
  given: number;
}

/**
 * What the stage asks of the screen.
 *
 * @example
 * ```ts
 * const stage: ReadingStage = new ReadingStage(grid, hooks);
 * ```
 */
export interface StageHooks {
  /** Another view became the one the tools act on. */
  active_changed: () => void;
  /** An image arrived, or was given up. */
  images_changed: () => void;
  /** A measurement was drawn, changed or removed. */
  measurements_changed: () => void;
  /** Asks the words for an arrow; empty draws none. */
  words_ask: () => Promise<string>;
}

/** Where a view stood when scrolling was linked. */
interface LinkPlace {
  /** The slice it showed. */
  index: number;
  /** Where that slice lay, or null when its file does not say. */
  plane: SlicePlane | null;
}

/** Counts stages, so the ids of one never meet another's. */
let stageSerial: number = 0;

/**
 * The views of the reading screen and everything done to them.
 *
 * @example
 * ```ts
 * const stage: ReadingStage = new ReadingStage(grid, hooks);
 * ```
 */
export class ReadingStage {
  /** The views, in the grid's order. */
  public views: ReadingView[] = [];
  /** The view the tools act on, or null before there is one. */
  public active: ReadingView | null = null;
  /** What the main button does. */
  public tool: ReadingTool = 'wl';
  /** Whether scrolling one view scrolls the others. */
  public linked: boolean = false;
  private readonly name: string = `reading-${String(stageSerial++)}`;
  private libraries: Loaded | null = null;
  private engine: Engine | null = null;
  private group: ToolGroup | null = null;
  private readonly filler: SliceFiller;
  private readonly places: Map<ReadingView, LinkPlace> = new Map();
  private cross: CrossPlace | null = null;
  private viewSerial: number = 0;
  private disposed: boolean = false;
  private resizing: ResizeObserver | null = null;
  private readonly annotations_note: () => void = (): void => { if (!this.disposed) this.hooks.measurements_changed(); };

  /**
   * Makes a stage with no views.
   *
   * @param grid - Where its views go.
   * @param hooks - What it asks of the screen.
   */
  constructor(private readonly grid: HTMLElement, private readonly hooks: StageHooks) {
    this.filler = new SliceFiller({
      image_load: async (id: string): Promise<unknown> => (await cornerstone_load()).core.imageLoader.loadAndCacheImage(id),
      landing_take: (id: string): void => { this.image_landed(id); },
      failure_take: (id: string): void => { this.image_failed(id); },
    });
  }

  /**
   * Loads the drawing library and makes the engine every view shares.
   *
   * @throws {Error} When the browser cannot draw: no WebGL, or the library did not load.
   *
   * @example
   * ```ts
   * await stage.open();
   * ```
   */
  public async stage_open(): Promise<void> {
    const libraries: Loaded = await cornerstone_load();
    if (this.disposed) return;
    this.libraries = libraries;
    const { core, tools } = libraries;
    this.engine = new core.RenderingEngine(this.name);
    const group: ToolGroup | undefined = tools.ToolGroupManager.createToolGroup(this.name);
    if (group === undefined) throw new Error('the image tools could not be made');
    this.group = group;
    group.addTool(SCROLL_TOOL);
    for (const name of Object.values(LIBRARY_TOOLS)) group.addTool(name, name === LIBRARY_TOOLS.arrow ? this.arrowConfig_make() : toolConfig_derive(name));
    const events = tools.Enums.Events;
    for (const event of [events.ANNOTATION_COMPLETED, events.ANNOTATION_MODIFIED, events.ANNOTATION_REMOVED, events.ANNOTATION_ADDED]) core.eventTarget.addEventListener(event, this.annotations_note);
    this.tool_set(this.tool);
    // Lines and words in the screen's own green and lettering, for this stage alone.
    tools.annotation.config.style.setToolGroupToolStyles(this.name, { global: {
      color: 'rgb(53, 226, 107)', colorHighlighted: 'rgb(255, 255, 255)', colorSelected: 'rgb(53, 226, 107)', colorLocked: 'rgb(53, 226, 107)',
      lineWidth: '1.5', textBoxFontFamily: 'Antonio, sans-serif', textBoxFontSize: '15px', textBoxColor: 'rgb(53, 226, 107)', textBoxColorHighlighted: 'rgb(255, 255, 255)', textBoxColorSelected: 'rgb(53, 226, 107)', textBoxLinkLineWidth: '1',
    } });
    this.resizing = new ResizeObserver((): void => { requestAnimationFrame((): void => { this.size_take(); }); });
    this.resizing.observe(this.grid);
  }

  /**
   * Shows a number of views, keeping those there are.
   *
   * @param count - How many.
   *
   * @example
   * ```ts
   * stage.views_set(4);
   * ```
   */
  public views_set(count: number): void {
    const { engine, group, libraries } = this;
    if (engine === null || group === null || libraries === null) return;
    while (this.views.length > count) {
      // The active view is kept, whichever it is: the last of the others goes.
      const gone: ReadingView | undefined = [...this.views].reverse().find((view: ReadingView): boolean => view !== this.active);
      if (gone === undefined) break;
      group.removeViewports(this.name, gone.id);
      engine.disableElement(gone.id);
      gone.root.remove();
      this.places.delete(gone);
      this.views = this.views.filter((view: ReadingView): boolean => view !== gone);
    }
    this.grid.dataset['views'] = String(count);
    while (this.views.length < count) {
      const view: ReadingView = new ReadingView(`${this.name}-${String(this.viewSerial++)}`, {
        view_activate: (pressed: ReadingView): void => { this.active_set(pressed); },
        slice_want: (scrolled: ReadingView, index: number): void => { this.active_set(scrolled); this.slice_set(scrolled, index); },
      });
      this.grid.append(view.root);
      this.views.push(view);
      engine.enableElement({ viewportId: view.id, type: libraries.core.Enums.ViewportType.STACK, element: view.pixels });
      group.addViewport(view.id, this.name);
      this.view_wire(view, libraries);
    }
    if (this.active === null) this.active_set(this.views[0] ?? null);
    this.size_take();
    this.filler_feed();
  }

  /**
   * Makes a view the one the tools act on.
   *
   * @param view - The view.
   *
   * @example
   * ```ts
   * stage.active_set(stage.views[1]);
   * ```
   */
  public active_set(view: ReadingView | null): void {
    if (view === this.active) return;
    this.active = view;
    for (const one of this.views) { one.active_show(one === view); this.marks_draw(one); }
    this.filler_feed();
    this.hooks.active_changed();
  }

  /**
   * Shows images in a view that already carries their series' name.
   *
   * @param view - The view.
   * @param ids - The images, in order.
   * @param index - The one to show.
   * @param count - How many the series has, when only some are given yet.
   *
   * @example
   * ```ts
   * await stage.images_show(view, ids, 40, ids.length);
   * ```
   */
  public async images_show(view: ReadingView, ids: string[], index: number, count: number): Promise<void> {
    const viewport: StackViewport | null = this.viewport_get(view);
    const serial: number = view.serial;
    if (viewport === null || ids.length === 0) return;
    const presented = view.ids.length > 0 && !view_isFitted(viewport) ? viewport.getViewPresentation() : null;
    const range = view.ids.length > 0 ? viewport.getProperties().voiRange : undefined;
    view.images_put(ids, index, count);
    await viewport.setStack(ids, index);
    if (this.disposed || view.serial !== serial || !this.views.includes(view)) return;
    // What the person had done to the one image already on screen stays as the rest arrive.
    if (presented === null) viewport.resetCamera();
    else viewport.setViewPresentation(presented);
    if (range_isSet(range)) viewport.setProperties({ voiRange: range });
    viewport.render();
    view.wait_show(null);
    this.place_note(view);
    this.filler_feed();
  }

  /**
   * Scrolls a view to a slice, and the views linked to it with it.
   *
   * @param view - The view.
   * @param index - The slice, from nought.
   *
   * @example
   * ```ts
   * stage.slice_set(view, 40);
   * ```
   */
  public slice_set(view: ReadingView, index: number): void {
    const viewport: StackViewport | null = this.viewport_get(view);
    if (viewport === null || index === view.index || view.ids[index] === undefined) return;
    void viewport.setImageIdIndex(index).catch((): void => { /* an image that cannot be read is said by the filler */ });
  }

  /**
   * Gives the main button, or one finger, a tool.
   *
   * @param tool - The tool.
   *
   * @example
   * ```ts
   * stage.tool_set('length');
   * ```
   */
  public tool_set(tool: ReadingTool): void {
    this.tool = tool;
    if (tool !== 'cross' && this.cross !== null) { this.cross = null; this.marks_drawAll(); }
    this.grid.dataset['tool'] = tool;
    const { group, libraries } = this;
    if (group === null || libraries === null) return;
    const bindings = libraries.tools.Enums.MouseBindings;
    for (const name of Object.values(LIBRARY_TOOLS)) group.setToolPassive(name, { removeAllBindings: true });
    // A tool that is the main button's keeps the other button that always has it.
    const main = { mouseButton: bindings.Primary };
    group.setToolActive(LIBRARY_TOOLS.zoom, { bindings: [{ mouseButton: bindings.Secondary }, ...(tool === 'zoom' ? [main] : [])] });
    group.setToolActive(LIBRARY_TOOLS.pan, { bindings: [{ mouseButton: bindings.Auxiliary }, ...(tool === 'pan' ? [main] : [])] });
    if (tool !== 'zoom' && tool !== 'pan' && tool !== 'cross') group.setToolActive(LIBRARY_TOOLS[tool], { bindings: [main] });
    group.setToolActive(SCROLL_TOOL, { bindings: [{ mouseButton: bindings.Wheel }, { numTouchPoints: 2 }] });
  }

  /**
   * Links the views' scrolling, from where each stands now, or parts them.
   *
   * @param on - Whether they scroll together.
   *
   * @example
   * ```ts
   * stage.link_set(true);
   * ```
   */
  public link_set(on: boolean): void {
    this.linked = on;
    this.places.clear();
    if (on) for (const view of this.views) this.place_note(view);
  }

  /**
   * Turns the active view a quarter to the right.
   *
   * @example
   * ```ts
   * stage.turn();
   * ```
   */
  public image_turn(): void {
    this.active_change((viewport: StackViewport): void => { viewport.setViewPresentation({ rotation: ((viewport.getViewPresentation().rotation ?? 0) + 90) % 360 }); });
  }

  /**
   * Mirrors the active view, left for right.
   *
   * @example
   * ```ts
   * stage.mirror();
   * ```
   */
  public image_mirror(): void {
    this.active_change((viewport: StackViewport): void => { viewport.setViewPresentation({ flipHorizontal: viewport.getViewPresentation().flipHorizontal !== true }); });
  }

  /**
   * Makes the active view's black white, or back.
   *
   * @example
   * ```ts
   * stage.invert();
   * ```
   */
  public image_invert(): void {
    this.active_change((viewport: StackViewport): void => { viewport.setProperties({ invert: viewport.getProperties().invert !== true }); });
  }

  /**
   * Gives the active view a range of values.
   *
   * @param lower - What is drawn black.
   * @param upper - What is drawn white.
   *
   * @example
   * ```ts
   * stage.window_set(-1350, 150);
   * ```
   */
  public window_set(lower: number, upper: number): void {
    this.active_change((viewport: StackViewport): void => { viewport.setProperties({ voiRange: { lower, upper } }); });
  }

  /**
   * Puts the active view back as it opened: its range of values, size, place and turn. Measurements stay.
   *
   * @example
   * ```ts
   * stage.reset();
   * ```
   */
  public image_reset(): void {
    this.active_change((viewport: StackViewport): void => {
      viewport.resetProperties();
      viewport.setViewPresentation({ rotation: 0, flipHorizontal: false, flipVertical: false });
      viewport.resetCamera();
    });
  }

  /**
   * The active view as a picture, with what is drawn on it.
   *
   * @returns The picture, or null when no image is on screen.
   *
   * @example
   * ```ts
   * const picture: Blob | null = await stage.picture_take();
   * ```
   */
  public async picture_take(): Promise<Blob | null> {
    const view: ReadingView | null = this.active;
    const viewport: StackViewport | null = view === null ? null : this.viewport_get(view);
    if (view === null || viewport === null || !view.picture_isShown()) return null;
    const drawn: HTMLCanvasElement = viewport.getCanvas();
    const canvas: HTMLCanvasElement = document.createElement('canvas');
    canvas.width = drawn.width;
    canvas.height = drawn.height;
    const pen: CanvasRenderingContext2D | null = canvas.getContext('2d');
    pen?.drawImage(drawn, 0, 0);
    const layer: SVGElement | null = view.pixels.querySelector<SVGElement>('svg');
    if (pen !== null && layer !== null) {
      const copy: SVGElement = layer.cloneNode(true) as SVGElement;
      copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      copy.setAttribute('width', String(view.pixels.clientWidth));
      copy.setAttribute('height', String(view.pixels.clientHeight));
      const image: HTMLImageElement = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
      try {
        await image.decode();
        pen.drawImage(image, 0, 0, canvas.width, canvas.height);
      } catch {
        // The image alone is still worth having.
      }
    }
    return new Promise<Blob | null>((resolve): void => { canvas.toBlob(resolve, 'image/png'); });
  }

  /**
   * The measurements drawn on the images of some series.
   *
   * @param ids - The images.
   * @returns The measurements, in the order they were drawn.
   *
   * @example
   * ```ts
   * const found: Measurement[] = stage.measurements_list(known);
   * ```
   */
  public measurements_list(ids: ReadonlySet<string>): Measurement[] {
    if (this.libraries === null) return [];
    return this.libraries.tools.annotation.state.getAllAnnotations()
      .map((annotation: unknown): Measurement | null => measurement_read(annotation))
      .filter((one: Measurement | null): one is Measurement => one !== null && ids.has(one.imageId));
  }

  /**
   * Removes a measurement.
   *
   * @param id - Its id.
   *
   * @example
   * ```ts
   * stage.measurement_remove(measurement.id);
   * ```
   */
  public measurement_remove(id: string): void {
    this.libraries?.tools.annotation.state.removeAnnotation(id);
    this.engine?.render();
    this.hooks.measurements_changed();
  }

  /**
   * Draws every view again.
   *
   * @example
   * ```ts
   * stage.render();
   * ```
   */
  public views_render(): void {
    this.engine?.render();
  }

  /**
   * The drawing library and the engine, for what reads and writes measurement files.
   *
   * @returns Both, or null before the stage is open.
   *
   * @example
   * ```ts
   * const parts = stage.parts_get();
   * ```
   */
  public parts_get(): StageParts | null {
    return this.libraries === null || this.engine === null ? null : { libraries: this.libraries, engine: this.engine };
  }

  /**
   * How many of a view's images are here, and how many were given up.
   *
   * @param view - The view.
   * @returns Both counts.
   *
   * @example
   * ```ts
   * const { here } = stage.images_count(view);
   * ```
   */
  public images_count(view: ReadingView): ImagesCount {
    return { here: this.filler.here_count(view.ids), given: this.filler.given_count(view.ids) };
  }

  /**
   * Lets everything go. Measurements stay with the page, so a study opened again still has them.
   *
   * @example
   * ```ts
   * stage.dispose();
   * ```
   */
  public stage_dispose(): void {
    this.disposed = true;
    this.filler.filler_stop();
    this.resizing?.disconnect();
    if (this.libraries !== null) {
      const { core, tools } = this.libraries;
      const events = tools.Enums.Events;
      for (const event of [events.ANNOTATION_COMPLETED, events.ANNOTATION_MODIFIED, events.ANNOTATION_REMOVED, events.ANNOTATION_ADDED]) core.eventTarget.removeEventListener(event, this.annotations_note);
      tools.ToolGroupManager.destroyToolGroup(this.name);
    }
    const contexts: GlContext[] = cornerstoneContexts_find(this.engine);
    this.engine?.destroy();
    glContexts_lose(contexts);
    this.engine = null;
    this.group = null;
    this.views = [];
    this.active = null;
  }

  /**
   * Takes the grid's new size: an image the person has not zoomed or moved fills its view again, any other keeps its size.
   */
  private size_take(): void {
    const { engine } = this;
    if (engine === null || this.disposed) return;
    const fitted: StackViewport[] = this.views.filter((view: ReadingView): boolean => view.ids.length > 0)
      .map((view: ReadingView): StackViewport | null => this.viewport_get(view))
      .filter((viewport: StackViewport | null): viewport is StackViewport => viewport !== null && view_isFitted(viewport));
    engine.resize(true, true);
    for (const viewport of fitted) viewport.resetCamera();
    engine.render();
  }

  /**
   * How the arrow asks for its words: with the screen's own field, not the browser's dialog.
   *
   * @returns The tool's configuration.
   */
  private arrowConfig_make(): Record<string, unknown> {
    const words_take = (take: (words: string) => void): void => { void this.hooks.words_ask().then(take); };
    return {
      getTextCallback: words_take,
      changeTextCallback: (_annotation: unknown, _event: unknown, take: (words: string) => void): void => { words_take(take); },
    };
  }

  /**
   * A view's stack of images in the drawing library.
   *
   * @param view - The view.
   * @returns The library's viewport, or null when it is gone.
   */
  private viewport_get(view: ReadingView): StackViewport | null {
    if (this.engine === null || !this.views.includes(view)) return null;
    return this.engine.getViewport(view.id) ?? null;
  }

  /**
   * Changes the active view, and draws it.
   *
   * @param change - The change.
   */
  private active_change(change: (viewport: StackViewport) => void): void {
    const viewport: StackViewport | null = this.active === null ? null : this.viewport_get(this.active);
    if (viewport === null || this.active?.ids.length === 0) return;
    change(viewport);
    viewport.render();
  }

  /**
   * Hears what the drawing library says of a view.
   *
   * @param view - The view.
   * @param libraries - The libraries.
   */
  private view_wire(view: ReadingView, libraries: Loaded): void {
    const { core } = libraries;
    const events = core.Enums.Events;
    view.pixels.addEventListener(events.STACK_NEW_IMAGE, (event: Event): void => {
      const { imageId }: NewImage = (event as CustomEvent<NewImage>).detail;
      const index: number = view.ids.indexOf(imageId);
      if (index < 0) return;
      view.landed = true;
      view.index = index;
      this.filler.landed_note(imageId);
      this.plane_read(view, index);
      view.slice_show();
      if (view === this.active) this.others_follow(view);
      this.filler_feed();
      this.marks_drawAll();
    });
    view.pixels.addEventListener(events.VOI_MODIFIED, (event: Event): void => {
      const { range }: NewWindow = (event as CustomEvent<NewWindow>).detail;
      const window = core.utilities.windowLevel.toWindowLevel(range.lower, range.upper);
      view.window_say(`W: ${String(Math.round(window.windowWidth))}  L: ${String(Math.round(window.windowCenter))}`);
    });
    view.pixels.addEventListener(events.IMAGE_RENDERED, (): void => {
      if (view.landed) view.picture_show(true);
      this.marks_draw(view);
    });
    const cross_take = (event: PointerEvent): void => {
      if (this.tool !== 'cross' || (event.type === 'pointermove' && (event.buttons & 1) === 0) || (event.type === 'pointerdown' && event.button !== 0)) return;
      const box: DOMRect = view.pixels.getBoundingClientRect();
      this.cross_set(view, event.clientX - box.left, event.clientY - box.top);
    };
    view.pixels.addEventListener('pointerdown', cross_take);
    view.pixels.addEventListener('pointermove', cross_take);
    view.pixels.addEventListener('contextmenu', (event: Event): void => { event.preventDefault(); });
  }

  /**
   * Reads where a slice lies, once its file is here.
   *
   * @param view - The view.
   * @param index - The slice.
   */
  private plane_read(view: ReadingView, index: number): void {
    if (this.libraries === null || view.planes.has(index)) return;
    const plane: SlicePlane | null = slicePlane_read(this.libraries.core.metaData.get('imagePlaneModule', view.ids[index] ?? ''));
    if (plane !== null) view.planes.set(index, plane);
  }

  /**
   * An image is here: its place is read, and its view says how far it has come.
   *
   * @param id - The image.
   */
  private image_landed(id: string): void {
    if (this.disposed) return;
    for (const view of this.views) {
      const index: number = view.ids.indexOf(id);
      if (index < 0) continue;
      this.plane_read(view, index);
      view.loaded_show(this.filler.here_count(view.ids) / view.ids.length);
    }
    this.hooks.images_changed();
  }

  /**
   * An image was given up: its view says how many it lacks.
   *
   * @param id - The image.
   */
  private image_failed(id: string): void {
    if (this.disposed) return;
    for (const view of this.views) {
      if (!view.ids.includes(id)) continue;
      view.wait_show(null);
      view.fault_say(`${String(this.filler.given_count(view.ids))} OF ${String(view.ids.length)} IMAGES COULD NOT BE READ`);
    }
    this.hooks.images_changed();
  }

  /** Says what is to be fetched, the active view's first. */
  private filler_feed(): void {
    const ordered: ReadingView[] = [...this.views].sort((a: ReadingView, b: ReadingView): number => Number(b === this.active) - Number(a === this.active));
    for (const view of ordered) view.loaded_show(view.ids.length === 0 ? 1 : this.filler.here_count(view.ids) / view.ids.length);
    this.filler.lists_set(ordered.filter((view: ReadingView): boolean => view.ids.length > 0).map((view: ReadingView) => ({ ids: view.ids, at: view.index })));
  }

  /**
   * Notes where a view stands, for scrolling that is linked from there.
   *
   * @param view - The view.
   */
  private place_note(view: ReadingView): void {
    if (!this.linked) return;
    // A view that changes series joins from where it is now, and so do the rest: what they shared was with the old one.
    for (const one of this.views) this.places.set(one, { index: one.index, plane: one.planes.get(one.index) ?? null });
    if (this.active !== null && view !== this.active) this.others_follow(this.active);
  }

  /**
   * Scrolls the other views to where the active one went. Slices of one
   * scan session go to the same place in the patient. Slices of two go as
   * far as the active view went from where both stood when they were linked.
   *
   * @param active - The active view.
   */
  private others_follow(active: ReadingView): void {
    const from: LinkPlace | undefined = this.places.get(active);
    if (!this.linked || from === undefined) return;
    for (const view of this.views) {
      const place: LinkPlace | undefined = this.places.get(view);
      if (view === active || place === undefined || view.ids.length < 2) continue;
      const found: number | null = this.follow_find(active, from, view, place);
      if (found !== null) this.slice_set(view, found);
    }
  }

  /**
   * Where a linked view goes.
   *
   * @param active - The active view.
   * @param from - Where the active view stood when they were linked.
   * @param view - The view that follows.
   * @param place - Where it stood then.
   * @returns The slice, or null when it stays: its slices lie another way.
   */
  private follow_find(active: ReadingView, from: LinkPlace, view: ReadingView, place: LinkPlace): number | null {
    const plane: SlicePlane | undefined = active.planes.get(active.index);
    const own: SlicePlane | undefined = view.planes.get(view.index) ?? place.plane ?? undefined;
    if (plane === undefined || own === undefined) return Math.max(0, Math.min(view.ids.length - 1, place.index + active.index - from.index));
    if (!planes_areParallel(plane, own)) return null;
    const normal: Vector = normal_get(plane);
    const here: number = distance_get(plane.origin, normal);
    const apart: number = plane.frame === own.frame || from.plane === null || place.plane === null ? 0 : distance_get(place.plane.origin, normal) - distance_get(from.plane.origin, normal);
    return this.sliceAt_find(view, normal, here + apart);
  }

  /**
   * The slice of a view nearest to a distance.
   *
   * @param view - The view.
   * @param normal - The direction the distance is along.
   * @param wanted - The distance.
   * @returns The slice, or null when none of the view's places is known.
   */
  private sliceAt_find(view: ReadingView, normal: Vector, wanted: number): number | null {
    return slice_find(new Map([...view.planes].map(([index, plane]): [number, number] => [index, distance_get(plane.origin, normal)])), view.ids.length, wanted);
  }

  /**
   * Puts the crosshair on a place, and scrolls every other view of the same scan session to it.
   *
   * @param view - The view that was pressed.
   * @param x - How far across it.
   * @param y - How far down.
   */
  private cross_set(view: ReadingView, x: number, y: number): void {
    const viewport: StackViewport | null = this.viewport_get(view);
    const plane: SlicePlane | undefined = view.planes.get(view.index);
    if (viewport === null || plane === undefined) return;
    const world = viewport.canvasToWorld([x, y]);
    const at: Vector = [world[0], world[1], world[2]];
    this.cross = { at, frame: plane.frame };
    for (const other of this.views) {
      const own: SlicePlane | undefined = other.planes.get(other.index);
      if (other === view || own === undefined || own.frame !== plane.frame) continue;
      const normal: Vector = normal_get(own);
      const found: number | null = this.sliceAt_find(other, normal, distance_get(at, normal));
      if (found !== null) this.slice_set(other, found);
    }
    this.marks_drawAll();
  }

  /** Draws every view's lines and letters. */
  private marks_drawAll(): void {
    for (const view of this.views) this.marks_draw(view);
  }

  /**
   * Draws a view's letters, the line the active slice makes across it, and the crosshair.
   *
   * @param view - The view.
   */
  private marks_draw(view: ReadingView): void {
    const viewport: StackViewport | null = this.viewport_get(view);
    const plane: SlicePlane | undefined = view.planes.get(view.index);
    if (viewport === null || plane === undefined) {
      view.marks.replaceChildren();
      view.edges_say({ top: '', left: '' });
      return;
    }
    // Read off the view itself, so a turned or mirrored image is lettered as it is seen.
    const corner = viewport.canvasToWorld([0, 0]);
    const way_say = (x: number, y: number): string => { const far = viewport.canvasToWorld([x, y]); return facing_say([corner[0] - far[0], corner[1] - far[1], corner[2] - far[2]]); };
    view.edges_say({ top: way_say(0, 100), left: way_say(100, 0) });
    const point_get = (place: Vector): readonly [number, number] => { const at = viewport.worldToCanvas([place[0], place[1], place[2]]); return [at[0], at[1]]; };
    const lines: SVGLineElement[] = [];
    const source: SlicePlane | undefined = this.active === null || this.active === view ? undefined : this.active.planes.get(this.active.index);
    if (source !== undefined && source.frame !== '' && source.frame === plane.frame) {
      const line: [Vector, Vector] | null = planeCross_find(source, plane);
      if (line !== null) lines.push(line_make(point_get(line[0]), point_get(line[1]), 'rd-line'));
    }
    if (this.cross !== null && this.cross.frame === plane.frame) lines.push(...this.cross_make(view, plane, this.cross.at, point_get));
    view.marks.replaceChildren(...lines);
  }

  /**
   * The crosshair's two lines, on the slice it lies in.
   *
   * @param view - The view.
   * @param plane - The slice it shows.
   * @param at - The crosshair's place.
   * @param placing - Where a place is on the view.
   * @returns The lines; none when the place is on another slice.
   */
  private cross_make(view: ReadingView, plane: SlicePlane, at: Vector, placing: (place: Vector) => readonly [number, number]): SVGLineElement[] {
    const normal: Vector = normal_get(plane);
    const nearest: number | null = this.sliceAt_find(view, normal, distance_get(at, normal));
    if (nearest !== view.index) return [];
    const [x, y]: readonly [number, number] = placing(at);
    return [line_make([x, 0], [x, view.pixels.clientHeight], 'rd-cross'), line_make([0, y], [view.pixels.clientWidth, y], 'rd-cross')];
  }
}

/**
 * Whether the drawing library gave a range. It holds null while an image is
 * on its way, which its own type does not say.
 *
 * @param range - What it gave.
 * @returns True when there is one.
 */
function range_isSet(range: GreyRange | null | undefined): range is GreyRange {
  return range !== null && range !== undefined;
}

/**
 * Whether an image stands as it opened: neither zoomed nor moved.
 *
 * @param viewport - The view's stack.
 * @returns True when it does, and when it has no image to ask.
 */
function view_isFitted(viewport: StackViewport): boolean {
  if (viewport.getImageIds().length === 0) return true;
  const { zoom = 1, pan = [0, 0], rotation = 0, flipHorizontal = false } = viewport.getViewPresentation();
  return Math.abs(zoom - 1) < 0.01 && Math.hypot(pan[0], pan[1]) < 0.01 && rotation === 0 && !flipHorizontal;
}

/**
 * A line on a view.
 *
 * @param from - One end.
 * @param to - The other.
 * @param className - Its class.
 * @returns The line.
 */
function line_make(from: readonly [number, number], to: readonly [number, number], className: string): SVGLineElement {
  const line: SVGLineElement = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  line.setAttribute('class', className);
  line.setAttribute('x1', String(from[0]));
  line.setAttribute('y1', String(from[1]));
  line.setAttribute('x2', String(to[0]));
  line.setAttribute('y2', String(to[1]));
  return line;
}

export type { ShownSeries };
