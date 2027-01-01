/**
 * @file The argus language: every surface gesture as a textual verb.
 *
 * Lines whose first word is a reserved subject run here, client-side, and
 * never touch the wire; everything else is a session command as before.
 * Verbs act on the FOCUSED pane by default; `@id` after the subject names a
 * pane explicitly, and `%n` names the n-th pane created during a desktop
 * replay (ordinals are schema-safe where session ids are not).
 *
 * Fidelity by construction: verbs drive the same DOM controls the mouse
 * does — the drawer's pills, the mode frame's capsules, the gutter's givens — so
 * a sentence and a gesture can never drift apart.
 *
 * A DESKTOP is a saved layout described in this language: a script of
 * verbs, no concrete addresses (the AEGIS schema law), replayed through
 * this same dispatcher. Stored locally always; written through to CFS
 * (`~/.config/argus/desktops/`) when the daemon carries `config write`.
 *
 * @module
 */
import { home_path, line_split, path_write, script_commands } from '@fnndsc/menu';
import { side_is, side_findByFocusWord, splitSelector_format, type Side } from '../app/sides.js';
import { viewScript_compose, viewSheet_ask, VIEW_QUOTED_MARK } from '../app/shareView.js';

/** How a stratus session is entered: looking only, or able to act (docs/stratus.adoc, D14). */
export type CloudEntry = 'read' | 'manage';

/**
 * What a line run quietly in the session came to: whether it was done, by
 * the status of what it returned, and the text it printed. A surface acts
 * on `ok`; the text is for showing, and is never read for what happened.
 *
 * @example
 * ```typescript
 * const read: SessionAnswer = await host.session_run('cat ~/x');
 * if (read.ok) show(read.text);
 * ```
 */
export interface SessionAnswer {
  /** True when every result the line returned says it was done. */
  ok: boolean;
  /** What the line printed: its output when done, what it said was wrong when not. */
  text: string;
}

/** What the language needs from its host (assembled in main.ts). */
export interface ArgusHost {
  /** The focused pane id, or null. */
  focused_get(): string | null;
  /** Focuses a pane by id; false when unknown. */
  focus_set(id: string): boolean;
  /** Every pane id currently on stage. */
  panes_shown(): string[];
  /** Moves a pane to a side; answers with what happened, or the refusal by name. */
  pane_move(paneId: string, side: Side): string;
  /** Flips the axis of the split the pane stands in. */
  pane_flip(paneId: string): string;
  /** Moves the boundary beside the pane a step; answers what happened. */
  pane_resize(paneId: string, side: Side, step: number): string;
  /** Focuses the pane focused before this one; answers it, or null when none. */
  focus_last(): string | null;
  /** Opens the HELP pane (the keys and the verbs) on the stage; answers what happened. */
  help_open(): string;
  /** Opens the NOTES pane (what the installed releases changed); answers what happened. */
  notes_open(): string;
  /** Opens the CAPACITY pane (what the region has free) on a family, or on every one when none is named; answers what happened. */
  capacity_open(family: string): string;
  /** A shown pane's bounding rect (for spatial focus), or null. */
  paneRect_get(id: string): DOMRect | null;
  /** A pane's mount element (drawer, mode frame, chooser live inside), or null. */
  paneMount_get(id: string): HTMLElement | null;
  /** A pane's kind ('files' | 'dag' | 'view' | 'empty' | 'pacs'), or null. */
  paneKind_get(id: string): string | null;
  /** Whether the pane's link group is inherited (a linked child). */
  paneLinked_get(id: string): boolean;
  /** Downloads the file a browser regards; false when it regards none. */
  file_download(paneId: string): boolean;
  /** Lists a folder in a files pane, rooted there (not following the cwd); false without that pane. */
  files_open(paneId: string, path: string): boolean;
  /** Removes the file a browser regards, visibly; false when none. */
  file_delete(paneId: string): boolean;
  /** Runs a session command silently, returning rendered output. */
  /** Runs a line in the session, quietly, and says whether it was done and what it printed. */
  session_run(line: string): Promise<SessionAnswer>;
  /** Opens a path as an image beside the pane (or the focused one); returns the console line. */
  image_open(paneId: string | null, path: string, options?: { force?: boolean }): Promise<string>;
  /** Toggles the console's full-screen zoom (the bar carries no control). */
  consoleZoom_toggle(): void;
  /** Opens the launcher, the place a session begins when nothing is open. */
  launcher_enter(): void;
  /** Opens the trek bridge over the surface with a `trek` line; answers what happened, for the console. */
  trek_open(line: string): string;
  /** Asks the door to switch this page to another of the person's sessions, and goes there; `spend` is the cloud session entered to manage. */
  session_switch(to: 'stratus' | 'chris', spend: boolean): Promise<string>;
  /** The cloud door's answer for this session (D14): MANAGE, READ, or null when this is not a cloud session. */
  manage_is(): boolean | null;
  /** Raises a READ session to MANAGE with the person's password, asked once; true when it is MANAGE after. */
  elevate_ask(line: string): Promise<boolean>;
  /** Who this session belongs to, as the prompt names them; null before the first prompt. */
  identity_get(): string | null;
  /** The serialized desktop of the current composition. */
  desktop_serialize(): string;
  /** Keeps the stage as a PANES card (a bare domain or the dashboard keeps nothing). */
  stage_keep(): void;
  /** Holds the device's kept display modes while a received view sets its own (visit-only). */
  viewModes_hold(on: boolean): void;
}

/** One parsed line: subject, optional explicit target, remaining words. */
interface Sentence {
  subject: string;
  target: string | null;
  words: string[];
}

/** Subjects this language owns; all other lines belong to the session. */
const SUBJECTS: Set<string> = new Set([
  'pane', 'view', 'file', 'header', 'console', 'back', 'desktop', 'dashboard', 'help', 'notes', 'launcher', 'attach', 'argus', 'trek',
  'stratus', 'chris', 'capacity',
]);

/** The frame's own subjects, which no composition answers for. */
const FRAME_SUBJECTS: ReadonlySet<string> = new Set(SUBJECTS);

/**
 * Subjects the SESSION also owns, and the verbs argus claims from them.
 *
 * `pacs` is a kernel command (`pacs connect|list|query|pull|status`) and the
 * surface must not shadow it: a line whose verb is not claimed here falls
 * through to the session, which answers for its own vocabulary. Every other
 * subject is the surface's alone.
 */
const SHARED_SUBJECTS: Record<string, ReadonlySet<string>> = {
  // `help` is the kernel's: bare `help` and `help <command>` are the session's
  // answer; the surface claims only its own three words.
  help: new Set(['pane', 'keys', 'verbs']),
  // `notes` is the kernel's (what the installed releases changed); the surface
  // claims only the pane that lists it.
  notes: new Set(['pane']),
  // `capacity` is the session's (what the region has free, as text); the
  // surface claims only the pane that lists it.
  capacity: new Set(['pane']),
  // `file` is the kernel's too (what a file is, by its bytes — games shelf);
  // the surface claims only its files-pane verbs.
  file: new Set(['home', 'back', 'download', 'delete', 'follow', 'root', 'open', 'list', 'cards', 'preview', 'sort', 'filter']),
  // `trek` is the kernel's game; the surface claims only a game to draw on
  // its bridge (bare, or with a seed): --credits, --help and --version are
  // the session's answers.
  trek: new Set(['', '--seed']),
};

/**
 * What a composition adds to the language: subjects of its own (and the verbs
 * it claims from subjects the session also owns), the words it adds to the
 * frame's verbs (a view, a claim, a listing to sort and filter), its drawer
 * chords and verb lines, and the handler for its subjects.
 */
