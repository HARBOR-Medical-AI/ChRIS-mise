/**
 * @file The activity mark: the one way a busy thing is drawn on the page.
 *
 * Every form (a tile, a row, a pill, a value, an inline text, a bar) puts the
 * same three facts on one element: `data-alive="<state>"`, `data-alive-since`
 * (when it began, while it is live) and `data-alive-heard` (when the surface
 * last heard of it). The stylesheet (`alive.css`) chooses the motion from
 * `data-alive`; script never adds an animation class. One page clock moves
 * every mark's clock each second and turns a mark not heard for the threshold
 * stale in place, so a screen keeps no timer of its own for either.
 *
 * Key components:
 * - `aliveTile_make`, `aliveRow_make`, `alivePill_make`, `aliveValue_make`, `aliveText_make`, `aliveBar_make`: the forms.
 * - `aliveSeat_set`: a rail's seat, breathing while its work goes on.
 * - `aliveState_set`: a mark moved to a new look in place (a terminal word drawn the moment it arrives).
 * - `aliveClock`, `aliveClock_subscribe`: the page's one clock, and a surface's logic on its tick.
 * - `aliveHeard_mark`, `aliveHeard_get`: when each piece of work was last heard, by key.
 *
 * Typical usage:
 * ```ts
 * const look: ActivityLook = activity_derive(activity, Date.now(), { running: 'REMOVING' });
 * strip.append(aliveRow_make(look, 'the stack\'s resources', { hue: '--tdc-destroy' }));
 * ```
 *
 * Dependencies: `@fnndsc/menu`'s activity contract (the words, the clock text,
 * the stale rule); a DOM.
 */
import { ACTIVITY_WORDS, activity_isStale, age_text, elapsed_text, type ActivityLook, type ActivityState } from '@fnndsc/menu';

/** The page clock's period: once a second. */
const ALIVE_TICK_MS: number = 1000;

/** The states a mark's clock moves in. */
const TICKING: ReadonlySet<string> = new Set(['running', 'waiting', 'retrying', 'stale']);

/**
 * How a form is made, beyond its look.
 *
 * @example
 * ```ts
 * const options: AliveOptions = { tag: 'button', className: 'tdc-step', hue: '--tdc-destroy' };
 * ```
 */
export interface AliveOptions {
  /** The element: a `div` unless said (a tile that opens something is a `button`). */
  readonly tag?: 'div' | 'span' | 'button';
  /** The surface's own classes beside the mark's. */
  readonly className?: string;
  /** The custom property whose colour the fill breathes to (`--tdc-destroy`); the frame's orange when absent. */
  readonly hue?: string;
  /** A row's or tile's line when nothing is said it waits on: how it goes. */
  readonly how?: string;
  /** Whether the wall-clock time is said between the word and the clock (`GONE · 15:06 UTC · TOOK 4 s`). */
  readonly at?: boolean;
  /** The word the mark reads once not heard for the threshold, when the surface names its own. */
  readonly staleWord?: string;
  /** For a pill or text: what the work is (`HOSTS`), said after the word. */
  readonly what?: string;
  /** What the work is heard by (a cluster's name): the page clock reads `aliveHeard_get(key)` as well as the time the mark was drawn, so output that arrives between draws keeps it fresh. */
  readonly key?: string;
  /** The surface's own classes on the mark's parts, so its stylesheet lays them out as before. */
  readonly parts?: Readonly<Partial<Record<AlivePart, string>>>;
}

/** The parts of a tile or a row: its name, its wait or how, and its word with the clock. */
export type AlivePart = 'name' | 'detail' | 'line';

/**
 * Puts the surface's own classes on a mark's parts.
 *
 * @param node - The mark.
 * @param options - How it is made.
 */
function parts_name(node: HTMLElement, options: AliveOptions): void {
  for (const [part, className] of Object.entries(options.parts ?? {})) {
    const found: Element | null = node.querySelector(`:scope > .alive-${part}`);
    if (found !== null && className !== '') found.classList.add(...className.split(' '));
  }
}

