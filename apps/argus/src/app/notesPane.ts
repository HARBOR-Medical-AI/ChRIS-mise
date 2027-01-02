/**
 * @file The NOTES pane, as the host wires it: built from its template,
 * filled by asking the session `notes`, and opened beside the focused pane
 * (the dashboard's WHAT'S NEW block, the typed `notes pane`), or focused
 * when one already stands.
 *
 * A module of the host, shaped as the HELP pane's: the host hands in its
 * spawn and placement verbs and a quiet line to the session.
 */
import { SESSION_NOTES_MODEL_KIND, sessionNotesSchema, type SessionNotes } from '@fnndsc/menu';

import type { HelpPaneHooks } from './helpPane.js';
import type { HostContext } from './hostContext.js';
import { paneInstance_dispose, type PaneInstance, type PanelKinds } from './panes.js';
import { answerModel_extract } from '../calypso/answerModel.js';
import type { ExecuteOutcome } from '../calypso/client.js';
import { NotesPanel } from '../features/notes/panel.js';

/** What the NOTES pane asks of the host beyond the HELP pane's set. */
export interface NotesPaneHooks extends HelpPaneHooks {
  /** Asks the session a line, quietly. */
  line_ask: (line: string) => Promise<ExecuteOutcome>;
}

/** The NOTES pane verbs a wired host has. */
export interface NotesPaneModule {
  /** Builds one NOTES pane. */
  instance_build: (id: string) => PaneInstance;
  /** Opens NOTES beside the focused pane (alone, from the dashboard) and fills it; returns what happened, for the console. */
  open: () => string;
  /** The newest release's notes, for the dashboard block; null when the session has none. */
  latest: () => Promise<SessionNotes | null>;
}

/** The `session.notes` model an outcome carries, or null. */
export function notesModel_extract(outcome: ExecuteOutcome): SessionNotes | null {
  return answerModel_extract(outcome, SESSION_NOTES_MODEL_KIND, (data: unknown) => sessionNotesSchema.safeParse(data));
}

/**
 * A pane over one quiet line's model (NOTES, CAPACITY): its panel kept in the roster under its id, its
 * instance leaving the roster and its link group when it is disposed.
 *
 * @param context - The panels and the subjects.
 * @param kind - The pane's kind.
 * @param id - The pane's id.
 * @param mount - Its mount, stamped from its template.
 * @param panel - Its panel, made over the mount.
 * @returns The pane instance.
 *
 * @example
 * ```ts
 * return quietPane_adopt(context, 'notes', id, mount, new NotesPanel(mount, { ask }));
 * ```
 */
export function quietPane_adopt<K extends 'notes' | 'capacity'>(context: Pick<HostContext, 'panels' | 'subjects'>, kind: K, id: string, mount: HTMLElement, panel: PanelKinds[K]): PaneInstance {
  const { panels, subjects } = context;
  panels.set(kind, id, panel);
  return {
    id,
    kind,
    mount,
    dispose: (): void => {
      panels.delete(id);
      subjects.pane_leave(id);
    },
  };
}

/**
 * Wires the NOTES pane to a host.
 *
 * @param context - The layout, the panels and the subjects.
 * @param hooks - The host's spawn and placement verbs, and the session line.
 * @returns The NOTES pane verbs.
 */
export function notesPane_wire(context: Pick<HostContext, 'layout' | 'panels' | 'subjects'>, hooks: NotesPaneHooks): NotesPaneModule {
  const { layout, panels } = context;
  const line_ask = async (line: string): Promise<SessionNotes | null> => notesModel_extract(await hooks.line_ask(line));

  const instance_build = (id: string): PaneInstance => {
    const mount: HTMLElement = hooks.template_stamp('tpl-pane-notes');
    return quietPane_adopt(context, 'notes', id, mount, new NotesPanel(mount, { line_ask: (line: string): Promise<SessionNotes | null> => line_ask(line) }));
  };

  const fill = (id: string): void => {
    void line_ask('notes').then((model: SessionNotes | null): void => {
      if (model !== null) panels.get('notes', id)?.model_show(model);
    });
  };

  const open = (): string => {
    const already: string | undefined = panels.ids('notes').find((id: string): boolean => layout.panes_shown().includes(id));
    if (already !== undefined) {
      layout.focus_set(already);
      fill(already);
      return 'notes: on stage';
    }
    const fromDashboard: boolean = hooks.launcher_active();
    hooks.launcher_yield();
    const host: string = layout.focused_get() ?? 'files';
    const spawned: PaneInstance = hooks.instance_spawn('notes');
    const placed: boolean = fromDashboard ? layout.leaf_replace('files', spawned.id) : layout.leaf_split(host, 'col', spawned.id, false);
    if (!placed) {
      paneInstance_dispose(spawned.id);
      layout.mount_remove(spawned.id);
      return 'notes: could not open a pane';
    }
    if (fromDashboard) layout.focus_set(spawned.id);
    else hooks.birth_record(spawned.id, host, 'col', false);
    fill(spawned.id);
    return 'notes: what the installed releases changed, as a pane (notes in the console prints it)';
  };

  return { instance_build, open, latest: (): Promise<SessionNotes | null> => line_ask('notes') };
}
