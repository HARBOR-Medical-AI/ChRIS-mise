/**
 * @file The route of a Trusted Domain on a cluster: the stops from its sizes
 * to an open ChRIS, each with the steps inside it, where the domain stands on
 * it, and the one act that comes next. Read from the cluster as it stands on
 * each draw, never from what just ended. Pure of DOM.
 *
 * Key components:
 * - `route_build`: the six stops, each with its state, its words and its steps.
 * - `routeOpen_pick`: the stop whose steps are shown when none was pressed.
 * - `routeNext_derive`: the one act that comes next, or null while a task runs.
 * - `chrisLooks_build`: a ChRIS deploy's phases as steps.
 *
 * Typical usage:
 * ```ts
 * const stops: RouteStop[] = route_build(cluster, heard);
 * const next: RouteNext | null = routeNext_derive(cluster, deployLine);
 * ```
 *
 * Dependencies: `@fnndsc/menu`'s cluster models and activity contract; the controller's model.
 *
 * @module
 */

import { ACTIVITY_IDLE, ACTIVITY_WORDS, CHRIS_PROFILE_OFFERS, type ActivitySaid, type ChrisPart, type ChrisProfileOffer, type ClusterSummary, type FoundationChris } from '@fnndsc/menu';

import { CHRIS_STEPS, duration_text, HEARD_FOLLOWED, LINES, noteShort_format, stepLooks_build, tierKey_derive, verifyWords_render, type ClusterHeard, type StepLook } from './model.js';

/** A stop on the route. */
export type StopKey = 'size' | 'prepare' | 'build' | 'check' | 'deploy' | 'open';

/** Where the domain stands on a stop. */
export type StopState = 'done' | 'running' | 'asking' | 'failed' | 'next' | 'later';

/**
 * One stop as the map draws it.
 *
 * @example
 * ```ts
 * const check: RouteStop | undefined = route_build(cluster).find((stop: RouteStop): boolean => stop.key === 'check');
 * ```
 */
export interface RouteStop {
  /** Which stop. */
  readonly key: StopKey;
  /** Its name on the map. */
  readonly label: string;
  /** Where the domain stands on it. */
  readonly state: StopState;
  /** The words under its name (`6 OF 8 · hosts`). */
  readonly said: string;
  /** The steps inside it, in order; none for SIZE and OPEN CHRIS. */
  readonly steps: ReadonlyArray<StepLook>;
}

/**
 * The one act that comes next, as the card under the map says it.
 *
 * @example
 * ```ts
 * const next: RouteNext | null = routeNext_derive(cluster, null);
 * ```
 */
export interface RouteNext {
  /** The card's word: NEXT, STOPPED where something failed, or DONE. */
  readonly word: 'NEXT' | 'STOPPED' | 'DONE';
  /** What stands and what is missing, in a sentence or two. */
  readonly said: string;
  /** The button's words, or null when nothing is owed. */
  readonly label: string | null;
  /** The line the button sends, or null when it opens a view or an address. */
  readonly line: string | null;
  /** The view the button opens, when it sends no line. */
  readonly view: 'size' | null;
  /** The address the button opens, when it does. */
  readonly href: string | null;
  /** Whether it is the first deploy of ChRIS, whose settings can still be changed. */
  readonly settings: boolean;
  /** Whether ChRIS is up, so its users can be added. */
  readonly users: boolean;
}

/** The stops' names, in the order they are reached. */
const STOP_LABELS: ReadonlyArray<readonly [StopKey, string]> = [
  ['size', 'SIZE'], ['prepare', 'PREPARE'], ['build', 'BUILD'], ['check', 'CHECK'], ['deploy', 'DEPLOY CHRIS'], ['open', 'OPEN CHRIS'],
];

/** The build step that is a stop of its own. */
const CHECK_STEP: string = 'verify';

/** The step billing starts at, when the session does not say. */
const BILLING_STEP_DEFAULT: string = 'infra-apply';

/** What each phase of a deploy does, before it has said anything of its own. */
const PHASE_WHAT: Readonly<Record<string, string>> = Object.freeze({ deploy: 'Installs ChRIS and its web interface', seed: 'Adds plugins and a test user', smoke: 'Signs in and tests ChRIS' });

