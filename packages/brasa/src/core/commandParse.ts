/**
 * @file Parses a declared command's line against its grammar, and runs it.
 *
 * The words reach here with references already expanded. Then, in order:
 * 1. The line's shape is parsed, GNU `getopt_long` for every command: `-f`,
 *    bundled short switches (`-rf`), `--force`; `--name x` and `--name=x`;
 *    `--` ends the options; options may stand anywhere among the operands;
 *    a word like `-3` is an operand when an operand of the line is numeric,
 *    or the value of the option that says `numeral` (`head -3`); a value
 *    that may be left out (`--highlight[=lang]`) is only in its own word;
 *    a value option that `asks`, given no value, is a question (null).
 *    Subcommand words and option names are literal and never globbed.
 * 2. Operands expand by kind: only a path operand that declares `glob` has
 *    its wildcards matched.
 * 3. Values are checked by kind.
 * A line that fails a step is refused in plain words, with the usage, before
 * the handler runs.
 *
 * Key components:
 * - commandLine_parse: a line's words to the typed object a handler reads.
 * - declaredCommand_run: parses and runs, refusing a bad line.
 * - declaredHandler_make: the registry's handler for a declared command.
 *
 * Typical usage:
 * ```ts
 * const parsed: LineParse = await commandLine_parse(lsCommand, shellWords_tokenize('-l docs'));
 * const envelope: CommandEnvelope = await declaredCommand_run(lsCommand, ['-l', 'docs']);
 * ```
 *
 * Dependencies: the argument kinds (each a value check and a pathname
 * expansion), the usage renderer, and the shell words' quoting.
 *
 * @module
 */
import chalk from 'chalk';
import { envelope_error, type CommandEnvelope } from '@fnndsc/menu';

import type { ShellArguments, ShellWord } from '../lib/parser.js';
import { argumentKind_get, argumentWord_check, type ArgumentCheck, type ArgumentExpansion, type ArgumentKind } from './argumentKinds.js';
import type {
  ArgumentGrammar, CommandArguments, CommandDeclaration, CommandGrammar, FamilyValue, OperandGrammar, OptionGrammar, OptionsGrammar, SubcommandGrammar,
} from './commandDeclaration.js';
import { commandUsage_render } from './commandUsage.js';
import { exitCode_set } from './handlerRun.js';
import { unavailable_answer, type Unavailable } from './unavailable.js';
import { yesAnswer_run } from './yesAnswer.js';

/** A word that reads as a negative number. */
const NEGATIVE_NUMBER: RegExp = /^-\d+(?:\.\d+)?$/;

/** A dash and digits: an option that says `numeral` with that value (`head -5`). */
const DASH_DIGITS: RegExp = /^-\d+$/;

/** What parsing a line came to: the handler's argument, or the refusal. */
export type LineParse =
  | { readonly ok: true; readonly args: ParsedArguments }
  | { readonly ok: false; readonly refusal: string };

/** The handler's argument, before the grammar's types are put on it. */
export interface ParsedArguments {
  /** The subcommand, or null for none. */
  readonly subcommand: string | null;
  /** The operands, by name. */
  readonly operands: Record<string, unknown>;
  /** The options, by property. */
  readonly options: Record<string, unknown>;
  /** For each operand that globs, whether its words came from pathname expansion. */
  readonly expanded: Record<string, boolean>;
}

/** An option in reach on a line: its property and its grammar. */
interface OptionEntry {
  /** The property the handler reads. */
  readonly key: string;
  /** Its grammar. */
  readonly option: OptionGrammar;
}

/** Every option of a family a line gave, in order. */
interface FamilyHeld {
  /** The names and values given. */
  readonly given: FamilyValue[];
}

/** What a line gave an option: a switch's `true`, a value option's words, null when one that asks was given none, or a family's options. */
type OptionHeld = true | string[] | null | FamilyHeld;

/** The line's shape: the subcommand, the options' words, and the operands' words. */
interface LineShape {
  /** The subcommand, or null. */
  readonly subcommand: string | null;
  /** Each option given: a switch's `true`, a value option's words in order, or null for one that asks. */
  readonly options: Map<string, OptionHeld>;
  /** The words that are operands, in order. */
  readonly operands: ShellWord[];
}

