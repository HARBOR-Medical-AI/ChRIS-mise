/**
 * @file ARGUS composition: attach, then wire the console and instruments.
 *
 * One page, one session, two projections: the indwelling terminal renders
 * the session's ANSI stream, and the Files instrument renders its envelope
 * models. This module owns the wiring only — the attach handshake, the
 * drawer mechanics, and the lowering of graphical gestures to session
 * commands — with each instrument behind its own module.
 *
 * The attach token arrives as a `?token=` query parameter (printed by
 * `chell --daemon`), is pasted into the attach form, or — behind a door
 * (`?door`, the porter) — is held by the door and never shown to the page.
 * The WebSocket URL and the byte route are derived from where the page was
 * served (see `calypso/routes.ts`): the daemon's root, or a door's
 * `/s/<identity>/` prefix; a `?ws=` parameter overrides the wire for the
 * dev server case.
 *
 * @module
 */

import { element_require } from '../frame/dom.js';
import { backend_ask, wireUrl_resolve, door_isPresent, doorUrl_build } from '../calypso/routes.js';
import { addressManual_derive, addressSame_check, attachStart_make, bootChoice_derive, retryPlace_name, type BootChoice, failReason_keep, failReason_take, surfaceStart_run, type SurfaceWired, attachSubmit_allowed } from './attachStart.js';
import { doorPill_wire } from './door.js';
// TheLCARS.com's stylesheet is NOT imported. ARGUS's frame is its own, written
// from `tests/smoke/canon/lcars.json` — the computed style of this surface's own
// rendered page — and proven against it at zero differences across 275 elements.
// The theme directory still supplies the FONT the frame names, when an operator
// has put their own LCARS-26.zip where the build can find it; where they have
// not, the type falls back and the frame is unchanged.
import '../lcars/argus.css';
import '../lcars/pharos.css';
import '../lcars/takeover.css';
import '../lcars/reading.css';
import '../lcars/alive.css';
import '../features/trek/trek.css';
import '../features/controller/controller.css';
import '../features/controller/map.css';
import '../features/script/script.css';
import '../lcars/pharos-stratus.css';
import { headMenuPill_wire, cascade_build, cascade_set, headerBand_wire, headerFaces_wire } from './headerChrome.js';
import { look, lookHome_wire, lookPills_wire, look_set, type LookAnswer } from './look.js';
import { audioPill_wire } from './sounds.js';
import { startCard_wire, type StartCard } from './startCard.js';
import { surfaceFocus_wire, surfaceRoutes_wire, surfaceModules_wire, surfaceGutter_wire, surfaceGutterDomains_wire, surfaceHost_wire, surfacePaletteWords_wire, surfacePaletteKeys_wire, surfaceTerminal_wire } from './surfaceFrame.js';
import { surfaceComposition_wire, surfaceContext_make, surfaceBrowser_wire, surfaceOpeners_wire, surfaceRecents_wire, surfaceRun_wire, surfaceCohort_wire } from './surfaceHost.js';
import { surfaceInstruments_wire, surfaceStreams_wire, surfaceAsks_wire, surfaceTells_wire, surfaceObserve_wire, surfaceAttach_apply, surfaceSession_begin, surfaceLinks_land } from './surfaceSession.js';
import { surfacePanes_wire, surfaceMounts_wire, surfacePacs_wire, surfaceLayout_wire, surfaceDesktop_wire, surfaceLanding_wire, surfaceLauncher_wire, surfaceSpawn_wire } from './surfaceStage.js';
import { type SurfaceState, surfaceState_make } from './surfaceState.js';
import { themePill_wire, themePill_set, type ThemePill } from './themePill.js';
import { ArgusClient, type AttachedSession } from '../calypso/client.js';
import { clusterClaims_set, vmClaims_set } from '../compositions/stratus/lang.js';
import { claims_list } from '../console/argusLang.js';

/**
 * Resolves the daemon WebSocket URL from where this page was served.
 *
 * @returns The WebSocket URL.
 */
function wsUrl_resolve(): string {
  return wireUrl_resolve(window.location);
}

/**
 * Attaches to the daemon, then wires every instrument to the session, in
 * the order `surfaceStart_run` keeps: attached (held), wired, what the
 * session said meanwhile handed over, then READY. A refused attach has
 * wired nothing.
 *
 * @param token - The attach token.
 * @returns Resolves when the surface is attached and interactive.
 * @throws {Error} When the attach is refused or the daemon cannot be reached; an `AttachWiredError` when the wiring had begun and failed.
 */
async function surface_start(token: string): Promise<void> {
  await surfaceStart_run(token, { attach_held: (asked: string): Promise<AttachedSession> => ArgusClient.session_attachHeld(wsUrl_resolve(), asked), backend_ask: (asked: string): Promise<string> => backend_ask(asked), surface_wire: (asked: string, held: AttachedSession, backend: string): SurfaceWired => surface_wire(asked, held, backend) });
}

/**
 * Wires every instrument to a session already attached.
 *
 * @param token - The attach token.
 * @param held - The attached client, held until its handlers are installed here, and the attach facts.
 * @param backend - Which backend the session runs over.
 * @returns How to say the surface is ready, once what was held has been handed over.
 */
