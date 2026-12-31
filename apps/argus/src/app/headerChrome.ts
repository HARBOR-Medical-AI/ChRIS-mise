/**
 * @file The top frame: the header's height followed, the data cascade and its telemetry face, the band that holds the cohort (its height, its grip), the header's faces and its menu pill, a frame's MORE, the mode frames watched, and the voice.
 *
 * Key components:
 * - `headerFaces_wire`, `headerBand_wire`, `headMenuPill_wire`: the header's faces, its band, its menu.
 * - `cascade_build`, `cascade_set`, `cascade`: the data cascade the page keeps.
 * - `headerHeight_track`, `frameMore_wire`, `gatherMore_wire`, `modeFrames_watch`, `voice_say`: the frame's height, its MORE, its mode frames, its voice.
 *
 * Typical usage:
 * ```ts
 * headerFaces_wire();
 * ```
 *
 * Dependencies: the page's header elements (`index.html`), the cascade (`cascade.ts`).
 *
 * @module
 */
import { Cascade } from './cascade.js';
import { sound_play } from './sounds.js';
import { more_wire } from '../features/roster/more.js';
import { element_require } from '../frame/dom.js';

/**
 * Wires the header's menu pill. On a phone the header has no room for the
 * versions, the audio and theme pills and the credits: they fold behind
 * this pill, which opens them over the page and closes them again (and so
 * does a press anywhere outside). On a wide screen the pill is not shown.
 *
 * @example
 * ```ts
 * headMenuPill_wire();
 * ```
 */
export function headMenuPill_wire(): void {
  const pill: HTMLElement = element_require('head-menu-pill');
  const open_set = (open: boolean): void => {
    if (open) document.body.dataset['headMenu'] = 'open';
    else delete document.body.dataset['headMenu'];
    pill.setAttribute('aria-expanded', String(open));
  };
  pill.addEventListener('click', (event: MouseEvent): void => {
    event.stopPropagation();
    open_set(document.body.dataset['headMenu'] !== 'open');
  });
  document.addEventListener('click', (event: MouseEvent): void => {
    if (document.body.dataset['headMenu'] !== 'open') return;
    const inside: boolean = event.target instanceof Element && event.target.closest('#header-dag-info') !== null;
    if (!inside) open_set(false);
  });
}

/** Watches the header so its slide distance is never a stale measurement. */
export let headerHeightObserver: ResizeObserver | null = null;

/**
 * The header's last AT-REST extent. Zoom-from-away cannot measure the header
 * directly — clearing the away state to zoom catches it mid-slide, and a
 * mid-slide measurement is short — so it reads the last rested height here.
 */
export let headerRestHeight: number = 0;

/**
 * Keeps `--zoom-header-height` equal to the header's current extent.
 *
 * The header slides off by a measured distance, and its height is not
 * fixed: version rows arrive from the daemon after attach, and a face can
 * be swapped. Measuring once, at the moment of the gesture, left whatever
 * grew afterwards on stage. A ceiling or a pixel of slack does not fix
 * that; keeping the measurement current does.
 *
 * @param header - The header wrap that slides.
 * @param body - The element carrying the custom property.
 *
 * @example
 * ```ts
 * if (header !== null) headerHeight_track(header, document.body);
 * ```
 */
export function headerHeight_track(header: HTMLElement, body: HTMLElement): void {
  const sync = (): void => {
    // Only while the header is at rest. Zooming hides the lid and the
    // status readouts, so a header measured mid-slide is shorter than the
    // distance it has to travel, and tracking it there would shorten the
    // slide until the header reappeared.
    if (body.dataset['zoom'] !== undefined || body.dataset['header'] === 'away') return;
    // Layout, not paint: the bounding box carries the slide's translate, so
    // a header still gliding back (the dashboard letting go of its zoom)
    // measured a few pixels, and every later zoom slid it up by those few
    // and left it on screen. Offsets ignore the translate.
    headerRestHeight = Math.ceil(header.offsetTop + header.offsetHeight);
    body.style.setProperty('--zoom-header-height', `${headerRestHeight}px`);
  };
  sync();
  if (headerHeightObserver !== null) return;
  headerHeightObserver = new ResizeObserver(sync);
  headerHeightObserver.observe(header);
}

