/**
 * @file The stratus backend: the descriptor a session over a cloud runs with.
 *
 * One backend for every cloud (docs/stratus.adoc, D1): its id is `stratus`,
 * its filesystem is the tenancy tree over whichever driver it was given, its
 * identity the cloud user at the tenancy, its home `/home/<user>` on the
 * daemon's host (the person's scripts and the host's records: its VMs,
 * clusters, ChRIS and the hosts it did not build). Every row is a
 * folder or a file (D5). Its prompt is the
 * wire's ChRIS-shaped context filled with what a substrate session has, plus
 * the backend-neutral segments of D9 (`prompt.ts`) a surface draws in order.
 *
 * Key components:
 * - `stratusBackend_make`: the backend, over the driver and the stores it is given.
 * - `structuralPaths_list`: the paths a session enters without a lookup.
 * - `keptStores_settle`: folds each record's older file into its `state.json`, once, at daemon start.
 *
 * Typical usage:
 * ```ts
 * const { backend } = stratusBackend_make(options);
 * ```
 *
 * Dependencies: brasa's `Backend`, fond's dispatcher, the cloud driver and builder, and the host's stores.
 *
 * @module
 */
import { commands_register, FileReadRefusal, type Backend, type JobRecord, type JobRun, type PromptLastCommand } from '@fnndsc/brasa/core';
import { VFSDispatcher, type PathStanding, type VfsOutcome } from '@fnndsc/fond';
import { ansi_strip, type PromptContext } from '@fnndsc/menu';

import { AnswerCache } from './cache.js';
import { httpGet_default } from './chris/live.js';
import { publicAddresses_resolve, publicNameservers_get, urlStatus_get } from './chris/outside.js';
import { CHRIS_PROFILES, CLUSTER_PROFILES } from './chris/profiles.js';
import { goDaddy_make } from './chris/registrar.js';
import { savedPasswords_beside } from './chris/savedPasswords.js';
import { chrisStore_beside, type ChrisRecord, type ChrisStore } from './chris/store.js';
import type { CloudBuilder } from './cloud/builder.js';
import type { CloudDriver } from './cloud/driver.js';
import { clusterExpectSubject_make } from './cluster/expect.js';
import { shippedManifests_read } from './cluster/manifests.js';
import { familyShape_find } from './cluster/sizing.js';
import { ClusterStore, clustersRoot_derive, clustersRoot_settle } from './cluster/state.js';
import { BUILD_WAITS, buildRun_make, STEPS_SOURCE, type BuildDeps } from './cluster/steps.js';
import type { ShownCluster } from './cluster/view.js';
import { clusterState_show } from './commands/build.js';
import { CAPACITY_CACHE_LIFE_MS } from './commands/capacity.js';
import { chrisHeader_line } from './commands/chris.js';
import type { ChrisCommandContext } from './commands/chris.js';
import { chrisKept_lines } from './commands/chrisCluster.js';
import { clusterRecord_lines, stratusCommands_make } from './commands/cluster.js';
import { stratusKinds_make } from './commands/declared.js';
import { hostCubes_read, hostRecord_lines, type HostCommandContext } from './commands/host.js';
import { lineStatusProviders_make } from './commands/lineStatus.js';
import { verifyReach_default, type VerifyReach } from './commands/verify.js';
import { vmStatus_lines } from './commands/vm.js';
import { hostReach_default, hostRecordSummary_make, type HostReach } from './host/probe.js';
import { hostStore_beside, type DeclaredHost, type HostStore } from './host/state.js';
import type { InstallerAccountKeeper } from './installer/account.js';
import type { Installer } from './installer/installer.js';
import { keptFolders_settle, type KeptFolders, type NamedRecord, type SettleReport } from './kept/specStore.js';
import type { ChrisWork } from './kube/chris.js';
import { clientCidr_read } from './net/address.js';
import { NetStore, netsRoot_derive } from './net/state.js';
import { stratusSegments_build } from './prompt.js';
import { ScriptLibrary } from './scripts/library.js';
import { HOME_PREFIX, StratusSession, configDir_default } from './session.js';
import { ClusterTree } from './vfs/clusters.js';
import { HomeProvider, HOME_SCRIPTS, type HomeShelf } from './vfs/home.js';
import { stratusListingLook } from './vfs/look.js';
import { KIND_FOLDERS } from './vfs/resources.js';
import { ScriptsProvider, SCRIPTS_PREFIX } from './vfs/scripts.js';
import { READ_ONLY_REASON, TenancyProvider } from './vfs/tenancy.js';
import { VmStore, vmsRoot_derive } from './vm/state.js';
import type { VmRecord } from './vm/state.js';

