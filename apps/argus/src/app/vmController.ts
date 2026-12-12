/**
 * @file The VM controller, as the host wires it: `vm` or `vm <name>` in a
 * stratus session, or a row on the TRUSTED DOMAINS tile, takes the display
 * as the VM controller (features/vm/screen.ts); LEAVE or Esc gives it back
 * (docs/stratus.adoc, D17 revised). Shaped as the script screen's host.
 */
import { STRATUS_VM_STATE_EVENT, STRATUS_VM_STEP_EVENT, vmStatusRowSchema, vmStepEventSchema, word_write } from '@fnndsc/menu';

import { narrowAnswer_join, narrowFailure_join, narrowSaid_compose, ScreenHost, type ScreenHostContext } from './screenHost.js';
import { CONTROLLER_MIN_WIDTH } from './tdController.js';
import type { ExecuteOutcome, SurfaceAsk } from '../calypso/client.js';
import { VmScreen } from '../features/vm/screen.js';

/** The VM controller's verbs a wired host has. */
export interface VmControllerModule {
  /** Opens the controller on a VM, or on a new one (`''`); answers what happened, for the console. */
  open: (name: string) => Promise<string>;
  /** Whether the controller is up. */
  active_is: () => boolean;
  /** Whether the line of this id is one this screen sent and still waits on. */
  line_owns: (id: string) => boolean;
  /** Whether a line of the controller's own runs (its output and questions are the controller's). */
  running_is: () => boolean;
  /** A question the session put to this surface, while one of the controller's lines runs. */
  ask: (request: SurfaceAsk) => Promise<string | null>;
  /** A live output chunk, while one of the controller's lines runs. */
  output_take: (chunk: string) => void;
  /** A task of the session ended: the controller, when up, reads its script's standing again. */
  task_ended: () => void;
  /** A session event: a VM's row, sent as its teardown's steps begin and end. */
  event_take: (id: string, kind: string, data: unknown) => void;
  /** The door's answer changed (the session was raised): the controller, when up, draws it. */
  mode_refresh: () => void;
}

// The page routes a question to the screen whose line raised it; it takes the rule from here, beside the
// controllers it routes among.
export { askOwner_find } from './lineRun.js';

/**
 * Wires the VM controller to a host: one host of its own (app/screenHost.ts),
 * its Esc, and the verbs the page calls.
 *
 * @param context - The client and the door's answer, read when needed.
 * @param names_seen - Told the VMs each open finds, so the language can claim `vm <name>`.
 * @param clusterOpen - Opens the cluster controller, for a cluster row of the Trusted Domains listing (a cluster's name), or on its NEW for TYPE's OPENSHIFT (`onNew`).
 * @returns The controller's verbs.
 *
 * @example
 * ```ts
 * const vmController: VmControllerModule = vmController_wire(context, (names: string[]): void => vmNames_seen(names));
 * ```
 */
export function vmController_wire(context: ScreenHostContext, names_seen: (names: string[]) => void, clusterOpen: ((name: string, onNew: boolean) => void) | null = null): VmControllerModule {
  const host: ScreenHost<VmScreen> = new ScreenHost<VmScreen>(context, 'vm');
  (window as unknown as { __argusVm?: unknown }).__argusVm = {
    view: (): string | null => host.screen?.view_get() ?? null,
    vm: (): string | null => host.screen?.vm_get() ?? null,
    vms: (): ReadonlyArray<string> => host.screen?.vms_get() ?? [],
    steps: (): unknown => host.screen?.steps_get() ?? null,
    asking: (): boolean => host.screen?.asking_is() ?? false,
  };

  host.escape_install();

  const open = async (name: string): Promise<string> => {
    if (window.innerWidth < CONTROLLER_MIN_WIDTH) {
      const said: string = narrowSaid_compose('vm', 'the controller', 'display', CONTROLLER_MIN_WIDTH, window.innerWidth);
      try {
        const answer: ExecuteOutcome = await context.client.line_execute(name === '' ? 'vm status' : `vm status ${word_write(name)}`, { silent: true, observe: false });
        return narrowAnswer_join(said, answer);
      } catch (error: unknown) {
        return narrowFailure_join(said, error);
      }
    }
    if (host.screen !== null) {
      void host.screen.vm_open(name).then((): void => names_seen([...(host.screen?.vms_get() ?? [])]));
      return `vm: the controller is up${name === '' ? ', on a new machine' : `, on ${name}`}`;
    }
    host.titleBefore = document.title;
    const opened: VmScreen = new VmScreen(host.hooks_make(), clusterOpen);
    host.screen_mount(opened, 'vm');
    void opened.vm_open(name).then((): void => {
      // The machines this open found are told first, whether or not the screen still stands.
      names_seen([...opened.vms_get()]);
      // A question the screen's line asked while the screen was away stands on the strip again (a-change-is-a-loop, clauses 4 and 6).
      host.heldAsk_restore(opened);
    });
    return `vm: the VM controller takes the display${name === '' ? ' on a new machine' : ` on ${name}`} (Esc or LEAVE gives it back)`;
  };

  return {
    open,
    active_is: (): boolean => host.screen !== null,
    // A line this screen sent and still waits on is its own, whether the screen is showing or was left.
    line_owns: (id: string): boolean => host.line_owns(id),
    // The screen's line runs on after the screen is left: its question is the screen's still, held until it opens again.
    running_is: (): boolean => host.running_is(),
    ask: (request: SurfaceAsk): Promise<string | null> => host.ask_route(request),
    output_take: (chunk: string): void => { host.screen?.output_take(chunk); },
    task_ended: (): void => { host.screen?.taskEnded_take(); },
    // A VM's teardown sends its row as each step begins and ends: the controller draws it without asking.
    event_take: (id: string, kind: string, data: unknown): void => {
      const screen: VmScreen | null = host.screen;
      if (screen === null) return;
      if (kind === STRATUS_VM_STEP_EVENT) {
        // A step belongs to its run: only the line this screen sent and still waits on moves the run it shows.
        if (!host.line_owns(id)) return;
        const step = vmStepEventSchema.safeParse(data);
        if (step.success) screen.step_take(step.data);
        return;
      }
      if (kind !== STRATUS_VM_STATE_EVENT) return;
      const parsed = vmStatusRowSchema.safeParse(data);
      if (parsed.success) screen.row_take(parsed.data);
    },
    mode_refresh: (): void => { host.screen?.mode_refresh(); },
  };
}
