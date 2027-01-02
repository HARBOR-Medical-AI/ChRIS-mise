/**
 * @file Tests for `pacs study` and `pacs images`: which study a word names, what is said of it, and what a failure leaves standing.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { SeriesPeek, StudyEntry, StudyIndexState, StudySeries } from '@fnndsc/cumin';

let held: StudyEntry[] = [];
let complete: boolean = true;
let topUp: Promise<void> = Promise.resolve();
const seriesMock = jest.fn<(uid: string, pacs: string) => Promise<StudySeries[]>>();
const peekMock = jest.fn<(folder: string) => Promise<SeriesPeek>>();
const filesMock = jest.fn<(folder: string) => Promise<Array<{ path: string; size: number }>>>();

jest.unstable_mockModule('@fnndsc/cumin', () => ({
  personRead_run: (read: () => Promise<unknown>): Promise<unknown> => read(),
  studyIndexState_get: () => ({ complete, floor: null, seriesHeld: 1, failure: null }),
  chrisConnection: { savedLogin_name: async (): Promise<string | null> => null },
  studyIndex_ensure: async (): Promise<{ ok: true; value: StudyIndexState }> => { await topUp; return { ok: true, value: { complete, floor: null, seriesHeld: 1, failure: null } }; },
  studyIndex_get: (): unknown => ({ studies_all: (): StudyEntry[] => held }),
  studySeries_fetch: seriesMock, seriesPeek_fetch: peekMock, seriesFiles_fetch: filesMock,
}));
jest.unstable_mockModule('@fnndsc/cumin/identity-epoch', () => ({ identityName_get: (): string => 'ann@http://cube/api/v1/', identityEpoch_get: (): number => 1 }));
jest.unstable_mockModule('@fnndsc/salsa', () => ({
  dicomStack_order: (items: Array<{ name: string }>): unknown => ({ items: items.filter((one): boolean => one.name.endsWith('.dcm')).sort((a, b): number => parseInt(a.name, 10) - parseInt(b.name, 10)), order: 'filename' }),
}));
jest.unstable_mockModule('../src/core/handlerRun.js', () => ({ exitCode_set: (): void => undefined }));
jest.unstable_mockModule('../src/core/sink.js', () => ({ sink_dataLine: (): void => undefined, sink_errLine: (): void => undefined }));
jest.unstable_mockModule('../src/builtins/utils.js', () => ({ error_stripDebugPrefix: (text: string): string => text }));

const { pacsImages_run, pacsStudy_run } = await import('../src/builtins/net/study.js');
const { pacsImagesModelSchema, pacsStudyModelSchema } = await import('@fnndsc/menu');

/** One study. */
function study_make(uid: string, more: Partial<StudyEntry> = {}): StudyEntry {
  return {
    pacs: 'SITE', studyUID: uid, patientId: 'P1', patientName: 'ANON^ONE', birthDate: '', sex: 'F', date: `2026-0${uid}-01`, description: 'MR BRAIN',
    accession: '', modalities: ['MR'], folder: `/SERVICES/PACS/SITE/P1/${uid}`, registeredAt: '2026-01-01T00:00:00Z', series: [{ id: 1, uid: `${uid}.1`, description: 'AX T1', protocol: 't1', modality: 'MR', leaf: '00001-AX_T1-aaaaaaa' }, { id: 2, uid: `${uid}.2`, description: 'SAG MPRAGE', protocol: 'tfl3d', modality: 'MR', leaf: '00002-SAG_MPRAGE-bbbbbbb' }], ...more,
  };
}

/** One series. */
function series_make(number: number, modality: string): StudySeries {
  return { seriesUID: `u${String(number)}`, number, description: `S${String(number)}`, protocol: '', modality, folder: `/SERVICES/PACS/SITE/P1/1/${String(number)}-x`, registeredAt: '2026-01-01T00:00:00Z' };
}

