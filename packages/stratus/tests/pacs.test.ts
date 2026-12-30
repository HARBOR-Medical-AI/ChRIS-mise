/**
 * @file The PACS side of ChRIS on a cluster (docs/stratus.adoc, D16): what the
 * `complete` profile adds to the chart, the ways in it closes, and the journey
 * that sends one image from Orthanc to CUBE, run here against a fake Orthanc
 * and a fake CUBE by the Python that runs in CUBE's server pod.
 */
import { describe, it, expect, afterEach } from '@jest/globals';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { CLUSTER_PROFILES, profilePacs_is } from '../src/chris/profiles.js';
import { SPEC_DEFAULT } from '../src/cluster/spec.js';
import { CHRIS_RELEASE, helmInstall_args, type ChrisCall, type HostResult } from '../src/kube/chris.js';
import { ORTHANC_PASSWORD_FILE, PACS_VALUES, pacs_prepare, pacsHelm_args, pacsJourney_run, pacsJourneyProgram_render, pacsPolicies_build } from '../src/kube/pacs.js';
import { KubeError, type KubeApi } from '../src/kube/kube.js';
import { oxidicom_restart, parts_derive } from '../src/kube/parts.js';

/** The values file, as far as these tests read it. */
interface PacsValues {
  pfdcm: { enabled: boolean };
  orthanc: { enabled: boolean; config: { DicomAet: string; DicomModalities: Record<string, [string, string, number]>; AuthenticationEnabled: boolean; RegisteredUsers: Record<string, string> }; persistence: Record<'index' | 'storage', { enabled: boolean; annotations: Record<string, string> }> };
}

