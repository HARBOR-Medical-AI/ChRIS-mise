/**
 * @file The `user` command: what it asks of CUBE, what it refuses before it
 * asks a person anything, and what it says it cannot do.
 */
import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import { cuminMock_install } from './support/cuminMock.js';
import { words_run } from './support/words.js';

const account_list = jest.fn<() => Promise<unknown>>();
const account_find = jest.fn<(reference: string) => Promise<unknown>>();
const account_create = jest.fn<(...given: unknown[]) => Promise<unknown>>();
const account_credentialsSet = jest.fn<(...given: unknown[]) => Promise<unknown>>();
const accountCreation_isOpen = jest.fn<() => Promise<unknown>>();
const currentUser_get = jest.fn<() => Promise<unknown>>();
jest.unstable_mockModule('@fnndsc/salsa', () => ({ account_list, account_find, account_create, account_credentialsSet, accountCreation_isOpen }));
cuminMock_install(() => ({
  currentUser_get,
  errorStack: { stack_pop: (): undefined => undefined },
  envelope_ok: (rendered: string) => ({ status: 'ok', rendered }),
  envelope_error: (rendered: string, _errors?: unknown, renderedErr?: string) => ({ status: 'error', rendered, renderedErr }),
}));

const { userCommand } = await import('../src/builtins/res/user.js');
const { surface_set } = await import('../src/core/surface.js');
const user_words = words_run(userCommand);

const jack = { id: 9, username: 'jack.bivowac', email: 'jack@example.com', is_staff: false };
/** What was asked of the person, in order, and what each question is answered. */
let asked: string[] = [];
let answers: (question: string) => string = (): string => 'secret-pass';

beforeEach(() => {
  jest.clearAllMocks();
  process.exitCode = 0;
  asked = [];
  answers = (question: string): string => (question.startsWith('Email') ? jack.email : 'secret-pass');
  currentUser_get.mockResolvedValue({ ok: true, value: { id: 1, username: 'chris', email: 'chris@example.com', is_staff: true } });
  account_find.mockResolvedValue({ ok: true, fields: jack, text: '' });
  account_credentialsSet.mockResolvedValue({ ok: true, fields: jack, text: '' });
  surface_set({
    capabilities: { hiddenInput: true, localEdit: false, tty: false, pipeSegments: false, shellCommands: false },
    prompt: async ({ message }: { message: string }): Promise<string> => { asked.push(message); return answers(message); },
    pipeSegment: async (_command: string, input: Buffer) => input,
    shellCommand: async () => 1,
    localEdit: async () => ({ content: '', changed: false }),
  });
});

describe('user', () => {
  it('lists the accounts in all_users and says what that leaves out', async () => {
    account_list.mockResolvedValue({ ok: true, value: [{ id: 9, username: 'jack.bivowac' }] });
    const listed = await user_words(['list']);
    expect(listed.rendered).toContain('jack.bivowac');
    expect(listed.rendered).toContain('CUBE lists no accounts');
  });

  it('makes an account where the CUBE allows it', async () => {
    accountCreation_isOpen.mockResolvedValue(true);
    account_create.mockResolvedValue({ ok: true, fields: jack, text: '' });
    await expect(user_words(['add', 'jack.bivowac'])).resolves.toMatchObject({ status: 'ok' });
    expect(account_create).toHaveBeenCalledWith('jack.bivowac', 'jack@example.com', 'secret-pass');
  });

  it('refuses before asking anything where account creation is off, and exits 69', async () => {
    accountCreation_isOpen.mockResolvedValue(false);
    const refused = await user_words(['add', 'jack.bivowac']);
    expect(refused.renderedErr).toContain('user add: not available: this CUBE has account creation switched off');
    expect(process.exitCode).toBe(69);
    expect(asked).toEqual([]);
  });

  it('sets a password with the email the account has', async () => {
    await expect(user_words(['passwd', 'jack.bivowac'])).resolves.toMatchObject({ status: 'ok' });
    expect(account_credentialsSet).toHaveBeenCalledWith(9, 'jack@example.com', 'secret-pass');
  });

  it('changes nothing when the two passwords differ', async () => {
    answers = (question: string): string => (question.startsWith('The same') ? 'other' : 'secret-pass');
    await expect(user_words(['passwd', 'jack.bivowac'])).resolves.toMatchObject({ status: 'error' });
    expect(account_credentialsSet).not.toHaveBeenCalled();
  });

  it('refuses another account to anyone but chris, before asking for a password', async () => {
    currentUser_get.mockResolvedValue({ ok: true, value: { id: 4, username: 'ada', email: 'ada@example.com', is_staff: true } });
    const refused = await user_words(['passwd', 'jack.bivowac']);
    expect(refused.renderedErr).toContain('sudo user passwd jack.bivowac');
    expect(process.exitCode).toBe(1);
    expect(asked).toEqual([]);
    await expect(user_words(['passwd', 'ada'])).resolves.toMatchObject({ status: 'ok' });
    expect(account_credentialsSet).toHaveBeenCalledWith(4, 'ada@example.com', 'secret-pass');
  });

  it.each(['disable', 'enable', 'remove'])('has no %s to give, says so and exits 69', async (verb: string) => {
    const refused = await user_words([verb, 'jack.bivowac']);
    expect(refused.renderedErr).toContain(`user ${verb}: not available: CUBE has no call`);
    expect(process.exitCode).toBe(69);
    expect(account_find).not.toHaveBeenCalled();
  });
});
