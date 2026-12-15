/**
 * @file Builtin play command: running a manifest.
 *
 * A manifest is a text file of the lines an operator could have typed. It is
 * not a second language and it has no runtime of its own: `play` reads the
 * file and feeds its lines to the session one at a time, through the same
 * path a typed line takes. That is the whole trick — because every verb
 * lowers to a line and every line's answer is a typed model the surface
 * renders, a manifest played at a surface PLAYS: the PACS pane fills, the
 * cohort's face counts up, a viewer opens. Played headlessly, the same file
 * prints the same envelopes and exits 0 or non-zero. Neither run knows which
 * it is.
 *
 * The file may say what it needs (`@param`), what it is (`@name`) and what it
 * answers (`@answers`), and names what its own lines made (`A=$(…)`).
 * It may not say where anything goes: placement is the surface's judgment,
 * and a manifest that named panes would fork into a browser version and a
 * headless one.
 *
 * Declared in one record (`playCommand`).
 *
 * Key components:
 * - playCommand: the declaration.
 * - playArgs_parse: a line's words to the request it makes.
 * - manifest_parse, line_expand: a manifest's text and its lines.
 *
 * Typical usage:
 * ```ts
 * await declaredCommand_run(playCommand, ['~/flows/battery.mise', '--param', 'MRN=1234567']);
 * ```
 *
 * Dependencies: the engine's line path (`line_execute`), the session's
 * variables and filesystem, and the backend's line-status providers.
 *
 * @module
 */
import { AsyncLocalStorage } from 'node:async_hooks';

import { commandList_parse, type ListCommand } from '@fnndsc/menu';
import { ansi_strip, CommandEnvelope, envelope_ok, envelope_error, LINE_DECLINED_MODEL_KIND, MANIFEST_STATUS_MODEL_KIND } from '@fnndsc/menu';
import chalk from 'chalk';

import { manifestText_read, type ManifestRead } from './manifestRead.js';
import { backendInstalled_get, type LineState, type LineStatusProvider } from '../../core/backend.js';
import { commandCancellation_enable, commandCancellation_signalGet, commandCancellation_stopped } from '../../core/cancellation.js';
import { reference_changedBy, reference_isReserved, reference_resolve, unresolvedStands_run, type LinesPassed } from '../../core/expansion.js';
import { exitCode_read, exitCode_set } from '../../core/handlerRun.js';
import { pipes_parse } from '../../core/preprocess.js';
import { sink_dataLine, sink_errLine } from '../../core/sink.js';
import { VARIABLE_NAME, assignment_parse, variable_get, variableScope_run, type Assignment, type Variable } from '../../core/variables.js';
import { duration_parse } from '../../lib/duration.js';
import { shellWord_literal, shellWords_referencesExpand, shellWords_tokenize, type ReferenceExpansion, type ReferenceValue, type ShellWord } from '../../lib/parser.js';



import { command_declare, type CommandArguments, type CommandGrammar } from '../../core/commandDeclaration.js';
import { commandLine_parse, type LineParse } from '../../core/commandParse.js';
import { session } from '../../session/index.js';
import { recorderMuted_run } from '../../session/recorder.js';

/** The model kind under which a played manifest's outcome travels. */
export const PLAY_MODEL_KIND: string = 'manifest.played';

/** The model `play --status` answers with: one row per line. */
export const PLAY_STATUS_KIND: string = MANIFEST_STATUS_MODEL_KIND;

/** One line's standing, as `play --status` reads it. */
export interface LineStanding {
  readonly number: number;
  /** The line as it would run, its references filled. */
  readonly text: string;
  /** Not yet, ready, done or changed; null when no verb reads it. */
  readonly state: LineState | null;
  readonly detail: string;
  /** The task running this line now (`/proc/steps/<id>`); absent when none does. */
  readonly running?: string;
}

/** A manifest may play a manifest; a manifest may not play itself forever. */
const NESTING_MAX: number = 2;

/** How deep the running play is: a line outside any play stands at the top. */
const depthScope: AsyncLocalStorage<number> = new AsyncLocalStorage<number>();

/** The running line's play depth. */
function depth_get(): number {
  return depthScope.getStore() ?? 0;
}

/** One parameter a manifest declares. */
export interface ManifestParam {
  name: string;
  fallback?: string;
}

/** One line of a manifest, with where it came from. */
export interface ManifestLine {
  /** 1-based line number in the file, so a refusal can point at it. */
  number: number;
  text: string;
}

/** A manifest, read. */
export interface Manifest {
  name: string | null;
  description: string | null;
  params: ManifestParam[];
  /** The variable whose model the play answers with (`@answers`), when the manifest names one. */
  answers: string | null;
  lines: ManifestLine[];
}

