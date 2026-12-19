/**
 * @file A machine's build, as one run the VM controller draws: its steps in
 * the order `vm build` takes them, each waiting, under way or done, read from
 * the step events the line sends, and its outcome once the line ends. `vm build` plans
 * its data, then its machine (two tasks it follows), asks with the cost,
 * applies what changed, and grows a filesystem a bigger disk left ungrown;
 * the screen says where in that it is, so a run never looks idle.
 *
 * Key components:
 * - BuildRun: one build in flight or just ended.
 * - buildRun_start: a run, at the line sent.
 * - buildRun_step: a step the engine says begun or ended moves the run.
 * - buildRun_ask, buildRun_answer: the question, and its answer.
 * - buildRun_end: the line's end, its outcome.
 * - buildQuestion_plain: the build's console question in the screen's words.
 *
 * Typical usage:
 * ```ts
 * let run: BuildRun = buildRun_start('store', 'disk 100 → 150 GB', Date.now());
 * run = buildRun_step(run, { vm: 'store', step: 'plan-data', state: 'begun' });
 * ```
 *
 * Dependencies: the step event `vm build` sends (`@fnndsc/menu`).
 *
 * @module
 */

import type { VmStepEvent } from '@fnndsc/menu';

/** A step of a build, in the order `vm build` takes them. */
export type BuildPhaseKey = 'prepare' | 'plan-data' | 'plan-machine' | 'ask' | 'apply-data' | 'apply-machine' | 'grow' | 'host';

/** Where one step stands. */
export type BuildPhaseState = 'waiting' | 'going' | 'done' | 'skipped' | 'failed';

/** The steps a build is drawn as, with the words each is drawn with. */
export const BUILD_PHASES: ReadonlyArray<{ readonly key: BuildPhaseKey; readonly label: string }> = [
  { key: 'prepare', label: 'PREPARE' },
  { key: 'plan-data', label: 'PLAN DATA' },
  { key: 'plan-machine', label: 'PLAN MACHINE' },
  { key: 'ask', label: 'ASKS' },
  { key: 'apply-data', label: 'APPLY DATA' },
  { key: 'apply-machine', label: 'APPLY MACHINE' },
  { key: 'grow', label: 'GROW' },
  { key: 'host', label: 'SET UP' },
];

/** How a run ended. */
export interface BuildOutcome {
  /** done: the change stands; declined: a NO, nothing changed; failed: the session refused or the cloud failed. */
  readonly tone: 'done' | 'declined' | 'failed';
  /** What is said, large. */
  readonly words: string;
  /** When it ended, ISO. */
  readonly at: string;
}

/**
 * One build, in flight or just ended.
 *
 * @example
 * ```ts
 * const run: BuildRun = buildRun_start('store', 'disk 100 → 150 GB', Date.now());
 * ```
 */
export interface BuildRun {
  /** The machine. */
  readonly vm: string;
  /** What the build changes, as offered when BUILD was pressed (`disk 100 → 150 GB`). */
  readonly change: string;
  /** When BUILD was pressed, in ms since the epoch. */
  readonly since: number;
  /** Each step's state. */
  readonly phases: Readonly<Record<BuildPhaseKey, BuildPhaseState>>;
  /** The last line the run printed that says something (a plan's counts, a step's end). */
  readonly said: string;
  /** Set once the line ends. */
  readonly outcome: BuildOutcome | null;
}

/**
 * A run, at the press: PREPARE under way, every later step waiting.
 *
 * @param vm - The machine.
 * @param change - What the build changes, in words.
 * @param since - When BUILD was pressed.
 * @returns The run.
 * @example
 * ```ts
 * buildRun_start('store', 'disk 100 → 150 GB', 0).phases.prepare; // 'going'
 * ```
 */
export function buildRun_start(vm: string, change: string, since: number): BuildRun {
  // The build is under way from the press: its first step, writing and keeping the declaration and readying the stacks, goes at once.
  return { vm, change, since, phases: { prepare: 'going', 'plan-data': 'waiting', 'plan-machine': 'waiting', ask: 'waiting', 'apply-data': 'waiting', 'apply-machine': 'waiting', grow: 'waiting', host: 'waiting' }, said: '', outcome: null };
}

