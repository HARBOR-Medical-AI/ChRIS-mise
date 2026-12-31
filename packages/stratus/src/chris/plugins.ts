/**
 * @file A ChRIS's plugins, filled from the plugin index by the chell that runs
 * beside it (docs/stratus.adoc, D16; issue #1405).
 *
 * A stratus session holds the stratus backend, which has no `plugin` verb:
 * that verb belongs to a session connected to a CUBE. A VM deployed with a
 * porter runs such a chell, in porter's container, beside its CUBE; so
 * `chris plugin sync --on <vm>` runs `plugin sync` there, as a one-off chell
 * signed in as `chris`. The admin's password is read on the VM, from the
 * environment `cube.env` gives the CUBE container, and exchanged there for a
 * token, which reaches the chell on stdin: it never leaves the VM and never
 * stands on a command line.
 *
 * On a cluster porter's pod carries the same chell. The line runs there with
 * `kubectl exec`, CUBE reached by its service, and the token is asked of
 * CUBE in its own server pod.
 *
 * The sync runs twice. First `plugin sync --plan`, its plan read back in
 * marked lines (the plan's model, field by field, through the chell's own
 * variables), so stratus asks on its own side with the plan's counts; then,
 * on a yes, `plugin sync --yes` pinned to the commit the plan read, its lines
 * streamed into the task's log as each plugin lands.
 *
 * Key components:
 * - PLUGIN_SYNC_LINE: the VM line every run uses; its script comes on stdin.
 * - pluginPlanLine_make / pluginApplyLine_make: what the chell is asked.
 * - pluginVmScript_render / pluginPodScript_render: the script that asks it, on a VM and in a cluster's pod.
 * - pluginRunnerVm_make / pluginRunnerCluster_make: how it is reached there.
 * - pluginSyncPlan_parse / pluginSyncReceipt_parse: what the chell printed, read back.
 * - chrisPluginPlanRun_make / chrisPluginApplyRun_make: the two jobs.
 * - pluginSyncQuestion_words: the question a plan asks.
 *
 * Typical usage:
 * ```ts
 * const read: PluginPlanResult = {};
 * await job_runFollowed(PLUGIN_JOBS.sync(vm), `read the plugin plan on ${vm}`, chrisPluginPlanRun_make(vm, ask, pluginRunnerVm_make(vm, url, deps), read));
 * ```
 *
 * Dependencies: the VM's remote (`sh` on the VM, `docker compose` in the
 * ChRIS folder); porter's image carrying chell 5.20.0 or later; the CUBE
 * container's Python.
 *
 * @module
 */
import type { JobContext, JobRun } from '@fnndsc/brasa/core';
import { ansi_strip, AnsiPlainStream, word_write } from '@fnndsc/menu';

import { clusterChrisCall_make, type ClusterChrisDeps } from './clusterRun.js';
import { CHRIS_DIR } from './compose.js';
import type { DeployDeps } from './deploy.js';
import type { BuildCall } from '../cloud/builder.js';
import { chrisWork_cluster, type ChrisCall, type ChrisWork, type HostResult } from '../kube/chris.js';
import { PORTER_APP } from '../kube/porterInstall.js';
import { shWord_quote } from '../vm/quoting.js';
import { vmRemote_open, type VmRemote } from '../vm/remote.js';

/** The first chell with `plugin sync`. */
export const PLUGIN_SYNC_CHELL_MIN: string = '5.20.0';

/** The line every plugin run uses on the VM; the script it runs comes on stdin. */
export const PLUGIN_SYNC_LINE: string = `cd ${CHRIS_DIR} && sh -s`;

/** What every line the script prints for stratus starts with. */
export const PLUGIN_MARK: string = 'stratus-sync';

/** The script's exit when porter's chell is older than {@link PLUGIN_SYNC_CHELL_MIN}. */
export const EXIT_CHELL_OLD: number = 4;

/** The script's exit when porter's container does not answer. */
export const EXIT_NO_PORTER: number = 3;

/** The script's exit when CUBE gave no token for `chris`. */
export const EXIT_NO_TOKEN: number = 5;