/**
 * Builds the top frame's data cascade, live from boot, and binds the
 * labeled telemetry face beside it.
 *
 * @returns The cascade, or null when the page has no cascade element.
 *
 * @example
 * ```ts
 * cascade_set(cascade_build());
 * ```
 */
export function cascade_build(): Cascade | null {
  // The ambient number grid has retired; the class remains the keeper of
  // the labeled telemetry rows in the stats face.
  const cascadeInstance: Cascade = new Cascade(document.getElementById('data-cascade'));
  const telemetryFace: HTMLElement | null = document.getElementById('header-telemetry');
  if (telemetryFace !== null) {
    cascadeInstance.telemetryPanel_bind(telemetryFace);
  }
  return cascadeInstance;
}

/** The band's floor and the headroom it leaves the workspace, in pixels. */
export const BAND_MIN_HEIGHT_PX: number = 96;

export const BAND_HEADROOM_PX: number = 220;

/** Where the operator's chosen band height is remembered, per browser. */
export const BAND_HEIGHT_KEY: string = 'argus.headerBand.height';

/** How far above the header's foot the grip stands: on the rail's centred bar. */
export const BAND_GRIP_RISE_PX: number = 52;

/**
 * Wires the header band's drag strip: the boundary it shares with the body
 * is a control, exactly as the console drawer's is from the other side.
 *
 * The height is ONE height for every face, so a face switch never moves
 * the workspace, and it is remembered: an operator who wants a tall cohort
 * should not have to ask for it twice. Dragged below the floor the band
 * takes the floor rather than vanishing — a band nobody can see is a band
 * they cannot drag back.
 *
 * @example
 * ```ts
 * headerBand_wire();
 * ```
 */
