/**
 * @file The DAG pane: a feed's live execution graph, drawn beside the files
 * it produces.
 *
 * The pane is a projection of the `feed.dag` envelope model — it issues no
 * bespoke requests of its own. It follows the working directory the way the
 * files panel does (cd into a feed and its graph appears); an explicit
 * `feed diagram <feed>` pins the shown feed until the cwd enters a
 * different one. Statuses arriving on the typed progress channel recolor
 * nodes in place; the topology itself came once, on the envelope.
 *
 * Selection shows the node's facts; activation lowers to a `cd` of the
 * node's data space — the graph and the filesystem are one object seen
 * twice, so "fly into a node" is navigation, not a new machine.
 *
 * @module
 */
import { feedId_parse, feedDagModelSchema, feedIndexingModelSchema, type FeedIndexingModel, feedListModelSchema, DAG_MODEL_KINDS, FEED_LIST_MODEL_KIND, type FeedDagModel, type FeedDagNode, type FeedListEntry, type PromptContext, type WireEnvelope } from '@fnndsc/menu';

import type { DagFace, DagPanelHandlers } from './face.js';
import { FeedFrame, type FeedFrameFacts } from './feedFrame.js';
import { feedListing_make } from './feedListing.js';
import { FollowGuard } from './follow.js';
import { DagJump } from './jump.js';
import { DagModes } from './modes.js';
import { refusalReason_strip } from './refusal.js';
import { DagRoster } from './rosterLine.js';
import { DagWatch } from './watch.js';
import { linkLine_build, linkLine_set } from '../../app/link.js';
import type { ProgressMessage } from '../../calypso/client.js';
import { ChrisSpace, type PhysicsTerms, type SceneNode } from '../../scene/chrisSpace.js';
import { feedGraph_build, feedMetric_extract } from '../../scene/feedGraph.js';
import { feedFacts_render, feedTrouble_show } from '../feed/facts.js';
import { FeedViewFrame, feedShape_same, feedStatuses_patch, type FeedModes, type FeedVerb } from '../feed/view.js';
import { barState_clear, barState_set } from '../roster/bar.js';
import { Listing } from '../roster/listing.js';

/** How often the roster re-asks the session while it stays on screen. */
const ROSTER_TICK_MS: number = 60_000;

/**
 * How often the roster re-asks while any feed on it is still working.
 *
 * A run the operator just started is the one thing they watch, and a minute
 * of a row reading RUNNING after it finished is a minute of the surface
 * lying. The roster is cache-resident, so the faster beat costs a read and
 * no visit; it falls back to {@link ROSTER_TICK_MS} once every row is
 * terminal.
 */
const ROSTER_LIVE_TICK_MS: number = 10_000;

/**
 * The statuses a roster row wears while its feed still has work to do. A
 * feed's status is the daemon's summary of its jobs (`running` while any is
 * created, scheduled or started), not a node's status, so it is read here
 * and not by menu's node predicates.
 */
const FEED_LIVE_STATUSES: ReadonlySet<string> = new Set(['running', 'scheduled', 'created', 'started']);

/**
 * How long the roster waits before it re-asks: the live beat while any row's
 * feed is still working, the slow one once every row is done.
 *
 * @param roster - The rows last shown.
 * @returns The interval in milliseconds.
 *
 * @example
 * ```ts
 * rosterTick_ms([{ status: 'running' } as FeedListEntry]); // 10_000
 * ```
 */
export function rosterTick_ms(roster: ReadonlyArray<Pick<FeedListEntry, 'status'>>): number {
  return roster.some((feed: Pick<FeedListEntry, 'status'>): boolean => FEED_LIVE_STATUSES.has(feed.status)) ? ROSTER_LIVE_TICK_MS : ROSTER_TICK_MS;
}

/** What a graph's mode blocks read, lower-cased; empty when a block is absent. */
export interface DagViewModes {
  layout: string;
  projection: string;
  scale: string;
  hue: string;
  census: string;
  draw?: string;
  pulse?: string;
  gravity?: string;
  /** Where the graph stands: the selected job's name, else the feed's (`feed_N`). */
  place?: string | null;
}

const DAG_VIEW_MODE_LINES: ReadonlyArray<readonly [keyof DagViewModes, Readonly<Record<string, string>>]> = [
  ['layout', { ranked: 'dag layout ranked', molecule: 'dag layout molecule' }],
  ['projection', { '2d': 'dag projection 2d', '3d': 'dag projection 3d' }],
  ['draw', { spheres: 'dag draw spheres', stars: 'dag draw stars' }],
  ['pulse', { 'pulse on': 'dag pulse on', 'pulse off': 'dag pulse off' }],
  ['scale', { time: 'dag scale time', size: 'dag scale size' }],
  ['census', { census: 'dag census on', shape: 'dag census off' }],
  ['gravity', { 'gravity on': 'dag gravity on', 'gravity off': 'dag gravity off' }],
  ['hue', { status: 'dag hue status', compute: 'dag hue compute' }],
];

/**
 * The console lines that put a graph back into a view, from what its mode
 * blocks read. Every mode is said, in the form that SETS it: a view is
 * replayed on another device, or for another operator, whose own kept
 * modes are not this one's (a bare `dag census` toggled, so a receiver
 * already in CENSUS was taken out of it). Where the graph stands comes
 * last, by name, so a replay never meets a number that is both a feed and
 * a job.
 *
 * @param modes - What the blocks read.
 * @returns The lines, in the order the frame lists the blocks.
 */
export function dagView_lines(modes: DagViewModes): string[] {
  const lines: string[] = [];
  for (const [key, map] of DAG_VIEW_MODE_LINES) {
    const value: string | null | undefined = modes[key];
    if (typeof value === 'string' && Object.hasOwn(map, value)) {
      lines.push(map[value] as string);
    }
  }
  if (modes.place !== undefined && modes.place !== null) lines.push(`dag select ${modes.place}`);
  return lines;
}

/** Progress statuses mapped onto the DAG vocabulary. */
const PROGRESS_STATUS_MAP: Readonly<Record<string, string>> = {
  running: 'started',
  done: 'finishedSuccessfully',
  error: 'finishedWithError',
};

/**
 * The DAG pane controller.
 */




export class DagPanel {
  /** What the panel's owners read of it and do on it: see face.ts. Built before them. */
  private readonly face: DagFace = DagPanel.face_make(this);
  /** The roster's status line, its one timer, and the feeds asked for by number. */
  private readonly rosterLine: DagRoster = new DagRoster(this.face);
  /** JUMP TO. */
  private readonly jump: DagJump = new DagJump(this.face);
  /** The live watch of the feed in view. */
  private readonly watch: DagWatch = new DagWatch(this.face);
  /** The graph's view modes. */
  private readonly modes: DagModes = new DagModes(this.face);

  /**
   * Jumps to a feed or a node by its number or name (JUMP TO, or `dag jump` at the console).
   *
   * @param args - The target, and whether ENTER NODE follows once the node is selected.
   *
   * @example
   * ```ts
   * panel.target_jumpTo('feed_21', false);
   * ```
   */
  public target_jumpTo(...args: Parameters<DagJump['target_jumpTo']>): void {
    this.jump.target_jumpTo(...args);
  }

  /**
   * A watch's state, heard from the session: the feed in view's bar says it.
   *
   * @param args - The watched subject, and its state.
   *
   * @example
   * ```ts
   * dag.watched_observe(subject, state);
   * ```
   */
  public watched_observe(...args: Parameters<DagWatch['watched_observe']>): void {
    this.watch.watched_observe(...args);
  }

