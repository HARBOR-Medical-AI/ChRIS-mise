/**
 * @file Fetches the images of the series on screen, those the person is most likely to scroll to next first: the
 * active view's, outward from the slice it shows, then the other views'.
 *
 * Key components:
 * - `FillList`: what one view wants fetched.
 * - `next_pick`: the image to fetch next.
 * - `SliceFiller`: keeps a few requests running until every view has all of its own.
 *
 * Typical usage:
 * ```ts
 * filler.lists_set([{ ids, at: 40 }, { ids: others, at: 12 }]);
 * ```
 *
 * Dependencies: whatever loads one image, handed in.
 *
 * @module
 */

/** How many images are on their way at once. A browser opens six connections to a host, and one is left for the slice just scrolled to. */
const FETCHES_AT_ONCE: number = 5;

/** How many times an image is asked for before it is given up. */
const TRIES: number = 3;

/**
 * What one view wants fetched.
 *
 * @example
 * ```ts
 * const list: FillList = { ids: view.ids, at: view.index };
 * ```
 */
export interface FillList {
  /** Its images, in order. */
  ids: ReadonlyArray<string>;
  /** The one on screen. */
  at: number;
}

/**
 * The image to fetch next: the nearest to the one on screen in the first
 * list that still lacks any, the one ahead before the one behind.
 *
 * @param lists - What each view wants, the active view's first.
 * @param taken - Whether an image is here, on its way or given up.
 * @returns The image, or null when nothing is left to fetch.
 *
 * @example
 * ```ts
 * next_pick([{ ids: ['a', 'b', 'c'], at: 1 }], (id) => id === 'b'); // 'c'
 * ```
 */
export function next_pick(lists: ReadonlyArray<FillList>, taken: (id: string) => boolean): string | null {
  for (const list of lists) {
    const free_get = (at: number): string | null => {
      const id: string | undefined = list.ids[at];
      return id === undefined || taken(id) ? null : id;
    };
    for (let off: number = 0; off < list.ids.length; off++) {
      const found: string | null = free_get(list.at + off) ?? free_get(list.at - off);
      if (found !== null) return found;
    }
  }
  return null;
}

/**
 * What the filler asks of its owner.
 *
 * @example
 * ```ts
 * const filler: SliceFiller = new SliceFiller({ load, landed, failed });
 * ```
 */
export interface FillerHooks {
  /** Loads one image. */
  image_load: (id: string) => Promise<unknown>;
  /** Told when an image is here. */
  landing_take: (id: string) => void;
  /** Told when an image was given up, and why. */
  failure_take: (id: string, why: unknown) => void;
}

/**
 * Keeps a few requests running until every view has all of its images.
 *
 * @example
 * ```ts
 * const filler: SliceFiller = new SliceFiller(hooks);
 * ```
 */
export class SliceFiller {
  private lists: ReadonlyArray<FillList> = [];
  private readonly here: Set<string> = new Set();
  private readonly coming: Set<string> = new Set();
  private readonly given: Set<string> = new Set();
  private running: number = 0;
  private stopped: boolean = false;

  /**
   * Makes a filler with nothing to fetch.
   *
   * @param hooks - What it asks of its owner.
   */
  constructor(private readonly hooks: FillerHooks) {}

  /**
   * Says what is wanted now, the active view's list first. What is on its way is let arrive.
   *
   * @param lists - What each view wants.
   *
   * @example
   * ```ts
   * filler.lists_set([{ ids, at: 40 }]);
   * ```
   */
  public lists_set(lists: ReadonlyArray<FillList>): void {
    this.lists = lists;
    while (!this.stopped && this.running < FETCHES_AT_ONCE) {
      const id: string | null = this.next_take();
      if (id === null) return;
      this.running++;
      void this.one_run(id);
    }
  }

  /**
   * Notes an image that arrived another way.
   *
   * @param id - The image.
   *
   * @example
   * ```ts
   * filler.landed_note(imageId);
   * ```
   */
  public landed_note(id: string): void {
    this.here.add(id);
  }

  /**
   * How many of some images are here.
   *
   * @param ids - The images.
   * @returns How many.
   *
   * @example
   * ```ts
   * const share: number = filler.here_count(view.ids) / view.ids.length;
   * ```
   */
  public here_count(ids: ReadonlyArray<string>): number {
    return ids.filter((id: string): boolean => this.here.has(id)).length;
  }

  /**
   * How many of some images were given up.
   *
   * @param ids - The images.
   * @returns How many.
   *
   * @example
   * ```ts
   * if (filler.given_count(view.ids) > 0) view.fault_say();
   * ```
   */
  public given_count(ids: ReadonlyArray<string>): number {
    return ids.filter((id: string): boolean => this.given.has(id)).length;
  }

  /**
   * Fetches no more.
   *
   * @example
   * ```ts
   * filler.stop();
   * ```
   */
  public filler_stop(): void {
    this.stopped = true;
    this.lists = [];
  }

  /**
   * Takes the next image wanted.
   *
   * @returns The image, now on its way, or null.
   */
  private next_take(): string | null {
    const id: string | null = this.stopped ? null : next_pick(this.lists, (one: string): boolean => this.here.has(one) || this.coming.has(one) || this.given.has(one));
    if (id !== null) this.coming.add(id);
    return id;
  }

  /**
   * Fetches one image, then the next wanted, until nothing is.
   *
   * @param first - The image to begin with.
   */
  private async one_run(first: string): Promise<void> {
    for (let id: string | null = first; id !== null; id = this.next_take()) {
      let why: unknown = null;
      for (let tried: number = 0; tried < TRIES && !this.stopped && !this.here.has(id); tried++) {
        try {
          await this.hooks.image_load(id);
          this.here.add(id);
        } catch (error: unknown) {
          why = error;
          await new Promise<void>((resolve): void => { setTimeout(resolve, 400 * (tried + 1)); });
        }
      }
      this.coming.delete(id);
      if (this.stopped) break;
      if (this.here.has(id)) this.hooks.landing_take(id);
      else { this.given.add(id); this.hooks.failure_take(id, why); }
    }
    this.running--;
  }
}
