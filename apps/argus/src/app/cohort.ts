/**
 * @file The session's cohort: ONE per session, the session's rather than
 * any pane's — it spans PACS series and will span directories, so it cannot
 * live in whichever pane started it. The header band shows it; a GATHER
 * pane on the main panel can show the same one at the same time. The band
 * and the pane are two reflections of one set, and their handlers are one
 * set of handlers, parameterised by where the work lands and where a
 * question stands.
 *
 * The cohort itself is the kernel's. A press here sends the `gather` verb
 * the operator could have typed, and the verb's answer — the whole cohort,
 * as `gather.cohort` — is what the views redraw from; so is the answer to a
 * line typed at any chell on the session. Nothing here writes the cohort.
 *
 * A module of the host: the host hands in its open verbs, its asks and its
 * stage as hooks; the module keeps the reflection and the band's panel.
 */
import { arg_quote, type PacsHeldSeries, type WireEnvelope } from '@fnndsc/menu';

import type { PaneAskRequest } from '../features/ask/paneAsk.js';
import { question_stand } from './asks.js';
import { Cohort } from '../features/gather/cohort.js';
import { GatherPanel, type GatherFeed, type GatherPanelHandlers, type GatherSeries } from '../features/gather/panel.js';
import type { StudiesPanelHandlers } from '../features/studies/panel.js';
import type { ExecuteOutcome } from '../calypso/client.js';
import type { CatalogueBinding, ReplayPlace } from './desktop.js';
import type { HostContext } from './hostContext.js';
import { paneInstance_dispose, type PaneInstance, type PaneKind } from './panes.js';

/** The model kind every `gather` verb answers with: the whole cohort. */
export const GATHER_MODEL_KIND: string = 'gather.cohort';

/** One member as the kernel's cohort holds it. */
interface KernelMember {
  vfsPath: string;
  kind?: 'series' | 'dir' | 'file';
  seriesUID?: string;
  description?: string;
  modality?: string;
  patient?: string;
  study?: string;
  imagery?: boolean;
  folderPath?: string;
  files?: number;
}

/**
 * A kernel member as a row reads it.
 *
 * The row's key is the series UID, which is how a PACS row asks whether
 * its series is gathered; a place has none and is keyed by its path.
 *
 * @param member - The member as the kernel holds it.
 * @returns The row's entry.
 */
export function member_view(member: KernelMember): GatherSeries {
  const kind: 'series' | 'dir' | 'file' = member.kind ?? 'series';
  return {
    kind,
    seriesUID: member.seriesUID ?? member.vfsPath,
    description: member.description ?? member.vfsPath.split('/').filter(Boolean).pop() ?? member.vfsPath,
    modality: member.modality ?? '—',
    patient: member.patient ?? '',
    vfsPath: member.vfsPath,
    ...(member.study === undefined ? {} : { study: member.study }),
    ...(member.imagery === undefined ? {} : { imagery: member.imagery }),
    ...(member.folderPath === undefined ? {} : { folderPath: member.folderPath }),
    ...(member.files === undefined ? {} : { files: member.files }),
  };
}

/** What the cohort asks of the host. */
export interface CohortHooks {
  image_open: (fromId: string, path: string) => Promise<string>;
  process_open: (fromId: string, binding: CatalogueBinding) => void;
  feed_open: (fromId: string, feedId: number) => void;
  /** A question on a pane, where the press was. */
  askOnPane_await: (id: string, request: PaneAskRequest) => Promise<string | null>;
  /** A pane on stage where the band's work lands; null when none stands. */
  errandHost_find: () => string | null;
  instance_spawn: (kind: PaneKind, inheritFrom?: string) => PaneInstance;
  birth_record: (childId: string, parent: string, dir: 'row' | 'col', before: boolean) => void;
  /** The split a replayed open must use; null in normal use. */
  replayPlace_get: () => ReplayPlace | null;
  stage_relight: () => void;
  home_apply: () => void;
  orphans_dispose: () => void;
  template_stamp: (templateId: string) => HTMLElement;
  pane_find: (mount: HTMLElement, selector: string) => HTMLElement;
  element_require: (id: string) => HTMLElement;
}

