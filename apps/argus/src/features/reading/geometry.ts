/**
 * @file Where slices lie in the patient: how far along a stack one is, which slice of another stack is nearest to a
 * place, where one slice crosses another, and which way an edge of the image faces.
 *
 * Key components:
 * - `SlicePlane`, `slicePlane_read`: a slice's place, as its file gives it.
 * - `slice_find`: the slice of a stack nearest to a distance, some of whose places may not be known yet.
 * - `planeCross_find`: the line one slice makes across another.
 * - `facing_say`: the letters for a direction (A, P, L, R, H, F).
 *
 * Typical usage:
 * ```ts
 * const at: number = slice_find(distances, count, distance_get(plane.origin, normal));
 * ```
 *
 * Dependencies: none. Places are in DICOM patient coordinates, in millimetres: x to the left, y to the back, z to the head.
 *
 * @module
 */

/** A place or a direction in the patient. */
export type Vector = readonly [number, number, number];

/**
 * Where a slice lies.
 *
 * @example
 * ```ts
 * const plane: SlicePlane | null = slicePlane_read(metadata);
 * ```
 */
export interface SlicePlane {
  /** The middle of its first pixel. */
  origin: Vector;
  /** The way a row runs, as a unit vector. */
  row: Vector;
  /** The way a column runs, as a unit vector. */
  column: Vector;
  /** Its width, in millimetres. */
  width: number;
  /** Its height, in millimetres. */
  height: number;
  /** The scanner's coordinate system; slices that share one can be placed against each other. */
  frame: string;
}

/** Two directions count as the same when their cosine is above this (about eleven degrees). */
const PARALLEL_COSINE: number = 0.98;

/** The least part of a direction that earns its letter. */
const LETTER_SHARE: number = 0.35;

/**
 * The length of one vector along another.
 *
 * @param a - A vector.
 * @param b - The other.
 * @returns Their dot product.
 *
 * @example
 * ```ts
 * distance_get([0, 0, 12], [0, 0, 1]); // 12
 * ```
 */
export function distance_get(a: Vector, b: Vector): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/**
 * The direction at right angles to two others.
 *
 * @param a - A direction.
 * @param b - Another.
 * @returns Their cross product.
 *
 * @example
 * ```ts
 * cross_get([1, 0, 0], [0, 1, 0]); // [0, 0, 1]
 * ```
 */
