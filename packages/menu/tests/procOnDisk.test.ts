/**
 * The on-disk line every surface draws for the /proc index.
 */
import { describe, expect, it } from '@jest/globals';

import { procOnDisk_format } from '../src/procOnDisk.js';

describe('procOnDisk_format', () => {
  const now: Date = new Date(2026, 11, 18, 16, 0);

  it('says the size, the feeds saved, and the time of the last write today', () => {
    const writtenAt: string = new Date(2026, 11, 18, 15, 38).toISOString();
    expect(procOnDisk_format({ bytes: 1_363_149, feeds: 5035, writtenAt }, now)).toBe('1.3 MB · 5,035 feeds · 15:38');
  });

  it('names the day of a write before today, and one feed as one', () => {
    const writtenAt: string = new Date(2026, 11, 17, 9, 5).toISOString();
    expect(procOnDisk_format({ bytes: 512, feeds: 1, writtenAt }, now)).toBe('512 B · 1 feed · Dec 17 09:05');
  });
});