/** How the backend is made. */
export interface StratusBackendOptions {
  /** The cloud. */
  readonly driver: CloudDriver;
  /** The region the session works in; the credential's home region when absent. */
  readonly region?: string;
  /** Where the working directory is kept. */
  readonly configDir?: string;
  /** How long the tree keeps a cloud answer, in milliseconds. */
  readonly cacheLifeMs?: number;
  /** Where the clusters this daemon builds are kept; `$XDG_STATE_HOME/stratus/clusters` when absent. */
  readonly store?: ClusterStore;
  /** Where the networks this daemon builds are kept; `$XDG_STATE_HOME/stratus/nets` when absent. */
  readonly nets?: NetStore;
  /** Where the VMs this daemon builds are kept; `$XDG_STATE_HOME/stratus/vms` when absent. */
  readonly vms?: VmStore;
  /** The library of scripts; one over the configuration directory when absent. */
  readonly library?: ScriptLibrary;
  /** This host's public address as a /32, for a network's bastion; asked of an address echo when absent. */
  readonly clientCidr_read?: () => Promise<string>;
  /** The cloud's build half; absent, this cloud cannot build, adopt or plan, and the verbs say so. With no installer beside it, it adopts and plans but does not build. */
  readonly builder?: CloudBuilder;
  /** The installer the build's steps call. */
  readonly installer?: Installer;
  /** Where the installer's account is kept, so `cluster build` can ask for it when it is missing. */
  readonly account?: InstallerAccountKeeper;
  /** The DNS zone a new cluster's names live under when `cluster new` is not told. */
  readonly baseDomain?: string;
  /** How `cluster verify` reaches a cluster; the network when absent. */
  readonly verifyReach?: VerifyReach;
  /** The build's waits, `harbor-oci`'s when absent. */
  readonly waits?: Pick<BuildDeps, 'pollMs' | 'hostsWaitMs' | 'installWaitMs' | 'verifyWaitMs' | 'chrisWaits'>;
  /** ChRIS on a cluster; the real cluster's, with `helm` and `uv` on the host, when absent. */
  readonly chris?: ChrisWork;
  /** How ChRIS on a VM is reached: the VM, its API, public DNS and the registrar; the network's when absent. */
  readonly chrisReach?: Pick<ChrisCommandContext, 'remote_open' | 'http_get' | 'resolve' | 'nameservers_get' | 'registrar' | 'status_get' | 'tickMs'>;
  /** Where the hosts declared here are kept; `stratus/hosts` beside the clusters when absent. */
  readonly hosts?: HostStore;
  /** How declared hosts are reached; ssh, the local engine's socket and HTTP when absent. */
  readonly hostReach?: HostReach;
}

/** The backend and the pieces a host may reach into. */
export interface StratusBackend {
  readonly backend: Backend;
  readonly session: StratusSession;
  readonly tenancy: TenancyProvider;
  readonly clusters: ClusterTree;
  readonly store: ClusterStore;
  readonly nets: NetStore;
  /** Where the VMs this daemon builds are kept. */
  readonly vms: VmStore;
  /** Where the hosts declared here are kept. */
  readonly hosts: HostStore;
}

/**
 * The paths a session enters without a lookup: the mount, the library, the
 * home and its `scripts/`, and once the tenancy is known, the tenancy,
 * `regions`, `clusters` and its kind folders.
 *
 * @param session - The session.
 * @returns The structural paths.
 *
 * @example
 * ```ts
 * structuralPaths_list(session); // ['/', '/net', '/net/oci', '/scripts', '/home', '/home/rudolph', '/home/rudolph/scripts', …]
 * ```
 */
