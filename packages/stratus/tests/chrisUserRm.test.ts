/**
 * @file `chris user rm` (docs/stratus.adoc, D16): an account deleted in
 * CUBE's container, on a VM and on a cluster, over the fakes. What it holds
 * is listed and then asked about; a NO deletes nothing; `--force` skips only
 * the question; the admin, a superuser, staff and the admin group's members
 * are refused with or without it, as is an account CUBE does not hold and a
 * READ session; the program reaches the container on stdin.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BufferSink, HeadlessSurface, JobRunner, runner_install, sink_set, surface_set, type PromptRequest } from '@fnndsc/brasa/core';
import { ansi_strip, LINE_DECLINED_MODEL_KIND, STRATUS_PROMPT_PURPOSES, STRATUS_ACTING_VERBS, promptEffect_get } from '@fnndsc/menu';
import { FakeBuildWorld, FakeCloudBuilder, FakeInstaller } from '../src/cloud/fake/builder.js';
import { FakeChrisVm } from '../src/cloud/fake/chris.js';
import { ChrisStore, chrisStore_beside } from '../src/chris/store.js';
import { userHeld_lines, userRmAnswer_parse, userRmProgram_render, userRmRefusal_find, type UserHeld } from '../src/chris/userRm.js';
import { CUBE_PYTHON_LINE, CUBE_PYTHON_PROGRAM } from '../src/chris/users.js';
import type { ClusterStore } from '../src/cluster/state.js';
import { STEPS_SOURCE, type BuildDeps } from '../src/cluster/steps.js';
import type { ChrisCommandContext } from '../src/commands/chris.js';
import { chrisWork_cluster, CHRIS_RELEASE, type ChrisCall, type HostRunOptions } from '../src/kube/chris.js';
import { fakeChrisWork_make, verifyReach_fake } from '../src/kube/fakeKube.js';
import { NetStore } from '../src/net/state.js';
import { TIER_REFUSAL } from '../src/tier.js';
import type { VmRemote } from '../src/vm/remote.js';
import { VmStore, type VmRecord } from '../src/vm/state.js';
import { builtClusters_make } from './support/builtCluster.js';
import { chris_run } from './support/commandRun.js';

const plain = (text: string | undefined): string => ansi_strip(text ?? '');

/** The deployed record a VM's ChRIS leaves, as `chris deploy` writes it. */
const VM_CHRIS = { profile: 'minimal', compute: 'store', url: 'http://203.0.113.10/api/v1/', host: null, deployed: '2026-12-01T00:00:00.000Z' };