export interface LanguageExtension {
  /** Its subjects; for one the session owns too, the verbs it claims (anything else reaches the session). */
  subjects: Readonly<Record<string, ReadonlySet<string> | null>>;
  /** `view <word>`: the gutter button it presses, and the primary pane that is %1 in a desktop replay. */
  views: Readonly<Record<string, { button: string; primary: string }>>;
  /** `pane claim <word>`: the empty pane's capsule it presses. */
  claims: Readonly<Record<string, string>>;
  /** `<subject> sort|filter`: the listing it drives, and what the refusal names. */
  listings: Readonly<Record<string, { selector: string; named: string }>>;
  /** Its drawer chords, placed after the chord whose key is `after`. */
  chords: ReadonlyArray<DrawerChord & { after: string }>;
  /** Its verb lines, placed after the frame's line for subject `after`. */
  lines: ReadonlyArray<{ after: string; line: string }>;
  /** Runs one of its sentences; undefined when it does not handle the subject. */
  run(host: ArgusHost, sentence: { subject: string; target: string | null; words: string[] }, pane: () => string | null): Promise<string | null> | string | null | undefined;
}

/** The composition's extension, once installed. */
let extension: LanguageExtension | null = null;

/** Desktop replay ordinals: %n → the n-th pane created during this load. */
let replayPanes: string[] | null = null;

/** localStorage keys for desktops. */
const DESKTOP_PREFIX: string = 'argus.desktop.';
/** The CFS home for desktops, when the daemon can write it. */
/** Where desktops are kept in the session's store, under its home. */
const DESKTOP_CFS_DIR: string = '.config/argus/desktops';

/**
 * The subjects this language answers for, as the daemon is told them: whole
 * subjects bare, a subject the session also owns with the verbs claimed from it.
 *
 * @returns The claims.
 */
export function claims_list(): Array<{ subject: string; verbs?: string[] }> {
  return [...SUBJECTS].sort().map((subject: string): { subject: string; verbs?: string[] } => {
    const claimed: ReadonlySet<string> | undefined = SHARED_SUBJECTS[subject];
    return claimed === undefined ? { subject } : { subject, verbs: [...claimed].sort() };
  });
}

/**
 * Parses a line into a sentence when its subject is reserved.
 *
 * @param line - The raw console line.
 * @returns The sentence, or null when the session owns the line.
 */
export function sentence_parse(line: string): Sentence | null {
  // A line typed with one stray apostrophe is still a line: it is read word by word at each space, as it
  // was before quotes were honoured.
  return sentence_build(line_split(line) ?? words_legacy(line));
}

/**
 * A line's words as lines were read before quotes were honoured: at each
 * space, nothing removed.
 *
 * @param line - The line.
 * @returns Its words.
 */
function words_legacy(line: string): string[] {
  return line.trim().split(/\s+/);
}

/**
 * Makes a sentence of a line's words when its subject is reserved. The words
 * are the line split once, quotes honoured (`line_split`): what is judged
 * and what is run are the same words.
 *
 * @param words - The line's words.
 * @returns The sentence, or null when the session owns the line.
 *
 * @example
 * ```typescript
 * sentence_build(['file', '%2', 'open', '/home/u/my folder']); // { subject: 'file', target: '%2', words: ['open', '/home/u/my folder'] }
 * ```
 */
export function sentence_build(words: readonly string[]): Sentence | null {
  const subject: string = (words[0] ?? '').toLowerCase();
  if (!SUBJECTS.has(subject)) return null;
  const claimed: ReadonlySet<string> | undefined = SHARED_SUBJECTS[subject];
  if (claimed !== undefined && !claimed.has((words[1] ?? '').toLowerCase())) return null;
  let target: string | null = null;
  let rest: string[] = words.slice(1);
  if (rest[0]?.startsWith('@') || rest[0]?.startsWith('%')) {
    target = rest[0];
    rest = rest.slice(1);
  }
  return { subject, target, words: rest };
}

/**
 * Resolves a sentence's target to a pane id: explicit @id, replay %ordinal,
 * or the focused pane.
 */
export function target_resolve(host: ArgusHost, target: string | null): string | null {
  if (target === null) return host.focused_get();
  if (target.startsWith('@')) return target.slice(1);
  const ordinal: number = parseInt(target.slice(1), 10);
  if (replayPanes === null) return null;
  return replayPanes[ordinal - 1] ?? null;
}

/**
 * The pane a kind-named subject acts on: the targeted pane when it is of the
 * kind, else the first shown pane of the kind, else null.
 *
 * @param host - The surface.
 * @param paneId - The targeted pane (the focused one when none was named).
 * @param kinds - The kinds the subject acts on.
 * @returns A pane id, or null when no such pane is on stage.
 */
function kindPane_resolve(host: ArgusHost, paneId: string | null, kinds: ReadonlyArray<string>): string | null {
  if (paneId !== null && kinds.includes(host.paneKind_get(paneId) ?? '')) return paneId;
  return host.panes_shown().find((id: string): boolean => kinds.includes(host.paneKind_get(id) ?? '')) ?? null;
}

/** Clicks the first matching control inside a pane's mount. */
export function control_click(host: ArgusHost, paneId: string, selector: string): boolean {
  const mount: HTMLElement | null = host.paneMount_get(paneId);
  const control: HTMLElement | null = mount?.querySelector<HTMLElement>(selector) ?? null;
  if (control === null) return false;
  control.click();
  return true;
}

/** Clicks a drawer child verb by its label. */
export function drawerChild_click(host: ArgusHost, paneId: string, label: string): boolean {
  const mount: HTMLElement | null = host.paneMount_get(paneId);
  if (mount === null) return false;
  for (const button of mount.querySelectorAll<HTMLButtonElement>('.drawer-child')) {
    if (button.textContent?.trim().toUpperCase() === label) {
      button.click();
      return true;
    }
  }
  return false;
}

/** Clicks a browser's cwd-binding capsule (FOLLOW CWD / ROOT HERE). */
function cwdBind_click(host: ArgusHost, paneId: string, follow: boolean): boolean {
  return control_click(host, paneId, `.drawer-cwdbind[data-follow="${follow ? 'on' : 'off'}"]`);
}

/** Cycles a mode-frame pill until its label matches the wanted mode. */
export function modePill_setTo(host: ArgusHost, paneId: string, selector: string, wanted: string): boolean {
  const mount: HTMLElement | null = host.paneMount_get(paneId);
  const pill: HTMLElement | null = mount?.querySelector<HTMLElement>(selector) ?? null;
  if (pill === null) return false;
  for (let step: number = 0; step < 4; step++) {
    if (pill.textContent?.trim().toUpperCase() === wanted) return true;
    pill.click();
  }
  return pill.textContent?.trim().toUpperCase() === wanted;
}

/**
 * Scores a candidate pane rectangle in the requested screen direction, or null when not in that direction.
 *
 * @param from - The origin pane rectangle.
 * @param rect - The candidate pane rectangle.
 * @param direction - The screen direction (`left`, `right`, `up`, `down`).
 * @returns The directional distance score, or null when not ahead.
 */
function directionScore_compute(from: DOMRect, rect: DOMRect, direction: string): number | null {
  const dx: number = rect.x + rect.width / 2 - (from.x + from.width / 2);
  const dy: number = rect.y + rect.height / 2 - (from.y + from.height / 2);
  const horizontal: boolean = direction === 'left' || direction === 'right';
  const along: number = direction === 'left' ? -dx : direction === 'right' ? dx : direction === 'up' ? -dy : dy;
  if (along <= 1) return null;
  const across: number = horizontal ? Math.abs(dy) : Math.abs(dx);
  return along + across * 2;
}

/** Spatial focus: the nearest shown pane in a screen direction. */
export function focus_move(host: ArgusHost, direction: string): string | null {
  const fromId: string | null = host.focused_get();
  const from: DOMRect | null = fromId !== null ? host.paneRect_get(fromId) : null;
  if (from === null) return null;
  let best: { id: string; score: number } | null = null;
  for (const id of host.panes_shown()) {
    if (id === fromId) continue;
    const rect: DOMRect | null = host.paneRect_get(id);
    const score: number | null = rect === null ? null : directionScore_compute(from, rect, direction);
    if (score !== null && (best === null || score < best.score)) best = { id, score };
  }
  if (best === null) return null;
  host.focus_set(best.id);
  return best.id;
}


/**
 * One drawer verb, one key: with a drawer open (the prefix pressed), a chord
 * fires one of its capsules — tmux's letters where tmux has one, vim's for
 * a direction, a capital to MOVE. A chord is a key on a capsule, never a
 * verb of its own (aegis.adoc: a-drawer-verb-has-a-chord); each capsule's
 * title names its key, and `argus keys` lists them.
 */