/**
 * Puts the three facts on a mark, and its hue.
 *
 * @param node - The mark.
 * @param look - What is drawn.
 * @param options - How it is made.
 */
function aliveFacts_set(node: HTMLElement, look: ActivityLook, options: AliveOptions): void {
  node.dataset['alive'] = look.state;
  node.dataset['aliveHeard'] = String(look.heardAt);
  if (look.since !== null) node.dataset['aliveSince'] = look.since;
  else delete node.dataset['aliveSince'];
  if (look.followed) node.dataset['aliveFollowed'] = 'yes';
  else delete node.dataset['aliveFollowed'];
  if (options.staleWord !== undefined) node.dataset['aliveStaleWord'] = options.staleWord;
  if (options.key !== undefined) node.dataset['aliveKey'] = options.key;
  if (options.hue !== undefined) node.style.setProperty('--alive-hue', `var(${options.hue})`);
  // A bar with no count paces; one with a count fills.
  if (node.classList.contains('alive-bar')) node.dataset['alivePace'] = look.fraction === null && look.breathes ? 'yes' : 'no';
}

/**
 * A span with a class and its text.
 *
 * @param className - Its class.
 * @param text - Its text, or null for none.
 * @returns The span.
 */
function part_make(className: string, text: string | null): HTMLElement {
  const span: HTMLElement = document.createElement('span');
  span.className = className;
  span.textContent = text ?? '';
  return span;
}

/**
 * The mark's root.
 *
 * @param form - Its form (`tile`, `row`, …).
 * @param look - What is drawn.
 * @param options - How it is made.
 * @returns The element, its facts on it, the page clock running.
 */
function root_make(form: string, look: ActivityLook, options: AliveOptions): HTMLElement {
  const node: HTMLElement = document.createElement(options.tag ?? 'div');
  node.className = `alive alive-${form}${options.className !== undefined && options.className !== '' ? ` ${options.className}` : ''}`;
  if (node instanceof HTMLButtonElement) node.type = 'button';
  aliveFacts_set(node, look, options);
  aliveClock.clock_start();
  return node;
}

/**
 * The word and its clock, as one line (`RUNNING · 3:12`, `GONE · 15:06 UTC · TOOK 4 s`); the separators are the stylesheet's.
 *
 * @param look - What is drawn.
 * @param at - Whether the wall-clock time is said.
 * @returns The line.
 */
function line_make(look: ActivityLook, at: boolean): HTMLElement {
  const line: HTMLElement = part_make('alive-line', null);
  line.append(part_make('alive-word', look.word));
  if (at) line.append(part_make('alive-at', look.at));
  line.append(part_make('alive-clock', look.clock));
  return line;
}

/**
 * What the mark says in words, for assistive technology.
 *
 * @param name - What the work is.
 * @param look - What is drawn.
 * @returns `destroy, REMOVING, 2:14, Resource Manager destroy job in progress`.
 */
function label_derive(name: string, look: ActivityLook): string {
  return [name, look.word, look.at, look.clock, look.detail].filter((part: string | null): part is string => part !== null && part !== '').join(', ');
}

/**
 * A tile: its name, what it waits on (or how it goes), and its word and clock.
 *
 * @param look - What is drawn.
 * @param name - What the work is.
 * @param options - How it is made.
 * @returns The tile.
 *
 * @example
 * ```ts
 * grid.append(aliveTile_make(look, 'hosts', { tag: 'button', className: 'tdc-step' }));
 * ```
 */
export function aliveTile_make(look: ActivityLook, name: string, options: AliveOptions = {}): HTMLElement {
  const tile: HTMLElement = root_make('tile', look, options);
  tile.setAttribute('aria-label', label_derive(name, look));
  tile.append(part_make('alive-name', name), part_make('alive-detail', look.detail ?? options.how ?? ''), line_make(look, options.at === true));
  parts_name(tile, options);
  return tile;
}

/**
 * A row: its name, what it waits on while live (else how it goes), and its word and clock at the right.
 *
 * @param look - What is drawn.
 * @param name - What the work is.
 * @param options - How it is made.
 * @returns The row.
 *
 * @example
 * ```ts
 * strip.append(aliveRow_make(look, 'the stack\'s resources', { hue: '--tdc-destroy', how: 'a destroy job', at: true }));
 * ```
 */
