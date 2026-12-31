/**
 * @file The CALYPSO daemon: a WebSocket host over one engine, with a session
 * bus.
 *
 * The daemon binds the loopback interface only and hosts a single hosted
 * engine. A surface attaches with the contract version and the attach token
 * (compared in constant time); once attached it drives the engine with
 * `execute` and `complete` messages and receives `result` and completion
 * replies. Command execution takes turns on the session (commandLane.ts) —
 * shell semantics, and what keeps each command's error boundary correct.
 *
 * All attached surfaces share one session. A **session bus** broadcasts every
 * result envelope to the *other* attached surfaces (tagged with the surface
 * that produced it), so a command issued in one surface is immediately
 * visible in the rest. A bounded **scrollback** ring buffer of recent
 * envelopes is replayed to an attaching surface so it does not join blind;
 * scrollback is presentation, not truth — a daemon restart loses it, which is
 * correct, and the durable record is an opt-in transcript materialized to
 * CUBE.
 *
 * CUBE credentials never cross the wire: the engine the daemon hosts holds its
 * own CUBE session, established by the launcher exactly as the CLI does;
 * surfaces authenticate to the daemon, not to CUBE.
 *
 * Key components:
 * - CalypsoDaemon: the daemon: attach, the message routes, the session bus, and the engine's surface seams.
 * - DaemonOptions: what a daemon is made with.
 * - PromptRelay: a question on its way to a surface.
 * - DAEMON_SURFACE: the bus tag of what the daemon itself originates.
 *
 * Typical usage:
 * ```ts
 * const daemon: CalypsoDaemon = new CalypsoDaemon({ engine, token });
 * const port: number = await daemon.start();
 * ```
 *
 * Dependencies: ws; the wire contract of `@fnndsc/menu`; commandLane.ts (the running lines), httpRoutes.ts (plain
 * HTTP), surfaceReplies.ts (requests open on surfaces), hostPtyRelay.ts, terminals.ts.
 *
 * @module
 */

import { randomBytes } from 'node:crypto';
import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import type { CommandEnvelope } from '@fnndsc/cumin';
import { CONTRACT_VERSION, clientMessage_parse, attach_parse } from '@fnndsc/menu';
import type { ServerMessage, ClientMessage, attachedMessageSchema, completeRequestSchema, cancelMessageSchema, ProgressEvent, PromptContext, PromptKind, PromptPath, FileDeliverRequest, Regard, WatchState, AmbientEvent, ClosingCause } from '@fnndsc/menu';
import { WebSocketServer, WebSocket, type RawData } from 'ws';
import type { z } from 'zod';

import { attachRequest_refusal, attachOrigins_read } from './attachOrigin.js';
import { claim_match, claimCandidates_list, type SurfaceClaim } from './claims.js';
import { CommandLane, type CommandSlot, type ExecuteMessage, type LineOutcome } from './commandLane.js';
import type { ElevationBy, ElevationDoor } from './elevation.js';
import type { HostedEngine, CompletionResult } from './engine.js';
import { HostPtyRelay } from './hostPtyRelay.js';
import { DaemonHttp } from './httpRoutes.js';
import type { InstanceFacts } from './instance.js';
import { surfaceFromAttach_build, surface_isBrowser, type Surface } from './surface.js';
import { SurfaceReplies, type DeliverOutcome, type EditOutcome } from './surfaceReplies.js';
import type { PtySpawn, Terminals, TerminalsOff, TerminalViewer } from './terminals.js';
import { token_matches } from './token.js';
import { uploadCeiling_read } from './uploadHold.js';

/**
 * The hosting process's stack identity, sent to surfaces in the attach ack.
 * Injected by the host (which resolves it from brasa) rather than resolved
 * here, keeping the transport server free of engine dependencies.
 *
 * @property chell - The daemon's installed chell version.
 * @property calypso - The daemon's installed calypso version.
 * @property build - The daemon's short build hash.
 * @property surface - The web bundle's build stamp as it stood when the
 *   daemon started, when the bundle carries one.
 */
export interface DaemonStackInfo {
  chell: string;
  calypso: string;
  build: string;
  surface?: { git: string; built: string };
  brasa?: string;
  chili?: string;
  salsa?: string;
  cumin?: string;
}

type CompleteRequest = z.infer<typeof completeRequestSchema>;
type CancelMessage = z.infer<typeof cancelMessageSchema>;

/** One scrollback entry: an envelope and the surface that produced it. */
interface SessionEntry {
  surface: string;
  envelope: CommandEnvelope;
}

/** The default number of envelopes retained for scrollback replay. */
/** The surface tag on session-bus envelopes the daemon itself originates. */
export const DAEMON_SURFACE: string = 'daemon';

const SCROLLBACK_DEFAULT: number = 200;

/**
 * Options for creating a daemon.
 *
 * @property engine - The engine to host.
 * @property token - The attach token a surface must present.
 * @property port - The port to bind; 0 (default) picks an ephemeral port.
 * @property host - The interface to bind; loopback (`127.0.0.1`) by default.
 * @property scrollbackSize - How many recent envelopes to retain for replay
 *   to an attaching surface; defaults to 200.
 * @property promptProvider - Supplies the current session's prompt context,
 *   which the daemon pushes to surfaces after each command and on attach; each
 *   surface renders it with its own theme. The daemon passes the last executed
 *   command's measured facts so the context can carry them. Omitted when a
 *   host does not push a prompt (e.g. tests).
 * @property webRoot - A directory of static files (the built web surface) the
 *   daemon's HTTP side serves alongside the WebSocket contract. Omitted, plain
 *   HTTP requests receive 404 and only the WebSocket upgrade is answered.
 */
/** The last executed command's measured facts, for the prompt context. */
export interface PromptLastCommand {
  durationMs: number;
  exitCode: number;
}

/** What the daemon's telemetry provider snapshots once a second. */
export interface TelemetrySnapshot {
  jobs: number;
  feeds: number;
  cube?: { msPerPage: number; samples: number };
  state?: { running: number; runningFeeds: number; scheduled: number; errored: number; erroredFeeds: number };
}

export interface DaemonOptions {
  engine: HostedEngine;
  token: string;
  port?: number;
  host?: string;
  scrollbackSize?: number;
  promptProvider?: (last?: PromptLastCommand) => PromptContext | Promise<PromptContext>;
  /**
   * Supplies the live process-index counts for the once-a-second telemetry
   * heartbeat. Omitted, no heartbeat is sent (e.g. tests).
   */
  telemetryProvider?: () => TelemetrySnapshot;
  /** The hosting process's versions and build hash, reported on attach. */
  stack?: DaemonStackInfo;
  /** The session's backend id, reported on attach so a surface draws its composition. */
  backend?: string;
  webRoot?: string;
  /** The most bytes of uploads held at once; `CALYPSO_UPLOAD_HELD`, else 512 MiB, when not given. */
  uploadHeld?: number;
  /** The host-control tiers this daemon declares (empty or absent when off). */
  hostControl?: string[];
  /** The words this daemon's engine runs itself, told to a surface at attach; read each time one attaches. */
  engineCommands_list?: () => readonly string[];
  /** The door a surface can be raised at with the person's password (`elevate`); absent, a session stays as it was started. */
  elevation?: ElevationDoor;
  /**
   * Reads the daemon's own code on disk again; called on each attach, so a
   * surface arriving after an upgrade learns at once. The host answers
   * through `stale_set`. Omitted, the daemon never calls itself stale.
   */
  codeCheck?: () => void;
  /**
   * Where the daemon writes an operational line of its own (a file whose
   * bytes stopped coming from CUBE); standard error by default.
   */
  log?: (line: string) => void;
}

/**
 * A question on its way to a surface.
 *
 * The daemon does not interpret any of it — it relays what the engine asked
 * and hands back what the surface answered — but it carries the kind so a
 * graphical surface can choose an instrument rather than reading the
 * wording and guessing.
 *
 * @property message - The question's own words.
 * @property hidden - No-echo entry; requires the `hiddenInput` capability.
 * @property wants - What kind of value answers it.
 * @property path - Where browsing starts and what to compose, for a location.
 * @property commit - The word the committing control should read.
 */