export interface DrawerChord {
  /** The key, as KeyboardEvent.key. */
  key: string;
  /** The group the key belongs to: pane, focus, binding, claim, stage, console. */
  topic: string;
  /** The capsule it presses, as a selector under the open drawer; null when the host acts (focus, help). */
  selector: string | null;
  /** What it does, for the table. */
  does: string;
  /** Whether the chord arms MOVE first. */
  move?: boolean;
}

/** The drawer chords: the frame's, and those a composition installs. */
export const DRAWER_CHORDS: DrawerChord[] = [
  { key: '%', topic: 'pane', selector: splitSelector_format('right'), does: 'split right (tmux)' },
  { key: '"', topic: 'pane', selector: splitSelector_format('below'), does: 'split below (tmux)' },
  { key: 'h', topic: 'pane', selector: splitSelector_format('left'), does: 'split left' },
  { key: 'j', topic: 'pane', selector: splitSelector_format('below'), does: 'split below' },
  { key: 'k', topic: 'pane', selector: splitSelector_format('above'), does: 'split above' },
  { key: 'l', topic: 'pane', selector: splitSelector_format('right'), does: 'split right' },
  { key: 'H', topic: 'pane', selector: splitSelector_format('left'), does: 'move this pane left', move: true },
  { key: 'J', topic: 'pane', selector: splitSelector_format('below'), does: 'move this pane below', move: true },
  { key: 'K', topic: 'pane', selector: splitSelector_format('above'), does: 'move this pane above', move: true },
  { key: 'L', topic: 'pane', selector: splitSelector_format('right'), does: 'move this pane right', move: true },
  { key: 'm', topic: 'pane', selector: '.drawer-mode[data-mode="move"]', does: 'arm MOVE (then a direction)' },
  { key: 'z', topic: 'pane', selector: '.drawer-zoom', does: 'zoom (tmux), or double-click the pane\'s header' },
  { key: 'x', topic: 'pane', selector: '.drawer-close', does: 'close (tmux)' },
  { key: 'u', topic: 'binding', selector: '.drawer-bind[data-bind="unlinked"]', does: 'the next split is unlinked' },
  { key: 'f', topic: 'binding', selector: '.drawer-bind[data-bind="fs"]', does: 'the next split is a linked filesystem' },
  { key: 'v', topic: 'binding', selector: '.drawer-bind[data-bind="viewer"]', does: 'the next split is a linked viewer' },
  { key: '1', topic: 'claim', selector: '.empty-go-files', does: 'claim an empty pane as FILES' },
  { key: 'o', topic: 'focus', selector: null, does: 'focus the next pane (tmux)' },
  { key: ';', topic: 'focus', selector: null, does: 'focus the last pane (tmux)' },
  { key: 'q', topic: 'focus', selector: null, does: 'show every pane\'s @id on its bar (tmux)' },
  { key: 'Space', topic: 'pane', selector: null, does: 'flip this pane\'s split: beside becomes above (tmux next layout)' },
  { key: '!', topic: 'pane', selector: null, does: 'break this pane out: alone on stage, the rest a PANES card (tmux)' },
  { key: 'Ctrl-←↑↓→', topic: 'pane', selector: null, does: 'move the boundary beside this pane a step (tmux)' },
  { key: 'w', topic: 'stage', selector: null, does: 'PANES, the desktops (tmux window chooser)' },
  { key: 'r', topic: 'focus', selector: null, does: 'the keys into this pane\'s frame: Tab or ↑↓ walk its verbs, Enter presses, ← or Esc leaves' },
  { key: '&', topic: 'pane', selector: null, does: 'close every pane on the stage (tmux kill-window)' },
  { key: '[', topic: 'console', selector: null, does: 'the console\'s scrollback takes the keys (tmux)' },
  { key: 'O', topic: 'focus', selector: null, does: 'focus the previous pane' },
  { key: '←↑↓→', topic: 'focus', selector: null, does: 'focus the pane in that direction (tmux)' },
  { key: ':', topic: 'console', selector: null, does: 'the command line (tmux)' },
  { key: '?', topic: 'console', selector: null, does: 'this table' },
];

/**
 * `pane close all`: tmux's kill-window — every pane on the stage closes,
 * the last one home.
 *
 * @param host - The surface.
 * @returns What closed.
 */
function paneCloseAll_run(host: ArgusHost): string {
  let closed: number = 0;
  for (const id of host.panes_shown()) if (control_click(host, id, '.drawer-close')) closed += 1;
  return `closed ${closed} pane${closed === 1 ? '' : 's'}`;
}

/**
 * The chord table, as the console prints it.
 *
 * @returns The table.
 */
function keysHelp_text(): string {
  return [
  'prefix chords — Ctrl-B opens the focused pane\'s drawer; one key then presses one capsule',
  ...DRAWER_CHORDS.map((chord: DrawerChord): string => `  ${chord.key.padEnd(6)} ${chord.does}`),
  '  Tab    walks the verbs; Enter fires; Esc closes the drawer',
  'in a pane holding a listing, no prefix needed:',
  '  ↑↓     move the row cursor (Home/End: first/last)',
  '  Enter  indicates the row (its verbs ride the frame); Enter again goes (opens, enters, folds open)',
  '  →      the keys into the frame, as Ctrl-B r',
  ].join('\n');
}

/** The verb table, one line per subject; `argus verbs` prints it, the HELP pane lists it. */
export const VERB_LINES: string[] = [];

/** The frame's verb lines, by subject, in order; claim and view name what is installed. */
const FRAME_LINES: ReadonlyArray<{ subject: string; line: () => string }> = [
  { subject: 'pane', line: (): string => 'pane [@id|%n] split left|right|above|below · zoom · close · close all · bind unlinked|fs|viewer' },
  { subject: 'pane claim', line: (): string => `pane [@id|%n] claim ${['files', ...Object.keys(extension?.claims ?? {})].join('|')} · focus left|right|up|down|@id|last · flip · resize left|right|up|down [percent]` },
  { subject: 'view', line: (): string => `${`view ${['files', ...Object.keys(extension?.views ?? {})].join('|')}`.padEnd(28)}(the gutter givens, workspace scope)` },
  { subject: 'file', line: (): string => 'file [@id] home|back|download|delete · follow · root · list|cards|preview · sort <col> [asc|desc] · filter <text>|off' },
  { subject: 'header', line: (): string => 'header stats|dag|away|restore' },
];

/** The frame's verb lines after the subjects a composition can add beside. */
const FRAME_TAIL_LINES: ReadonlyArray<string> = [
  'console open|close|toggle|zoom|height <px>',
  'back                        (contextual back — exactly Esc)',
  'desktop save|load|show|list|delete [name] · load <ChRIS file> · clear · share',
  'attach [--reveal]           (how to reach THIS session from a terminal or another browser)',
  'stratus oci [manage]        (through a porter: your cloud session, entered as READ; manage asks your password once, there or here)',
  'chris                       (through a porter: back to your ChRIS session)',
  'argus verbs                 (this table; the long form is docs/argus-lang.adoc)',
  'argus keys                  (the prefix chords: one key, one drawer verb)',
  'help pane|keys|verbs        (the KEYS pane on the stage; keys and verbs print the tables here; bare help is the session\'s)',
  'notes pane                  (what the installed releases changed, as a pane; bare notes prints it here)',
  'capacity pane [<family>]    (what the region has free for a family, as a pane; bare capacity prints it here)',
  'trek [--seed <n>]           (the bridge takes the screen: BSD trek played from its controls; --credits, --help and --version are the session\'s)',
];

/** The words of a `trek` line that never open the bridge: they answer at once in the session. */
const TREK_CONSOLE_WORDS: ReadonlySet<string> = new Set<string>(['--credits', '--help', '-h', '--version', '-V']);

/**
 * Whether a line is a game of trek the bridge should take.
 *
 * @param line - The line as typed.
 * @returns True for `trek` and its play options; false for anything else, including `trek --credits`.
 */
export function trekLine_isGame(line: string): boolean {
  const words: string[] = line.trim().split(/\s+/);
  if (words[0] !== 'trek') return false;
  return !words.slice(1).some((word: string): boolean => TREK_CONSOLE_WORDS.has(word));
}

