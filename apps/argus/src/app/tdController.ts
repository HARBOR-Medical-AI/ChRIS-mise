/**
 * @file The TD controller, as the host wires it: the screen `cluster` takes
 * in a stratus session, given back on LEAVE (docs/stratus.adoc, D13).
 *
 * `cluster` (or `cluster <name>`) typed at either console, or a row pressed on
 * the CLUSTERS tile, opens the controller over ARGUS. It reads `cluster
 * status` when it opens and after each line it sends, and takes the
 * `stratus.cluster.state` events a build shows between; while it is up, the
 * lines it runs print to its log and the session's questions stand on its
 * strip. A build is not a game: leaving never stops one, and opening again
 * finds it by its task. Under 340 px the controller does not take the
 * screen and says so; the line runs as text.
 *
 * A module of the host, shaped as the trek bridge's.
 *
 * Key components:
 * - `tdController_wire`: the controller's verbs, over one `TdHost`.
 * - `TdHost`: the controller up, the clusters last read, what it has heard.
 * - `CONTROLLER_MIN_WIDTH`: the narrowest display a takeover takes.
 *
 * Typical usage:
 * ```ts
 * const tdController: TdControllerModule = tdController_wire(context, (names: string[]): void => clusterNames_seen(names));
 * ```
 *
 * Dependencies: the client (through the host context), the voice.
 *
 * @module
 */
import { chrisStatusModelSchema, clusterSizeModelSchema, STRATUS_CHRIS_STATUS_MODEL_KIND, type ChrisStatusRow, clustersModelSchema, clusterSummarySchema, STRATUS_CLUSTER_SIZE_MODEL_KIND, STRATUS_CLUSTER_STATE_EVENT, STRATUS_CLUSTERS_MODEL_KIND,
  type ClusterSizeModel, type ClusterSummary, word_write } from '@fnndsc/menu';

import type { HostContext } from './hostContext.js';
import { askAbout_read, outcome_succeeded } from './lineRun.js';
import { narrowAnswer_join, narrowFailure_join, narrowSaid_compose, takeover_release, takeoverEscape_install } from './screenHost.js';
import { answerModel_extract } from '../calypso/answerModel.js';
import type { ExecuteOutcome, SurfaceAsk } from '../calypso/client.js';
import { TdController } from '../features/controller/screen.js';
import { synthVoice } from '../lcars/synth.js';

/** The narrowest screen the VM controller and the script screen take. */
export const CONTROLLER_MIN_WIDTH: number = 1250;

/** The narrowest screen the TD controller takes: a phone held upright. Its map runs down the screen there. */
export const TD_CONTROLLER_MIN_WIDTH: number = 340;

/** The controller verbs a wired host has. */
export interface TdControllerModule {
  /** Opens the controller on a cluster (`''` for the first), or on NEW when `onNew`; answers what happened, for the console (on a narrow screen, the line's own answer as text). */
  open: (name: string, onNew?: boolean) => Promise<string>;
  /** Whether the controller is on the screen. */
  active_is: () => boolean;
  /** Whether a line of the controller's own is running (its output and questions are the controller's). */
  running_is: () => boolean;
  /** A question the session put to this surface, while one of the controller's lines runs. */
  ask: (request: SurfaceAsk) => Promise<string | null>;
  /** A live output chunk, while one of the controller's lines runs. */
  output_take: (chunk: string) => void;
  /** The door's answer changed (the session was raised): the controller, when up, draws it. */
  mode_refresh: () => void;
  /** Reads the clusters again, when the controller is up. */
  clusters_reread: () => void;
  /** A typed event from the session. */
  event_take: (kind: string, data: unknown) => void;
  /** The clusters last read, for the console's `cluster <name>`. */
  names_get: () => string[];
}

/** What of the host context the TD controller's host reads. */
type TdHostContext = Pick<HostContext, 'client' | 'manage_is' | 'elevation_is' | 'elevate_ask'>;

