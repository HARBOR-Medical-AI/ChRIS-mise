/**
 * @file CUBE's public address on a cluster (docs/stratus.adoc, "CUBE's
 * public address"): the host the operator chose (`--cube-host`) or the
 * cluster's own `cube.apps.<cluster>.<zone>`, the DNS record that points it
 * at the cluster, and the trusted certificate it carries when `--acme-email`
 * asked for one.
 *
 * Where the host lies decides who writes its record. Under the cluster's
 * apps domain, one label deep, the cluster's own `*.apps` record answers it
 * and nothing is written. Elsewhere in the cluster's zone, stratus writes an
 * A record to the apps load balancer, as the build's dns step writes
 * `*.apps`. Outside the zone (a name at GoDaddy, say), stratus writes
 * nothing: it says the record the operator adds, then waits for public DNS
 * to give the name the cluster's address before it asks for a certificate.
 *
 * Key components:
 * - CubeAddress: what the deploy knows of the cluster's addresses and the certificate asked.
 * - clusterAppsDomain_derive, clusterCubeHost_derive, cubeHostWord_resolve: the host, in one place.
 * - cubeHostPlace_derive, cubeRecordHand_derive, cubeRecord_words: where a host lies, and the record an outside one needs.
 * - cubeRecordHand_line: a record the operator added by hand, in a teardown's words.
 * - cubeAddress_ensure: the record and the certificate, before the chart.
 * - cubeAddress_check: the host resolves to the cluster and serves a certificate the router's CA did not sign.
 *
 * Typical usage:
 * ```ts
 * const host: string = cubeHostWord_resolve('blt.chrisproject.org', clusterAppsDomain_derive(record)) ?? clusterCubeHost_derive(record);
 * const note: string = await cubeAddress_ensure(call);
 * ```
 *
 * Dependencies: the cluster's API (`kube/certManager.ts`), a public
 * resolver and a TLS handshake (from `VerifyReach` in tests), and the
 * cloud's record writer.
 */
import { connect, type TLSSocket } from 'node:tls';

import { HOST_NAME } from '@fnndsc/menu';

import type { AcmeAsk } from './acme.js';
import { DEPLOY_TASKS } from './tasks.js';
import type { ClusterRecord, CubeRecordKept } from '../cluster/state.js';
import { certManager_ensure, cubeCertificate_ensure, type CertificateWaits } from '../kube/certManager.js';
import type { ChrisCall } from '../kube/chris.js';
import { pause_wait, project_ensure } from '../kube/objects.js';

/** One DNS label: a host under the cluster's apps domain when `--cube-host` names no more. */
const DNS_LABEL: RegExp = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** The router's own CA names itself so (`openshift-ingress-operator/router-ca`); a certificate it signed is not one a browser trusts. */
const ROUTER_CA_ISSUER: RegExp = /CN=ingress-operator@/;

/** How long a TLS handshake for the issuer is given. */
const HANDSHAKE_MS: number = 15_000;

/** Said for the apps load balancer's address when the cluster's record does not keep it. */
const APPS_IP_UNKNOWN: string = '<the apps load balancer\'s address>';

/** Between two reads of public DNS, in polls: a person adds the record, so half a minute is soon enough. */
const DNS_POLLS: number = 6;

/**
 * What a ChRIS deploy knows of the cluster's addresses and the certificate asked.
 *
 * @example
 * ```ts
 * const address: CubeAddress = { appsDomain: 'apps.harbor.oci.example.org', zone: 'oci.example.org', appsIp: '10.0.0.12', acme: null, addresses_resolve, issuer_read };
 * ```
 */
