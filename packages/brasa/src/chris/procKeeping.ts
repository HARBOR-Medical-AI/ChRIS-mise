/**
 * @file Words for whether the /proc index is kept on disk.
 *
 * The index a daemon reads is checkpointed as it is read, so a restart
 * resumes rather than walks a CUBE again. Whether that is happening is a
 * fact a readout states: kept and when last written, kept with nothing
 * written yet, not kept and why, or a write that failed and what it said.
 *
 * Kept free of runtime imports so it can be unit tested; the engine graph
 * cannot be loaded under jest.
 *
 * @module
 */
import type { ProcCheckpointKeeping } from '@fnndsc/cumin';

/** How a keeping readout reads: a plain fact, or one that wants attention. */
export type ProcKeepingTone = 'ok' | 'warn';

/**
 * Says whether the /proc index is kept on disk, in one line.
 *
 * @param keeping - The checkpoint writer's keeping state.
 * @returns The line and its tone.
 *
 * @example
 * procKeeping_describe({ kept: true, writtenAt: '2026-12-16T18:25:00Z' });
 * // { text: 'kept, last written 2026-12-16T18:25:00Z', tone: 'ok' }
 */
export function procKeeping_describe(keeping: ProcCheckpointKeeping): { text: string; tone: ProcKeepingTone } {
  if (keeping.failure !== undefined) return { text: `write failed: ${keeping.failure}`, tone: 'warn' };
  if (!keeping.kept) return { text: `not kept: ${keeping.why ?? 'no writer was armed'}`, tone: 'warn' };
  if (keeping.writtenAt === undefined) return { text: 'kept, nothing written yet (the feed list is still being read)', tone: 'ok' };
  return { text: `kept, last written ${keeping.writtenAt}`, tone: 'ok' };
}
