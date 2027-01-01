/**
 * @file `chris plugin sync` on a ChRIS on a cluster, over the fakes; where
 * `play --status` says a cluster's ChRIS lines stand; `--yes` on a line that
 * asks; and the script porter's pod is given, run by a real `sh`.
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferSink, HeadlessSurface, JobRunner, runner_install, sink_set, surface_set, type LineStatus, type PromptRequest } from '@fnndsc/brasa/core';
import { ansi_strip } from '@fnndsc/menu';
import { pluginPlanLine_make, pluginPodScript_render } from '../src/chris/plugins.js';
import { chrisStore_beside, type ChrisStore } from '../src/chris/store.js';
import { FakeBuildWorld, FakeCloudBuilder, FakeInstaller } from '../src/cloud/fake/builder.js';
import { FAKE_INDEX_COMMIT, FakeChrisVm } from '../src/cloud/fake/chris.js';
import type { ClusterStore } from '../src/cluster/state.js';
import { STEPS_SOURCE, type BuildDeps } from '../src/cluster/steps.js';
import type { ChrisCommandContext } from '../src/commands/chris.js';
import { lineStatusProviders_make } from '../src/commands/lineStatus.js';
import { fakeChrisWork_make, verifyReach_fake } from '../src/kube/fakeKube.js';
import { PORTER_APP } from '../src/kube/porterInstall.js';
import { NetStore } from '../src/net/state.js';
import { VmStore } from '../src/vm/state.js';
import { builtClusters_make } from './support/builtCluster.js';
import { chris_run } from './support/commandRun.js';

const plain = (text: string | undefined): string => ansi_strip(text ?? '');
const URL_AT: string = 'https://cube.apps.harbor.oci.chrisproject.org/api/v1/';
const SYNC: string[] = ['plugin', 'sync', '--on', 'harbor'];

describe('the plugins of a ChRIS on a cluster', () => {
  let root: string;
  let cube: FakeChrisVm;
  let clusters: ClusterStore;
  let chris: ChrisStore;
  let context: ChrisCommandContext;
  let surface: HeadlessSurface & { answers: string[]; asked: string[] };
  let said: string[];

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stratus-cluster-plugins-'));
    cube = new FakeChrisVm();
    clusters = builtClusters_make(['harbor']);
    clusters.record_update('harbor', (record) => { record.steps['verify'] = { state: 'done', note: '11 of 11 pass' }; });
    chris = chrisStore_beside(clusters.root);
    chris.create({ name: 'blt', created: '2026-12-01T00:00:00.000Z', target: { kind: 'cluster', name: 'harbor' }, profile: 'minimal', url: URL_AT, deployed: '2026-12-01T01:00:00.000Z', porter: 'https://porter.apps.harbor.oci.chrisproject.org/', phases: { deploy: { state: 'done' }, seed: { state: 'done' }, smoke: { state: 'done' } } });
    const world: FakeBuildWorld = new FakeBuildWorld(0);
    const builder: FakeCloudBuilder = new FakeCloudBuilder(world);
    const deps: BuildDeps = { store: clusters, builder, installer: new FakeInstaller(world), zones: 3, version: '4.22', pollMs: 0, hostsWaitMs: 0, installWaitMs: 0, reach: verifyReach_fake(() => []), chris: fakeChrisWork_make(cube) };
    context = {
      vms: new VmStore(join(root, 'vms')), nets: new NetStore(join(root, 'nets')), builder,
      resolve: async (): Promise<string[]> => [], nameservers_get: async (): Promise<string[]> => [], registrar: null, status_get: async (): Promise<number | null> => 200,
      tickMs: 0, clusters: { clusters, chris, deps },
    };
    surface = Object.assign(new HeadlessSurface(), { answers: [] as string[], asked: [] as string[] });
    (surface.capabilities as { tasks?: boolean }).tasks = true;
    surface.prompt = async (request: PromptRequest): Promise<string> => { surface.asked.push(request.message); return surface.answers.shift() ?? ''; };
    surface_set(surface);
    said = [];
    sink_set(Object.assign(new BufferSink(), { err_write: (chunk: string | Buffer): void => { said.push(String(chunk)); } }));
    runner_install(new JobRunner(join(root, 'jobs'), [{ id: STEPS_SOURCE, label: 'steps' }]));
  });

  afterEach(() => {
    runner_install(null);
    surface_set(new HeadlessSurface());
    rmSync(root, { recursive: true, force: true });
    rmSync(join(clusters.root, '..'), { recursive: true, force: true });
  });

  /** Where a line stands, as `play --status` words it. */
  async function standing_read(line: string): Promise<LineStatus | null> {
    const provider = lineStatusProviders_make({ nets: context.nets, vms: context.vms, clusters, chris }).find((one) => one.verb === line.split(' ')[0]);
    return await (provider?.read(line.split(' ')) ?? null);
  }

  it('asks with the plan\'s counts, applies it pinned, and a replay has nothing to add', async () => {
    surface.answers = ['y'];
    const synced = await chris_run(context, SYNC);
    expect(synced.renderedErr ?? '').toBe('');
    expect(surface.asked).toHaveLength(1);
    expect(surface.asked[0]).toContain('chris plugin sync blt: adds 4 from chris-plugins @ 8c9a1f6');
    expect(plain(synced.rendered)).toBe(`blt: 4 added, 0 skipped, 1 reported, 0 failed from chris-plugins @ 8c9a1f6 at ${URL_AT}\n`);
    expect(cube.syncs.at(-1)).toEqual({ kind: 'apply', ask: { source: 'FNNDSC/chris-plugins@main', ref: FAKE_INDEX_COMMIT } });
    expect(plain((await chris_run(context, SYNC)).rendered)).toContain('blt: nothing to add');
  });

  it('with --yes asks nobody, and prints the question and its answer', async () => {
    const synced = await chris_run(context, [...SYNC, '--yes']);
    expect(surface.asked).toEqual([]);
    expect(cube.plugins.size).toBe(4);
    expect(plain(synced.rendered)).not.toContain('Continue?');
    expect(said.join('')).toMatch(/adds 4 from .* Continue\? \[y\/N\] y \(--yes\)/);
  });

  it('with --yes still asks for a password no file gives, and rm keeps its own word', async () => {
    surface.answers = ['jorge-password'];
    expect(plain((await chris_run(context, ['user', 'add', 'jorge', '--email', 'jorge@example.org', '--yes'])).rendered)).toContain('jorge added');
    expect(surface.asked).toHaveLength(1);
    expect(surface.asked[0]).toMatch(/password/);
    expect((await chris_run(context, ['user', 'rm', 'jorge', '--yes'])).renderedErr).toBe('chris user rm: --yes: rm takes --force\n');
    expect(cube.users.has('jorge')).toBe(true);
  });

  it('refuses one with no porter, naming the deploy that puts it up, and says when CUBE gives no token', async () => {
    cube.tokenRefused = true;
    expect((await chris_run(context, SYNC)).renderedErr).toContain('blt on the cluster harbor: CUBE gave no token for its admin, chris');
    chris.record_update('blt', (record) => { delete record.porter; });
    expect((await chris_run(context, SYNC)).renderedErr).toBe("chris plugin sync: blt: no porter runs there, and plugin sync needs porter's chell (chris deploy blt --on harbor --profile minimal)\n");
  });

  it('reads where a script\'s lines stand for a ChRIS on a cluster', async () => {
    expect(await standing_read('chris deploy blt --on harbor --profile minimal --yes')).toEqual({ state: 'done', detail: 'deployed 2026-12-01' });
    expect(await standing_read('chris deploy blt --on harbor --profile complete')).toEqual({ state: 'changed', detail: 'profile minimal → complete' });
    expect(await standing_read('chris deploy blt --on harbor --profile minimal --cube-host cube')).toMatchObject({ state: 'done' });
    expect(await standing_read('chris deploy blt --on nowhere --profile minimal')).toMatchObject({ state: 'not yet' });
    expect(await standing_read('chris deploy other --on harbor --profile minimal')).toMatchObject({ state: 'ready' });
    expect(await standing_read('chris user add jorge --email j@example.org --groups pacs_users --on harbor')).toEqual({ state: 'ready', detail: 'checks CUBE when it runs; an existing user is left unchanged', password: 'asked' });
    expect(await standing_read('chris plugin sync --on harbor --yes')).toMatchObject({ state: 'ready' });
  });
});

