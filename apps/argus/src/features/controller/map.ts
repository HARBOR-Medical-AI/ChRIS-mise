/**
 * @file The route map: the stops of a Trusted Domain as a line across the
 * controller's body, the steps inside one stop as a loop that leaves it and
 * comes back, and, over the log, the one act that comes next. On a wide screen
 * the line runs across and the loop hangs under its stop; on a narrow one it
 * runs down and the loop stands beside it. One markup for both: the
 * stylesheet (map.css) lays it out. What is drawn is `route.ts`'s.
 *
 * Key components:
 * - `TdRouteMap`: the map, the stop whose loop is open, and the NEXT card.
 *
 * Typical usage:
 * ```ts
 * body.append(this.map.map_make(cluster));
 * ```
 *
 * Dependencies: the controller's face (`TdFace`), the activity mark.
 *
 * @module
 */

import type { ClusterSummary } from '@fnndsc/menu';

import type { TdFace } from './face.js';
import type { ControllerView, StepLook } from './model.js';
import { route_build, routeNext_derive, routeOpen_pick, type RouteNext, type RouteStop, type StopKey } from './route.js';
import { stepLook_derive } from './sections.js';
import { aliveTile_make } from '../../lcars/alive.js';
import { el } from '../takeover/el.js';

/** The most steps a loop may have and still say, under the one that runs, what it is doing. */
const LOOP_ROOMY: number = 4;

/** The views the map opens a loop on by itself, and shows what comes next under it; on the others the line stands alone until a stop is pressed. */
const VIEWS_OPEN: ReadonlySet<ControllerView> = new Set<ControllerView>(['overview', 'build', 'chris']);

/** The states a line has reached: the stretch into such a stop is lit. */
const REACHED: ReadonlySet<string> = new Set(['done', 'running', 'asking', 'failed']);

/** The stop the operator pressed. */
interface PressedStop {
  /** The cluster it was pressed on. */
  readonly cluster: string;
  /** The stop, or null when it was pressed shut. */
  readonly stop: StopKey | null;
}

/** The namespace a drawing's elements are made in. */
const SVG_NS = 'http://www.w3.org/2000/svg' as const;

/** The bends between a stop and its loop on a narrow screen: out to the steps, and back from them. */
const BENDS: Readonly<Record<'back' | 'out', string>> = { back: 'M7 0 C10 28 44 22 44 52', out: 'M12 0 C30 24 88 12 88 52' };

/**
 * What a press on a stop does, in words.
 *
 * @param stop - The stop.
 * @param open - Whether its loop is open.
 * @returns The words.
 */
function stopTitle_render(stop: RouteStop, open: boolean): string {
  if (stop.key === 'size') return 'opens SIZE';
  if (stop.key === 'open') return stop.state === 'done' ? 'OPEN CHRIS is on the card below' : 'ChRIS opens here once it is deployed';
  if (stop.steps.length === 0) return 'its steps were not reported';
  return `${open ? 'hides' : 'shows'} the ${String(stop.steps.length)} step${stop.steps.length === 1 ? '' : 's'} inside ${stop.label}`;
}

/**
 * The route map of the TD controller.
 *
 * @example
 * ```ts
 * private readonly map: TdRouteMap = new TdRouteMap(this.face);
 * ```
 */
export class TdRouteMap {
  /** The stop the operator pressed, and the cluster it was pressed on; null while the map chooses. A null stop was pressed shut: no loop is open. */
  private pressed: PressedStop | null = null;