export function structuralPaths_list(session: StratusSession): string[] {
  const paths: string[] = ['/', '/net', session.mount, SCRIPTS_PREFIX, HOME_PREFIX, session.homePath, `${session.homePath}/${HOME_SCRIPTS}`];
  if (session.identity === null) return paths;
  const tenancy: string = session.tenancyPath;
  return [...paths, tenancy, `${tenancy}/regions`, `${tenancy}/clusters`, ...KIND_FOLDERS.map((kind: string): string => `${tenancy}/${kind}`)];
}

/**
 * The build's deps: the cloud's build half and the installer, with the
 * waits, the reach and ChRIS on a cluster. A cloud with neither cannot build yet.
 *
 * @param options - The backend's options.
 * @param store - Where the clusters are kept.
 * @returns The deps, or null when the cloud cannot build.
 */
function buildDeps_make(options: StratusBackendOptions, store: ClusterStore): BuildDeps | null {
  return options.builder !== undefined && options.installer !== undefined
    ? {
      store, builder: options.builder, installer: options.installer, zones: 3, version: '4.22', ...(options.waits ?? BUILD_WAITS),
      reach: options.verifyReach ?? verifyReach_default(),
      ...(options.chris !== undefined ? { chris: options.chris } : {}),
      shape_find: async (region: string, family: string): Promise<string | null> => familyShape_find(await options.driver.shapes_list(region), family)?.name ?? null,
    }
    : null;
}

/**
 * The backend's file face over the dispatcher: one file's bytes for `play`
 * and a surface, where a path stands when its read failed, and a write; the
 * tree is read-only but for /scripts/mine (the home's `scripts/`), so a write
 * elsewhere is refused.
 *
 * @param dispatcher - The tree's mounts.
 * @returns The read, the standing and the write.
 */
function backendFiles_make(dispatcher: VFSDispatcher): NonNullable<Backend['files']> {
  return {
    read: async (path: string): Promise<Buffer> => {
      const bytes: VfsOutcome<Buffer> = await dispatcher.readBinary(path);
      if (!bytes.ok) throw new FileReadRefusal(path, bytes.errno === 'ENOENT' ? 404 : 403, bytes.reason ?? bytes.errno);
      return bytes.value;
    },
    // Where a path stands when a read of it failed: outside every mount (a
    // checkout on this host), proved absent by the mount that owns it (the
    // library, and the home, which holds no checkout), or unknown, which is
    // every failed read of the tenancy.
    standing: (path: string): Promise<PathStanding> => dispatcher.path_standing(path),
    write: async (path: string, bytes: Buffer): Promise<void> => {
      const written: VfsOutcome = await dispatcher.write(path, bytes);
      if (!written.ok) throw new Error(`cannot write ${path}: ${written.reason ?? (written.errno === 'EROFS' ? READ_ONLY_REASON : written.errno)}`);
    },
  };
}

/**
 * The backend's prompt: the wire's ChRIS-shaped context filled with what a
 * substrate session has, and the backend-neutral segments.
 *
 * @param session - The session.
 * @returns The prompt's reader.
 */
function backendPrompt_make(session: StratusSession): NonNullable<Backend['prompt']> {
  return async (last?: PromptLastCommand): Promise<PromptContext> => {
    const cwd: string = session.cwd_get() ?? (await session.home_get());
    return {
      user: (await session.user_get()) ?? 'disconnected',
      uri: session.identity?.tenancy ?? '',
      cwd,
      home: await session.home_get(),
      pacsserver: null,
      physicalMode: false,
      lastExitCode: last?.lastExitCode ?? 0,
      lastCommandDurationMs: last?.lastCommandDurationMs ?? 0,
      segments: stratusSegments_build(session, cwd),
    };
  };
}

/**
 * A record's lines as a file's text: the status verb's words, without their colours.
 *
 * @param lines - The lines, as the verb paints them.
 * @returns The text, one line each.
 */
function recordText_make(lines: ReadonlyArray<string>): string {
  return `${ansi_strip(lines.join('\n'))}\n`;
}

