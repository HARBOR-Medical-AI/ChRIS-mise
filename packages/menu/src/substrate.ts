/**
 * @file The substrate's models: what a stratus session's `cluster status`,
 * `capacity` and `host status` answer beneath their rendered text, so a
 * surface lays them out (docs/stratus.adoc, D11: the CLUSTERS and CAPACITY
 * tiles; a host with Docker is any host).
 *
 * Key components:
 * - `clusterSummarySchema`, `clustersModelSchema`: a cluster as `cluster status` answers it.
 * - `CLUSTER_TEARDOWN_STEPS`: the one list of a cluster's teardown steps.
 * - `capacityRowSchema`, `hostsModelSchema`: what `capacity` and `host status` answer.
 *
 * Typical usage:
 * ```ts
 * const clusters: ClustersModel = clustersModelSchema.parse(envelope.model);
 * ```
 *
 * Dependencies: zod. Times are ISO 8601 strings.
 *
 * @module
 */
import { z } from 'zod';

/** The model kind `cluster status` carries. */
export const STRATUS_CLUSTERS_MODEL_KIND = 'stratus.clusters' as const;

/** One build step, where it stands. */
export const clusterStepSchema = z.object({
  /** Its folder, numbered in build order (`05-infra-apply`). */
  folder: z.string(),
  /** `done`, `not done`, `running`, `failed`, `expired`, or `unknown`. */
  state: z.string(),
  /** Its name (`infra-apply`); absent from an older daemon. */
  name: z.string().optional(),
  /** What it rests on, or why it failed, in a line. */
  evidence: z.string().optional(),
  /** When it started and ended, when kept. */
  started: z.string().nullable().optional(),
  ended: z.string().nullable().optional(),
  /** What it waits on while it runs, in a line, as it last said (`waiting for discovery: 1 of 3 hosts registered, 0 ready`); null when it is not running or has said nothing; absent from an older daemon. */
  waiting: z.string().nullable().optional(),
  /** How far it has come while it runs, counted (a transfer's megabytes: `{ current: 210, total: 1100, unit: 'MB' }`); null when it is not running or has not counted; absent from an older daemon. */
  progress: z.object({ current: z.number(), total: z.number().nullable(), unit: z.string().nullable() }).nullable().optional(),
});

/**
 * Where a cluster stands, in one word: the TD controller's CONDITION
 * (docs/stratus.adoc, D13). Billing is not a condition; it is said apart.
 * STOPPED is a build left part way: steps done, none running, not up.
 * TEARING DOWN is the teardown's task under way; PARTLY TORN a teardown that
 * stopped with steps done and steps not (it resumes); GONE once it ends.
 */
export const CLUSTER_CONDITIONS = ['SIZING', 'PLANNED', 'PARTLY BUILT', 'ASKING', 'BUILDING', 'UP', 'SERVING', 'TEARING DOWN', 'PARTLY TORN', 'FAILED', 'GONE'] as const;

/**
 * A cluster's teardown steps, in the order the kernel runs them: the one list, which stratus runs and every surface
 * draws. `mount` (the file store's mount stack) and `workers` (the day-2 workers' stacks) go before `destroy`;
 * the installer's records after the cloud's; `files` last.
 */
export const CLUSTER_TEARDOWN_STEPS = ['mount', 'workers', 'destroy', 'dns', 'image', 'volumes', 'stack', 'compartment', 'installer', 'files'] as const;

/** One of a cluster's teardown steps. */
export type ClusterTeardownStep = typeof CLUSTER_TEARDOWN_STEPS[number];

/** One teardown step, where it stands: `not done`, `running`, `done`, `skipped` (nothing of it to remove) or `failed`. */
export const teardownStepSchema = z.object({
  /** The kernel's step name (`mount`, `workers`, `destroy`, `dns`, … `files`), in the order they run. */
  name: z.string(),
  state: z.string(),
  started: z.string().nullable(),
  ended: z.string().nullable(),
  /** What went, or why it failed, in a line. */
  note: z.string().nullable(),
  /** What it waits on while it runs, as it last said (`Resource Manager destroy job in progress · <its last log line>`); null when it is not running or has said nothing; absent from an older daemon. */
  waiting: z.string().nullable().optional(),
});

/**
 * Where a ChRIS stands, in one word, from its deploy's phases: SERVING once
 * its smoke journey passed; DEPLOYING while a phase runs; FAILED when one
 * failed; PARTLY DEPLOYED with phases done and phases not; NOT DEPLOYED before.
 */