/** The cohort verbs a wired host has. */
export interface CohortModule {
  /** The set itself, which neither view owns. */
  cohort: Cohort<GatherSeries>;
  /** Builds a GATHER pane showing the session's cohort. */
  instance_build: (id: string) => PaneInstance;
  /** Whether the band holds a series. */
  has: (seriesUID: string) => boolean;
  /** Takes series into the session's cohort; the band reveals itself the first time. */
  gather: (entries: ReadonlyArray<GatherSeries>) => void;
  /** Takes a series out of the cohort. */
  series_drop: (seriesUID: string) => void;
  /** Gathers into the GATHER pane on stage, opening one beside the host when there is none. */
  open: (entries: ReadonlyArray<GatherSeries>, host?: string) => string | null;
  /** Puts the cohort on the main panel as a pane; the band retracts. */
  stage: () => void;
  /** The header block says whether the session is holding anything. */
  annunciate: () => void;
  /** Reads back the cohort the session was working on, at boot. */
  restore: () => Promise<void>;
  /** Takes an envelope seen on the session: a `gather.cohort` model redraws the cohort. */
  envelope_observe: (envelope: WireEnvelope) => void;
}

/**
 * Takes a series out of the cohort; one it does not hold is left alone.
 *
 * @param cohort - The cohort.
 * @param verbSend - Sends a `gather` verb.
 * @param seriesUID - The series.
 */
function member_drop(cohort: Cohort<GatherSeries>, verbSend: GatherPanelHandlers['verb_send'], seriesUID: string): void {
  const member: GatherSeries | undefined = cohort.members_get().find((one: GatherSeries): boolean => one.seriesUID === seriesUID);
  if (member !== undefined) void verbSend(`gather remove ${arg_quote(member.vfsPath)}`);
}

/**
 * What a list of the series ChRIS holds asks of the session's cohort.
 *
 * @param cohort - The cohort.
 * @returns Whether a series is gathered, the press that changes that, and the watch on it.
 *
 * @example
 * ```ts
 * const asks = seriesCohort_make(s.cohortModule);
 * ```
 */
export function seriesCohort_make(cohort: CohortModule): Pick<StudiesPanelHandlers, 'gathered_is' | 'gather_toggle' | 'cohort_watch'> {
  // A member is known by its series UID, or by its path when it has none.
  const key_get = (series: PacsHeldSeries): string => (series.seriesUID === '' ? series.folderPath : series.seriesUID);
  return {
    gathered_is: (series: PacsHeldSeries): boolean => cohort.has(key_get(series)),
    gather_toggle: (series: PacsHeldSeries): void => {
      if (cohort.has(key_get(series))) { cohort.series_drop(key_get(series)); return; }
      cohort.gather([{
        kind: 'series', seriesUID: key_get(series), description: series.description, modality: series.modality, patient: series.patientId,
        study: series.studyDescription, imagery: true, vfsPath: series.folderPath, folderPath: series.folderPath,
      }]);
    },
    cohort_watch: (changed: () => void): (() => void) => cohort.cohort.watch(changed),
  };
}

/** What the cohort module reaches of the host. */
type CohortContext = Pick<HostContext, 'layout' | 'panels' | 'subjects' | 'terminal' | 'client'>;

/** Where a reflection's work lands, how it asks, and what its DISMISS means. */
type HandlersArgs = [hostOf: () => string, asks: Pick<GatherPanelHandlers, 'name_ask' | 'confirm_ask'>, own: Pick<GatherPanelHandlers, 'dismiss'>];

/**
 * Sends a `gather` verb as the operator could have typed it: echoed, run silently, its cohort adopted before the
 * promise settles. A refusal is written; the whole answer only when asked for.
 *
 * @param context - The console and the wire.
 * @param outcomeAdopt - Adopts the cohorts an outcome carries.
 * @param line - The verb.
 * @param answered - Whether the whole answer is written.
 * @returns Once the cohort is adopted.
 */
