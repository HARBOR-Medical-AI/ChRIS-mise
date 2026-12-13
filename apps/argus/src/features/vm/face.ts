/**
 * @file The VM controller's face: what the owners it holds (MACHINES and
 * NEW, SERVICES, the CHRIS seat with its settings, ITS USERS and their
 * passwords, SIZE with its build, TEARDOWN) read of it, live, and do on it.
 * Each read is a getter over the controller's own field at the moment it is
 * read, never a copy; each act is the controller's own method, dispatched on
 * it, the script screen's where the controller does not override one. Two
 * fields are written through it, each by name: `edited` (a form changed a
 * line) and `steps` (the seats derived again).
 *
 * Key components:
 * - `VmFace`: what an owner may read and do.
 *
 * Typical usage:
 * ```ts
 * const services: VmServices = new VmServices(face);
 * ```
 *
 * Dependencies: the controller builds its face (`VmScreen`), the owners take it.
 *
 * @module
 */
import type { ChrisStatusRow, ClusterSummary, HostSummary, VmStatusRow } from '@fnndsc/menu';

import { VmAccounts } from './accounts.js';
import { VmBuild } from './build.js';
import { VmPasswords } from './passwords.js';
import { ChrisSettings } from './profiles.js';
import type { ParsedModel } from '../../calypso/answerModel.js';
import type { ChrisSeat } from '../script/chrisSeat.js';
import type { ScriptEdits } from '../script/edits.js';
import type { QuietAnswer, ScriptHooks, LineBusy, LineRefusal, VmRunsRead, ChrisAbsence } from '../script/hooks.js';
import type { ScriptLine, ScriptStep } from '../script/model.js';
import type { ScreenParts } from '../script/parts.js';
import type { ScreenPricing } from '../script/pricing.js';
import type { LineRows } from '../script/rows.js';
import type { ScreenTimers } from '../script/timers.js';
import type { VmSeat } from '../script/vmSeat.js';
import type { ReadHold } from '../takeover/tier.js';

/**
 * What the VM controller's owners read of it and do on it.
 *
 * @example
 * ```ts
 * constructor(private readonly face: VmFace) {}
 * ```
 */
export interface VmFace {
  /** A model from a quiet answer, read the controller's way (a screen built on it may read it otherwise). */
  readonly model_take: <T>(answer: QuietAnswer, kind: string, parse: (data: unknown) => ParsedModel<T>) => T | null;
  /** The screen's VmAccounts. */
  readonly accounts: VmAccounts;
  /** Whether an act is under way here: a line in the lane, a question standing, or a step's task running; commits wait. */
  readonly acting_is: () => boolean;
  /** The screen's VmBuild. */
  readonly build: VmBuild;
  /** The line running, and since when. */
  readonly busy: LineBusy | null;
  /** No ChRIS on this machine, as `vm status` read its tag; unread, nothing is said. */
  readonly chrisAbsent_read: (vm: string) => ChrisAbsence | null;
  /** What runs of the machine's ChRIS, for CHRIS and USERS. */
  readonly chrisRow_get: (vm: string) => ChrisStatusRow | null;
  /** The screen's ChrisSeat. */
  readonly chrisSeat: ChrisSeat;
  /** The screen's declaredBuild_send. */
  readonly declaredBuild_send: (declared: string, built: string, step: string) => Promise<void>;
  /** Whether a form changed a line since the file was read. */
  edited: boolean;
  /** The screen's editedSeats_get. */
  readonly editedSeats_get: () => string[];
  /** The screen's ScriptEdits. */
  readonly edits: ScriptEdits;
  /** The screen's header_draw. */
  readonly header_draw: () => void;
  /** How a line that would act is drawn in this session: asked, held, or standing. */
  readonly hold_derive: (line: string) => ReadHold;
  /** The host's verbs. */
  readonly hooks: ScriptHooks;
  /** Whether the screen was left: a read that answers after that still redraws it, and must not retitle the tab the page has again. */
  readonly left: boolean;
  /** The screen's line_send. */
  readonly line_send: (line: string, step: string | null, keepLog?: boolean) => Promise<boolean>;
  /** The screen's lines. */
  readonly lines: ScriptLine[];
  /** Whether the VM LOG is open: shut by default to its newest line (the operator, 2026-11-07). */
  readonly logOpen: boolean;
  /** The screen's logOpen_set. */
  readonly logOpen_set: (open: boolean) => void;
  /** The screen's new_build. */
  readonly new_build: () => Promise<void>;
  /** The screen's parts. */
  readonly parts: ScreenParts;
  /** The screen's VmPasswords. */
  readonly passwords: VmPasswords;
  /** The script open, or `''` for the library alone. */
  readonly path: string;
  /** The screen's ScreenPricing. */
  readonly pricing: ScreenPricing;
  /** The last line the session refused, on the seat it was pressed on, with when and why; kept until a line is sent from that seat again. */
  readonly refusal: LineRefusal | null;
  /** The screen's LineRows. */
  readonly rows: LineRows;
  /** The note a step whose task runs now wears, or null. */
  readonly runningNote_make: (step: ScriptStep) => HTMLElement | null;
  /** What runs of the machine shown, as `vm status` read it from the tenancy: the sizes SIZE renders and offers against. */
  readonly runs_get: (name: string) => VmRunsRead | null;
  /** Writes the working copy under `/scripts/mine/`, as the editor saves: a line, echoed and run. */
  readonly save_send: () => Promise<void>;
  /** Draws the screen: the seat shown, kept where the operator was in it. */
  readonly screen_draw: () => void;
  /** The screen's ChrisSettings. */
  readonly settings: ChrisSettings;
  /** The screen's steps. */
  steps: ScriptStep[];
  /** The VM's lines as its seats, SIZE (with its build), CHRIS, USERS, in that order, then TEARDOWN; a build apart from its declaration is a BUILD seat after SIZE; a seat whose line the script lacks stands over a template line. */
  readonly steps_derive: (lines: ReadonlyArray<ScriptLine>) => ScriptStep[];
  /** The screen's clocks, its own and those of a screen that extends it: stopped together when it is left. */
  readonly timers: ScreenTimers;
  /** The screen's view. */
  readonly view: string;
  /** The screen's view_press. */
  readonly view_press: (key: string) => void;
  /** The VM shown; `''` for one not yet named. */
  readonly vm: string;
  /** The screen's vmRow_get. */
  readonly vmRow_get: () => VmStatusRow | null;
  /** The screen's VmSeat. */
  readonly vmSeat: VmSeat;
  /** The screen's vm_open. */
  readonly vm_open: (name: string) => Promise<void>;
  /** The VMs the host keeps, as `vm status` reads them. */
  readonly vms: VmStatusRow[];
  /** The clusters the session knows, as `cluster status` reads them: Trusted Domains on OpenShift, listed beside the machines. */
  readonly clusters: ClusterSummary[];
  /** The hosts declared here, as `host status` reads them: Trusted Domains on metal, read-only, listed beside the machines. */
  readonly hosts: HostSummary[];
  /** Reads `host status` again: the hosts the listing and TYPE's HOST read. */
  readonly hosts_read: () => Promise<void>;
  /** Opens the cluster controller on a cluster, leaving this one. */
  readonly cluster_open: (name: string) => void;
  /** TYPE chose a VM: the new machine's NEW · SPEC. */
  readonly vmNew_open: () => void;
  /** TYPE chose OpenShift: the cluster controller on its NEW, leaving this one. */
  readonly clusterNew_open: () => void;
}