describe('the script porter\'s pod is given', () => {
  it('finds porter\'s chell in its folder and hands it the token on stdin alone', () => {
    const app: string = mkdtempSync(join(tmpdir(), 'stratus-pod-'));
    const chell: string = join(app, 'node_modules', '@fnndsc', 'chell');
    mkdirSync(join(app, 'node_modules', '@fnndsc', 'porter'), { recursive: true });
    mkdirSync(join(chell, 'dist'), { recursive: true });
    writeFileSync(join(chell, 'package.json'), JSON.stringify({ name: '@fnndsc/chell', version: '9.1.0', main: 'dist/index.js' }));
    writeFileSync(join(chell, 'dist', 'index.js'), 'const read = require("fs").readFileSync(0, "utf8"); console.log(JSON.stringify({ args: process.argv.slice(2), read }));');
    const script: string = pluginPodScript_render(pluginPlanLine_make({ ref: 'v1' }), 'http://chris-server.chris.svc:8000/api/v1/', 'a-token').replaceAll(PORTER_APP, app);
    const ran = spawnSync('sh', ['-s'], { input: script, encoding: 'utf8' });
    rmSync(app, { recursive: true, force: true });
    expect(ran.stderr).toBe('');
    const [mark, said] = ran.stdout.split('\n');
    expect(mark).toBe('stratus-sync chell 9.1.0');
    const { args, read } = JSON.parse(said ?? '') as { args: string[]; read: string };
    expect(read).toBe('a-token\n');
    expect(args.join(' ')).not.toContain('a-token');
    expect(args.at(-1)).toBe('chris@http://chris-server.chris.svc:8000/api/v1/');
    expect(args.at(-2)).toContain('--ref v1 --plan');
  });
});
