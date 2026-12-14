/**
 * @file What a tug is told, and what it assumes when it is not.
 *
 * tug is porter in a mode that knows only stratus (docs/tug.adoc): one stratus session for the account that started
 * it, on that account's own cloud credentials, behind a door on loopback only. Its facts come from its command line:
 * the port (4182 unless said), the loopback address it binds (any other is refused), the OCI config (`~/.oci/config`
 * when there is one, or the one named), and whether the session runs over the fake cloud.
 *
 * Key components:
 * - tugArgs_parse: the command line, or why it was refused.
 * - tugConfig_resolve: the facts, resolved against this account and its environment.
 * - host_isLoopback: whether an address is this machine's own loopback.
 * - tugStateDir_resolve: where a tug keeps what it holds, apart from porter's.
 *
 * Typical usage:
 * ```ts
 * const ask: TugArgParseResult = tugArgs_parse(argv);
 * if (!('refusal' in ask) && ask.mode === 'serve') config = tugConfig_resolve(ask, process.env);
 * ```
 *
 * Dependencies: node:fs, node:net, node:os, node:path.
 *
 * @module
 */

import { existsSync } from 'node:fs';
import { isIP } from 'node:net';
import { homedir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';

/** The port a tug listens on when none is named: one beside porter's 4180 and its development door's 4181. */
export const TUG_DEFAULT_PORT: number = 4182;

/**
 * What a tug was asked to serve.
 *
 * @example
 * ```ts
 * const ask: TugServeAsk = { mode: 'serve', fake: true, port: 4190 };
 * ```
 */
export interface TugServeAsk {
  /** Serve the door. */
  readonly mode: 'serve';
  /** The port, when named. */
  readonly port?: number;
  /** The loopback address, when named. */
  readonly host?: string;
  /** The OCI config, when named. */
  readonly ociConfig?: string;
  /** The OCI config's profile, when named. */
  readonly profile?: string;
  /** Whether the session runs over the fake cloud (tests and walks). */
  readonly fake: boolean;
}

/** What the command line asks for. */
export type TugAsk = TugServeAsk | { /** Print the usage. */ readonly mode: 'help' };

/** How `tugArgs_parse` answers: what was asked, or why the line was refused. */
export type TugArgParseResult = TugAsk | { /** Why the line was refused. */ readonly refusal: string };

/** The usage, one line per word tug takes. */
export const TUG_USAGE: string = [
  'tug                          open this machine\'s stratus session in a browser (prints its one-time address)',
  'tug --port <n>               listen on another port (4182 by default); loopback only, always',
  'tug --host <loopback>        bind 127.0.0.1 (the default), ::1 or localhost; any other address is refused',
  'tug --oci-config <file>      the OCI config the session acts with (~/.oci/config when there is one)',
  'tug --profile <name>         the config\'s profile (DEFAULT)',
  'tug --fake                   a session over the fake cloud, for tests and walks',
  'tug --help                   this',
  'From another machine: ssh -L 4182:localhost:4182 <host>, then open the address tug printed there.',
].join('\n');

/**
 * Everything a tug needs to know, resolved.
 *
 * @example
 * ```ts
 * const config: TugConfig = tugConfig_resolve({ mode: 'serve', fake: true }, process.env);
 * ```
 */
export interface TugConfig {
  /** The loopback address it binds. */
  readonly host: string;
  /** The port it listens on. */
  readonly port: number;
  /** Where it keeps its grants, its running record and its session's folders. */
  readonly stateDir: string;
  /** The OCI config the session acts with, or null when this machine has none (the session reads local hosts only). */
  readonly ociConfig: string | null;
  /** The words every stratus session it starts is given besides its config (`--fake`, `--profile <name>`). */
  readonly stratusArgs: ReadonlyArray<string>;
  /** The account that started it: the session's owner and the one who may raise it. */
  readonly user: string;
  /** That account's home: the session's HOME, where `~` in the OCI config and the SSH key resolve. */
  readonly home: string;
  /**
   * That account's XDG_STATE_HOME: the session's, so its stratus keeps its records in the operator's own
   * `$XDG_STATE_HOME/stratus`, shared with a stratus started by hand. Only tug's door state is under `stateDir`.
   */
  readonly stateHome: string;
}

/** The flags that take a value, to the field of the ask they fill. */
const VALUED: ReadonlyMap<string, 'port' | 'host' | 'ociConfig' | 'profile'> = new Map([
  ['--port', 'port'], ['--host', 'host'], ['--oci-config', 'ociConfig'], ['--profile', 'profile'],
]);

/** The words of a line, read: the valued flags by field, whether `--fake` was said, whether help was asked. */
interface TugWords {
  /** The valued flags' values, by the field they fill. */
  readonly given: Readonly<Record<string, string>>;
  /** Whether `--fake` was said. */
  readonly fake: boolean;
  /** Whether `--help` was asked. */
  readonly help: boolean;
}

/**
 * Reads a line's words, refusing an unknown one by name.
 *
 * @param argv - The words after the command.
 * @returns The words read, or why the line was refused.
 */
function tugWords_read(argv: ReadonlyArray<string>): TugWords | { /** Why the line was refused. */ readonly refusal: string } {
  const given: Record<string, string> = {};
  let fake: boolean = false;
  for (let at: number = 0; at < argv.length; at++) {
    const word: string = argv[at] ?? '';
    if (word === '--help' || word === '-h') return { given, fake, help: true };
    if (word === '--fake') { fake = true; continue; }
    const field: string | undefined = VALUED.get(word);
    if (field === undefined) return { refusal: `unknown word '${word}'` };
    const value: string | undefined = argv[at + 1];
    if (value === undefined || value.startsWith('--')) return { refusal: `${word} wants a value` };
    given[field] = value;
    at++;
  }
  return { given, fake, help: false };
}

/**
 * Reads tug's command line. A word it does not know is refused by name, as porter's is.
 *
 * @param argv - The words after the command.
 * @returns What was asked, or why the line was refused.
 *
 * @example
 * ```ts
 * tugArgs_parse(['--port', '4190', '--fake']); // { mode: 'serve', port: 4190, fake: true }
 * ```
 */
export function tugArgs_parse(argv: ReadonlyArray<string>): TugArgParseResult {
  const words: TugWords | { /**
                             *
                             */
  readonly refusal: string } = tugWords_read(argv);
  if ('refusal' in words) return words;
  if (words.help) return { mode: 'help' };
  const { given, fake } = words;
  const port: number | undefined = given['port'] === undefined ? undefined : Number(given['port']);
  if (port !== undefined && (!Number.isInteger(port) || port <= 0 || port > 65535)) return { refusal: `--port is not a port: ${given['port'] ?? ''}` };
  return {
    mode: 'serve',
    fake,
    ...(port === undefined ? {} : { port }),
    ...(given['host'] === undefined ? {} : { host: given['host'] }),
    ...(given['ociConfig'] === undefined ? {} : { ociConfig: given['ociConfig'] }),
    ...(given['profile'] === undefined ? {} : { profile: given['profile'] }),
  };
}

/**
 * Whether an address is this machine's own loopback: `localhost`, any of 127.0.0.0/8, or `::1`.
 *
 * @param host - The address.
 * @returns True for loopback; false for any other, `0.0.0.0` and `::` among them.
 *
 * @example
 * ```ts
 * host_isLoopback('127.0.0.1'); // true
 * host_isLoopback('0.0.0.0');   // false
 * ```
 */
export function host_isLoopback(host: string): boolean {
  if (host === 'localhost') return true;
  const bare: string = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (isIP(bare) === 4) return bare.split('.')[0] === '127';
  return isIP(bare) === 6 && (bare === '::1' || bare === '0:0:0:0:0:0:0:1');
}

/**
 * Where a tug keeps what it holds: `TUG_STATE_DIR`, else `$XDG_STATE_HOME/tug`, else `~/.local/state/tug`; never
 * porter's own state, so a tug and a porter on one machine never share a grant or a session folder.
 *
 * @param env - The environment.
 * @param home - The account's home.
 * @returns The folder.
 *
 * @example
 * ```ts
 * tugStateDir_resolve({ XDG_STATE_HOME: '/home/me/.local/state' }, '/home/me'); // '/home/me/.local/state/tug'
 * ```
 */
export function tugStateDir_resolve(env: NodeJS.ProcessEnv, home: string): string {
  const named: string | undefined = env['TUG_STATE_DIR'];
  if (named !== undefined && named !== '') return resolve(named);
  return join(stateHome_resolve(env, home), 'tug');
}

/**
 * The account's XDG_STATE_HOME: the environment's, else `~/.local/state`.
 *
 * @param env - The environment.
 * @param home - The account's home.
 * @returns The folder.
 */
function stateHome_resolve(env: NodeJS.ProcessEnv, home: string): string {
  const xdg: string | undefined = env['XDG_STATE_HOME'];
  return xdg !== undefined && xdg !== '' ? xdg : join(home, '.local', 'state');
}

/**
 * Resolves the OCI config the session acts with: the one named (which must be there), else `~/.oci/config` when
 * there is one, else none.
 *
 * @param named - The config named on the command line, if any.
 * @param home - The account's home.
 * @returns The config's absolute path, or null.
 * @throws {Error} When a named config is not there.
 */
function ociConfig_resolve(named: string | undefined, home: string): string | null {
  if (named !== undefined) {
    const path: string = resolve(named.startsWith('~/') ? join(home, named.slice(2)) : named);
    if (!existsSync(path)) throw new Error(`--oci-config ${named}: no such file`);
    return path;
  }
  const own: string = join(home, '.oci', 'config');
  return existsSync(own) ? own : null;
}

/**
 * Resolves a tug's facts against this account and its environment.
 *
 * @param ask - What the command line asked.
 * @param env - The environment.
 * @param home - The account's home (`os.homedir()` by default).
 * @param user - The account's name (`os.userInfo()` by default).
 * @returns The facts.
 * @throws {Error} When the address is not loopback, or a named OCI config is not there.
 *
 * @example
 * ```ts
 * const config: TugConfig = tugConfig_resolve({ mode: 'serve', fake: true }, process.env);
 * ```
 */
export function tugConfig_resolve(ask: TugServeAsk, env: NodeJS.ProcessEnv, home: string = homedir(), user: string = userInfo().username): TugConfig {
  const host: string = ask.host ?? '127.0.0.1';
  // tug is never given a public name: it binds loopback, and anything else is refused before a port is opened.
  if (!host_isLoopback(host)) throw new Error(`tug binds loopback only (127.0.0.1, ::1, localhost), not ${host}; from another machine use ssh -L 4182:localhost:4182 <host>`);
  const stratusArgs: string[] = [...(ask.fake ? ['--fake'] : []), ...(ask.profile === undefined ? [] : ['--profile', ask.profile])];
  return {
    host,
    port: ask.port ?? TUG_DEFAULT_PORT,
    stateDir: tugStateDir_resolve(env, home),
    stateHome: stateHome_resolve(env, home),
    // The fake cloud reads no credential: a walk over it never touches the account's own.
    ociConfig: ask.fake ? null : ociConfig_resolve(ask.ociConfig, home),
    stratusArgs,
    user,
    home,
  };
}