/** What a play did. */
export interface PlayOutcome {
  manifest: string;
  /** Lines that ran, in order. */
  ran: number;
  /** Lines the file holds. */
  total: number;
  /** The line a refusal stopped on, when one did. */
  stoppedAt: number | null;
  /** How long the play took. */
  elapsedMs: number;
}

/**
 * Parses a `@param` directive's value into its name and optional default.
 *
 * @param value - Text following `@param`.
 * @returns The parsed parameter descriptor.
 */
function paramDirective_parse(value: string): ManifestParam {
  const equals: number = value.indexOf('=');
  if (equals === -1) return { name: value.trim() };
  return { name: value.slice(0, equals).trim(), fallback: value.slice(equals + 1).trim() };
}

/**
 * Applies a single `@` header directive line to a manifest under construction.
 *
 * @param trimmed - Trimmed line starting with `@`.
 * @param manifest - Mutable manifest being populated.
 */
function manifestDirective_apply(trimmed: string, manifest: Manifest): void {
  const space: number = trimmed.search(/\s/);
  const directive: string = space === -1 ? trimmed : trimmed.slice(0, space);
  const value: string = space === -1 ? '' : trimmed.slice(space + 1).trim();
  if (directive === '@name') manifest.name = value;
  else if (directive === '@description') manifest.description = value;
  else if (directive === '@answers') manifest.answers = value;
  else if (directive === '@param') manifest.params.push(paramDirective_parse(value));
}

/**
 * Reads a manifest.
 *
 * Header directives are collected wherever they appear and take effect
 * before the first line runs, so a file cannot half-declare itself.
 *
 * @param text - The file's content.
 * @returns What the file says, and the lines to run.
 */
export function manifest_parse(text: string): Manifest {
  const manifest: Manifest = {
    name: null,
    description: null,
    params: [],
    answers: null,
    lines: [],
  };

  const raw: string[] = text.split('\n');
  for (let index = 0; index < raw.length; index++) {
    const line: string = raw[index];
    const trimmed: string = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) continue;

    if (trimmed.startsWith('@')) {
      manifestDirective_apply(trimmed, manifest);
      continue;
    }

    manifest.lines.push({ number: index + 1, text: trimmed });
  }

  return manifest;
}




/**
 * Sleeps between lines, unless the play is cancelled.
 *
 * @param ms - How long to wait.
 * @param signal - The foreground command's abort signal.
 * @returns True when the pause completed.
 */