/** A plugin index source word the script may carry: a GitHub `owner/repo[@ref]`, `cube:` or `host:` path. */
export const PLUGIN_SOURCE: RegExp = /^[A-Za-z0-9._/@:+-]+$/;

/** A ref the script may carry: a branch, a tag or a commit. */
export const PLUGIN_REF: RegExp = /^[A-Za-z0-9._/-]+$/;

/** What a sync is asked for. */
export interface PluginSyncAsk {
  /** The index source, as typed; the chell's own default index when absent. */
  readonly source?: string;
  /** The ref, overriding the source's own. */
  readonly ref?: string;
}

/** A plan, as the VM's chell read it. */
export interface PluginPlanRead {
  /** The chell that read it. */
  readonly chell: string;
  /** The index's short name (`chris-plugins @ 8c9a1f6`). */
  readonly label: string;
  /** The source as the chell read it (`FNNDSC/chris-plugins@main`). */
  readonly source: string;
  /** The full commit, when the source names one. */
  readonly commit: string | null;
  /** How many descriptors the index holds. */
  readonly indexed: number;
  /** The compute resources adds are registered on. */
  readonly computes: string[];
  /** Each plugin's group, by name, in the plan's order. */
  readonly entries: ReadonlyArray<{ readonly group: string; readonly name: string }>;
}

/** What applying a plan did, from the chell's summary. */
export interface PluginSyncReceipt {
  readonly added: number;
  readonly skipped: number;
  readonly reported: number;
  readonly failed: number;
  /** Whether a stop ended it before every add was sent. */
  readonly stopped: boolean;
}

/** The groups a plan adds from. */
const ADD_GROUPS: ReadonlyArray<string> = ['add', 'newer'];

/** How many names of one reported group the question names before it counts the rest. */
const NAMES_SHOWN: number = 5;

/**
 * The node program, run in porter's container, that finds the chell porter
 * starts sessions with, in the global packages (a VM's image) or in a folder
 * (a cluster's pod), and says its version; it exits
 * {@link EXIT_CHELL_OLD} when that chell is older than the least that has
 * `plugin sync`.
 *
 * @param modules - The folder of packages porter's is in; the global one when absent.
 * @returns The program, with double quotes only, for a single-quoted shell word.
 */
function chellLocateProgram_render(modules?: string): string {
  return [
    'const path = require("path");',
    modules === undefined ? 'const root = require("child_process").execSync("npm root -g").toString().trim();' : `const root = ${JSON.stringify(modules)};`,
    'const entry = require.resolve("@fnndsc/chell", { paths: [path.join(root, "@fnndsc/porter")] });',
    'const version = require(path.join(path.dirname(path.dirname(entry)), "package.json")).version;',
    'const at = (v) => v.split(".").map((part) => parseInt(part, 10) || 0);',
    `const [a, b] = [at(version), at("${PLUGIN_SYNC_CHELL_MIN}")];`,
    'const old = a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2];',
    'console.log(version + " " + entry);',
    `process.exit(old ? ${EXIT_CHELL_OLD} : 0);`,
  ].join(' ');
}

/**
 * The Python program, run in the CUBE container, that exchanges the admin's
 * password (from the environment `cube.env` gives it) for `chris`'s token.
 *
 * @returns The program, with double quotes only, for a single-quoted shell word.
 */
function tokenProgram_render(): string {
  return [
    'import json, os, urllib.request',
    'body = json.dumps({"username": "chris", "password": os.environ["CHRIS_SUPERUSER_PASSWORD"]}).encode()',
    'request = urllib.request.Request("http://127.0.0.1:8000/api/v1/auth-token/", data=body, headers={"Content-Type": "application/json"})',
    'print(json.load(urllib.request.urlopen(request))["token"])',
  ].join('\n');
}

/**
 * The chell line that reads a plan: `plugin sync … --plan` held in a
 * variable, then its fields printed one marked line each. A field the plan
 * leaves empty prints no line, which the parse reads as empty.
 *
 * @param ask - The source and ref.
 * @returns The line.
 */