/**
 * Lays the verb lines out: the frame's, a composition's each after the line it names.
 */
function verbLines_build(): void {
  const lines: string[] = [];
  for (const frame of FRAME_LINES) {
    lines.push(frame.line());
    for (const added of extension?.lines ?? []) if (added.after === frame.subject) lines.push(added.line);
  }
  lines.push(...FRAME_TAIL_LINES);
  VERB_LINES.splice(0, VERB_LINES.length, ...lines);
}

/**
 * Installs a composition's words into the language: its subjects, its
 * chords (each after the chord it names) and its verb lines.
 *
 * @param added - The composition's extension.
 */
export function language_extend(added: LanguageExtension): void {
  extension = added;
  for (const [subject, claimed] of Object.entries(added.subjects)) {
    SUBJECTS.add(subject);
    if (claimed !== null) SHARED_SUBJECTS[subject] = claimed;
  }
  for (const chord of added.chords) {
    const at: number = DRAWER_CHORDS.findIndex((one: DrawerChord): boolean => one.key === chord.after);
    const { after: _after, ...placed } = chord;
    DRAWER_CHORDS.splice(at === -1 ? DRAWER_CHORDS.length : at + 1 + added.chords.filter((other) => other.after === chord.after && added.chords.indexOf(other) < added.chords.indexOf(chord)).length, 0, placed);
  }
  verbLines_build();
}

verbLines_build();

/**
 * How to reach this session from somewhere else, as lines that can be run.
 *
 * The token is a bearer credential with no expiry and no revocation, so it
 * is masked until it is asked for: this surface is screenshotted, pasted
 * and projected, and a secret that only appears on purpose is one that
 * cannot leave by accident. `--reveal` prints it whole, the same bargain
 * the PACS form makes with what it stands in for.
 *
 * Loopback is stated rather than implied. A daemon bound to 127.0.0.1 is
 * unreachable from another machine whatever line is printed, and a screen
 * that offers an address nobody else can use is worse than one that says so.
 *
 * @param host - The surface bindings.
 * @param reveal - Whether to print the token rather than mask it.
 * @returns The block to print.
 */
function attachLines_compose(host: ArgusHost, reveal: boolean): string {
  const here: URL = new URL(window.location.href);
  const token: string = here.searchParams.get('token') ?? '';
  const shown: string = token === '' ? '' : reveal ? token : '\u2022'.repeat(8);
  const url: string = token === '' ? here.origin + here.pathname : `${here.origin}${here.pathname}?token=${shown}`;
  const identity: string | null = host.identity_get();
  const loopback: boolean = /^(127\.|\[?::1\]?$|localhost$)/.test(here.hostname);
  const lines: string[] = ['attach \u2014 this session, from anywhere that can reach it'];
  if (identity !== null && identity !== '') lines.push(`  identity          ${identity}`);
  lines.push('');
  lines.push('  this machine      chell --remote');
  lines.push(`  another machine   chell --remote --attach "${url}"`);
  lines.push(`  another browser   ${url}`);
  lines.push('');
  if (loopback) {
    lines.push('  bound to loopback \u2014 another machine cannot reach this session;');
    lines.push('  relaunch the daemon with CALYPSO_BIND=0.0.0.0 to change that');
  }
  if (token === '') {
    lines.push('  this page carries no token: it was opened without one, and a');
    lines.push('  second surface cannot attach with what is on screen');
  } else if (!reveal) {
    lines.push('  the token is masked \u2014 `attach --reveal` prints it. It is a bearer');
    lines.push('  credential with no expiry: treat the line like a password');
  } else {
    lines.push('  revealed \u2014 anyone who reads this line holds the session');
  }
  return lines.join('\n');
}

/**
 * The frame's own subjects that act on no one pane: VIEW, HEADER, CONSOLE, and a listing's SORT and FILTER.
 *
 * @param host - The surface bindings.
 * @param sentence - The sentence.
 * @param subject - Its subject.
 * @param words - Its words.
 * @param verb - Its verb, lowered.
 * @param arg - Its first argument, lowered.
 * @param extension - The composition's language, when one is installed.
 * @returns The result text; undefined when the subject is not one of these, or the verb is not theirs.
 */
/**
 * Runs the `header` subject verbs (`restore`, `stats`, `dag`, `away`).
 *
 * @param verb - The lowered verb.
 * @returns The status message.
 */
function headerVerb_run(verb: string): string {
  if (verb === 'restore') { document.getElementById('header-restore')?.click(); return 'header restored'; }
  if (verb === 'stats') { document.querySelector<HTMLElement>('.panel-1')?.click(); return 'header stats'; }
  if (verb === 'dag') { document.querySelector<HTMLElement>('.panel-2')?.click(); return 'header dag'; }
  if (verb === 'away') {
    const face: string | undefined = document.body.dataset['header'];
    const button: string = face === 'stats' ? '.panel-1' : '.panel-2';
    if (face !== 'away') {
      if (face === undefined) document.querySelector<HTMLElement>('.panel-2')?.click();
      document.querySelector<HTMLElement>(button)?.click();
    }
    return 'header away';
  }
  return `header: unknown face '${verb}' (stats|dag|away|restore)`;
}

/**
 * Runs the `console` subject verbs (`open`, `close`, `toggle`, `zoom`, `height`).
 *
 * @param host - The surface bindings.
 * @param verb - The lowered verb.
 * @param arg - The lowered first argument.
 * @returns The status message.
 */
function consoleVerb_run(host: ArgusHost, verb: string, arg: string): string {
  const drawer: HTMLElement | null = document.getElementById('drawer');
  if (drawer === null) return 'console: no drawer';
  const closed: boolean = drawer.classList.contains('drawer-closed');
  if (verb === 'toggle' || (verb === 'open' && closed) || (verb === 'close' && !closed)) {
    // The lid is the one mechanism (the bar law): it toggles both ways.
    document.getElementById('drawer-toggle')?.click();
    return `console ${verb}`;
  }
  if (verb === 'zoom') {
    host.consoleZoom_toggle();
    return 'console zoom';
  }
  if (verb === 'height') {
    const px: number = parseInt(arg, 10);
    if (Number.isNaN(px)) return 'console height <px>';
    drawer.style.height = `${px}px`;
    return `console height ${px}`;
  }
  if (verb === 'open' || verb === 'close') return `console already ${verb === 'open' ? 'open' : 'closed'}`;
  return `console: unknown verb '${verb}' (open|close|toggle|zoom|height)`;
}

/** A listing subject's DOM selector and display name. */
interface ListingSpec {
  /** The CSS selector for the listing pane. */
  selector: string;
  /** The display name for error messages. */
  named: string;
}

/** A view preset's gutter button id and primary pane id. */
interface ViewSpec {
  /** The gutter button element id. */
  button: string;
  /** The primary pane id. */
  primary: string;
}

/**
 * Runs `sort` or `filter` on a listing subject (`file`, `runs`, `pacs`).
 *
 * @param host - The surface bindings.
 * @param sentence - The parsed sentence.
 * @param subject - The listing subject.
 * @param words - The sentence words.
 * @param verb - `sort` or `filter`.
 * @param arg - The lowered first argument.
 * @param spec - The listing selector and display name.
 * @returns The status message.
 */
function listingVerb_run(
  host: ArgusHost,
  sentence: Sentence,
  subject: string,
  words: readonly string[],
  verb: 'sort' | 'filter',
  arg: string,
  spec: ListingSpec,
): string {
  const targeted: string | null = target_resolve(host, sentence.target);
  const mount: HTMLElement | null = targeted === null ? null : host.paneMount_get(targeted);
  // The subject names the kind: fall back to any such pane on stage.
  const pane: HTMLElement | null = mount?.querySelector<HTMLElement>(spec.selector) ?? document.querySelector<HTMLElement>(spec.selector);
  if (pane === null) return `${subject} ${verb}: no ${spec.named} pane`;
  if (verb === 'sort') {
    if (arg === '') return `${subject} sort <column> [asc|desc]`;
    const dir: 'asc' | 'desc' = (words[2] ?? 'asc').toLowerCase() === 'desc' ? 'desc' : 'asc';
    pane.dispatchEvent(new CustomEvent('argus:roster', { detail: { op: 'sort', key: arg, dir } }));
    return `${subject} sorted by ${arg} ${dir}`;
  }
  const text: string = arg === 'off' ? '' : words.slice(1).join(' ');
  pane.dispatchEvent(new CustomEvent('argus:roster', { detail: { op: 'filter', text } }));
  return text === '' ? `${subject} filter off` : `${subject} filtered: ${text}`;
}