export const CHRIS_CONDITIONS = ['NOT DEPLOYED', 'DEPLOYING', 'PARTLY DEPLOYED', 'FAILED', 'SERVING'] as const;

/** Where Orthanc keeps its studies on a cluster: beside CUBE's files (`shared`), or on a disk of its own, by its GiB. */
export const studiesPlaceSchema = z.union([z.literal('shared'), z.number()]);

/** One part of a ChRIS on a cluster (`Orthanc`), what it does in plain words, and whether it runs. */
export const chrisPartSchema = z.object({ name: z.string(), what: z.string(), up: z.boolean() });

/** One ChRIS that stands on a foundation, by its own name, with its deploy's phases (`deploy`, `seed`, `smoke`) in the order they run. */
export const foundationChrisSchema = z.object({
  name: z.string(),
  /** CUBE's API, once its deploy put it up. */
  url: z.string().nullable(),
  /** Where people sign in, once a deploy put porter up; null while it has none, and absent from an older daemon. */
  porter: z.string().nullable().optional(),
  /** On a cluster, whether its addresses carry a certificate browsers trust; absent elsewhere, and from an older daemon. */
  trusted: z.boolean().optional(),
  /** On a cluster, whether each person who signs in gets a pod of their own; absent elsewhere, and from an older daemon. */
  berths: z.boolean().optional(),
  condition: z.enum(CHRIS_CONDITIONS),
  /** What was put on it (`minimal`): the profile its deploy goes on with; absent from an older daemon. */
  profile: z.string().optional(),
  /** Where its Orthanc keeps the studies; absent before a deploy placed them, and from an older daemon. */
  studies: studiesPlaceSchema.optional(),
  /** Its parts, as its last deploy saw them come up; absent before one, and from an older daemon. */
  parts: z.array(chrisPartSchema).optional(),
  /** The jobs of its last deploy on a cluster, in the order they run, each with what it does as its note; absent before one, and from an older daemon. */
  tasks: z.array(teardownStepSchema).optional(),
  phases: z.array(teardownStepSchema),
});

/** One pool of nodes in a spec. */
export const nodePoolSchema = z.object({
  count: z.number(),
  vcpu: z.number(),
  ramGib: z.number(),
  bootGib: z.number(),
  bootTier: z.string(),
});

/** A cluster's spec: the cluster and the ChRIS on it. */
export const clusterSpecSchema = z.object({
  family: z.string(),
  /** Whether OpenShift installs (or was installed) in FIPS mode: fixed at install. */
  fips: z.boolean(),
  controlPlane: nodePoolSchema,
  workers: nodePoolSchema,
  chris: z.object({ dataGib: z.number(), databaseGib: z.number(), queueGib: z.number() }),
});

/**
 * The least a node of one pool may be: its vCPUs and its memory in GiB.
 *
 * @example
 * ```ts
 * const plane: NodeMinimum = CLUSTER_NODE_MINIMUMS.controlPlane; // { vcpu: 4, ramGib: 16 }
 * ```
 */
export interface NodeMinimum {
  /** The fewest vCPUs. */
  readonly vcpu: number;
  /** The least memory, in GiB. */
  readonly ramGib: number;
}

/**
 * The least a node of each pool of a cluster may be.
 *
 * @example
 * ```ts
 * const least: NodeMinimums = CLUSTER_NODE_MINIMUMS;
 * ```
 */
export interface NodeMinimums {
  /** A control-plane node's least. */
  readonly controlPlane: NodeMinimum;
  /** A worker's least. */
  readonly workers: NodeMinimum;
}

/**
 * The least each node of a cluster may be, one source for the engine that
 * refuses a smaller one (`cluster new`) and the screens that size one
 * (ARGUS's SIZE marks it on each lever). The numbers are Red Hat's
 * documented minimum resource requirements for an OpenShift Container
 * Platform cluster (docs.redhat.com, the installation guides' "Minimum
 * resource requirements for cluster installation"): a control-plane node
 * 4 vCPU and 16 GB of RAM, a compute (worker) node 2 vCPU and 8 GB.
 */
export const CLUSTER_NODE_MINIMUMS: Readonly<NodeMinimums> = {
  controlPlane: { vcpu: 4, ramGib: 16 },
  workers: { vcpu: 2, ramGib: 8 },
};

