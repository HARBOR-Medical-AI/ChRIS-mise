/**
 * @file Groups and compute resources as an administrator makes and removes
 * them: the question before a removal, and how a refusal is said.
 */
import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import { cuminMock_install } from './support/cuminMock.js';

const group_create = jest.fn<(name: string) => Promise<unknown>>();
const group_delete = jest.fn<(id: number) => Promise<unknown>>();
const groupMembers_getAll = jest.fn<() => Promise<unknown>>();
const groupReference_resolve = jest.fn<(reference: string) => Promise<unknown>>();
const computeResource_create = jest.fn<(entry: unknown) => Promise<unknown>>();
const computeResource_delete = jest.fn<(id: number) => Promise<unknown>>();
jest.unstable_mockModule('@fnndsc/salsa', () => ({
  CUBE_OWN_GROUPS: ['all_users', 'pacs_users'], group_create, group_delete, groupMembers_getAll, groupReference_resolve, computeResource_create, computeResource_delete,
}));
cuminMock_install(() => ({
  computeResources_getAll: async () => ({ ok: true, value: [{ id: 3, name: 'cluster' }] }),
  errorStack: { stack_pop: (): undefined => undefined },
  envelope_ok: (rendered: string) => ({ status: 'ok', rendered }),
  envelope_error: (rendered: string, _errors?: unknown, renderedErr?: string) => ({ status: 'error', rendered, renderedErr }),
}));

const { groupAdd_run, groupRemove_run } = await import('../src/builtins/res/groupAdmin.js');
const { computeAdd_run, computeRemove_run } = await import('../src/builtins/res/computeAdmin.js');
const { surface_set } = await import('../src/core/surface.js');

let asked: string[] = [];
let answer: string = 'y';

beforeEach(() => {
  jest.clearAllMocks();
  process.exitCode = 0;
  asked = [];
  answer = 'y';
  groupReference_resolve.mockImplementation(async (name: string) => ({ ok: true, value: { id: 7, name } }));
  groupMembers_getAll.mockResolvedValue({ ok: true, value: [{ id: 1, username: 'a' }, { id: 2, username: 'b' }] });
  surface_set({
    capabilities: { hiddenInput: true, localEdit: false, tty: false, pipeSegments: false, shellCommands: false },
    prompt: async ({ message }: { message: string }): Promise<string> => { asked.push(message); return answer; },
    pipeSegment: async (_command: string, input: Buffer) => input,
    shellCommand: async () => 1,
    localEdit: async () => ({ content: '', changed: false }),
  });
});

describe('groups', () => {
  it('makes a group; a refusal for want of an administrator gives the line to run', async () => {
    group_create.mockResolvedValueOnce({ ok: true, fields: { id: 7 }, text: '' });
    expect((await groupAdd_run('readers')).rendered).toContain('readers (7)');
    group_create.mockResolvedValueOnce({ ok: false, status: 403, reason: 'You do not have permission to perform this action.' });
    expect((await groupAdd_run('readers')).renderedErr).toContain('sudo group add readers');
    expect(process.exitCode).toBe(1);
  });

  it('says who is in a group before removing it, and keeps it without a yes', async () => {
    answer = 'n';
    await groupRemove_run('readers');
    expect(asked[0]).toContain('Its 2 members keep their account');
    expect(group_delete).not.toHaveBeenCalled();
    answer = 'y';
    group_delete.mockResolvedValue({ ok: true, fields: {}, text: '' });
    expect((await groupRemove_run('readers')).status).toBe('ok');
    expect(group_delete).toHaveBeenCalledWith(7);
  });

  it('never removes a group CUBE needs to make an account', async () => {
    expect((await groupRemove_run('pacs_users')).status).toBe('error');
    expect(asked).toEqual([]);
    expect(group_delete).not.toHaveBeenCalled();
  });
});

describe('compute resources', () => {
  it('asks for the password of the pfcon, and gives CUBE its reason back', async () => {
    answer = 'pw-of-pfcon';
    computeResource_create.mockResolvedValue({ ok: false, status: 400, reason: 'non_field_errors: Could not register the compute resource' });
    const refused = await computeAdd_run({ name: 'cluster', url: 'http://192.0.2.7/api/v1/', user: 'pfcon' });
    expect(computeResource_create).toHaveBeenCalledWith({ name: 'cluster', url: 'http://192.0.2.7/api/v1/', user: 'pfcon', password: 'pw-of-pfcon' });
    expect(refused.renderedErr).toContain('Could not register');
    expect(refused.renderedErr).not.toContain('sudo');
  });

  it('removes one by name once agreed; a call this CUBE does not take exits 69', async () => {
    computeResource_delete.mockResolvedValue({ ok: false, status: 405, reason: 'Method "DELETE" not allowed.' });
    expect((await computeRemove_run('cluster')).status).toBe('error');
    expect(computeResource_delete).toHaveBeenCalledWith(3);
    expect(process.exitCode).toBe(69);
    expect((await computeRemove_run('nosuch')).renderedErr).toContain("no compute resource named 'nosuch'");
  });
});