/** A refusal raised while a line is parsed: its words, after `<command>: `. */
class LineRefusal extends Error {
  /** The subcommand the line chose by then, for the usage that follows. */
  public readonly subcommand: string | null;

  /**
   * @param message - What was wrong.
   * @param subcommand - The subcommand chosen, if one was.
   */
  constructor(message: string, subcommand: string | null) {
    super(message);
    this.subcommand = subcommand;
  }
}

/**
 * The options in reach once a subcommand is chosen, or none is: its own (the
 * bare command's for none), then the command's.
 *
 * @param grammar - The command's grammar.
 * @param subcommand - The subcommand's grammar, or null for the bare command.
 * @returns The options.
 */
function optionEntries_list(grammar: CommandGrammar, subcommand: SubcommandGrammar | null): OptionEntry[] {
  const own: OptionsGrammar = subcommand === null ? (grammar.bare?.options ?? {}) : (subcommand.options ?? {});
  const command: OptionsGrammar = grammar.options ?? {};
  return [...Object.entries(own), ...Object.entries(command)]
    .map(([key, option]: [string, OptionGrammar]): OptionEntry => ({ key, option }));
}

/**
 * Whether any operand in reach is numeric, so a negative number is one.
 *
 * @param operands - The operands.
 * @returns True when one is.
 */
function operands_takeNumbers(operands: readonly OperandGrammar[]): boolean {
  return operands.some((operand: OperandGrammar): boolean => argumentKind_get(operand.kind)?.numeric === true);
}

/**
 * Records one option's value: a switch is set; a value is kept with any before it.
 *
 * @param options - The options so far.
 * @param entry - The option.
 * @param value - Its value, or null for a switch.
 */
function option_record(options: Map<string, OptionHeld>, entry: OptionEntry, value: string | null): void {
  if (value === null) {
    options.set(entry.key, true);
    return;
  }
  const held: OptionHeld | undefined = options.get(entry.key);
  options.set(entry.key, [...(Array.isArray(held) ? held : []), value]);
}

/**
 * Whether a value option stands with no value: nothing follows it, or, for
 * one that asks, another option does.
 *
 * @param option - The option.
 * @param next - The word after it, if any.
 * @returns True when it has no value.
 */
function value_isAbsent(option: OptionGrammar, next: ShellWord | undefined): boolean {
  if (next === undefined) return true;
  return option.asks === true && next.value.startsWith('-') && next.value.length > 1;
}

/** Where a parse stands as it walks the words. */
interface ShapeWalk {
  /** The subcommand chosen, or null. */
  subcommand: string | null;
  /** Its grammar, or null. */
  scope: SubcommandGrammar | null;
  /** The options in reach. */
  entries: OptionEntry[];
  /** Whether `--` has ended the options. */
  optionsEnded: boolean;
}

/**
 * Reads one long option word, `--name` or `--name=value`, taking its value
 * from the next word when it wants one.
 *
 * @param words - The line's words.
 * @param at - Where the option stands.
 * @param walk - Where the parse stands.
 * @param options - The options so far.
 * @returns Where the next word stands.
 * @throws {LineRefusal} For an unknown option, a missing value, or a value given to a switch.
 */
function longOption_read(words: readonly ShellWord[], at: number, walk: ShapeWalk, options: Map<string, OptionHeld>): number {
  const text: string = (words[at] as ShellWord).value.slice(2);
  const equals: number = text.indexOf('=');
  const name: string = equals === -1 ? text : text.slice(0, equals);
  const inline: string | null = equals === -1 ? null : text.slice(equals + 1);
  const entry: OptionEntry | undefined = walk.entries.find((one: OptionEntry): boolean => one.option.family === undefined && one.option.long === name);
  if (entry === undefined) {
    const family: OptionEntry | undefined = walk.entries.find((one: OptionEntry): boolean => one.option.family?.pattern.test(name) === true);
    if (family === undefined) throw new LineRefusal(`unrecognized option '--${name}'`, walk.subcommand);
    return familyOption_read(words, at, family, name, inline, options);
  }
  if (entry.option.value === undefined) {
    if (inline !== null) throw new LineRefusal(`option '--${name}' takes no value`, walk.subcommand);
    option_record(options, entry, null);
    return at + 1;
  }
  if (inline !== null || entry.option.value.optional === true) {
    // An optional value is only ever in the option's own word.
    option_record(options, entry, inline ?? '');
    return at + 1;
  }
  const next: ShellWord | undefined = words[at + 1];
  if (value_isAbsent(entry.option, next)) {
    if (entry.option.asks !== true) throw new LineRefusal(`option '--${name}' wants a value (<${entry.option.value.name}>)`, walk.subcommand);
    options.set(entry.key, null);
    return at + 1;
  }
  option_record(options, entry, (next as ShellWord).value);
  return at + 2;
}

