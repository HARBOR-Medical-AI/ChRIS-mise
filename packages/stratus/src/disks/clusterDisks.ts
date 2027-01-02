/**
 * @file The disks of a cluster: each volume claim, and each node's own disk,
 * which holds its images and its berths' scratch. The Kubernetes API gives a
 * claim's size; how full it is comes from the node that has it mounted. File
 * storage has no size to fill and no node counts it, so the cloud is asked.
 *
 * Key components:
 * - clusterDisks_read: the rows, and the nodes that did not answer.
 *
 * Typical usage:
 * ```ts
 * const found: ClusterDisks = await clusterDisks_read(reach.kube_make(kubeconfig), (id) => driver.fileSystemBytes_read(id, region));
 * ```
 *
 * Dependencies: the cluster's API (`kube/kube.ts`), reading `nodes/proxy`; the
 * file storage's driver name (`cluster/files.ts`).
 */
import type { DiskRow } from '@fnndsc/menu';
import { z } from 'zod';

import { OCI_FILES_DRIVER } from '../cluster/files.js';
import type { KubeApi } from '../kube/kube.js';

/** A file system as a node's kubelet counts it. */
const usageSchema = z.object({
  capacityBytes: z.number().optional(),
  usedBytes: z.number().optional(),
  availableBytes: z.number().optional(),
});

/** What a node's kubelet says of its disks and its pods' volumes. */
const nodeStatsSchema = z.object({
  node: z.object({ fs: usageSchema.optional() }),
  pods: z.array(z.object({
    volume: z.array(usageSchema.extend({ pvcRef: z.object({ name: z.string(), namespace: z.string() }).optional() })).optional(),
  })).nullish(),
});

/** The names of a list's objects. */
const namesSchema = z.object({ items: z.array(z.object({ metadata: z.object({ name: z.string() }) })) });

/** The volume claims, as the API lists them. */
const claimsSchema = z.object({
  items: z.array(z.object({
    metadata: z.object({ name: z.string(), namespace: z.string() }),
    status: z.object({ phase: z.string().optional() }).optional(),
  })),
});

/** The volumes behind the claims, each with the driver that made it and that driver's name for it. */
const volumesSchema = z.object({
  items: z.array(z.object({
    spec: z.object({
      claimRef: z.object({ name: z.string(), namespace: z.string() }).optional(),
      csi: z.object({ driver: z.string(), volumeHandle: z.string() }).optional(),
    }),
  })),
});

/** Asks the cloud how many bytes a file system holds. */
export type FilesBytesRead = (fileSystemId: string) => Promise<number>;

/** A claim on file storage. */
interface FilesClaim {
  /** The claim, `namespace/name`. */
  readonly where: string;
  /** The file system. */
  readonly id: string;
  /** The folder of it the claim is, by its path. */
  readonly path: string;
}

/** A file system's use, in bytes. */
type Usage = z.infer<typeof usageSchema>;

/** What one node said, or why it said nothing. */
interface NodeAnswer {
  /** The node. */
  readonly name: string;
  /** Its disks and volumes, or null. */
  readonly stats: z.infer<typeof nodeStatsSchema> | null;
}

/**
 * A cluster's disks.
 *
 * @example
 * ```ts
 * const found: ClusterDisks = { rows: [], silent: ['worker-1'] };
 * ```
 */
export interface ClusterDisks {
  /** The claims, then the nodes. */
  readonly rows: DiskRow[];
  /** The nodes that did not say how full their disks are. */
  readonly silent: string[];
}

/**
 * A row from a disk's use.
 *
 * @param where - Where it is.
 * @param usage - Its use.
 * @returns The row.
 */
function usageRow_make(where: string, usage: Usage): DiskRow {
  return { where, grows: false, parts: [], size: usage.capacityBytes ?? null, used: usage.usedBytes ?? null, free: usage.availableBytes ?? null };
}

/**
 * The claims on file storage, from the volumes behind them. A file system's
 * handle is `<id>:<address>:<path>`.
 *
 * @param volumes - The cluster's volumes.
 * @returns The claims, a file system's whole before a folder of it.
 */
function filesClaims_list(volumes: z.infer<typeof volumesSchema>): FilesClaim[] {
  return volumes.items.flatMap(({ spec }): FilesClaim[] => {
    if (spec.claimRef === undefined || spec.csi?.driver !== OCI_FILES_DRIVER) return [];
    const [id, , path = ''] = spec.csi.volumeHandle.split(':');
    return [{ where: `${spec.claimRef.namespace}/${spec.claimRef.name}`, id, path }];
  }).sort((a: FilesClaim, b: FilesClaim): number => a.path.length - b.path.length);
}