/**
 * Runs the `view` subject verb by clicking the matching gutter button and resetting `replayPanes`.
 *
 * @param verb - The lowered view preset name.
 * @param extension - The composition's language, when one is installed.
 * @returns The status message.
 */
function viewSubject_run(verb: string, extension: LanguageExtension | null): string {
  const views: Record<string, ViewSpec> = { files: { button: 'gutter-files', primary: 'files' }, ...(extension?.views ?? {}) };
  const view: ViewSpec | undefined = Object.hasOwn(views, verb) ? views[verb] : undefined;
  if (view === undefined) return `view: unknown given '${verb}' (${Object.keys(views).join('|')})`;
  document.getElementById(view.button)?.click();
  // During a desktop replay the preset's primary pane is ordinal %1.
  if (replayPanes !== null) {
    replayPanes.length = 0;
    replayPanes.push(view.primary);
  }
  return `view ${verb}`;
}

/**
 * The frame's own subjects that act on no one pane: VIEW, HEADER, CONSOLE, and a listing's SORT and FILTER.
 *
 * @param host - The surface bindings.
 * @param sentence - The sentence.
 * @param subject - Its subject.
 * @param words - Its words.
 * @param verb - Its verb, lowered.
 * @param arg - Its first argument, lowered.
 * @param extension - The composition's language, when one is installed.
 * @returns The result text; undefined when the subject is not one of these, or the verb is not theirs.
 */
function frameSubject_run(host: ArgusHost, sentence: Sentence, subject: string, words: readonly string[], verb: string, arg: string, extension: LanguageExtension | null): string | undefined {
  if (subject === 'view') return viewSubject_run(verb, extension);
  if (subject === 'header') return headerVerb_run(verb);
  if (subject === 'console') return consoleVerb_run(host, verb, arg);
  const listings: Record<string, ListingSpec> = { file: { selector: '.pane-files', named: 'files' }, ...(extension?.listings ?? {}) };
  const listing: ListingSpec | undefined = Object.hasOwn(listings, subject) ? listings[subject] : undefined;
  if (listing !== undefined && (verb === 'sort' || verb === 'filter')) {
    return listingVerb_run(host, sentence, subject, words, verb, arg, listing);
  }
  return undefined;
}

/**
 * Splits a pane in the requested direction and records the newly created pane during replay.
 *
 * @param host - The surface bindings.
 * @param paneId - The target pane id.
 * @param arg - The split side argument.
 * @returns The status message.
 */
function paneSplit_run(host: ArgusHost, paneId: string, arg: string): string {
  if (!side_is(arg)) return 'pane split left|right|above|below';
  const beforeIds: Set<string> = new Set(host.panes_shown());
  if (!control_click(host, paneId, splitSelector_format(arg))) return `pane split: '${paneId}' has no drawer`;
  const created: string | undefined = host.panes_shown().find((id: string): boolean => !beforeIds.has(id));
  if (created !== undefined && replayPanes !== null) replayPanes.push(created);
  return `split ${arg}: ${created ?? '(no pane created)'}`;
}

/**
 * Resizes a pane in the requested direction by a percentage step.
 *
 * @param host - The surface bindings.
 * @param paneId - The target pane id.
 * @param arg - The focus direction word.
 * @param stepWord - The optional percentage word.
 * @returns The status message.
 */
function paneResize_run(host: ArgusHost, paneId: string, arg: string, stepWord: string | undefined): string {
  const side: Side | null = side_findByFocusWord(arg);
  if (side === null) return 'pane resize left|right|up|down [percent]';
  const percent: number = stepWord !== undefined ? Number(stepWord) : 5;
  if (!Number.isFinite(percent) || percent <= 0 || percent > 70) return 'pane resize: the step is a percent, 1 to 70';
  return host.pane_resize(paneId, side, percent / 100);
}

/**
 * Focuses the last pane, a named `@id` pane, or the nearest pane in a direction.
 *
 * @param host - The surface bindings.
 * @param arg - The focus argument.
 * @returns The status message.
 */
function paneFocus_run(host: ArgusHost, arg: string): string {
  if (arg === 'last') return host.focus_last() ?? 'pane focus last: no pane was focused before this one';
  if (arg.startsWith('@')) {
    return host.focus_set(arg.slice(1)) ? `focused ${arg.slice(1)}` : `no pane '${arg.slice(1)}'`;
  }
  const moved: string | null = focus_move(host, arg);
  return moved !== null ? `focused ${moved}` : `pane focus: nothing ${arg} of here`;
}

/**
 * Runs `pane bind` or `pane claim` on a target pane.
 *
 * @param host - The surface bindings.
 * @param verb - Either `'bind'` or `'claim'`.
 * @param arg - The lowered first argument.
 * @param paneId - The target pane id.
 * @returns The status message.
 */
function paneBindOrClaim_run(host: ArgusHost, verb: 'bind' | 'claim', arg: string, paneId: string): string {
  if (verb === 'bind') {
    if (!['unlinked', 'fs', 'viewer'].includes(arg)) return 'pane bind unlinked|fs|viewer';
    return control_click(host, paneId, `.drawer-bind[data-bind="${arg}"]`) ? `bind ${arg}` : 'pane bind: no drawer';
  }
  const pill: Record<string, string> = { files: '.empty-go-files', ...(extension?.claims ?? {}) };
  const selector: string | undefined = Object.hasOwn(pill, arg) ? pill[arg] : undefined;
  if (selector === undefined) return `pane claim ${Object.keys(pill).join('|')}`;
  return control_click(host, paneId, selector) ? `claiming ${paneId} as ${arg}` : `pane claim: '${paneId}' is not an unlinked pane`;
}

/**
 * Runs `pane zoom` or `pane close` on a target pane.
 *
 * @param host - The surface bindings.
 * @param verb - Either `'zoom'` or `'close'`.
 * @param arg - The lowered first argument.
 * @param paneId - The target pane id.
 * @returns The status message.
 */
function paneDrawerAction_run(host: ArgusHost, verb: 'zoom' | 'close', arg: string, paneId: string): string {
  if (verb === 'zoom') return control_click(host, paneId, '.drawer-zoom') ? `zoomed ${paneId}` : 'pane zoom: no drawer';
  if (arg === 'all') return paneCloseAll_run(host);
  return control_click(host, paneId, '.drawer-close') ? `closed ${paneId}` : 'pane close: no drawer';
}

/**
 * Runs a verb on the `pane` subject.
 *
 * @param host - The surface bindings.
 * @param words - The sentence words.
 * @param verb - The lowered verb.
 * @param arg - The lowered first argument.
 * @param paneId - The target pane id.
 * @returns The status message.
 */
function paneVerb_run(host: ArgusHost, words: readonly string[], verb: string, arg: string, paneId: string): string {
  if (verb === 'split') return paneSplit_run(host, paneId, arg);
  if (verb === 'move') return side_is(arg) ? host.pane_move(paneId, arg) : 'pane move left|right|above|below';
  if (verb === 'zoom' || verb === 'close') return paneDrawerAction_run(host, verb, arg, paneId);
  if (verb === 'bind' || verb === 'claim') return paneBindOrClaim_run(host, verb, arg, paneId);
  if (verb === 'flip') return host.pane_flip(paneId);
  if (verb === 'resize') return paneResize_run(host, paneId, arg, words[2]);
  if (verb === 'focus') return paneFocus_run(host, arg);
  return `pane: unknown verb '${verb}'`;
}

/**
 * Runs a navigation or binding control click on a files pane (`follow`, `root`, `home`, `back`).
 *
 * @param host - The surface bindings.
 * @param filesId - The resolved files pane id.
 * @param verb - The navigation verb.
 * @returns The status message.
 */