/** The TD controller up under the page, the clusters it last read, and what it has heard. */
class TdHost {
  /** The controller up, or null. */
  public controller: TdController | null = null;
  /** Whether a line of the controller's own runs. */
  public lineRunning: boolean = false;
  /** The clusters last read. */
  public names: string[] = [];
  /** The tab's title before the controller took it. */
  public titleBefore: string = document.title;
  /** What the controller has heard: for the smoke suite and a diagnosis. */
  public readonly heard: { events: number; reads: number; lastError: string | null } = { events: 0, reads: 0, lastError: null };

  /**
   * Makes the host.
   *
   * @param context - The client and the door's answer.
   * @param namesSeen - Told the clusters each read finds.
   */
  constructor(private readonly context: TdHostContext, private readonly namesSeen: (names: string[]) => void) {}

  /** Reads `cluster status`, and gives the controller what it found. */
  public async status_read(): Promise<void> {
    try {
      const answer: ExecuteOutcome = await this.context.client.line_execute('cluster status', { silent: true, observe: false });
      const model = answerModel_extract(answer, STRATUS_CLUSTERS_MODEL_KIND, (data: unknown) => clustersModelSchema.safeParse(data));
      this.heard.reads++;
      if (model === null) return;
      this.names = model.clusters.map((cluster: ClusterSummary): string => cluster.name);
      this.namesSeen(this.names);
      this.controller?.clusters_take(model.clusters);
      this.controller?.since_refresh();
    } catch (error: unknown) {
      this.heard.lastError = error instanceof Error ? error.message : String(error);
    }
  }

  /**
   * Reads `cluster size` quietly, for a family when one is named.
   *
   * @param family - The family.
   * @returns The model; null when it did not answer one.
   */
  public async size_read(family?: string): Promise<ClusterSizeModel | null> {
    try {
      const answer: ExecuteOutcome = await this.context.client.line_execute(family === undefined ? 'cluster size' : `cluster size --family ${word_write(family)}`, { silent: true, observe: false });
      return answerModel_extract(answer, STRATUS_CLUSTER_SIZE_MODEL_KIND, (data: unknown) => clusterSizeModelSchema.safeParse(data));
    } catch {
      return null;
    }
  }

  /**
   * Reads one ChRIS's status quietly, its accounts among it.
   *
   * @param name - The ChRIS.
   * @returns Its row; null when the session did not answer one.
   *
   * @example
   * (await this.chris_read('blt'))?.live?.accounts?.length; // 2
   */
  public async chris_read(name: string): Promise<ChrisStatusRow | null> {
    try {
      const answer: ExecuteOutcome = await this.context.client.line_execute(`chris status ${word_write(name)}`, { silent: true, observe: false });
      const model = answerModel_extract(answer, STRATUS_CHRIS_STATUS_MODEL_KIND, (data: unknown) => chrisStatusModelSchema.safeParse(data));
      return model?.chris.find((row: ChrisStatusRow): boolean => row.vm === name) ?? null;
    } catch {
      return null;
    }
  }

  /** Gives the screen back. */
  public controller_close(): void {
    const controller: TdController | null = this.controller;
    if (controller === null) return;
    controller.dispose();
    controller.root.remove();
    this.controller = null;
    takeover_release(this.titleBefore);
  }

  /** Esc gives the screen back, ahead of every other Esc listener; a question on the strip is declined first. */
  public escape_install(): void {
    takeoverEscape_install((): TdController | null => this.controller, (): void => { this.controller_close(); });
  }

  /**
   * Makes the controller, its lines run as the operator's: a refused line is said where its control stands, by its exit status.
   *
   * @returns The controller.
   */
  public controller_make(): TdController {
    const context: TdHostContext = this.context;
    const status_read = (): Promise<void> => this.status_read();
    const controller_leave = (): void => { this.controller_close(); };
    const opened: TdController = new TdController({
      run: async (line: string): Promise<boolean> => {
        this.lineRunning = true;
        try {
          // The operator's own line, never instrument traffic: the session may ask its questions.
          const outcome = await context.client.line_execute(line, { operator: true });
          // A refused line is said where its control stands: by its exit status (`a || b` that recovered took).
          return outcome_succeeded(outcome);
        } catch (error: unknown) {
          opened.output_take(`${error instanceof Error ? error.message : String(error)}\n`);
          return false;
        } finally {
          this.lineRunning = false;
        }
      },
      refresh: status_read,
      chris_read: (name: string): Promise<ChrisStatusRow | null> => this.chris_read(name),
      size_read: (family?: string): Promise<ClusterSizeModel | null> => this.size_read(family),
      stop: (): void => context.client.stop_send(),
      leave: controller_leave,
      manage_is: (): boolean | null => context.manage_is(),
      elevate_ask: context.elevation_is() ? (line: string): Promise<boolean> => context.elevate_ask(line) : null,
      voice: { pill: (label: string): void => synthVoice.pill_play(label), cue: (cue: string): void => synthVoice.cue_play(cue) },
    });
    return opened;
  }
}

