/**
 * @file A series' measurements as a DICOM report among the person's own files: written by SAVE, and read back when the
 * series is opened.
 *
 * Key components:
 * - `SeriesReports`: writes and reads them.
 *
 * Typical usage:
 * ```ts
 * const said: string = await reports.save([{ shown, paths }]);
 * ```
 *
 * Dependencies: the image pane's reader and writer of these reports (`../image/cornerstoneAnnotations.ts`).
 *
 * @module
 */
import type { DicomSeriesModel } from '@fnndsc/menu';

import type { ReadingStage } from './stage.js';
import type { ShownSeries } from './view.js';
import { CornerstoneAnnotations } from '../image/cornerstoneAnnotations.js';
import type { EngineFace } from '../image/cornerstoneFace.js';
import type { Loaded } from '../image/cornerstoneLoad.js';
import { CornerstoneMetadata } from '../image/cornerstoneMetadata.js';

/**
 * A series and its images.
 *
 * @example
 * ```ts
 * const held: SeriesImages = { shown, paths: new Map([[imageId, path]]) };
 * ```
 */
export interface SeriesImages {
  /** The series. */
  shown: ShownSeries;
  /** The file of each of its images, by image id. */
  paths: Map<string, string>;
}

/**
 * What the reports need of the screen.
 *
 * @example
 * ```ts
 * const reports: SeriesReports = new SeriesReports(stage, hooks);
 * ```
 */
export interface ReportHooks {
  /** The person's home folder, or null when it is not known. */
  home_get: () => string | null;
  /** The address that serves a file. */
  url_resolve: (path: string) => string;
  /** Writes a file; answers the status. */
  file_put: (path: string, body: Blob) => Promise<number>;
  /** Writes a line on the console. */
  line_note: (line: string) => void;
}

/**
 * Writes and reads the reports.
 *
 * @example
 * ```ts
 * const reports: SeriesReports = new SeriesReports(stage, hooks);
 * ```
 */
export class SeriesReports {
  /**
   * Makes the writer and reader.
   *
   * @param stage - The images.
   * @param hooks - What it needs of the screen.
   */
  constructor(private readonly stage: ReadingStage, private readonly hooks: ReportHooks) {}

  /**
   * Saves the measurements on some series, one file for each.
   *
   * @param series - The series that have any.
   * @returns What to say of it.
   *
   * @example
   * ```ts
   * panel.said = await reports.save(measured);
   * ```
   */
  public async reports_save(series: ReadonlyArray<SeriesImages>): Promise<string> {
    if (this.hooks.home_get() === null) return 'NOT SAVED · YOUR HOME FOLDER IS NOT KNOWN YET';
    let saved: number = 0;
    let leftOut: number = 0;
    for (const one of series) {
      const target: string | null = this.path_get(one.shown);
      if (target === null) continue;
      try {
        const report: Blob | null = await this.annotations_lend(one, async (annotations: CornerstoneAnnotations): Promise<Blob | null> => {
          const written: Blob | null = await annotations.annotations_export();
          leftOut += annotations.leftOut;
          return written;
        });
        if (report === null) continue;
        const status: number = await this.hooks.file_put(target, report);
        if (status < 200 || status > 299) return `NOT SAVED · CHRIS ANSWERED ${String(status)}`;
        this.hooks.line_note(`study: measurements saved to ${target}`);
        saved++;
      } catch (error: unknown) {
        this.hooks.line_note(`study: measurements not saved: ${error instanceof Error ? error.message : String(error)}`);
        return 'NOT SAVED · THE CONSOLE SAYS WHY';
      }
    }
    const without: string = leftOut === 0 ? '' : ` · ${String(leftOut)} IN PIXELS LEFT OUT`;
    return `${saved === 0 ? 'NOTHING SAVED' : 'SAVED WITH YOUR FILES'}${without}`;
  }

  /**
   * Draws a series' saved measurements on it, when there are any.
   *
   * @param series - The series.
   *
   * @example
   * ```ts
   * void reports.restore({ shown, paths });
   * ```
   */
  public async report_restore(series: SeriesImages): Promise<void> {
    const source: string | null = this.path_get(series.shown);
    if (source === null || this.stage.measurements_list(new Set(series.paths.keys())).length > 0) return;
    try {
      const response: Response = await fetch(this.hooks.url_resolve(source));
      if (!response.ok) return;
      const bytes: ArrayBuffer = await response.arrayBuffer();
      await this.annotations_lend(series, (annotations: CornerstoneAnnotations): Promise<number> => annotations.annotations_import(bytes));
      this.stage.views_render();
    } catch (error: unknown) {
      this.hooks.line_note(`study: saved measurements not read: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Where a series' report is kept.
   *
   * @param shown - The series.
   * @returns The path, or null when it cannot be named.
   */
  private path_get(shown: ShownSeries): string | null {
    const home: string | null = this.hooks.home_get();
    return home === null || shown.series.seriesUID === '' ? null : `${home}/annotations/${shown.series.seriesUID}/measurements.dcm`;
  }

  /**
   * Lends the image pane's reader and writer a series, and takes back what it put on the drawing library.
   *
   * @param series - The series.
   * @param act - What to do with it.
   * @returns What that answered.
   * @throws {Error} When the images are not open yet.
   */
  private async annotations_lend<T>(series: SeriesImages, act: (annotations: CornerstoneAnnotations) => Promise<T>): Promise<T> {
    const parts = this.stage.parts_get();
    if (parts === null) throw new Error('the images are not open yet');
    const libraries: Loaded = parts.libraries;
    const { study, series: one } = series.shown;
    const files: string[] = [...new Set(series.paths.values())];
    const model: DicomSeriesModel = {
      path: one.folderPath, seriesInstanceUID: one.seriesUID, studyInstanceUID: study.studyUID, modality: one.modality, seriesDescription: one.description,
      ...(one.number === null ? {} : { seriesNumber: one.number }),
      instances: files.length, frames: 1, order: 'filename', bytes: 0, header: files[0] ?? '', files, annotations: [],
    };
    const note = (line: string): void => { this.hooks.line_note(line); };
    let made: CornerstoneMetadata | null = null;
    const face: EngineFace = {
      field: this.stage.views[0]?.root ?? null, libraries, pathByImageId: series.paths, renderingEngine: parts.engine, series: model,
      host: { source: { url_resolve: this.hooks.url_resolve }, readout_set: (): void => undefined, progress_set: (): void => undefined, note, regard: (): void => undefined, probe_set: (): void => undefined },
      get metadata(): CornerstoneMetadata { return (made ??= new CornerstoneMetadata(face)); },
    };
    const metadata: CornerstoneMetadata = face.metadata;
    metadata.metadata_register();
    try {
      return await act(new CornerstoneAnnotations(face));
    } finally {
      if (metadata.metadataProvider !== null) libraries.core.metaData.removeProvider(metadata.metadataProvider);
    }
  }
}
