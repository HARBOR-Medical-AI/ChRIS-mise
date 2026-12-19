/**
 * @file Red Hat's Assisted Installer, as `harbor-oci` drove it, over its REST
 * API (docs/stratus.adoc, D3). The same on every cloud.
 *
 * A Red Hat service account's client credentials buy a 15-minute token; the
 * exchange must not send a `scope`, or the installer answers 401. Clusters
 * are visible only to the identity that made them, so one daemon keeps to one
 * account. The pull secret is fetched by API each time a cluster is made and
 * never written down. The cluster is an external-platform one (`oci`, its
 * cloud controller external), user-managed networking, with one or three
 * control-plane nodes ({@link highAvailabilityMode_derive}); the image is the
 * minimal ISO, with or without FIPS. FIPS mode is an install-config override
 * set once the cluster is made ({@link installConfigFips_body}).
 *
 * @module
 */
import { z } from 'zod';

import type { ClusterCreateRequest, DayTwoEnvRequest, DayTwoImport, DayTwoImportRequest, Installer, InstallerCredentials, InstallerEvent, InstallerHost, InstallerIds, InstallStatus, PlatformManifest } from './installer.js';
import { json_read, jsonRows_read } from '../read.js';

/** Red Hat's name for when an event happened. */
const EVENT_TIME = 'event_time' as const;

/**
 * What Red Hat's answers read as: the fields stratus reads, the rest kept.
 * A field Red Hat answers as null today is taken as absent (a cluster's
 * `status_info`, its `progress` and `total_percentage` while it is new).
 */
export const ASSISTED_ANSWERS = {
  token: z.looseObject({ access_token: z.string(), expires_in: z.number() }),
  error: z.looseObject({ reason: z.string().nullish() }),
  pullSecret: z.looseObject({ auths: z.record(z.string(), z.unknown()).nullish() }),
  made: z.looseObject({ id: z.string() }),
  // Only what the duplicate check compares, of any type: a row is never left out of it for a field it does not read.
  clusterListed: z.looseObject({ name: z.unknown().optional(), base_dns_domain: z.unknown().optional() }),
  image: z.looseObject({ url: z.string(), expires_at: z.string().nullish() }),
  manifestListed: z.looseObject({ folder: z.string(), file_name: z.string() }),
  host: z.looseObject({ id: z.string(), requested_hostname: z.string().nullish(), status: z.string(), role: z.string().nullish(), created_at: z.string().nullish() }),
  cluster: z.looseObject({ status: z.string(), status_info: z.string().nullish(), progress: z.looseObject({ total_percentage: z.number().nullish() }).nullish() }),
  credentials: z.looseObject({ username: z.string(), password: z.string(), console_url: z.string() }),
  installed: z.looseObject({ openshift_cluster_id: z.string(), openshift_version: z.string() }),
  event: z.looseObject({ [EVENT_TIME]: z.string(), severity: z.string(), name: z.string().nullish(), message: z.string() }),
};

/** The host statuses a day-2 host reads as joined: written to disk and handed to the cluster. */
const JOINED_STATUSES: ReadonlyArray<string> = ['added-to-existing-cluster', 'installed'];

/** The host statuses a host's install has failed in. */
const FAILED_STATUSES: ReadonlyArray<string> = ['error', 'cancelled'];

/** Red Hat's token endpoint. */
export const RED_HAT_SSO_URL: string = 'https://sso.redhat.com/auth/realms/redhat-external/protocol/openid-connect/token';

/** OpenShift Cluster Manager's API. */
export const OCM_API: string = 'https://api.openshift.com';

/** The Assisted Installer's API. */
export const ASSISTED_API: string = `${OCM_API}/api/assisted-install/v2`;

/**
 * The high-availability mode a new cluster is asked for, from its
 * control-plane count: `None` for one node (single-node OpenShift), `Full`
 * for three.
 *
 * `control_plane_count` is the field the installer reads today, and
 * `high_availability_mode` is deprecated in its favour; both are sent and
 * always agree, because when both are given the installer takes them as
 * given (`GetDefaultHighAvailabilityAndMasterCountParams` in
 * openshift/assisted-service), so `Full` beside a count of 1 would contradict
 * itself. A single node needs user-managed networking, which every cluster
 * here has. Single-node OpenShift is not excluded for the OCI external
 * platform (its incompatible features are two-node topologies, cluster-managed
 * networking and others, not SNO), and Red Hat's support levels for
 * `external`/`oci` answer `SNO` supported. Sources:
 * https://docs.redhat.com/en/documentation/assisted_installer_for_openshift_container_platform/2026/html/installing_openshift_container_platform_with_the_assisted_installer/installing-with-api
 * https://github.com/openshift/assisted-service/blob/master/internal/featuresupport/features_platforms.go
 *
 * @param controlPlaneCount - 1 or 3.
 * @returns The mode, as Red Hat names it.
 *
 * @example
 * ```ts
 * highAvailabilityMode_derive(1); // 'None'
 * ```
 */
