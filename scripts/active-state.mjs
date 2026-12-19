/**
 * @file A busy thing shows it is alive — the gate.
 *
 * Every busy process a surface draws (a step, a teardown removal, a line on
 * the lane, a walk, a pull, a press waiting for its answer) is drawn by the
 * one activity mark: `apps/argus/src/lcars/alive.ts` and `alive.css`, its
 * words, clock text and stale rule from `@fnndsc/menu`'s `activity.ts`. This
 * gate refuses a busy look built anywhere else:
 *
 * - AS1: a `@keyframes` outside `lcars/alive.css` that is not named in
 *   `NOT_BUSY_KEYFRAMES` (the frame's at-rest affordances, each with why);
 * - AS2: a selector outside `alive.css` that names a busy state token in a
 *   class or a `data-*` value (`tdc-step-running`, `[data-phase='opening']`);
 * - AS3: a time-text function (`elapsed_text`, `duration_format`, …) defined
 *   outside `menu/src/activity.ts`;
 * - AS4: a hand-made clock idiom (`/ 1000).toFixed(`, `.slice(11, 16)`,
 *   `Date.now() - Date.parse(`) outside `activity.ts` and `alive.ts`;
 * - AS5: a `setInterval(` in ARGUS outside `alive.ts` with no
 *   `// timer: <reason>` on the line or the line above;
 * - AS6: a busy word drawn by hand in ARGUS (`'RUNNING'`, `'GOING'`, a
 *   template opening `` `RUNNING · `` or `` `SINCE ``), outside the words table;
 * - AS7: an ARGUS source that keeps its own list of a kernel's teardown steps.
 *
 * A finding that is not busy state says why on its line or the line above:
 * `// alive-exempt: <reason>` (`/* alive-exempt: <reason> *\/` in CSS).
 *
 * The code that predates the law is held in `scripts/active-state-baseline.json`,
 * counts per rule and per file. The baseline only shrinks: a count above it
 * fails, and a count below it fails until `--write-baseline` lowers it (which
 * refuses to raise any count). The last migration slice deletes the file.
 *
 * Run via `npm run lint:active-state`; `scripts/aegis-lint.mjs` runs the same
 * check as the law `a-busy-thing-shows-it-is-alive`.
 *
 * @module
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The repository root. */
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The ratchet's file. */
const BASELINE_FILE = 'scripts/active-state-baseline.json';

/** The one home of a busy keyframe and a busy selector. */
const ALIVE_CSS = 'apps/argus/src/lcars/alive.css';

/** The one owner of time text, and the one drawer of a clock. */
const TIME_OWNERS = new Set(['packages/menu/src/activity.ts', 'apps/argus/src/lcars/alive.ts']);

/** The exemption mark, with its reason after it. */
const EXEMPT = /alive-exempt:\s*\S/;

/** The mark a timer that is not a clock carries. */
const TIMER = /\/\/ timer:\s*\S/;

/**
 * Keyframes that are not busy state, each with why. A prefix ends in `*`.
 */
const NOT_BUSY_KEYFRAMES = {
  'layout-arrive': 'a pane arriving in the layout: an announcement, not work under way',
  'edge-*': 'the edge of a scroll reached: a bounce or a flare, at rest',
  beckon: 'the frame beckons the operator to a control: an affordance',
  'beckon-mars': 'the same beckon in the alarm colour: an affordance',
  'lid-beckon': 'the console lid beckons: an affordance',
  'pharos-lamp': 'the PHAROS theme\'s lamp: decoration',
  'lcars-breath': 'the mode frame at rest: an affordance, not busy state',
  'lcars-breath-spine': 'the mode strip at rest: an affordance',
  'grip-breathe': 'the header strip\'s grip at rest (its busy use on a listing press is AS2\'s)',
  'tb-*': 'the trek game\'s own motion',
};

/** A busy state token in a class name or a `data-*` value. */
const BUSY_TOKEN = /(?:^|-)(running|going|pending|waiting|loading|activating|pacing|working|indeterminate|in-?flight|reading|retrying)(?:-|$)/;

/** A time-text function's name. */
const TIME_NAME = '(?:elapsed|duration|span|age|since|sinceClock|uptime|eta|clock)[A-Za-z]*_(?:text|format|words|render|describe)';