/** One kind of resource a plan touches, and how. */
export const planGroupSchema = z.object({
  /** `create`, `replace`, `change`, `drift` or `destroy`. */
  action: z.string(),
  kind: z.string(),
  count: z.number(),
  /** The resources' names, as many as the plan gives. */
  names: z.array(z.string()),
});

/** The last infrastructure plan, counted, with drift apart from real change. */
export const planSummarySchema = z.object({
  create: z.number(),
  replace: z.number(),
  change: z.number(),
  drift: z.number(),
  destroy: z.number(),
  groups: z.array(planGroupSchema),
  /** When it was made, when known. */
  at: z.string().nullable(),
});

/** One of `cluster verify`'s checks. */
export const verifyCheckSchema = z.object({
  name: z.string(),
  /** True passed, false failed, null not run. */
  ok: z.boolean().nullable(),
  detail: z.string(),
  /** `reads` or `writes`. */
  how: z.string(),
});

/** One OpenShift cluster. */
export const clusterSummarySchema = z.object({
  name: z.string(),
  /** Its folder in the session (`/net/oci/fnndsc/clusters/harbor`). */
  path: z.string(),
  /** The cluster's DNS name, or null when its settings do not say. */
  cluster: z.string().nullable(),
  /** The last step done, or null when none is. */
  lastDone: z.string().nullable(),
  steps: z.array(clusterStepSchema),
  /** Its compartment's live resources by kind, or null when not counted. */
  resources: z.record(z.string(), z.number()).nullable(),
  /** When `resources` was counted in the tenancy, or null when it was not; absent from an older daemon. */
  resourcesAt: z.string().nullable().optional(),
  /** What it costs at list price, an hour and so far, or null when not priced; absent from an older daemon. */
  cost: z.object({ hourly: z.number(), soFar: z.number(), currency: z.string() }).nullable().optional(),
  // What the TD controller draws, beyond the tile's glance; each absent from an older daemon.
  /** Where it stands in one word. */
  condition: z.enum(CLUSTER_CONDITIONS).optional(),
  /** Whether money runs: its machines are made and not torn down. */
  billing: z.boolean().optional(),
  /** `built` here, `adopted` (built elsewhere, planned against only), or `found` (in the tenancy by its tag, not adopted: reads only); one this surface does not know (an older daemon's `checkout`) reads as absent, the cluster kept. */
  origin: z.enum(['built', 'adopted', 'found']).optional().catch(undefined),
  /** Whether teardown is refused until `cluster protect <name> off`. */
  protected: z.boolean().optional(),
  /** When the lock was set, and whether the tenancy holds it (false: this host only); null for a cluster kept nowhere here; absent from an older daemon. */
  lock: z.object({ at: z.string(), kept: z.boolean() }).nullable().optional(),
  /** The verbs refused for this cluster, by name, with why. */
  refused: z.record(z.string(), z.string()).optional(),
  region: z.string().nullable().optional(),
  compartment: z.string().nullable().optional(),
  /** When its teardown removed what it built, or null. */
  gone: z.string().nullable().optional(),
  /** The teardown, once one has started: when, and each of its steps where it stands; null when none has. */
  teardown: z.object({ started: z.string(), steps: z.array(teardownStepSchema) }).nullable().optional(),
  /** The folder on the host its record and credentials are kept in, or null for one kept nowhere here; absent from an older daemon. */
  folder: z.string().nullable().optional(),
  /** The last teardown refused for a reason of the world, with when and why, until one starts; absent from an older daemon. */
  teardownRefused: z.object({ at: z.string(), why: z.string() }).nullable().optional(),
  spec: clusterSpecSchema.nullable().optional(),
  /** The first step not done, or null when every step is, or when the cluster is not built on here (adopted, torn down, found). */
  next: z.string().nullable().optional(),
  /** The step from which billing starts. */
  billingStep: z.string().optional(),
  /** The build's task while it runs (`/proc/steps/<name>-build`), with the step running and since when. */
  running: z.object({ job: z.string(), step: z.string().nullable(), since: z.string().nullable() }).nullable().optional(),
  plan: planSummarySchema.nullable().optional(),
  /** The last `cluster verify`, check by check. */
  verify: z.object({ at: z.string().nullable(), checks: z.array(verifyCheckSchema) }).nullable().optional(),
  /** The question the engine has put and waits on, or null. */
  asking: z.string().nullable().optional(),
  /** The kinds of resource kept on purpose in its compartment after its teardown (`cluster keep`), which do not hold it out of retirement; absent from an older daemon. */
  kept: z.array(z.string()).optional(),
  /** For a cluster GONE: what is still live in its compartment and not kept on purpose, by kind; null when not counted; absent while it stands. */
  leftovers: z.record(z.string(), z.number()).nullable().optional(),
  /** Whether it is retired: GONE, and nothing left of it but what is kept on purpose. A retired cluster is history, listed apart; absent from an older daemon. */
  retired: z.boolean().optional(),
  /** The ChRIS that stand on it, by name; absent from an older daemon. */
  chris: z.array(foundationChrisSchema).optional(),
  /** CUBE's public host when it was given one beyond the cluster's own (D20), from the records its deploy pointed there; null when none; absent from an older daemon. */
  cubeHost: z.string().nullable().optional(),
  /** The name people sign in at when it was given one beyond the cluster's own; null when none; absent from an older daemon. */
  porterHost: z.string().nullable().optional(),
  /** Whether ChRIS's files go on a file store, which grows as they come and bills by the GB they fill; absent from an older daemon. */
  fileStore: z.boolean().optional(),
  /** The file system a teardown kept, which still bills per GB it holds, or null when none is kept; absent from an older daemon. */
  filesKept: z.string().nullable().optional(),
});

