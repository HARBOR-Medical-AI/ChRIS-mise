/**
 * @file A ChRIS on a cluster (docs/stratus.adoc, d18-split): what
 * `chris deploy <name> --on <cluster>` would do, worked out before it acts,
 * and its run, one task (`/proc/steps/chris-<name>-deploy`) of three phases,
 * deploy, seed and smoke, each recorded in the ChRIS's own record, so a run
 * that fails resumes at the phase that failed.
 *
 * The cluster lends the run its kubeconfig and its address; everything the
 * ChRIS makes is its own: the admin's password the chart made (read from the
 * chart's secret once the deploy is done), the test user's, the router's CA
 * and the smoke journey's virtualenv, under the ChRIS's folder. When the
 * cloud keeps secrets, the record and its secrets go to the tenancy's vault
 * (`mise-chris-<name>`) after each phase.
 *
 * Key components:
 * - chrisCubeHost_resolve: CUBE's host, as the ChRIS's record keeps it or the cluster gives it.
 * - clusterChrisCall_make: what a phase is handed, from the cluster and the ChRIS.
 * - clusterChrisPlan_derive: what a deploy would do, before it acts.
 * - chrisClusterRun_make: the task, phase by phase.
 *
 * Typical usage:
 * ```ts
 * await job_runFollowed(CHRIS_JOBS.deploy('blt'), 'deploy ChRIS blt on harbor', chrisClusterRun_make('blt', deps));
 * ```
 *
 * Dependencies: the cluster's store (kubeconfig, spec, address), the ChRIS's
 * store, ChRIS's work on a cluster (`kube/chris.ts`) and the tenancy's vault.
 */
import { join } from 'node:path';

import type { JobContext, JobRun } from '@fnndsc/brasa/core';
import { BERTH_LIMITS_DEFAULT, type ChrisPart, type StudiesPlace } from '@fnndsc/menu';

import type { AcmeAsk } from './acme.js';
import { clusterAppsDomain_derive, clusterCubeHost_derive, porterHost_derive, tlsIssuer_read, type CubeAddress } from './address.js';
import { chrisKept_write } from './keep.js';
import type { ChrisPlan } from './plan.js';
import { profilePacs_is } from './profiles.js';
import { CHRIS_PHASES, chrisPhaseNext_find, type ChrisPhase, type ChrisRecord, type ChrisStore, type ChrisTask } from './store.js';
import { DeployTasks } from './tasks.js';
import type { BuildCall, CloudBuilder } from '../cloud/builder.js';
import { filesHandle_read, type FilesHandle } from '../cluster/files.js';
import type { ClusterSpec } from '../cluster/spec.js';
import type { ClusterRecord, ClusterStore, CubeRecordKept, StepRecord } from '../cluster/state.js';
import type { VerifyReach } from '../commands/verify.js';
import { berthImage_fetch } from '../kube/berths.js';
import { CHRIS_RELEASE, CHRIS_WAITS, chrisWork_cluster, hostRun_spawn, type ChrisCall, type ChrisWaits, type ChrisWork, type HostRun, type PorterKept } from '../kube/chris.js';
import { ORTHANC_INDEX_GIB } from '../kube/pacs.js';
import { PORTER_STATE_GIB, porterLatest_fetch } from '../kube/porter.js';

/** The admin's password the chart made, under the ChRIS's `auth/`. */
export const CHRIS_ADMIN_FILE: string = 'admin-password';

/**
 * What a ChRIS on a cluster runs over.
 *
 * @example
 * ```ts
 * const deps: ClusterChrisDeps = { clusters, chris, builder, reach, work: fakeChrisWork };
 * ```
 */
