/**
 * @file `chris`: the ChRIS layer on a built VM (docs/stratus.adoc, D16).
 *
 * `chris deploy <vm> --profile <profile> [--compute <name>] [--host <name>]
 * [--porter <name>] [--berths on|off] [--berth-cpus <N>] [--berth-memory <GiB>] [--admin-password-file <file>]` puts the all-in-one CUBE on the VM over
 * the bastion path, as a task: refused below the profile's floor; the
 * internal secrets generated once and kept on this host; the admin password
 * asked once (empty: generated and shown once) or read from a file; the
 * compute resource (default: the VM's name) registered. With `--host`, it
 * waits for public DNS and the certificate, and a replay resumes there. With
 * `--porter`, porter (the door to mise: chell, calypso, ARGUS) runs beside
 * it under its own name, logging in to this CUBE, and starts each person's
 * session in a berth of its own through the berth launcher unless
 * `--berths off` (docs/berths.adoc), each with `--berth-cpus` CPUs and
 * `--berth-memory` GiB at most (default 1 and 2), written to the launcher's policy.
 * `chris status [<vm>]` says what is deployed where, and names the CUBEs
 * found running on declared hosts (`host`), read-only. `chris user add <name>
 * --email <address> [--groups <group,…>] [--password-file <file>] [--on <vm>]`
 * makes an account on a ChRIS this stratus deployed, on the VM itself
 * (CUBE's API makes none once sign-up is off), in the groups named beside
 * `all_users`; the password asked (empty: generated and shown once) or read
 * from a file, and never kept. `chris user mod <name> [--email <address>]
 * [--groups <group,…>] [--on <vm>]` changes an account's email or its groups
 * (set whole, `all_users` always kept) there the same way, asking first.
 * `chris user rm <name> [--on <target>] [--force]` deletes an account, on a
 * VM or a cluster, after listing what goes with it (`chrisUserRm.ts`). `chris passwd [<user>] [--password-file
 * <file>] [--on <vm>]` changes an account's password there, the admin's
 * (`chris`, the default) on the host, in `cube.env` and in CUBE together,
 * CUBE's services started again to take it, and kept in the tenancy.
 * `chris plugin sync [<source>] [--ref <ref>] [--on <vm>] [--plan]` fills that
 * ChRIS from the plugin index with the chell porter runs beside it: the
 * plan read there first, asked about here with its counts, then applied
 * pinned to the commit it read.
 *
 * @module
 */
import * as fs from 'fs';

import { command_declare, YES_OPTION, hostDisk_refusal, repl_confirm, repl_questionHidden, type CommandArguments, type CommandDeclaration, type CommandGrammar, type JobRun } from '@fnndsc/brasa/core';
import { BERTH_CPUS, BERTH_MEMORY, berthCapacity_derive, CHRIS_PROFILE_OFFERS, EMAIL, envelope_error, GROUP_NAME, HOST_NAME, USER_NAME, envelope_ok, LINE_DECLINED_MODEL_KIND, STRATUS_CHRIS_PLAN_MODEL_KIND, STRATUS_CHRIS_STATUS_MODEL_KIND, type ChrisProfileOffer, type ChrisStatusRow, type CommandEnvelope, type FoundCube, STRATUS_PROMPT_PURPOSES } from '@fnndsc/menu';
import chalk from 'chalk';

import { job_runFollowed } from './build.js';
import { chrisClusterDeploy_try, CLUSTER_ONLY_FLAGS, type ClusterChrisContext } from './chrisCluster.js';
import { chrisUserRm_run } from './chrisUserRm.js';
import { refusal_make, userTarget_resolve, type Refused, type UserTarget } from './chrisUserTarget.js';
import { flags_map } from './declared.js';
import { foundCube_line } from './host.js';
import { cubeAccounts_read, type AccountsHeld } from '../chris/accounts.js';
import { CHRIS_JOBS, chrisDeployRun_make, type DeployDeps } from '../chris/deploy.js';
import { chrisLive_read, type ChrisLive, type HttpGet } from '../chris/live.js';
import { CHRIS_ADMIN, chrisPasswdRun_make, PASSWD_JOBS, type PasswdAsk, type PasswdResult } from '../chris/passwd.js';
import { berthLimits_words, chrisPlan_derive, chrisPlan_words, type ChrisPlan } from '../chris/plan.js';
import { chrisPluginApplyRun_make, chrisPluginPlanRun_make, type PluginRunnerMaker, PLUGIN_JOBS, PLUGIN_REF, PLUGIN_SOURCE, PLUGIN_SYNC_CHELL_MIN, pluginPlanAdds_count, pluginPlanStanding_words, pluginSyncQuestion_words, type PluginApplyResult, type PluginPlanRead, type PluginPlanResult, type PluginSyncAsk } from '../chris/plugins.js';
import { BERTH_LIMITS_DEFAULT, CHRIS_PROFILES, floor_short, type ChrisProfile } from '../chris/profiles.js';
import { host_split, point_plan, pointPlan_words, POINT_TTL, type Registrar } from '../chris/registrar.js';
import type { SavedPasswords } from '../chris/savedPasswords.js';
import { launcherSecret_ensure, porterSecret_ensure, secret_make, secrets_ensure, secrets_read } from '../chris/secrets.js';
import type { ChrisRecord } from '../chris/store.js';
import { ALL_USERS, chrisUserAddRun_make, chrisUserModRun_make, chrisUserPasswdRun_make, USER_JOBS, type UserAddResult, type UserAnswer, type UserModAsk } from '../chris/users.js';
import type { BuildCall } from '../cloud/builder.js';
import type { CloudBuilder } from '../cloud/builder.js';
import type { NetStore } from '../net/state.js';
import { tierRefusal_get } from '../tier.js';
import { VM_KEYLESS, vmKeyless_is } from '../vm/keep.js';
import type { VmRemote } from '../vm/remote.js';
import type { VmSpec } from '../vm/spec.js';
import type { BerthLimits, VmRecord, VmStore } from '../vm/state.js';

/** What `chris` reads from the session. */
export interface ChrisCommandContext {
  readonly vms: VmStore;
  readonly nets: NetStore;
  readonly builder: CloudBuilder | null;
  readonly resolve: (host: string) => Promise<string[]>;
  /** A zone's name servers, as public DNS gives them. */
  readonly nameservers_get: (zone: string) => Promise<string[]>;
  /** The registrar whose API this host holds a token for, or null. */
  readonly registrar: Registrar | null;
  readonly status_get: (url: string) => Promise<number | null>;
  /** A GET with the JSON body, for reading what runs of a ChRIS over HTTPS; reading is skipped when absent. */
  readonly http_get?: HttpGet;
  /** Reaches a VM; through its bastion when absent. */
  readonly remote_open?: (name: string, call: BuildCall) => Promise<VmRemote>;
  /** How often a deploy's waits ask again, in milliseconds. */
  readonly tickMs?: number;
  /** The clusters a ChRIS may be put on, and the ChRIS kept by name; absent, `chris deploy` reaches VMs alone. */
  readonly clusters?: ClusterChrisContext;
  /** The CUBEs running on declared hosts, read now; absent, `chris status` lists none. */
  readonly hostCubes_read?: () => Promise<FoundCube[]>;
  /** The passwords saved for accounts not made yet; absent, none is. */
  readonly passwords?: SavedPasswords;
}

/**
 * Formats the header line for a VM's deployed ChRIS in `chris status`: what
 * its deploy's record holds, before anything read from it live.
 *
 * @param name - The VM name.
 * @param chris - The deployed ChRIS record.
 * @returns The header line.
 *
 * @example
 * ```ts
 * chrisHeader_line('store', record.chris); // 'store  minimal  https://cube.example.org/api/v1/  compute store  deployed …'
 * ```
 */
export function chrisHeader_line(name: string, chris: NonNullable<VmRecord['chris']>): string {
  const porterPart: string = chris.porter !== undefined ? `  porter https://${chris.porter}/` : '';
  const dnsPart: string = chris.dns === 'waiting' ? chalk.yellow('  waiting on DNS') : '';
  const imagePart: string = chris.image !== undefined ? ` (${chris.image}${chris.porterVersion !== undefined ? `, porter ${chris.porterVersion}` : ''})` : '';
  return `${chalk.bold(name)}  ${chalk.cyan(chris.profile)}  ${chris.url}  compute ${chris.compute}${porterPart}${dnsPart}${chalk.gray(`  deployed ${chris.deployed}${imagePart}`)}`;
}

/**
 * Copies a live ChRIS readout into the `chris status` model row shape.
 *
 * @param live - What was read over HTTPS, or null.
 * @returns The model row's `live` field.
 */
function chrisLiveRow_make(live: ChrisLive | null): ChrisStatusRow['live'] {
  if (live === null) return null;
  return {
    at: live.at,
    cube: live.cube,
    porter: live.porter,
    accounts: live.accounts === null ? null : live.accounts.map((one) => ({ ...one, groups: [...one.groups] })),
    accountsWhy: live.accountsWhy,
    groups: live.groups === null ? null : [...live.groups],
    berths: live.berths === null ? null : live.berths.map((one) => ({ ...one })),
    berthsWhy: live.berthsWhy,
    berthsOff: live.berthsOff,
  };
}

/**
 * Formats one deployed VM's `chris status` lines and model row.
 *
 * @param name - The VM name.
 * @param chris - The deployed ChRIS record.
 * @param live - What was read over HTTPS, or null.
 * @returns The lines and model row for this VM.
 */
function chrisStatus_format(name: string, chris: NonNullable<VmRecord['chris']>, live: ChrisLive | null): { /** Output lines. */ lines: string[]; /** Model row. */ row: ChrisStatusRow } {
  const lines: string[] = [chrisHeader_line(name, chris), ...(live !== null ? chrisLive_lines(live) : [])];
  const row: ChrisStatusRow = {
    vm: name, profile: chris.profile, compute: chris.compute, url: chris.url, host: chris.host, porter: chris.porter ?? null, deployed: chris.deployed,
    image: chris.image ?? null, porterVersion: chris.porterVersion ?? null, berths: chris.berths === 'launcher', berthLimits: chris.berthLimits ?? null,
    live: chrisLiveRow_make(live),
  };
  return { lines, row };
}

/** One ChRIS on a cluster as `chris status` answers it. */
interface ClusterStatus {
  /** Output lines. */
  readonly lines: string[];
  /** Model row. */
  readonly row: ChrisStatusRow;
}

/**
 * Each ChRIS on a cluster that a status names, by its name or its cluster's
 * (every one when none is named), its accounts read in CUBE's container.
 *
 * @param context - The session.
 * @param names - The names asked about.
 * @returns The ChRIS, one after the other.
 */
