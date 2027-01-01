/**
 * @file The `stratus` command line: what it takes, and the refusal of
 * anything else by name.
 *
 * Key components:
 * - `StratusArgs`: what was asked for.
 * - `stratusArgs_parse`: reads it, or says which option it does not know.
 *
 * Typical usage:
 * ```ts
 * const parsed = stratusArgs_parse(process.argv.slice(2));
 * ```
 *
 * Dependencies: none.
 *
 * @module
 */

/** What the command line asked for. */
export interface StratusArgs {
  readonly profile?: string;
  readonly configFile?: string;
  readonly region?: string;
  /** The Red Hat service account file: `RH_CLIENT_ID=`, `RH_CLIENT_SECRET=`. */
  readonly redhatAccount?: string;
  /** The nodes' SSH public key file. */
  readonly sshKey?: string;
  readonly fake: boolean;
  readonly help: boolean;
}

/** The value after a `--flag VALUE` or `--flag=VALUE`, or undefined. */
function flagValue_get(argv: ReadonlyArray<string>, flag: string): string | undefined {
  const at: number = argv.indexOf(flag);
  if (at !== -1) return argv[at + 1];
  const joined: string | undefined = argv.find((arg: string): boolean => arg.startsWith(`${flag}=`));
  return joined?.slice(flag.length + 1);
}

/**
 * Parses the command line; unknown words are refused by name, as the house
 * rule says.
 *
 * @param argv - The arguments after the command.
 * @returns The arguments, or the refusal.
 */
export function stratusArgs_parse(argv: ReadonlyArray<string>): { args: StratusArgs } | { error: string } {
  const known: ReadonlyArray<string> = ['--profile', '--config', '--region', '--fake', '--help', '-h', '--host-control', '--expose-host-control', '--redhat-account', '--ssh-key'];
  const valued: ReadonlyArray<string> = ['--profile', '--config', '--region', '--host-control', '--redhat-account', '--ssh-key'];
  for (let i = 0; i < argv.length; i++) {
    const word: string = argv[i];
    const name: string = word.includes('=') ? word.slice(0, word.indexOf('=')) : word;
    if (!known.includes(name)) return { error: `unknown option '${word}' (stratus --help)` };
    if (valued.includes(name) && !word.includes('=') && name !== '--host-control') i++;
    // `--host-control tasks` takes its tiers as the next word, as calypso reads it; bare, it takes none.
    if (name === '--host-control' && !word.includes('=') && argv[i + 1] !== undefined && !argv[i + 1].startsWith('-')) i++;
  }
  return {
    args: {
      profile: flagValue_get(argv, '--profile'),
      configFile: flagValue_get(argv, '--config'),
      region: flagValue_get(argv, '--region'),
      redhatAccount: flagValue_get(argv, '--redhat-account'),
      sshKey: flagValue_get(argv, '--ssh-key'),
      fake: argv.includes('--fake'),
      help: argv.includes('--help') || argv.includes('-h'),
    },
  };
}