export function aliveRow_make(look: ActivityLook, name: string, options: AliveOptions = {}): HTMLElement {
  const row: HTMLElement = root_make('row', look, options);
  row.setAttribute('aria-label', label_derive(name, look));
  row.title = look.detail ?? options.how ?? '';
  row.append(part_make('alive-name', name), part_make('alive-detail', look.detail ?? options.how ?? ''), line_make(look, options.at === true));
  parts_name(row, options);
  return row;
}

/**
 * A pill that opens running work: its label, the word, what runs, how far when counted, and the clock
 * (`BUILD · RUNNING · ISO · 210 OF 1,100 MB · 3:12`).
 *
 * @param look - What is drawn.
 * @param label - The pill's own word.
 * @param options - How it is made (`what`: what runs).
 * @returns The pill, a button.
 *
 * @example
 * ```ts
 * commands.append(alivePill_make(look, 'BUILD', { what: 'HOSTS', className: 'tdc-pill tdc-pill-bill' }));
 * ```
 */
export function alivePill_make(look: ActivityLook, label: string, options: AliveOptions = {}): HTMLElement {
  const pill: HTMLElement = root_make('pill', look, { ...options, tag: 'button' });
  pill.setAttribute('aria-label', label_derive(label, look));
  const word: HTMLElement = part_make('alive-word', look.word);
  pill.append(part_make('alive-label', label), word);
  if (options.what !== undefined) pill.append(part_make('alive-what', options.what));
  pill.append(part_make('alive-count', look.count === null ? null : look.count.toUpperCase()));
  pill.append(part_make('alive-clock', look.clock));
  return pill;
}

/**
 * A value in a label and value grid: the word and the clock, with what it waits on beneath.
 *
 * @param look - What is drawn.
 * @param options - How it is made (`at`: the wall-clock time first).
 * @returns The value.
 *
 * @example
 * ```ts
 * pairs.append(label, aliveValue_make(look, { at: true, className: 'tdc-pair-value' }));
 * ```
 */
export function aliveValue_make(look: ActivityLook, options: AliveOptions = {}): HTMLElement {
  const value: HTMLElement = root_make('value', look, { ...options, tag: options.tag ?? 'span' });
  value.append(line_make(look, options.at === true));
  if (options.what !== undefined) value.querySelector('.alive-word')?.after(part_make('alive-what', options.what));
  value.append(part_make('alive-detail', look.detail));
  return value;
}

/**
 * An inline text: a mark, the word, the clock and the wait in one span (`▸ RUNNING 3:12 · waiting for the lane`).
 *
 * @param look - What is drawn.
 * @param options - How it is made.
 * @returns The span.
 *
 * @example
 * ```ts
 * bar.append(aliveText_make(look));
 * ```
 */
export function aliveText_make(look: ActivityLook, options: AliveOptions = {}): HTMLElement {
  const text: HTMLElement = root_make('text', look, { ...options, tag: 'span' });
  text.append(part_make('alive-mark', '▸'), line_make(look, options.at === true), part_make('alive-detail', look.detail));
  return text;
}

/**
 * A bar: filled as far as counted, or a pace when it cannot be counted.
 *
 * @param look - What is drawn.
 * @param options - How it is made.
 * @returns The bar.
 *
 * @example
 * ```ts
 * row.append(aliveBar_make(look));
 * ```
 */
export function aliveBar_make(look: ActivityLook, options: AliveOptions = {}): HTMLElement {
  const bar: HTMLElement = document.createElement('div');
  bar.className = `alive alive-bar${options.className !== undefined && options.className !== '' ? ` ${options.className}` : ''}`;
  aliveFacts_set(bar, look, options);
  aliveClock.clock_start();
  bar.setAttribute('role', 'progressbar');
  const fill: HTMLElement = part_make('alive-fill', null);
  if (look.fraction !== null) {
    fill.style.width = `${String(Math.round(look.fraction * 100))}%`;
    bar.setAttribute('aria-valuenow', String(Math.round(look.fraction * 100)));
  }
  bar.append(fill);
  return bar;
}

