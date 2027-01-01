/**
 * @file porter on a cluster: what its objects say (sessions that start no
 * program, folders closed to the pod's group, a way in for the router alone),
 * what a deploy keeps and never says, npm's answer, and the sign-in journey's
 * program run against a small porter of the test's own.
 */
import { describe, it, expect, afterEach, jest } from '@jest/globals';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NO_PTY_ENV, OPERATOR_SETTINGS_ENV } from '@fnndsc/calypso/settings';
import { CHRIS_RELEASE, type ChrisCall, type HostResult, type HostRunOptions, type PorterKept } from '../src/kube/chris.js';
import { KubeError, type KubeApi } from '../src/kube/kube.js';
import type { PlacedObject } from '../src/kube/certManager.js';
import { porter_ensure, porterJourney_run, porterLatest_fetch, porterObjects_build, PORTER_SECRET_FILE, type PorterAsk } from '../src/kube/porter.js';

const APPS: string = 'apps.quay.example.org';
const ASK: PorterAsk = { release: CHRIS_RELEASE, host: `porter.${APPS}`, version: '0.15.2', secret: 'a-secret-of-the-test', trusted: false, podNetworks: ['10.128.0.0/14'], launcherSecret: null };

/** A pod's container, as far as these tests read it. */
interface Container { command: string[]; env: Array<{ name: string; value?: string }>; volumeMounts: Array<{ name: string; mountPath: string; subPath?: string }> }

const object_get = (kind: string, ask: PorterAsk = ASK): Record<string, unknown> => (porterObjects_build(ask).find((one: PlacedObject): boolean => one.object.kind === kind) as PlacedObject).object as unknown as Record<string, unknown>;
const pod_get = (ask: PorterAsk = ASK): { automountServiceAccountToken: boolean; containers: Container[]; initContainers: Container[] } => (object_get('Deployment', ask)['spec'] as { template: { spec: never } }).template.spec;