function surface_wire(token: string, held: AttachedSession, backend: string): SurfaceWired {
  const s: SurfaceState = surfaceState_make();
  s.token = token;
  s.held = held;
  s.backend = backend;
  // The functions the surface declared are hoisted, as they always were.
  // `cluster` in a stratus session takes the screen as the controller, given back on LEAVE (app/tdController.ts).
  // The clusters each read finds (the controller's, or the TRUSTED DOMAINS tile's paint) are claimed, so `cluster <name>` opens on one; the daemon is told the claims again.
  s.clusterNames_seen = function clusterNames_seen(names: string[]): void {
    if (clusterClaims_set(names)) s.context.client.claims_send(claims_list());
  };
  // `vm` in a stratus session takes the screen as the VM controller, over one machine or a new one (app/vmController.ts, D17 revised).
  // The machines each open finds are claimed, so `vm <name>` opens on one; the daemon is told the claims again.
  s.vmNames_seen = function vmNames_seen(names: string[]): void {
    if (vmClaims_set(names)) s.context.client.claims_send(claims_list());
  };
  surfaceComposition_wire(s);
  surfaceContext_make(s);
  surfaceBrowser_wire(s);
  surfaceOpeners_wire(s);
  surfaceRecents_wire(s);
  surfaceRun_wire(s);
  surfaceCohort_wire(s);
  surfacePanes_wire(s);
  surfaceMounts_wire(s);
  surfacePacs_wire(s);
  surfaceLayout_wire(s);
  surfaceDesktop_wire(s);
  surfaceLanding_wire(s);
  surfaceLauncher_wire(s);
  surfaceSpawn_wire(s);
  surfaceFocus_wire(s);
  surfaceRoutes_wire(s);
  surfaceModules_wire(s);
  surfaceGutter_wire(s);
  surfaceGutterDomains_wire(s);
  surfaceHost_wire(s);
  surfacePaletteWords_wire(s);
  surfacePaletteKeys_wire(s);
  surfaceTerminal_wire(s);
  surfaceInstruments_wire(s);
  surfaceStreams_wire(s);
  surfaceAsks_wire(s);
  surfaceTells_wire(s);
  surfaceObserve_wire(s);
  surfaceAttach_apply(s);
  surfaceSession_begin(s);
  surfaceLinks_land(s);
  // The person's look follows them: a ChRIS session has a home to keep it in, the cloud's has not.
  if (s.chris && look !== null) void lookHome_wire(look, (line: string): Promise<LookAnswer> => s.argusHost.session_run(line));
  // READY is said only once every part of the start has run, and what the session said meanwhile has been
  // handed over (surfaceStart_run).
  return { ready_show: (): void => { s.mode_show('READY'); } };
}

/**
 * Loads a fresh page at an address of this page's own. Where the address is
 * the one the page is already at (give or take its fragment), going there
 * would load nothing new, and the page that failed to attach would stay: so
 * the page is reloaded instead.
 *
 * @param address - The path, query and fragment to be at.
 */
function page_goFresh(address: string): void {
  if (addressSame_check(address, window.location.pathname, window.location.search)) window.location.reload();
  else window.location.replace(address);
}

/**
 * Page entry: attach as the page's address and its door say, or show the
 * attach form and start on submit.
 */
function page_boot(): void {
  cascade_set(cascade_build());
  headerFaces_wire();
  headerBand_wire();
  headMenuPill_wire();
  audioPill_wire();
  const theme: ThemePill = themePill_wire();
  themePill_set(theme);
  look_set(lookPills_wire(theme));
  doorPill_wire();
  const throughDoor: boolean = door_isPresent(window.location.search);
  const card: StartCard = startCard_wire(throughDoor ? doorUrl_build(window.location.pathname, 'login') : null);

  // Where this page attaches: its path and its daemon's socket. A failure reason kept over a reload is for here only.
  const place: string = retryPlace_name(window.location.pathname, wsUrl_resolve());
  // One attach at a time. The surface attaches before it wires anything, so after a refusal the next attempt
  // is made here; after a failure once wiring had begun, by a page loaded afresh (see attachStart.ts).
  const attach_start: (token: string) => void = attachStart_make({
    surface_start,
    form_hide: (): void => { card.cards_hide(); },
    form_show: (reason: string): void => { card.form_show(reason); },
    page_clean: (reason: string): void => {
      // This page holds what was wired: it is left for a clean one at its form's own address, the reason
      // carried for that one load (where the tab refuses, the clean page shows its form without it).
      failReason_keep((): Storage => window.sessionStorage, reason, place);
      page_goFresh(addressManual_derive(window.location.pathname, window.location.search, window.location.hash));
    },
  });

  const tokenInput: HTMLInputElement = element_require('attach-token') as HTMLInputElement;
  // Behind a door an empty form is a retry through the door, which holds the token.
  const form_submit = (): void => {
    const typed: string = tokenInput.value.trim();
    if (!attachSubmit_allowed(typed, throughDoor)) return;
    card.wait_show();
    attach_start(typed);
  };
  element_require('attach-submit').addEventListener('click', form_submit);
  tokenInput.addEventListener('keydown', (event: KeyboardEvent): void => {
    if (event.key === 'Enter') form_submit();
  });

  // What this page does of its own accord: attach with the token in its address, or with nothing behind a door (the door holds the token and puts it on the attach
  // itself); or show its form, as a page marked for its form always does.
  // Why the start before this page failed, when it left for this clean one.
  const failed: string | null = failReason_take((): Storage => window.sessionStorage, place);
  const choice: BootChoice = bootChoice_derive(window.location.search, throughDoor);
  if (choice.kind === 'attach') {
    card.wait_show();
    attach_start(choice.token);
  } else {
    card.form_show(failed ?? '');
  }
}

page_boot();