/** What a phase does beside that, for a profile with a PACS. */
const PHASE_WHAT_PACS: Readonly<Record<string, string>> = Object.freeze({ deploy: 'Installs ChRIS, its web interface, Orthanc, PFDCM and oxidicom', smoke: 'Signs in, tests ChRIS and sends an image from Orthanc to CUBE' });

/**
 * Whether a profile has a PACS.
 *
 * @param profile - The ChRIS's profile, when it has one.
 * @returns True when it does.
 *
 * @example
 * pacsProfile_is('complete'); // true
 */
export function pacsProfile_is(profile: string | undefined): boolean {
  return CHRIS_PROFILE_OFFERS.some((offer: ChrisProfileOffer): boolean => offer.name === profile && offer.pacs);
}

/**
 * What a phase of a ChRIS's deploy does, in words.
 *
 * @param phase - The phase.
 * @param profile - The ChRIS's profile, when it has one.
 * @returns The words.
 */
function phaseWhat_say(phase: string, profile: string | undefined): string {
  return (pacsProfile_is(profile) ? PHASE_WHAT_PACS[phase] : undefined) ?? PHASE_WHAT[phase] ?? '';
}

/** What a part is called in a sentence, where its own name says nothing to a person who has not met it. */
const PART_SAID: Readonly<Record<string, string>> = Object.freeze({ porter: 'the web interface', berths: 'berths' });

/** The part people sign in through; a ChRIS deployed before it existed has none in its list. */
const PORTER_PART: string = 'porter';

/**
 * What a deploy under way over a ChRIS that already runs is adding: the parts not up yet, or with none missing what
 * every deploy brings up to date. A first deploy adds nothing in particular.
 *
 * @param chris - The ChRIS.
 * @returns The words, or null when there is nothing in particular to say.
 *
 * @example
 * ```ts
 * partsAdded_say(chris); // 'Installing the web interface. The rest of ChRIS is already running.'
 * ```
 */
export function partsAdded_say(chris: FoundationChris): string | null {
  const parts: ReadonlyArray<ChrisPart> = chris.parts ?? [];
  if (!parts.some((part: ChrisPart): boolean => part.up)) return null;
  const missing: string[] = parts.filter((part: ChrisPart): boolean => !part.up).map((part: ChrisPart): string => part.name);
  if (chris.porter === null && !parts.some((part: ChrisPart): boolean => part.name === PORTER_PART)) missing.unshift(PORTER_PART);
  if (missing.length === 0) return `Updating the web interface${chris.berths === true ? ' and berths' : ''}. The rest of ChRIS is already running.`;
  const said: string[] = missing.map((name: string): string => PART_SAID[name.toLowerCase()] ?? name);
  const last: string = said.pop() as string;
  return `Installing ${said.length === 0 ? last : `${said.join(', ')} and ${last}`}. The rest of ChRIS is already running.`;
}

/**
 * What a deploy under way is doing now: its running job, and what that waits for or does.
 *
 * @param chris - The ChRIS.
 * @returns The words, or null when no job says.
 */
function taskRunning_say(chris: FoundationChris): string | null {
  const task: FoundationChris['phases'][number] | undefined = chris.tasks?.find((one): boolean => one.state === 'running');
  return task === undefined ? null : `${task.name}: ${task.waiting ?? task.note ?? ''}`;
}

/**
 * What a phase says beside its word: its own note, what it is adding while it installs, else what such a phase does.
 *
 * @param phase - The phase.
 * @param chris - The ChRIS, or null before one.
 * @returns The words.
 */
function phaseNote_say(phase: FoundationChris['phases'][number], chris: FoundationChris | null): string {
  const job: string | null = chris !== null && phase.name === 'deploy' && phase.state === 'running' ? taskRunning_say(chris) : null;
  if (job !== null) return job;
  const adding: string | null = chris !== null && phase.name === 'deploy' && phase.state === 'running' ? partsAdded_say(chris) : null;
  return phase.note !== null ? noteShort_format(phase.note) : adding ?? phaseWhat_say(phase.name, chris?.profile);
}

/** A deploy's phases, before one was ever started. */
const PHASES_UNSTARTED: FoundationChris['phases'] = Object.keys(PHASE_WHAT).map((name: string) => ({ name, state: 'not done', started: null, ended: null, note: null }));