function planLine_render(ask: PluginSyncAsk): string {
  // The source and the ref are values in a mise-shell line; the rest of it is that line's grammar.
  const sync: string = ['plugin', 'sync', ...(ask.source !== undefined ? [word_write(ask.source)] : []), ...(ask.ref !== undefined ? ['--ref', word_write(ask.ref)] : []), '--plan'].join(' ');
  const fields: string[] = ['indexed', 'label', 'source', 'commit', 'computes', 'entries.group', 'entries.name'];
  return [`P=$(${sync})`, ...fields.map((field: string): string => `echo ${PLUGIN_MARK} ${field} \${P.${field}}`)].join('; ');
}

/**
 * The chell line that applies a plan, pinned to the commit it read.
 *
 * @param plan - The plan read.
 * @returns The line.
 */
function applyLine_render(plan: PluginPlanRead): string {
  return ['plugin', 'sync', word_write(plan.source), ...(plan.commit !== null ? ['--ref', word_write(plan.commit)] : []), '--yes'].join(' ');
}

/**
 * One thing asked of porter's chell: a plan read, or a plan applied.
 *
 * @example
 * ```ts
 * const line: PluginLine = pluginPlanLine_make({ source: 'FNNDSC/chris-plugins' });
 * ```
 */
export interface PluginLine {
  /** A plan or an apply. */
  readonly kind: 'plan' | 'apply';
  /** The chell line. */
  readonly line: string;
  /** What the script's first line carries, so a fake can answer it. */
  readonly carried: PluginSyncAsk;
}

/**
 * The line that reads a plan.
 *
 * @param ask - The source and ref.
 * @returns The line.
 *
 * @example
 * ```ts
 * pluginPlanLine_make({ ref: 'v1' }).kind; // 'plan'
 * ```
 */
export function pluginPlanLine_make(ask: PluginSyncAsk): PluginLine {
  return { kind: 'plan', line: planLine_render(ask), carried: ask };
}

/**
 * The line that applies a plan, pinned to the commit it read.
 *
 * @param plan - The plan read.
 * @returns The line.
 *
 * @example
 * ```ts
 * pluginApplyLine_make(plan).kind; // 'apply'
 * ```
 */
export function pluginApplyLine_make(plan: PluginPlanRead): PluginLine {
  return { kind: 'apply', line: applyLine_render(plan), carried: { source: plan.source, ...(plan.commit !== null ? { ref: plan.commit } : {}) } };
}

/** Runs the chell with a token on its stdin, in a home of its own that goes when it ends: `$1` the chell, `$2` the line, `$3` the target. */
const CHELL_RUN: string = 'H=$(mktemp -d) && export HOME="$H" XDG_CONFIG_HOME="$H/config" XDG_STATE_HOME="$H/state" XDG_CACHE_HOME="$H/cache" XDG_RUNTIME_DIR="$H/run" && mkdir -p -m 700 "$XDG_RUNTIME_DIR" && node "$1" --no-door --auth-token-stdin -c "$2" "$3"; rc=$?; rm -rf "$H"; exit $rc';

/**
 * The script's first line, carrying what was asked.
 *
 * @param asked - The line.
 * @returns A comment, to the shell.
 */
function scriptHead_render(asked: PluginLine): string {
  return `# ${PLUGIN_MARK} ${asked.kind} ${Buffer.from(JSON.stringify(asked.carried), 'utf-8').toString('base64')}`;
}

/**
 * The script a plugin run sends to the VM's `sh`: find porter's chell (and
 * refuse one too old), take `chris`'s token from CUBE on the VM, and run the
 * chell line with the token on its stdin, in a home of its own that goes
 * when it ends. Its first line carries the ask, so a fake VM can answer it.
 *
 * @param asked - The line.
 * @param url - CUBE's URL, as porter's sessions reach it.
 * @returns The script.
 *
 * @example
 * ```ts
 * pluginVmScript_render(pluginPlanLine_make({}), 'https://cube.example.org/api/v1/');
 * ```
 */
