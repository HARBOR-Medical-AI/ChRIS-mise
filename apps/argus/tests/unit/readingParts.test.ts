/**
 * @jest-environment jsdom
 */
/**
 * @file What the reading screen works out without drawing: where slices lie and which way they face, which series is
 * shown and which is compared with it, what a measurement says and how the list is exported, which image is fetched
 * next, the small picture of a series, and what the session's answers mean.
 *
 * Seam: plain data in, plain data out; the filler's loads are held by the test.
 */
import { describe, it, expect, jest } from '@jest/globals';
import type { PacsStudySeries } from '@fnndsc/menu';
import { images_ask, study_ask } from '../../src/features/reading/answer.js';
import { next_pick, SliceFiller } from '../../src/features/reading/filler.js';
import { facing_say, planeCross_find, planes_areParallel, slice_find, slicePlane_read, type SlicePlane } from '../../src/features/reading/geometry.js';
import { frames_count, series_follow, series_match, series_pick } from '../../src/features/reading/hang.js';
import { measurement_read, measurementsCsv_build } from '../../src/features/reading/measurement.js';
import { picture_make } from '../../src/features/reading/thumbnail.js';
import { frameNumber_get } from '../../src/features/image/cornerstoneMetadata.js';

/** An axial slice at a height. */
const axial = (z: number, frame: string = 'F'): Record<string, unknown> => ({
  imagePositionPatient: [-100, -100, z], rowCosines: [1, 0, 0], columnCosines: [0, 1, 0], columns: 200, rows: 200, columnPixelSpacing: 1, rowPixelSpacing: 1, frameOfReferenceUID: frame,
});

/** A plane the test knows is there. */
function plane_get(told: unknown): SlicePlane {
  const plane: SlicePlane | null = slicePlane_read(told);
  if (plane === null) throw new Error('no plane');
  return plane;
}

/** A series of a study. */
const series = (number: number, description: string, more: Partial<PacsStudySeries> = {}): PacsStudySeries => ({
  seriesUID: `1.${String(number)}`, number, description, protocol: '', modality: 'MR', images: true, folderPath: `/s/${String(number)}`, registeredAt: '', ...more,
} as PacsStudySeries);

describe('where slices lie', () => {
  it('gives no place to a file that names no coordinate system, though the loader makes one up', () => {
    expect(slicePlane_read(axial(0))).not.toBeNull();
    expect(slicePlane_read({ ...axial(0), frameOfReferenceUID: undefined })).toBeNull();
    expect(slicePlane_read({ ...axial(0), frameOfReferenceUID: '' })).toBeNull();
    expect(slicePlane_read({ ...axial(0), rowCosines: null })).toBeNull();
    expect(slicePlane_read(undefined)).toBeNull();
  });

  it('finds the slice nearest a height, in stacks that rise and stacks that fall', () => {
    expect(slice_find(new Map([[0, -100], [99, 98]]), 100, 0)).toBe(50);
    expect(slice_find(new Map([[0, 98], [99, -100]]), 100, 0)).toBe(49);
    expect(slice_find(new Map([[0, 0], [10, 20]]), 50, 60)).toBe(30);
    expect(slice_find(new Map([[0, 0], [10, 20]]), 50, 9000)).toBe(49);
    expect(slice_find(new Map([[4, 12]]), 50, 60)).toBe(4);
    expect(slice_find(new Map(), 50, 0)).toBeNull();
  });

  it('draws where one plane meets another, and nothing for planes that lie the same way', () => {
    const coronal: SlicePlane = plane_get({ ...axial(0), imagePositionPatient: [-100, 20, 100], columnCosines: [0, 0, -1] });
    const line = planeCross_find(plane_get(axial(10)), coronal);
    expect(line?.map((place) => [...place]).sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0))).toEqual([[-100, 20, 10], [100, 20, 10]]);
    expect(planes_areParallel(plane_get(axial(0)), plane_get(axial(50)))).toBe(true);
    expect(planeCross_find(plane_get(axial(0)), plane_get(axial(50)))).toBeNull();
  });

  it('names the way an edge faces, the stronger letter first', () => {
    expect(facing_say([1, 0, 0])).toBe('L');
    expect(facing_say([-1, 0, 0])).toBe('R');
    expect(facing_say([0, -0.9, 0.5])).toBe('AH');
    expect(facing_say([0, 0, -1])).toBe('F');
    expect(facing_say([0, 0, 0])).toBe('');
  });
});

describe('which series is shown', () => {
  const held: PacsStudySeries[] = [series(1, 'SAG LOCALIZER'), series(2, 'AX T1'), series(3, 'REPORT', { images: false }), series(4, 'AX FLAIR'), series(5, 'COR T2', { count: 0 })];

  it('opens on the first series that is not a planning one and has images', () => {
    expect(series_pick(held)?.number).toBe(2);
    expect(series_pick([series(1, 'LOCALIZER')])?.number).toBe(1);
    expect(series_pick([series(3, 'REPORT', { images: false })])).toBeNull();
  });

  it('fills the other views with those that follow, then from the start', () => {
    expect(series_follow(held, ['/s/2'], 3).map((one) => one.number)).toEqual([4, 1]);
  });

  it('compares with the series most alike, of the same modality', () => {
    const before: PacsStudySeries[] = [series(7, 'AX T1'), series(8, 'AX FLAIR BRAIN'), series(9, 'AX FLAIR', { modality: 'CT' })];
    expect(series_match(before, series(4, 'AX FLAIR'))?.number).toBe(8);
    expect(series_match(before, series(4, 'PERFUSION'))?.number).toBe(7);
  });

  it('counts the images in one file by its own record', () => {
    expect(frames_count({ NumberOfFrames: 20 })).toBe(20);
    expect(frames_count({ NumberOfFrames: ['12'] })).toBe(12);
    expect(frames_count({})).toBe(1);
    expect(frames_count(null)).toBe(1);
    expect(frameNumber_get('wadouri:http://h/a.dcm&frame=7')).toBe(7);
    expect(frameNumber_get('wadouri:http://h/a.dcm')).toBe(1);
  });
});