/** A time-text function defined: a declaration, an arrow bound to a name, or a method with its return type. */
const TIME_DEFINITIONS = [
  new RegExp(`\\bfunction\\s+(${TIME_NAME})\\s*[<(]`),
  new RegExp(`\\b(?:const|let)\\s+(${TIME_NAME})\\s*(?::[^=]+)?=\\s*(?:async\\s*)?(?:\\(|function)`),
  new RegExp(`^\\s*(?:(?:private|public|protected|static|async|readonly)\\s+)*(${TIME_NAME})\\s*\\([^)]*\\)\\s*:\\s*[^=;]+\\{\\s*$`),
];

/** Hand-made clock idioms. */
const CLOCK_IDIOMS = [
  [/\/ 1000\)\.toFixed\(/, 'seconds by hand: `/ 1000).toFixed(`'],
  [/\.slice\(11, 16\)/, 'a wall clock by hand: `.slice(11, 16)` on an ISO time'],
  [/Date\.now\(\) - Date\.parse\(/, 'an elapsed time by hand: `Date.now() - Date.parse(`'],
];

/** Busy words drawn by hand: exact string literals, and template heads. */
const BUSY_WORDS = ['RUNNING', '▶ RUNNING', 'GOING', 'UNDER WAY', 'WAITING', 'RETRYING', 'LAST HEARD RUNNING', 'NO TASK RUNS IT', 'NOTHING IS RUNNING IT'];
const BUSY_LITERAL = new RegExp(`(['"\`])(${BUSY_WORDS.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\1`);
const BUSY_TEMPLATE_HEAD = /`(?:RUNNING · |SINCE )/;

/** A kernel's teardown list kept by hand: two of its step names in a row in an array. */
const TEARDOWN_LIST = /\[\s*\[?\s*'(?:mount|workers|destroy)'\s*,\s*(?:'[^']*'\s*,\s*)*?'(?:workers|destroy|dns)'/;

/**
 * Files under a folder whose names match, skipping tests and games.
 *
 * @param {string} dir - The folder, from the root.
 * @param {RegExp} pattern - What a file's name matches.
 * @returns {string[]} The files, from the root.
 */
function files_walk(dir, pattern) {
  const full = join(ROOT, dir);
  if (!existsSync(full)) return [];
  const out = [];
  for (const entry of readdirSync(full, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      if (['tests', 'test', 'games', 'node_modules', 'dist'].includes(entry.name)) continue;
      out.push(...files_walk(path, pattern));
    } else if (pattern.test(entry.name) && !/\.(test|spec)\.[a-z]+$/.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

/** The CSS the gate reads. */
function css_files() {
  return files_walk('apps/argus/src', /\.css$/);
}

/** The ARGUS sources the gate reads. */
function argus_files() {
  return files_walk('apps/argus/src', /\.ts$/);
}

/** Every TS source the gate reads: ARGUS, chell's prompt and progress, brasa's builtins, porter's greeter. */
function ts_files() {
  return [
    ...argus_files(),
    ...files_walk('packages/chell/src/core/prompt', /\.ts$/),
    ...['packages/chell/src/core/progressRenderer.ts', 'apps/porter/src/greeter.ts'].filter((path) => existsSync(join(ROOT, path))),
    ...files_walk('packages/brasa/src/builtins', /\.ts$/),
  ];
}

/**
 * Whether a line, or the one above it, carries a mark.
 *
 * @param {string[]} lines - The file's lines.
 * @param {number} index - The line.
 * @param {RegExp} mark - The mark.
 * @returns {boolean} True when marked.
 */
function line_marked(lines, index, mark) {
  return mark.test(lines[index] ?? '') || mark.test(lines[index - 1] ?? '');
}

/**
 * Whether a keyframe's name is on the not-busy list.
 *
 * @param {string} name - The keyframe.
 * @returns {boolean} True when it is an affordance.
 */
function keyframe_isNotBusy(name) {
  return Object.keys(NOT_BUSY_KEYFRAMES).some((entry) => (entry.endsWith('*') ? name.startsWith(entry.slice(0, -1)) : name === entry));
}

/**
 * The selectors of a stylesheet's rules, each with the line it starts on; keyframe steps left out.
 *
 * @param {string} text - The stylesheet.
 * @returns {{ selector: string, line: number }[]} The selectors.
 */
function selectors_read(text) {
  const out = [];
  // Comments become spaces of the same shape, so line numbers hold.
  const plain = text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
  let depth = 0;
  let inKeyframes = -1;
  let start = 0;
  for (let i = 0; i < plain.length; i++) {
    const c = plain[i];
    if (c === '{') {
      const head = plain.slice(start, i).trim();
      const line = plain.slice(0, start + (plain.slice(start, i).length - plain.slice(start, i).trimStart().length)).split('\n').length;
      if (head.startsWith('@keyframes')) inKeyframes = depth;
      else if (!head.startsWith('@') && inKeyframes < 0) for (const selector of head.split(',')) out.push({ selector: selector.trim(), line });
      depth++;
      start = i + 1;
    } else if (c === '}') {
      depth--;
      if (inKeyframes === depth) inKeyframes = -1;
      start = i + 1;
    } else if (c === ';' && depth > 0) {
      start = i + 1;
    }
  }
  return out;
}

/**
 * Whether a selector names a busy state token in a class or a `data-*` value.
 *
 * @param {string} selector - The selector.
 * @returns {string | null} The token's carrier, or null.
 */
function selector_busy(selector) {
  for (const m of selector.matchAll(/\.([A-Za-z0-9_-]+)/g)) if (BUSY_TOKEN.test(m[1])) return `.${m[1]}`;
  for (const m of selector.matchAll(/\[(data-[a-z-]+)\s*[~|^$*]?=\s*['"]?([^'"\]]+)['"]?\]/g)) if (BUSY_TOKEN.test(m[2])) return `[${m[1]}='${m[2]}']`;
  return null;
}

/**
 * Reads the code and finds every breach of the law, by rule and file.
 *
 * @returns {{ rule: string, path: string, line: number, what: string }[]} The findings.
 */
export function activeState_find() {
  const found = [];
  const add = (rule, path, line, what) => found.push({ rule, path, line, what });
  for (const path of css_files()) {
    if (path === ALIVE_CSS) continue;
    const text = readFileSync(join(ROOT, path), 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, index) => {
      const m = line.match(/@keyframes\s+([A-Za-z0-9_-]+)/);
      if (m && !keyframe_isNotBusy(m[1]) && !line_marked(lines, index, EXEMPT)) add('AS1', path, index + 1, `@keyframes ${m[1]} is a busy motion outside lcars/alive.css`);
    });
    for (const { selector, line } of selectors_read(text)) {
      const busy = selector_busy(selector);
      if (busy !== null && !line_marked(lines, line - 1, EXEMPT)) add('AS2', path, line, `${busy} spells a busy look by hand (${selector.slice(0, 80)})`);
    }
  }
  for (const path of ts_files()) {
    const lines = readFileSync(join(ROOT, path), 'utf8').split('\n');
    const argus = path.startsWith('apps/argus/src/');
    lines.forEach((line, index) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;
      if (line_marked(lines, index, EXEMPT)) return;
      if (!TIME_OWNERS.has(path)) {
        for (const pattern of TIME_DEFINITIONS) {
          const m = line.match(pattern);
          if (m) { add('AS3', path, index + 1, `${m[1]} is time text defined outside menu's activity.ts`); break; }
        }
        for (const [pattern, what] of CLOCK_IDIOMS) if (pattern.test(line)) add('AS4', path, index + 1, what);
      }
      if (!argus) return;
      if (/\bsetInterval\(/.test(line) && path !== 'apps/argus/src/lcars/alive.ts' && !line_marked(lines, index, TIMER)) add('AS5', path, index + 1, 'a timer of its own: aliveClock_subscribe, or say why with // timer: <reason>');
      const word = line.match(BUSY_LITERAL);
      if (word) add('AS6', path, index + 1, `the busy word ${word[2]} drawn by hand; it comes from ACTIVITY_WORDS`);
      else if (BUSY_TEMPLATE_HEAD.test(line)) add('AS6', path, index + 1, 'a busy line drawn by hand (`RUNNING · …` / `SINCE …`)');
      if (TEARDOWN_LIST.test(line)) add('AS7', path, index + 1, 'a kernel\'s teardown steps listed by hand; draw cluster.teardown.steps, or CLUSTER_TEARDOWN_STEPS before one starts');
    });
  }
  return found;
}

