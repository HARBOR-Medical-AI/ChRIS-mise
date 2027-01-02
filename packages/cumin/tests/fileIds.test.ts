import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { FILE_ID_KEEP_MS, FILE_IDS_MAX, pacsFileId_get, pacsFileId_note } from '../src/pacs/fileIds';
import { identityEpoch_raise } from '../src/connect/identityEpoch';

describe('ids of imaging files', () => {
  afterEach(() => { jest.useRealTimers(); });

  it('keeps an id for a while, and the latest one', () => {
    jest.useFakeTimers();
    pacsFileId_note('/a', 1);
    pacsFileId_note('/a', 2);
    expect(pacsFileId_get('/a')).toBe(2);
    expect(pacsFileId_get('/b')).toBeNull();
    jest.advanceTimersByTime(FILE_ID_KEEP_MS);
    expect(pacsFileId_get('/a')).toBeNull();
  });

  it('drops the first noted when full, and all at a change of identity', () => {
    for (let at = 0; at <= FILE_IDS_MAX; at += 1) pacsFileId_note(`/f${String(at)}`, at);
    expect(pacsFileId_get('/f0')).toBeNull();
    expect(pacsFileId_get('/f1')).toBe(1);
    identityEpoch_raise('bob@http://cube/');
    expect(pacsFileId_get('/f1')).toBeNull();
  });
});
