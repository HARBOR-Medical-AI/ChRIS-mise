/**
 * @file A ChRIS kept by its own name (docs/stratus.adoc, d18-split): a ChRIS
 * is a thing with a name and a target, and the foundation is what it stands
 * on. `$XDG_STATE_HOME/stratus/chris/<name>/` holds `state.json` (its record:
 * the target, the profile, its address, when it was deployed and where each
 * of its deploy's phases stands) and `auth/` (its secrets, mode 600, never
 * served).
 *
 * The folder stands beside the clusters' and the VMs' (`stratus/clusters`,
 * `stratus/vms`), so a foundation's store finds the ChRIS that stand on it
 * without being handed a second store.
 *
 * Key components:
 * - ChrisRecord: what a ChRIS's `state.json` holds.
 * - ChrisStore: the ChRIS this daemon deployed, their records and secrets.
 * - chrisOn_list, foundationChris_model: the ChRIS on a foundation, as its status carries them.
 *
 * Typical usage:
 * ```ts
 * const chris: ChrisStore = chrisStore_beside(clusters.root);
 * const on: ChrisRecord[] = chrisOn_list(chris, { kind: 'cluster', name: 'harbor' });
 * ```
 *
 * Dependencies: the secret folders a cluster's store keeps too
 * (`cluster/state.ts`), which reach the host's disk for it.
 */
import * as path from 'path';

import { xdgDir_resolve } from '@fnndsc/fond';
import { chrisPartSchema, studiesPlaceSchema, type ChrisCondition, type ChrisPart, type FoundationChris, type StudiesPlace } from '@fnndsc/menu';
import { z } from 'zod';

import { ACME_ISSUERS, type AcmeAsk } from './acme.js';
import { SecretFolders, type StepRecord } from '../cluster/state.js';

/** The phases of a ChRIS's deploy, in the order they run. */
export const CHRIS_PHASES = ['deploy', 'seed', 'smoke'] as const;

/** One phase of a ChRIS's deploy. */
export type ChrisPhase = typeof CHRIS_PHASES[number];

/**
 * What a ChRIS stands on: a cluster, or a VM.
 *
 * @example
 * ```ts
 * const on: ChrisTargetRef = { kind: 'cluster', name: 'harbor' };
 * ```
 */
export interface ChrisTargetRef {
  /** The kind of foundation. */
  kind: 'cluster' | 'vm';
  /** The foundation's name. */
  name: string;
}

/**
 * One job of a deploy on a cluster, in the operator's words.
 *
 * @example
 * ```ts
 * const task: ChrisTask = { name: 'Certificate', what: 'Let\'s Encrypt issues one that browsers trust', state: 'not done' };
 * ```
 */
export interface ChrisTask {
  /** Its name. */
  name: string;
  /** What it does, or what is so once it is done. */
  what: string;
  /** Where it stands. */
  state: 'not done' | 'running' | 'done' | 'failed';
  /** When it began. */
  started?: string;
  /** When it ended. */
  ended?: string;
  /** What it waits for, while it runs. */
  waiting?: string;
}

/**
 * What a ChRIS's `state.json` holds.
 *
 * @example
 * ```ts
 * const record: ChrisRecord = { name: 'blt', created, target: { kind: 'cluster', name: 'harbor' }, profile: 'minimal', url: null, phases: {} };
 * ```
 */
export interface ChrisRecord {
  /** The ChRIS's name, its folder's. */
  name: string;
  /** When its first deploy was asked for. */
  created: string;
  /** The foundation it stands on. */
  target: ChrisTargetRef;
  /** What goes on it. */
  profile: string;
  /** CUBE's API, once its deploy put it up. */
  url: string | null;
  /** When its deploy phase last ended done. */
  deployed?: string;
  /** The chart version a cluster's deploy installed. */
  chart?: string;
  /** CUBE's public host on a cluster, when `--cube-host` chose one; absent, the cluster's `cube.apps.<cluster>.<zone>`. */
  cubeHost?: string;
  /** Where people sign in on a cluster, when `--porter-host` chose a name; absent, the cluster's `porter.apps.<cluster>.<zone>`. */
  porterHost?: string;
  /** The trusted certificate CUBE's host carries on a cluster, when `--acme-email` asked for one; absent, the router's own. */
  acme?: AcmeAsk;
  /** Where Orthanc keeps its studies on a cluster, once a deploy placed them; it outlives a profile without Orthanc. */
  studies?: StudiesPlace;
  /** Its parts on a cluster, as its last deploy saw them come up. */
  parts?: ChrisPart[];
  /** The jobs of its last deploy on a cluster, as they stand. */
  tasks?: ChrisTask[];
  /** Where people sign in on a cluster, once a deploy put porter up there. */
  porter?: string;
  /** The version of porter that deploy installed. */
  porterVersion?: string;
  /** Whether each person who signs in gets a pod of their own on a cluster; absent before a deploy that knew of it: none. */
  berths?: boolean;
  /** Each phase's history, by name. */
  phases: Partial<Record<ChrisPhase, StepRecord>>;
}

