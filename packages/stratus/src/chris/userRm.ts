/**
 * @file `chris user rm`: an account deleted from a ChRIS this stratus
 * deployed (docs/stratus.adoc, D16). CUBE's API deletes no account, so the
 * account is deleted inside CUBE's container with CUBE's own user model, as
 * `chris user add` makes one: on a VM by `docker compose exec`, on a cluster
 * by `kubectl exec` into CUBE's server pod (`kube/chris.ts`). Django's delete
 * cascades, so before it the same program, read-only, says what the account
 * owns that would go with it: Django's own deletion collector counts every
 * row, by model, and the feeds are named. The admin `chris`, a superuser, a
 * staff account and a member of CUBE's admin group are refused, by the
 * command before it asks and by the program again before it deletes. The
 * program goes to the container's Python on stdin, never on a command line.
 *
 * Key components:
 * - userRmProgram_render, userRmAnswer_parse: the program and its answer.
 * - userRmRefusal_find, userHeld_lines: why an account is not deleted, and what it holds in words.
 * - chrisUserRmRun_make: the job that reads or deletes, over a runner for a VM or a cluster.
 *
 * Typical usage:
 * ```ts
 * runner.job_start(STEPS_SOURCE, USER_JOBS.rm('store'), 'delete jorge', chrisUserRmRun_make('store', { username: 'jorge', mode: 'delete' }, cubeRunnerVm_make('store', deps), result));
 * ```
 *
 * Dependencies: the shared Django runner in `users.ts`, a VM's remote, and a
 * cluster's ChRIS work (`kube/chris.ts`).
 */
import type { JobContext, JobRun } from '@fnndsc/brasa/core';
import { z } from 'zod';

import { clusterChrisCall_make, type ClusterChrisDeps } from './clusterRun.js';
import type { DeployDeps } from './deploy.js';
import { CUBE_PYTHON_LINE } from './users.js';
import type { BuildCall } from '../cloud/builder.js';
import { chrisWork_cluster, type ChrisCall, type ChrisWork, type HostResult } from '../kube/chris.js';
import { json_read } from '../read.js';
import { vmRemote_open, type VmRemote } from '../vm/remote.js';

/** What the program's answer line starts with. */
const RM_MARK: string = 'stratus-user-rm';

/** The admin CUBE makes, never deleted. */
export const CUBE_ADMIN: string = 'chris';

/** CUBE's admin group when its settings name none (`AUTH_LDAP_CHRIS_ADMIN_GROUP`): its members are staff. */
export const CUBE_ADMIN_GROUP: string = 'chris_admin';

/** How many feeds are named; the rest are counted. */
export const FEED_NAMES_SHOWN: number = 10;

/**
 * What the program is asked: to read what the account holds, or to delete it.
 *
 * @example
 * ```ts
 * const ask: UserRmAsk = { username: 'jorge', mode: 'read' };
 * ```
 */
export interface UserRmAsk {
  /** The account. */
  readonly username: string;
  /** Read what it holds, or delete it. */
  readonly mode: 'read' | 'delete';
}

/**
 * What an account holds, as CUBE read it.
 *
 * @example
 * ```ts
 * const held: UserHeld = { superuser: false, staff: false, groups: ['all_users'], adminGroup: 'chris_admin', feeds: ['knee'], counts: { 'feeds.Feed': 1 }, uploads: 0, pacs: 0 };
 * ```
 */
export interface UserHeld {
  /** Whether it is a superuser. */
  readonly superuser: boolean;
  /** Whether it is staff. */
  readonly staff: boolean;
  /** Its groups. */
  readonly groups: ReadonlyArray<string>;
  /** CUBE's admin group's name. */
  readonly adminGroup: string;
  /** Its feeds' names, the first `FEED_NAMES_SHOWN` by name. */
  readonly feeds: ReadonlyArray<string>;
  /** The rows Django's delete removes with it, by model label, the account's own among them. */
  readonly counts: Readonly<Record<string, number>>;
  /** The files in its uploads folder. */
  readonly uploads: number;
  /** The PACS files it owns. */
  readonly pacs: number;
}

/** What the program said. */
export type UserRmAnswer =
  | { /** No such account. */ readonly kind: 'absent' }
  | { /** Read. */ readonly kind: 'held'; /** What it holds. */ readonly held: UserHeld }
  | { /** Kept. */ readonly kind: 'refused'; /** Why. */ readonly why: string }
  | { /** Deleted. */ readonly kind: 'deleted'; /** The rows deleted, by model label. */ readonly counts: Readonly<Record<string, number>> };

