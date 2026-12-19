/**
 * @file Tests for the activity contract: the state model, the one stale rule, the clock texts, the segment and the adapters.
 *
 * @module
 */

import { describe, expect, it } from '@jest/globals';

import {
  ACTIVITY_IDLE,
  ACTIVITY_STALE_MS,
  ACTIVITY_STATES,
  ACTIVITY_WORDS,
  activity_derive,
  activityFromProgress_derive,
  progress_text,
  activityFromWarmup_derive,
  activity_isLive,
  activity_isStale,
  activity_segment,
  age_text,
  elapsed_text,
  span_text,
  wallClock_text,
  type Activity,
} from '../src/activity';

const NOW: number = Date.parse('2026-12-19T15:10:00Z');
const running: Activity = { ...ACTIVITY_IDLE, state: 'running', what: 'destroy', since: '2026-12-19T15:07:48Z', heardAt: NOW - 5_000, waiting: 'Resource Manager destroy job in progress · 41 of 79 destroyed' };

describe('the clock texts', (): void => {
  it('reads a live clock', (): void => {
    expect([elapsed_text(0), elapsed_text(42_400), elapsed_text(192_000), elapsed_text(3_725_000), elapsed_text(-5_000)]).toEqual(['0:00', '0:42', '3:12', '1:02:05', '0:00']);
  });

  it('reads a settled span', (): void => {
    expect([span_text(42_000), span_text(185_000), span_text(7_800_000), span_text(52 * 3_600_000), span_text(-1)]).toEqual(['42 s', '3 m 05 s', '2 h 10 m', '2 d 4 h', '0 s']);
  });

  it('reads an age', (): void => {
    expect([age_text(40_000), age_text(240_000), age_text(3 * 3_600_000), age_text(72 * 3_600_000)]).toEqual(['40 S AGO', '4 MIN AGO', '3 H AGO', '3 D AGO']);
  });

  it('reads a wall clock in UTC', (): void => {
    expect([wallClock_text('2026-12-19T15:42:10Z'), wallClock_text('2026-12-19T10:42:10-05:00'), wallClock_text('not a time')]).toEqual(['15:42 UTC', '15:42 UTC', '?']);
  });
});

describe('the state model', (): void => {
  it('names every state with a word', (): void => {
    for (const state of ACTIVITY_STATES) expect(ACTIVITY_WORDS[state]).toMatch(/^[A-Z ]+$/);
  });

  it('draws live work breathing, with its clock from when it began and what it waits on', (): void => {
    const look = activity_derive(running, NOW);
    expect([look.state, look.word, look.clock, look.at, look.detail, look.breathes, look.since]).toEqual(['running', 'RUNNING', '2:12', '15:07 UTC', running.waiting, true, running.since]);
    expect(activity_isLive(look)).toBe(true);
  });

  it('takes a surface\'s own word, never its own state', (): void => {
    const look = activity_derive(running, NOW, { running: 'REMOVING' });
    expect([look.word, look.state, look.breathes]).toEqual(['REMOVING', 'running', true]);
  });

  it('draws no clock when it is not known when work began', (): void => {
    expect(activity_derive({ ...running, since: null }, NOW).clock).toBeNull();
  });

  it('passes an end straight through, with how long it took and when', (): void => {
    const done = activity_derive({ ...running, state: 'done', endedAt: '2026-12-19T15:09:53Z' }, NOW, { done: 'GONE' });
    expect([done.state, done.word, done.clock, done.at, done.breathes, done.detail]).toEqual(['done', 'GONE', 'TOOK 2 m 05 s', '15:09 UTC', false, null]);
    const failed = activity_derive({ ...running, state: 'failed', endedAt: null, reason: 'the job failed' }, NOW);
    expect([failed.word, failed.clock, failed.detail, failed.breathes]).toEqual(['FAILED', null, 'the job failed', false]);
    expect(activity_derive(ACTIVITY_IDLE, NOW).breathes).toBe(false);
  });

  it('says a retry\'s try, when the next begins, and why', (): void => {
    const look = activity_derive({ ...running, state: 'retrying', attempt: 3, nextTryAt: Date.parse('2026-12-19T15:42:00Z'), reason: 'timeout', waiting: null }, NOW);
    expect([look.word, look.detail, look.breathes]).toEqual(['RETRYING', 'try 3 at 15:42 UTC · timeout', true]);
  });

  it('counts how far, or paces when it cannot', (): void => {
    expect(activity_derive({ ...running, progress: { current: 41, total: 82, unit: 'resources' } }, NOW).fraction).toBe(0.5);
    expect(activity_derive({ ...running, progress: { percent: 25 } }, NOW).fraction).toBe(0.25);
    expect(activity_derive({ ...running, progress: { current: 3, total: null, unit: null } }, NOW).fraction).toBeNull();
  });

  it('says how far in words while live or stale, and nothing once ended', (): void => {
    const transfer = { ...running, progress: { current: 210, total: 1100, unit: 'MB' } };
    expect(activity_derive(transfer, NOW).count).toBe('210 of 1,100 MB');
    expect(activity_derive({ ...transfer, heardAt: NOW - ACTIVITY_STALE_MS }, NOW).count).toBe('210 of 1,100 MB');
    expect(activity_derive({ ...transfer, state: 'done', endedAt: '2026-12-19T15:09:53Z' }, NOW).count).toBeNull();
    expect(activity_derive(running, NOW).count).toBeNull();
    expect([progress_text({ current: 1234, total: null, unit: 'MB' }), progress_text({ percent: 41.6 }), progress_text({ current: 3, total: 9, unit: null })]).toEqual(['1,234 MB', '42%', '3 of 9']);
  });
});

