/**
 * @file The `chell --daemon` launcher.
 *
 * Hosts the already-created chell engine behind a CALYPSO daemon. Two host
 * concerns are handled here that the transport-agnostic daemon (in calypso)
 * cannot: color is forced on (a daemon has no TTY, so chalk would otherwise
 * strip it, and the rendered text must carry color for a remote terminal to
 * reproduce the local experience), and the engine's live sink output is
 * routed through the command's origin surface rather than rendered on the
 * daemon's own console.
 *
 * @module
 */
import { elevation_read, type ElevationDoor } from './elevation.js';
import * as path from 'node:path';
import chalk from 'chalk';
import { CalypsoDaemon, type PromptLastCommand } from './server.js';
import { bundledWebRoot_find, webRoot_resolve, webRootBuild_read, webRootVersion_read, type WebRootBuild } from './static.js';
import { hostFqdn_get } from './host.js';
import { codeWatch_start, type CodeWatch } from './codeIdentity.js';
import { token_generate, tokenWords_say, type TokenWords } from './token.js';
import type { BrasaEngine } from '@fnndsc/brasa/core';
import type { ProgressEvent, PromptContext } from '@fnndsc/menu';
import type { OutputSink, Surface, SurfaceCapabilities, SurfacePeer, PromptRequest, LocalEditRequest, LocalEditResult } from '@fnndsc/menu/surface';
import type { FileDeliverRequest, FileDeliverResult } from '@fnndsc/menu';
import { backend_get, builtinCommand_names, type Backend, type SessionIdentity } from '@fnndsc/brasa/core';
import { stackBanner_rows, versions_get, versions_selectForBackend, buildHash_get, type StackBannerRow } from '@fnndsc/brasa/core';
import { identity_normalise, berth_write, berth_path, probeKey_generate, closing_take, type Berth } from './berth.js';
import type { ClosingCause } from '@fnndsc/menu';
import { attachFile_write, attachNote_lines } from './attachFile.js';
import { CHELL_ON_PATH, chellLaunch_find, type SurfaceLaunch } from './consoleSession.js';
import { Terminals, ptySpawn_load, type PtySpawn } from './terminals.js';
import { HOST_CONTROL_OFF, daemonCapabilities_compose, pipeSegment_run, hostControl_guard, hostControl_tiers, hostShell_run, hostShellTerminal_refusal, type HostControlPolicy } from './hostControl.js';
import { rival_read, rivalRefusal_lines, type RivalStanding } from './rival.js';
import { launchBanner_lines } from './launchBanner.js';
import { BIND_ENV, NO_PTY_ENV, WEB_ROOT_ENV } from './settings.js';

/** What a launched daemon hands back to its host (the console face's feed). */
export interface DaemonLaunchInfo {
  /** The CUBE identity this daemon hosts. */
  identity: string;
  /** The WebSocket wire address. */
  url: string;
  /** The attach token gating every session. */
  token: string;
  /** The berth file advertising this daemon. */
  berthPath: string;
  /** The ARGUS web-surface address, when a bundle is served. */
  argusUrl: string | null;
  /** The running daemon, for live telemetry. */
  daemon: CalypsoDaemon;
  /** The declared host-control policy. */
  hostControl: HostControlPolicy;
  /** The bind address, for the face's exposure line. */
  bindHost: string;
}

/** The daemon sink forwards live command output to the executing surface. */
export class DaemonSink implements OutputSink {
  constructor(private readonly daemon: CalypsoDaemon) {}

  /** @inheritdoc */
  public data_write(chunk: string | Buffer): void { this.output_write('data', chunk); }
  /** @inheritdoc */
  public err_write(chunk: string | Buffer): void { this.output_write('err', chunk); }
  /** @inheritdoc */
  public status_write(text: string): void { this.daemon.output_current('status', text); }
  /** @inheritdoc */
  public progress_write(event: ProgressEvent): void { this.daemon.progress_current(event); }
  /** @inheritdoc */
  public event_write(kind: string, data: unknown): void { this.daemon.event_current(kind, data); }

  private output_write(channel: 'data' | 'err', chunk: string | Buffer): void {
    const text: string = typeof chunk === 'string' ? chunk : chunk.toString('utf-8');
    this.daemon.output_current(channel, text);
  }
}

/**
 * Builds the surface a daemon-hosted engine talks to.
 *
 * Interactivity is a surface capability: prompts, pipeline segments, shell
 * escapes, local editing and file delivery reach the surface running the
 * command through the daemon's brokers, without knowing the transport. Nothing
 * ever spawns on the daemon host, and nothing is ever written to its disk.
 *
 * @param daemon - The daemon whose brokers deliver the capability requests.
 * @returns The surface to install through the engine's `surface_install`.
 */