async function cohortVerb_send(context: CohortContext, outcomeAdopt: (outcome: ExecuteOutcome) => void, line: string, answered: boolean = false): Promise<void> {
  const { terminal, client } = context;
  terminal.line_echo(line);
  let outcome: ExecuteOutcome;
  try {
    // The operator's own act, not a pane's housekeeping: it reaches the
    // session bus (another surface redraws), may ask (a pull's "keep
    // waiting?"), and STOP reaches it.
    outcome = await client.line_execute(line, { silent: true, operator: true });
  } catch (error: unknown) {
    terminal.output_write('err', `\x1b[31m${error instanceof Error ? error.message : String(error)}\x1b[0m\n`);
    return;
  }
  if (answered || outcome.envelopes.some((envelope: WireEnvelope): boolean => envelope.status === 'error')) {
    terminal.outcome_write(outcome);
  }
  outcomeAdopt(outcome);
}

/**
 * The handlers both reflections share, parameterised by where the work lands, how a question is asked, and what
 * DISMISS means for that reflection.
 *
 * @param context - The console and the wire.
 * @param hooks - The opens.
 * @param verbSend - Sends a `gather` verb.
 * @param hostOf - Where the work lands.
 * @param asks - How a question is asked.
 * @param own - What DISMISS means.
 * @returns The handlers.
 */
function gatherHandlers_make(context: CohortContext, hooks: CohortHooks, verbSend: GatherPanelHandlers['verb_send'], hostOf: HandlersArgs[0], asks: HandlersArgs[1], own: HandlersArgs[2]): GatherPanelHandlers {
  return {
  command_run: (line: string): void => { void context.client.line_execute(line, { silent: true }); },
  command_show: (line: string): void => context.terminal.line_run(line),
  note: (text: string): void => context.terminal.line_note(text),
  image_open: (folderPath: string): void => {
    void hooks.image_open(hostOf(), folderPath).then((line: string): void => context.terminal.line_note(line));
  },
  process_open: (folderPath: string): void => hooks.process_open(hostOf(), { input: folderPath, feed: null, node: null }),
  ...asks,
  ...own,
  verb_send: verbSend,
  cohort_process: (binding: { input: string; feed: number; node: number }): void => hooks.process_open(hostOf(), binding),
  feed_open: (feedId: number): void => hooks.feed_open(hostOf(), feedId),
  };
}

/**
 * The band's questions: they stand where the press was, in the band, and on the console's line as well; either
 * answers (#826).
 *
 * @param context - The console.
 * @param hooks - The band's element.
 * @returns NAME's and CLEAR's questions.
 */
function bandAsks_make(context: CohortContext, hooks: CohortHooks): Pick<GatherPanelHandlers, 'name_ask' | 'confirm_ask'> {
  // The question stands where the press was, and the press was in the
  // BAND; the console still records the exchange.
  // The question stands where the press was — the BAND — and on the
  // console's line as well; either answers it (#826).
  const askOnBand = (request: PaneAskRequest): Promise<string | null> =>
    question_stand(context.terminal, hooks.element_require('header-gather'), request);
  return {
  name_ask: (suggest: string): Promise<string | null> => askOnBand({ message: 'Cohort name: ', kind: 'text', suggest, commit: 'NAME IT' }),
  confirm_ask: async (message: string): Promise<'y' | 'n' | null> => {
    const answered: string | null = await askOnBand({ message, kind: 'confirm' });
    return answered === 'y' || answered === 'n' ? answered : null;
  },
  };
}

/**
 * Builds a GATHER pane showing the session's cohort; its DISMISS closes the pane.
 *
 * @param context - The layout, the panels and the subjects.
 * @param hooks - The pane's questions and the home.
 * @param cohort - The cohort.
 * @param handlersMake - Makes a reflection's handlers.
 * @param id - The pane's id.
 * @returns The pane.
 */
