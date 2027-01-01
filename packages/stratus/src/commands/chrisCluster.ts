/**
 * @file `chris deploy <name> --on <cluster>`: a ChRIS of its own name put on
 * a built cluster (docs/stratus.adoc, d18-split), with the plan, `--plan`,
 * question and tier a VM's deploy has. The operand names the ChRIS; `--on`
 * the cluster. Without `--on`, an operand that names no VM but a cluster (or
 * a ChRIS already on one) deploys there, the ChRIS taking the cluster's name.
 *
 * The run is one task, `chris-<name>-deploy`, of three phases (deploy, seed,
 * smoke); a first deploy asks, a replay that changes nothing resumes where
 * the last run stopped unasked, and one with every phase done says so and
 * runs nothing.
 *
 * Key components:
 * - chrisClusterDeploy_try: the line, when it aims at a cluster.
 * - chrisKept_lines: a ChRIS on a cluster as its record holds it.
 * - ClusterChrisContext: the clusters and ChRIS the session keeps, and how a cluster is reached.
 *
 * Typical usage:
 * ```ts
 * return await chrisClusterDeploy_try(context, name, options, planOnly) ?? await chrisDeploy_run(context, name, options, planOnly);
 * ```
 *
 * Dependencies: the cluster's and the ChRIS's stores, the core's runner and
 * questions, and the run in `chris/clusterRun.ts`.
 */
import { repl_confirm } from '@fnndsc/brasa/core';
import { EMAIL, envelope_error, envelope_ok, LINE_DECLINED_MODEL_KIND, STRATUS_CHRIS_PLAN_MODEL_KIND, STRATUS_PROMPT_PURPOSES, STUDIES_GIB, VM_NAME, type CommandEnvelope, type StudiesPlace } from '@fnndsc/menu';
import chalk from 'chalk';

import { job_runFollowed } from './build.js';
import { ACME_ISSUER_DEFAULT, ACME_ISSUERS, type AcmeAsk, type AcmeIssuer } from '../chris/acme.js';
import { clusterAppsDomain_derive, clusterCubeHost_derive, cubeHostPlace_derive, cubeHostWord_resolve, porterHost_derive } from '../chris/address.js';
import { chrisClusterRun_make, chrisCubeHost_resolve, chrisPorterHost_resolve, chrisPhases_reset, cubeRecord_keep, clusterChrisPlan_derive, type ClusterChrisDeps } from '../chris/clusterRun.js';
import { CHRIS_JOBS } from '../chris/deploy.js';
import { dns_point, nameReach_is, type NameReach } from '../chris/namePoint.js';
import { chrisPlan_words, type ChrisPlan } from '../chris/plan.js';
import { CLUSTER_PROFILES, profilePacs_is } from '../chris/profiles.js';
import { CHRIS_PHASES, chrisOn_list, chrisResume_find, type ChrisPhase, type ChrisRecord, type ChrisStore } from '../chris/store.js';
import type { CloudBuilder } from '../cloud/builder.js';
import { filesHandle_read } from '../cluster/files.js';
import type { ClusterRecord, ClusterStore } from '../cluster/state.js';
import type { BuildDeps } from '../cluster/steps.js';
import { tierRefusal_get } from '../tier.js';
import { stateTone_paint } from '../vfs/look.js';
import type { VmStore } from '../vm/state.js';

/**
 * What a ChRIS on a cluster reads of the session.
 *
 * @example
 * ```ts
 * const held: ClusterChrisContext = { clusters, chris: chrisStore_beside(clusters.root), deps };
 * ```
 */
export interface ClusterChrisContext {
  /** The clusters this daemon built. */
  readonly clusters: ClusterStore;
  /** The ChRIS this daemon deployed, by name. */
  readonly chris: ChrisStore;
  /** The cluster build's deps: how a cluster is reached and ChRIS put on it; null when this cloud builds none. */
  readonly deps: BuildDeps | null;
  /** Shows a cluster again as the host knows it, so a surface watching draws each phase of the ChRIS put on it; absent, nothing is shown. */
  readonly cluster_show?: (cluster: string) => void;
}

/**
 * What the cluster deploy reads of `chris`'s context.
 *
 * @example
 * ```ts
 * const context: ChrisClusterCommandContext = { vms, builder, clusters: held };
 * ```
 */