async function clusterStatuses_read(context: ChrisCommandContext, names: ReadonlyArray<string>): Promise<ClusterStatus[]> {
  const store = context.clusters?.chris;
  if (store === undefined) return [];
  const asked_is = (record: ChrisRecord): boolean => names.length === 0 || names.includes(record.name) || (names.includes(record.target.name) && context.vms.record_read(record.target.name) === null);
  const kept: ChrisRecord[] = store.names_list().map((name: string): ChrisRecord | null => store.record_read(name))
    .filter((record): record is ChrisRecord => record !== null && record.target.kind === 'cluster' && record.deployed !== undefined && asked_is(record));
  return await Promise.all(kept.map(async (record: ChrisRecord): Promise<ClusterStatus> => {
    const target = userTarget_resolve(context, 'chris status', record.name);
    const url: string = record.url ?? '';
    const held: AccountsHeld = 'envelope' in target ? { at: new Date().toISOString(), accounts: null, accountsWhy: `this session does not reach the cluster ${record.target.name}`, groups: null } : await cubeAccounts_read(target.runner);
    const status: number | null = url === '' ? null : await context.status_get(url).catch((): null => null);
    const live: ChrisLive = { ...held, cube: { url, status, admin: null }, porter: null, berths: null, berthsWhy: null, berthsOff: false };
    const row: ChrisStatusRow = {
      vm: record.name, cluster: record.target.name, profile: record.profile, compute: record.target.name, url, host: record.cubeHost ?? null, porter: null, deployed: record.deployed ?? '',
      image: null, porterVersion: null, live: chrisLiveRow_make(live),
    };
    return { lines: [`${chalk.bold(record.name)}  ${chalk.cyan(record.profile)}  ${url}  on the cluster ${record.target.name}${chalk.gray(`  deployed ${row.deployed}`)}`, ...chrisLive_lines(live)], row };
  }));
}

/**
 * `chris status [<vm>…]`: each ChRIS this stratus deployed and, when no VM
 * is named, each CUBE found running on a declared host, marked found.
 *
 * @param context - The session.
 * @param names - The VMs asked about; every one with a deploy when none.
 * @returns The envelope.
 */
async function chrisStatus_run(context: ChrisCommandContext, names: ReadonlyArray<string>): Promise<CommandEnvelope> {
  const chosen: ReadonlyArray<string> = names.length > 0 ? names : context.vms.names_list();
  const onClusters: ClusterStatus[] = await clusterStatuses_read(context, names);
  const records: VmRecord[] = chosen.map((name: string): VmRecord | null => context.vms.record_read(name)).filter((record): record is VmRecord => record !== null && (names.length > 0 || record.chris !== undefined));
  // Every status names the CUBEs found on declared hosts too, read-only; a status of named VMs names those VMs alone.
  const found: FoundCube[] = names.length === 0 && context.hostCubes_read !== undefined ? await context.hostCubes_read() : [];
  const foundLines: string[] = found.map((cube: FoundCube): string => `${chalk.bold(cube.host)}  ${foundCube_line(cube)}`);
  if (records.length === 0 && found.length === 0 && onClusters.length === 0) return envelope_ok('no ChRIS deployed: chris deploy <vm> --profile minimal puts one on a built VM\n', { kind: STRATUS_CHRIS_STATUS_MODEL_KIND, data: { chris: [], found } });
  const lines: string[] = [];
  const rows: ChrisStatusRow[] = [];
  for (const record of records) {
    if (record.chris === undefined) { lines.push(`${chalk.bold(record.name)}  ${chalk.gray('no ChRIS')}`); continue; }
    const chris = record.chris;
    // What runs, read from it over HTTPS (AEGIS a-change-is-a-loop, clause 1): never the deploy's record standing in for it.
    const live: ChrisLive | null = context.http_get === undefined ? null : await chrisLive_read(chris, secrets_read(context.vms, record.name), context.http_get);
    const entry = chrisStatus_format(record.name, chris, live);
    lines.push(...entry.lines);
    rows.push(entry.row);
  }
  for (const one of onClusters) { lines.push(...one.lines); rows.push(one.row); }
  return envelope_ok(`${[...lines, ...foundLines].join('\n')}\n`, { kind: STRATUS_CHRIS_STATUS_MODEL_KIND, data: { chris: rows, found } });
}

/**
 * Formats the porter half of a live ChRIS `runs` line.
 *
 * @param porter - The live porter readout, or null.
 * @returns The porter clause.
 */
function chrisLivePorter_words(porter: ChrisLive['porter']): string {
  if (porter === null) return '';
  if (porter.status === null) return `; ${chalk.red('porter does not answer')}`;
  const sessions: string = porter.sessions !== null ? `, ${porter.sessions} session${porter.sessions === 1 ? '' : 's'} open` : '';
  const version: string = porter.version !== null ? `, porter ${porter.version}` : '';
  return `; porter answers ${porter.status}${sessions}${version}`;
}

/**
 * Formats the `berths` line for a live ChRIS with porter.
 *
 * @param live - What was read.
 * @returns The berths summary words.
 */
function chrisLiveBerths_words(live: ChrisLive): string {
  if (live.berths === null) return live.berthsOff ? 'off' : chalk.yellow(`not read: ${live.berthsWhy ?? '?'}`);
  if (live.berths.length === 0) return 'none';
  const running: number = live.berths.filter((one): boolean => one.state === 'running').length;
  const stopped: number = live.berths.length - running;
  return `${running} running, ${stopped} home${stopped === 1 ? '' : 's'} kept (${live.berths.map((one) => `${one.user} ${one.state}`).join(', ')})`;
}

/**
 * What runs of a ChRIS, in lines under its record.
 *
 * @param live - What was read.
 * @returns The lines.
 */
function chrisLive_lines(live: ChrisLive): string[] {
  const read: string = chalk.gray(`  (read ${live.at.slice(11, 16)} UTC)`);
  const signIn: string = live.cube.admin === true ? ', chris signs in' : live.cube.admin === false ? chalk.red(', chris does not sign in') : '';
  const cube: string = live.cube.status === null ? chalk.red('CUBE does not answer') : `CUBE answers ${live.cube.status}${signIn}`;
  const porter: string = chrisLivePorter_words(live.porter);
  const accounts: string = live.accounts === null ? chalk.yellow(`accounts not read: ${live.accountsWhy ?? '?'}`) : `${live.accounts.length} account${live.accounts.length === 1 ? '' : 's'}: ${live.accounts.map((one) => one.username).join(', ')}`;
  const lines: string[] = [`  runs      ${cube}${porter}${read}`, `  accounts  ${accounts}`];
  // Berths are porter's: a ChRIS with no porter has none to say.
  if (live.porter !== null) lines.push(`  berths    ${chrisLiveBerths_words(live)}`);
  return lines;
}

/**
 * The admin password for a first deploy: the file's, the operator's typed one, or a new one.
 *
 * @param file - `--admin-password-file`, when given.
 * @returns The password and whether it was generated, or why not.
 */
async function adminPassword_get(file: string | undefined): Promise<{ password: string; generated: boolean } | { error: string }> {
  if (file !== undefined) {
    // The file is on the disk of the machine this session runs on.
    const refused: string | null = hostDisk_refusal(`--admin-password-file ${file}`);
    if (refused !== null) return { error: refused };
    try {
      const password: string = fs.readFileSync(file, 'utf-8').trim();
      return password.length >= 8 ? { password, generated: false } : { error: `--admin-password-file ${file}: shorter than eight characters` };
    } catch (error: unknown) {
      return { error: `--admin-password-file ${file}: ${error instanceof Error ? error.message : String(error)}` };
    }
  }
  const typed: string = (await repl_questionHidden('admin password for chris (empty: generate one):')).trim();
  if (typed === '') return { password: secret_make(), generated: true };
  return typed.length >= 8 ? { password: typed, generated: false } : { error: 'the admin password must be at least eight characters' };
}

/**
 * Why a password cannot be an account's, by its length.
 *
 * @param password - The password.
 * @returns The reason, or null when it fits.
 */
function password_wrong(password: string): string | null {
  if (password.length < 8) return 'shorter than eight characters';
  return password.length > 100 ? 'longer than a hundred characters' : null;
}

/**
 * A new account's password: the file's, the operator's typed one, or a new one.
 *
 * @param username - Whose, for the question.
 * @param file - `--password-file`, when given.
 * @returns The password and whether it was generated, or why not.
 */
async function userPassword_get(username: string, file: string | undefined): Promise<{ password: string; generated: boolean } | { error: string }> {
  if (file !== undefined) {
    // The file is on the disk of the machine this session runs on.
    const refused: string | null = hostDisk_refusal(`--password-file ${file}`);
    if (refused !== null) return { error: refused };
    try {
      const password: string = fs.readFileSync(file, 'utf-8').trim();
      const wrong: string | null = password_wrong(password);
      return wrong === null ? { password, generated: false } : { error: `--password-file ${file}: ${wrong}` };
    } catch (error: unknown) {
      return { error: `--password-file ${file}: ${error instanceof Error ? error.message : String(error)}` };
    }
  }
  const typed: string = (await repl_questionHidden(`${username}'s password (empty: generate one):`)).trim();
  if (typed === '') return { password: secret_make(), generated: true };
  const wrong: string | null = password_wrong(typed);
  return wrong === null ? { password: typed, generated: false } : { error: `the password is ${wrong}` };
}

/**
 * A changed password: the file's, or the operator's typed twice, or a new one.
 *
 * @param username - Whose, for the question.
 * @param file - `--password-file`, when given.
 * @param vm - The VM whose ChRIS the account is on, so a surface knows which question this is.
 * @returns The password and whether it was generated, or why not.
 */
async function newPassword_get(username: string, file: string | undefined, vm: string): Promise<{ password: string; generated: boolean } | { error: string }> {
  if (file !== undefined) return await userPassword_get(username, file);
  const about = { purpose: STRATUS_PROMPT_PURPOSES.chrisPasswordNew, subject: { vm, account: username } };
  const typed: string = (await repl_questionHidden(`${username}'s new password (empty: generate one):`, about)).trim();
  if (typed === '') return { password: secret_make(), generated: true };
  const wrong: string | null = password_wrong(typed);
  if (wrong !== null) return { error: `the password is ${wrong}` };
  const again: string = (await repl_questionHidden(`${username}'s new password, again:`, about)).trim();
  return again === typed ? { password: typed, generated: false } : { error: 'the two passwords do not match; nothing changed' };
}

/**
 * The password saved beforehand for an account, under the name its line
 * gives the ChRIS or the ChRIS's own.
 *
 * @param context - The session.
 * @param name - The ChRIS's name.
 * @param on - `--on`, when given: a cluster's name may stand for its ChRIS.
 * @param username - The account.
 * @returns The password, or null.
 */
function savedPassword_find(context: ChrisCommandContext, name: string, on: string | undefined, username: string): string | null {
  return context.passwords?.password_read(on ?? name, username) ?? context.passwords?.password_read(name, username) ?? null;
}

/**
 * Removes an account's saved password: the account stands, and holds its own.
 *
 * @param context - The session.
 * @param name - The ChRIS's name.
 * @param on - `--on`, when given.
 * @param username - The account.
 */
function savedPassword_forget(context: ChrisCommandContext, name: string, on: string | undefined, username: string): void {
  for (const place of new Set([name, on ?? name])) context.passwords?.password_forget(place, username);
}

