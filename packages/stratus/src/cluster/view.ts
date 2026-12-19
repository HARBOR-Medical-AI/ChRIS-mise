/**
 * @file A cluster as every surface sees it: the one shape the tree,
 * `cluster status` and the CLUSTERS tile read, whether this daemon builds it
 * (read from its own state on the host) or it was found in the tenancy by
 * its tag (`found.ts`).
 *
 * @module
 */
import type { ClusterSpec } from './spec.js';
import { BUILD_STEPS, STEPS_WRITTEN } from './steps.js';
import type { ClusterRecord, ClusterStore, StepRecord } from './state.js';

/** Where one step stands. */
export interface StepState {
  /** Its folder name, numbered in build order (`05-infra-apply`). */
  readonly folder: string;
  readonly name: string;
  /** `done`, `not done`, `unknown` when nothing kept tells, or what a build left it. */
  readonly state: string;
  /** What the state rests on, in a line. */
  readonly evidence: string;
}

/** A secret the cluster holds on the host. */
export interface ClusterSecret {
  readonly name: string;
  /** Where it is on the host; the only thing about it a surface is told. */
  readonly hostPath: string;
}

/** A cluster as it is shown. */
export interface ShownCluster {
  readonly name: string;
  /** Its folder on the host when built here; its stack or compartment when found. */
  readonly root: string;
  /** `spec.yaml` as written, or null when there is none. */
  readonly spec: string | null;
  /** The shown settings, by key. */
  readonly settings: Readonly<Record<string, string>>;
  /** Its state with its secrets withheld, or null when there is none. */
  readonly state: Readonly<Record<string, unknown>> | null;
  /** Every step, in build order. */
  readonly steps: ReadonlyArray<StepState>;
  /** The credential files it keeps on the host. */
  readonly secrets: ReadonlyArray<ClusterSecret>;
  /** The cluster's DNS name, `<CLUSTER_NAME>.<BASE_DOMAIN>`, or null. */
  readonly cluster: string | null;
  /** Where it comes from: built (or adopted) by this daemon, or found in the tenancy by its tag and not adopted. */
  readonly origin: 'built' | 'found';
  /** For one found in the tenancy: what carries its tag, and what the cloud says of it (`cluster/found.ts`). */
  readonly found?: {
    readonly stack: { readonly id: string; readonly state: string; readonly compartmentId: string } | null;
    readonly compartmentId: string | null;
    readonly baseDomain: string | null;
    readonly spec: ClusterSpec | null;
    readonly resources: Readonly<Record<string, number>> | null;
    readonly stackResources: number | null;
    /** Machines live (UP), something of its stack stands (PARTLY BUILT), or nothing is left but its tag (GONE). */
    readonly condition: 'UP' | 'PARTLY BUILT' | 'GONE';
  };
}

/**
 * The step a cluster last finished, in build order; null when none is done.
 *
 * @param cluster - The cluster.
 * @returns The step.
 */
export function lastDone_find(cluster: ShownCluster): StepState | null {
  const done: StepState[] = cluster.steps.filter((step: StepState): boolean => step.state === 'done');
  return done.length > 0 ? (done[done.length - 1] as StepState) : null;
}

/** The compartment step of a cluster adopted in a compartment of its own. */
export const ADOPTED_COMPARTMENT: StepRecord = { state: 'done', note: 'its own compartment, made before adoption' };

/**
 * A built cluster's steps, numbered in build order.
 *
 * @param record - Its state.
 * @returns Every step, with its state and what it rests on.
 */
export function builtSteps_derive(record: ClusterRecord): StepState[] {
  return BUILD_STEPS.map((step: string, index: number): StepState => {
    // An adopted cluster came with its compartment; one adopted before that step existed keeps no record of it.
    const kept: StepRecord | undefined = record.steps[step] ?? (step === 'compartment' && record.adopted !== undefined ? ADOPTED_COMPARTMENT : undefined);
    // Adopted from the tenancy, a step the cloud did not attest stays unknown, as it was found: never 'not run yet' on a cluster that runs.
    const fromTenancy: boolean = record.adopted?.from === 'the tenancy';
    const evidence: string = kept?.note ?? (fromTenancy ? 'unknown: run cluster verify' : STEPS_WRITTEN.includes(step) ? 'not run yet' : 'this version of stratus cannot run it');
    return { folder: `${String(index + 1).padStart(2, '0')}-${step}`, name: step, state: kept?.state ?? (fromTenancy ? 'unknown' : 'not done'), evidence };
  });
}

/**
 * A built cluster, read now.
 *
 * @param store - The clusters this daemon builds.
 * @param name - The cluster.
 * @returns It, or null when none of that name is kept.
 */
export function builtCluster_read(store: ClusterStore, name: string): ShownCluster | null {
  const record: ClusterRecord | null = store.record_read(name);
  if (record === null) return null;
  return {
    name,
    root: store.folder_derive(name),
    spec: store.spec_read(name)?.text ?? null,
    settings: { CLUSTER_NAME: name, BASE_DOMAIN: record.baseDomain, OCI_REGION: record.region, ...(record.compartmentId !== undefined ? { OCI_COMPARTMENT_OCID: record.compartmentId } : {}) },
    state: { ...record },
    steps: builtSteps_derive(record),
    secrets: store.secrets_list(name),
    cluster: `${name}.${record.baseDomain}`,
    origin: 'built',
  };
}
