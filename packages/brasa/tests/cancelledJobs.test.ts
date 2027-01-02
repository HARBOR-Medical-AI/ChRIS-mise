/**
 * @file What a listing says of a feed's cancelled jobs.
 */
import { describe, it, expect } from '@jest/globals';
import { cancelled_lines } from '../src/builtins/res/cancelledJobs.js';

describe('cancelled_lines', () => {
  it('counts them, and gives each reason once with its jobs', () => {
    expect(cancelled_lines(3, 6, [{ id: 8, errorCode: 'CODE01' }, { id: 9, errorCode: '' }, { id: 10, errorCode: 'CODE01' }])).toEqual([
      '3 of 6 jobs were cancelled',
      '8, 10: ChRIS could not start it (CODE01)',
      '9: ChRIS gave no error: someone stopped it, or a job before it did not finish',
    ]);
  });

  it('says nothing of a reason it does not know, and nothing at all when none was', () => {
    expect(cancelled_lines(1, 2, [{ id: 8 }])).toEqual(['1 of 2 jobs was cancelled']);
    expect(cancelled_lines(0, 2, [])).toEqual([]);
  });
});
