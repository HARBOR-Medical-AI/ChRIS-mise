/**
 * @file `--yes` answers a line's yes/no questions and nothing else: the
 * question is printed on the error channel, a line inside answers for itself,
 * and a name typed back is still asked.
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { envelope_ok } from '@fnndsc/menu';
import { BufferSink, command_declare, declaredCommand_run, HeadlessSurface, repl_confirm, repl_question, sink_set, surface_set, YES_OPTION, type CommandDeclaration, type PromptRequest } from '../src/core.js';

describe('--yes', () => {
  let asked: string[];
  let said: string[];
  const build: CommandDeclaration = command_declare({
    name: 'build', grammar: { options: { yes: YES_OPTION } }, help: { summary: 'Build', description: 'Builds.' },
    handler: async () => envelope_ok(String(await repl_confirm('Build store? [y/N]'))),
  }) as unknown as CommandDeclaration;
  const outer: CommandDeclaration = command_declare({
    name: 'outer', grammar: { options: { yes: YES_OPTION } }, help: { summary: 'Outer', description: 'Runs build.' },
    handler: async () => envelope_ok(`${(await declaredCommand_run(build, [])).rendered} ${await repl_question('Type its name:')}`),
  }) as unknown as CommandDeclaration;

  beforeEach(() => {
    asked = [];
    said = [];
    surface_set(Object.assign(new HeadlessSurface(), { prompt: async (request: PromptRequest): Promise<string> => { asked.push(request.message); return 'no'; } }));
    sink_set(Object.assign(new BufferSink(), { err_write: (chunk: string | Buffer): void => { said.push(String(chunk)); } }));
  });
  afterEach(() => { surface_set(new HeadlessSurface()); });

  it('answers yes unasked, and prints the question with its answer', async () => {
    expect((await declaredCommand_run(build, ['--yes'])).rendered).toBe('true');
    expect((await declaredCommand_run(build, ['-y'])).rendered).toBe('true');
    expect(asked).toEqual([]);
    expect(said[0]).toBe('Build store? [y/N] y (--yes)\n');
  });

  it('asks without it', async () => {
    expect((await declaredCommand_run(build, [])).rendered).toBe('false');
    expect(asked).toEqual(['Build store? [y/N]']);
  });

  it('does not reach a line run inside, nor a name typed back', async () => {
    expect((await declaredCommand_run(outer, ['--yes'])).rendered).toBe('false no');
    expect(asked).toEqual(['Build store? [y/N]', 'Type its name:']);
  });
});
