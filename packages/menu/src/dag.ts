/**
 * @file The DAG model vocabulary: compute graphs as typed envelope payloads.
 *
 * ChRIS is a data-state machine and the execution DAG is its central object:
 * nodes are plugin (instances), edges are data states flowing between their
 * directories. Two commands project that object onto the wire — a registered
 * pipeline's authored template (`pipeline.diagram`) and a feed's live
 * instance graph (`feed.dag`) — and both share one structural core so a
 * renderer owns a single traversal and layout path.
 *
 * Models carry topology, addresses, status, and metrics — never layout.
 * How a graph is drawn (ranked tiers, a force-settled molecule, a header
 * miniature) is a surface concern; the model must serve them all.
 *
 * @module
 */
import { z } from 'zod';

/**
 * The structural core every DAG node shares: identity, a label, and its
 * incoming edges. `parentIds` carries the primary data-flow edges;
 * `joinParentIds` carries additional (topological join) edges, drawn
 * differently but traversed the same.
 */
export const dagNodeCoreSchema = z.object({
  id: z.string(),
  label: z.string(),
  parentIds: z.array(z.string()),
  joinParentIds: z.array(z.string()),
});

/** One stored default argument on an authored pipeline node. */
export const dagArgumentSchema = z.object({
  name: z.string(),
  value: z.unknown(),
});

/** A node in a registered pipeline's authored template. */
export const pipelineDiagramNodeSchema = dagNodeCoreSchema.extend({
  pluginName: z.string(),
  pluginVersion: z.string().optional(),
  arguments: z.array(dagArgumentSchema).optional(),
});

/**
 * The `pipeline.diagram` model: a registered pipeline's authored DAG.
 * Static — it describes what would run, not anything running.
 */
export const pipelineDiagramModelSchema = z.object({
  name: z.string(),
  pipelineId: z.number().optional(),
  nodes: z.array(pipelineDiagramNodeSchema),
});

/**
 * A live node's execution state. Open-world: an unrecognized status from a
 * newer daemon degrades to 'unknown' rather than failing the parse.
 */
export const DAG_NODE_STATUSES = [
  'created',
  'waiting',
  'scheduled',
  'started',
  'registeringFiles',
  'finishedSuccessfully',
  'finishedWithError',
  'cancelled',
  'unknown',
] as const;

export const dagNodeStatusSchema = z.enum(DAG_NODE_STATUSES).catch('unknown');

/**
 * The CUBE job statuses of a job that has not finished yet: it is queued,
 * running, or registering its output files.
 */
export const DAG_LIVE_STATUSES = ['created', 'waiting', 'scheduled', 'started', 'registeringFiles'] as const;

/** The CUBE job statuses of a job that will not change again. */
export const DAG_SETTLED_STATUSES = ['finishedSuccessfully', 'finishedWithError', 'cancelled'] as const;

/** What CUBE's error codes say, for those that end a job as cancelled. */
const JOB_ERRORS: Readonly<Record<string, string>> = {
  CODE01: 'ChRIS could not start it',
  CODE02: 'ChRIS lost touch with it',
  CODE03: 'its output could not be fetched',
  CODE04: 'its output came back damaged',
  CODE07: 'its output could not be stored',
  CODE10: 'its state could not be read',
  CODE13: 'it ran past the time limit',
  CODE14: 'its output was incomplete',
  CODE15: 'its output could not be listed',
  CODE16: 'its output did not match what was announced',
};

/**
 * Why a job was cancelled, in words, with CUBE's own code beside them. CUBE
 * gives a code only when it cancelled the job itself.
 *
 * @param code - CUBE's `error_code`; empty or absent when it gave none.
 * @returns The reason.
 *
 * @example
 * ```ts
 * jobCancelled_say('CODE01'); // 'ChRIS could not start it (CODE01)'
 * ```
 */
export function jobCancelled_say(code: string | null | undefined): string {
  if (code === undefined || code === null || code === '') return 'ChRIS gave no error: someone stopped it, or a job before it did not finish';
  return `${JOB_ERRORS[code] ?? 'ChRIS gave up on it'} (${code})`;
}

const LIVE: ReadonlySet<string> = new Set(DAG_LIVE_STATUSES);
const SETTLED: ReadonlySet<string> = new Set(DAG_SETTLED_STATUSES);

/**
 * Whether a CUBE job status names a job that has not finished.
 *
 * @param status - A status word as CUBE or the wire reports it; may be absent.
 * @returns True for one of `DAG_LIVE_STATUSES`; false for settled, `unknown`, or any other word.
 *
 * @example
 * ```ts
 * dagStatus_isLive('waiting');  // true
 * dagStatus_isLive('cancelled'); // false
 * ```
 */
export function dagStatus_isLive(status: string | null | undefined): boolean {
  return typeof status === 'string' && LIVE.has(status);
}

