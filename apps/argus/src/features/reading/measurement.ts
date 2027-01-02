/**
 * @file A measurement drawn on an image, as the reading screen lists and exports it.
 *
 * Key components:
 * - `Measurement`: one, in words and figures.
 * - `measurement_read`: reads one off the drawing library's record.
 * - `measurementsCsv_build`: the list as a CSV file's text.
 *
 * Typical usage:
 * ```ts
 * const found: Measurement | null = measurement_read(annotation);
 * ```
 *
 * Dependencies: none. The library's record is taken as unknown and read by shape.
 *
 * @module
 */

/** The library's tools the screen measures with, by the word each is shown as. */
export const MEASURE_WORDS: ReadonlyMap<string, string> = new Map<string, string>([
  ['Length', 'LENGTH'], ['Angle', 'ANGLE'], ['EllipticalROI', 'OVAL'], ['PlanarFreehandROI', 'AREA'], ['ArrowAnnotate', 'ARROW'], ['CobbAngle', 'COBB ANGLE'],
]);

/**
 * One measurement.
 *
 * @example
 * ```ts
 * row.textContent = `${measurement.kind} ${measurement.value}`;
 * ```
 */
export interface Measurement {
  /** The library's id for it. */
  id: string;
  /** What it is: LENGTH, OVAL. */
  kind: string;
  /** What it says: `11.2 mm`; empty while it has no figure. */
  value: string;
  /** More about it, such as the mean inside an oval; empty when there is none. */
  more: string;
  /** The image it is drawn on. */
  imageId: string;
}

/**
 * A record's member, when the value is a record.
 *
 * @param value - The value.
 * @param key - The member.
 * @returns The member, or undefined.
 */
function member_read(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

/**
 * A figure with its unit, or nothing.
 *
 * @param value - The figure.
 * @param unit - The unit.
 * @param digits - How many decimals.
 * @returns The words.
 */
function figure_say(value: unknown, unit: unknown, digits: number): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  return `${value.toFixed(digits)}${typeof unit === 'string' && unit !== '' ? ` ${unit}` : ''}`;
}

/**
 * What an outlined region says: its area, and the mean of what it holds.
 *
 * @param stats - The figures the drawing library worked out.
 * @returns The area, and the mean with its spread.
 */
function region_say(stats: unknown): Pick<Measurement, 'value' | 'more'> {
  const unit: unknown = member_read(stats, 'modalityUnit');
  const mean: string = figure_say(member_read(stats, 'mean'), unit === 'raw' ? '' : unit, 0);
  const spread: string = figure_say(member_read(stats, 'stdDev'), '', 0);
  const area: string = figure_say(member_read(stats, 'area'), member_read(stats, 'areaUnit'), 0);
  // An outline left open has a length and no area.
  const value: string = area === '' ? figure_say(member_read(stats, 'length'), member_read(stats, 'unit'), 1) : area;
  return { value, more: mean === '' ? '' : `MEAN ${mean}${spread === '' ? '' : ` ± ${spread}`}` };
}

/**
 * Reads one measurement off the drawing library's record.
 *
 * @param annotation - The record.
 * @returns The measurement, or null for a tool the screen does not list.
 *
 * @example
 * ```ts
 * const found: Measurement | null = measurement_read(annotation);
 * ```
 */
export function measurement_read(annotation: unknown): Measurement | null {
  const metadata: unknown = member_read(annotation, 'metadata');
  const data: unknown = member_read(annotation, 'data');
  const kind: string | undefined = MEASURE_WORDS.get(String(member_read(metadata, 'toolName')));
  const imageId: unknown = member_read(metadata, 'referencedImageId');
  const id: unknown = member_read(annotation, 'annotationUID');
  if (kind === undefined || typeof imageId !== 'string' || typeof id !== 'string') return null;
  const measured: unknown = member_read(data, 'cachedStats');
  const stats: unknown = typeof measured === 'object' && measured !== null ? Object.values(measured)[0] : undefined;
  if (kind === 'ARROW') {
    const label: unknown = member_read(data, 'label') ?? member_read(data, 'text');
    return { id, kind, value: typeof label === 'string' ? label : '', more: '', imageId };
  }
  if (kind === 'ANGLE' || kind === 'COBB ANGLE') {
    const angle: string = figure_say(member_read(stats, 'angle'), '', 1);
    return { id, kind, value: angle === '' ? '' : `${angle}°`, more: '', imageId };
  }
  if (kind === 'LENGTH') return { id, kind, value: figure_say(member_read(stats, 'length'), member_read(stats, 'unit'), 1), more: '', imageId };
  return { id, kind, ...region_say(stats), imageId };
}

/**
 * A line of the exported list.
 *
 * @example
 * ```ts
 * const line: MeasurementLine = { study: '2026-12-29', series: 'AX FLAIR', slice: 109, measurement };
 * ```
 */
export interface MeasurementLine {
  /** The study's date. */
  study: string;
  /** The series' name. */
  series: string;
  /** The image's number in the series. */
  slice: number;
  /** The measurement. */
  measurement: Measurement;
}

/**
 * The list as a CSV file's text.
 *
 * @param lines - The measurements.
 * @returns The text, a heading line first.
 *
 * @example
 * ```ts
 * const blob: Blob = new Blob([measurementsCsv_build(lines)], { type: 'text/csv' });
 * ```
 */
export function measurementsCsv_build(lines: ReadonlyArray<MeasurementLine>): string {
  const cell_write = (value: string | number): string => {
    const text: string = String(value);
    // A cell that begins like a formula is run by a spreadsheet; a leading quote keeps it text.
    const safe: string = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const rows: string[] = lines.map((line: MeasurementLine): string =>
    [line.study, line.series, line.slice, line.measurement.kind, line.measurement.value, line.measurement.more].map(cell_write).join(','));
  return ['study,series,image,kind,value,more', ...rows].join('\n') + '\n';
}