/**
 * One record's text, or null when its record does not read: a record that
 * does not read is left out of the home, never quoted.
 *
 * @param read - Reads the record and draws its lines; null when none is kept.
 * @returns The text, or null.
 */
function recordText_read(read: () => ReadonlyArray<string> | null): string | null {
  try {
    const lines: ReadonlyArray<string> | null = read();
    return lines === null ? null : recordText_make(lines);
  } catch {
    // Deliberate absorption: a record that does not read is refused by its own store, never shown half.
    return null;
  }
}

/**
 * The VM a deployed ChRIS stands on, by the VM's name, as `chris status` names it.
 *
 * @param vms - The VMs.
 * @returns The VMs with a ChRIS on them, by name.
 */
function vmChris_list(vms: VmStore): string[] {
  return vms.names_list().filter((name: string): boolean => {
    try {
      return vms.record_read(name)?.chris !== undefined;
    } catch {
      // Deliberate absorption: a VM whose record does not read holds no ChRIS the home can show.
      return false;
    }
  });
}

/**
 * The home's folders of the host's records: `vms/`, `clusters/`, `chris/`
 * and `hosts/`, each record's file the record half of its status verb's
 * block, drawn by the verb's own renderer.
 *
 * @param vms - The VMs kept.
 * @param clusters - The clusters kept.
 * @param chris - The ChRIS kept by name (those on a cluster); a VM's ChRIS is in its record.
 * @param hosts - The hosts declared here.
 * @returns The folders, in listing order.
 */
function homeShelves_make(vms: VmStore, clusters: ClusterTree, chris: ChrisStore, hosts: HostStore): HomeShelf[] {
  const vmLines_read = (name: string): string[] | null => {
    const record: VmRecord | null = vms.record_read(name);
    if (record === null) return null;
    const read = vms.spec_read(name);
    return vmStatus_lines(vms, record, read !== null && 'spec' in read ? read.spec : null);
  };
  const chrisLines_read = (name: string): string[] | null => {
    const kept: ChrisRecord | null = chris.names_list().includes(name) ? chris.record_read(name) : null;
    if (kept !== null) return chrisKept_lines(kept);
    const onVm: VmRecord['chris'] = vms.record_read(name)?.chris;
    return onVm === undefined ? null : [chrisHeader_line(name, onVm)];
  };
  const clusterLines_read = (name: string): string[] | null => {
    const cluster: ShownCluster | null = clusters.cluster_read(name);
    return cluster === null ? null : clusterRecord_lines(cluster);
  };
  const hostLines_read = (name: string): string[] | null => {
    const host: DeclaredHost | null = hosts.host_read(name);
    return host === null ? null : hostRecord_lines(hostRecordSummary_make(host));
  };
  return [
    { name: 'chris', verb: 'chris deploy', names_list: (): string[] => [...new Set([...chris.names_list(), ...vmChris_list(vms)])], text_read: (name: string): string | null => recordText_read((): string[] | null => chrisLines_read(name)) },
    { name: 'clusters', verb: 'cluster', names_list: (): string[] => clusters.clusters_read().map((cluster: ShownCluster): string => cluster.name), text_read: (name: string): string | null => recordText_read((): string[] | null => clusterLines_read(name)) },
    { name: 'hosts', verb: 'host', names_list: (): string[] => hosts.names_list(), text_read: (name: string): string | null => recordText_read((): string[] | null => hostLines_read(name)) },
    { name: 'vms', verb: 'vm', names_list: (): string[] => vms.names_list(), text_read: (name: string): string | null => recordText_read((): string[] | null => vmLines_read(name)) },
  ];
}

/**
 * Names why a store did not settle: the system's code, never what it held.
 *
 * @param error - What settling threw.
 * @returns The code, or `an error`.
 */
function settleFault_name(error: unknown): string {
  const code: unknown = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  return typeof code === 'string' ? code : 'an error';
}

/**
 * Folds each kept folder's legacy `spec.yaml` into its `state.json`, once, at
 * daemon start (one way); a folder it leaves as it was is said on the
 * daemon's error stream, by name and why. Called by the daemon, never by the
 * backend's construction: a backend made over stores a caller chose never
 * touches this host's. A store whose root cannot be settled is said and the
 * others settle on; nothing here throws.
 *
 * @param stores - The stores this daemon keeps.
 *
 * @example
 * ```ts
 * keptStores_settle([made.store, made.nets, made.vms]);
 * ```
 */