export function highAvailabilityMode_derive(controlPlaneCount: number): 'Full' | 'None' {
  return controlPlaneCount === 1 ? 'None' : 'Full';
}

/**
 * The body of the install-config override that installs a cluster in FIPS
 * mode. The installer's `PATCH /v2/clusters/{id}/install-config` takes a JSON
 * string whose text is the overrides, so the body is a string holding JSON;
 * the call's own encoding wraps it once more on the wire. The cluster then
 * reports `install_config_overrides: {"fips":true}`. The discovery image is
 * the same with FIPS or without.
 *
 * @returns The overrides' text, as the call's body.
 *
 * @example
 * ```ts
 * installConfigFips_body(); // '{"fips":true}'
 * ```
 */
export function installConfigFips_body(): string {
  return JSON.stringify({ fips: true });
}

/** How long before a token's end it is renewed, in milliseconds. */
const TOKEN_MARGIN_MS: number = 60_000;

/** A fetch, as the installer calls it; a test hands in its own. */
export type InstallerFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ status: number; text: () => Promise<string> }>;

/** How the installer is made. */
export interface AssistedOptions {
  /** The service account's client id and secret, read on the host. */
  readonly account: () => { clientId: string; clientSecret: string };
  /** The nodes' SSH public key, read on the host. */
  readonly sshPublicKey: () => string;
  readonly fetch?: InstallerFetch;
}

/** An installer answer that was not what was wanted. */
export class InstallerError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'InstallerError';
  }
}

/**
 * Reads a service account file: `RH_CLIENT_ID=` and `RH_CLIENT_SECRET=` lines.
 *
 * @param text - The file.
 * @returns The id and secret.
 * @throws Error - When either is missing.
 */
