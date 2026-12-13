/**
 * @file The fake world's day-2 workers: machines an installed cluster's
 * workers stack boots, which register with the day-2 infra-env a moment
 * later, are installed one at a time, and ask the cluster for their two
 * certificates as a real node does (its kubelet's client certificate, asked
 * by the node bootstrapper, then its serving one), joining as a Ready node
 * once both are approved.
 *
 * Key components:
 * - FakeDayTwo: each cluster's day-2 hosts and their signing requests.
 * - csrRequest_make: a signing request's text naming one node.
 *
 * Typical usage:
 * ```ts
 * world.dayTwo.machines_boot('solo', ['solo-compute-1']);
 * ```
 *
 * Dependencies: the day-2 step's signer names (`cluster/workers.ts`).
 *
 * @module
 */
import { CLIENT_SIGNER, NODE_BOOTSTRAPPER, SERVING_SIGNER } from '../../cluster/workers.js';
import type { InstallerHost } from '../../installer/installer.js';

/**
 * A fake request's name, as the Kubernetes API lists it.
 *
 * @example
 * const metadata: FakeCsrMetadata = { name: 'csr-solo-compute-1-client' };
 */
export interface FakeCsrMetadata {
  /** Its name. */
  name: string;
}

/**
 * What a fake request asks.
 *
 * @example
 * const spec: FakeCsrSpec = { signerName: CLIENT_SIGNER, username: NODE_BOOTSTRAPPER, request };
 */
export interface FakeCsrSpec {
  /** Who signs it. */
  signerName: string;
  /** Who asked it. */
  username: string;
  /** The request: base64 of its PEM. */
  request: string;
}

/**
 * A fake request's answer, once given.
 *
 * @example
 * const status: FakeCsrStatus = { conditions: [{ type: 'Approved' }] };
 */
export interface FakeCsrStatus {
  /** Its answers. */
  conditions?: FakeCsrCondition[];
}

/**
 * One answer to a fake request.
 *
 * @example
 * const approved: FakeCsrCondition = { type: 'Approved' };
 */
export interface FakeCsrCondition {
  /** `Approved` or `Denied`. */
  type: string;
}

/**
 * One fake certificate signing request, as the Kubernetes API lists it.
 *
 * @example
 * const csr: FakeCsr = { metadata: { name: 'csr-w1-client' }, spec: { signerName: CLIENT_SIGNER, username: NODE_BOOTSTRAPPER, request }, status: {} };
 */
export interface FakeCsr {
  /** Its name. */
  metadata: FakeCsrMetadata;
  /** What it asks. */
  spec: FakeCsrSpec;
  /** Its answer. */
  status: FakeCsrStatus;
}

/** A machine booted from the day-2 image, not registered yet. */
interface FakePending {
  /** The host it registers as. */
  host: InstallerHost;
  /** When it registers, epoch ms. */
  at: number;
}

/** What the fake world keeps of one cluster's day-2 workers. */
interface FakeDayTwoCluster {
  /** The machines booted, each with when it registers. */
  pending: FakePending[];
  /** The hosts registered. */
  hosts: InstallerHost[];
  /** The signing requests the cluster holds. */
  csrs: FakeCsr[];
}

/**
 * A DER element: its tag, its length and its content.
 *
 * @param tag - The tag.
 * @param content - The content.
 * @returns The element.
 */
function der_make(tag: number, content: Buffer): Buffer {
  const length: number = content.length;
  const head: Buffer = length < 0x80 ? Buffer.from([tag, length]) : Buffer.from([tag, 0x81, length]);
  return Buffer.concat([head, content]);
}

/**
 * A signing request's text as a CSR object carries it (base64 of a PEM), its
 * subject holding one common name: enough for the step to read whose it is.
 *
 * @param commonName - The name it asks for (`system:node:<name>`).
 * @returns The request.
 *
 * @example
 * ```ts
 * csrRequest_make('system:node:solo-compute-1');
 * ```
 */
export function csrRequest_make(commonName: string): string {
  const attribute: Buffer = der_make(0x30, Buffer.concat([Buffer.from([0x06, 0x03, 0x55, 0x04, 0x03]), der_make(0x0c, Buffer.from(commonName, 'utf-8'))]));
  const subject: Buffer = der_make(0x30, der_make(0x31, attribute));
  const der: Buffer = der_make(0x30, der_make(0x30, Buffer.concat([der_make(0x02, Buffer.from([0])), subject])));
  const pem: string = `-----BEGIN CERTIFICATE REQUEST-----\n${der.toString('base64')}\n-----END CERTIFICATE REQUEST-----\n`;
  return Buffer.from(pem, 'utf-8').toString('base64');
}

/**
 * The fake world's day-2 workers, per cluster.
 *
 * @example
 * const dayTwo: FakeDayTwo = new FakeDayTwo(0, (cluster, host) => { joined.push(host.name); });
 */
export class FakeDayTwo {
  private readonly clusters: Map<string, FakeDayTwoCluster> = new Map();

