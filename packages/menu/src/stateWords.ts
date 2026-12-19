/**
 * @file The words a Trusted Domain's state wears on a surface: one map for a
 * cluster's condition and a VM's state, so every screen and tile says the
 * same thing. The wire keeps its own keys (`GONE`, `built`); these are what an
 * operator reads.
 *
 * - A thing that stands and runs reads RUNNING, never BUILT or UP.
 * - A thing torn down reads TORN DOWN, never GONE: nothing of it runs or
 *   bills, and only a build brings it back.
 * - A command in flight on it reads BUSY, so RUNNING keeps one meaning.
 *
 * Key components:
 * - clusterConditionWord_render: a cluster's condition, as read.
 * - vmStateWord_render: a VM's state, as read.
 * - BUSY_WORD: what a Trusted Domain reads while a command of its own runs.
 *
 * @module
 */
import type { ClusterCondition } from './substrate.js';
import type { VmState } from './script.js';

/** What a Trusted Domain reads while a command of its own runs. */
export const BUSY_WORD: string = 'BUSY';

/** What a torn-down Trusted Domain reads. */
export const TORN_DOWN_WORD: string = 'TORN DOWN';

/** What a Trusted Domain that stands and runs reads. */
export const RUNNING_WORD: string = 'RUNNING';

/** The cluster conditions that read otherwise than their key. */
const CLUSTER_WORDS: Readonly<Partial<Record<ClusterCondition, string>>> = Object.freeze({
  GONE: TORN_DOWN_WORD,
  UP: RUNNING_WORD,
  SERVING: RUNNING_WORD,
});

/** The VM states that read otherwise than their key, upper-cased. */
const VM_WORDS: Readonly<Partial<Record<VmState, string>>> = Object.freeze({
  built: RUNNING_WORD,
  gone: TORN_DOWN_WORD,
});

/**
 * A cluster's condition as an operator reads it.
 *
 * @param condition - The condition `cluster status` carries.
 * @returns The word.
 *
 * @example
 * clusterConditionWord_render('GONE'); // 'TORN DOWN'
 */
export function clusterConditionWord_render(condition: ClusterCondition): string {
  return CLUSTER_WORDS[condition] ?? condition;
}

/**
 * A VM's state as an operator reads it.
 *
 * @param state - The state `vm status` carries.
 * @returns The word, upper-cased.
 *
 * @example
 * vmStateWord_render('built'); // 'RUNNING'
 */
export function vmStateWord_render(state: VmState): string {
  return VM_WORDS[state] ?? state.toUpperCase();
}
