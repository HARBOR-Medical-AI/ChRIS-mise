/**
 * @file Tests for the words a Trusted Domain's state wears: RUNNING for what stands, TORN DOWN for what is gone, BUSY while a command runs.
 *
 * @module
 */

import { describe, expect, it } from '@jest/globals';

import { CLUSTER_CONDITIONS } from '../src/substrate.js';
import { VM_STATES } from '../src/script.js';
import { BUSY_WORD, clusterConditionWord_render, RUNNING_WORD, TORN_DOWN_WORD, vmStateWord_render } from '../src/stateWords.js';

describe('the state words', () => {
  it('reads a cluster that stands as RUNNING and one torn down as TORN DOWN; the rest as their key', () => {
    expect(clusterConditionWord_render('UP')).toBe('RUNNING');
    expect(clusterConditionWord_render('SERVING')).toBe('RUNNING');
    expect(clusterConditionWord_render('GONE')).toBe('TORN DOWN');
    for (const condition of CLUSTER_CONDITIONS.filter((one): boolean => !['UP', 'SERVING', 'GONE'].includes(one))) {
      expect(clusterConditionWord_render(condition)).toBe(condition);
    }
  });

  it('reads a VM built as RUNNING and one gone as TORN DOWN; the rest upper-cased', () => {
    expect(vmStateWord_render('built')).toBe(RUNNING_WORD);
    expect(vmStateWord_render('gone')).toBe(TORN_DOWN_WORD);
    expect(vmStateWord_render('data kept')).toBe('DATA KEPT');
    expect(VM_STATES.map(vmStateWord_render)).toEqual(['DECLARED', 'DATA ONLY', 'DATA KEPT', 'RUNNING', 'TORN DOWN', 'FOUND']);
  });

  it('keeps BUSY apart from RUNNING, so RUNNING has one meaning', () => {
    expect(BUSY_WORD).toBe('BUSY');
    expect(BUSY_WORD).not.toBe(RUNNING_WORD);
  });
});
