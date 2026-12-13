/**
 * @file Objects on a cluster as ChRIS's deploy keeps them: one read that
 * says "none" for a 404, a project made once, and an object made when it is
 * missing or replaced when what it says differs (`kubectl apply` in the
 * small, over the Kubernetes API; a field the server adds is no difference).
 *
 * Key components:
 * - object_find: a path's object, or null.
 * - project_ensure: an OpenShift project, made unless it is there.
 * - object_apply: an object made, replaced, or left as it is.
 * - pause_wait: a wait a stop cuts short.
 *
 * Typical usage:
 * ```ts
 * await project_ensure(kube, 'chris', log);
 * const said: string = await object_apply(kube, '/apis/cert-manager.io/v1/clusterissuers', issuer);
 * ```
 *
 * Dependencies: the cluster's Kubernetes API (`kube.ts`).
 */
import { isDeepStrictEqual } from 'node:util';

import { KubeError, type KubeApi } from './kube.js';

/**
 * What `object_apply` is handed: an object with its name, and what it says.
 *
 * @example
 * ```ts
 * const role: KubeObject = { apiVersion: 'v1', kind: 'Namespace', metadata: { name: 'cert-manager-operator' } };
 * ```
 */
export interface KubeObject {
  /** Its API group and version. */
  readonly apiVersion: string;
  /** Its kind. */
  readonly kind: string;
  /** Its name, and its namespace when it has one. */
  readonly metadata: { /** Its name. */ readonly name: string; /** Its namespace, for a namespaced kind. */ readonly namespace?: string };
  /** Anything else it says: `spec`, `rules`, `subjects`, `roleRef`. */
  readonly [field: string]: unknown;
}

/** The parts of an object that are not what it says: the server writes them. */
const SERVER_FIELDS: ReadonlyArray<string> = ['apiVersion', 'kind', 'metadata', 'status'];

/**
 * A path's object, or null when the cluster has none.
 *
 * @param kube - The cluster.
 * @param path - The path.
 * @returns The object, or null on 404.
 * @throws {KubeError} Any other answer that is not a success.
 *
 * @example
 * ```ts
 * const found: unknown = await object_find(kube, '/api/v1/namespaces/chris');
 * ```
 */
export async function object_find(kube: KubeApi, path: string): Promise<unknown> {
  try {
    return await kube.json_get(path);
  } catch (error: unknown) {
    if (error instanceof KubeError && error.status === 404) return null;
    throw error;
  }
}

/**
 * Waits, unless stopped.
 *
 * @param ms - How long, in milliseconds; none at zero or below.
 * @param signal - Stops the wait early.
 * @returns When the time is up or the signal fires.
 *
 * @example
 * ```ts
 * await pause_wait(5_000, call.signal);
 * ```
 */
export function pause_wait(ms: number, signal: AbortSignal): Promise<void> {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve: () => void): void => {
    const timer: ReturnType<typeof setTimeout> = setTimeout(resolve, ms);
    signal.addEventListener('abort', (): void => { clearTimeout(timer); resolve(); }, { once: true });
  });
}

/**
 * Makes an OpenShift project unless it is there: a project, not a plain
 * namespace, because OpenShift's project annotations are a project's.
 *
 * @param kube - The cluster.
 * @param namespace - The project.
 * @param log - Where what it made is said.
 *
 * @example
 * ```ts
 * await project_ensure(kube, 'chris', log);
 * ```
 */
export async function project_ensure(kube: KubeApi, namespace: string, log: (line: string) => void): Promise<void> {
  if (await object_find(kube, `/api/v1/namespaces/${namespace}`) !== null) return;
  await kube.json_post('/apis/project.openshift.io/v1/projectrequests', {
    apiVersion: 'project.openshift.io/v1', kind: 'ProjectRequest', metadata: { name: namespace }, description: 'made by stratus',
  });
  log(`project ${namespace} made`);
}

/**
 * Whether what is there says at least what is wanted: every field wanted is
 * there with the same value, objects compared field by field, so a field the
 * server defaults (an operator group's `upgradeStrategy`) is no difference.
 *
 * @param there - The value read from the cluster.
 * @param wanted - The value sent.
 * @returns True when nothing wanted is missing or different.
 */
function value_covers(there: unknown, wanted: unknown): boolean {
  if (wanted === null || typeof wanted !== 'object' || Array.isArray(wanted)) return isDeepStrictEqual(there, wanted);
  if (there === null || typeof there !== 'object' || Array.isArray(there)) return false;
  const held: Record<string, unknown> = there as Record<string, unknown>;
  return Object.entries(wanted as Record<string, unknown>).every(([key, value]: [string, unknown]): boolean => value_covers(held[key], value));
}

/**
 * Whether an object read says what one sent would, the fields the server writes left out.
 *
 * @param found - The object read.
 * @param object - The object to send.
 * @returns True when nothing would change.
 */
function object_covers(found: Record<string, unknown>, object: KubeObject): boolean {
  return Object.entries(object).every(([key, value]: [string, unknown]): boolean => SERVER_FIELDS.includes(key) || value_covers(found[key], value));
}

/**
 * Makes an object under its collection when it is missing, replaces it when
 * what it says differs from what is there, and leaves it as it is otherwise.
 * A replacement carries the version read, so one changed in between is refused, not overwritten.
 *
 * @param kube - The cluster.
 * @param collection - The collection's path (`/apis/cert-manager.io/v1/clusterissuers`).
 * @param object - The object.
 * @returns `made`, `replaced` or `kept`.
 * @throws {Error} When it must be replaced and this cluster's API takes no replacement.
 *
 * @example
 * ```ts
 * await object_apply(kube, '/apis/cert-manager.io/v1/clusterissuers', issuer); // 'made'
 * ```
 */
export async function object_apply(kube: KubeApi, collection: string, object: KubeObject): Promise<'made' | 'replaced' | 'kept'> {
  const path: string = `${collection}/${object.metadata.name}`;
  const found = await object_find(kube, path) as { /** Its metadata. */ metadata?: { /** The version the server holds. */ resourceVersion?: string } } & Record<string, unknown> | null;
  if (found === null) {
    await kube.json_post(collection, object);
    return 'made';
  }
  if (object_covers(found, object)) return 'kept';
  if (kube.json_put === undefined) throw new Error(`${object.kind} ${object.metadata.name} differs and this cluster's API takes no replacement`);
  const version: string | undefined = found.metadata?.resourceVersion;
  await kube.json_put(path, { ...object, metadata: { ...object.metadata, ...(version !== undefined ? { resourceVersion: version } : {}) } });
  return 'replaced';
}
