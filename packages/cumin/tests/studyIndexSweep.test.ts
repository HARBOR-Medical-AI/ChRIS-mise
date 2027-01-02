/**
 * @file Unit tests for the study index, its walk of CUBE and its file, against a CUBE that answers as the real one
 * does: it filters by registration time, pages by offset, and keeps an order of its own.
 */
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

/** A series record as CUBE serves it. */
type Row = Record<string, unknown> & { id: number; creation_date: string };
/** What the walk asks with. */
type Ask = { min_creation_date?: string; max_creation_date?: string; limit: number; offset: number };

/** What the CUBE holds. */
let rows: Row[] = [];
/** Every question asked of it. */
let asks: Ask[] = [];
/** Changes a page before it is answered. */
let page_bend: (page: Row[], ask: Ask) => Row[] = (page: Row[]): Row[] => page;
/** Thrown instead of an answer, when set. */
let broken: Error | null = null;

jest.mock('../src/connect/chrisConnection', () => ({
  chrisConnection: {
    client_get: (): Promise<unknown> => Promise.resolve({
      getPACSSeriesList: (ask: Ask): Promise<unknown> => {
        asks.push(ask);
        if (broken !== null) return Promise.reject(broken);
        const from: number = ask.min_creation_date === undefined ? -Infinity : Date.parse(ask.min_creation_date);
        const until: number = ask.max_creation_date === undefined ? Infinity : Date.parse(ask.max_creation_date);
        const held: Row[] = rows.filter((row: Row): boolean => Date.parse(row.creation_date) >= from && Date.parse(row.creation_date) <= until);
        const page: Row[] = page_bend(held.slice(ask.offset, ask.offset + ask.limit), ask);
        return Promise.resolve({ totalCount: held.length, getItems: (): unknown[] => page.map((data: Row): unknown => ({ data })) });
      },
    }),
  },
}));

import { studyIndex_get, type StudyEntry } from '../src/cache/studyIndex.js';
import { studyCheckpoint_restore, studyCheckpoint_save, studyCheckpointPath_get } from '../src/cache/studyIndexCheckpoint.js';
import { identityEpoch_raise } from '../src/connect/identityEpoch.js';
import { studyIndex_ensure, studyIndexState_get, studyWalk_settle, STUDY_WALK_PAGE } from '../src/pacs/studyIndexSweep.js';

const DAY_MS: number = 24 * 60 * 60 * 1000;
const WHO: string = 'ann@http://cube/api/v1/';
let cache: string;
let cacheBefore: string | undefined;

/** One series, registered some days ago. */
function series_make(id: number, study: string, daysAgo: number, more: Record<string, unknown> = {}): Row {
  return {
    id, creation_date: new Date(Date.now() - daysAgo * DAY_MS).toISOString(), StudyInstanceUID: study, pacs_identifier: 'SITE',
    folder_path: `SERVICES/PACS/SITE/P1/${study}/${String(id)}`, PatientID: 'P1', PatientName: 'ANON^ONE', PatientBirthDate: null,
    PatientSex: 'F', StudyDate: '2026-12-01', StudyDescription: 'MR BRAIN', AccessionNumber: 'A1', Modality: 'MR', ...more,
  };
}

beforeEach((): void => {
  cacheBefore = process.env['XDG_CACHE_HOME'];
  cache = mkdtempSync(join(tmpdir(), 'study-index-'));
  process.env['XDG_CACHE_HOME'] = cache;
  rows = []; asks = []; broken = null;
  page_bend = (page: Row[]): Row[] => page;
  identityEpoch_raise(WHO);
});

afterEach(async (): Promise<void> => {
  await studyWalk_settle();
  if (cacheBefore === undefined) delete process.env['XDG_CACHE_HOME']; else process.env['XDG_CACHE_HOME'] = cacheBefore;
  rmSync(cache, { recursive: true, force: true });
});

describe('the study index', () => {
  it('folds series into studies, with each modality once and the folder they share', async () => {
    rows = [series_make(1, 's1', 1), series_make(2, 's1', 2, { Modality: 'SR', PatientName: '' }), series_make(3, 's2', 3)];
    expect((await studyIndex_ensure(WHO)).ok).toBe(true);
    const study: StudyEntry | undefined = studyIndex_get().studies_all().find((one: StudyEntry): boolean => one.studyUID === 's1');
    expect(study).toMatchObject({ modalities: ['MR', 'SR'], series: [{ id: 1 }, { id: 2 }], folder: '/SERVICES/PACS/SITE/P1/s1', patientName: 'ANON^ONE' });
    expect(studyIndex_get().studies_all()).toHaveLength(2);
  });

  it('passes over a series that names no study', async () => {
    rows = [series_make(1, '', 1), series_make(2, 's1', 1)];
    expect((await studyIndex_ensure(WHO)).ok).toBe(true);
    expect(studyIndexState_get()).toMatchObject({ complete: true, seriesHeld: 1, failure: null });
  });
});