  /**
   * The face the panel's owners reach it through: each read a getter over
   * the panel's field as it stands, each act its own method on it.
   *
   * @param screen - The panel.
   * @returns Its face.
   */
  private static face_make(screen: DagPanel): DagFace {
    return {
      get arrivals(): DagFace['arrivals'] { return screen.arrivals; },
      get canvas(): DagFace['canvas'] { return screen.canvas; },
      chooser_show: (feeds: FeedListEntry[]): void => { screen.chooser_show(feeds); },
      get computeKnown(): DagFace['computeKnown'] { return screen.computeKnown; },
      get feedView(): DagFace['feedView'] { return screen.feedView; },
      feed_activate: (entry: FeedListEntry): void => { screen.feed_activate(entry); },
      feed_enter: (feedId: number): void => { screen.feed_enter(feedId); },
      feed_refresh: (): void => { screen.refresh(); },
      graph_show: (model: FeedDagModel, wave?: boolean): void => { screen.graph_show(model, wave); },
      get handlers(): DagFace['handlers'] { return screen.handlers; },
      get hueLegend(): DagFace['hueLegend'] { return screen.hueLegend; },
      get lastModel(): DagFace['lastModel'] { return screen.lastModel; },
      get lastRoster(): DagFace['lastRoster'] { return screen.lastRoster; },
      get listing(): DagFace['listing'] { return screen.listing; },
      get modeSpan(): DagFace['modeSpan'] { return screen.modeSpan; },
      get paneRoot(): DagFace['paneRoot'] { return screen.paneRoot; },
      get rosterLine(): DagFace['rosterLine'] { return screen.rosterLine; },
      get scene(): DagFace['scene'] { return screen.scene; },
      get shownFeedId(): DagFace['shownFeedId'] { return screen.shownFeedId; },
      get stateSpan(): DagFace['stateSpan'] { return screen.stateSpan; },
    };
  }

  private readonly scene: ChrisSpace;
  private readonly canvas: HTMLElement;
  private readonly title: HTMLElement;
  private readonly facts: HTMLElement;
  /** The address of what the graph shows, in its corner. */
  private readonly linkLine: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly strategyPill: HTMLElement;
  /** BACK on the frame: out of the graph, to the roster. */
  private backPill: HTMLElement | null = null;
  /** The feed on stage: NOTE, TAG, and its marks (tags, the note's first line). */
  private readonly feedFrame: FeedFrame;
  private readonly feedList: HTMLElement;
  private readonly handlers: DagPanelHandlers;
  private rosterTimer: ReturnType<typeof setInterval> | null = null;
  private shownFeedId: number | null = null;
  private pinnedFeedId: number | null = null;
  private requestedFeedId: number | null = null;
  /** A hand pick holds against a follow it superseded (its late answer is dropped). */
  private readonly follow: FollowGuard = new FollowGuard();
  private readonly defaultTitle: string;
  /** The feed view's frame: its modes, the device's memory of them, the pills (features/feed/view.ts). */
  private readonly feedView: FeedViewFrame;
  /** The last shown model, re-projected locally when the scale flips. */
  private lastModel: FeedDagModel | null = null;
  /** The roster last shown, re-rendered on any order change. */
  private lastRoster: FeedListEntry[] = [];
  /** Feeds the daemon currently annunciates as roster arrivals. */
  private arrivals: Set<number> = new Set();
  /** The pane's root, where its questions stand. */
  private paneRoot: HTMLElement | null = null;
  /** CLEAR NEW on the roster frame, shown only while something is NEW. */
  private clearNewPill: HTMLElement | null = null;
  /** The last arrival set seen, so one set asks for the roster once. */
  private arrivalsKey: string = '';
  /** The roster, declared into the listing façade. */
  private readonly listing: Listing<FeedListEntry>;
  /** The title bar's state span (LIVE / SETTLED / STALE on a graph; the listing writes FILTERED n/m). */
  private readonly stateSpan: HTMLElement | null;
  /** A feed the operator selected whose graph has not arrived yet. */
  private pendingFeedId: number | null = null;
  /** The cwd as last observed, so a follow answers a MOVE, not a promptline. */
  private lastCwd: string | null = null;