describe('chris user rm', () => {
  let root: string;
  let vms: VmStore;
  let vm: FakeChrisVm;
  let cube: FakeChrisVm;
  let clusters: ClusterStore;
  let chris: ChrisStore;
  let sink: BufferSink;
  let context: ChrisCommandContext;
  let surface: HeadlessSurface & { answers: string[]; asked: string[]; purposes: Array<string | undefined> };

  /** Gives a fake CUBE the account jorge: three feeds, files, uploads, a token. */
  const jorge_give = (into: FakeChrisVm): void => {
    into.users.set('jorge', 'jorge@example.org');
    into.groups.get('all_users')?.add('jorge');
    into.groups.get('pacs_users')?.add('jorge');
    into.holdings.set('jorge', { feeds: ['knee', 'brain', 'run-03'], counts: { 'plugininstances.PluginInstance': 7, 'core.ChrisFile': 42, 'core.ChrisFolder': 9, 'authtoken.Token': 1, 'feeds.FeedUserPermission': 2 }, uploads: 5, pacs: 0 });
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stratus-user-rm-'));
    vms = new VmStore(join(root, 'vms'));
    mkdirSync(vms.folder_derive('store'), { recursive: true });
    vms.record_write({ name: 'store', created: '2026-12-01T00:00:00.000Z', region: 'us-ashburn-1', built: '2026-12-01T00:00:00.000Z', chris: VM_CHRIS } as VmRecord);
    vms.key_ensure('store');
    vm = new FakeChrisVm();
    cube = new FakeChrisVm();
    jorge_give(vm);
    jorge_give(cube);
    clusters = builtClusters_make(['harbor']);
    chris = chrisStore_beside(clusters.root);
    chris.create({ name: 'blt', created: '2026-12-01T00:00:00.000Z', target: { kind: 'cluster', name: 'harbor' }, profile: 'minimal', url: 'https://cube.apps.harbor.oci.chrisproject.org/api/v1/', phases: {} });
    const world: FakeBuildWorld = new FakeBuildWorld(0);
    const builder: FakeCloudBuilder = new FakeCloudBuilder(world);
    const deps: BuildDeps = { store: clusters, builder, installer: new FakeInstaller(world), zones: 3, version: '4.22', pollMs: 0, hostsWaitMs: 0, installWaitMs: 0, reach: verifyReach_fake(() => []), chris: fakeChrisWork_make(cube) };
    context = {
      vms, nets: new NetStore(join(root, 'nets')), builder,
      resolve: async (): Promise<string[]> => [], nameservers_get: async (): Promise<string[]> => [], registrar: null, status_get: async (): Promise<number | null> => 200,
      remote_open: async (): Promise<VmRemote> => vm, tickMs: 0,
      clusters: { clusters, chris, deps },
    };
    surface = Object.assign(new HeadlessSurface(), { answers: [] as string[], asked: [] as string[], purposes: [] as Array<string | undefined> });
    (surface.capabilities as { tasks?: boolean }).tasks = true;
    surface.prompt = async (request: PromptRequest): Promise<string> => { surface.asked.push(request.message); surface.purposes.push(request.purpose); return surface.answers.shift() ?? ''; };
    surface_set(surface);
    runner_install(new JobRunner(join(root, 'jobs'), [{ id: STEPS_SOURCE, label: 'steps' }]));
    sink = new BufferSink();
    sink_set(sink);
  });

  afterEach(() => {
    runner_install(null);
    surface_set(new HeadlessSurface());
    rmSync(root, { recursive: true, force: true });
    rmSync(join(clusters.root, '..'), { recursive: true, force: true });
  });

  /** What the sink was given, plain. */
  const shown = (): string => plain(sink.text_get());

  it('lists what the account holds, then asks; a NO deletes nothing', async () => {
    surface.answers = ['n'];
    const declined = await chris_run(context, ['user', 'rm', 'jorge', '--on', 'store']);
    expect(declined.model?.kind).toBe(LINE_DECLINED_MODEL_KIND);
    expect(plain(declined.rendered)).toContain('stopped before jorge was deleted; nothing changed on store');
    const listed: string = shown();
    expect(listed).toContain('chris user rm jorge: on the ChRIS at http://203.0.113.10/api/v1/, on store, deleting jorge deletes with it:');
    expect(listed).toContain('  feeds             3: brain, knee, run-03');
    expect(listed).toContain('  files             42 (uploads 5, PACS 0)');
    expect(listed).toContain('  plugin instances  7');
    expect(listed).toContain('  folders           9');
    expect(listed).toContain('  groups            2: all_users, pacs_users (memberships only; the groups stay)');
    expect(listed).toContain('  tokens            1');
    expect(listed).toContain('  other rows        feeds.FeedUserPermission 2');
    // The listing comes before the question, and the question carries its counts.
    expect(surface.asked).toEqual(['chris user rm jorge: deletes jorge from the ChRIS at http://203.0.113.10/api/v1/, on store, and with it everything listed (3 feeds, 7 plugin instances, 42 files); none of it can be had back. A NO deletes nothing. Continue? [y/N]']);
    expect(surface.purposes).toEqual([STRATUS_PROMPT_PURPOSES.chrisUserRemove]);
    expect(vm.users.has('jorge')).toBe(true);
    expect(vm.removed).toEqual([]);
  });

  it('deletes on a yes from the only ChRIS, and says what went', async () => {
    rmSync(chris.folder_derive('blt'), { recursive: true, force: true });
    surface.answers = ['y'];
    const done = await chris_run(context, ['user', 'rm', 'jorge']);
    expect(done.renderedErr ?? '').toBe('');
    expect(plain(done.rendered)).toContain('store: jorge deleted at http://203.0.113.10/api/v1/:');
    expect(plain(done.rendered)).toContain('(3 feeds, 7 plugin instances, 42 files)');
    expect(vm.removed).toEqual(['jorge']);
    expect(vm.users.has('jorge')).toBe(false);
    expect(vm.groups.get('all_users')?.has('jorge')).toBe(false);
  });

  it('--force deletes without asking', async () => {
    const done = await chris_run(context, ['user', 'rm', 'jorge', '--on', 'store', '--force']);
    expect(done.renderedErr ?? '').toBe('');
    expect(surface.asked).toEqual([]);
    expect(shown()).toContain('feeds             3: brain, knee, run-03');
    expect(vm.removed).toEqual(['jorge']);
  });

  it('refuses chris, a superuser, staff and the admin group\'s members, even with --force', async () => {
    expect((await chris_run(context, ['user', 'rm', 'chris', '--force'])).renderedErr).toBe('chris user rm: chris is the admin; stratus deletes no admin account\n');
    vm.users.set('boss', 'boss@example.org');
    vm.superusers.add('boss');
    vm.users.set('keeper', 'keeper@example.org');
    vm.staff.add('keeper');
    vm.users.set('ldapadmin', 'ldap@example.org');
    vm.groups.set('chris_admin', new Set(['ldapadmin']));
    expect((await chris_run(context, ['user', 'rm', 'boss', '--on', 'store', '--force'])).renderedErr).toBe('chris user rm: store: boss is a superuser; stratus deletes no admin account\n');
    expect((await chris_run(context, ['user', 'rm', 'keeper', '--on', 'store', '--force'])).renderedErr).toBe('chris user rm: store: keeper is staff; stratus deletes no admin account\n');
    expect((await chris_run(context, ['user', 'rm', 'ldapadmin', '--on', 'store', '--force'])).renderedErr).toBe('chris user rm: store: ldapadmin is in chris_admin; stratus deletes no admin account\n');
    expect(surface.asked).toEqual([]);
    expect(vm.removed).toEqual([]);
    // The program refuses again in CUBE, should the account change between the read and the delete.
    await expect(vm.run(CUBE_PYTHON_LINE, userRmProgram_render({ username: 'boss', mode: 'delete' }))).resolves.toEqual({ code: 0, stdout: 'stratus-user-rm refused "a superuser"\n', stderr: '' });
  });

  it('refuses an account CUBE does not hold, a bad name and options rm does not take', async () => {
    expect((await chris_run(context, ['user', 'rm', 'maria', '--on', 'store', '--force'])).renderedErr).toBe('chris user rm: store: no account maria; nothing deleted\n');
    expect((await chris_run(context, ['user', 'rm', '-bad'])).renderedErr ?? '').not.toBe('');
    expect((await chris_run(context, ['user', 'rm', 'jorge', '--on', 'store', '--email', 'j@example.org'])).renderedErr).toBe('chris user rm: --email: unknown option (--on, --force)\n');
    expect((await chris_run(context, ['user', 'add', 'jorge', '--email', 'j@example.org', '--force'])).renderedErr).toBe('chris user add: --force: only rm takes it\n');
    expect(vm.removed).toEqual([]);
  });

  it('refuses without MANAGE, before CUBE is asked anything', async () => {
    (surface.capabilities as { tasks?: boolean }).tasks = false;
    expect((await chris_run(context, ['user', 'rm', 'jorge', '--on', 'store', '--force'])).renderedErr).toBe(`chris user rm: ${TIER_REFUSAL}\n`);
    expect(vm.lines).toEqual([]);
    expect(STRATUS_ACTING_VERBS).toContain('chris user rm');
    expect(promptEffect_get(STRATUS_PROMPT_PURPOSES.chrisUserRemove)).toEqual({ effect: 'destroys' });
  });

  it('gives the program on stdin: the line on a VM is the shared runner alone', async () => {
    await chris_run(context, ['user', 'rm', 'jorge', '--on', 'store', '--force']);
    expect(vm.lines).toEqual([CUBE_PYTHON_LINE, CUBE_PYTHON_LINE]);
    expect(vm.lines.some((line: string): boolean => line.includes('jorge'))).toBe(false);
  });

  it('works on a ChRIS on a cluster, named by itself or by its cluster', async () => {
    const asNamed = await chris_run(context, ['user', 'rm', 'jorge', '--on', 'blt', '--force']);
    expect(asNamed.renderedErr ?? '').toBe('');
    expect(plain(asNamed.rendered)).toContain('blt on the cluster harbor: jorge deleted at https://cube.apps.harbor.oci.chrisproject.org/api/v1/');
    expect(cube.removed).toEqual(['jorge']);
    expect(vm.removed).toEqual([]);
    jorge_give(cube);
    surface.answers = ['y'];
    await chris_run(context, ['user', 'rm', 'jorge', '--on', 'harbor']);
    expect(surface.asked[0]).toContain('on blt on the cluster harbor');
    expect(cube.removed).toEqual(['jorge', 'jorge']);
    // Two ChRIS and no --on: say which.
    expect((await chris_run(context, ['user', 'rm', 'jorge'])).renderedErr).toBe('chris user rm: stratus runs 2 ChRIS (store, blt); say which with --on\n');
    expect((await chris_run(context, ['user', 'rm', 'jorge', '--on', 'nowhere'])).renderedErr).toContain('--on nowhere: no VM, cluster or ChRIS of that name');
    // A session that reaches no cluster refuses it.
    expect((await chris_run({ ...context, clusters: { clusters, chris, deps: null } }, ['user', 'rm', 'jorge', '--on', 'blt'])).renderedErr).toBe('chris user rm: blt: on the cluster harbor, which this session does not reach\n');
  });

  it('on a real cluster, runs kubectl exec into the server pod, the program on stdin', async () => {
    const seen: Array<{ command: string; args: ReadonlyArray<string>; stdin: string | undefined }> = [];
    const call = {
      kubeconfigPath: '/host/harbor/auth/kubeconfig', release: CHRIS_RELEASE, signal: new AbortController().signal,
      host: async (command: string, args: ReadonlyArray<string>, options?: HostRunOptions) => { seen.push({ command, args, stdin: options?.stdin }); return { code: 0, stdout: 'stratus-user-rm absent\n', stderr: '' }; },
    } as unknown as ChrisCall;
    const program: string = userRmProgram_render({ username: 'jorge', mode: 'read' });
    expect((await chrisWork_cluster.cubePython_run(call, program)).stdout).toBe('stratus-user-rm absent\n');
    expect(seen).toEqual([{ command: 'kubectl', args: ['--kubeconfig', '/host/harbor/auth/kubeconfig', '--namespace', 'chris', 'exec', '-i', 'deployment/chris-server', '-c', 'server', '--', 'python', '-c', CUBE_PYTHON_PROGRAM], stdin: program }]);
  });

  it('reads the program\'s answers, and refuses an admin by what CUBE holds', () => {
    expect(userRmAnswer_parse('noise\nstratus-user-rm absent\n')).toEqual({ kind: 'absent' });
    expect(userRmAnswer_parse('stratus-user-rm deleted {"auth.User": 1}\n')).toEqual({ kind: 'deleted', counts: { 'auth.User': 1 } });
    expect(userRmAnswer_parse('stratus-user-rm what\n')).toBeNull();
    expect(userRmAnswer_parse('nothing\n')).toBeNull();
    const held: UserHeld = { superuser: false, staff: false, groups: ['all_users'], adminGroup: 'chris_admin', feeds: [], counts: { 'auth.User': 1 }, uploads: 0, pacs: 0 };
    expect(userRmRefusal_find('jorge', held)).toBeNull();
    expect(userRmRefusal_find('jorge', null)).toBeNull();
    expect(userRmRefusal_find('chris', held)).toBe('the admin');
    expect(userRmRefusal_find('jorge', { ...held, groups: ['chris_admin'] })).toBe('in chris_admin');
    // Ten feeds named, the rest counted; a feed-less account says 0.
    const many: string[] = Array.from({ length: 10 }, (_: unknown, index: number): string => `feed-${index}`);
    expect(userHeld_lines({ ...held, feeds: many, counts: { 'feeds.Feed': 14 } })[0]).toBe(`  feeds             14: ${many.join(', ')}, and 4 more`);
    expect(userHeld_lines(held)[0]).toBe('  feeds             0');
    expect(userHeld_lines({ ...held, groups: [] })).toContain('  groups            none');
  });
});