beforeEach((): void => {
  jest.clearAllMocks();
  complete = true;
  held = [study_make('1'), study_make('2'), study_make('3', { pacs: 'OTHER' }), study_make('4', { patientId: 'P9' })];
  seriesMock.mockResolvedValue([series_make(1, 'SR'), series_make(2, 'MR'), series_make(3, 'MR')]);
  peekMock.mockResolvedValue({ count: 40, middle: '/m.dcm' });
});

describe('pacs study', () => {
  it('finds a study by its identifier, its folder and a path in it', async () => {
    for (const which of ['1', '/SERVICES/PACS/SITE/P1/1', '/SERVICES/PACS/SITE/P1/1/', '/SERVICES/PACS/SITE/P1/1/2-x']) {
      expect(pacsStudyModelSchema.parse((await pacsStudy_run(which, false)).model?.data).study.studyUID).toBe('1');
    }
  });

  it('gives the same patient\'s other studies, and not another site\'s with the same number', async () => {
    const model = pacsStudyModelSchema.parse((await pacsStudy_run('1', false)).model?.data);
    expect(model.others.map((one): string => one.studyUID)).toEqual(['2']);
  });

  it('calls no two studies with no patient number the same patient\'s', async () => {
    held = [study_make('1', { patientId: '' }), study_make('2', { patientId: '' })];
    expect(pacsStudyModelSchema.parse((await pacsStudy_run('1', false)).model?.data).others).toEqual([]);
  });

  it('looks only at series with images, and keeps one it could not look at', async () => {
    peekMock.mockRejectedValueOnce(new Error('slow'));
    const model = pacsStudyModelSchema.parse((await pacsStudy_run('1', true)).model?.data);
    expect(peekMock).toHaveBeenCalledTimes(2);
    expect(model.series.map((one): unknown => [one.images, one.count])).toEqual([[false, undefined], [true, undefined], [true, 40]]);
  });

  it('answers a study it knows without waiting for the index to be brought up to date', async () => {
    topUp = new Promise((): void => undefined);
    try {
      expect((await pacsStudy_run('1', false)).status).toBe('ok');
    } finally {
      topUp = Promise.resolve();
    }
  });

  it('asks nothing of each series unless told to look', async () => {
    await pacsStudy_run('1', false);
    expect(peekMock).not.toHaveBeenCalled();
  });

  it('says a study is gone, unknown, or perhaps not read yet', async () => {
    seriesMock.mockResolvedValue([]);
    expect((await pacsStudy_run('1', false)).renderedErr).toContain('no longer in ChRIS');
    expect((await pacsStudy_run('zz', false)).renderedErr).toContain('no study in ChRIS is zz');
    complete = false;
    expect((await pacsStudy_run('zz', false)).renderedErr).toContain('still being read');
  });

  it('says why CUBE did not answer', async () => {
    seriesMock.mockRejectedValue(new Error('No server response!'));
    expect(await pacsStudy_run('1', false)).toMatchObject({ status: 'error', renderedErr: expect.stringContaining('No server response!') });
  });
});

describe('pacs images', () => {
  it('lists the images in scrolling order, and what they weigh', async () => {
    filesMock.mockResolvedValue([{ path: '/f/10-a.dcm', size: 5 }, { path: '/f/2-b.dcm', size: 7 }, { path: '/f/notes.txt', size: 1 }]);
    expect(pacsImagesModelSchema.parse((await pacsImages_run('/f/')).model?.data)).toEqual({ folderPath: '/f', files: ['/f/2-b.dcm', '/f/10-a.dcm'], order: 'filename', bytes: 12 });
  });

  it('refuses a folder with no images, and says why a listing failed', async () => {
    filesMock.mockResolvedValue([]);
    expect((await pacsImages_run('/f')).renderedErr).toContain('no images in /f');
    filesMock.mockRejectedValue(new Error('not connected to ChRIS'));
    expect((await pacsImages_run('/f')).renderedErr).toContain('not connected');
  });
});