export function pluginVmScript_render(asked: PluginLine, url: string): string {
  return [
    scriptHead_render(asked),
    `cd ${CHRIS_DIR} || exit 1`,
    `found=$(docker compose exec -T porter node -e ${shWord_quote(chellLocateProgram_render())}); located=$?`,
    `[ -n "$found" ] || { echo "${PLUGIN_MARK} no-porter"; exit ${EXIT_NO_PORTER}; }`,
    'set -- $found',
    `echo "${PLUGIN_MARK} chell $1"`,
    `[ "$located" -eq 0 ] || exit ${EXIT_CHELL_OLD}`,
    'CHELL=$2',
    `TOKEN=$(docker compose exec -T chris python -c ${shWord_quote(tokenProgram_render())}) && [ -n "$TOKEN" ] || { echo "${PLUGIN_MARK} no-token"; exit ${EXIT_NO_TOKEN}; }`,
    `printf '%s\\n' "$TOKEN" | docker compose exec -T porter sh -c ${shWord_quote(CHELL_RUN)} sh "$CHELL" ${shWord_quote(asked.line)} ${shWord_quote(`chris@${url}`)}`,
    '',
  ].join('\n');
}

/** What CUBE's answer to {@link clusterTokenProgram_render} starts with. */
export const TOKEN_MARK: string = 'stratus-token';

/**
 * The Python program, run in CUBE's server pod with Django set up, that
 * prints `chris`'s token, making it if CUBE has none. It asks CUBE itself
 * and no password, so one changed since the deploy does not stop a sync.
 *
 * @returns The program.
 *
 * @example
 * ```ts
 * await program_run(clusterTokenProgram_render()); // stdout: 'stratus-token …'
 * ```
 */
export function clusterTokenProgram_render(): string {
  return [
    'from django.contrib.auth import get_user_model',
    'from rest_framework.authtoken.models import Token',
    `print("${TOKEN_MARK} " + Token.objects.get_or_create(user=get_user_model().objects.get(username="chris"))[0].key)`,
    '',
  ].join('\n');
}

/**
 * The script a plugin run sends to `sh` in porter's pod on a cluster: find
 * porter's chell there and run the line with the token on its stdin. The
 * script itself comes on stdin, so the token stands on no command line.
 *
 * @param asked - The line.
 * @param url - CUBE's URL inside the cluster.
 * @param token - `chris`'s token.
 * @returns The script.
 *
 * @example
 * ```ts
 * pluginPodScript_render(pluginPlanLine_make({}), 'http://chris-server.chris.svc:8000/api/v1/', token);
 * ```
 */
export function pluginPodScript_render(asked: PluginLine, url: string, token: string): string {
  return [
    scriptHead_render(asked),
    // The shell reads this script from stdin: nothing it starts may read it too.
    `found=$(node -e ${shWord_quote(chellLocateProgram_render(`${PORTER_APP}/node_modules`))} </dev/null); located=$?`,
    `[ -n "$found" ] || { echo "${PLUGIN_MARK} no-porter"; exit ${EXIT_NO_PORTER}; }`,
    'set -- $found',
    `echo "${PLUGIN_MARK} chell $1"`,
    `[ "$located" -eq 0 ] || exit ${String(EXIT_CHELL_OLD)}`,
    `printf '%s\\n' ${shWord_quote(token)} | sh -c ${shWord_quote(CHELL_RUN)} sh "$2" ${shWord_quote(asked.line)} ${shWord_quote(`chris@${url}`)}`,
    '',
  ].join('\n');
}

/**
 * Runs one line in porter's chell, wherever it stands.
 *
 * @example
 * ```ts
 * const answer: HostResult = await chell_run(pluginPlanLine_make({}));
 * ```
 */
export type PluginLineRun = (asked: PluginLine, watch?: (chunk: string) => void) => Promise<HostResult>;

/**
 * Reaches porter's chell for a job: given the job's log and stop.
 *
 * @example
 * ```ts
 * const maker: PluginRunnerMaker = pluginRunnerVm_make('store', url, deps);
 * ```
 */
export type PluginRunnerMaker = (call: BuildCall) => Promise<PluginLineRun>;

/**
 * porter's chell on a VM: `docker compose exec`, over the bastion.
 *
 * @param vm - The VM.
 * @param url - CUBE's URL, as porter's sessions reach it.
 * @param deps - What it runs over (the deploy's).
 * @returns The runner's maker.
 *
 * @example
 * ```ts
 * pluginRunnerVm_make('store', 'https://cube.example.org/api/v1/', deps);
 * ```
 */