/**
 * Wires the controller to a host.
 *
 * @param context - The client, read when needed.
 * @param names_seen - Told the clusters each read finds, so the language can claim `cluster <name>`.
 * @returns The controller verbs.
 *
 * @example
 * ```ts
 * const tdController: TdControllerModule = tdController_wire(context, (names: string[]): void => clusterNames_seen(names));
 * ```
 */
export function tdController_wire(context: TdHostContext, names_seen: (names: string[]) => void): TdControllerModule {
  const host: TdHost = new TdHost(context, names_seen);
  (window as unknown as { __argusController?: unknown }).__argusController = {
    view: (): string | null => host.controller?.view_get() ?? null,
    cluster: (): ClusterSummary | null => host.controller?.cluster_get() ?? null,
    asking: (): boolean => host.controller?.asking_is() ?? false,
    heard: (): TdHost['heard'] => ({ ...host.heard }),
  };

  host.escape_install();

  const open = async (name: string, onNew: boolean = false): Promise<string> => {
    if (window.innerWidth < TD_CONTROLLER_MIN_WIDTH) {
      // The controller does not take a narrow screen; the line runs as text, as in chell.
      const said: string = narrowSaid_compose('cluster', 'the controller', 'screen', TD_CONTROLLER_MIN_WIDTH, window.innerWidth);
      try {
        const answer: ExecuteOutcome = await context.client.line_execute(name === '' ? 'cluster status' : `cluster ${word_write(name)}`, { silent: true, observe: false });
        return narrowAnswer_join(said, answer);
      } catch (error: unknown) {
        return narrowFailure_join(said, error);
      }
    }
    if (host.controller !== null) {
      host.controller.cluster_choose(name, onNew);
      return `cluster: the controller is up${name === '' ? '' : `, on ${name}`}`;
    }
    host.titleBefore = document.title;
    const opened: TdController = host.controller_make();
    host.controller = opened;
    document.body.append(opened.root);
    document.body.dataset['takeover'] = 'controller';
    synthVoice.preload();
    synthVoice.cue_play('open');
    void host.status_read().then((): void => opened.cluster_choose(name, onNew));
    return `cluster: the TD controller takes the screen${name === '' ? '' : ` on ${name}`} (Esc or LEAVE gives it back)`;
  };

  return {
    open,
    active_is: (): boolean => host.controller !== null,
    running_is: (): boolean => host.controller !== null && host.lineRunning,
    // What the question is for and about goes with it to the strip: its purpose colours YES · BILL and names the name typed back.
    ask: (request: SurfaceAsk): Promise<string | null> => host.controller === null ? Promise.resolve(null) : host.controller.ask_take(request.message, request.kind, askAbout_read(request, null)),
    output_take: (chunk: string): void => { host.controller?.output_take(chunk); },
    mode_refresh: (): void => { host.controller?.mode_refresh(); },
    clusters_reread: (): void => { if (host.controller !== null) void host.status_read(); },
    event_take: (kind: string, data: unknown): void => {
      const controller: TdController | null = host.controller;
      if (kind !== STRATUS_CLUSTER_STATE_EVENT || controller === null) return;
      host.heard.events++;
      const parsed = clusterSummarySchema.safeParse(data);
      if (!parsed.success) { host.heard.lastError = parsed.error.message; return; }
      controller.cluster_take(parsed.data);
    },
    names_get: (): string[] => [...host.names],
  };
}