function gatherInstance_build(context: CohortContext, hooks: CohortHooks, cohort: Cohort<GatherSeries>, handlersMake: (...args: HandlersArgs) => GatherPanelHandlers, id: string): PaneInstance {
  const { panels, subjects } = context;
  const mount: HTMLElement = hooks.template_stamp('tpl-pane-gather');
  const panel: GatherPanel = new GatherPanel(mount, hooks.pane_find(mount, '.gather-rows'), handlersMake((): string => id, {
    name_ask: (suggest: string): Promise<string | null> => hooks.askOnPane_await(id, { message: 'Cohort name: ', kind: 'text', suggest, commit: 'NAME IT' }),
    // On the pane, where the press was: CLEAR asks before throwing away
    // a cohort that was never saved.
    confirm_ask: async (message: string): Promise<'y' | 'n' | null> => {
      const answered: string | null = await hooks.askOnPane_await(id, { message, kind: 'confirm' });
      return answered === 'y' || answered === 'n' ? answered : null;
    },
  }, {
    dismiss: (): void => {
      if (!context.layout.leaf_close(id)) hooks.home_apply();
      hooks.orphans_dispose();
      hooks.stage_relight();
    },
  }), cohort);
  panels.set('gather', id, panel);
  return {
    id,
    kind: 'gather',
    mount,
    dispose: (): void => {
      panels.delete(id);
      subjects.pane_leave(id);
    },
  };
}

/**
 * Puts the cohort on stage as a pane: the GATHER pane standing is focused, or one opens beside the errand host.
 *
 * @param context - The layout and the panels.
 * @param hooks - The spawn.
 * @returns False when no pane could open.
 */
function gatherPane_stand(context: CohortContext, hooks: CohortHooks): boolean {
  const { panels } = context;
  const { layout } = context;
  const shown: Set<string> = new Set(layout.panes_shown());
  const standing: string | null = panels.ids('gather').find((id: string): boolean => shown.has(id)) ?? null;
  if (standing !== null) {
    layout.focus_set(standing);
  } else {
    const host: string = hooks.errandHost_find() ?? 'pacs';
    const spawned: PaneInstance = hooks.instance_spawn('gather', 'pacs');
    if (!layout.leaf_split(host, 'col', spawned.id, false)) {
      paneInstance_dispose(spawned.id);
      layout.mount_remove(spawned.id);
      return false;
    }
    hooks.birth_record(spawned.id, host, 'col', false);
    panels.get('gather', spawned.id)?.render_now();
  }
  return true;
}

/**
 * The GATHER pane on stage, or a new one split beside the host (where a replay says).
 *
 * @param context - The layout and the panels.
 * @param hooks - The spawn and the replay's place.
 * @param host - The pane it opens beside, when that is on stage.
 * @returns The pane's id; null when none could open.
 */
function gatherPane_resolve(context: CohortContext, hooks: CohortHooks, host: string): string | null {
  const { panels } = context;
  const { layout } = context;
  const shown: Set<string> = new Set(layout.panes_shown());
  let id: string | null = panels.ids('gather').find((paneId: string): boolean => shown.has(paneId)) ?? null;
  if (id === null) {
    const from: string = shown.has(host) ? host : (hooks.errandHost_find() ?? host);
    const spawned: PaneInstance = hooks.instance_spawn('gather', 'pacs');
    const place: ReplayPlace | null = hooks.replayPlace_get();
    if (!layout.leaf_split(from, place?.dir ?? 'row', spawned.id, place?.before ?? false)) {
      paneInstance_dispose(spawned.id);
      layout.mount_remove(spawned.id);
      return null;
    }
    hooks.birth_record(spawned.id, from, place?.dir ?? 'row', place?.before ?? false);
    id = spawned.id;
  }
  return id;
}

/** A `gather.cohort` model's data, read: its members, its name, its feed. */
interface CohortRead {
  /** The members, as the views show them. */
  members: GatherSeries[];
  /** The cohort's name, when it has one. */
  name: string | null;
  /** The feed it was made into, when it was. */
  feed: GatherFeed | null;
}