export interface CubeAddress {
  /** The cluster's apps domain, `apps.<cluster>.<zone>`: its `*.apps` record answers any one label under it. */
  readonly appsDomain: string;
  /** The cluster's DNS zone, where stratus writes records. */
  readonly zone: string;
  /** The apps load balancer's address, when the cluster's record keeps it. */
  readonly appsIp: string | null;
  /** The trusted certificate asked for, or null: the router's own. */
  readonly acme: AcmeAsk | null;
  /** IPv4 addresses a public resolver gives a name; none when it does not resolve. */
  addresses_resolve(name: string): Promise<string[]>;
  /** Writes an A record in the zone; absent when this cloud writes none. */
  record_write?(name: string, address: string): Promise<void>;
  /** Keeps on the cluster's record the record CUBE's host needs, written or the operator's, so its teardown removes or names it; absent, nothing is kept. */
  record_keep?(kept: CubeRecordKept): void;
  /** The record kept for a host, or null. */
  readonly record_held?: (host: string) => CubeRecordKept | null;
  /** The issuer of the certificate a host serves on 443, or null when nothing answers. */
  issuer_read(host: string): Promise<string | null>;
}

/** Where a host lies, for its DNS record: under `*.apps`, elsewhere in the cluster's zone, or outside it. */
export type CubeHostPlace = 'apps' | 'zone' | 'outside';

/**
 * A public host and what answers there.
 *
 * @example
 * ```ts
 * const named: NamedHost = { host: 'hub.example.org', serves: 'porter' };
 * ```
 */
export interface NamedHost {
  /** The host. */
  readonly host: string;
  /** What answers there. */
  readonly serves: 'CUBE' | 'porter';
}

/**
 * What `cubeAddress_check` found.
 *
 * @example
 * ```ts
 * const found: CubeAddressCheck = { ok: true, detail: 'blt.chrisproject.org → 10.0.0.12 · issuer C=US, O=Let\'s Encrypt, CN=R11' };
 * ```
 */
export interface CubeAddressCheck {
  /** True when the host resolves to the cluster and serves a certificate the router's CA did not sign. */
  readonly ok: boolean;
  /** What was found, in a line. */
  readonly detail: string;
}

/**
 * A cluster's apps domain.
 *
 * @param cluster - The cluster's record.
 * @returns `apps.<cluster>.<baseDomain>`.
 *
 * @example
 * ```ts
 * clusterAppsDomain_derive(record); // 'apps.harbor.oci.chrisproject.org'
 * ```
 */
export function clusterAppsDomain_derive(cluster: Pick<ClusterRecord, 'name' | 'baseDomain'>): string {
  return `apps.${cluster.name}.${cluster.baseDomain}`;
}

/**
 * CUBE's host on a cluster when none was chosen: its apps domain's `cube`.
 *
 * @param cluster - The cluster's record.
 * @returns `cube.apps.<cluster>.<baseDomain>`.
 *
 * @example
 * ```ts
 * clusterCubeHost_derive(record); // 'cube.apps.harbor.oci.chrisproject.org'
 * ```
 */
export function clusterCubeHost_derive(cluster: Pick<ClusterRecord, 'name' | 'baseDomain'>): string {
  return `cube.${clusterAppsDomain_derive(cluster)}`;
}

/**
 * porter's host on a cluster when `--porter-host` chose none: under its apps
 * domain, whose own record answers it, wherever CUBE's host was put.
 *
 * @param appsDomain - The cluster's apps domain.
 * @returns `porter.apps.<cluster>.<baseDomain>`.
 *
 * @example
 * ```ts
 * porterHost_derive('apps.harbor.oci.chrisproject.org'); // 'porter.apps.harbor.oci.chrisproject.org'
 * ```
 */
export function porterHost_derive(appsDomain: string): string {
  return `porter.${appsDomain}`;
}

/**
 * The host `--cube-host` or `--porter-host` names: a fully qualified name as it is, or one
 * label, which names a host under the cluster's apps domain (`cube` is the
 * default's).
 *
 * @param word - What the option was given.
 * @param appsDomain - The cluster's apps domain.
 * @returns The host, or null when the word is neither a host name nor a label.
 *
 * @example
 * ```ts
 * cubeHostWord_resolve('blt.chrisproject.org', 'apps.harbor.oci.example.org'); // 'blt.chrisproject.org'
 * cubeHostWord_resolve('cube', 'apps.harbor.oci.example.org'); // 'cube.apps.harbor.oci.example.org'
 * ```
 */
