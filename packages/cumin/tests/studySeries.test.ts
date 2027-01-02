/**
 * @file Unit tests for a study's series and their files, against a CUBE that answers by page and newest name first, as the real one does.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

/** A page question. */
type Ask = { fname: string; limit: number; offset: number };

let series: Array<Record<string, unknown>> = [];
let counted: number | null = null;
let names: string[] = [];
let asks: Ask[] = [];
let connected: boolean = true;

jest.mock('../src/connect/chrisConnection', () => ({
  chrisConnection: {
    client_get: (): Promise<unknown> => Promise.resolve(connected ? {
      getPACSSeriesList: (): Promise<unknown> => Promise.resolve({ totalCount: counted ?? series.length, getItems: (): unknown[] => series.map((data): unknown => ({ data })) }),
      getPACSFiles: (ask: Ask): Promise<unknown> => {
        asks.push(ask);
        const held: string[] = names.filter((name: string): boolean => name.startsWith(ask.fname)).sort().reverse();
        const page: string[] = held.slice(ask.offset, ask.offset + ask.limit);
        return Promise.resolve({ totalCount: counted ?? held.length, getItems: (): unknown[] => page.map((fname: string): unknown => ({ data: { id: Number(/\d+/.exec(fname.slice(fname.lastIndexOf('/')))?.[0] ?? 1), fname, fsize: 10 } })) });
      },
    } : null),
  },
}));

import { seriesFiles_fetch, seriesPeek_fetch, studySeries_fetch } from '../src/pacs/studySeries.js';

const FOLDER: string = '/SERVICES/PACS/SITE/P1/S1/00002-T1-abcdef0';

/** A series in a folder. */
function series_make(leaf: string, more: Record<string, unknown> = {}): Record<string, unknown> {
  return { creation_date: '2027-01-01T00:00:00Z', folder_path: `SERVICES/PACS/SITE/P1/S1/${leaf}`, SeriesInstanceUID: `uid-${leaf}`, SeriesDescription: leaf, ProtocolName: null, Modality: 'MR', ...more };
}

/** A number of files in the folder. */
function files_make(count: number, folder: string = FOLDER): string[] {
  return Array.from({ length: count }, (_: unknown, at: number): string => `${folder.slice(1)}/${String(at + 1).padStart(4, '0')}-x.dcm`);
}

beforeEach((): void => { series = []; names = []; asks = []; counted = null; connected = true; });

describe('the series of a study', () => {
  it('come in the order of their numbers, those without one last', async () => {
    series = [series_make('00010-T2-a'), series_make('odd'), series_make('00002-T1-b')];
    expect((await studySeries_fetch('1.2', 'SITE')).map((one): number | null => one.number)).toEqual([2, 10, null]);
  });

  it('leave out one with no folder, and read an absent fact as empty', async () => {
    series = [series_make('00001-a', { folder_path: null }), series_make('00002-b', { Modality: null })];
    expect(await studySeries_fetch('1.2', 'SITE')).toMatchObject([{ number: 2, modality: '', protocol: '', folder: '/SERVICES/PACS/SITE/P1/S1/00002-b' }]);
  });

  it('are refused when CUBE lists fewer than it counts, and when nobody is connected', async () => {
    series = [series_make('00001-a')]; counted = 3;
    await expect(studySeries_fetch('1.2', 'SITE')).rejects.toThrow('counts 3 series');
    connected = false;
    await expect(studySeries_fetch('1.2', 'SITE')).rejects.toThrow('not connected');
  });
});

describe('the files of a series', () => {
  it('are counted and the middle one named without listing them', async () => {
    names = files_make(101);
    expect(await seriesPeek_fetch(FOLDER)).toEqual({ count: 101, middle: `${FOLDER}/0051-x.dcm` });
    expect(asks.map((ask: Ask): number => ask.limit)).toEqual([1, 1]);
  });

  it('need one question when there are one or two, and have no middle when there are none', async () => {
    names = files_make(1);
    expect((await seriesPeek_fetch(FOLDER)).middle).toBe(`${FOLDER}/0001-x.dcm`);
    expect(asks).toHaveLength(1);
    names = [];
    expect(await seriesPeek_fetch(FOLDER)).toEqual({ count: 0, middle: null });
  });

  it('are all read, past one page and past one round of pages', async () => {
    names = files_make(3100);
    expect(new Set((await seriesFiles_fetch(FOLDER)).map((file): string => file.path)).size).toBe(3100);
    expect(asks).toHaveLength(7);
  });

  it('do not take in a folder whose name only begins the same', async () => {
    names = [...files_make(2), ...files_make(3, `${FOLDER}1`)];
    expect(await seriesFiles_fetch(FOLDER)).toHaveLength(2);
  });

  it('are refused when CUBE lists fewer than it counts', async () => {
    names = files_make(2); counted = 4;
    await expect(seriesFiles_fetch(FOLDER)).rejects.toThrow('counts 4 files');
  });
});