/**
 * Moves a mark to a new look in place, without a redraw: its state, word,
 * clock, wait and fill. Work that ends lands with a flash, once.
 *
 * @param node - A mark any form made.
 * @param look - What is drawn now.
 *
 * @example
 * ```ts
 * aliveState_set(row, activity_derive({ ...activity, state: 'done', endedAt }, Date.now(), { done: 'REMOVED' }));
 * ```
 */
export function aliveState_set(node: HTMLElement, look: ActivityLook): void {
  const was: string | undefined = node.dataset['alive'];
  aliveFacts_set(node, look, {});
  const ended: boolean = look.state === 'done' || look.state === 'failed';
  if (ended && was !== undefined && TICKING.has(was)) node.dataset['aliveLand'] = 'yes';
  else delete node.dataset['aliveLand'];
  const part_write = (selector: string, value: string | null): void => { const part: Element | null = node.querySelector(selector); if (part !== null) part.textContent = value ?? ''; };
  part_write('.alive-word', look.word);
  part_write('.alive-clock', look.clock);
  part_write('.alive-at', look.at);
  part_write('.alive-count', look.count === null ? null : look.count.toUpperCase());
  if (look.detail !== null) part_write('.alive-detail', look.detail);
  const fill: HTMLElement | null = node.querySelector('.alive-fill');
  if (fill !== null) fill.style.width = look.fraction === null ? '' : `${String(Math.round(look.fraction * 100))}%`;
}

/**
 * Makes a rail's seat breathe while its work goes on, and stand still when it
 * does not. The seat keeps its own word, shape and colour: nothing is added to it.
 *
 * @param seat - The seat, a button of the rail.
 * @param look - What its work is doing now, or null for none.
 * @param key - What the work is heard by.
 *
 * @example
 * ```ts
 * aliveSeat_set(seat, running ? look : null, 'script');
 * ```
 */
export function aliveSeat_set(seat: HTMLElement, look: ActivityLook | null, key: string): void {
  seat.classList.toggle('alive', look !== null);
  seat.classList.toggle('alive-pill', look !== null);
  if (look !== null) {
    aliveFacts_set(seat, look, { key });
    aliveClock.clock_start();
    return;
  }
  for (const fact of ['alive', 'alive-heard', 'alive-since', 'alive-followed', 'alive-key']) seat.removeAttribute(`data-${fact}`);
}

/**
 * Moves one mark's clock, and turns it stale in place when it has not been heard for the threshold.
 *
 * @param node - The mark.
 * @param now - The time now, epoch milliseconds.
 * @returns Whether the mark still ticks.
 */
function mark_tick(node: HTMLElement, now: number): boolean {
  const state: string = node.dataset['alive'] ?? '';
  if (!TICKING.has(state)) return false;
  const key: string | undefined = node.dataset['aliveKey'];
  const heard: number = Math.max(Number(node.dataset['aliveHeard'] ?? '0'), key === undefined ? 0 : aliveHeard_get(key));
  const followed: boolean = node.dataset['aliveFollowed'] === 'yes';
  const said: ActivityState = state === 'stale' ? 'running' : state as ActivityState;
  const clock: Element | null = node.querySelector('.alive-clock');
  if (state === 'stale' || activity_isStale(said, heard, followed, now)) {
    if (state !== 'stale') {
      node.dataset['alive'] = 'stale';
      const word: Element | null = node.querySelector('.alive-word');
      if (word !== null) word.textContent = node.dataset['aliveStaleWord'] ?? ACTIVITY_WORDS.stale;
    }
    // Stale, the clock never counts on from when it began: it says how long ago it was last heard.
    if (clock !== null) clock.textContent = age_text(now - heard);
    return true;
  }
  const since: string | undefined = node.dataset['aliveSince'];
  if (clock !== null && since !== undefined) clock.textContent = elapsed_text(now - Date.parse(since));
  return true;
}

/** What runs on the clock's tick, with the time now. */
export type AliveTick = (now: number) => void;

