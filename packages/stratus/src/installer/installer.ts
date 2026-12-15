/**
 * @file The installer driver: what turns machines into a cluster, the same on
 * every cloud (docs/stratus.adoc, D3). Red Hat's Assisted Installer is the
 * first; a hub's Hive or a Cluster API provider would be another.
 *
 * The build's steps call it for the cluster record, the discovery image,
 * the platform manifests, the hosts as they register, the install, and the
 * kubeconfig at the end. Every call is a request and an answer; a wait is
 * the step's own polling, so a step can be picked up again after a restart
 * from the ids it recorded.
 *
 * @module
 */
import { z } from 'zod';

import { json_read } from '../read.js';

/** The installer's handles on a cluster. */
export interface InstallerIds {
  readonly clusterId: string;
  /** The discovery image's environment, which the hosts register with. */
  readonly infraEnvId: string;
}

/** One machine as the installer sees it. */
export interface InstallerHost {
  /** The installer's id for it. */
  id: string;
  /** Its name (the instance's). */
  name: string;
  /** The availability domain it runs in, when the installer says. */
  zone: string;
  /** Its role, once assigned. */
  role: 'master' | 'worker' | 'auto';
  /** When it registered, ISO 8601. */
  registered: string;
  /** Whether the installer's checks on it pass (Assisted: status `known`). */
  ready: boolean;
  /** A day-2 host written to disk and joined to the installed cluster (Assisted: `added-to-existing-cluster`). */
  joined?: boolean;
  /** Why a host's install failed, when it did (Assisted: status `error` or `cancelled`). */
  failed?: string;
}

/**
 * A day-2 cluster at the installer: the installed cluster imported, to add hosts to.
 *
 * @example
 * const imported: DayTwoImport = { clusterId: 'day2-1', version: '4.22.3' };
 */
export interface DayTwoImport {
  /** The day-2 cluster's id. */
  readonly clusterId: string;
  /** The OpenShift version the installed cluster runs, which the day-2 image is made at. */
  readonly version: string;
}

/**
 * The installed cluster, as it is imported: its name and zone, which make its API's DNS name.
 *
 * @example
 * const request: DayTwoImportRequest = { name: 'solo', baseDomain: 'oci.example.org' };
 */
export interface DayTwoImportRequest {
  /** The cluster's name. */
  readonly name: string;
  /** The DNS zone its names live under. */
  readonly baseDomain: string;
}

/**
 * A day-2 cluster's infra-env, as it is made.
 *
 * @example
 * const request: DayTwoEnvRequest = { clusterId: 'day2-1', name: 'solo', version: '4.22.3' };
 */
export interface DayTwoEnvRequest {
  /** The day-2 cluster. */
  readonly clusterId: string;
  /** The cluster's name, which the infra-env is named after. */
  readonly name: string;
  /** The OpenShift version its image is made at. */
  readonly version: string;
}

/** How far the install has come. */
export interface InstallStatus {
  /** `ready` is waiting to be started; the rest as named. */
  state: 'pending' | 'ready' | 'installing' | 'installed' | 'error';
  percent: number;
  /** The installer's own words on where it is. */
  note: string;
}

/** A platform manifest the cloud asks the installer to apply (OCI: its cloud controller and CSI driver). */
export interface PlatformManifest {
  name: string;
  content: string;
}

/**
 * Reads the platform manifests a cluster keeps on this host, whole: one that
 * does not read refuses them all, so none is sent short.
 *
 * @param text - The kept file's text.
 * @param what - What it is, for the refusal (`trial: manifests.json`).
 * @returns The manifests.
 * @throws {ReadRefusal} When they do not read.
 *
 * @example
 * ```ts
 * const manifests: PlatformManifest[] = platformManifests_read(text, `${name}: manifests.json`);
 * ```
 */
export function platformManifests_read(text: string, what: string): PlatformManifest[] {
  return json_read(text, z.array(z.object({ name: z.string(), content: z.string() })), what);
}

/** The cluster's administrator sign-in, kept on the host only. */
export interface InstallerCredentials {
  username: string;
  password: string;
  consoleUrl: string;
}

/**
 * What a new cluster is made with at the installer.
 *
 * @example
 * const request: ClusterCreateRequest = { name: 'solo', baseDomain: 'oci.example.org', version: '4.22', controlPlaneCount: 1, fips: true };
 */
export interface ClusterCreateRequest {
  /** The cluster's name, a DNS label. */
  readonly name: string;
  /** The zone its names live under. */
  readonly baseDomain: string;
  /** The OpenShift version. */
  readonly version: string;
  /** Its control-plane nodes: 1 or 3. */
  readonly controlPlaneCount: number;
  /** Whether it installs in FIPS mode: fixed at install, never changed after. */
  readonly fips: boolean;
}

/** The installer, as the build's steps call it. */
export interface Installer {
  /** Its id (`assisted`, `fake`). */
  readonly id: string;
  /** Makes the cluster record and its infra-env. */
  cluster_create(request: ClusterCreateRequest): Promise<InstallerIds>;
  /** The discovery image's address and how long it holds. */
  isoUrl_get(ids: InstallerIds): Promise<{ url: string; expires: string }>;
  /** Sends the platform's manifests, replacing any of the same name. */
  manifests_upload(ids: InstallerIds, manifests: ReadonlyArray<PlatformManifest>): Promise<void>;
  /** The hosts registered so far. */
  hosts_list(ids: InstallerIds): Promise<InstallerHost[]>;
  /** Gives a host its role. */
  role_set(ids: InstallerIds, host: InstallerHost, role: 'master' | 'worker'): Promise<void>;
  /** Starts the install. */
  install_start(ids: InstallerIds): Promise<void>;
  /** Where the install stands. */
  install_status(ids: InstallerIds): Promise<InstallStatus>;
  /** The cluster's kubeconfig, once installed. */
  kubeconfig_get(ids: InstallerIds): Promise<string>;
  /** The administrator's sign-in, once installed. */
  credentials_get(ids: InstallerIds): Promise<InstallerCredentials>;
  /** Removes the infra-env and the cluster record; one already gone is no error. */
  cluster_delete(ids: InstallerIds): Promise<void>;
  /** Imports the installed cluster as a day-2 cluster, the one hosts are added to (Assisted: `POST /v2/clusters/import`). */
  dayTwo_import?(ids: InstallerIds, request: DayTwoImportRequest): Promise<DayTwoImport>;
  /** Makes the day-2 cluster's infra-env, whose discovery image the added machines boot. */
  dayTwoEnv_create?(request: DayTwoEnvRequest): Promise<string>;
  /** Installs one day-2 host that registered and passes the checks, joining it to the cluster (Assisted: `v2InstallHost`). */
  host_install?(ids: InstallerIds, host: InstallerHost): Promise<void>;
}
