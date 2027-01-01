/**
 * @file The two POSIX expansions of a value that may be absent: `${X:-word}`
 * and `${X:+word}`. Only these may expand to nothing; a plain `${X}` with
 * nothing there still refuses its line.
 */
import { describe, it, expect, jest, beforeEach } from '@jest/globals';

jest.unstable_mockModule('../src/session/index.js', () => ({
  session: { getCWD: async (): Promise<string> => '/home/chris' },
}));

const { shellWords_tokenize, shellWords_referencesExpand } = await import('../src/lib/parser.js');
const { reference_resolve, reference_refusal, unresolvedStands_run } = await import('../src/core/expansion.js');
const { variableScope_run } = await import('../src/core/variables.js');
const { manifest_parse } = await import('../src/builtins/res/play.js');

/** The parameters a play would hold: set, set empty, and a host with a space-free value. */
const PARAMS: Map<string, string> = new Map([
  ['HOST', 'blt.chrisproject.org'],
  ['EMPTY', ''],
  ['NAME', 'blt'],
  ['LABEL', 'sag cohort'],
]);

/**
 * Expands a line inside a play holding PARAMS, as the dispatcher expands it.
 *
 * @param line - The line.
 * @returns Its words, or the refusal.
 */
async function words_expand(line: string): Promise<string[] | { refused: string }> {
  return await variableScope_run(PARAMS, async (): Promise<string[] | { refused: string }> => {
    const expanded = await shellWords_referencesExpand(shellWords_tokenize(line), reference_resolve);
    return expanded.ok ? expanded.words.map((word): string => word.value) : { refused: reference_refusal(expanded.missing) };
  });
}

beforeEach(() => {
  delete process.env.MISE_COND_UNSET;
});

describe('${X:-word}: X when set and not empty, else word', () => {
  it('takes X when it is set', async () => {
    expect(await words_expand('deploy --host ${HOST:-cube}')).toEqual(['deploy', '--host', 'blt.chrisproject.org']);
  });

  it('takes the word when X is set and empty, or unset', async () => {
    expect(await words_expand('deploy --host ${EMPTY:-cube}')).toEqual(['deploy', '--host', 'cube']);
    expect(await words_expand('deploy --host ${MISE_COND_UNSET:-cube}')).toEqual(['deploy', '--host', 'cube']);
  });

  it('reads an empty environment value as empty', async () => {
    process.env.MISE_COND_UNSET = '';
    expect(await words_expand('echo ${MISE_COND_UNSET:-fallback}')).toEqual(['echo', 'fallback']);
  });

  it('leaves no operand for an empty word with X empty, bare', async () => {
    expect(await words_expand('echo ${EMPTY:-} end')).toEqual(['echo', 'end']);
  });
});

describe('${X:+word}: word when X is set and not empty, else nothing', () => {
  it('gives the word, split where its own unquoted spaces split it, with references in it expanded', async () => {
    expect(await words_expand('chris deploy ${NAME} ${HOST:+--cube-host ${HOST}} --profile minimal'))
      .toEqual(['chris', 'deploy', 'blt', '--cube-host', 'blt.chrisproject.org', '--profile', 'minimal']);
  });

  it('drops out of the line when X is empty: an argument that was only it vanishes', async () => {
    expect(await words_expand('chris deploy ${NAME} ${EMPTY:+--cube-host ${EMPTY}} --profile minimal'))
      .toEqual(['chris', 'deploy', 'blt', '--profile', 'minimal']);
    expect(await words_expand('echo ${MISE_COND_UNSET:+x}')).toEqual(['echo']);
  });

  it('keeps a value with a space one operand, as a plain reference does', async () => {
    expect(await words_expand('gather name ${LABEL:+--label ${LABEL}}')).toEqual(['gather', 'name', '--label', 'sag cohort']);
  });

  it('keeps a quoted part of its word one operand', async () => {
    expect(await words_expand('tag ${NAME:+--note "two words"}')).toEqual(['tag', '--note', 'two words']);
  });

  it('joins onto the text beside it, as a shell joins fields', async () => {
    expect(await words_expand('echo pre${HOST:+a b}post')).toEqual(['echo', 'prea', 'bpost']);
    expect(await words_expand('echo pre${EMPTY:+a b}post')).toEqual(['echo', 'prepost']);
  });
});

