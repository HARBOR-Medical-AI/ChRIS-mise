/**
 * @file What a porter is told, and what it assumes when it is not.
 *
 * A porter stands in front of ONE CUBE: the door asks for a username and a
 * password and never for a server, because a page that asks where to send
 * a password is a phishing form with a logo on it. The CUBE, the state
 * directory, the bind address and the chell to start are the deployment's
 * facts, read from the environment once at start.
 *
 * @module
 */
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { isIP } from 'node:net';
import { dirname, join } from 'node:path';

import { porterStateRoot_resolve } from '@fnndsc/calypso/berth';
import { PORTER_DEFAULT_PORT, type PorterEnv as PorterDeployEnv } from '@fnndsc/menu';

import { doorOrigins_resolve, type DoorOrigins } from './origin.js';

/** Everything a porter needs to know, resolved. */
export interface PorterConfig {
  /** The one CUBE this door serves, API base with its trailing slash. */
  cubeUrl: string;
  /** Where each identity's four directories live, one subtree per identity. */
  stateDir: string;
  /** The address the porter listens on; loopback unless a front says otherwise. */
  host: string;
  /** The port the porter listens on. */
  port: number;
  /** The chell entry to start a session with (`dist/index.js`). */
  chellEntry: string;
  /**
   * The origins a browser reaches this door as (`PORTER_PUBLIC_ORIGIN`), and
   * whether the operator named them; absent, this machine's own names at
   * the port (origin.ts). A request on the cookie must come from one.
   */
  origins?: DoorOrigins;
  /**
   * The proxies whose forwarded headers are believed (`PORTER_TRUSTED_PROXIES`):
   * addresses, CIDR ranges, or `loopback`, `linklocal`, `uniquelocal`.
   * Absent or empty, none: a request is from the socket's own peer.
   */
  trustedProxies?: ReadonlyArray<string>;
  /** What the door signs its cookie with. */
  secret: string;
  /** Whether the secret was made up at start: cookies die with this porter. */
  secretGenerated: boolean;
  /** How long a browser stays let in, in hours. */
  cookieHours: number;
  /** How long a session may stand with no surface on it before it is ended, in hours. */
  idleHours: number;
  /** How long a door token lives from its minting, in days; a fixed horizon, never slid. */
  tokenDays: number;
  /** The door's token store: hashes and names, mode 0600, in the porter's own state. */
  tokensFile: string;
  /**
   * A folder of sounds served in place of the page's own (`sounds/<name>`),
   * when the deployment has them: sounds of its own, kept outside the
   * install so an upgrade does not take them away. Null when none.
   */
  soundsDir: string | null;
  /**
   * Where sessions run: beside this porter (`local`, the default) or in
   * berths the berth launcher starts (`launcher`), when the deployment
   * turns it on; with it, where the launcher listens and the file holding
   * the secret porter carries to it.
   */
  berths: BerthsConfig;
  /** The name the door's cookie goes by: porter's own when unsaid; tug's (`tug_session`) in tug. */
  cookieName?: string;
}

/** Where sessions run: beside this porter, or in berths the launcher starts. */
export type BerthsConfig = LocalBerths | LauncherBerths;

/** Sessions beside this porter. */
interface LocalBerths {
  /** Beside this porter. */
  mode: 'local';
}

/** Sessions in berths the berth launcher starts. */
interface LauncherBerths {
  /** In berths. */
  mode: 'launcher';
  /** Where the launcher listens. */
  listen: string;
  /** The file holding the secret porter carries to it. */
  secretFile: string;
}

/** The environment a porter reads: the deploy contract's names (menu) and where its state goes by default. */
export type PorterEnv = PorterDeployEnv & { XDG_STATE_HOME?: string };

/**
 * Where the door's token store is: `PORTER_TOKENS_FILE`, else beside the
 * session directories (which the adopt scan skips as a file). The CLI's
 * token verbs resolve it the same way the serving porter does.
 *
 * @param env - The environment.
 * @returns The file's path.
 */
export function porterTokensFile_resolve(env: PorterEnv): string {
  return env.PORTER_TOKENS_FILE !== undefined && env.PORTER_TOKENS_FILE.length > 0 ? env.PORTER_TOKENS_FILE : join(porterStateRoot_resolve(env), 'tokens.json');
}

/**
 * How long a browser stays let in when the deployment does not say: a day,
 * the same span an idle session lives, so a cookie and the session it
 * names die together. CUBE's tokens carry no expiry of their own to follow.
 */
