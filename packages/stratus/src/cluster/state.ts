/**
 * @file A cluster's own state, kept on the daemon's host (docs/stratus.adoc,
 * D4): `$XDG_STATE_HOME/stratus/clusters/<name>/` holds `state.json` (the
 * spec as declared, the ids the build recorded and each step's history, one
 * document written whole, mode 600) and `auth/` (the secrets the build fetched, mode 600,
 * never served). The tree's `clusters/<name>/` is a view of that folder.
 *
 * Key components:
 * - ClusterRecord: what `state.json` holds.
 * - ClusterStore: the clusters this daemon builds, their records, specs and secrets.
 * - clustersRoot_derive, clustersRoot_settle: where they are kept.
 *
 * Typical usage:
 * ```ts
 * const store: ClusterStore = new ClusterStore(clustersRoot_derive());
 * const record: ClusterRecord | null = store.record_read('harbor');
 * ```
 *
 * Dependencies: the host's file system; the kept folders (`kept/specStore.ts`).
 *
 * @module
 */
import * as fs from 'fs';
import * as path from 'path';

import { xdgDir_resolve, recordFile_write } from '@fnndsc/fond';
import type { ActivityCount } from '@fnndsc/menu';
import { z } from 'zod';

import { specYaml_parse, specYaml_render, type ClusterSpec } from './spec.js';
import { keptDeclaration_write, keptDocument_write, KeptFolders, keptRecordSchema } from '../kept/specStore.js';

/** Where a step stands in a cluster this session builds. */
export type BuiltStepState = 'not done' | 'running' | 'done' | 'failed';

/** One step's history. */
export interface StepRecord {
  state: BuiltStepState;
  started?: string;
  ended?: string;
  /** What it rests on, or why it failed, in a line. */
  note?: string;
  /** What it waits on while it runs, in a line, as it last said (`1 of 3 hosts registered, 0 ready`); read only while it runs. */
  waiting?: string;
  /** How far it has come while it runs, counted, as it last said (a transfer's megabytes); read only while it runs. */
  progress?: ActivityCount;
}

/**
 * What `state.json` holds.
 *
 * @example
 * const record: ClusterRecord = { name: 'harbor', created, region: 'us-ashburn-1', baseDomain: 'oci.example.org', steps: {}, ids: {}, protected: true };
 */
export interface ClusterRecord {
  /** The cluster's name, its cluster's name and a DNS label. */
  name: string;
  /** When `cluster new` wrote it. */
  created: string;
  /** The region it is built in. */
  region: string;
  /** The DNS zone its cluster's names live under. */
  baseDomain: string;
  /** Each step's history, by name. */
  steps: Record<string, StepRecord>;
  /** What the build recorded for later steps (the installer's ids, the stack's, the ISO object, the workers installed with it). */
  ids: Record<string, string>;
  /** When the operator answered yes to the cost of the first billing step. */
  billingAccepted?: string;
  /** When the operator answered yes to what a build makes before it bills (the compartment, the records at Red Hat, the discovery ISO and its link, the plan). */
  buildAccepted?: string;
  /** The compartment its resources live in, when known. */
  compartmentId?: string;
  /** When its spec was last declared again (`cluster new` on a kept cluster); after a build, the build has a change to plan. */
  declared?: string;
  /** Where it was adopted from, and when: built elsewhere, never built on here. */
  adopted?: { from: string; at: string };
  /** The teardown, once one has started: when, and each of its steps as it begins and ends (resumed from the first not done). */
  teardown?: TeardownRecord;
  /** When its teardown removed what it built. */
  gone?: string;
  /**
   * Whether teardown is refused. A cluster is born protected; `cluster
   * protect <name> off` lifts it, as its own line, so no single slip or
   * replayed line removes a tenant. Absent reads as protected.
   */
  protected?: boolean;
  /** The last teardown refused for a reason of the world (its volumes unreadable), with when and why; cleared when a teardown starts, so a screen coming back shows it. */
  teardownRefused?: { at: string; why: string };
  /** When the lock was last set; the tenancy keeps it (`kept/lock.ts`). */
  protectedAt?: string;
  /** The time of the lock the tenancy's vault last held, as last read. */
  lockKept?: string;
  /** The kinds of resource left in its compartment on purpose after its teardown (`cluster keep`): a DNS zone the next cluster takes, a bucket kept for its contents. */
  kept?: string[];
  /** When `kept` was last set. */
  keptAt?: string;
  /** The time of the kept parts the tenancy's vault last held, as last read; absent when it holds none. */
  keptHeld?: string;
  /** The records CUBE's public host was pointed here with, one per host, beyond the cluster's own (D20). */
  cubeRecords?: CubeRecordKept[];
  /** The time of the spec the tenancy's vault last held for this build of the name, as last read (`cluster/keep.ts`); absent when it holds none. */
  specKept?: string;
  /** Its history, oldest first: one line for each build's start and end and each teardown, the newest few kept (`cluster/keep.ts`). */
  history?: ClusterEvent[];
}