export function daemonSurface_create(daemon: CalypsoDaemon, policy: HostControlPolicy = HOST_CONTROL_OFF): Surface {
  return {
    // A daemon has no capabilities of its own to offer. Those that vary by
    // surface are read from whichever one is executing, as it declared them on
    // attach — a browser and a remote shell differ, and answering for both
    // would either archive a directory a shell wanted whole or hand a browser
    // a tree it cannot hold.
    get capabilities(): SurfaceCapabilities {
      return daemonCapabilities_compose(daemon.capabilities_current(), policy);
    },
    peers: (): SurfacePeer[] => daemon.surfaces_list(),
    prompt: (request: PromptRequest): Promise<string> =>
      daemon.prompt_current({
        message: request.message,
        hidden: request.hidden ?? false,
        ...(request.wants === undefined ? {} : { wants: request.wants }),
        ...(request.path === undefined ? {} : { path: request.path }),
        ...(request.commit === undefined ? {} : { commit: request.commit }),
        ...(request.purpose === undefined ? {} : { purpose: request.purpose }),
        ...(request.subject === undefined ? {} : { subject: request.subject }),
      }),
    // Under host control the host wins: the segment or the shell runs here,
    // output on the session bus like any command's. Otherwise both relay to
    // the surface that typed them.
    pipeSegment: (command: string, input: Buffer, signal?: AbortSignal): Promise<Buffer> =>
      pipeSegment_run(policy, command, input, (segment: string, bytes: Buffer): Promise<Buffer> => daemon.pipe_current(segment, bytes), signal),
    // A terminal's chell is on this host: under host control it runs `!` in
    // its own pty, so a full-screen program gets a terminal (#1096). A
    // surface that is a terminal elsewhere (a remote chell in ssh) gets a pty
    // of the daemon's, relayed to it; any other gets pipes, and a program
    // that would wait forever for a terminal there is refused by name.
    shellCommand: (command: string, signal?: AbortSignal): Promise<number> => {
      if (!policy.tiers.has('shell')) return daemon.shell_current(command);
      if (daemon.current_isTerminal()) return daemon.shell_current(command, true);
      const onPty: Promise<number> | null = daemon.hostPty_current(command, signal);
      if (onPty !== null) return onPty;
      const refusal: string | null = hostShellTerminal_refusal(command);
      if (refusal !== null) return Promise.reject(new Error(refusal));
      return hostShell_run(command, (channel: 'data' | 'err', chunk: string): void => { daemon.output_current(channel, chunk); }, signal);
    },
    localEdit: (request: LocalEditRequest): Promise<LocalEditResult> =>
      daemon.edit_current(request.content, request.extension, request.path, request.named),
    fileDeliver: (request: FileDeliverRequest): Promise<FileDeliverResult> =>
      daemon.deliver_current(request),
    // A command following a task waits out of the lane, so the session runs other lines meanwhile.
    aside: <T>(waiting: Promise<T>): Promise<T> => daemon.aside_current(waiting),
    // A joblet holds what its line changes, in the same lane as every line.
    hold: (holds: string[] | 'all'): Promise<() => void> => daemon.hold_take(holds),
  };
}

/**
 * The daemon's prompt provider: the backend's prompt context for the last
 * command, with the host-control tiers this daemon declares.
 *
 * @param prompt - The backend's prompt.
 * @param hostControl - The declared host-control policy.
 * @returns What the daemon calls for each promptline.
 */
function promptProvider_wrap(
  prompt: NonNullable<Backend['prompt']>,
  hostControl: HostControlPolicy,
): (last?: PromptLastCommand) => Promise<PromptContext> {
  return async (last?: PromptLastCommand): Promise<PromptContext> => ({
    ...(await prompt(
      last !== undefined
        ? { lastCommandDurationMs: last.durationMs, lastExitCode: last.exitCode }
        : {},
    )),
    ...(hostControl.tiers.size > 0 ? { hostControl: hostControl_tiers(hostControl) } : {}),
  });
}

/**
 * What a launcher decided beyond the engine.
 *
 * @property hostControl - The declared host-control policy (off by default).
 */
export interface DaemonLaunchOptions {
  hostControl?: HostControlPolicy;
  /**
   * The web surface's built bundle, as the launcher found it (chell finds
   * ARGUS); `CALYPSO_WEB_ROOT` and a bundle in the working directory or the
   * enclosing checkout come first. calypso itself depends on no surface.
   */
  webRoot?: string | null;
  /**
   * How to run the chell a browser's terminal holds: chell passes itself;
   * the standalone calypso binary runs the `chell` on the path.
   */
  surfaceLaunch?: SurfaceLaunch;
}