/**
 * Reads one option of a family: its value in the same word after `=`, else
 * the next word unless that is a long option, else `true` (a switch, as
 * CUBE writes one).
 *
 * @param words - The line's words.
 * @param at - Where the option stands.
 * @param entry - The family.
 * @param name - The name typed, without the dashes.
 * @param inline - The value after `=`, or null.
 * @param options - The options so far.
 * @returns Where the next word stands.
 */
function familyOption_read(words: readonly ShellWord[], at: number, entry: OptionEntry, name: string, inline: string | null, options: Map<string, OptionHeld>): number {
  const held: OptionHeld | undefined = options.get(entry.key);
  const given: FamilyValue[] = held !== undefined && held !== null && held !== true && !Array.isArray(held) ? held.given : [];
  const next: ShellWord | undefined = words[at + 1];
  const takesNext: boolean = inline === null && next !== undefined && (!next.value.startsWith('--') || NEGATIVE_NUMBER.test(next.value));
  options.set(entry.key, { given: [...given, { name, value: inline ?? (takesNext ? (next as ShellWord).value : true) }] });
  return takesNext ? at + 2 : at + 1;
}

/**
 * Reads one word of short options, `-l` or bundled `-rf`; an option that
 * takes a value takes the rest of the word, or the next word.
 *
 * @param words - The line's words.
 * @param at - Where the word stands.
 * @param walk - Where the parse stands.
 * @param options - The options so far.
 * @returns Where the next word stands.
 * @throws {LineRefusal} For an unknown option or a missing value.
 */
function shortOptions_read(words: readonly ShellWord[], at: number, walk: ShapeWalk, options: Map<string, OptionHeld>): number {
  const text: string = (words[at] as ShellWord).value;
  for (let index: number = 1; index < text.length; index += 1) {
    const letter: string = text[index] as string;
    const entry: OptionEntry | undefined = walk.entries.find((one: OptionEntry): boolean => one.option.short === letter);
    if (entry === undefined) throw new LineRefusal(`invalid option -- '${letter}'`, walk.subcommand);
    if (entry.option.value === undefined) {
      option_record(options, entry, null);
      continue;
    }
    const rest: string = text.slice(index + 1);
    if (rest !== '' || entry.option.value.optional === true) {
      option_record(options, entry, rest);
      return at + 1;
    }
    const next: ShellWord | undefined = words[at + 1];
    if (value_isAbsent(entry.option, next)) {
      if (entry.option.asks !== true) throw new LineRefusal(`option '-${letter}' wants a value (<${entry.option.value.name}>)`, walk.subcommand);
      options.set(entry.key, null);
      return at + 1;
    }
    option_record(options, entry, (next as ShellWord).value);
    return at + 2;
  }
  return at + 1;
}

/**
 * Verifies that every option already given before a subcommand is supported by that subcommand.
 *
 * @param subcommandName - The chosen subcommand word.
 * @param entries - The option entries valid under the subcommand.
 * @param walkEntries - The option entries that were in reach before the subcommand.
 * @param options - The options already recorded on the line.
 * @throws {LineRefusal} When a previously given option is not taken by the subcommand.
 */
function priorOptionsForSubcommand_check(
  subcommandName: string,
  entries: readonly OptionEntry[],
  walkEntries: readonly OptionEntry[],
  options: Map<string, OptionHeld>,
): void {
  const allowedKeys: Set<string> = new Set(entries.map((entry: OptionEntry): string => entry.key));
  const priorByKey: Map<string, OptionGrammar> = new Map(walkEntries.map((entry: OptionEntry): [string, OptionGrammar] => [entry.key, entry.option]));
  for (const key of options.keys()) {
    if (allowedKeys.has(key)) continue;
    const given: OptionGrammar | undefined = priorByKey.get(key);
    const name: string = given?.long !== undefined ? `--${given.long}` : `-${given?.short ?? key}`;
    throw new LineRefusal(`option '${name}' is not one ${subcommandName} takes`, subcommandName);
  }
}