/**
 * Whether a CUBE job status names a job that will not change again.
 *
 * @param status - A status word as CUBE or the wire reports it; may be absent.
 * @returns True for one of `DAG_SETTLED_STATUSES`; false for live, `unknown`, or any other word.
 *
 * @example
 * ```ts
 * dagStatus_isSettled('finishedWithError'); // true
 * dagStatus_isSettled('started');           // false
 * ```
 */
export function dagStatus_isSettled(status: string | null | undefined): boolean {
  return typeof status === 'string' && SETTLED.has(status);
}

/**
 * Roll-up of an isomorphic ×N group collapsed behind one rendered node.
 * Present only when `count > 1`; error visibility is not optional — a group
 * carrying failures lists its first anomalous members for jump-to-error.
 */
export const dagNodeTallySchema = z.object({
  count: z.number(),
  done: z.number(),
  error: z.number(),
  running: z.number(),
  /** Cancelled, by a person or by ChRIS; absent from an older daemon, which counts them as `other`. */
  cancelled: z.number().optional(),
  other: z.number(),
  anomalies: z.array(z.object({ id: z.string(), status: dagNodeStatusSchema })).optional(),
});

export type DagNodeTally = z.infer<typeof dagNodeTallySchema>;

/** Per-node measurables that scale a molecule rendering. */
export const dagNodeMetricsSchema = z.object({
  computeSeconds: z.number().optional(),
  dataBytes: z.number().optional(),
});

/**
 * A node in a feed's live instance graph. `vfsPath` is the node's data
 * space — the same address the terminal and the files panel navigate, which
 * is what makes "fly into a node" a `cd` rather than a new machine.
 */
export const feedDagNodeSchema = dagNodeCoreSchema.extend({
  instanceId: z.number(),
  pluginName: z.string(),
  pluginVersion: z.string().optional(),
  status: dagNodeStatusSchema,
  vfsPath: z.string(),
  metrics: dagNodeMetricsSchema.optional(),
  tally: dagNodeTallySchema.optional(),
  /** Where the job ran; `mixed` for a group whose members ran on different resources. */
  computeResource: z.string().optional(),
  /** Why the job was cancelled, in words; for a group, the reason of the first of its jobs that has one. */
  cancelledWhy: z.string().optional(),
});

/**
 * The `feed.dag` model: one feed's live execution graph. Topology arrives
 * once on the command envelope; status changes ride the typed progress
 * channel rather than re-sending the graph.
 */
export const feedDagModelSchema = z.object({
  feedId: z.number(),
  feedName: z.string(),
  nodes: z.array(feedDagNodeSchema),
});

/**
 * The `feed.indexing` model: a feed asked for while its topology is still
 * being indexed. The command returned at once (index movement never holds
 * the session's lane); the graph follows on the feed's watch when the walk
 * lands, and the prompt context carries the count meanwhile.
 */
export const feedIndexingModelSchema = z.object({
  feedId: z.number(),
  loaded: z.number(),
  total: z.number(),
  failed: z.string().optional(),
});

export type DagNodeCore = z.infer<typeof dagNodeCoreSchema>;
export type PipelineDiagramNode = z.infer<typeof pipelineDiagramNodeSchema>;
export type PipelineDiagramModel = z.infer<typeof pipelineDiagramModelSchema>;
export type DagNodeStatus = z.infer<typeof dagNodeStatusSchema>;
export type DagNodeMetrics = z.infer<typeof dagNodeMetricsSchema>;
export type FeedDagNode = z.infer<typeof feedDagNodeSchema>;
export type FeedDagModel = z.infer<typeof feedDagModelSchema>;
export type FeedIndexingModel = z.infer<typeof feedIndexingModelSchema>;

/** The envelope model kinds this vocabulary defines. */
export const DAG_MODEL_KINDS = {
  pipelineDiagram: 'pipeline.diagram',
  feedDag: 'feed.dag',
  feedIndexing: 'feed.indexing',
} as const;

/** One feed in the titled chooser list, from the process cache. */
export const feedListEntrySchema = z.object({
  id: z.number(),
  title: z.string(),
  owner: z.string(),
  status: z.string(),
  createdAt: z.string(),
  /** Shared with this identity since its last visit and not yet opened (NEW); absent when not. */
  new: z.boolean().optional(),
  /** Total output bytes across the feed's nodes; absent until its topology is resident. */
  sizeBytes: z.number().optional(),
  /** Wall span in seconds, first node start to last node end (or now, while running); absent until resident. */
  wallSeconds: z.number().optional(),
  /**
   * How much of the feed's work has settled, from CUBE's own job counters.
   *
   * Present whenever the feed row is, since the counters come with it —
   * unlike the totals above, which need resident topology. A feed with no
   * jobs at all reports zero of zero, which a surface shows as a track
   * with nothing in it rather than as no track: nothing has happened yet
   * is a different statement from there is no such thing.
   */
  jobsDone: z.number().optional(),
  jobsTotal: z.number().optional(),
  /**
   * How many of the settled jobs errored or were cancelled, so a surface
   * can show an errored feed's bar filled to the work that succeeded
   * (`jobsDone - jobsErrored`) rather than run it full in the error hue.
   */
  jobsErrored: z.number().optional(),
  /** How many of those were cancelled, which a surface says apart from a failure. */
  jobsCancelled: z.number().optional(),
  /**
   * The user's tags this feed wears, by name: read from the kernel's tags
   * index (one read per tag, never per feed). Absent when the index could
   * not be read, which a surface shows as no marks rather than as untagged.
   */
  tags: z.array(z.string()).optional(),
});