export const PORTER_DEFAULT_COOKIE_HOURS: number = 24;

/**
 * How long a session stands with nobody on it before the porter ends it:
 * a day, the same as the cookie, so the two die together. Ending is the
 * process only — the identity's state directory stays, and the next login
 * boots warm from it.
 */
export const PORTER_DEFAULT_IDLE_HOURS: number = 24;

/** How long a door token lives when the operator set nothing: a month, then a human logs in again. */
export const PORTER_DEFAULT_TOKEN_DAYS: number = 30;

/**
 * Finds the chell this porter will start sessions with: the one installed
 * beside it, by the package's own entry.
 *
 * @returns The absolute path of chell's entry script.
 */
export function chellEntry_locate(): string {
  const require: NodeRequire = createRequire(import.meta.url);
  return require.resolve('@fnndsc/chell');
}

/**
 * The stratus daemon's entry beside this porter, when stratus is installed:
 * what `:stratus oci` starts.
 *
 * @returns Its path, or null when this porter carries no stratus.
 */
export function stratusEntry_locate(): string | null {
  const require: NodeRequire = createRequire(import.meta.url);
  try {
    const manifest: string = require.resolve('@fnndsc/stratus/package.json');
    return join(dirname(manifest), 'dist', 'stratus.js');
  } catch {
    return null;
  }
}

/** The ranges a proxy may be named by, besides an address or a CIDR range. */
const PROXY_RANGES: ReadonlySet<string> = new Set(['loopback', 'linklocal', 'uniquelocal']);

/**
 * Reads the proxies whose forwarded headers the door believes.
 *
 * @param configured - `PORTER_TRUSTED_PROXIES`: addresses, CIDR ranges, or `loopback`, `linklocal`, `uniquelocal`, comma-separated.
 * @returns The list; empty when unsaid.
 * @throws {Error} When an entry is none of those.
 */
export function trustedProxies_read(configured: string | undefined): string[] {
  const named: string[] = (configured ?? '').split(',').map((one: string): string => one.trim()).filter((one: string): boolean => one !== '');
  for (const one of named) {
    const [address, bits, more] = one.split('/');
    const family: number = isIP(address ?? '');
    const ranged: boolean = bits === undefined || (/^\d{1,3}$/.test(bits) && Number(bits) <= (family === 4 ? 32 : 128));
    if (PROXY_RANGES.has(one) || (family !== 0 && ranged && more === undefined)) continue;
    throw new Error(`PORTER_TRUSTED_PROXIES is an address, a CIDR range, or loopback, linklocal or uniquelocal; not ${one}`);
  }
  return named;
}

/** Resolved signing secret and whether it was generated for this run. */
interface ResolvedSecret {
  /** Cookie signing secret. */
  secret: string;
  /** True when the secret was generated at startup. */
  secretGenerated: boolean;
}

/**
 * Validates and normalizes `PORTER_CUBE_URL`.
 *
 * @param raw - Raw `PORTER_CUBE_URL` value.
 * @returns Normalized CUBE URL with trailing slash.
 * @throws {Error} When missing or not a valid URL.
 */
function cubeUrl_resolve(raw: string | undefined): string {
  if (raw === undefined || raw.length === 0) {
    throw new Error('PORTER_CUBE_URL is required: the one CUBE this door serves, e.g. https://cube.example.org/api/v1/');
  }
  try {
    new URL(raw);
  } catch {
    throw new Error(`PORTER_CUBE_URL is not a URL: ${raw}`);
  }
  return raw.endsWith('/') ? raw : `${raw}/`;
}

/**
 * Parses a positive finite span from an environment variable or its default.
 *
 * @param raw - Raw env value.
 * @param fallback - Default value when `raw` is unset.
 * @param name - Variable name for error reporting.
 * @param unit - Unit name for error reporting.
 * @returns The parsed positive number.
 * @throws {Error} When not a positive finite number.
 */