/**
 * `chris user password <name> --on <chris>`: asks, hidden and twice, for the
 * password an account will be made with, and saves it on this host until the
 * line that makes the account takes it. The ChRIS need not stand yet. With
 * `--forget`, removes the one saved and asks nothing.
 *
 * @param context - The session.
 * @param username - The account; `chris` for a VM's admin.
 * @param options - Its options given, by flag.
 * @param forget - `--forget`.
 * @returns The envelope; the password is in no part of it.
 */
async function chrisUserPassword_run(context: ChrisCommandContext, username: string, options: ReadonlyMap<string, string>, forget: boolean): Promise<CommandEnvelope> {
  const verb = 'chris user password' as const;
  const on: string | undefined = options.get('--on');
  const other: string | undefined = [...options.keys()].find((word: string): boolean => word !== '--on');
  if (other !== undefined) return refusal_make(verb, `${other}: it takes --on alone`).envelope;
  if (!USER_NAME.test(username)) return refusal_make(verb, `${username}: a user name is 4 to 32 letters, digits or . @ + - _, not beginning with - or @`).envelope;
  if (on === undefined) return refusal_make(verb, `say which ChRIS the account will be on: --on <name>`).envelope;
  if (context.passwords === undefined) return refusal_make(verb, 'this session keeps no passwords').envelope;
  const refused: CommandEnvelope | null = tierRefusal_get(verb);
  if (refused !== null) return refused;
  if (forget) {
    context.passwords.password_forget(on, username);
    return envelope_ok(`${on}: no password is saved for ${username}; it is asked when the account is made\n`);
  }
  const typed: string = (await repl_questionHidden(`${username}'s password on ${on}, saved until the account is made (empty: change nothing):`)).trim();
  if (typed === '') return envelope_ok(`${on}: nothing changed for ${username}\n`);
  const wrong: string | null = password_wrong(typed);
  if (wrong !== null) return refusal_make(verb, `the password is ${wrong}`).envelope;
  const again: string = (await repl_questionHidden(`${username}'s password, again:`)).trim();
  if (again !== typed) return refusal_make(verb, 'the two passwords do not match; nothing saved').envelope;
  try {
    context.passwords.password_save(on, username, typed);
  } catch (error: unknown) {
    return refusal_make(verb, error instanceof Error ? error.message : String(error)).envelope;
  }
  return envelope_ok(`${on}: ${username}'s password is saved on this host until the account is made, then removed\n`);
}

/** A resolved account password. */
interface ResolvedPassword {
  /** The password text. */
  readonly password: string;
  /** Whether the password was generated. */
  readonly generated: boolean;
}

/**
 * The accounts CUBE holds, read before a question: over HTTPS on a VM, in
 * CUBE's container on a cluster.
 *
 * @param context - The session.
 * @param target - The ChRIS.
 * @returns What it holds, or null when this session reads none.
 */
async function accountsHeld_read(context: ChrisCommandContext, target: UserTarget): Promise<AccountsHeld | null> {
  if (target.kind === 'cluster') return await cubeAccounts_read(target.runner);
  const chris = context.vms.record_read(target.name)?.chris;
  return context.http_get === undefined || chris === undefined ? null : await chrisLive_read(chris, secrets_read(context.vms, target.name), context.http_get);
}

/**
 * Validates the options and session tier for `chris user add`.
 *
 * @param context - The session.
 * @param username - The account.
 * @param options - Its options given, by flag.
 * @returns The validated email, groups, and target, or the refusal envelope.
 */
function userAddOptions_read(
  context: ChrisCommandContext,
  username: string,
  options: ReadonlyMap<string, string>,
): { /** The account email. */ email: string; /** Additional groups. */ groups: string[]; /** Target ChRIS. */ target: UserTarget } | { /** The refusal envelope. */ envelope: CommandEnvelope } {
  if (!USER_NAME.test(username)) return { envelope: envelope_error('', undefined, `chris user add: ${username}: a user name is 4 to 32 letters, digits or . @ + - _, not beginning with - or @\n`) };
  const email: string | undefined = options.get('--email');
  if (email === undefined) return { envelope: envelope_error('', undefined, `chris user add: ${username}: --email <address> is needed (CUBE makes no account without one)\n`) };
  if (!EMAIL.test(email)) return { envelope: envelope_error('', undefined, `chris user add: --email ${email}: not an email address\n`) };
  const groups = groups_read(options.get('--groups'));
  if ('error' in groups) return { envelope: envelope_error('', undefined, `chris user add: ${groups.error}\n`) };
  const target = userTarget_resolve(context, 'chris user add', options.get('--on'));
  if ('envelope' in target) return target;
  const refused: CommandEnvelope | null = tierRefusal_get('chris user add');
  if (refused !== null) return { envelope: refused };
  return { email, groups: groups.groups, target };
}

/**
 * Builds the `DeployDeps` bundle from the command context and a verified cloud builder.
 *
 * @param context - The session.
 * @param builder - The cloud's build half.
 * @returns The deploy dependencies.
 */
export function deployDeps_make(context: Pick<ChrisCommandContext, 'vms' | 'nets' | 'resolve' | 'status_get' | 'remote_open' | 'tickMs'>, builder: CloudBuilder): DeployDeps {
  return {
    store: context.vms,
    nets: context.nets,
    builder,
    resolve: context.resolve,
    status_get: context.status_get,
    ...(context.remote_open !== undefined ? { remote_open: context.remote_open } : {}),
    ...(context.tickMs !== undefined ? { tickMs: context.tickMs } : {}),
  };
}

/**
 * Checks the live CUBE state before `chris user add` asks its question.
 *
 * @param live - What was read from CUBE, or null.
 * @param vm - The target VM.
 * @param username - The account.
 * @param email - Its email.
 * @param groups - Its additional groups.
 * @returns Null when the account can be made, or the envelope to answer.
 */
function userAddLive_check(
  live: AccountsHeld | null,
  vm: string,
  username: string,
  email: string,
  groups: ReadonlyArray<string>,
): CommandEnvelope | null {
  if (live === null) return null;
  const accounts = live.accounts ?? [];
  const held = accounts.find((one): boolean => one.username === username) ?? null;
  if (held !== null) {
    return held.email === email
      ? envelope_ok(`${vm}: ${username} already exists (${email}, read ${live.at.slice(11, 16)} UTC); left unchanged\n`)
      : envelope_error('', undefined, `chris user add: ${vm}: ${username} already exists, with ${held.email}; left unchanged\n`);
  }
  const owner = accounts.find((one): boolean => one.email === email) ?? null;
  if (owner !== null) return envelope_error('', undefined, `chris user add: ${vm}: ${email} already belongs to ${owner.username}\n`);
  // Only groups CUBE holds are joined: one it does not is refused before the question.
  const heldGroups = live.groups;
  const unheld: string[] = heldGroups === null ? [] : groups.filter((name: string): boolean => !heldGroups.includes(name));
  if (unheld.length > 0) return envelope_error('', undefined, `chris user add: ${vm}: CUBE has no group ${unheld.join(', ')} (it has ${heldGroups?.join(', ') ?? '?'})\n`);
  return null;
}

/**
 * Composes the confirmation question for `chris user add`.
 *
 * @param username - The account.
 * @param email - Its email.
 * @param groups - Its additional groups.
 * @param target - The ChRIS.
 * @param live - What was read from CUBE, or null.
 * @param file - `--password-file`, when given.
 * @param saved - Whether its password was saved beforehand.
 * @returns The question and the group-join clause.
 */
function userAddQuestion_compose(
  username: string,
  email: string,
  groups: ReadonlyArray<string>,
  target: UserTarget,
  live: AccountsHeld | null,
  file: string | undefined,
  saved: boolean,
): { /** The confirmation question. */ question: string; /** The group-join clause. */ joins: string } {
  const counted: string = live?.accounts === null || live === null
    ? `its accounts could not be read${live?.accountsWhy ? `: ${live.accountsWhy}` : ''}`
    : `${live.accounts.length} account${live.accounts.length === 1 ? '' : 's'} there now, read ${live.at.slice(11, 16)} UTC`;
  const joins: string = groups.length === 0 ? '' : `, in ${['all_users', ...groups].join(', ')}`;
  const passwordFrom: string = file !== undefined ? `read from ${file}` : saved ? 'the one saved for it' : 'asked next (hidden)';
  const question: string = `chris user add ${username}: makes the account ${username} (${email}${joins}) on the ChRIS at ${target.url}, on ${target.where} (${counted}); its password ${passwordFrom}. A NO makes nothing. Continue? [y/N]`;
  return { question, joins };
}

/**
 * Formats the closing envelope after the `chris user add` job finishes.
 *
 * @param target - The ChRIS.
 * @param username - The account.
 * @param email - Its email.
 * @param joins - The group-join clause.
 * @param password - The password and whether it was generated.
 * @param answer - The job's outcome answer, if any.
 * @returns The envelope.
 */
function userAddAnswer_envelope(
  target: UserTarget,
  username: string,
  email: string,
  joins: string,
  password: ResolvedPassword,
  answer: UserAnswer | undefined,
): CommandEnvelope {
  if (answer?.kind === 'exists') {
    return answer.email === email
      ? envelope_ok(`${target.where}: ${username} already exists (${email}); left unchanged\n`)
      : envelope_error('', undefined, `chris user add: ${target.where}: ${username} already exists, with ${answer.email}; left unchanged\n`);
  }
  if (answer?.kind === 'emailTaken') return envelope_error('', undefined, `chris user add: ${target.where}: ${email} already belongs to ${answer.username}\n`);
  if (answer?.kind === 'noGroup') return envelope_error('', undefined, `chris user add: ${target.where}: CUBE has no group ${answer.groups.join(', ')}; nothing made\n`);
  const shown: string = password.generated ? `${chalk.yellow(`generated password for ${username} (shown only this once): ${password.password}`)}\n` : '';
  return envelope_ok(`${shown}${target.where}: ${username} added at ${target.url} (${email}${joins})\n`);
}

/**
 * `chris user add <name> --email <address> …`.
 *
 * @param context - The session.
 * @param username - The account.
 * @param options - Its options given, by flag.
 * @returns The envelope.
 */
