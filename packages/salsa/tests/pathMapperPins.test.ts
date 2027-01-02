/**
 * @file Branch pins for a link probe's fast path: a parent's listing in the
 * session's cache answers for a name it holds (a link with a target, a link
 * without one, anything else), and a listing that is empty of data, not a
 * list, or silent on the name falls through to CUBE's links.
 */
import { PathMapper } from '../src/files/pathMapper';
import { files_listAll } from '../src/files/index';
import { errorStack, listCache_get } from '@fnndsc/cumin';

jest.mock('../src/files/index');

const mockFilesListAll = files_listAll as jest.MockedFunction<typeof files_listAll>;

/** The parents CUBE was asked for links of, in order. */
function askedParents(): string[] {
  return mockFilesListAll.mock.calls.map((call: unknown[]): string => String(call[2]));
}

describe('link probe pins', () => {
  let mapper: PathMapper;

  beforeEach(() => {
    PathMapper.instance_reset();
    mapper = PathMapper.instance_get();
    jest.clearAllMocks();
    listCache_get().cache_invalidate();
    mockFilesListAll.mockResolvedValue({ tableData: [], selectedFields: [] });
  });

  afterEach(() => {
    mapper.cache_clear();
    listCache_get().cache_invalidate();
  });

  it('follows a cached link by its target, asking CUBE nothing for that name', async () => {
    listCache_get().cache_set('/home/user', [{ name: 'public', type: 'link', target: '/SHARED' }]);
    const result = await mapper.logicalPath_resolve('/home/user/public/data');
    expect(result).toEqual({ ok: true, value: '/SHARED/data' });
    expect(askedParents()).toEqual(['/', '/home', '/SHARED']);
  });

  it('asks every folder of a path before any has answered', async () => {
    const answers: Array<() => void> = [];
    mockFilesListAll.mockImplementation(() => new Promise((resolve) => { answers.push((): void => resolve({ tableData: [], selectedFields: [] })); }));
    const walk = mapper.logicalPath_resolve('/a/b/c/d');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(askedParents()).toEqual(['/', '/a', '/a/b', '/a/b/c']);
    for (const answer of answers.reverse()) answer();
    expect(await walk).toEqual({ ok: true, value: '/a/b/c/d' });
  });

  it('drops what was said below a link, a refusal included, and goes on from its target', async () => {
    mockFilesListAll.mockImplementation(async (_options: unknown, _asset: unknown, folder?: string) => {
      if (folder === '/a/b') throw new Error('no such folder');
      return { tableData: folder === '/a' ? [{ fname: '/a/b.chrislink', path: '/REAL' }] : [], selectedFields: [] };
    });
    expect(await mapper.logicalPath_resolve('/a/b/c')).toEqual({ ok: true, value: '/REAL/c' });
    expect(mapper.blindParents_take()).toEqual([]);
    expect(errorStack.checkpoint_mark()).toBe(0);
  });

  it('takes a cached entry that is not a link, or a link with no target, as no link', async () => {
    listCache_get().cache_set('/home/user', [{ name: 'plain', type: 'dir' }, { name: 'bare', type: 'link' }]);
    expect(await mapper.logicalPath_resolve('/home/user/plain/x')).toEqual({ ok: true, value: '/home/user/plain/x' });
    expect(await mapper.logicalPath_resolve('/home/user/bare/x')).toEqual({ ok: true, value: '/home/user/bare/x' });
    expect(askedParents()).toEqual(['/', '/home', '/home/user/plain', '/home/user/bare']);
  });

  it('asks CUBE when the cached listing does not hold the name', async () => {
    listCache_get().cache_set('/home/user', [{ name: 'other', type: 'dir' }]);
    expect(await mapper.logicalPath_resolve('/home/user/missing')).toEqual({ ok: true, value: '/home/user/missing' });
    expect(askedParents()).toEqual(['/', '/home', '/home/user']);
  });

  it('asks CUBE when the cached listing holds no data, or data that is not a list', async () => {
    listCache_get().cache_set('/home', null);
    listCache_get().cache_set('/home/user', { name: 'x' });
    expect(await mapper.logicalPath_resolve('/home/user/x')).toEqual({ ok: true, value: '/home/user/x' });
    expect(askedParents()).toEqual(['/', '/home', '/home/user']);
  });

  it('takes a links answer that is null without an error, or holds no rows, as no link', async () => {
    mockFilesListAll.mockResolvedValueOnce(null).mockResolvedValueOnce({ selectedFields: [] } as unknown as Awaited<ReturnType<typeof files_listAll>>);
    expect(await mapper.logicalPath_resolve('/home/user')).toEqual({ ok: true, value: '/home/user' });
    expect(mapper.blindParents_take()).toEqual([]);
  });

  it('reads a path below a cached link target written without its leading slash', async () => {
    listCache_get().cache_set('/home/user', [{ name: 'public', type: 'link', target: 'SHARED' }]);
    mockFilesListAll.mockImplementation(async (_opts: unknown, _asset: unknown, parent?: string) => (parent === 'SHARED'
      ? { tableData: [{ fname: 'SHARED/data.chrislink', path: 'ELSEWHERE' }], selectedFields: [] }
      : { tableData: [], selectedFields: [] }) as Awaited<ReturnType<typeof files_listAll>>);
    expect(await mapper.logicalPath_resolve('/home/user/public/data')).toEqual({ ok: true, value: '/ELSEWHERE' });
    expect(askedParents()).toEqual(['/', '/home', 'SHARED']);
  });
});
