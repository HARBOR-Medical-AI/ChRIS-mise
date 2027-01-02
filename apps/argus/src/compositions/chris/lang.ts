/**
 * @file The ChRIS composition's words in the ARGUS language: RUNS (`runs`,
 * `dag`, `node`), the UNIVERSE, PACS's listing, and the DICOM panes' verbs
 * (`image`, `tags`), the reading screen (`study`); the views and claims it adds; chords 2 and 3.
 *
 * @module
 */
import {
  control_click,
  drawerChild_click,
  modePill_setTo,
  type ArgusHost,
  type LanguageExtension,
} from '../../console/argusLang.js';

/** The ChRIS verbs the surface's host answers, beside the frame's. */
export interface ChrisHostVerbs {
  /** Opens the reading screen on a study's folder; answers what happened. */
  study_open(folder: string): string;
  /** Enters a feed on the primary DAG pane (pin + fetch). */
  feed_enter(id: number): void;
  /** Dives into the node the pane currently regards; false when none. */
  node_immerse(paneId: string): boolean;
  /** Lands the RUNS pane on a feed or a job, as JUMP TO does; false without a RUNS pane. */
  dag_jump(paneId: string, target: string, enter?: boolean): boolean;
  /** Drives an image pane's verbs (layout, slice, series, wl, colormap, save, tags, ghost); returns the console line. */
  image_control(paneId: string, verb: string, args: string[]): Promise<string>;
  /** Drives a tags pane's verbs (redact, filter); returns the console line. */
  tags_control(paneId: string, verb: string, args: string[]): string;
  /** The descent by word: enter a feed, climb back, open the feed in RUNS. */
  universe_control(paneId: string | null, verb: string, args: string[]): string;
}

/** The host the ChRIS words reach. */
export type ChrisLangHost = ArgusHost & ChrisHostVerbs;

/**
 * The image subverbs the surface owns: they drive a pane already on the
 * field. Opening an image (`image <path>`, `image --help`, `image` alone) is
 * the kernel's `image` command, so those lines fall through to the session.
 */
const IMAGE_SURFACE_VERBS: ReadonlySet<string> = new Set(['layout', 'slice', 'series', 'wl', 'colormap', 'save', 'tags', 'load', 'stop', 'guard', 'ghost', 'state']);

/** A single-valued mode-frame pill specification on the DAG pane. */
interface DagModeSpec {
  /** The CSS selector for the pill. */
  selector: string;
  /** The usage message when the mode cannot be set. */
  usage: string;
}

/** A boolean/toggle mode-frame pill specification on the DAG pane. */
interface DagToggleSpec {
  /** The CSS selector for the pill. */
  selector: string;
  /** The label when the mode is on. */
  on: string;
  /** The label when the mode is off. */
  off: string;
}

/** Mode-frame pills on the DAG pane that take a single named value. */
const DAG_MODE_SPECS: Readonly<Record<string, DagModeSpec>> = {
  layout: { selector: '.dag-strategy', usage: 'dag layout ranked|molecule' },
  projection: { selector: '.dag-projection', usage: 'dag projection 2d|3d' },
  scale: { selector: '.dag-scale', usage: 'dag scale time|size' },
  hue: { selector: '.dag-hue', usage: 'dag hue status|compute' },
  draw: { selector: '.dag-draw', usage: 'dag draw spheres|stars' },
};

/** Mode-frame pills on the DAG pane that toggle or accept `on`/`off`. */
const DAG_TOGGLE_SPECS: Readonly<Record<string, DagToggleSpec>> = {
  pulse: { selector: '.dag-pulse', on: 'PULSE ON', off: 'PULSE OFF' },
  census: { selector: '.dag-census', on: 'CENSUS', off: 'SHAPE' },
  gravity: { selector: '.dag-gravity', on: 'GRAVITY ON', off: 'GRAVITY OFF' },
};

/**
 * Sets or toggles one of the DAG pane's boolean mode pills.
 *
 * @param host - The surface.
 * @param paneId - The target pane id.
 * @param name - The verb name (`pulse`, `census`, `gravity`).
 * @param spec - The selector and on/off labels.
 * @param arg - The argument word (`on`, `off`, or `''`).
 * @returns The console status line.
 */
function dagToggle_run(host: ChrisLangHost, paneId: string, name: string, spec: DagToggleSpec, arg: string): string {
  const asked: string = arg.toLowerCase();
  if (asked === 'on' || asked === 'off') {
    return modePill_setTo(host, paneId, spec.selector, asked === 'on' ? spec.on : spec.off) ? `${name} ${asked}` : `dag ${name}: no mode frame`;
  }
  if (asked !== '') return `dag ${name} on|off`;
  return control_click(host, paneId, spec.selector) ? `${name} toggled` : `dag ${name}: no mode frame`;
}

