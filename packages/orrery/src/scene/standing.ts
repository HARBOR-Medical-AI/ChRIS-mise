/**
 * @file Whether a scene's canvas can be drawn on, and what is done when the browser takes that away.
 *
 * A browser drops a WebGL context when its graphics process restarts, when a
 * laptop wakes, or when a page asks for one context too many. The canvas is
 * then a blank with the browser's broken-picture mark on it, and stays so
 * unless the browser gives the context back. So a lost canvas is hidden, the
 * browser is given a moment to restore it, and then the scene is asked for a
 * new one. A new canvas lost again at once is not asked for a third time: the
 * scene says it cannot be drawn, and the person decides.
 *
 * Key components:
 * - CanvasStanding: one scene's canvas, watched.
 *
 * Typical usage:
 * ```ts
 * const standing: CanvasStanding = new CanvasStanding(canvas, { canvas_make, standing_say });
 * standing.standing_dispose();
 * ```
 *
 * Dependencies: a canvas that says `webglcontextlost` and `webglcontextrestored`.
 *
 * @module
 */

/** How long the browser has to give a lost context back before a new canvas is made. */
export const RESTORE_WAIT_MS: number = 1500;

/** A canvas lost this soon after it was made is not replaced again unasked. */
export const RENEW_REST_MS: number = 30_000;

/** What a scene's canvas can be: drawn on, lost with a redraw on its way, or lost for good until asked. */
export type SceneStanding = 'drawn' | 'lost' | 'failed';

/** A canvas, as much of it as watching it needs. */
export type WatchedCanvas = Pick<HTMLCanvasElement, 'addEventListener' | 'removeEventListener' | 'style'>;

/**
 * The scene's side of a lost canvas.
 *
 * @example
 * ```ts
 * const ports: StandingPorts = { canvas_make: (): WatchedCanvas => canvas, standing_say: (): void => undefined };
 * ```
 */
export interface StandingPorts {
  /** Puts a new canvas in place of the lost one; throws when the browser gives none. */
  canvas_make: () => WatchedCanvas;
  /** Told each time the standing changes. */
  standing_say: (standing: SceneStanding) => void;
  /** Wall-clock milliseconds; `Date.now` unless a test drives time. */
  clock_read?: () => number;
}

/**
 * One scene's canvas, watched for the loss of its context.
 *
 * @example
 * ```ts
 * const standing: CanvasStanding = new CanvasStanding(canvas, ports);
 * ```
 */
export class CanvasStanding {
  private standing: SceneStanding = 'drawn';
  private timer: ReturnType<typeof setTimeout> | null = null;
  private renewedAt: number = Number.NEGATIVE_INFINITY;
  private readonly clock: () => number;

  /**
   * @param canvas - The canvas the scene draws on now.
   * @param ports - The scene's side.
   */
  constructor(private canvas: WatchedCanvas, private readonly ports: StandingPorts) {
    this.clock = ports.clock_read ?? Date.now;
    this.canvas_watch();
  }

  /**
   * Whether the canvas can be drawn on.
   *
   * @returns The standing now.
   *
   * @example
   * ```ts
   * if (standing.standing_get() !== 'drawn') return;
   * ```
   */
  public standing_get(): SceneStanding {
    return this.standing;
  }

  /**
   * Makes a new canvas now: the person asked. Nothing while the canvas can be drawn on.
   *
   * @example
   * ```ts
   * standing.canvas_renew();
   * ```
   */
  public canvas_renew(): void {
    if (this.standing === 'drawn') return;
    this.timer_clear();
    this.canvas_unwatch();
    this.renewedAt = this.clock();
    try {
      this.canvas = this.ports.canvas_make();
    } catch {
      this.standing_set('failed');
      return;
    }
    this.canvas_watch();
    this.standing_set('drawn');
  }

  /**
   * Stops watching: the scene is done, and lets its context go itself.
   *
   * @example
   * ```ts
   * standing.standing_dispose();
   * ```
   */
  public standing_dispose(): void {
    this.timer_clear();
    this.canvas_unwatch();
  }

  /** The context is gone: the canvas is hidden, and the browser has a moment to give it back. */
  private readonly lost_hear: () => void = (): void => {
    this.timer_clear();
    this.canvas.style.visibility = 'hidden';
    this.standing_set('lost');
    this.timer = setTimeout((): void => {
      this.timer = null;
      if (this.clock() - this.renewedAt < RENEW_REST_MS) this.standing_set('failed');
      else this.canvas_renew();
    }, RESTORE_WAIT_MS);
  };

  /** The browser gave the context back: the renderer has set itself up again, and the next frame draws. */
  private readonly restored_hear: () => void = (): void => {
    this.timer_clear();
    this.canvas.style.visibility = '';
    this.standing_set('drawn');
  };

  /** Hears the canvas. */
  private canvas_watch(): void {
    this.canvas.addEventListener('webglcontextlost', this.lost_hear);
    this.canvas.addEventListener('webglcontextrestored', this.restored_hear);
  }

  /** Stops hearing the canvas. */
  private canvas_unwatch(): void {
    this.canvas.removeEventListener('webglcontextlost', this.lost_hear);
    this.canvas.removeEventListener('webglcontextrestored', this.restored_hear);
  }

  /** Takes back the wait for the browser. */
  private timer_clear(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /**
   * Keeps the standing and says it when it changed.
   *
   * @param standing - The standing now.
   */
  private standing_set(standing: SceneStanding): void {
    if (standing === this.standing) return;
    this.standing = standing;
    this.ports.standing_say(standing);
  }
}