export interface ChrisClusterCommandContext extends Partial<NameReach> {
  /** The VMs, whose names a ChRIS on a cluster does not take. */
  readonly vms: VmStore;
  /** The cloud, for the tenancy's vault; null when it builds nothing. */
  readonly builder: CloudBuilder | null;
  /** The clusters and ChRIS kept; absent, no cluster is reached. */
  readonly clusters?: ClusterChrisContext;
}

/** The options a VM's deploy has and a cluster's does not: the chart sets CUBE's compute and its admin, and `--cube-host` its address. */
const VM_ONLY_FLAGS: ReadonlyArray<string> = ['--compute', '--host', '--porter', '--berth-cpus', '--berth-memory', '--admin-password-file'];

/** The options a cluster's deploy has and a VM's does not: on a VM, `--host` names CUBE and Caddy obtains its certificate. */
export const CLUSTER_ONLY_FLAGS: ReadonlyArray<string> = ['--cube-host', '--porter-host', '--acme-email', '--issuer', '--studies'];

/** A checked cluster deploy: what it runs over, and what it puts up. */
interface ClusterDeployChecked {
  /** What the run runs over. */
  readonly deps: ClusterChrisDeps;
  /** The profile asked for. */
  readonly profile: string;
  /** The cluster's record. */
  readonly record: ClusterRecord;
  /** CUBE's public host on the cluster. */
  readonly cubeHost: string;
  /** The host people sign in at. */
  readonly porterHost: string;
  /** The trusted certificate asked for, or null: the router's own. */
  readonly acme: AcmeAsk | null;
  /** Where Orthanc keeps its studies, when the profile has one. */
  readonly studies: StudiesPlace;
  /** Whether each person who signs in gets a pod of their own. */
  readonly berths: boolean;
}

/** CUBE's address and porter's as a line asks for them, checked. */
interface CheckedAddress {
  /** CUBE's public host. */
  readonly cubeHost: string;
  /** The host people sign in at. */
  readonly porterHost: string;
  /** The trusted certificate, or null. */
  readonly acme: AcmeAsk | null;
}

/** A refusal, as the checks hand it back. */
interface Refused {
  /** The refusal's envelope. */
  readonly envelope: CommandEnvelope;
}

/** A line's checked options. */
interface CheckedOptions {
  /** The profile asked for. */
  readonly profile: string;
}

/** A checked cluster. */
interface CheckedCluster {
  /** Its record. */
  readonly record: ClusterRecord;
}

/**
 * A refusal, in `chris deploy`'s words.
 *
 * @param why - Why.
 * @returns The refusal.
 */
function refusal_make(why: string): Refused {
  return { envelope: envelope_error('', undefined, `chris deploy: ${why}\n`) };
}

/**
 * The cluster a deploy line aims at, or null for a VM's deploy: `--on`, else
 * the cluster the operand names, else the one a ChRIS of that name stands on,
 * when no VM has the operand's name.
 *
 * @param context - The session.
 * @param name - The operand.
 * @param on - `--on`, when given.
 * @returns The cluster, or null.
 */
function clusterTarget_pick(context: ChrisClusterCommandContext, name: string, on: string | undefined): string | null {
  if (on !== undefined) return on;
  if (context.clusters === undefined || context.vms.record_read(name) !== null) return null;
  if (context.clusters.clusters.record_read(name) !== null) return name;
  const kept: ChrisRecord | null = context.clusters.chris.record_read(name);
  return kept?.target.kind === 'cluster' ? kept.target.name : null;
}

/**
 * Checks the line's name and options for a cluster: a ChRIS's name, no VM's options, a profile.
 *
 * @param name - The ChRIS.
 * @param options - The options given, by flag.
 * @returns The profile, or the refusal.
 */