export interface ClusterChrisDeps {
  /** The clusters this daemon built: the kubeconfig, the spec, the address. */
  readonly clusters: ClusterStore;
  /** The ChRIS this daemon deployed. */
  readonly chris: ChrisStore;
  /** The cloud, for the tenancy's vault; null when it keeps nothing. */
  readonly builder: CloudBuilder | null;
  /** How the cluster is reached. */
  readonly reach: VerifyReach;
  /** ChRIS on the cluster; the real cluster's unless a test or the fake world hands its own. */
  readonly work?: ChrisWork;
  /** How `helm` and `uv` run on the host. */
  readonly host?: HostRun;
  /** The version of porter to install; npm's latest when absent. */
  readonly porterLatest_read?: () => Promise<string>;
  /** The berth image to run, by digest; the registry's newest when absent. */
  readonly berthImage_read?: () => Promise<string>;
  /** How long the deploy's waits are; `harbor-oci`'s when absent. */
  readonly waits?: ChrisWaits;
}

/**
 * CUBE's public host for a ChRIS on a cluster: the one its record keeps
 * (`--cube-host`), else the cluster's `cube.apps.<cluster>.<zone>`.
 *
 * @param chris - The ChRIS's record, or null before its first deploy.
 * @param cluster - The cluster's record.
 * @returns The host.
 *
 * @example
 * ```ts
 * chrisCubeHost_resolve(store.record_read('blt'), record); // 'blt.chrisproject.org'
 * ```
 */
export function chrisCubeHost_resolve(chris: Pick<ChrisRecord, 'cubeHost'> | null, cluster: Pick<ClusterRecord, 'name' | 'baseDomain'>): string {
  return chris?.cubeHost ?? clusterCubeHost_derive(cluster);
}

/**
 * The host people sign in at on a cluster: the one the ChRIS's record keeps, else the cluster's own.
 *
 * @param chris - The ChRIS's record, or null.
 * @param cluster - The cluster's record.
 * @returns The host.
 *
 * @example
 * ```ts
 * chrisPorterHost_resolve(store.record_read('blt'), record); // 'hub.example.org'
 * ```
 */
export function chrisPorterHost_resolve(chris: Pick<ChrisRecord, 'porterHost'> | null, cluster: Pick<ClusterRecord, 'name' | 'baseDomain'>): string {
  return chris?.porterHost ?? porterHost_derive(clusterAppsDomain_derive(cluster));
}

/**
 * The cluster's addresses as a ChRIS deploy uses them: its apps domain and
 * load balancer, its zone and the cloud's writer there, public DNS, a TLS
 * handshake, and the certificate the ChRIS asks for.
 *
 * @param deps - What the run runs over.
 * @param cluster - The cluster's record.
 * @param chris - The ChRIS's record, or null.
 * @param call - The phase's log and stop, for the cloud's writer.
 * @returns The address.
 */
function cubeAddress_make(deps: ClusterChrisDeps, cluster: ClusterRecord, chris: ChrisRecord | null, call: BuildCall): CubeAddress {
  const builder: CloudBuilder | null = deps.builder;
  const reach: VerifyReach = deps.reach;
  const writer = builder?.record_upsert === undefined ? {} : {
    async record_write(name: string, address: string): Promise<void> {
      await builder.record_upsert?.({ baseDomain: cluster.baseDomain, name, address, compartmentId: cluster.compartmentId ?? '', region: cluster.region }, call);
    },
  };
  return {
    appsDomain: clusterAppsDomain_derive(cluster), zone: cluster.baseDomain, appsIp: cluster.ids['appsIp'] ?? null, acme: chris?.acme ?? null,
    addresses_resolve(name: string): Promise<string[]> { return reach.resolve(name); },
    issuer_read(host: string): Promise<string | null> { return (reach.tlsIssuer_read ?? tlsIssuer_read)(host); },
    record_keep(kept: CubeRecordKept): void { cubeRecord_keep(deps.clusters, cluster.name, kept); },
    record_held(host: string): CubeRecordKept | null { return deps.clusters.record_read(cluster.name)?.cubeRecords?.find((one: CubeRecordKept): boolean => one.name === host) ?? null; },
    ...writer,
  };
}