/**
 * Where the web surface is served from, when a built bundle is found: an explicit CALYPSO_WEB_ROOT wins, then the
 * working directory, then the checkout enclosing this module — so a dev-tree `chell --daemon` serves the surface
 * from any directory, with no configuration at all — and last the bundle the launcher found (an installed ARGUS,
 * for somebody who installed rather than cloned).
 *
 * @param options - What the launcher decided; its `webRoot` is the bundle it found, read after the rest.
 * @returns The web root, or null when none is found.
 */
function launchWebRoot_resolve(options: DaemonLaunchOptions): string | null {
  return webRoot_resolve([
    process.env[WEB_ROOT_ENV],
    path.join(process.cwd(), 'apps', 'argus', 'dist'),
    bundledWebRoot_find() ?? undefined,
    options.webRoot ?? undefined,
  ]);
}

/**
 * What a launched daemon is made with, beyond the engine.
 *
 * @example
 * ```ts
 * const facts: LaunchDaemonFacts = { token, bindHost: '127.0.0.1', webRoot: null, backend, hostControl, surfaceBuild: null, elevation: null };
 * ```
 */
interface LaunchDaemonFacts {
  /** The attach token. */
  token: string;
  /** The address to bind. */
  bindHost: string;
  /** The web surface to serve, or null. */
  webRoot: string | null;
  /** The session's backend. */
  backend: Backend;
  /** The declared host-control policy. */
  hostControl: HostControlPolicy;
  /** The page this kernel starts beside, as it stood at launch, or null. */
  surfaceBuild: WebRootBuild | null;
  /** The door a surface can be raised at with the person's password, or null. */
  elevation: ElevationDoor | null;
}

/**
 * Makes the daemon over an engine, with what the launcher decided.
 *
 * @param engine - The engine to host.
 * @param facts - What the daemon is made with.
 * @param codeCheck - Reads the daemon's own code on disk again, on each attach.
 * @returns The daemon, not yet listening.
 */
function launchDaemon_make(engine: BrasaEngine, facts: LaunchDaemonFacts, codeCheck: () => void): CalypsoDaemon {
  const { token, bindHost, webRoot, backend, hostControl, surfaceBuild, elevation } = facts;
  return new CalypsoDaemon({
    engine,
    token,
    host: bindHost,
    port: 0,
    ...(webRoot !== null ? { webRoot } : {}),
    // Which backend the session runs over: a surface draws that composition.
    backend: backend.id,
    // Only the daemon holds the session context, so it renders the themed
    // prompt and pushes it to surfaces. The backend says what both carry.
    ...(backend.telemetry !== undefined ? { telemetryProvider: backend.telemetry } : {}),
    ...(backend.prompt !== undefined ? { promptProvider: promptProvider_wrap(backend.prompt, hostControl) } : {}),
    // Report this process's own versions and build hash so attaching surfaces
    // greet with the daemon's truth rather than their local install's.
    // The stack the session is made of: ChRIS's packages only for a ChRIS session.
    stack: { ...versions_selectForBackend(versions_get(), backend.id), build: buildHash_get(), ...(surfaceBuild !== null ? { surface: surfaceBuild } : {}) },
    hostControl: hostControl_tiers(hostControl),
    // The words the engine runs itself, so an attached chell grants a pipeline's host segments as the engine routes them.
    engineCommands_list: (): readonly string[] => builtinCommand_names(),
    // The door this session can be raised at with the person's password, when its host named one (D14).
    ...(elevation !== null ? { elevation } : {}),
    codeCheck,
  });
}

/**
 * Writes the berth: where this daemon can be reached, what code it runs (a door that ships newer code restarts the
 * session at the next login rather than mount an older kernel), and how it proves it is this instance
 * (`/instance`): a key of this launch's, over its identity, pid and boot.
 *
 * @param daemon - The daemon, listening.
 * @param identity - The identity it hosts.
 * @param url - Its wire address.
 * @param token - Its attach token.
 * @returns When it booted, as the berth says.
 */
function launchBerth_publish(daemon: CalypsoDaemon, identity: string, url: string, token: string): string {
  const booted: string = new Date().toISOString();
  const probeKey: string = probeKey_generate();
  daemon.instance_set({ probeKey, identity, pid: process.pid, booted });
  const berth: Berth = { identity, url, token, pid: process.pid, versions: { ...versions_get() } as Record<string, string>, booted, probeKey };
  berth_write(berth);
  return booted;
}