/**
 * The `feed.list` model: the cache-resident feed roster — id, title, and
 * derived status, with no CUBE round-trip. The DAG pane's chooser reads it;
 * the terminal reads the same command's rendered lines.
 */
export const feedListModelSchema = z.object({
  feeds: z.array(feedListEntrySchema),
});

export type FeedListEntry = z.infer<typeof feedListEntrySchema>;
export type FeedListModel = z.infer<typeof feedListModelSchema>;

/** The chooser model's envelope kind. */
export const FEED_LIST_MODEL_KIND = 'feed.list' as const;

/**
 * Where `proc jump` lands, or the places a bare number may mean: one
 * choice is a landing, several are a question the surface puts.
 */
export const procJumpModelSchema = z.object({
  target: z.string(),
  choices: z.array(z.object({
    kind: z.enum(['feed', 'node']),
    feedId: z.number(),
    nodeId: z.number().optional(),
    name: z.string(),
    title: z.string(),
  })),
});

/** The parsed `proc jump` model. */
export type ProcJumpModel = z.infer<typeof procJumpModelSchema>;

/** Model kind tag for {@link ProcJumpModel}. */
export const PROC_JUMP_MODEL_KIND = 'proc.jump' as const;

/**
 * The space of everything run here: every feed the index holds, as it
 * landed — its size, its status, and the shape of its pipeline. A surface
 * draws it as a tree, branches by pipeline shape, feeds as leaves.
 */
export const procJobGroupSchema = z.object({
  plugin: z.string(),
  count: z.number(),
  /** How many of the count ended in error; zero from a daemon that predates it. */
  errored: z.number().default(0),
  status: z.string(),
  parent: z.number().nullable(),
});
/** What a feed's data is: its format, and for DICOM its modality and series description. */
export const procFeedDataSchema = z.object({
  format: z.enum(['dicom', 'nifti', 'mgz', 'jpeg', 'png', 'other', 'unknown']),
  modality: z.string().optional(),
  seriesDescription: z.string().optional(),
  /** Why the format is `unknown` or `other`, in words. */
  reason: z.string().optional(),
  /** The feed whose output this feed's data is: its lineage, when it began from another feed's work. */
  sourceFeed: z.number().optional(),
});
export type ProcFeedData = z.infer<typeof procFeedDataSchema>;
export const procUniverseFeedSchema = z.object({
  id: z.number(),
  /** The feed's name; empty from a daemon that predates it. */
  title: z.string().default(''),
  jobs: z.number(),
  status: z.string(),
  chain: z.array(z.string()),
  /** The feed's jobs collapsed by plugin per place in the pipeline: its shape, with counts. */
  groups: z.array(procJobGroupSchema).default([]),
  /** When the feed was made (ISO 8601): the order a replay reveals the space in; empty from a daemon that predates it. */
  createdAt: z.string().default(''),
  /**
   * What the feed's data is, once the index has read it: the format, and
   * for DICOM the modality and series description; absent until read, and
   * from a daemon that predates it.
   */
  data: procFeedDataSchema.optional(),
});
export const procUniverseModelSchema = z.object({
  feeds: z.array(procUniverseFeedSchema),
  /** Whether the index is whole; false while it still warms. */
  whole: z.boolean(),
});
export type ProcJobGroup = z.infer<typeof procJobGroupSchema>;
export type ProcUniverseFeed = z.infer<typeof procUniverseFeedSchema>;
export type ProcUniverseModel = z.infer<typeof procUniverseModelSchema>;
export const PROC_UNIVERSE_MODEL_KIND = 'proc.universe' as const;

/**
 * Where a surface last laid the universe out under one layout, as the
 * session keeps it: a surface that finds it draws at once, and settles only
 * what is new since.
 */
export const procLayoutModelSchema = z.object({
  /** The layout: `galaxy`, `spokes`, `constellations`, ... */
  name: z.string(),
  /** Every node's place by the surface's node id; null when none is kept. */
  positions: z.record(z.string(), z.tuple([z.number(), z.number(), z.number()])).nullable(),
  /** When it was kept (ISO 8601); null when none is. */
  writtenAt: z.string().nullable(),
  /** How far the session has come laying it out, while it does; absent or null otherwise. */
  laying: z.object({ nodes: z.number(), fraction: z.number() }).nullable().optional(),
});
export type ProcLayoutModel = z.infer<typeof procLayoutModelSchema>;
export const PROC_LAYOUT_MODEL_KIND = 'proc.layout' as const;