  /** The step last brought into sight: a redraw at the same step leaves the body where the operator scrolled it. */
  private revealed: string = '';

  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: TdFace) {}

  /**
   * The stop whose loop is open: the one pressed, else the one the domain is at.
   *
   * @param cluster - The cluster, or null while a new one is sized.
   * @param stops - Its route.
   * @returns The stop, or null when no loop is open.
   */
  private open_get(cluster: ClusterSummary | null, stops: ReadonlyArray<RouteStop>): StopKey | null {
    if (this.pressed !== null && this.pressed.cluster === this.face.current) return this.pressed.stop;
    return VIEWS_OPEN.has(this.face.view) ? routeOpen_pick(cluster, stops) : null;
  }

  /**
   * The steps inside the open stop, for the view that draws them as tiles.
   *
   * @param cluster - The cluster.
   * @returns The open stop, or null when no loop is open.
   *
   * @example
   * ```ts
   * this.face.map.stopOpen_get(cluster)?.steps.length; // 8
   * ```
   */
  public stopOpen_get(cluster: ClusterSummary): RouteStop | null {
    const stops: RouteStop[] = route_build(cluster, this.face.heard_get(cluster));
    const open: StopKey | null = this.open_get(cluster, stops);
    return stops.find((stop: RouteStop): boolean => stop.key === open) ?? null;
  }

  /**
   * The map; what comes next is drawn with it, in its own place over the log.
   *
   * @param cluster - The cluster, or null while a new one is sized.
   * @returns The map, for the head of the body.
   *
   * @example
   * ```ts
   * body.append(this.map.map_make(cluster));
   * ```
   */
  public map_make(cluster: ClusterSummary | null): HTMLElement {
    const stops: RouteStop[] = route_build(cluster, cluster === null ? undefined : this.face.heard_get(cluster));
    const open: StopKey | null = this.open_get(cluster, stops);
    const box: HTMLElement = el('div', 'tdc-route');
    const line: HTMLElement = el('div', 'tdc-route-line');
    line.setAttribute('role', 'group');
    line.setAttribute('aria-label', 'The route: from its sizes to an open ChRIS');
    stops.forEach((stop: RouteStop, index: number): void => {
      line.append(this.stop_make(cluster, stops, index, stop.key === open));
      if (stop.key === open && stop.steps.length > 0) line.append(this.loop_make(stop, (index + 0.5) / stops.length));
    });
    box.append(line);
    this.next_draw(cluster);
    return box;
  }

  /**
   * One stop: its name, how far it has come, and its mark on the line, lit as far as the domain has come.
   *
   * @param cluster - The cluster, or null while a new one is sized.
   * @param stops - The route.
   * @param index - Which stop.
   * @param open - Whether its loop is open.
   * @returns The stop, a button.
   */
  private stop_make(cluster: ClusterSummary | null, stops: ReadonlyArray<RouteStop>, index: number, open: boolean): HTMLElement {
    const stop: RouteStop = stops[index] as RouteStop;
    const lit_is = (at: number): boolean => stops[at]?.state === 'done' && REACHED.has(stops[at + 1]?.state ?? '');
    const node: HTMLButtonElement = el('button', `tdc-stop tdc-stop-${stop.state === 'running' ? 'here' : stop.state}${lit_is(index - 1) ? ' tdc-lit-in' : ''}${lit_is(index) ? ' tdc-lit-out' : ''}`);
    node.type = 'button';
    node.dataset['stop'] = stop.key;
    node.style.gridColumn = String(index + 1);
    const words: HTMLElement = el('span', 'tdc-stop-words');
    words.append(el('span', 'tdc-stop-name', stop.label), this.stopSaid_make(stop));
    node.append(words, el('span', 'tdc-stop-mark alive-dot'));
    if (stop.steps.length > 0) node.setAttribute('aria-expanded', open ? 'true' : 'false');
    // A stop with steps opens its loop, SIZE opens its view, and OPEN CHRIS is pressed on the card once there is an address.
    node.disabled = stop.steps.length === 0 && stop.key !== 'size';
    node.title = stopTitle_render(stop, open);
    node.addEventListener('click', (): void => {
      this.face.hooks.voice.pill(stop.label);
      if (stop.key === 'size') { this.face.view_show('size'); return; }
      if (cluster === null) return;
      this.pressed = { cluster: this.face.current, stop: open ? null : stop.key };
      this.face.screen_draw();
    });
    return node;
  }

  /**
   * The words under a stop's name; for a stop under way, the activity mark's: they breathe, with the step's clock ticking.
   *
   * @param stop - The stop.
   * @returns The words.
   */
  private stopSaid_make(stop: RouteStop): HTMLElement {
    const running: StepLook | undefined = stop.steps.find((look: StepLook): boolean => look.tone === 'running');
    if (running === undefined) return el('span', 'tdc-stop-said', stop.said);
    return aliveTile_make(stepLook_derive(running), stop.said, { tag: 'span', className: 'tdc-stop-said tdc-stop-alive', key: running.cluster, parts: { name: 'tdc-stop-count', line: 'tdc-stop-clock' } });
  }

  /**
   * The loop under a stop: the line leaves it, runs through its steps and comes back, lit as far as they are done.
   *
   * @param stop - The stop.
   * @param at - Where the stop stands along the line, as a fraction of it.
   * @returns The loop.
   */
  private loop_make(stop: RouteStop, at: number): HTMLElement {
    const loop: HTMLElement = el('div', `tdc-loop${stop.steps.some((look: StepLook): boolean => REACHED.has(look.tone)) ? ' tdc-loop-out' : ''}${stop.state === 'done' ? ' tdc-loop-back' : ''}`);
    loop.style.setProperty('--stop-at', `${String(at * 100)}%`);
    // The line itself: out of the stop, round to the first step, and from the last one back. Drawn, never read.
    for (const part of ['out-bend', 'out-rail', 'out-end', 'back-bend', 'back-rail', 'back-end']) {
      const piece: HTMLElement = el('i', `tdc-rail tdc-rail-${part}`);
      piece.setAttribute('aria-hidden', 'true');
      loop.append(piece);
    }
    loop.append(this.bends_make());
    // Few steps leave room under the running one for what it is doing; a build's eight do not.
    const steps: HTMLElement = el('ol', `tdc-loop-steps${stop.steps.length <= LOOP_ROOMY ? ' tdc-loop-roomy' : ''}`);
    stop.steps.forEach((look: StepLook, index: number): void => { steps.append(this.step_make(stop.steps, index)); });
    loop.append(steps);
    return loop;
  }

  /**
   * The two bends between the stop and its loop on a narrow screen.
   *
   * @returns The drawing.
   */
  private bends_make(): SVGElement {
    const svg: SVGElement = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 92 52');
    svg.setAttribute('class', 'tdc-bends');
    svg.setAttribute('aria-hidden', 'true');
    for (const way of ['back', 'out'] as const) {
      const path: SVGElement = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('class', `tdc-bend-${way}`);
      path.setAttribute('d', BENDS[way]);
      svg.append(path);
    }
    return svg;
  }

  /**
   * One step on the loop: its mark, its name, and its word, or its clock while it runs. A press opens PROGRESS, where its log is.
   *
   * @param steps - The stop's steps.
   * @param index - Which step.
   * @returns The step.
   */
  private step_make(steps: ReadonlyArray<StepLook>, index: number): HTMLElement {
    const look: StepLook = steps[index] as StepLook;
    const reached_is = (at: number): boolean => REACHED.has(steps[at]?.tone ?? '');
    const node: HTMLElement = el('li', `tdc-loop-step tdc-loop-${look.tone === 'running' ? 'here' : look.tone}${reached_is(index) ? ' tdc-lit-in' : ''}${look.tone === 'done' && (index === steps.length - 1 || reached_is(index + 1)) ? ' tdc-lit-out' : ''}`);
    const face: HTMLElement = aliveTile_make(stepLook_derive(look), look.name, {
      tag: 'button', className: `tdc-loop-press${look.billFrom ? ' tdc-loop-bills' : ''}`, how: look.tone === 'later' || look.tone === 'running' ? look.note : '', key: look.cluster,
      parts: { name: 'tdc-loop-name', detail: 'tdc-loop-what', line: 'tdc-loop-word' },
    });
    face.title = look.note;
    face.prepend(el('span', 'tdc-stop-mark alive-dot'));
    if (look.billFrom) face.append(el('span', 'tdc-loop-bill', '$ STARTS HERE'));
    face.addEventListener('click', (): void => { this.face.hooks.voice.pill(look.name); this.face.view_show('build'); });
    node.append(face);
    return node;
  }

  /**
   * The card over the log: what stands, what is missing, and the one act that comes next, with the line it sends.
   *
   * @param cluster - The cluster, or null while a new one is sized.
   * @returns The card, or null where the view has its own act or a task runs.
   */
  private next_make(cluster: ClusterSummary | null): HTMLElement | null {
    if (cluster === null || !VIEWS_OPEN.has(this.face.view)) return null;
    const refusal: string | null = this.face.chris.refusal_get(cluster);
    const next: RouteNext | null = routeNext_derive(cluster, this.face.chris.line_get(cluster));
    // CHRIS lists the users and opens ChRIS itself once it is up: the card stands there only for a deploy still owed.
    if (next === null || (next.users && next.line === null && this.face.view === 'chris')) return null;
    const card: HTMLElement = el('div', `tdc-next tdc-next-${next.word.toLowerCase()}`);
    const words: HTMLElement = el('div', 'tdc-next-words');
    const held: boolean = next.settings && refusal !== null;
    words.append(el('span', 'tdc-next-said', held ? refusal ?? next.said : next.said));
    if (next.line !== null && !held) words.append(el('code', 'tdc-next-line', next.line));
    card.append(el('span', 'tdc-next-word', next.word), words, this.acts_make(cluster, next, held));
    return card;
  }

  /**
   * The card's buttons: CHRIS's own view where it has something to set or to add, then the act.
   *
   * @param cluster - The cluster.
   * @param next - The act.
   * @param held - Whether the settings hold the act back.
   * @returns The buttons, in one row.
   */
  private acts_make(cluster: ClusterSummary, next: RouteNext, held: boolean): HTMLElement {
    const acts: HTMLElement = el('div', 'tdc-next-acts');
    if (next.settings && this.face.view !== 'chris') acts.append(this.viewPill_make('CHANGE SETTINGS', 'chris', 'quiet', 'opens CHRIS, where its name, address and certificate are set'));
    if (next.users && this.face.view !== 'chris') acts.append(this.viewPill_make('ADD USERS', 'chris', 'quiet', 'opens CHRIS, where its users are listed and added'));
    const act: HTMLElement | null = this.act_make(cluster, next);
    if (act instanceof HTMLButtonElement && held) act.disabled = true;
    if (act !== null) acts.append(act);
    return acts;
  }

  /**
   * The act's button: it sends its line, opens its view, or opens ChRIS's address in a tab of its own.
   *
   * @param cluster - The cluster.
   * @param next - The act.
   * @returns The button, or null when nothing is owed.
   */
  private act_make(cluster: ClusterSummary, next: RouteNext): HTMLElement | null {
    if (next.label === null) return null;
    if (next.href !== null) {
      const link: HTMLAnchorElement = el('a', 'tdc-pill tdc-pill-plain tdc-next-act', next.label);
      link.href = next.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.addEventListener('click', (): void => { this.face.hooks.voice.pill('OPEN CHRIS'); });
      return link;
    }
    if (next.view !== null) return this.viewPill_make(next.label, next.view, 'bill', `opens SIZE with ${cluster.name} as it was: change anything there, then BUILD`);
    const line: string = next.line ?? '';
    const verb: string = line.startsWith('cluster build') ? 'build' : line.startsWith('cluster verify') ? 'verify' : 'chris';
    // loop: td-build, td-verify, td-chris-deploy
    const pill: HTMLButtonElement = this.face.linePill_make(next.label, line, verb === 'verify' ? 'plain' : 'bill', cluster.refused?.[verb] ?? undefined);
    pill.classList.add('tdc-next-act');
    return pill;
  }

  /**
   * A pill that opens a view.
   *
   * @param label - Its word.
   * @param view - The view.
   * @param tone - How it is drawn.
   * @param title - What it opens, in words.
   * @returns The pill.
   */
  private viewPill_make(label: string, view: ControllerView, tone: 'quiet' | 'bill', title: string): HTMLButtonElement {
    const pill: HTMLButtonElement = el('button', `tdc-pill tdc-pill-${tone}${tone === 'bill' ? ' tdc-next-act' : ''}`, label);
    pill.type = 'button';
    pill.title = title;
    pill.addEventListener('click', (): void => { this.face.hooks.voice.pill(label); this.face.view_show(view); });
    return pill;
  }

  /**
   * Brings the step under way into sight, else the stop that failed or comes next, once for each it comes to.
   *
   * @example
   * ```ts
   * this.map.step_reveal();
   * ```
   */
  public step_reveal(): void {
    const step: HTMLElement | null = this.face.parts.body.querySelector<HTMLElement>('.tdc-loop-here, .tdc-loop-asking') ?? this.face.parts.body.querySelector<HTMLElement>('.tdc-stop-failed, .tdc-stop-next');
    const name: string = step === null ? '' : `${this.face.current} ${this.face.view} ${step.querySelector('.tdc-loop-name, .tdc-stop-name')?.textContent ?? ''}`;
    if (name === this.revealed) return;
    this.revealed = name;
    // A page with no layout (a test's) has nothing to scroll.
    if (step !== null && 'scrollIntoView' in step) step.scrollIntoView({ block: 'nearest' });
  }

  /**
   * Draws the card again alone, as a setting is typed: the field under the hand keeps its focus.
   *
   * @example
   * ```ts
   * input.addEventListener('input', (): void => { this.face.map.next_refresh(); });
   * ```
   */
  public next_refresh(): void {
    this.next_draw(this.face.cluster_get());
  }

  /**
   * Draws the card in its place, or empties the place where nothing is to be said.
   *
   * @param cluster - The cluster, or null while a new one is sized.
   */
  private next_draw(cluster: ClusterSummary | null): void {
    const next: HTMLElement | null = this.next_make(cluster);
    this.face.parts.dock.replaceChildren(...(next === null ? [] : [next]));
  }
}
