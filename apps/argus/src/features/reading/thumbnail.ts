/**
 * @file A small picture of a series, drawn from one of its images without a WebGL context: a browser keeps few of
 * those, and a study may have thirty series.
 *
 * Key components:
 * - `DecodedImage`: as much of a decoded image as the picture needs.
 * - `picture_make`: the picture's pixels.
 * - `thumbnail_draw`: the picture, on a canvas.
 *
 * Typical usage:
 * ```ts
 * thumbnail_draw(canvas, await core.imageLoader.loadAndCacheImage(imageId));
 * ```
 *
 * Dependencies: a canvas.
 *
 * @module
 */

/**
 * What the loader did to the samples.
 *
 * @example
 * ```ts
 * const scale: SampleScale = { scaled: true };
 * ```
 */
interface SampleScale {
  /** Whether they are in the image's own units already. */
  scaled?: boolean;
}

/**
 * A decoded image, as much of it as its picture needs.
 *
 * @example
 * ```ts
 * const image: DecodedImage = await core.imageLoader.loadAndCacheImage(imageId);
 * ```
 */
export interface DecodedImage {
  /** Its width in pixels. */
  columns: number;
  /** Its height in pixels. */
  rows: number;
  /** Its samples, one a pixel for grey, three or four for colour. */
  getPixelData: () => ArrayLike<number>;
  /** What a sample is multiplied by to be in the image's own units. */
  slope: number;
  /** What is then added. */
  intercept: number;
  /** The middle of the grey range its file asks for. */
  windowCenter?: number | number[];
  /** The width of that range. */
  windowWidth?: number | number[];
  /** Whether high values are dark. */
  invert?: boolean;
  /** Whether the samples are in the image's own units already. */
  preScale?: SampleScale;
}

/** The longer side of a picture, in pixels. */
const PICTURE_SIDE: number = 192;

/** A range of values. */
interface ValueRange {
  /** What is drawn black. */
  low: number;
  /** What is drawn white. */
  high: number;
}

/**
 * The range of values the picture spans: the one the file asks for, else from the least to the greatest.
 *
 * @param image - The image.
 * @param samples - Its samples.
 * @param valuing - A sample in the image's own units.
 * @returns The range.
 */
function range_find(image: DecodedImage, samples: ArrayLike<number>, valuing: (sample: number) => number): ValueRange {
  const centre: number | undefined = Array.isArray(image.windowCenter) ? image.windowCenter[0] : image.windowCenter;
  const width: number | undefined = Array.isArray(image.windowWidth) ? image.windowWidth[0] : image.windowWidth;
  if (centre !== undefined && width !== undefined && width > 1) return { low: centre - width / 2, high: centre + width / 2 };
  let low: number = Infinity;
  let high: number = -Infinity;
  for (let at: number = 0; at < samples.length; at += 7) {
    const value: number = valuing(samples[at] ?? 0);
    if (value < low) low = value;
    if (value > high) high = value;
  }
  return low < high ? { low, high } : { low: low - 1, high: low + 1 };
}

/**
 * A picture's size and pixels.
 *
 * @example
 * ```ts
 * const picture: Picture = picture_make(image);
 * ```
 */
export interface Picture {
  /** Its width. */
  width: number;
  /** Its height. */
  height: number;
  /** Its pixels, red, green, blue and opacity each. */
  pixels: Uint8ClampedArray<ArrayBuffer>;
}

/**
 * How one sample of an image is drawn, from 0 to 255.
 *
 * @param image - The image.
 * @param samples - Its samples.
 * @param each - How many samples a pixel has.
 * @returns The drawing of one sample.
 */
function tone_make(image: DecodedImage, samples: ArrayLike<number>, each: number): (sample: number) => number {
  if (each >= 3) return (sample: number): number => sample;
  const scaled: boolean = image.preScale?.scaled === true;
  const value_get = (sample: number): number => (scaled ? sample : sample * image.slope + image.intercept);
  const { low, high }: ValueRange = range_find(image, samples, value_get);
  const grey_get = (sample: number): number => ((value_get(sample) - low) / (high - low)) * 255;
  return image.invert === true ? (sample: number): number => 255 - grey_get(sample) : grey_get;
}

/**
 * Makes a small picture of an image, each of its pixels the nearest of the image's.
 *
 * @param image - The image.
 * @returns The picture, no side longer than the picture's size.
 *
 * @example
 * ```ts
 * const picture: Picture = picture_make(image);
 * ```
 */
export function picture_make(image: DecodedImage): Picture {
  const scale: number = Math.min(1, PICTURE_SIDE / Math.max(image.columns, image.rows));
  const width: number = Math.max(1, Math.round(image.columns * scale));
  const height: number = Math.max(1, Math.round(image.rows * scale));
  const samples: ArrayLike<number> = image.getPixelData();
  const each: number = Math.max(1, Math.round(samples.length / (image.columns * image.rows)));
  const tone_get: (sample: number) => number = tone_make(image, samples, each);
  const step: number = each >= 3 ? 1 : 0;
  const pixels: Uint8ClampedArray<ArrayBuffer> = new Uint8ClampedArray(width * height * 4);
  for (let y: number = 0; y < height; y++) {
    for (let x: number = 0; x < width; x++) {
      const from: number = (Math.floor(y / scale) * image.columns + Math.floor(x / scale)) * each;
      const to: number = (y * width + x) * 4;
      for (let channel: number = 0; channel < 3; channel++) {
        pixels[to + channel] = tone_get(samples[from + channel * step] ?? 0);
      }
      pixels[to + 3] = 255;
    }
  }
  return { width, height, pixels };
}

/**
 * Draws a small picture of an image on a canvas, which takes the picture's size.
 *
 * @param canvas - The canvas.
 * @param image - The image.
 *
 * @example
 * ```ts
 * thumbnail_draw(canvas, image);
 * ```
 */
export function thumbnail_draw(canvas: HTMLCanvasElement, image: DecodedImage): void {
  const picture: Picture = picture_make(image);
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext('2d')?.putImageData(new ImageData(picture.pixels, picture.width, picture.height), 0, 0);
}
