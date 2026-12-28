/**
 * @file A ChRIS's users, made by the stratus that deployed it
 * (docs/stratus.adoc, D16). CUBE's own API makes no account once
 * `DISABLE_USER_ACCOUNT_CREATION` is set, which every deploy sets, on a VM
 * (`cube.env`) and on a cluster (`values-openshift.yaml`), so a stranger
 * cannot make one; so the account is made inside CUBE's container, with
 * CUBE's own user model, which gives the account its groups and its home
 * folders as a sign-up would: on a VM by `docker compose exec`, on a cluster
 * by `kubectl exec` into CUBE's server pod (`kube/chris.ts`, the test user
 * the smoke journey signs in as). The program and the password go to the
 * container's Python on stdin, never on a command line.
 *
 * Key components:
 * - CUBE_PYTHON_PROGRAM, CUBE_PYTHON_LINE: the shared Django runner, on a VM and in a cluster's pod.
 * - userAddProgram_render, userModProgram_render, userPasswdProgram_render, userAnswer_parse: the programs and their answers.
 * - chrisUserAddRun_make, chrisUserModRun_make, chrisUserPasswdRun_make, USER_JOBS: the jobs, and their ids (`chris user rm`'s among them).
 *
 * Typical usage:
 * ```ts
 * const answer: HostResult = await program_run(userAddProgram_render(ask));
 * ```
 *
 * Dependencies: a VM's remote (`vm/remote.ts`) and the deploy's stores.
 *
 * @module
 */
import type { JobContext, JobRun } from '@fnndsc/brasa/core';
import { z } from 'zod';

import { CHRIS_DIR } from './compose.js';
import type { CubeProgramRun, CubeRunnerMaker } from './userRm.js';
import type { BuildCall } from '../cloud/builder.js';
import type { HostResult } from '../kube/chris.js';
import { json_read } from '../read.js';



/** The account asked for, with the groups it joins beside `all_users` (every account's). */
export interface UserAsk {
  readonly username: string;
  readonly email: string;
  readonly password: string;
  readonly groups?: ReadonlyArray<string>;
}

/** An account's change: its email, its groups (the whole set; `all_users` always kept), or both. */
export interface UserModAsk {
  readonly username: string;
  readonly email?: string;
  readonly groups?: ReadonlyArray<string>;
}

/** The group every CUBE account is in, kept whatever a change names. */
export const ALL_USERS: string = 'all_users';

/** What CUBE said: made, there already (with its email), or the email another's; a password changed, or no such account. */
export type UserAnswer =
  | { readonly kind: 'added' }
  | { readonly kind: 'exists'; readonly email: string }
  | { readonly kind: 'emailTaken'; readonly username: string }
  | { readonly kind: 'changed' }
  | { readonly kind: 'absent' }
  | { readonly kind: 'noGroup'; readonly groups: ReadonlyArray<string> };

/** The Python that runs a program given on stdin with CUBE's Django set up: the same in a VM's container and a cluster's pod. */
export const CUBE_PYTHON_PROGRAM: string = 'import django, sys; django.setup(); exec(sys.stdin.read())';

/** The line that runs a program, given on stdin, in the CUBE container with Django set up. */
export const CUBE_PYTHON_LINE: string = `cd ${CHRIS_DIR} && docker compose exec -T chris python -c '${CUBE_PYTHON_PROGRAM}'`;

/** What the program's answer line starts with. */
const ANSWER_MARK: string = 'stratus-user';

/**
 * The program that makes the account, or says why not: the ask carried as
 * base64 of its JSON, so no quoting of it can go wrong.
 *
 * @param ask - The account.
 * @returns The Python program.
 */
