/**
 * @file Command line argument tokenizer.
 *
 * Splits a command line into words while respecting single/double quotes and
 * backslash escapes. Quotes are stripped from rendered values, but their
 * pathname-expansion meaning is retained.
 */
import { backslash_escapesNext } from '@fnndsc/menu';

/**
 * One piece of a word: literal text, or a reference the line asked for.
 *
 * The tokenizer records references rather than resolving them, because
 * resolving is asynchronous (a pronoun asks the session) and tokenizing is
 * not. What it must record is the QUOTING, since that is known only here:
 * inside single quotes a `$` is text, inside double quotes a reference is
 * one operand however many values it carries, and bare it may become
 * several — the shell's rule, which the stack claims to wear.
 */
export interface ShellSegment {
  /** Literal text, when this piece is text. */
  text: string;
  /** The reference's name, when this piece is one. */
  ref: string | null;
  /** Whether the reference stood inside double quotes. */
  quoted: boolean;
  /** `:-` or `:+`, when the reference is a conditional one: `${X:-word}`, `${X:+word}`. */
  operator?: ConditionalOperator;
  /** A conditional reference's word, as written between its operator and its closing brace. */
  body?: string;
  /** A conditional reference as written, `${X:+…}` whole, for a dry run that leaves it standing. */
  raw?: string;
}

/**
 * The two POSIX parameter expansions brasa reads, and only these:
 * `${X:-word}` (X's value when X is set and not empty, else word) and
 * `${X:+word}` (word when X is set and not empty, else nothing).
 */
export type ConditionalOperator = ':-' | ':+';

/** A rendered shell word and the glob pattern it may contribute. */
export interface ShellWord {
  value: string;
  globPattern: string;
  pathnameExpansion: boolean;
  pathnameExpanded: boolean;
  /** The word's pieces, when it holds a reference; absent when it is plain text. */
  segments?: ShellSegment[];
  /** Whether a quote stood in a word holding a reference: `""${X:+a}` is still a word when X is empty. */
  quotesHeld?: boolean;
}

/** String arguments with per-operand pathname-expansion provenance. */
export type ShellArguments = string[] & {
  pathnameExpanded?: readonly boolean[];
  pathnameExpansion?: readonly boolean[];
  /**
   * The words themselves, quoting kept, for a declared command: its operands
   * expand by kind after the line is parsed, so its words reach it unglobbed.
   */
  words?: readonly ShellWord[];
};

/**
 * What a reference looks like: `${name}` or a bare `$NAME`.
 *
 * A braced name may carry dots, which is how a variable names a field
 * of what it refers to (`${gather.series.folderPath}`); a bare one may not, so
 * `$HOME.txt` keeps its extension.
 */
const REFERENCE_PATTERN: RegExp = /^\$(?:\{([A-Za-z_][A-Za-z0-9_.]*)\}|([A-Za-z_][A-Za-z0-9_]*))/;

