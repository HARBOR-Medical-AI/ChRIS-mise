/**
 * @file Warm-up steps behind the prompt: those still running, and those that failed.
 *
 * A warm-up moved off the boot gate reports its failure afterwards, and a
 * boot readout has scrolled away by then. So a failure is held here until
 * a later attempt succeeds, and every surface reads it from the prompt
 * context: a message that vanishes is one nobody acts on.
 *
 * A step still running is held here too, from its start to its outcome: a
 * daemon listens before its warm-up ends, and a surface that attaches
 * meanwhile is told what the session is still warming.
 *
 * Kept free of engine imports so it can be unit tested; the engine graph
 * cannot be loaded under jest. It reads only `@fnndsc/menu`'s on-disk line.
 *
 * @module
 */

import { procOnDisk_format } from '@fnndsc/menu';

/** One warm-up step that failed and has not since succeeded. */
export interface WarmupFailure {
  /** The boot-step label, as the readout named it. */
  label: string;
  /** What the failure said. */
  message: string;
}

/** Failures by label, so a later attempt replaces rather than repeats. */
const failures: Map<string, string> = new Map();

/** Labels of the steps still running, in the order they started. */
const pending: Set<string> = new Set();

/**
 * Records that a deferred warm-up step has started and not yet settled.
 *
 * @param label - The boot-step label.
 *
 * @example
 * warmupPending_note('Public');
 * warmupPending_list(); // ['Public']
 */
export function warmupPending_note(label: string): void {
  pending.add(label);
}

/**
 * Records that a deferred warm-up step has settled, whatever its outcome.
 *
 * @param label - The boot-step label.
 *
 * @example
 * warmupPending_clear('Public');
 */
export function warmupPending_clear(label: string): void {
  pending.delete(label);
}

/**
 * The steps still warming, in the order they started.
 *
 * @returns One label per step that has started and not yet settled.
 *
 * @example
 * warmupPending_list(); // ['Public', 'Queries'] while those two run
 */
export function warmupPending_list(): string[] {
  return Array.from(pending);
}

/**
 * Records that a deferred warm-up step failed.
 *
 * @param label - The boot-step label.
 * @param message - What the failure said.
 */
export function warmupFailure_note(label: string, message: string): void {
  failures.set(label, message);
}

/**
 * Records that a step succeeded, clearing any failure it was holding.
 *
 * @param label - The boot-step label.
 */
export function warmupFailure_clear(label: string): void {
  failures.delete(label);
}

/**
 * The failures still outstanding, in the order they were first recorded.
 *
 * @returns One entry per step that failed and has not since succeeded.
 */
export function warmupFailures_list(): WarmupFailure[] {
  return Array.from(failures, ([label, message]: [string, string]): WarmupFailure => ({ label, message }));
}

/** The warm-up row, and the prompt's failure label, that say whether the /proc index is kept on disk. */
export const KEEPING_LABEL: string = 'On disk';

/**
 * The outstanding failures with the /proc checkpoint's last write failure
 * among them: a write that did not land is held like a failed warm-up step,
 * under {@link KEEPING_LABEL}, until a later write lands.
 *
 * @param outstanding - The failures still outstanding.
 * @param writeFailure - What the checkpoint's last write failure said, or undefined when its last write landed.
 * @returns The failures a prompt carries.
 *
 * @example
 * keepingFailure_merge([], 'ENOSPC'); // [{ label: 'On disk', message: '/proc index not written: ENOSPC' }]
 */
export function keepingFailure_merge(outstanding: WarmupFailure[], writeFailure: string | undefined): WarmupFailure[] {
  if (writeFailure === undefined) return outstanding;
  return [
    ...outstanding.filter((failure: WarmupFailure): boolean => failure.label !== KEEPING_LABEL),
    { label: KEEPING_LABEL, message: `/proc index not written: ${writeFailure}` },
  ];
}

/**
 * Whether the /proc index is kept on disk, as its writer says (cumin's
 * `ProcCheckpointKeeping`, read structurally so this module imports nothing).
 *
 * @example
 * ```ts
 * const keeping: ProcKeeping = { kept: false, why: 'the session names no identity to keep it under' };
 * ```
 */
export interface ProcKeeping {
  /** Whether a writer is armed. */
  kept: boolean;
  /** Why the index is not kept, when it is not. */
  why?: string;
  /** When a write last landed on disk. */
  writtenAt?: string;
  /** What the last write's failure said. */
  failure?: string;
  /** Bytes of the index on disk, once any is there. */
  bytes?: number;
  /** Feeds whose file is on disk, once any is there. */
  feeds?: number;
}

/**
 * One line saying whether the /proc index is kept on disk.
 *
 * @example
 * ```ts
 * const line: ProcKeepingLine = { text: 'kept, last written 2026-12-16T18:25:00Z', tone: 'ok' };
 * ```
 */
export interface ProcKeepingLine {
  /** What the line says. */
  text: string;
  /** Whether it is a plain fact or wants attention. */
  tone: 'ok' | 'warn';
}

/**
 * Says whether the /proc index is kept on disk, in one line: kept and when
 * last written, kept with nothing written yet, not kept and why, or a write
 * that failed and what it said.
 *
 * @param keeping - The checkpoint writer's keeping state.
 * @returns The line and its tone.
 *
 * @example
 * procKeeping_describe({ kept: true, bytes: 1_363_149, feeds: 5035, writtenAt: '2026-12-18T15:38:00Z' });
 * // { text: '1.3 MB · 5,035 feeds · 15:38', tone: 'ok' }
 */
export function procKeeping_describe(keeping: ProcKeeping): ProcKeepingLine {
  if (keeping.failure !== undefined) return { text: `write failed: ${keeping.failure}`, tone: 'warn' };
  if (!keeping.kept) return { text: `not kept: ${keeping.why ?? 'no writer was armed'}`, tone: 'warn' };
  if (keeping.writtenAt === undefined) return { text: 'kept, nothing written yet (the feed list is still being read)', tone: 'ok' };
  if (keeping.bytes === undefined) return { text: `kept, last written ${keeping.writtenAt}`, tone: 'ok' };
  return { text: procOnDisk_format({ bytes: keeping.bytes, feeds: keeping.feeds ?? 0, writtenAt: keeping.writtenAt }), tone: 'ok' };
}

/**
 * The topology index's retry, as a readout says it.
 *
 * @example
 * const retry: TopologyRetry = { attempt: 2, error: 'timeout', nextAt: Date.now() + 10_000 };
 */
export interface TopologyRetry {
  /** The try that comes next. */
  attempt: number;
  /** What the last failed walk said. */
  error: string;
  /** When the next try begins, in epoch milliseconds. */
  nextAt: number;
}

/**
 * Says one retry of the topology index: the try, the local time of the next
 * try, and the last failure.
 *
 * @param retry - The retry.
 * @returns The words.
 *
 * @example
 * topologyRetry_describe({ attempt: 2, error: 'timeout', nextAt }); // 'retry 2 at 15:42:10 — timeout'
 */
export function topologyRetry_describe(retry: TopologyRetry): string {
  return `retry ${String(retry.attempt)} at ${new Date(retry.nextAt).toLocaleTimeString('en-GB', { hour12: false })} — ${retry.error}`;
}

/** Forgets every recorded failure and running step (tests, and a session starting over). */
export function warmupFailures_reset(): void {
  failures.clear();
  pending.clear();
}