export function cubeHostWord_resolve(word: string, appsDomain: string): string | null {
  if (DNS_LABEL.test(word)) return `${word}.${appsDomain}`;
  return HOST_NAME.test(word) ? word : null;
}

/**
 * Where a host lies, for its record.
 *
 * @param host - CUBE's host.
 * @param address - The cluster's apps domain and zone.
 * @returns `apps` one label under the apps domain; `zone` elsewhere in the cluster's zone; `outside` beyond it.
 *
 * @example
 * ```ts
 * cubeHostPlace_derive('blt.chrisproject.org', { appsDomain: 'apps.harbor.oci.chrisproject.org', zone: 'oci.chrisproject.org' }); // 'outside'
 * ```
 */
export function cubeHostPlace_derive(host: string, address: Pick<CubeAddress, 'appsDomain' | 'zone'>): CubeHostPlace {
  const suffix: string = `.${address.appsDomain}`;
  if (host.endsWith(suffix) && !host.slice(0, -suffix.length).includes('.')) return 'apps';
  return host === address.zone || host.endsWith(`.${address.zone}`) ? 'zone' : 'outside';
}

/**
 * The record a host outside the cluster's zone needs, as the operator adds
 * it at that zone's DNS host. A name below a zone's apex takes a CNAME to
 * the cluster's default CUBE host, which follows the apps load balancer
 * should its address change; a zone's apex (two labels) cannot hold a CNAME,
 * so there it is an A record to the load balancer's address.
 *
 * @param host - CUBE's host.
 * @param address - The cluster's apps domain and the load balancer's address.
 * @returns The lines to say.
 *
 * @example
 * ```ts
 * cubeRecord_words('blt.chrisproject.org', address)[1]; // '  blt.chrisproject.org.  CNAME  cube.apps.harbor.oci.chrisproject.org.'
 * ```
 */
export function cubeRecord_words(host: string, address: Pick<CubeAddress, 'appsDomain' | 'zone' | 'appsIp'>): string[] {
  const hand: CubeRecordKept = cubeRecordHand_derive(host, address);
  const said: string = `${host} is outside the cluster's zone ${address.zone}, so stratus cannot write its record. Add this record at the DNS host for ${cubeHostZone_derive(host)}:`;
  if (hand.type === 'A') return [said, `  ${host}.  A  ${hand.target}`, `(${host} is a zone apex, which cannot hold a CNAME; update this A record if the apps load balancer's address changes)`];
  return [said, `  ${host}.  CNAME  ${hand.target}.`, `(a CNAME, because ${host} is below its zone's apex; at an apex it would be A ${address.appsIp ?? APPS_IP_UNKNOWN} instead)`];
}

/**
 * The zone a host outside the cluster's is served in, as the operator reads
 * it: the host itself at a zone's apex (two labels), else its parent.
 *
 * @param host - CUBE's host.
 * @returns The zone.
 */
function cubeHostZone_derive(host: string): string {
  return host.split('.').length === 2 ? host : host.slice(host.indexOf('.') + 1);
}

/**
 * The record a host outside the cluster's zone needs, as the operator adds
 * it: a CNAME to the cluster's own CUBE host below a zone's apex, which
 * follows the apps load balancer; an A record to its address at an apex,
 * which cannot hold a CNAME.
 *
 * @param host - CUBE's host.
 * @param address - The cluster's apps domain and the load balancer's address.
 * @returns The record, not written.
 *
 * @example
 * ```ts
 * cubeRecordHand_derive('blt.chrisproject.org', address); // { name: 'blt.chrisproject.org', type: 'CNAME', target: 'cube.apps.harbor.oci.chrisproject.org', written: false }
 * ```
 */
export function cubeRecordHand_derive(host: string, address: Pick<CubeAddress, 'appsDomain' | 'appsIp'>): CubeRecordKept {
  if (host.split('.').length === 2) return { name: host, type: 'A', target: address.appsIp ?? APPS_IP_UNKNOWN, written: false };
  return { name: host, type: 'CNAME', target: `cube.${address.appsDomain}`, written: false };
}

