/**
 * @file The TD controller's model: what the screen draws, read from the
 * session's answers (docs/stratus.adoc, D13), and the lines its controls
 * send. Pure of DOM.
 *
 * A cluster is what `cluster status` answers for it, and the
 * `stratus.cluster.state` events a build shows between those reads; an event
 * carries no live counts and no cost, so those stay from the last read. SIZE
 * redraws fit and cost from what `cluster size` read once: presentation only,
 * the engine checks again when COMMIT sends `cluster new`.
 *
 * Key components:
 * - `stepLooks_build`, `teardownLooks_build`: each step as drawn, its activity for the activity mark.
 * - `TEARDOWN_WORDS`: the seat's words for each teardown step the kernel runs.
 * - `sizeFit_compute`, `sizeCost_compute`, `newLine_build`: SIZE's fit, cost and line.
 * - `LINES`: the lines each control sends.
 *
 * Typical usage:
 * ```ts
 * const looks: StepLook[] = stepLooks_build(cluster, { heardAt: aliveHeard_get(cluster.name), followed: false });
 * ```
 *
 * Dependencies: `@fnndsc/menu`'s cluster models and activity contract.
 *
 * @module
 */
import { ACTIVITY_IDLE, ACTIVITY_ORPHAN_REASON, ACTIVITY_ORPHAN_WORD, ACTIVITY_WORDS, CLUSTER_NAME, CLUSTER_TEARDOWN_STEPS, EMAIL, HOST_NAME, wallClock_text, word_write, type Activity, type ActivitySaid, type ClusterSizeModel, type ClusterSpecModel, type ClusterSummary } from '@fnndsc/menu';

/** The views the gutter offers, in its order. */
export type ControllerView = 'overview' | 'size' | 'build' | 'cluster' | 'chris' | 'teardown';

/** The views, in the gutter's order. */
export const CONTROLLER_VIEWS: ReadonlyArray<ControllerView> = ['overview', 'size', 'build', 'cluster', 'chris', 'teardown'];

/** The steps that are ChRIS on the cluster, drawn on CHRIS. */
export const CHRIS_STEPS: ReadonlyArray<string> = ['chris-deploy', 'chris-seed', 'smoke'];

/** The hours a month is billed as (`harbor-oci`'s reckoning, as stratus's `spend`). */
export const HOURS_PER_MONTH: number = 730;

/** Volume performance units per GiB, by the spec's tier names. */
const TIER_VPUS: Readonly<Record<string, number>> = { balanced: 10, higher: 20, ultra: 30 };

/** The load balancers a cluster makes (api-int, api, apps), each at its minimum bandwidth. */
const BALANCERS: number = 3;
const BALANCER_MBPS: number = 10;

/**
 * A cluster after an event: the event's fields over what was known, keeping
 * the live counts and the cost an event does not carry.
 *
 * @param known - The cluster as last drawn, if it was.
 * @param shown - The event's summary.
 * @returns The merged cluster.
 */
export function summary_merge(known: ClusterSummary | undefined, shown: ClusterSummary): ClusterSummary {
  if (known === undefined) return shown;
  return {
    ...known,
    ...shown,
    resources: shown.resources ?? known.resources,
    cost: shown.cost !== undefined ? shown.cost : known.cost,
  };
}

/**
 * Money as the screen says it: `$0.62`, or `EUR 0.62`.
 *
 * @param amount - The amount.
 * @param currency - Its currency.
 * @param places - Decimal places.
 * @returns The text.
 */
export function money_text(amount: number, currency: string, places: number = 2): string {
  return `${currency === 'USD' ? '$' : `${currency} `}${amount.toFixed(places)}`;
}

/**
 * A length of time in the screen's words: `42s`, `12m`, `3h 10m`, `2d 4h`.
 *
 * @param ms - The length.
 * @returns The text.
 */
