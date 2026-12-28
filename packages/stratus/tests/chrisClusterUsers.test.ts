/**
 * @file `chris user add`, `chris user mod` and `chris passwd` on a ChRIS on a
 * cluster, over the fakes: what CUBE holds is read in its container before
 * the question, and the change runs there.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HeadlessSurface, JobRunner, runner_install, surface_set, type PromptRequest } from '@fnndsc/brasa/core';
import { ansi_strip } from '@fnndsc/menu';
import { cubeAccounts_read } from '../src/chris/accounts.js';
import { chrisStore_beside } from '../src/chris/store.js';
import { FakeBuildWorld, FakeCloudBuilder, FakeInstaller } from '../src/cloud/fake/builder.js';
import { FakeChrisVm } from '../src/cloud/fake/chris.js';
import type { ClusterStore } from '../src/cluster/state.js';
import { STEPS_SOURCE, type BuildDeps } from '../src/cluster/steps.js';
import type { ChrisCommandContext } from '../src/commands/chris.js';
import { fakeChrisWork_make, verifyReach_fake } from '../src/kube/fakeKube.js';
import { NetStore } from '../src/net/state.js';
import { VmStore } from '../src/vm/state.js';
import { builtClusters_make } from './support/builtCluster.js';
import { chris_run } from './support/commandRun.js';

const plain = (text: string | undefined): string => ansi_strip(text ?? '');
const URL_AT: string = 'https://cube.apps.harbor.oci.chrisproject.org/api/v1/';

describe('the accounts of a ChRIS on a cluster', () => {
  let root: string;
  let cube: FakeChrisVm;
  let clusters: ClusterStore;
  let context: ChrisCommandContext;
  let surface: HeadlessSurface & { answers: string[]; asked: string[] };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stratus-cluster-users-'));
    cube = new FakeChrisVm();
    clusters = builtClusters_make(['harbor']);
    const chris = chrisStore_beside(clusters.root);
    chris.create({ name: 'blt', created: '2026-12-01T00:00:00.000Z', target: { kind: 'cluster', name: 'harbor' }, profile: 'minimal', url: URL_AT, phases: {} });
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
    runner_install(new JobRunner(join(root, 'jobs'), [{ id: STEPS_SOURCE, label: 'steps' }]));
  });

  afterEach(() => {
    runner_install(null);
    surface_set(new HeadlessSurface());
    rmSync(root, { recursive: true, force: true });
    rmSync(join(clusters.root, '..'), { recursive: true, force: true });
  });

  it('adds one, named by the ChRIS or its cluster: the accounts there counted in the question, the password asked after', async () => {
    const before: number = cube.users.size;
    surface.answers = ['y', 'jorge-password'];
    const added = await chris_run(context, ['user', 'add', 'jorge', '--email', 'jorge@example.org', '--groups', 'pacs_users', '--on', 'harbor']);
    expect(added.renderedErr ?? '').toBe('');
    expect(plain(added.rendered)).toBe(`blt on the cluster harbor: jorge added at ${URL_AT} (jorge@example.org, in all_users, pacs_users)\n`);
    expect(surface.asked[0]).toContain(`${String(before)} account`);
    expect(surface.asked[0]).toContain('on blt on the cluster harbor');
    expect(cube.made).toHaveLength(1);
    surface.asked = [];
    expect(plain((await chris_run(context, ['user', 'add', 'jorge', '--email', 'jorge@example.org'])).rendered)).toMatch(/jorge already exists .* left unchanged/);
    expect((await chris_run(context, ['user', 'add', 'ana', '--email', 'ana@example.org', '--groups', 'radiology'])).renderedErr).toContain('user name is 4 to 32');
    expect((await chris_run(context, ['user', 'add', 'anabela', '--email', 'ana@example.org', '--groups', 'radiology'])).renderedErr).toContain('CUBE has no group radiology');
    expect(surface.asked).toEqual([]);
  });

  it('changes one\'s email and groups against what CUBE holds, and its password', async () => {
    surface.answers = ['y', 'jorge-password'];
    await chris_run(context, ['user', 'add', 'jorge', '--email', 'jorge@example.org', '--groups', 'pacs_users']);
    surface.asked = [];
    surface.answers = ['y'];
    const changed = await chris_run(context, ['user', 'mod', 'jorge', '--email', 'j@example.org', '--groups', 'all_users', '--on', 'blt']);
    expect(surface.asked[0]).toContain('email jorge@example.org → j@example.org; groups − pacs_users');
    expect(plain(changed.rendered)).toContain('blt on the cluster harbor: jorge changed');
    expect(cube.users.get('jorge')).toBe('j@example.org');
    surface.answers = ['jorge-password-2', 'jorge-password-2'];
    expect(plain((await chris_run(context, ['passwd', 'jorge'])).rendered)).toContain('jorge\'s password changed');
    expect(cube.passwords.get('jorge')).toBe('jorge-password-2');
    expect((await chris_run(context, ['passwd', 'chris'])).renderedErr).toContain('the admin\'s password there is the chart\'s');
  });

  it('says why when CUBE\'s container does not answer the read', async () => {
    const held = await cubeAccounts_read(async () => async () => ({ code: 1, stdout: '', stderr: 'error: no pod is running\n' }));
    expect(held).toMatchObject({ accounts: null, groups: null, accountsWhy: 'error: no pod is running' });
  });
});
