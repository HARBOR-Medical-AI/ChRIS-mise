/**
 * @file The annotations of the image pane: the measurements drawn on a series, written out as a DICOM SR by their slices' SOP instances, and an SR read back onto the slices it names. Built and held by the engine; reached through its face.
 *
 * Key components:
 * `CornerstoneAnnotations`: the SR written and read back.
 *
 * Typical usage:
 * ```ts
 * const blob: Blob | null = await this.annotations.annotations_export();
 * ```
 *
 * Dependencies: the engine's face (`EngineFace`), Cornerstone (cornerstoneLoad.ts).
 *
 * @module
 */
import type { EngineFace } from './cornerstoneFace.js';
import { frameNumber_get } from './cornerstoneMetadata.js';

/** A measurement annotation metadata block decoded by the SR adapter. */
interface DecodedAnnotationMetadata {
  /** The referenced slice image id, when present in the series. */
  referencedImageId?: string;
}

/**
 * What an annotation measured.
 *
 * @example
 * ```ts
 * const data: MeasuredData = { cachedStats: {} };
 * ```
 */
interface MeasuredData {
  /** The figures, by image. */
  cachedStats?: Record<string, Record<string, unknown>>;
}

/**
 * Which tool drew an annotation, and where.
 *
 * @example
 * ```ts
 * const { toolName }: DrawnMetadata = drawn.metadata;
 * ```
 */
interface DrawnMetadata {
  /** The image it is on. */
  referencedImageId?: string;
  /** The tool. */
  toolName: string;
}

/**
 * What one tool drew on one image, as the report's writer wants it.
 *
 * @example
 * ```ts
 * const drawn: ToolDrawings = { data: [] };
 * ```
 */
interface ToolDrawings {
  /** The annotations. */
  data: unknown[];
}

/**
 * An annotation drawn on an image.
 *
 * @example
 * ```ts
 * const drawn: DrawnAnnotation[] = tools.annotation.state.getAllAnnotations();
 * ```
 */
interface DrawnAnnotation {
  /** The tool and the image. */
  metadata: DrawnMetadata;
  /** What it measured. */
  data?: MeasuredData;
}

/** A measurement annotation decoded by the SR adapter. */
interface DecodedAnnotation {
  /** The annotation's slice metadata. */
  metadata: DecodedAnnotationMetadata;
  /** What was measured, by image. */
  data?: MeasuredData;
  /** True has the tool measure again when it next draws it. */
  invalidated?: boolean;
}

/** A measurement entry in a decoded SR tool-state group. */
interface DecodedMeasurement {
  /** The measurement annotation. */
  annotation: DecodedAnnotation;
}

/**
 * Whether a measurement is in pixels: its image gives no scale. The report's writer calls every length millimetres, so
 * such a one written there would be a false measurement.
 *
 * @param stats - What was measured, by image.
 * @returns True when it is.
 */
function measured_isInPixels(stats: Record<string, Record<string, unknown>> | undefined): boolean {
  return Object.values(stats ?? {}).some((found: Record<string, unknown>): boolean =>
    [found['unit'], found['areaUnit']].some((unit: unknown): boolean => typeof unit === 'string' && unit.startsWith('px')));
}

/**
 * Gives an area read from a report its unit, which the reader drops, and has the tool measure it again when it is drawn.
 *
 * @param annotation - The measurement, changed in place.
 */
function areaUnit_restore(annotation: DecodedAnnotation): void {
  for (const found of Object.values(annotation.data?.cachedStats ?? {})) {
    if (typeof found['area'] !== 'number' || typeof found['areaUnit'] === 'string') continue;
    found['areaUnit'] = 'mm²';
    annotation.invalidated = true;
  }
}

/**
 * The image pane's annotations: written out as DICOM SR, read back onto their slices.
 *
 * @example
 * ```ts
 * private readonly annotations: CornerstoneAnnotations = new CornerstoneAnnotations(this.face);
 * ```
 */
