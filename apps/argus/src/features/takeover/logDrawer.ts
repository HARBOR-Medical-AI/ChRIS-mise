/**
 * @file The log of a screen that takes over, as a drawer: its strip's end opens and shuts it, the strip drags its height.
 *
 * Shut, the log is gone and its strip closes the screen, the frame's lower
 * edge. Whether it is open, and how tall, is the operator's, kept on the
 * device and one for every screen whose log is a drawer. A line that fails
 * while it is shut turns the strip's end red until the log is opened.
 *
 * Key components:
 * - {@link logDrawer_wire}: makes a stage's log a drawer.
 * - {@link logDrawerState_read}: what is kept of it.
 *
 * Typical usage:
 * ```ts
 * const drawer: LogDrawer = logDrawer_wire({ stage, body, log, bar, note, end });
 * drawer.failure_mark();
 * ```
 *
 * Dependencies: a DOM and its local storage.
 *
 * @module
 */

/** The key the drawer is kept under; `argus.` keys go at LOG OUT. */
const LOG_DRAWER_KEY: string = 'argus.takeoverLog';

/** The shortest an open log is, in rem: a line or two and the whole prompt (`takeover.css` holds the same). */
export const LOG_MIN_REM: number = 5.5;

/** What a log dragged to its tallest leaves the screen's body, in rem. */
export const LOG_BODY_KEEP_REM: number = 8;

/** How far an arrow key moves the edge. */
const LOG_KEY_STEP_PX: number = 24;

/**
 * The drawer as it is kept.
 *
 * @example
 * const state: LogDrawerState = { open: true, height: 240 };
 */
export interface LogDrawerState {
  /** Whether the log is open. */
  open: boolean;
  /** Its height in pixels, or null for the screen's own. */
  height: number | null;
}

/**
 * The parts of a stage the drawer moves.
 *
 * @example
 * const parts: LogDrawerParts = { stage, body, log, bar, note, end };
 */
export interface LogDrawerParts {
  /** The stage, which wears the drawer's state. */
  stage: HTMLElement;
  /** The screen's body, which takes what the log leaves. */
  body: HTMLElement;
  /** The log. */
  log: HTMLElement;
  /** The strip's bar: the handle that drags. */
  bar: HTMLElement;
  /** The strip's note. */
  note: HTMLElement;
  /** The strip's end: the control that opens and shuts. */
  end: HTMLButtonElement;
}

/**
 * What a screen does with its drawer.
 *
 * @example
 * const drawer: LogDrawer = logDrawer_wire(parts);
 */
export interface LogDrawer {
  /** A line failed: said on the strip's end while the log is shut. */
  failure_mark: () => void;
}

/** A press on the strip: where it began, how tall the log was, and whether it has moved. */
interface LogGrab {
  /** Where it began, in the window. */
  y: number;
  /** The log's height then. */
  height: number;
  /** Whether it has moved far enough to be a drag. */
  moved: boolean;
}

/**
 * Reads the drawer as it is kept: open at the screen's own height until the operator says otherwise.
 *
 * @returns The state.
 *
 * @example
 * ```ts
 * logDrawerState_read().open; // true on a device that kept nothing
 * ```
 */
export function logDrawerState_read(): LogDrawerState {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(LOG_DRAWER_KEY) ?? 'null');
    if (typeof kept !== 'object' || kept === null) return { open: true, height: null };
    const height: unknown = 'height' in kept ? kept.height : null;
    return { open: !('open' in kept) || kept.open !== false, height: typeof height === 'number' && Number.isFinite(height) ? height : null };
  } catch {
    return { open: true, height: null };
  }
}

/**
 * Keeps the drawer's state on the device.
 *
 * @param state - The state.
 */
function logDrawerState_keep(state: LogDrawerState): void {
  try { window.localStorage.setItem(LOG_DRAWER_KEY, JSON.stringify(state)); } catch { /* a private window keeps nothing */ }
}

/**
 * Makes a stage's log a drawer.
 *
 * @param parts - The stage's parts.
 * @returns What the screen does with it.
 *
 * @example
 * ```ts
 * const drawer: LogDrawer = logDrawer_wire({ stage, body, log, bar, note, end });
 * ```
 */
export function logDrawer_wire(parts: LogDrawerParts): LogDrawer {
  const { stage, body, log, bar, note, end } = parts;
  const state: LogDrawerState = logDrawerState_read();
  const noteOpen: string = note.textContent;

  const state_draw = (): void => {
    stage.dataset['log'] = state.open ? 'open' : 'shut';
    if (state.height !== null) stage.style.setProperty('--takeover-log', `${String(state.height)}px`);
    // Shut, the prompt is off the screen: it takes no key and no focus.
    log.toggleAttribute('inert', !state.open);
    if (state.open) delete stage.dataset['logFailed'];
    note.textContent = state.open ? noteOpen : stage.dataset['logFailed'] === 'yes' ? 'A LINE FAILED' : '';
    end.setAttribute('aria-expanded', state.open ? 'true' : 'false');
    end.setAttribute('aria-label', state.open ? 'shut the log' : 'open the log');
    end.title = state.open ? 'shut the log' : 'open the log';
  };

  // Opens at a height, held between the prompt's room and the body's.
  const height_set = (wanted: number): void => {
    const remPx: number = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const room: number = body.getBoundingClientRect().height + log.getBoundingClientRect().height;
    state.height = Math.round(Math.max(LOG_MIN_REM * remPx, Math.min(wanted, room - LOG_BODY_KEEP_REM * remPx)));
    state.open = true;
    state_draw();
  };

  end.addEventListener('click', (): void => {
    state.open = !state.open;
    state_draw();
    logDrawerState_keep(state);
  });

  bar.tabIndex = 0;
  bar.setAttribute('role', 'separator');
  bar.setAttribute('aria-orientation', 'horizontal');
  bar.setAttribute('aria-label', 'the log\'s height');
  bar.title = 'drag to size the log';
  bar.addEventListener('keydown', (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    height_set(log.getBoundingClientRect().height + (event.key === 'ArrowUp' ? LOG_KEY_STEP_PX : -LOG_KEY_STEP_PX));
    logDrawerState_keep(state);
  });

  // The strip stands over the log, so pulling it up grows the log. A press that does not move changes nothing.
  let grabbed: LogGrab | null = null;
  bar.addEventListener('pointerdown', (event: PointerEvent): void => {
    if (event.button !== 0) return;
    grabbed = { y: event.clientY, height: log.getBoundingClientRect().height, moved: false };
    bar.setPointerCapture(event.pointerId);
  });
  bar.addEventListener('pointermove', (event: PointerEvent): void => {
    if (grabbed === null) return;
    const pulled: number = grabbed.y - event.clientY;
    if (!grabbed.moved && Math.abs(pulled) < 4) return;
    // A shut log is opened by pulling its strip up, never by pushing it down.
    if (!state.open && pulled < 0) return;
    grabbed.moved = true;
    stage.dataset['logDrag'] = 'yes';
    height_set(grabbed.height + pulled);
  });
  const grab_end = (): void => {
    if (grabbed?.moved === true) logDrawerState_keep(state);
    grabbed = null;
    delete stage.dataset['logDrag'];
  };
  bar.addEventListener('pointerup', grab_end);
  bar.addEventListener('pointercancel', grab_end);

  state_draw();
  return {
    failure_mark: (): void => {
      if (state.open) return;
      stage.dataset['logFailed'] = 'yes';
      state_draw();
    },
  };
}
