/**
 * @file What a `chris deploy` would do to the ChRIS it replays over, worked
 * out before it acts (AEGIS's a-change-is-a-loop, clauses 2 and 4): the
 * options that change against the deploy's record, the services that
 * restart and why (a new CUBE image, a CUBE whose environment changes, and
 * porter at every deploy that has one, since each rebuilds it from the latest
 * release), and what a porter restart ends (its open sessions, read from it).
 * A first deploy asks, with what it puts up. A replay that restarts nothing
 * and changes nothing does not ask; one that does asks with all of it first. Twice on 2026-11-04 a replay restarted
 * porter and ended every session, asked by nothing and said by nothing.
 *
 * @module
 */
import type { BerthLimits, VmRecord } from '../vm/state.js';
import { BERTH_LIMITS_DEFAULT, CHRIS_IMAGES } from './profiles.js';

/** What a deploy is asked to put up. */
export interface ChrisPlanAsk {
  readonly profile: string;
  readonly compute: string;
  readonly host: string | null;
  readonly porter: string | null;
  /** Whether porter starts each person's session in a berth of its own. */
  readonly berths: boolean;
  /** What one berth may use; the launcher's defaults when absent. */
  readonly berthLimits?: BerthLimits;
}

/** What a deploy would do, worked out without acting. */
export interface ChrisPlan {
  readonly changes: string[];
  readonly restarts: string[];
  readonly sessions: number | null;
  readonly asks: boolean;
  /** Whether nothing was deployed there before: a first deploy puts CUBE up. */
  readonly first: boolean;
}

/**
 * A berth's limits in words.
 *
 * @param limits - The limits.
 * @returns `1 vCPU · 2 GiB`; whole numbers print without decimals.
 *
 * @example
 * ```ts
 * berthLimits_words({ cpus: 1.5, memoryGib: 4 }); // '1.5 vCPU · 4 GiB'
 * ```
 */
export function berthLimits_words(limits: BerthLimits): string {
  return `${limits.cpus} vCPU · ${limits.memoryGib} GiB`;
}

/**
 * Whether two berth limits are the same.
 *
 * @param one - The first.
 * @param other - The second.
 * @returns True when both CPUs and memory match.
 */
export function berthLimits_equal(one: BerthLimits, other: BerthLimits): boolean {
  return one.cpus === other.cpus && one.memoryGib === other.memoryGib;
}

/**
 * The plan for a first deploy when nothing was deployed on the VM before.
 *
 * @param ask - What this deploy is asked to put up.
 * @param askedLimits - The berth limits requested or defaulted.
 * @returns The first-deploy plan.
 */
function firstDeploy_plan(ask: ChrisPlanAsk, askedLimits: BerthLimits): ChrisPlan {
  const changes: string[] = [`a first deploy: puts up CUBE (${ask.profile}) with its workers, Postgres, dragonfly, nats and pfcon`, `compute ${ask.compute}`];
  if (ask.host !== null) changes.push(`CUBE at https://${ask.host}/`);
  if (ask.porter !== null) changes.push(`porter at https://${ask.porter}/`);
  if (ask.berths) changes.push(`a berth for each person behind porter, ${berthLimits_words(askedLimits)} each (starts the berth launcher and pulls the berth image)`);
  return { changes, restarts: [], sessions: null, asks: true, first: true };
}

/**
 * The option and limit changes a replay introduces over what was deployed.
 *
 * @param deployed - The deploy's record.
 * @param ask - What this deploy is asked to put up.
 * @param askedLimits - The berth limits requested now.
 * @returns The change descriptions, whether the deployed record ran berths, and whether berth limits change while berths stay on.
 */
function chrisChanges_derive(
  deployed: NonNullable<VmRecord['chris']>,
  ask: ChrisPlanAsk,
  askedLimits: BerthLimits,
): readonly [string[], boolean, boolean] {
  const changes: string[] = [];
  const want = (word: string, kept: string | null | undefined, asked: string | null): void => {
    if ((kept ?? null) !== asked) changes.push(`${word} ${kept ?? 'none'} → ${asked ?? 'none'}`);
  };
  want('profile', deployed.profile, ask.profile);
  want('compute', deployed.compute, ask.compute);
  want('host', deployed.host, ask.host);
  want('porter', deployed.porter, ask.porter);
  const berthsWas: boolean = deployed.berths === 'launcher';
  if (berthsWas !== ask.berths) changes.push(`berths ${berthsWas ? 'on' : 'off'} → ${ask.berths ? 'on' : 'off'}`);
  // A record from before limits ran its launcher on the defaults, which an empty policy gave.
  const limitsWas: BerthLimits = deployed.berthLimits ?? BERTH_LIMITS_DEFAULT;
  const limitsChange: boolean = berthsWas && ask.berths && !berthLimits_equal(limitsWas, askedLimits);
  if (limitsChange) changes.push(`berth limits ${berthLimits_words(limitsWas)} → ${berthLimits_words(askedLimits)}`);
  return [changes, berthsWas, limitsChange];
}