async function chrisUserAdd_run(context: ChrisCommandContext, username: string, options: ReadonlyMap<string, string>): Promise<CommandEnvelope> {
  const parsed = userAddOptions_read(context, username, options);
  if ('envelope' in parsed) return parsed.envelope;
  const { email, groups, target } = parsed;
  // What CUBE holds, read before the question (AEGIS a-change-is-a-loop, clauses 1 and 4): an account already there is left as it is, unasked.
  const live: AccountsHeld | null = await accountsHeld_read(context, target);
  const liveCheck: CommandEnvelope | null = userAddLive_check(live, target.where, username, email, groups);
  if (liveCheck !== null) {
    if (liveCheck.status === 'ok') savedPassword_forget(context, target.name, options.get('--on'), username);
    return liveCheck;
  }
  const file: string | undefined = options.get('--password-file');
  // A file's password is read before the question, so a bad file refuses without asking.
  const filed = file === undefined ? null : await userPassword_get(username, file);
  if (filed !== null && 'error' in filed) return envelope_error('', undefined, `chris user add: ${filed.error}\n`);
  const saved: string | null = file === undefined ? savedPassword_find(context, target.name, options.get('--on'), username) : null;
  const { question, joins } = userAddQuestion_compose(username, email, groups, target, live, file, saved !== null);
  if (!await repl_confirm(question)) {
    return envelope_ok(`${chalk.gray(`stopped before ${username} was made; nothing changed on ${target.where} (chris user add ${username} asks again)`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line: `chris user add ${username}`, kept: 'nothing made' } });
  }
  const password = filed ?? (saved !== null ? { password: saved, generated: false } : await userPassword_get(username, undefined));
  if ('error' in password) return envelope_error('', undefined, `chris user add: ${password.error}\n`);
  const result: UserAddResult = {};
  const ran = await job_runFollowed(USER_JOBS.add(target.name), `add ${username} to the ChRIS on ${target.where}`, chrisUserAddRun_make(target.where, { username, email, password: password.password, ...(groups.length > 0 ? { groups } : {}) }, target.runner, result));
  if ('error' in ran) return envelope_error('', undefined, `chris user add: ${ran.error}\n`);
  const answered: CommandEnvelope = userAddAnswer_envelope(target, username, email, joins, password, result.answer);
  if (answered.status === 'ok') savedPassword_forget(context, target.name, options.get('--on'), username);
  return answered;
}

/**
 * A `--groups` value: the groups named, comma-separated, `all_users` dropped
 * (every account's, never named), each once.
 *
 * @param value - The option's value, or undefined.
 * @returns The groups, or why the value is not a list of them.
 */
function groups_read(value: string | undefined): { groups: string[] } | { error: string } {
  if (value === undefined) return { groups: [] };
  const named: string[] = value.split(',').map((name: string): string => name.trim()).filter((name: string): boolean => name !== '');
  const wrong: string | undefined = named.find((name: string): boolean => !GROUP_NAME.test(name));
  if (wrong !== undefined) return { error: `--groups ${value}: ${wrong} is not a group name` };
  return { groups: [...new Set(named)].filter((name: string): boolean => name !== ALL_USERS) };
}

/**
 * Validates the options, target VM, SSH key, and session tier for `chris user mod`.
 *
 * @param context - The session.
 * @param username - The account.
 * @param options - Its options given, by flag.
 * @returns The validated options and target, or the refusal envelope.
 */
function userModOptions_read(
  context: ChrisCommandContext,
  username: string,
  options: ReadonlyMap<string, string>,
): { /** New email. */ email: string | undefined; /** Raw groups flag. */ named: string | undefined; /** Parsed groups. */ groups: string[]; /** Target ChRIS. */ target: UserTarget } | { /** Refusal envelope. */ envelope: CommandEnvelope } {
  if (options.has('--password-file')) return { envelope: envelope_error('', undefined, 'chris user mod: --password-file: unknown option (--email, --groups, --on): chris passwd changes a password\n') };
  if (!USER_NAME.test(username)) return { envelope: envelope_error('', undefined, `chris user mod: ${username}: a user name is 4 to 32 letters, digits or . @ + - _, not beginning with - or @\n`) };
  const email: string | undefined = options.get('--email');
  if (email !== undefined && !EMAIL.test(email)) return { envelope: envelope_error('', undefined, `chris user mod: --email ${email}: not an email address\n`) };
  const named: string | undefined = options.get('--groups');
  const groups = groups_read(named);
  if ('error' in groups) return { envelope: envelope_error('', undefined, `chris user mod: ${groups.error}\n`) };
  if (email === undefined && named === undefined) return { envelope: envelope_error('', undefined, `chris user mod: ${username}: nothing to change: --email or --groups\n`) };
  const target = userTarget_resolve(context, 'chris user mod', options.get('--on'));
  if ('envelope' in target) return target;
  const refused: CommandEnvelope | null = tierRefusal_get('chris user mod');
  if (refused !== null) return { envelope: refused };
  return { email, named, groups: groups.groups, target };
}

/**
 * Checks the live CUBE state before `chris user mod` asks its question.
 *
 * @param live - What was read from CUBE, or null.
 * @param vm - The target VM.
 * @param username - The account.
 * @param email - Its new email, when given.
 * @param groups - Its new groups.
 * @returns The account held in CUBE, or the refusal envelope.
 */
function userModLive_check(
  live: AccountsHeld | null,
  vm: string,
  username: string,
  email: string | undefined,
  groups: ReadonlyArray<string>,
): { /** Account held in CUBE. */ held: NonNullable<AccountsHeld['accounts']>[number] | null } | { /** Refusal envelope. */ envelope: CommandEnvelope } {
  if (live === null) return { held: null };
  const accounts = live.accounts ?? [];
  const held = accounts.find((one): boolean => one.username === username) ?? null;
  if (live.accounts !== null && held === null) return { envelope: envelope_error('', undefined, `chris user mod: ${vm}: no account ${username} (chris user add ${username} --email <address>)\n`) };
  const owner = email === undefined ? null : accounts.find((one): boolean => one.email === email && one.username !== username) ?? null;
  if (owner !== null) return { envelope: envelope_error('', undefined, `chris user mod: ${vm}: ${email ?? ''} already belongs to ${owner.username}\n`) };
  const heldGroups = live.groups;
  const unheld: string[] = heldGroups === null ? [] : groups.filter((name: string): boolean => !heldGroups.includes(name));
  if (unheld.length > 0) return { envelope: envelope_error('', undefined, `chris user mod: ${vm}: CUBE has no group ${unheld.join(', ')} (it has ${heldGroups?.join(', ') ?? '?'})\n`) };
  return { held };
}

/**
 * Formats the changes `chris user mod` will make against what CUBE holds.
 *
 * @param held - The account held in CUBE, or null when unread.
 * @param email - The requested email, when given.
 * @param named - The raw `--groups` flag value, when given.
 * @param groups - The parsed groups list.
 * @returns The change clauses.
 */
function userModDiff_words(
  held: NonNullable<AccountsHeld['accounts']>[number] | null,
  email: string | undefined,
  named: string | undefined,
  groups: ReadonlyArray<string>,
): string[] {
  const wanted: string[] = [ALL_USERS, ...groups].sort();
  const had: ReadonlyArray<string> | null = held?.groups ?? null;
  const said: string[] = [];
  if (email !== undefined && held?.email !== email) said.push(`email ${held?.email ?? '?'} → ${email}`);
  if (named !== undefined) {
    const plus: string[] = had === null ? wanted : wanted.filter((name: string): boolean => !had.includes(name));
    const minus: string[] = had === null ? [] : had.filter((name: string): boolean => !wanted.includes(name));
    if (plus.length > 0 || minus.length > 0) said.push(`groups ${[...plus.map((name: string): string => `+ ${name}`), ...minus.map((name: string): string => `− ${name}`)].join(', ')}`);
  }
  return said;
}

/**
 * Formats the closing envelope after the `chris user mod` job finishes.
 *
 * @param target - The ChRIS.
 * @param username - The account.
 * @param email - The requested email, when given.
 * @param said - The change clauses.
 * @param answer - The job's outcome answer, if any.
 * @returns The envelope.
 */
function userModAnswer_envelope(
  target: UserTarget,
  username: string,
  email: string | undefined,
  said: ReadonlyArray<string>,
  answer: UserAnswer | undefined,
): CommandEnvelope {
  if (answer?.kind === 'absent') return envelope_error('', undefined, `chris user mod: ${target.where}: no account ${username}\n`);
  if (answer?.kind === 'emailTaken') return envelope_error('', undefined, `chris user mod: ${target.where}: ${email ?? ''} already belongs to ${answer.username}\n`);
  if (answer?.kind === 'noGroup') return envelope_error('', undefined, `chris user mod: ${target.where}: CUBE has no group ${answer.groups.join(', ')}; nothing changed\n`);
  return envelope_ok(`${target.where}: ${username} changed at ${target.url}: ${said.join('; ')}\n`);
}

/**
 * `chris user mod <name> [--email <address>] [--groups <group,…>] [--on <vm>]`:
 * an account's email or groups changed on a ChRIS this stratus deployed. What
 * CUBE holds is read first: no account, an email another's, a group CUBE
 * does not hold, each refused before the question; a change that is already
 * so is said and not asked.
 *
 * @param context - The session.
 * @param username - The account.
 * @param options - Its options given, by flag.
 * @returns The envelope.
 */
async function chrisUserMod_run(context: ChrisCommandContext, username: string, options: ReadonlyMap<string, string>): Promise<CommandEnvelope> {
  const parsed = userModOptions_read(context, username, options);
  if ('envelope' in parsed) return parsed.envelope;
  const { email, named, groups, target } = parsed;
  // What CUBE holds, read before the question (AEGIS a-change-is-a-loop, clauses 1 and 4).
  const live: AccountsHeld | null = await accountsHeld_read(context, target);
  const checked = userModLive_check(live, target.where, username, email, groups);
  if ('envelope' in checked) return checked.envelope;
  // The change in words, against what CUBE holds when it was read.
  const said: string[] = userModDiff_words(checked.held, email, named, groups);
  if (said.length === 0) return envelope_ok(`${target.where}: ${username} already has those settings (read ${live?.at.slice(11, 16) ?? '?'} UTC); nothing changed\n`);
  const question: string = `chris user mod ${username}: on the ChRIS at ${target.url}, on ${target.where}: ${said.join('; ')}. A NO changes nothing. Continue? [y/N]`;
  if (!await repl_confirm(question)) {
    return envelope_ok(`${chalk.gray(`stopped before ${username} was changed; nothing changed on ${target.where}`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line: `chris user mod ${username}`, kept: 'nothing changed' } });
  }
  const result: UserAddResult = {};
  const ask: UserModAsk = { username, ...(email !== undefined ? { email } : {}), ...(named !== undefined ? { groups } : {}) };
  const ran = await job_runFollowed(USER_JOBS.mod(target.name), `change ${username} on the ChRIS on ${target.where}`, chrisUserModRun_make(target.where, ask, target.runner, result));
  if ('error' in ran) return envelope_error('', undefined, `chris user mod: ${ran.error}\n`);
  return userModAnswer_envelope(target, username, email, said, result.answer);
}

/** The ChRIS a sync fills, and how the chell beside it is reached. */
interface PluginSyncTarget {
  /** The ChRIS. */
  readonly target: UserTarget;
  /** porter's chell there. */
  readonly chell: PluginRunnerMaker;
}

/**
 * Checks a `chris plugin sync` line before anything is read: the index and
 * the ref, the ChRIS and the porter beside it, the session's tier.
 *
 * @param context - The session.
 * @param source - The index, if named.
 * @param options - The options given, by flag.
 * @returns The ChRIS and its chell, or the refusal.
 */
function pluginSyncTarget_prepare(context: ChrisCommandContext, source: string | undefined, options: ReadonlyMap<string, string>): PluginSyncTarget | Refused {
  const verb = 'chris plugin sync' as const;
  if (source !== undefined && !PLUGIN_SOURCE.test(source)) return refusal_make(verb, `${source}: an index is owner/repo[@ref], cube:<path> or host:<path>`);
  const ref: string | undefined = options.get('--ref');
  if (ref !== undefined && !PLUGIN_REF.test(ref)) return refusal_make(verb, `--ref ${ref}: a branch, a tag or a commit`);
  const target: UserTarget | Refused = userTarget_resolve(context, verb, options.get('--on'));
  if ('envelope' in target) return target;
  if (target.chell === null) return refusal_make(verb, `${target.name}: no porter runs there, and plugin sync needs porter's chell (${target.deploy}${target.kind === 'vm' ? ' --host <name> --porter <name>' : ''})`);
  const refused: CommandEnvelope | null = tierRefusal_get(verb);
  return refused !== null ? { envelope: refused } : { target, chell: target.chell };
}

