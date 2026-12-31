/**
 * @file The script screen's face: what the owners it holds (its seats, its
 * pricing, its library) read of it, live, and do on it. Each read is a
 * getter over the screen's own field at the moment it is read, never a
 * copy; each act is the screen's own method, dispatched on the screen, so
 * a screen built on this one (the VM controller) answers with its
 * overrides. Two fields are written through it, each by name: `edited`
 * (a form changed a line) and `steps` (the seats derived again).
 *
 * Key components:
 * - `ScriptFace`: what an owner may read and do.
 *
 * Typical usage:
 * ```ts
 * const seat: NetSeat = new NetSeat(face);
 * ```
 *
 * Dependencies: the screen builds its face (`ScriptScreen`), the owners take it.
 *
 * @module
 */
import type { ChrisStatusRow } from '@fnndsc/menu';

import { ScriptEdits } from './edits.js';
import type { OpenAsk, ScriptHooks, LineBusy, LineStandings, StepLogFrom, DraftRestored, VmRunsRead } from './hooks.js';
import type { ScriptLog } from './log.js';
import type { ScriptLine, ScriptStep } from './model.js';
import type { ScreenParts } from './parts.js';
import { ScreenPricing } from './pricing.js';
import { LineRows } from './rows.js';
import type { ScriptSettings } from './settings.js';
import { ScreenTimers } from './timers.js';
import { VmSeat } from './vmSeat.js';
import type { ReadHold } from '../takeover/tier.js';

/**
 * What the script screen's owners read of it and do on it.
 *
 * @example
 * ```ts
 * constructor(private readonly face: ScriptFace) {}
 * ```
 */