export function serviceAccount_read(text: string): { clientId: string; clientSecret: string } {
  const value = (key: string): string | undefined => text.split('\n').map((line: string): string => line.trim().replace(/^export\s+/, ''))
    .find((line: string): boolean => line.startsWith(`${key}=`))?.slice(key.length + 1).replace(/^["']|["']$/g, '');
  const clientId: string | undefined = value('RH_CLIENT_ID');
  const clientSecret: string | undefined = value('RH_CLIENT_SECRET');
  if (clientId === undefined || clientSecret === undefined || clientId === '' || clientSecret === '') throw new Error('the service account file lacks RH_CLIENT_ID or RH_CLIENT_SECRET');
  return { clientId, clientSecret };
}

/** The Assisted Installer, as the build's steps call it. */
export class AssistedInstaller implements Installer {
  readonly id: string = 'assisted';
  private token: { value: string; until: number } | null = null;
  private readonly fetchFn: InstallerFetch;

  constructor(private readonly options: AssistedOptions) {
    this.fetchFn = options.fetch ?? (async (url, init) => {
      const response: Response = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
      return { status: response.status, text: () => response.text() };
    });
  }

  /** A token good for at least another minute. */
  private async token_get(): Promise<string> {
    if (this.token !== null && this.token.until - Date.now() > TOKEN_MARGIN_MS) return this.token.value;
    const { clientId, clientSecret } = this.options.account();
    // No `scope`: with one, the installer answers 401.
    const body: string = new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }).toString();
    const answer = await this.fetchFn(RED_HAT_SSO_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
    const text: string = await answer.text();
    if (answer.status !== 200) throw new InstallerError(answer.status, `Red Hat token: HTTP ${answer.status}`);
    const json = json_read(text, ASSISTED_ANSWERS.token, 'Red Hat token');
    this.token = { value: json.access_token, until: Date.now() + json.expires_in * 1000 };
    return this.token.value;
  }

  /**
   * One call to Red Hat, with the token.
   *
   * @param method - The method.
   * @param url - The full address.
   * @param ok - The statuses that are success.
   * @param body - A JSON body.
   * @returns The text.
   */
  private async call(method: string, url: string, ok: ReadonlyArray<number>, body?: unknown): Promise<string> {
    const answer = await this.fetchFn(url, {
      method,
      headers: { authorization: `Bearer ${await this.token_get()}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text: string = await answer.text();
    if (!ok.includes(answer.status)) {
      // Red Hat's reason alone, when it words one: never the rest of the answer, which may carry what was sent.
      let reason: string | null = null;
      try { reason = json_read(text, ASSISTED_ANSWERS.error, 'Red Hat refusal').reason ?? null; } catch { /* no reason worded: the call and its status alone */ }
      throw new InstallerError(answer.status, `${method} ${url.replace(ASSISTED_API, '')}: HTTP ${String(answer.status)}${reason === null ? '' : `: ${reason}`}`);
    }
    return text;
  }

  /** The account's pull secret, fetched now and never kept. */
  private async pullSecret_get(): Promise<string> {
    const text: string = await this.call('POST', `${OCM_API}/api/accounts_mgmt/v1/access_token`, [200], {});
    const secret = json_read(text, ASSISTED_ANSWERS.pullSecret, 'Red Hat pull secret');
    if (secret.auths === undefined || secret.auths === null || Object.keys(secret.auths).length === 0) throw new Error('Red Hat gave no pull secret for this account');
    return text;
  }

  async cluster_create(request: ClusterCreateRequest): Promise<InstallerIds> {
    // Row by row: every object Red Hat lists is compared, whatever else it carries.
    const listed = jsonRows_read(await this.call('GET', `${ASSISTED_API}/clusters`, [200]), ASSISTED_ANSWERS.clusterListed, 'GET /clusters');
    // A row that does not read could be this very cluster: nothing is asked or made over it.
    if (listed.skipped.length > 0) throw new Error(`GET /clusters: ${String(listed.skipped.length)} listed row(s) could not be read, so stratus cannot tell whether ${request.name}.${request.baseDomain} is free; nothing was made`);
    const existing = listed.kept;
    // A row is passed over only when it provably names another cluster: a name or a domain that reads, and differs in any case (DNS labels).
    if (existing.some((cluster): boolean => !((typeof cluster.name === 'string' && cluster.name.toLowerCase() !== request.name.toLowerCase())
      || (typeof cluster.base_dns_domain === 'string' && cluster.base_dns_domain.toLowerCase() !== request.baseDomain.toLowerCase())))) {
      throw new Error(`a cluster ${request.name}.${request.baseDomain} already exists at Red Hat, and this host has no record of it`);
    }
    const pullSecret: string = await this.pullSecret_get();
    const sshPublicKey: string = this.options.sshPublicKey().trim();
    const cluster = json_read(await this.call('POST', `${ASSISTED_API}/clusters`, [201], {
      name: request.name, base_dns_domain: request.baseDomain, openshift_version: request.version,
      cpu_architecture: 'x86_64', high_availability_mode: highAvailabilityMode_derive(request.controlPlaneCount), control_plane_count: request.controlPlaneCount, user_managed_networking: true,
      platform: { type: 'external', external: { platform_name: 'oci', cloud_controller_manager: 'External' } },
      pull_secret: pullSecret, ssh_public_key: sshPublicKey,
    }), ASSISTED_ANSWERS.made, 'POST /clusters');
    // FIPS is fixed at install: set before anything else is asked of the cluster, never after.
    if (request.fips) await this.call('PATCH', `${ASSISTED_API}/clusters/${cluster.id}/install-config`, [201], installConfigFips_body());
    const infraEnv = json_read(await this.call('POST', `${ASSISTED_API}/infra-envs`, [201], {
      name: `${request.name}-infra-env`, cluster_id: cluster.id, pull_secret: pullSecret, ssh_authorized_key: sshPublicKey,
      image_type: 'minimal-iso', cpu_architecture: 'x86_64', openshift_version: request.version,
    }), ASSISTED_ANSWERS.made, 'POST /infra-envs');
    return { clusterId: cluster.id, infraEnvId: infraEnv.id };
  }

  async isoUrl_get(ids: InstallerIds): Promise<{ url: string; expires: string }> {
    const image = json_read(await this.call('GET', `${ASSISTED_API}/infra-envs/${ids.infraEnvId}/downloads/image-url`, [200]), ASSISTED_ANSWERS.image, 'GET /infra-envs/…/image-url');
    return { url: image.url, expires: image.expires_at ?? '' };
  }

  async manifests_upload(ids: InstallerIds, manifests: ReadonlyArray<PlatformManifest>): Promise<void> {
    const existing = jsonRows_read(await this.call('GET', `${ASSISTED_API}/clusters/${ids.clusterId}/manifests`, [200]), ASSISTED_ANSWERS.manifestListed, 'GET /clusters/…/manifests').kept;
    for (const manifest of manifests) {
      if (existing.some((entry): boolean => entry.folder === 'manifests' && entry.file_name === manifest.name)) {
        await this.call('DELETE', `${ASSISTED_API}/clusters/${ids.clusterId}/manifests?folder=manifests&file_name=${encodeURIComponent(manifest.name)}`, [200, 204, 404]);
      }
      await this.call('POST', `${ASSISTED_API}/clusters/${ids.clusterId}/manifests`, [201], { folder: 'manifests', file_name: manifest.name, content: Buffer.from(manifest.content, 'utf-8').toString('base64') });
    }
  }

  async hosts_list(ids: InstallerIds): Promise<InstallerHost[]> {
    // Row by row: a host that does not read is left out, the hosts that do are drawn.
    const hosts = jsonRows_read(await this.call('GET', `${ASSISTED_API}/infra-envs/${ids.infraEnvId}/hosts`, [200]), ASSISTED_ANSWERS.host, 'GET /infra-envs/…/hosts').kept;
    return hosts.map((host): InstallerHost => ({
      id: host.id,
      name: (host.requested_hostname ?? host.id).split('.')[0] as string,
      zone: '',
      role: host.role === 'master' || host.role === 'worker' ? host.role : 'auto',
      registered: host.created_at ?? '',
      ready: host.status === 'known',
      joined: JOINED_STATUSES.includes(host.status),
      ...(FAILED_STATUSES.includes(host.status) ? { failed: host.status } : {}),
    })).sort((a: InstallerHost, b: InstallerHost): number => a.name.localeCompare(b.name));
  }

  async role_set(ids: InstallerIds, host: InstallerHost, role: 'master' | 'worker'): Promise<void> {
    await this.call('PATCH', `${ASSISTED_API}/infra-envs/${ids.infraEnvId}/hosts/${host.id}`, [200, 201], { host_role: role });
  }

  async install_start(ids: InstallerIds): Promise<void> {
    await this.call('POST', `${ASSISTED_API}/clusters/${ids.clusterId}/actions/install`, [202]);
  }

  async install_status(ids: InstallerIds): Promise<InstallStatus> {
    const cluster = json_read(await this.call('GET', `${ASSISTED_API}/clusters/${ids.clusterId}`, [200]), ASSISTED_ANSWERS.cluster, 'GET /clusters/…');
    const percent: number = cluster.progress?.total_percentage ?? 0;
    const note: string = cluster.status_info ?? cluster.status;
    const phase: string = cluster.status;
    if (cluster.status === 'installed') return { state: 'installed', percent: 100, note, phase };
    if (cluster.status === 'ready') return { state: 'ready', percent, note, phase };
    if (cluster.status === 'error' || cluster.status === 'cancelled') return { state: 'error', percent, note: `${cluster.status}: ${note}`, phase };
    if (['insufficient', 'pending-for-input', 'adding-hosts'].includes(cluster.status)) return { state: 'pending', percent, note: `${cluster.status}: ${note}`, phase };
    return { state: 'installing', percent, note, phase };
  }

  /**
   * The cluster's latest events, newest first: `GET /v2/events` for the
   * cluster, hosts' events with it, sorted here by time so the order holds
   * whatever the service sends. A row that does not read is left out.
   *
   * @param ids - The cluster's ids.
   * @param limit - At most this many.
   * @returns The events.
   *
   * @example
   * ```ts
   * const events: InstallerEvent[] = await installer.events_list(ids, 50);
   * ```
   */
  async events_list(ids: InstallerIds, limit: number): Promise<InstallerEvent[]> {
    const query: string = new URLSearchParams([['cluster_id', ids.clusterId], ['limit', String(limit)], ['order', 'descending']]).toString();
    const rows = jsonRows_read(await this.call('GET', `${ASSISTED_API}/events?${query}`, [200]), ASSISTED_ANSWERS.event, 'GET /events').kept;
    return rows.map((row): InstallerEvent => ({ at: row[EVENT_TIME], severity: row.severity, name: row.name ?? '', message: row.message }))
      .sort((a: InstallerEvent, b: InstallerEvent): number => b.at.localeCompare(a.at));
  }

  async kubeconfig_get(ids: InstallerIds): Promise<string> {
    return this.call('GET', `${ASSISTED_API}/clusters/${ids.clusterId}/downloads/credentials?file_name=kubeconfig`, [200]);
  }

  async credentials_get(ids: InstallerIds): Promise<InstallerCredentials> {
    const credentials = json_read(await this.call('GET', `${ASSISTED_API}/clusters/${ids.clusterId}/credentials`, [200]), ASSISTED_ANSWERS.credentials, 'GET /clusters/…/credentials');
    return { username: credentials.username, password: credentials.password, consoleUrl: credentials.console_url };
  }

  /**
   * Imports the installed cluster as a day-2 cluster (kind `AddHostsCluster`),
   * the documented way to add hosts to a cluster the Assisted Installer made:
   * `POST /v2/clusters/import` with the cluster's name, its API's DNS name and
   * the installed cluster's own id (`openshift_cluster_id`, which the
   * installer keeps on the day-1 cluster), whose installer answers 201 with
   * the day-2 cluster. Sources: assisted-service `swagger.yaml`
   * (`v2ImportCluster`, `import-cluster-params`),
   * https://github.com/openshift/assisted-service/blob/master/swagger.yaml, and
   * Red Hat's "Adding hosts with the API",
   * https://docs.redhat.com/en/documentation/openshift_container_platform_installation/4.13/html/installing_openshift_container_platform_with_the_assisted_installer/expanding-the-cluster
   *
   * @param ids - The installed cluster's ids.
   * @param request - Its name and DNS zone.
   * @returns The day-2 cluster and the version it runs.
   *
   * @example
   * ```ts
   * const imported: DayTwoImport = await installer.dayTwo_import(ids, { name: 'solo', baseDomain: 'oci.example.org' });
   * ```
   */
  async dayTwo_import(ids: InstallerIds, request: DayTwoImportRequest): Promise<DayTwoImport> {
    const installed = json_read(await this.call('GET', `${ASSISTED_API}/clusters/${ids.clusterId}`, [200]), ASSISTED_ANSWERS.installed, 'GET /clusters/…');
    // Red Hat's names for the import's fields (`import-cluster-params`).
    const body: Record<string, string> = Object.fromEntries([
      ['name', request.name], ['api_vip_dnsname', `api.${request.name}.${request.baseDomain}`],
      ['openshift_cluster_id', installed.openshift_cluster_id], ['openshift_version', installed.openshift_version],
    ]);
    const made = json_read(await this.call('POST', `${ASSISTED_API}/clusters/import`, [201], body), ASSISTED_ANSWERS.made, 'POST /clusters/import');
    return { clusterId: made.id, version: installed.openshift_version };
  }

  async dayTwoEnv_create(request: DayTwoEnvRequest): Promise<string> {
    const pullSecret: string = await this.pullSecret_get();
    // Red Hat's names for an infra-env's fields, as the install's own infra-env is made.
    const body: Record<string, string> = Object.fromEntries([
      ['name', `${request.name}-day2-infra-env`], ['cluster_id', request.clusterId], ['pull_secret', pullSecret], ['ssh_authorized_key', this.options.sshPublicKey().trim()],
      ['image_type', 'minimal-iso'], ['cpu_architecture', 'x86_64'], ['openshift_version', request.version],
    ]);
    const infraEnv = json_read(await this.call('POST', `${ASSISTED_API}/infra-envs`, [201], body), ASSISTED_ANSWERS.made, 'POST /infra-envs');
    return infraEnv.id;
  }

  async host_install(ids: InstallerIds, host: InstallerHost): Promise<void> {
    // `v2InstallHost`: a day-2 host is installed one at a time, once it reads `known`.
    await this.call('POST', `${ASSISTED_API}/infra-envs/${ids.infraEnvId}/hosts/${host.id}/actions/install`, [202]);
  }

  async cluster_delete(ids: InstallerIds): Promise<void> {
    // An infra-env refuses to go while hosts are registered to it ("3 hosts
    // are still associated"), so its hosts are deregistered first; then the
    // infra-env, then the cluster. Each is gone already when it answers 404,
    // which is what lets a teardown that stopped part way run again.
    const listed: string = await this.call('GET', `${ASSISTED_API}/infra-envs/${ids.infraEnvId}/hosts`, [200, 404]);
    // Gone already (404) lists none; a host that does not read is left out, the rest removed.
    const hosts = listed.trim().startsWith('[') ? jsonRows_read(listed, ASSISTED_ANSWERS.made, 'GET /infra-envs/…/hosts').kept : [];
    for (const host of hosts) await this.call('DELETE', `${ASSISTED_API}/infra-envs/${ids.infraEnvId}/hosts/${host.id}`, [204, 404]);
    await this.call('DELETE', `${ASSISTED_API}/infra-envs/${ids.infraEnvId}`, [204, 404]);
    await this.call('DELETE', `${ASSISTED_API}/clusters/${ids.clusterId}`, [204, 404]);
  }
}