/** How a conditional reference opens: `${NAME:-` or `${NAME:+`; its word runs to the brace that closes it. */
const CONDITIONAL_PATTERN: RegExp = /^\$\{([A-Za-z_][A-Za-z0-9_.]*)(:[-+])/;

/**
 * What an index looks like: `@SER3`, `@STD001`, `@FIL2,3,7`, `@DIR2-4`.
 *
 * A row of the session's last answer, named by the handle the listing shows
 * beside it — the KIND it counts, then its place in that kind's sequence.
 * The sigil keeps it unambiguous: a directory called `SER3` is a path, and
 * `@SER3` never is.
 */
const INDEX_PATTERN: RegExp = /^@([A-Z]{3}\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)/;

/** Escapes wildcard metacharacters for literal minimatch use. */
function globLiteral_escape(value: string): string {
  return value.replace(/[\\*?\[\]]/g, '\\$&');
}

/**
 * Creates a shell word from a literal value.
 *
 * @param value - Rendered word value.
 * @returns A word that cannot trigger pathname expansion.
 */
export function shellWord_literal(value: string): ShellWord {
  return {
    value,
    globPattern: globLiteral_escape(value),
    pathnameExpansion: false,
    pathnameExpanded: false,
  };
}

/**
 * Creates an unquoted shell word from a compatibility string value.
 *
 * @param value - Rendered word value.
 * @returns A word whose wildcard syntax is eligible for pathname expansion.
 */
export function shellWord_unquoted(value: string): ShellWord {
  return {
    value,
    globPattern: value,
    pathnameExpansion: /[*?[\]]/.test(value),
    pathnameExpanded: false,
  };
}

/**
 * Converts shell words to compatibility string arguments.
 *
 * @param words - Parsed or expanded shell words.
 * @returns String arguments annotated with expansion provenance.
 */
export function shellWords_values(words: readonly ShellWord[]): ShellArguments {
  const values: ShellArguments = words.map((word: ShellWord): string => word.value) as ShellArguments;
  Object.defineProperty(values, 'pathnameExpanded', {
    value: words.map((word: ShellWord): boolean => word.pathnameExpanded),
    enumerable: false,
  });
  Object.defineProperty(values, 'pathnameExpansion', {
    value: words.map((word: ShellWord): boolean => word.pathnameExpansion),
    enumerable: false,
  });
  Object.defineProperty(values, 'words', { value: [...words], enumerable: false });
  return values;
}

/**
 * Slices compatibility arguments while rebasing pathname metadata.
 *
 * @param args - Compatibility arguments with pathname metadata.
 * @param start - Inclusive offset of the first returned argument.
 * @returns The sliced arguments with matching provenance entries.
 */
export function shellArguments_slice(args: readonly string[], start: number): ShellArguments {
  const source: ShellArguments = args as ShellArguments;
  const values: ShellArguments = args.slice(start) as ShellArguments;
  Object.defineProperty(values, 'pathnameExpanded', {
    value: source.pathnameExpanded?.slice(start),
    enumerable: false,
  });
  Object.defineProperty(values, 'pathnameExpansion', {
    value: source.pathnameExpansion?.slice(start),
    enumerable: false,
  });
  Object.defineProperty(values, 'words', { value: source.words?.slice(start), enumerable: false });
  return values;
}

/**
 * The word being read: its value, its glob pattern, its pieces, and whether
 * it has begun. Each finished word joins the words read so far.
 */
class ShellWordBuilder {
  /** The words finished so far, in order. */
  readonly words: ShellWord[] = [];
  /** The current word's value as written. */
  private currentValue: string = '';
  /** The current word's glob pattern, quoted characters escaped. */
  private currentPattern: string = '';
  /** Whether an unquoted wildcard stands in the current word. */
  private pathnameExpansion: boolean = false;
  /** Whether the current word has begun (an empty quoted word has). */
  private wordStarted: boolean = false;
  /** The current word's pieces, text and references. */
  private segments: ShellSegment[] = [];
  /** Text read since the last piece closed. */
  private pendingText: string = '';
  /** Whether a quote has stood in the current word. */
  private quotesHeld: boolean = false;

  /** Whether the current word has begun. */
  get begun(): boolean {
    return this.wordStarted;
  }

  /**
   * Begins the current word without adding to it: a quote or an escape has
   * been read.
   */
  word_begin(): void {
    this.wordStarted = true;
  }

  /**
   * Begins the current word at a quote: a word that held one is a word even
   * when everything in it expands to nothing, as `""` is.
   */
  quote_open(): void {
    this.wordStarted = true;
    this.quotesHeld = true;
  }

  /**
   * Closes the text read since the last piece into a piece of its own.
   */
  private text_flush(): void {
    if (this.pendingText.length === 0) return;
    this.segments.push({ text: this.pendingText, ref: null, quoted: false });
    this.pendingText = '';
  }

  /**
   * Adds one character to the current word.
   *
   * @param char - The character.
   * @param literal - True when quoting or an escape makes it literal.
   */
  character_append(char: string, literal: boolean): void {
    this.currentValue += char;
    this.currentPattern += literal ? globLiteral_escape(char) : char;
    this.pathnameExpansion ||= !literal && /[*?[\]]/.test(char);
    this.pendingText += char;
    this.wordStarted = true;
  }

  /**
   * Adds a reference to the current word, as a piece of its own.
   *
   * @param name - The reference's name.
   * @param raw - The reference as written.
   * @param quoted - Whether it stands in double quotes.
   */
  reference_append(name: string, raw: string, quoted: boolean): void {
    this.text_flush();
    this.segments.push({ text: '', ref: name, quoted });
    // The value keeps the reference as written: every reader that does not
    // resolve references (completion, help, the tests) sees the line as the
    // operator typed it.
    this.currentValue += raw;
    this.currentPattern += globLiteral_escape(raw);
    this.wordStarted = true;
  }

  /**
   * Adds a conditional reference to the current word, as a piece of its own:
   * `${X:-word}` or `${X:+word}`, its word kept as written and read when it
   * expands.
   *
   * @param name - The reference's name.
   * @param operator - `:-` or `:+`.
   * @param body - Its word, as written.
   * @param raw - The whole reference as written.
   * @param quoted - Whether it stands in double quotes.
   */
  conditional_append(name: string, operator: ConditionalOperator, body: string, raw: string, quoted: boolean): void {
    this.text_flush();
    this.segments.push({ text: '', ref: name, quoted, operator, body, raw });
    this.currentValue += raw;
    this.currentPattern += globLiteral_escape(raw);
    this.wordStarted = true;
  }

  /**
   * Finishes the current word, when one has begun, and starts afresh.
   */
  word_finish(): void {
    if (!this.wordStarted) return;
    this.text_flush();
    const held: ShellSegment[] = this.segments;
    const referring: boolean = held.some((segment: ShellSegment): boolean => segment.ref !== null);
    this.words.push({
      value: this.currentValue,
      globPattern: this.currentPattern,
      pathnameExpansion: this.pathnameExpansion,
      pathnameExpanded: false,
      ...(referring ? { segments: held } : {}),
      ...(referring && this.quotesHeld ? { quotesHeld: true } : {}),
    });
    this.currentValue = '';
    this.currentPattern = '';
    this.pathnameExpansion = false;
    this.wordStarted = false;
    this.segments = [];
    this.pendingText = '';
    this.quotesHeld = false;
  }
}

/**
 * Finds the brace that closes a conditional reference's word: nested
 * `${…}` counted, quotes and escapes in the word respected.
 *
 * @param line - The raw command line input.
 * @param from - Where the word begins, just after the operator.
 * @param inDouble - Whether the reference stands in double quotes.
 * @returns The index of the closing brace, or -1 when it never closes.
 */
function conditionalEnd_find(line: string, from: number, inDouble: boolean): number {
  const scan: WordScan = { single: false, double: inDouble, outerDouble: inDouble, depth: 0 };
  for (let at: number = from; at < line.length; at++) {
    if (scan.single) { scan.single = line[at] !== "'"; continue; }
    const skip: number | null = wordChar_scan(line, at, scan);
    if (skip === null) return at;
    at += skip;
  }
  return -1;
}

/** Where a scan of a conditional reference's word stands. */
interface WordScan {
  /** Inside single quotes. */
  single: boolean;
  /** Inside double quotes. */
  double: boolean;
  /** Whether the reference itself stands in double quotes. */
  readonly outerDouble: boolean;
  /** How many `${` are open inside the word. */
  depth: number;
}

/**
 * Reads one character of a conditional reference's word, outside single quotes.
 *
 * @param line - The raw command line input.
 * @param at - The character's place.
 * @param scan - Where the scan stands, updated.
 * @returns How many characters after it to skip, or null when it is the closing brace.
 */
function wordChar_scan(line: string, at: number, scan: WordScan): number | null {
  const char: string = line[at];
  if (char === '\\') return 1;
  if (char === "'" && !scan.double) { scan.single = true; return 0; }
  if (char === '"') { scan.double = !scan.double; return 0; }
  if (char === '$' && line[at + 1] === '{') { scan.depth++; return 1; }
  if (char !== '}' || scan.double !== scan.outerDouble) return 0;
  if (scan.depth === 0) return null;
  scan.depth--;
  return 0;
}

/**
 * Appends a conditional reference, `${X:-word}` or `${X:+word}`, when one
 * opens at a place and closes.
 *
 * @param word - The shell word builder being populated.
 * @param line - The raw command line input.
 * @param index - Where the `$` stands.
 * @param inDouble - Whether the scanner is inside double quotes.
 * @returns The number of characters consumed, or 0 when none opens or it never closes.
 */
function conditionalToken_tryAppend(word: ShellWordBuilder, line: string, index: number, inDouble: boolean): number {
  const match: RegExpMatchArray | null = line.slice(index).match(CONDITIONAL_PATTERN);
  if (match === null) return 0;
  const from: number = index + match[0].length;
  const end: number = conditionalEnd_find(line, from, inDouble);
  if (end === -1) return 0;
  const raw: string = line.slice(index, end + 1);
  word.conditional_append(match[1], match[2] as ConditionalOperator, line.slice(from, end), raw, inDouble);
  return raw.length;
}

/**
 * Appends a leading `@` index reference or `$` variable reference when the
 * slice of `line` at `index` matches either grammar.
 *
 * @param word - The shell word builder being populated.
 * @param line - The raw command line input.
 * @param index - The current character offset in `line`.
 * @param inSingle - Whether the scanner is inside single quotes.
 * @param inDouble - Whether the scanner is inside double quotes.
 * @returns The number of characters consumed when a reference matched, or 0.
 */
function referenceToken_tryAppend(
  word: ShellWordBuilder,
  line: string,
  index: number,
  inSingle: boolean,
  inDouble: boolean,
): number {
  const char: string = line[index];
  // An index into the session's last answer, unless it stands in quotes.
  // Only at the START of a word: `user@host` is not an index, and neither
  // is an email address in a tag value.
  if (char === '@' && !inSingle && !inDouble && !word.begun) {
    const rest: string = line.slice(index);
    const match: RegExpMatchArray | null = rest.match(INDEX_PATTERN);
    if (match !== null) {
      word.reference_append(`@${match[1]}`, match[0], false);
      return match[0].length;
    }
  }

  // A reference, unless it stands in single quotes, where a `$` is text —
  // which is what makes a quoted DICOM value or a literal price safe.
  if (char === '$' && !inSingle) {
    const conditional: number = conditionalToken_tryAppend(word, line, index, inDouble);
    if (conditional > 0) return conditional;
    const rest: string = line.slice(index);
    const match: RegExpMatchArray | null = rest.match(REFERENCE_PATTERN);
    if (match !== null) {
      word.reference_append(match[1] ?? match[2], match[0], inDouble);
      return match[0].length;
    }
  }

  return 0;
}

/**
 * Processes a non-escape, non-quote-delimiter character during shell word tokenization.
 *
 * @param word - The shell word builder being populated.
 * @param line - The raw command line input.
 * @param index - The current character offset in `line`.
 * @param inSingle - Whether the scanner is inside single quotes.
 * @param inDouble - Whether the scanner is inside double quotes.
 * @returns The number of additional characters consumed after `index`.
 */
function wordChar_consume(
  word: ShellWordBuilder,
  line: string,
  index: number,
  inSingle: boolean,
  inDouble: boolean,
): number {
  const char: string = line[index];
  if (!inSingle && !inDouble && /\s/.test(char)) {
    word.word_finish();
    return 0;
  }
  const consumed: number = referenceToken_tryAppend(word, line, index, inSingle, inDouble);
  if (consumed > 0) {
    return consumed - 1;
  }
  word.character_append(char, inSingle || inDouble);
  return 0;
}

/**
 * Tokenizes a line while preserving quote and escape provenance for globbing.
 *
 * @param line - Raw command line input.
 * @param startDouble - Read the line as if inside double quotes already: a
 *   conditional reference's word, when the reference stood in them.
 * @returns Parsed shell words with rendered and glob-pattern representations.
 */
export function shellWords_tokenize(line: string, startDouble: boolean = false): ShellWord[] {
  const word: ShellWordBuilder = new ShellWordBuilder();
  let inSingle: boolean = false;
  let inDouble: boolean = startDouble;
  let escapeNext: boolean = false;

  for (let i = 0; i < line.length; i++) {
    const char: string = line[i];

    if (escapeNext) {
      word.character_append(char, true);
      escapeNext = false;
      continue;
    }

    // POSIX quoting (menu's line grammar): in single quotes a backslash is a
    // character; in double quotes it escapes only $ ` " \ and newline.
    if (char === '\\' && backslash_escapesNext(inSingle, inDouble, line[i + 1])) {
      escapeNext = true;
      word.word_begin();
      continue;
    }

    if (char === "'" && !inDouble) {
      inSingle = !inSingle;
      word.quote_open();
      continue;
    }

    if (char === '"' && !inSingle) {
      inDouble = !inDouble;
      word.quote_open();
      continue;
    }

    i += wordChar_consume(word, line, i, inSingle, inDouble);
  }

  word.word_finish();
  return word.words;
}

/**
 * Tokenizes a command line preserving quoted segments with spaces.
 *
 * @param line - Raw command line input.
 * @returns Array of tokens with quotes removed.
 */
export function args_tokenize(line: string): string[] {
  return shellWords_tokenize(line).map((word: ShellWord): string => word.value);
}

/**
 * What a reference turned out to be: its values; no values when nothing is
 * there (unset, or set and empty), which is what `${X:-…}` and `${X:+…}`
 * test; null when it is refused for a reason of its own (a record that
 * needs a field named, an index past the end), which nothing turns into
 * "not given".
 */
export type ReferenceValue = { values: string[] } | null;

/** Answers what a reference refers to, or null when nothing does. */
export type ReferenceResolver = (name: string) => Promise<ReferenceValue>;

/** How reference expansion went. */
export type ReferenceExpansion =
  | { ok: true; words: ShellWord[] }
  | { ok: false; missing: string };

/** The fields a piece of a word expands to, or the reference that refused it. */
type PiecesExpansion = { pieces: string[] } | { missing: string };

/** How a word is being expanded: who answers its references, and whether one unanswered may stand. */
interface ExpansionContext {
  /** Answers what a reference refers to. */
  readonly resolve: ReferenceResolver;
  /** Leave an unanswerable reference as written: a dry run. */
  readonly unresolvedStands: boolean;
}

/**
 * Formats an unresolved reference back into its source notation (`@handle` or `${name}`).
 *
 * @param ref - The reference identifier.
 * @returns The source representation of the reference.
 */
function unresolvedReference_render(ref: string): string {
  // As written: an index is its own sigil, a name its `${…}`.
  return ref.startsWith('@') ? ref : `\${${ref}}`;
}

/**
 * Checks whether a word's segments consist of a single unquoted reference.
 *
 * @param segments - The segments composing the shell word.
 * @returns True when the word is a single bare reference.
 */
function wordIsLoneReference_check(segments: readonly ShellSegment[]): boolean {
  return segments.length === 1 && segments[0].ref !== null && !segments[0].quoted;
}

/**
 * Whether a reference's values say it is set and not empty, as `:-` and
 * `:+` ask.
 *
 * @param values - What it expanded to.
 * @returns True when one value holds anything.
 */
function values_checkIsSet(values: readonly string[]): boolean {
  return values.some((value: string): boolean => value !== '');
}

/**
 * Joins pieces onto the fields a word has so far: the first piece continues
 * the last field, each one after it begins a field of its own, and no piece
 * at all leaves the fields as they were, as an unquoted empty expansion does.
 *
 * @param fields - The word's fields so far, added to.
 * @param pieces - What the next piece of the word expanded to.
 */
function fields_merge(fields: string[], pieces: readonly string[]): void {
  if (pieces.length === 0) return;
  if (fields.length === 0) fields.push(pieces[0]);
  else fields[fields.length - 1] += pieces[0];
  for (let at: number = 1; at < pieces.length; at++) fields.push(pieces[at]);
}

/**
 * The values a set reference stands for: several fields for a lone bare
 * reference holding several, else one field, its values joined.
 *
 * @param values - What it expanded to.
 * @param lone - Whether it is the whole word, bare.
 * @returns The fields.
 */
function valuePieces_derive(values: string[], lone: boolean): string[] {
  return lone && values.length !== 1 ? values : [values.join(' ')];
}

/**
 * Expands a plain reference, `${X}`. One that expands to nothing is refused:
 * `rm -rf ${DIR}/` with DIR empty is how a script deletes the wrong thing.
 *
 * @param segment - The reference.
 * @param lone - Whether it is the whole word, bare.
 * @param context - Who answers, and whether an unanswered reference stands.
 * @returns Its fields, or the reference refused.
 */
async function referencePieces_expand(segment: ShellSegment, lone: boolean, context: ExpansionContext): Promise<PiecesExpansion> {
  const ref: string = segment.ref as string;
  const held: ReferenceValue = await context.resolve(ref);
  if (held === null || held.values.length === 0) {
    return context.unresolvedStands ? { pieces: [unresolvedReference_render(ref)] } : { missing: ref };
  }
  return { pieces: valuePieces_derive(held.values, lone) };
}

/**
 * Expands a conditional reference's word: read as words of a line (bare,
 * split where its own unquoted whitespace splits it; in double quotes, one
 * field), each expanded by the same rules as a line's.
 *
 * @param body - The word as written.
 * @param quoted - Whether the reference stood in double quotes.
 * @param context - Who answers, and whether an unanswered reference stands.
 * @returns Its fields, or the reference refused.
 */
async function conditionalWord_expand(body: string, quoted: boolean, context: ExpansionContext): Promise<PiecesExpansion> {
  const pieces: string[] = [];
  for (const word of shellWords_tokenize(body, quoted)) {
    const expanded: PiecesExpansion = await wordFields_expand(word, context);
    if ('missing' in expanded) return expanded;
    for (const field of expanded.pieces) pieces.push(field);
  }
  return { pieces: quoted ? [pieces.join(' ')] : pieces };
}

/**
 * Expands `${X:-word}` or `${X:+word}` as POSIX does: X unset or empty
 * takes `:-`'s word and drops `:+`'s; X set and not empty is its own value
 * under `:-` and the word under `:+`. What expands to nothing is no field
 * at all bare, and one empty field in double quotes.
 *
 * @param segment - The conditional reference.
 * @param lone - Whether it is the whole word, bare.
 * @param context - Who answers, and whether an unanswered reference stands.
 * @returns Its fields, or the reference refused.
 */
async function conditionalPieces_expand(segment: ShellSegment, lone: boolean, context: ExpansionContext): Promise<PiecesExpansion> {
  const ref: string = segment.ref as string;
  const held: ReferenceValue = await context.resolve(ref);
  if (held === null) return context.unresolvedStands ? { pieces: [segment.raw ?? ''] } : { missing: ref };
  const isSet: boolean = values_checkIsSet(held.values);
  if (segment.operator === ':-' && isSet) return { pieces: valuePieces_derive(held.values, lone) };
  if ((segment.operator === ':-') === isSet) return { pieces: segment.quoted ? [''] : [] };
  return await conditionalWord_expand(segment.body ?? '', segment.quoted, context);
}

/**
 * Expands one word into its fields: none when it was only bare expansions
 * of nothing, one when it holds no bare list or bare conditional word, else
 * as many as those make.
 *
 * @param word - The word.
 * @param context - Who answers, and whether an unanswered reference stands.
 * @returns Its fields, or the reference refused.
 */
async function wordFields_expand(word: ShellWord, context: ExpansionContext): Promise<PiecesExpansion> {
  const segments: ShellSegment[] | undefined = word.segments;
  if (segments === undefined) return { pieces: [word.value] };
  // A word that is nothing but one bare reference is the list case: it may
  // leave as several operands. Anything else joins into one word.
  const lone: boolean = wordIsLoneReference_check(segments);
  const fields: string[] = [];
  for (const segment of segments) {
    if (segment.ref === null) { fields_merge(fields, [segment.text]); continue; }
    const expanded: PiecesExpansion = segment.operator === undefined
      ? await referencePieces_expand(segment, lone, context)
      : await conditionalPieces_expand(segment, lone, context);
    if ('missing' in expanded) return expanded;
    fields_merge(fields, expanded.pieces);
  }
  // `""${X:+a}` with X empty is still a word, as `""` is.
  if (fields.length === 0 && word.quotesHeld === true) fields.push('');
  return { pieces: fields };
}

/**
 * Resolves the references in a line's words, respecting how they were quoted.
 *
 * The shell's rule, kept: a bare reference carrying several values becomes
 * several operands, a double-quoted one stays a single operand however many
 * values it holds, and a single-quoted `$` never got here at all. An
 * expanded value never globs afterwards — a filename with a bracket in it is
 * a filename, not a pattern.
 *
 * `${X:-word}` and `${X:+word}` are the only expansions of nothing allowed: a
 * bare one that expands to nothing leaves no operand, a quoted one leaves an
 * empty one. A plain `${X}` that expands to nothing is still refused.
 *
 * @param words - The tokenized words.
 * @param resolve - Answers what a reference refers to.
 * @param unresolvedStands - Leave an unanswerable reference as written
 *   instead of refusing: what a dry run does, having run nothing.
 * @returns The expanded words, or the reference nothing could answer.
 */
export async function shellWords_referencesExpand(
  words: readonly ShellWord[],
  resolve: ReferenceResolver,
  unresolvedStands: boolean = false,
): Promise<ReferenceExpansion> {
  const context: ExpansionContext = { resolve, unresolvedStands };
  const expanded: ShellWord[] = [];
  for (const word of words) {
    if (word.segments === undefined) {
      expanded.push(word);
      continue;
    }
    const fields: PiecesExpansion = await wordFields_expand(word, context);
    if ('missing' in fields) return { ok: false, missing: fields.missing };
    for (const field of fields.pieces) expanded.push(shellWord_literal(field));
  }
  return { ok: true, words: expanded };
}