/**
 * Reads a `gather.cohort` model's data.
 *
 * @param data - The model's data.
 * @returns What it holds; null when it is not an object.
 */
function cohortData_read(data: unknown): CohortRead | null {
  if (data === null || typeof data !== 'object') return null;
  const held = data as { name?: unknown; feed?: unknown; series?: unknown };
  const members: GatherSeries[] = Array.isArray(held.series)
    ? (held.series as KernelMember[]).filter((m: KernelMember): boolean => typeof m?.vfsPath === 'string').map(member_view)
    : [];
  const feed = held.feed as GatherFeed | null | undefined;
  return { members, name: typeof held.name === 'string' ? held.name : null, feed: feed ?? null };
}

/**
 * Gathers what was pressed: a study's twenty series are twenty presses in one tick and one verb, not twenty.
 *
 * @param pressed - Paths pressed since the last send; one `gather add` carries them all.
 * @param verbSend - Sends a `gather` verb.
 * @param entries - What was pressed.
 */
function pressed_gather(pressed: string[], verbSend: GatherPanelHandlers['verb_send'], entries: ReadonlyArray<GatherSeries>): void {
  const first: boolean = pressed.length === 0;
  for (const entry of entries) if (entry.vfsPath !== '' && !pressed.includes(entry.vfsPath)) pressed.push(entry.vfsPath);
  if (!first || pressed.length === 0) return;
  queueMicrotask((): void => {
    const paths: string[] = pressed.splice(0);
    if (paths.length > 0) void verbSend(`gather add ${paths.map(arg_quote).join(' ')}`);
  });
}

/**
 * The header's GATHER plate says whether the session is holding anything, and no more.
 *
 * @param header - The band's panel, when it is built.
 */
function bandPlate_annunciate(header: GatherPanel | null): void {
  const pill: HTMLElement | null = document.querySelector<HTMLElement>('#header-gather-pill');
  if (pill === null) return;
  pill.classList.toggle('panel-gather-empty', (header?.entries_get().length ?? 0) === 0);
}

/**
 * Wires the cohort to a host.
 *
 * @param context - The layout, the panels, the subjects, the console and the wire.
 * @param hooks - The host's open verbs, asks and stage.
 * @returns The cohort verbs.
 */