/**
 * Counts findings by rule and file.
 *
 * @param {{ rule: string, path: string }[]} found - The findings.
 * @returns {Record<string, Record<string, number>>} rule -> file -> count.
 */
function counts_build(found) {
  const counts = {};
  for (const { rule, path } of found) {
    counts[rule] ??= {};
    counts[rule][path] = (counts[rule][path] ?? 0) + 1;
  }
  return counts;
}

/**
 * Reads the baseline.
 *
 * @returns {Record<string, Record<string, number>> | null} The counts, or null when there is no file.
 */
function baseline_read() {
  const full = join(ROOT, BASELINE_FILE);
  if (!existsSync(full)) return null;
  const read = JSON.parse(readFileSync(full, 'utf8'));
  return read.counts ?? {};
}

/**
 * Judges the code against the baseline: what grew fails, and what shrank fails until the baseline is lowered.
 *
 * @returns {string[]} The faults, each a line.
 */
export function activeState_check() {
  const found = activeState_find();
  const counts = counts_build(found);
  const baseline = baseline_read() ?? {};
  const faults = [];
  for (const [rule, files] of Object.entries(counts)) {
    for (const [path, count] of Object.entries(files)) {
      const held = baseline[rule]?.[path] ?? 0;
      if (count > held) {
        for (const f of found.filter((one) => one.rule === rule && one.path === path).slice(0, 5)) faults.push(`${rule} ${f.path}:${f.line}: ${f.what}`);
        faults.push(`${rule} ${path}: ${count} found, the baseline holds ${held} (draw it with the activity mark, or mark it // alive-exempt: <reason>)`);
      }
    }
  }
  for (const [rule, files] of Object.entries(baseline)) {
    for (const [path, held] of Object.entries(files)) {
      const count = counts[rule]?.[path] ?? 0;
      if (count < held) faults.push(`${rule} ${path}: ${count} found, the baseline holds ${held}: lower it (npm run lint:active-state -- --write-baseline)`);
    }
  }
  return faults;
}