function cross_get(a: Vector, b: Vector): Vector {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/**
 * A place some way along a direction.
 *
 * @param from - Where to start.
 * @param along - The direction.
 * @param by - How far.
 * @returns The place.
 */
function place_move(from: Vector, along: Vector, by: number): Vector {
  return [from[0] + along[0] * by, from[1] + along[1] * by, from[2] + along[2] * by];
}

/**
 * The direction a stack of a slice's kind is scrolled in.
 *
 * @param plane - The slice.
 * @returns Its normal.
 *
 * @example
 * ```ts
 * const normal: Vector = normal_get(plane);
 * ```
 */
export function normal_get(plane: SlicePlane): Vector {
  return cross_get(plane.row, plane.column);
}

/**
 * Whether two slices are cut the same way.
 *
 * @param a - A slice.
 * @param b - Another.
 * @returns True when they are all but parallel.
 *
 * @example
 * ```ts
 * if (planes_areParallel(axial, other)) scroll_together();
 * ```
 */
export function planes_areParallel(a: SlicePlane, b: SlicePlane): boolean {
  return Math.abs(distance_get(normal_get(a), normal_get(b))) >= PARALLEL_COSINE;
}

/**
 * Three numbers, when a value is exactly that.
 *
 * @param value - The value.
 * @returns The vector, or null.
 */
function vector_read(value: unknown): Vector | null {
  if (!Array.isArray(value) && !ArrayBuffer.isView(value)) return null;
  const numbers: number[] = Array.from(value as ArrayLike<unknown>, Number);
  return numbers.length === 3 && numbers.every(Number.isFinite) ? [numbers[0] ?? 0, numbers[1] ?? 0, numbers[2] ?? 0] : null;
}

/**
 * Reads where a slice lies from what its file says. A plain X-ray has no
 * place in the patient, and is given none.
 *
 * @param told - The image loader's image plane record.
 * @returns The place, or null when the file does not give one.
 *
 * @example
 * ```ts
 * const plane: SlicePlane | null = slicePlane_read(core.metaData.get('imagePlaneModule', imageId));
 * ```
 */
export function slicePlane_read(told: unknown): SlicePlane | null {
  if (typeof told !== 'object' || told === null) return null;
  const record: Record<string, unknown> = { ...told };
  // The loader makes up an axial place for a file that gives none, such as an ultrasound. Only a file that names its
  // coordinate system has a place, and letters made from any other would be wrong.
  const frame: unknown = record['frameOfReferenceUID'];
  if (typeof frame !== 'string' || frame === '') return null;
  const origin: Vector | null = vector_read(record['imagePositionPatient']);
  const row: Vector | null = vector_read(record['rowCosines']);
  const column: Vector | null = vector_read(record['columnCosines']);
  if (origin === null || row === null || column === null || distance_get(row, row) < 0.5 || distance_get(column, column) < 0.5) return null;
  return {
    origin, row, column,
    width: (Number(record['columns']) || 0) * (Number(record['columnPixelSpacing']) || 1),
    height: (Number(record['rows']) || 0) * (Number(record['rowPixelSpacing']) || 1),
    frame,
  };
}

/**
 * The slice of a stack nearest to a distance. A slice whose file has not
 * arrived is placed between, or past, those that have.
 *
 * @param known - The distance of each slice that is known, by its place in the stack.
 * @param count - How many slices the stack has.
 * @param wanted - The distance to find.
 * @returns The slice's place in the stack, or null when no distance is known.
 *
 * @example
 * ```ts
 * slice_find(new Map([[0, 0], [10, 50]]), 20, 25); // 5
 * ```
 */
export function slice_find(known: ReadonlyMap<number, number>, count: number, wanted: number): number | null {
  const points: Array<[number, number]> = [...known.entries()].sort((a, b): number => a[0] - b[0]);
  const first: [number, number] | undefined = points[0];
  const last: [number, number] | undefined = points[points.length - 1];
  if (first === undefined || last === undefined) return null;
  if (points.length === 1 || first[1] === last[1]) return first[0];
  const rising: number = last[1] > first[1] ? 1 : -1;
  let before: [number, number] = first;
  let after: [number, number] = points[1] ?? last;
  for (let at: number = 1; at < points.length; at++) {
    before = points[at - 1] ?? first;
    after = points[at] ?? last;
    if (wanted * rising <= after[1] * rising) break;
  }
  const step: number = (after[1] - before[1]) / (after[0] - before[0]);
  const found: number = step === 0 ? before[0] : before[0] + (wanted - before[1]) / step;
  return Math.max(0, Math.min(count - 1, Math.round(found)));
}

/**
 * The line one slice makes across another: where the edges of the first
 * pass through the plane of the second.
 *
 * @param source - The slice that is shown elsewhere.
 * @param target - The slice the line is drawn on.
 * @returns The line's two ends, or null when the slices are cut the same way or do not meet.
 *
 * @example
 * ```ts
 * const line: [Vector, Vector] | null = planeCross_find(axial, sagittal);
 * ```
 */
export function planeCross_find(source: SlicePlane, target: SlicePlane): [Vector, Vector] | null {
  if (planes_areParallel(source, target)) return null;
  const normal: Vector = normal_get(target);
  const level: number = distance_get(target.origin, normal);
  const corner: Vector = source.origin;
  const across: Vector = place_move(corner, source.row, source.width);
  const corners: Vector[] = [corner, across, place_move(across, source.column, source.height), place_move(corner, source.column, source.height)];
  const met: Vector[] = [];
  corners.forEach((from: Vector, at: number): void => {
    const to: Vector = corners[(at + 1) % corners.length] ?? from;
    const start: number = distance_get(from, normal) - level;
    const end: number = distance_get(to, normal) - level;
    if (start === end || start * end > 0) return;
    const share: number = start / (start - end);
    met.push([from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share, from[2] + (to[2] - from[2]) * share]);
  });
  const one: Vector | undefined = met[0];
  const other: Vector | undefined = met.find((place: Vector): boolean => one !== undefined && Math.hypot(place[0] - one[0], place[1] - one[1], place[2] - one[2]) > 1e-3);
  return one === undefined || other === undefined ? null : [one, other];
}

/**
 * One of the patient's three axes in a direction.
 *
 * @example
 * ```ts
 * const part: FacingPart = { letter: 'L', share: 0.9 };
 * ```
 */
interface FacingPart {
  /** The side of the patient it points to. */
  letter: string;
  /** How much of the direction it is, from 0 to 1. */
  share: number;
}

/**
 * The letters for a direction in the patient, the greater part first.
 *
 * @param direction - The direction.
 * @returns One or two of A, P, L, R, H and F; empty for no direction.
 *
 * @example
 * ```ts
 * facing_say([0, -1, 0]); // 'A'
 * ```
 */
export function facing_say(direction: Vector): string {
  const size: number = Math.sqrt(distance_get(direction, direction));
  if (size === 0) return '';
  const parts: FacingPart[] = [
    { letter: direction[0] > 0 ? 'L' : 'R', share: Math.abs(direction[0]) / size },
    { letter: direction[1] > 0 ? 'P' : 'A', share: Math.abs(direction[1]) / size },
    { letter: direction[2] > 0 ? 'H' : 'F', share: Math.abs(direction[2]) / size },
  ];
  return parts.filter((part): boolean => part.share >= LETTER_SHARE).sort((a, b): number => b.share - a.share).slice(0, 2).map((part): string => part.letter).join('');
}