export function duration_text(ms: number): string {
  const seconds: number = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes: number = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours: number = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/**
 * Where a cluster came from, in the badge beside its name, when it is not the usual case: built here has no badge.
 *
 * @param cluster - The cluster.
 * @returns FOUND · … or ADOPTED · PLANS ONLY, or null for one built here.
 *
 * @example
 * classBadge_render(adopted); // 'ADOPTED · PLANS ONLY'
 */
export function classBadge_render(cluster: ClusterSummary): string | null {
  if (cluster.origin === 'found') return cluster.condition === 'GONE' ? 'FOUND · NOTHING LEFT' : 'FOUND · NOT ADOPTED';
  if (cluster.origin === 'adopted') return 'ADOPTED · PLANS ONLY';
  return null;
}

/** The screen's explanation for each known cluster condition. */
const CONDITION_WHY_WORDS: Readonly<Record<string, string>> = Object.freeze({
  GONE: 'ONLY A BUILD BRINGS IT BACK',
  UP: 'NO CHRIS SERVING YET',
  SERVING: 'CHRIS SERVING',
  'TEARING DOWN': 'BEING TORN DOWN',
  'PARTLY TORN': 'TEARDOWN STOPPED PART WAY · TEAR DOWN TO FINISH',
  SIZING: 'NOTHING BUILT',
  PLANNED: 'PLANNED · NOTHING BUILT',
  'PARTLY BUILT': 'NOT FINISHED',
});

/**
 * The line under CONDITION: whether money runs, and why the cluster is as it is.
 *
 * @param cluster - The cluster.
 * @returns The line, and whether it says billing (drawn orange).
 */
export function conditionWhy_derive(cluster: ClusterSummary): { text: string; billing: boolean } {
  const billing: boolean = cluster.billing === true;
  let why: string;
  if (cluster.origin === 'adopted') {
    why = 'ADOPTED';
  } else {
    const condition: string = cluster.condition ?? '';
    const chris: string | undefined = condition === 'UP' ? cluster.chris?.[0]?.condition : undefined;
    if (chris === 'DEPLOYING' || chris === 'FAILED') return { text: `${billing ? 'BILLING · ' : ''}${chris === 'DEPLOYING' ? 'DEPLOYING CHRIS' : 'THE CHRIS DEPLOY FAILED'}`, billing };
    why = Object.hasOwn(CONDITION_WHY_WORDS, condition) ? (CONDITION_WHY_WORDS[condition] as string) : condition;
  }
  return billing ? { text: `BILLING · ${why}`, billing } : { text: `${why} · NOTHING BILLED`, billing };
}

/** One step as drawn on the grid and the strip. */
export interface StepLook {
  /** Its number in build order, two digits. */
  n: string;
  name: string;
  /** The word under it. */
  word: string;
  /** How it is drawn when it is not under way (a step under way is drawn by its activity alone). */
  tone: 'done' | 'running' | 'failed' | 'asking' | 'next' | 'later' | 'unknown' | 'expired';
  /** What it rests on, in a line. */
  note: string;
  /** Whether billing starts at it: the line is drawn before it. */
  billFrom: boolean;
  /** What the tenancy holds of what it makes, as the compartment was counted (`LIVE: 3 INSTANCES`, `NONE LIVE`); null for a step that makes nothing in the cloud, or when the compartment was not counted. */
  held: string | null;
  /** Whether the record says done and the tenancy holds none of what it makes. */
  unheld: boolean;
  /** The step as work: running (its clock from when it started, what it waits on), done, failed or not started; the activity mark draws it. */
  activity: Activity;
  /** The cluster's name, what the step is heard by. */
  cluster: string;
}

/**
 * When a cluster was last heard, and whether its task is followed from here: what an activity needs to go stale, or not.
 *
 * @example
 * ```ts
 * const heard: ClusterHeard = { heardAt: aliveHeard_get(cluster.name), followed: true };
 * ```
 */
export interface ClusterHeard {
  /** When the cluster was last heard (a read or an event), epoch milliseconds. */
  readonly heardAt: number;
  /** Whether its task is followed from here. */
  readonly followed: boolean;
}

/** Heard as followed: what is drawn never goes stale (a pure read of the model). */
export const HEARD_FOLLOWED: ClusterHeard = Object.freeze({ heardAt: 0, followed: true });

/**
 * Whether a step is in flight: the record says it runs, and the cluster's build task, alive when read, names it.
 *
 * @param cluster - The cluster.
 * @param name - The step.
 * @returns True when the build's task runs that step.
 *
 * @example
 * ```ts
 * stepInFlight_is(cluster, 'hosts'); // true while /proc/steps/<name>-build runs hosts
 * ```
 */
export function stepInFlight_is(cluster: ClusterSummary, name: string): boolean {
  const running = cluster.running;
  if (running === null || running === undefined || running.job.endsWith('-teardown')) return false;
  return running.step === name && cluster.steps.some((step): boolean => (step.name ?? step.folder.replace(/^\d+-/, '')) === name && step.state === 'running');
}

/** What each step that makes something in the cluster's compartment makes, by the kinds its count names (the DNS records live in the base domain's zone, elsewhere, so the count does not attest them). */
const STEP_MAKES: Readonly<Record<string, ReadonlyArray<[string, string]>>> = {
  iso: [['buckets', 'BUCKET']],
  'infra-apply': [['instances', 'INSTANCE'], ['loadbalancers', 'BALANCER'], ['volumes', 'VOLUME']],
};

/**
 * What the tenancy holds of what a step makes, as its compartment was counted.
 *
 * @param name - The step.
 * @param resources - The compartment's counts by kind, or null when not counted.
 * @returns The words, or null when the step makes nothing the count names (or nothing was counted).
 */
export function stepHeld_derive(name: string, resources: Readonly<Record<string, number | undefined>> | null | undefined): string | null {
  if (resources === null || resources === undefined) return null;
  if (name === 'compartment') return 'EXISTS';
  const makes = STEP_MAKES[name];
  if (makes === undefined) return null;
  const held: string[] = makes.filter(([kind]): boolean => (resources[kind] ?? 0) > 0).map(([kind, word]): string => `${resources[kind] as number} ${word}${(resources[kind] as number) === 1 ? '' : 'S'}`);
  return held.length === 0 ? 'NONE LIVE' : `LIVE: ${held.join(' · ')}`;
}

/** The activity state each step tone is, when it is not under way. */
const TONE_ACTIVITY: Readonly<Record<StepLook['tone'], ActivitySaid>> = Object.freeze({
  done: 'done', running: 'running', failed: 'failed', asking: 'idle', next: 'idle', later: 'idle', unknown: 'idle', expired: 'idle',
});

/**
 * Each step, as the grid and the strip draw it. A step is drawn RUNNING only
 * while the build's task runs it; one the record says runs and no task does
 * (the task died, or was stopped, mid-step) says NOTHING IS RUNNING IT
 * instead. Whether it was heard lately is the activity's to say, not the step's.
 *
 * @param cluster - The cluster.
 * @param heard - When the cluster was last heard, and whether its task is followed.
 * @returns The steps in build order.
 *
 * @example
 * ```ts
 * stepLooks_build(cluster).find((look: StepLook): boolean => look.activity.state === 'running')?.name; // 'hosts'
 * ```
 */
export function stepLooks_build(cluster: ClusterSummary, heard: ClusterHeard = HEARD_FOLLOWED): StepLook[] {
  return cluster.steps.map((step, index: number): StepLook => {
    const name: string = step.name ?? step.folder.replace(/^\d+-/, '');
    const held: string | null = stepHeld_derive(name, cluster.resources);
    const [word, tone] = stepWord_derive(cluster, step, name);
    const orphan: boolean = word === ACTIVITY_ORPHAN_WORD;
    const running: boolean = tone === 'running';
    // In flight: its clock from when it started, and what it waits on, as it last said. A step done reads DONE alone.
    const activity: Activity = {
      ...ACTIVITY_IDLE, what: name, heardAt: heard.heardAt, followed: heard.followed,
      state: orphan ? 'failed' : TONE_ACTIVITY[tone], reason: orphan ? ACTIVITY_ORPHAN_REASON : null,
      since: running ? step.started ?? cluster.running?.since ?? null : null,
      waiting: running ? step.waiting ?? null : null,
      progress: running ? step.progress ?? null : null,
    };
    return {
      n: String(index + 1).padStart(2, '0'), name, word, tone, note: noteShort_format(step.evidence ?? ''),
      billFrom: name === cluster.billingStep, held, unheld: tone === 'done' && held === 'NONE LIVE', activity, cluster: cluster.name,
    };
  });
}

/**
 * A step's word and tone, from its record and whether the build's task runs it now.
 *
 * @param cluster - The cluster.
 * @param step - The step as the cluster carries it.
 * @param name - Its name.
 * @returns The word and the tone.
 */
function stepWord_derive(cluster: ClusterSummary, step: ClusterSummary['steps'][number], name: string): [string, StepLook['tone']] {
  // Torn down whole, what a step made is gone: it was done, it does not stand.
  if (step.state === 'done') return cluster.condition === 'GONE' ? ['REMOVED', 'later'] : ['DONE', 'done'];
  // No task, never RUNNING: the record is said as what it is.
  if (step.state === 'running') return stepInFlight_is(cluster, name) ? [ACTIVITY_WORDS.running, 'running'] : [ACTIVITY_ORPHAN_WORD, 'unknown'];
  const kept: Readonly<Record<string, [string, StepLook['tone']]>> = { failed: ['FAILED', 'failed'], expired: ['EXPIRED', 'expired'], unknown: ['UNKNOWN', 'unknown'] };
  if (Object.hasOwn(kept, step.state)) return kept[step.state] as [string, StepLook['tone']];
  if (name === cluster.next) return cluster.asking !== null && cluster.asking !== undefined ? ['ASKING', 'asking'] : ['NEXT', 'next'];
  return ['NOT DONE', 'later'];
}

/** One teardown step as the TEARDOWN seat draws it: a row that reads EXISTS (or NOT COUNTED) until it goes, REMOVING while it does, REMOVED once it has. */
export interface TeardownLook {
  /** The kernel's name for it (`mount`, `destroy`, …), in the order they run. */
  name: string;
  /** What goes, in the seat's words. */
  what: string;
  /** How it goes. */
  how: string;
  /** The word on the row. */
  word: string;
  tone: 'stands' | 'going' | 'gone' | 'skipped' | 'failed';
  /** What went, or why it failed, when the kernel said. */
  note: string | null;
  /** The step as work: removing (its clock from when it started, what it waits on), gone, failed or standing; the activity mark draws it. */
  activity: Activity;
}

/** The seat's words for each teardown step the kernel runs, by its name: what goes, and how. */
export const TEARDOWN_WORDS: Readonly<Record<string, readonly [string, string]>> = Object.freeze({
  mount: ['the file store\'s mount', 'a destroy job on the mount stack, which stands in the cluster\'s subnet'],
  workers: ['the day-2 workers', 'a destroy job on each day-2 workers\' stack, and their machines'],
  destroy: ['the stack\'s resources', 'a destroy job on the cluster\'s Resource Manager stack'],
  dns: ['the DNS records', 'api, api-int and *.apps in the zone'],
  image: ['the image and its link', 'the discovery ISO and its pre-authenticated request'],
  volumes: ['the cluster\'s volumes', 'the block volumes the CSI driver made for its claims, found through the cluster, and any left in the compartment with the attribution tag'],
  stack: ['the stack itself', 'it carries the tag; if left, the cluster would show up as found again'],
  compartment: ['its compartment and the image bucket', 'only if stratus created them (clusters/<name>); a compartment created elsewhere stays and loses the tag'],
  installer: ['the installer\'s records', 'the cluster and the infra-env at Red Hat'],
  files: ['the file system', 'kept, with its data, unless you tear down with --all'],
});

/**
 * The seat's words for a teardown step: its own, or a plain fallback for a step this screen has no words for.
 *
 * @param name - The kernel's name for the step.
 * @returns What goes, and how.
 *
 * @example
 * ```ts
 * teardownWords_get('mount')[0]; // 'the file store\'s mount'
 * ```
 */
export function teardownWords_get(name: string): readonly [string, string] {
  return Object.hasOwn(TEARDOWN_WORDS, name) ? TEARDOWN_WORDS[name] as readonly [string, string] : [`the ${name} step`, 'a step stratus runs'];
}

/** The teardown row's word, tone and activity state for each active or finished step state. */
const TEARDOWN_STEP_STATES: Readonly<Record<string, { /** The step's word. */ readonly word: string; /** The step's tone. */ readonly tone: TeardownLook['tone']; /** Its activity state. */ readonly state: ActivitySaid }>> = Object.freeze({
  running: { word: 'REMOVING', tone: 'going', state: 'running' },
  done: { word: 'REMOVED', tone: 'gone', state: 'done' },
  skipped: { word: 'NOTHING', tone: 'skipped', state: 'done' },
});

/**
 * The word a teardown step reads before it has started.
 *
 * @param cluster - The cluster.
 * @param name - The step.
 * @returns `EXISTS · READ 14:22 UTC`, `NOT COUNTED · NOT READ`, or `NOT COUNTED · CHECKED WHEN TEARDOWN RUNS`.
 */
function teardownStanding_word(cluster: ClusterSummary, name: string): string {
  // Standing, as the compartment was last counted: said with when, so the word is a read, not a default.
  // What the compartment's count reads (its machines, balancers, volumes in the stack; the compartment itself) is said
  // with when; the rest (the claims' volumes, the DNS records, the image) is counted only when the line runs.
  const counted: boolean = name === 'destroy' || name === 'compartment' || name === 'stack';
  // What no count read is never said to stand: it is NOT COUNTED, and the line counts it as it runs (clause 1b).
  if (!counted) return 'NOT COUNTED · CHECKED WHEN TEARDOWN RUNS';
  const readAt: string | null | undefined = cluster.resourcesAt;
  return readAt != null ? `EXISTS · READ ${wallClock_text(readAt)}` : 'NOT COUNTED · NOT READ';
}

/**
 * Each teardown step as the seat draws it, every step the kernel runs, in its
 * order: the kernel's record once a teardown has started (its steps as they
 * stand, whatever their names), the contract's list before.
 *
 * @param cluster - The cluster.
 * @param heard - When the cluster was last heard, and whether its teardown is followed.
 * @returns The steps in the order they run.
 *
 * @example
 * ```ts
 * teardownLooks_build(cluster).map((look: TeardownLook): string => look.name); // ['mount', 'workers', 'destroy', …, 'files']
 * ```
 */
export function teardownLooks_build(cluster: ClusterSummary, heard: ClusterHeard = HEARD_FOLLOWED): TeardownLook[] {
  const steps = cluster.teardown?.steps ?? CLUSTER_TEARDOWN_STEPS.map((name: string) => ({ name, state: 'not done', started: null, ended: null, note: null, waiting: null }));
  return steps.map((step): TeardownLook => {
    const [what, how] = teardownWords_get(step.name);
    const base: Activity = { ...ACTIVITY_IDLE, what: step.name, heardAt: heard.heardAt, followed: heard.followed };
    if (step.state === 'not done') return { name: step.name, what, how, word: teardownStanding_word(cluster, step.name), tone: 'stands', note: step.note, activity: base };
    const mapped = Object.hasOwn(TEARDOWN_STEP_STATES, step.state) ? TEARDOWN_STEP_STATES[step.state] : undefined;
    const state: ActivitySaid = mapped?.state ?? 'failed';
    const activity: Activity = {
      ...base, state, since: step.started, endedAt: state === 'running' ? null : step.ended,
      waiting: state === 'running' ? step.waiting ?? null : null, reason: state === 'failed' ? step.note : null,
    };
    return { name: step.name, what, how, word: mapped?.word ?? 'FAILED', tone: mapped?.tone ?? 'failed', note: step.note, activity };
  });
}

/**
 * A step's evidence cut to what a cell has room for: what `harbor-oci` said
 * of an adopted step, without the preamble.
 *
 * @param evidence - The evidence.
 * @returns The short form.
 */
export function noteShort_format(evidence: string): string {
  const adopted: RegExpMatchArray | null = evidence.match(/^done before adoption \(harbor-oci: [a-z ]+, (.*)\)$/);
  const text: string = adopted?.[1] ?? evidence;
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

/** How many steps are done, of how many. */
export function stepsDone_count(cluster: ClusterSummary): { done: number; total: number } {
  return { done: cluster.steps.filter((step): boolean => step.state === 'done').length, total: cluster.steps.length };
}

/** One row of SINCE LAST COMMAND. */
export interface SinceRow {
  label: string;
  text: string;
}

/**
 * The last two steps whose state moved between two reads of the same cluster.
 *
 * @param before - The cluster before the command.
 * @param after - The cluster now.
 * @returns Up to two rows naming the steps that moved.
 */
function sinceSteps_rows(before: ClusterSummary, after: ClusterSummary): SinceRow[] {
  const stepKey_read = (step: ClusterSummary['steps'][number]): string => step.name ?? step.folder;
  const stepsBefore: Map<string, string> = new Map(before.steps.map((step): [string, string] => [stepKey_read(step), step.state]));
  const moved = after.steps.filter((step): boolean => stepsBefore.get(stepKey_read(step)) !== step.state);
  return moved.slice(-2).map((step): SinceRow => {
    const key: string = stepKey_read(step);
    return { label: key.toUpperCase(), text: `${(stepsBefore.get(key) ?? 'NONE').toUpperCase()} → ${step.state.toUpperCase()}` };
  });
}

/**
 * Changes in verify, plan, hourly cost and lock between two reads of the same cluster.
 *
 * @param before - The cluster before the command.
 * @param after - The cluster now.
 * @returns The rows for each changed reading.
 */
function sinceReadings_rows(before: ClusterSummary, after: ClusterSummary): SinceRow[] {
  const rows: SinceRow[] = [];
  const verify_read = (cluster: ClusterSummary): string | null => cluster.verify == null ? null : verifyWords_render(cluster.verify.checks);
  const verifyAfter: string | null = verify_read(after);
  if (verify_read(before) !== verifyAfter) rows.push({ label: 'VERIFY', text: verifyAfter ?? 'NOT RUN' });
  const plan_read = (cluster: ClusterSummary): string | null => cluster.plan == null ? null : planWords_render(cluster.plan);
  const planAfter: string | null = plan_read(after);
  if (plan_read(before) !== planAfter) rows.push({ label: 'PLAN', text: planAfter ?? 'NONE' });
  const hourly_read = (cluster: ClusterSummary): string | null => cluster.cost == null ? null : money_text(cluster.cost.hourly, cluster.cost.currency);
  const hourlyBefore: string | null = hourly_read(before);
  const hourlyAfter: string | null = hourly_read(after);
  if (hourlyBefore !== hourlyAfter && hourlyBefore !== null && hourlyAfter !== null) rows.push({ label: 'PER HOUR', text: `${hourlyBefore} → ${hourlyAfter}` });
  if (before.protected !== after.protected) rows.push({ label: 'PROTECTED', text: after.protected === false ? 'NO' : 'YES' });
  return rows;
}

/**
 * What changed between two reads of a cluster, as SINCE LAST COMMAND says it.
 *
 * @param before - The cluster when the last command was sent, or null.
 * @param after - The cluster now.
 * @returns At most three rows; one saying nothing changed when nothing did.
 */
export function since_build(before: ClusterSummary | null, after: ClusterSummary): SinceRow[] {
  if (before === null) return [{ label: '', text: 'FIRST READ' }];
  // Another cluster than the one before the command: a new one's spec written (nothing made yet), or the first read of it.
  if (before.name !== after.name) return [{ label: after.name.toUpperCase(), text: after.condition === 'SIZING' ? 'SPEC WRITTEN · NOTHING BUILT' : 'FIRST READ' }];
  const rows: SinceRow[] = [];
  if (before.condition !== after.condition) rows.push({ label: 'CONDITION', text: `${before.condition ?? '?'} → ${after.condition ?? '?'}` });
  // Adopted (or found again): where the cluster is kept moved, though nothing in the cloud did.
  if (before.origin !== after.origin) rows.push({ label: 'KEPT', text: `${(before.origin ?? '?').toUpperCase()} → ${(after.origin ?? '?').toUpperCase()}` });
  rows.push(...sinceSteps_rows(before, after), ...sinceReadings_rows(before, after));
  return rows.length === 0 ? [{ label: '', text: 'NO CHANGE' }] : rows.slice(0, 3);
}

/**
 * Verify's checks in a phrase.
 *
 * @param checks - The checks.
 * @returns `10 OF 10 PASS`, `9 OF 10 PASS · 1 FAIL`.
 */
export function verifyWords_render(checks: ReadonlyArray<{ ok: boolean | null }>): string {
  const passed: number = checks.filter((check): boolean => check.ok === true).length;
  const failed: number = checks.filter((check): boolean => check.ok === false).length;
  const skipped: number = checks.length - passed - failed;
  return `${passed} OF ${checks.length} PASS${failed > 0 ? ` · ${failed} FAIL` : ''}${skipped > 0 ? ` · ${skipped} NOT RUN` : ''}`;
}

/**
 * A plan's counts in a phrase, drift apart.
 *
 * @param plan - The plan.
 * @returns `52 + · 0 ~ · 0 −`, `0 + · 6 ~ TAG DRIFT · 0 −`.
 */
export function planWords_render(plan: NonNullable<ClusterSummary['plan']>): string {
  const real: number = plan.change + plan.replace;
  const change: string = real > 0 || plan.drift === 0 ? `${real} ~` : '';
  const drift: string = plan.drift > 0 ? `${plan.drift} ~ TAG DRIFT` : '';
  return [`${plan.create} +`, change, drift, `${plan.destroy} −`].filter((part: string): boolean => part !== '').join(' · ');
}

/**
 * A zone's short name: after the cloud's prefix (`disG:US-ASHBURN-AD-1` reads `AD-1`).
 *
 * @param zone - The zone.
 * @returns The short form.
 */
export function zoneShort_format(zone: string): string {
  const bare: string = zone.includes(':') ? zone.slice(zone.indexOf(':') + 1) : zone;
  const ad: RegExpMatchArray | null = bare.match(/AD-\d+$/i);
  return ad !== null ? ad[0].toUpperCase() : bare;
}

/** One zone's fit, as SIZE draws it. */
export interface ZoneFitLook {
  zone: string;
  /** The machines placed there. */
  nodes: string[];
  coresNeeded: number;
  coresFree: number | null;
  memoryNeeded: number;
  memoryFree: number | null;
  /** Null when the cloud did not say what is free. */
  fits: boolean | null;
  /** Whether it has the least room left after. */
  tightest: boolean;
}

/**
 * Whether a spec fits each zone: the planes one per zone, the workers round
 * the zones, each needing its cores and memory (stratus's `specFit_read`, as
 * presentation).
 *
 * @param size - What `cluster size` read.
 * @param spec - The spec as the levers stand.
 * @param name - The cluster's name, for the machines'.
 * @returns One per zone.
 */
export function sizeFit_compute(size: ClusterSizeModel, spec: ClusterSpecModel, name: string): ZoneFitLook[] {
  const count: number = Math.max(size.zones.length, 1);
  const placed: Array<{ name: string; vcpu: number; ramGib: number; zone: number }> = [];
  for (let i: number = 0; i < spec.controlPlane.count; i++) placed.push({ name: `${name}-cp-${i}`, vcpu: spec.controlPlane.vcpu, ramGib: spec.controlPlane.ramGib, zone: i % count });
  for (let i: number = 0; i < spec.workers.count; i++) placed.push({ name: `${name}-w-${i}`, vcpu: spec.workers.vcpu, ramGib: spec.workers.ramGib, zone: i % count });
  const fits: ZoneFitLook[] = size.zones.map((zone, index: number): ZoneFitLook => {
    const here = placed.filter((node): boolean => node.zone === index);
    const coresNeeded: number = here.reduce((sum: number, node): number => sum + node.vcpu / size.vcpuPerCore, 0);
    const memoryNeeded: number = here.reduce((sum: number, node): number => sum + node.ramGib, 0);
    const known: boolean = zone.coresFree !== null && zone.memoryFree !== null;
    return {
      zone: zone.zone, nodes: here.map((node): string => node.name), coresNeeded, coresFree: zone.coresFree, memoryNeeded, memoryFree: zone.memoryFree,
      fits: known ? coresNeeded <= (zone.coresFree as number) && memoryNeeded <= (zone.memoryFree as number) : null, tightest: false,
    };
  });
  const left = (fit: ZoneFitLook): number => fit.coresFree === null ? Infinity : (fit.coresFree - fit.coresNeeded) / Math.max(fit.coresFree, 1);
  const tightest: ZoneFitLook | undefined = [...fits].filter((fit): boolean => fit.coresFree !== null).sort((a, b): number => left(a) - left(b))[0];
  if (tightest !== undefined && fits.length > 1) tightest.tightest = true;
  return fits;
}

/** One line of SIZE's cost. */
export interface CostRow {
  what: string;
  /** Per hour, or null when not priced. */
  hourly: number | null;
}

/**
 * What a spec would cost an hour at list price, by what bills: compute,
 * memory, boot volumes, ChRIS's volumes, the load balancers.
 *
 * @param size - What `cluster size` read.
 * @param spec - The spec as the levers stand.
 * @returns The rows, the total (null when nothing is priced), the currency.
 */
export function sizeCost_compute(size: ClusterSizeModel, spec: ClusterSpecModel): { rows: CostRow[]; hourly: number | null; currency: string; filesGbMonth: number | null } {
  const vcpu: number = spec.controlPlane.count * spec.controlPlane.vcpu + spec.workers.count * spec.workers.vcpu;
  const gib: number = spec.controlPlane.count * spec.controlPlane.ramGib + spec.workers.count * spec.workers.ramGib;
  const volumeHour = (sizeGib: number, tier: string): number | null => size.services === null ? null
    : (sizeGib * (size.services.volumeGibMonth + (TIER_VPUS[tier] ?? 10) * size.services.vpuGibMonth)) / HOURS_PER_MONTH;
  const bootGib: number = spec.controlPlane.count * spec.controlPlane.bootGib + spec.workers.count * spec.workers.bootGib;
  const bootHour: number | null = size.services === null ? null
    : (volumeHour(spec.controlPlane.count * spec.controlPlane.bootGib, spec.controlPlane.bootTier) as number) + (volumeHour(spec.workers.count * spec.workers.bootGib, spec.workers.bootTier) as number);
  // ChRIS's files go on the file store when the list prices one: billed by the GB they fill, so no sum counts them (stratus's `specCostWhole_compute`).
  const chrisGib: number = (size.services?.fileGbMonth === undefined ? spec.chris.dataGib : 0) + spec.chris.databaseGib + spec.chris.queueGib;
  const rows: CostRow[] = [
    { what: `COMPUTE · ${vcpu} vCPU`, hourly: size.price === null ? null : vcpu * size.price.vcpuHour },
    { what: `MEMORY · ${gib} GiB`, hourly: size.price === null ? null : gib * size.price.gibHour },
    { what: `BOOT VOLUMES · ${bootGib} GiB`, hourly: bootHour },
    { what: `CHRIS VOLUMES · ${chrisGib} GiB`, hourly: volumeHour(chrisGib, 'balanced') },
    { what: `LOAD BALANCERS · ${BALANCERS}`, hourly: size.services === null ? null : BALANCERS * (size.services.balancerHour + BALANCER_MBPS * size.services.balancerMbpsHour) },
  ];
  const priced: CostRow[] = rows.filter((row: CostRow): boolean => row.hourly !== null);
  return { rows, hourly: priced.length === 0 ? null : priced.reduce((sum: number, row: CostRow): number => sum + (row.hourly as number), 0), currency: size.price?.currency ?? 'USD', filesGbMonth: size.services?.fileGbMonth ?? null };
}

/**
 * The line COMMIT sends: `cluster new` with each option that differs from
 * the spec a new cluster starts from.
 *
 * @param name - The new cluster's name.
 * @param spec - The spec as the levers stand.
 * @param start - The spec a new cluster starts from.
 * @param zone - The DNS zone to name, when it is not the session's default.
 * @returns The line.
 */
export function newLine_build(name: string, spec: ClusterSpecModel, start: ClusterSpecModel, zone: string | null = null): string {
  const words: string[] = ['cluster', 'new', name];
  if (zone !== null) words.push('--base-domain', zone);
  const pool = (one: ClusterSpecModel['controlPlane']): string => `${one.count}x${one.vcpu}/${one.ramGib}`;
  if (spec.family !== start.family) words.push('--family', spec.family);
  if (spec.fips !== start.fips) words.push('--fips', spec.fips ? 'on' : 'off');
  if (pool(spec.controlPlane) !== pool(start.controlPlane)) words.push('--plane', pool(spec.controlPlane));
  if (pool(spec.workers) !== pool(start.workers)) words.push('--workers', pool(spec.workers));
  if (spec.chris.dataGib !== start.chris.dataGib) words.push('--data', String(spec.chris.dataGib));
  if (spec.chris.databaseGib !== start.chris.databaseGib) words.push('--database', String(spec.chris.databaseGib));
  if (spec.chris.queueGib !== start.chris.queueGib) words.push('--queue', String(spec.chris.queueGib));
  return words.join(' ');
}

/**
 * A copy of a spec, nothing shared, for levers to move.
 *
 * @param spec - The spec.
 * @returns The copy.
 */
export function spec_copy(spec: ClusterSpecModel): ClusterSpecModel {
  return { family: spec.family, fips: spec.fips, controlPlane: { ...spec.controlPlane }, workers: { ...spec.workers }, chris: { ...spec.chris } };
}

/**
 * Whether a name may be a new cluster's, and why not.
 *
 * @param name - The name typed.
 * @param known - The clusters there are.
 * @returns Null when it may; else why not.
 */
export function nameRefusal_derive(name: string, known: ReadonlyArray<string>): string | null {
  if (name === '') return 'NAME IT FIRST';
  if (!CLUSTER_NAME.test(name)) return 'USE a-z, 0-9 AND -, STARTING WITH A LETTER';
  if (known.includes(name)) return `${name.toUpperCase()} IS TAKEN`;
  return null;
}

/**
 * The addresses a new Trusted Domain's ChRIS is given; one empty or absent is the cluster's own.
 *
 * @example
 * ```ts
 * const given: TenantAddresses = { signIn: 'hub.example.org', email: 'ops@example.org' };
 * ```
 */
export interface TenantAddresses {
  /** Where people sign in. */
  readonly signIn?: string;
  /** CUBE's host. */
  readonly cubeHost?: string;
  /** The Let's Encrypt account. */
  readonly email?: string;
}

/**
 * Whether a host needs a certificate of its own: a name that is not directly under a cluster's apps domain, which the
 * cluster's own certificate does not cover.
 *
 * @param host - The host, or one label of it; empty for the cluster's own.
 * @returns True when Let's Encrypt must issue one.
 *
 * @example
 * ```ts
 * certificateNeeded_is('hub.example.org'); // true
 * ```
 */
export function certificateNeeded_is(host: string): boolean {
  return host.includes('.') && !/^[^.]+\.apps\./.test(host);
}

/**
 * Why a new Trusted Domain's SIGN-IN ADDRESS or CERTIFICATE EMAIL holds BUILD back, or null.
 *
 * @param host - What SIGN-IN ADDRESS holds, trimmed.
 * @param email - What CERTIFICATE EMAIL holds, trimmed.
 * @returns The refusal in BUILD's words, or null.
 *
 * @example
 * ```ts
 * signInRefusal_derive('hub.example.org', ''); // 'ENTER A CERTIFICATE EMAIL'
 * ```
 */
export function signInRefusal_derive(host: string, email: string): string | null {
  if (host !== '' && !HOST_NAME.test(host)) return 'SIGN-IN ADDRESS MUST BE A HOST NAME, SUCH AS hub.example.org';
  if (email !== '' && !EMAIL.test(email)) return 'CERTIFICATE EMAIL MUST BE AN EMAIL ADDRESS';
  return email === '' && certificateNeeded_is(host) ? 'ENTER A CERTIFICATE EMAIL' : null;
}

/** The lines each control sends, by what it does. */
export const LINES = {
  status: (name: string): string => `cluster ${name}`,
  adopt: (name: string): string => `cluster adopt ${name}`,
  plan: (name: string): string => `cluster plan ${name}`,
  verify: (name: string): string => `cluster verify ${name}`,
  spend: (name: string): string => `spend ${name}`,
  build: (name: string): string => `cluster build ${name}`,
  kill: (job: string): string => `kill ${job}`,
  follow: (name: string): string => `cluster build ${name}`,
  /** Follows a task by its job id (a teardown, whose own line would ask again). */
  wait: (job: string): string => `wait ${job}`,
  protect: (name: string, on: boolean): string => `cluster protect ${name} ${on ? 'on' : 'off'}`,
  teardown: (name: string): string => `cluster teardown ${name}`,
  size: (family?: string): string => family === undefined ? 'cluster size' : `cluster size --family ${family}`,
  // An address goes on the tenant's play only when it was given: else `tenant.mise` takes the cluster's own.
  tenant: (name: string, given: TenantAddresses = {}): string => `play ~/tenant.mise --param NAME=${name}${([['PORTER_HOST', given.signIn], ['CUBE_HOST', given.cubeHost], ['ACME_EMAIL', given.email]] as Array<[string, string | undefined]>).map(([param, value]): string => value === undefined || value === '' ? '' : ` --param ${param}=${word_write(value)}`).join('')}`,
} as const;

/**
 * Why a new Trusted Domain's CUBE ADDRESS holds BUILD back, or null: empty
 * is the cluster's own `cube.apps.<name>.<zone>`; anything else is a host name.
 *
 * @param host - What CUBE ADDRESS holds, trimmed.
 * @returns The refusal in BUILD's words, or null.
 *
 * @example
 * ```ts
 * cubeHostRefusal_derive('blt.chrisproject.org'); // null
 * cubeHostRefusal_derive('blt'); // 'CUBE ADDRESS MUST BE A HOST NAME, SUCH AS blt.chrisproject.org'
 * ```
 */
export function cubeHostRefusal_derive(host: string): string | null {
  return host === '' || HOST_NAME.test(host) ? null : 'CUBE ADDRESS MUST BE A HOST NAME, SUCH AS blt.chrisproject.org';
}

/**
 * What the TD controller says it waits on while a read is in flight: the body's note and the header's row.
 *
 * @example
 * ```ts
 * const said: ReadingSaid = { title: 'READING · cluster quay', what: 'The answer appears here when it comes.', word: 'READING', line: 'cluster quay' };
 * ```
 */
export interface ReadingSaid {
  /** The note's title (`READING THE TENANCY`, `WAITING · cluster plan quay`). */
  readonly title: string;
  /** The line it waits on, and what arrives when it answers. */
  readonly what: string;
  /** The header's word: READING, or WAITING for a line that does more than read. */
  readonly word: string;
  /** The header's value: the line, or what is read again after it. */
  readonly line: string;
}

/**
 * What the controller is doing when it may be waiting on a read.
 *
 * @example
 * ```ts
 * const state: ReadingState = { opening: false, busy: 'cluster plan quay', reading: null };
 * ```
 */
export interface ReadingState {
  /** The controller opened and the clusters have not been read yet. */
  readonly opening: boolean;
  /** The line on the lane, or null. */
  readonly busy: string | null;
  /** The line after which the clusters are read again, or null. */
  readonly reading: string | null;
}

/** Lines whose run the screen draws as it goes (BUILD's steps, TEARDOWN's, a ChRIS deploy's, the strip's questions): no note stands over them. */
const LINE_FOLLOWED: RegExp = /^(cluster (build|teardown)|chris deploy|play|wait|kill) /;

/** Lines that only read: a cluster's status (`cluster quay`) and its spend. */
const LINE_READS: RegExp = /^(cluster [^\s]+|spend [^\s]+)$/;

/**
 * What the controller waits on, if anything: the first read of the clusters
 * when it opens, a line sent that the screen does not draw as it runs (a
 * status, a plan, a spend, a verify, a lock), or the clusters read again
 * after a line. Nothing while a build or a teardown runs: their steps are
 * drawn as they go, and their questions stand on the strip.
 *
 * @param state - What the controller is doing.
 * @returns What it says, or null when nothing is in flight.
 *
 * @example
 * ```ts
 * readingSaid_derive({ opening: false, busy: 'cluster plan quay', reading: null })?.title; // 'WAITING · cluster plan quay'
 * ```
 */
export function readingSaid_derive(state: ReadingState): ReadingSaid | null {
  if (state.opening) {
    return { title: 'READING THE TENANCY', what: 'Running `cluster status`: the clusters this host keeps, and any found in the tenancy by their tag. They appear when it answers.', word: 'READING', line: 'cluster status' };
  }
  if (state.reading !== null) {
    return { title: 'READING THE CLUSTERS AGAIN', what: `Running \`cluster status\` after \`${state.reading}\`. This screen shows the last reading until the tenancy answers.`, word: 'READING', line: `the clusters again, after ${state.reading}` };
  }
  if (state.busy === null || LINE_FOLLOWED.test(state.busy)) return null;
  const word: string = LINE_READS.test(state.busy) ? 'READING' : 'WAITING';
  const what: string = 'The result will appear here. Live output is in the log.';
  return { title: `${word} · ${state.busy}`, what, word, line: state.busy };
}

/**
 * A node pool's shape as a tier sets it: how many nodes, and each one's vCPUs and GiB.
 *
 * @example
 * ```ts
 * const workers: TierPool = { count: 3, vcpu: 8, ramGib: 40 };
 * ```
 */
export interface TierPool {
  /** How many nodes. */
  readonly count: number;
  /** vCPUs each. */
  readonly vcpu: number;
  /** GiB of memory each. */
  readonly ramGib: number;
}

/**
 * A size a new cluster may start from, as SIZE offers it on a pill: pressed,
 * it sets the control plane and the workers on the levers.
 *
 * @example
 * ```ts
 * const tier: ClusterTier | undefined = CLUSTER_TIERS.find((one: ClusterTier): boolean => one.key === 'standard');
 * ```
 */
export interface ClusterTier {
  /** Its key. */
  readonly key: string;
  /** Its pill's word. */
  readonly label: string;
  /** What it holds, in the operator's words. */
  readonly holds: string;
  /** The control plane. */
  readonly controlPlane: TierPool;
  /** The workers. */
  readonly workers: TierPool;
  /** Why it is not offered, or null when it is. */
  readonly unbuilt: string | null;
}

/**
 * Why a tier of one control-plane node is not offered, or null when it is:
 * stratus installs a single node alone and adds its workers after the install
 * (day-2), so COMPACT and BASIC are offered.
 */
const SINGLE_PLANE_UNBUILT: string | null = null;

/**
 * A worker as every tier sizes it (the operator, 2026-12-13): 40 GiB runs
 * one FreeSurfer (16 GiB) beside CUBE's services, and 8 vCPU leaves about 4
 * for plugins after the chart's own pods, which request 3.55 CPU (chris 1.1.0).
 * A tier grows by adding workers, never by growing them.
 */
const TIER_WORKER: Pick<TierPool, 'vcpu' | 'ramGib'> = { vcpu: 8, ramGib: 40 };

/** A control-plane node as every tier sizes it. */
const TIER_PLANE: Pick<TierPool, 'vcpu' | 'ramGib'> = { vcpu: 8, ramGib: 24 };

/** The tiers SIZE offers, in the order of its pills (the operator, 2026-12-13): the one declaration. CUSTOM is not a tier; it is the levers moved. */
export const CLUSTER_TIERS: ReadonlyArray<ClusterTier> = [
  { key: 'compact', label: 'COMPACT', holds: 'CUBE and one FreeSurfer; no HA', controlPlane: { count: 1, ...TIER_PLANE }, workers: { count: 1, ...TIER_WORKER }, unbuilt: SINGLE_PLANE_UNBUILT },
  { key: 'basic', label: 'BASIC', holds: 'CUBE and three FreeSurfers; no HA', controlPlane: { count: 1, ...TIER_PLANE }, workers: { count: 2, ...TIER_WORKER }, unbuilt: SINGLE_PLANE_UNBUILT },
  { key: 'standard', label: 'STANDARD', holds: 'CUBE and five FreeSurfers; full HA', controlPlane: { count: 3, ...TIER_PLANE }, workers: { count: 3, ...TIER_WORKER }, unbuilt: null },
];

/** The tier a new cluster opens on: the one stratus builds. */
export const TIER_START: string = 'standard';

/** The key SIZE wears when the levers match no tier. */
export const TIER_CUSTOM: string = 'custom';

/**
 * A tier set on a spec: its control plane's and its workers' counts and
 * sizes; the family, the boot volumes and ChRIS's volumes kept.
 *
 * @param spec - The spec on the levers, changed in place.
 * @param tier - The tier.
 *
 * @example
 * ```ts
 * tier_apply(levers, CLUSTER_TIERS[2] as ClusterTier);
 * ```
 */
export function tier_apply(spec: ClusterSpecModel, tier: ClusterTier): void {
  Object.assign(spec.controlPlane, tier.controlPlane);
  Object.assign(spec.workers, tier.workers);
}

/**
 * The tier a spec is, when its pools are exactly one's; CUSTOM otherwise.
 *
 * @param spec - The spec.
 * @returns The tier's key, or `custom`.
 *
 * @example
 * ```ts
 * tierKey_derive(cluster.spec); // 'standard'
 * ```
 */
export function tierKey_derive(spec: ClusterSpecModel): string {
  const pool_match = (pool: ClusterSpecModel['controlPlane'], shape: TierPool): boolean => pool.count === shape.count && pool.vcpu === shape.vcpu && pool.ramGib === shape.ramGib;
  return CLUSTER_TIERS.find((tier: ClusterTier): boolean => pool_match(spec.controlPlane, tier.controlPlane) && pool_match(spec.workers, tier.workers))?.key ?? TIER_CUSTOM;
}

/**
 * A tier's shape in words, for its row under the pills.
 *
 * @param tier - The tier.
 * @returns `3 × 8 vCPU / 24 GiB · 3 WORKERS × 8 vCPU / 40 GiB`.
 *
 * @example
 * ```ts
 * tierShape_render(tier); // '3 × 8 vCPU / 24 GiB · 3 WORKERS × 8 vCPU / 40 GiB'
 * ```
 */
export function tierShape_render(tier: ClusterTier): string {
  const pool_words = (pool: TierPool): string => `${String(pool.vcpu)} vCPU / ${String(pool.ramGib)} GiB`;
  const workers: string = `${String(tier.workers.count)} WORKER${tier.workers.count === 1 ? '' : 'S'}`;
  return `${String(tier.controlPlane.count)} × ${pool_words(tier.controlPlane)} · ${workers} × ${pool_words(tier.workers)}`;
}

/**
 * The FIPS pill's word: whether OpenShift installs in FIPS mode, which is
 * set at install and never changed after.
 *
 * @param fips - Whether FIPS is on.
 * @returns `FIPS: ON` or `FIPS: OFF`.
 *
 * @example
 * ```ts
 * fipsPill_text(true); // 'FIPS: ON'
 * ```
 */
export function fipsPill_text(fips: boolean): string {
  return `FIPS: ${fips ? 'ON' : 'OFF'}`;
}
