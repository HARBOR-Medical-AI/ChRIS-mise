/**
 * @file The script screen's model (docs/stratus.adoc, D17): a `.mise` script's
 * lines as the rail's steps, each wearing the state `play --status` read for
 * it, and the lines a step's form fills and sends. Pure of the DOM and the
 * wire, so a step's grouping, a line's options and the words a control sends
 * are tested as functions.
 *
 * A step is a line. The rail shows one seat per line (NET NEW, VM NEW, CHRIS
 * DEPLOY), with two gatherings: every `chris user add` line under one seat,
 * USERS, since a ChRIS's accounts are many lines of one kind; and a `net
 * build` or `vm build` line under the `net new` or `vm new` line just before
 * it that declares the same name, since a size means nothing until it is
 * built (the operator, 2026-11-04). That seat declares and builds; a build
 * line standing apart keeps a seat of its own.
 *
 * @module
 */
import type { LineStandingModel, LineState, VmCostRate, VmLimitsModel, VmSpecModel } from '@fnndsc/menu';
import { ACTIVITY_IDLE, activity_derive, type ActivityLook, arg_quote, line_split, line_tokens, type PromptKind, path_write, word_write, home_path, promptEffect_get, type StratusPrompt } from '@fnndsc/menu';

/** A line of the script, with what `play --status` said of it. */
export interface ScriptLine {
  /** Its place among the script's lines, from one. */
  readonly number: number;
  /** The line as it stands: the file's text, or the form's edit of it. */
  text: string;
  /** Its state, or null when no verb reads it (`echo`). */
  readonly state: LineState | null;
  readonly detail: string;
  /** The task running this line now (`/proc/steps/<id>`), or null: the state is what the records hold, the run is what is happening to them. */
  readonly running: string | null;
  /** The line as the file has it, when `text` is it with the script's settings filled in: what a save writes. */
  readonly written?: string;
  /** For a line that makes an account: whether its password is saved beforehand or asked when it runs. */
  readonly password?: 'saved' | 'asked';
}

/** The kinds of step the screen draws a body for. */
export type StepKind = 'net new' | 'net build' | 'vm new' | 'vm build' | 'chris deploy' | 'users' | 'other';

/** One seat on the rail: a line, a declaration with its build, or the USERS gathering. */
export interface ScriptStep {
  /** The seat's key: `line-3`, or `users`. */
  readonly key: string;
  /** The seat's label: the line's verb and sub-verb (`VM BUILD`), or USERS. */
  readonly label: string;
  readonly kind: StepKind;
  /** The lines under the seat: one, a declaration then its build, or every user line. */
  readonly lines: ScriptLine[];
  /** The state the seat wears: the lines' together. */
  readonly state: LineState | null;
  /** The task running one of its lines now, or null. */
  readonly running: string | null;
  /** A seat over a line the script does not hold yet (the VM controller's CHRIS before a deploy): RUN appends the line first. */
  readonly template?: boolean;
}

/** A line taken apart: its verb words, its subject and its options. */
export interface LineParts {
  /** The verb and its sub-verbs (`chris user add`). */
  readonly verb: string[];
  /** The first word after the verb that is not an option, or null. */
  readonly subject: string | null;
  /** The options in order, each `--word` with its value (`''` for a bare flag). */
  readonly options: Array<[string, string]>;
}

/** The verbs each step kind begins with, longest first so `chris user add` wins over `chris`. */
const STEP_VERBS: ReadonlyArray<[string, StepKind]> = [
  ['chris user add', 'users'],
  ['chris deploy', 'chris deploy'],
  ['net new', 'net new'],
  ['net build', 'net build'],
  ['vm new', 'vm new'],
  ['vm build', 'vm build'],
];

/** The options a line's words begin with. */
const OPTION_WORD: RegExp = /^--[a-z][a-z0-9-]*$/;

/** The precedence a gathered seat's state takes: what needs the operator first. */
const STATE_RANK: ReadonlyArray<LineState> = ['changed', 'not yet', 'ready', 'done'];

/**
 * Splits a line into words, as a shell would: quotes keep spaces.
 *
 * @param text - The line.
 * @returns Its words, quotes removed.
 */
export function words_split(text: string): string[] {
  // Read as the shell reads the line (a quote closed, escaped and opened again is one apostrophe); a line
  // with a quote left open is read word by word at each space, so it still shows.
  return line_split(text) ?? text.trim().split(/\s+/).filter((word: string): boolean => word !== '');
}

/** What a script's word cannot hold and stand bare: whitespace, a quote, a backslash, or what ends or joins a command. */
const SCRIPT_WORD_QUOTED: RegExp = new RegExp('[\\s\\u0027\\u0022\\\\;|&<>()\\u0060]');

/**
 * Writes one word of a script line back as the operator had it. A script's
 * words are the operator's own grammar (a variable, an index, the home), so
 * they stay as they are; only a word that cannot have been typed bare is
 * quoted: one that is empty, or holds whitespace, a quote, a backslash, or
 * a character that would end or join a command.
 *
 * @param word - The word, as it was read from the line.
 * @returns It, quoted when it could not stand bare.
 *
 * @example
 * ```typescript
 * scriptWord_write('$name');     // $name
 * scriptWord_write('two words'); // 'two words'
 * ```
 */
export function scriptWord_write(word: string): string {
  return word === '' || SCRIPT_WORD_QUOTED.test(word) ? arg_quote(word) : word;
}

/**
 * The kind of step a line is.
 *
 * @param text - The line.
 * @returns Its kind; `other` for a verb the screen has no body for.
 */
export function stepKind_derive(text: string): StepKind {
  const words: string[] = words_split(text);
  for (const [verb, kind] of STEP_VERBS) {
    const parts: string[] = verb.split(' ');
    if (parts.every((part: string, index: number): boolean => words[index] === part)) return kind;
  }
  return 'other';
}

/** One word of a script line: as written, as read, and whether it was written with no quoting at all. */
interface LineToken {
  /** The word as it stands in the line. */
  raw: string;
  /** The value it carries, quotes removed. */
  value: string;
  /** True when it was written bare: only a bare word can be an option's name. */
  bare: boolean;
}

/** An option as a word of a line names it: `--memory`, or `--memory=8` with its value in the same word. */
interface OptionToken {
  /** The option (`--memory`). */
  word: string;
  /** Its value when the word carries it after `=`; null when the value is the next word, or there is none. */
  inline: string | null;
}