export function headerBand_wire(): void {
  const root: HTMLElement = document.documentElement;
  const strip: HTMLElement | null = document.getElementById('header-strip');
  const header: HTMLElement | null = document.querySelector<HTMLElement>('.wrap:not(#gap)');
  if (strip === null || header === null) return;

  const height_apply = (pixels: number): void => {
    const ceiling: number = Math.max(BAND_MIN_HEIGHT_PX, window.innerHeight - BAND_HEADROOM_PX);
    const wanted: number = Math.min(Math.max(BAND_MIN_HEIGHT_PX, pixels), ceiling);
    root.style.setProperty('--header-band-h', `${wanted}px`);
    try { window.localStorage.setItem(BAND_HEIGHT_KEY, String(wanted)); } catch { /* a private window keeps nothing */ }
  };

  const remembered: string | null = ((): string | null => {
    try { return window.localStorage.getItem(BAND_HEIGHT_KEY); } catch { return null; }
  })();
  if (remembered !== null && Number.isFinite(Number(remembered))) height_apply(Number(remembered));

  /**
   * The strip rides the boundary, so it follows the band's own foot — but
   * its grip stands on the rail's centred bar, inside the header's art,
   * not on the boundary line itself: there the grip lay on the console's
   * title bar, in the title bar's own hue, and nobody could see it. The
   * centred bar is where the operator reached for a grab.
   */
  const strip_place = (): void => {
    const box: DOMRect = header.getBoundingClientRect();
    strip.style.top = `${Math.max(0, box.bottom - BAND_GRIP_RISE_PX)}px`;
  };
  strip_place();
  window.addEventListener('resize', strip_place);
  new MutationObserver(strip_place).observe(document.body, { attributes: true, attributeFilter: ['data-header'] });
  window.setInterval(strip_place, 500);

  let dragging: boolean = false;
  let startY: number = 0;
  let startHeight: number = 0;
  // Pointer events, captured: a finger drags the band's foot as a mouse does.
  strip.addEventListener('pointerdown', (event: PointerEvent): void => {
    const face: HTMLElement | null = document.querySelector<HTMLElement>('.header-face');
    dragging = true;
    startY = event.clientY;
    startHeight = face === null ? BAND_MIN_HEIGHT_PX : face.getBoundingClientRect().height;
    strip.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  strip.addEventListener('pointermove', (event: PointerEvent): void => {
    if (!dragging) return;
    height_apply(startHeight + (event.clientY - startY));
    strip_place();
  });
  const band_dragEnd = (): void => { dragging = false; strip_place(); };
  strip.addEventListener('pointerup', band_dragEnd);
  strip.addEventListener('pointercancel', band_dragEnd);
}

/** Set once the surface is up: puts the cohort on the main panel. */
export let cohortStage_run: (() => void) | null = null;

/**
 * Installs what puts the cohort on the main panel, once the cohort is wired.
 *
 * @param stage - Puts the cohort on stage as a pane.
 *
 * @example
 * ```ts
 * cohortStage_install(cohortModule.stage);
 * ```
 */
export function cohortStage_install(stage: () => void): void {
  cohortStage_run = stage;
}

/**
 * The band's cohort says when it holds more than it shows. The band keeps
 * one height (gathering never moves the body), so a long cohort scrolls
 * inside it — and nothing said so, and ON STAGE sat on a retracted frame.
 * A chip at the band's foot reads `+N MORE · ON STAGE` while rows lie below
 * the view: N is how many, the press puts the whole cohort on stage. It is
 * gone when everything is in view.
 *
 * @param field - The band's cohort field.
 *
 * @example
 * ```ts
 * if (bandField !== null) gatherMore_wire(bandField);
 * ```
 */
export function gatherMore_wire(field: HTMLElement): void {
  const rows: HTMLElement | null = field.querySelector<HTMLElement>('.gather-rows');
  if (rows === null) return;
  // The band's chip is the field's chip wearing a verb: N counts the rows
  // below, the press puts the whole cohort on stage.
  const chip: HTMLButtonElement = more_wire(rows, {
    rows: '.listing-row',
    label: (below: number): string => `+${below} MORE · ON STAGE`,
    press: (): void => { cohortStage_run?.(); },
    className: 'strategy-pill gather-more',
    mount: field,
  });
  chip.title = 'the whole cohort as a pane on the main panel';
}

/**
 * A mode frame says when it holds more blocks than its field is tall. The
 * frame scrolls (a short band or pane cannot grow for it: gathering never
 * moves the body), its scrollbar is gone, and the field's chip at its foot
 * reads `▼ N MORE` while blocks lie below the view — the press shows them —
 * or `▲ TOP` once the foot is reached.
 *
 * @param frame - The frame.
 *
 * @example
 * ```ts
 * for (const frame of root.querySelectorAll<HTMLElement>('.mode-frame:not([data-more])')) frameMore_wire(frame);
 * ```
 */
export function frameMore_wire(frame: HTMLElement): void {
  more_wire(frame, { rows: '.strategy-pill, .listing-action, .holder-mark', className: 'frame-more' });
}

/**
 * Wires every mode frame on the page, now and as panes mint theirs.
 *
 * @example
 * ```ts
 * modeFrames_watch();
 * ```
 */
export function modeFrames_watch(): void {
  const wire = (root: ParentNode): void => {
    for (const frame of root.querySelectorAll<HTMLElement>('.mode-frame:not([data-more])')) frameMore_wire(frame);
  };
  new MutationObserver((records: MutationRecord[]): void => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        if (node.matches('.mode-frame') && node.dataset['more'] === undefined) frameMore_wire(node);
        wire(node);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
  wire(document);
}

/**
 * Speaks what `say` said, through the page's own speech when it has one.
 * A page without it (or a muted one) says nothing: the console already
 * printed the words.
 *
 * @param data - The envelope's model data: `{ text }`.
 *
 * @example
 * ```ts
 * if (envelope.model?.kind === 'games.say') voice_say(envelope.model.data);
 * ```
 */
export function voice_say(data: unknown): void {
  const text: unknown = (data as { text?: unknown } | null)?.text;
  if (typeof text !== 'string' || text.length === 0 || typeof window.speechSynthesis === 'undefined') return;
  const words: SpeechSynthesisUtterance = new SpeechSynthesisUtterance(text);
  words.rate = 1;
  window.speechSynthesis.speak(words);
}

/**
 * Wires the header faces. The two gutter-top buttons SELECT: ARGUS WEB
 * shows the live stats/controls/versions face, 02-CALYPSO the pipeline
 * DAG cycler (also the resting face).
 * Pressing the already-selected button sends the whole header gliding off
 * the top, leaving the lid strip; the strip (or Esc) restores it to the
 * cascade. One declaration (`data-header` on the body) carries the state:
 * absent (cascade), 'stats', 'versions', or 'away'.
 *
 * @example
 * ```ts
 * headerFaces_wire();
 * ```
 */
export function headerFaces_wire(): void {
  const body: HTMLElement = document.body;
  const header: HTMLElement | null = document.querySelector<HTMLElement>('.wrap:not(#gap)');

  const face_select = (face: string): void => {
    if (body.dataset['header'] === face) {
      // Second press on the selected face: the header itself departs, gliding
      // up by its measured height while it leaves the flow (the CSS takes it
      // absolute), so the workspace flows up to fill the top exactly.
      if (header !== null) {
        headerHeight_track(header, body);
      }
      body.dataset['header'] = 'away';
    } else {
      body.dataset['header'] = face;
    }
  };
  document.querySelector('.panel-1')?.addEventListener('click', (): void => face_select('stats'));
  document.querySelector('.panel-2')?.addEventListener('click', (): void => face_select('dag'));
  document.querySelector('.panel-gather')?.addEventListener('click', (): void => face_select('gather'));
  // The band is not a pane, but its field hosts a frame (`data-frame-host`)
  // and that frame answers to the one grammar the panes' do: the strip
  // toggles it, a press inside it acts, a press on the fill or anywhere
  // else retracts it, and Esc retracts it with the rest. The document's
  // retraction handler reads the host; the band keeps no toggle of its own.
  const bandField: HTMLElement | null = document.querySelector<HTMLElement>('.header-gather-field');
  bandField?.querySelector('.gather-stage')?.addEventListener('click', (event: Event): void => {
    event.stopPropagation();
    cohortStage_run?.();
  });
  if (bandField !== null) gatherMore_wire(bandField);
  modeFrames_watch();

  const header_restore = (): void => {
    if (body.dataset['zoom'] !== undefined) {
      // The strip belongs to the zoom while one is active.
      return;
    }
    if (body.dataset['header'] !== 'away') {
      // A theme that keeps the strip in view has the same press send the head away.
      if (header !== null) headerHeight_track(header, body);
      body.dataset['header'] = 'away';
      sound_play('audio3');
      return;
    }
    delete body.dataset['header'];
    sound_play('audio3');
  };
  element_require('header-restore').addEventListener('click', header_restore);
  window.addEventListener('keydown', (event: KeyboardEvent): void => {
    // Esc peels one layer at a time: a zoom first, then the gutter, then the
    // header — so the header restores only when nothing inner is still away.
    if (
      event.key === 'Escape' &&
      body.dataset['header'] === 'away' &&
      body.dataset['zoom'] === undefined &&
      body.dataset['gutter'] !== 'away'
    ) {
      header_restore();
    }
  });
}

/** The data cascade, built at page boot and fed by the session's wiring. */
export let cascade: Cascade | null = null;

/**
 * Keeps the cascade the page built at boot.
 *
 * @param built - The cascade, or null when the page has none.
 *
 * @example
 * ```ts
 * cascade_set(cascade_build());
 * ```
 */
export function cascade_set(built: Cascade | null): void {
  cascade = built;
}