/**
 * Formats the closing envelope from a `chris plugin sync` apply receipt.
 *
 * @param target - The ChRIS.
 * @param plan - The plugin plan that was applied.
 * @param line - The command line for replay notes.
 * @param receipt - The receipt read from the apply run.
 * @returns The envelope.
 */
function pluginReceipt_envelope(
  target: UserTarget,
  plan: PluginPlanRead,
  line: string,
  receipt: PluginApplyResult['receipt'],
): CommandEnvelope {
  if (receipt === undefined) return envelope_error('', undefined, `chris plugin sync: ${target.name}: no receipt was read\n`);
  const summary: string = `${receipt.added} added, ${receipt.skipped} skipped, ${receipt.reported} reported, ${receipt.failed} failed`;
  if (receipt.stopped) return envelope_error('', undefined, `chris plugin sync: ${target.name}: stopped: ${summary}; plugins already added stay, and ${line} picks up from there\n`);
  if (receipt.failed > 0) return envelope_error('', undefined, `chris plugin sync: ${target.name}: ${summary} from ${plan.label} (the task's log lists each)\n`);
  return envelope_ok(`${target.name}: ${summary} from ${plan.label} at ${target.url}\n`);
}

/**
 * `chris plugin sync [<source>] …`: the plugin index into a ChRIS this
 * stratus deployed, by the chell porter runs beside it. The plan is read
 * there first and asked about here, with its counts; a yes applies it,
 * pinned to the commit the plan read.
 *
 * @param context - The session.
 * @param source - The index, if named.
 * @param options - The options given, by flag.
 * @param planOnly - `--plan`: read the plan and stop; nothing is asked or registered.
 * @returns The envelope.
 */