/**
 * Reads a script line into its words, each as written and as read. A line
 * with a quote left open is read word by word at each space.
 *
 * @param text - The line.
 * @returns Its words.
 */
function lineTokens_read(text: string): LineToken[] {
  const raws: string[] = line_tokens(text) ?? text.trim().split(/\s+/).filter((word: string): boolean => word !== '');
  return raws.map((raw: string): LineToken => {
    const value: string = line_split(raw)?.[0] ?? raw;
    return { raw, value, bare: raw === value };
  });
}

/**
 * Reads a word as an option's name. Only a word written bare names an
 * option (`--memory`), or one whose name is bare before an `=`
 * (`--note='two words'`); a quoted word that merely looks like one
 * (`'--example'`) is a value.
 *
 * @param token - The word.
 * @returns The option, or null when the word is a value.
 */
function optionToken_read(token: LineToken): OptionToken | null {
  if (token.bare && OPTION_WORD.test(token.raw)) return { word: token.raw, inline: null };
  const named: RegExpExecArray | null = /^(--[a-z][a-z0-9-]*)=/.exec(token.raw);
  return named === null ? null : { word: named[1] as string, inline: token.value.slice((named[1] as string).length + 1) };
}

/**
 * Takes a line apart.
 *
 * @param text - The line.
 * @returns Its verb words, subject and options.
 */
export function line_parse(text: string): LineParts {
  const tokens: LineToken[] = lineTokens_read(text);
  const words: string[] = tokens.map((token: LineToken): string => token.value);
  const kind: StepKind = stepKind_derive(text);
  const verbLength: number = kind === 'other' ? Math.min(1, words.length) : (STEP_VERBS.find(([, each]): boolean => each === kind)?.[0].split(' ').length ?? 1);
  const verb: string[] = words.slice(0, verbLength);
  let subject: string | null = null;
  const options: Array<[string, string]> = [];
  for (let index: number = verbLength; index < tokens.length; index++) {
    const option: OptionToken | null = optionToken_read(tokens[index] as LineToken);
    if (option === null) {
      if (subject === null) subject = (tokens[index] as LineToken).value;
      continue;
    }
    if (option.inline !== null) { options.push([option.word, option.inline]); continue; }
    const next: LineToken | undefined = tokens[index + 1];
    if (next !== undefined && optionToken_read(next) === null) { options.push([option.word, next.value]); index++; } else options.push([option.word, '']);
  }
  return { verb, subject, options };
}

/**
 * Puts a line together: the verb, the subject, the options in their order.
 *
 * @param parts - The parts.
 * @returns The line.
 */
export function line_render(parts: LineParts): string {
  const words: string[] = [...parts.verb];
  if (parts.subject !== null) words.push(scriptWord_write(parts.subject));
  for (const [word, value] of parts.options) {
    words.push(word);
    if (value !== '') words.push(scriptWord_write(value));
  }
  return words.join(' ');
}

/**
 * Writes a value an option is being set to. A value that would itself read
 * as an option's name (`--example`, `--key=value`) is quoted, so it is read
 * back as the value it is and never as a second option; any other is
 * written as a script's word is.
 *
 * @param value - The value.
 * @returns It, as the word after the option.
 */
function optionValue_write(value: string): string {
  const word: string = scriptWord_write(value);
  return optionToken_read({ raw: word, value, bare: word === value }) === null ? word : arg_quote(value);
}

/**
 * A line with one option set, kept in place when it stands, appended when it
 * does not, and taken away when the value is empty.
 *
 * @param text - The line.
 * @param word - The option (`--memory`).
 * @param value - Its value; `''` removes the option.
 * @returns The line.
 */
export function lineOption_set(text: string, word: string, value: string): string {
  // The line's words as its author spelled them: only the option being set is written anew, so a quoted
  // literal elsewhere on the line stays quoted, and stays the literal it was. Every standing of the option
  // goes (a line that names it twice is left naming it once, or not at all), read by the same rule the
  // getter reads it by.
  const tokens: LineToken[] = lineTokens_read(text);
  const written: string[] = value === '' ? [] : [word, optionValue_write(value)];
  const kept: string[] = [];
  let placed: boolean = false;
  for (let index: number = 0; index < tokens.length; index++) {
    const token: LineToken = tokens[index] as LineToken;
    const option: OptionToken | null = index === 0 ? null : optionToken_read(token);
    if (option === null || option.word !== word) { kept.push(token.raw); continue; }
    // Its value goes with it: the next word, unless that names an option or the value rode in the same word.
    const next: LineToken | undefined = tokens[index + 1];
    if (option.inline === null && next !== undefined && optionToken_read(next) === null) index++;
    if (!placed) { kept.push(...written); placed = true; }
  }
  if (!placed) kept.push(...written);
  return kept.join(' ');
}

/**
 * One option's value on a line.
 *
 * @param text - The line.
 * @param word - The option.
 * @returns Its value, or null when the line has it not.
 */
export function lineOption_get(text: string, word: string): string | null {
  return line_parse(text).options.find(([each]): boolean => each === word)?.[1] ?? null;
}

/**
 * The state a gathered seat wears: the lines' together, what needs the operator first.
 *
 * @param lines - The lines.
 * @returns Changed over not yet over ready over done; null when none reads.
 */
export function stepState_derive(lines: ReadonlyArray<ScriptLine>): LineState | null {
  for (const state of STATE_RANK) if (lines.some((line: ScriptLine): boolean => line.state === state)) return state;
  return null;
}

/**
 * The seat's label for a line: its verb words, in capitals (`VM BUILD`).
 *
 * @param text - The line.
 * @returns The label.
 */