function positiveSpan_parse(raw: string | undefined, fallback: number, name: string, unit: string): number {
  const text: string = raw ?? String(fallback);
  const value: number = Number(text);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} is not a span of ${unit}: ${text}`);
  }
  return value;
}

/**
 * Parses and validates `PORTER_PORT`.
 *
 * @param raw - Raw `PORTER_PORT` value.
 * @returns Validated port number.
 * @throws {Error} When not a valid TCP port.
 */
function port_parse(raw: string | undefined): number {
  const portText: string = raw ?? String(PORTER_DEFAULT_PORT);
  const port: number = Number(portText);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`PORTER_PORT is not a port: ${portText}`);
  }
  return port;
}

/**
 * Validates that `PORTER_SECRET`, when provided, is at least 20 characters long.
 *
 * @param raw - Raw `PORTER_SECRET` value.
 * @throws {Error} When `raw` is shorter than 20 characters.
 */
function secret_validate(raw: string | undefined): void {
  if (raw !== undefined && raw.length < 20) {
    throw new Error('PORTER_SECRET is too short: give at least 20 characters, or none to have one made up per start');
  }
}

/**
 * Resolves the cookie signing secret from validated `PORTER_SECRET` or generates one.
 *
 * @param raw - Validated `PORTER_SECRET` value.
 * @returns The resolved secret and whether it was generated.
 */
function secret_resolve(raw: string | undefined): ResolvedSecret {
  if (raw !== undefined && raw.length >= 20) return { secret: raw, secretGenerated: false };
  return { secret: randomBytes(32).toString('hex'), secretGenerated: true };
}

/**
 * Resolves the berth mode (`local` or `launcher`) from the environment.
 *
 * @param env - Process environment.
 * @returns The resolved berth configuration.
 * @throws {Error} When `PORTER_BERTHS` or launcher settings are invalid.
 */
function berthsConfig_resolve(env: PorterEnv): PorterConfig['berths'] {
  const berthsMode: string = env.PORTER_BERTHS ?? 'local';
  if (berthsMode !== 'local' && berthsMode !== 'launcher') throw new Error(`PORTER_BERTHS is local or launcher, not ${berthsMode}`);
  if (berthsMode === 'local') return { mode: 'local' };
  const listen: string | undefined = env.PORTER_LAUNCHER;
  const secretFile: string | undefined = env.PORTER_LAUNCHER_SECRET_FILE;
  if (!listen || !secretFile) {
    throw new Error('PORTER_BERTHS=launcher needs PORTER_LAUNCHER (the launcher\'s socket, 127.0.0.1:<port>, or its cluster service) and PORTER_LAUNCHER_SECRET_FILE');
  }
  return { mode: 'launcher', listen, secretFile };
}

/**
 * Resolves the porter's configuration from the environment.
 *
 * @param env - The environment; `process.env` in production.
 * @param locateChell - How to find chell when the environment does not say.
 * @returns The resolved configuration.
 * @throws {Error} When the one fact with no default — the CUBE — is missing
 *   or not a URL, or the port is not a number.
 */
export function porterConfig_resolve(env: PorterEnv, locateChell: () => string = chellEntry_locate): PorterConfig {
  const cubeUrl: string = cubeUrl_resolve(env.PORTER_CUBE_URL);
  const port: number = port_parse(env.PORTER_PORT);
  const cookieHours: number = positiveSpan_parse(env.PORTER_COOKIE_HOURS, PORTER_DEFAULT_COOKIE_HOURS, 'PORTER_COOKIE_HOURS', 'hours');
  const idleHours: number = positiveSpan_parse(env.PORTER_IDLE_HOURS, PORTER_DEFAULT_IDLE_HOURS, 'PORTER_IDLE_HOURS', 'hours');
  const tokenDays: number = positiveSpan_parse(env.PORTER_TOKEN_DAYS, PORTER_DEFAULT_TOKEN_DAYS, 'PORTER_TOKEN_DAYS', 'days');
  const stateDir: string = porterStateRoot_resolve(env);
  secret_validate(env.PORTER_SECRET);
  const berths: PorterConfig['berths'] = berthsConfig_resolve(env);
  const host: string = env.PORTER_HOST ?? '127.0.0.1';
  const origins: DoorOrigins = doorOrigins_resolve(env.PORTER_PUBLIC_ORIGIN, port);
  const trustedProxies: string[] = trustedProxies_read(env.PORTER_TRUSTED_PROXIES);
  const chellEntry: string = env.PORTER_CHELL ?? locateChell();
  const { secret, secretGenerated } = secret_resolve(env.PORTER_SECRET);
  return {
    cubeUrl,
    stateDir,
    host,
    port,
    origins,
    trustedProxies,
    chellEntry,
    secret,
    secretGenerated,
    cookieHours,
    idleHours,
    tokenDays,
    // Beside the session directories, which the adopt scan skips as a file.
    tokensFile: porterTokensFile_resolve(env),
    soundsDir: env.PORTER_SOUNDS_DIR ? env.PORTER_SOUNDS_DIR : null,
    berths,
  };
}
