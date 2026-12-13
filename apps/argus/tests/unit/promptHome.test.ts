/**
 * @file The session's home is the backend's to name.
 *
 * The files panes start their trail at `~` under the home the prompt context
 * names; a backend that names none leaves the surface with no home, never
 * one made up from the user's name.
 */
import { describe, it, expect } from '@jest/globals';
import type { PromptContext } from '@fnndsc/menu';

import { promptHome_take } from '../../src/console/promptBar.js';

const context: PromptContext = {
  user: 'rudolph',
  uri: '',
  cwd: '/',
  pacsserver: null,
  physicalMode: false,
  lastExitCode: 0,
  lastCommandDurationMs: 0,
} as PromptContext;

describe('promptHome_take', () => {
  it('takes the home the backend names', () => {
    expect(promptHome_take({ ...context, home: '/home/oci-admin' })).toBe('/home/oci-admin');
  });

  it('assumes none from the user when the backend names no home', () => {
    expect(promptHome_take({ ...context })).toBeNull();
    expect(promptHome_take({ ...context, home: '' })).toBeNull();
  });
});