function clusterOptions_check(name: string, options: ReadonlyMap<string, string>): CheckedOptions | Refused {
  if (!VM_NAME.test(name)) return refusal_make(`${name}: a ChRIS's name is 1 to 32 lowercase letters, digits or -, beginning with a letter`);
  const flag: string | undefined = VM_ONLY_FLAGS.find((one: string): boolean => options.has(one));
  if (flag !== undefined) return refusal_make(`${flag}: this option is for VMs; on a cluster the chart sets CUBE's compute and admin, and --cube-host and --porter-host set its addresses`);
  const profile: string | undefined = options.get('--profile');
  if (profile === undefined || !CLUSTER_PROFILES.includes(profile)) return refusal_make(`--profile ${profile ?? '<profile>'}: one of ${CLUSTER_PROFILES.join(', ')}`);
  return { profile };
}

/**
 * Checks the cluster stands built and verified, and the name is free for a ChRIS on it.
 *
 * @param context - The session.
 * @param held - The clusters and ChRIS kept.
 * @param name - The ChRIS.
 * @param cluster - The cluster.
 * @returns The cluster's record, or the refusal.
 */
function clusterTarget_check(context: ChrisClusterCommandContext, held: ClusterChrisContext, name: string, cluster: string): CheckedCluster | Refused {
  const record: ClusterRecord | null = held.clusters.record_read(cluster);
  if (record === null) return refusal_make(`--on ${cluster}: no such cluster (cluster new ${cluster} declares one)`);
  if (record.gone !== undefined) return refusal_make(`${cluster} was torn down: there is nothing to put ChRIS on`);
  // A record holds only the steps that ran: verify is there once it ran, done once it passed.
  if (!('verify' in record.steps) || record.steps['verify'].state !== 'done') return refusal_make(`${cluster} is not built: its verify has not passed (cluster build ${cluster})`);
  const other: ChrisRecord | undefined = chrisOn_list(held.chris, { kind: 'cluster', name: cluster }).find((one: ChrisRecord): boolean => one.name !== name);
  if (other !== undefined) return refusal_make(`${cluster} already has the ChRIS ${other.name}, and a cluster can have only one`);
  const kept: ChrisRecord | null = held.chris.record_read(name);
  if (kept !== null && (kept.target.kind !== 'cluster' || kept.target.name !== cluster)) return refusal_make(`${name} is on the ${kept.target.kind} ${kept.target.name}, not on ${cluster}`);
  if (context.vms.record_read(name)?.chris !== undefined) return refusal_make(`${name} is the ChRIS on the VM ${name}; a ChRIS on ${cluster} needs its own name`);
  return { record };
}

/**
 * The certificate as the line asks for it: `--acme-email` and `--issuer`
 * over the kept one; none when neither the line nor the record names an account.
 *
 * @param options - The options given, by flag.
 * @param held - The certificate the ChRIS's record keeps, or null.
 * @returns The certificate (null: the router's own), or the refusal.
 */
function clusterAcme_check(options: ReadonlyMap<string, string>, held: AcmeAsk | null): { /** The certificate, or null. */ readonly acme: AcmeAsk | null } | Refused {
  const email: string | undefined = options.get('--acme-email');
  if (email !== undefined && !EMAIL.test(email)) return refusal_make(`--acme-email ${email}: not an email address`);
  const issuer: string | undefined = options.get('--issuer');
  if (issuer !== undefined && !(ACME_ISSUERS as ReadonlyArray<string>).includes(issuer)) return refusal_make(`--issuer ${issuer}: one of ${ACME_ISSUERS.join(', ')}`);
  const account: string | undefined = email ?? held?.email;
  if (account === undefined) return issuer === undefined ? { acme: null } : refusal_make(`--issuer ${issuer} needs --acme-email: the Let's Encrypt account to request the certificate with`);
  return { acme: { email: account, issuer: (issuer as AcmeIssuer | undefined) ?? held?.issuer ?? ACME_ISSUER_DEFAULT } };
}

/**
 * CUBE's address and porter's (`--porter-host`, the same way) as the line asks for them, over what the ChRIS's record
 * keeps: `--cube-host` (a host name, or one label under the cluster's apps
 * domain), else the kept host, else the cluster's `cube.apps`; `--acme-email`
 * and `--issuer` for a trusted certificate, else the kept one, else none.
 *
 * @param options - The options given, by flag.
 * @param kept - The ChRIS's record, or null before its first deploy.
 * @param cluster - The cluster's record.
 * @returns The host and certificate, or the refusal.
 */