export interface PromptRelay {
  message: string;
  hidden: boolean;
  wants?: PromptKind;
  path?: PromptPath;
  commit?: string;
  /** What the question is for, as a name a surface may know. */
  purpose?: string;
  /** What it is about, by name. */
  subject?: Record<string, string>;
}

/** What an attach is told of its session's door. */
interface ElevationHello {
  /** Whether the session can be raised to MANAGE at all. */
  readonly elevation: boolean;
  /** How: the person's password, or their confirmation at a local door; absent with no door. */
  readonly elevationBy?: ElevationBy;
}

/**
 * What an attach is told of its session's door: whether it can be raised, and how.
 *
 * @param door - The door, or undefined for none.
 * @returns The hello's fields.
 *
 * @example
 * ```ts
 * elevationHello_build(confirmDoor_make('me')); // { elevation: true, elevationBy: 'confirm' }
 * ```
 */
export function elevationHello_build(door: ElevationDoor | undefined): ElevationHello {
  return door === undefined ? { elevation: false } : { elevation: true, elevationBy: door.by ?? 'password' };
}

/**
 * A WebSocket daemon hosting one engine for attached surfaces, with a session
 * bus broadcasting activity across them.
 */
export class CalypsoDaemon {
  private readonly engine: HostedEngine;
  private readonly token: string;
  private readonly port: number;
  private readonly host: string;
  private readonly scrollbackSize: number;
  private readonly promptProvider:
    | ((last?: PromptLastCommand) => PromptContext | Promise<PromptContext>)
    | undefined;
  /** The last executed command's measured facts, sticky across pushes. */
  private lastCommand: PromptLastCommand | undefined;
  private readonly telemetryProvider: (() => TelemetrySnapshot) | undefined;
  private telemetryTimer: NodeJS.Timeout | null = null;
  /** The index counts at the last heartbeat, to detect movement. */
  private telemetryLastIndex: { jobs: number; feeds: number } | null = null;
  /** Whether the last pushed prompt context carried active warm-up: index movement, or a step still warming. */
  private promptWarmupActive: boolean = false;
  private readonly stack: DaemonStackInfo | undefined;
  private readonly backend: string | undefined;
  /** Whether the daemon's own code on disk has moved on since it started. */
  private stale: boolean = false;
  /** The terminals this daemon offers, or null when it offers none (no pty here). */
  private terminals: Terminals | null = null;
  /** Why it offers none, when it does not. */
  private terminalsOff: TerminalsOff = 'missing';
  /** The `!` commands running on host ptys of the daemon's own (hostPtyRelay.ts). */
  private readonly hostPtyRelay: HostPtyRelay;
  private readonly codeCheck: (() => void) | undefined;
  /** Where the daemon's own operational lines go. */
  private readonly log: (line: string) => void;
  private readonly hostControl: string[];
  /** The words this daemon's engine runs itself, told at attach. */
  private readonly engineCommands: (() => readonly string[]) | undefined;
  private readonly elevation: ElevationDoor | undefined;
  /** The one session all surfaces share; returned in each attach ack. */
  private readonly sessionId: string = randomBytes(8).toString('hex');
  private readonly surfaces: Set<Surface> = new Set<Surface>();
  private readonly scrollback: SessionEntry[] = [];

  /** The number of currently attached surfaces (console-face telemetry). */
  public surfaces_count(): number {
    return this.surfaces.size;
  }

  /** Whether a foreground command is executing right now. */
  public busy_get(): boolean {
    return this.commandLane.busy_get();
  }

  /** The plain HTTP side: the file route, the session's facts, the web root (httpRoutes.ts). */
  private readonly http: DaemonHttp;
  private wss: WebSocketServer | null = null;
  private httpServer: Server | null = null;
  /** The running lines: their turns, their slots, the waits on a person, and STOP (commandLane.ts). */
  private readonly commandLane: CommandLane;
  /** The questions open now, by the surface asked: what, and since when. */
  private readonly questionsOpen: Map<Surface, { message: string; at: number }> = new Map();
  /** The session's retained regard: the last indication from any surface. */
  private regard: Regard | null = null;
  /** Unsubscribes from the engine's ambient events; null until started. */
  private ambientStop: (() => void) | null = null;
  /** The requests open on surfaces, and the replies that settle them (surfaceReplies.ts). */
  private readonly replies: SurfaceReplies = new SurfaceReplies();
  /** Each surface's terminal viewer: which terminals it draws. */
  private readonly viewerOf: Map<Surface, TerminalViewer> = new Map();
  /** The browser that last did something: the one a claimed line goes to when no terminal of its own typed it. */
  private browserActive: Surface | null = null;
  /** Subjects a surface claimed whole this session, so a line in one is refused by name when none is attached. */
  private readonly claimedSeen: Set<string> = new Set();

  /**
   * @param options - The engine to host, the attach token, the bind address,
   *   and the scrollback size.
   */
  constructor(options: DaemonOptions) {
    this.engine = options.engine;
    this.token = options.token;
    this.port = options.port ?? 0;
    this.host = options.host ?? '127.0.0.1';
    this.scrollbackSize = options.scrollbackSize ?? SCROLLBACK_DEFAULT;
    this.promptProvider = options.promptProvider;
    this.telemetryProvider = options.telemetryProvider;
    this.stack = options.stack;
    this.backend = options.backend;
    const webRoot: string | undefined = options.webRoot;
    const uploadHeld: number = options.uploadHeld ?? uploadCeiling_read(process.env);
    this.hostControl = options.hostControl ?? [];
    this.engineCommands = options.engineCommands_list;
    this.elevation = options.elevation;
    this.codeCheck = options.codeCheck;
    this.log = options.log ?? ((line: string): void => { console.error(line); });
    // The supplied logger is called as the daemon's own, as it always was.
    const line_log = (line: string): void => { this.log(line); };
    this.http = new DaemonHttp(this.engine, this.token, { webRoot, backend: this.backend, uploadHeld }, line_log);
    this.hostPtyRelay = new HostPtyRelay((socket: WebSocket, message: ServerMessage): void => { this.send(socket, message); }, line_log);
    this.commandLane = new CommandLane(this.engine, {
      stopper_resolve: (surface: Surface): Surface => this.stopper_resolve(surface),
      surface_isAttached: (surface: Surface): boolean => this.surfaces.has(surface),
      line_end: (slot: CommandSlot, exitCode: number): Promise<void> => this.line_end(slot, exitCode),
      line_answer: (slot: CommandSlot, message: ExecuteMessage, outcome: LineOutcome): void => { this.line_answer(slot, message, outcome); },
    });
  }

  /**
   * Offers terminals: a surface's console as a chell under a pty
   * (terminals.ts). Set once the daemon knows its own address.
   *
   * @param terminals - The terminals, or null to offer none.
   * @param off - Why none, when null.
   */
  public terminals_set(terminals: Terminals | null, off: TerminalsOff = 'missing'): void {
    this.terminals = terminals;
    this.terminalsOff = off;
  }

  /**
   * Lets a terminal surface's `!` run on a pty of the daemon's own under host
   * control (hostPty.ts).
   *
   * @param spawn - node-pty's spawn, or null to run every `!` on pipes.
   * @example
   * daemon.ptySpawn_set(await ptySpawn_load());
   */
  public ptySpawn_set(spawn: PtySpawn | null): void {
    this.hostPtyRelay.spawn_set(spawn);
  }

  /**
   * Sets the facts this daemon proves itself by at `/instance`, the ones its berth record holds.
   *
   * @param facts - The launch's probe key, identity, pid and boot time.
   * @example
   * daemon.instance_set({ probeKey, identity, pid: process.pid, booted });
   */
  public instance_set(facts: InstanceFacts): void {
    this.http.instance_set(facts);
  }

