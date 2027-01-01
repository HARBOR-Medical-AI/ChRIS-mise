/**
 * @file A password saved before its account is made: kept owner-only, said
 * by `play --status`, taken by the line that makes the account and removed
 * once it stands.
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferSink, HeadlessSurface, JobRunner, runner_install, sink_set, surface_set, type LineStatus, type PromptRequest } from '@fnndsc/brasa/core';
import { ansi_strip } from '@fnndsc/menu';
import { savedPasswords_beside, type SavedPasswords } from '../src/chris/savedPasswords.js';
import { chrisStore_beside, type ChrisStore } from '../src/chris/store.js';
import { FakeBuildWorld, FakeCloudBuilder, FakeInstaller } from '../src/cloud/fake/builder.js';
import { FakeChrisVm } from '../src/cloud/fake/chris.js';
import type { ClusterStore } from '../src/cluster/state.js';
import { STEPS_SOURCE, type BuildDeps } from '../src/cluster/steps.js';
import type { ChrisCommandContext } from '../src/commands/chris.js';
import { lineStatusProviders_make } from '../src/commands/lineStatus.js';
import { fakeChrisWork_make, verifyReach_fake } from '../src/kube/fakeKube.js';
import { NetStore } from '../src/net/state.js';
import { VmStore } from '../src/vm/state.js';
import { builtClusters_make } from './support/builtCluster.js';
import { chris_run } from './support/commandRun.js';

const ADD: string[] = ['user', 'add', 'jorge', '--email', 'jorge@example.org', '--on', 'harbor', '--yes'];

describe('a password saved before its account', () => {
  let root: string;
  let cube: FakeChrisVm;
  let clusters: ClusterStore;
  let chris: ChrisStore;
  let passwords: SavedPasswords;
  let context: ChrisCommandContext;
  let surface: HeadlessSurface & { answers: string[]; asked: PromptRequest[] };
  let said: string[];

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stratus-passwords-'));
    cube = new FakeChrisVm();
    clusters = builtClusters_make(['harbor']);
    chris = chrisStore_beside(clusters.root);
    passwords = savedPasswords_beside(clusters.root);
    chris.create({ name: 'blt', created: '2026-12-01T00:00:00.000Z', target: { kind: 'cluster', name: 'harbor' }, profile: 'minimal', url: 'https://cube.example.org/api/v1/', deployed: '2026-12-01T01:00:00.000Z', phases: { deploy: { state: 'done' }, seed: { state: 'done' }, smoke: { state: 'done' } } });
    const world: FakeBuildWorld = new FakeBuildWorld(0);
    const builder: FakeCloudBuilder = new FakeCloudBuilder(world);
    const deps: BuildDeps = { store: clusters, builder, installer: new FakeInstaller(world), zones: 3, version: '4.22', pollMs: 0, hostsWaitMs: 0, installWaitMs: 0, reach: verifyReach_fake(() => []), chris: fakeChrisWork_make(cube) };
    context = {
      vms: new VmStore(join(root, 'vms')), nets: new NetStore(join(root, 'nets')), builder, passwords,
      resolve: async (): Promise<string[]> => [], nameservers_get: async (): Promise<string[]> => [], registrar: null, status_get: async (): Promise<number | null> => 200,
      tickMs: 0, clusters: { clusters, chris, deps },
    };
    surface = Object.assign(new HeadlessSurface(), { answers: [] as string[], asked: [] as PromptRequest[] });
    (surface.capabilities as { tasks?: boolean }).tasks = true;
    surface.prompt = async (request: PromptRequest): Promise<string> => { surface.asked.push(request); return surface.answers.shift() ?? ''; };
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

  /** What `play --status` says of a line's password. */
  async function password_status(line: string): Promise<LineStatus['password']> {
    const provider = lineStatusProviders_make({ nets: context.nets, vms: context.vms, clusters, chris, passwords }).find((one) => one.verb === 'chris');
    return (await provider?.read(line.split(' ')))?.password;
  }

  it('is asked hidden, kept owner-only, and makes the account with nobody asked; then it is gone', async () => {
    expect(await password_status(`chris ${ADD.join(' ')}`)).toBe('asked');
    surface.answers = ['jorge-password', 'jorge-password'];
    const saved = await chris_run(context, ['user', 'password', 'jorge', '--on', 'harbor']);
    expect(saved.renderedErr ?? '').toBe('');
    expect(saved.rendered).not.toContain('jorge-password');
    expect(surface.asked).toHaveLength(2);
    expect(surface.asked.every((request) => request.hidden === true)).toBe(true);
    const folder: string = join(clusters.root, '..', 'passwords', 'harbor', 'auth');
    expect(statSync(join(folder, 'jorge.password')).mode & 0o777).toBe(0o600);
    expect(statSync(folder).mode & 0o777).toBe(0o700);
    expect(await password_status(`chris ${ADD.join(' ')}`)).toBe('saved');

    surface.asked = [];
    expect(ansi_strip((await chris_run(context, ADD)).rendered)).toContain('jorge added');
    expect(surface.asked).toEqual([]);
    expect(cube.made.at(-1)?.password).toBe('jorge-password');
    expect(said.join('')).toContain('its password the one saved for it');
    expect(said.join('')).not.toContain('jorge-password');
    expect(readdirSync(folder)).toEqual([]);
  });

  it('is saved before the ChRIS stands, and an account already there leaves none behind', async () => {
    surface.answers = ['later-password', 'later-password'];
    await chris_run(context, ['user', 'password', 'anabela', '--on', 'not-built-yet']);
    expect(passwords.password_read('not-built-yet', 'anabela')).toBe('later-password');
    passwords.password_save('harbor', 'jorge', 'first-password');
    await chris_run(context, ADD);
    passwords.password_save('harbor', 'jorge', 'second-password');
    expect(ansi_strip((await chris_run(context, ADD)).rendered)).toContain('already exists');
    expect(passwords.password_read('harbor', 'jorge')).toBeNull();
    expect(cube.made.map((one) => one.password)).toEqual(['first-password']);
  });

  it('refuses two that differ, one too short, a line with no ChRIS, and a name that is a path; an empty answer changes nothing and --forget removes it', async () => {
    const save = ['user', 'password', 'jorge', '--on', 'harbor'];
    surface.answers = ['jorge-password', 'jorge-passwore'];
    expect((await chris_run(context, save)).renderedErr).toContain('do not match; nothing saved');
    surface.answers = ['short'];
    expect((await chris_run(context, save)).renderedErr).toContain('shorter than eight');
    expect((await chris_run(context, ['user', 'password', 'jorge'])).renderedErr).toContain('--on <name>');
    surface.answers = ['jorge-password', 'jorge-password'];
    expect((await chris_run(context, ['user', 'password', 'jorge', '--on', '../clusters'])).renderedErr).toContain('lower-case letters');
    expect(passwords.password_read('harbor', 'jorge')).toBeNull();
    passwords.password_save('harbor', 'jorge', 'jorge-password');
    surface.answers = [''];
    expect((await chris_run(context, save)).rendered).toContain('nothing changed for jorge');
    expect(passwords.password_read('harbor', 'jorge')).toBe('jorge-password');
    expect((await chris_run(context, [...save, '--forget'])).rendered).toContain('no password is saved for jorge');
    expect(passwords.password_read('harbor', 'jorge')).toBeNull();
  });

  it('is said for a VM\'s admin on its first deploy, and never for a cluster\'s or a line that names a file', async () => {
    expect(await password_status('chris deploy box --profile minimal')).toBe('asked');
    passwords.password_save('box', 'chris', 'admin-password');
    expect(await password_status('chris deploy box --profile minimal')).toBe('saved');
    expect(await password_status('chris deploy box --profile minimal --admin-password-file /p')).toBeUndefined();
    expect(await password_status('chris deploy blt --on harbor --profile minimal')).toBeUndefined();
    expect(await password_status('chris user add jorge --email j@example.org --password-file /p --on harbor')).toBeUndefined();
  });
});
