/**
 * @file Berths on a cluster: a namespace whose user no other has, a way to
 * the shared store's one folder, a launcher that may touch pods and nothing
 * else, a network that leads to CUBE alone, and how they go up and away.
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { berthImage_fetch, BERTH_UID, BERTHS_SECRET_FILE, berths_ensure, berths_remove, berthsFolder_build, berthsObjects_build, rolled_check, type BerthsAsk } from '../src/kube/berths.js';
import { CHRIS_RELEASE, type ChrisCall } from '../src/kube/chris.js';
import { KubeError, type KubeApi } from '../src/kube/kube.js';
import { storebasePrepare_script } from '../src/kube/storebase.js';

const FILES = { volumeHandle: 'ocid1.filesystem.oc1..f:10.0.16.20:/trial-files' };
const IMAGE: string = `ghcr.io/harbor-medical-ai/mise-berth@sha256:${'a'.repeat(64)}`;
const ASK: BerthsAsk = { release: CHRIS_RELEASE, files: FILES, version: '0.16.0', image: IMAGE, secret: 'a-secret-of-the-test', limits: { cpus: 1, memoryGib: 2 } };
const all_get = (kind: string): Array<Record<string, unknown>> => berthsObjects_build(ASK).filter((one) => one.object.kind === kind).map((one) => one.object as unknown as Record<string, unknown>);

/** A cluster in memory, on which everything made is up at once. */
function cluster_make(): { kube: KubeApi; held: Map<string, unknown>; deleted: string[] } {
  const held: Map<string, unknown> = new Map();
  const deleted: string[] = [];
  const up = { conditions: [{ type: 'Complete', status: 'True' }], readyReplicas: 1, updatedReplicas: 1 };
  const status_make = (kind: string): unknown => (kind === 'DaemonSet' ? { desiredNumberScheduled: 2, updatedNumberScheduled: 2, numberReady: 2, observedGeneration: 1 } : { ...up, observedGeneration: 1 });
  return {
    held, deleted,
    kube: {
      json_get: (path: string): Promise<unknown> => (held.has(path) ? Promise.resolve(held.get(path)) : Promise.reject(new KubeError(404, 'none'))),
      json_post: (path: string, body: unknown): Promise<unknown> => { const one = body as { kind: string; metadata: { name: string } }; held.set(`${path}/${one.metadata.name}`, { ...one, status: status_make(one.kind) }); return Promise.resolve({}); },
      delete: (path: string): Promise<void> => { const bare: string = path.split('?')[0] ?? path; deleted.push(bare); held.delete(bare); return Promise.resolve(); },
    } as unknown as KubeApi,
  };
}