  /**
   * @param tickMs - How long one tick of fake work takes.
   * @param joined - Called as a host's node joins its cluster, Ready.
   */
  constructor(private readonly tickMs: number, private readonly joined: (cluster: string, host: InstallerHost) => void) {}

  /**
   * A cluster's day-2 workers, made when first asked for.
   *
   * @param name - The cluster.
   * @returns Its day-2 workers.
   */
  private cluster_resolve(name: string): FakeDayTwoCluster {
    let cluster: FakeDayTwoCluster | undefined = this.clusters.get(name);
    if (cluster === undefined) {
      cluster = { pending: [], hosts: [], csrs: [] };
      this.clusters.set(name, cluster);
    }
    return cluster;
  }

  /**
   * Boots machines from the day-2 image: each registers a few ticks apart.
   *
   * @param name - The cluster.
   * @param hosts - The machines' names.
   *
   * @example
   * ```ts
   * dayTwo.machines_boot('solo', ['solo-compute-1']);
   * ```
   */
  machines_boot(name: string, hosts: ReadonlyArray<string>): void {
    const cluster: FakeDayTwoCluster = this.cluster_resolve(name);
    const now: number = Date.now();
    cluster.pending.push(...hosts.map((host: string, index: number): FakePending => ({
      host: { id: `host-${host}`, name: host, zone: 'AD-1', role: 'auto', registered: '', ready: true, joined: false },
      at: now + this.tickMs * (2 + index),
    })));
  }

  /**
   * The day-2 hosts registered by now.
   *
   * @param name - The cluster.
   * @returns The hosts.
   *
   * @example
   * ```ts
   * dayTwo.hosts_now('solo').map((host) => host.name);
   * ```
   */
  hosts_now(name: string): InstallerHost[] {
    const cluster: FakeDayTwoCluster = this.cluster_resolve(name);
    const now: number = Date.now();
    for (const entry of cluster.pending.filter((pending): boolean => pending.at <= now)) cluster.hosts.push({ ...entry.host, registered: new Date(entry.at).toISOString() });
    cluster.pending = cluster.pending.filter((pending): boolean => pending.at > now);
    return cluster.hosts.map((host: InstallerHost): InstallerHost => ({ ...host }));
  }

  /**
   * Installs a day-2 host: it is written to disk and asks for its client certificate.
   *
   * @param name - The cluster.
   * @param hostId - The host.
   * @throws {Error} When no such host registered.
   *
   * @example
   * ```ts
   * dayTwo.host_install('solo', 'host-solo-compute-1');
   * ```
   */
  host_install(name: string, hostId: string): void {
    const cluster: FakeDayTwoCluster = this.cluster_resolve(name);
    const host: InstallerHost | undefined = cluster.hosts.find((entry: InstallerHost): boolean => entry.id === hostId);
    if (host === undefined) throw new Error(`${hostId}: no such day-2 host`);
    Object.assign(host, { ready: false, joined: true });
    cluster.csrs.push({ metadata: { name: `csr-${host.name}-client` }, spec: { signerName: CLIENT_SIGNER, username: NODE_BOOTSTRAPPER, request: csrRequest_make(`system:node:${host.name}`) }, status: {} });
  }

  /**
   * The signing requests the cluster holds.
   *
   * @param name - The cluster.
   * @returns Copies of them.
   *
   * @example
   * ```ts
   * dayTwo.csrs_list('solo').length;
   * ```
   */
  csrs_list(name: string): FakeCsr[] {
    return this.cluster_resolve(name).csrs.map((csr: FakeCsr): FakeCsr => ({ metadata: { ...csr.metadata }, spec: { ...csr.spec }, status: { ...csr.status } }));
  }

  /**
   * Approves a signing request: a client certificate leads to the serving
   * request; the serving certificate makes the node Ready.
   *
   * @param name - The cluster.
   * @param csrName - The request.
   * @throws {Error} When no such request is held.
   *
   * @example
   * ```ts
   * dayTwo.csr_approve('solo', 'csr-solo-compute-1-client');
   * ```
   */
  csr_approve(name: string, csrName: string): void {
    const cluster: FakeDayTwoCluster = this.cluster_resolve(name);
    const csr: FakeCsr | undefined = cluster.csrs.find((entry: FakeCsr): boolean => entry.metadata.name === csrName);
    if (csr === undefined) throw new Error(`${csrName}: no such certificate signing request`);
    csr.status = { conditions: [{ type: 'Approved' }] };
    const node: string = csrName.replace(/^csr-/, '').replace(/-(client|serving)$/, '');
    if (csr.spec.signerName === CLIENT_SIGNER) {
      cluster.csrs.push({ metadata: { name: `csr-${node}-serving` }, spec: { signerName: SERVING_SIGNER, username: `system:node:${node}`, request: csrRequest_make(`system:node:${node}`) }, status: {} });
      return;
    }
    const host: InstallerHost | undefined = cluster.hosts.find((entry: InstallerHost): boolean => entry.name === node);
    if (host !== undefined) this.joined(name, host);
  }
}