function clusterAddress_check(options: ReadonlyMap<string, string>, kept: ChrisRecord | null, cluster: ClusterRecord): CheckedAddress | Refused {
  const word: string | undefined = options.get('--cube-host');
  const appsDomain: string = clusterAppsDomain_derive(cluster);
  const cubeHost: string | null = word === undefined ? chrisCubeHost_resolve(kept, cluster) : cubeHostWord_resolve(word, appsDomain);
  if (cubeHost === null) return refusal_make(`--cube-host ${word ?? ''}: a host name (blt.chrisproject.org), or one label for a host under ${appsDomain}`);
  const porterWord: string | undefined = options.get('--porter-host');
  const porterHost: string | null = porterWord === undefined ? chrisPorterHost_resolve(kept, cluster) : cubeHostWord_resolve(porterWord, appsDomain);
  if (porterHost === null) return refusal_make(`--porter-host ${porterWord ?? ''}: a host name (hub.example.org), or one label for a host under ${appsDomain}`);
  if (cubeHost === porterHost) return refusal_make(`${porterWord === undefined ? `--cube-host ${word ?? cubeHost}` : `--porter-host ${porterWord}`}: CUBE and the sign-in page need different names, and both would be ${cubeHost}`);
  const certificate = clusterAcme_check(options, kept?.acme ?? null);
  if ('envelope' in certificate) return certificate;
  // The router's own certificate names only hosts one label under the apps domain: browsers and the sign-in test refuse it anywhere else.
  if (certificate.acme === null && cubeHostPlace_derive(porterHost, { appsDomain, zone: cluster.baseDomain }) !== 'apps') return refusal_make(`--porter-host ${porterHost} needs --acme-email: the cluster's own certificate does not cover that name, so Let's Encrypt issues one, to this email address`);
  return { cubeHost, porterHost, acme: certificate.acme };
}

/**
 * Where Orthanc keeps its studies, as the line asks for it: `--studies`
 * (`shared`, or a disk of its own by its GiB), else where the ChRIS's record
 * has them, else with CUBE's files. Studies once placed are not moved and
 * their disk only grows: Orthanc's index names each file where it is.
 *
 * @param options - The options given, by flag.
 * @param profile - The profile asked for.
 * @param held - Where the ChRIS's record has them, or undefined.
 * @returns The place, or the refusal.
 */
function clusterStudies_check(options: ReadonlyMap<string, string>, profile: string, held: StudiesPlace | undefined): { /** The place. */ readonly studies: StudiesPlace } | Refused {
  const word: string | undefined = options.get('--studies');
  if (word === undefined) return { studies: held ?? 'shared' };
  if (!profilePacs_is(profile)) return refusal_make(`--studies ${word}: the profile ${profile} has no Orthanc to keep studies`);
  const gib: number = /^\d+$/.test(word) ? Number(word) : 0;
  if (word !== 'shared' && (gib < STUDIES_GIB.least || gib > STUDIES_GIB.most)) return refusal_make(`--studies ${word}: shared (with CUBE's files), or a disk of its own of ${String(STUDIES_GIB.least)} to ${String(STUDIES_GIB.most)} GiB`);
  const asked: StudiesPlace = word === 'shared' ? 'shared' : gib;
  if (held === undefined || held === asked) return { studies: asked };
  if (held === 'shared') return refusal_make(`--studies ${word}: Orthanc's studies are with CUBE's files, and a deploy does not move them`);
  if (asked === 'shared') return refusal_make(`--studies shared: Orthanc's studies are on a ${String(held)} GiB disk of its own, and a deploy does not move them`);
  return asked < held ? refusal_make(`--studies ${word}: the disk of Orthanc's studies has ${String(held)} GiB, and a disk never shrinks`) : { studies: asked };
}

/**
 * Whether each person gets a pod of their own, as the line asks for it:
 * `--berths on` or `off`, else as the ChRIS's record has it, else on. Their
 * files are kept in the shared file store, so a cluster without one has none.
 *
 * @param options - The options given, by flag.
 * @param held - What the ChRIS's record has, or undefined.
 * @param store - Whether the cluster has a shared file store.
 * @returns The answer, or the refusal.
 */