/**
 * A record the operator added by hand, in a teardown's words: stratus never
 * wrote it, so it stands after the cluster goes, pointing at nothing.
 *
 * @param kept - The record.
 * @returns One line.
 *
 * @example
 * ```ts
 * cubeRecordHand_line(kept); // 'blt.chrisproject.org.  CNAME  cube.apps.harbor.oci.chrisproject.org. was added by hand where chrisproject.org is served: …'
 * ```
 */
export function cubeRecordHand_line(kept: CubeRecordKept): string {
  const target: string = kept.type === 'CNAME' ? `${kept.target}.` : kept.target;
  if (kept.registrar !== undefined) return `${kept.name}.  ${kept.type}  ${target} was written at ${kept.registrar} by its deploy and is left there, pointing at nothing: a new deploy at that name moves it, or delete it there`;
  return `${kept.name}.  ${kept.type}  ${target} was added by hand at the DNS host for ${cubeHostZone_derive(kept.name)}; stratus did not write it and does not remove it. It now points at nothing: delete it there`;
}

/**
 * The cluster's addresses, as public DNS gives them: the apps load
 * balancer's when the record keeps it, else what the default host resolves to.
 *
 * @param address - The cluster's addresses.
 * @returns The addresses.
 */
async function appsAddresses_read(address: CubeAddress): Promise<string[]> {
  return address.appsIp !== null ? [address.appsIp] : await address.addresses_resolve(`cube.${address.appsDomain}`).catch((): string[] => []);
}

/**
 * Whether public DNS gives a host one of the cluster's addresses.
 *
 * @param host - CUBE's host.
 * @param address - The cluster's addresses.
 * @returns What the host resolves to, and whether that is the cluster.
 */
async function hostResolution_read(host: string, address: CubeAddress): Promise<{ /** What the host resolves to. */ found: string[]; /** Whether it is the cluster. */ ok: boolean }> {
  const found: string[] = await address.addresses_resolve(host).catch((): string[] => []);
  const apps: string[] = await appsAddresses_read(address);
  return { found, ok: found.some((one: string): boolean => apps.includes(one)) };
}

/**
 * Says the record of a host outside the cluster's zone: the one written at
 * the registrar, one that already points at the cluster, or the one to add.
 *
 * @param call - The deploy's call.
 * @param host - The host.
 * @param whose - Whether it is porter's, as its record keeps it.
 * @returns What was done, in a few words.
 */
async function outsideRecord_place(call: Pick<ChrisCall, 'address' | 'log'>, host: string, whose: Pick<CubeRecordKept, 'porter'>): Promise<string> {
  const { address } = call;
  const held: CubeRecordKept | null = address.record_held?.(host) ?? null;
  if (held?.registrar !== undefined && held.target === address.appsIp) {
    call.log(`${host} -> ${held.target} (A, at ${held.registrar})`);
    return `${host} A ${held.target} at ${held.registrar}`;
  }
  if ((await hostResolution_read(host, address)).ok) {
    call.log(`${host} is outside ${address.zone}, and its record already points at the cluster`);
    address.record_keep?.({ ...cubeRecordHand_derive(host, address), ...whose });
    return `${host} outside ${address.zone}, pointing at the cluster`;
  }
  for (const line of cubeRecord_words(host, address)) call.log(line);
  address.record_keep?.({ ...cubeRecordHand_derive(host, address), ...whose });
  return `${host} outside ${address.zone}: you manage its record`;
}

/**
 * Writes or says the host's record, as where it lies decides.
 *
 * @param call - The deploy's call.
 * @param named - The host and what answers there.
 * @param place - Where the host lies.
 * @returns What was done, in a few words.
 */
