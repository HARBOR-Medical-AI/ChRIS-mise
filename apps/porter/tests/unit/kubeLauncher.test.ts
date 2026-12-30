/**
 * @file Berths as pods: the pod a berth is, where one stands, its start,
 * stop and status over a namespace in memory, and the frames a command in a
 * pod is heard by.
 */
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { berthKey_compute, identity_normalise } from '@fnndsc/calypso/berth';
import type { ExecAnswer, LogFollow, LogLineSink } from '../../src/launcher/docker.js';
import { berthPod_name, berthPod_spec, KubeBerthLauncher, podStanding_read, quantity_parse, type KubeLauncherOptions } from '../../src/launcher/kubeLauncher.js';
import { execFrame_take, exitCode_parse, kubeReach_read, type ExecHeard, type KubeAnswer, type KubePods } from '../../src/launcher/kubePods.js';
import type { BerthAsk } from '../../src/launcher/launcher.js';
import { launcherAddress_parse } from '../../src/host/launcherHost.js';

const CUBE: string = 'http://chris-server.chris.svc:8000/api/v1/';
const TOKEN: string = 'a-cube-token-of-the-test';
const ASK: BerthAsk = { user: 'Ana_B', uid: 7, gid: 7, cubeUrl: CUBE, token: TOKEN };
const ID: string = identity_normalise('Ana_B', CUBE);
const NAME: string = berthPod_name('mise-berth', ID, 'Ana_B');

interface Pod { metadata: { name: string; annotations: Record<string, string>; deletionTimestamp?: string }; status: Record<string, unknown> }

/** A namespace in memory: its pods run as soon as they are made, unless told how they stand. */
class Namespace implements KubePods {
  readonly pods: Map<string, Pod> = new Map();
  readonly made: string[] = [];
  readonly stdin: string[] = [];
  readonly commands: string[] = [];
  status: Record<string, unknown> = { phase: 'Running', podIP: '10.1.2.3' };
  answers: boolean = true;
  lists: number = 200;

  api_call(method: string, path: string, body?: unknown): Promise<KubeAnswer> {
    const name: string = path.replace('/pods/', '');
    if (method === 'POST') { const pod = body as Pod; this.made.push(JSON.stringify(body)); this.pods.set(pod.metadata.name, { ...pod, status: this.status }); return Promise.resolve({ status: 201, body }); }
    if (path.startsWith('/pods?')) return Promise.resolve({ status: this.lists, body: { items: [...this.pods.values()] } });
    if (method === 'DELETE') return Promise.resolve({ status: this.pods.delete(name) ? 200 : 404, body: {} });
    const pod: Pod | undefined = this.pods.get(name);
    return Promise.resolve(pod === undefined ? { status: 404, body: {} } : { status: 200, body: pod });
  }
  usage_read(): Promise<KubeAnswer> { return Promise.resolve({ status: 200, body: { containers: [{ name: 'berth', usage: { cpu: '250m', memory: '512Mi' } }] } }); }
  command_run(pod: string, _container: string, cmd: ReadonlyArray<string>, line: string | null): Promise<ExecAnswer> {
    this.commands.push(cmd.join(' '));
    if (line !== null) { this.stdin.push(line); return Promise.resolve({ code: 0, stdout: '', stderr: '' }); }
    const identity: string = this.pods.get(pod)?.metadata.annotations['org.fnndsc.mise.berth.identity'] ?? '';
    return Promise.resolve(this.answers ? { code: 0, stdout: JSON.stringify({ identity, url: 'ws://berth-x:4555', token: 'attach' }), stderr: '' } : { code: 1, stdout: '', stderr: '' });
  }
  logs_follow(_pod: string, _container: string, _fromStart: boolean, onLine: LogLineSink): LogFollow { onLine('    token:     0123456789abcdef0123', 'out'); return { stop: (): void => undefined, ended: Promise.resolve() }; }
}