/**
 * Offers terminals: a browser's console as a chell under a pty, attached back over loopback (or the one address
 * bound, when that is not a wildcard). A machine where node-pty did not build offers none; its surfaces fall back
 * to the transcript console (deprecated). The same ptys run a terminal surface's `!` under host control.
 *
 * @param daemon - The daemon, listening.
 * @param ptySpawn - node-pty's spawn, or null when this machine offers no ptys.
 * @param identity - The identity a terminal's chell attaches as.
 * @param port - The port bound.
 * @param token - The attach token.
 * @param bindHost - The address bound.
 * @param options - What the launcher decided; its `surfaceLaunch` is read only when a pty is offered.
 */
function launchTerminals_offer(
  daemon: CalypsoDaemon,
  ptySpawn: PtySpawn | null,
  identity: string,
  port: number,
  token: string,
  bindHost: string,
  options: DaemonLaunchOptions,
): void {
  daemon.ptySpawn_set(ptySpawn);
  if (ptySpawn !== null) {
    const terminalHost: string = bindHost === '0.0.0.0' ? '127.0.0.1' : bindHost;
    daemon.terminals_set(new Terminals({
      spawn: ptySpawn,
      launch: options.surfaceLaunch ?? chellLaunch_find() ?? CHELL_ON_PATH,
      target: { identity, url: `ws://${terminalHost}:${String(port)}`, token },
    }));
  }
}

/**
 * Exits with the rival refusal lines if `rival` is non-null.
 *
 * @param rival - Standing rival daemon, or null.
 * @param identity - Normalized session identity.
 * @param sessionIdentity - Session identity (read for `.connected` only when `rival` is non-null).
 */
function rivalGuard_enforce(rival: RivalStanding | null, identity: string, sessionIdentity: SessionIdentity): void {
  if (rival === null) return;
  const [refusal, hint] = rivalRefusal_lines(rival, sessionIdentity.connected ? ` ${identity}` : '');
  console.error(chalk.red(refusal));
  console.error(chalk.gray(hint));
  process.exit(1);
}

/**
 * Exits if `hostControl` is refused on `bindHost`.
 *
 * @param hostControl - Host control policy.
 * @param bindHost - Bind host address.
 */
function hostControlGuard_enforce(hostControl: HostControlPolicy, bindHost: string): void {
  const refusal: string | null = hostControl_guard(hostControl, bindHost);
  if (refusal === null) return;
  console.error(chalk.red(`[!] ${refusal}`));
  process.exit(1);
}

/**
 * Installs SIGINT/SIGTERM handlers and writes the attach note for `identity`.
 *
 * @param daemon - Launched daemon instance.
 * @param identity - Normalized session identity.
 * @param booted - ISO timestamp when the berth booted.
 * @returns The path of the written attach note, or null when not written.
 */
function launchSignals_install(daemon: CalypsoDaemon, identity: string, booted: string): string | null {
  const notePath: string | null = attachFile_write(attachNote_lines(identity, booted));
  if (notePath !== null) process.once('SIGINT', (): void => { process.exit(0); });
  process.once('SIGTERM', (): void => {
    const cause: ClosingCause = closing_take(identity) ?? 'stop';
    void daemon.closing_announce(cause).finally((): void => { process.exit(0); });
  });
  return notePath;
}

/** Inputs for printing the startup stack and address banner lines. */
interface LaunchBannerPrintParams {
  /** Backend identifier. */
  backendId: Backend['id'];
  /** Resolved ARGUS web bundle root, or null. */
  webRoot: string | null;
  /** WebSocket attach URL. */
  url: string;
  /** Active host-control policy. */
  hostControl: HostControlPolicy;
  /** Bound host address. */
  bindHost: string;
  /** Count of resumed jobs. */
  resumed: number;
  /** Normalized session identity. */
  identity: string;
  /** True when the session is connected. */
  connected: boolean;
  /** Attach token. */
  token: string;
  /** Path to the berth file. */
  berthPath: string;
  /** Display host name. */
  displayHost: string;
  /** Bound TCP port. */
  port: number;
  /** Attach note file path, or null. */
  notePath: string | null;
}

/**
 * Prints the startup stack and address banner lines for a newly listening daemon.
 *
 * @param params - Banner inputs.
 */
