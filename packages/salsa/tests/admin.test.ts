/**
 * @file The administrator's operations: the calls they make, and how an
 * account is found where CUBE lists none.
 */
const adminCall_send = jest.fn();
const groupReference_resolve = jest.fn();
const groupMembers_getAll = jest.fn();
jest.mock('@fnndsc/cumin', () => ({ adminCall_send }));
jest.mock('../src/groups/index', () => ({ groupReference_resolve, groupMembers_getAll }));

import { account_credentialsSet, account_find, accountCreation_isOpen, computeResource_create, computeResource_delete, group_create, group_delete, account_create } from '../src/admin/index';
import { groupMembershipRevision_get } from '../src/groups/membershipRevision';

beforeEach(() => {
  jest.clearAllMocks();
  adminCall_send.mockResolvedValue({ ok: true, fields: { id: 9 }, text: '{}' });
  groupReference_resolve.mockResolvedValue({ ok: true, value: { id: 1, name: 'all_users' } });
  groupMembers_getAll.mockResolvedValue({ ok: true, value: [{ id: 9, username: 'jack' }] });
});

it('reads groups afresh once one is made or removed, or an account joins them', async () => {
  const before: number = groupMembershipRevision_get();
  await group_create('readers');
  await group_delete(7);
  await account_create('jack', 'j@example.org', 'secret-pass');
  expect(groupMembershipRevision_get()).toBe(before + 3);
  expect(adminCall_send).toHaveBeenNthCalledWith(2, { root: 'api', path: 'groups/7/', method: 'DELETE' });
});

it('ends a compute resource address in a slash, and sends only what was given', async () => {
  await computeResource_create({ name: 'c', url: 'http://192.0.2.7/api/v1', user: 'pfcon', password: 'pw' });
  expect(adminCall_send).toHaveBeenCalledWith({ root: 'admin', path: 'computeresources/', method: 'POST', fields: { name: 'c', compute_url: 'http://192.0.2.7/api/v1/', compute_user: 'pfcon', compute_password: 'pw' } });
  await computeResource_delete(3);
  expect(adminCall_send).toHaveBeenLastCalledWith({ root: 'admin', path: 'computeresources/3/', method: 'DELETE' });
});

it('finds an account by name among all_users, by id directly, and says where it looked', async () => {
  await account_find('jack');
  expect(adminCall_send).toHaveBeenLastCalledWith({ root: 'api', path: 'users/9/', method: 'GET' });
  await account_find('12');
  expect(adminCall_send).toHaveBeenLastCalledWith({ root: 'api', path: 'users/12/', method: 'GET' });
  expect(await account_find('nobody')).toMatchObject({ ok: false, status: 404, reason: expect.stringContaining('all_users') });
});

it('sets the email and the password together', async () => {
  await account_credentialsSet(9, 'j@example.org', 'pw');
  expect(adminCall_send).toHaveBeenCalledWith({ root: 'api', path: 'users/9/', method: 'PUT', fields: { email: 'j@example.org', password: 'pw' } });
});

it('reads whether accounts may be made from the form CUBE offers', async () => {
  adminCall_send.mockResolvedValueOnce({ ok: true, fields: {}, text: '{"collection":{"template":{"data":[]}}}' });
  expect(await accountCreation_isOpen()).toBe(true);
  adminCall_send.mockResolvedValueOnce({ ok: true, fields: {}, text: '{"collection":{"items":[]}}' });
  expect(await accountCreation_isOpen()).toBe(false);
  adminCall_send.mockResolvedValueOnce({ ok: false, status: null, reason: 'no answer' });
  expect(await accountCreation_isOpen()).toEqual({ reason: 'no answer' });
});
