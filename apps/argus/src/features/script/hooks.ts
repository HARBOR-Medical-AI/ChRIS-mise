/**
 * @file What the script screen and the screens built on it are given by
 * their host and hand back to it: the host's verbs, a quiet answer, a
 * question standing on the strip, edits kept while the screen is away, and
 * the look a screen sets over its frame.
 *
 * Key components:
 * - `ScriptHooks`: the host's verbs (run, ask, stop, leave, the door, the voice).
 * - `QuietAnswer`, `OpenAsk`, `ScriptDraft`, `ScreenLook`: what passes between them.
 * - `LIBRARY_VIEW`: the library's key on the rail.
 * - `LineBusy`, `LineRefusal`, `LineStandings`, `StepLogFrom`, `DraftRestored`, `VmRunsRead`, `ChrisAbsence`: what a screen holds of its lines, as its owners read it.
 *
 * Typical usage:
 * ```ts
 * const screen: ScriptScreen = new ScriptScreen(hooks);
 * ```
 *
 * Dependencies: `@fnndsc/menu` (the question's kind), the script model (what a question is about, how a line ended).
 *
 * @module
 */
import type { LineStandingModel, PromptKind } from '@fnndsc/menu';

import type { AskAbout, RunEnd, VmRuns } from './model.js';

/**
 * Edits not saved, kept by the host while the screen is away.
 *
 * @example
 * ```ts
 * protected draftOffered: ScriptDraft | null = null;
 * ```
 */
export interface ScriptDraft {
  /** The script the edits are of. */
  readonly path: string;
  /** Its text as edited. */
  readonly text: string;
  /** Its text as it was read, to say when it changed on the host since. */
  readonly read: string;
  /** How many lines differ from what was read. */
  readonly edits: number;
}

/**
 * An answer the session gave a quiet line: what the screen reads of it.
 *
 * @example
 * ```ts
 * const answer: QuietAnswer = await this.hooks.ask('vm limits');
 * ```
 */
export interface QuietAnswer {
  envelopes: ReadonlyArray<{ rendered?: string; renderedErr?: string; status?: string; model?: { kind: string; data: unknown } }>;
}

/**
 * What the screen needs from its host.
 *
 * @example
 * ```ts
 * constructor(protected readonly hooks: ScriptHooks, look: ScreenLook = SCRIPT_LOOK) {
 * ```
 */
export interface ScriptHooks {
  /** Runs an operator's line (it may ask); its output arrives through `output_take`; resolves when it ends, with how it ended (or, from an older host, true when no answer was an error). */
  run: (line: string) => Promise<boolean | RunEnd>;
  /** Asks a line quietly, for a model; rejects when the session refused. */
  ask: (line: string) => Promise<QuietAnswer>;
  /** Stops following the running line. */
  stop: () => void;
  /** Gives the screen back. */
  leave: () => void;
  /** The answer at the cloud door: MANAGE (true), READ (false), or null when there is no door. */
  manage_is: () => boolean | null;
  /** Asks the person's password and raises a READ session for a line that would act; null when the session cannot be raised. */
  elevate_ask: ((line: string) => Promise<boolean>) | null;
  /** How the screen is heard. */
  voice: { pill: (label: string) => void; cue: (name: string) => void };
}

/**
 * A question the engine put, standing on the strip.
 *
 * @example
 * ```ts
 * errand_make: (ask: OpenAsk): HTMLElement => screen.errand_make(ask),
 * ```
 */
export interface OpenAsk {
  message: string;
  kind: PromptKind;
  /** Whose line raised it, and what it is for and about. */
  about: AskAbout;
  answer: (value: string | null) => void;
  /** Answers the session alone, the screen untouched: for a question carried away when the screen is left. */
  settle: (value: string | null) => void;
}

/** The library's view key on the rail. */
export const LIBRARY_VIEW: string = 'library';

/**
 * What a screen built on this one sets over its frame: the VM controller wears its own brand, banner and strips.
 *
 * @example
 * ```ts
 * const SCRIPT_LOOK: ScreenLook = {
 * ```
 */
export interface ScreenLook {
  id: string;
  className: string;
  brand: { name: string; sub: string; mark: boolean };
  banner: string;
  stage: { title: string; note: string };
  log: { title: string; note: string; drawer: boolean };
  labels: { views: string; log: string };
  /** The `aria-label` of the seat under the brand. */
  seatLabel: string;
}

/**
 * The line running in a screen's lane, on the seat it was sent from, and since when.
 *
 * @example
 * ```ts
 * protected busy: LineBusy | null = null;
 * ```
 */
export interface LineBusy {
  /** The line. */
  line: string;
  /** The seat it was sent from, or null for a typed line. */
  step: string | null;
  /** When it was sent, ms. */
  since: number;
}

/**
 * A line the session refused (or that was answered no), on the seat it was pressed on, with when and why.
 *
 * @example
 * ```ts
 * protected refusal: LineRefusal | null = null;
 * ```
 */
export interface LineRefusal {
  /** The seat. */
  view: string;
  /** The line. */
  line: string;
  /** When, ISO. */
  at: string;
  /** Why, in the session's words. */
  why: string;
  /** Whether it was a NO the operator gave, never a refusal. */
  declined: boolean;
}

/**
 * Where a script's lines stand, as `play --status` read them.
 *
 * @example
 * ```ts
 * status_read: (path: string, text?: string | null): Promise<LineStandings | null> => screen.status_read(path, text),
 * ```
 */
export interface LineStandings {
  /** Each line's standing. */
  lines: LineStandingModel[];
}

/**
 * Which line printed a seat's output, and when.
 *
 * @example
 * ```ts
 * protected readonly stepLogFrom: Map<string, StepLogFrom> = new Map();
 * ```
 */
export interface StepLogFrom {
  /** The line. */
  line: string;
  /** When it was sent, ISO. */
  at: string;
}

/**
 * Kept edits laid back over a script: when, how many, and whether the script moved on the host since.
 *
 * @example
 * ```ts
 * protected draftRestored: DraftRestored | null = null;
 * ```
 */
export interface DraftRestored {
  /** When, ISO. */
  at: string;
  /** How many lines differ. */
  edits: number;
  /** Whether the script changed on the host since the edits were left. */
  moved: boolean;
}

/** What runs of a VM, as read from the tenancy, with when. */
export type VmRunsRead = VmRuns & {
  /** When it was read, ISO. */
  at: string;
};

/**
 * A ChRIS known absent from a machine, with when that was read (null when not yet).
 *
 * @example
 * ```ts
 * protected chrisAbsent_read(vm: string): ChrisAbsence | null {
 * ```
 */
export interface ChrisAbsence {
  /** When `chris status` answered without it, ISO; null when it was not read. */
  at: string | null;
}