/**
 * Takes a word that is not an option: the subcommand, when the line has
 * none yet and the grammar has them; otherwise an operand.
 *
 * @param grammar - The command's grammar.
 * @param word - The word.
 * @param walk - Where the parse stands.
 * @param operands - The operands so far.
 * @param options - The options so far, which a chosen subcommand must take.
 * @throws {LineRefusal} For a word that names no subcommand of a command that takes no bare operand, or a subcommand that does not take an option given before it.
 */
function plainWord_take(grammar: CommandGrammar, word: ShellWord, walk: ShapeWalk, operands: ShellWord[], options: Map<string, OptionHeld>): void {
  const subcommands: Readonly<Record<string, SubcommandGrammar>> | undefined = grammar.subcommands;
  if (subcommands !== undefined && walk.subcommand === null && operands.length === 0 && !walk.optionsEnded) {
    const chosen: SubcommandGrammar | undefined = Object.hasOwn(subcommands, word.value) ? subcommands[word.value] : undefined;
    if (chosen !== undefined) {
      const entries: OptionEntry[] = optionEntries_list(grammar, chosen);
      // An option the bare command takes, given before a subcommand that does not take it, is refused, not dropped.
      priorOptionsForSubcommand_check(word.value, entries, walk.entries, options);
      walk.subcommand = word.value;
      walk.scope = chosen;
      walk.entries = entries;
      return;
    }
    if ((grammar.operands ?? []).length === 0) {
      throw new LineRefusal(`unknown subcommand '${word.value}' (${Object.keys(subcommands).join(', ')})`, null);
    }
  }
  operands.push(word);
}

/**
 * Finds the numeral option (`-5` as `-n 5`) in `entries` when `text` is a dash-digits token.
 *
 * @param text - The word text.
 * @param entries - The option entries in reach.
 * @returns The numeral `OptionEntry`, or undefined when `text` is not a numeral option.
 */
function numeralOption_find(text: string, entries: readonly OptionEntry[]): OptionEntry | undefined {
  if (!DASH_DIGITS.test(text)) return undefined;
  return entries.find((entry: OptionEntry): boolean => entry.option.numeral === true);
}

/**
 * Checks whether `text` should be read as a short-option cluster rather than a negative number or plain operand.
 *
 * @param text - The word text.
 * @param reach - The operands currently in reach.
 * @returns True when `text` starts with `-` and is not a numeric operand.
 */
function word_isShortOption(text: string, reach: readonly OperandGrammar[]): boolean {
  return text.startsWith('-') && text.length > 1 && !(NEGATIVE_NUMBER.test(text) && operands_takeNumbers(reach));
}

/**
 * Checks whether a command grammar requires a subcommand when none was chosen on the line.
 *
 * @param grammar - The command's grammar.
 * @param subcommand - The chosen subcommand, or null.
 * @returns True when the line is missing a required subcommand.
 */
function subcommand_isMissing(grammar: CommandGrammar, subcommand: string | null): boolean {
  return grammar.subcommands !== undefined && subcommand === null && grammar.bare === undefined && (grammar.operands ?? []).length === 0;
}

/**
 * Parses a line's shape: which subcommand, which options with which values,
 * and which words are operands.
 *
 * @param grammar - The command's grammar.
 * @param words - The words after the command.
 * @returns The shape.
 * @throws {LineRefusal} For an unknown option, a missing value, or an unknown subcommand.
 */