describe('berths as pods', () => {
  let store: string;
  let space: Namespace;
  const options = (more: Partial<KubeLauncherOptions> = {}): KubeLauncherOptions => ({ pods: space, policy: { limits: { cpus: 1, memoryGib: 2, pids: 1024 }, holds: null }, image: 'img@sha256:abc', prefix: 'mise-berth', store, uid: 2_000_000_000, pollMs: 1, ...more });
  beforeEach(() => { store = mkdtempSync(join(tmpdir(), 'berths-')); space = new Namespace(); });
  afterEach(() => { rmSync(store, { recursive: true, force: true }); });

  it('gives a pod its own person\'s folders alone, no key to the cluster, and no token in what the cluster stores', async () => {
    const said: string[] = [];
    const berth = await new KubeBerthLauncher(options()).berth_start(ASK, (line: string): void => { said.push(line); });
    expect(berth).toMatchObject({ identity: ID, state: 'running', url: 'ws://10.1.2.3:4555', token: 'attach', container: NAME });
    const spec = (JSON.parse(space.made[0] ?? '{}') as { spec: { automountServiceAccountToken: boolean; containers: Array<{ volumeMounts: Array<{ name: string; subPath?: string }>; securityContext: unknown }> } }).spec;
    const key: string = berthKey_compute(ID);
    expect(spec.containers[0]?.volumeMounts.filter((one) => one.name === 'store').map((one) => one.subPath)).toEqual([`${key}/home`, `${key}/anchors`, `${key}/outgoing`]);
    expect(spec.automountServiceAccountToken).toBe(false);
    expect(spec.containers[0]?.securityContext).toEqual({ allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } });
    expect(space.stdin).toEqual([TOKEN]);
    expect([...space.made, ...space.commands].join('\n')).not.toContain(TOKEN);
    expect(said.join('\n')).not.toContain('0123456789abcdef');
    expect(statSync(join(store, key, 'home')).mode & 0o7777).toBe(0o700);
    expect(JSON.parse(readFileSync(join(store, key, 'owner.json'), 'utf-8'))).toEqual({ identity: ID, user: 'Ana_B' });
  });

  it('gives a berth that runs the new token instead of a second pod, and keeps a folder when its pod is stopped', async () => {
    const launcher = new KubeBerthLauncher(options());
    await launcher.berth_start(ASK);
    await launcher.berth_start({ ...ASK, token: 'second' });
    expect(space.made).toHaveLength(1);
    expect(space.stdin).toEqual([TOKEN, 'second']);
    expect(await launcher.access_read(CUBE)).toEqual([{ user: 'Ana_B', state: 'running', cohort: 'none', cpuPercent: 25, memoryBytes: 512 * 1024 ** 2, memoryLimitBytes: 2 * 1024 ** 3 }]);
    expect(await launcher.berth_stop('Ana_B', CUBE)).toBe(true);
    expect(await launcher.berth_stop('Ana_B', CUBE)).toBe(false);
    expect((await launcher.access_read(CUBE)).map((one) => `${one.user} ${one.state}`)).toEqual(['Ana_B stopped']);
    expect(await launcher.access_read('http://another.example.org/api/v1/')).toEqual([]);
    await expect(launcher.berth_start({ ...ASK, token: null })).rejects.toThrow('log in again');
  });

  it('keeps the login held through a restart', async () => {
    const launcher = new KubeBerthLauncher(options());
    await launcher.berth_start(ASK);
    await launcher.berth_stop('Ana_B', CUBE, true);
    await launcher.berth_start({ ...ASK, uid: 0, gid: 0, token: null });
    expect(space.stdin).toEqual([TOKEN, TOKEN]);
  });

  it('refuses in plain words and takes its pod away: no room, an image it cannot get, a session that stops or never answers', async () => {
    const refused = async (status: Record<string, unknown>, why: string, more: Partial<KubeLauncherOptions> = {}): Promise<void> => {
      space.status = status;
      await expect(new KubeBerthLauncher(options({ roomMs: 0, ...more })).berth_start(ASK)).rejects.toThrow(why);
      expect(space.pods.size).toBe(0);
    };
    await refused({ phase: 'Pending', conditions: [{ type: 'PodScheduled', status: 'False', reason: 'Unschedulable' }] }, 'the cluster has no room for another berth of 2 GiB');
    await refused({ phase: 'Pending', containerStatuses: [{ name: 'berth', state: { waiting: { reason: 'ImagePullBackOff', message: 'no such image' } } }] }, 'cannot start: ImagePullBackOff: no such image');
    await refused({ phase: 'Failed' }, 'the berth stopped as it started');
    await refused({ phase: 'Pending' }, 'the berth was still starting', { ceilingMs: 5 });
    space.answers = false;
    await refused({ phase: 'Running', podIP: '10.1.2.3' }, 'the berth wrote nothing', { silenceMs: 5 });
  });

  it('refuses one more than the policy holds, and an ask that is not one', async () => {
    const launcher = new KubeBerthLauncher(options({ policy: { limits: { cpus: 1, memoryGib: 2, pids: 1024 }, holds: 1 } }));
    await launcher.berth_start(ASK);
    expect(await launcher.capacity_get()).toBe(1);
    await expect(launcher.berth_start({ ...ASK, user: 'bob' })).rejects.toThrow('holds 1 berth, in use by Ana_B');
    await expect(launcher.berth_start({ ...ASK, user: '../ana' })).rejects.toThrow('not a CUBE user name');
    await expect(launcher.berth_start({ ...ASK, cubeUrl: 'nowhere' })).rejects.toThrow('not a URL');
  });

  it('never takes a listing that failed for an empty one', async () => {
    space.lists = 403;
    await expect(new KubeBerthLauncher(options()).berths_read(null)).rejects.toThrow('the cluster did not list the berths');
  });

  it('says of each berth whether it runs, starts or ended', async () => {
    const launcher = new KubeBerthLauncher(options());
    await launcher.berth_start(ASK);
    expect((await launcher.berths_read({ user: 'Ana_B', cubeUrl: CUBE }))[0]).toMatchObject({ state: 'running', url: 'ws://10.1.2.3:4555' });
    const pod = space.pods.get(NAME) as Pod;
    pod.status = { phase: 'Pending' };
    expect((await launcher.berths_read(null))[0]).toMatchObject({ state: 'running', url: null, unread: 'the berth is starting' });
    pod.status = { phase: 'Failed' };
    expect((await launcher.berths_read(null))[0]).toMatchObject({ state: 'stopped', url: null });
    pod.metadata.deletionTimestamp = 'now';
    expect(podStanding_read(pod).at).toBe('ending');
  });

  it('spells a user a pod\'s name cannot carry, and keeps two of them apart by their key', () => {
    expect(NAME).toMatch(/^mise-berth-ana-b-[0-9a-f]{16}$/);
    expect(berthPod_name('mise-berth', 'x', '__')).toMatch(/^mise-berth-[0-9a-f]{16}$/);
    expect(berthPod_spec(options(), ASK, ID)['kind']).toBe('Pod');
  });
});