export function pluginRunnerVm_make(vm: string, url: string, deps: DeployDeps): PluginRunnerMaker {
  return async (call: BuildCall): Promise<PluginLineRun> => {
    const remote: VmRemote = await remote_open(vm, deps, call);
    return (asked: PluginLine, watch?: (chunk: string) => void): Promise<HostResult> => remote.run(PLUGIN_SYNC_LINE, pluginVmScript_render(asked, url), watch);
  };
}

/**
 * porter's chell on a cluster: `kubectl exec` in porter's pod, which reaches
 * CUBE by its service.
 *
 * @param deps - What a cluster's ChRIS runs over.
 * @param name - The ChRIS.
 * @param cluster - The cluster it stands on.
 * @returns The runner's maker.
 *
 * @example
 * ```ts
 * pluginRunnerCluster_make(deps, 'blt', 'harbor');
 * ```
 */
export function pluginRunnerCluster_make(deps: ClusterChrisDeps, name: string, cluster: string): PluginRunnerMaker {
  return (call: BuildCall): Promise<PluginLineRun> => {
    const work: ChrisWork = deps.work ?? chrisWork_cluster;
    const chrisCall: ChrisCall = clusterChrisCall_make(deps, name, cluster, call);
    const { namespace, release } = chrisCall.release;
    return Promise.resolve(async (asked: PluginLine, watch?: (chunk: string) => void): Promise<HostResult> => {
      const said: HostResult = await work.cubePython_run(chrisCall, clusterTokenProgram_render());
      const token: string | undefined = said.stdout.split('\n').find((line: string): boolean => line.startsWith(`${TOKEN_MARK} `))?.slice(TOKEN_MARK.length + 1).trim();
      // What CUBE printed may hold the token: only its error channel is passed on.
      if (said.code !== 0 || token === undefined || token === '') return { code: EXIT_NO_TOKEN, stdout: `${PLUGIN_MARK} no-token\n`, stderr: said.stderr };
      return work.porterShell_run(chrisCall, pluginPodScript_render(asked, `http://${release}-server.${namespace}.svc:8000/api/v1/`, token), watch);
    });
  };
}

/**
 * The marked lines a run printed, by field: the words after the field.
 *
 * @param stdout - What the run printed.
 * @returns Each field's value.
 */
function marks_read(stdout: string): Map<string, string> {
  const marks: Map<string, string> = new Map();
  for (const line of ansi_strip(stdout).split('\n')) {
    if (!line.startsWith(`${PLUGIN_MARK} `)) continue;
    const rest: string = line.slice(PLUGIN_MARK.length + 1);
    const space: number = rest.indexOf(' ');
    marks.set(space < 0 ? rest : rest.slice(0, space), space < 0 ? '' : rest.slice(space + 1).trim());
  }
  return marks;
}

/**
 * The chell version a run printed, when it printed one.
 *
 * @param stdout - What the run printed.
 * @returns The version, or null.
 */
export function pluginChell_parse(stdout: string): string | null {
  return marks_read(stdout).get('chell') ?? null;
}

/**
 * A plan, from what its run printed.
 *
 * @param stdout - What the run printed.
 * @returns The plan, or null when the chell printed none (the plan failed).
 */
export function pluginSyncPlan_parse(stdout: string): PluginPlanRead | null {
  const marks: Map<string, string> = marks_read(stdout);
  const indexed: string | undefined = marks.get('indexed');
  const label: string | undefined = marks.get('label');
  const source: string | undefined = marks.get('source');
  if (indexed === undefined || label === undefined || source === undefined || !/^\d+$/.test(indexed)) return null;
  const words = (field: string): string[] => (marks.get(field) ?? '').split(/\s+/).filter((word: string): boolean => word !== '');
  const groups: string[] = words('entries.group');
  const names: string[] = words('entries.name');
  if (groups.length !== names.length) return null;
  return {
    chell: marks.get('chell') ?? '?',
    label,
    source,
    commit: marks.get('commit') ?? null,
    indexed: Number(indexed),
    computes: words('computes'),
    entries: groups.map((group: string, at: number): { group: string; name: string } => ({ group, name: names[at] as string })),
  };
}