function lineShape_parse(grammar: CommandGrammar, words: readonly ShellWord[]): LineShape {
  const walk: ShapeWalk = { subcommand: null, scope: null, entries: optionEntries_list(grammar, null), optionsEnded: false };
  const options: Map<string, OptionHeld> = new Map();
  const operands: ShellWord[] = [];
  let at: number = 0;
  while (at < words.length) {
    const word: ShellWord = words[at] as ShellWord;
    const text: string = word.value;
    const reach: readonly OperandGrammar[] = walk.scope?.operands ?? grammar.operands ?? [];
    const numeral: OptionEntry | undefined = walk.optionsEnded ? undefined : numeralOption_find(text, walk.entries);
    if (walk.optionsEnded) {
      plainWord_take(grammar, word, walk, operands, options);
      at += 1;
    } else if (text === '--') {
      walk.optionsEnded = true;
      at += 1;
    } else if (text.startsWith('--')) {
      at = longOption_read(words, at, walk, options);
    } else if (numeral !== undefined) {
      option_record(options, numeral, text.slice(1));
      at += 1;
    } else if (word_isShortOption(text, reach)) {
      at = shortOptions_read(words, at, walk, options);
    } else {
      plainWord_take(grammar, word, walk, operands, options);
      at += 1;
    }
  }
  if (subcommand_isMissing(grammar, walk.subcommand)) {
    throw new LineRefusal(`missing subcommand (${Object.keys(grammar.subcommands as Record<string, SubcommandGrammar>).join(', ')})`, null);
  }
  return { subcommand: walk.subcommand, options, operands };
}

/**
 * Hands the operand words to the operands, in order: each required operand
 * one word, each optional one a word while words are left over, and the one
 * that repeats every word left after that.
 *
 * @param operands - The operands, in order.
 * @param words - The operand words.
 * @param subcommand - The subcommand, for a refusal.
 * @returns Each operand's words, by name.
 * @throws {LineRefusal} For too few words, or too many.
 */
function operandWords_assign(operands: readonly OperandGrammar[], words: readonly ShellWord[], subcommand: string | null): Map<string, ShellWord[]> {
  const required: number = operands.filter((operand: OperandGrammar): boolean => operand.optional !== true).length;
  if (words.length < required) {
    const missing: OperandGrammar | undefined = operands.filter((operand: OperandGrammar): boolean => operand.optional !== true)[words.length];
    throw new LineRefusal(`missing operand <${missing?.name ?? 'operand'}>`, subcommand);
  }
  let spare: number = words.length - required;
  let at: number = 0;
  const assigned: Map<string, ShellWord[]> = new Map();
  for (const operand of operands) {
    let take: number = operand.optional === true ? 0 : 1;
    if (operand.repeat === true) {
      take += spare;
      spare = 0;
    } else if (operand.optional === true && spare > 0) {
      take = 1;
      spare -= 1;
    }
    assigned.set(operand.name, words.slice(at, at + take));
    at += take;
  }
  const extra: ShellWord | undefined = words[at];
  if (extra !== undefined) throw new LineRefusal(`unexpected operand '${extra.value}'`, subcommand);
  return assigned;
}

/**
 * Expands one operand's words by its kind: a path operand that declares
 * `glob` has its wildcards matched; every other word stands as written.
 *
 * @param operand - The operand.
 * @param words - Its words.
 * @param subcommand - The subcommand, for a refusal.
 * @returns Its words after expansion, and whether any came from it.
 * @throws {LineRefusal} When the expansion fails, or gives one-word operand several words.
 */
async function operandWords_expand(operand: OperandGrammar, words: ShellWord[], subcommand: string | null): Promise<{ words: ShellWord[]; expanded: boolean }> {
  const kind: ArgumentKind | null = argumentKind_get(operand.kind);
  if (operand.glob !== true || kind?.words_expand === undefined || !words.some((word: ShellWord): boolean => word.pathnameExpansion)) {
    return { words, expanded: false };
  }
  const result: ArgumentExpansion = await kind.words_expand(words);
  if (!result.ok) throw new LineRefusal(result.reason, subcommand);
  if (operand.repeat !== true && result.words.length > 1) {
    throw new LineRefusal(`<${operand.name}> takes one path; '${words[0]?.value ?? ''}' matches ${result.words.length}`, subcommand);
  }
  return { words: result.words, expanded: result.words.some((word: ShellWord): boolean => word.pathnameExpanded) };
}

/**
 * Checks one word against its argument, refusing it in the line's words.
 *
 * @param argument - The argument.
 * @param word - The word.
 * @param where - The argument as the refusal names it (`<path>`, `'--sort'`).
 * @param subcommand - The subcommand, for a refusal.
 * @returns The value.
 * @throws {LineRefusal} When the word is not one of the kind.
 */
function word_check(argument: ArgumentGrammar, word: string, where: string, subcommand: string | null): unknown {
  const checked: ArgumentCheck = argumentWord_check(argument, word);
  if (!checked.ok) throw new LineRefusal(`invalid argument '${word}' for ${where} (${checked.reason})`, subcommand);
  return checked.value;
}