export interface ScriptFace {
  /** Whether an act is under way here: a line in the lane, a question standing, or a step's task running; commits wait. */
  readonly acting_is: () => boolean;
  /** The screen's ask. */
  readonly ask: OpenAsk | null;
  /** The screen's body_draw. */
  readonly body_draw: () => void;
  /** The seat a BUILD ended on in this screen, so its receipt says it was built here and read back. */
  readonly builtHere: string | null;
  /** The line running, and since when. */
  readonly busy: LineBusy | null;
  /** What the line in flight has printed, for the refusal's why. */
  readonly busyOut: string[];
  /** The screen's chrisPlan_show. */
  readonly chrisPlan_show: (text: string) => void;
  /** The screen's chrisRow_get. */
  readonly chrisRow_get: (vm: string) => ChrisStatusRow | null;
  /** What runs of each ChRIS the script names, as `chris status` read it from the ChRIS: USERS' accounts and CHRIS's runs, beside their lines, as on the VM controller. */
  readonly chrisSeen: Map<string, ChrisStatusRow>;
  /** Whose cost the header prices: the VMs the script declares (every VM before a script is open); a machine's own screen prices that machine. */
  readonly costScope_get: () => ReadonlyArray<string> | null;
  /** The screen's cost_redraw. */
  readonly cost_redraw: () => void;
  /** The screen's declaredBuild_send. */
  readonly declaredBuild_send: (declared: string, built: string, step: string) => Promise<void>;
  /** Whether the seat's declaration is held by this host alone (the VM controller reads it from the row); false where nothing says. */
  readonly declaredHere_is: (_step: ScriptStep) => boolean;
  /** The kept edits laid over the script, with when: said on the seat until SAVE or the next read. */
  readonly draftRestored: DraftRestored | null;
  /** Whether a form changed a line since the file was read. */
  edited: boolean;
  /** The screen's ScriptEdits. */
  readonly edits: ScriptEdits;
  /** The screen's errand_make. */
  readonly errand_make: (ask: OpenAsk) => HTMLElement;
  /** The seat whose task this screen follows with no line in its lane (its question answered here), until it no longer runs. */
  readonly followStep: string | null;
  /** The screen's header_draw. */
  readonly header_draw: () => void;
  /** How a line that would act is drawn in this session: asked, held, or standing. */
  readonly hold_derive: (line: string) => ReadHold;
  /** The host's verbs. */
  readonly hooks: ScriptHooks;
  /** Whether the screen was left: a read that answers after that still redraws it, and must not retitle the tab the page has again. */
  readonly left: boolean;
  /** The line as it will run, and its state. */
  readonly lineBox_make: (line: ScriptLine) => HTMLElement;
  /** Redraws the line's box and the header after an edit, without losing the field's focus. */
  readonly lineShown_redraw: (line: ScriptLine) => void;
  /** The screen's line_send. */
  readonly line_send: (line: string, step: string | null, keepLog?: boolean) => Promise<boolean>;
  /** The screen's lines. */
  readonly lines: ScriptLine[];
  /** The screen's log_add. */
  readonly log_add: (text: string, kind: 'sent' | 'out' | 'ask' | 'answer' | 'note') => void;
  /** Whether a declaring seat offers DECLARE beside BUILD: the script screen does (declaring is authoring there); a machine's own screen offers BUILD alone (a-change-is-a-loop, clause 3). */
  readonly offerDeclare_is: () => boolean;
  /** Whether an edit is offered SAVE apart (the script screen); a screen whose commit writes the script first offers none. */
  readonly offerSave_is: () => boolean;
  /** The screen's parts. */
  readonly parts: ScreenParts;
  /** The script open, or `''` for the library alone. */
  readonly path: string;
  /** The screen's ScreenPricing. */
  readonly pricing: ScreenPricing;
  /** The script as it was read (or last saved): an edit is said against it. */
  readonly readText: string;
  /** The screen's reading. */
  readonly reading: object | null;
  /** The screen's LineRows. */
  readonly rows: LineRows;
  /** The note a step whose task runs now wears, or null. */
  readonly runningNote_make: (step: ScriptStep) => HTMLElement | null;
  /** The screen's runs_get. */
  readonly runs_get: (name: string) => VmRunsRead | null;
  /** Writes the working copy under `/scripts/mine/`, as the editor saves: a line, echoed and run. */
  readonly save_send: () => Promise<void>;
  /** The screen's screen_draw. */
  readonly screen_draw: () => void;
  /** The screen's script_open. */
  readonly script_open: (path: string) => Promise<void>;
  /** The script's settings and their values. */
  readonly scriptSettings: ScriptSettings;
  /** The screen's log. */
  readonly log: ScriptLog;
  /** The rail, drawn again. */
  readonly rail_draw: () => void;
  /** Reads the script's standing again. */
  readonly standings_refresh: () => Promise<void>;
  /** The screen's side_make. */
  readonly side_make: (step: ScriptStep) => HTMLElement;
  /** The screen's status_read. */
  readonly status_read: (path: string, text?: string | null) => Promise<LineStandings | null>;
  /** Which line printed each seat's output, and when. */
  readonly stepLogFrom: Map<string, StepLogFrom>;
  /** What each step's lines printed, for its body. */
  readonly stepLogs: Map<string, string[]>;
  /** The screen's steps. */
  steps: ScriptStep[];
  /** The screen's steps_derive. */
  readonly steps_derive: (lines: ReadonlyArray<ScriptLine>) => ScriptStep[];
  /** The screen's clocks, its own and those of a screen that extends it: stopped together when it is left. */
  readonly timers: ScreenTimers;
  /** Whether VM BUILD's body carries the lock and the undoing (a screen with a TEARDOWN seat of its own says no). */
  readonly undoing_shown: () => boolean;
  /** The screen's userAddChris_why. */
  readonly userAddChris_why: (on: string) => string | null;
  /** The VM a USERS seat's accounts are on: its lines' `--on`, else the one the screen shows. */
  readonly usersVm_get: (step: ScriptStep) => string;
  /** The screen's view. */
  readonly view: string;
  /** The screen's VmSeat. */
  readonly vmSeat: VmSeat;
}