describe('berths on a cluster', () => {
  afterEach(() => { jest.restoreAllMocks(); });

  it('runs every pod as a user OpenShift gives to no other namespace', () => {
    expect((all_get('Namespace')[0]?.['metadata'] as { annotations: Record<string, string> }).annotations['openshift.io/sa.scc.uid-range']).toBe(`${String(BERTH_UID)}/10000`);
    // Its own ranges end at 1999999999.
    expect(BERTH_UID).toBeGreaterThan(1_999_999_999);
  });

  it('mounts the folder of berths and not the store it is in, which holds CUBE\'s files', () => {
    expect((all_get('PersistentVolume')[0]?.['spec'] as { csi: { volumeHandle: string } }).csi.volumeHandle).toBe(`${FILES.volumeHandle}/berths`);
  });

  it('lets the launcher touch pods in its own namespace, and nothing of the cluster\'s', () => {
    expect(all_get('ClusterRole')).toEqual([]);
    expect((all_get('Role')[0]?.['rules'] as Array<{ resources: string[] }>).flatMap((rule) => rule.resources).every((one) => one.startsWith('pods'))).toBe(true);
  });

  it('leads a berth to CUBE, to names and to the internet, never to a private address, and lets porter alone in', () => {
    const [comes, goes] = all_get('NetworkPolicy').map((one) => one['spec'] as { podSelector: unknown; ingress?: unknown[]; egress?: Array<{ to: unknown[]; ports?: Array<{ port: number }> }> });
    expect(comes).toMatchObject({ podSelector: {}, ingress: [{ from: [{ podSelector: { matchLabels: { 'app.kubernetes.io/name': 'porter' } } }] }] });
    expect(goes?.podSelector).toEqual({ matchLabels: { 'org.fnndsc.mise.berth': 'mise-berth' } });
    expect(goes?.egress?.map((one) => [...new Set(one.ports?.map((port) => port.port))])).toEqual([[8000], [], [53, 5353]]);
    // The store's address, other pods, the machines and the cloud's metadata service are all in these.
    expect(goes?.egress?.[1]?.to).toEqual([{ ipBlock: { cidr: '0.0.0.0/0', except: ['10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16'] } }]);
    expect(goes?.egress?.every((one) => one.to.length > 0)).toBe(true);
  });

  it('says its secret in the secret alone', () => {
    expect(berthsObjects_build(ASK).map((one) => JSON.stringify(one.object)).join('')).not.toContain(ASK.secret);
  });

  it('makes the folder as ChRIS\'s own user, and a kept store changes that folder\'s owner and nothing in it', () => {
    expect(JSON.stringify(berthsFolder_build(CHRIS_RELEASE))).toContain('mkdir -p /storebase/berths && chmod 2770 /storebase/berths');
    expect(storebasePrepare_script(1000650000)).toContain('if [ "$entry" = berths ]; then chown -h 1000650000:0 "$entry"; continue; fi');
  });

  it('goes up, keeps its secret, leaves a claim that stands, and goes away with the files kept', async () => {
    const { kube, held, deleted } = cluster_make();
    const secrets: Map<string, string> = new Map();
    const log: string[] = [];
    const call = {
      kube, release: CHRIS_RELEASE, waits: { pollMs: 0, rolloutWaitMs: 1000 }, signal: new AbortController().signal, berthImage_read: (): Promise<string> => Promise.resolve(IMAGE),
      secret_read: (file: string): string | null => secrets.get(file) ?? null, secret_write: (file: string, text: string): void => { secrets.set(file, text); }, log: (line: string): void => { log.push(line); },
    } as unknown as ChrisCall;
    const secret: string = await berths_ensure(call, FILES, '0.16.0');
    expect(secret).toBe(secrets.get(BERTHS_SECRET_FILE)?.trim());
    expect(log.join('\n')).not.toContain(secret);
    expect([...held.keys()].some((path) => path.includes('/jobs/'))).toBe(false);
    expect(await berths_ensure(call, FILES, '0.16.0')).toBe(secret);
    await berths_remove(call);
    expect(deleted.slice(-2)).toEqual(['/api/v1/namespaces/chris-berths', '/api/v1/persistentvolumes/chris-berths-berths']);
    expect(log.at(-1)).toContain('files are kept');
    log.length = 0;
    await berths_remove(call);
    expect(log).toEqual([]);
  });

  it('is up when the newest launcher runs and every worker holds the newest image', () => {
    expect(rolled_check(null)).toBe(false);
    expect(rolled_check({ metadata: { generation: 2 }, status: { observedGeneration: 1, readyReplicas: 1, updatedReplicas: 1 } })).toBe(false);
    expect(rolled_check({ metadata: { generation: 1 }, status: { observedGeneration: 1, desiredNumberScheduled: 2, updatedNumberScheduled: 2, numberReady: 1 } })).toBe(false);
  });

  it('takes the image\'s newest build by its digest, and refuses a registry that names none', async () => {
    const fetched = jest.spyOn(globalThis, 'fetch');
    fetched.mockResolvedValueOnce(new Response('{"token":"t"}')).mockResolvedValueOnce(new Response(null, { headers: { 'docker-content-digest': `sha256:${'a'.repeat(64)}` } }));
    expect(await berthImage_fetch()).toBe(IMAGE);
    fetched.mockResolvedValueOnce(new Response('{"token":"t"}')).mockResolvedValueOnce(new Response(null));
    await expect(berthImage_fetch()).rejects.toThrow('did not name the berth image\'s newest build');
    fetched.mockResolvedValueOnce(new Response('no', { status: 503 }));
    await expect(berthImage_fetch()).rejects.toThrow('HTTP 503');
  });
});