function fileNavVerb_run(host: ArgusHost, filesId: string, verb: 'follow' | 'root' | 'home' | 'back'): string {
  const clicked: boolean = verb === 'follow' || verb === 'root'
    ? cwdBind_click(host, filesId, verb === 'follow')
    : control_click(host, filesId, verb === 'home' ? '.files-home' : '.files-back');
  return clicked ? `file ${verb}` : `file ${verb}: not offered by '${filesId}'`;
}

/**
 * Runs a row action (`download` or `delete`) on a files pane.
 *
 * @param host - The surface bindings.
 * @param filesId - The resolved files pane id.
 * @param verb - Either `'download'` or `'delete'`.
 * @returns The status message.
 */
function fileRowVerb_run(host: ArgusHost, filesId: string, verb: 'download' | 'delete'): string {
  const acted: boolean = verb === 'download' ? host.file_download(filesId) : host.file_delete(filesId);
  return acted ? `file ${verb}` : `file ${verb}: nothing indicated`;
}

/**
 * Runs a verb on the `file` subject.
 *
 * @param host - The surface bindings.
 * @param words - The sentence words.
 * @param verb - The lowered verb.
 * @param paneId - The resolved target pane id.
 * @returns The status message.
 */
function fileVerb_run(host: ArgusHost, words: readonly string[], verb: string, paneId: string): string {
  // The subject names the kind: a focused image or graph beside the browser is not where `file` acts.
  const filesId: string | null = kindPane_resolve(host, paneId, ['files', 'catalogue']);
  if (filesId === null) return `file ${verb}: no files pane on stage`;
  if (verb === 'list' || verb === 'cards' || verb === 'preview') {
    return modePill_setTo(host, filesId, '.files-view', verb.toUpperCase()) ? `file ${verb}` : `file ${verb}: no files mode frame`;
  }
  if (verb === 'open') {
    const path: string = words.slice(1).join(' ');
    if (path === '') return 'file open <folder>';
    return host.files_open(filesId, path) ? `file open ${path}` : `file open: '${filesId}' is not a files pane`;
  }
  if (verb === 'follow' || verb === 'root' || verb === 'home' || verb === 'back') return fileNavVerb_run(host, filesId, verb);
  if (verb === 'download' || verb === 'delete') return fileRowVerb_run(host, filesId, verb);
  return 'file home|back|download|delete|sort|filter|follow|root|list|cards|preview';
}

/**
 * The subjects that act on one pane, the target resolved: PANE and FILE.
 *
 * @param host - The surface bindings.
 * @param subject - The sentence's subject.
 * @param words - Its words.
 * @param verb - Its verb, lowered.
 * @param arg - Its first argument, lowered.
 * @param paneId - The pane it acts on.
 * @returns The result text; null when the session owns the line.
 */
function paneSubject_run(host: ArgusHost, subject: string, words: readonly string[], verb: string, arg: string, paneId: string): string | null {
  if (subject === 'pane') return paneVerb_run(host, words, verb, arg, paneId);
  if (subject === 'file') return fileVerb_run(host, words, verb, paneId);
  return null;
}

/**
 * A relayed line's answer, as the session carries it back to the shell that typed it.
 *
 * @example
 * ```ts
 * const answer: RelayedAnswer = { rendered: 'stratus oci: MODE READ', status: 'ok' };
 * ```
 */
export interface RelayedAnswer {
  /** What the line answered. */
  rendered: string;
  /** Whether the shell reads it as an answer or a failure. */
  status: 'ok' | 'error';
}

/**
 * A relayed line's answer as the shell that typed it reads it: failed when
 * the run said so (a refused MANAGE, in the line or in a desktop it
 * loaded), never by what its words say.
 *
 * @param answer - What the line answered here.
 * @param run - The run it answered in.
 * @returns The answer, with its status.
 *
 * @example
 * ```ts
 * relayedAnswer_make(answer, run).status; // 'error' when the run failed
 * ```
 */
export function relayedAnswer_make(answer: string, run: ArgusLineRun): RelayedAnswer {
  return { rendered: answer, status: run.failed ? 'error' : 'ok' };
}

/** Where a line run on this page came from: typed or pressed here, or relayed from a shell elsewhere on the session. */
export type LineOrigin = 'here' | 'relayed';

/**
 * One run of an ARGUS line and every line it runs in turn (a desktop's, a
 * view's): where it came from, which they all keep, and whether an
 * operation in it failed, which stops a replay and fails the whole.
 *
 * @example
 * ```ts
 * const run: ArgusLineRun = argusLineRun_make('relayed');
 * ```
 */
export interface ArgusLineRun {
  /** Where the line came from. */
  readonly origin: LineOrigin;
  /** Whether an operation in the run failed. */
  failed: boolean;
}

/**
 * A run for a line, from where it came.
 *
 * @param origin - Typed or pressed here, or relayed.
 * @returns The run, nothing failed yet.
 *
 * @example
 * ```ts
 * await argusLine_run(host, line, undefined, argusLineRun_make('relayed'));
 * ```
 */
export function argusLineRun_make(origin: LineOrigin): ArgusLineRun {
  return { origin, failed: false };
}

/** What a relayed line that needs MANAGE is told: the door asks only for an act on this page. */
export const RELAYED_MANAGE_REFUSAL: string = 'stratus oci manage: refused: a line from elsewhere on the session never asks your password on this page; say it in this page\'s console, or press the control here';

/**
 * `stratus oci manage` in the cloud session: asks the password once and raises it.
 *
 * @param host - The surface.
 * @param mode - Whether the session is MANAGE already.
 * @param run - The run the line is part of; a cancelled door fails it.
 * @returns What happened.
 */
async function manageMode_raise(host: ArgusHost, mode: boolean, run: ArgusLineRun): Promise<string> {
  if (mode) return 'stratus oci: MODE MANAGE already';
  if (await host.elevate_ask('stratus oci manage')) return 'stratus oci: MODE MANAGE';
  // The door cancelled is an operation that failed: a replay stops here, as a refusal does.
  run.failed = true;
  return 'stratus oci manage: not raised; MODE READ';
}

/** Validated argument for `stratus oci`. */
interface StratusValidation {
  /** Validation error message, or null when valid. */
  error: string | null;
  /** The validated mode word (`'read'`, `'manage'`, or `undefined`). */
  said: 'read' | 'manage' | undefined;
}

/**
 * Validates the arguments to `stratus` and returns either an error string or the parsed mode word (`'read'`, `'manage'`, or `undefined`).
 *
 * @param words - The words after `stratus`.
 * @returns An error message or the validated mode word.
 */
function stratusArgs_validate(words: readonly string[]): StratusValidation {
  const cloud: string = (words[0] ?? 'oci').toLowerCase();
  if (cloud !== 'oci') return { error: `stratus: ${cloud}: the only cloud is oci`, said: undefined };
  if (words.length > 2) return { error: 'stratus oci: takes one word, read or manage', said: undefined };
  const raw: string | undefined = words[1]?.toLowerCase();
  if (raw !== undefined && raw !== 'read' && raw !== 'manage') {
    return { error: `stratus oci: ${raw}: unknown word (read looks only; manage may build, tear down and spend, after your password)`, said: undefined };
  }
  return { error: null, said: raw };
}

/**
 * Handles `stratus` and `chris` session-switching and mode-raising commands, returning synchronously when no session switch or elevation is needed.
 *
 * @param host - The surface bindings.
 * @param subject - Either `'stratus'` or `'chris'`.
 * @param words - The words after the subject.
 * @param run - The line run state.
 * @returns The status message, a promise when switching sessions or raising mode, or null for a line that is the session's.
 */
function sessionSwitch_run(host: ArgusHost, subject: string, words: readonly string[], run: ArgusLineRun): Promise<string> | string | null {
  // In the cloud session `chris` is its verb too: alone it goes back to ChRIS, with words it is the session's line.
  if (subject === 'chris' && words.length > 0 && host.manage_is() !== null) return null;
  if (subject === 'chris') return words.length === 0 ? host.session_switch('chris', false) : 'chris: takes no words (it returns to your ChRIS session)';
  const { error, said } = stratusArgs_validate(words);
  if (error !== null) return error;
  // The door opens only for an act on this page: a line relayed from a shell elsewhere never asks the password here.
  if (said === 'manage' && run.origin === 'relayed' && host.manage_is() !== true) { run.failed = true; return RELAYED_MANAGE_REFUSAL; }
  // In the cloud session already: `manage` asks the password once and raises it; the rest says where it stands (D14).
  const mode: boolean | null = host.manage_is();
  if (mode !== null) {
    if (said === 'manage') return manageMode_raise(host, mode, run);
    return `stratus oci: this is your cloud session, MODE ${mode ? 'MANAGE' : 'READ'}${mode ? '' : ' (stratus oci manage asks your password once)'}`;
  }
  return host.session_switch('stratus', said === 'manage');
}

