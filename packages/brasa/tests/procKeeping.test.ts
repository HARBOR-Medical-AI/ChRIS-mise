/**
 * @file Unit tests for how a readout says whether the /proc index is kept on
 * disk: the `proc stat` line, and the failure the prompt carries when a
 * write does not land.
 */

import { describe, it, expect } from '@jest/globals';
import { procKeeping_describe } from '../src/core/warmupFailures.js';
import { keepingFailure_merge } from '../src/core/warmupFailures.js';

describe('whether the /proc index is kept on disk', () => {
  it('says kept, and when it was last written', () => {
    expect(procKeeping_describe({ kept: true, writtenAt: '2026-12-16T18:25:00.000Z' }))
      .toEqual({ text: 'kept, last written 2026-12-16T18:25:00.000Z', tone: 'ok' });
  });

  it('says kept with nothing written yet while the feed list is read', () => {
    expect(procKeeping_describe({ kept: true })).toEqual({ text: 'kept, nothing written yet (the feed list is still being read)', tone: 'ok' });
  });

  it('says not kept, and why', () => {
    expect(procKeeping_describe({ kept: false, why: 'the session names no identity to keep it under' }))
      .toEqual({ text: 'not kept: the session names no identity to keep it under', tone: 'warn' });
  });

  it('says a failed write before anything else', () => {
    expect(procKeeping_describe({ kept: true, writtenAt: '2026-12-16T18:25:00.000Z', failure: 'ENOSPC' }))
      .toEqual({ text: 'write failed: ENOSPC', tone: 'warn' });
  });
});

describe('a failed checkpoint write at the prompt', () => {
  it('is carried as an On disk failure beside the others, replacing any held under that label', () => {
    const held = [{ label: 'Groups', message: 'down' }, { label: 'On disk', message: 'old' }];
    expect(keepingFailure_merge(held, 'ENOSPC')).toEqual([
      { label: 'Groups', message: 'down' },
      { label: 'On disk', message: '/proc index not written: ENOSPC' },
    ]);
  });

  it('leaves the failures as they are once a write lands', () => {
    const held = [{ label: 'Groups', message: 'down' }];
    expect(keepingFailure_merge(held, undefined)).toBe(held);
  });
});
