/**
 * @file Tests for `pacs studies`: what matches, what is shown first, and what the list says it leaves out.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { StudyEntry, StudyIndexState } from '@fnndsc/cumin';
import { errorStack } from '@fnndsc/fond';

const ensureMock = jest.fn<(identity: string) => Promise<{ ok: boolean; value?: StudyIndexState }>>();
let held: StudyEntry[] = [];
let who: string | null = 'ann@http://cube/api/v1/';
let epoch: number = 1;
let savedLogin: string | null = null;
let out: string[] = [];
let err: string[] = [];

jest.unstable_mockModule('@fnndsc/cumin', () => ({ seriesNumber_parse: (leaf: string): number => Number(leaf.slice(0, 5)), chrisConnection: { savedLogin_name: async (): Promise<string | null> => savedLogin }, studyIndex_ensure: ensureMock, studyIndex_get: (): unknown => ({ studies_all: (): StudyEntry[] => held }) }));
jest.unstable_mockModule('@fnndsc/cumin/identity-epoch', () => ({ identityName_get: (): string | null => who, identityEpoch_get: (): number => epoch }));
jest.unstable_mockModule('../src/core/handlerRun.js', () => ({ exitCode_set: (): void => undefined }));
jest.unstable_mockModule('../src/core/sink.js', () => ({ sink_dataLine: (line: string): void => { out.push(line); }, sink_errLine: (line: string): void => { err.push(line); } }));
jest.unstable_mockModule('../src/builtins/utils.js', () => ({ error_stripDebugPrefix: (text: string): string => text }));

const { pacsStudies_run } = await import('../src/builtins/net/studies.js');
const { heldSeries_find } = await import('../src/builtins/net/heldSeries.js');
const { pacsSeriesList_run } = await import('../src/builtins/net/seriesList.js');
const { answerAdapters_register } = await import('../src/session/answerAdapters.js');
const { listingOperands_extract } = await import('../src/core/listing.js');
const { pacsSeriesListModelSchema, pacsStudiesModelSchema } = await import('@fnndsc/menu');

/** One study. */
function study_make(uid: string, date: string, more: Partial<StudyEntry> = {}): StudyEntry {
  return {
    pacs: 'SITE', studyUID: uid, patientId: `P-${uid}`, patientName: 'ANON^ONE', birthDate: '', sex: 'F', date, description: 'MR BRAIN',
    accession: 'A1', modalities: ['MR'], folder: `/SERVICES/PACS/SITE/${uid}`, registeredAt: `${date}T10:00:00Z`, series: [{ id: 1, uid: `${uid}.1`, description: 'AX T1', protocol: 't1', modality: 'MR', leaf: '00001-AX_T1-aaaaaaa' }, { id: 2, uid: `${uid}.2`, description: 'SAG MPRAGE', protocol: 'tfl3d', modality: 'MR', leaf: '00002-SAG_MPRAGE-bbbbbbb' }], ...more,
  };
}

beforeEach((): void => {
  out = []; err = []; who = 'ann@http://cube/api/v1/'; epoch = 1; savedLogin = null;
  held = [study_make('old', '2025-01-01'), study_make('new', '2026-12-01'), study_make('chest', '2026-06-01', { modalities: ['CT'], description: 'CT CHEST' })];
  ensureMock.mockResolvedValue({ ok: true, value: { complete: true, floor: '2020-01-01T00:00:00Z', seriesHeld: 6, failure: null } });
});