/**
 * Handles synchronous top-level subjects checked before frame subjects (`argus`, `back`, `trek`, `attach`, `dashboard`, `launcher`).
 *
 * @param host - The surface bindings.
 * @param subject - The sentence's subject.
 * @param words - The words after the subject.
 * @param verb - The lowered first word.
 * @param arg - The lowered second word.
 * @returns The result text, `null` when the session owns the line, or `undefined` when not one of these subjects.
 */
function directSubject_run(host: ArgusHost, subject: string, words: readonly string[], verb: string, arg: string): string | null | undefined {
  if (subject === 'argus') return verb === 'keys' ? keysHelp_text() : VERB_LINES.join('\n');
  if (subject === 'back') {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return 'back';
  }
  if (subject === 'trek') {
    const fullLine: string = ['trek', ...words].join(' ');
    return trekLine_isGame(fullLine) ? host.trek_open(fullLine) : null;
  }
  if (subject === 'attach') return attachLines_compose(host, verb === '--reveal' || arg === '--reveal');
  if (subject === 'dashboard' || subject === 'launcher') {
    host.launcher_enter();
    return 'dashboard';
  }
  return undefined;
}

/**
 * Handles synchronous reference and capacity subjects (`help`, `notes`, `capacity`) checked after composition extensions.
 *
 * @param host - The surface bindings.
 * @param subject - The sentence's subject.
 * @param words - The words after the subject.
 * @param verb - The lowered first word.
 * @returns The result text, or `undefined` when not one of these subjects.
 */
function postExtensionSubject_run(host: ArgusHost, subject: string, words: readonly string[], verb: string): string | undefined {
  if (subject === 'help' || subject === 'notes') return pages_handle(host, subject, verb);
  if (subject === 'capacity') return verb === 'pane' ? host.capacity_open(words[1] ?? '') : 'capacity pane [<family>]';
  return undefined;
}

const SESSION_SUBJECTS: ReadonlySet<string> = new Set(['stratus', 'chris']);

/**
 * Runs one argus-language line.
 *
 * @param host - The surface bindings.
 * @param line - The raw line (already known to start with a reserved subject).
 * @param parsed - The line's words when the caller has split it already, so it is split once.
 * @param run - Where it came from (a relayed line never opens the door), and whether an operation in it failed.
 * @returns The result text to print; null when the session owns the line.
 *
 * @example
 * ```ts
 * await argusLine_run(host, 'stratus oci manage', undefined, argusLineRun_make('relayed')); // RELAYED_MANAGE_REFUSAL in READ
 * ```
 */
export async function argusLine_run(host: ArgusHost, line: string, parsed?: readonly string[], run: ArgusLineRun = argusLineRun_make('here')): Promise<string | null> {
  const sentence: Sentence | null = parsed === undefined ? sentence_parse(line) : sentence_build(parsed);
  if (sentence === null) return null;
  const { subject, words } = sentence;
  const verb: string = (words[0] ?? '').toLowerCase();
  const arg: string = (words[1] ?? '').toLowerCase();

  const direct: string | null | undefined = directSubject_run(host, subject, words, verb, arg);
  if (direct !== undefined) return direct;
  if (SESSION_SUBJECTS.has(subject)) return sessionSwitch_run(host, subject, words, run);

  const framed: string | undefined = frameSubject_run(host, sentence, subject, words, verb, arg, extension);
  if (framed !== undefined) return framed;

  // A composition's subject: its handler, given the pane once it is asked for.
  if (extension !== null && !FRAME_SUBJECTS.has(subject)) {
    const handled: Promise<string | null> | string | null | undefined = extension.run(host, sentence, (): string | null => target_resolve(host, sentence.target));
    if (handled !== undefined) return handled;
  }

  const post: string | undefined = postExtensionSubject_run(host, subject, words, verb);
  if (post !== undefined) return post;
  if (subject === 'desktop') return desktop_handle(host, verb, words[1], run);

  // Everything below acts on a pane.
  const paneId: string | null = target_resolve(host, sentence.target);
  if (paneId === null) return `${subject}: no target pane (nothing focused?)`;
  return paneSubject_run(host, subject, words, verb, arg, paneId);
}

/**
 * The two reference pages: `help` (typed, the tables answer here; `pane`
 * opens the KEYS pane) and `notes` (`pane` opens the NOTES pane; bare
 * `notes`, like bare `help`, is the kernel's).
 *
 * @param host - The surface.
 * @param subject - `help` or `notes`.
 * @param verb - The word after it.
 * @returns What happened, or the verbs the subject takes.
 */
function pages_handle(host: ArgusHost, subject: string, verb: string | undefined): string {
  if (subject === 'notes') return verb === 'pane' ? host.notes_open() : 'notes pane';
  if (verb === 'keys') return keysHelp_text();
  if (verb === 'verbs') return VERB_LINES.join('\n');
  if (verb === 'pane') return host.help_open();
  return 'help pane|keys|verbs';
}

/**
 * What a view received from someone else may run: the stage's own words,
 * never the session's. A link or a colleague's file is a script in the
 * receiver's name; the console also reaches `rm` and `pacs pull`, so a view
 * that asks for anything but panes, folders shown and a graph's view is
 * refused whole (law a-view-is-a-script). Null: every verb of the subject.
 */
export const VIEW_LINES_ALLOWED: Readonly<Record<string, ReadonlySet<string> | null>> = {
  view: null,
  pane: null,
  dag: null,
  node: new Set(['enter', 'immerse', 'back', 'clear']),
  file: new Set(['open', 'list', 'cards', 'preview', 'sort', 'filter', 'follow', 'root']),
  desktop: new Set(['clear']),
  header: null,
  console: new Set(['open', 'close', 'toggle', 'height']),
};

/**
 * Why a received view may not run a line, from the line's words.
 *
 * @param words - The line's words, split once (`line_split`).
 * @returns The refusal, or null when it may run.
 *
 * @example
 * ```typescript
 * viewWords_refusal(['file', 'delete']); // 'file delete is not part of a view'
 * ```
 */
export function viewWords_refusal(words: readonly string[]): string | null {
  const subject: string = words[0] ?? '';
  if (!(subject in VIEW_LINES_ALLOWED)) return 'not a view line: it would run in your session';
  const verbs: ReadonlySet<string> | null | undefined = VIEW_LINES_ALLOWED[subject];
  if (verbs === null || verbs === undefined) return null;
  // A pane named first (`%1`, `@id`) is not the verb.
  const verb: string = (/^[%@]/.test(words[1] ?? '') ? words[2] : words[1]) ?? '';
  return verbs.has(verb) ? null : `${subject} ${verb} is not part of a view`;
}

/** A view's commands as read, and the words of each. */
interface ViewLines {
  /** The commands, as written. */
  lines: string[];
  /** Each command's words; null where a quote is left open. */
  parsed: Array<string[] | null>;
}

/**
 * Reads a view's commands, and each command's words. A view that says its
 * values are quoted is read so: a command ends at a newline outside quotes,
 * and is split into its words once, the same words for the allow-list and
 * for the run. A view from before values were quoted is read as it was
 * written: line by line, word by word at each space.
 *
 * @param script - The view.
 * @returns Its commands, and each one's words (null where a quote is left open).
 */
function viewLines_read(script: string): ViewLines {
  const quoted: boolean = script.split('\n').some((line: string): boolean => line.trim() === VIEW_QUOTED_MARK);
  const lines: string[] = quoted ? script_commands(script) : script.split('\n').map((line: string): string => line.trim()).filter((line: string): boolean => line !== '' && !line.startsWith('#'));
  return { lines, parsed: lines.map((line: string): string[] | null => (quoted ? line_split(line) : words_legacy(line))) };
}