describe('the one stale rule', (): void => {
  it('turns live work not heard for the threshold into LAST HEARD, still, with how long ago', (): void => {
    const look = activity_derive({ ...running, heardAt: NOW - ACTIVITY_STALE_MS }, NOW);
    expect([look.state, look.word, look.clock, look.breathes]).toEqual(['stale', 'LAST HEARD RUNNING', '3 MIN AGO', false]);
    expect(activity_isLive(look)).toBe(false);
  });

  it('holds just under the threshold', (): void => {
    expect(activity_derive({ ...running, heardAt: NOW - ACTIVITY_STALE_MS + 1 }, NOW).state).toBe('running');
  });

  it('stales followed work that has said nothing, never work that has ended', (): void => {
    expect(activity_isStale('running', 0, true, NOW)).toBe(true);
    expect(activity_isStale('running', NOW - 1000, true, NOW)).toBe(false);
    expect(activity_isStale('done', 0, false, NOW)).toBe(false);
    expect(activity_isStale('waiting', 0, false, NOW)).toBe(true);
  });
});

describe('the plain-text segment', (): void => {
  it('says live work with its clock and wait', (): void => {
    expect(activity_segment(activity_derive(running, NOW))).toBe(`running 2:12 · ${running.waiting ?? ''}`);
  });

  it('says stale work as last heard', (): void => {
    expect(activity_segment(activity_derive({ ...running, heardAt: NOW - 240_000 }, NOW))).toBe('last heard running 4 min ago');
  });

  it('says ended work with how long it took', (): void => {
    expect(activity_segment(activity_derive({ ...running, state: 'done', endedAt: '2026-12-19T15:10:53Z' }, NOW))).toBe('done · took 3 m 05 s');
    expect(activity_segment(activity_derive(ACTIVITY_IDLE, NOW))).toBe('not started');
  });
});

describe('the adapters', (): void => {
  it('reads a progress event', (): void => {
    expect(activityFromProgress_derive({ operation: 'pull', phase: 'transferring', current: 3, total: 10, unit: 'series' }, NOW)).toMatchObject({ state: 'running', what: 'pull', progress: { current: 3, total: 10, unit: 'series' } });
    expect(activityFromProgress_derive({ operation: 'pull', phase: 'retrying', reason: 'busy' }, NOW)).toMatchObject({ state: 'retrying', reason: 'busy' });
    expect(activityFromProgress_derive({ operation: 'pull', phase: 'watching', status: 'stalled' }, NOW)).toMatchObject({ state: 'failed', reason: 'stalled' });
    expect(activityFromProgress_derive({ operation: 'upload', phase: 'complete', percent: 100 }, NOW)).toMatchObject({ state: 'done', progress: { percent: 100 } });
    expect(activityFromProgress_derive({ operation: 'task', phase: 'failed', reason: 'gone' }, NOW)).toMatchObject({ state: 'failed', reason: 'gone' });
  });

  it('reads the index warm-up, its retry once', (): void => {
    expect(activityFromWarmup_derive({ loaded: 3, total: 10, unit: 'feeds', feeds: [{ id: 42, loaded: 5, total: 9 }] }, NOW)).toMatchObject({ state: 'running', what: 'INDEX', waiting: 'feed 42: 5 of 9' });
    expect(activityFromWarmup_derive({ loaded: 3, retry: { attempt: 2, error: 'timeout', nextAt: NOW + 10_000 } }, NOW)).toMatchObject({ state: 'retrying', attempt: 2, reason: 'timeout' });
    expect(activityFromWarmup_derive({ loaded: 3, state: 'failed' }, NOW).state).toBe('failed');
    expect(activityFromWarmup_derive({ loaded: 10, total: 10 }, NOW).state).toBe('done');
  });
});
