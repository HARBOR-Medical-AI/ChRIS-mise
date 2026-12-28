/**
 * @file ChRIS's file store given to ChRIS's user before the chart mounts it:
 * the job made and taken away, once, and what it runs, run for real over a
 * folder with `chown` and `stat` stood in for.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { load } from 'js-yaml';

import { CHRIS_VALUES } from '../src/kube/chris.js';
import { KubeError, type KubeApi } from '../src/kube/kube.js';
import { storebase_prepare, storebasePrepare_script, STOREBASE_PREPARE, type StorebasePrepareCall } from '../src/kube/storebase.js';

const CLAIM: string = '/api/v1/namespaces/chris/persistentvolumeclaims/chris-storebase';
const NAMESPACE: string = `/api/v1/namespaces/${STOREBASE_PREPARE}`;
const VOLUME: string = `/api/v1/persistentvolumes/${STOREBASE_PREPARE}`;

/** A cluster that holds what is made until it is deleted; its job ends as told. */
class HoldingKube implements KubeApi {
  readonly held: Map<string, unknown> = new Map();
  readonly did: string[] = [];
  constructor(private readonly ending: string) {
    this.held.set('/api/v1/namespaces/chris', { metadata: { annotations: { 'openshift.io/sa.scc.uid-range': '1000650000/10000' } } });
  }
  async json_get(path: string): Promise<unknown> {
    if (path === `${NAMESPACE}/pods`) return { items: [{ metadata: { name: 'p1' } }] };
    const found: unknown = this.held.get(path);
    if (found === undefined) throw new KubeError(404, `GET ${path}: HTTP 404`);
    return path.includes('/jobs/') ? { ...(found as object), status: { conditions: [{ type: this.ending, status: 'True' }] } } : found;
  }
  async text_get(): Promise<string> { return 'chown: changing ownership of \'/storebase\': Operation not permitted\n'; }
  async json_post(path: string, body: unknown): Promise<unknown> {
    const name: string = (body as { metadata: { name: string } }).metadata.name;
    this.did.push(`make ${path}`);
    this.held.set(`${path}/${name}`, body);
    return body;
  }
  async delete(path: string): Promise<void> {
    this.did.push(`delete ${path}`);
    for (const key of [...this.held.keys()]) if (key === path || key.includes(`${path.replace('/api/v1', '')}/`)) this.held.delete(key);
  }
}

const call_make = (kube: KubeApi, log: string[] = []): StorebasePrepareCall => ({
  kube, namespace: 'chris', claim: 'chris-storebase', files: { volumeHandle: 'ocid1.filesystem.oc1..f:10.0.16.20:/quay-files' },
  waits: { pollMs: 0, prepareWaitMs: 1000 }, signal: new AbortController().signal, log: (line: string): void => { log.push(line); },
});

describe('the file store given to ChRIS\'s user', () => {
  it('mounts the store as root in a namespace of its own, and takes all of it away', async () => {
    const kube: HoldingKube = new HoldingKube('Complete');
    let jobMade: unknown;
    const post = kube.json_post.bind(kube);
    kube.json_post = async (path: string, body: unknown): Promise<unknown> => { if (path.endsWith('/jobs')) jobMade = body; return await post(path, body); };
    await storebase_prepare(call_make(kube));
    expect(kube.did.filter((line: string): boolean => line.startsWith('make'))).toHaveLength(6);
    expect(kube.did.slice(-2)).toEqual([`delete ${NAMESPACE}`, `delete ${VOLUME}`]);
    expect([...kube.held.keys()]).toEqual(['/api/v1/namespaces/chris']);
    expect(JSON.stringify(jobMade)).toContain('chown 1000650000:0 /storebase');
  });

  it('leaves a store alone once the chart has made its claim, and clears what a stopped preparation left', async () => {
    const kube: HoldingKube = new HoldingKube('Complete');
    kube.held.set(CLAIM, {});
    await storebase_prepare(call_make(kube));
    expect(kube.did).toEqual([]);
    kube.held.delete(CLAIM);
    kube.held.set(NAMESPACE, {});
    kube.held.set(VOLUME, {});
    await storebase_prepare(call_make(kube));
    expect(kube.did.slice(0, 3)).toEqual([`delete ${NAMESPACE}`, `delete ${VOLUME}`, 'make /api/v1/namespaces']);
  });

  it('fails with what the job said, and still takes it away', async () => {
    const kube: HoldingKube = new HoldingKube('Failed');
    await expect(storebase_prepare(call_make(kube))).rejects.toThrow('the file store could not be given to ChRIS\'s user: chown: changing ownership of \'/storebase\': Operation not permitted');
    expect(kube.held.has(NAMESPACE)).toBe(false);
    expect(kube.held.has(VOLUME)).toBe(false);
  });

  it('gives a kept store\'s files too, the top directory last, never the snapshots, and nothing inside one already ChRIS\'s', () => {
    const root: string = mkdtempSync(join(tmpdir(), 'stratus-storebase-'));
    try {
      const store: string = join(root, 'store');
      const bin: string = join(root, 'bin');
      const said: string = join(root, 'said');
      for (const folder of [store, bin, join(store, 'home'), join(store, 'a folder'), join(store, '.snapshot')]) mkdirSync(folder);
      writeFileSync(join(bin, 'chown'), `#!/bin/sh\necho "$@" >> '${said}'\n`, { mode: 0o755 });
      const run = (owner: string): string[] => {
        writeFileSync(said, '');
        writeFileSync(join(bin, 'stat'), `#!/bin/sh\necho ${owner}\n`, { mode: 0o755 });
        execFileSync('/bin/sh', ['-ec', storebasePrepare_script(1000650000).replaceAll('/storebase', store)], { env: { PATH: `${bin}:/usr/bin:/bin` } });
        return readFileSync(said, 'utf-8').trim().split('\n');
      };
      expect(run('0')).toEqual(['-Rh 1000650000:0 a folder', '-Rh 1000650000:0 home', `1000650000:0 ${store}`]);
      expect(run('1000650000')).toEqual([`1000650000:0 ${store}`]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('the chart registers CUBE\'s own plugins by the numbers they have now', () => {
    const values = load(readFileSync(CHRIS_VALUES, 'utf-8')) as { cube: { plugins: string[] } };
    expect(values.cube.plugins.map((url: string): string => url.split('/').at(-2) ?? '')).toEqual(['45', '169', '168']);
  });
});