async function hostRecord_place(call: Pick<ChrisCall, 'address' | 'log'>, named: NamedHost, place: CubeHostPlace): Promise<string> {
  const { address } = call;
  const { host } = named;
  const whose: Pick<CubeRecordKept, 'porter'> = named.serves === 'porter' ? { porter: true } : {};
  if (place === 'apps') {
    call.log(`${host} is under *.${address.appsDomain}: the cluster's wildcard record covers it`);
    return `${host} under *.${address.appsDomain}`;
  }
  if (place === 'outside') return await outsideRecord_place(call, host, whose);
  if (address.record_write === undefined || address.appsIp === null) {
    call.log(`${host} is in ${address.zone}, but this cloud cannot write records there: add ${host}. A ${address.appsIp ?? APPS_IP_UNKNOWN} yourself`);
    address.record_keep?.({ name: host, type: 'A', target: address.appsIp ?? APPS_IP_UNKNOWN, written: false, ...whose });
    return `${host} in ${address.zone}, record not written`;
  }
  await address.record_write(host, address.appsIp);
  address.record_keep?.({ name: host, type: 'A', target: address.appsIp, written: true, ...whose });
  call.log(`${host} -> ${address.appsIp} (A, in ${address.zone})`);
  return `${host} A ${address.appsIp}`;
}

/**
 * The host's record written or said, then, when a certificate is asked,
 * public DNS waited on until it gives the host the cluster's address: Let's
 * Encrypt reaches the host by its name. Without a certificate the record is
 * read once and said, and the deploy goes on.
 *
 * @param call - The deploy's call.
 * @returns A note.
 * @throws {Error} When a certificate is asked and the host does not resolve to the cluster within `dnsWaitMs`.
 *
 * @example
 * ```ts
 * const note: string = await cubeDns_ensure(call);
 * ```
 */
export async function cubeDns_ensure(call: Pick<ChrisCall, 'cubeHost' | 'address' | 'waits' | 'log' | 'signal' | 'tasks'>): Promise<string> {
  return await hostDns_ensure(call, { host: call.cubeHost, serves: 'CUBE' });
}

/**
 * The same for any public host of the ChRIS: CUBE's, or the one people sign in at.
 *
 * @param call - The deploy's call.
 * @param named - The host and what answers there.
 * @returns A note.
 * @throws {Error} When a certificate is asked and the host does not resolve to the cluster within `dnsWaitMs`.
 *
 * @example
 * ```ts
 * const note: string = await hostDns_ensure(call, { host: call.porterHost, serves: 'porter' });
 * ```
 */
export async function hostDns_ensure(call: Pick<ChrisCall, 'address' | 'waits' | 'log' | 'signal' | 'tasks'>, named: NamedHost): Promise<string> {
  const { address } = call;
  const { host } = named;
  const note: string = await hostRecord_place(call, named, cubeHostPlace_derive(host, address));
  const deadline: number = Date.now() + (address.acme === null ? 0 : call.waits.dnsWaitMs);
  let said: boolean = false;
  while (!call.signal.aborted) {
    const resolution = await hostResolution_read(host, address);
    if (resolution.ok) {
      call.log(`${host} resolves to the cluster (${resolution.found.join(', ')})`);
      return note;
    }
    const now: string = resolution.found.length === 0 ? `${host} does not resolve yet` : `${host} resolves to ${resolution.found.join(', ')}, not the cluster's ${(await appsAddresses_read(address)).join(', ') || 'address'}`;
    if (address.acme === null) {
      call.log(`${now}: ${named.serves} will answer there once it does`);
      return `${note}; not resolving yet`;
    }
    if (Date.now() >= deadline) throw new Error(`${now} after ${String(Math.round(call.waits.dnsWaitMs / 60_000))} minutes, and Let's Encrypt needs it to: add the record, then deploy again`);
    call.tasks?.wait_say(`Waiting for ${host} to lead here: ${now}`);
    if (!said) { call.log(`${now}: waiting up to ${String(Math.round(call.waits.dnsWaitMs / 60_000))} minutes before requesting the certificate from Let's Encrypt`); said = true; }
    await pause_wait(call.waits.pollMs * DNS_POLLS, call.signal);
  }
  return note;
}