/**
 * Dispatches a physics term change or reset event to a DAG pane.
 *
 * @param host - The surface.
 * @param paneId - The target pane id.
 * @param term - The physics term or `reset`.
 * @param words - All words after the subject.
 * @returns The console status line.
 */
function dagPhysics_run(host: ChrisLangHost, paneId: string, term: string, words: string[]): string {
  const mount: HTMLElement | null = host.paneMount_get(paneId);
  const pane: HTMLElement | null = mount?.querySelector<HTMLElement>('.pane-dag') ?? mount;
  if (pane === null) return 'dag physics: no DAG pane';
  if (term === 'reset') {
    pane.dispatchEvent(new CustomEvent('argus:dag-physics', { detail: 'reset' }));
    return 'physics reset';
  }
  const on: boolean = (words[2] ?? 'on').toLowerCase() !== 'off';
  if (!['charge', 'link', 'collide', 'gravity'].includes(term)) return `dag physics: unknown term '${term}' (charge|link|collide|gravity|reset)`;
  pane.dispatchEvent(new CustomEvent('argus:dag-physics', { detail: { term, on } }));
  return `physics ${term} ${on ? 'on' : 'off'}`;
}

/**
 * Runs `dag select` or `dag enter` on a RUNS pane.
 *
 * @param host - The surface.
 * @param paneId - The target pane id.
 * @param verb - Either `select` or `enter`.
 * @param arg - The target feed or job.
 * @returns The console status line.
 */
function dagJump_run(host: ChrisLangHost, paneId: string, verb: 'select' | 'enter', arg: string): string {
  if (arg === '') return verb === 'select' ? 'dag select <feed or job>' : 'dag enter <job>';
  const enter: boolean = verb === 'enter';
  const gerund: string = enter ? 'entering' : 'selecting';
  return host.dag_jump(paneId, arg, ...(enter ? [true] : [])) ? `${gerund} ${arg}` : `dag ${verb}: no RUNS pane (view runs)`;
}

/**
 * The `dag` verbs: the RUNS pane's mode frame and physics.
 *
 * @param host - The surface.
 * @param paneId - The pane.
 * @param verb - The verb.
 * @param arg - Its first word.
 * @param words - Every word after the subject.
 * @returns What happened.
 */
function dag_run(host: ChrisLangHost, paneId: string, verb: string, arg: string, words: string[]): string {
  const modeSpec: DagModeSpec | undefined = Object.hasOwn(DAG_MODE_SPECS, verb) ? DAG_MODE_SPECS[verb] : undefined;
  if (modeSpec !== undefined) {
    return modePill_setTo(host, paneId, modeSpec.selector, arg.toUpperCase()) ? `${verb} ${arg}` : modeSpec.usage;
  }
  const toggleSpec: DagToggleSpec | undefined = Object.hasOwn(DAG_TOGGLE_SPECS, verb) ? DAG_TOGGLE_SPECS[verb] : undefined;
  if (toggleSpec !== undefined) {
    return dagToggle_run(host, paneId, verb, toggleSpec, arg);
  }
  if (verb === 'select' || verb === 'enter') return dagJump_run(host, paneId, verb, arg);
  if (verb === 'refresh') return drawerChild_click(host, paneId, 'REFRESH') ? 'refreshing' : 'dag refresh: no DAG pane';
  if (verb === 'physics') return dagPhysics_run(host, paneId, arg, words);
  return `dag: unknown verb '${verb}' (layout|projection|scale|hue|draw|pulse|census|gravity|select|enter|physics|refresh)`;
}

/**
 * The `node` verbs: the indicated node of a RUNS pane.
 *
 * @param host - The surface.
 * @param paneId - The pane.
 * @param verb - The verb.
 * @returns What happened.
 */
function node_run(host: ChrisLangHost, paneId: string, verb: string): string {
  if (verb === 'enter') return drawerChild_click(host, paneId, 'ENTER NODE') ? 'entering node' : 'node enter: no DAG drawer';
  if (verb === 'back') return drawerChild_click(host, paneId, 'BACK') ? 'node back' : 'node back: no DAG drawer';
  if (verb === 'immerse') return host.node_immerse(paneId) ? 'immersing' : 'node immerse: nothing indicated';
  if (verb === 'clear') return drawerChild_click(host, paneId, 'CLEAR DETAIL') ? 'detail cleared' : 'node clear: no DAG drawer';
  return `node: unknown verb '${verb}' (enter|immerse|back|clear)`;
}