/** Each phase state as a step is drawn: its word, its tone and its activity state. */
const PHASE_LOOKS: Readonly<Record<string, readonly [string, StepLook['tone'], ActivitySaid]>> = Object.freeze({
  done: ['DONE', 'done', 'done'],
  running: [ACTIVITY_WORDS.running, 'running', 'running'],
  pending: ['PENDING', 'running', 'waiting'],
  failed: ['FAILED', 'failed', 'failed'],
});

/** A phase not started yet. */
const PHASE_LATER: readonly [string, StepLook['tone'], ActivitySaid] = ['NOT DONE', 'later', 'idle'];

/**
 * The ChRIS on a cluster (it can have only one), or null.
 *
 * @param cluster - The cluster.
 * @returns The ChRIS its deploy recorded, or null before a first deploy.
 *
 * @example
 * ```ts
 * chrisOn_get(cluster)?.condition; // 'SERVING'
 * ```
 */
export function chrisOn_get(cluster: ClusterSummary): FoundationChris | null {
  return cluster.chris?.[0] ?? null;
}

/**
 * A ChRIS deploy's phases as steps: from the ChRIS on the cluster, else from
 * the build's own last steps where an older session ran them there, else the
 * phases a first deploy will run.
 *
 * @param cluster - The cluster.
 * @param heard - When the cluster was last heard, and whether its task is followed.
 * @returns The phases, in order.
 *
 * @example
 * ```ts
 * chrisLooks_build(cluster).map((look: StepLook): string => look.name); // ['deploy', 'seed', 'smoke']
 * ```
 */
export function chrisLooks_build(cluster: ClusterSummary, heard: ClusterHeard = HEARD_FOLLOWED): StepLook[] {
  const chris: FoundationChris | null = chrisOn_get(cluster);
  const older: StepLook[] = chris === null ? stepLooks_build(cluster, heard).filter((look: StepLook): boolean => CHRIS_STEPS.includes(look.name)) : [];
  if (older.length > 0) return older;
  const gone: boolean = cluster.condition === 'GONE';
  return (gone ? PHASES_UNSTARTED : chris?.phases ?? PHASES_UNSTARTED).map((phase, index: number): StepLook => phaseLook_build(phase, index, phaseNote_say(phase, chris), cluster.name, heard));
}

/**
 * The jobs of a deploy as steps, each with what it does as its note.
 *
 * @param cluster - The cluster.
 * @param chris - The ChRIS.
 * @param heard - When the cluster was last heard, and whether its task is followed.
 * @returns The jobs, in order; none from an older session.
 *
 * @example
 * ```ts
 * taskLooks_build(cluster, chris).map((look: StepLook): string => look.name); // ['Addresses', 'Certificate', …]
 * ```
 */
export function taskLooks_build(cluster: ClusterSummary, chris: FoundationChris, heard: ClusterHeard = HEARD_FOLLOWED): StepLook[] {
  return (chris.tasks ?? []).map((task, index: number): StepLook => phaseLook_build(task, index, task.note ?? '', cluster.name, heard));
}

/**
 * A phase, or a job of one, as a step is drawn.
 *
 * @param phase - It.
 * @param index - Its place.
 * @param note - What it says.
 * @param cluster - The cluster's name, what it is heard by.
 * @param heard - When the cluster was last heard, and whether its task is followed.
 * @returns The step.
 */
function phaseLook_build(phase: FoundationChris['phases'][number], index: number, note: string, cluster: string, heard: ClusterHeard): StepLook {
  const [word, tone, state] = Object.hasOwn(PHASE_LOOKS, phase.state) ? PHASE_LOOKS[phase.state] as typeof PHASE_LATER : PHASE_LATER;
  const running: boolean = state === 'running';
  return {
    n: String(index + 1).padStart(2, '0'), name: phase.name, word, tone,
    note, billFrom: false, held: null, unheld: false, cluster,
    activity: {
      ...ACTIVITY_IDLE, what: phase.name, heardAt: heard.heardAt, followed: heard.followed, state,
      since: running ? phase.started : null, waiting: running ? phase.waiting ?? null : null, reason: state === 'failed' ? phase.note : null,
    },
  };
}

/**
 * Where a stop stands, from the steps inside it.
 *
 * @param steps - Its steps.
 * @returns Its state.
 */