/**
 * What applying did, from the chell's summary line.
 *
 * @param stdout - What the run printed.
 * @returns The receipt, or null when no summary was printed.
 */
export function pluginSyncReceipt_parse(stdout: string): PluginSyncReceipt | null {
  const line: string | undefined = ansi_strip(stdout).split('\n').reverse().find((each: string): boolean => /\d+ added, \d+ skipped, \d+ reported, \d+ failed\./.test(each));
  if (line === undefined) return null;
  const found: RegExpExecArray = /(\d+) added, (\d+) skipped, (\d+) reported, (\d+) failed\./.exec(line) as RegExpExecArray;
  return { added: Number(found[1]), skipped: Number(found[2]), reported: Number(found[3]), failed: Number(found[4]), stopped: line.trimStart().startsWith('Stopped:') };
}

/**
 * How many a plan adds.
 *
 * @param plan - The plan.
 * @returns The adds: plugins not in CUBE, and newer versions of ones that are.
 */
export function pluginPlanAdds_count(plan: PluginPlanRead): number {
  return plan.entries.filter((entry): boolean => ADD_GROUPS.includes(entry.group)).length;
}

/**
 * The reported entries, in words: each group with its names, a few named
 * and the rest counted.
 *
 * @param plan - The plan.
 * @returns `invalid: pl-s3path; drift: pl-a, pl-b`, or empty when none is reported.
 */
function reported_words(plan: PluginPlanRead): string {
  const byGroup: Map<string, string[]> = new Map();
  for (const entry of plan.entries) {
    if (ADD_GROUPS.includes(entry.group) || entry.group === 'skip') continue;
    byGroup.set(entry.group, [...(byGroup.get(entry.group) ?? []), entry.name]);
  }
  return [...byGroup.entries()].map(([group, names]: [string, string[]]): string => {
    const shown: string = names.slice(0, NAMES_SHOWN).join(', ');
    return `${group}: ${shown}${names.length > NAMES_SHOWN ? ` and ${names.length - NAMES_SHOWN} more` : ''}`;
  }).join('; ');
}

/**
 * What stands besides the adds: how many are there already, and the
 * reported ones by group.
 *
 * @param plan - The plan.
 * @returns `174 already there, 1 reported (invalid: pl-s3path)`.
 */
export function pluginPlanStanding_words(plan: PluginPlanRead): string {
  const adds: number = pluginPlanAdds_count(plan);
  const skipped: number = plan.entries.filter((entry): boolean => entry.group === 'skip').length;
  const reportedCount: number = plan.entries.length - adds - skipped;
  return `${skipped} already there, ${reportedCount === 0 ? '0 reported' : `${reportedCount} reported (${reported_words(plan)})`}`;
}

/**
 * The question a plan asks, with its counts.
 *
 * @param vm - The VM.
 * @param plan - The plan.
 * @returns The question.
 */
export function pluginSyncQuestion_words(vm: string, plan: PluginPlanRead): string {
  return `chris plugin sync ${vm}: adds ${pluginPlanAdds_count(plan)} from ${plan.label} on ${plan.computes.join(', ') || 'its computes'}, ${pluginPlanStanding_words(plan)}. Nothing is removed or changed. Continue? [y/N]`;
}

/** The plugin job's id. */
export const PLUGIN_JOBS = { sync: (chris: string): string => `chris-${chris}-plugin-sync` } as const;

/** Where the plan job leaves what it read. */
export interface PluginPlanResult {
  plan?: PluginPlanRead;
  /** The VM's chell, when it is too old to sync. */
  old?: string;
}

/** Where the apply job leaves what it did. */
export interface PluginApplyResult {
  receipt?: PluginSyncReceipt;
}

/**
 * Opens the VM for a job.
 *
 * @param vm - The VM.
 * @param deps - What it runs over.
 * @param call - The job's log and stop.
 * @returns The remote.
 */
async function remote_open(vm: string, deps: DeployDeps, call: BuildCall): Promise<VmRemote> {
  return await (deps.remote_open ?? ((name: string, inner: BuildCall): Promise<VmRemote> => vmRemote_open(name, { store: deps.store, nets: deps.nets, builder: deps.builder }, inner)))(vm, call);
}

