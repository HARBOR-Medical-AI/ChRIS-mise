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
  /** The installer's own word for the state, where it has one (Assisted: `insufficient`, `preparing-for-installation`). */
  phase?: string;
}

/**
 * One line of the installer's event log for a cluster.
 *
 * @example
 * const event: InstallerEvent = { at: '2026-12-19T03:16:56Z', severity: 'warning', name: 'prepare_installation_failed', message: 'Failed to prepare the installation …' };
 */
export interface InstallerEvent {
  /** When, as the installer wrote it. */
  readonly at: string;
  /** `info`, `warning`, `error` or `critical`. */
  readonly severity: string;
  /** The event's kind (Assisted: `prepare_installation_failed`); empty when not named. */
  readonly name: string;
  /** The installer's own words. */
  readonly message: string;
}

/** How long before an install's recorded start an event still counts as its own: the installer's clock and this host's differ. */
const EVENT_SLACK_MS: number = 5 * 60_000;

/** The longest refusal kept from an event, in characters. */
const REFUSAL_LENGTH: number = 600;

/**
 * An event's message cut to what decides it: the first `level=error` line
 * the installer's own tool wrote (its `msg=` text), else the whole message
 * on one line; at most {@link REFUSAL_LENGTH} characters.
 *
 * @param message - The event's message.
 * @returns The decisive words.
 *
 * @example
 * ```ts
 * eventMessage_trim('Failed: level=warning msg=x\nlevel=error msg=fips: Forbidden\nlevel=error msg=more');
 * // 'fips: Forbidden'
 * ```
 */
export function eventMessage_trim(message: string): string {
  const line: string | undefined = message.split('\n').find((each: string): boolean => each.includes('level=error'));
  const text: string = line === undefined ? message : line.slice(line.indexOf('level=error')).replace(/^level=error\s+(msg=)?/, '').replace(/^"(.*)"$/, '$1');
  const flat: string = text.replace(/\s+/g, ' ').trim();
  return flat.length > REFUSAL_LENGTH ? `${flat.slice(0, REFUSAL_LENGTH - 1)}…` : flat;
}

/**
 * Why the installer put a started install back, from its event log: the
 * newest event since the install started that is an error, else one that
 * says an install step failed (Assisted: `prepare_installation_failed`, a
 * warning), else the newest warning; its message trimmed
 * ({@link eventMessage_trim}). Null when no event says why.
 *
 * @param events - The cluster's events, newest first.
 * @param since - When the install was started, as recorded.
 * @returns The installer's own words, or null.
 *
 * @example
 * ```ts
 * installRefusal_read(await installer.events_list(ids, 50), record.ids['installStarted']);
 * ```
 */
export function installRefusal_read(events: ReadonlyArray<InstallerEvent>, since: string): string | null {
  const from: number = Date.parse(since) - EVENT_SLACK_MS;
  const recent: InstallerEvent[] = events.filter((event: InstallerEvent): boolean => Number.isNaN(from) || !(Date.parse(event.at) < from));
  const decisive: InstallerEvent | undefined = recent.find((event: InstallerEvent): boolean => event.severity === 'error' || event.severity === 'critical')
    ?? recent.find((event: InstallerEvent): boolean => /install/i.test(event.name) && /fail/i.test(event.name))
    ?? recent.find((event: InstallerEvent): boolean => event.severity === 'warning');
  return decisive === undefined ? null : eventMessage_trim(decisive.message);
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
  /** The cluster's latest events, newest first, at most `limit` of them. */
  events_list(ids: InstallerIds, limit: number): Promise<InstallerEvent[]>;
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