export function userAddProgram_render(ask: UserAsk): string {
  const carried: string = Buffer.from(JSON.stringify(ask), 'utf-8').toString('base64');
  return [
    'import base64, json',
    'from django.contrib.auth.models import Group, User',
    'from users.models import UserProxy',
    `ask = json.loads(base64.b64decode('${carried}').decode('utf-8'))`,
    'same = User.objects.filter(username=ask["username"]).first()',
    'other = User.objects.filter(email=ask["email"]).exclude(username=ask["username"]).first()',
    'missing = [name for name in ask.get("groups", []) if not Group.objects.filter(name=name).exists()]',
    'if same is not None:',
    `    print("${ANSWER_MARK} exists " + json.dumps(same.email))`,
    'elif other is not None:',
    `    print("${ANSWER_MARK} email-taken " + json.dumps(other.username))`,
    'elif missing:',
    `    print("${ANSWER_MARK} no-group " + json.dumps(missing))`,
    'else:',
    '    user = UserProxy.objects.create_user(username=ask["username"], email=ask["email"], password=ask["password"])',
    '    for name in ask.get("groups", []):',
    '        user.groups.add(Group.objects.get(name=name))',
    `    print("${ANSWER_MARK} added")`,
    '',
  ].join('\n');
}

/**
 * The program that changes an account's email or groups, or says why not:
 * no such account, the email another's, a group CUBE does not hold. Groups
 * are set whole, `all_users` always among them; nothing changes unless all
 * of it can.
 *
 * @param ask - The account and its change.
 * @returns The Python program.
 */
export function userModProgram_render(ask: UserModAsk): string {
  const carried: string = Buffer.from(JSON.stringify(ask), 'utf-8').toString('base64');
  return [
    'import base64, json',
    'from django.contrib.auth.models import Group, User',
    `ask = json.loads(base64.b64decode('${carried}').decode('utf-8'))`,
    'user = User.objects.filter(username=ask["username"]).first()',
    'other = None if "email" not in ask else User.objects.filter(email=ask["email"]).exclude(username=ask["username"]).first()',
    `wanted = None if "groups" not in ask else set(ask["groups"]) | {"${ALL_USERS}"}`,
    'missing = [] if wanted is None else sorted(name for name in wanted if not Group.objects.filter(name=name).exists())',
    'if user is None:',
    `    print("${ANSWER_MARK} absent")`,
    'elif other is not None:',
    `    print("${ANSWER_MARK} email-taken " + json.dumps(other.username))`,
    'elif missing:',
    `    print("${ANSWER_MARK} no-group " + json.dumps(missing))`,
    'else:',
    '    if "email" in ask:',
    '        user.email = ask["email"]',
    '        user.save()',
    '    if wanted is not None:',
    '        for group in list(user.groups.all()):',
    '            if group.name not in wanted:',
    '                user.groups.remove(group)',
    '        for name in sorted(wanted):',
    '            user.groups.add(Group.objects.get(name=name))',
    `    print("${ANSWER_MARK} changed")`,
    '',
  ].join('\n');
}

/**
 * The program that sets an account's password, or says there is no such
 * account: the ask carried as base64 of its JSON, as an add's is.
 *
 * @param ask - The account's name and its new password.
 * @returns The Python program.
 */
export function userPasswdProgram_render(ask: { readonly username: string; readonly password: string }): string {
  const carried: string = Buffer.from(JSON.stringify(ask), 'utf-8').toString('base64');
  return [
    'import base64, json',
    'from django.contrib.auth.models import User',
    `ask = json.loads(base64.b64decode('${carried}').decode('utf-8'))`,
    'user = User.objects.filter(username=ask["username"]).first()',
    'if user is None:',
    `    print("${ANSWER_MARK} absent")`,
    'else:',
    '    user.set_password(ask["password"])',
    '    user.save()',
    `    print("${ANSWER_MARK} changed")`,
    '',
  ].join('\n');
}

/** What the admin-home program's answer line starts with. */
export const HOME_MARK: string = 'stratus-home';

/**
 * The program that gives the admin, `chris`, the home a sign-up gives any
 * account: CUBE makes `chris` with Django's bare `create_superuser` each
 * time its migrations first run, which makes no home, so a session signed
 * in as `chris` finds no `/home/chris/feeds`. The groups, `uploads/` and
 * `feeds/` and the `public` and `shared` links are made as CUBE 6.11's
 * `UserProxy.save` makes them; each one already there is left as it is, so
 * every deploy runs it.
 *
 * @returns The Python program.
 */