export function keptStores_settle(stores: ReadonlyArray<KeptFolders<NamedRecord>>): void {
  for (const store of stores) {
    let reports: SettleReport[];
    try {
      reports = keptFolders_settle(store);
    } catch (error: unknown) {
      process.stderr.write(`stratus: ${store.root}: not settled (${settleFault_name(error)})\n`);
      continue;
    }
    for (const report of reports) {
      if (report.outcome !== 'folded' && report.outcome !== 'cleared') process.stderr.write(`stratus: ${store.root}/${report.folder}: ${report.detail}\n`);
    }
  }
}

/**
 * The command context `stratusCommands_make` takes, built from the backend's
 * options and stores.
 *
 * @param options - The backend's options.
 * @param session - The session.
 * @param clusters - The cluster tree.
 * @param store - Where the clusters are kept.
 * @param nets - Where the networks are kept.
 * @param vms - Where the VMs are kept.
 * @param library - The script library.
 * @param deps - The cluster build's deps, or null.
 * @param host - The hosts declared here and how they are reached.
 * @returns The command context.
 */
function commandContext_make(
  options: StratusBackendOptions,
  session: StratusSession,
  clusters: ClusterTree,
  store: ClusterStore,
  nets: NetStore,
  vms: VmStore,
  library: ScriptLibrary,
  deps: BuildDeps | null,
  host: HostCommandContext,
): Parameters<typeof stratusCommands_make>[0] {
  const region = (): string | null => session.region;
  const clustersPath = (): string => `${session.tenancyPath}/clusters`;
  const builder = options.builder ?? null;
  const build: NonNullable<Parameters<typeof stratusCommands_make>[0]['build']> = {
    clusters, store, driver: options.driver, region, deps, clustersPath, builder, baseDomain: options.baseDomain ?? null,
    ...(options.account !== undefined ? { account: options.account } : {}),
    ...(options.verifyReach !== undefined ? { verifyReach: options.verifyReach } : {}),
  };
  const chris = chrisStore_beside(store.root);
  const reached = options.chrisReach?.remote_open !== undefined ? { remote_open: options.chrisReach.remote_open } : {};
  return {
    clusters, driver: options.driver, region, clustersPath,
    df: { vms, nets, builder, driver: options.driver, clusters: store, chris, reach: deps?.reach ?? options.verifyReach ?? null, ...reached },
    cache: new AnswerCache(CAPACITY_CACHE_LIFE_MS),
    net: { store: nets, driver: options.driver, builder, region, clientCidr_read: options.clientCidr_read ?? ((): Promise<string> => clientCidr_read()) },
    vm: { store: vms, nets, driver: options.driver, builder, region, ...reached },
    chris: {
      vms, nets, builder, passwords: savedPasswords_beside(store.root),
      // The ChRIS kept by name stand beside the clusters (`stratus/chris` by `stratus/clusters`).
      clusters: { clusters: store, chris, deps, cluster_show: (name: string): void => { clusterState_show(build, name); } },
      hostCubes_read: (): ReturnType<typeof hostCubes_read> => hostCubes_read(host),
      ...(options.chrisReach ?? { resolve: publicAddresses_resolve, nameservers_get: publicNameservers_get, registrar: goDaddy_make(), status_get: urlStatus_get, http_get: httpGet_default }),
    },
    scripts: { library },
    host,
    build,
  };
}

/**
 * Makes the stratus backend over a driver.
 *
 * @param options - The driver and the session's settings.
 * @returns The backend, ready for `engine_create`, with its session and tree.
 */