/** A phase's history as it is read back: its state by type, the rest kept. */
const phaseSchema = z.looseObject({ state: z.enum(['not done', 'running', 'done', 'failed']), started: z.string().optional(), ended: z.string().optional(), note: z.string().optional() });

/** A job of a deploy as it is read back. */
const taskSchema = z.looseObject({ name: z.string(), what: z.string(), state: z.enum(['not done', 'running', 'done', 'failed']), started: z.string().optional(), ended: z.string().optional(), waiting: z.string().optional() });

/** A ChRIS's `state.json` as it is read back; a phase it does not know is kept and never read. */
export const chrisStoreRecordSchema = z.looseObject({
  name: z.string(),
  created: z.string(),
  target: z.looseObject({ kind: z.enum(['cluster', 'vm']), name: z.string() }),
  profile: z.string(),
  url: z.string().nullable(),
  deployed: z.string().optional(),
  chart: z.string().optional(),
  cubeHost: z.string().optional(),
  porterHost: z.string().optional(),
  acme: z.looseObject({ email: z.string(), issuer: z.enum(ACME_ISSUERS) }).optional(),
  studies: studiesPlaceSchema.optional(),
  parts: z.array(chrisPartSchema).optional(),
  tasks: z.array(taskSchema).optional(),
  porter: z.string().optional(),
  porterVersion: z.string().optional(),
  berths: z.boolean().optional(),
  phases: z.record(z.string(), phaseSchema),
});

/**
 * Where ChRIS are kept.
 *
 * @param env - The environment.
 * @returns `$XDG_STATE_HOME/stratus/chris`.
 *
 * @example
 * ```ts
 * chrisRoot_derive({ XDG_STATE_HOME: '/s' }); // '/s/stratus/chris'
 * ```
 */
export function chrisRoot_derive(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(xdgDir_resolve('state', env), 'stratus', 'chris');
}

/**
 * The ChRIS this daemon deployed, on its host.
 *
 * @example
 * ```ts
 * const chris: ChrisStore = new ChrisStore(chrisRoot_derive());
 * ```
 */
export class ChrisStore extends SecretFolders<ChrisRecord> {
  /**
   * @param root - The folder they live in.
   */
  constructor(root: string) {
    super(root, 'ChRIS', chrisStoreRecordSchema);
  }

  /**
   * A secret's path on the host, for a program that reads it there.
   *
   * @param name - The ChRIS.
   * @param file - Its file name under `auth/`.
   * @returns The path.
   *
   * @example
   * ```ts
   * chris.secret_path('blt', 'admin-password'); // '…/chris/blt/auth/admin-password'
   * ```
   */
  secret_path(name: string, file: string): string {
    return path.join(this.folder_derive(name), 'auth', file);
  }

  /**
   * Its secrets, by file name; for the tenancy's keep alone, never served.
   *
   * @param name - The ChRIS.
   * @returns Each file's content, by name.
   *
   * @example
   * ```ts
   * const secrets: Record<string, string> = chris.secrets_read('blt');
   * ```
   */
  secrets_read(name: string): Record<string, string> {
    const secrets: Record<string, string> = {};
    for (const file of this.secrets_list(name)) {
      const text: string | null = this.secret_read(name, file.name);
      if (text !== null) secrets[file.name] = text;
    }
    return secrets;
  }
}

/**
 * The ChRIS store beside a foundation's: `stratus/chris` next to `stratus/clusters`.
 *
 * @param foundationRoot - The folder a foundation kind is kept in.
 * @returns The ChRIS store.
 *
 * @example
 * ```ts
 * const chris: ChrisStore = chrisStore_beside(clusters.root);
 * ```
 */