/** What `cluster status` answers. */
export const clustersModelSchema = z.object({
  clusters: z.array(clusterSummarySchema),
});

/**
 * The event a build shows its cluster by, on every change and before every
 * question it asks: one cluster's summary as the host knows it without asking
 * the cloud, so `resources` is null and `cost` absent (the last `cluster
 * status` holds them). A surface that missed events reads `cluster status`.
 */
export const STRATUS_CLUSTER_STATE_EVENT = 'stratus.cluster.state' as const;

/** The model kind `cluster size` carries. */
export const STRATUS_CLUSTER_SIZE_MODEL_KIND = 'stratus.cluster.size' as const;

/** What `cluster size` answers: what a spec is sized against, so a surface redraws fit and cost as its levers move. */
export const clusterSizeModelSchema = z.object({
  region: z.string(),
  /** The family sized for. */
  family: z.string(),
  /** The families the region has a flexible shape for. */
  families: z.array(z.string()),
  /** vCPU per core the cloud bills by. */
  vcpuPerCore: z.number(),
  /** The flexible shape's ranges per node. */
  cores: z.object({ min: z.number(), max: z.number() }).nullable(),
  memoryGib: z.object({ min: z.number(), max: z.number() }).nullable(),
  /** Each availability domain, with what its limits leave free (null when not said). */
  zones: z.array(z.object({ zone: z.string(), coresFree: z.number().nullable(), memoryFree: z.number().nullable() })),
  /** The family's price, or null when not in the price list. */
  price: z.object({ vcpuHour: z.number(), gibHour: z.number(), currency: z.string() }).nullable(),
  /** Storage and load balancing, or null when not priced. */
  services: z.object({ volumeGibMonth: z.number(), vpuGibMonth: z.number(), balancerHour: z.number(), balancerMbpsHour: z.number(), /** A GB of file storage a month, when the list prices it: ChRIS's files then bill as they fill. */ fileGbMonth: z.number().optional() }).nullable(),
  /** The spec a new cluster starts from. */
  start: clusterSpecSchema,
  /** Why a new cluster cannot have FIPS on, when it cannot: a surface draws FIPS off with this reason and offers nothing to press. */
  fipsRefused: z.string().optional(),
  /** The DNS zone a new cluster's names live under unless another is named: the session's, else the tenancy's only one; null when there is none to default to. */
  baseDomain: z.string().nullable(),
  /** The DNS zones the tenancy holds, by name; absent when the cloud cannot say. */
  dnsZones: z.array(z.string()).optional(),
});

/** The model kind `capacity` carries. */
export const STRATUS_CAPACITY_MODEL_KIND = 'stratus.capacity' as const;

/** One limit a shape draws on, in one place. */
export const capacityRowSchema = z.object({
  /** The shape family (`E5`). */
  family: z.string(),
  /** The limit (`standard-e5-core-count`). */
  limit: z.string(),
  /** The zone it applies in, or null for a region-wide limit. */
  zone: z.string().nullable(),
  /** What the limit permits. */
  value: z.number(),
  /** How much is spent and left; null when the cloud does not say. */
  used: z.number().nullable(),
  available: z.number().nullable(),
});