/**
 * The page's one clock: a second hand over every mark on the page, and the
 * surfaces' logic that runs on it. It runs while a mark ticks or a surface
 * subscribes, pauses while the page is hidden, and moves at once on return.
 *
 * @example
 * ```ts
 * aliveClock.clock_tick(); // every mark's clock moved now
 * ```
 */
class AliveClock {
  /** The one timer, or null while stopped. */
  private timer: ReturnType<typeof setInterval> | null = null;
  /** What surfaces run on each tick. */
  private readonly subscribers: Set<AliveTick> = new Set();
  /** Whether the page's visibility is watched yet. */
  private watching: boolean = false;

  /** Whether the clock's timer runs. */
  public get running(): boolean {
    return this.timer !== null;
  }

  /** Starts the timer when it is not running and the page is visible. */
  public clock_start(): void {
    if (typeof document === 'undefined') return;
    if (!this.watching) {
      this.watching = true;
      document.addEventListener('visibilitychange', (): void => { this.visibility_take(); });
    }
    if (this.timer !== null || document.visibilityState === 'hidden') return;
    // timer: the one page clock every mark and subscriber shares.
    this.timer = setInterval((): void => { this.clock_tick(); }, ALIVE_TICK_MS);
  }

  /** Stops the timer. */
  private clock_stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /** The page hidden: the clock pauses; shown again: every mark moves at once and the clock runs on. */
  private visibility_take(): void {
    if (document.visibilityState === 'hidden') { this.clock_stop(); return; }
    this.clock_tick();
    if (this.timer === null && (this.subscribers.size > 0 || this.marks_count() > 0)) this.clock_start();
  }

  /**
   * How many marks on the page tick.
   *
   * @returns The count.
   */
  private marks_count(): number {
    return [...document.querySelectorAll<HTMLElement>('[data-alive-heard]')].filter((node: HTMLElement): boolean => TICKING.has(node.dataset['alive'] ?? '')).length;
  }

  /** One tick: every mark moved, every subscriber run; with neither left, the clock stops. */
  public clock_tick(): void {
    const now: number = Date.now();
    let ticking: number = 0;
    for (const node of document.querySelectorAll<HTMLElement>('[data-alive-heard]')) if (mark_tick(node, now)) ticking++;
    for (const subscriber_run of [...this.subscribers]) subscriber_run(now);
    if (ticking === 0 && this.subscribers.size === 0) this.clock_stop();
  }

  /**
   * Runs a surface's logic on every tick.
   *
   * @param fn - What runs.
   * @returns What stops it.
   */
  public tick_subscribe(fn: AliveTick): () => void {
    this.subscribers.add(fn);
    this.clock_start();
    return (): void => { this.subscribers.delete(fn); };
  }
}

/** The page's one clock. */
export const aliveClock: AliveClock = new AliveClock();

/**
 * Runs a surface's logic on the page clock's tick, instead of a timer of its own.
 *
 * @param fn - What runs, given the time now.
 * @returns What stops it; call it when the surface leaves.
 *
 * @example
 * ```ts
 * const unsubscribe: () => void = aliveClock_subscribe((now: number): void => { reread_maybe(now); });
 * ```
 */
export function aliveClock_subscribe(fn: AliveTick): () => void {
  return aliveClock.tick_subscribe(fn);
}

/** When each piece of work was last heard, by its key (a cluster's name, a task's id). */
const HEARD: Map<string, number> = new Map();

/**
 * Says a piece of work was heard now (a read, an event).
 *
 * @param key - Its key.
 * @param at - When, epoch milliseconds; now when absent.
 *
 * @example
 * ```ts
 * aliveHeard_mark(cluster.name);
 * ```
 */
export function aliveHeard_mark(key: string, at: number = Date.now()): void {
  HEARD.set(key, at);
}

/**
 * When a piece of work was last heard.
 *
 * @param key - Its key.
 * @returns Epoch milliseconds, or 0 when never.
 *
 * @example
 * ```ts
 * const heardAt: number = aliveHeard_get(cluster.name);
 * ```
 */
export function aliveHeard_get(key: string): number {
  return HEARD.get(key) ?? 0;
}