function launchBanner_print(params: LaunchBannerPrintParams): void {
  const words: TokenWords = tokenWords_say(params.token, process.stdout.isTTY === true, params.berthPath);
  const stackRows: StackBannerRow[] = stackBanner_rows(
    versions_selectForBackend(versions_get(), params.backendId),
    params.webRoot !== null ? webRootVersion_read(params.webRoot) : null,
  );
  const attachHint: string = params.connected ? ` ${params.identity}` : '';
  for (const line of launchBanner_lines({
    stackRows,
    url: params.url,
    build: buildHash_get(),
    hostControl: params.hostControl,
    bindHost: params.bindHost,
    resumed: params.resumed,
    identity: params.identity,
    words,
    berthPath: params.berthPath,
    attachHint,
    displayHost: params.displayHost,
    port: params.port,
    webRoot: params.webRoot,
    notePath: params.notePath,
  })) {
    console.log(line);
  }
}

/**
 * Starts the daemon over an engine and advertises it for same-user discovery.
 *
 * @param engine - The engine to host (already created and connected by boot).
 * @param beforeListen - Optional host preparation run after the duplicate guard
 *   and before the socket binds or the berth is published. It holds the berth
 *   file, which a door waits on, so it is the boot gate alone: a warm-up a
 *   surface can work beside runs after this resolves, with the daemon answering.
 * @param options - What the launcher decided beyond the engine.
 * @returns The launched daemon's addresses and handle, once it is listening;
 *   the process then stays alive on the WebSocket server.
 *
 * @example
 * ```ts
 * const info: DaemonLaunchInfo = await daemon_launch(engine, warmup_gate, { hostControl });
 * ```
 */
export async function daemon_launch(
  engine: BrasaEngine,
  beforeListen?: () => Promise<void>,
  options: DaemonLaunchOptions = {},
): Promise<DaemonLaunchInfo> {
  if (chalk.level < 1) chalk.level = 3;
  const backend: Backend = backend_get();
  const sessionIdentity: SessionIdentity = await backend.session.identity_get();
  const identity: string = identity_normalise(sessionIdentity.user, sessionIdentity.where);

  rivalGuard_enforce(await rival_read(identity), identity, sessionIdentity);
  if (beforeListen) await beforeListen();

  const token: string = token_generate();
  const webRoot: string | null = launchWebRoot_resolve(options);
  const bindHost: string = process.env[BIND_ENV] ?? '127.0.0.1';
  const hostControl: HostControlPolicy = options.hostControl ?? HOST_CONTROL_OFF;
  hostControlGuard_enforce(hostControl, bindHost);
  const surfaceBuild: WebRootBuild | null = webRoot !== null ? webRootBuild_read(webRoot) : null;
  let codeWatch: CodeWatch | null = null;
  const elevation: ElevationDoor | null = elevation_read(process.env);
  const daemon: CalypsoDaemon = launchDaemon_make(engine, { token, bindHost, webRoot, backend, hostControl, surfaceBuild, elevation }, (): void => { void codeWatch?.check().catch((): void => undefined); });
  if (elevation !== null) console.log(chalk.gray(elevation.by === 'confirm'
    ? `    MANAGE by confirmation: ${elevation.user}, at this machine, may raise a surface of this session by saying yes`
    : `    MANAGE by password: ${elevation.user} may raise a surface of this session with their ChRIS password`));
  codeWatch = await codeWatch_start((stale: boolean): void => { daemon.stale_set(stale); }).catch((): null => null);
  engine.sink_install(new DaemonSink(daemon));
  engine.surface_install(daemonSurface_create(daemon, hostControl));
  const resumed: number = engine.jobs_resume?.() ?? 0;

  const port: number = await daemon.start();
  const displayHost: string = bindHost === '0.0.0.0' ? await hostFqdn_get() : bindHost;
  const url: string = `ws://${displayHost}:${String(port)}`;
  const booted: string = launchBerth_publish(daemon, identity, url, token);
  const ptyOff: boolean = process.env[NO_PTY_ENV] === '1';
  const ptySpawn: PtySpawn | null = ptyOff ? null : await ptySpawn_load();
  daemon.terminals_set(null, ptyOff ? 'setting' : 'missing');
  launchTerminals_offer(daemon, ptySpawn, identity, port, token, bindHost, options);

  const notePath: string | null = launchSignals_install(daemon, identity, booted);
  const berthPath: string = berth_path(identity);
  launchBanner_print({ backendId: backend.id, webRoot, url, hostControl, bindHost, resumed, identity, connected: sessionIdentity.connected, token, berthPath, displayHost, port, notePath });

  return {
    identity,
    url,
    token,
    berthPath,
    argusUrl: webRoot !== null ? `http://${displayHost}:${String(port)}/?token=${token}` : null,
    daemon,
    hostControl,
    bindHost,
  };
}
