/**
 * @file The metadata the image pane provides Cornerstone: each slice's SOP instance UID (named from its file or minted), and the series' facts, registered once as a provider and taken off when the pane closes. Built and held by the engine; reached through its face.
 *
 * Key components:
 * `CornerstoneMetadata`: the slices' SOP instances and the provider.
 *
 * Typical usage:
 * ```ts
 * this.metadata.metadata_register();
 * ```
 *
 * Dependencies: the engine's face (`EngineFace`), Cornerstone (cornerstoneLoad.ts).
 *
 * @module
 */
import type { DicomSeriesModel } from '@fnndsc/menu';

import type { EngineFace } from './cornerstoneFace.js';

/** The kind of image a report says its measurements are on, by the series' modality. */
const IMAGE_CLASSES: Readonly<Record<string, string>> = {
  MR: '1.2.840.10008.5.1.4.1.1.4',
  CT: '1.2.840.10008.5.1.4.1.1.2',
  CR: '1.2.840.10008.5.1.4.1.1.1',
  DX: '1.2.840.10008.5.1.4.1.1.1.1',
  MG: '1.2.840.10008.5.1.4.1.1.1.2',
  US: '1.2.840.10008.5.1.4.1.1.6.1',
  PT: '1.2.840.10008.5.1.4.1.1.128',
  NM: '1.2.840.10008.5.1.4.1.1.20',
};

/** The kind for a series of any other modality. */
const SECONDARY_CAPTURE_CLASS: string = '1.2.840.10008.5.1.4.1.1.7';

/**
 * Which image of its file an image id names.
 *
 * @param imageId - The id.
 * @returns The frame, counted from 1; 1 for a file of one image.
 *
 * @example
 * ```ts
 * frameNumber_get('wadouri:http://host/a.dcm&frame=7'); // 7
 * ```
 */
export function frameNumber_get(imageId: string): number {
  return Number(/&frame=(\d+)$/.exec(imageId)?.[1] ?? 1);
}

/**
 * The image pane's metadata for Cornerstone: each slice's SOP instance and the series' facts, provided by image id.
 *
 * @example
 * ```ts
 * private readonly metadata: CornerstoneMetadata = new CornerstoneMetadata(this.face);
 * ```
 */
export class CornerstoneMetadata {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: EngineFace) {}

  /**
   * The engine closed: its provider, taken off Cornerstone, is forgotten.
   *
   * @example
   * ```ts
   * this.metadata.provider_forget();
   * ```
   */
  public provider_forget(): void {
    this.metadataProvider = null;
  }

  /** The SOPInstanceUID mise knows each image by (from the file name, else invented). */
  public readonly sopByImageId: Map<string, string> = new Map<string, string>();

  private metadataRegistered: boolean = false;

  /** The provider this engine gave Cornerstone's metadata layer, kept so it can be taken back. */
  public metadataProvider: ((type: string, query: unknown) => unknown) | null = null;

  /**
   * Tells the metadata layer who each image is, from mise's own knowledge:
   * the series model names the series and study, oxidicom's file name
   * carries the SOPInstanceUID. The SR adapter asks exactly this.
   *
   * @example
   * ```ts
   * this.metadata.metadata_register();
   * ```
   */
  public metadata_register(): void {
    if (this.metadataRegistered || this.face.libraries === null) return;
    this.metadataRegistered = true;
    const series: DicomSeriesModel = this.face.series;
    const sopByImageId: Map<string, string> = this.sopByImageId;
    for (const [imageId, path] of this.face.pathByImageId) {
      const name: string = path.split('/').pop() ?? '';
      const fromName: string | undefined = /^\d+-(.+)\.dcm$/i.exec(name)?.[1];
      sopByImageId.set(imageId, fromName ?? `${series.seriesInstanceUID ?? '0'}.${sopByImageId.size + 1}`);
    }
    const sopClass: string = IMAGE_CLASSES[series.modality] ?? SECONDARY_CAPTURE_CLASS;
    // One file's frames share its SOP instance; the report then has to name the frame.
    const frames: Map<string, number> = new Map<string, number>();
    for (const sop of sopByImageId.values()) frames.set(sop, (frames.get(sop) ?? 0) + 1);
    const metadata_provide = (type: string, imageId: unknown): unknown => {
      if (typeof imageId !== 'string') return undefined;
      const sop: string | undefined = sopByImageId.get(imageId);
      if (sop === undefined) return undefined;
      if (type === 'sopCommonModule') return { sopInstanceUID: sop, sopClassUID: sopClass };
      if (type === 'frameNumber') return frameNumber_get(imageId);
      if (type === 'instance') {
        return Object.fromEntries<unknown>([
          ['NumberOfFrames', frames.get(sop) ?? 1],
          ['SOPInstanceUID', sop],
          ['SOPClassUID', sopClass],
          ['SeriesInstanceUID', series.seriesInstanceUID ?? ''],
          ['StudyInstanceUID', series.studyInstanceUID ?? ''],
          ['Modality', series.modality],
          ['SeriesDescription', series.seriesDescription],
          ['SeriesNumber', series.seriesNumber ?? 0],
          ['PatientID', ''],
          ['PatientName', ''],
          ['StudyDate', ''],
          ['StudyTime', ''],
          ['AccessionNumber', ''],
          ['StudyID', ''],
        ]);
      }
      return undefined;
    };
    // Kept: the layer is Cornerstone's own and outlives this engine, which takes its provider back at the end.
    this.metadataProvider = metadata_provide;
    this.face.libraries.core.metaData.addProvider(metadata_provide, 10_000);
  }
}