describe('porter on a cluster', () => {
  const closers: Array<() => void> = [];
  afterEach(() => { for (const close of closers.splice(0)) close(); jest.restoreAllMocks(); });

  it('gives no session a terminal, by the setting porter hands on, and its pod no key to the cluster', () => {
    const pod = pod_get();
    const env: Map<string, string | undefined> = new Map(pod.containers[0]?.env.map((one) => [one.name, one.value]));
    expect(env.get(NO_PTY_ENV)).toBe('1');
    // porter passes a session only the settings on this list.
    expect(OPERATOR_SETTINGS_ENV).toContain(NO_PTY_ENV);
    expect(pod.automountServiceAccountToken).toBe(false);
    expect(env.get('PORTER_CUBE_URL')).toBe('http://chris-server.chris.svc:8000/api/v1/');
    expect(env.get('PORTER_PUBLIC_ORIGIN')).toBe(`https://porter.${APPS}`);
    expect(JSON.stringify(object_get('Deployment'))).not.toContain(ASK.secret);
  });

  it('gives sessions their terminal back when each has a berth, and asks the launcher in its own namespace, by a secret no object but the secret says', () => {
    const berthed: PorterAsk = { ...ASK, launcherSecret: 'a-launcher-secret-of-the-test' };
    const env: Map<string, string | undefined> = new Map(pod_get(berthed).containers[0]?.env.map((one) => [one.name, one.value]));
    expect(env.has(NO_PTY_ENV)).toBe(false);
    expect([env.get('PORTER_BERTHS'), env.get('PORTER_LAUNCHER')]).toEqual(['launcher', 'berth-launcher.chris-berths.svc:4191']);
    expect(JSON.stringify(object_get('Deployment', berthed))).not.toContain('a-launcher-secret-of-the-test');
  });

  it('keeps its sessions in a folder of the volume closed to the pod\'s group, since porter keeps none in an open one', () => {
    const pod = pod_get();
    expect(pod.initContainers[0]?.command[2]).toContain('chmod -R go-rwx /claim/state');
    expect(pod.containers[0]?.volumeMounts).toEqual([{ name: 'app', mountPath: '/opt/porter', subPath: 'app', readOnly: true }, { name: 'state', mountPath: '/var/lib/porter', subPath: 'state' }]);
  });

  it('is reached from the router alone, over HTTPS, and serves the trusted certificate when there is one', () => {
    expect((object_get('NetworkPolicy')['spec'] as { ingress: unknown }).ingress).toEqual([{
      from: ['ingress', 'host-network'].map((group: string) => ({ namespaceSelector: { matchLabels: { [`policy-group.network.openshift.io/${group}`]: '' } } })), ports: [{ protocol: 'TCP', port: 4180 }],
    }]);
    expect(object_get('Route')['spec']).toMatchObject({ host: `porter.${APPS}`, to: { kind: 'Service', name: 'chris-porter' }, tls: { termination: 'edge', insecureEdgeTerminationPolicy: 'Redirect' } });
    expect((object_get('Route', { ...ASK, trusted: true })['spec'] as { tls: unknown }).tls).toMatchObject({ externalCertificate: { name: 'cube-tls' } });
  });

  it('makes its secret once and never says it, keeps its address and version, and leaves a disk that stands', async () => {
    const secrets: Map<string, string> = new Map();
    const made: string[] = [];
    const log: string[] = [];
    const kept: PorterKept[] = [];
    let claimed: boolean = false;
    const call = {
      kube: {
        json_get: (path: string): Promise<unknown> => {
          if (path.endsWith('/networks/cluster')) return Promise.resolve({ status: { clusterNetwork: [{ cidr: '10.4.0.0/14' }] } });
          return claimed && path.endsWith('/persistentvolumeclaims/chris-porter') ? Promise.resolve({}) : Promise.reject(new KubeError(404, 'none'));
        },
        json_post: (path: string, body: unknown): Promise<unknown> => { made.push(`${path.split('/').at(-1) ?? ''} ${JSON.stringify(body)}`); return Promise.resolve({}); },
      } as unknown as KubeApi,
      release: CHRIS_RELEASE, porterHost: `porter.${APPS}`, address: { appsDomain: APPS, acme: null },
      porterLatest_read: (): Promise<string> => Promise.resolve('0.16.0'), porter_keep: (porter: PorterKept): void => { kept.push(porter); },
      secret_read: (file: string): string | null => secrets.get(file) ?? null, secret_write: (file: string, text: string): void => { secrets.set(file, text); },
      log: (line: string): void => { log.push(line); },
    } as unknown as ChrisCall;
    await porter_ensure(call);
    const secret: string = (secrets.get(PORTER_SECRET_FILE) ?? '').trim();
    expect(secret.length).toBeGreaterThan(20);
    expect(made[0]).toContain('"storage":"50Gi"');
    expect(made.at(-1)).toContain('"value":"0.16.0"');
    expect(made.at(-1)).toContain('"value":"10.4.0.0/14"');
    expect(kept).toEqual([{ url: `https://porter.${APPS}/`, version: '0.16.0' }]);
    expect(log.join('\n')).not.toContain(secret);
    claimed = true;
    made.length = 0;
    await porter_ensure(call);
    expect((secrets.get(PORTER_SECRET_FILE) ?? '').trim()).toBe(secret);
    expect(made.some((one: string): boolean => one.startsWith('persistentvolumeclaims'))).toBe(false);
  });

  it('takes the version npm names, and refuses an answer that names none', async () => {
    const answer = (body: string, status: number = 200): void => { jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(body, { status })); };
    answer('{"version":"0.16.0"}');
    expect(await porterLatest_fetch()).toBe('0.16.0');
    answer('{}', 503);
    await expect(porterLatest_fetch()).rejects.toThrow('npm did not say porter\'s latest version: HTTP 503');
    answer('{"version":"0.16.0; rm -rf /"}');
    await expect(porterLatest_fetch()).rejects.toThrow('npm\'s answer for porter');
  });

  /**
   * Runs the journey's program for real against a small porter.
   *
   * @param boot - What its boot stream says.
   * @param status - What its login answers.
   * @returns What the journey says, and what the porter was asked.
   */
  const journey_run = async (boot: string, status: number = 200, berths: boolean = false): Promise<{ said: Promise<string>; asked: string[] }> => {
    const asked: string[] = [];
    const server: Server = createServer((request: IncomingMessage, response: ServerResponse): void => {
      asked.push(`${request.method ?? ''} ${request.url ?? ''} ${request.headers.cookie ?? '-'} ${request.headers.origin === undefined ? 'no origin' : 'origin'}`);
      if (request.url === '/login') { response.writeHead(status, { 'content-type': 'application/json', 'set-cookie': 'door=k; Path=/' }).end(status === 200 ? '{"key":"k1","mount":"/s/k1/","state":"starting"}' : '{"error":"no"}'); return; }
      response.writeHead(200).end(request.url === '/boot/k1' ? boot : 'ok');
    });
    await new Promise<void>((resolve): void => { server.listen(0, '127.0.0.1', resolve); });
    closers.push((): void => { server.close(); });
    const folder: string = mkdtempSync(join(tmpdir(), 'stratus-porter-'));
    closers.push((): void => { rmSync(folder, { recursive: true, force: true }); });
    writeFileSync(join(folder, 'pw'), 'secret-word\n');
    const host = (command: string, args: ReadonlyArray<string>, options: HostRunOptions = {}): Promise<HostResult> => new Promise((resolve): void => {
      const child = spawn(command, [...args], { env: { ...process.env, ...options.env, PORTER_URL: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/` } });
      let stdout: string = '';
      let stderr: string = '';
      child.stdout.on('data', (part: Buffer): void => { stdout += part.toString(); });
      child.stderr.on('data', (part: Buffer): void => { stderr += part.toString(); });
      child.on('close', (code: number | null): void => { resolve({ code: code ?? 1, stdout, stderr }); });
      child.stdin.end(options.stdin);
    });
    const call = { host, folder, porterHost: `porter.${APPS}`, address: { appsDomain: APPS }, log: (): void => undefined, ...(berths ? { berths, files: { volumeHandle: 'f:1:/f' } } : {}) } as unknown as ChrisCall;
    return { said: porterJourney_run(call, 'python3', { CHRIS_SMOKE_USER: 'smoke', CHRIS_SMOKE_PASSWORD_FILE: join(folder, 'pw') }), asked };
  };

  it('signs the test user in, follows the session until it opens, reads its page and signs out', async () => {
    const { said, asked } = await journey_run('event: line\ndata: {}\n\nevent: ready\ndata: {}\n\n');
    expect(await said).toMatch(/^the test user signed in at porter\.apps\.quay\.example\.org in \d+ s$/);
    expect(asked).toEqual(['GET /healthz - origin', 'POST /login - origin', 'GET /boot/k1 door=k origin', 'GET /s/k1/ door=k origin', 'POST /logout door=k origin']);
  });

  it('passes only in a berth of its own once the deploy gives them', async () => {
    const own: string = 'event: line\ndata: {"text":"[ OK ]    Berth        smoke\'s berth answers"}\n\n';
    expect(await (await journey_run(`${own}event: ready\ndata: {}\n\n`, 200, true)).said).toMatch(/ s, in a berth of its own$/);
    await expect((await journey_run('event: ready\ndata: {}\n\n', 200, true)).said).rejects.toThrow('not in a berth of its own');
  });

  it('names the step that failed: a sign-in refused, a session that did not start', async () => {
    await expect((await journey_run('', 401)).said).rejects.toThrow('the sign-in test failed at "the test user signs in": HTTP 401: {"error":"no"}');
    await expect((await journey_run('event: failed\ndata: {}\n\n')).said).rejects.toThrow('the sign-in test failed at "the session opens": porter could not start it');
  });
});