export function adminHomeProgram_render(): string {
  return [
    'from django.contrib.auth.models import Group, User',
    'from core.models import ChrisFolder, ChrisLinkFile',
    'user = User.objects.get(username="chris")',
    'made = []',
    'for name in ("all_users", "pacs_users"):',
    '    group = Group.objects.filter(name=name).first()',
    '    if group is not None and not user.groups.filter(pk=group.pk).exists():',
    '        user.groups.add(group)',
    '        made.append("group " + name)',
    'for path in ("home/chris/uploads", "home/chris/feeds"):',
    '    (folder, new) = ChrisFolder.objects.get_or_create(path=path, owner=user)',
    '    if new:',
    '        made.append(path)',
    'home = ChrisFolder.objects.get(path="home/chris")',
    'for (pointed, name) in (("PUBLIC", "public"), ("SHARED", "shared")):',
    '    if not ChrisLinkFile.objects.filter(fname="home/chris/" + name + ".chrislink").exists():',
    '        ChrisLinkFile(path=pointed, owner=user, parent_folder=home).save(name=name)',
    '        made.append("home/chris/" + name)',
    `print("${HOME_MARK} " + (", ".join(made) if made else "there"))`,
    '',
  ].join('\n');
}

/**
 * What the admin-home program did, from its run.
 *
 * @param ran - Its exit code and output.
 * @returns What happened, as a log line.
 * @throws {Error} When the program fails or says nothing of the home.
 *
 * @example
 * adminHome_say({ code: 0, stdout: 'stratus-home there\n', stderr: '' }); // "chris's home and groups are already set up"
 */
export function adminHome_say(ran: Pick<HostResult, 'code' | 'stdout' | 'stderr'>): string {
  const line: string | undefined = ran.stdout.split('\n').find((each: string): boolean => each.startsWith(`${HOME_MARK} `));
  if (ran.code !== 0 || line === undefined) throw new Error(`setting up chris's home in CUBE: exit ${String(ran.code)}: ${(ran.stderr || ran.stdout).trim().split('\n').slice(-3).join(' / ')}`);
  const made: string = line.slice(HOME_MARK.length + 1);
  return made === 'there' ? 'chris\'s home and groups are already set up' : `set up chris's account: ${made}`;
}

/**
 * The program's answer, from its output.
 *
 * @param stdout - What the line printed.
 * @returns The answer, or null when it printed none.
 */
export function userAnswer_parse(stdout: string): UserAnswer | null {
  const line: string | undefined = stdout.split('\n').find((each: string): boolean => each.startsWith(`${ANSWER_MARK} `));
  if (line === undefined) return null;
  const [, kind = '', ...rest] = line.split(' ');
  const value: string = rest.join(' ');
  if (kind === 'added') return { kind: 'added' };
  if (kind === 'exists') return { kind: 'exists', email: json_read(value, z.string(), 'chris user: the email it holds') };
  if (kind === 'email-taken') return { kind: 'emailTaken', username: json_read(value, z.string(), 'chris user: who holds the email') };
  if (kind === 'changed') return { kind: 'changed' };
  if (kind === 'absent') return { kind: 'absent' };
  if (kind === 'no-group') return { kind: 'noGroup', groups: json_read(value, z.array(z.string()), 'chris user: the groups missing') };
  return null;
}

/** The user jobs' ids. */
export const USER_JOBS = { add: (vm: string): string => `chris-${vm}-user-add`, mod: (vm: string): string => `chris-${vm}-user-mod`, rm: (chris: string): string => `chris-${chris}-user-rm` } as const;

/** Where the job leaves CUBE's answer for the command. */
export interface UserAddResult {
  answer?: UserAnswer;
}

/**
 * What a job hands the runner that reaches CUBE's container: its log and its stop.
 *
 * @param context - The job.
 * @returns The call.
 */
function jobCall_make(context: JobContext): BuildCall {
  return { log: (line: string): void => { context.log_write(line); }, signal: context.signal };
}

/**
 * The job that makes an account in CUBE's container.
 *
 * @param where - Where the ChRIS stands, in words for the log.
 * @param ask - The account.
 * @param runner - How CUBE's container is reached.
 * @param result - Given CUBE's answer.
 * @returns The job's work.
 */