/**
 * The ChRIS composition's language extension.
 *
 * @param host - The surface's host, with the ChRIS verbs.
 * @returns The extension.
 */
export function chrisLanguage(host: () => ChrisLangHost): LanguageExtension {
  return {
    subjects: {
      runs: null, node: null, dag: null, universe: null, study: null,
      pacs: new Set(['sort', 'filter']),
      // `tags` is the kernel's tag resource; the surface claims only the two
      // verbs its tags pane has and the session lacks.
      tags: new Set(['redact', 'filter']),
      // `image` is a kernel command; the surface claims only the subverbs that
      // drive a pane on the field, and lets `image <path>` reach the wire.
      image: IMAGE_SURFACE_VERBS,
    },
    views: { runs: { button: 'gutter-runs', primary: 'dag' }, pacs: { button: 'gutter-tools', primary: 'pacs' } },
    claims: { runs: '.empty-go-dag', pacs: '.empty-go-pacs' },
    listings: { runs: { selector: '.pane-dag', named: 'DAG' }, pacs: { selector: '#pacs-workspace', named: 'PACS' } },
    chords: [
      { after: '1', key: '2', topic: 'claim', selector: '.empty-go-dag', does: 'claim an empty pane as RUNS' },
      { after: '1', key: '3', topic: 'claim', selector: '.empty-go-pacs', does: 'claim an empty pane as PACS' },
    ],
    lines: [
      { after: 'view', line: 'runs enter <feedId> · sort <col> [asc|desc] · filter <text>|off' },
      { after: 'view', line: 'node enter · immerse · back · clear (the indicated node)' },
      { after: 'view', line: 'dag [@id] layout ranked|molecule · projection 2d|3d · scale time|size · hue status|compute · draw spheres|stars · pulse [on|off] · census [on|off] · gravity [on|off] · select <feed or job> · enter <job> · physics charge|link|collide|gravity on|off · physics reset · refresh' },
      { after: 'file', line: 'pacs sort <col> [asc|desc] · filter <text>|off   (the results listing; every other pacs verb is the session\'s)' },
      { after: 'file', line: 'study <folder>              (the reading screen: one imaging study over the whole display; Esc gives it back)' },
      { after: 'file', line: 'image [@id] [--force] <path> · layout single|mpr|3d|slab · slice <n> · series <n> · wl <lo> <hi> · wl preset <name> · colormap gray|hot|jet|cool · save · tags · load · stop · guard <bytes>|off · ghost <0..1>|off · state' },
      { after: 'file', line: 'tags [@id] redact on|off · filter <text>|off   (the pane that follows an image pane\'s slice)' },
    ],
    run: (_frame: ArgusHost, sentence: { subject: string; target: string | null; words: string[] }, pane: () => string | null): Promise<string | null> | string | null | undefined => {
      const surface: ChrisLangHost = host();
      const { subject, words } = sentence;
      const verb: string = (words[0] ?? '').toLowerCase();
      const arg: string = (words[1] ?? '').toLowerCase();
      if (subject === 'runs') {
        if (verb === 'enter') {
          const feedId: number = parseInt(arg.replace(/^feed_/, ''), 10);
          if (Number.isNaN(feedId)) return 'runs enter <feedId>';
          surface.feed_enter(feedId);
          return `entering feed_${feedId}`;
        }
        return `runs: unknown verb '${verb}' (enter)`;
      }
      // A folder's name keeps its case, and may hold spaces: the words as typed.
      if (subject === 'study') return surface.study_open(words.join(' ').replace(/^(['"])(.*)\1$/, '$2'));
      if (!['dag', 'image', 'tags', 'universe', 'node'].includes(subject)) return undefined;
      // Everything below acts on a pane.
      const paneId: string | null = pane();
      if (paneId === null) return `${subject}: no target pane (nothing focused?)`;
      if (subject === 'dag') return dag_run(surface, paneId, verb, arg, words);
      if (subject === 'image') {
        // The pane's live controls are the surface's; opening an image is the
        // kernel's (`image <path>` emits an `image.view` intent this surface
        // renders). Only the subverbs that drive a pane on the field are here.
        const plain: string[] = words.filter((word: string): boolean => word !== '--force');
        if (!IMAGE_SURFACE_VERBS.has((plain[0] ?? '').toLowerCase())) return null;
        return surface.image_control(paneId, verb, words.slice(1));
      }
      if (subject === 'tags') return surface.tags_control(paneId, verb, words.slice(1));
      if (subject === 'universe') return surface.universe_control(paneId, verb, words.slice(1));
      return node_run(surface, paneId, verb);
    },
  };
}