/**
 * Moves a step to going; every step before it that went is done, one never
 * started is skipped (a build with nothing to apply to its data skips it).
 *
 * @param run - The run.
 * @param key - The step now under way.
 * @returns The run moved on.
 */
function phase_go(run: BuildRun, key: BuildPhaseKey): BuildRun {
  const at: number = BUILD_PHASES.findIndex((phase): boolean => phase.key === key);
  const phases: Record<BuildPhaseKey, BuildPhaseState> = { ...run.phases };
  BUILD_PHASES.forEach((phase, index: number): void => {
    if (index >= at) return;
    // A step before it that was under way is done, one never started was not needed; a step already said
    // done, not needed or failed stays as it was said.
    if (phases[phase.key] === 'going') phases[phase.key] = 'done';
    else if (phases[phase.key] === 'waiting') phases[phase.key] = 'skipped';
  });
  phases[key] = 'going';
  return { ...run, phases };
}

/**
 * A step begun or ended moves the run, as the engine says it in a
 * `stratus.vm.step` event: begun is that step under way; done is that step
 * done, with what it had to say (a plan's counts); failed is that step
 * failed, and stays so. A step of another machine, or one that arrives after
 * the run ended, moves nothing.
 *
 * @param run - The run.
 * @param step - The step event.
 * @returns The run moved on, or the same run.
 * @example
 * ```ts
 * buildRun_step(buildRun_start('store', '', 0), { vm: 'store', step: 'plan-machine', state: 'begun' }).phases['plan-data']; // 'skipped'
 * ```
 */
export function buildRun_step(run: BuildRun, step: VmStepEvent): BuildRun {
  if (run.outcome !== null || step.vm !== run.vm) return run;
  if (step.state === 'begun') return phase_go(run, step.step);
  if (step.state === 'failed') return { ...run, phases: { ...run.phases, [step.step]: 'failed' } };
  return { ...run, phases: { ...run.phases, [step.step]: 'done' }, said: step.said ?? run.said };
}

/**
 * The build's question stands: planning is over.
 *
 * @param run - The run.
 * @returns The run, asking.
 */
export function buildRun_ask(run: BuildRun): BuildRun {
  return run.outcome !== null ? run : phase_go(run, 'ask');
}

/**
 * The question answered.
 *
 * @param run - The run.
 * @param yes - Whether the answer goes on.
 * @returns The run, its question done.
 */
export function buildRun_answer(run: BuildRun, yes: boolean): BuildRun {
  if (run.outcome !== null || run.phases.ask !== 'going') return run;
  return { ...run, phases: { ...run.phases, ask: yes ? 'done' : 'skipped' } };
}

/**
 * Settles one phase's state when a build line ends.
 *
 * @param key - The phase key.
 * @param state - The phase's current state.
 * @param tone - How the build ended.
 * @returns The settled phase state.
 */
function endedPhase_settle(key: BuildPhaseKey, state: BuildPhaseState, tone: BuildOutcome['tone']): BuildPhaseState {
  if (state === 'going') {
    if (tone === 'done') return 'done';
    return tone === 'failed' && key !== 'ask' ? 'failed' : 'skipped';
  }
  return tone === 'done' && state === 'waiting' ? 'skipped' : state;
}

/**
 * Settles each phase's state when a build line ends.
 *
 * @param current - The phases when the line ended.
 * @param tone - How the build ended.
 * @returns The settled phase states.
 */
function endedPhases_derive(current: Readonly<Record<BuildPhaseKey, BuildPhaseState>>, tone: BuildOutcome['tone']): Record<BuildPhaseKey, BuildPhaseState> {
  const phases: Record<BuildPhaseKey, BuildPhaseState> = { ...current };
  for (const phase of BUILD_PHASES) {
    phases[phase.key] = endedPhase_settle(phase.key, phases[phase.key], tone);
  }
  return phases;
}

/**
 * Formats the large outcome banner words when a build line ends.
 *
 * @param run - The build run.
 * @param phases - The settled phase states.
 * @param ended - How the line ended and why.
 * @param ended.tone - The outcome tone (`done`, `declined`, or `failed`).
 * @param ended.why - Why the build failed, when applicable.
 * @returns The outcome banner text.
 */