function stopState_derive(steps: ReadonlyArray<StepLook>): StopState {
  const step_has = (test: (look: StepLook) => boolean): boolean => steps.some(test);
  if (steps.length === 0) return 'later';
  if (step_has((look): boolean => look.tone === 'running')) return 'running';
  if (step_has((look): boolean => look.tone === 'asking')) return 'asking';
  if (step_has((look): boolean => look.activity.state === 'failed')) return 'failed';
  if (steps.every((look: StepLook): boolean => look.tone === 'done')) return 'done';
  return step_has((look): boolean => look.tone === 'next') ? 'next' : 'later';
}

/**
 * The words under a stop: how far it has come, and the step it is at.
 *
 * @param state - Where it stands.
 * @param steps - Its steps.
 * @returns The words.
 */
function stopSaid_render(state: StopState, steps: ReadonlyArray<StepLook>): string {
  if (steps.length === 0) return '';
  const done: number = steps.filter((look: StepLook): boolean => look.tone === 'done').length;
  const at: StepLook | undefined = steps.find((look: StepLook): boolean => look.tone === 'running' || look.tone === 'asking' || look.activity.state === 'failed');
  // A stop under way counts the step it is in: `6 OF 8 · hosts`.
  const count: string = `${String(state === 'running' ? Math.min(done + 1, steps.length) : done)} OF ${String(steps.length)}`;
  if (at !== undefined) return `${count} · ${at.name}${state === 'failed' ? ' FAILED' : ''}`;
  if (state === 'next') return done === 0 ? 'NEXT' : `NEXT · ${count} DONE`;
  return state === 'done' || done > 0 ? count : 'NOT YET';
}

/**
 * CHECK's words: what the last verify found, and how long ago, since a check passed is true only of its day.
 *
 * @param cluster - The cluster.
 * @param now - The time now, epoch milliseconds.
 * @returns The words, or null when no check is kept.
 */
function checkSaid_render(cluster: ClusterSummary, now: number): string | null {
  const kept = cluster.verify;
  if (kept === null || kept === undefined) return null;
  const at: number = kept.at === null ? NaN : Date.parse(kept.at);
  return `${verifyWords_render(kept.checks)}${Number.isNaN(at) ? '' : ` · ${duration_text(now - at)} AGO`}`;
}

/**
 * The checks the last verify found failing.
 *
 * @param cluster - The cluster.
 * @returns Their names, none when no check is kept.
 */
function checksFailed_list(cluster: ClusterSummary): string[] {
  return (cluster.verify?.checks ?? []).filter((check): boolean => check.ok === false).map((check): string => check.name);
}

/**
 * The build's steps by the stop they are inside: before billing starts,
 * from there to the checks, and the checks.
 *
 * @param cluster - The cluster.
 * @param heard - When the cluster was last heard, and whether its task is followed.
 * @returns Each stop's steps.
 */
function stopSteps_split(cluster: ClusterSummary, heard: ClusterHeard): Record<'prepare' | 'build' | 'check' | 'deploy', StepLook[]> {
  const looks: StepLook[] = stepLooks_build(cluster, heard).filter((look: StepLook): boolean => !CHRIS_STEPS.includes(look.name));
  const bills: number = looks.findIndex((look: StepLook): boolean => look.name === (cluster.billingStep ?? BILLING_STEP_DEFAULT));
  const from: number = bills === -1 ? looks.length : bills;
  return {
    prepare: looks.slice(0, from).filter((look: StepLook): boolean => look.name !== CHECK_STEP),
    build: looks.slice(from).filter((look: StepLook): boolean => look.name !== CHECK_STEP),
    check: looks.filter((look: StepLook): boolean => look.name === CHECK_STEP),
    deploy: chrisLooks_build(cluster, heard),
  };
}

/**
 * The route: every stop from the sizes to an open ChRIS, where the domain
 * stands on each now.
 *
 * @param cluster - The cluster, or null while a new one is sized.
 * @param heard - When it was last heard, and whether its task is followed.
 * @param now - The time now, epoch milliseconds.
 * @returns The six stops, in order.
 *
 * @example
 * ```ts
 * route_build(cluster).find((stop: RouteStop): boolean => stop.state === 'next')?.label; // 'DEPLOY CHRIS'
 * ```
 */