function clusterBerths_check(options: ReadonlyMap<string, string>, held: boolean | undefined, store: boolean): { /** Whether they are on. */ readonly berths: boolean } | Refused {
  const word: string | undefined = options.get('--berths');
  if (word === undefined) return { berths: store && (held ?? true) };
  if (word !== 'on' && word !== 'off') return refusal_make(`--berths ${word}: on or off`);
  if (word === 'on' && !store) return refusal_make('--berths on: berths keep people\'s files in the shared file store, and this cluster has none');
  return { berths: word === 'on' };
}

/**
 * Where people's data goes, as the line asks for it: Orthanc's studies, and a berth's files.
 *
 * @param options - The options given, by flag.
 * @param profile - The profile.
 * @param record - The ChRIS's record, or null.
 * @param store - Whether the cluster has a shared file store.
 * @returns Both, or the refusal.
 */
function clusterKept_check(options: ReadonlyMap<string, string>, profile: string, record: ChrisRecord | null, store: boolean): Pick<ClusterDeployChecked, 'studies' | 'berths'> | Refused {
  const studies = clusterStudies_check(options, profile, record?.studies);
  if ('envelope' in studies) return studies;
  const berths = clusterBerths_check(options, record?.berths, store);
  return 'envelope' in berths ? berths : { ...studies, ...berths };
}

/**
 * Checks a cluster deploy before its plan: the session reaches clusters, the
 * line fits a cluster, the cluster is built and verified.
 *
 * @param context - The session.
 * @param name - The ChRIS.
 * @param cluster - The cluster.
 * @param options - The options given, by flag.
 * @returns What it runs over and puts up, or the refusal.
 */
function clusterDeploy_check(context: ChrisClusterCommandContext, name: string, cluster: string, options: ReadonlyMap<string, string>): ClusterDeployChecked | Refused {
  const held: ClusterChrisContext | undefined = context.clusters;
  const reach = held?.deps?.reach;
  if (held === undefined || held.deps === null || reach === undefined) return refusal_make(`--on ${cluster}: this session cannot reach that cluster`);
  const line = clusterOptions_check(name, options);
  if ('envelope' in line) return line;
  const target = clusterTarget_check(context, held, name, cluster);
  if ('envelope' in target) return target;
  const record: ChrisRecord | null = held.chris.record_read(name);
  const address = clusterAddress_check(options, record, target.record);
  if ('envelope' in address) return address;
  const kept = clusterKept_check(options, line.profile, record, filesHandle_read(target.record) !== undefined);
  if ('envelope' in kept) return kept;
  const deps: ClusterChrisDeps = {
    clusters: held.clusters, chris: held.chris, builder: context.builder, reach,
    ...(held.deps.chris !== undefined ? { work: held.deps.chris } : {}),
    ...(held.deps.host !== undefined ? { host: held.deps.host } : {}),
    ...(held.deps.chrisWaits !== undefined ? { waits: held.deps.chrisWaits } : {}),
  };
  return { deps, profile: line.profile, record: target.record, ...address, ...kept };
}

/**
 * The plan in words, with where a replay resumes.
 *
 * @param line - The line, `chris deploy <name> --on <cluster>`.
 * @param plan - The plan.
 * @param next - The first phase not done, or null.
 * @returns One line.
 */
function clusterPlan_words(line: string, plan: ChrisPlan, next: ChrisPhase | null): string {
  const words: string = chrisPlan_words(line.replace(/^chris deploy /, ''), plan);
  if (plan.first) return words;
  if (plan.asks) return `${words}; ${CHRIS_PHASES.join(', ')} run again`;
  return next === null ? words : `${words}; resumes at ${next}`;
}

/**
 * Writes the ChRIS's record before its run: made on a first deploy; its
 * profile, CUBE's host (kept only when it is not the cluster's own) and the
 * certificate set on every one; its phases set back when the replay changes what runs.
 *
 * @param store - The ChRIS kept.
 * @param name - The ChRIS.
 * @param checked - The cluster, the profile, the host and the certificate asked for.
 * @param plan - The plan accepted.
 */