/**
 * Why a run failed, in a line.
 *
 * @param where - Where the ChRIS stands, in words.
 * @param answer - What the run answered.
 * @returns The reason.
 */
function failure_words(where: string, answer: HostResult): string {
  const marks: Map<string, string> = marks_read(answer.stdout);
  if (marks.has('no-porter')) return `${where}: porter does not answer (chris status)`;
  if (marks.has('no-token')) return `${where}: CUBE gave no token for its admin, chris (on a VM, chris passwd sets the password again)`;
  const said: string = ansi_strip(answer.stderr || answer.stdout).trim().split('\n').filter((line: string): boolean => !line.startsWith(`${PLUGIN_MARK} `)).slice(-3).join(' / ');
  return `${where}: plugin sync exit ${answer.code}${said !== '' ? `: ${said}` : ''}`;
}

/**
 * The job that reads a sync's plan.
 *
 * @param where - Where the ChRIS stands, in words.
 * @param ask - The source and ref.
 * @param runner - How porter's chell is reached.
 * @param result - Given the plan, or the too-old chell.
 * @returns The job's work.
 */
export function chrisPluginPlanRun_make(where: string, ask: PluginSyncAsk, runner: PluginRunnerMaker, result: PluginPlanResult): JobRun {
  return async (context: JobContext): Promise<void> => {
    const call: BuildCall = { log: (line: string): void => context.log_write(line), signal: context.signal };
    const chell_run: PluginLineRun = await runner(call);
    context.log_write(`reading the plugin plan on ${where} with porter's chell`);
    const answer: HostResult = await chell_run(pluginPlanLine_make(ask));
    const chell: string | null = pluginChell_parse(answer.stdout);
    if (answer.code === EXIT_CHELL_OLD && chell !== null) { result.old = chell; context.log_write(`porter's chell on ${where} is ${chell}`); return; }
    const plan: PluginPlanRead | null = pluginSyncPlan_parse(answer.stdout);
    if (plan === null) throw new Error(failure_words(where, answer));
    result.plan = plan;
    context.log_write(`${plan.label}: ${pluginPlanAdds_count(plan)} to add (planned by chell ${plan.chell})`);
  };
}

/**
 * The job that applies a plan, its lines streamed into the log as
 * each plugin lands.
 *
 * @param where - Where the ChRIS stands, in words.
 * @param plan - The plan read, whose commit pins the apply.
 * @param runner - How porter's chell is reached.
 * @param result - Given the receipt.
 * @returns The job's work.
 */
export function chrisPluginApplyRun_make(where: string, plan: PluginPlanRead, runner: PluginRunnerMaker, result: PluginApplyResult): JobRun {
  return async (context: JobContext): Promise<void> => {
    const call: BuildCall = { log: (line: string): void => context.log_write(line), signal: context.signal };
    const chell_run: PluginLineRun = await runner(call);
    context.log_write(`syncing plugins on ${where} from ${plan.label}${plan.commit !== null ? ` (${plan.commit})` : ''}`);
    // One stream for the run's output: a colour code cut across two chunks is read whole, never as words.
    const plain: AnsiPlainStream = new AnsiPlainStream();
    let pending: string = '';
    const watch = (chunk: string): void => {
      pending += plain.chunk_push(chunk);
      const lines: string[] = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) if (/^(added|failed)\s/.test(line.trim())) context.log_write(line.trim());
    };
    const answer: HostResult = await chell_run(pluginApplyLine_make(plan), watch);
    const receipt: PluginSyncReceipt | null = pluginSyncReceipt_parse(answer.stdout);
    if (receipt === null && context.signal.aborted) throw new Error(`stopped; plugins already added on ${where} stay, and a replay adds only what is still missing`);
    if (receipt === null) throw new Error(failure_words(where, answer));
    result.receipt = receipt;
    context.log_write(`${receipt.added} added, ${receipt.skipped} skipped, ${receipt.reported} reported, ${receipt.failed} failed${receipt.stopped ? ' (stopped)' : ''}`);
  };
}