/**
 * Keeps on the cluster's record the record a ChRIS deploy pointed CUBE's
 * host with, one per host, so the cluster's teardown removes a record
 * stratus wrote and names one the operator added. A redeploy at the same
 * host replaces its entry; one at another host adds one, the old record
 * still standing in DNS.
 *
 * @param clusters - The clusters kept.
 * @param name - The cluster.
 * @param kept - The record.
 *
 * @example
 * ```ts
 * cubeRecord_keep(clusters, 'harbor', { name: 'hub.example.org', type: 'A', target: '192.0.2.7', written: false });
 * ```
 */
export function cubeRecord_keep(clusters: ClusterStore, name: string, kept: CubeRecordKept): void {
  clusters.record_update(name, (record: ClusterRecord): void => {
    const held: CubeRecordKept[] = record.cubeRecords ?? [];
    record.cubeRecords = held.some((one: CubeRecordKept): boolean => one.name === kept.name)
      ? held.map((one: CubeRecordKept): CubeRecordKept => one.name === kept.name ? { ...kept } : one)
      : [...held, { ...kept }];
  });
}

/**
 * What a ChRIS phase is handed on a cluster: the cluster's kubeconfig and
 * address, the ChRIS's own folder and secrets. A secret the ChRIS does not
 * hold yet is read from the cluster's, where a build that deployed ChRIS
 * itself kept it, so a ChRIS taken over from such a build keeps its test user.
 *
 * @param deps - What the run runs over.
 * @param name - The ChRIS.
 * @param cluster - The cluster it stands on.
 * @param call - The phase's log and stop.
 * @returns The call.
 * @throws {Error} When the cluster keeps no kubeconfig or its spec does not read.
 *
 * @example
 * ```ts
 * const call: ChrisCall = clusterChrisCall_make(deps, 'blt', 'harbor', { log, signal });
 * ```
 */
export function clusterChrisCall_make(deps: ClusterChrisDeps, name: string, cluster: string, call: BuildCall): ChrisCall {
  const record: ClusterRecord | null = deps.clusters.record_read(cluster);
  const spec: ClusterSpec | null = deps.clusters.spec_read(cluster)?.spec ?? null;
  const kubeconfig: string | null = deps.clusters.secret_read(cluster, 'kubeconfig');
  if (record === null || spec === null) throw new Error(`${cluster}: no such cluster, or its spec cannot be read`);
  if (kubeconfig === null) throw new Error(`${cluster}: no kubeconfig kept: its build has not run`);
  const files: FilesHandle | undefined = filesHandle_read(record);
  const chris: ChrisRecord | null = deps.chris.record_read(name);
  return {
    kube: deps.reach.kube_make(kubeconfig),
    host: deps.host ?? hostRun_spawn,
    kubeconfigPath: join(deps.clusters.folder_derive(cluster), 'auth', 'kubeconfig'),
    folder: deps.chris.folder_derive(name),
    cubeHost: chrisCubeHost_resolve(chris, record),
    porterHost: chrisPorterHost_resolve(chris, record),
    address: cubeAddress_make(deps, record, chris, call),
    spec,
    profile: chris?.profile ?? 'minimal',
    studies: chris?.studies ?? 'shared',
    release: CHRIS_RELEASE,
    ...(files !== undefined ? { files } : {}),
    waits: deps.waits ?? CHRIS_WAITS,
    secret_read: (file: string): string | null => deps.chris.secret_read(name, file) ?? deps.clusters.secret_read(cluster, file),
    secret_write: (file: string, text: string): void => { deps.chris.secret_write(name, file, text); },
    secret_path: (file: string): string => chrisSecret_path(deps, name, cluster, file),
    tasks: new DeployTasks((tasks: ChrisTask[]): void => { deps.chris.record_update(name, (held: ChrisRecord): void => { held.tasks = tasks; }); }),
    parts_keep: (parts: ChrisPart[]): void => { deps.chris.record_update(name, (held: ChrisRecord): void => { held.parts = parts; }); },
    berths: chris?.berths === true && files !== undefined,
    berthImage_read: (): Promise<string> => (deps.berthImage_read ?? berthImage_fetch)(),
    porterLatest_read: (): Promise<string> => (deps.porterLatest_read ?? porterLatest_fetch)(),
    porter_keep: (porter: PorterKept): void => { deps.chris.record_update(name, (held: ChrisRecord): void => { held.porter = porter.url; held.porterVersion = porter.version; }); },
    log: call.log,
    signal: call.signal,
  };
}

