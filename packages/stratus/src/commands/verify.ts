/**
 * @file `cluster verify [<name>]`: the ten checks against a cluster
 * (docs/stratus.adoc, D7), through its kubeconfig on the host, which never
 * leaves it. The result is kept as the cluster's verify step, so `cluster
 * status` and the CLUSTERS tile show it.
 *
 * @module
 */
import { promises as dns } from 'node:dns';
import { readFileSync } from 'node:fs';
import chalk from 'chalk';
import { envelope_error, envelope_ok, type CommandEnvelope } from '@fnndsc/menu';
import { commandCancellation_enable, commandCancellation_signalGet, surface_get } from '@fnndsc/brasa/core';
import { filesHandle_read } from '../cluster/files.js';
import { kubeconfig_read, type KubeApi } from '../kube/kube.js';
import { httpsStatus_get, kubeApi_make } from '../kube/kubeHttp.js';
import type { ShownCluster } from '../cluster/view.js';
import type { ClusterRecord } from '../cluster/state.js';
import { familyShape_find } from '../cluster/sizing.js';
import { verify_run, verifyChecks_keep, type VerifyCheck } from '../cluster/verify.js';
import type { BuildCommandContext } from './build.js';

/** The resolver `verify` asks, as `harbor-oci` did: one outside the tenancy. */
export const PUBLIC_RESOLVER: string = '8.8.8.8';

/** What `verify` reaches the cluster and the world with; a test hands in its own. */
export interface VerifyReach {
  /** The cluster's API, from its kubeconfig's text. */
  readonly kube_make: (kubeconfig: string) => KubeApi;
  /** IPv4 addresses a public resolver gives a name. */
  readonly resolve: (name: string) => Promise<string[]>;
  /** The status a URL answers over HTTPS, trusting the CA given or the system's. */
  readonly https_status: (url: string, ca: string | null) => Promise<number>;
  /** The issuer of the certificate a host serves on 443, or null when nothing answers; a real handshake when absent (`chris/address.ts`). */
  readonly tlsIssuer_read?: (host: string) => Promise<string | null>;
  readonly probeTimeoutMs: number;
  readonly pollMs: number;
}

/**
 * The reach over the network: the Kubernetes API, a public resolver, HTTPS.
 *
 * @returns The reach.
 */
export function verifyReach_default(): VerifyReach {
  const resolver: dns.Resolver = new dns.Resolver();
  resolver.setServers([PUBLIC_RESOLVER]);
  return {
    kube_make: (kubeconfig: string): KubeApi => kubeApi_make(kubeconfig_read(kubeconfig)),
    resolve: (name: string): Promise<string[]> => resolver.resolve4(name),
    https_status: httpsStatus_get,
    probeTimeoutMs: 300_000,
    pollMs: 5_000,
  };
}

/**
 * A check as a line.
 *
 * @param check - The check.
 * @returns The line.
 */
function check_line(check: VerifyCheck): string {
  const mark: string = check.ok === null ? chalk.gray('·') : check.ok ? chalk.cyan('✓') : chalk.red('✗');
  return `  ${mark} ${check.name.padEnd(16)} ${check.ok === false ? chalk.red(check.detail) : check.detail}${check.how === 'writes' ? chalk.yellow('  (writes)') : ''}`;
}

/**
 * Resolves the cluster, its record, and its kubeconfig path for `cluster verify`.
 *
 * @param context - The session.
 * @param named - The cluster, or none for the only one kept here.
 * @returns The cluster name, record, and kubeconfig path, or the refusal message.
 */
function verifyTarget_need(context: BuildCommandContext, named: string | undefined): { /** The cluster name. */ name: string; /** Its record. */ record: ClusterRecord; /** Its kubeconfig path. */ kubeconfigPath: string } | { /** The refusal reason. */ error: string } {
  const kept: string[] = context.store.names_list();
  const name: string | undefined = named ?? (kept.length === 1 ? kept[0] : undefined);
  if (name === undefined) return { error: `cluster verify: which cluster? (${kept.join(', ') || 'none on this host'})\n` };
  const cluster: ShownCluster | null = context.clusters.cluster_read(name);
  if (cluster === null) return { error: `cluster verify: ${name}: no such cluster\n` };
  const record: ClusterRecord | null = context.store.record_read(name);
  if (record === null) return { error: `cluster verify: ${name}: no such cluster\n` };
  const kubeconfig = cluster.secrets.find((secret): boolean => secret.name === 'kubeconfig');
  if (kubeconfig === undefined) return { error: `cluster verify: ${name}: no kubeconfig yet: its cluster is not installed\n` };
  return { name, record, kubeconfigPath: kubeconfig.hostPath };
}

/**
 * `cluster verify [<name>]`.
 *
 * @param context - The session.
 * @param reach - How the checks reach the cluster.
 * @param named - The cluster, or none for the only one kept here.
 * @returns The envelope: failed when a check failed.
 */
export async function clusterVerify_run(context: BuildCommandContext, reach: VerifyReach, named: string | undefined): Promise<CommandEnvelope> {
  const target = verifyTarget_need(context, named);
  if ('error' in target) return envelope_error('', undefined, target.error);
  const { name, record, kubeconfigPath } = target;
  const spec = context.store.spec_read(name)?.spec ?? null;
  const shapes = context.region() === null ? [] : await context.driver.shapes_list(record.region).catch(() => []);
  commandCancellation_enable();
  const checks: VerifyCheck[] = await verify_run({
    kube: reach.kube_make(readFileSync(kubeconfigPath, 'utf-8')),
    resolve: reach.resolve,
    https_status: reach.https_status,
    cluster: name,
    baseDomain: record.baseDomain,
    shape: spec === null ? null : familyShape_find(shapes, spec.family)?.name ?? null,
    expectedNodes: spec === null ? 0 : spec.controlPlane.count + spec.workers.count,
    addresses: { api: record.ids['apiIp'], apiInt: record.ids['apiIntIp'], apps: record.ids['appsIp'] },
    probe: surface_get().capabilities.tasks === true,
    fileStore: filesHandle_read(record) !== undefined,
    probeTimeoutMs: reach.probeTimeoutMs,
    pollMs: reach.pollMs,
    ...(commandCancellation_signalGet() !== undefined ? { signal: commandCancellation_signalGet() } : {}),
  });
  const summary: string = verifyChecks_keep(context.store, name, checks);
  const failed: boolean = checks.some((check: VerifyCheck): boolean => check.ok === false);
  const text: string = [`${chalk.bold(name)}  ${name}.${record.baseDomain}`, ...checks.map(check_line), `verify: ${summary}`].join('\n');
  return failed ? { ...envelope_error(`${text}\n`), renderedErr: '' } : envelope_ok(`${text}\n`);
}
