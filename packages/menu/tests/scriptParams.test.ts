/** @file A script's settings, read from its `@param` lines with what is written above each. */
import { describe, expect, it } from '@jest/globals';
import { scriptParams_read } from '../src/scriptParams.js';

describe('a script\'s settings', () => {
  it('reads each with its default, its kind of default, and the comment directly above it', () => {
    const text: string = '# A script.\n@name x\n# What to call it.\n# Lower case.\n@param NAME\n@param  PLANE = 1x8/24\n# Left empty, none.\n@param HOST =\n\ncluster new ${NAME}\n';
    expect(scriptParams_read(text)).toEqual([
      { name: 'NAME', about: 'What to call it. Lower case.' },
      { name: 'PLANE', fallback: '1x8/24', about: '' },
      { name: 'HOST', fallback: '', about: 'Left empty, none.' },
    ]);
    expect(scriptParams_read('cluster status\n')).toEqual([]);
  });
});