export function chrisUserAddRun_make(where: string, ask: UserAsk, runner: CubeRunnerMaker, result: UserAddResult): JobRun {
  return async (context: JobContext): Promise<void> => {
    const program_run: CubeProgramRun = await runner(jobCall_make(context));
    context.log_write(`asking CUBE on ${where} to create ${ask.username}`);
    const answer: HostResult = await program_run(userAddProgram_render(ask));
    const parsed: UserAnswer | null = userAnswer_parse(answer.stdout);
    if (answer.code !== 0 || parsed === null) throw new Error(`CUBE on ${where} did not create ${ask.username}: exit ${answer.code}: ${(answer.stderr || answer.stdout).trim().split('\n').slice(-3).join(' / ')}`);
    result.answer = parsed;
    context.log_write(parsed.kind === 'added' ? `${ask.username} created` : `${ask.username} not created (${parsed.kind === 'exists' ? 'it already exists' : parsed.kind === 'emailTaken' ? `the email belongs to ${parsed.username}` : parsed.kind === 'noGroup' ? `CUBE has no group ${parsed.groups.join(', ')}` : parsed.kind})`);
  };
}

/**
 * The job that changes an account's email or groups in CUBE's container.
 *
 * @param where - Where the ChRIS stands, in words for the log.
 * @param ask - The account and its change.
 * @param runner - How CUBE's container is reached.
 * @param result - Given CUBE's answer.
 * @returns The job's work.
 */
export function chrisUserModRun_make(where: string, ask: UserModAsk, runner: CubeRunnerMaker, result: UserAddResult): JobRun {
  return async (context: JobContext): Promise<void> => {
    const program_run: CubeProgramRun = await runner(jobCall_make(context));
    context.log_write(`asking CUBE on ${where} to change ${ask.username}`);
    const answer: HostResult = await program_run(userModProgram_render(ask));
    const parsed: UserAnswer | null = userAnswer_parse(answer.stdout);
    if (answer.code !== 0 || parsed === null) throw new Error(`CUBE on ${where} did not change ${ask.username}: exit ${answer.code}: ${(answer.stderr || answer.stdout).trim().split('\n').slice(-3).join(' / ')}`);
    result.answer = parsed;
    context.log_write(parsed.kind === 'changed' ? `${ask.username} changed` : `${ask.username} not changed (${parsed.kind === 'absent' ? 'no such account' : parsed.kind === 'emailTaken' ? `the email belongs to ${parsed.username}` : parsed.kind === 'noGroup' ? `CUBE has no group ${parsed.groups.join(', ')}` : parsed.kind})`);
  };
}

/**
 * The job that sets an account's password in CUBE's container; it is not saved.
 *
 * @param where - Where the ChRIS stands, in words for the log.
 * @param ask - The account and its new password.
 * @param ask.username - The account.
 * @param ask.password - Its new password.
 * @param runner - How CUBE's container is reached.
 * @param result - Given CUBE's answer.
 * @returns The job's work.
 *
 * @example
 * await job_runFollowed(id, label, chrisUserPasswdRun_make(target.where, { username, password }, target.runner, result));
 */
export function chrisUserPasswdRun_make(where: string, ask: { /** The account. */ readonly username: string; /** Its new password. */ readonly password: string }, runner: CubeRunnerMaker, result: UserAddResult): JobRun {
  return async (context: JobContext): Promise<void> => {
    const program_run: CubeProgramRun = await runner(jobCall_make(context));
    context.log_write(`asking CUBE on ${where} to set ${ask.username}'s password`);
    const answer: HostResult = await program_run(userPasswdProgram_render(ask));
    const parsed: UserAnswer | null = userAnswer_parse(answer.stdout);
    if (answer.code !== 0 || parsed === null) throw new Error(`CUBE on ${where} did not set ${ask.username}'s password: exit ${String(answer.code)}: ${(answer.stderr || answer.stdout).trim().split('\n').slice(-3).join(' / ')}`);
    result.answer = parsed;
    context.log_write(parsed.kind === 'changed' ? `${ask.username}'s password set` : `${ask.username}: no such account`);
  };
}