export function stratusBackend_make(options: StratusBackendOptions): StratusBackend {
  const session: StratusSession = new StratusSession({ driver: options.driver, region: options.region, configDir: options.configDir });
  const store: ClusterStore = options.store ?? new ClusterStore(clustersRoot_derive());
  if (options.store === undefined) clustersRoot_settle(store.root);
  // The steps run over the cloud's build half and the installer; a cloud with neither cannot build yet.
  const deps: BuildDeps | null = buildDeps_make(options, store);
  const clusters: ClusterTree = new ClusterTree({
    store,
    owner: (): string => session.identity?.user ?? 'disconnected',
    now: (): Date => new Date(),
  });
  const tenancy: TenancyProvider = new TenancyProvider({ driver: options.driver, cache: new AnswerCache(options.cacheLifeMs), region: (): string | null => session.region, clusters });
  const nets: NetStore = options.nets ?? new NetStore(netsRoot_derive());
  const vms: VmStore = options.vms ?? new VmStore(vmsRoot_derive());
  const library: ScriptLibrary = options.library ?? new ScriptLibrary(options.configDir ?? configDir_default());
  // The hosts stratus did not build stand beside the clusters (`stratus/hosts` by `stratus/clusters`).
  const hosts: HostStore = options.hosts ?? hostStore_beside(store.root);
  const host: HostCommandContext = { hosts, reach: options.hostReach ?? hostReach_default(hosts) };
  commands_register(stratusCommands_make(commandContext_make(options, session, clusters, store, nets, vms, library, deps, host)), 'backend');
  const dispatcher: VFSDispatcher = new VFSDispatcher();
  dispatcher.provider_register(tenancy);
  // The library of scripts, beside the tenancy: `play` and the script screen read one path.
  const scripts: ScriptsProvider = new ScriptsProvider(library, (): string => session.identity?.user ?? 'disconnected');
  dispatcher.provider_register(scripts);
  // The home, on this host: the person's scripts (the library's own folder) and the host's records, read-only.
  dispatcher.provider_register(new HomeProvider({
    home_get: (): string => session.homeName,
    scripts,
    shelves: homeShelves_make(vms, clusters, chrisStore_beside(store.root), hosts),
    manifests: shippedManifests_read(),
    owner_get: (): string => session.homeName,
    clock_read: (): Date => new Date(),
  }));
  const backend: Backend = {
    id: 'stratus',
    session,
    // What stratus's commands name beside the core's kinds: each completes from what the session keeps.
    argumentKinds: stratusKinds_make({
      clusters: (): string[] => clusters.clusters_read().map((cluster): string => cluster.name),
      vms: (): string[] => vms.names_list(),
      nets: (): string[] => nets.names_list(),
      profiles: (): string[] => [...new Set([...Object.keys(CHRIS_PROFILES), ...CLUSTER_PROFILES])],
      hostNames_list: (): string[] => hosts.names_list(),
    }),
    vfs: {
      dispatcher,
      // The tenancy and its fixed folders are entered without asking once
      // the session knows its tenancy (docs/stratus.adoc, D4).
      get structural(): ReadonlyArray<string> {
        return structuralPaths_list(session);
      },
    },
    // One file's bytes for `play` and a surface; the tree is read-only but for /scripts/mine (~/scripts), so a write elsewhere is refused.
    files: backendFiles_make(dispatcher),
    completion: { rootWords: ['net'] },
    // A cluster's build runs as a task; one left running when the daemon stopped goes on from its first step not done.
    jobs: [{
      id: STEPS_SOURCE,
      label: 'build steps',
      resume: (record: JobRecord): JobRun | null => deps === null || typeof record.data['cluster'] !== 'string'
        ? null
        : buildRun_make(record.data['cluster'], typeof record.data['through'] === 'string' ? record.data['through'] : undefined, deps),
    }],
    listingLook: stratusListingLook,
    // What a tenant's manifest can claim about its cluster (`expect cluster …`).
    expectSubjects: [clusterExpectSubject_make({ store, driver: options.driver, now: (): Date => new Date() })],
    // Where a script's lines stand, for `play --status` (D17), from the kept records alone.
    lineStatuses: lineStatusProviders_make({ nets, vms, clusters: store, chris: chrisStore_beside(store.root), passwords: savedPasswords_beside(store.root) }),
    prompt: backendPrompt_make(session),
  };
  return { backend, session, tenancy, clusters, store, nets, vms, hosts };
}