/**
 * A secret's path on the host for a program that reads it there: the
 * ChRIS's, taken from the cluster's when only the cluster holds it.
 *
 * @param deps - What the run runs over.
 * @param name - The ChRIS.
 * @param cluster - The cluster.
 * @param file - The secret's file.
 * @returns The path under the ChRIS's `auth/`.
 */
function chrisSecret_path(deps: ClusterChrisDeps, name: string, cluster: string, file: string): string {
  if (deps.chris.secret_read(name, file) === null) {
    const held: string | null = deps.clusters.secret_read(cluster, file);
    if (held !== null) deps.chris.secret_write(name, file, held);
  }
  return deps.chris.secret_path(name, file);
}

/**
 * What a cluster deploy is asked to put up.
 *
 * @example
 * ```ts
 * const ask: ClusterChrisAsk = { profile: 'minimal', cluster: 'harbor', cubeHost: 'cube.apps.harbor.example.org', porterHost: 'porter.apps.harbor.example.org' };
 * ```
 */
export interface ClusterChrisAsk {
  /** The profile asked for. */
  readonly profile: string;
  /** The cluster it goes on. */
  readonly cluster: string;
  /** CUBE's public host there. */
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

/**
 * A certificate, in the plan's words.
 *
 * @param acme - The certificate asked for, or null for the router's own.
 * @returns Which it is.
 */
function certificate_words(acme: AcmeAsk | null): string {
  return acme === null ? 'the router\'s own certificate' : `a Let's Encrypt ${acme.issuer} certificate (account ${acme.email}) from cert-manager`;
}

/**
 * CUBE's address and certificate, in the plan's words.
 *
 * @param cubeHost - CUBE's host.
 * @param acme - The certificate asked for, or null.
 * @returns `https://<host>/` and where its certificate comes from.
 */
function cubeAddress_words(cubeHost: string, acme: AcmeAsk | null): string {
  return `https://${cubeHost}/ with ${certificate_words(acme)}`;
}

/**
 * What changes of CUBE's address and certificate, against what was deployed.
 *
 * @param deployed - The ChRIS's record.
 * @param cluster - The cluster, for the default host.
 * @param ask - What this deploy is asked to put up.
 * @returns The changes, none when both stay.
 */
function addressChanges_derive(deployed: ChrisRecord, cluster: Pick<ClusterRecord, 'name' | 'baseDomain'>, ask: ClusterChrisAsk): string[] {
  const host: string = chrisCubeHost_resolve(deployed, cluster);
  const acme: AcmeAsk | null = deployed.acme ?? null;
  const same: boolean = host === ask.cubeHost && acme?.email === ask.acme?.email && acme?.issuer === ask.acme?.issuer;
  if (!same && host === ask.cubeHost) return [`CUBE and the sign-in page change from ${certificate_words(acme)} to ${certificate_words(ask.acme)}`];
  return same ? [] : [`CUBE at ${cubeAddress_words(host, acme)} → ${cubeAddress_words(ask.cubeHost, ask.acme)}`];
}

/**
 * What the PACS side is and what of it bills, in the plan's words.
 *
 * @param studies - Where Orthanc keeps its studies.
 * @returns The words.
 */
function pacs_words(studies: StudiesPlace): string {
  const index: string = `its index on a ${String(ORTHANC_INDEX_GIB)} GiB disk`;
  const kept: string = studies === 'shared'
    ? `its studies with CUBE's files and ${index} (the disk is billed as long as it stands)`
    : `its studies on a ${String(studies)} GiB disk and ${index} (both billed as long as they stand)`;
  return `the PACS side: Orthanc, PFDCM and oxidicom, reached from inside the cluster only; Orthanc keeps ${kept}`;
}

/**
 * porter and what of it bills, in the plan's words.
 *
 * @param host - The host people sign in at.
 * @returns The words.
 */
function porter_words(host: string): string {
  return `porter at https://${host}/, the web interface people sign in to with their ChRIS account; it keeps their sessions on a ${String(PORTER_STATE_GIB)} GiB disk (billed as long as it stands)`;
}

/**
 * Berths, in the plan's words.
 *
 * @returns The words.
 */
function berths_words(): string {
  return `a berth for each person who signs in: a pod of their own with a terminal and tools, up to ${String(BERTH_LIMITS_DEFAULT.cpus)} CPU and ${String(BERTH_LIMITS_DEFAULT.memoryGib)} GiB, and a private folder in the shared file store (billed by what is in it)`;
}

/**
 * What changes with the berths.
 *
 * @param deployed - The ChRIS's record.
 * @param ask - What this deploy is asked to put up.
 * @returns The change, none when they stay.
 */
function berthsChange_derive(deployed: ChrisRecord, ask: ClusterChrisAsk): string[] {
  if ((deployed.berths === true) === ask.berths) return [];
  return [ask.berths ? berths_words() : 'berths off: everyone\'s pod stops and sessions have no terminal; the folders are kept'];
}

/**
 * What changes with the profile, with what it does to the PACS side, and with the size of the studies' disk.
 *
 * @param deployed - The ChRIS's record.
 * @param ask - What this deploy is asked to put up.
 * @returns The changes, none when both stay.
 */
function profileChange_derive(deployed: ChrisRecord, ask: ClusterChrisAsk): string[] {
  const from: string = deployed.profile;
  const to: string = ask.profile;
  if (from === to) {
    if (!profilePacs_is(to) || deployed.studies === undefined || deployed.studies === ask.studies) return [];
    return [`the disk of Orthanc's studies ${String(deployed.studies)} → ${String(ask.studies)} GiB (it never shrinks)`];
  }
  const pacs: string[] = profilePacs_is(to) ? [pacs_words(ask.studies)] : profilePacs_is(from) ? ['Orthanc, PFDCM and oxidicom stop; Orthanc\'s studies stay where they are'] : [];
  return [`profile ${from} → ${to}`, ...pacs];
}

/**
 * Where people sign in, when it changes.
 *
 * @param deployed - The ChRIS's record.
 * @param cluster - The cluster, for the default host.
 * @param ask - What this deploy is asked to put up.
 * @returns The change, none when it stays or there was no sign-in page.
 */
function porterMove_derive(deployed: ChrisRecord, cluster: Pick<ClusterRecord, 'name' | 'baseDomain'>, ask: ClusterChrisAsk): string[] {
  const held: string = chrisPorterHost_resolve(deployed, cluster);
  return deployed.porter === undefined || held === ask.porterHost ? [] : [`people sign in at https://${ask.porterHost}/, no longer at https://${held}/`];
}

/**
 * When porter restarts.
 *
 * @param deployed - The ChRIS's record.
 * @param surely - Whether its own settings change, which always restarts it.
 * @returns The words.
 */
function porterRestart_words(deployed: ChrisRecord, surely: boolean): string {
  return `porter${surely ? '' : ` when npm has a newer release than ${deployed.porterVersion ?? 'the one it runs'}`}, which ends the sessions open in it`;
}

/**
 * What a deploy on a cluster would do over what was deployed: a first deploy
 * asks with what it puts up; a replay asks only when the profile, CUBE's
 * address or certificate, or the chart changes, which restarts CUBE; a
 * replay that changes nothing resumes where the last run stopped, unasked.
 *
 * @param deployed - The ChRIS's record, or null for one never deployed.
 * @param cluster - The cluster it goes on, for its default host.
 * @param ask - What this deploy is asked to put up.
 * @returns The plan.
 *
 * @example
 * ```ts
 * const plan: ChrisPlan = clusterChrisPlan_derive(store.record_read('blt'), record, { profile: 'minimal', cluster: 'harbor', cubeHost, porterHost, acme: null, studies: 'shared', berths: true });
 * ```
 */
export function clusterChrisPlan_derive(deployed: ChrisRecord | null, cluster: Pick<ClusterRecord, 'name' | 'baseDomain'>, ask: ClusterChrisAsk): ChrisPlan {
  const chart: string = CHRIS_RELEASE.chartVersion;
  if (deployed?.deployed === undefined) {
    const changes: string[] = [
      `a first deploy on ${ask.cluster}: the fnndsc/chris chart ${chart} (CUBE with its workers and its cache, Postgres, RabbitMQ, NATS and pfcon in project ${CHRIS_RELEASE.namespace}), seeded with the test user ${CHRIS_RELEASE.testUser} and the smoke plugins, then the smoke journey`,
      ...(profilePacs_is(ask.profile) ? [`${pacs_words(ask.studies)}; one test image is sent through them`] : []),
      porter_words(ask.porterHost),
      ...(ask.berths ? [berths_words()] : []),
      `CUBE at ${cubeAddress_words(ask.cubeHost, ask.acme)}`,
    ];
    return { changes, restarts: [], sessions: null, asks: true, first: true };
  }
  const moves: string[] = porterMove_derive(deployed, cluster, ask);
  const changes: string[] = [...(deployed.porter === undefined ? [porter_words(ask.porterHost)] : []), ...berthsChange_derive(deployed, ask), ...profileChange_derive(deployed, ask), ...addressChanges_derive(deployed, cluster, ask), ...moves];
  const restarts: string[] = deployed.chart !== undefined && deployed.chart !== chart ? [`CUBE and its workers (fnndsc/chris ${deployed.chart} → ${chart})`] : [];
  const asks: boolean = changes.length > 0 || restarts.length > 0;
  // Every deploy that runs takes npm's latest porter; whether that is a newer one is known only as it runs.
  if (asks && deployed.porter !== undefined) restarts.push(porterRestart_words(deployed, moves.length > 0 || (deployed.berths === true) !== ask.berths));
  return { changes, restarts, sessions: null, asks, first: false };
}

/**
 * Records a phase's state in the ChRIS's record.
 *
 * @param store - The ChRIS kept.
 * @param name - The ChRIS.
 * @param phase - The phase.
 * @param change - What changed.
 */
function phase_record(store: ChrisStore, name: string, phase: ChrisPhase, change: StepRecord): void {
  store.record_update(name, (record: ChrisRecord): void => { record.phases[phase] = { ...record.phases[phase], ...change }; });
}

/**
 * Every phase set back to not done, so the next run deploys, seeds and smokes again.
 *
 * @param store - The ChRIS kept.
 * @param name - The ChRIS.
 */
export function chrisPhases_reset(store: ChrisStore, name: string): void {
  store.record_update(name, (record: ChrisRecord): void => {
    for (const phase of CHRIS_PHASES) record.phases[phase] = { state: 'not done' };
  });
}

/**
 * The deploy phase: the chart, then the admin's password it made, kept with
 * the ChRIS and never logged, and the address the record carries.
 *
 * @param work - ChRIS on the cluster.
 * @param call - The phase's call.
 * @param deps - What the run runs over.
 * @param name - The ChRIS.
 * @returns The phase's note.
 */
async function deployPhase_run(work: ChrisWork, call: ChrisCall, deps: ClusterChrisDeps, name: string): Promise<string> {
  let note: string;
  try {
    note = await work.deploy(call);
  } catch (error: unknown) {
    call.tasks?.running_end('failed');
    throw error;
  }
  call.tasks?.running_end('done');
  deps.chris.secret_write(name, CHRIS_ADMIN_FILE, `${(await work.adminPassword_read(call)).trim()}\n`);
  deps.chris.record_update(name, (record: ChrisRecord): void => {
    record.url = `https://${call.cubeHost}/api/v1/`;
    record.deployed = new Date().toISOString();
    record.chart = call.release.chartVersion;
  });
  call.log(`saved the admin password with this ChRIS (auth/${CHRIS_ADMIN_FILE})`);
  return note;
}

/**
 * One phase's work.
 *
 * @param phase - The phase.
 * @param work - ChRIS on the cluster.
 * @param call - The phase's call.
 * @param deps - What the run runs over.
 * @param name - The ChRIS.
 * @returns The phase's note.
 */
async function phaseWork_run(phase: ChrisPhase, work: ChrisWork, call: ChrisCall, deps: ClusterChrisDeps, name: string): Promise<string> {
  switch (phase) {
    case 'deploy': return await deployPhase_run(work, call, deps, name);
    case 'seed': return await work.seed(call);
    case 'smoke': return await work.smoke(call);
  }
}

/**
 * Keeps the ChRIS in the tenancy's vault when the cloud keeps secrets; a
 * vault that does not answer is said in the log and stops nothing.
 *
 * @param deps - What the run runs over.
 * @param name - The ChRIS.
 * @param cluster - The cluster, whose region the vault is in.
 * @param context - The task.
 */
async function chrisKeep_try(deps: ClusterChrisDeps, name: string, cluster: string, context: JobContext): Promise<void> {
  const region: string | undefined = deps.clusters.record_read(cluster)?.region;
  if (deps.builder === null || region === undefined) return;
  const log = (line: string): void => { context.log_write(line); };
  try {
    await chrisKept_write(deps.builder, deps.chris, name, region, { log, signal: context.signal });
  } catch (error: unknown) {
    context.log_write(`not saved in the tenancy: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Runs one phase, recording it as it starts and ends.
 *
 * @param deps - What the run runs over.
 * @param name - The ChRIS.
 * @param cluster - The cluster it stands on.
 * @param phase - The phase.
 * @param context - The task.
 * @returns True when the run goes on to the next phase.
 * @throws {Error} When the phase fails, prefixed with its name.
 */
async function phase_run(deps: ClusterChrisDeps, name: string, cluster: string, phase: ChrisPhase, context: JobContext): Promise<boolean> {
  context.data_set('step', phase);
  phase_record(deps.chris, name, phase, { state: 'running', started: new Date().toISOString() });
  context.log_write(`${phase}: started`);
  const log = (line: string): void => { context.log_write(`${phase}: ${line}`); };
  let note: string;
  try {
    const call: ChrisCall = clusterChrisCall_make(deps, name, cluster, { log, signal: context.signal });
    note = await phaseWork_run(phase, deps.work ?? chrisWork_cluster, call, deps, name);
  } catch (error: unknown) {
    const reason: string = error instanceof Error ? error.message : String(error);
    phase_record(deps.chris, name, phase, { state: 'failed', ended: new Date().toISOString(), note: reason });
    throw new Error(`${phase}: ${reason}`);
  }
  if (context.signal.aborted) {
    phase_record(deps.chris, name, phase, { state: 'not done', note: 'stopped when asked' });
    return false;
  }
  phase_record(deps.chris, name, phase, { state: 'done', ended: new Date().toISOString(), note });
  context.log_write(`${phase}: done · ${note}`);
  await chrisKeep_try(deps, name, cluster, context);
  return true;
}

/**
 * The run that deploys a ChRIS on its cluster from its first phase not done.
 *
 * @param name - The ChRIS; its record must exist and name a cluster.
 * @param deps - What the run runs over.
 * @returns The task's work.
 *
 * @example
 * ```ts
 * await job_runFollowed(CHRIS_JOBS.deploy('blt'), 'deploy ChRIS blt on harbor', chrisClusterRun_make('blt', deps));
 * ```
 */
export function chrisClusterRun_make(name: string, deps: ClusterChrisDeps): JobRun {
  return async (context: JobContext): Promise<void> => {
    for (;;) {
      if (context.signal.aborted) return;
      const record: ChrisRecord | null = deps.chris.record_read(name);
      if (record === null || record.target.kind !== 'cluster') throw new Error(`${name}: no ChRIS on a cluster of that name`);
      const phase: ChrisPhase | null = chrisPhaseNext_find(record);
      if (phase === null) { context.log_write('every phase is done'); return; }
      if (!await phase_run(deps, name, record.target.name, phase, context)) return;
    }
  };
}