function endedWords_derive(run: BuildRun, phases: Readonly<Record<BuildPhaseKey, BuildPhaseState>>, ended: Parameters<typeof buildRun_end>[1]): string {
  if (ended.tone === 'done') {
    return run.change === '' ? 'BUILT' : `BUILT · ${run.change.toUpperCase()}`;
  }
  if (ended.tone === 'declined') {
    // A NO after something was applied changed something: what was applied stands, and is said.
    const applied: string[] = (['apply-data', 'apply-machine'] as const)
      .filter((key): boolean => phases[key] === 'done')
      .map((key): string => (key === 'apply-data' ? 'ITS DATA' : 'ITS MACHINE'));
    return applied.length === 0 ? 'STOPPED BEFORE THE APPLY · NOTHING CHANGED' : `STOPPED AT A NO · ALREADY APPLIED AND KEPT: ${applied.join(' AND ')}`;
  }
  return `FAILED${ended.why === '' ? '' : ` · ${ended.why}`}`;
}

/**
 * The line ended: every step under way is done, and the outcome said.
 *
 * @param run - The run.
 * @param ended - How the line ended: done, declined (a NO) or failed, with why when it failed.
 * @param at - When, ISO.
 * @returns The run, ended.
 * @example
 * ```ts
 * buildRun_end(buildRun_start('store', 'disk 100 → 150 GB', 0), { tone: 'declined', why: '' }, '2026-11-06T21:50:00Z').outcome?.words; // 'STOPPED BEFORE THE APPLY · NOTHING CHANGED'
 * ```
 */
export function buildRun_end(run: BuildRun, ended: { tone: BuildOutcome['tone']; why: string }, at: string): BuildRun {
  const phases: Record<BuildPhaseKey, BuildPhaseState> = endedPhases_derive(run.phases, ended.tone);
  const words: string = endedWords_derive(run, phases, ended);
  return { ...run, phases, outcome: { tone: ended.tone, words, at } };
}

/**
 * Formats the opening question sentence for a `vm build` prompt.
 *
 * @param vm - The machine name.
 * @param what - The first clause describing what the build does.
 * @param machineAfterData - Whether data already stands and the machine is now being asked.
 * @param changes - Whether the clause describes an arrow change (`→`).
 * @param resizes - Whether the change resizes disk, memory, or vCPU.
 * @returns The opening question sentence.
 */
function buildHeadline_compose(vm: string, what: string, machineAfterData: boolean, changes: boolean, resizes: boolean): string {
  if (machineAfterData) {
    return `Build ${vm}'s machine now, ${what.replace(/^its data stands; now the machine: /, '')}?`;
  }
  if (!changes) return `Build ${vm}: ${what}?`;
  const part: boolean = /^(boot disk|data|memory|backups|ports|open|os) /.test(what) && !what.includes(',');
  return `${resizes ? 'Resize' : 'Change'} ${vm}${part ? `'s ${what}` : `: ${what}`}?`;
}

/**
 * Chooses the YES button label for a `vm build` prompt.
 *
 * @param reboots - Whether the change reboots the machine.
 * @param resizes - Whether the change resizes capacity.
 * @param changes - Whether the change modifies an existing setting.
 * @returns The YES pill label.
 */
function buildYes_label(reboots: boolean, resizes: boolean, changes: boolean): string {
  if (reboots) return 'YES · REBOOT AND RESIZE';
  if (resizes) return 'YES · RESIZE';
  return changes ? 'YES · CHANGE' : 'YES · BUILD';
}

/** The build's question, as the screen asks it: plain words, and buttons that say what each answer does. */
export interface BuildQuestion {
  /** The question, in the screen's words (the console keeps its own `[y/N]` line). */
  readonly text: string;
  /** What YES does: `YES · RESIZE`, `YES · REBOOT AND RESIZE`, `YES · BUILD`. */
  readonly yes: string;
  /** What NO does: `NO · BUILD NOTHING`, or for the machine after its data, `NO · MAKE NO MACHINE`. */
  readonly no: string;
}