/** The answer's held part, as the program prints it. */
const heldSchema = z.object({
  superuser: z.boolean(), staff: z.boolean(), groups: z.array(z.string()), adminGroup: z.string(), feeds: z.array(z.string()),
  counts: z.record(z.string(), z.number()), uploads: z.number(), pacs: z.number(),
});

/**
 * The program that reads what an account holds, or deletes it: the ask
 * carried as base64 of its JSON, so no quoting of it can go wrong. Deleting
 * refuses again what the command refused, in one transaction.
 *
 * @param ask - The account, and whether to read or delete.
 * @returns The Python program.
 *
 * @example
 * ```ts
 * remote.run(CUBE_PYTHON_LINE, userRmProgram_render({ username: 'jorge', mode: 'read' }));
 * ```
 */
export function userRmProgram_render(ask: UserRmAsk): string {
  const carried: string = Buffer.from(JSON.stringify(ask), 'utf-8').toString('base64');
  return [
    'import base64, json',
    'from django.conf import settings',
    'from django.contrib.auth.models import User',
    'from django.db import router, transaction',
    'from django.db.models.deletion import Collector',
    `ask = json.loads(base64.b64decode('${carried}').decode('utf-8'))`,
    `admin_group = getattr(settings, "AUTH_LDAP_CHRIS_ADMIN_GROUP", None) or "${CUBE_ADMIN_GROUP}"`,
    'user = User.objects.filter(username=ask["username"]).first()',
    'def held_read(user):',
    '    from core.models import ChrisFile',
    '    from feeds.models import Feed',
    '    collector = Collector(using=router.db_for_write(User, instance=user))',
    '    collector.collect([user])',
    '    counts = {}',
    '    for (model, rows) in collector.data.items():',
    '        counts[model._meta.label] = counts.get(model._meta.label, 0) + len(rows)',
    '    for rows in collector.fast_deletes:',
    '        counts[rows.model._meta.label] = counts.get(rows.model._meta.label, 0) + rows.count()',
    `    feeds = list(Feed.objects.filter(owner=user).order_by("name").values_list("name", flat=True)[:${String(FEED_NAMES_SHOWN)}])`,
    '    uploads = ChrisFile.objects.filter(fname__startswith="home/" + user.username + "/uploads/").count()',
    '    pacs = ChrisFile.objects.filter(owner=user, fname__startswith="SERVICES/PACS/").count()',
    '    groups = sorted(user.groups.values_list("name", flat=True))',
    '    return {"superuser": user.is_superuser, "staff": user.is_staff, "groups": groups, "adminGroup": admin_group, "feeds": feeds, "counts": counts, "uploads": uploads, "pacs": pacs}',
    'def refusal_read(user):',
    `    if user.username == "${CUBE_ADMIN}":`,
    '        return "the admin"',
    '    if user.is_superuser:',
    '        return "a superuser"',
    '    if user.is_staff:',
    '        return "staff"',
    '    if user.groups.filter(name=admin_group).exists():',
    '        return "in " + admin_group',
    '    return None',
    'if user is None:',
    `    print("${RM_MARK} absent")`,
    'elif ask["mode"] == "read":',
    `    print("${RM_MARK} held " + json.dumps(held_read(user)))`,
    'elif refusal_read(user) is not None:',
    `    print("${RM_MARK} refused " + json.dumps(refusal_read(user)))`,
    'else:',
    '    with transaction.atomic():',
    '        (total, rows) = user.delete()',
    `    print("${RM_MARK} deleted " + json.dumps(rows))`,
    '',
  ].join('\n');
}

/**
 * The program's answer, from its output.
 *
 * @param stdout - What the program printed.
 * @returns The answer, or null when it printed none.
 *
 * @example
 * ```ts
 * userRmAnswer_parse('stratus-user-rm absent\n'); // { kind: 'absent' }
 * ```
 */
export function userRmAnswer_parse(stdout: string): UserRmAnswer | null {
  const line: string | undefined = stdout.split('\n').find((each: string): boolean => each.startsWith(`${RM_MARK} `));
  if (line === undefined) return null;
  const [, kind = '', ...rest] = line.split(' ');
  const value: string = rest.join(' ');
  if (kind === 'absent') return { kind: 'absent' };
  if (kind === 'held') return { kind: 'held', held: json_read(value, heldSchema, 'chris user rm: what the account holds') };
  if (kind === 'refused') return { kind: 'refused', why: json_read(value, z.string(), 'chris user rm: why CUBE kept the account') };
  if (kind === 'deleted') return { kind: 'deleted', counts: json_read(value, z.record(z.string(), z.number()), 'chris user rm: what was deleted') };
  return null;
}