export function stepLabel_derive(text: string): string {
  const kind: StepKind = stepKind_derive(text);
  if (kind === 'users') return 'USERS';
  if (kind !== 'other') return kind.toUpperCase();
  // A line that keeps an answer (`DOMAIN=$(cluster hub)`) is named by what it keeps it as.
  const kept: RegExpMatchArray | null = text.match(/^([A-Za-z_]\w*)=\$\(/);
  if (kept !== null) return (kept[1] ?? '').toUpperCase();
  const words: string[] = words_split(text);
  return words.slice(0, 2).join(' ').toUpperCase() || '—';
}

/** The build kind each declaring kind gathers. */
const BUILT_BY: Readonly<Partial<Record<StepKind, StepKind>>> = { 'net new': 'net build', 'vm new': 'vm build' };

/**
 * The build line a declaring seat gathers: its second line, when the seat
 * is a `net new` or `vm new` with its build.
 *
 * @param step - The seat.
 * @returns The build line, or undefined for a seat of one line.
 */
export function stepBuildLine_get(step: ScriptStep): ScriptLine | undefined {
  return BUILT_BY[step.kind] !== undefined ? step.lines[1] : undefined;
}

/**
 * The state a declaring seat wears: the declaration's until it is done, then
 * the build's, so a size declared and not built reads changed and a VM not
 * declared yet reads ready, not held behind its build.
 *
 * @param lines - The declaration, then its build.
 * @returns The state.
 */
function declaredState_derive(lines: ReadonlyArray<ScriptLine>): LineState | null {
  const [declared, built] = lines;
  if (declared === undefined) return null;
  return declared.state !== 'done' || built === undefined ? declared.state : built.state;
}

/**
 * The rail's steps from the script's lines: one per line, the user lines
 * gathered under USERS at the first one's place, and a build line gathered
 * under the declaration just before it that names the same thing.
 *
 * @param lines - The lines, in the script's order.
 * @returns The steps, in order.
 */
export function steps_build(lines: ReadonlyArray<ScriptLine>): ScriptStep[] {
  const steps: ScriptStep[] = [];
  let users: ScriptLine[] | null = null;
  for (const line of lines) {
    const kind: StepKind = stepKind_derive(line.text);
    const before: ScriptStep | undefined = steps.at(-1);
    if (before !== undefined && before.lines.length === 1 && BUILT_BY[before.kind] === kind && line_parse(line.text).subject === line_parse(before.lines[0]?.text ?? '').subject) {
      before.lines.push(line);
      continue;
    }
    if (kind === 'users') {
      if (users === null) {
        users = [line];
        steps.push({ key: 'users', label: 'USERS', kind, lines: users, state: null, running: null });
      } else {
        users.push(line);
      }
      continue;
    }
    steps.push({ key: `line-${line.number}`, label: stepLabel_derive(line.text), kind, lines: [line], state: line.state, running: line.running });
  }
  return steps.map((step: ScriptStep): ScriptStep => ({ ...step, state: BUILT_BY[step.kind] !== undefined ? declaredState_derive(step.lines) : stepState_derive(step.lines), running: step.lines.find((line: ScriptLine): boolean => line.running !== null)?.running ?? null }));
}

/**
 * The step whose line runs now, when one does.
 *
 * @param steps - The steps.
 * @returns The first step with a running task, or undefined.
 */
export function runningStep_find(steps: ReadonlyArray<ScriptStep>): ScriptStep | undefined {
  return steps.find((step: ScriptStep): boolean => step.running !== null);
}

/**
 * Whether a step's line runs as a task (a build, a deploy, a user add): its
 * run outlives the screen, so the screen follows it instead of holding it.
 *
 * @param kind - The step's kind.
 * @returns True for the kinds that start a task.
 */
export function stepKind_isTask(kind: StepKind): boolean {
  return kind === 'net build' || kind === 'vm build' || kind === 'chris deploy' || kind === 'users';
}

/**
 * A line without `--yes`: it asks its own questions again.
 *
 * @param text - The line.
 * @returns The line, `--yes` or `-y` taken out.
 *
 * @example
 * ```ts
 * lineYes_drop('cluster build hub --yes'); // 'cluster build hub'
 * ```
 */
export function lineYes_drop(text: string): string {
  return text.replace(/\s(?:--yes|-y)(?=\s|$)/g, '');
}

/**
 * Whether a line of the file plays: not blank, not a comment, and not of the
 * header that says what the script is and needs (`@name`, `@param` …).
 *
 * @param line - The line.
 * @returns True when `play` runs it.
 *
 * @example
 * ```ts
 * scriptLine_plays('@param NAME'); // false
 * ```
 */
export function scriptLine_plays(line: string): boolean {
  const said: string = line.trim();
  return said !== '' && !said.startsWith('#') && !said.startsWith('@');
}

/**
 * The script's lines from its text and what `play --status` said: the file's
 * lines that play (see {@link scriptLine_plays}) matched in order to the
 * standings, so a working copy keeps the file's own words where the status
 * filled references.
 *
 * @param text - The file's text.
 * @param standings - The standings, in the script's order; empty when the status did not answer.
 * @param filled - Whether the script has settings: each line then stands with their values in it, its own words kept beside.
 * @returns The lines.
 */
export function lines_build(text: string, standings: ReadonlyArray<LineStandingModel>, filled: boolean = false): ScriptLine[] {
  const played: string[] = text.split('\n').filter(scriptLine_plays).map((line: string): string => line.trim());
  return played.map((line: string, index: number): ScriptLine => {
    const standing: LineStandingModel | undefined = standings[index];
    return {
      number: index + 1, text: filled ? standing?.text ?? line : line, state: standing?.state ?? null, detail: standing?.detail ?? '', running: standing?.running ?? null,
      ...(filled ? { written: line } : {}), ...(standing?.password !== undefined ? { password: standing.password } : {}),
    };
  });
}

/** How many lines stand in each state. */
export interface StateCounts {
  readonly done: number;
  readonly ready: number;
  readonly changed: number;
  readonly notYet: number;
  readonly total: number;
}

/**
 * Counts the lines by state.
 *
 * @param lines - The lines.
 * @returns The counts.
 */
export function states_count(lines: ReadonlyArray<ScriptLine>): StateCounts {
  const count = (state: LineState): number => lines.filter((line: ScriptLine): boolean => line.state === state).length;
  return { done: count('done'), ready: count('ready'), changed: count('changed'), notYet: count('not yet'), total: lines.length };
}

/**
 * The counts in a phrase, as `play --status` says them.
 *
 * @param counts - The counts.
 * @returns `5 DONE · 1 CAN RUN`, the zero states left out; `NO LINES` for none.
 */
export function counts_words(counts: StateCounts): string {
  const parts: string[] = [];
  if (counts.done > 0) parts.push(`${counts.done} DONE`);
  if (counts.ready > 0) parts.push(`${String(counts.ready)} CAN RUN`);
  if (counts.changed > 0) parts.push(`${counts.changed} CHANGED`);
  if (counts.notYet > 0) parts.push(`${String(counts.notYet)} LATER`);
  return parts.length === 0 ? (counts.total === 0 ? 'NO LINES' : `${counts.total} LINES`) : parts.join(' · ');
}

/**
 * A script's name from its path: `store` from `/scripts/chrisproject/store.mise`.
 *
 * @param path - The path.
 * @returns The name.
 */
export function scriptName_derive(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.mise$/, '');
}

