/**
 * @file The right side of the reading screen's frame: the image tools, and the choices a tool opens beside it.
 *
 * Key components:
 * - `RailKey`: a seat on the rail.
 * - `ToolRail`: the seats, which of them are lit, and the choices of one.
 *
 * Typical usage:
 * ```ts
 * const rail: ToolRail = new ToolRail((key) => screen.key_press(key));
 * ```
 *
 * Dependencies: a DOM.
 *
 * @module
 */
import { el } from '../takeover/el.js';

/** A seat on the rail. */
export type RailKey = 'wl' | 'zoom' | 'pan' | 'turn' | 'measure' | 'cross' | 'layout' | 'link' | 'capture' | 'reset' | 'more';

/** A seat: its key, its word, its drawing, and what it is for. */
interface RailSeat {
  /** The key. */
  key: RailKey;
  /** The word on it. */
  word: string;
  /** The paths of its drawing, on a field of twenty-four. */
  drawing: string;
  /** What a press does, for a pointer held over it. */
  hint: string;
}

/** The seats, in their groups. */
const SEAT_GROUPS: ReadonlyArray<ReadonlyArray<RailSeat>> = [
  [
    { key: 'wl', word: 'W/L', drawing: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>', hint: 'Drag on an image to change its contrast and brightness' },
    { key: 'zoom', word: 'ZOOM', drawing: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5.5 5.5"/>', hint: 'Drag up or down to zoom; the right button always does' },
    { key: 'pan', word: 'PAN', drawing: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>', hint: 'Drag to move the image; the wheel button always does' },
    { key: 'turn', word: 'ROTATE', drawing: '<path d="m12 3 7 4v8l-7 4-7-4V7zM5 7l7 4 7-4M12 11v8"/>', hint: 'Turn the image a quarter to the right' },
  ],
  [
    { key: 'measure', word: 'MEASURE', drawing: '<path d="M4 20 20 4M4 13v7h7M13 4h7v7"/>', hint: 'Choose what to measure' },
    { key: 'cross', word: 'CROSSHAIR', drawing: '<path d="M12 2v20M2 12h20"/>', hint: 'Press on a place to bring every other view to it' },
  ],
  [
    { key: 'layout', word: 'LAYOUT', drawing: '<rect x="3" y="3" width="18" height="18" rx="1"/><path d="M12 3v18M3 12h18"/>', hint: 'Choose how many views' },
    { key: 'link', word: 'LINK', drawing: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>', hint: 'Scroll every view together' },
  ],
  [
    { key: 'capture', word: 'CAPTURE', drawing: '<path d="M3 8h4l2-3h6l2 3h4v12H3z"/><circle cx="12" cy="13.5" r="3.8"/>', hint: 'Save the image on screen as a picture' },
    { key: 'reset', word: 'RESET', drawing: '<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4M20 3v5h-5"/>', hint: 'Put the image back as it opened; measurements stay' },
    { key: 'more', word: 'MORE', drawing: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>', hint: 'Mirror, invert, play, and 3D' },
  ],
];

/**
 * One choice a seat opens.
 *
 * @example
 * ```ts
 * const choice: RailChoice = { word: '4 VIEWS', lit: false, run: () => screen.layout_set(4) };
 * ```
 */
export interface RailChoice {
  /** The word on it. */
  word: string;
  /** Whether it is the one in force. */
  lit: boolean;
  /** What a press does. */
  choice_run: () => void;
}

/**
 * The image tools.
 *
 * @example
 * ```ts
 * const rail: ToolRail = new ToolRail(press);
 * ```
 */
export class ToolRail {
  /** The rail, to be put in the frame. */
  public readonly root: HTMLElement = el('nav', 'rd-tools');
  private readonly seats: Map<RailKey, HTMLButtonElement> = new Map();
  private readonly choices: HTMLElement = el('div', 'rd-choices');
  private opened: RailKey | null = null;

  /**
   * Makes the rail.
   *
   * @param press - Told when a seat is pressed.
   */
  constructor(press: (key: RailKey) => void) {
    this.root.setAttribute('aria-label', 'Image tools');
    for (const group of SEAT_GROUPS) {
      const box: HTMLElement = el('div', 'rd-tool-group');
      for (const seat of group) {
        const button: HTMLButtonElement = el('button', 'rd-tool');
        button.type = 'button';
        button.dataset['tool'] = seat.key;
        button.title = seat.hint;
        const drawing: HTMLElement = el('span', 'rd-tool-drawing');
        drawing.setAttribute('aria-hidden', 'true');
        drawing.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${seat.drawing}</svg>`;
        button.append(drawing, el('span', 'rd-tool-word', seat.word));
        button.addEventListener('click', (): void => { press(seat.key); });
        this.seats.set(seat.key, button);
        box.append(button);
      }
      this.root.append(box);
    }
    this.root.append(el('div', 'rd-tool-rest'), this.choices);
    this.choices.hidden = true;
  }

  /**
   * Lights the seats in force.
   *
   * @param keys - Their keys.
   *
   * @example
   * ```ts
   * rail.lit_set(new Set(['wl', 'link']));
   * ```
   */
  public lit_set(keys: ReadonlySet<RailKey>): void {
    for (const [key, seat] of this.seats) seat.setAttribute('aria-pressed', String(keys.has(key)));
  }

  /**
   * Opens a seat's choices beside it, or closes them when they are open.
   *
   * @param key - The seat.
   * @param choices - The choices.
   *
   * @example
   * ```ts
   * rail.choices_toggle('layout', [{ word: '1 VIEW', lit: true, run }]);
   * ```
   */
  public choices_toggle(key: RailKey, choices: ReadonlyArray<RailChoice>): void {
    const again: boolean = this.opened === key;
    this.choices_close();
    const seat: HTMLButtonElement | undefined = this.seats.get(key);
    if (again || seat === undefined) return;
    this.opened = key;
    seat.setAttribute('aria-expanded', 'true');
    this.choices.replaceChildren(...choices.map((choice: RailChoice): HTMLButtonElement => {
      const button: HTMLButtonElement = el('button', 'rd-choice', choice.word);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(choice.lit));
      button.addEventListener('click', (): void => { this.choices_close(); choice.choice_run(); });
      return button;
    }));
    this.choices.hidden = false;
    const room: number = this.root.clientHeight - this.choices.offsetHeight;
    this.choices.style.top = `${String(Math.max(0, Math.min(room, seat.offsetTop)))}px`;
    this.choices.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }

  /**
   * Closes the choices.
   *
   * @returns Whether any were open.
   *
   * @example
   * ```ts
   * if (rail.choices_close()) return;
   * ```
   */
  public choices_close(): boolean {
    if (this.opened === null) return false;
    this.seats.get(this.opened)?.removeAttribute('aria-expanded');
    this.opened = null;
    this.choices.hidden = true;
    return true;
  }
}