/**
 * The ChRIS's addresses made ready before the chart goes on: CUBE's record and porter's, then,
 * when asked, cert-manager, the issuers and CUBE's certificate, which the
 * chart's Route then serves.
 *
 * @param call - The deploy's call.
 * @returns A note.
 * @throws {Error} When the host does not resolve in time, or the certificate is not issued.
 *
 * @example
 * ```ts
 * const note: string = await cubeAddress_ensure(call);
 * ```
 */
export async function cubeAddress_ensure(call: ChrisCall): Promise<string> {
  const own: boolean = call.porterHost === porterHost_derive(call.address.appsDomain);
  const cubeDns: string = await cubeDns_ensure(call);
  // porter's own name needs its record as CUBE's does; the cluster's default one is answered already.
  const dns: string = own ? cubeDns : `${cubeDns}; ${await hostDns_ensure(call, { host: call.porterHost, serves: 'porter' })}`;
  const acme: AcmeAsk | null = call.address.acme;
  if (acme === null) return `${dns}; the router's own certificate`;
  const waits: CertificateWaits = call.waits;
  call.tasks?.task_start(DEPLOY_TASKS.certificate);
  call.tasks?.wait_say('Making sure cert-manager runs, which asks for the certificate');
  await project_ensure(call.kube, call.release.namespace, call.log);
  await certManager_ensure(call.kube, waits, call.log, call.signal);
  call.tasks?.wait_say('Waiting for Let\'s Encrypt to check both addresses and issue it');
  const certificate: string = await cubeCertificate_ensure(call.kube, { namespace: call.release.namespace, host: call.cubeHost, porterHost: call.porterHost, acme }, waits, call.log, call.signal);
  return `${dns}; ${certificate}`;
}

/**
 * Whether CUBE's host resolves to the cluster and serves a certificate
 * whose issuer is not the router's own CA.
 *
 * @param host - CUBE's host.
 * @param address - The cluster's addresses, a resolver and a handshake.
 * @returns What was found.
 *
 * @example
 * ```ts
 * const found: CubeAddressCheck = await cubeAddress_check('blt.chrisproject.org', address);
 * ```
 */
export async function cubeAddress_check(host: string, address: CubeAddress): Promise<CubeAddressCheck> {
  const resolution = await hostResolution_read(host, address);
  if (!resolution.ok) return { ok: false, detail: `${host} ${resolution.found.length === 0 ? 'does not resolve' : `resolves to ${resolution.found.join(', ')}, not the cluster`}` };
  const issuer: string | null = await address.issuer_read(host).catch((): null => null);
  const where: string = `${host} → ${resolution.found.join(', ')}`;
  if (issuer === null) return { ok: false, detail: `${where}, but nothing answers TLS on 443` };
  if (ROUTER_CA_ISSUER.test(issuer)) return { ok: false, detail: `${where}, but it serves the router's own certificate (${issuer})` };
  return { ok: true, detail: `${where} · issuer ${issuer}` };
}

/**
 * The issuer of the certificate a host serves on 443, by a TLS handshake
 * that names the host and trusts nothing: the issuer is read, not judged.
 *
 * @param host - The host.
 * @returns The issuer's distinguished name, its parts comma-separated, or null when nothing answers.
 *
 * @example
 * ```ts
 * await tlsIssuer_read('blt.chrisproject.org'); // "C=US, O=Let's Encrypt, CN=R11"
 * ```
 */
export function tlsIssuer_read(host: string): Promise<string | null> {
  return new Promise((resolve: (issuer: string | null) => void): void => {
    const socket: TLSSocket = connect({ host, port: 443, servername: host, rejectUnauthorized: false, timeout: HANDSHAKE_MS }, (): void => {
      const issuer: string | undefined = socket.getPeerX509Certificate()?.issuer;
      socket.end();
      resolve(issuer === undefined ? null : issuer.split('\n').join(', '));
    });
    socket.on('error', (): void => { resolve(null); });
    socket.on('timeout', (): void => { socket.destroy(); resolve(null); });
  });
}