/**
 * Why an account is never deleted, or null when it may be: the admin, a
 * superuser, staff, or a member of CUBE's admin group.
 *
 * @param username - The account.
 * @param held - What CUBE read of it, or null before it was read.
 * @returns Why not, or null.
 *
 * @example
 * ```ts
 * userRmRefusal_find('chris', null); // 'the admin'
 * ```
 */
export function userRmRefusal_find(username: string, held: UserHeld | null): string | null {
  if (username === CUBE_ADMIN) return 'the admin';
  if (held === null) return null;
  if (held.superuser) return 'a superuser';
  if (held.staff) return 'staff';
  if (held.groups.includes(held.adminGroup)) return `in ${held.adminGroup}`;
  return null;
}

/** The model labels said by name, in the order said, each with its words. */
const LABEL_WORDS: ReadonlyArray<readonly [string, string]> = [
  ['plugininstances.PluginInstance', 'plugin instances'],
  ['core.ChrisFolder', 'folders'],
  ['core.ChrisLinkFile', 'links'],
  ['pacsfiles.PACSQuery', 'PACS queries'],
  ['pacsfiles.PACSRetrieve', 'PACS retrieves'],
  ['pacsfiles.PACSSeries', 'PACS series'],
  ['workflows.Workflow', 'workflows'],
];

/** The labels counted elsewhere in the listing: the account itself, its feeds, files, memberships and tokens. */
const LABELS_SAID: ReadonlySet<string> = new Set(['auth.User', 'feeds.Feed', 'core.ChrisFile', 'auth.User_groups', 'authtoken.Token', 'core.FileDownloadToken', ...LABEL_WORDS.map(([label]): string => label)]);

/**
 * A count, or 0 when the collector found none.
 *
 * @param counts - The rows by label.
 * @param label - The label.
 * @returns The count.
 */
function count_read(counts: Readonly<Record<string, number>>, label: string): number {
  return counts[label] ?? 0;
}

/**
 * What an account holds, in lines: what Django's delete would remove with it.
 *
 * @param held - What CUBE read.
 * @returns The lines, indented under the listing's head.
 *
 * @example
 * ```ts
 * userHeld_lines(held); // ['  feeds             2: brain, knee', '  plugin instances  5', …]
 * ```
 */
export function userHeld_lines(held: UserHeld): string[] {
  const counts: Readonly<Record<string, number>> = held.counts;
  const row_format = (name: string, value: string): string => `  ${name.padEnd(17)} ${value}`;
  const feeds: number = count_read(counts, 'feeds.Feed');
  const more: number = feeds - held.feeds.length;
  const named: string = held.feeds.length === 0 ? '' : `: ${held.feeds.join(', ')}${more > 0 ? `, and ${String(more)} more` : ''}`;
  const lines: string[] = [
    row_format('feeds', `${String(feeds)}${named}`),
    row_format('files', `${String(count_read(counts, 'core.ChrisFile'))} (uploads ${String(held.uploads)}, PACS ${String(held.pacs)})`),
  ];
  for (const [label, words] of LABEL_WORDS) {
    const count: number = count_read(counts, label);
    if (count > 0 || label === 'plugininstances.PluginInstance') lines.push(row_format(words, String(count)));
  }
  lines.push(row_format('groups', held.groups.length === 0 ? 'none' : `${String(held.groups.length)}: ${held.groups.join(', ')} (memberships only; the groups stay)`));
  lines.push(row_format('tokens', String(count_read(counts, 'authtoken.Token') + count_read(counts, 'core.FileDownloadToken'))));
  const others: string[] = Object.keys(counts).filter((label: string): boolean => !LABELS_SAID.has(label)).sort().map((label: string): string => `${label} ${String(count_read(counts, label))}`);
  if (others.length > 0) lines.push(row_format('other rows', others.join(', ')));
  return lines;
}

/**
 * The rows a delete removed, in one clause.
 *
 * @param counts - The rows by label, as Django's delete returned them.
 * @returns The clause.
 *
 * @example
 * ```ts
 * userDeleted_words({ 'auth.User': 1, 'feeds.Feed': 2 }); // '3 rows (2 feeds, 0 plugin instances, 0 files)'
 * ```
 */
export function userDeleted_words(counts: Readonly<Record<string, number>>): string {
  const total: number = Object.values(counts).reduce((sum: number, count: number): number => sum + count, 0);
  return `${String(total)} row${total === 1 ? '' : 's'} (${String(count_read(counts, 'feeds.Feed'))} feeds, ${String(count_read(counts, 'plugininstances.PluginInstance'))} plugin instances, ${String(count_read(counts, 'core.ChrisFile'))} files)`;
}