export function route_build(cluster: ClusterSummary | null, heard: ClusterHeard = HEARD_FOLLOWED, now: number = Date.now()): RouteStop[] {
  if (cluster === null) {
    return STOP_LABELS.map(([key, label]): RouteStop => ({ key, label, state: key === 'size' ? 'next' : 'later', said: key === 'size' ? 'YOU ARE HERE' : key === 'open' ? '' : 'NOT YET', steps: [] }));
  }
  const split = stopSteps_split(cluster, heard);
  const chris: FoundationChris | null = chrisOn_get(cluster);
  const gone: boolean = cluster.condition === 'GONE';
  const checked: boolean = stopState_derive(split.check) === 'done';
  const serving: string | null = !gone && chris?.condition === 'SERVING' ? chris.name.toUpperCase() : null;
  return STOP_LABELS.map(([key, label]): RouteStop => {
    if (key === 'size') return { key, label, state: gone ? 'next' : 'done', said: sizeSaid_render(cluster), steps: [] };
    // Up, with nowhere to sign in: ChRIS put there before porter was part of it.
    if (key === 'open' && serving !== null && chris?.porter === null) return { key, label, state: 'next', said: 'NO WEB INTERFACE', steps: [] };
    if (key === 'open') return { key, label, state: serving === null ? 'later' : 'done', said: serving ?? '', steps: [] };
    return { key, label, ...stepped_derive(cluster, key, split[key], checked, now) };
  });
}

/**
 * SIZE's words: the size it was built at, and its machines.
 *
 * @param cluster - The cluster.
 * @returns The words.
 */
function sizeSaid_render(cluster: ClusterSummary): string {
  if (cluster.spec == null) return 'NO SPEC HERE';
  return `${tierKey_derive(cluster.spec).toUpperCase()} · ${String(cluster.spec.controlPlane.count)} + ${String(cluster.spec.workers.count)}`;
}

/**
 * A stop with steps inside it: where the domain stands on it, and its words.
 *
 * @param cluster - The cluster.
 * @param key - Which stop.
 * @param steps - Its steps.
 * @param checked - Whether the build's checks passed, which is when ChRIS can go on.
 * @param now - The time now, epoch milliseconds.
 * @returns Its state, words and steps.
 */
function stepped_derive(cluster: ClusterSummary, key: StopKey, steps: ReadonlyArray<StepLook>, checked: boolean, now: number): Pick<RouteStop, 'state' | 'said' | 'steps'> {
  const gone: boolean = cluster.condition === 'GONE';
  const derived: StopState = stopState_derive(steps);
  // A deploy is no step of the build: it comes next once the checks pass, or where a deploy stopped part way.
  const comesNext: boolean = key === 'deploy' && derived === 'later' && checked && !gone && cluster.origin === 'built';
  // The build's checks passed once; a later VERIFY that found a fault is what stands now.
  const faulted: boolean = key === 'check' && derived === 'done' && checksFailed_list(cluster).length > 0;
  const state: StopState = comesNext ? 'next' : faulted ? 'failed' : derived;
  if (gone && steps.some((look: StepLook): boolean => look.word === 'REMOVED')) return { state, said: 'REMOVED', steps };
  const check: string | null = key === 'check' && derived === 'done' ? checkSaid_render(cluster, now) : null;
  return { state, said: check ?? stopSaid_render(state, steps), steps };
}

/**
 * The stop whose steps are shown when the operator pressed none: the one
 * under way, else the one that failed or is next, else the last the build is in.
 *
 * @param cluster - The cluster, or null while a new one is sized.
 * @param stops - Its route.
 * @returns The stop, or null when none has steps to show.
 *
 * @example
 * ```ts
 * routeOpen_pick(cluster, route_build(cluster)); // 'deploy'
 * ```
 */
export function routeOpen_pick(cluster: ClusterSummary | null, stops: ReadonlyArray<RouteStop>): StopKey | null {
  const stepped: RouteStop[] = stops.filter((stop: RouteStop): boolean => stop.steps.length > 0);
  if (cluster === null || cluster.condition === 'GONE') return null;
  for (const state of ['running', 'asking', 'failed'] as const) {
    const found: RouteStop | undefined = stepped.find((stop: RouteStop): boolean => stop.state === state);
    if (found !== undefined) return found.key;
  }
  // Between two steps the build's task runs and no step does: the first of its stops not done.
  const built: RouteStop[] = stepped.filter((stop: RouteStop): boolean => stop.key !== 'deploy');
  if (cluster.running != null) return (built.find((stop: RouteStop): boolean => stop.state !== 'done') ?? built.at(-1))?.key ?? null;
  return stepped.find((stop: RouteStop): boolean => stop.state === 'next')?.key ?? null;
}