/** Whether a line's answer says it could not be done (a usage line, or `x: no …`). */
function viewAnswer_failed(answer: string): boolean {
  return /^[\w-]+( [\w%@-]+)?: (no |unknown|not |nothing|cannot)/i.test(answer) || /^[\w-]+ [\w|<>%@ []+\|/.test(answer);
}

/**
 * A received view passed through the allow-list and asked of the operator.
 *
 * @param lines - The view's lines.
 * @param parsed - Each line's words; null for one with a quote left open.
 * @param received - Where it came from.
 * @returns Why it does not run; null when the operator ran it.
 *
 * @example
 * ```ts
 * const declined: string | null = await viewReceived_approve(lines, parsed, 'a link');
 * ```
 */
async function viewReceived_approve(lines: readonly string[], parsed: ReadonlyArray<string[] | null>, received: string): Promise<string | null> {
  const refusals: Map<number, string> = new Map();
  lines.forEach((_line: string, index: number): void => {
    const words: string[] | null = parsed[index] ?? null;
    const refused: string | null = words === null ? 'a quote is left open' : viewWords_refusal(words);
    if (refused !== null) refusals.set(index, refused);
  });
  const run: boolean = await viewSheet_ask(lines, refusals, received);
  if (refusals.size > 0) return `a view from ${received} was refused: ${[...refusals.values()][0] ?? ''}`;
  return run ? null : `a view from ${received} was not run`;
}

/**
 * Runs a view's lines in order, stopping at the first that cannot be done
 * and saying why. A received view first passes the allow-list and asks the
 * operator, and its display modes hold for the visit only.
 *
 * @param host - The surface.
 * @param script - The view.
 * @param received - From a link or a colleague's file: where from; null for the operator's own.
 * @param run - The run the view is part of: each of its lines runs in it (relayed stays relayed), and one that fails stops it.
 * @returns What ran, or why it stopped.
 */
export async function viewScript_run(host: ArgusHost, script: string, received: string | null, run: ArgusLineRun = argusLineRun_make('here')): Promise<string> {
  const { lines, parsed } = viewLines_read(script);
  if (lines.length === 0) return 'the view holds no lines';
  if (received !== null) {
    const declined: string | null = await viewReceived_approve(lines, parsed, received);
    // A view refused or not run fails the run it is part of: the replay that loaded it stops there.
    if (declined !== null) { run.failed = true; return declined; }
    host.viewModes_hold(true);
  }
  replayPanes = [];
  const ran: string[] = [];
  try {
    for (const [index, line] of lines.entries()) {
      const words: string[] | null = parsed[index] ?? null;
      const answer: string | null = words === null ? 'a quote is left open' : await argusLine_run(host, line, words, run);
      // A failed operation stops the replay by its status, never by its words.
      if (answer === null || words === null || run.failed || viewAnswer_failed(answer)) {
        return [...ran, `${line}  →  ${answer ?? 'not a view line'}`, `stopped here: ${answer ?? 'not a view line'}`].join('\n');
      }
      ran.push(`${line}  →  ${answer}`);
      // Let the layout settle between structural verbs.
      await new Promise((resolve): void => { window.setTimeout(resolve, 60); });
    }
  } finally {
    replayPanes = null;
    // The held modes come back once the view's lines are done; the view's
    // own stay on stage for this visit.
    if (received !== null) window.setTimeout((): void => host.viewModes_hold(false), 1500);
  }
  return ran.join('\n');
}

/**
 * The desktop verbs: save/load/show/list/delete over the dual store.
 *
 * @param host - The surface.
 * @param verb - The verb.
 * @param name - The desktop, when one is named.
 * @param run - The run the line is part of; a load replays its lines in it.
 * @returns What happened.
 */
/**
 * Lists the saved desktop names from `localStorage`.
 *
 * @returns The sorted list of names, or `'(no desktops saved)'`.
 */
function desktopList_format(): string {
  const names: string[] = [];
  for (let index: number = 0; index < window.localStorage.length; index++) {
    const key: string | null = window.localStorage.key(index);
    if (key?.startsWith(DESKTOP_PREFIX)) names.push(key.slice(DESKTOP_PREFIX.length));
  }
  return names.length > 0 ? names.sort().join('\n') : '(no desktops saved)';
}

/**
 * Saves the current desktop to `localStorage` and writes through to CFS.
 *
 * @param host - The surface bindings.
 * @param name - The desktop name.
 * @returns The status message.
 */
async function desktopSave_run(host: ArgusHost, name: string): Promise<string> {
  const script: string = host.desktop_serialize();
  try {
    window.localStorage.setItem(DESKTOP_PREFIX + name, script);
  } catch {
    return 'desktop save: local storage refused the write';
  }
  // Write-through to the durable layer, honestly reported either way.
  const encoded: string = window.btoa(unescape(encodeURIComponent(script)));
  const kept: SessionAnswer = await host.session_run(
    `config write ${home_path(`${DESKTOP_CFS_DIR}/${name}.desk`)} ${encoded}`,
  );
  return `saved '${name}' (local${kept.ok ? ' + CFS' : '; CFS unavailable: ' + (kept.text.trim().split('\n')[0] ?? '')})`;
}

/**
 * Loads a desktop by path (from ChRIS) or by saved name (from `localStorage` or CFS) and runs its view script.
 *
 * @param host - The surface bindings.
 * @param name - The desktop name or file path.
 * @param run - The line run state.
 * @returns The status message.
 */
async function desktopLoad_run(host: ArgusHost, name: string, run: ArgusLineRun): Promise<string> {
  // A path is a file in ChRIS: a colleague's view, or one of the
  // operator's own kept outside the desktops folder.
  if (name.includes('/')) {
    const read: SessionAnswer = await host.session_run(`cat ${name.startsWith('~/') ? home_path(name.slice(2)) : path_write(name)}`);
    if (!read.ok || read.text.trim() === '') return `desktop load: cannot read ${name}`;
    const text: string = read.text;
    const me: string = (host.identity_get() ?? '').split('@')[0] ?? '';
    const own: boolean = me !== '' && (name === '~' || name.startsWith('~/') || name.startsWith(`/home/${me}/`));
    return `loaded ${name}\n${await viewScript_run(host, text, own ? null : name, run)}`;
  }
  let script: string | null = window.localStorage.getItem(DESKTOP_PREFIX + name);
  if (script === null) {
    const remote: SessionAnswer = await host.session_run(`cat ${home_path(`${DESKTOP_CFS_DIR}/${name}.desk`)}`);
    if (remote.ok && remote.text.trim().length > 0) script = remote.text;
  }
  if (script === null) return `(no desktop '${name}')`;
  return `loaded '${name}'\n${await viewScript_run(host, script, null, run)}`;
}

/**
 * The desktop verbs: save/load/show/list/delete over the dual store.
 *
 * @param host - The surface.
 * @param verb - The verb.
 * @param name - The desktop, when one is named.
 * @param run - The run the line is part of; a load replays its lines in it.
 * @returns What happened.
 */
function desktop_handle(host: ArgusHost, verb: string, name: string | undefined, run: ArgusLineRun): Promise<string> | string {
  if (verb === 'list') return desktopList_format();
  if (verb === 'show') {
    if (name === undefined) return host.desktop_serialize();
    return window.localStorage.getItem(DESKTOP_PREFIX + name) ?? `(no desktop '${name}')`;
  }
  if (verb === 'clear') {
    host.stage_keep();
    const closed: string = paneCloseAll_run(host);
    host.launcher_enter();
    replayPanes = [];
    return `your screen is kept in PANES; ${closed}; at the dashboard`;
  }
  if (verb === 'share') return viewScript_compose(host.desktop_serialize());
  if (name === undefined) return `desktop ${verb} <name>`;
  if (verb === 'save') return desktopSave_run(host, name);
  if (verb === 'delete') {
    window.localStorage.removeItem(DESKTOP_PREFIX + name);
    return `deleted '${name}' (local; a CFS copy, if any, is yours to rm)`;
  }
  if (verb === 'load') return desktopLoad_run(host, name, run);
  return 'desktop save|load|show|list|delete [name] · load <ChRIS file> · clear · share';
}