describe('the PACS side on a cluster', () => {
  const closers: Array<() => void> = [];
  afterEach(() => { for (const close of closers.splice(0)) close(); });

  /**
   * A call over a cluster that holds nothing and keeps what is made.
   *
   * @param secrets - The ChRIS's secrets.
   * @param made - What the cluster was sent.
   * @param log - What was said.
   * @returns The call.
   */
  const call_make = (secrets: Map<string, string>, made: Array<{ path: string; body: Record<string, unknown> }>, log: string[]): ChrisCall => ({
    kube: {
      json_get: (): Promise<unknown> => Promise.reject(new KubeError(404, 'none')),
      json_post: (path: string, body: unknown): Promise<unknown> => { made.push({ path, body: body as Record<string, unknown> }); return Promise.resolve({}); },
    } as unknown as KubeApi,
    release: CHRIS_RELEASE,
    secret_read: (file: string): string | null => secrets.get(file) ?? null,
    secret_write: (file: string, text: string): void => { secrets.set(file, text); },
    log: (line: string): void => { log.push(line); },
  }) as unknown as ChrisCall;

  it('is the complete profile\'s, offered on a cluster, and minimal goes up without it', () => {
    expect(CLUSTER_PROFILES).toEqual(['minimal', 'complete']);
    expect(CLUSTER_PROFILES.filter(profilePacs_is)).toEqual(['complete']);
    const base = { kubeconfigPath: '/k', release: CHRIS_RELEASE, cubeHost: 'cube.x', spec: SPEC_DEFAULT, studies: 'shared' as const };
    expect(helmInstall_args({ ...base, profile: 'minimal' }, null).join(' ')).not.toMatch(/orthanc|pacs/);
    expect(helmInstall_args({ ...base, profile: 'complete' }, null)).toEqual(expect.arrayContaining(pacsHelm_args('shared', 'chris', null)));
  });

  it('names the PACS side\'s parts first, each up once all of its workloads are', () => {
    const parts = parts_derive('complete', (workload: string): boolean => workload !== 'heart' && workload !== 'oxidicom');
    expect(parts.slice(0, 3).map((one) => [one.name, one.up])).toEqual([['Orthanc', true], ['PFDCM', true], ['oxidicom', false]]);
    expect(parts.find((one) => one.name === 'CUBE')?.up).toBe(false);
    expect(parts_derive('minimal', (): boolean => true).map((one) => one.name)).not.toContain('Orthanc');
    expect(parts.map((one) => one.name)).not.toContain('Berths');
    expect(parts_derive('minimal', (): boolean => true, false)[0]).toMatchObject({ name: 'Berths', up: false });
  });

  it('starts oxidicom again when RabbitMQ is newer than it, and only then', async () => {
    const pod_make = (name: string, started: string): unknown => ({
      metadata: { name }, status: { conditions: [{ type: 'Ready', status: 'True', lastTransitionTime: started }], containerStatuses: [{ state: { running: { startedAt: started } } }] },
    });
    let pods: unknown[] = [pod_make('chris-rabbitmq-0', '2026-12-28T20:31:10Z'), pod_make('chris-oxidicom-a', '2026-12-28T20:30:27Z')];
    const gone: string[] = [];
    const call = {
      kube: {
        json_get: (): Promise<unknown> => Promise.resolve({ items: pods }),
        delete: (path: string): Promise<void> => { gone.push(path); pods = [pods[0], pod_make('chris-oxidicom-b', '2026-12-28T20:33:00Z')]; return Promise.resolve(); },
      } as unknown as KubeApi,
      release: CHRIS_RELEASE, waits: { pollMs: 0, rolloutWaitMs: 1000 }, signal: new AbortController().signal, log: (): void => undefined,
    } as unknown as ChrisCall;
    await oxidicom_restart(call);
    await oxidicom_restart(call);
    expect(gone).toEqual(['/api/v1/namespaces/chris/pods/chris-oxidicom-a']);
  });

  it('gives Orthanc its own folder of ChRIS\'s file store and nothing else of it, or a disk of the size asked for', () => {
    const shared: string = pacsHelm_args('shared', 'chris', null).join(' ');
    expect(shared).toContain('orthanc.persistence.storage.enabled=false');
    expect(shared).toContain('persistentVolumeClaim.claimName=chris-storebase');
    expect(shared).toContain('mountPath=/var/lib/orthanc/storage');
    expect(shared).toContain('subPath=orthanc');
    expect(shared).toContain('orthanc.persistence.index.size=50Gi');
    expect(shared).not.toContain('nodeSelector');
    // A store one node mounts takes Orthanc to that node.
    expect(pacsHelm_args('shared', 'chris', 'quay-cp-c')).toContain('orthanc.nodeSelector.kubernetes\\.io/hostname=quay-cp-c');
    const own: string = pacsHelm_args(200, 'chris', 'quay-cp-c').join(' ');
    expect(own).toContain('orthanc.persistence.storage.size=200Gi');
    expect(own).not.toMatch(/storebase|nodeSelector/);
  });

  it('keeps Orthanc behind a login and its studies on volumes that outlast the release, and sends to oxidicom', () => {
    const values = load(readFileSync(PACS_VALUES, 'utf-8')) as PacsValues;
    expect([values.pfdcm.enabled, values.orthanc.enabled, values.orthanc.config.AuthenticationEnabled]).toEqual([true, true, true]);
    expect(values.orthanc.config.RegisteredUsers).toEqual({ chris: '${ORTHANC_PASSWORD}' });
    expect(values.orthanc.config.DicomModalities).toEqual({ ChRIS: ['ChRIS', `${CHRIS_RELEASE.release}-oxidicom`, 11111] });
    for (const volume of ['index', 'storage'] as const) expect(values.orthanc.persistence[volume]).toMatchObject({ enabled: true, annotations: { 'helm.sh/resource-policy': 'keep' } });
  });

  it('makes Orthanc\'s password once, never says it, and closes the three to all but those that need them', async () => {
    const secrets: Map<string, string> = new Map();
    const made: Array<{ path: string; body: Record<string, unknown> }> = [];
    const log: string[] = [];
    await pacs_prepare(call_make(secrets, made, log));
    const password: string = (secrets.get(ORTHANC_PASSWORD_FILE) ?? '').trim();
    expect(password.length).toBeGreaterThan(20);
    expect(made[0]?.body).toMatchObject({ metadata: { name: 'chris-orthanc-auth' }, data: { password: Buffer.from(password).toString('base64') } });
    expect(log.join('\n')).not.toContain(password);
    await pacs_prepare(call_make(secrets, made, log));
    expect((secrets.get(ORTHANC_PASSWORD_FILE) ?? '').trim()).toBe(password);
    const ways = (app: string): unknown => (pacsPolicies_build(CHRIS_RELEASE).find((one): boolean => one.metadata.name === `chris-${app}-ways-in`) as unknown as { spec: { ingress: unknown[] } }).spec.ingress;
    expect(ways('oxidicom')).toEqual([{ from: [{ podSelector: { matchLabels: { 'app.kubernetes.io/instance': 'chris', 'app.kubernetes.io/name': 'orthanc' } } }], ports: [{ protocol: 'TCP', port: 11111 }] }]);
    // A plugin's pod has none of these labels: pfcon gives it chrisproject.org/job alone.
    expect(JSON.stringify([ways('chris-pfdcm'), ways('orthanc')])).not.toContain('"podSelector":{}');
  });

  it('says how the journey ended: passed, failed at a step with what it could not take away, or never ran', async () => {
    const log: string[] = [];
    const call: ChrisCall = call_make(new Map([[ORTHANC_PASSWORD_FILE, 'word\n']]), [], log);
    const answered = (stdout: string, code: number = 0): (() => Promise<HostResult>) => (): Promise<HostResult> => Promise.resolve({ code, stdout, stderr: code === 0 ? '' : 'no such pod' });
    await expect(pacsJourney_run(call, answered('noise\nstratus-pacs {"failed": null, "why": null, "seconds": 14, "left": []}\n'))).resolves.toBe('an image went from Orthanc to CUBE through PFDCM and oxidicom in 14 s');
    await expect(pacsJourney_run(call, answered('stratus-pacs {"failed": "CUBE lists Orthanc", "why": "no PFDCM", "seconds": 300, "left": ["the query in CUBE: 500"]}\n'))).rejects.toThrow('the PACS journey failed at "CUBE lists Orthanc": no PFDCM');
    expect(log).toContain('pacs: could not take away the query in CUBE: 500');
    await expect(pacsJourney_run(call, answered('', 1))).rejects.toThrow('the PACS journey could not run: no such pod');
    await expect(pacsJourney_run(call_make(new Map(), [], log), answered(''))).rejects.toThrow('no Orthanc password yet');
  });

  /**
   * Runs the journey's program against a fake Orthanc and CUBE on one port,
   * with stand-ins for `requests` and Django's models.
   *
   * @param registers - Whether oxidicom registers the series sent.
   * @returns The program's answer, and every request it made.
   */
  const journey_run = async (registers: boolean): Promise<{ answer: { failed: string | null; left: string[] }; asked: string[] }> => {
    const asked: string[] = [];
    let sent: boolean = false;
    let removed: boolean = false;
    const server: Server = createServer((request: IncomingMessage, response: ServerResponse): void => {
      const path: string = (request.url ?? '').split('?')[0] ?? '';
      const line: string = `${request.method ?? ''} ${path}`;
      asked.push(line);
      const at: string = `http://${request.headers.host ?? ''}`;
      if (line === 'POST /api/v1/pacs/7/queries/4/retrieves/') sent = true;
      if (line === 'DELETE /api/v1/pacs/series/9/') removed = true;
      const query = { url: `${at}/api/v1/pacs/7/queries/4/`, retrieve_list: `${at}/api/v1/pacs/7/queries/4/retrieves/`, status: 'succeeded' };
      const answers: Record<string, unknown> = {
        'GET /api/v1/pacs/': { results: [{ id: 7, identifier: 'ORTHANC' }] },
        'POST /tools/create-dicom': { ID: 'abc' },
        'GET /instances/abc/simplified-tags': { SeriesInstanceUID: '1.2.3' },
        'POST /api/v1/pacs/7/queries/': query, 'GET /api/v1/pacs/7/queries/4/': query,
        'GET /api/v1/pacs/series/search/': { results: sent && registers && !removed ? [{ url: `${at}/api/v1/pacs/series/9/` }] : [] },
      };
      request.resume();
      request.on('end', (): void => { response.setHeader('content-type', 'application/json'); response.end(request.method === 'DELETE' ? '' : JSON.stringify(answers[line] ?? {})); });
    });
    await new Promise<void>((resolve): void => { server.listen(0, '127.0.0.1', resolve); });
    const root: string = mkdtempSync(join(tmpdir(), 'stratus-pacs-'));
    closers.push((): void => { server.close(); rmSync(root, { recursive: true, force: true }); });
    const at: string = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const folder of ['django/contrib/auth', 'rest_framework/authtoken']) {
      mkdirSync(join(root, folder), { recursive: true });
      const parts: string[] = folder.split('/');
      parts.forEach((_part: string, index: number): void => { writeFileSync(join(root, ...parts.slice(0, index + 1), '__init__.py'), ''); });
    }
    writeFileSync(join(root, 'django/contrib/auth/models.py'), 'class objects:\n    get = staticmethod(lambda **k: "chris")\nclass User:\n    objects = objects\n');
    writeFileSync(join(root, 'rest_framework/authtoken/models.py'), 'class key:\n    key = "k"\nclass objects:\n    get_or_create = staticmethod(lambda **k: (key, True))\nclass Token:\n    objects = objects\n');
    writeFileSync(join(root, 'requests.py'), [
      'import json as j, urllib.request, urllib.parse',
      'class Answer:',
      '    ok = True',
      '    def __init__(self, content): self.content = content',
      '    def json(self): return j.loads(self.content)',
      'class Session:',
      '    def __init__(self): self.headers = {}; self.auth = None',
      '    def ask(self, method, url, params=None, json=None):',
      '        full = url + ("?" + urllib.parse.urlencode(params) if params else "")',
      '        data = None if json is None else j.dumps(json).encode()',
      '        return Answer(urllib.request.urlopen(urllib.request.Request(full, data=data, method=method, headers=self.headers)).read())',
      '    def get(self, url, **k): return self.ask("GET", url, **k)',
      '    def post(self, url, **k): return self.ask("POST", url, **k)',
      '    def delete(self, url, **k): return self.ask("DELETE", url, **k)',
    ].join('\n'));
    const program: string = pacsJourneyProgram_render({ orthanc: at, user: 'chris', password: 'word', aet: 'ORTHANC', waitSeconds: registers ? 20 : 1 }).replace('http://localhost:8000', at);
    const stdout: string = await new Promise<string>((resolve, reject): void => {
      const child = execFile('python3', ['-c', 'import sys; exec(sys.stdin.read())'], { env: { ...process.env, PYTHONPATH: root } }, (error, out): void => { if (error !== null) reject(error); else resolve(out); });
      child.stdin?.end(program);
    });
    return { answer: JSON.parse(stdout.replace('stratus-pacs ', '')) as { failed: string | null; left: string[] }, asked };
  };

  it('the journey makes an image, finds and retrieves it, and takes away all it made', async () => {
    const { answer, asked } = await journey_run(true);
    expect(answer).toMatchObject({ failed: null, left: [] });
    expect(asked.filter((line: string): boolean => line.startsWith('DELETE'))).toEqual(['DELETE /api/v1/pacs/series/9/', 'DELETE /api/v1/pacs/7/queries/4/', 'DELETE /instances/abc']);
  });

  it('names the step that failed, and still takes away what it made', async () => {
    const { answer, asked } = await journey_run(false);
    expect(answer.failed).toBe('Orthanc sends it and oxidicom registers it');
    expect(asked.filter((line: string): boolean => line.startsWith('DELETE'))).toEqual(['DELETE /api/v1/pacs/7/queries/4/', 'DELETE /instances/abc']);
  });
});