async function chrisPlugin_run(context: ChrisCommandContext, source: string | undefined, options: ReadonlyMap<string, string>, planOnly: boolean): Promise<CommandEnvelope> {
  const prepared = pluginSyncTarget_prepare(context, source, options);
  if ('envelope' in prepared) return prepared.envelope;
  const { target } = prepared;
  const ref: string | undefined = options.get('--ref');
  const ask: PluginSyncAsk = { ...(source !== undefined ? { source } : {}), ...(ref !== undefined ? { ref } : {}) };
  const line: string = `chris plugin sync${source !== undefined ? ` ${source}` : ''}${options.has('--on') ? ` --on ${target.name}` : ''}`;
  // What the index holds against what CUBE holds, read there before the question (AEGIS a-change-is-a-loop, clauses 1, 2 and 4).
  const planned: PluginPlanResult = {};
  const readRun = await job_runFollowed(PLUGIN_JOBS.sync(target.name), `read the plugin plan on ${target.where}`, chrisPluginPlanRun_make(target.where, ask, prepared.chell, planned));
  if ('error' in readRun) return envelope_error('', undefined, `chris plugin sync: ${readRun.error}\n`);
  if (planned.old !== undefined) return envelope_error('', undefined, `chris plugin sync: the chell on ${target.name} is ${planned.old}; plugin sync needs ${PLUGIN_SYNC_CHELL_MIN} (replay ${target.deploy})\n`);
  const plan: PluginPlanRead | undefined = planned.plan;
  if (plan === undefined) return envelope_error('', undefined, `chris plugin sync: ${target.name}: no plan was read\n`);
  const adds: number = pluginPlanAdds_count(plan);
  if (adds === 0) return envelope_ok(`${target.name}: nothing to add from ${plan.label}; ${pluginPlanStanding_words(plan)}\n`);
  if (planOnly) return envelope_ok(`chris plugin sync ${target.name}: would add ${adds} from ${plan.label}, ${pluginPlanStanding_words(plan)}; --plan: nothing was registered\n`);
  if (!await repl_confirm(pluginSyncQuestion_words(target.name, plan))) {
    return envelope_ok(`${chalk.gray(`stopped before any plugin was registered; nothing changed on ${target.name} (${line} plans and asks again)`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line, kept: 'nothing registered' } });
  }
  const applied: PluginApplyResult = {};
  const applyRun = await job_runFollowed(PLUGIN_JOBS.sync(target.name), `sync plugins on ${target.where} from ${plan.label}`, chrisPluginApplyRun_make(target.where, plan, prepared.chell, applied));
  if ('error' in applyRun) return envelope_error('', undefined, `chris plugin sync: ${applyRun.error}\n`);
  return pluginReceipt_envelope(target, plan, line, applied.receipt);
}

/**
 * Validates the username, target VM, SSH key, secrets, and session tier for `chris passwd`.
 *
 * @param context - The session.
 * @param username - The account.
 * @param options - The options given, by flag.
 * @returns The target VM and whether the account is the admin, or the refusal envelope.
 */
function passwdTarget_prepare(
  context: ChrisCommandContext,
  username: string,
  options: ReadonlyMap<string, string>,
): { /** Target ChRIS. */ target: UserTarget; /** Whether admin. */ admin: boolean } | { /** Refusal envelope. */ envelope: CommandEnvelope } {
  if (!USER_NAME.test(username)) return { envelope: envelope_error('', undefined, `chris passwd: ${username}: a user name is 4 to 32 letters, digits or . @ + - _, not beginning with - or @\n`) };
  const target = userTarget_resolve(context, 'chris passwd', options.get('--on'));
  if ('envelope' in target) return target;
  const admin: boolean = username === CHRIS_ADMIN;
  if (admin && target.kind === 'cluster') return { envelope: envelope_error('', undefined, `chris passwd: ${target.where}: the admin's password there is the chart's, and stratus does not change it yet; name another account\n`) };
  if (admin && secrets_read(context.vms, target.name) === null) return { envelope: envelope_error('', undefined, `chris passwd: ${target.where}: this host has no ChRIS secrets for it (run chris deploy ${target.where})\n`) };
  const refused: CommandEnvelope | null = tierRefusal_get('chris passwd');
  if (refused !== null) return { envelope: refused };
  return { target, admin };
}

/**
 * Formats the suffix describing where a changed password is kept.
 *
 * @param vm - The target VM.
 * @param admin - Whether the account is the admin.
 * @param kept - Whether the admin password was kept in the tenancy.
 * @returns The keeping note.
 */
function passwdWhere_words(vm: string, admin: boolean, kept: boolean | undefined): string {
  if (!admin) return ' (not saved)';
  return kept === true
    ? ' (saved on this host and in the tenancy; not shown again)'
    : ` (saved on this host, not shown again; NOT saved in the tenancy: the next chris deploy ${vm} saves it there)`;
}

/**
 * `chris passwd [<user>] …`.
 *
 * @param context - The session.
 * @param user - The account; none, the admin's.
 * @param options - The options given, by flag.
 * @returns The envelope.
 */
async function chrisPasswd_run(context: ChrisCommandContext, user: string | undefined, options: ReadonlyMap<string, string>): Promise<CommandEnvelope> {
  const username: string = user ?? CHRIS_ADMIN;
  const prepared = passwdTarget_prepare(context, username, options);
  if ('envelope' in prepared) return prepared.envelope;
  const { target, admin } = prepared;
  if (admin && !await repl_confirm(`chris passwd: ${CHRIS_ADMIN} on ${target.where}: CUBE at ${target.url} restarts to use the new password and is down for about a minute. Continue? [y/N]`, { purpose: STRATUS_PROMPT_PURPOSES.chrisPasswordRestart, subject: { vm: target.name, account: username } })) {
    return envelope_ok(`${target.where}: ${CHRIS_ADMIN}'s password not changed\n`);
  }
  const password = await newPassword_get(username, options.get('--password-file'), target.name);
  if ('error' in password) return envelope_error('', undefined, `chris passwd: ${password.error}\n`);
  const result: PasswdResult = {};
  const shown: string = password.generated ? `${chalk.yellow(`generated new password for ${username} (shown only this once): ${password.password}`)}\n` : '';
  const ask: PasswdAsk = { username, password: password.password };
  const passwd_run: JobRun = admin ? chrisPasswdRun_make(target.name, ask, deployDeps_make(context, context.builder as CloudBuilder), result) : chrisUserPasswdRun_make(target.where, ask, target.runner, result);
  const ran = await job_runFollowed(PASSWD_JOBS.passwd(target.name), `change ${username}'s password on the ChRIS on ${target.where}`, passwd_run);
  if ('error' in ran) {
    const again: string = admin ? ` (this host already saved the new password: run chris passwd${options.has('--on') ? ` --on ${target.where}` : ''} again with the same password to finish)` : '';
    return envelope_error('', undefined, `${shown}chris passwd: ${ran.error}${again}\n`);
  }
  if (result.answer?.kind === 'absent') return envelope_error('', undefined, `chris passwd: ${target.where}: no account ${username} (chris user add ${username} --email <address>)\n`);
  return envelope_ok(`${shown}${target.where}: ${username}'s password changed at ${target.url}${passwdWhere_words(target.where, admin, result.kept)}\n`);
}

/**
 * Points a host at the VM's address where its zone is kept, asking first: at
 * the registrar, when this host holds its token and the zone's name servers
 * are its; otherwise says what to change by hand. The deploy waits for
 * public DNS either way.
 *
 * @param context - The session.
 * @param host - The name.
 * @param address - The VM's address.
 * @returns What was done, in a line, or why it failed.
 */
async function dns_point(context: ChrisCommandContext, host: string, address: string): Promise<{ line: string } | { error: string }> {
  if ((await context.resolve(host)).includes(address)) return { line: `${host} already resolves to ${address}` };
  const { zone, name } = host_split(host);
  const servers: string[] = await context.nameservers_get(zone);
  const registrar: Registrar | null = context.registrar !== null && context.registrar.serves(servers) ? context.registrar : null;
  if (registrar === null) return { line: `${host} does not resolve to ${address}: point it there at the DNS host for ${zone} (name servers ${servers.join(', ') || 'unknown'}); the deploy waits for public DNS` };
  try {
    const plan = point_plan(await registrar.records_list(zone, name), address);
    if (plan.remove.length === 0 && !plan.create) return { line: `${host} points at ${address} at ${registrar.id}; public DNS has not caught up yet` };
    const yes: boolean = await repl_confirm(`chris deploy: at ${registrar.id}, in ${zone}: ${pointPlan_words(plan, name, address)}? [y/N]`);
    if (!yes) return { line: `${zone} at ${registrar.id} not changed; the deploy waits until public DNS resolves ${host} to ${address}` };
    for (const record of plan.remove) await registrar.record_delete(zone, record.id);
    if (plan.create) await registrar.record_create(zone, { name, type: 'A', data: address, ttl: POINT_TTL });
    const longest: number = Math.max(0, ...plan.remove.map((record): number => record.ttl));
    return { line: `${host} points at ${address} at ${registrar.id}${longest > 0 ? ` (resolvers may keep the old answer up to ${longest} s)` : ''}` };
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * A berth limit from the line: a positive number in the shape asked.
 *
 * @param option - The option, for the refusal.
 * @param word - The value, or undefined when the option is absent.
 * @param shape - What the value must look like.
 * @param said - How the shape is said in the refusal.
 * @param kept - The limit when the option is absent.
 * @returns The limit, or the refusal.
 */
function berthLimit_parse(option: string, word: string | undefined, shape: RegExp, said: string, kept: number): { value: number } | { error: string } {
  if (word === undefined) return { value: kept };
  const value: number = Number(word);
  if (!shape.test(word) || !(value > 0)) return { error: `chris deploy: ${option} ${word}: ${said}\n` };
  return { value };
}

/**
 * Parses and validates `--berths`, `--berth-cpus`, and `--berth-memory` for `chris deploy`.
 *
 * @param options - The options given, by flag.
 * @param porter - The porter hostname, or null.
 * @returns Whether berths are enabled and their limits, or the refusal envelope.
 */
function berthOptions_parse(
  options: ReadonlyMap<string, string>,
  porter: string | null,
): { /** Whether berths run. */ berths: boolean; /** Berth limits. */ berthLimits: BerthLimits } | { /** Refusal envelope. */ envelope: CommandEnvelope } {
  // A porter starts each person's session in a berth of its own unless the deploy says off.
  const berthsWord: string | undefined = options.get('--berths');
  if (berthsWord !== undefined && berthsWord !== 'on' && berthsWord !== 'off') return { envelope: envelope_error('', undefined, `chris deploy: --berths ${berthsWord}: on or off\n`) };
  if (berthsWord === 'on' && porter === null) return { envelope: envelope_error('', undefined, 'chris deploy: --berths on needs --porter: berths run behind porter\n') };
  const berths: boolean = porter !== null && berthsWord !== 'off';
  const cpus = berthLimit_parse('--berth-cpus', options.get('--berth-cpus'), BERTH_CPUS, 'a positive number of CPUs, at most two decimals', BERTH_LIMITS_DEFAULT.cpus);
  if ('error' in cpus) return { envelope: envelope_error('', undefined, cpus.error) };
  const memory = berthLimit_parse('--berth-memory', options.get('--berth-memory'), BERTH_MEMORY, 'a positive number of GiB, at most one decimal', BERTH_LIMITS_DEFAULT.memoryGib);
  if ('error' in memory) return { envelope: envelope_error('', undefined, memory.error) };
  for (const option of ['--berth-cpus', '--berth-memory']) {
    if (options.has(option) && !berths) return { envelope: envelope_error('', undefined, `chris deploy: ${option} needs berths (a --porter, and not --berths off)\n`) };
  }
  return { berths, berthLimits: { cpus: cpus.value, memoryGib: memory.value } };
}

/**
 * Resolves the requested `--profile` for `chris deploy`, refusing unknown or
 * unbuilt profiles.
 *
 * @param profileName - The `--profile` option value, if given.
 * @returns The resolved profile, or the refusal envelope.
 */
function deployProfile_pick(profileName: string | undefined): { /** Resolved profile. */ profile: ChrisProfile } | { /** Refusal envelope. */ envelope: CommandEnvelope } {
  const profile: ChrisProfile | undefined = profileName !== undefined && Object.hasOwn(CHRIS_PROFILES, profileName) ? CHRIS_PROFILES[profileName] : undefined;
  if (profile !== undefined) return { profile };
  const unbuilt: boolean = CHRIS_PROFILE_OFFERS.some((offer: ChrisProfileOffer): boolean => offer.name === profileName && !offer.built);
  if (unbuilt) return { envelope: envelope_error('', undefined, `chris deploy: --profile ${profileName ?? ''} is not built yet; one of ${Object.keys(CHRIS_PROFILES).join(', ')}\n`) };
  return { envelope: envelope_error('', undefined, `chris deploy: --profile ${profileName ?? '<profile>'}: one of ${Object.keys(CHRIS_PROFILES).join(', ')}\n`) };
}

/**
 * Parses and validates the profile, host, porter, and berth options for `chris deploy`.
 *
 * @param options - The options given, by flag.
 * @returns The parsed deploy options, or the refusal envelope.
 */
function deployOptions_parse(
  options: ReadonlyMap<string, string>,
): { /** Profile. */ profile: ChrisProfile; /** Public host. */ host: string | null; /** Porter host. */ porter: string | null; /** Whether berths run. */ berths: boolean; /** Berth limits. */ berthLimits: BerthLimits } | { /** Refusal envelope. */ envelope: CommandEnvelope } {
  const picked = deployProfile_pick(options.get('--profile'));
  if ('envelope' in picked) return picked;
  const { profile } = picked;
  const host: string | null = options.get('--host') ?? null;
  if (host !== null && !HOST_NAME.test(host)) return { envelope: envelope_error('', undefined, `chris deploy: --host ${host}: not a host name\n`) };
  const porter: string | null = options.get('--porter') ?? null;
  if (porter !== null && !HOST_NAME.test(porter)) return { envelope: envelope_error('', undefined, `chris deploy: --porter ${porter}: not a host name\n`) };
  if (porter !== null && host === null) return { envelope: envelope_error('', undefined, `chris deploy: --porter ${porter} needs --host: porter's sessions reach CUBE by its host name, over HTTPS\n`) };
  if (porter !== null && porter === host) return { envelope: envelope_error('', undefined, `chris deploy: --porter ${porter}: porter needs its own name, not CUBE's\n`) };
  const parsedBerths = berthOptions_parse(options, porter);
  if ('envelope' in parsedBerths) return parsedBerths;
  return { profile, host, porter, ...parsedBerths };
}

/**
 * Checks that the target VM is built, reachable, fits the profile floor and
 * berth limits, and opens the required ports.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param profile - The ChRIS profile.
 * @param host - The public host, or null.
 * @param berths - Whether berths are enabled.
 * @param berthLimits - The berth CPU and memory limits.
 * @returns The VM record, or the refusal envelope.
 */
function deployVm_validate(
  context: ChrisCommandContext,
  name: string,
  profile: ChrisProfile,
  host: string | null,
  berths: boolean,
  berthLimits: BerthLimits,
): { /** Validated VM record. */ record: VmRecord } | { /** Refusal envelope. */ envelope: CommandEnvelope } {
  const record: VmRecord | null = context.vms.record_read(name);
  const spec = context.vms.spec_read(name);
  if (record === null || spec === null || 'error' in spec) return { envelope: envelope_error('', undefined, `chris deploy: ${name}: no such VM (vm new declares one)\n`) };
  if (record.built === undefined) return { envelope: envelope_error('', undefined, `chris deploy: ${name}: not built (vm build ${name})\n`) };
  // Reaching the machine needs its own SSH key: kept in the tenancy, read into this host's cache with the VM.
  if (vmKeyless_is(context.vms, record)) return { envelope: envelope_error('', undefined, `chris deploy: ${name}: ${VM_KEYLESS}\n`) };
  const vmSpec: VmSpec = spec.spec;
  const short: string[] = floor_short(profile, vmSpec);
  if (short.length > 0) return { envelope: envelope_error('', undefined, `chris deploy: ${name} is below the ${profile.name} profile's minimum: ${short.join('; ')}\n`) };
  // A berth's CPUs are a cap on CPUs it shares with CUBE: no more than the machine has; how many berths it holds is memory alone.
  if (berths && berthLimits.cpus > vmSpec.vcpu) return { envelope: envelope_error('', undefined, `chris deploy: --berth-cpus ${berthLimits.cpus}: ${name} has ${vmSpec.vcpu} vCPU\n`) };
  if (berths && berthCapacity_derive({ cpus: vmSpec.vcpu, memoryGib: vmSpec.memory }, profile.floor, { limits: berthLimits, holds: null }) === 0) {
    return { envelope: envelope_error('', undefined, `chris deploy: berths of ${berthLimits.memoryGib} GiB do not fit on ${name} beyond the ${profile.name} profile's minimum (${name} has ${vmSpec.memory} GiB; the profile needs ${profile.floor.memory} GiB)\n`) };
  }
  const portsOk: boolean = vmSpec.open.includes(80) && (host === null || vmSpec.open.includes(443));
  if (!portsOk) return { envelope: envelope_error('', undefined, `chris deploy: ${name} does not open ${host !== null ? '80 and 443' : '80'} (vm new ${name} --open 80,443, then vm build ${name})\n`) };
  return { record };
}

/**
 * Ensures the internal ChRIS, porter, and berth launcher secrets exist on the
 * host for `chris deploy`, asking for or reading the admin password on first deploy.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param options - The options given, by flag.
 * @param porter - The porter hostname, or null.
 * @param berths - Whether berths are enabled.
 * @returns The secrets and the one-time generated password line, or the refusal envelope.
 */
async function deploySecrets_prepare(
  context: ChrisCommandContext,
  name: string,
  options: ReadonlyMap<string, string>,
  porter: string | null,
  berths: boolean,
): Promise<{ /** Prepared secrets. */ secrets: NonNullable<ReturnType<typeof secrets_read>>; /** Generated password line. */ shown: string } | { /** Refusal envelope. */ envelope: CommandEnvelope }> {
  let generated: string | null = null;
  if (secrets_read(context.vms, name) === null) {
    const file: string | undefined = options.get('--admin-password-file');
    const saved: string | null = file === undefined ? savedPassword_find(context, name, undefined, CHRIS_ADMIN) : null;
    const admin = saved !== null ? { password: saved, generated: false } : await adminPassword_get(file);
    if ('error' in admin) return { envelope: envelope_error('', undefined, `chris deploy: ${admin.error}\n`) };
    if (admin.generated) generated = admin.password;
    secrets_ensure(context.vms, name, admin.password);
    savedPassword_forget(context, name, undefined, CHRIS_ADMIN);
  }
  const kept = secrets_read(context.vms, name);
  if (kept === null) return { envelope: envelope_error('', undefined, `chris deploy: ${name}: its secrets could not be saved\n`) };
  const withPorter = porter !== null ? porterSecret_ensure(context.vms, name, kept) : kept;
  const secrets = berths ? launcherSecret_ensure(context.vms, name, withPorter) : withPorter;
  const shown: string = generated !== null ? `${chalk.yellow(`generated admin password for chris (shown only this once): ${generated}`)}\n` : '';
  return { secrets, shown };
}

/**
 * Points the CUBE host and optional porter host at the VM's public IP before
 * starting the deploy job.
 *
 * @param context - The session.
 * @param record - The VM's record.
 * @param host - The public host, or null.
 * @param porter - The porter hostname, or null.
 * @returns The DNS lines printed, or the error message.
 */
async function deployDns_pointAll(
  context: ChrisCommandContext,
  record: VmRecord,
  host: string | null,
  porter: string | null,
): Promise<{ /** DNS lines printed. */ pointed: string } | { /** Error message. */ error: string }> {
  let pointed: string = '';
  const address: string | undefined = record.dataOutputs?.['public_ip'];
  if (host === null || address === undefined) return { pointed };
  for (const each of [host, ...(porter !== null ? [porter] : [])]) {
    const point = await dns_point(context, each, address);
    if ('error' in point) return { error: `${pointed}chris deploy: pointing ${each}: ${point.error}\n` };
    pointed += `${point.line}\n`;
  }
  return { pointed };
}

/**
 * Checks the session tier and asks the operator to confirm a `chris deploy`
 * plan when the plan requires confirmation.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param options - The options given, by flag.
 * @param plan - The derived deploy plan.
 * @returns Null when confirmed, or the refusal/declined envelope.
 */
async function deployConfirm_ask(
  context: ChrisCommandContext,
  name: string,
  options: ReadonlyMap<string, string>,
  plan: ChrisPlan,
): Promise<CommandEnvelope | null> {
  const refused: CommandEnvelope | null = tierRefusal_get('chris deploy');
  if (refused !== null) return refused;
  // A first deploy, or a replay that restarts or changes what runs, asks first, with all of it (a-change-is-a-loop, clause 4);
  // a first deploy's admin password is asked after the yes, so the question says what it is for.
  const passwordNext: boolean = secrets_read(context.vms, name) === null && !options.has('--admin-password-file');
  const question: string = `${chrisPlan_words(name, plan)}${passwordNext ? '; you are asked next for the admin password for chris, hidden (leave it empty to generate one)' : ''}. A NO changes nothing. Continue? [y/N]`;
  if (plan.asks && !(await repl_confirm(question, { purpose: STRATUS_PROMPT_PURPOSES.chrisDeploy, subject: { vm: name } }))) {
    return envelope_ok(`${chalk.gray(`stopped before the deploy; nothing changed (chris deploy ${name} plans and asks again)`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line: `chris deploy ${name}`, kept: 'nothing made or changed' } });
  }
  if (context.builder === null) return envelope_error('', undefined, 'chris deploy: this cloud builds nothing yet\n');
  return null;
}

/**
 * `chris deploy <vm> --profile <profile> …`.
 *
 * @param context - The session.
 * @param name - The VM.
 * @param options - The options given, by flag.
 * @param planOnly - `--plan`: say what the deploy would do and do nothing (a surface draws it as the offer's options, at any tier).
 * @returns The envelope.
 */
async function chrisDeploy_run(context: ChrisCommandContext, name: string, options: ReadonlyMap<string, string>, planOnly: boolean): Promise<CommandEnvelope> {
  const clusterFlag: string | undefined = CLUSTER_ONLY_FLAGS.find((flag: string): boolean => options.has(flag));
  if (clusterFlag !== undefined) return envelope_error('', undefined, `chris deploy: ${clusterFlag}: this option is for clusters; on a VM, --host names CUBE and Caddy gets its certificate\n`);
  const parsed = deployOptions_parse(options);
  if ('envelope' in parsed) return parsed.envelope;
  const { profile, host, porter, berths, berthLimits } = parsed;
  const validated = deployVm_validate(context, name, profile, host, berths, berthLimits);
  if ('envelope' in validated) return validated.envelope;
  const { record } = validated;
  const compute: string = options.get('--compute') ?? name;
  const plan: ChrisPlan = await chrisPlan_read(context, record, { profile: profile.name, compute, host, porter, berths, berthLimits });
  if (planOnly) return envelope_ok(`${chrisPlan_words(name, plan)}\n`, { kind: STRATUS_CHRIS_PLAN_MODEL_KIND, data: { vm: name, ...plan } });
  const stopped: CommandEnvelope | null = await deployConfirm_ask(context, name, options, plan);
  if (stopped !== null) return stopped;
  const preparedSecrets = await deploySecrets_prepare(context, name, options, porter, berths);
  if ('envelope' in preparedSecrets) return preparedSecrets.envelope;
  const { secrets, shown } = preparedSecrets;
  const deps: DeployDeps = deployDeps_make(context, context.builder as CloudBuilder);
  const dns = await deployDns_pointAll(context, record, host, porter);
  if ('error' in dns) return envelope_error('', undefined, dns.error);
  const { pointed } = dns;
  const ran = await job_runFollowed(CHRIS_JOBS.deploy(name), `deploy ChRIS on ${name}`, chrisDeployRun_make({ vm: name, profile, compute, host, porter, berths, berthLimits, secrets }, deps));
  if ('error' in ran) return envelope_error('', undefined, `${shown}${pointed}chris deploy: ${ran.error}\n`);
  const done: VmRecord | null = context.vms.record_read(name);
  const door: string = porter !== null ? `; porter at https://${porter}/${berths ? ', a berth for each person' : ''}` : '';
  return envelope_ok(`${shown}${pointed}${name}: ChRIS ${profile.name} at ${done?.chris?.url ?? '?'}, compute ${compute}${door}; the admin is chris (its password is saved on this host and not shown again)\n`);
}

/**
 * What a deploy would do, with porter's open sessions read from it when a
 * porter restart is among the restarts.
 *
 * @param context - The session.
 * @param record - The VM's record.
 * @param ask - What the deploy is asked to put up.
 * @returns The plan.
 */
async function chrisPlan_read(context: ChrisCommandContext, record: VmRecord, ask: { profile: string; compute: string; host: string | null; porter: string | null; berths: boolean; berthLimits: BerthLimits }): Promise<ChrisPlan> {
  const first: ChrisPlan = chrisPlan_derive(record.chris, ask, null);
  const porterRestarts: boolean = first.restarts.some((one: string): boolean => one.startsWith('porter (') || one.startsWith('CUBE and porter'));
  if (!porterRestarts || record.chris === undefined || context.http_get === undefined) return first;
  const live: ChrisLive = await chrisLive_read(record.chris, null, context.http_get);
  return chrisPlan_derive(record.chris, ask, live.porter?.sessions ?? null);
}

/** `chris user`'s options, by property, and the flag each is. */
const USER_FLAGS: Readonly<Record<string, string>> = { email: '--email', groups: '--groups', passwordFile: '--password-file', on: '--on' };

/** `chris deploy`'s options, by property, and the flag each is. */
const DEPLOY_FLAGS: Readonly<Record<string, string>> = {
  on: '--on', profile: '--profile', compute: '--compute', host: '--host', porter: '--porter', berths: '--berths', berthCpus: '--berth-cpus', berthMemory: '--berth-memory', adminPasswordFile: '--admin-password-file',
  cubeHost: '--cube-host', acmeEmail: '--acme-email', issuer: '--issuer', studies: '--studies',
};

/** The ChRIS a line acts on: the one this stratus deployed, or the VM named. */
const ON_OPTION = { long: 'on', summary: 'The VM running the ChRIS, or for one on a cluster, its name or its cluster\'s; with none, the only one deployed', value: { name: 'vm', kind: 'vm' } } as const;

/** A password read from a file on this host, given on stdin, never kept. */
const PASSWORD_FILE_OPTION = { long: 'password-file', summary: 'Read the password from this file on this host; without it, you are asked', value: { name: 'file', kind: 'hostPath' } } as const;

/** What a `chris` line may hold. */
const CHRIS_GRAMMAR = {
  bare: { summary: 'The state of every ChRIS this stratus deployed' },
  subcommands: {
    status: { summary: 'The state of each ChRIS', operands: [{ name: 'vms', kind: 'vm', optional: true, repeat: true, summary: 'The VMs; none, every one with a ChRIS' }] },
    deploy: {
      summary: 'Put the all-in-one CUBE on a built VM, or the chart on a built cluster, as a task',
      operands: [{ name: 'vm', kind: 'vm', summary: 'The VM; with --on, or naming a cluster, the ChRIS\'s own name' }],
      options: {
        on: { long: 'on', summary: 'The built cluster to put it on (the operand is then the ChRIS\'s name)', value: { name: 'cluster', kind: 'cluster' } },
        profile: { long: 'profile', summary: 'What goes on it', value: { name: 'profile', kind: 'chrisProfile' } },
        compute: { long: 'compute', summary: 'The compute resource registered (default: the VM\'s name)', value: { name: 'name', kind: 'word' } },
        host: { long: 'host', summary: 'CUBE\'s public name; its certificate is obtained once DNS resolves it to the VM\'s address', value: { name: 'name', kind: 'word' } },
        porter: { long: 'porter', summary: 'Porter\'s public name (needs --host): the door to mise beside CUBE', value: { name: 'name', kind: 'word' } },
        berths: { long: 'berths', summary: 'With --porter, a berth for each person\'s session (default on)', value: { name: 'on|off', kind: 'word' } },
        berthCpus: { long: 'berth-cpus', summary: 'The most one berth may use, in CPUs (default 1)', value: { name: 'N', kind: 'word' } },
        berthMemory: { long: 'berth-memory', summary: 'The most one berth may use, in GiB (default 2)', value: { name: 'GiB', kind: 'word' } },
        adminPasswordFile: { long: 'admin-password-file', summary: 'Read chris\'s password from this file on this host; without it, you are asked', value: { name: 'file', kind: 'hostPath' } },
        cubeHost: { long: 'cube-host', summary: 'On a cluster, CUBE\'s public name (one label: a name under its apps domain); kept for redeploys (default cube.apps.<cluster>.<zone>, or the saved value on a redeploy)', value: { name: 'name', kind: 'word' } },
        acmeEmail: { long: 'acme-email', summary: 'On a cluster, a Let\'s Encrypt certificate for CUBE\'s name, for this ACME account; kept for redeploys (default on a redeploy: the saved value)', value: { name: 'address', kind: 'word' } },
        issuer: { long: 'issuer', summary: 'With --acme-email, Let\'s Encrypt staging (a trial) or production (the default, or the saved value on a redeploy)', value: { name: 'staging|production', kind: 'word' } },
        studies: { long: 'studies', summary: 'On a cluster, with a profile that has Orthanc, where its studies go: shared (with CUBE\'s files, the default) or a disk of its own, by its GiB, which can grow and never shrink', value: { name: 'shared|GiB', kind: 'word' } },
        plan: { long: 'plan', summary: 'Say what the deploy would do, and do nothing' },
        yes: YES_OPTION,
      },
    },
    user: {
      summary: 'Make an account on a ChRIS this stratus deployed, change its email or groups, or delete it',
      operands: [
        { name: 'action', kind: 'enum', values: ['add', 'mod', 'rm', 'password'], summary: 'add makes the account; mod changes its email or groups; rm deletes it, and what it owns; password saves, before the account is made, the password add will give it' },
        { name: 'name', kind: 'word', summary: 'The account: 4 to 32 letters, digits or . @ + - _, not beginning with - or @' },
      ],
      options: {
        email: { long: 'email', summary: 'Its email address (add needs one)', value: { name: 'address', kind: 'word' } },
        groups: { long: 'groups', summary: 'Its groups, comma-separated', value: { name: 'group,…', kind: 'word' } },
        passwordFile: { ...PASSWORD_FILE_OPTION, summary: 'With add, read the password from this file on this host; without it, you are asked' },
        on: ON_OPTION,
        forget: { long: 'forget', summary: 'With password, remove the one saved' },
        force: { long: 'force', summary: 'With rm, delete without asking; every refusal still holds' },
        yes: { ...YES_OPTION, summary: 'With add or mod, answer yes to the question, which is printed; a password is still asked' },
      },
    },
    passwd: {
      summary: 'Change an account\'s password on that ChRIS',
      operands: [{ name: 'user', kind: 'word', optional: true, summary: 'The account; none, the admin\'s (chris)' }],
      options: { passwordFile: PASSWORD_FILE_OPTION, on: ON_OPTION, yes: YES_OPTION },
    },
    plugin: {
      summary: 'Register plugins on that ChRIS from a plugin index, using the chell porter runs beside it',
      operands: [
        { name: 'action', kind: 'enum', values: ['sync'], summary: 'sync' },
        { name: 'source', kind: 'word', optional: true, summary: 'The index: owner/repo[@ref], cube:<path> or host:<path> (default FNNDSC/chris-plugins)' },
      ],
      options: {
        ref: { long: 'ref', summary: 'Pin the index at a branch, a tag or a commit', value: { name: 'ref', kind: 'word' } },
        on: { ...ON_OPTION, summary: 'The VM, or the ChRIS on a cluster; with none, the only one deployed' },
        plan: { long: 'plan', summary: 'Read the plan and stop' },
        yes: YES_OPTION,
      },
    },
  },
} as const satisfies CommandGrammar;

/**
 * Runs one `chris` line.
 *
 * @param context - The session.
 * @param args - The line, parsed.
 * @returns The envelope.
 */
async function chrisLine_run(context: ChrisCommandContext, args: CommandArguments<typeof CHRIS_GRAMMAR>): Promise<CommandEnvelope> {
  switch (args.subcommand) {
    case null: return await chrisStatus_run(context, []);
    case 'status': return await chrisStatus_run(context, args.operands.vms);
    case 'deploy': {
      const options: Map<string, string> = flags_map(args.options, DEPLOY_FLAGS);
      return await chrisClusterDeploy_try(context, args.operands.vm, options, args.options.plan) ?? await chrisDeploy_run(context, args.operands.vm, options, args.options.plan);
    }
    case 'user': {
      const options: Map<string, string> = flags_map(args.options, USER_FLAGS);
      if (args.operands.action === 'rm' && args.options.yes) return envelope_error('', undefined, 'chris user rm: --yes: rm takes --force\n');
      if (args.operands.action === 'rm') return await chrisUserRm_run(context, args.operands.name, options, args.options.force);
      if (args.options.force) return envelope_error('', undefined, `chris user ${args.operands.action}: --force: only rm takes it\n`);
      if (args.operands.action === 'password') return await chrisUserPassword_run(context, args.operands.name, options, args.options.forget);
      if (args.options.forget) return envelope_error('', undefined, `chris user ${args.operands.action}: --forget: only password takes it\n`);
      return args.operands.action === 'add' ? await chrisUserAdd_run(context, args.operands.name, options) : await chrisUserMod_run(context, args.operands.name, options);
    }
    case 'passwd': return await chrisPasswd_run(context, args.operands.user, flags_map(args.options, USER_FLAGS));
    case 'plugin': return await chrisPlugin_run(context, args.operands.source, flags_map(args.options, { ref: '--ref', on: '--on' }), args.options.plan);
  }
}

/**
 * `chris`: the declaration, over the session's VMs.
 *
 * @param context - The session.
 * @returns The declaration.
 *
 * @example
 * ```ts
 * commands_register({ declarations: [chrisCommand_make(context)] }, 'backend');
 * ```
 */
export function chrisCommand_make(context: ChrisCommandContext): CommandDeclaration<typeof CHRIS_GRAMMAR> {
  return command_declare({
    name: 'chris',
    grammar: CHRIS_GRAMMAR,
    help: {
      summary: 'Put ChRIS on a built VM or cluster, add, change and delete its users, change their passwords, and fill its plugins',
      category: 'Resources',
      description: CHRIS_DESCRIPTION,
      examples: ['chris deploy store --profile minimal --compute NERC --host cube.chrisproject.org --porter porter.chrisproject.org', 'chris deploy vm-try --profile minimal', 'chris deploy blt --on harbor --profile minimal', 'chris status', 'chris user add jorge --email jorge@example.org --on store', 'chris user rm jorge --on store', 'chris passwd --on store', 'chris passwd jorge --on store', 'chris plugin sync --on store', 'chris plugin sync FNNDSC/chris-plugins --ref 8c9a1f6 --on store --plan'],
    },
    handler: (args): Promise<CommandEnvelope> => chrisLine_run(context, args),
  });
}

/** What `help chris` says of it. */
const CHRIS_DESCRIPTION: string = 'chris deploy puts the all-in-one CUBE on a built VM, over the network\'s bastion and never through cloud-init, as a task (/proc/steps/chris-<vm>-deploy). A profile is data: minimal is CUBE 6.12.0 (production, uvicorn), a Celery worker per class of its queues and its scheduler, Postgres, Dragonfly as its broker and again as its shared cache, NATS and pfcon 6.0.7 in-network beside it running plugins and their data copies through the VM\'s Docker, behind Caddy; a VM below its minimum (2 vCPU, 4 GiB, 50 GB data) is refused, with how far short it is. Everything lands on the data volume (/srv/data/chris), so a rebuilt machine opens the old database. The internal secrets are generated by the first deploy and kept on this host; the admin password for chris is asked once (empty: generated and shown once) or read from --admin-password-file. The compute resource (--compute, default the VM\'s name) is registered, the pfcon left one compute under that name (a lone one under another name renamed, its plugins and jobs kept; an empty one beside it removed), and the deploy checks chris sees the admin API, as plugin uploads need. Without --host, ChRIS answers over plain HTTP on the VM\'s address; with --host, Caddy obtains the certificate once public DNS resolves the name to the VM\'s address, which the deploy waits for (an hour at most; a replay resumes). No profile carries the ChRIS UI: --porter <name> (with --host) adds porter, the door to mise (chell, calypso and ARGUS), beside any profile, built on the VM at every deploy from the latest release on npm (so a deploy restarts it), its sessions logging in to this CUBE by its name; Caddy obtains porter\'s certificate too, its DNS record is set at the registrar like the host\'s, and porter\'s session folders are kept on the data volume. chris deploy <name> --on <cluster> puts a ChRIS of that name on a cluster whose build passed verify (an operand that names no VM but a cluster deploys there under the cluster\'s name): one task (/proc/steps/chris-<name>-deploy) of three phases, deploy (the fnndsc/chris chart by helm, its admin password read from the chart\'s secret and kept with the ChRIS), seed (chrisomatic makes the test user, the compute resource and the smoke plugins) and smoke (the smoke journey); a failure resumes at its phase. Its record and secrets are kept by its name on this host and, when the cloud keeps secrets, in the tenancy (mise-chris-<name>). The chart sets CUBE\'s compute and admin there, so --host, --porter, --compute, the berth options and --admin-password-file are a VM\'s alone. CUBE\'s address there is cube.apps.<cluster>.<zone> unless --cube-host names another (one label names a host under the cluster\'s apps domain), kept with the ChRIS, so a redeploy keeps it and a redeploy with another changes it (leaving out --cube-host, --acme-email or --issuer keeps the saved value, so a script that omits one keeps the record\'s); a name in the cluster\'s own zone gets its A record from stratus, while a name outside it (chrisproject.org, at GoDaddy) gets none: the deploy prints the CNAME to add and checks public DNS for it. --acme-email <address> asks for a Let\'s Encrypt certificate for that name, for that ACME account (never guessed): the deploy installs the cert-manager Operator for Red Hat OpenShift, its staging and production issuers, and the certificate, from --issuer staging for a trial or production (the default), waits until public DNS resolves the name to the cluster\'s address, and points CUBE\'s Route at the certificate; after the rollout it checks the name resolves to the cluster and serves a certificate the router\'s own CA did not sign. --cube-host, --acme-email and --issuer are a cluster\'s alone; a first deploy asks, a replay that changes nothing asks nothing, and one with every phase done runs nothing. With --porter, porter starts each person\'s session in a berth of its own through the berth launcher unless --berths off; --berth-cpus <N> (a positive number, at most two decimals) and --berth-memory <GiB> (at most one decimal) are the most one berth may use, default 1 CPU and 2 GiB, written to the launcher\'s policy; both are refused without berths. A replay that changes them restarts the berth launcher, asked first: running berths keep their limits and sessions until their next start, which needs a fresh login. chris user add makes an account on a ChRIS this stratus deployed: the one --on names, or the only one (more than one and no --on is refused). Every deploy turns CUBE\'s own sign-up off, so the account is made on the VM, in the CUBE container, with CUBE\'s user model (its groups and home folders as a sign-up gives them). --email is needed; the password is asked (empty: generated and shown once) or read from --password-file, given on stdin, and never kept. An existing account with the same email is left unchanged, so a script can replay; with a different email it is refused. chris user rm deletes an account from a ChRIS this stratus deployed, on a VM or on a cluster (--on names the VM, the ChRIS on a cluster, or its cluster): CUBE\'s API deletes none, so it is deleted in the CUBE container (on a cluster, CUBE\'s server pod) with CUBE\'s user model, the program given on stdin. Django\'s delete also removes what the account owns, so the same program first lists, read-only, what would be deleted: its feeds (named, the first ten, and the rest counted), plugin instances, files (its uploads and PACS files among them), folders, group memberships and tokens, and any other row by its model; the list is shown and the operator asked, unless --force, which skips only the question. The admin chris, a superuser, a staff account and a member of CUBE\'s admin group are never deleted, with --force or without, and an account CUBE does not have is refused. chris passwd changes an account\'s password on that ChRIS: the new one typed twice (empty: generated and shown once) or read from --password-file, given on stdin. Without a user it is the admin\'s, chris: CUBE sets chris\'s password from cube.env each time it starts, so the new one is kept on this host, written to cube.env on the VM and set in CUBE, the services that read cube.env are restarted (CUBE is down for about a minute, and the operator is asked first), chris is checked to sign in with it, and it is saved in the tenancy with the VM\'s other secrets. A run stopped anywhere finishes when asked again with the same password. Any other account\'s password is set only in CUBE and never saved. chris plugin sync registers plugins on that ChRIS from the plugin index (FNNDSC/chris-plugins by default, or the source given; --ref pins a branch, tag or commit) with the chell porter runs beside it, so it needs a deploy with --porter whose chell is 5.20.0 or later (an older one is refused, naming the deploy replay that updates it). On the VM, chris\'s password is read from cube.env and exchanged there for a token, which reaches that chell on stdin; it never leaves the VM. The chell reads the plan first: what it would add, what is there already, and what it reports and never touches (newer in CUBE, a different descriptor, an image taken, not in the index, invalid). The question names those counts; a yes applies the plan pinned to the commit it read, one line per plugin in the task\'s log, and nothing in CUBE is removed or changed. With nothing to add it asks nothing, so a script can replay; --plan reads the plan and stops. chris status lists each ChRIS this stratus deployed and, bare, every CUBE found running on a host declared with host new, marked found: read-only, not deployed by stratus, no secret held and no verb offered for it.';
