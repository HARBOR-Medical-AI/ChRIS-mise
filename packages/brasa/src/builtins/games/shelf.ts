/**
 * @file The games shelf: `/usr/games`, as BSD shipped it.
 *
 * BSD kept its small pleasures apart from its tools — `fortune`, `pom`,
 * `wtf`, `worms` — in `/usr/games`, with their own manual section. chell
 * keeps the same shelf: `help games` lists it in categories, `ls /usr/games`
 * walks it, and each command's help is the one declaration it has (in
 * `help.ts`, where every command's is). The shelf names the commands and
 * their categories only; a name here with no help entry is not listed, so
 * the page never promises a command that has not landed.
 *
 * The page and the folder differ: `help games` lists the whole shelf, tools
 * that happen to be fun included, while each command lives in one folder.
 * The shelf's tools (`date`, `file`, `xxd` and the like, the ones BSD and
 * coreutils put in `/usr/bin`) are in `/usr/bin`; the rest, the toys and the
 * games, are in `/usr/games` alone.
 *
 * @module
 */
import chalk from 'chalk';

/** One category on the shelf. */
export interface GamesCategory {
  /** The heading, as the page prints it. */
  title: string;
  /** What the category holds, in a line. */
  note: string;
  /** The commands, in the order the page lists them. */
  commands: ReadonlyArray<string>;
}

/** The shelf, in reading order. A command appears once. */
export const GAMES_SHELF: ReadonlyArray<GamesCategory> = [
  {
    title: 'Text toys',
    note: 'pipe fodder: fortune | cowsay, and friends',
    commands: ['fortune', 'cowsay', 'cowthink', 'figlet', 'banner', 'lolcat', 'rev', 'tac', 'yes', 'seq', 'factor', 'primes', 'shuf', 'roll', 'rot13', 'morse', 'calc', 'units'],
  },
  {
    title: 'Time and sky',
    note: 'the calendar, the weather, the moon and the stardate',
    commands: ['cal', 'date', 'weather', 'stardate', 'pom', 'sunrise', 'ddate', 'leave', 'timer', 'stopwatch'],
  },
  {
    title: "The lab's own",
    note: 'small tools that happen to be fun',
    commands: ['motd', 'wtf', 'chrisfetch', 'who', 'uptime', 'ping', 'qr', 'file', 'xxd', 'strings', 'sha256sum', 'md5sum', 'say'],
  },
  {
    title: 'Showpieces and games',
    note: 'drawn in ARGUS; the console gets the text',
    commands: ['sl', 'cmatrix', 'asciiquarium', 'rain', 'tetris', '2048', 'snake', 'quiz', 'hangman', 'trek'],
  },
];

/**
 * The shelf's tools: on the page, but in `/usr/bin`, where BSD and coreutils
 * put them. Everything else on the shelf is in `/usr/games`.
 */
export const GAMES_SHELF_TOOLS: ReadonlySet<string> = new Set<string>([
  'rev', 'tac', 'yes', 'seq', 'shuf', 'calc', 'units',
  'cal', 'date', 'weather', 'sunrise', 'leave', 'timer', 'stopwatch',
  'motd', 'chrisfetch', 'who', 'uptime', 'ping', 'qr', 'file', 'xxd', 'strings', 'sha256sum', 'md5sum', 'say',
]);

/** A command's one-line summary, when it has a help entry. */
export type SummaryLookup = (command: string) => string | undefined;

/**
 * The commands on the shelf that exist: those with a help entry.
 *
 * @param variableSummary_render - The help lookup.
 * @returns The names, shelf order.
 */
export function gamesShelf_names(variableSummary_render: SummaryLookup): string[] {
  return GAMES_SHELF.flatMap((category: GamesCategory): string[] =>
    category.commands.filter((command: string): boolean => variableSummary_render(command) !== undefined));
}

/**
 * The commands in `/usr/games`: the shelf's toys and games that exist, its
 * tools left to `/usr/bin`.
 *
 * @param lookup - The help lookup.
 * @returns The names, shelf order.
 *
 * @example
 * gamesFolder_names(commandSummary_get); // ['fortune', 'cowsay', …, 'trek'], never 'date'
 */
export function gamesFolder_names(lookup: SummaryLookup): string[] {
  return gamesShelf_names(lookup).filter((command: string): boolean => !GAMES_SHELF_TOOLS.has(command));
}

/**
 * Renders `help games`: the shelf by category, in the style of bare `help`.
 *
 * @param variableSummary_render - The help lookup; a command without one is left off.
 * @returns The page.
 */
export function gamesShelf_render(variableSummary_render: SummaryLookup): string {
  let out: string = '\n';
  out += `${chalk.bold.cyan('/usr/games — the shelf')}\n`;
  out += `${chalk.gray('─'.repeat(60))}\n`;
  out += `${chalk.gray('Small pleasures, kept apart from the tools as BSD kept them. Every one is built in: no host binary, same words in chell and ARGUS.')}\n\n`;
  for (const category of GAMES_SHELF) {
    const present: string[] = category.commands.filter((command: string): boolean => variableSummary_render(command) !== undefined);
    if (present.length === 0) continue;
    out += `${chalk.bold.yellow(category.title)}  ${chalk.gray(category.note)}\n`;
    for (const command of present) {
      out += `  ${chalk.cyan(command.padEnd(20))} ${chalk.gray(variableSummary_render(command) ?? '')}\n`;
    }
    out += '\n';
  }
  out += `${chalk.gray('Type "help <command>" for one of them; "ls /usr/games" walks the shelf.')}\n\n`;
  return out;
}