describe('the walk', () => {
  /** More than one window's worth, over about two years. */
  function rows_fill(): void {
    rows = Array.from({ length: STUDY_WALK_PAGE * 6 }, (_: unknown, at: number): Row => series_make(at + 1, `s${String(at >> 2)}`, at / 4));
  }

  it('answers with the latest window, and reads the rest behind', async () => {
    rows_fill();
    const first = await studyIndex_ensure(WHO);
    expect(first.ok && first.value.complete).toBe(false);
    expect(first.ok && first.value.seriesHeld).toBeLessThan(40);
    await studyWalk_settle();
    expect(studyIndexState_get()).toMatchObject({ complete: true, seriesHeld: rows.length, failure: null });
  });

  it('asks only for what arrived since, once all is held', async () => {
    rows_fill();
    await studyIndex_ensure(WHO);
    await studyWalk_settle();
    rows.push(series_make(99_999, 'new', 0));
    asks = [];
    await studyIndex_ensure(WHO);
    expect(asks).toHaveLength(1);
    expect(asks[0]?.min_creation_date).toBeDefined();
    expect(studyIndexState_get().seriesHeld).toBe(rows.length);
  });

  it('splits a window that one answer cannot carry, and never asks past the first page', async () => {
    rows = Array.from({ length: STUDY_WALK_PAGE * 3 }, (_: unknown, at: number): Row => series_make(at + 1, `s${String(at)}`, at / 1000));
    await studyIndex_ensure(WHO);
    await studyWalk_settle();
    expect(studyIndexState_get()).toMatchObject({ complete: true, seriesHeld: rows.length });
    expect(asks.every((ask: Ask): boolean => ask.offset === 0)).toBe(true);
  });

  it('says so when CUBE lists fewer than it counts, and does not call the window read', async () => {
    rows = [series_make(1, 's1', 1), series_make(2, 's2', 1)];
    page_bend = (page: Row[], ask: Ask): Row[] => (ask.limit === 1 ? page : page.slice(0, 1));
    expect((await studyIndex_ensure(WHO)).ok).toBe(false);
    expect(studyIndexState_get()).toMatchObject({ complete: false, floor: null });
  });

  it('keeps what it has when CUBE stops answering, says why, and goes on at the next ask', async () => {
    rows_fill();
    await studyIndex_ensure(WHO);
    broken = new Error('CUBE is away');
    await studyWalk_settle();
    expect(studyIndexState_get()).toMatchObject({ complete: false, failure: 'CUBE is away' });
    expect(studyIndexState_get().seriesHeld).toBeGreaterThan(0);
    broken = null;
    await studyIndex_ensure(WHO);
    await studyWalk_settle();
    expect(studyIndexState_get()).toMatchObject({ complete: true, failure: null });
  });

  it('shares one preparation between those who ask at once', async () => {
    rows = [series_make(1, 's1', 1)];
    await Promise.all([studyIndex_ensure(WHO), studyIndex_ensure(WHO)]);
    expect(asks.filter((ask: Ask): boolean => ask.limit === STUDY_WALK_PAGE)).toHaveLength(1);
  });

  it('puts nothing of one identity into the index of the next', async () => {
    rows_fill();
    await studyIndex_ensure(WHO);
    const walk: Promise<void> = studyWalk_settle();
    identityEpoch_raise('bob@http://cube/api/v1/');
    await walk;
    await new Promise((done: (value: unknown) => void): void => { setTimeout(done, 50); });
    expect(studyIndex_get().studies_all()).toHaveLength(0);
  });
});

describe('the index on disk', () => {
  it('comes back whole, in a file its owner alone can read', async () => {
    rows = [series_make(1, 's1', 1), series_make(2, 's1', 2)];
    await studyIndex_ensure(WHO);
    await studyWalk_settle();
    await studyCheckpoint_save(WHO);
    const kept = studyIndex_get().snapshot_create();
    expect(statSync(studyCheckpointPath_get(WHO)).mode & 0o777).toBe(0o600);
    studyIndex_get().index_clear();
    expect(await studyCheckpoint_restore(WHO)).toBe(true);
    expect(studyIndex_get().snapshot_create()).toEqual(kept);
  });

  it('is not taken by anyone else', async () => {
    rows = [series_make(1, 's1', 1)];
    await studyIndex_ensure(WHO);
    await studyCheckpoint_save(WHO);
    studyIndex_get().index_clear();
    expect(await studyCheckpoint_restore('bob@http://cube/api/v1/')).toBe(false);
  });
});