/**
 * Writes today's counts as the baseline, refusing to raise any count it holds.
 *
 * @returns {number} The process's exit code.
 */
function baseline_write() {
  const counts = counts_build(activeState_find());
  const held = baseline_read();
  if (held !== null) {
    const raised = Object.entries(counts).flatMap(([rule, files]) => Object.entries(files).filter(([path, count]) => count > (held[rule]?.[path] ?? 0)).map(([path, count]) => `${rule} ${path}: ${held[rule]?.[path] ?? 0} -> ${count}`));
    if (raised.length > 0) {
      console.error(`active-state: the baseline only shrinks; refusing to raise:\n  ${raised.join('\n  ')}`);
      return 1;
    }
  }
  const sorted = Object.fromEntries(Object.keys(counts).sort().map((rule) => [rule, Object.fromEntries(Object.entries(counts[rule]).sort(([a], [b]) => a.localeCompare(b)))]));
  const note = 'Busy looks drawn before the law a-busy-thing-shows-it-is-alive (2026-12-19), counted per rule and file; scripts/active-state.mjs. Only shrinks; the last migration slice deletes this file.';
  writeFileSync(join(ROOT, BASELINE_FILE), `${JSON.stringify({ note, counts: sorted }, null, 2)}\n`);
  const total = Object.values(sorted).reduce((sum, files) => sum + Object.keys(files).length, 0);
  console.log(`active-state: wrote ${BASELINE_FILE} (${total} entries)`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--write-baseline')) process.exit(baseline_write());
  const faults = activeState_check();
  if (faults.length > 0) {
    console.error(`active-state: ${faults.length} fault(s)`);
    for (const fault of faults) console.error(`  ${fault}`);
    process.exit(1);
  }
  const held = baseline_read() ?? {};
  const entries = Object.values(held).reduce((sum, files) => sum + Object.keys(files).length, 0);
  console.log(`active-state: every busy thing is drawn by the activity mark, beyond ${entries} baseline entr${entries === 1 ? 'y' : 'ies'} (${relative(ROOT, join(ROOT, BASELINE_FILE))})`);
}