describe('measurements', () => {
  const drawn = (toolName: string, stats: unknown, more: Record<string, unknown> = {}): unknown => ({
    annotationUID: 'u', metadata: { toolName, referencedImageId: 'i' }, data: { cachedStats: { i: stats }, ...more },
  });

  it('says each in its own unit', () => {
    expect(measurement_read(drawn('Length', { length: 81.46, unit: 'mm' }))?.value).toBe('81.5 mm');
    expect(measurement_read(drawn('Length', { length: 32, unit: 'px' }))?.value).toBe('32.0 px');
    expect(measurement_read(drawn('Angle', { angle: 12.34 }))?.value).toBe('12.3°');
    expect(measurement_read(drawn('ArrowAnnotate', {}, { label: 'here' }))).toMatchObject({ kind: 'ARROW', value: 'here' });
    expect(measurement_read(drawn('EllipticalROI', { area: 1579.4, areaUnit: 'mm²', mean: 41.2, stdDev: 6.7, modalityUnit: 'HU' }))).toMatchObject({ value: '1579 mm²', more: 'MEAN 41 HU ± 7' });
    expect(measurement_read(drawn('Probe', {}))).toBeNull();
    expect(measurement_read(null)).toBeNull();
  });

  it('exports a list no spreadsheet runs as a formula', () => {
    const text: string = measurementsCsv_build([{ study: '2026-12-29', series: 'AX, T1', slice: 63, measurement: { id: 'u', kind: 'ARROW', value: '=HYPERLINK("x")', more: '', imageId: 'i' } }]);
    expect(text).toBe('study,series,image,kind,value,more\n2026-12-29,"AX, T1",63,ARROW,"\'=HYPERLINK(""x"")",\n');
  });
});

describe('fetching the images', () => {
  it('takes the one in view, then outward from it, then the next list', () => {
    const taken: Set<string> = new Set();
    const order: string[] = [];
    for (;;) {
      const id: string | null = next_pick([{ ids: ['a', 'b', 'c', 'd'], at: 1 }, { ids: ['z'], at: 0 }], (one) => taken.has(one));
      if (id === null) break;
      taken.add(id);
      order.push(id);
    }
    expect(order).toEqual(['b', 'c', 'a', 'd', 'z']);
  });

  it('asks for one again when it fails, and gives up after the third', async () => {
    jest.useFakeTimers();
    const asked: string[] = [];
    const failed: string[] = [];
    const filler: SliceFiller = new SliceFiller({
      image_load: (id: string): Promise<void> => { asked.push(id); return id === 'bad' ? Promise.reject(new Error('503')) : Promise.resolve(); },
      landing_take: (): void => undefined,
      failure_take: (id: string): void => { failed.push(id); },
    } as ConstructorParameters<typeof SliceFiller>[0]);
    filler.lists_set([{ ids: ['good', 'bad'], at: 0 }]);
    await jest.advanceTimersByTimeAsync(120_000);
    expect(asked.filter((id) => id === 'good')).toHaveLength(1);
    expect(asked.filter((id) => id === 'bad')).toHaveLength(3);
    expect(filler.here_count(['good', 'bad'])).toBe(1);
    expect(filler.given_count(['good', 'bad'])).toBe(1);
    expect(failed).toEqual(['bad']);
    filler.filler_stop();
    jest.useRealTimers();
  });
});

describe('the small picture', () => {
  const grey = { columns: 2, rows: 1, slope: 2, intercept: -100, getPixelData: (): number[] => [50, 100], windowCenter: 50, windowWidth: 100 };

  it('draws grey over the range the file asks for, dark for light when it says so', () => {
    expect([...picture_make(grey).pixels]).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
    expect([...picture_make({ ...grey, invert: true }).pixels]).toEqual([255, 255, 255, 255, 0, 0, 0, 255]);
  });

  it('draws colour as it is, and never larger than a card', () => {
    expect([...picture_make({ columns: 1, rows: 1, slope: 1, intercept: 0, getPixelData: (): number[] => [10, 20, 30] }).pixels]).toEqual([10, 20, 30, 255]);
    expect(picture_make({ columns: 512, rows: 256, slope: 1, intercept: 0, getPixelData: (): Uint8Array => new Uint8Array(512 * 256) })).toMatchObject({ width: 192, height: 96 });
  });
});

describe('the answers', () => {
  it('asks by a quoted path, and passes on the session\'s own words when it refuses', async () => {
    const lines: string[] = [];
    const refuse = async (line: string): Promise<never> => { lines.push(line); return { envelopes: [{ rendered: '', renderedErr: 'study: no such study' }] } as never; };
    await expect(study_ask(refuse, '/PACS/A B', true)).rejects.toThrow('no such study');
    await expect(images_ask(refuse, '/PACS/A B/1')).rejects.toThrow('no such study');
    expect(lines[0]).toMatch(/^pacs study (['"])\/PACS\/A B\1 --look$/);
    expect(lines[1]).toMatch(/^pacs images (['"])\/PACS\/A B\/1\1$/);
  });
});
