/**
 * @file One administration call: where it goes, what it sends, and how a
 * refusal comes back.
 */
jest.mock('../src/connect/chrisConnection', () => ({ chrisConnection: { client_get: jest.fn() } }));

import { adminCall_send } from '../src/admin/adminCall';
import { chrisConnection } from '../src/connect/chrisConnection';

const clientGet: jest.Mock = chrisConnection.client_get as unknown as jest.Mock;
const fetched: jest.Mock = jest.fn();
const fetchBefore: typeof fetch = globalThis.fetch;

/** CUBE's answer to the next request. */
function answer_queue(status: number, body: unknown): void {
  fetched.mockResolvedValueOnce(new Response(status === 204 ? null : JSON.stringify(body), { status }));
}

beforeEach(() => {
  fetched.mockReset();
  globalThis.fetch = fetched as unknown as typeof fetch;
  clientGet.mockResolvedValue({ url: 'https://cube/api/v1/', auth: { token: 't0k' }, adminUrl: 'https://cube/chris-admin/api/v1/' });
});
afterAll(() => { globalThis.fetch = fetchBefore; });

describe('adminCall_send', () => {
  it('posts the fields as a template below the API root, and answers with the item', async () => {
    answer_queue(201, { collection: { items: [{ data: [{ name: 'id', value: 7 }, { name: 'name', value: 'readers' }] }] } });
    const made = await adminCall_send({ root: 'api', path: 'groups/', method: 'POST', fields: { name: 'readers' } });
    expect(made).toMatchObject({ ok: true, fields: { id: 7, name: 'readers' } });
    const [address, init] = fetched.mock.calls[0] as [URL, RequestInit];
    expect(String(address)).toBe('https://cube/api/v1/groups/');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ template: { data: [{ name: 'name', value: 'readers' }] } });
    expect(new Headers(init.headers).get('Authorization')).toBe('Token t0k');
  });

  it('deletes below the administrative root, which answers nothing', async () => {
    answer_queue(204, null);
    expect(await adminCall_send({ root: 'admin', path: 'computeresources/3/', method: 'DELETE' })).toMatchObject({ ok: true, fields: {} });
    expect(String((fetched.mock.calls[0] as [URL])[0])).toBe('https://cube/chris-admin/api/v1/computeresources/3/');
  });

  it('keeps the status and the reason of a refusal', async () => {
    answer_queue(400, { name: ['group with this name already exists.'] });
    expect(await adminCall_send({ root: 'api', path: 'groups/', method: 'POST', fields: { name: 'readers' } }))
      .toEqual({ ok: false, status: 400, reason: 'name: group with this name already exists.' });
  });

  it('answers rather than throws when nobody is signed in, or the network fails', async () => {
    fetched.mockRejectedValueOnce(new Error('connection refused'));
    expect(await adminCall_send({ root: 'api', path: 'groups/', method: 'GET' })).toMatchObject({ ok: false, status: null });
    clientGet.mockResolvedValue(null);
    expect(await adminCall_send({ root: 'api', path: 'groups/', method: 'GET' })).toMatchObject({ ok: false, status: null, reason: expect.stringContaining('log in') });
  });
});