/**
 * The rows of the claims on file storage. Claims on folders of one file
 * system share its bytes, so they are said once, on the widest claim.
 *
 * @param claims - The claims, the widest first.
 * @param bytesRead - Asks the cloud.
 * @returns The rows, by claim.
 */
async function filesRows_read(claims: ReadonlyArray<FilesClaim>, bytesRead: FilesBytesRead): Promise<Map<string, DiskRow>> {
  const widest: Map<string, string> = new Map();
  for (const claim of claims) if (!widest.has(claim.id)) widest.set(claim.id, claim.where);
  return new Map(await Promise.all(claims.map(async (claim: FilesClaim): Promise<[string, DiskRow]> => {
    const row: DiskRow = { where: claim.where, grows: true, parts: [], size: null, used: null, free: null };
    const whole: string | undefined = widest.get(claim.id);
    if (whole !== claim.where) return [claim.where, { ...row, why: `counted in ${String(whole)}` }];
    const used: number | null = await bytesRead(claim.id).catch((): null => null);
    return [claim.where, used === null ? { ...row, why: 'the cloud did not say how much it holds' } : { ...row, used }];
  })));
}

/**
 * A node's name without its domain, which every node of a cluster shares.
 *
 * @param name - The node's name.
 * @returns Its first label; an address is left whole.
 */
function nodeName_shorten(name: string): string {
  return /^[\d.]+$/.test(name) ? name : name.split('.')[0];
}

/**
 * Asks one node how full its disks are.
 *
 * @param kube - The cluster.
 * @param name - The node.
 * @returns Its answer; null stats when it gave none.
 */
async function node_ask(kube: KubeApi, name: string): Promise<NodeAnswer> {
  try {
    return { name, stats: nodeStatsSchema.parse(await kube.json_get(`/api/v1/nodes/${name}/proxy/stats/summary`)) };
  } catch {
    return { name, stats: null };
  }
}

/**
 * Reads a cluster's disks. A node that does not answer is named and the rest
 * are still said; a claim no answering node has mounted says that its use is
 * not known.
 *
 * @param kube - The cluster.
 * @param bytesRead - Asks the cloud how much a file system holds.
 * @returns The rows and the silent nodes.
 * @throws {Error} When the cluster's API does not answer.
 *
 * @example
 * ```ts
 * (await clusterDisks_read(kube, bytesRead)).rows[0]; // { where: 'chris/chris-storebase', used: 212000000000, grows: true, … }
 * ```
 */
export async function clusterDisks_read(kube: KubeApi, bytesRead: FilesBytesRead): Promise<ClusterDisks> {
  const [nodes, claims, volumes] = await Promise.all([
    kube.json_get('/api/v1/nodes').then((answer: unknown) => namesSchema.parse(answer)),
    kube.json_get('/api/v1/persistentvolumeclaims').then((answer: unknown) => claimsSchema.parse(answer)),
    kube.json_get('/api/v1/persistentvolumes').then((answer: unknown) => volumesSchema.parse(answer)),
  ]);
  const [files, answers] = await Promise.all([
    filesRows_read(filesClaims_list(volumes), bytesRead),
    Promise.all(nodes.items.map((node): Promise<NodeAnswer> => node_ask(kube, node.metadata.name))),
  ]);
  const mounted: Map<string, Usage> = new Map();
  for (const volume of answers.flatMap((answer: NodeAnswer) => answer.stats?.pods ?? []).flatMap((pod) => pod.volume ?? [])) {
    if (volume.pvcRef !== undefined) mounted.set(`${volume.pvcRef.namespace}/${volume.pvcRef.name}`, volume);
  }
  const claimRows: DiskRow[] = claims.items.map((claim): DiskRow => {
    const where: string = `${claim.metadata.namespace}/${claim.metadata.name}`;
    const onFiles: DiskRow | undefined = files.get(where);
    if (onFiles !== undefined) return onFiles;
    const usage: Usage | undefined = mounted.get(where);
    if (usage !== undefined) return usageRow_make(where, usage);
    const why: string = claim.status?.phase === 'Bound' ? 'nothing has it mounted' : 'no volume yet';
    return { ...usageRow_make(where, {}), why };
  });
  const nodeRows: DiskRow[] = answers.flatMap((answer: NodeAnswer): DiskRow[] => (answer.stats === null ? [] : [usageRow_make(`node ${nodeName_shorten(answer.name)}`, answer.stats.node.fs ?? {})]));
  return { rows: [...claimRows, ...nodeRows], silent: answers.filter((answer: NodeAnswer): boolean => answer.stats === null).map((answer: NodeAnswer): string => nodeName_shorten(answer.name)) };
}