/**
 * Validates and resolves the held value(s) for a single option entry.
 *
 * @param option - The option grammar.
 * @param held - The raw value(s) recorded during line shape parsing.
 * @param subcommand - The active subcommand, for refusal messages.
 * @returns The checked option value.
 * @throws {LineRefusal} When a value fails its argument kind check.
 */
function optionEntryValue_resolve(option: OptionGrammar, held: OptionHeld | undefined, subcommand: string | null): unknown {
  if (option.family !== undefined) {
    return held !== undefined && held !== null && held !== true && !Array.isArray(held) ? held.given : [];
  }
  if (option.value === undefined) return held === true;
  if (held === null) return option.repeat === true ? [] : null;
  const where: string = option.long !== undefined ? `'--${option.long}'` : `'-${option.short ?? ''}'`;
  const words: string[] = Array.isArray(held) ? held : [];
  const checked: unknown[] = words.map((word: string): unknown => word_check(option.value as ArgumentGrammar, word, where, subcommand));
  return option.repeat === true ? checked : checked.at(-1);
}

/**
 * The options' values, checked: a switch true or false, a value option its
 * last value (or every value when it repeats), absent as undefined (or none).
 *
 * @param entries - The options in reach.
 * @param given - What the line gave.
 * @param subcommand - The subcommand, for a refusal.
 * @returns The values, by property.
 * @throws {LineRefusal} For a value not of its kind.
 */
function optionValues_check(entries: readonly OptionEntry[], given: Map<string, OptionHeld>, subcommand: string | null): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const { key, option } of entries) {
    values[key] = optionEntryValue_resolve(option, given.get(key), subcommand);
  }
  return values;
}

/**
 * The operands a line of this shape takes: its subcommand's, or the
 * command's. One that stands only without an option is gone when the option
 * is given.
 *
 * @param grammar - The command's grammar.
 * @param shape - The line's shape.
 * @returns The operands, in order.
 */
function operandsInReach_list(grammar: CommandGrammar, shape: LineShape): readonly OperandGrammar[] {
  const scope: SubcommandGrammar | null = shape.subcommand === null ? null : (grammar.subcommands?.[shape.subcommand] ?? null);
  return (scope !== null ? (scope.operands ?? []) : (grammar.operands ?? []))
    .filter((operand: OperandGrammar): boolean => operand.unless === undefined || !shape.options.has(operand.unless));
}

/**
 * Says what is wrong with a line, and how it is used.
 *
 * @param declaration - The command.
 * @param words - The line's words, which an option may withhold.
 * @param error - What the parse refused.
 * @returns The refusal (`ls: unrecognized option '--x'; usage: …`).
 */
function refusal_say(declaration: CommandDeclaration, words: readonly ShellWord[], error: LineRefusal): string {
  const where: string = error.subcommand === null ? declaration.name : `${declaration.name}: ${error.subcommand}`;
  const said: string = lineWithholds_find(declaration.grammar, words) ?? error.message;
  return `${where}: ${said}; usage: ${commandUsage_render(declaration, error.subcommand)}`;
}

/**
 * Parses a declared command's line into the object its handler reads.
 *
 * @param declaration - The command.
 * @param words - The words after the command, references expanded, quoting kept.
 * @returns The handler's argument, or the refusal (`ls: unrecognized option '--x'; usage: …`).
 *
 * @example
 * ```ts
 * const parsed: LineParse = await commandLine_parse(lsCommand, [shellWord_literal('-l')]);
 * if (parsed.ok) parsed.args.options['long']; // true
 * ```
 */