/** A card with nothing to press. */
const NEXT_IDLE: RouteNext = Object.freeze({ word: 'DONE', said: '', label: null, line: null, view: null, href: null, settings: false, users: false });

/**
 * What comes next while the build is not finished: BUILD, or RESUME BUILD where it stopped.
 *
 * @param cluster - The cluster.
 * @returns The act.
 */
function buildNext_derive(cluster: ClusterSummary): RouteNext {
  const line: string = LINES.build(cluster.name);
  const bills: string = cluster.billingStep ?? BILLING_STEP_DEFAULT;
  const failed: StepLook | undefined = stepLooks_build(cluster).find((look: StepLook): boolean => look.activity.state === 'failed');
  if (failed !== undefined) {
    const why: string = cluster.steps.find((step): boolean => step.name === failed.name)?.evidence ?? '';
    return { ...NEXT_IDLE, word: 'STOPPED', said: `The build stopped at ${failed.name}${why === '' ? '.' : `: ${why}.`} Everything created so far is kept${cluster.billing === true ? ' and still billed' : ''}. RESUME BUILD continues from ${failed.name}.`, label: 'RESUME BUILD', line };
  }
  if (!cluster.steps.some((step): boolean => step.state === 'done')) return { ...NEXT_IDLE, word: 'NEXT', said: 'The spec is saved. Nothing is built yet. BUILD asks for approval before it creates anything, and again before billing starts.', label: 'BUILD', line };
  return { ...NEXT_IDLE, word: 'NEXT', said: `BUILD continues from ${cluster.next ?? 'the first unfinished step'}.${cluster.billing === true ? '' : ` Billing starts at ${bills}. The build shows the cost and asks for approval first.`}`, label: 'BUILD', line };
}

/**
 * What comes next for a ChRIS whose deploy stopped: RESUME DEPLOY, saying where it stopped and why.
 *
 * @param chris - The ChRIS.
 * @param deployLine - The line that deploys it as its settings stand.
 * @returns The act.
 */
function chrisStopped_derive(chris: FoundationChris, deployLine: string): RouteNext {
  const failed = chris.phases.find((phase): boolean => phase.state === 'failed');
  const at: string = (failed ?? chris.phases.find((phase): boolean => phase.state !== 'done'))?.name ?? 'deploy';
  const why: string = failed?.note != null ? `: ${failed.note}.` : '.';
  return { ...NEXT_IDLE, word: 'STOPPED', said: `The ChRIS deploy stopped ${failed === undefined ? 'before' : 'at'} ${at}${why} Everything installed so far is kept. RESUME DEPLOY ${failed !== undefined && at === 'smoke' ? 'runs all the steps again' : `continues from ${at}`}.`, label: 'RESUME DEPLOY', line: deployLine };
}

/**
 * Where OPEN CHRIS leads: porter, where people sign in; CUBE's own address from an older session that names no porter.
 *
 * @param chris - The ChRIS.
 * @returns The address, or null when there is none a browser opens.
 *
 * @example
 * ```ts
 * chrisHref_derive(chris); // 'https://porter.apps.quay.example.org/'
 * ```
 */
export function chrisHref_derive(chris: FoundationChris): string | null {
  const url: string | null = chris.porter === undefined ? chris.url : chris.porter;
  return url !== null && /^https?:\/\//.test(url) ? url : null;
}

/**
 * What comes next for a ChRIS that is up: its web interface added when it has none, then berths where the cluster can
 * keep people's files, else its sign-in page opened.
 *
 * @param chris - The ChRIS.
 * @param deployLine - The line that deploys it as it stands.
 * @param store - Whether the cluster has the shared file store berths need.
 * @returns The act.
 */