async function pause_take(ms: number, signal: AbortSignal | undefined): Promise<boolean> {
  if (signal?.aborted === true) return false;
  return await new Promise<boolean>((resolve): void => {
    const onAbort = (): void => { clearTimeout(timer); resolve(false); };
    const timer: ReturnType<typeof setTimeout> = setTimeout((): void => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}


/**
 * Renders one command's words as the kernel would expand them.
 *
 * It expands through the SAME resolver the dispatcher uses, so a dry run
 * cannot disagree with a play; it simply stops before acting. A reference
 * an earlier line may have changed stands as written: the session could
 * answer it, but from the state before the play, which the manifest has
 * since changed.
 *
 * @param text - The command as the manifest holds it.
 * @param passed - What the lines before it could have changed.
 * @returns The command with its references filled in.
 */
async function words_preview(text: string, passed: LinesPassed): Promise<string> {
  const words: ShellWord[] = shellWords_tokenize(text);
  const resolve = async (name: string): Promise<ReferenceValue> => (reference_changedBy(name, passed) ? null : await reference_resolve(name));
  const expanded: ReferenceExpansion = await unresolvedStands_run(
    async (): Promise<ReferenceExpansion> => await shellWords_referencesExpand(words, resolve, true),
  );
  if (!expanded.ok) return text;
  return expanded.words
    .map((word: ShellWord): string => (/\s/.test(word.value) ? `'${word.value}'` : word.value))
    .join(' ');
}

/**
 * Renders a line as the kernel would expand it, without running it.
 *
 * The line is taken apart as the session takes it: a batch at its `;`, and
 * a capture `NAME=$(…)` around the command it holds, which plain words
 * would split through, closing parenthesis and all.
 *
 * @param text - The line as the manifest holds it.
 * @param passed - What the lines before it could have changed.
 * @returns The line with its references filled in.
 */
async function line_preview(text: string, passed: LinesPassed): Promise<string> {
  const JOINERS: Record<ListCommand['when'], string> = { always: '; ', success: ' && ', failure: ' || ' };
  let preview: string = '';
  for (const { command, when } of commandList_parse(text.trim())) {
    const assignment: Assignment | null = assignment_parse(command.trim());
    const part: string = assignment !== null && 'capture' in assignment
      ? `${assignment.name}=$(${await words_preview(assignment.capture, passed)})`
      : await words_preview(command, passed);
    preview += preview === '' ? part : `${JOINERS[when]}${part}`;
  }
  return preview;
}

/**
 * Records the leading verb of each pipeline stage in a command body.
 *
 * @param body - The command or capture body.
 * @param verbs - The verbs seen so far, added to.
 */
function bodyVerbs_note(body: string, verbs: Set<string>): void {
  for (const piece of pipes_parse(body)) {
    const words: string[] = shellWords_tokenize(piece).map((word: ShellWord): string => word.value);
    const verb: string | undefined = words[0] === 'sudo' ? words[1] : words[0];
    if (verb !== undefined) verbs.add(verb);
  }
}

/**
 * Notes what a line could change, for the lines a dry run previews after
 * it: the verb of every command it holds (each side of a pipe, each part of
 * a batch, the command a capture runs) and the variable it assigns.
 *
 * @param text - The line as the manifest holds it.
 * @param verbs - The verbs seen so far, added to.
 * @param assigned - The variables assigned so far, added to.
 */
function linePassed_note(text: string, verbs: Set<string>, assigned: Set<string>): void {
  for (const { command } of commandList_parse(text.trim())) {
    const assignment: Assignment | null = assignment_parse(command.trim());
    if (assignment !== null) assigned.add(assignment.name);
    if (assignment !== null && !('capture' in assignment)) continue;
    const body: string = assignment !== null && 'capture' in assignment ? assignment.capture : command;
    bodyVerbs_note(body, verbs);
  }
}

/** How a play was asked for. */
interface PlayArgs {
  manifest: string | null;
  params: Map<string, string>;
  paceMs: number;
  dryRun: boolean;
  /** Read each line against what is kept, running none. */
  status: boolean;
  /** The script's text, given in place of the file's (with `--status` only): a surface reads the standing of lines it has not written yet. */
  text: string | null;
  parseError: string | null;
}

/**
 * What a `play` line may hold. `--param` repeats and keeps every value, so
 * no parameter is dropped for the one given after it.
 */
const PLAY_GRAMMAR = {
  operands: [
    { name: 'manifest', kind: 'cfsPath', glob: true, summary: "The manifest: read from the session's filesystem first, the engine's disk second" },
  ],
  options: {
    param: { long: 'param', repeat: true, summary: 'Supply a parameter the manifest declares (repeatable)', value: { name: 'NAME=value', kind: 'word' } },
    pace: { long: 'pace', summary: 'Wait between lines, for watching a play at a surface', value: { name: 'duration', kind: 'word' } },
    dryRun: { long: 'dry-run', summary: 'Expand the lines and show them without running any' },
    status: { long: 'status', summary: 'Run nothing: say where each line stands, from what the backend keeps' },
    text: { long: 'text', summary: "With --status: the script's text, read in place of the file's", value: { name: 'script', kind: 'word' } },
    step: { long: 'step', summary: 'Refused: a keypress needs a terminal; at a surface, play with --pace' },
  },
} as const satisfies CommandGrammar;

/** The typed `play` line. */
type PlayArguments = CommandArguments<typeof PLAY_GRAMMAR>;

/**
 * `play <manifest> [--param NAME=value]… [--pace <duration>] [--dry-run] [--status [--text <script>]]`: the declaration.
 *
 * @example
 * ```ts
 * commands_register({ declarations: [playCommand] });
 * ```
 */
export const playCommand = command_declare({
  name: 'play',
  grammar: PLAY_GRAMMAR,
  help: {
    summary: 'Run a manifest: the lines an operator could have typed',
    description: 'Plays a manifest (a script is one): its lines run in order in a scope of their own, each shown as it runs, and the first refused line stops it, non-zero. When it ends, however it ends, the session is back in the directory the play began in, so a manifest that cds into a feed does not leave every surface there. The manifest is read from the session\'s filesystem first and from the engine\'s disk second. --status runs nothing: each line is expanded as a dry run expands it and its verb says, from what the backend keeps and never from the cloud, where it stands (not yet, with what is missing; ready; done; changed, with what changed), one row per line and a count at the end; a verb that keeps nothing reads as a dash. A manifest holds a comment (# …), @name (what this workflow is), @description (one line about it), @param NAME (a parameter it needs) or @param LABEL = draft (one with a default; @param HOST = gives an empty one, for ${HOST:+--host ${HOST}}), @answers C (the variable X=$(play f) holds), and any kernel line, C=$(…) naming what a line made. The variables a line may use (${C.field}, ${cwd} …) are in help variables. See docs/manifest.adoc.',
    category: 'Workflows',
    examples: [
      'play ~/flows/battery.mise',
      'play ~/flows/battery.mise --dry-run',
      'play ~/flows/battery.mise --pace 2s',
      'play ~/flows/battery.mise --param MRN=1234567 --param LABEL=draft',
    ],
  },
  handler: async (args: PlayArguments): Promise<CommandEnvelope> => play_run(playRequest_check(args)),
});

/**
 * Checks what the parse cannot: each `--param` is NAME=value, `--pace` is a
 * duration, `--text` comes with `--status`, and `--step` is refused by name.
 *
 * @param args - The typed `play` line.
 * @returns What was asked for, `parseError` set when it cannot be played.
 */
function playRequest_check(args: PlayArguments): PlayArgs {
  const request: PlayArgs = {
    manifest: args.operands.manifest, params: new Map(), paceMs: 0, dryRun: args.options.dryRun,
    status: args.options.status, text: args.options.text ?? null, parseError: null,
  };
  // A keypress needs a terminal, and the daemon has none. Refusing by
  // name beats pausing forever on a surface that cannot answer.
  if (args.options.step) return { ...request, parseError: '--step needs a terminal; at a surface, play with --pace' };
  for (const pair of args.options.param) {
    const equals: number = pair.indexOf('=');
    if (equals <= 0) return { ...request, parseError: '--param takes NAME=value' };
    request.params.set(pair.slice(0, equals), pair.slice(equals + 1));
  }
  if (args.options.pace !== undefined) {
    // One duration reader for the language: `expect --within` and
    // `play --pace` are the same notion of time, and a second parser
    // beside it is a second set of durations that mean something else.
    const ms: number | null = duration_parse(args.options.pace);
    if (ms === null || ms < 0) return { ...request, parseError: '--pace takes a duration such as 2s' };
    request.paceMs = ms;
  }
  // A text given in place of the file is read, never played: what runs is always a file someone can read after.
  if (request.text !== null && !request.status) return { ...request, parseError: '--text reads a script\'s standing only: with --status' };
  return request;
}

/**
 * Reads `play`'s own words as its declaration parses them, with the checks
 * the parse cannot make: the request a line makes, or why it makes none.
 *
 * @param args - The words after `play`, as literals.
 * @returns What was asked for; `parseError` holds a refusal, the parser's or a check's.
 *
 * @example
 * ```ts
 * (await playArgs_parse(['f.mise', '--param', 'MRN=1'])).params.get('MRN'); // '1'
 * ```
 */
export async function playArgs_parse(args: string[]): Promise<PlayArgs> {
  const parsed: LineParse = await commandLine_parse(playCommand, args.map(shellWord_literal));
  if (!parsed.ok) return { manifest: null, params: new Map(), paceMs: 0, dryRun: false, status: false, text: null, parseError: parsed.refusal };
  return playRequest_check(parsed.args as PlayArguments);
}

/** The word a state is shown as, and its colour. */
function state_show(state: LineState | null): string {
  switch (state) {
    case 'done': return chalk.green('done');
    case 'ready': return chalk.cyan('ready');
    case 'changed': return chalk.yellow('changed');
    case 'not yet': return chalk.gray('not yet');
    default: return chalk.gray('—');
  }
}

/**
 * Merges a line-status provider readout onto a base standing row.
 *
 * @param standing - Initial standing row for the line.
 * @param read - Provider readout, or `null` when the provider declined.
 * @returns The updated standing row.
 */
function standingRead_apply(
  standing: LineStanding,
  read: { /** Line state. */ state: LineState; /** Status detail. */ detail: string; /** Running step path. */ running?: string } | null,
): LineStanding {
  if (read === null) return standing;
  return {
    ...standing,
    state: read.state,
    detail: read.detail,
    ...(read.running === undefined ? {} : { running: read.running }),
  };
}

/**
 * Records a provider error on a standing row.
 *
 * @param standing - Initial standing row for the line.
 * @param error - What the provider threw.
 * @returns The standing row with error detail.
 */
function standingError_apply(standing: LineStanding, error: unknown): LineStanding {
  return { ...standing, detail: error instanceof Error ? error.message : String(error) };
}

/**
 * Formats one standing row for the sink readout.
 *
 * @param standing - The line's standing.
 * @param text - Expanded preview text.
 * @returns One formatted status line.
 */
function lineStanding_format(standing: LineStanding, text: string): string {
  const pad: string = ' '.repeat(Math.max(1, 8 - (standing.state ?? '—').length));
  // A line whose task runs now says so after its state: the state is what the records hold, the run is what is happening to them.
  const running: string = standing.running === undefined ? '' : chalk.yellow(`  ▶ running: ${standing.running} (wait ${standing.running} follows it)`);
  const detail: string = standing.detail !== '' ? chalk.gray(`  ${standing.detail}`) : '';
  return `${state_show(standing.state)}${pad}${chalk.cyan(`▸ ${text}`)}${detail}${running}`;
}

/**
 * Reads where every line of a manifest stands, running none: each line is
 * expanded as a dry run expands it, then its verb's provider on the backend
 * says not yet, ready, done or changed from what it keeps. A verb without a
 * provider has no state to read.
 *
 * @param manifest - The manifest, read.
 * @param name - What it was asked as, for the summary.
 * @param values - Its parameters.
 * @returns The envelope: one row per line, and the model for a surface.
 */
async function manifestStatus_read(manifest: Manifest, name: string, values: Map<string, string>): Promise<CommandEnvelope> {
  const providers: Map<string, LineStatusProvider> = new Map((backendInstalled_get()?.lineStatuses ?? []).map((provider: LineStatusProvider): [string, LineStatusProvider] => [provider.verb, provider]));
  const standings: LineStanding[] = [];
  const verbs: Set<string> = new Set();
  const assigned: Set<string> = new Set();
  let count: number = 0;
  await variableScope_run(values, async (): Promise<void> => {
    for (const line of manifest.lines) {
      const text: string = await line_preview(line.text, { count, verbs, assigned });
      linePassed_note(line.text, verbs, assigned);
      count += 1;
      const words: string[] = shellWords_tokenize(text).map((word: ShellWord): string => word.value);
      const provider: LineStatusProvider | undefined = words[0] === undefined ? undefined : providers.get(words[0]);
      let standing: LineStanding = { number: line.number, text, state: null, detail: '' };
      if (provider !== undefined) {
        try {
          standing = standingRead_apply(standing, await provider.read(words));
        } catch (error: unknown) {
          standing = standingError_apply(standing, error);
        }
      }
      standings.push(standing);
      sink_dataLine(lineStanding_format(standing, text));
    }
  });
  const counted = (state: LineState): number => standings.filter((standing: LineStanding): boolean => standing.state === state).length;
  const summary: string = `play: ${name}: ${counted('done')} done, ${counted('ready')} ready, ${counted('changed')} changed, ${counted('not yet')} not yet, of ${manifest.lines.length} lines`;
  return envelope_ok(`${summary}\n`, { kind: PLAY_STATUS_KIND, data: { manifest: name, lines: standings } });
}

/** Where a play has got: lines run, and where and why it stopped. */
interface PlayProgress {
  /** Lines run (or, in a dry run, shown). */
  ran: number;
  /** The line a refusal or a STOP stopped on. */
  stoppedAt: number | null;
  /** The line the operator answered no at: a choice, answered ok, never an error. */
  declinedAt: number | null;
  /** What the manifest answers with, read before its scope ends with it. */
  answered: Variable | undefined;
}

/** Runs one line as the session runs it: the engine's line path. */
type LineExecute = (line: string) => Promise<CommandEnvelope[]>;

/**
 * Refuses a play: non-zero, the reason in red.
 *
 * @param message - Why.
 * @returns The error envelope.
 */
function playLine_refuse(message: string): CommandEnvelope {
  exitCode_set(1);
  return envelope_error('', undefined, `${chalk.red(message)}\n`);
}

/**
 * The manifest a play names, or why the play is refused before any reading:
 * a line that did not parse, no manifest named, or nesting too deep.
 *
 * @param parsed - What was asked for.
 * @returns The manifest's name, or the refusal.
 */
function playManifest_name(parsed: PlayArgs): string | CommandEnvelope {
  if (parsed.parseError !== null) return playLine_refuse(`play: ${parsed.parseError}`);
  if (parsed.manifest === null) return playLine_refuse('Usage: play <manifest> [--param NAME=value]... [--pace <duration>] [--dry-run] [--status [--text <script>]]');
  if (depth_get() >= NESTING_MAX) return playLine_refuse(`play: ${parsed.manifest} is nested too deep — a manifest may play a manifest, not a chain of them.`);
  return parsed.manifest;
}

/**
 * Settles everything the manifest needs BEFORE the first line runs: a
 * manifest that gets half way and then asks has already changed the
 * session, and the operator cannot un-ask it. A manifest may not take a name
 * the session answers for: shadowing a built-in would make ${gather} mean
 * two things in one language, and a reader of a shared file could not tell
 * which one they were looking at.
 *
 * @param name - The manifest as asked.
 * @param parsed - What was asked for.
 * @param manifest - The manifest, read.
 * @returns Its parameters' values, or the refusal.
 */
function playValues_settle(name: string, parsed: PlayArgs, manifest: Manifest): Map<string, string> | CommandEnvelope {
  const shadowed: ManifestParam[] = manifest.params.filter(
    (param: ManifestParam): boolean => reference_isReserved(param.name),
  );
  if (shadowed.length > 0) {
    return playLine_refuse(`play: ${name} declares ${shadowed.map((param: ManifestParam): string => `@param ${param.name}`).join(', ')}, which the session already answers for.`);
  }

  const values: Map<string, string> = new Map();
  const missing: string[] = [];
  for (const param of manifest.params) {
    const given: string | undefined = parsed.params.get(param.name);
    if (given !== undefined) values.set(param.name, given);
    else if (param.fallback !== undefined) values.set(param.name, param.fallback);
    else missing.push(param.name);
  }
  for (const [key, value] of parsed.params) values.set(key, value);

  if (manifest.answers !== null && !VARIABLE_NAME.test(manifest.answers)) {
    return playLine_refuse(`play: ${name} answers '${manifest.answers}', which is not a variable's name.`);
  }
  if (missing.length > 0) {
    return playLine_refuse(`play: ${manifest.name ?? name} needs ${missing.map((one: string): string => `--param ${one}=…`).join(' ')}`);
  }
  return values;
}

/**
 * Judges a line that has just run: a STOP during it stops the play there, a
 * failure, though a question in it was answered no first; the operator's no
 * to its question stops the play as their choice, never as a refusal; a
 * failed exit status stops it, since a workflow whose first half failed has
 * a second half that is noise.
 *
 * @param name - The manifest as asked.
 * @param line - The line.
 * @param envelopes - What it answered.
 * @returns 'stopped', 'declined', or null to go on.
 */
function lineOutcome_judge(name: string, line: ManifestLine, envelopes: readonly CommandEnvelope[]): 'stopped' | 'declined' | null {
  if (commandCancellation_stopped()) {
    sink_errLine(chalk.yellow(`play: stopped during ${name}:${String(line.number)}; the lines after it did not run`));
    return 'stopped';
  }
  if (envelopes.some((envelope: CommandEnvelope): boolean => envelope.model?.kind === LINE_DECLINED_MODEL_KIND)) {
    sink_dataLine(chalk.gray(`play: stopped at your answer to ${name}:${line.number}; the lines after it did not run`));
    return 'declined';
  }
  if (exitCode_read() !== 0) {
    // The line's own reason, carried onto the stop line: what to do about it is read where the play is said to have stopped.
    const why: string | null = refusalWhy_read(envelopes);
    sink_errLine(chalk.red(`✗ ${name}:${line.number} refused — stopping${why === null ? '.' : `: ${why}`}`));
    return 'stopped';
  }
  return null;
}

/**
 * Why a line that failed was refused, in its own words: the first line the
 * last failing command said on its error stream (or its error stack, or its
 * output when it said nothing else), escapes removed.
 *
 * @param envelopes - What the line answered.
 * @returns The reason, or null when the line gave none.
 *
 * @example
 * ```ts
 * refusalWhy_read([envelope_error('', undefined, 'cluster build: entered as READ\n')]); // 'cluster build: entered as READ'
 * ```
 */
export function refusalWhy_read(envelopes: readonly CommandEnvelope[]): string | null {
  for (const envelope of [...envelopes].reverse()) {
    if (envelope.status !== 'error') continue;
    for (const said of [envelope.renderedErr, envelope.errors?.[0]?.message, envelope.rendered]) {
      const first: string | undefined = ansi_strip(said ?? '').split('\n').map((one: string): string => one.trim()).find((one: string): boolean => one !== '');
      if (first !== undefined) return first;
    }
  }
  return null;
}

/**
 * Plays a manifest's lines in order, inside the play's scopes, and reads
 * what it answers with before the scope ends.
 *
 * @param name - The manifest as asked.
 * @param parsed - What was asked for.
 * @param manifest - The manifest.
 * @param progress - Where the play has got; written as it goes.
 * @param lineExecute - The engine's line path.
 * @param signal - The STOP a pause listens to, when the play is paced.
 * @returns Once the lines are played or the play stopped.
 */
async function playLines_walk(
  name: string,
  parsed: PlayArgs,
  manifest: Manifest,
  progress: PlayProgress,
  lineExecute: LineExecute,
  signal: AbortSignal | undefined,
): Promise<void> {
  // What the lines a dry run passed over could have changed.
  const passedVerbs: Set<string> = new Set();
  const passedAssigned: Set<string> = new Set();
  for (const line of manifest.lines) {
    // A STOP taken before the line (while the manifest was read, or between lines) starts no line,
    // nor previews one.
    if (commandCancellation_stopped()) {
      sink_errLine(chalk.yellow(`play: stopped before ${name}:${String(line.number)}; it and the lines after it did not run`));
      progress.stoppedAt = line.number;
      break;
    }

    // A dry run shows what WOULD run, expanded by the kernel's own
    // expander rather than a second one living here: a reference nothing
    // can answer yet stands as written, since nothing has run to give it
    // a value, and so does one an earlier line may have changed (#1241).
    if (parsed.dryRun) {
      sink_dataLine(chalk.cyan(`▸ ${await line_preview(line.text, { count: progress.ran, verbs: passedVerbs, assigned: passedAssigned })}`));
      linePassed_note(line.text, passedVerbs, passedAssigned);
      progress.ran += 1;
      continue;
    }

    // The line is SHOWN as written, then handed to the session, which
    // resolves its references the way it resolves every other line's.
    sink_dataLine(chalk.cyan(`▸ ${line.text}`));

    // A line failed when its exit status says so: a refusal sets it, and
    // `a || b` ends with `b`'s. The status is cleared before each line, so
    // one an earlier command left set (before the play, or by a line that
    // passed) is never this line's.
    exitCode_set(0);
    const envelopes: CommandEnvelope[] = await lineExecute(line.text);
    progress.ran += 1;
    const verdict: 'stopped' | 'declined' | null = lineOutcome_judge(name, line, envelopes);
    if (verdict === 'declined') {
      progress.declinedAt = line.number;
      break;
    }
    if (verdict === 'stopped') {
      progress.stoppedAt = line.number;
      break;
    }

    if (parsed.paceMs > 0 && !await pause_take(parsed.paceMs, signal)) {
      sink_dataLine(chalk.yellow(`play: stopped at ${name}:${line.number}`));
      progress.stoppedAt = line.number;
      break;
    }
  }
  if (manifest.answers !== null) progress.answered = variable_get(manifest.answers);
}

/**
 * Builds the error envelope for a play that stopped on a refusal or cancellation.
 *
 * @param name - The manifest as asked.
 * @param manifest - The manifest.
 * @param ran - Number of lines run.
 * @param stoppedAt - Line number where the play stopped.
 * @param took - Formatted elapsed duration.
 * @returns The error envelope.
 */
function stoppedOutcome_answer(
  name: string,
  manifest: Manifest,
  ran: number,
  stoppedAt: number,
  took: string,
): CommandEnvelope {
  exitCode_set(1);
  // With no line to name (a manifest of none), the play says it stopped before any command ran.
  const where: string = manifest.lines.length === 0
    ? 'stopped before any command ran'
    : `stopped at line ${String(stoppedAt)} after ${String(ran)} of ${String(manifest.lines.length)} lines`;
  return envelope_error('', undefined, `${chalk.red(`play: ${name} ${where} (${took})`)}\n`);
}

/**
 * Builds the completion envelope for a manifest that declares `@answers`.
 *
 * @param name - The manifest as asked.
 * @param what - Verb phrase (`played` or `would play`).
 * @param ran - Number of lines run.
 * @param took - Formatted elapsed duration.
 * @param answerName - Declared `@answers` variable name.
 * @param answered - Variable captured before scope teardown.
 * @returns The envelope carrying the answered variable's model, or an error if unset.
 */
function answeredOutcome_answer(
  name: string,
  what: string,
  ran: number,
  took: string,
  answerName: string,
  answered: Variable | undefined,
): CommandEnvelope {
  if (answered === undefined) {
    exitCode_set(1);
    return envelope_error('', undefined, `${chalk.red(`play: ${name} answers ${answerName}, and ${answerName} was never set`)}\n`);
  }
  return envelope_ok(
    `${chalk.green(`play: ${what} ${ran} line${ran === 1 ? '' : 's'} of ${name} (${took}), answering ${answerName}`)}\n`,
    { kind: answered.answer.kind, data: answered.answer.data },
  );
}

/**
 * What a play says once its lines are done: a STOP no line saw still stops
 * it; a play that ran through leaves the session's status as it found it;
 * a declined line is an ok, a stopped one a failure; a manifest that
 * declares its answer hands back that variable's model.
 *
 * @param name - The manifest as asked.
 * @param parsed - What was asked for.
 * @param manifest - The manifest.
 * @param progress - Where the play got.
 * @param started - When it began.
 * @param exitBeforePlay - The session's status before it.
 * @returns The play's envelope.
 */
function playOutcome_answer(
  name: string,
  parsed: PlayArgs,
  manifest: Manifest,
  progress: PlayProgress,
  started: number,
  exitBeforePlay: number,
): CommandEnvelope {
  // A STOP no line saw (a manifest with no lines, a dry run's last preview, the place being given back)
  // still stops the play, before it is said to have run.
  if (progress.stoppedAt === null && progress.declinedAt === null && commandCancellation_stopped()) {
    sink_errLine(chalk.yellow(`play: stopped during ${name}`));
    progress.stoppedAt = manifest.lines.at(-1)?.number ?? 0;
  }
  const { ran, stoppedAt, declinedAt, answered } = progress;

  // A play that ran through leaves the session's status as it found it.
  if (stoppedAt === null) exitCode_set(exitBeforePlay);

  const outcome: PlayOutcome = {
    manifest: name,
    ran,
    total: manifest.lines.length,
    stoppedAt,
    elapsedMs: Date.now() - started,
  };
  const model = { kind: PLAY_MODEL_KIND, data: outcome };
  const took: string = `${Math.round(outcome.elapsedMs / 1000)}s`;

  if (declinedAt !== null) {
    exitCode_set(exitBeforePlay);
    return envelope_ok(`${chalk.gray(`play: ${name} stopped at your answer to line ${declinedAt}, after ${ran} of ${manifest.lines.length} lines (${took})`)}\n`, { kind: LINE_DECLINED_MODEL_KIND, data: { manifest: name, line: declinedAt } });
  }
  if (stoppedAt !== null) {
    return stoppedOutcome_answer(name, manifest, ran, stoppedAt, took);
  }

  const what: string = parsed.dryRun ? 'would play' : 'played';
  if (parsed.dryRun && manifest.answers !== null) sink_dataLine(chalk.cyan(`▸ @answers ${manifest.answers}`));
  // A manifest that declares its answer hands back that variable's model,
  // so `X=$(play f)` holds what the flow made, as a verb's capture would.
  if (!parsed.dryRun && manifest.answers !== null) {
    return answeredOutcome_answer(name, what, ran, took, manifest.answers, answered);
  }
  return envelope_ok(`${chalk.green(`play: ${what} ${ran} line${ran === 1 ? '' : 's'} of ${name} (${took})`)}\n`, model);
}

/**
 * Prints the manifest's `@name` and `@description` banner lines when present.
 *
 * @param manifest - The parsed manifest.
 */
function manifestHeader_print(manifest: Manifest): void {
  if (manifest.name !== null) sink_dataLine(chalk.bold(manifest.name));
  if (manifest.description !== null) sink_dataLine(chalk.gray(manifest.description));
}

/**
 * Enables command cancellation for a paced play and returns its abort signal.
 *
 * @param paceMs - Milliseconds between lines.
 * @returns The abort signal when paced, else `undefined`.
 */
function paceCancellation_enable(paceMs: number): AbortSignal | undefined {
  if (paceMs <= 0) return undefined;
  commandCancellation_enable();
  return commandCancellation_signalGet();
}

/**
 * Plays a manifest as asked: reads it, settles its parameters before any
 * line runs, then runs (or, with `--status`, reads) its lines in order.
 *
 * @param parsed - What was asked for.
 * @returns An envelope carrying what the play did, or the refusal that stopped it.
 */
async function play_run(parsed: PlayArgs): Promise<CommandEnvelope> {
  const name: string | CommandEnvelope = playManifest_name(parsed);
  if (typeof name !== 'string') return name;

  const source: ManifestRead = parsed.text !== null ? { ok: true, value: { text: parsed.text, from: name } } : await manifestText_read(name);
  if (!source.ok) return playLine_refuse(`play: ${source.reason}`);

  const manifest: Manifest = manifest_parse(source.value.text);
  const values: Map<string, string> | CommandEnvelope = playValues_settle(name, parsed, manifest);
  if (!(values instanceof Map)) return values;

  manifestHeader_print(manifest);

  // A status reads every line against what is kept and runs none: the
  // script screen colours its rail from this, and chell reads it as text.
  if (parsed.status) return await manifestStatus_read(manifest, name, values);

  const started: number = Date.now();
  const signal: AbortSignal | undefined = paceCancellation_enable(parsed.paceMs);

  const { line_execute } = await import('../../core/engine.js');
  const progress: PlayProgress = { ran: 0, stoppedAt: null, declinedAt: null, answered: undefined };
  const exitBeforePlay: number = exitCode_read();
  // Where the play began. A manifest that `cd`s into a feed must not leave a
  // shared session there: every surface on it stands where the play put
  // it. The place is given back however the play ends (#1264).
  const cwdBefore: string = await session.getCWD();
  // What a play runs is already written down in the file it is playing: a
  // recording that captured it too would hold every line twice.
  // The depth and the mute are this play's and its lines': a line another
  // surface runs meanwhile is neither nested nor muted.
  try {
    await depthScope.run(depth_get() + 1, (): Promise<void> => recorderMuted_run((): Promise<void> => variableScope_run(values, (): Promise<void> =>
      playLines_walk(name, parsed, manifest, progress, line_execute, signal))));
  } finally {
    // A place that cannot be given back (removed during the play) is said,
    // never thrown: the play's own result is what the operator asked for.
    if (!parsed.dryRun && await session.getCWD() !== cwdBefore) {
      try {
        await session.setCWD(cwdBefore);
      } catch (error: unknown) {
        sink_errLine(chalk.yellow(`play: could not go back to ${cwdBefore} (${error instanceof Error ? error.message : String(error)}); the session stays in ${await session.getCWD()}`));
      }
    }
  }
  return playOutcome_answer(name, parsed, manifest, progress, started, exitBeforePlay);
}