function chrisRecord_prepare(store: ChrisStore, name: string, checked: ClusterDeployChecked, plan: ChrisPlan): void {
  const asked_write = (record: ChrisRecord): void => {
    record.profile = checked.profile;
    if (profilePacs_is(checked.profile)) record.studies = checked.studies;
    record.berths = checked.berths;
    if (checked.cubeHost === clusterCubeHost_derive(checked.record)) delete record.cubeHost;
    else record.cubeHost = checked.cubeHost;
    if (checked.porterHost === porterHost_derive(clusterAppsDomain_derive(checked.record))) delete record.porterHost;
    else record.porterHost = checked.porterHost;
    if (checked.acme === null) delete record.acme;
    else record.acme = { ...checked.acme };
  };
  if (store.record_read(name) === null) {
    const made: ChrisRecord = { name, created: new Date().toISOString(), target: { kind: 'cluster', name: checked.record.name }, profile: checked.profile, url: null, phases: {} };
    asked_write(made);
    store.create(made);
    return;
  }
  store.record_update(name, asked_write);
  const kept: ChrisRecord | null = store.record_read(name);
  const again: boolean = kept !== null && chrisResume_find(kept) === CHRIS_PHASES[0];
  if ((!plan.first && plan.asks) || again) chrisPhases_reset(store, name);
}

/**
 * Runs the deploy's task and says how it ended.
 *
 * @param checked - What it runs over and puts up.
 * @param name - The ChRIS.
 * @param cluster - The cluster.
 * @param line - The line, for a resume.
 * @param shown - Shows the cluster again, as each phase moves.
 * @returns The envelope.
 */
async function clusterDeploy_follow(checked: ClusterDeployChecked, name: string, cluster: string, line: string, shown: () => void): Promise<CommandEnvelope> {
  const ran = await job_runFollowed(CHRIS_JOBS.deploy(name), `deploy ChRIS ${name} on ${cluster}`, chrisClusterRun_make(name, checked.deps), shown, shown);
  const done: ChrisRecord | null = checked.deps.chris.record_read(name);
  if ('error' in ran) {
    const at: ChrisPhase | null = done === null ? null : chrisResume_find(done);
    return envelope_error('', undefined, `chris deploy: ${ran.error}${at !== null ? ` (${line} resumes at ${at})` : ''}\n`);
  }
  return envelope_ok(`${name}: ChRIS ${checked.profile} on ${cluster} at ${done?.url ?? '?'}; ${CHRIS_PHASES.join(', ')} done; people sign in at ${done?.porter ?? '?'}; the admin is chris (its password is the chart's, saved with the ChRIS and never shown)\n`);
}

/** What pointing a deploy's own names came to. */
interface PointedNames {
  /** What was done, a line a name. */
  readonly lines: string[];
  /** Why it stopped, when a name could not be pointed. */
  readonly error?: string;
}

/**
 * Points the names outside the cluster's zone at it, where this host can: at
 * the registrar, each asked first. Where it cannot, nothing is said here: the
 * deploy's log says the record to add and waits for it.
 *
 * @param context - Public DNS and the registrar.
 * @param checked - The cluster and the names.
 * @returns What was done, or why it stopped.
 */
async function clusterNames_point(context: ChrisClusterCommandContext, checked: ClusterDeployChecked): Promise<PointedNames> {
  const lines: string[] = [];
  if (!nameReach_is(context) || !('appsIp' in checked.record.ids)) return { lines };
  const address: string = checked.record.ids['appsIp'];
  const where = { appsDomain: clusterAppsDomain_derive(checked.record), zone: checked.record.baseDomain };
  for (const host of [checked.porterHost, checked.cubeHost].filter((one: string): boolean => cubeHostPlace_derive(one, where) === 'outside')) {
    const pointed = await dns_point(context, host, address);
    if ('error' in pointed) return { lines, error: `${host}: ${pointed.error}` };
    lines.push(pointed.line);
    if (pointed.registrar !== undefined) cubeRecord_keep(checked.deps.clusters, checked.record.name, { name: host, type: 'A', target: address, written: false, registrar: pointed.registrar, ...(host === checked.porterHost ? { porter: true } : {}) });
  }
  return { lines };
}

/**
 * `chris deploy <name> --on <cluster>`, when the line aims at a cluster.
 *
 * @param context - The session.
 * @param name - The operand: the ChRIS's name.
 * @param options - The options given, by flag (`--on` among them).
 * @param planOnly - `--plan`: say what the deploy would do and do nothing.
 * @returns The envelope, or null when the line is a VM's deploy.
 *
 * @example
 * ```ts
 * const answered = await chrisClusterDeploy_try(context, 'blt', new Map([['--on', 'harbor'], ['--profile', 'minimal']]), false);
 * ```
 */