export function cohort_wire(context: Pick<HostContext, 'layout' | 'panels' | 'subjects' | 'terminal' | 'client'>, hooks: CohortHooks): CohortModule {
  const { panels } = context;
  const cohort: Cohort<GatherSeries> = new Cohort<GatherSeries>();
  /** The band's panel, built the first time something is gathered. */
  let header: GatherPanel | null = null;
  /** Whether the operator sent the band away since the last gather. */
  let bandDismissed: boolean = false;

  /**
   * Shows the kernel's cohort: the views redraw from it, and the band is
   * built the first time there is something to show.
   *
   * @param data - A `gather.cohort` model's data.
   */
  const adopt = (data: unknown): void => {
    const read: CohortRead | null = cohortData_read(data);
    if (read === null) return;
    if (header === null && read.members.length > 0) header = header_build();
    cohort.state_adopt(read.members, read.name, read.feed);
    annunciate();
    hooks.stage_relight();
  };

  /**
   * Adopts every cohort an outcome carries.
   *
   * @param outcome - A line's result.
   */
  const outcome_adopt = (outcome: ExecuteOutcome): void => {
    for (const envelope of outcome.envelopes) {
      if (envelope.model?.kind === GATHER_MODEL_KIND) adopt(envelope.model.data);
    }
  };

  /**
   * Sends a `gather` verb as the operator could have typed it: echoed, run
   * silently, its cohort adopted before the promise settles — so a caller
   * that awaits it reads the kernel's answer (a name, a feed) straight
   * after. A refusal is written; the whole answer only when asked for.
   *
   * @returns Once the cohort is adopted.
   */
  const verb_send = (...args: [line: string, answered?: boolean]): Promise<void> => cohortVerb_send(context, outcome_adopt, ...args);

  /** Paths pressed into the cohort since the last send: one `gather add` carries them all. */
  const pressed: string[] = [];

  /**
   * Gathers what was pressed: a study's twenty series are twenty presses in
   * one tick and one verb, not twenty.
   *
   * @param entries - What was pressed.
   */
  const press_gather = (entries: ReadonlyArray<GatherSeries>): void => { pressed_gather(pressed, verb_send, entries); };

  /**
   * The handlers both reflections share, parameterised by where the work
   * lands (`hostOf`), how a question is asked, and what DISMISS means for
   * that reflection.
   *
   * @returns The handlers.
   */
  const handlers_make = (...args: HandlersArgs): GatherPanelHandlers => gatherHandlers_make(context, hooks, verb_send, ...args);

  /**
   * The block says whether the session is holding anything, and no more. A
   * plate is a NAME — `01-GATHER`, as `02-CALYPSO` is — so the count does
   * not get glued to it; how many, and which, the face itself says.
   */
  const annunciate = (): void => { bandPlate_annunciate(header); };

  /**
   * Builds the cohort into the header's third face. Its handlers are the
   * pane's, with the two that were about a pane made honest: a cohort in
   * the band has no pane to close, so DISMISS sends the face away instead
   * (and forgets nothing), and what it opens lands in the BODY — on a pane
   * actually on stage, resolved at the press, not when the band was built.
   */
  const header_build = (): GatherPanel => {
    const face: HTMLElement = hooks.element_require('header-gather');
    const host = (): string => hooks.errandHost_find() ?? 'pacs';
    return new GatherPanel(face, hooks.pane_find(face, '.gather-rows'), handlers_make(host, bandAsks_make(context, hooks), {
      dismiss: (): void => {
        document.body.dataset['header'] = 'away';
        bandDismissed = true;
        annunciate();
      },
    }), cohort);
  };

  const instance_build = (id: string): PaneInstance => gatherInstance_build(context, hooks, cohort, handlers_make, id);

  /** The cohort the session holds, asked of the kernel at boot. */
  const restore = async (): Promise<void> => {
    try {
      outcome_adopt(await context.client.line_execute('gather', { silent: true, observe: false }));
    } catch {
      // No session to ask is no cohort to show, not a reason to refuse the surface.
    }
  };

  /**
   * A band is right for reading and curating; a cohort of two hundred
   * members with a filter on wants a whole field. It is the SAME cohort —
   * nothing is copied and nothing can drift. The band retracts as it goes.
   */
  const stage = (): void => {
    if (!gatherPane_stand(context, hooks)) return;
    document.body.dataset['header'] = 'away';
    bandDismissed = true;
  };

  /**
   * The band reveals itself the first time, so the operator sees where the
   * thing they gathered went; after they have deliberately sent it away it
   * stays away and only the count moves, until they open it again.
   */
  const gather = (entries: ReadonlyArray<GatherSeries>): void => {
    if (header === null) header = header_build();
    press_gather(entries);
    const away: boolean = document.body.dataset['header'] === 'away';
    if (!bandDismissed || !away) {
      document.body.dataset['header'] = 'gather';
      bandDismissed = false;
    }
    annunciate();
  };

  const open = (entries: ReadonlyArray<GatherSeries>, host: string = 'pacs'): string | null => {
    const id: string | null = gatherPane_resolve(context, hooks, host);
    if (id === null) return null;
    if (panels.get('gather', id) === undefined) return null;
    press_gather(entries);
    return id;
  };

  return {
    cohort,
    instance_build,
    has: (seriesUID: string): boolean => cohort.has(seriesUID),
    gather,
    series_drop: (seriesUID: string): void => { member_drop(cohort, verb_send, seriesUID); },
    open,
    stage,
    annunciate,
    restore,
    envelope_observe: (envelope: WireEnvelope): void => {
      if (envelope.model?.kind === GATHER_MODEL_KIND) adopt(envelope.model.data);
    },
  };
}