export class CornerstoneAnnotations {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: EngineFace) {}

  /** How many measurements the last report left out, for being in pixels. */
  public leftOut: number = 0;

  public async annotations_export(): Promise<Blob | null> {
    if (this.face.libraries === null) return null;
    const { tools, core } = this.face.libraries;
    const annotations = tools.annotation.state.getAllAnnotations();
    if (annotations.length === 0) return null;
    // The adapter wants annotations grouped by image id, then by tool, each
    // tool's list under `data`; a group in any other shape is dropped
    // without a word, which is how an empty report once went to disk.
    const toolState: Record<string, Record<string, ToolDrawings>> = {};
    this.leftOut = 0;
    for (const entry of annotations as DrawnAnnotation[]) {
      const imageId: string = entry.metadata.referencedImageId ?? '';
      if (!this.face.pathByImageId.has(imageId)) continue;
      if (measured_isInPixels(entry.data?.cachedStats)) {
        this.leftOut++;
        continue;
      }
      const byTool: Record<string, ToolDrawings> = (toolState[imageId] ??= {});
      (byTool[entry.metadata.toolName] ??= { data: [] }).data.push(entry);
    }
    if (this.leftOut > 0) this.face.host.note(`image: ${String(this.leftOut)} measured in pixels, left out of the report: the image gives no scale, and a report holds millimetres`);
    if (Object.keys(toolState).length === 0) return null;
    const { adaptersSR } = await import('@cornerstonejs/adapters');
    const report = adaptersSR.Cornerstone3D.MeasurementReport.generateReport(toolState, core.metaData, {}) as { dataset: Record<string, unknown> };
    // dcmjs's writer reaches for Node's Buffer; the browser gets the polyfill.
    if ((globalThis as { Buffer?: unknown }).Buffer === undefined) {
      (globalThis as { Buffer?: unknown }).Buffer = (await import('buffer')).Buffer;
    }
    const dcmjs = (await import('dcmjs')).default;
    return dcmjs.data.datasetToBlob(report.dataset);
  }

  /**
   * Collects every image id in `imageIdBySop` referenced anywhere inside a
   * naturalized `ContentSequence` tree.
   *
   * @param node - A sequence array, item record, or primitive from the dataset.
   * @param imageIdBySop - Lookup from `<SOPInstanceUID>:<frame>` to `imageId`.
   * @param referenced - Accumulator of referenced image ids.
   */
  private referencedImages_collect(
    node: unknown,
    imageIdBySop: Readonly<Record<string, string>>,
    referenced: Set<string>,
  ): void {
    if (Array.isArray(node)) {
      for (const item of node) this.referencedImages_collect(item, imageIdBySop, referenced);
      return;
    }
    if (node === null || typeof node !== 'object') return;
    const record: Record<string, unknown> = node as Record<string, unknown>;
    const named: Record<string, unknown> | undefined = record['ReferencedSOPSequence'] as Record<string, unknown> | undefined;
    const sop: unknown = named?.['ReferencedSOPInstanceUID'];
    const key: string = `${String(sop)}:${String(Number(named?.['ReferencedFrameNumber'] ?? 1))}`;
    const mapped: string | undefined = typeof sop === 'string' && Object.hasOwn(imageIdBySop, key) ? imageIdBySop[key] : undefined;
    if (mapped !== undefined) referenced.add(mapped);
    for (const value of Object.values(record)) {
      if (typeof value === 'object') this.referencedImages_collect(value, imageIdBySop, referenced);
    }
  }

  /**
   * Places the decoded tool measurements onto the viewport element and invokes
   * `onPlaced` as each measurement lands.
   *
   * @param toolState - The adapter's tool state by tool type.
   * @param tools - Cornerstone's tools library.
   * @param onPlaced - Called after each measurement is added to the annotation state.
   */
  private toolState_place(
    toolState: Readonly<Record<string, ReadonlyArray<DecodedMeasurement>>>,
    tools: NonNullable<EngineFace['libraries']>['tools'],
    onPlaced: () => void,
  ): void {
    const element: HTMLDivElement | undefined = this.face.field?.querySelector<HTMLDivElement>('.image-viewport') ?? undefined;
    const held: string[] = [];
    let placed: number = 0;
    for (const [toolType, measurements] of Object.entries(toolState)) {
      held.push(`${toolType}×${String(measurements.length)}`);
      for (const measurement of measurements) {
        if (measurement.annotation.metadata.referencedImageId === undefined) {
          this.face.host.note(`image: a ${toolType} in the report references a slice not in this series`);
          continue;
        }
        if (element !== undefined) {
          areaUnit_restore(measurement.annotation);
          tools.annotation.state.addAnnotation(measurement.annotation as never, element);
          onPlaced();
          placed++;
        }
      }
    }
    if (placed === 0) {
      this.face.host.note(`image: the report holds ${held.length === 0 ? 'no measurement group this build reads' : held.join(', ')}`);
    }
  }

  /**
   * Reads a TID 1500 report's measurements onto the field. Each referenced
   * slice is loaded first, since the adapter needs its plane; what it
   * cannot place (a tool this build lacks, a slice not in this series) it
   * skips, and the count says how many landed.
   *
   * @example
   * ```ts
   * const count: number = await engine.annotations_import(await response.arrayBuffer());
   * ```
   */
  public async annotations_import(bytes: ArrayBuffer): Promise<number> {
    if (this.face.libraries === null || this.face.renderingEngine === null) return 0;
    const { core, tools } = this.face.libraries;
    const dcmjs = (await import('dcmjs')).default;
    const { adaptersSR } = await import('@cornerstonejs/adapters');
    let dataset: Record<string, unknown>;
    try {
      dataset = dcmjs.data.DicomMetaDictionary.naturalizeDataset(dcmjs.data.DicomMessage.readFile(bytes, { ignoreErrors: true }).dict);
    } catch (error: unknown) {
      this.face.host.note(`image: annotation file could not be read: ${error instanceof Error ? error.message : String(error)}`);
      return 0;
    }
    // dcmjs reads a one-item sequence back as a one-item array; the adapter
    // reads the template sequence as an object.
    const template: unknown = dataset['ContentTemplateSequence'];
    if (Array.isArray(template)) dataset['ContentTemplateSequence'] = template[0];
    // The adapter finds images by `<SOPInstanceUID>:<frame>`; mise names them.
    const imageIdBySop: Record<string, string> = {};
    for (const [imageId, sop] of this.face.metadata.sopByImageId) {
      const frame: number = frameNumber_get(imageId);
      imageIdBySop[`${sop}:${String(frame)}`] = imageId;
      if (frame === 1) imageIdBySop[`${sop}:undefined`] = imageId;
    }
    const referenced: Set<string> = new Set<string>();
    this.referencedImages_collect(dataset['ContentSequence'], imageIdBySop, referenced);
    await Promise.all([...referenced].map((imageId: string): Promise<unknown> => core.imageLoader.loadAndCacheImage(imageId).catch((): null => null)));
    let placed: number = 0;
    try {
      const toolState = adaptersSR.Cornerstone3D.MeasurementReport.generateToolState(dataset, imageIdBySop, core.metaData, {}) as Record<string, Array<{ annotation: { metadata: { referencedImageId?: string } } }>>;
      this.toolState_place(toolState, tools, (): void => { placed++; });
    } catch (error: unknown) {
      this.face.host.note(`image: annotation file could not be placed: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (placed > 0) this.face.renderingEngine.render();
    return placed;
  }
}