describe('quoting', () => {
  it('makes a double-quoted expansion one operand, set or not, empty when nothing is there', async () => {
    expect(await words_expand('echo "${HOST:+--cube-host ${HOST}}"')).toEqual(['echo', '--cube-host blt.chrisproject.org']);
    expect(await words_expand('echo "${EMPTY:+--cube-host ${EMPTY}}" end')).toEqual(['echo', '', 'end']);
    expect(await words_expand('echo "${EMPTY:-a  b}"')).toEqual(['echo', 'a  b']);
  });

  it('keeps a word with a quote in it a word, empty, when the rest expands to nothing', async () => {
    expect(await words_expand('echo ""${EMPTY:+x} end')).toEqual(['echo', '', 'end']);
  });

  it('leaves the form as text in single quotes', async () => {
    expect(await words_expand("echo '${EMPTY:+x}'")).toEqual(['echo', '${EMPTY:+x}']);
  });

  it('reads a closing brace inside quotes in the word as text', async () => {
    expect(await words_expand('echo ${HOST:+"}"}')).toEqual(['echo', '}']);
  });
});

describe('what still refuses', () => {
  it('refuses a plain reference with nothing there, set empty or unset', async () => {
    expect(await words_expand('rm -rf ${EMPTY}/scratch')).toEqual({ refused: '${EMPTY}: EMPTY is empty.' });
    expect(await words_expand('rm -rf ${MISE_COND_UNSET}/scratch')).toEqual({ refused: expect.stringContaining('${MISE_COND_UNSET}: nothing to put there') });
  });

  it('refuses a plain reference with nothing there inside the word it takes', async () => {
    expect(await words_expand('echo ${MISE_COND_UNSET:-${EMPTY}}')).toEqual({ refused: '${EMPTY}: EMPTY is empty.' });
    expect(await words_expand('echo ${NAME:+--x ${EMPTY}}')).toEqual({ refused: '${EMPTY}: EMPTY is empty.' });
  });

  it('nests: the word may hold another conditional reference', async () => {
    expect(await words_expand('echo ${EMPTY:-${MISE_COND_UNSET:-deep}}')).toEqual(['echo', 'deep']);
  });

  it('reads no other POSIX form: := and the rest stay text as before', async () => {
    expect(shellWords_tokenize('echo ${X:=y}')[1]?.segments).toBeUndefined();
    expect(shellWords_tokenize('echo ${X#y}')[1]?.segments).toBeUndefined();
  });

  it('leaves an unclosed form as text', async () => {
    expect(shellWords_tokenize('echo ${X:-y')[1]?.segments).toBeUndefined();
  });

  it('leaves the whole form standing in a dry run when its name cannot be answered yet', async () => {
    const expanded = await unresolvedStands_run(async () => await shellWords_referencesExpand(
      shellWords_tokenize('deploy ${LATER:+--host ${LATER}}'),
      async () => null,
      true,
    ));
    expect(expanded.ok ? expanded.words.map((word): string => word.value) : null).toEqual(['deploy', '${LATER:+--host ${LATER}}']);
  });
});

describe('tenant.mise\'s deploy line', () => {
  /** The line as packages/stratus/manifests/tenant.mise holds it. */
  const TENANT_DEPLOY: string = 'chris deploy ${NAME} --on ${NAME} --profile minimal ${CUBE_HOST:+--cube-host ${CUBE_HOST}} ${PORTER_HOST:+--porter-host ${PORTER_HOST}} ${ACME_EMAIL:+--acme-email ${ACME_EMAIL}} ${ISSUER:+--issuer ${ISSUER}}';

  /**
   * Expands the line with the parameters a play would hold.
   *
   * @param given - The address parameters given; the rest take their empty default.
   * @returns The words.
   */
  async function tenant_expand(given: Record<string, string>): Promise<string[] | null> {
    const params: Map<string, string> = new Map([['NAME', 'blt'], ['CUBE_HOST', ''], ['PORTER_HOST', ''], ['ACME_EMAIL', ''], ['ISSUER', ''], ...Object.entries(given)]);
    return await variableScope_run(params, async (): Promise<string[] | null> => {
      const expanded = await shellWords_referencesExpand(shellWords_tokenize(TENANT_DEPLOY), reference_resolve);
      return expanded.ok ? expanded.words.map((word): string => word.value) : null;
    });
  }

  it('leaves every address option off when none is given, so the deploy keeps what its record holds', async () => {
    expect(await tenant_expand({})).toEqual(['chris', 'deploy', 'blt', '--on', 'blt', '--profile', 'minimal']);
  });

  it('carries each one given', async () => {
    expect(await tenant_expand({ CUBE_HOST: 'blt.chrisproject.org', ISSUER: 'staging' }))
      .toEqual(['chris', 'deploy', 'blt', '--on', 'blt', '--profile', 'minimal', '--cube-host', 'blt.chrisproject.org', '--issuer', 'staging']);
  });
});

describe('a parameter declared with an empty default', () => {
  it('reads `@param NAME =` as a default of nothing', () => {
    expect(manifest_parse('@param        CUBE_HOST =\n@param NAME\n').params).toEqual([{ name: 'CUBE_HOST', fallback: '' }, { name: 'NAME' }]);
  });
});