export async function commandLine_parse(declaration: CommandDeclaration, words: readonly ShellWord[]): Promise<LineParse> {
  const grammar: CommandGrammar = declaration.grammar;
  try {
    const shape: LineShape = lineShape_parse(grammar, words);
    const scope: SubcommandGrammar | null = shape.subcommand === null ? null : (grammar.subcommands?.[shape.subcommand] ?? null);
    const operandGrammars: readonly OperandGrammar[] = operandsInReach_list(grammar, shape);
    const assigned: Map<string, ShellWord[]> = operandWords_assign(operandGrammars, shape.operands, shape.subcommand);
    const operands: Record<string, unknown> = {};
    const expanded: Record<string, boolean> = {};
    for (const operand of operandGrammars) {
      const own: { words: ShellWord[]; expanded: boolean } = await operandWords_expand(operand, assigned.get(operand.name) ?? [], shape.subcommand);
      if (operand.glob === true) expanded[operand.name] = own.expanded;
      const values: unknown[] = own.words.map((word: ShellWord): unknown => word_check(operand, word.value, `<${operand.name}>`, shape.subcommand));
      operands[operand.name] = operand.repeat === true ? values : values[0];
    }
    const options: Record<string, unknown> = optionValues_check(optionEntries_list(grammar, scope), shape.options, shape.subcommand);
    return { ok: true, args: { subcommand: shape.subcommand, operands, options, expanded } };
  } catch (error: unknown) {
    if (!(error instanceof LineRefusal)) throw error;
    return { ok: false, refusal: refusal_say(declaration, words, error) };
  }
}

/**
 * Whether a line gives an option that withholds its words, and if so the
 * refusal said in their place.
 *
 * @param grammar - The command's grammar.
 * @param words - The line's words.
 * @returns The refusal's words, quoting nothing of the line; null when no such option is given.
 */
function lineWithholds_find(grammar: CommandGrammar, words: readonly ShellWord[]): string | null {
  const scopes: OptionsGrammar[] = [grammar.options ?? {}, grammar.bare?.options ?? {}, ...Object.values(grammar.subcommands ?? {}).map((one: SubcommandGrammar): OptionsGrammar => one.options ?? {})];
  for (const scope of scopes) {
    for (const option of Object.values(scope)) {
      const flag: string = `--${option.long ?? ''}`;
      // The option given any way the parser reads it, `--anon=true` among them.
      if (option.withholds === true && words.some((word: ShellWord): boolean => word.value === flag || word.value.startsWith(`${flag}=`))) return `the line was refused; its words are withheld under ${flag}`;
    }
  }
  return null;
}

/**
 * Which words of a line a declaration gives to which operand, with nothing
 * expanded and nothing checked against the session: the shape alone.
 *
 * A caller that must know what a line asked for without running it, and
 * without the backend a wildcard or a path kind would reach, reads it here:
 * the same options are set aside and the same operands assigned as when the
 * line runs.
 *
 * @param declaration - The command.
 * @param words - The words after the command, quoting kept.
 * @returns Each operand's words by name; null for a line the declaration refuses.
 *
 * @example
 * ```ts
 * commandOperands_place(downloadCommand, shellWords_tokenize('-f /a/b "./my folder"')).get('destination'); // the one word `./my folder`
 * ```
 */
export function commandOperands_place(declaration: CommandDeclaration, words: readonly ShellWord[]): Map<string, ShellWord[]> | null {
  const grammar: CommandGrammar = declaration.grammar;
  try {
    const shape: LineShape = lineShape_parse(grammar, words);
    return operandWords_assign(operandsInReach_list(grammar, shape), shape.operands, shape.subcommand);
  } catch (error: unknown) {
    if (!(error instanceof LineRefusal)) throw error;
    return null;
  }
}

/**
 * Words as a line hands them on: the shell words the line carried, quoting
 * kept, when they came with it; otherwise each string as a literal word,
 * which globs nothing (a caller that split its own words expands nothing).
 *
 * @param args - The arguments.
 * @returns The words.
 *
 * @example
 * ```ts
 * const words: ShellWord[] = lineWords_read(args); // a line's own words, or literals
 * ```
 */
export function lineWords_read(args: readonly string[]): ShellWord[] {
  const carried: readonly ShellWord[] | undefined = (args as ShellArguments).words;
  if (carried !== undefined && carried.length === args.length) return [...carried];
  return args.map((value: string): ShellWord => ({ value, globPattern: value.replace(/[\\*?[\]]/g, '\\$&'), pathnameExpansion: false, pathnameExpanded: false }));
}

/**
 * Parses a line by a declaration and puts that declaration's grammar types on the arguments: the same one place the
 * parse meets them that `declaredCommand_run` is, for a reader that wants the typed line without running it.
 *
 * @param declaration - The command's declaration.
 * @param words - The words after the command name.
 * @returns The typed arguments, or null when the line does not parse.
 *
 * @example
 * ```ts
 * const args = await declaredLine_parse(grepCommand, shellWords_tokenize('-i t1'));
 * ```
 */
