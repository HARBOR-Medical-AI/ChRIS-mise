/**
 * @file Cornerstone3D for the image pane, loaded once per page and only when an image pane asks: the three libraries,
 * the image loader's requests kept by their file so a stop can abandon them, and the tools by name with their
 * configuration.
 *
 * Key components:
 * - `cornerstone_load`: the libraries, loaded and set up once.
 * - `request_abort`: a slice's request abandoned.
 * - `TOOL_NAMES`, `toolConfig_derive`: the tools by name, and how each is set up.
 *
 * Typical usage:
 * ```ts
 * this.libraries = await cornerstone_load();
 * ```
 *
 * Dependencies: `@cornerstonejs/core`, `@cornerstonejs/tools`, `@cornerstonejs/dicom-image-loader`.
 *
 * @module
 */
import type { ImageColormap, ImageTool } from './engine.js';

/** How long one slice may take to arrive before it counts as refused. */
export const SLICE_TIMEOUT_MS: number = 30_000;

export type Cornerstone = typeof import('@cornerstonejs/core');
export type CornerstoneTools = typeof import('@cornerstonejs/tools');
export type DicomLoader = typeof import('@cornerstonejs/dicom-image-loader');

/**
 * The three libraries, loaded once per page, only when an image pane asks.
 *
 * @example
 * ```ts
 * let loaded: Promise<Loaded> | null = null;
 * ```
 */
export interface Loaded {
  core: Cornerstone;
  tools: CornerstoneTools;
  loader: DicomLoader;
}

let loaded: Promise<Loaded> | null = null;

/** The request each slice file is arriving on, by its URL, so a stop can abandon it. */
const requestByUrl: Map<string, XMLHttpRequest> = new Map<string, XMLHttpRequest>();

/**
 * The URL a slice's bytes arrive from: the image id without its scheme and
 * frame, since every frame of one file rides one request.
 *
 * @param imageId - The `wadouri:` image id.
 * @returns The key its request is kept under.
 */
function requestUrl_derive(imageId: string): string {
  return imageId.replace(/^wadouri:/, '').replace(/&frame=\d+$/, '');
}

/**
 * Keeps a slice's request while it is on the wire.
 *
 * @param xhr - The loader's request.
 * @param imageId - The slice it fetches.
 */
function request_keep(xhr: XMLHttpRequest, imageId: string): void {
  const url: string = requestUrl_derive(imageId);
  requestByUrl.set(url, xhr);
  xhr.addEventListener('loadend', (): void => {
    if (requestByUrl.get(url) === xhr) requestByUrl.delete(url);
  });
}

/**
 * Loads and initialises Cornerstone3D once for the page.
 *
 * @example
 * ```ts
 * this.libraries = await cornerstone_load();
 * ```
 */
export function cornerstone_load(): Promise<Loaded> {
  if (loaded === null) {
    loaded = (async (): Promise<Loaded> => {
      const [core, tools, loader] = await Promise.all([
        import('@cornerstonejs/core'),
        import('@cornerstonejs/tools'),
        import('@cornerstonejs/dicom-image-loader'),
      ]);
      await core.init();
      // A slice that never answers must still end: on a weak cell signal a
      // request can stall rather than fail, and a stalled slice held its
      // loader for good. Past the timeout it is refused, and asked again.
      loader.init({
        maxWebWorkers: 2,
        beforeSend: async (xhr: XMLHttpRequest, imageId: string): Promise<Record<string, string>> => {
          xhr.timeout = SLICE_TIMEOUT_MS;
          request_keep(xhr, imageId);
          return {};
        },
      });
      tools.init();
      for (const tool of [
        tools.StackScrollTool,
        tools.WindowLevelTool,
        tools.ZoomTool,
        tools.PanTool,
        tools.LengthTool,
        tools.AngleTool,
        tools.ProbeTool,
        tools.CrosshairsTool,
        tools.TrackballRotateTool,
        tools.EllipticalROITool,
        tools.PlanarFreehandROITool,
        tools.ArrowAnnotateTool,
        tools.CobbAngleTool,
      ]) {
        tools.addTool(tool);
      }
      return { core, tools, loader };
    })();
  }
  return loaded;
}

/** Cornerstone's own names for the pane's colormaps (vtk.js colour maps). */
export const COLORMAP_NAMES: Readonly<Record<ImageColormap, string>> = {
  gray: 'Grayscale',
  hot: 'Black-Body Radiation',
  jet: 'jet',
  cool: 'Cool to Warm',
};

/** Which library tool each pane tool names. */
export const TOOL_NAMES: Readonly<Record<ImageTool, string>> = {
  wl: 'WindowLevel',
  zoom: 'Zoom',
  pan: 'Pan',
  length: 'Length',
  angle: 'Angle',
  probe: 'Probe',
};


/**
 * How a frame tool is configured when it joins a tool group. ZOOM zooms and
 * nothing else: the library's zoom, by default, pinches to zoom on touch and
 * pans on a one-finger drag — so on a phone the ZOOM block panned — and pans
 * on a pinch too. A one-finger drag now zooms, as a mouse drag does.
 *
 * @param name - The tool's name.
 * @returns Its configuration, or undefined for the library's own.
 *
 * @example
 * ```ts
 * for (const name of Object.values(TOOL_NAMES)) group.addTool(name, toolConfig_derive(name));
 * ```
 */
export function toolConfig_derive(name: string): Record<string, unknown> | undefined {
  if (name === TOOL_NAMES.zoom) return { pinchToZoom: false, pan: false };
  return undefined;
}

/**
 * Abandons the request a slice's file is arriving on, when one is.
 *
 * @param imageId - The slice's image id.
 *
 * @example
 * ```ts
 * for (const imageId of this.inFlight) request_abort(imageId);
 * ```
 */
export function request_abort(imageId: string): void {
  requestByUrl.get(requestUrl_derive(imageId))?.abort();
}
