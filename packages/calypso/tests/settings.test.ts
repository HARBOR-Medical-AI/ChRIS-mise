/**
 * @file The daemon's settings a starter hands on, spelled once: the
 * operator's settings a porter passes through and the door it names.
 */
import { describe, it, expect } from '@jest/globals';
import { BIND_ENV, ELEVATION_CONFIRM_ENV, ELEVATION_URL_ENV, ELEVATION_USER_ENV, NO_PTY_ENV, OPERATOR_SETTINGS_ENV, UPLOAD_HELD_ENV, WEB_ROOT_ENV } from '../src/daemon/settings.js';
import { uploadCeiling_read, UPLOAD_HELD_DEFAULT } from '../src/daemon/uploadHold.js';
import { elevation_read } from '../src/daemon/elevation.js';

describe('calypso settings', () => {
  it('spells each setting as the daemon reads it', () => {
    expect(WEB_ROOT_ENV).toBe('CALYPSO_WEB_ROOT');
    expect(NO_PTY_ENV).toBe('CALYPSO_NO_PTY');
    expect(UPLOAD_HELD_ENV).toBe('CALYPSO_UPLOAD_HELD');
    expect(BIND_ENV).toBe('CALYPSO_BIND');
    expect(ELEVATION_URL_ENV).toBe('CALYPSO_ELEVATION_URL');
    expect(ELEVATION_USER_ENV).toBe('CALYPSO_ELEVATION_USER');
    expect(ELEVATION_CONFIRM_ENV).toBe('CALYPSO_ELEVATION_CONFIRM');
  });

  it('lists the operator settings a porter passes through, and not the bind address', () => {
    expect(OPERATOR_SETTINGS_ENV).toEqual([WEB_ROOT_ENV, NO_PTY_ENV, UPLOAD_HELD_ENV]);
    expect(OPERATOR_SETTINGS_ENV).not.toContain(BIND_ENV);
  });

  it('reads the upload ceiling by the listed name', () => {
    expect(uploadCeiling_read({ [UPLOAD_HELD_ENV]: '1024' })).toBe(1024);
    expect(uploadCeiling_read({})).toBe(UPLOAD_HELD_DEFAULT);
  });

  it('reads the door by the names a porter sets', () => {
    expect(elevation_read({ [ELEVATION_URL_ENV]: 'https://cube.example.org/api/v1/', [ELEVATION_USER_ENV]: 'chris' })?.user).toBe('chris');
    expect(elevation_read({})).toBeNull();
  });
});