  /**
   * Records whether the daemon's own code still matches its disk, and tells
   * every attached surface when that changes.
   *
   * @param stale - True when the code on disk is not the code this process runs.
   */
  public stale_set(stale: boolean): void {
    if (stale === this.stale) return;
    this.stale = stale;
    for (const surface of this.surfaces) this.send(surface.socket, { type: 'stale', stale });
  }

  /**
   * Starts the telemetry heartbeat: once a second, the live index counts go
   * to every attached surface. Idle wires stay quiet — no surfaces, no send.
   */
  private telemetry_start(): void {
    if (this.telemetryProvider === undefined || this.telemetryTimer !== null) {
      return;
    }
    const provider: () => TelemetrySnapshot = this.telemetryProvider;
    this.telemetryTimer = setInterval((): void => {
      if (this.surfaces.size === 0) {
        return;
      }
      const snapshot = provider();
      const index: { jobs: number; feeds: number } = { jobs: snapshot.jobs, feeds: snapshot.feeds };
      // The lane rides the heartbeat: which command holds it, for how long,
      // and how many wait behind it. A surface reads it as a gauge.
      const working: CommandSlot | undefined = this.commandLane.foreground_find();
      const lane = {
        running: working !== undefined
          ? { line: working.line, sinceMs: Math.round(performance.now() - working.startedAt), surface: working.origin.id }
          : null,
        waiting: this.commandLane.waiting,
        // Questions open: each one's command has stepped out of the lane.
        questions: [...this.questionsOpen].map(([surface, open]) => ({ surface: surface.id, message: open.message, sinceMs: Math.round(performance.now() - open.at) })),
        // The joblets running: a restart asked from any surface says it ends them.
        joblets: this.engine.joblets_running?.() ?? [],
      };
      // Who else is here: a restart asked from one surface names the rest.
      // A surface that runs host shells is a terminal; one that does not, a browser.
      const surfaces = [...this.surfaces].map((each: Surface) => ({ id: each.id, kind: each.capabilities.shellCommands ? 'chell' as const : 'browser' as const }));
      for (const surface of this.surfaces) {
        this.send(surface.socket, {
          type: 'telemetry', index, lane, surfaces,
          ...(snapshot.cube !== undefined ? { cube: snapshot.cube } : {}),
          ...(snapshot.state !== undefined ? { state: snapshot.state } : {}),
        });
      }
      // Warm-up is a prompt-context change no command announces: the counts
      // climb while every surface sits idle. While the index moves — or the
      // last pushed context still showed active warm-up (its settling is a
      // change the counts alone cannot signal) — refresh the promptline too.
      //
      // And while a foreground command runs. A feed's topology walk (a first
      // visit, `proc refresh`) reports its progress into the prompt context
      // page by page, but adds its instances to the index only once the walk
      // is done — so the counts stand still for the whole minute the operator
      // most needs the JOBS readout to say what is happening. The command's
      // own promptline comes only when it ends. Pushing on every tick while a
      // command is executing is what lets the walk be annunciated on a quiet
      // daemon, and not only when a background sweep happens to be moving
      // the counts at the same time.
      const moved: boolean =
        this.telemetryLastIndex === null ||
        index.jobs !== this.telemetryLastIndex.jobs ||
        index.feeds !== this.telemetryLastIndex.feeds;
      this.telemetryLastIndex = index;
      if (moved || this.promptWarmupActive || this.busy_get()) {
        void this.promptline_push();
      }
    }, 1000);
    // The heartbeat must not hold the process open on its own.
    this.telemetryTimer.unref();
  }

  /**
   * Starts listening.
   *
   * The daemon owns an explicit HTTP server: WebSocket upgrades carry the
   * session contract, and plain requests serve the configured web root (404
   * when none is configured), so one loopback port carries both the wire and
   * the web surface that speaks it.
   *
   * @returns The bound port (useful when an ephemeral port was requested).
   */
  public start(): Promise<number> {
    return new Promise((resolve: (port: number) => void, reject: (err: Error) => void) => {
      const httpServer: Server = createServer(
        (request: IncomingMessage, response: ServerResponse): void => { this.http.request_route(request, response); },
      );
      // An attach from a browser says which page asked; only this daemon's own page, or one named by its
      // operator, is taken (attachOrigin.ts). A program sends no origin and is asked for its token as ever.
      // The names are read at each attach, so an operator's word is the word at the time it is asked.
      const wss: WebSocketServer = new WebSocketServer({
        server: httpServer,
        verifyClient: (info: { origin?: string; req: IncomingMessage }): boolean => {
          // Read from the request's own headers, not from what the socket library chose among them: version
          // 13 only, one place for the origin, and two `Origin` lines (joined by a comma) are no origin.
          const refusal: string | null = attachRequest_refusal(info.req.headers, attachOrigins_read(process.env));
          if (refusal !== null) console.error(`[calypso] refused an attach: ${refusal}`);
          return refusal === null;
        },
      });
      wss.on('connection', (socket: WebSocket, request: IncomingMessage) => this.connection_handle(socket, request));
      httpServer.on('error', reject);
      httpServer.listen(this.port, this.host, () => {
        resolve((httpServer.address() as AddressInfo).port);
      });
      this.wss = wss;
      this.httpServer = httpServer;
      this.telemetry_start();
      this.ambientStop = this.engine.ambient_listen?.((event: AmbientEvent): void => this.ambient_relay(event)) ?? null;
    });
  }

  /**
   * Stops listening and closes all connections.
   *
   * @returns A promise resolving when the server has closed.
   */
  public stop(): Promise<void> {
    // A terminal's chell is a child of this process: it goes with it, and so
    // does a program running on a host pty.
    this.terminals?.stop();
    this.hostPtyRelay.ptys_stop();
    if (this.telemetryTimer !== null) {
      clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
    if (this.ambientStop !== null) {
      this.ambientStop();
      this.ambientStop = null;
    }
    return new Promise((resolve: () => void) => {
      if (!this.wss || !this.httpServer) {
        resolve();
        return;
      }
      for (const client of this.wss.clients) {
        client.terminate();
      }
      const httpServer: Server = this.httpServer;
      this.wss.close(() => {
        httpServer.close(() => resolve());
      });
      this.wss = null;
      this.httpServer = null;
    });
  }

  /**
   * Handles one surface connection: an attach handshake, then its messages
   * routed, with the surface removed from the bus on close.
   *
   * @param socket - The connected surface.
   * @param request - The upgrade request, whose URL may carry the token.
   */
  private connection_handle(socket: WebSocket, request?: IncomingMessage): void {
    let surface: Surface | null = null;
    // This socket as a terminal's viewer: output and exits go back down it.
    const viewer: TerminalViewer = {
      data: (terminalId: string, data: string): void => this.send(socket, { type: 'terminalData', terminalId, data }),
      exit: (terminalId: string, code: number): void => this.send(socket, { type: 'terminalExit', terminalId, code }),
      owner: (): unknown => surface,
    };
    // A front that holds the token for a browser — the porter — puts it on
    // the upgrade URL it proxies, the way `/vfs?token=` already travels; the
    // page then attaches with an empty token and is judged by the URL's.
    const urlToken: string = new URL(request?.url ?? '/', 'http://localhost').searchParams.get('token') ?? '';

    socket.on('message', (data: RawData) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(data.toString());
      } catch (err: unknown) {
        const message: string = err instanceof Error ? err.message : String(err);
        this.send(socket, { type: 'error', reason: `malformed JSON: ${message}` });
        return;
      }

      if (!surface) {
        surface = this.attach_handle(socket, parsed, urlToken);
        if (surface !== null) this.viewerOf.set(surface, viewer);
        return;
      }

      const message = clientMessage_parse(parsed);
      if (!message.ok || message.value === undefined) {
        this.send(socket, { type: 'error', reason: message.error ?? 'invalid message' });
        return;
      }
      this.message_route(surface, viewer, message.value);
    });