describe('pacs studies', () => {
  it('lists the latest first, as a model a surface can read', async () => {
    const model = pacsStudiesModelSchema.parse((await pacsStudies_run([], undefined)).model?.data);
    expect(model.studies.map((one): string => one.studyUID)).toEqual(['new', 'chest', 'old']);
    expect(model).toMatchObject({ matched: 3, held: 3, complete: true, since: null });
  });

  it('wants every word, in any case, wherever it is', async () => {
    const model = pacsStudiesModelSchema.parse((await pacsStudies_run(['BRAIN', 'p-old'], undefined)).model?.data);
    expect(model.studies.map((one): string => one.studyUID)).toEqual(['old']);
  });

  it('says what a limit leaves out, and leaves out nothing at 0', async () => {
    const model = pacsStudiesModelSchema.parse((await pacsStudies_run([], '1')).model?.data);
    expect(model).toMatchObject({ matched: 3 });
    expect(model.studies).toHaveLength(1);
    expect(out.join('\n')).toContain('1 of 3 studies');
    expect(pacsStudiesModelSchema.parse((await pacsStudies_run([], '0')).model?.data).studies).toHaveLength(3);
  });

  it('says that older studies are still being read', async () => {
    ensureMock.mockResolvedValue({ ok: true, value: { complete: false, floor: '2026-11-01T00:00:00Z', seriesHeld: 6, failure: null } });
    await pacsStudies_run([], undefined);
    expect(out.join('\n')).toContain('Still reading older studies: so far those that reached ChRIS since 2026-11-01');
  });

  it('refuses a limit that is no count, and a session with nobody in it', async () => {
    expect((await pacsStudies_run([], 'ten')).status).toBe('error');
    who = null;
    expect(await pacsStudies_run([], undefined)).toMatchObject({ status: 'error', renderedErr: expect.stringContaining('not connected to ChRIS') });
  });

  it('lists for the saved login in a session begun from one, which has named nobody yet', async () => {
    epoch = 0; who = null; savedLogin = 'bo@http://cube/api/v1/';
    expect((await pacsStudies_run([], undefined)).status).toBe('ok');
    expect(ensureMock).toHaveBeenLastCalledWith('bo@http://cube/api/v1/');
  });

  it('reads nobody\'s index after a logout, though a login is still on disk', async () => {
    epoch = 1; who = null; savedLogin = 'bo@http://cube/api/v1/';
    expect((await pacsStudies_run([], undefined)).status).toBe('error');
  });

  it('says in its answer that CUBE refused, and which group lets a person in', async () => {
    ensureMock.mockImplementation(async () => {
      errorStack.stack_push('error', 'studies: You do not have permission to perform this action.');
      return { ok: false };
    });
    expect((await pacsStudies_run([], undefined)).renderedErr).toContain('pacs_users');
    expect(err).toEqual([]);
  });
});

describe('pacs series', () => {
  beforeEach((): void => { answerAdapters_register(); });

  it('finds series by what they are called, across studies, the latest study first', async () => {
    const model = pacsSeriesListModelSchema.parse((await pacsSeriesList_run(['MPRAGE'], undefined)).model?.data);
    expect(model.series.map((one): string => `${one.studyUID} ${one.description}`)).toEqual(['new SAG MPRAGE', 'chest SAG MPRAGE', 'old SAG MPRAGE']);
    expect(model).toMatchObject({ matched: 3, studies: 3, held: 6 });
    expect(out.join('\n')).toContain('@SER3');
  });

  it('takes a word from the protocol, and another from the study', async () => {
    const model = pacsSeriesListModelSchema.parse((await pacsSeriesList_run(['tfl3d', 'chest'], undefined)).model?.data);
    expect(model.series.map((one): string => one.folderPath)).toEqual(['/SERVICES/PACS/SITE/chest/00002-SAG_MPRAGE-bbbbbbb']);
  });

  it('cuts at the limit, and says of how many', async () => {
    const model = pacsSeriesListModelSchema.parse((await pacsSeriesList_run([], '3')).model?.data);
    expect(model.series.map((one): number | null => one.number)).toEqual([1, 2, 1]);
    expect(out.join('\n')).toContain('3 of 6 series in 3 studies');
    expect((await pacsSeriesList_run([], '-1')).status).toBe('error');
  });

  it('hands its rows on as folders, which is what a cohort takes', async () => {
    const answer = await pacsSeriesList_run(['mprage', 'p-old'], undefined);
    expect(listingOperands_extract(answer.model as never)).toEqual(['/SERVICES/PACS/SITE/old/00002-SAG_MPRAGE-bbbbbbb']);
  });

  it('knows a folder it has listed, and no other', () => {
    const found = heldSeries_find(['/SERVICES/PACS/SITE/old/00001-AX_T1-aaaaaaa', '/SERVICES/PACS/SITE/old/elsewhere', '/home/ann']);
    expect([...found.keys()]).toEqual(['/SERVICES/PACS/SITE/old/00001-AX_T1-aaaaaaa']);
  });
});