/**
 * One line of a cluster's history: when, and what happened, in a few plain words.
 *
 * @example
 * ```ts
 * const line: ClusterEvent = { at: '2026-12-19T03:10:00.000Z', what: 'build ended: every step done' };
 * ```
 */
export interface ClusterEvent {
  /** When it happened. */
  at: string;
  /** What happened. */
  what: string;
}

/**
 * A DNS record a ChRIS deploy pointed CUBE's public host at the cluster with,
 * beyond the cluster's own `*.apps` (docs/stratus.adoc, D20): written by
 * stratus in the cluster's zone, which the cluster's teardown removes, or one
 * the operator adds by hand at another DNS host, which the teardown names.
 *
 * @example
 * ```ts
 * const kept: CubeRecordKept = { name: 'blt.chrisproject.org', type: 'CNAME', target: 'cube.apps.blt.oci.chrisproject.org', written: false };
 * ```
 */
export interface CubeRecordKept {
  /** The record's name: CUBE's host, or porter's. */
  name: string;
  /** A in the cluster's zone, or at a zone's apex; CNAME below a zone's apex at another DNS host. */
  type: 'A' | 'CNAME';
  /** What it answers: the apps load balancer's address, or the cluster's own CUBE host. */
  target: string;
  /** True when stratus wrote it in the cluster's zone; false when it is the operator's to add and drop. */
  written: boolean;
  /** The registrar whose API a deploy wrote it through (`GoDaddy`), outside the cluster's zone; absent when by hand. */
  registrar?: string;
  /** True for the name people sign in at (`--porter-host`); absent for CUBE's. */
  porter?: boolean;
}

/** One teardown step's history: `skipped` when there was nothing of it to remove. */
export interface TeardownStepRecord {
  state: 'running' | 'done' | 'skipped' | 'failed';
  started?: string;
  ended?: string;
  /** What went, or why it failed, in a line. */
  note?: string;
  /** What it waits on while it runs, as it last said (a Resource Manager job's state and last log line); dropped when it ends. */
  waiting?: string;
}

/** A teardown's history on the record. */
export interface TeardownRecord {
  started: string;
  steps: Record<string, TeardownStepRecord>;
}

/**
 * The folder a daemon keeps its clusters in.
 *
 * @param env - The environment.
 * @returns `$XDG_STATE_HOME/stratus/clusters`, or `~/.local/state/stratus/clusters`.
 */
export function clustersRoot_derive(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(xdgDir_resolve('state', env), 'stratus', 'clusters');
}

/**
 * Moves the folder clusters were kept in while they were called domains
 * (`stratus/domains/`) to `root`, once: when the old folder stands and the
 * new one does not. Porter keeps a state folder per person, so the move is
 * made where each daemon starts rather than by hand.
 *
 * @param root - The clusters' folder, `stratus/clusters/`.
 * @returns True when the old folder was moved.
 */
export function clustersRoot_settle(root: string): boolean {
  const former: string = path.join(path.dirname(root), 'domains');
  if (fs.existsSync(root) || !fs.existsSync(former)) return false;
  fs.renameSync(former, root);
  return true;
}

/** The freeform tag a build or an adoption puts on a cluster's stack and its compartment, `mise-cluster=<name>`: how a session finds the tenancy's clusters. */
export const CLUSTER_TAG: string = 'mise-cluster';

/** A cluster's `state.json` as it is read back: what every record carries, its domain, its steps and the handles a build reads; the rest kept. */
const clusterRecordSchema = keptRecordSchema.extend({
  baseDomain: z.string(),
  steps: z.record(z.string(), z.looseObject({ state: z.enum(['not done', 'running', 'done', 'failed']) })),
  ids: z.record(z.string(), z.string()),
});

/**
 * A cluster's spec as written and as read: its text, kept even when it does not parse.
 *
 * @example
 * ```ts
 * const read: ClusterSpecRead = { text: 'family: E5\n', spec: null, error: 'line 2: …' };
 * ```
 */
export interface ClusterSpecRead {
  /** The spec's text, as declared. */
  readonly text: string;
  /** The spec, or null when the text does not parse. */
  readonly spec: ClusterSpec | null;
  /** Why it does not parse. */
  readonly error?: string;
}

/** Each secret store's noun, held beside it so a store stays taken by its public shape (as `kept/specStore.ts` holds its own). */
const SECRET_NOUNS: WeakMap<object, string> = new WeakMap();

/**
 * Kept folders whose every one keeps secrets under `auth/` beside its
 * document (mode 600, never served): a cluster's (the kubeconfig, the
 * administrator's password), a ChRIS's (its admin's and test user's passwords).
 *
 * @example
 * ```ts
 * class ChrisStore extends SecretFolders<ChrisRecord> { constructor(root: string) { super(root, 'ChRIS', chrisStoreRecordSchema); } }
 * ```
 */
export abstract class SecretFolders<Record extends { name: string }> extends KeptFolders<Record> {
  /**
   * @param root - The folder they live in.
   * @param noun - What is kept, in a word, for the refusals.
   * @param recordSchema - What a record's `state.json` must read as.
   */
  constructor(root: string, noun: string, recordSchema: z.ZodType<Record>) {
    super(root, (): string => noun, recordSchema);
    SECRET_NOUNS.set(this, noun);
  }

