/**
 * @file The tenancy's `clusters/`: the OpenShift clusters built in it
 * (docs/stratus.adoc, D4).
 *
 * A cluster is a folder: `spec.yaml` as written, `settings` (the cluster's
 * name, base domain, region, compartment and pinned versions, never a
 * credential), `state.json` (the build's state document with its secrets
 * withheld), `steps/<nn-name>/` with each step's `state` and the `evidence`
 * it rests on, and `auth/`, which names the credential files and refuses to
 * read them, saying where they are on the host (D8). The clusters are those
 * this daemon builds or adopted; each is read from the host when it is
 * asked for, so what is listed is what is there.
 *
 * @module
 */
import type { VFSItem } from '@fnndsc/fond';
import type { ResourceNode } from './resources.js';
import type { ClusterStore } from '../cluster/state.js';
import { builtCluster_read, lastDone_find, type ClusterSecret, type ShownCluster, type StepState } from '../cluster/view.js';

/** What a cluster folder holds, in listing order. */
export const CLUSTER_ENTRIES: ReadonlyArray<string> = ['spec.yaml', 'settings', 'state.json', 'steps', 'auth'];

/** How the clusters tree is made. */
export interface ClusterTreeOptions {
  /** Who rows are shown as owned by. */
  readonly owner: () => string;
  /** The clock. */
  readonly now: () => Date;
  /** The clusters this daemon builds, kept on its host. */
  readonly store?: ClusterStore;
}

/** The clusters a tenancy holds, as folders. */
export class ClusterTree {
  private readonly options: ClusterTreeOptions;

  constructor(options: ClusterTreeOptions) {
    this.options = options;
  }

  /** Every cluster kept here, read now. */
  clusters_read(): ShownCluster[] {
    const store: ClusterStore | undefined = this.options.store;
    if (store === undefined) return [];
    return store.names_list()
      .map((name: string): ShownCluster | null => builtCluster_read(store, name))
      .filter((cluster: ShownCluster | null): cluster is ShownCluster => cluster !== null);
  }

  /** One cluster by name, read now; null when none of that name is kept here. */
  cluster_read(name: string): ShownCluster | null {
    return this.options.store === undefined ? null : builtCluster_read(this.options.store, name);
  }

  /**
   * The node a path below `clusters/` names.
   *
   * @param segments - The segments after `clusters`.
   * @returns The node.
   */
  node_resolve(segments: ReadonlyArray<string>): ResourceNode {
    if (segments.length === 0) {
      return { kind: 'listing', list: async (): Promise<VFSItem[]> => this.clusters_read().map((cluster: ShownCluster): VFSItem => this.cluster_item(cluster)) };
    }
    const [name, entry, ...rest] = segments;
    const cluster: ShownCluster | null = this.cluster_read(name as string);
    if (cluster === null) return { kind: 'missing' };
    if (entry === undefined) return { kind: 'listing', list: async (): Promise<VFSItem[]> => this.clusterEntries_items(cluster) };
    if (entry === 'steps') return this.stepNode_resolve(cluster, rest);
    if (entry === 'auth') return this.authNode_resolve(cluster, rest);
    if (rest.length > 0) return { kind: 'missing' };
    const text: string | null = clusterFile_text(cluster, entry);
    return text === null ? { kind: 'missing' } : { kind: 'file', text };
  }

  private stepNode_resolve(cluster: ShownCluster, segments: ReadonlyArray<string>): ResourceNode {
    if (segments.length === 0) return { kind: 'listing', list: async (): Promise<VFSItem[]> => cluster.steps.map((step: StepState): VFSItem => this.step_item(step)) };
    const step: StepState | undefined = cluster.steps.find((entry: StepState): boolean => entry.folder === segments[0]);
    if (step === undefined) return { kind: 'missing' };
    const fields: Array<[string, string]> = [['state', `${step.state}\n`], ['evidence', `${step.evidence}\n`]];
    if (segments.length === 1) return { kind: 'listing', list: async (): Promise<VFSItem[]> => fields.map(([name, text]: [string, string]): VFSItem => this.file_item(name, text)) };
    if (segments.length > 2) return { kind: 'missing' };
    const field: [string, string] | undefined = fields.find(([name]: [string, string]): boolean => name === segments[1]);
    return field === undefined ? { kind: 'missing' } : { kind: 'file', text: field[1] };
  }

  private authNode_resolve(cluster: ShownCluster, segments: ReadonlyArray<string>): ResourceNode {
    if (segments.length === 0) {
      return { kind: 'listing', list: async (): Promise<VFSItem[]> => cluster.secrets.map((secret: ClusterSecret): VFSItem => ({ name: secret.name, type: 'secret', size: 0, owner: this.options.owner(), date: this.options.now().toISOString() })) };
    }
    const secret: ClusterSecret | undefined = cluster.secrets.find((entry: ClusterSecret): boolean => entry.name === segments[0]);
    if (secret === undefined || segments.length > 1) return { kind: 'missing' };
    return { kind: 'refused', errno: 'EACCES', reason: `secrets cannot be read here; this one is on the daemon's host at ${secret.hostPath}` };
  }

  // ---- rows ----

  private cluster_item(cluster: ShownCluster): VFSItem {
    const last: StepState | null = lastDone_find(cluster);
    return {
      name: cluster.name,
      type: 'cluster',
      size: 0,
      owner: this.options.owner(),
      date: this.options.now().toISOString(),
      status: last !== null ? last.folder : 'empty',
      ...(cluster.cluster !== null ? { title: cluster.cluster } : {}),
    };
  }

  private clusterEntries_items(cluster: ShownCluster): VFSItem[] {
    const items: VFSItem[] = [];
    for (const entry of CLUSTER_ENTRIES) {
      if (entry === 'steps') items.push(this.folder_item('steps', cluster.steps.length));
      else if (entry === 'auth') items.push(this.folder_item('auth', cluster.secrets.length));
      else {
        const text: string | null = clusterFile_text(cluster, entry);
        if (text !== null) items.push(this.file_item(entry, text));
      }
    }
    return items;
  }

  private step_item(step: StepState): VFSItem {
    return { name: step.folder, type: 'step', size: 0, owner: this.options.owner(), date: this.options.now().toISOString(), status: step.state, title: step.evidence };
  }

  private folder_item(name: string, count: number): VFSItem {
    return { name, type: 'kind', size: count, owner: 'cloud', date: this.options.now().toISOString() };
  }

  private file_item(name: string, text: string): VFSItem {
    return { name, type: 'file', size: Buffer.byteLength(text), owner: this.options.owner(), date: this.options.now().toISOString() };
  }
}

/** The text of a cluster's own files; null when the cluster has none of that name. */
function clusterFile_text(cluster: ShownCluster, entry: string): string | null {
  if (entry === 'spec.yaml') return cluster.spec;
  if (entry === 'state.json') return cluster.state === null ? null : `${JSON.stringify(cluster.state, null, 2)}\n`;
  if (entry === 'settings') return Object.entries(cluster.settings).map(([key, value]: [string, string]): string => `${key}=${value}\n`).join('');
  return null;
}