export function chrisStore_beside(foundationRoot: string): ChrisStore {
  return new ChrisStore(path.join(path.dirname(foundationRoot), 'chris'));
}

/**
 * The ChRIS that stand on a foundation, by name.
 *
 * @param store - The ChRIS kept.
 * @param target - The foundation.
 * @returns Their records, sorted by name; one whose record does not read is left out.
 *
 * @example
 * ```ts
 * const on: ChrisRecord[] = chrisOn_list(chris, { kind: 'cluster', name: 'harbor' });
 * ```
 */
export function chrisOn_list(store: ChrisStore, target: ChrisTargetRef): ChrisRecord[] {
  const records: ChrisRecord[] = [];
  for (const name of store.names_list()) {
    let record: ChrisRecord | null = null;
    try {
      record = store.record_read(name);
    } catch {
      // A record that does not read stands on nothing this listing can say.
    }
    if (record !== null && record.target.kind === target.kind && record.target.name === target.name) records.push(record);
  }
  return records;
}

/**
 * The first phase not done.
 *
 * @param record - The ChRIS.
 * @returns The phase, or null when every phase is done.
 *
 * @example
 * ```ts
 * chrisPhaseNext_find(record); // 'seed'
 * ```
 */
export function chrisPhaseNext_find(record: ChrisRecord): ChrisPhase | null {
  return CHRIS_PHASES.find((phase: ChrisPhase): boolean => record.phases[phase]?.state !== 'done') ?? null;
}

/**
 * The phase a deploy goes on from: the first not done, but the first of all
 * when the smoke failed. A smoke finds what the deploy left wrong, and only
 * the deploy, which changes nothing that is right, puts it right.
 *
 * @param record - The ChRIS.
 * @returns The phase, or null when every phase is done.
 *
 * @example
 * ```ts
 * chrisResume_find(record); // 'deploy'
 * ```
 */
export function chrisResume_find(record: ChrisRecord): ChrisPhase | null {
  return record.phases.smoke?.state === 'failed' ? CHRIS_PHASES[0] : chrisPhaseNext_find(record);
}

/**
 * Where a ChRIS stands, from its phases.
 *
 * @param record - The ChRIS.
 * @returns `SERVING` once its smoke passed, else as far as it got.
 *
 * @example
 * ```ts
 * chrisCondition_derive(record); // 'SERVING'
 * ```
 */
export function chrisCondition_derive(record: ChrisRecord): ChrisCondition {
  const states: string[] = CHRIS_PHASES.map((phase: ChrisPhase): string => record.phases[phase]?.state ?? 'not done');
  if (states.includes('running')) return 'DEPLOYING';
  if (states.includes('failed')) return 'FAILED';
  if (states.every((state: string): boolean => state === 'done')) return 'SERVING';
  return states.includes('done') ? 'PARTLY DEPLOYED' : 'NOT DEPLOYED';
}

/**
 * A ChRIS as a foundation's status carries it: its name, address, condition and phases.
 *
 * @param record - The ChRIS.
 * @returns The model row.
 *
 * @example
 * ```ts
 * const rows: FoundationChris[] = chrisOn_list(store, { kind: 'cluster', name: 'harbor' }).map(foundationChris_model);
 * ```
 */
export function foundationChris_model(record: ChrisRecord): FoundationChris {
  return {
    name: record.name,
    url: record.url,
    porter: record.porter ?? null,
    ...(record.target.kind === 'cluster' ? { trusted: record.acme !== undefined, berths: record.berths === true } : {}),
    condition: chrisCondition_derive(record),
    profile: record.profile,
    ...(record.studies !== undefined ? { studies: record.studies } : {}),
    ...(record.parts !== undefined ? { parts: record.parts } : {}),
    ...(record.tasks !== undefined ? { tasks: record.tasks.map((one: ChrisTask) => ({ name: one.name, state: one.state, started: one.started ?? null, ended: one.ended ?? null, note: one.what, waiting: one.waiting ?? null })) } : {}),
    phases: CHRIS_PHASES.map((phase: ChrisPhase) => {
      const kept: StepRecord | undefined = record.phases[phase];
      return { name: phase, state: kept?.state ?? 'not done', started: kept?.started ?? null, ended: kept?.ended ?? null, note: kept?.note ?? null };
    }),
  };
}