export async function chrisClusterDeploy_try(context: ChrisClusterCommandContext, name: string, options: ReadonlyMap<string, string>, planOnly: boolean): Promise<CommandEnvelope | null> {
  const cluster: string | null = clusterTarget_pick(context, name, options.get('--on'));
  if (cluster === null) return null;
  const checked = clusterDeploy_check(context, name, cluster, options);
  if ('envelope' in checked) return checked.envelope;
  const line: string = `chris deploy ${name} --on ${cluster}`;
  const kept: ChrisRecord | null = checked.deps.chris.record_read(name);
  const plan: ChrisPlan = clusterChrisPlan_derive(kept, checked.record, { profile: checked.profile, cluster, cubeHost: checked.cubeHost, porterHost: checked.porterHost, acme: checked.acme, studies: checked.studies, berths: checked.berths });
  const next: ChrisPhase | null = kept === null ? CHRIS_PHASES[0] : chrisResume_find(kept);
  const words: string = clusterPlan_words(line, plan, next);
  if (planOnly) return envelope_ok(`${words}\n`, { kind: STRATUS_CHRIS_PLAN_MODEL_KIND, data: { vm: name, target: { kind: 'cluster', name: cluster }, ...plan } });
  if (!plan.asks && next === null) return envelope_ok(`${line}: as deployed, ${CHRIS_PHASES.join(', ')} done; nothing changed\n`);
  const refused: CommandEnvelope | null = tierRefusal_get('chris deploy');
  if (refused !== null) return refused;
  if (plan.asks && !(await repl_confirm(`${words}. A NO changes nothing. Continue? [y/N]`, { purpose: STRATUS_PROMPT_PURPOSES.chrisDeploy, subject: { chris: name, cluster } }))) {
    return envelope_ok(`${chalk.gray(`stopped before the deploy; nothing changed (${line} plans and asks again)`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { line, kept: 'nothing made or changed' } });
  }
  const pointed: PointedNames = await clusterNames_point(context, checked);
  if (pointed.error !== undefined) return envelope_error('', undefined, `chris deploy: ${pointed.error}\n`);
  chrisRecord_prepare(checked.deps.chris, name, checked, plan);
  const ran: CommandEnvelope = await clusterDeploy_follow(checked, name, cluster, line, (): void => { context.clusters?.cluster_show?.(cluster); });
  return pointed.lines.length === 0 ? ran : { ...ran, rendered: `${pointed.lines.join('\n')}\n${ran.rendered}` };
}

/**
 * A ChRIS on a cluster as its record holds it, in the words of a VM's
 * `chris status` header: its name, profile, address and foundation, when it
 * was deployed, then each phase of its deploy and where it stands.
 *
 * @param record - The ChRIS.
 * @returns The lines.
 *
 * @example
 * ```ts
 * chrisKept_lines(record); // ['blt  minimal  https://…  on cluster harbor  deployed …', '  deploy  done      …', …]
 * ```
 */
export function chrisKept_lines(record: ChrisRecord): string[] {
  const chart: string = record.chart !== undefined ? ` (chart ${record.chart})` : '';
  const deployed: string = record.deployed !== undefined ? chalk.gray(`  deployed ${record.deployed}${chart}`) : '';
  const width: number = Math.max(...CHRIS_PHASES.map((phase: ChrisPhase): number => phase.length));
  return [
    `${chalk.bold(record.name)}  ${chalk.cyan(record.profile)}  ${record.url ?? '(no address yet)'}  on ${record.target.kind} ${record.target.name}${deployed}`,
    ...CHRIS_PHASES.map((phase: ChrisPhase): string => {
      const state: string = record.phases[phase]?.state ?? 'not done';
      const note: string = record.phases[phase]?.note ?? '';
      return `  ${phase.padEnd(width)}  ${stateTone_paint(state, state.padEnd(8))}${note === '' ? '' : `  ${chalk.gray(note)}`}`;
    }),
  ];
}