describe('the cluster\'s API as the launcher speaks it', () => {
  it('hears a command by its frames, and its end by its code', () => {
    const heard: ExecHeard = { stdout: [], stderr: [], code: null };
    for (const [channel, text] of [[1, 'out'], [2, 'err'], [3, '{"status":"Failure","details":{"causes":[{"reason":"ExitCode","message":"3"}]}}']] as const) execFrame_take(heard, Buffer.concat([Buffer.from([channel]), Buffer.from(text)]));
    expect([heard.stdout.join(''), heard.stderr.join(''), heard.code]).toEqual(['out', 'err', 3]);
    expect(['{"status":"Success"}', '{"status":"Failure"}', 'not json'].map(exitCode_parse)).toEqual([0, 1, 1]);
  });

  it('reads quantities as the cluster writes them', () => {
    expect(['250m', '2Ki', '3', '1500000n', 'much', undefined].map(quantity_parse)).toEqual([0.25, 2048, 3, 0.0015, null, null]);
  });

  it('is refused outside a pod, and porter calls loopback or a service of its cluster alone', () => {
    expect(() => kubeReach_read({})).toThrow('need a launcher in a pod');
    expect(launcherAddress_parse('berth-launcher.chris-berths.svc:4191')?.[2]).toBe('4191');
    expect(launcherAddress_parse('evil.example.org:4191')).toBeNull();
  });
});