/**
 * `vm build`'s console question, as the screen asks it. The console's form
 * (`vm build store: … Continue? [y/N]`) names the line and the keys; on the
 * screen the question is the act's own (`Resize store's boot disk 100 → 150
 * GB?`), its consequence and cost after it, and the buttons say what each
 * answer does, so a NO's sentence is the button's.
 *
 * @param message - The question the engine put.
 * @returns The screen's question, or null for one that is not a build's.
 * @example
 * ```ts
 * buildQuestion_plain('vm build store: boot disk 100 → 150 GB. Grown online, no reboot. $39.95 → $42.08 a month. A NO builds nothing; the declaration stays written. Continue? [y/N]')?.text;
 * // "Resize store's boot disk 100 → 150 GB? Grown online, no reboot. $39.95 → $42.08 a month."
 * ```
 */
export function buildQuestion_plain(message: string): BuildQuestion | null {
  const asked: RegExpMatchArray | null = message.trim().match(/^vm build (\S+): ([\s\S]*?)\s*Continue\? \[y\/N\]$/);
  if (asked === null) return null;
  const vm: string = asked[1] as string;
  const sentences: string[] = (asked[2] as string).split(/\.\s+(?=[A-Z$(]|[a-z]+ reboots)/).map((one: string): string => one.trim().replace(/\.$/, '')).filter((one: string): boolean => one !== '');
  const what: string = sentences.shift() ?? '';
  // A NO's own sentence is the NO button's: the screen does not say it twice.
  const rest: string[] = sentences.filter((one: string): boolean => !/^A NO builds nothing/.test(one))
    // What a NO leaves billing is the NO's consequence, kept (a-change-is-a-loop, 2b).
    .map((one: string): string => one.replace(/^A NO makes no machine: /, 'On a NO: '));
  const reboots: boolean = rest.some((one: string): boolean => / reboots /.test(one));
  const machineAfterData: boolean = /^its data stands; now the machine: /.test(what);
  const resizes: boolean = /→/.test(what) && /(GB|GiB|vCPU)/.test(what);
  const changes: boolean = /→/.test(what);
  const question: string = buildHeadline_compose(vm, what, machineAfterData, changes, resizes);
  return {
    text: [question, ...rest.map((one: string): string => `${one}.`)].join(' '),
    yes: buildYes_label(reboots, resizes, changes),
    no: machineAfterData ? 'NO · MAKE NO MACHINE' : 'NO · BUILD NOTHING',
  };
}

/**
 * A ChRIS deploy's console question in the screen's words: what the deploy
 * does as a question, the buttons saying what they do; the console keeps its
 * `[y/N]` line. Null for any other question.
 *
 * @param message - The question as the session asked it.
 * @returns The question, its YES and its NO; null when it is not a deploy's.
 *
 * @example
 * ```ts
 * chrisQuestion_plain('chris deploy store: as deployed; restarts CUBE and porter: their files are written again; no porter session is open now. A NO changes nothing. Continue? [y/N]')?.yes;
 * // 'YES · REPLAY'
 * ```
 */
export function chrisQuestion_plain(message: string): BuildQuestion | null {
  const asked: RegExpMatchArray | null = message.trim().match(/^chris deploy (\S+): ([\s\S]*?)\. A NO changes nothing\. Continue\? \[y\/N\]$/);
  if (asked === null) return null;
  const vm: string = asked[1] as string;
  const parts: string[] = (asked[2] as string).split('; ').map((one: string): string => one.trim()).filter((one: string): boolean => one !== '');
  const capital = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
  const first: string = parts[0] ?? '';
  if (first.startsWith('a first deploy: ')) {
    return {
      text: [`Deploy ChRIS on ${vm}? ${capital(first.replace(/^a first deploy: /, ''))}.`, ...parts.slice(1).map((one: string): string => `${capital(one)}.`)].join(' '),
      yes: 'YES · DEPLOY',
      no: 'NO · CHANGE NOTHING',
    };
  }
  const changes: string | null = first === 'as deployed' ? null : first;
  const rest: string[] = parts.slice(1).map((one: string): string => `${capital(one.replace(/^restarts /, 'it restarts '))}.`);
  return {
    text: [changes === null ? `Replay ChRIS on ${vm}?` : `Change ChRIS on ${vm}: ${changes}?`, ...rest].join(' '),
    yes: changes === null ? 'YES · REPLAY' : 'YES · CHANGE',
    no: 'NO · CHANGE NOTHING',
  };
}