/**
 * A script's source from its path: `chrisproject` from `/scripts/chrisproject/store.mise`; `mine` for a working copy.
 *
 * @param path - The path.
 * @returns The source, or `''` for a path outside the library.
 */
export function scriptSource_derive(path: string): string {
  const match: RegExpMatchArray | null = path.match(/^\/scripts\/([^/]+)\//);
  return match?.[1] ?? '';
}

/**
 * Where a script's working copy goes: under `/scripts/mine/`, the one folder written to.
 *
 * @param path - The script.
 * @returns `/scripts/mine/<name>.mise`; the path itself when already there.
 */
export function workingCopy_derive(path: string): string {
  return scriptSource_derive(path) === 'mine' ? path : `/scripts/mine/${scriptName_derive(path)}.mise`;
}

/**
 * The script's text from its lines, one a line, for the working copy, under
 * the head of the file it was read from: what stands above its first line
 * that plays, so a save keeps the parameters the script needs.
 *
 * @param lines - The lines.
 * @param read - The file as read; `''` for a script not written yet.
 * @returns The text, ending in a newline.
 */
export function script_render(lines: ReadonlyArray<ScriptLine>, read: string): string {
  const file: string[] = read.split('\n');
  const first: number = file.findIndex(scriptLine_plays);
  const head: string[] = first === -1 ? [] : file.slice(0, first);
  return `${[...head, ...lines.map((line: ScriptLine): string => line.written ?? line.text)].join('\n')}\n`;
}

/** What a `vm new` line declares, read for the sliders; null where the line says nothing. */
export interface VmNewLevers {
  readonly net: string | null;
  readonly open: string | null;
  readonly vcpu: number | null;
  readonly memory: number | null;
  readonly disk: number | null;
  readonly data: number | null;
  readonly dataBackup: 'daily' | 'none' | null;
  readonly os: string | null;
}

/**
 * Reads a `vm new` line's levers.
 *
 * @param text - The line.
 * @returns Its options as numbers and words.
 */
export function vmLevers_read(text: string): VmNewLevers {
  const number = (word: string): number | null => {
    const value: string | null = lineOption_get(text, word);
    return value === null || value === '' || Number.isNaN(Number(value)) ? null : Number(value);
  };
  const backup: string | null = lineOption_get(text, '--data-backup');
  return {
    net: lineOption_get(text, '--net'), open: lineOption_get(text, '--open'),
    vcpu: number('--vcpu'), memory: number('--memory'), disk: number('--disk'), data: number('--data'),
    dataBackup: backup === 'daily' || backup === 'none' ? backup : null, os: lineOption_get(text, '--os'),
  };
}

/** What runs of a VM, read from the tenancy: the sizes a build compares with. */
export interface VmRuns {
  readonly vcpu: number | null;
  readonly memory: number | null;
  readonly disk: number | null;
  readonly data: number | null;
  /** The ports its security groups open to the internet, its data's backups (`daily`, `none`, or another policy's name), its OS; null when not read, absent from an older daemon. */
  readonly open?: ReadonlyArray<number> | null;
  readonly backup?: string | null;
  readonly os?: string | null;
}

/**
 * Ports as one word, sorted: `80,443`, or `none`.
 *
 * @param ports - The ports, as numbers or as a `--open` word.
 * @returns The word.
 */
export function ports_word(ports: ReadonlyArray<number> | string): string {
  const list: number[] = typeof ports === 'string'
    ? ports.split(',').map((word: string): number => Number(word.trim())).filter((port: number): boolean => Number.isInteger(port) && port > 0)
    : [...ports];
  return list.length === 0 ? 'none' : [...new Set(list)].sort((a: number, b: number): number => a - b).join(',');
}

/** One change a build would make to what runs, and what it means beyond the price. */
export interface BuildWould {
  readonly change: string;
  readonly consequence: string;
  /** `grow` online, `reboot` (the machine is down a while), or `refused` (the build will not do it as asked). */
  readonly tone: 'grow' | 'reboot' | 'refused';
}

/**
 * What a build makes when no machine currently runs in the tenancy.
 *
 * @param levers - The line's levers.
 * @param runs - What runs, read from the tenancy.
 * @returns The creation entry.
 */
function machineMade_derive(levers: VmNewLevers, runs: VmRuns): BuildWould {
  const size: string = `${levers.vcpu ?? '?'} vCPU · ${levers.memory ?? '?'} GiB · disk ${levers.disk ?? '?'} GB`;
  return runs.data !== null
    ? { change: `creates the machine: ${size}`, consequence: `on its existing data volume (${runs.data} GB), keeping its data and address`, tone: 'grow' }
    : { change: `creates the machine and its data volume: ${size} · data ${levers.data ?? '?'} GB`, consequence: 'nothing of it exists yet: the data volume starts empty', tone: 'grow' };
}

/**
 * The vCPU and memory shape change a build would apply, or null when unchanged.
 *
 * @param levers - The line's levers.
 * @param runs - What runs, read from the tenancy.
 * @returns The reboot entry, or null.
 */
function shapeChange_derive(levers: VmNewLevers, runs: VmRuns): BuildWould | null {
  const shape: string[] = [];
  if (levers.vcpu !== null && runs.vcpu !== null && levers.vcpu !== runs.vcpu) shape.push(`vCPU ${runs.vcpu} → ${levers.vcpu}`);
  if (levers.memory !== null && runs.memory !== null && levers.memory !== runs.memory) shape.push(`memory ${runs.memory} → ${levers.memory} GiB`);
  if (shape.length === 0) return null;
  return { change: shape.join(', '), consequence: 'the machine reboots to change shape; it and its ChRIS are down for a few minutes', tone: 'reboot' };
}

/**
 * Appends the boot disk and data volume size changes a build would apply.
 *
 * @param levers - The line's levers.
 * @param runs - What runs, read from the tenancy.
 * @param would - Target array of change entries.
 */
function volumeChanges_append(levers: VmNewLevers, runs: VmRuns, would: BuildWould[]): void {
  for (const [key, label] of [['disk', 'boot disk'], ['data', 'data volume']] as const) {
    const now: number | null = runs[key];
    const want: number | null = levers[key];
    if (now === null || want === null || now === want) continue;
    if (want > now) {
      would.push({ change: `${label} ${now} → ${want} GB`, consequence: 'grows online, no reboot; the filesystem is then grown to fit', tone: 'grow' });
    } else {
      const consequence: string = key === 'disk' ? 'refused: a boot disk can only grow' : 'refused without --allow-alter: a smaller data volume means a new, empty one';
      would.push({ change: `${label} ${now} → ${want} GB`, consequence, tone: 'refused' });
    }
  }
}

/**
 * Appends the open ports, backup policy, and OS changes a build would apply.
 *
 * @param levers - The line's levers.
 * @param runs - What runs, read from the tenancy.
 * @param would - Target array of change entries.
 */
function optionChanges_append(levers: VmNewLevers, runs: VmRuns, would: BuildWould[]): void {
  if (levers.open !== null && runs.open != null && ports_word(levers.open) !== ports_word(runs.open)) {
    would.push({ change: `open ${ports_word(runs.open)} → ${ports_word(levers.open)}`, consequence: 'the security group changes in place, no reboot', tone: 'grow' });
  }
  if (levers.dataBackup !== null && runs.backup != null && levers.dataBackup !== runs.backup) {
    const consequence: string = levers.dataBackup === 'none'
      ? 'the daily backups stop; those already made stay until they age out'
      : 'the data volume is backed up each day from now, no reboot';
    would.push({ change: `backups ${runs.backup} → ${levers.dataBackup}`, consequence, tone: 'grow' });
  }
  if (levers.os !== null && runs.os != null && levers.os !== runs.os) {
    would.push({ change: `os ${runs.os} → ${levers.os}`, consequence: 'refused without --allow-alter: a new OS means a new machine with a new host key; the data volume is kept', tone: 'refused' });
  }
}

/**
 * What a build of the levers as they stand would do to what runs (the law
 * a-change-is-a-loop, clause 2: the offer shows its options as a difference
 * against what stands): a new shape reboots, a disk grows online, a smaller
 * disk is refused. A size the tenancy was not read for says nothing.
 *
 * @param levers - The line's levers, as the form left them.
 * @param runs - What runs, read from the tenancy.
 * @returns The changes, in order; empty when what runs is what is offered.
 *
 * @example
 * ```ts
 * const would: BuildWould[] = buildWould_derive(vmLevers_read(line.text), runs);
 * ```
 */
export function buildWould_derive(levers: VmNewLevers, runs: VmRuns): BuildWould[] {
  // No machine runs (torn down, its data kept, or nothing of it at all): the build makes it, not a change to one.
  if (runs.vcpu === null && runs.memory === null) return [machineMade_derive(levers, runs)];
  const would: BuildWould[] = [];
  const shape: BuildWould | null = shapeChange_derive(levers, runs);
  if (shape !== null) would.push(shape);
  volumeChanges_append(levers, runs, would);
  optionChanges_append(levers, runs, would);
  return would;
}

/** One slider's ends and step, from `vm limits`. */
export interface SliderSpec {
  readonly word: string;
  readonly label: string;
  readonly unit: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/**
 * The sliders VM NEW draws, scaled to what the shape sells; a page draws no
 * end of its own.
 *
 * @param limits - What `vm limits` said.
 * @param ceiling - The most a slider shows (the shape's top is in the thousands; the ends stay the cloud's in the line).
 * @returns The four sliders.
 */
export function vmSliders_build(limits: VmLimitsModel, ceiling: { vcpu: number; memory: number; gb: number } = { vcpu: 64, memory: 512, gb: 2048 }): SliderSpec[] {
  return [
    { word: '--vcpu', label: 'vCPU', unit: '', min: limits.vcpu.min, max: Math.min(limits.vcpu.max, ceiling.vcpu), step: limits.vcpu.step },
    { word: '--memory', label: 'MEMORY', unit: 'GiB', min: limits.memory.min, max: Math.min(limits.memory.max, ceiling.memory), step: 1 },
    { word: '--disk', label: 'DISK', unit: 'GB', min: limits.disk.min, max: Math.min(limits.disk.max, ceiling.gb), step: 10 },
    { word: '--data', label: 'DATA', unit: 'GB', min: limits.data.min, max: Math.min(limits.data.max, ceiling.gb), step: 10 },
  ];
}

/**
 * The memory a vCPU count allows, from the shape's per-vCPU bounds.
 *
 * @param limits - What `vm limits` said.
 * @param vcpu - The vCPUs chosen.
 * @returns The memory's ends for that count.
 */
export function memoryRange_derive(limits: VmLimitsModel, vcpu: number): { min: number; max: number } {
  if (limits.memory.perVcpu === null) return { min: limits.memory.min, max: limits.memory.max };
  return { min: Math.max(limits.memory.min, Math.ceil(vcpu * limits.memory.perVcpu.min)), max: Math.min(limits.memory.max, Math.floor(vcpu * limits.memory.perVcpu.max)) };
}

/** What joins a line to another command or sends its output elsewhere, when it stands outside quotes. */
const LINE_JOINS: RegExp = /[;|&<>]/;

/** A quoted run or an escaped character of a word: what a join is not looked for inside. */
const QUOTED_RUN: RegExp = new RegExp('\\u0027[^\\u0027]*\\u0027|\\u0022(?:[^\\u0022\\\\]|\\\\[\\s\\S])*\\u0022|\\\\[\\s\\S]', 'g');

/**
 * The `vm cost` line that prices a `vm new` line as it stands: the same
 * words, `cost` for `new`.
 *
 * @param text - The `vm new` line.
 * @returns The `vm cost` line; null when the line is not one `vm new` and nothing more, and there is no price to ask for.
 */
export function costLine_derive(text: string): string | null {
  // A price is asked for one declaration and nothing else: a line that holds a second command, a pipe, a
  // redirect or a task's `&` outside quotes, or a quote left open, is not priced at all, since whatever came
  // after the declaration would run with the price request merely because the step was opened.
  const raws: string[] | null = line_tokens(text);
  if (raws === null || raws.some((raw: string): boolean => LINE_JOINS.test(raw.replace(QUOTED_RUN, '')))) return null;
  // Only the verb changes: every other word goes into the price request exactly as the declaration spells
  // it. The verb is told as a step's kind is told, by its words as read (`vm 'new' store` is a `vm new`).
  const tokens: LineToken[] = lineTokens_read(text);
  if (tokens[0]?.value !== 'vm' || tokens[1]?.value !== 'new') return null;
  return ['vm', 'cost', ...tokens.slice(2).map((token: LineToken): string => token.raw)].join(' ');
}

/**
 * A cost an hour and a month, in words.
 *
 * @param rate - The rate, or null when not priced.
 * @param hoursPerMonth - The month's hours.
 * @returns `$0.052/H · $37.83 A MONTH`, or NOT PRICED.
 */
export function rate_words(rate: VmCostRate | null, hoursPerMonth: number): string {
  if (rate === null) return 'NOT PRICED';
  const hour: number = rate.machineHour + rate.dataHour;
  return `${money_format(hour, rate.currency, 3)}/H · ${money_format(hour * hoursPerMonth, rate.currency, 2)} A MONTH`;
}

/**
 * Money in the screen's words.
 *
 * @param amount - The amount.
 * @param currency - Its currency.
 * @param digits - Decimal places.
 * @returns `$0.052`, or `EUR 0.052`.
 */
export function money_format(amount: number, currency: string, digits: number): string {
  return `${currency === 'USD' ? '$' : `${currency} `}${amount.toFixed(digits)}`;
}

/**
 * What the declared VMs bill together, from `vm cost` bare.
 *
 * @param rates - Each VM's rate, null where not priced.
 * @returns The sum, or null when none is priced.
 */
export function rates_sum(rates: ReadonlyArray<VmCostRate | null>): VmCostRate | null {
  const priced: VmCostRate[] = rates.filter((rate): rate is VmCostRate => rate !== null);
  if (priced.length === 0) return null;
  return priced.reduce((sum: VmCostRate, rate: VmCostRate): VmCostRate => ({ machineHour: sum.machineHour + rate.machineHour, dataHour: sum.dataHour + rate.dataHour, currency: rate.currency }), { machineHour: 0, dataHour: 0, currency: priced[0]?.currency ?? 'USD' });
}

/**
 * The words a spec is drawn in.
 *
 * @param spec - The spec.
 * @returns `2 vCPU · 8 GiB · disk 50 GB · data 50 GB · daily backups`.
 */
export function spec_words(spec: VmSpecModel): string {
  return `${spec.vcpu} vCPU · ${spec.memory} GiB · disk ${spec.disk} GB · data ${spec.data} GB${spec.dataBackup === 'daily' ? ' · daily backups' : ''}`;
}

/**
 * The `chris user add` line a USERS form fills: the password is asked hidden
 * when the line runs unless a file is named.
 *
 * @param name - The account.
 * @param email - Its address.
 * @param passwordFile - The file holding its password, or `''` to be asked.
 * @param on - The VM, when more than one ChRIS stands; `''` for the only one.
 * @returns The line.
 */
export function userLine_build(name: string, email: string, passwordFile: string, on: string): string {
  // What a form holds is a value, never grammar: an address such as `ops$team@example.org` is written so the
  // shell reads it as itself.
  const words: string[] = ['chris', 'user', 'add', word_write(name), '--email', word_write(email)];
  // A file named under the home is under the home: the tilde stays the shell's, the rest is the value.
  if (passwordFile !== '') words.push('--password-file', passwordFile === '~' || passwordFile.startsWith('~/') ? home_path(passwordFile.slice(2)) : path_write(passwordFile));
  if (on !== '') words.push('--on', word_write(on));
  return words.join(' ');
}

/**
 * What a question is beyond its words: whose line raised it, and what the
 * command says it is for and about. A screen acts on these (which seat the
 * question stands over, whether a row may answer it); the words are shown.
 *
 * @example
 * ```typescript
 * const about: AskAbout = { mine: true, line: 'vm build store', purpose: 'stratus.vm.build', subject: { vm: 'store' }, raise: null };
 * ```
 */
export interface AskAbout {
  /** True when the line that raised it is the one this screen sent and is waiting on. */
  readonly mine: boolean;
  /** That line, when it is this screen's. */
  readonly line: string | null;
  /** What the question is for, as the command names it; null when it names nothing. */
  readonly purpose: string | null;
  /** What it is about, by name (`vm`, `account`). */
  readonly subject: Readonly<Record<string, string>>;
  /**
   * The line this page itself asked the person's password to raise the
   * session for (app/lineRun.ts `raiseAsk_make`); null for every question the
   * session asked, whatever its words or purpose. Only a raise is drawn as the door.
   */
  readonly raise: string | null;
}

/** A question nothing is known of but its words: nobody's line, for nothing named. */
export const ASK_UNNAMED: AskAbout = { mine: false, line: null, purpose: null, subject: {}, raise: null };

/**
 * How a line a screen ran came to its end, as the session answered it: by
 * the status and the models of what it returned, never by what it printed.
 *
 * @example
 * ```typescript
 * const end: RunEnd = { ok: true, declined: true, why: [] };
 * ```
 */
export interface RunEnd {
  /** True when no answer was an error. */
  readonly ok: boolean;
  /** True when the line stopped at a question answered no (`line.declined`). */
  readonly declined: boolean;
  /** What the session said was wrong, a line each; empty when nothing was. */
  readonly why: ReadonlyArray<string>;
}

/**
 * Whether an answer given to a yes-or-no is a yes, as the engine reads it
 * (`y` or `yes`, any case): what a screen shows of an answer agrees with
 * what the engine does with it.
 *
 * @param value - The answer; null when the question was abandoned.
 * @returns True for a yes.
 *
 * @example
 * ```typescript
 * answer_isYes('Y'); // true
 * answer_isYes('yellow'); // false
 * ```
 */
export function answer_isYes(value: string | null): boolean {
  const said: string = (value ?? '').trim().toLowerCase();
  return said === 'y' || said === 'yes';
}

/**
 * What answering a question yes does, and the name typed back to give it, as
 * its purpose says (`STRATUS_PROMPTS`), never its words: a question that
 * names no stratus purpose does nothing the screen knows of, and asks no name.
 *
 * @example
 * ```typescript
 * askEffect_derive({ mine: true, line: 'vm teardown store --all', purpose: 'stratus.vm.teardown', subject: { vm: 'store' }, raise: null });
 * // { effect: 'destroys', name: 'store' }
 * ```
 */
export interface AskEffect {
  /** What a yes does; null when the question names no stratus purpose. */
  readonly effect: StratusPrompt['effect'] | null;
  /** The name typed back to go on; null when none is asked. */
  readonly name: string | null;
}

/**
 * Reads what answering a question does, from what it is for and about.
 *
 * @param about - What the question is for and about.
 * @returns Its effect and the name typed back.
 *
 * @example
 * ```typescript
 * askEffect_derive(ASK_UNNAMED); // { effect: null, name: null }
 * ```
 */
export function askEffect_derive(about: AskAbout): AskEffect {
  const prompt: StratusPrompt | null = promptEffect_get(about.purpose);
  if (prompt === null) return { effect: null, name: null };
  return { effect: prompt.effect, name: prompt.typed === undefined ? null : about.subject[prompt.typed] ?? null };
}

/**
 * The form an engine's question takes: a yes-or-no by its kind; a name typed
 * back when its purpose asks one and its subject names it; text otherwise.
 * Never told by its words; it changes only the field offered, never what is sent.
 *
 * @param about - What the question is for and about.
 * @param kind - What kind of value answers it.
 * @returns Yes or no, a name typed back, or text.
 *
 * @example
 * ```typescript
 * askForm_derive({ mine: true, line: null, purpose: 'stratus.net.teardown', subject: { network: 'scratch' }, raise: null }, 'text'); // 'name'
 * askForm_derive(ASK_UNNAMED, 'text'); // 'text', whatever its words say
 * ```
 */
export function askForm_derive(about: AskAbout, kind: PromptKind): 'yes-no' | 'name' | 'text' {
  if (kind === 'confirm') return 'yes-no';
  return askEffect_derive(about).name !== null ? 'name' : 'text';
}

/** What a line answered yes here reads while its task is not yet named. */
export const ANSWERED_GOING: string = 'answered yes; waiting for its task to start';

/** What a line's state is called on screen. `play --status`'s own names (`not yet`, `ready`) are for the engine: they say nothing to a reader. */
export const STATE_WORDS: Readonly<Record<LineState, string>> = { 'not yet': 'NEEDS AN EARLIER STEP', ready: 'CAN RUN NOW', done: 'DONE', changed: 'CHANGED SINCE IT RAN' };

/** What the work of a script's lines is heard by: the page clock turns its marks stale when nothing is heard of it. */
export const SCRIPT_HEARD_KEY: string = 'script';

/**
 * What a script's running or asking line is doing, for the marks that show it alive.
 *
 * @param asking - Whether its question stands: it waits then, and does not run.
 * @returns The look.
 *
 * @example
 * ```ts
 * aliveSeat_set(seat, lineLook_make(false), SCRIPT_HEARD_KEY);
 * ```
 */
export function lineLook_make(asking: boolean): ActivityLook {
  const now: number = Date.now();
  return activity_derive({ ...ACTIVITY_IDLE, state: asking ? 'waiting' : 'running', heardAt: now }, now, { waiting: 'WAITING FOR YOUR ANSWER' });
}

/**
 * Whether a line is the one sent: as it stands, or without its `--yes`, as
 * RUN sends a line of a script with settings.
 *
 * @param line - The line.
 * @param sentText - The line sent, or null.
 * @returns True when it is.
 *
 * @example
 * ```ts
 * lineSent_is(line, 'cluster build hub'); // true for `cluster build hub --yes`
 * ```
 */
export function lineSent_is(line: ScriptLine, sentText: string | null | undefined): boolean {
  return sentText === line.text || sentText === lineYes_drop(line.text);
}

/**
 * The script screen header's overall standing word.
 *
 * @param path - The open script path, or `''` for the library.
 * @param hasAsk - Whether a question stands.
 * @param isBusy - Whether a line holds the lane.
 * @param runningStep - The step whose task runs now, if any.
 * @param counts - The line state counts.
 * @param needsSettings - Whether a setting the script needs is not given.
 * @returns The standing word.
 *
 * @example
 * ```ts
 * const word: string = standingWord_derive(this.path, false, false, undefined, counts);
 * ```
 */
export function standingWord_derive(
  path: string,
  hasAsk: boolean,
  isBusy: boolean,
  runningStep: ScriptStep | undefined,
  counts: StateCounts,
  needsSettings: boolean = false,
): string {
  if (path === '') return 'LIBRARY';
  if (hasAsk) return 'ASKING';
  if (isBusy || runningStep !== undefined) return 'RUNNING';
  if (needsSettings) return 'NEEDS SETTINGS';
  if (counts.changed > 0) return 'CHANGED';
  if (counts.notYet > 0) return 'NOT YET';
  if (counts.ready > 0) return 'READY';
  if (counts.done > 0) return 'DONE';
  // Lines and no standing for any: the status did not answer, which is not done.
  return counts.total > 0 ? 'NOT READ' : 'READING';
}

/**
 * What the header says of the script, in a reader's words.
 *
 * @param standing - Its standing word.
 * @param counts - The line state counts.
 * @returns The words shown.
 *
 * @example
 * ```ts
 * conditionShown_words('NOT YET', counts); // '2 OF 6 DONE'
 * ```
 */
export function conditionShown_words(standing: string, counts: StateCounts): string {
  const tracked: number = counts.done + counts.ready + counts.changed + counts.notYet;
  const progress: string = counts.done === 0 ? 'NOT STARTED' : `${String(counts.done)} OF ${String(tracked)} DONE`;
  const words: Readonly<Record<string, string>> = { ASKING: 'WAITING FOR YOUR ANSWER', CHANGED: 'CHANGED SINCE IT RAN', 'NOT YET': progress, READY: progress, DONE: 'ALL DONE', 'NOT READ': 'STATE UNKNOWN' };
  return words[standing] ?? standing;
}

/**
 * The subtitle under the header's condition pill.
 *
 * @param path - The open script path, or `''` for the library.
 * @param scriptCount - Number of scripts in the library.
 * @param sourceCount - Number of sources in the library.
 * @param counts - The line state counts.
 * @returns The condition subtitle text.
 *
 * @example
 * ```ts
 * const why: string = conditionWhy_text(this.path, 2, 1, counts);
 * ```
 */
export function conditionWhy_text(path: string, scriptCount: number, sourceCount: number, counts: StateCounts): string {
  if (path !== '') return counts_words(counts);
  return `${scriptCount} SCRIPT${scriptCount === 1 ? '' : 'S'} · ${sourceCount} SOURCE${sourceCount === 1 ? '' : 'S'}`;
}

/**
 * The chip text describing whether an open script is edited, a working copy, or from git.
 *
 * @param path - The open script path.
 * @param edited - Whether the script has unsaved edits.
 * @returns The chip text.
 *
 * @example
 * ```ts
 * const chip: string = scriptChip_text(this.path, this.edited);
 * ```
 */
export function scriptChip_text(path: string, edited: boolean): string {
  if (edited) return 'EDITED · NOT SAVED';
  return scriptSource_derive(path) === 'mine' ? 'YOUR COPY' : 'FROM GIT · READ-ONLY';
}

/**
 * Normalized outcome of a `hooks.run` call.
 *
 * @example
 * ```ts
 * const outcome: NormalizedRunOutcome = { failed: false, declined: false, endWhy: '', typedEnd: true };
 * ```
 */
export interface NormalizedRunOutcome {
  /** Whether the line failed. */
  failed: boolean;
  /** Whether the operator declined a prompt. */
  declined: boolean;
  /** The joined failure reason string. */
  endWhy: string;
  /** Whether the host returned a structured `RunEnd`. */
  typedEnd: boolean;
}

/**
 * Normalizes a `hooks.run` outcome into its failure, decline, and reason fields.
 *
 * @param ended - The boolean or `RunEnd` returned by `hooks.run`.
 * @returns Normalized outcome fields.
 *
 * @example
 * ```ts
 * const outcome = runOutcome_normalize(await this.hooks.run(line));
 * ```
 */
export function runOutcome_normalize(ended: boolean | RunEnd): NormalizedRunOutcome {
  const end: RunEnd = typeof ended === 'boolean' ? { ok: ended, declined: false, why: [] } : ended;
  return {
    failed: !end.ok,
    declined: end.declined,
    endWhy: end.why.join(' ').trim(),
    typedEnd: typeof ended !== 'boolean',
  };
}

/**
 * Derives the refusal reason to show on a seat after a line fails or is declined.
 *
 * @param endWhy - The reason from `RunEnd.why`.
 * @param typedEnd - Whether `hooks.run` returned a structured `RunEnd`.
 * @param busyOut - Output lines captured while the line ran.
 * @returns The refusal reason string.
 *
 * @example
 * ```ts
 * const why: string = refusalWhy_derive(endWhy, typedEnd, this.busyOut);
 * ```
 */
export function refusalWhy_derive(endWhy: string, typedEnd: boolean, busyOut: ReadonlyArray<string>): string {
  if (endWhy !== '') return endWhy;
  const printed: string = typedEnd ? '' : busyOut.filter((one: string): boolean => one.trim() !== '').slice(-2).join(' ');
  return printed || 'the session refused it';
}

/**
 * A line currently holding the lane, and when it started.
 *
 * @example
 * ```ts
 * const busy: BusyLineSpan = { line: 'vm build store', since: Date.now() };
 * ```
 */
export interface BusyLineSpan {
  /** The command line holding the lane. */
  line: string;
  /** The timestamp (`Date.now()`) when it started. */
  since: number;
}

/**
 * The key-value rows for the header's RUNNING section.
 *
 * @param busy - The line currently holding the lane, or null.
 * @param hasAsk - Whether a question stands.
 * @param runningStep - The step whose task runs now, if any.
 * @param answeredLine - The line that was answered yes here, if any.
 * @returns The `[label, value]` pairs.
 *
 * @example
 * ```ts
 * const rows = runningRows_derive(this.busy, this.ask !== null, runningStep, this.answeredGoing?.line);
 * ```
 */
export function runningRows_derive(
  busy: BusyLineSpan | null,
  hasAsk: boolean,
  runningStep: ScriptStep | undefined,
  answeredLine: string | undefined,
): Array<[string, string]> {
  if (busy !== null) return [['LINE', busy.line], ['FOR', duration_words(Date.now() - busy.since)]];
  if (hasAsk) return [['LINE', 'waiting on the question above'], ['FOR', 'until it is answered']];
  if (runningStep !== undefined && runningStep.running === ANSWERED_GOING) {
    const line: string = answeredLine ?? runningStep.lines[0]?.text ?? '';
    return [['LINE', `${line}: answered yes, starting`], ['FOR', 'waiting for its task to start']];
  }
  if (runningStep !== undefined) return [['TASK', runningStep.running ?? ''], ['FOR', 'not following']];
  return [['LINE', 'nothing'], ['FOR', '—']];
}

/**
 * The class suffix and state label for a script line box.
 *
 * @example
 * ```ts
 * const appearance: LineAppearance = { suffix: 'ready', stateText: 'CAN RUN NOW' };
 * ```
 */
export interface LineAppearance {
  /** The CSS class suffix. */
  suffix: string;
  /** The state label text. */
  stateText: string;
}

/**
 * The class suffix and state label for a numbered script line box.
 *
 * @param line - The script line.
 * @param running - Whether the line runs now.
 * @param asking - Whether the line's question stands.
 * @param edited - Whether the line was edited since its standing was read.
 * @returns The class suffix and state text.
 *
 * @example
 * ```ts
 * const { suffix, stateText } = lineAppearance_derive(line, running, asking, edited);
 * ```
 */
export function lineAppearance_derive(
  line: ScriptLine,
  running: boolean,
  asking: boolean,
  edited: boolean,
): LineAppearance {
  const suffix: string = asking ? 'asking' : running ? 'running' : (line.state ?? 'none').replace(' ', '-');
  if (asking || running) return { suffix, stateText: lineLook_make(asking).word };
  if (edited) return { suffix, stateText: 'EDITED · NOT SAVED YET (BUILD saves and builds it)' };
  if (line.state === null) return { suffix, stateText: '—' };
  return { suffix, stateText: STATE_WORDS[line.state] };
}

/**
 * A duration in the header's words.
 *
 * @param ms - Milliseconds.
 * @returns `4 s`, `3 m 20 s`, `1 h 02 m`.
 */
export function duration_words(ms: number): string {
  const seconds: number = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes: number = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} m ${String(seconds % 60).padStart(2, '0')} s`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} m`;
}