/**
 * The restart description for porter when a replay has a porter and a known image record.
 *
 * @param deployed - The deploy's record.
 * @param ask - What this deploy is asked to put up.
 * @param berthsWas - Whether the deployed record ran berths.
 * @returns The porter restart description.
 */
function porterRestart_word(deployed: NonNullable<VmRecord['chris']>, ask: ChrisPlanAsk, berthsWas: boolean): string {
  if (deployed.porter === undefined) return 'porter is put up';
  // Every deploy with a porter builds it again from the latest release, so porter always restarts.
  const runs: string = deployed.porterVersion !== undefined ? `, replacing ${deployed.porterVersion}` : '';
  const berthsTurn: string = berthsWas !== ask.berths ? `, berths ${ask.berths ? 'on' : 'off'}` : '';
  const berthsStop: string = berthsWas && !ask.berths ? ', and running berths stop (their homes are kept)' : '';
  return `porter (rebuilt from the latest release${runs}${berthsTurn}): its open sessions end${berthsStop}`;
}

/**
 * The service restarts a replay causes over what was deployed.
 *
 * @param deployed - The deploy's record.
 * @param ask - What this deploy is asked to put up.
 * @param berthsWas - Whether the deployed record ran berths.
 * @param limitsChange - Whether berth limits change while berths stay on.
 * @returns The restart descriptions.
 */
function chrisRestarts_derive(deployed: NonNullable<VmRecord['chris']>, ask: ChrisPlanAsk, berthsWas: boolean, limitsChange: boolean): string[] {
  const restarts: string[] = [];
  const known: boolean = deployed.image !== undefined;
  if (!known) restarts.push(`CUBE${ask.porter !== null ? ' and porter' : ''}: their files are rewritten and Docker restarts whatever changed (no versions were recorded to compare)`);
  else if (deployed.image !== CHRIS_IMAGES.cube) restarts.push(`CUBE and its workers (${deployed.image} → ${CHRIS_IMAGES.cube})`);
  else if ((deployed.host ?? null) !== ask.host || (deployed.porter ?? null) !== ask.porter) restarts.push('CUBE and its workers (their environment changes)');
  if (known && ask.porter !== null) restarts.push(porterRestart_word(deployed, ask, berthsWas));
  if (limitsChange) restarts.push('the berth launcher: running berths keep their old limits and sessions until they next start, which needs a new login');
  return restarts;
}

/**
 * What a deploy would do over what was deployed.
 *
 * @param deployed - The deploy's record, or undefined for a first deploy.
 * @param ask - What this deploy is asked to put up.
 * @param sessions - Porter's open sessions, read from it, or null.
 * @returns The changes, the restarts, the sessions a porter restart ends, and whether it asks.
 */
export function chrisPlan_derive(deployed: VmRecord['chris'], ask: ChrisPlanAsk, sessions: number | null): ChrisPlan {
  const askedLimits: BerthLimits = ask.berthLimits ?? BERTH_LIMITS_DEFAULT;
  // A first deploy builds on the machine: it asks, with what it puts up (a-change-is-a-loop, clause 4).
  if (deployed === undefined) return firstDeploy_plan(ask, askedLimits);
  const [changes, berthsWas, limitsChange] = chrisChanges_derive(deployed, ask, askedLimits);
  const restarts: string[] = chrisRestarts_derive(deployed, ask, berthsWas, limitsChange);
  return { changes, restarts, sessions, asks: changes.length > 0 || restarts.length > 0, first: false };
}

/**
 * The plan in words, for the question and for `--plan`.
 *
 * @param vm - The VM.
 * @param plan - The plan.
 * @returns One line.
 */
export function chrisPlan_words(vm: string, plan: ChrisPlan): string {
  const changes: string = plan.changes.length === 0 ? 'as deployed' : plan.changes.join(', ');
  const restarts: string = plan.restarts.length === 0 ? 'nothing restarts' : `restarts ${plan.restarts.join('; ')}`;
  const ends: string = plan.restarts.some((one: string): boolean => one.startsWith('porter (') || one.startsWith('CUBE and porter')) && plan.sessions !== null
    ? plan.sessions === 0 ? '; no porter session is open now' : `; ${plan.sessions} porter session${plan.sessions === 1 ? '' : 's'} open now ${plan.sessions === 1 ? 'ends' : 'end'}` : '';
  if (plan.first) return `chris deploy ${vm}: ${changes}`;
  return `chris deploy ${vm}: ${changes}; ${restarts}${ends}`;
}