/**
 * What runs a program in CUBE's container, the program on stdin: its exit, and what it printed.
 *
 * @example
 * ```ts
 * const answer: HostResult = await program_run(userRmProgram_render(ask));
 * ```
 */
export type CubeProgramRun = (program: string) => Promise<HostResult>;

/**
 * How a job reaches CUBE's container, once it runs: a VM's or a cluster's.
 *
 * @example
 * ```ts
 * const maker: CubeRunnerMaker = cubeRunnerVm_make('store', deps);
 * ```
 */
export type CubeRunnerMaker = (call: BuildCall) => Promise<CubeProgramRun>;

/**
 * Reaches CUBE's container on a VM: `docker compose exec`, over the bastion.
 *
 * @param vm - The VM.
 * @param deps - What a deploy runs over.
 * @returns The runner's maker.
 *
 * @example
 * ```ts
 * const maker: CubeRunnerMaker = cubeRunnerVm_make('store', deps);
 * ```
 */
export function cubeRunnerVm_make(vm: string, deps: DeployDeps): CubeRunnerMaker {
  return async (call: BuildCall): Promise<CubeProgramRun> => {
    const remote: VmRemote = await (deps.remote_open ?? ((name: string, inner: BuildCall): Promise<VmRemote> => vmRemote_open(name, { store: deps.store, nets: deps.nets, builder: deps.builder }, inner)))(vm, call);
    return (program: string): Promise<HostResult> => remote.run(CUBE_PYTHON_LINE, program);
  };
}

/**
 * Reaches CUBE's server pod on a cluster: `kubectl exec`, by the ChRIS's work.
 *
 * @param deps - What a cluster's ChRIS runs over.
 * @param name - The ChRIS.
 * @param cluster - The cluster it stands on.
 * @returns The runner's maker.
 *
 * @example
 * ```ts
 * const maker: CubeRunnerMaker = cubeRunnerCluster_make(deps, 'blt', 'harbor');
 * ```
 */
export function cubeRunnerCluster_make(deps: ClusterChrisDeps, name: string, cluster: string): CubeRunnerMaker {
  return (call: BuildCall): Promise<CubeProgramRun> => {
    const work: ChrisWork = deps.work ?? chrisWork_cluster;
    const chrisCall: ChrisCall = clusterChrisCall_make(deps, name, cluster, call);
    return Promise.resolve((program: string): Promise<HostResult> => work.cubePython_run(chrisCall, program));
  };
}

/**
 * Where the job leaves CUBE's answer for the command.
 *
 * @example
 * ```ts
 * const result: UserRmResult = {};
 * ```
 */
export interface UserRmResult {
  /** CUBE's answer, once the job has it. */
  answer?: UserRmAnswer;
}

/**
 * The job that reads what an account holds, or deletes it, in CUBE's container.
 *
 * @param where - Where the ChRIS stands, in words for the log.
 * @param ask - The account, and whether to read or delete.
 * @param runner - How CUBE's container is reached.
 * @param result - Given CUBE's answer.
 * @returns The job's work.
 *
 * @example
 * ```ts
 * runner.job_start(STEPS_SOURCE, USER_JOBS.rm('store'), 'delete jorge', chrisUserRmRun_make('store', ask, maker, result));
 * ```
 */
export function chrisUserRmRun_make(where: string, ask: UserRmAsk, runner: CubeRunnerMaker, result: UserRmResult): JobRun {
  return async (context: JobContext): Promise<void> => {
    const program_run: CubeProgramRun = await runner({ log: (line: string): void => { context.log_write(line); }, signal: context.signal });
    context.log_write(ask.mode === 'read' ? `asking CUBE on ${where} what ${ask.username} owns` : `asking CUBE on ${where} to delete ${ask.username}`);
    const answer: HostResult = await program_run(userRmProgram_render(ask));
    const parsed: UserRmAnswer | null = userRmAnswer_parse(answer.stdout);
    if (answer.code !== 0 || parsed === null) throw new Error(`CUBE on ${where} did not answer for ${ask.username}: exit ${String(answer.code)}: ${(answer.stderr || answer.stdout).trim().split('\n').slice(-3).join(' / ')}`);
    result.answer = parsed;
    if (parsed.kind === 'absent') context.log_write(`${ask.username}: no such account`);
    if (parsed.kind === 'refused') context.log_write(`${ask.username} not deleted: ${parsed.why}`);
    if (parsed.kind === 'deleted') context.log_write(`${ask.username} deleted: ${userDeleted_words(parsed.counts)}`);
  };
}