  /**
   * Makes one: its folder and `auth/`, owner-only, and its first document.
   *
   * @param record - Its first state.
   * @param spec - Its spec, for a kind that declares one.
   * @throws {Error} When one of that name is already kept.
   *
   * @example
   * ```ts
   * store.create({ name: 'harbor', created, region, baseDomain, steps: {}, ids: {} }, SPEC_DEFAULT);
   * ```
   */
  create(record: Record, spec?: ClusterSpec): void {
    const folder: string = this.folder_derive(record.name);
    if (fs.existsSync(path.join(folder, 'state.json'))) throw new Error(`${record.name}: a ${SECRET_NOUNS.get(this) ?? 'record'} of that name is already kept (${folder})`);
    fs.mkdirSync(path.join(folder, 'auth'), { recursive: true, mode: 0o700 });
    // The spec and the first state, one document, one write.
    keptDocument_write(this.folder_derive(record.name), record, spec === undefined ? undefined : specYaml_render(spec));
  }

  /**
   * Keeps one of its secrets.
   *
   * @param name - Its name.
   * @param file - Its file name under `auth/`.
   * @param text - Its content.
   */
  secret_write(name: string, file: string, text: string): void {
    const folder: string = path.join(this.folder_derive(name), 'auth');
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    recordFile_write(path.join(folder, file), text);
  }

  /**
   * Reads one of its secrets, for its own next step; never served.
   *
   * @param name - Its name.
   * @param file - Its file name under `auth/`.
   * @returns Its content, or null.
   */
  secret_read(name: string, file: string): string | null {
    const where: string = path.join(this.folder_derive(name), 'auth', file);
    return fs.existsSync(where) ? fs.readFileSync(where, 'utf-8') : null;
  }

  /**
   * The secrets kept, by name and host path; their content is never read here.
   *
   * @param name - Its name.
   * @returns The files.
   */
  secrets_list(name: string): Array<{ name: string; hostPath: string }> {
    const folder: string = path.join(this.folder_derive(name), 'auth');
    if (!fs.existsSync(folder)) return [];
    return fs.readdirSync(folder).sort().map((file: string): { name: string; hostPath: string } => ({ name: file, hostPath: path.join(folder, file) }));
  }
}

/** The clusters this daemon builds, on its host. */
export class ClusterStore extends SecretFolders<ClusterRecord> {
  /**
   * @param root - The folder the clusters live in.
   */
  constructor(root: string) {
    super(root, 'cluster', clusterRecordSchema);
  }

  /**
   * Declares a kept cluster's spec again: the spec and its `declared` in one write.
   *
   * @param name - The cluster.
   * @param spec - Its spec.
   * @param at - When it was declared.
   * @returns The record as saved.
   * @throws {Error} When none is kept.
   *
   * @example
   * ```ts
   * store.spec_declare('harbor', resized);
   * ```
   */
  spec_declare(name: string, spec: ClusterSpec, at: string = new Date().toISOString()): ClusterRecord {
    const kept: ClusterRecord | null = this.record_read(name);
    if (kept === null) throw new Error(`${name}: no such cluster`);
    const record: ClusterRecord = { ...kept, declared: at };
    keptDeclaration_write(this.folder_derive(record.name), record, specYaml_render(spec));
    return record;
  }

  /**
   * Starts a torn-down cluster over under its name: its last state is kept
   * beside it as `torn-down-<when>.json`, and the new record and spec are
   * written in its place.
   *
   * @param record - The new record.
   * @param spec - Its spec.
   * @returns Where the last state was kept.
   * @throws {Error} When none is kept, or the one kept is not torn down.
   *
   * @example
   * ```ts
   * store.record_renew({ name: 'blt', created, region, baseDomain, steps: {}, ids: {}, protected: true }, SPEC_DEFAULT);
   * ```
   */
  record_renew(record: ClusterRecord, spec: ClusterSpec): string {
    const kept: ClusterRecord | null = this.record_read(record.name);
    if (kept?.gone === undefined) throw new Error(`${record.name}: only a cluster torn down is started over`);
    const folder: string = this.folder_derive(record.name);
    const last: string = path.join(folder, `torn-down-${kept.gone.replace(/[:.]/g, '-')}.json`);
    recordFile_write(last, fs.readFileSync(path.join(folder, 'state.json'), 'utf-8'));
    keptDocument_write(folder, record, specYaml_render(spec));
    return last;
  }

  /**
   * A cluster's spec, as written and as read.
   *
   * @param name - The cluster.
   * @returns The text and the spec (or why it does not read, the text kept), or null when none is kept.
   *
   * @example
   * ```ts
   * const read: ClusterSpecRead | null = store.spec_read('harbor');
   * ```
   */
  spec_read(name: string): ClusterSpecRead | null {
    const text: string | null = this.specText_read(name);
    if (text === null) return null;
    const parsed = specYaml_parse(text);
    return 'spec' in parsed ? { text, spec: parsed.spec } : { text, spec: null, error: parsed.error };
  }
}