  /**
   * @param canvas - The element the scene renders into.
   * @param title - The pane header's title element.
   * @param facts - The selection facts chip.
   * @param empty - The empty-state element.
   * @param strategyPill - The ranked/molecule toggle pill.
   * @param handlers - Host callbacks.
   */
  constructor(
    canvas: HTMLElement,
    title: HTMLElement,
    facts: HTMLElement,
    empty: HTMLElement,
    strategyPill: HTMLElement,
    feedList: HTMLElement,
    handlers: DagPanelHandlers,
  ) {
    this.feedList = feedList;
    this.canvas = canvas;
    // No graph yet, no canvas: an empty scene above the chooser or the
    // empty-state hint is dead space. First arrival shows it.
    canvas.style.display = 'none';
    this.title = title;
    this.defaultTitle = title.textContent ?? '';
    this.facts = facts;
    this.empty = empty;
    this.strategyPill = strategyPill;
    this.handlers = handlers;
    const paneRootEl: HTMLElement | null = strategyPill.closest<HTMLElement>('.pane-dag');
    this.paneRoot = paneRootEl;
    // JUMP TO: a feed or a node by its number or name (a-share-is-seen-on-the-next-look).
    paneRootEl?.querySelector<HTMLElement>('.runs-jump')?.addEventListener('click', (): void => { void this.jump.jump_ask(); });
    // CLEAR NEW: every NEW mark off at once.
    this.clearNewPill = paneRootEl?.querySelector<HTMLElement>('.runs-clearnew') ?? null;
    this.clearNewPill?.addEventListener('click', (): void => this.unseen_clear('all'));
    // The link line: the address that opens ARGUS on the selected node, or
    // the feed, standing in the graph's corner; it follows the facts.
    this.linkLine = linkLine_build('/proc/jobs');
    this.linkLine.classList.add('dag-linkline');
    this.linkLine.hidden = true;
    facts.parentElement?.appendChild(this.linkLine);
    this.observe_keep(new MutationObserver((): void => this.linkLine_refresh())).observe(facts, { childList: true });
    this.stateSpan = paneRootEl?.querySelector<HTMLElement>('.pane-state') ?? null;
    this.modeSpan = paneRootEl?.querySelector<HTMLElement>('.pane-mode') ?? null;
    const verbs: DagPanelHandlers['feed_verbs'] = handlers.feed_verbs;
    this.listing = feedListing_make(this.face, this.feedList, paneRootEl, verbs);
    // A tag mark answers its own press before the row hears it.
    this.feedList.addEventListener('click', (event: MouseEvent): void => this.tagMark_press(event), { capture: true });
    this.feedList.addEventListener('dblclick', (event: MouseEvent): void => { if (event.target instanceof Element && event.target.closest('.feedlist-tag') !== null) event.stopPropagation(); }, { capture: true });
    // The roster is the subscription too: while the list stays on screen it
    // re-asks the session, so a feed run from a console — or from this very
    // surface — shows up, and settles, without a reload. Nothing is asked
    // while the pane is off stage or hidden behind another tab. The beat
    // follows the work: fast while a listed feed is live, slow when all of
    // them have finished.
    this.rosterTimer = setInterval((): void => {
      if (!this.feedList.isConnected || !this.rosterShown) return;
      if (this.rosterPending || document.visibilityState !== 'visible') return;
      const due: number = rosterTick_ms(this.lastRoster);
      if (Date.now() - this.rosterAskedAt < due) return;
      this.rosterAskedAt = Date.now();
      this.handlers.command_run('proc feeds');
    }, ROSTER_LIVE_TICK_MS);
    this.scene = new ChrisSpace(canvas, {
      select: (node: SceneNode): void => this.facts_show(node),
      activate: (node: SceneNode): void => this.node_activate(node),
      deselect: (): void => this.facts.replaceChildren(),
    });
    // BACK heads the frame: the way out of a graph is a press, as it is out
    // of a node and out of an entered feed in the universe — Esc does the
    // same, and a phone has no Esc. From a graph it returns to the roster
    // beneath; a graph that arrived with no roster beneath it (cwd-follow)
    // asks for one. Hidden while the roster is what is shown.
    this.backPill = strategyPill.parentElement?.querySelector<HTMLElement>('.dag-back') ?? null;
    this.feedFrame = new FeedFrame(strategyPill.parentElement, {
      ...handlers,
      shown: (): number | null => this.shownFeedId,
      name: (): string => this.lastModel?.feedName ?? '',
      // A renamed feed's bar says its new name without waiting for the graph to be asked again.
      renamed: (feedId: number, title: string): void => {
        if (this.lastModel !== null) this.lastModel = { ...this.lastModel, feedName: title };
        this.title.textContent = `DAG · FEED ${feedId} — ${title}`.toUpperCase();
      },
    });
    this.backPill?.addEventListener('click', (): void => {
      if (!this.nav_pop()) this.feedsChooser_request();
    });
    // The facts overlay is where the operator looks when they pick a node,
    // and on a phone it is most of the picture: a tap on its own ground
    // (not on a row or a verb) stands it down, as a tap on empty space
    // does — the operator who taps "the background" and lands on the
    // overlay meant the same thing.
    this.facts.addEventListener('click', (event: Event): void => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest('button, a, input') !== null) return;
      if (this.facts.classList.contains('dag-facts-immersed')) return;
      this.scene.selection_clear();
      this.factsShown = null;
      this.facts.replaceChildren();
    });
    // The feed view's frame (law a-feed-has-one-view): arrangement,
    // projection, draw, pulse, metric, census, gravity and hue are the feed
    // view's own modes, remembered per device, wired once (features/feed/view.ts)
    // and mounted by this pane and by the universe's descent alike.
    this.feedView = new FeedViewFrame(strategyPill.parentElement, {
      changed: (verb: FeedVerb, modes: FeedModes): void => this.modes.feedMode_apply(verb, modes),
    });
    this.modes.modes_set(this.feedView.modes_get().metric, this.feedView.modes_get().hue);
    this.scalePill = this.feedView.pill_find('metric');
    this.huePill = this.feedView.pill_find('hue');
    // What this device last chose stands from the first graph: a feed opens
    // as its tree, root on top, unless the device chose otherwise.
    this.modes.feedModes_recall();
    // The language reaches the expert knobs through DOM events on the pane
    // (verbs run over the DOM, never a private API).
    this.scene_wire(strategyPill);
  }

  /**
   * The scene answers the pane: the physics the drawer's terms set, the theme it is drawn in, and the window's and the
   * page zoom's size, each heard until the pane closes.
   *
   * @param strategyPill - The pane's strategy pill, under the pane's root.
   */
  private scene_wire(strategyPill: HTMLElement): void {
    const paneRoot: HTMLElement | null = strategyPill.closest<HTMLElement>('.pane-dag');
    paneRoot?.addEventListener('argus:dag-physics', (event: Event): void => {
      const detail = (event as CustomEvent<{ term: string; on: boolean } | 'reset'>).detail;
      if (detail === 'reset') {
        this.scene.physics_set({ charge: true, link: true, collide: true });
        return;
      }
      if (detail.term === 'gravity') {
        if (this.scene.physics_get().gravity !== detail.on) this.feedView.press('gravity');
        return;
      }
      this.scene.physics_set({ [detail.term]: detail.on } as Partial<PhysicsTerms>);
    });
    // The THEME pill re-seats the palette on the root element; follow it.
    this.observe_keep(new MutationObserver((): void => this.scene.palette_refresh())).observe(
      document.documentElement,
      { attributes: true, attributeFilter: ['data-theme'] },
    );
    window.addEventListener('resize', (): void => this.scene.size_fit(), { signal: this.released.signal });
    // A zoom glide resizes the canvas without a window resize; refit once
    // the transition has settled.
    this.observe_keep(new MutationObserver((): void => {
      if (this.zoomTimer !== null) window.clearTimeout(this.zoomTimer);
      this.zoomTimer = window.setTimeout((): void => {
        this.zoomTimer = null;
        this.scene.size_fit();
      }, 600);
    })).observe(document.body, { attributes: true, attributeFilter: ['data-zoom'] });
  }

  /** The observers the pane put on the document and on its own nodes, kept so a closed pane lets them go. */
  private readonly observers: MutationObserver[] = [];
  /** Aborted when the pane closes: its listener on the window hears nothing more. */
  private readonly released: AbortController = new AbortController();
  /** The wait before ENTER NODE is pressed for a jump that asked for it; null when none is pending. */
  private enterTimer: number | null = null;
  /** True once the pane has closed: nothing that arrives after is acted on. */
  private closed: boolean = false;
  /** The wait before the scene is refitted after a zoom glide; null when none is pending. */
  private zoomTimer: number | null = null;

  /** Presses ENTER NODE as by hand, once the facts chip has been drawn for the node; a closed pane presses nothing. */
  private enter_queue(): void {
    if (this.enterTimer !== null) window.clearTimeout(this.enterTimer);
    this.enterTimer = window.setTimeout((): void => {
      this.enterTimer = null;
      [...this.facts.querySelectorAll<HTMLButtonElement>('button')].find((button: HTMLButtonElement): boolean => button.textContent?.trim() === 'ENTER NODE')?.click();
    }, 0);
  }

  /**
   * Keeps an observer so that closing the pane disconnects it.
   *
   * @param observer - The observer.
   * @returns The same observer.
   */
  private observe_keep(observer: MutationObserver): MutationObserver {
    this.observers.push(observer);
    return observer;
  }

  /**
   * Observes every session envelope; a `feed.dag` model repaints the pane.
   * An explicit invocation (any feed.dag arrival not requested by the pane
   * itself) pins the feed.
   *
   * @param envelope - Any envelope crossing the session.
   */
  public envelope_observe(envelope: WireEnvelope): void {
    // A reply that comes back to a pane that has closed draws nothing and opens no watch.
    if (this.closed) return;
    if (this.jump.jump_take(envelope)) return;
    if (this.rosterLine.feedAsk_take(envelope)) return;
    if (envelope.model?.kind === FEED_LIST_MODEL_KIND) {
      this.feedList_take(envelope.model);
      return;
    }
    if (this.errorEnvelope_take(envelope)) return;
    if (envelope.model?.kind === DAG_MODEL_KINDS.feedIndexing) {
      this.feedIndexing_take(envelope.model.data);
      return;
    }
    if (envelope.model?.kind === DAG_MODEL_KINDS.feedDag) this.feedDag_take(envelope.model.data);
  }

  /**
   * Takes a `feed.list` envelope when the pane asked for one, stands on the
   * roster, or has no graph on stage yet.
   *
   * @param model - The `feed.list` envelope model.
   */
  private feedList_take(model: NonNullable<WireEnvelope['model']>): void {
    // Taken when asked for, or onto a roster: another command's listing never pulls a graph off stage.
    const asked: boolean = this.rosterPending || this.rosterShown;
    this.rosterPending = false;
    const roster = feedListModelSchema.safeParse(model.data);
    if (roster.success && (asked || this.canvas.style.display === 'none')) {
      this.chooser_show(roster.data.feeds);
    }
  }

  /**
   * Takes an error envelope that answered a pending feed request or a pending
   * roster request.
   *
   * @param envelope - An envelope crossing the session.
   * @returns Whether the pane consumed the error.
   */
  private errorEnvelope_take(envelope: WireEnvelope): boolean {
    if (this.pendingFeedId !== null && envelope.status === 'error' && envelope.model === undefined) {
      this.feedRequest_refuse(envelope.renderedErr ?? (envelope.rendered || ''));
      return true;
    }
    if (this.rosterPending && envelope.status === 'error') {
      // The roster request was refused (the warmup guard declines global
      // queries over a half-built index). A loading row that outlives its
      // request is a lie: show the refusal, and let the prompt context
      // keep the warming figure honest below it.
      this.rosterPending = false;
      this.rosterRefusal_show(envelope);
      return true;
    }
    return false;
  }

  /**
   * The session answered at once: the feed's topology is on its way. The
   * pane holds its LOADING posture, names the walk, and opens the feed's
   * watch, which carries the graph in when the walk lands.
   *
   * @param data - The model's data, unparsed.
   */
  private feedIndexing_take(data: unknown): void {
    const indexing = feedIndexingModelSchema.safeParse(data);
    if (!indexing.success || this.follow.drops(indexing.data.feedId, this.pinnedFeedId)) return;
    if (this.requestedFeedId === indexing.data.feedId) {
      this.requestedFeedId = null;
    } else if (this.pendingFeedId !== indexing.data.feedId) {
      // The operator asked for this one by hand (the console, or another
      // surface): it is the feed on its way, so pin it as a graph would be.
      this.pinnedFeedId = indexing.data.feedId;
      this.pendingFeedId = indexing.data.feedId;
    }
    this.feedIndexing_show(indexing.data);
  }

  /**
   * Finishes landing a feed's graph once its nodes are on the scene: clears
   * any NEW mark on the feed, lands a pending node jump, and tells the frame
   * and host.
   *
   * @param feedId - The feed that just arrived.
   */
  private feedDag_land(feedId: number): void {
    // A feed opened is a feed seen: its NEW mark comes off.
    if (this.lastRoster.some((feed: FeedListEntry): boolean => feed.id === feedId && feed.new === true)) this.unseen_clear([feedId]);
    // A jump to a node lands on its feed, then on the node.
    if (this.jump.jumpNode !== null && this.scene.selection_set(String(this.jump.jumpNode))) {
      // `dag enter`: once the node is selected, ENTER NODE is pressed as by hand.
      if (this.jump.node_land()) this.enter_queue();
    }
    // A feed entered (not a repaint of the one on stage) reads its note and tags.
    this.feedFrame.arrived(feedId);
    this.handlers.feed_shown?.();
  }

  /**
   * A feed's graph arrived: it takes the whole pane, patches in place when
   * it is the feed on stage in the same shape, and opens the feed's watch.
   *
   * @param data - The model's data, unparsed.
   */
  private feedDag_take(data: unknown): void {
    const parsed = feedDagModelSchema.safeParse(data);
    if (!parsed.success) {
      return;
    }
    const model: FeedDagModel = parsed.data;
    if (this.follow.drops(model.feedId, this.pinnedFeedId)) return;
    if (this.requestedFeedId === model.feedId) {
      this.requestedFeedId = null;
    } else {
      // The operator asked for this one by hand: pin it.
      this.pinnedFeedId = model.feedId;
    }
    this.shownFeedId = model.feedId;
    this.pendingFeedId = null;
    this.linkLine_refresh();
    // The graph is the press's answer: the roster row it lit stands down.
    this.listing.activation_settle();
    barState_clear(this.stateSpan, 'wait');
    this.title.textContent = `DAG · FEED ${model.feedId} — ${model.feedName}`.toUpperCase();
    this.empty.style.display = 'none';
    // A graph arrival always takes the whole pane: selecting a feed IS
    // entering it. (The half-pane "preview above the list" is gone; live
    // scrubbing returns when a context split exists to receive it.)
    this.roster_show(false);
    this.canvas.style.display = 'block';
    if (this.lastModel !== null && this.lastModel.feedId !== model.feedId) {
      // A different feed owes nothing to the old one: stale selection facts
      // must not haunt the new graph.
      this.facts.replaceChildren();
      this.scene.selection_clear();
    }
    const previous: FeedDagModel | null = this.lastModel;
    this.lastModel = model;
    // A feed entered stands in the device's remembered modes, whichever door
    // last turned them (a-feed-has-one-view): the universe may have, since.
    this.modes.feedModes_recall();
    // The feed on stage asked again (a second open, a watch's answer):
    // the same shape patches in place — a rebuild would resettle the graph
    // and drop its tubes and pulses mid-run.
    if (previous !== null && previous.feedId === model.feedId && feedShape_same(previous, model)) {
      this.statuses_patch(model);
    } else {
      this.graph_show(model);
    }
    feedTrouble_show(this.stateSpan, model.nodes);
    this.watch.watch_open(model.feedId);
    this.feedDag_land(model.feedId);
  }

  /**
   * The pane is back on stage: the device's feed memory may have moved while
   * it was away (a mode turned in the universe on the same feed), so it is
   * taken again, and the feed on stage redrawn when what moved redraws it.
   */
  public stage_returned(): void {
    if (this.modes.feedModes_recall() && this.lastModel !== null && this.canvas.style.display !== 'none') this.graph_show(this.lastModel, false);
  }

  /** Reads the entered feed's note, tags and name again (one of them changed). */
  public marks_refresh(): void {
    this.feedFrame.refresh();
  }

  /**
   * Shows the entered feed's facts on the frame (see FeedFrame).
   *
   * @param feedId - The feed read.
   * @param facts - Its note, tags and name.
   */
  public feedMarks_show(feedId: number, facts: FeedFrameFacts): void {
    this.feedFrame.show(feedId, facts);
  }

  /**
   * Shows the watched feed's liveness in the bar: LIVE while sampled,
   * SETTLED once it can no longer change, STALE when the last sample
   * failed. Honest-wait: an observer must know whether what they see is
   * current. Null clears it (no graph on stage, or none reported yet).
   *
   * @param state - The reported state, or null.
   */
  private modeSpan: HTMLElement | null = null;
  private huePill: HTMLElement | null = null;
  /** The compute legend of the graph on stage: resource → hue. */
  private hueLegend: Map<string, string> = new Map();
  /** Whether any node on stage reports where it ran. */
  private computeKnown: boolean = false;

  /** The feed on stage or being retrieved, or null at the roster. */
  public feed_get(): number | null {
    return this.pendingFeedId ?? this.shownFeedId;
  }

  /** Whether a graph is on stage (as against the roster, or a wait). */
  public graph_isShown(): boolean {
    return this.canvas.style.display === 'block';
  }

  /** What the title bar reads for the feed on stage, without the pane's own prefix. */
  public feedTitle_get(): string {
    return (this.title.textContent ?? '').replace(/^DAG\s*·\s*/i, '').trim();
  }

  /**
   * The view the graph is drawn in, as the console lines that reproduce
   * it — only what differs from the defaults, so a desktop replays what
   * the operator chose and nothing else.
   */
  /** The selected job's `/proc` name, else the feed's, else null. */
  private place_name(): string | null {
    const selected: FeedDagNode | undefined = this.factsShown === null || this.facts.childElementCount === 0 ? undefined : this.factsPayloads.get(this.factsShown.id);
    const name: string | undefined = selected?.vfsPath.replace(/\/data$/, '').split('/').pop();
    if (name !== undefined && name !== '') return name;
    return this.shownFeedId === null ? null : `feed_${this.shownFeedId}`;
  }

  public view_lines(): string[] {
    const frame: HTMLElement | null = this.strategyPill.parentElement;
    const read = (selector: string): string => frame?.querySelector<HTMLElement>(selector)?.textContent?.trim().toLowerCase() ?? '';
    return dagView_lines({
      layout: read('.dag-strategy'),
      projection: read('.dag-projection'),
      scale: read('.dag-scale'),
      hue: read('.dag-hue'),
      census: read('.dag-census'),
      draw: read('.dag-draw'),
      pulse: read('.dag-pulse'),
      gravity: read('.dag-gravity'),
      place: this.place_name(),
    });
  }

  /**
   * A refreshed model arrived from the session's sampler. It repaints only
   * the feed on stage, never pins, never waves, and keeps the scene's
   * positions: same groups with the same counts patch status and facts in
   * place, anything else re-lays out warm from the last positions — so the
   * census only re-expands when a group's count moved.
   *
   * @param model - The refreshed feed model.
   */
  public model_refresh(model: FeedDagModel): void {
    // The graph a pending pane was waiting for: the walk landed and the
    // watch was kicked. It arrives as the answer to the ask, not as a
    // repaint, so it takes the pane the way a requested graph does.
    if (this.pendingFeedId === model.feedId && this.canvas.style.display === 'none') {
      this.envelope_observe({ status: 'ok', rendered: '', model: { kind: DAG_MODEL_KINDS.feedDag, data: model } });
      return;
    }
    if (this.shownFeedId !== model.feedId || this.canvas.style.display === 'none') return;
    const previous: FeedDagModel | null = this.lastModel;
    this.lastModel = model;
    feedTrouble_show(this.stateSpan, model.nodes);
    if (previous !== null && feedShape_same(previous, model)) {
      this.statuses_patch(model);
      return;
    }
    this.graph_show(model, false);
  }

  /**
   * Patches a same-shaped model's statuses and facts into the scene in
   * place.
   *
   * @param model - The model, the same shape as the one on stage.
   */
  private statuses_patch(model: FeedDagModel): void {
    feedStatuses_patch(this.scene, model);
    for (const node of model.nodes) this.factsPayloads.set(node.id, node);
    // The pane is watching because something is moving; the facts on
    // screen are part of what moved.
    if (this.factsShown !== null) this.facts_show(this.factsShown);
  }

  /**
   * Revisits the feed on stage now (the drawer's REFRESH, or `dag refresh`).
   * The answer is a fresh model through the ordinary request path; a watch
   * keeps sampling on its own beat regardless.
   */
  public refresh(): void {
    if (this.shownFeedId === null || this.canvas.style.display === 'none') return;
    this.requestedFeedId = this.shownFeedId;
    this.handlers.command_run(`feed diagram feed_${this.shownFeedId}`);
  }

  /** The scale pill, dimmed when the feed carries no data for its mode. */
  private scalePill: HTMLElement | null = null;

  /**
   * Syncs the SCALE and HUE pills and the compute legend with the data the
   * model on stage actually carries.
   *
   * @param model - The model on stage.
   */
  private graphPills_sync(model: FeedDagModel): void {
    // Honesty on the pill itself: a mode with no data behind it dims and
    // says so, instead of silently rendering an unchanged graph.
    const hasData: boolean = model.nodes.some((node: FeedDagNode): boolean => feedMetric_extract(node, this.modes.metricMode) !== undefined);
    this.scalePill?.classList.toggle('rail-na', !hasData);
    if (this.scalePill !== null) {
      this.scalePill.title = hasData
        ? 'molecule node size: wall time or output bytes'
        : `no ${this.modes.metricMode === 'time' ? 'wall-time' : 'output-size'} data in this feed's cache yet`;
    }
    // Honesty on the HUE block: a feed whose nodes report no compute dims it.
    this.hueLegend = this.modes.hueLegend_build(model);
    const anyCompute: boolean = model.nodes.some((node: FeedDagNode): boolean => node.computeResource !== undefined);
    this.computeKnown = anyCompute;
    if (anyCompute) this.modes.rereading_end();
    this.huePill?.classList.toggle('rail-na', !anyCompute);
    if (this.huePill !== null) {
      this.huePill.title = anyCompute
        ? 'what colors a node: its status, or the compute resource it ran on'
        : "no compute resource reported for this feed's nodes yet";
    }
  }

  /**
   * Renders a model into the scene under the current metric mode.
   *
   * @param model - The model on stage.
   * @param wave - Whether to start a dependency pulse wave.
   */
  private graph_show(model: FeedDagModel, wave: boolean = true): void {
    this.graphPills_sync(model);
    // The feed view's own reading (law a-feed-has-one-view), the descent's too.
    this.scene.graph_set({ nodes: feedGraph_build(model, { metric: this.modes.metricMode, hue: this.modes.hueMode, legend: this.hueLegend, draw: this.feedView.modes_get().draw }).nodes }, { wave });
    this.scene.size_fit();
    if (this.modes.hueMode === 'compute') this.modes.modes_render();
    this.factsPayloads.clear();
    for (const node of model.nodes) {
      this.factsPayloads.set(node.id, node);
    }
    // A redrawn graph carries new facts for the node the operator is
    // looking at; the overlay is repainted from them, or stood down when
    // the node it was showing is no longer in the graph.
    if (this.factsShown !== null) {
      if (this.factsPayloads.has(this.factsShown.id)) this.facts_show(this.factsShown);
      else this.factsShown = null;
    }
  }

  /** Node facts, kept for the selection chip. */
  private readonly factsPayloads: Map<string, FeedDagNode> = new Map();

  /** The node whose facts are on the overlay, so a live model can repaint it. */
  private factsShown: SceneNode | null = null;

  /**
   * Updates the refused roster's warming progress line from the prompt
   * context, and re-asks for the roster once the sweep completes.
   *
   * @param warm - The prompt's `procWarmup` payload.
   */
  private rosterWarmup_observe(warm: PromptContext['procWarmup']): void {
    if (this.rosterProgress === null || !this.rosterProgress.isConnected) return;
    if (warm?.total !== undefined && warm.total > 0 && warm.sweeping !== false) {
      const percent: number = Math.floor((warm.loaded / warm.total) * 100);
      this.rosterProgress.textContent =
        `INDEX WARMING \u2014 ${String(warm.loaded)}/${String(warm.total)} (${String(percent)}%). The roster opens when the index is whole.`;
    }
    if (warm === undefined || warm.sweeping === false || warm.state === 'cached') {
      // The index came whole: ask again on the operator's behalf.
      this.rosterProgress = null;
      this.feedsChooser_request();
    }
  }

  /**
   * Updates the topology-walk progress for the feed this pane is waiting on,
   * when the prompt context reports it.
   *
   * @param warm - The prompt's `procWarmup` payload.
   */
  private pendingWalk_observe(warm: PromptContext['procWarmup']): void {
    const walks = warm?.feeds ?? (warm?.feed !== undefined ? [warm.feed] : []);
    const walk = walks.find((w): boolean => w.id === this.pendingFeedId);
    if (walk !== undefined) {
      this.feedIndexing_show({ feedId: walk.id, loaded: walk.loaded, total: walk.total, ...(walk.failed !== undefined ? { failed: walk.failed } : {}) });
    }
  }

  /**
   * Follows the working directory: entering a different feed's tree
   * refreshes the pane (and releases a pin on a feed left behind).
   *
   * @param context - The pushed prompt context.
   */
  public promptContext_observe(context: PromptContext): void {
    this.rosterWarmup_observe(context.procWarmup);
    this.arrivals_observe(context.procWarmup?.arrived ?? []);
    this.rosterLine.rosterCheck_observe(context.procWarmup?.roster, context.procWarmup?.arrived ?? []);
    // A feed being indexed for this pane: the count moves with the prompt.
    this.pendingWalk_observe(context.procWarmup);
    // Promptlines arrive after every command, the pane's own silent ones
    // included; only a cwd that actually MOVED is a reason to follow. A
    // pinned feed therefore survives until the operator cds somewhere else
    // (observed: a session parked inside feed 21 replaced every pick with
    // feed 21 a few seconds later). The cwd is recorded on EVERY promptline,
    // before the reasons not to follow: recorded only when following, it
    // went stale while the roster stood, and the next promptline after a
    // pick read a move from minutes ago and replaced the pick with it.
    const moved: boolean = this.lastCwd !== null && context.cwd !== this.lastCwd;
    this.lastCwd = context.cwd;
    // An offstage pane must not queue diagram traffic: following the cwd
    // while nobody can see the graph is pure session-queue congestion (and
    // exactly the kind of delay RUNS-02 then sits behind).
    if (!this.canvas.isConnected || this.rosterShown || this.pendingFeedId !== null || !moved) {
      return;
    }
    const feedId: number | null = feedId_parse(context.cwd);
    if (feedId === null || feedId === this.shownFeedId || (this.pinnedFeedId !== null && feedId === this.pinnedFeedId)) {
      return;
    }
    // A different feed underfoot re-follows, ending any pin.
    this.pinnedFeedId = null;
    this.requestedFeedId = feedId;
    this.handlers.command_run(`feed diagram feed_${feedId}`);
  }

  /**
   * Recolors a node when the progress channel reports its job moving.
   *
   * @param message - A typed progress message.
   */
  public progress_observe(message: ProgressMessage): void {
    if (message.itemId === undefined) {
      return;
    }
    const status: string | undefined =
      message.status !== undefined ? PROGRESS_STATUS_MAP[message.status] : undefined;
    if (status !== undefined) {
      this.scene.status_update(String(message.itemId), status);
    }
  }

  /** Refits the scene after a zoom transition settles. */
  public size_fit(): void {
    this.scene.size_fit();
  }

  /**
   * Releases everything the pane took, so that a closed pane is held by
   * nothing: its watch, its timers, its observers (two of them on the
   * document), its listener on the window, its listing and its scene.
   */
  public dispose(): void {
    this.closed = true;
    this.watch.watch_release();
    if (this.enterTimer !== null) window.clearTimeout(this.enterTimer);
    this.enterTimer = null;
    if (this.rosterTimer !== null) clearInterval(this.rosterTimer);
    this.rosterTimer = null;
    this.rosterLine.timer_stop();
    if (this.zoomTimer !== null) window.clearTimeout(this.zoomTimer);
    this.zoomTimer = null;
    for (const observer of this.observers) observer.disconnect();
    this.observers.length = 0;
    this.rosterFrameObserver?.disconnect();
    this.rosterFrameObserver = null;
    this.released.abort();
    this.listing.hold_release();
    this.scene.dispose();
  }

  /** Enters a feed by id: pins it and fetches its graph (the textual verb). */
  public feed_enter(feedId: number): void {
    this.follow.pick(this.requestedFeedId, feedId);
    this.pinnedFeedId = feedId;
    this.requestedFeedId = null;
    this.feedRequest_show(feedId);
    this.handlers.command_run(`feed diagram feed_${feedId}`);
  }

  /**
   * Answers a selection at once: the roster steps aside, the pane says
   * which feed it is retrieving, and the bar reads LOADING until the graph
   * arrives (honest-wait). A large feed takes seconds to project; a roster
   * that stays hoverable for those seconds says nothing was selected.
   *
   * @param feedId - The feed asked for.
   */
  private feedRequest_show(feedId: number): void {
    this.pendingFeedId = feedId;
    this.roster_show(false);
    this.canvas.style.display = 'none';
    this.facts.replaceChildren();
    this.title.textContent = `DAG · FEED ${feedId}`;
    this.empty.textContent = `RETRIEVING FEED ${feedId}…`;
    this.empty.style.display = 'block';
    barState_set(this.stateSpan, 'wait', 'LOADING');
  }

  /**
   * Shows a feed's topology walk in place while it runs: index movement the
   * session started and left to run, so the pane's own request ended at
   * once. The count follows the prompt context; a failure names itself and
   * REFRESH retries.
   *
   * @param indexing - The walk as the session last reported it.
   */
  private feedIndexing_show(indexing: FeedIndexingModel): void {
    if (this.pendingFeedId === null) this.pendingFeedId = indexing.feedId;
    this.roster_show(false);
    this.canvas.style.display = 'none';
    this.title.textContent = `DAG · FEED ${indexing.feedId}`;
    const count: string = indexing.total > 0
      ? `${indexing.loaded.toLocaleString()} / ${indexing.total.toLocaleString()}`
      : `${indexing.loaded.toLocaleString()} / ?`;
    this.empty.textContent = indexing.failed !== undefined
      ? `INDEXING FEED ${indexing.feedId} FAILED AT ${count} — ${indexing.failed.toUpperCase()} — REFRESH RETRIES`
      : `INDEXING FEED ${indexing.feedId} — ${count}`;
    this.empty.style.display = 'block';
    barState_set(this.stateSpan, 'wait', indexing.failed !== undefined ? 'FAILED' : 'LOADING');
    if (indexing.failed === undefined) this.watch.watch_open(indexing.feedId);
  }

  /**
   * A selection was refused (the feed is gone, or the session declined):
   * the roster returns with the refusal above it, and the bar clears.
   *
   * @param reason - The session's rendered refusal.
   */
  private feedRequest_refuse(reason: string): void {
    const feedId: number | null = this.pendingFeedId;
    this.pendingFeedId = null;
    this.listing.activation_settle();
    this.empty.textContent = `FEED ${feedId ?? '?'}: ${reason.trim() || 'not available'}`.toUpperCase();
    this.empty.style.display = 'block';
    this.roster_show(true);
    this.title.textContent = this.defaultTitle;
    barState_clear(this.stateSpan, 'wait');
    this.listing.state_refresh();
  }

  /** Asks for the cache-resident feed roster (the RUNS-02 gesture). */
  public feedsChooser_request(): void {
    // The roster itself is cache-resident, but the request waits in the
    // session queue behind whatever is executing — honesty demands the wait
    // be visible from the first frame.
    const loading: HTMLDivElement = document.createElement('div');
    loading.className = 'feedlist-loading';
    loading.textContent = 'RETRIEVING FEED ROSTER…';
    this.feedList.replaceChildren(loading);
    if (this.canvas.style.display !== 'none') this.graph_leave();
    this.roster_show(true);
    this.rosterPending = true;
    this.rosterAskedAt = Date.now();
    this.handlers.command_run('proc feeds');
  }

  /** An unanswered roster request, awaiting its envelope. */
  private rosterPending: boolean = false;

  /**
   * Points the link line at what the pane shows: the selected node, else
   * the feed; hidden while no graph is on stage.
   */
  private linkLine_refresh(): void {
    if (this.shownFeedId === null) {
      this.linkLine.hidden = true;
      return;
    }
    const selected: FeedDagNode | undefined = this.factsShown === null || this.facts.childElementCount === 0 ? undefined : this.factsPayloads.get(this.factsShown.id);
    linkLine_set(this.linkLine, selected?.vfsPath.replace(/\/data$/, '') ?? `/proc/jobs/feed_${this.shownFeedId}`);
    this.linkLine.hidden = false;
  }

  /**
   * Takes NEW marks off, in the session (kept with the roster) and on the
   * rows at once.
   *
   * @param feedIds - The feeds seen, or `all`.
   */
  private unseen_clear(feedIds: number[] | 'all'): void {
    this.handlers.command_run(feedIds === 'all' ? 'proc seen all' : `proc seen ${feedIds.map((id: number): string => `feed_${id}`).join(' ')}`);
    const cleared: FeedListEntry[] = this.lastRoster.map((feed: FeedListEntry): FeedListEntry => {
      if (feed.new !== true || (feedIds !== 'all' && !feedIds.includes(feed.id))) return feed;
      const { new: _new, ...rest } = feed;
      return rest;
    });
    if (this.rosterShown) this.chooser_show(cleared);
    else this.lastRoster = cleared;
    this.listing.state_refresh();
  }

  /**
   * Whether the roster is the thing on stage.
   *
   * Held as state rather than read back off `style.display`: the roster is
   * laid out as a flex column, and three separate checks asked it whether
   * it was `block`. All three were false forever — the roster never re-asked
   * (a finished run read RUNNING until the pane was rebuilt), a cwd inside a
   * feed painted its graph over the roster, and an arriving feed that was
   * not listed never prompted a look. One field, one answer.
   */
  private rosterShown: boolean = false;

  /** When the roster last asked the session, so the beat can follow the work. */
  private rosterAskedAt: number = 0;

  /** The live progress line of a refused roster, fed by the prompt. */
  private rosterProgress: HTMLElement | null = null;

  /**
   * Paints the roster refusal in place of the loading row: the daemon's
   * own reason, with a live warming figure beneath it.
   *
   * @param envelope - The error envelope that answered `proc feeds`.
   */
  private rosterRefusal_show(envelope: WireEnvelope): void {
    // The daemon's reason froze the count as it stood; the figure beneath
    // moves with the prompt, so the reason keeps only its words.
    const stripped: string = refusalReason_strip(envelope.renderedErr || envelope.rendered || '');
    const reason: string = stripped.length > 0 ? stripped : 'the roster request was refused';
    const refusal: HTMLDivElement = document.createElement('div');
    refusal.className = 'feedlist-refusal';
    refusal.textContent = reason;
    const progress: HTMLDivElement = document.createElement('div');
    progress.className = 'feedlist-warming';
    progress.textContent = 'INDEX WARMING\u2026 the roster opens when the index is whole.';
    this.feedList.replaceChildren(refusal, progress);
    this.roster_show(true);
    this.rosterProgress = progress;
  }

  /**
   * Declares the list level: RUNS-02 always lands on the feed roster and
   * nothing else. A graph retained from an earlier visit would be a ghost
   * render above the list, so the canvas hides and any pin releases; the
   * shown-feed memory survives so the cwd follow does not immediately
   * repaint what was just dismissed.
   */
  public list_reset(): void {
    this.pendingFeedId = null;
    barState_clear(this.stateSpan, 'wait');
    this.watch.watch_release();
    this.facts.replaceChildren();
    this.scene.selection_clear();
    this.canvas.style.display = 'none';
    this.pinnedFeedId = null;
    this.requestedFeedId = null;
    this.title.textContent = this.defaultTitle;
    // The empty-state hint ("no feed in view — press RUNS-02...") is for a
    // pane that arrived with nothing to say; RUNS-02 itself is the answer to
    // that hint, so flashing it here before the roster lands is nonsense.
    this.empty.style.display = 'none';
  }

  /**
   * Pops one navigation level: a shown graph (entered or previewed) steps
   * back to the feed list. Scrubbing the list is one level however many
   * previews it painted — the pop clears whatever graph is up and restores
   * the pure list.
   *
   * @returns True when a level was popped; false when the pane is already
   * at its list (or never had one), letting Esc fall through.
   */
  public nav_pop(): boolean {
    if (this.pendingFeedId !== null && this.feedList.childElementCount > 0) {
      // Backing out of a selection still in flight: the roster returns;
      // the late graph, if it comes, is ignored by the pin having cleared.
      this.pendingFeedId = null;
      this.pinnedFeedId = null;
      this.requestedFeedId = null;
      this.listing.activation_settle();
      this.empty.style.display = 'none';
      this.roster_show(true);
      this.title.textContent = this.defaultTitle;
      barState_clear(this.stateSpan, 'wait');
      this.listing.state_refresh();
      return true;
    }
    if (this.canvas.style.display === 'none') {
      return false;
    }
    if (this.feedList.childElementCount === 0) {
      // No roster was ever shown: this pane arrived by cwd-follow, and
      // there is no list level beneath it to return to.
      return false;
    }
    this.graph_leave();
    this.roster_show(true);
    this.listing.state_refresh();
    return true;
  }

  /** Leaves the graph whole (watch, canvas, pin, title, facts): RUNS over a graph once left all of it standing. */
  private graph_leave(): void {
    this.watch.watch_release();
    this.canvas.style.display = 'none';
    this.pinnedFeedId = null;
    this.requestedFeedId = null;
    this.title.textContent = this.defaultTitle;
    this.facts.replaceChildren();
    this.scene.selection_clear();
  }

  /**
   * Shows the titled feed chooser over the pane; picking one loads its DAG.
   *
   * @param feeds - The roster, newest first.
   */
  /**
   * Roster arrivals (feeds created or shared since the last look): their
   * rows pulse while the daemon annunciates them, and a roster on stage
   * that does not yet list one asks for the list again, once per arrival set.
   *
   * @param arrived - The feed ids the prompt context annunciates.
   */
  private arrivals_observe(arrived: number[]): void {
    const key: string = arrived.join(',');
    if (key === this.arrivalsKey) return;
    this.arrivalsKey = key;
    this.arrivals = new Set(arrived);
    for (const feed of this.lastRoster) {
      this.listing.row_element(String(feed.id))?.classList.toggle('feedlist-arrived', this.arrivals.has(feed.id));
    }
    const listed: Set<number> = new Set(this.lastRoster.map((feed: FeedListEntry): number => feed.id));
    const unlisted: boolean = arrived.some((id: number): boolean => !listed.has(id));
    if (unlisted && this.rosterShown) this.feedsChooser_request();
  }

  private chooser_show(feeds: FeedListEntry[]): void {
    this.lastRoster = feeds;
    this.empty.style.display = 'none';
    // The roster is shown before the rows are set: the listing writes the
    // bar only while the roster, not a graph, is on stage.
    this.roster_show(true);
    // What is NEW since the last visit leads, in a block of its own, before
    // the roster in date order: a share from August is news today.
    const fresh: FeedListEntry[] = feeds.filter((feed: FeedListEntry): boolean => feed.new === true);
    if (this.clearNewPill !== null) this.clearNewPill.hidden = fresh.length === 0;
    if (fresh.length === 0) {
      // One block, one field: the roster is a constant place, so a selection
      // (should the roster ever gain one) would survive every re-listing.
      this.listing.rows_set([{ key: 'roster', rows: feeds }], { field: 'roster' });
    } else {
      const header: HTMLDivElement = document.createElement('div');
      header.className = 'feedlist-newhead';
      header.textContent = `NEW SINCE YOUR LAST VISIT · ${fresh.length}`;
      const rest: FeedListEntry[] = feeds.filter((feed: FeedListEntry): boolean => feed.new !== true);
      this.listing.rows_set([{ key: 'new', rows: fresh, header }, { key: 'roster', rows: rest }], { field: 'roster' });
    }
    this.rosterFrame_track();
  }

  /**
   * Enters a feed: the full graph takes the pane and the list steps aside.
   * Esc (contextual back) returns here.
   *
   * @param entry - The feed to enter.
   */
  private feed_activate(entry: FeedListEntry): void {
    this.follow.pick(this.requestedFeedId, entry.id);
    this.pinnedFeedId = entry.id;
    this.requestedFeedId = null;
    this.handlers.feed_regard?.(`/proc/jobs/feed_${entry.id}`);
    this.feedRequest_show(entry.id);
    this.handlers.command_run(`feed diagram feed_${entry.id}`);
  }

  /**
   * Indicates one roster row: its verbs appear in its own action cell and
   * the previously indicated row's cell empties.
   *
   * @param entry - The feed to indicate, or null to indicate none.
   */
  public row_indicate(entry: FeedListEntry | null): void {
    this.listing.row_indicate(entry === null ? null : String(entry.id));
  }

  /**
   * The owner of a listed feed: whose home its data is under, which for a
   * feed shared with the viewer is not the viewer's.
   *
   * @param feedId - The feed.
   * @returns The owner's username, or null when the roster has not listed it.
   */
  public feedOwner_get(feedId: number): string | null {
    return this.lastRoster.find((feed: FeedListEntry): boolean => feed.id === feedId)?.owner ?? null;
  }

  /**
   * Shows a readout beside an indicated row's verbs.
   *
   * Dropped when the operator has moved on: a readout about a row nobody is
   * looking at answers a question already withdrawn.
   *
   * @param feedId - The feed the readout belongs to.
   * @param text - What to say beside the verbs.
   */
  /** The indicated feed's readout reads again (its holders changed). */
  public indicated_refresh(): void {
    const key: string | null = this.listing.indicated_get();
    const feed: FeedListEntry | undefined = key === null ? undefined : this.lastRoster.find((one: FeedListEntry): boolean => String(one.id) === key);
    if (feed !== undefined) this.handlers.feed_indicated?.(feed);
  }

  /** Asks the session for the roster again now (a tag changed). */
  public roster_ask(): void {
    this.rosterAskedAt = Date.now();
    this.handlers.command_run('proc feeds');
  }

  /**
   * A press on a tag mark: its × takes the tag off, the mark itself filters
   * the roster by it. Neither reaches the row beneath, which would indicate
   * or enter the feed.
   *
   * @param event - The press.
   */
  private tagMark_press(event: MouseEvent): void {
    const target: Element | null = event.target instanceof Element ? event.target : null;
    const mark: HTMLElement | null = target?.closest<HTMLElement>('.feedlist-tag') ?? null;
    if (mark === null) return;
    event.stopPropagation();
    event.preventDefault();
    const tag: string = mark.dataset['tag'] ?? '';
    const feedId: number = Number(mark.closest<HTMLElement>('[data-feed]')?.dataset['feed']);
    if (target?.closest('.feedlist-tag-x') !== null && Number.isFinite(feedId)) {
      this.handlers.feed_untag?.(feedId, tag);
      return;
    }
    this.roster_filter(`tag:${tag}`);
  }

  public rowReadout_show(feedId: number, text: string | Node): void {
    // The feed id is stringified at the boundary: the façade keys by string.
    this.listing.readout_show(String(feedId), text);
  }

  /** Shows or hides the roster filter strip (the mode frame's FILTER, or `runs filter`). */
  public filter_toggle(open?: boolean): void {
    this.listing.filter_toggle(open);
  }

  /**
   * Sets the roster's filter, opening the strip when there is one and
   * closing it when it is emptied: what a readout that acts on the roster
   * (the header's ERRORED figure) asks for. The filter is the listing's
   * own; it holds across the rows arriving.
   *
   * @param text - The filter text (`status:error`), or empty for none.
   */
  public roster_filter(text: string): void {
    this.listing.filter_toggle(text !== '');
    this.listing.filter_set(text);
  }

  /** Keeps the roster frame's rule beneath the caps (and the filter strip). */
  private rosterFrameObserver: ResizeObserver | null = null;

  /**
   * The caps and filter strip are the roster's own frame, sticky at the top
   * of its scroller; the field rule and the mode frame sit beneath them.
   * The offset rides a CSS variable on the host, kept true as the filter
   * strip comes and goes.
   */
  private rosterFrame_track(): void {
    const host: HTMLElement | null = this.feedList.parentElement;
    const roster: HTMLElement | null = this.feedList.querySelector<HTMLElement>('.roster-order');
    this.rosterFrameObserver?.disconnect();
    this.rosterFrameObserver = null;
    if (host === null) return;
    if (roster === null) {
      host.style.removeProperty('--mode-frame-top');
      return;
    }
    const sync = (): void => {
      host.style.setProperty('--mode-frame-top', `${Math.ceil(roster.getBoundingClientRect().bottom - host.getBoundingClientRect().top)}px`);
    };
    sync();
    this.rosterFrameObserver = new ResizeObserver(sync);
    this.rosterFrameObserver.observe(roster);
  }

  /** Shows or hides the roster and its frame host together. */
  private roster_show(on: boolean): void {
    this.rosterShown = on;
    if (this.backPill !== null) this.backPill.hidden = on;
    // The feed's own verbs and marks stand only while a feed is on stage.
    this.feedFrame.shown_set(!on);
    // Flex, not block: the frame sits above a scrolling field. Nothing
    // asks this element what it is showing; `rosterShown` is the answer.
    if (on) feedTrouble_show(this.stateSpan, []);
    this.feedList.style.display = on ? 'flex' : 'none';
    this.feedList.parentElement?.classList.toggle('roster-shown', on);
  }

  /** Paints the selection facts chip. */
  private facts_show(node: SceneNode): void {
    // Kept so a live model can repaint the node the operator is looking at:
    // a strip that says `scheduled` while the job has started is a readout
    // that has stopped being true, which is worse than no readout.
    this.factsShown = node;
    const payload: FeedDagNode | undefined = this.factsPayloads.get(node.id);
    if (!payload) {
      this.facts.textContent = node.label;
      return;
    }
    // A selection is an indication: the node's data address becomes the
    // pane's regard, feeding any slaved viewer in its group.
    this.handlers.node_regard?.(payload.vfsPath);
    // The feed view's one overlay (a-feed-has-one-view): the same rows,
    // status line and verbs the universe shows for the same node.
    feedFacts_render(this.facts, payload, {
      ...(this.handlers.node_dive !== undefined || this.handlers.node_enter !== undefined ? { enter: (): void => this.node_activate(node) } : {}),
      ...(this.handlers.node_process !== undefined ? { process: this.handlers.node_process } : {}),
    });
  }

  /** Activation: fly into the node — literally when the host can overlay. */
  private node_activate(node: SceneNode): void {
    const payload: FeedDagNode | undefined = this.factsPayloads.get(node.id);
    if (!payload) {
      return;
    }
    if (this.handlers.node_dive !== undefined) {
      const dive: (vfsPath: string) => void = this.handlers.node_dive;
      this.scene.flight_into(node.id, (): void => dive(payload.vfsPath));
    } else {
      this.handlers.node_enter(payload.vfsPath);
    }
  }

  /** Clears the node detail (selection + facts chip) — the drawer's CLEAR DETAIL. */
  public detail_clear(): void {
    this.scene.selection_clear();
    this.facts.replaceChildren();
  }

  /** Fires one pulse wave: dependency-order replay, honest to history. */
  public wave_start(): void {
    this.scene.wave_start();
  }

  /**
   * Whether the camera is parked inside a node.
   *
   * @returns True while the scene holds the camera inside one.
   */
  public inside_isHeld(): boolean {
    return this.scene.holding_get();
  }

  /**
   * Flies the camera back out of a node once its overlay has closed.
   *
   * @param onDone - Called when the camera is home.
   */
  public flight_back(onDone: () => void): void {
    this.scene.flight_back(onDone);
  }

  /**
   * Flies into the node hosting the given plugin instance — the immersive
   * hop: clicking a descendant instance inside a node is graph navigation,
   * not directory descent. Call after the current overlay's `flight_back`
   * has landed.
   *
   * @param instanceID - The CUBE plugin-instance id to dive into.
   * @returns True when the instance is a node of the shown graph.
   */
  public node_flyTo(instanceID: number): boolean {
    for (const [sceneId, node] of this.factsPayloads) {
      if (node.instanceId !== instanceID) continue;
      if (this.handlers.node_dive === undefined) return false;
      const dive: (vfsPath: string) => void = this.handlers.node_dive;
      this.facts_show({ id: sceneId, label: node.label, parentIds: [], joinParentIds: [] });
      this.scene.flight_into(sceneId, (): void => dive(node.vfsPath));
      return true;
    }
    return false;
  }
}