export async function declaredLine_parse<G extends CommandGrammar>(declaration: CommandDeclaration<G>, words: readonly ShellWord[]): Promise<CommandArguments<G> | null> {
  const parsed: LineParse = await commandLine_parse(declaration, words);
  if (!parsed.ok) return null;
  // The parse built the object from this same grammar.
  return parsed.args as CommandArguments<G>;
}

/**
 * The answer to a line its declaration refuses.
 *
 * @param refusal - What is wrong with it, and the usage.
 * @returns The refusal; the line exits 1.
 */
function lineRefusal_answer(refusal: string): CommandEnvelope {
  exitCode_set(1);
  return envelope_error('', undefined, `${chalk.red(refusal)}\n`);
}

/**
 * The answer to a line whose subcommand has a name and cannot be had here.
 *
 * @param declaration - The command.
 * @param subcommand - The subcommand the line chose.
 * @returns The refusal, which exits 69; null for a subcommand that runs.
 */
function lineUnavailable_answer(declaration: CommandDeclaration, subcommand: string | null): CommandEnvelope | null {
  if (subcommand === null) return null;
  const why: Unavailable | undefined = declaration.grammar.subcommands?.[subcommand]?.unavailable;
  return why === undefined ? null : unavailable_answer(`${declaration.name} ${subcommand}`, why);
}

/**
 * Checks the shape of a line without running it, for a caller about to ask
 * something first (`sudo`, for a password). Nothing is expanded and no value
 * is checked against the session: what those find may depend on who asks.
 *
 * @param declaration - The command.
 * @param args - The words after the command.
 * @returns The refusal, or null for a line whose shape stands.
 * @throws {unknown} For a fault that is not the line's.
 *
 * @example
 * ```ts
 * const refused = declaredLine_check(groupCommand, ['nosuch']); // renderedErr: "group: unknown subcommand 'nosuch' …"
 * ```
 */
export function declaredLine_check(declaration: CommandDeclaration, args: readonly string[]): CommandEnvelope | null {
  const words: ShellWord[] = lineWords_read(args);
  try {
    const shape: LineShape = lineShape_parse(declaration.grammar, words);
    operandWords_assign(operandsInReach_list(declaration.grammar, shape), shape.operands, shape.subcommand);
    return lineUnavailable_answer(declaration, shape.subcommand);
  } catch (error: unknown) {
    if (!(error instanceof LineRefusal)) throw error;
    return lineRefusal_answer(refusal_say(declaration, words, error));
  }
}

/**
 * Parses a line against its declaration and runs the handler on it; a bad
 * line is refused on the error channel, the handler never called.
 *
 * @param declaration - The command.
 * @param args - The words after the command.
 * @returns The handler's envelope, or the refusal's.
 *
 * @example
 * ```ts
 * await declaredCommand_run(lsCommand, ['--nosuch']); // renderedErr: "ls: unrecognized option '--nosuch'; usage: …"
 * ```
 */
export async function declaredCommand_run(declaration: CommandDeclaration, args: readonly string[]): Promise<CommandEnvelope> {
  const parsed: LineParse = await commandLine_parse(declaration, lineWords_read(args));
  if (!parsed.ok) return lineRefusal_answer(parsed.refusal);
  const unavailable: CommandEnvelope | null = lineUnavailable_answer(declaration, parsed.args.subcommand);
  if (unavailable !== null) return unavailable;
  // The grammar's types are put on the object here, the one place the
  // parse meets them: the parse built it from that same grammar.
  const line = parsed.args as CommandArguments<CommandGrammar>;
  return yesAnswer_run((line.options as Readonly<Record<string, unknown>>)['yes'] === true, (): Promise<CommandEnvelope> => declaration.handler(line));
}

/**
 * The registry's handler for a declared command: the words a line hands
 * on, parsed against the declaration.
 *
 * @param declaration - The command.
 * @returns The handler.
 *
 * @example
 * ```ts
 * const handler = declaredHandler_make(lsCommand);
 * await handler(['-l']);
 * ```
 */
export function declaredHandler_make(declaration: CommandDeclaration): (args: string[]) => Promise<CommandEnvelope> {
  return (args: string[]): Promise<CommandEnvelope> => declaredCommand_run(declaration, args);
}
