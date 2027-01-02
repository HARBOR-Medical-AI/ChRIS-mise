/**
 * @file What each dashboard tile says it is, in plain words.
 *
 * The dashboard is the first thing a new user sees, alone on the screen. A
 * tile's name and figures say what it holds to someone who already knows
 * ChRIS; these lines say what it is for to someone who does not. The words
 * were approved by the operator; change them with the operator.
 *
 * @module
 */

/** A tile's description: a paragraph, and optionally a short list under it. */
export interface TileAbout {
  /** What the tile is for, in a sentence or three. */
  text: string;
  /** Named choices the tile offers, each `NAME: what it does`. */
  list?: ReadonlyArray<string>;
  /** A closing sentence after the list. */
  tail?: string;
}

/** The descriptions, by tile key. */
export const TILE_ABOUT: Readonly<Record<string, TileAbout>> = {
  universe: {
    text: 'Every analysis, drawn as a galaxy. Alike analyses cluster; failures glow red. Rearrange it:',
    list: [
      'GALAXY: grouped by pipeline (the default)',
      'SPOKES · CLUMPS: the same groups, tidier',
      'CONSTELLATIONS: grouped by the tools they used',
      'DATA: hung from the data they began with (format, modality, series)',
      'ACCRETION: grown oldest-first, like next to like',
    ],
    tail: 'Replay its history, or fly in to any one analysis to see its steps.',
  },
  // The stratus composition's (compositions/stratus/tiles.ts); approved by the operator 2026-10-22.
  domains: {
    text: 'Every Trusted Domain this session knows, a ChRIS with what it stands on: the OpenShift clusters in this tenancy (found by their tag) and the virtual machines it runs or this host keeps, as one listing. Each row names its kind, then its condition or last finished step, the ChRIS on it or its address, and what it costs an hour at list price; one with a step gone wrong shows in red, and a cluster torn down reads TORN DOWN until what is left of it is removed. Each row names what it stands on (VM, OPENSHIFT) and opens its controller; the count and the tile open the controller on every Trusted Domain, where + NEW TRUSTED DOMAIN begins one.',
  },
  scripts: {
    text: 'The library of scripts: each .mise file in a git source mounted at /scripts/, with how many of its lines are done, as this host\'s records say. Opening the tile opens the library on the script screen; a row opens that script: its settings first when it has any, then its steps, each with its line and RUN.',
  },
  capacity: {
    text: 'What this region has free for the machine families your clusters use, zone by zone: the cores and memory a new cluster or a bigger one could take.',
  },
  analyses: {
    text: 'Your analyses, newest first. Open one to follow it, read its logs and browse its results.',
  },
  // The frame's own home; a composition says what its home holds (ChRIS: compositions/chris/tiles.ts).
  files: {
    text: 'Your home: the files this session holds.',
  },
  studies: {
    text: 'The scans already in ChRIS, newest first. Open one to read it.',
  },
  pacs: {
    text: 'Find studies in the hospital PACS and pull the series you need into ChRIS.',
  },
  // The ChRIS composition's door into the person's cloud session (compositions/chris/tiles.ts); the question it asks is the one `stratus oci` asks.
  cloud: {
    text: 'Your cloud session: the tenancy and what is built in it. You enter as READ, looking only; nothing outside this host changes until a line would act:',
    list: [
      'a build, a teardown, a deploy or a user added asks your password once, checked at the door you logged in by',
      'the session is then MANAGE until you leave it, each act still after its own lock and the name typed back',
    ],
    tail: 'MODE READ or MANAGE shows on the strip and beside CONDITION on every cloud screen.',
  },
  panes: {
    text: 'Saved workspaces: return to a piece of work as you left it.',
  },
  keys: {
    text: 'Keyboard shortcuts and the commands ARGUS understands.',
  },
  notes: {
    text: 'A list of updates since the previous release.',
  },
  console: {
    text: 'A command line into the same session; what you do here shows in the panes, and the other way round.',
  },
};