/** What `capacity` answers. */
export const capacityModelSchema = z.object({
  region: z.string(),
  rows: z.array(capacityRowSchema),
});

/** The model kind `host status` carries. */
export const STRATUS_HOSTS_MODEL_KIND = 'stratus.hosts' as const;

/**
 * A CUBE found running on a declared host: read from the host's container
 * engine and asked over HTTP, never deployed by stratus. Stratus holds no
 * secret for it and offers no verb that changes it.
 */
export const foundCubeSchema = z.object({
  /** The declared host it runs on. */
  host: z.string(),
  /** Its container's name. */
  container: z.string(),
  /** The image it runs (`fnndsc/cube:6.11.0`). */
  image: z.string(),
  /** The image's tag, its version (`latest` when the image names none). */
  version: z.string(),
  /** The port the host publishes it on, or null when it publishes none. */
  port: z.number().nullable(),
  /** Its API's address (`http://<address>:<port>/api/v1/`), or null when it publishes no port. */
  url: z.string().nullable(),
  /** The HTTP status its API answered with, or null when nothing answered (or it was not asked). */
  status: z.number().nullable(),
  /** True when its API gave any HTTP answer. */
  up: z.boolean(),
  /** Found on a host, not deployed by stratus: read-only. */
  origin: z.literal('found'),
});

/** A host stratus did not build, declared with `host new`, and what its last read found. */
export const hostSummarySchema = z.object({
  name: z.string(),
  /** How it is reached: this machine directly, or over ssh. */
  reach: z.enum(['local', 'ssh']),
  /** Its address: `localhost` for the local host. */
  address: z.string(),
  /** The ssh user, or null for the local host. */
  user: z.string().nullable(),
  /** The ssh key file named at its declaration, or null for ssh's own choice. */
  key: z.string().nullable(),
  /** When it was declared. */
  declared: z.string(),
  /** When it was read, or null when only its record is shown. */
  read: z.string().nullable(),
  /** Whether it answered; null when not read. */
  reachable: z.boolean().nullable(),
  /** Why it was not reached, or no engine was read; null when nothing went wrong. */
  why: z.string().nullable(),
  /** Its container engine and version, or null when none answered. */
  engine: z.object({ name: z.enum(['docker', 'podman']), version: z.string().nullable() }).nullable(),
  /** The CUBEs found running on it. */
  cubes: z.array(foundCubeSchema),
});

/** What `host status` answers. */
export const hostsModelSchema = z.object({
  hosts: z.array(hostSummarySchema),
});

export type ClusterStep = z.infer<typeof clusterStepSchema>;
export type TeardownStepModel = z.infer<typeof teardownStepSchema>;
export type ClusterCondition = typeof CLUSTER_CONDITIONS[number];
export type ClusterSpecModel = z.infer<typeof clusterSpecSchema>;
export type PlanSummary = z.infer<typeof planSummarySchema>;
export type VerifyCheckModel = z.infer<typeof verifyCheckSchema>;
export type ClusterSizeModel = z.infer<typeof clusterSizeModelSchema>;
export type ClusterSummary = z.infer<typeof clusterSummarySchema>;
/** Where a ChRIS stands, in one word. */
export type ChrisCondition = typeof CHRIS_CONDITIONS[number];
/** One ChRIS on a foundation, as a foundation's status carries it. */
export type FoundationChris = z.infer<typeof foundationChrisSchema>;
/** One part of a ChRIS on a cluster. */
export type ChrisPart = z.infer<typeof chrisPartSchema>;
/** Where Orthanc keeps its studies on a cluster. */
export type StudiesPlace = z.infer<typeof studiesPlaceSchema>;
export type ClustersModel = z.infer<typeof clustersModelSchema>;
export type CapacityRow = z.infer<typeof capacityRowSchema>;
/** What `capacity` answers. */
export type CapacityModel = z.infer<typeof capacityModelSchema>;
/** A CUBE found running on a declared host, read-only. */
export type FoundCube = z.infer<typeof foundCubeSchema>;
/** A declared host and what its last read found. */
export type HostSummary = z.infer<typeof hostSummarySchema>;
/** What `host status` answers. */
export type HostsModel = z.infer<typeof hostsModelSchema>;