function chrisServing_derive(chris: FoundationChris, deployLine: string, store: boolean): RouteNext {
  if (chris.porter === null) return { ...NEXT_IDLE, word: 'NEXT', said: 'ChRIS is up, but it has no web interface yet, so nobody can sign in from a browser. ADD WEB INTERFACE installs it: the deploy steps run again and add only what is missing. Users and data are kept.', label: 'ADD WEB INTERFACE', line: deployLine, users: true };
  if (chris.berths === false && store) return { ...NEXT_IDLE, word: 'NEXT', said: 'ChRIS is up, but its sessions have no terminal. ADD BERTHS gives each person who signs in a terminal and a private folder, and updates the web interface. Open sessions end while it deploys. Users and data are kept.', label: 'ADD BERTHS', line: `${deployLine} --berths on`, users: true };
  const href: string | null = chrisHref_derive(chris);
  const host: string = href === null ? '' : ` at ${new URL(href).host}`;
  return { ...NEXT_IDLE, word: 'DONE', said: `ChRIS is up${host}. Use ADD USERS to create accounts.${chris.porter === undefined ? '' : ' OPEN CHRIS is where they sign in.'}`, label: href === null ? null : 'OPEN CHRIS', href, users: true };
}

/**
 * What comes next once the cluster is built and checked: ChRIS put on it, its deploy resumed, or its address opened.
 *
 * @param cluster - The cluster.
 * @param deployLine - The line that deploys ChRIS as its settings stand.
 * @returns The act, or null while the deploy runs.
 */
function chrisNext_derive(cluster: ClusterSummary, deployLine: string): RouteNext | null {
  const chris: FoundationChris | null = chrisOn_get(cluster);
  const on: string = cluster.name.toUpperCase();
  if (chris === null) return { ...NEXT_IDLE, word: 'NEXT', said: 'OpenShift is ready. ChRIS is not installed yet.', label: `DEPLOY CHRIS ON ${on}`, line: deployLine, settings: true };
  if (chris.condition === 'DEPLOYING') return null;
  if (chris.condition === 'SERVING') return chrisServing_derive(chris, deployLine, cluster.fileStore === true);
  return chrisStopped_derive(chris, deployLine);
}

/**
 * The one act that comes next, from the cluster as it stands now.
 *
 * @param cluster - The cluster.
 * @param deployLine - The line that deploys ChRIS as its settings stand.
 * @returns The act; null while a task runs or a question stands (the map says it), and for a cluster not built here.
 *
 * @example
 * ```ts
 * routeNext_derive(cluster, 'chris deploy blt --on blt --profile minimal')?.label; // 'DEPLOY CHRIS ON BLT'
 * ```
 */
export function routeNext_derive(cluster: ClusterSummary, deployLine: string): RouteNext | null {
  if (cluster.running != null || cluster.asking != null || cluster.condition === 'PARTLY TORN') return null;
  if (cluster.condition === 'GONE') return cluster.origin === 'found' || cluster.spec == null ? null : { ...NEXT_IDLE, word: 'NEXT', said: `${cluster.name} was torn down. Its spec is saved. BUILD AGAIN opens it in SIZE. Nothing is created until you press BUILD.`, label: 'BUILD AGAIN', view: 'size' };
  if (cluster.origin !== 'built') return null;
  const verified: boolean = cluster.steps.some((step): boolean => step.name === CHECK_STEP && step.state === 'done');
  if (!verified) return buildNext_derive(cluster);
  // An older session deployed ChRIS as the build's own last steps, and names no ChRIS here: its build goes on through them.
  if (cluster.steps.some((step): boolean => CHRIS_STEPS.includes(step.name ?? ''))) return cluster.next == null ? null : buildNext_derive(cluster);
  const failing: string[] = checksFailed_list(cluster);
  if (failing.length > 0) return { ...NEXT_IDLE, word: 'STOPPED', said: `Failed checks: ${failing.join(', ')}. Details are in CLUSTER. VERIFY AGAIN reruns every check.`, label: 'VERIFY AGAIN', line: LINES.verify(cluster.name) };
  return chrisNext_derive(cluster, deployLine);
}

/**
 * What runs on a cluster now, for its readout: the build's step, or the ChRIS deploy's phase.
 *
 * @param cluster - The cluster.
 * @returns The words, `nothing` when no task of it runs.
 *
 * @example
 * ```ts
 * runningSaid_render(cluster); // 'chris deploy · smoke'
 * ```
 */
export function runningSaid_render(cluster: ClusterSummary): string {
  if (cluster.running != null) return cluster.running.step ?? 'between steps';
  const chris: FoundationChris | null = chrisOn_get(cluster);
  if (chris?.condition !== 'DEPLOYING') return 'nothing';
  return `chris deploy · ${chris.phases.find((phase): boolean => phase.state === 'running' || phase.state === 'pending')?.name ?? 'between steps'}`;
}