    socket.on('close', () => {
      this.surface_detach(surface, viewer);
    });
    socket.on('error', () => {
      this.surface_detach(surface, viewer);
    });
  }

  /**
   * Routes one message of an attached surface: a reply settles its request, a line runs, and the rest go to what
   * owns them.
   *
   * @param attached - The surface that sent it.
   * @param viewer - Its socket as a terminal's viewer.
   * @param value - The message.
   */
  private message_route(attached: Surface, viewer: TerminalViewer, value: ClientMessage): void {
    const socket: WebSocket = attached.socket;
    if (this.replies.reply_settle(socket, value)) return;
    if (value.type === 'execute') {
      this.execute_route(attached, value);
    } else if (value.type === 'cancel') {
      this.cancel_run(attached, value);
    } else if (value.type === 'stop') {
      this.stop_run(attached);
    } else if (value.type === 'elevate') {
      void this.elevate_run(attached, value);
    } else if (value.type === 'complete') {
      void this.complete_run(socket, value);
    } else if (value.type === 'regard') {
      this.regard_receive(value.regard);
    } else if (value.type === 'watch' || value.type === 'unwatch') {
      this.watch_receive(attached, value.subject, value.type === 'watch');
    } else if (this.terminalMessage_route(socket, viewer, value)) {
      return;
    } else if (this.hostPtyRelay.message_take(attached, value)) {
      return;
    } else if (value.type === 'note') {
      this.note_relay(viewer, value.text);
    } else if (value.type === 'surfaceClaims') {
      attached.capabilities.claims = value.claims;
      this.claimedWhole_note(value.claims);
    } else {
      this.send(socket, { type: 'error', reason: 'already attached' });
    }
  }

  /**
   * Routes a line a surface sent: to the surface whose own language it is, or onto the lane.
   *
   * @param attached - The surface that sent it.
   * @param value - The execute request.
   */
  private execute_route(attached: Surface, value: ExecuteMessage): void {
    if (surface_isBrowser(attached)) this.browserActive = attached;
    // A line in a surface's own language is that surface's to run: it never
    // reaches the engine, and needs no turn on the lane (the session is not
    // touched by it).
    const claimant: Surface | 'absent' | null = value.instrument === true ? null : this.claimant_find(attached, value.line);
    if (claimant !== null) {
      void this.surfaceLine_run(attached, value, claimant);
      return;
    }
    // One lane for every surface: commands take turns, and a command
    // waiting on a person stands aside (person_await), so a pane's own
    // reads, or another surface's command, run while a question is open.
    void this.commandLane.line_run(attached, value);
  }

  /**
   * Takes a surface's `terminal*` message: it opens, types into, sizes or closes a terminal it draws.
   *
   * @param socket - The surface's socket.
   * @param viewer - Its socket as a terminal's viewer.
   * @param value - The message.
   * @returns False when the message is not a `terminal*` one.
   */
  private terminalMessage_route(socket: WebSocket, viewer: TerminalViewer, value: ClientMessage): boolean {
    if (value.type === 'terminalOpen') {
      if (this.terminals === null) {
        this.send(socket, { type: 'terminalOpened', terminalId: '', replay: '', refused: this.terminalsOff === 'setting' ? 'terminals are turned off for this session' : 'this daemon offers no terminals (node-pty is not built here)' });
      } else {
        const opened = this.terminals.open(viewer, value.cols, value.rows, value.terminalId);
        this.send(socket, { type: 'terminalOpened', terminalId: opened.terminalId, replay: opened.replay });
      }
    } else if (value.type === 'terminalInput') {
      this.terminals?.input(viewer, value.terminalId, value.data);
    } else if (value.type === 'terminalResize') {
      this.terminals?.resize(viewer, value.terminalId, value.cols, value.rows);
    } else if (value.type === 'terminalClose') {
      this.terminals?.close(viewer, value.terminalId);
    } else {
      return false;
    }
    return true;
  }

  /**
   * Lets a surface go when its socket closes: its terminals keep running, its host programs and (for a shell) its
   * commands hear the hang-up, and it leaves the bus.
   *
   * @param surface - The surface, or null when it never attached.
   * @param viewer - Its socket as a terminal's viewer.
   */
  private surface_detach(surface: Surface | null, viewer: TerminalViewer): void {
    // Its terminals keep running, unwatched, for a reattach.
    this.terminals?.detach(viewer);
    // A program drawing on a terminal that went away hears the hang-up.
    this.hostPtyRelay.surface_hangup(surface);
    // A shell that goes away hangs up on its command, as a terminal's
    // SIGHUP does: one still running is stopped, or nothing could stop it.
    // A browser is not a shell (it reloads and reattaches), and its
    // command runs on (a chell declares a filesystem; a browser does not).
    if (surface && (surface.capabilities.localFilesystem || surface.capabilities.terminal !== undefined)) {
      this.commandLane.surface_hangup(surface);
    }
    if (surface) {
      this.surfaces.delete(surface);
      this.viewerOf.delete(surface);
      if (this.browserActive === surface) this.browserActive = null;
      // A detached surface holds no watches: whatever it kept live is
      // released, and a subject nobody else watches stops being sampled.
      this.engine.watch_release?.(surface.id);
      this.engine.origin_forget?.(surface.id);
    }
  }

  /**
   * Whether the running command was typed in a browser's terminal.
   *
   * @returns True for a terminal's chell.
   */
  public current_isTerminal(): boolean {
    return this.commandLane.currentOrigin?.capabilities.terminal !== undefined;
  }

  /**
   * The surface that acts for the running command: the one that issued it,
   * except a browser's terminal, whose chell runs on this daemon's host. A
   * shell, a pipe segment, an editor or a delivered file asked of a
   * terminal's chell would happen on the daemon host (a browser handed a
   * host shell, a download written to the host's disk), so they go to the
   * browser that owns the terminal, which does them its own way or refuses
   * by name. Its questions stay with the chell, answered in the terminal.
   *
   * @returns The acting surface, or null when no command runs or the
   *   terminal's browser has gone.
   */
  private surfaceActing(): Surface | null {
    const origin: Surface | null = this.commandLane.currentOrigin;
    if (origin === null || origin.capabilities.terminal === undefined) return origin;
    const owner: unknown = this.terminals?.viewer_get(origin.capabilities.terminal)?.owner?.();
    return owner !== null && owner !== undefined && this.surfaces.has(owner as Surface) ? owner as Surface : null;
  }

  /**
   * The surface that runs a line in its own language: the browser whose
   * terminal typed it, else the browser that last did something, else any
   * that claims the subject. 'absent' when the subject is a surface's but no
   * surface that claims it is attached; null when the session owns the line.
   * A browser's own line is never another's: what it did not claim itself
   * the session runs, so a line typed in one browser never opens on another.
   *
   * @param origin - The surface the line came from.
   * @param line - The line.
   * @returns The claimant, 'absent', or null.
   */
  private claimant_find(origin: Surface, line: string): Surface | 'absent' | null {
    const claiming = (surface: Surface | null | undefined): surface is Surface =>
      surface !== null && surface !== undefined && surface !== origin && this.surfaces.has(surface) && claim_match(surface.capabilities.claims, line) !== null;
    const owner: unknown = origin.capabilities.terminal === undefined ? null : this.terminals?.viewer_get(origin.capabilities.terminal)?.owner?.();
    if (claiming(owner as Surface | null)) return owner as Surface;
    if (surface_isBrowser(origin)) return null;
    if (claiming(this.browserActive)) return this.browserActive;
    const any: Surface | undefined = [...this.surfaces].find((surface: Surface): boolean => claiming(surface));
    if (any !== undefined) return any;
    // A subject a surface claimed whole is no command of the session's: with
    // no such surface attached, the line is refused by name, not run.
    const subject: string = (line.trim().split(/\s+/)[0] ?? '').toLowerCase();
    if (this.claimedSeen.has(subject) && claim_match([{ subject }], line) !== null) return 'absent';
    return null;
  }

  /**
   * Runs a line in a surface's own language, and answers the surface that
   * typed it with what the language said.
   *
   * @param origin - The surface that typed the line.
   * @param message - The execute request.
   * @param claimant - The surface that runs it, or 'absent'.
   */
  private async surfaceLine_run(origin: Surface, message: ExecuteMessage, claimant: Surface | 'absent'): Promise<void> {
    const subject: string = (message.line.trim().split(/\s+/)[0] ?? '').toLowerCase();
    if (claimant === 'absent') {
      this.send(origin.socket, { type: 'result', id: message.id, envelopes: [{ status: 'error', rendered: '', renderedErr: `${subject}: an ARGUS word; no ARGUS is attached to this session\n` }] });
      return;
    }
    try {
      const answer = await this.replies.surfaceLines.open(claimant.socket, (lineId: string): void => {
        this.send(claimant.socket, { type: 'surfaceLine', lineId, line: message.line, ...(origin.capabilities.terminal !== undefined ? { terminal: origin.capabilities.terminal } : {}) });
      });
      const rendered: string = answer.rendered === '' || answer.rendered.endsWith('\n') ? answer.rendered : `${answer.rendered}\n`;
      this.send(origin.socket, { type: 'result', id: message.id, envelopes: [answer.status === 'ok' ? { status: 'ok', rendered } : { status: 'error', rendered: '', renderedErr: rendered }] });
    } catch (err: unknown) {
      const reason: string = err instanceof Error ? err.message : String(err);
      this.send(origin.socket, { type: 'result', id: message.id, envelopes: [{ status: 'error', rendered: '', renderedErr: `${subject}: ${reason}\n` }] });
    }
  }

  /**
   * What an attaching surface is told about terminals: whether there are any, and why when there are none.
   *
   * @returns The fields of the attach message.
   */
  private terminalsOffer_describe(): Pick<z.infer<typeof attachedMessageSchema>, 'terminals' | 'terminalsOff'> {
    return this.terminals !== null ? { terminals: true } : { terminals: false, terminalsOff: this.terminalsOff };
  }

  /**
   * The terminals a surface draws.
   *
   * @param surface - The surface.
   * @returns Their ids; none for a surface that draws no terminal.
   */
  private terminalsOf(surface: Surface): string[] {
    const viewer: TerminalViewer | undefined = this.viewerOf.get(surface);
    return viewer === undefined ? [] : this.terminals?.ids_list(viewer) ?? [];
  }

  /**
   * Carries a browser's note to its consoles: the chell of every terminal it
   * draws prints it above the line being typed.
   *
   * @param viewer - The browser's terminal viewer.
   * @param text - The note.
   */
  private note_relay(viewer: TerminalViewer, text: string): void {
    const owned: string[] = this.terminals?.ids_list(viewer) ?? [];
    if (owned.length === 0) return;
    for (const surface of this.surfaces) {
      if (surface.capabilities.terminal !== undefined && owned.includes(surface.capabilities.terminal)) {
        this.send(surface.socket, { type: 'consoleNote', text });
      }
    }
  }

  /**
   * Relays a cancellation request only to the surface's own foreground command.
   *
   * @param origin - Surface asking to cancel a command.
   * @param message - Correlated command identifier to cancel.
   */
  private cancel_run(origin: Surface, message: CancelMessage): void {
    if (!this.commandLane.foreground_cancel(origin, message.id)) {
      this.send(origin.socket, { type: 'error', reason: 'cancel: no matching foreground command' });
    }
  }

  /**
   * The operator's STOP: ends the command running for this surface, its own
   * or one typed in a terminal it owns, whatever the command is.
   *
   * @param origin - The surface pressing STOP.
   */
  private stop_run(origin: Surface): void {
    if (!this.commandLane.stop_press(origin)) {
      this.send(origin.socket, { type: 'error', reason: 'stop: nothing of yours is running' });
    }
  }

  /**
   * Raises a surface to MANAGE: its password checked at the door, the
   * `tasks` tier is granted to it (and so to the terminals it owns, whose
   * lines act as its own) for as long as it is attached. A daemon started
   * with no door says so; a wrong password is refused by name.
   *
   * @param origin - The surface asking.
   * @param message - Its password.
   */
  private async elevate_run(origin: Surface, message: { password: string }): Promise<void> {
    if (this.elevation === undefined) {
      this.send(origin.socket, { type: 'elevated', granted: false, reason: 'this session cannot be raised: it was started without a door to ask (its tier is the one it was started with)' });
      return;
    }
    const owner: Surface = this.stopper_resolve(origin);
    if (owner.capabilities.tasksGranted) {
      this.send(origin.socket, { type: 'elevated', granted: true });
      return;
    }
    const right: boolean = await this.elevation.verify(message.password).catch((): boolean => false);
    if (!right) {
      const said: string = this.elevation.by === 'confirm' ? 'not confirmed' : `not ${this.elevation.user}'s password`;
      this.send(origin.socket, { type: 'elevated', granted: false, reason: `${said}; nothing changed` });
      return;
    }
    owner.capabilities.tasksGranted = true;
    this.send(origin.socket, { type: 'elevated', granted: true });
  }

  /**
   * Who may stop a surface's command: the surface itself, or, for a
   * terminal's chell, the browser that owns the terminal.
   *
   * @param surface - The surface that issued the command.
   * @returns The surface whose STOP reaches it.
   */
  private stopper_resolve(surface: Surface): Surface {
    const owner: unknown = surface.capabilities.terminal === undefined ? null : this.terminals?.viewer_get(surface.capabilities.terminal)?.owner?.();
    return owner !== null && owner !== undefined && this.surfaces.has(owner as Surface) ? owner as Surface : surface;
  }

  /**
   * Validates an attach handshake: contract version, then constant-time
   * token check. On success the surface is acknowledged, registered on the
   * bus, and replayed the scrollback so it does not join blind; on failure it
   * is told why and disconnected.
   *
   * @param socket - The connecting surface.
   * @param raw - The first message received.
   * @param urlToken - A token that rode the upgrade URL, or the empty string.
   * @returns The registered surface, or null when the attach was refused.
   */
  private attach_handle(socket: WebSocket, raw: unknown, urlToken: string = ''): Surface | null {
    const attach = attach_parse(raw);
    if (!attach.ok || attach.value === undefined) {
      this.send(socket, { type: 'error', reason: attach.error ?? 'invalid attach' });
      socket.close();
      return null;
    }
    const presented: string = attach.value.token.length > 0 ? attach.value.token : urlToken;
    if (!token_matches(this.token, presented)) {
      this.send(socket, { type: 'error', reason: 'invalid token' });
      socket.close();
      return null;
    }
    // Each connection is a distinct surface (its own bus tag); all attach to
    // the one shared session returned in the ack.
    const surface: Surface = surfaceFromAttach_build(socket, attach.value);
    this.surfaces.add(surface);
    this.claimedWhole_note(surface.capabilities.claims);
    this.send(socket, {
      type: 'attached',
      session: this.sessionId,
      // This surface's own id, so it can find itself among the heartbeat's surfaces.
      surface: surface.id,
      protocolVersion: CONTRACT_VERSION,
      ...(this.stack !== undefined ? { stack: this.stack } : {}),
      ...(this.backend !== undefined ? { backend: this.backend } : {}),
      // Declared state, present from the first frame: a surface's lamp and a
      // remote shell's banner read it, never infer it.
      hostControl: this.hostControl,
      // Which words run in the engine, so a surface routes a pipeline as the engine will.
      ...(this.engineCommands !== undefined ? { engineCommands: [...this.engineCommands()] } : {}),
      // Whether this session can be raised to MANAGE, and how: the person's password, or their confirmation.
      ...elevationHello_build(this.elevation),
      // Whether this process still runs the code on its disk; a surface
      // says CALYPSO DAEMON OUT OF DATE only on this, never on its own
      // build alone (an ARGUS-only release changes no daemon code).
      stale: this.stale,
      ...this.terminalsOffer_describe(),
    });
    this.codeCheck?.();
    this.scrollback_replay(socket);
    // The newcomer shows the right prompt immediately, before any command.
    void this.promptline_push(surface);
    // Regard is a retained cell: a late attacher receives the current value
    // rather than waiting for the operator's next indication.
    const retained: Regard | null = this.regard ?? this.engine.regard_get?.() ?? null;
    if (retained !== null) {
      this.send(socket, { type: 'regard', regard: retained });
    }
    return surface;
  }

  /**
   * Remembers the subjects a surface claims whole, so a line in one is refused by name once no surface claiming it
   * is attached.
   *
   * @param claims - What the surface claims.
   */
  private claimedWhole_note(claims: SurfaceClaim[]): void {
    for (const claim of claims) if (claim.verbs === undefined) this.claimedSeen.add(claim.subject.toLowerCase());
  }

  /**
   * Opens or closes a surface's watch on a subject and answers with the
   * subject's state. A daemon whose engine cannot watch says so rather than
   * leaving the surface waiting for liveness that will never come.
   *
   * @param origin - The surface asking.
   * @param subject - The subject address.
   * @param on - True to watch, false to release.
   */
  private watch_receive(origin: Surface, subject: string, on: boolean): void {
    if (this.engine.watch_set === undefined) {
      this.send(origin.socket, { type: 'error', reason: 'this session cannot watch subjects' });
      return;
    }
    const state: WatchState | null = this.engine.watch_set(subject, origin.id, on);
    if (state === null) {
      this.send(origin.socket, { type: 'error', reason: `not a watchable subject: ${subject}` });
      return;
    }
    this.send(origin.socket, { type: 'watched', subject, state });
  }

  /**
   * Relays an engine-originated event to every surface: a sampler's refreshed
   * model rides the session bus tagged with the daemon as its surface (off
   * the scrollback — it is state, not something the operator did), a
   * watch state change goes out as its own message, and a numbering goes
   * only to the surface whose line listed.
   *
   * @param event - The ambient event.
   */
  private ambient_relay(event: AmbientEvent): void {
    for (const surface of this.surfaces) {
      if (event.kind === 'envelope') {
        // An envelope for one surface (a joblet's notice) goes to it while it
        // is attached, and to everyone once it has gone.
        const mine: boolean = event.origin === undefined
          || ![...this.surfaces].some((each: Surface): boolean => this.stopper_resolve(each).id === event.origin)
          || this.stopper_resolve(surface).id === event.origin;
        if (mine) this.send(surface.socket, { type: 'session', surface: DAEMON_SURFACE, envelope: event.envelope });
      } else if (event.kind === 'progress') {
        // A joblet's progress is its own surface's, live: nobody else's views follow it.
        if (this.stopper_resolve(surface).id === event.origin) this.send(surface.socket, { type: 'progress', id: event.id, ...event.progress });
      } else if (event.kind === 'watched') {
        this.send(surface.socket, { type: 'watched', subject: event.subject, state: event.state });
      } else if (this.stopper_resolve(surface).id === event.origin) {
        // A numbering is the listing surface's own: another surface's `@3`
        // still counts the rows it read (#1273).
        this.send(surface.socket, { type: 'numbered', id: event.id, source: event.source, rows: event.rows, handles: event.handles });
      }
    }
  }

  /**
   * Retains a regard write (last write wins), mirrors it into the engine as
   * session truth, and rebroadcasts it to every attached surface — the
   * writer included, so all surfaces converge on the same retained value.
   *
   * @param regard - The indicated address with its provenance.
   */
  private regard_receive(regard: Regard): void {
    this.regard = regard;
    this.engine.regard_note?.(regard);
    for (const surface of this.surfaces) {
      this.send(surface.socket, { type: 'regard', regard });
    }
  }

  /**
   * Renders the current prompt (when the host supplies a provider) and pushes
   * it to a surface, or to all surfaces when none is given. Called after each
   * command — the context may have changed — and on attach.
   *
   * @param target - The surface to push to; omitted to push to all.
   */
  private async promptline_push(target?: Surface): Promise<void> {
    if (!this.promptProvider) {
      return;
    }
    const provided: PromptContext = await this.promptProvider(this.lastCommand);
    // The session's open questions are the daemon's to count, not the backend's.
    const context: PromptContext = this.questionsOpen.size > 0 ? { ...provided, questions: this.questionsOpen.size } : provided;
    // A step still warming settles with no command to announce it, as the index does.
    this.promptWarmupActive = context.procWarmup !== undefined || (context.warmupPending?.length ?? 0) > 0;
    if (target) {
      this.send(target.socket, { type: 'promptline', context });
      return;
    }
    for (const surface of this.surfaces) {
      this.send(surface.socket, { type: 'promptline', context });
    }
  }

  /**
   * Replays the retained scrollback to a freshly attached surface as session
   * events, so it arrives seeing recent activity rather than blank.
   *
   * @param socket - The surface to replay to.
   */
  private scrollback_replay(socket: WebSocket): void {
    for (const entry of this.scrollback) {
      this.send(socket, { type: 'session', surface: entry.surface, envelope: entry.envelope });
    }
  }

  /**
   * Records an envelope in scrollback (trimming to the retention bound) and
   * broadcasts it to every attached surface except the one that produced it,
   * which already received it as the correlated `result`.
   *
   * @param origin - The surface that produced the envelope.
   * @param envelope - The envelope to publish.
   */
  private bus_publish(origin: Surface, envelope: CommandEnvelope, mirrored: boolean = false): void {
    this.scrollback.push({ surface: origin.id, envelope });
    if (this.scrollback.length > this.scrollbackSize) {
      this.scrollback.splice(0, this.scrollback.length - this.scrollbackSize);
    }
    // A browser that mirrors a command into its own consoles has shown it
    // there already: their chells are skipped, every other surface hears it.
    const shown: string[] = mirrored ? this.terminalsOf(origin) : [];
    for (const surface of this.surfaces) {
      if (surface.capabilities.terminal !== undefined && shown.includes(surface.capabilities.terminal)) continue;
      if (surface !== origin) {
        this.send(surface.socket, { type: 'session', surface: origin.id, envelope, ...(origin.capabilities.terminal !== undefined ? { terminal: origin.capabilities.terminal } : {}) });
      }
    }
  }

  /**
   * Notes a line that ended, for the prompt context, and refreshes the prompt. A remote REPL draws its next prompt
   * as soon as `result` resolves the command, so the line awaits this before it is answered: the prompt cannot lag
   * one command behind state changes such as `cd`. Returns the push itself, so the line waits on nothing more.
   *
   * @param slot - The line's slot, holding its turn.
   * @param exitCode - Its exit status.
   * @returns The prompt push.
   */
  private line_end(slot: CommandSlot, exitCode: number): Promise<void> {
    this.lastCommand = {
      durationMs: Math.round(performance.now() - slot.startedAt),
      exitCode,
    };
    return this.promptline_push();
  }

  /**
   * Answers a line that ended: replies to the requester with the result, and
   * publishes each envelope to the session bus. Runs inside the line's slot,
   * while it still holds its turn.
   *
   * @param slot - The line's slot, holding its turn.
   * @param message - The execute request.
   * @param outcome - What the line came to.
   */
  private line_answer(slot: CommandSlot, message: ExecuteMessage, outcome: LineOutcome): void {
    const origin: Surface = slot.origin;
    const { envelopes, failureReason, exitCode } = outcome;
    if (envelopes !== undefined) {
      this.send(origin.socket, { type: 'result', id: message.id, envelopes, exitCode });
      // Instrument traffic (a panel's silent refresh, an ambient cycler)
      // is surface-internal: it never enters the session bus or the
      // scrollback, so siblings and reattach replays carry only what the
      // operator actually did.
      if (message.instrument !== true) {
        for (const envelope of envelopes) {
          this.bus_publish(origin, envelope, message.mirrored === true);
        }
      }
    } else {
      this.send(origin.socket, {
        type: 'error',
        id: message.id,
        reason: failureReason ?? 'engine execution failed',
      });
    }
  }

  /**
   * Takes a hold for work no line of a surface runs (a joblet): it waits in
   * the same lane as every line, and runs beside the lines it shares
   * nothing with (#1273).
   *
   * @param holds - What the work changes, or 'all'.
   * @returns Gives the hold back; a second call does nothing.
   */
  public hold_take(holds: string[] | 'all'): Promise<() => void> {
    return this.commandLane.hold_take(holds);
  }

  /**
   * Waits aside: the running command steps out of the lane while it waits
   * on something that is not the session's work (a task's next line), so
   * other lines run meanwhile, and takes its turn again before going on.
   * Its surface's STOP still reaches it.
   *
   * @param waiting - What it waits on.
   * @returns What that resolved with.
   */
  public aside_current<T>(waiting: Promise<T>): Promise<T> {
    return this.commandLane.aside_await(waiting);
  }

  /**
   * Raises a prompt on the surface running the current command, returning its
   * answer. The host installs an engine-side input broker that calls this; the
   * engine therefore prompts through the wire without knowing the transport.
   *
   * @param message - The prompt text to show.
   * @param hidden - Whether to request no-echo entry (a password).
   * @returns The surface's answer.
   * @throws {Error} When no command is executing, the surface cannot securely
   *   collect a requested hidden answer, or the surface disconnects before
   *   answering.
   */
  public prompt_current(request: PromptRelay): Promise<string> {
    // A stopped command may not ask anyone anything.
    if (this.engine.command_stopped?.() === true) return Promise.reject(new Error('the command was stopped'));
    const origin: Surface | null = this.commandLane.currentOrigin;
    if (!origin) {
      return Promise.reject(new Error('no active command to prompt for'));
    }
    if (this.commandLane.currentInstrument) {
      // A surface's own housekeeping asked the operator a question. It is
      // refused here rather than shown, because the operator did not issue
      // the command that raised it and cannot be expected to answer for it.
      return Promise.reject(new Error('an instrument command cannot ask the operator a question'));
    }
    if (request.hidden && !origin.capabilities.hiddenInput) {
      return Promise.reject(new Error('this surface cannot securely collect hidden input'));
    }
    if (this.replies.prompts.pending_has(origin.socket)) {
      // One question at a time. Queuing them invisibly hands an operator a
      // question whose command they have forgotten issuing.
      return Promise.reject(new Error('another question is already open on this surface'));
    }
    // An open question is the session's to show: every surface's prompt
    // context counts it, and `who` says who asked what.
    this.questionsOpen.set(origin, { message: request.message, at: performance.now() });
    void this.promptline_push();
    const settled = (): void => {
      this.questionsOpen.delete(origin);
      void this.promptline_push();
    };
    // The command that asks, by the id its surface gave it: read now, while it is the one running.
    const executeId: string | null = this.commandLane.currentId;
    return this.commandLane.person_await((): Promise<string> => this.replies.prompts.open(origin.socket, (promptId: string): void => {
      this.send(origin.socket, {
        type: 'prompt',
        promptId,
        message: request.message,
        hidden: request.hidden,
        ...(request.wants === undefined ? {} : { wants: request.wants }),
        ...(request.path === undefined ? {} : { path: request.path }),
        ...(request.commit === undefined ? {} : { commit: request.commit }),
        ...(executeId === null ? {} : { executeId }),
        ...(request.purpose === undefined ? {} : { purpose: request.purpose }),
        ...(request.subject === undefined ? {} : { subject: request.subject }),
      });
    }).finally(settled));
  }

  /**
   * Streams structured progress from the executing command to its origin
   * surface. Progress is live-only; when no command is active or the surface is
   * gone, the event is dropped.
   *
   * @param event - The structured progress facts.
   * @returns True when the event was sent to a surface.
   */
  public progress_current(event: ProgressEvent): boolean {
    const origin: Surface | null = this.commandLane.currentOrigin;
    const id: string | null = this.commandLane.currentId;
    if (!origin || !id || origin.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.send(origin.socket, { type: 'progress', id, ...event });
    return true;
  }

  /**
   * Sends a typed event from the executing command to its origin surface.
   * Like output, an event is live only: when no command is active or the
   * origin surface is gone, it is dropped.
   *
   * @param kind - What the data is (`games.trek.state`).
   * @param data - The event, shaped by its kind.
   * @returns True when the event was sent to a surface.
   */
  public event_current(kind: string, data: unknown): boolean {
    if (this.engine.command_stopped?.() === true) return false;
    const origin: Surface | null = this.commandLane.currentOrigin;
    const id: string | null = this.commandLane.currentId;
    if (!origin || !id || origin.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.send(origin.socket, { type: 'event', id, kind, data });
    return true;
  }

  /**
   * Streams an opaque live output chunk from the executing command to its
   * origin surface. Output is live telemetry, distinct from final envelopes;
   * when no command is active or the origin surface is gone, it is dropped.
   *
   * @param channel - The output channel that produced the chunk.
   * @param chunk - The text chunk to forward.
   * @returns True when the chunk was sent to a surface.
   */
  public output_current(channel: 'data' | 'err' | 'status', chunk: string): boolean {
    // An abandoned command's late output belongs to no one.
    if (this.engine.command_stopped?.() === true) return false;
    const origin: Surface | null = this.commandLane.currentOrigin;
    const id: string | null = this.commandLane.currentId;
    if (!origin || !id || origin.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    this.send(origin.socket, { type: 'output', id, channel, chunk });
    return true;
  }

  /**
   * Runs a pipeline segment on the surface running the current command,
   * returning its output. The host installs a `pipeSegment` on its engine-side
   * surface that calls this, so a pipeline's segments run on the client and
   * never on the daemon host. Data crosses the wire base64-encoded.
   *
   * @param command - The segment command line.
   * @param input - The bytes to feed the segment.
   * @returns The segment's output bytes.
   * @throws {Error} When no command is executing or the surface disconnects.
   */
  public pipe_current(command: string, input: Buffer): Promise<Buffer> {
    const origin: Surface | null = this.surfaceActing();
    if (!origin) {
      return Promise.reject(new Error('no active command to run a pipe segment for'));
    }
    const elsewhere: string | null = this.elsewhere_refusal(origin, 'a pipeline segment');
    if (elsewhere !== null) return Promise.reject(new Error(elsewhere));
    const lineId: string | null = this.commandLane.currentId;
    return this.replies.pipes.open(origin.socket, (pipeId: string): void => {
      this.send(origin.socket, { type: 'pipe', pipeId, command, input: input.toString('base64'), ...(lineId === null ? {} : { lineId }) });
    });
  }

  /**
   * Why a request for a program on a surface's machine may not go where it would: to a surface other than the one
   * that sent the running line (a browser holding the terminal that typed it). That surface did not send the line
   * and has nothing to run it against, so the daemon refuses here, before anything is sent, and the line says why.
   *
   * @param acting - The surface the request would go to.
   * @param what - What would run, for the words.
   * @returns The refusal, or null when it goes to the line's own surface.
   */
  private elsewhere_refusal(acting: Surface, what: string): string | null {
    const origin: Surface | null = this.commandLane.currentOrigin;
    if (origin === null || origin === acting) return null;
    return `${what} for this line would run on another surface than the one that sent it; nothing ran`;
  }

  /**
   * Runs a host-shell command on the surface running the current command.
   * The daemon never spawns the process itself.
   *
   * @param command - The shell command without the leading `!`.
   * @returns The surface process exit code.
   * @throws {Error} When no command is executing or the surface disconnects.
   */
  public shell_current(command: string, toIssuer: boolean = false): Promise<number> {
    // Under host control a terminal's own chell runs it, in its pty: it is
    // on this host already, and a full-screen program gets a terminal.
    const origin: Surface | null = toIssuer ? this.commandLane.currentOrigin : this.surfaceActing();
    if (!origin) {
      return Promise.reject(new Error('no active command to run a shell command for'));
    }
    if (!origin.capabilities.shellCommands) {
      return Promise.reject(new Error('this surface has no shell, and the daemon was not started with --host-control'));
    }
    const elsewhere: string | null = this.elsewhere_refusal(origin, 'a host command');
    if (elsewhere !== null) return Promise.reject(new Error(elsewhere));
    const lineId: string | null = this.commandLane.currentId;
    return this.replies.shells.open(origin.socket, (shellId: string): void => {
      this.send(origin.socket, { type: 'shell', shellId, command, ...(lineId === null ? {} : { lineId }) });
    });
  }

  /**
   * Runs a host-shell command on a pseudo-terminal of the daemon's own, for a
   * surface that is a terminal (it declared `tty`): sized and typed as that
   * terminal, the daemon's working directory, output relayed raw to that
   * surface alone (`hostPtyStart`, `hostPtyData`, `hostPtyExit`), its keys
   * and sizes taken back (`hostPtyInput`, `hostPtyResize`). The caller has
   * already decided the host runs `!` (the `shell` tier).
   *
   * @param command - The shell command without the leading `!`.
   * @param signal - Stops the program when the line is cancelled.
   * @returns The exit status, or null when the surface is not a terminal or
   *   this daemon has no ptys (the command then runs on pipes).
   * @example
   * const code: number | null = await daemon.hostPty_current('nvim notes.txt', signal);
   */
  public hostPty_current(command: string, signal?: AbortSignal): Promise<number> | null {
    return this.hostPtyRelay.pty_run(this.commandLane.currentOrigin, this.commandLane.currentId, command, signal);
  }

  /**
   * Opens content in the editor of the surface running the current command
   * and returns the edited result. The host installs a `localEdit` on its
   * engine-side surface that calls this, so `edit` opens the operator's own
   * editor and never one on the daemon host.
   *
   * @param content - The content to edit.
   * @param extension - An optional filename extension for syntax mode.
   * @param path - The file being edited, for an editor that stays open and
   *   saves back to it (a browser's editor pane).
   * @param named - The file as the line typed it, so a surface on another
   *   machine holds the edit to its own line's operand.
   * @returns The edited content and whether it changed, or that an editor
   *   which stays open took it.
   * @throws {Error} When no command is executing or the surface disconnects.
   */
  public edit_current(content: string, extension: string | undefined, path?: string, named?: string): Promise<EditOutcome> {
    const origin: Surface | null = this.surfaceActing();
    if (!origin) {
      return Promise.reject(new Error('no active command to edit for'));
    }
    // The asking line's id goes only to the surface that sent the line; a browser holding a terminal's line edits
    // by its own route and needs none.
    const lineId: string | null = origin === this.commandLane.currentOrigin ? this.commandLane.currentId : null;
    // Someone is editing: the session is free meanwhile.
    return this.commandLane.person_await((): Promise<EditOutcome> => this.replies.edits.open(origin.socket, (editId: string): void => {
      this.send(origin.socket, { type: 'edit', editId, content, extension, ...(path === undefined ? {} : { path }), ...(named === undefined ? {} : { named }), ...(lineId === null ? {} : { lineId }) });
    }));
  }

  /**
   * Reports what the surface running the current command can do on its own
   * machine. A daemon has no capabilities of its own to offer: every one it
   * presents belongs to whichever surface asked.
   *
   * @returns The executing surface's declared capabilities; nothing when no
   *   command is running.
   */
  /**
   * The surfaces attached now, each named a terminal or a browser, the one
   * running the current command marked: what `who` answers.
   *
   * @returns The surfaces, in attach order.
   */
  public surfaces_list(): Array<{ id: string; kind: 'chell' | 'browser'; you: boolean; asking?: string }> {
    return [...this.surfaces].map((each: Surface) => ({
      id: each.id,
      kind: each.capabilities.shellCommands ? 'chell' as const : 'browser' as const,
      you: each === this.commandLane.currentOrigin,
      ...(this.questionsOpen.has(each) ? { asking: (this.questionsOpen.get(each) as { message: string }).message } : {}),
    }));
  }

  public capabilities_current(): { fileDelivery: boolean; localFilesystem: boolean; color: boolean; pipeSegments: boolean; tasks: boolean } | null {
    const origin: Surface | null = this.surfaceActing();
    return origin ? {
      fileDelivery: origin.capabilities.fileDelivery,
      localFilesystem: origin.capabilities.localFilesystem,
      // Raised with the person's password: a terminal's lines act as its owning browser's.
      tasks: origin.capabilities.tasksGranted,
      // A surface that runs shell commands (a chell) runs pipe segments too.
      pipeSegments: origin.capabilities.shellCommands,
      color: this.commandLane.currentOrigin?.capabilities.color ?? origin.capabilities.color,
    } : null;
  }

  /**
   * Asks the surface running the current command to place a file where its
   * operator can reach it. The host installs a `fileDeliver` on its engine-side
   * surface that calls this, so `download` writes to the operator's machine and
   * never to the daemon host's disk.
   *
   * Only the request crosses here. The surface fetches the bytes itself from
   * `/vfs`, which is the same token-gated route a browser already uses to
   * render a file natively.
   *
   * @param request - What to deliver and where the operator asked for it.
   * @returns Where the file landed and how large it was.
   * @throws {Error} When no command is executing or the surface disconnects.
   */
  public deliver_current(request: FileDeliverRequest): Promise<DeliverOutcome> {
    const origin: Surface | null = this.surfaceActing();
    if (!origin) {
      return Promise.reject(new Error('no active command to deliver a file for'));
    }
    if (!origin.capabilities.fileDelivery) {
      return Promise.reject(new Error('this surface cannot receive a file'));
    }
    // The surface's own id for the line that is asking: it binds the delivery to that line. Only the surface that
    // sent the line is told it; a browser holding a terminal's line delivers by its own route, with no line of its own.
    const line: string | null = origin === this.commandLane.currentOrigin ? this.commandLane.currentId : null;
    return this.replies.deliveries.open(origin.socket, (deliverId: string): void => {
      this.send(origin.socket, {
        type: 'deliver',
        deliverId,
        ...(line !== null ? { id: line } : {}),
        path: request.path,
        filename: request.filename,
        ...(request.destination !== undefined ? { destination: request.destination } : {}),
        ...(request.size !== undefined ? { size: request.size } : {}),
        ...(request.contentType !== undefined ? { contentType: request.contentType } : {}),
        ...(request.source !== undefined ? { source: request.source } : {}),
      });
    });
  }

  /**
   * Runs one completion request and sends its reply, or an error. Completion
   * is a read and is not broadcast.
   *
   * @param socket - The surface to reply to.
   * @param message - The completion request.
   */
  private async complete_run(socket: WebSocket, message: CompleteRequest): Promise<void> {
    try {
      const result: CompletionResult = await this.engine.line_complete(message.prefix);
      // The surfaces' own subjects and claimed verbs complete like any command.
      const claims: SurfaceClaim[] = [...this.surfaces].flatMap((each: Surface): SurfaceClaim[] => each.capabilities.claims);
      const offered: string[] = claimCandidates_list(claims, message.prefix).filter((word: string): boolean => !result.candidates.includes(word));
      this.send(socket, {
        type: 'complete',
        id: message.id,
        prefix: result.prefix,
        candidates: [...result.candidates, ...offered],
      });
    } catch (err: unknown) {
      const reason: string = err instanceof Error ? err.message : String(err);
      this.send(socket, { type: 'error', id: message.id, reason });
    }
  }

  /**
   * Sends a message to a surface if the socket is still open.
   *
   * @param socket - The destination surface.
   * @param message - The message to send.
   */
  /**
   * Tells every attached surface the daemon is going away, and why; resolves
   * once each message has left (or a short wait has passed), so the process
   * can exit after it rather than before.
   *
   * @param cause - Why: a door restart, an administrator's end, or a plain stop.
   * @param waitMs - The longest it waits for the sends to leave.
   */
  public closing_announce(cause: ClosingCause, waitMs: number = 500): Promise<void> {
    const sends: Array<Promise<void>> = [];
    for (const surface of this.surfaces) {
      if (surface.socket.readyState !== WebSocket.OPEN) continue;
      sends.push(new Promise<void>((resolve: () => void): void => {
        surface.socket.send(JSON.stringify({ type: 'closing', cause }), (): void => resolve());
      }));
    }
    return Promise.race([
      Promise.all(sends).then((): void => undefined),
      new Promise<void>((resolve: () => void): void => { setTimeout(resolve, waitMs).unref(); }),
    ]);
  }

  private send(socket: WebSocket, message: ServerMessage): void {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(message));
    }
  }
}
