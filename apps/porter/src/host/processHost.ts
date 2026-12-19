/**
 * @file Sessions as child processes on this host, one per identity, each in
 * four directories of its own.
 *
 * A session is `chell --daemon <user>@<url> --auth-token-stdin`: the token
 * on stdin, one line, never argv; the config, runtime, cache and tmp
 * directories under the porter's state, keyed by the identity's berth key,
 * because a daemon that shares any of them with another identity's has cost
 * real sessions their working directory. The child's berth lands in its own
 * runtime directory, and that is where the host reads it back.
 *
 * The boot's stdout and stderr are kept, line by line, for as long as the
 * child lives: a greeter that attaches late replays them, one that is there
 * follows them, and the terminal boot and the browser boot are the same
 * text.
 *
 * @module
 */
import { spawn as childSpawn, type ChildProcess } from 'node:child_process';
import { closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, existsSync, realpathSync, type Dirent, type Stats } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { berthFolder_pathIn, berthFolder_read, berthInstance_probe, berthKey_compute, closing_write, porterSessionRuntime_path, trustedRoot_settle, type BerthLiveness, type LocatedBerth, type OwnFolder, type OwnRefusal } from '@fnndsc/calypso/berth';
import { ELEVATION_CONFIRM_ENV, ELEVATION_URL_ENV, ELEVATION_USER_ENV } from '@fnndsc/calypso/settings';
import { recordFile_write } from '@fnndsc/fond';
import { sessionEnv_build } from './sessionEnv.js';
import { restartLine_render, type Berth, type BootLine, type BootListener, type BootReport, type ElevationDoorInfo, type RestartWhy, type SessionHost, type SessionSighting, type StratusCredentials } from './sessionHost.js';
import { bootLine_note } from './bootLines.js';

// The boot lines' parse, the token taken out, and how many are kept are shared with the launcher's host.
export { BOOT_LINES_KEPT, bootLine_redact, bootRow_parse, type BootRow } from './bootLines.js';


/** How long a restart waits for the old daemon to go before it gives up. */
export const STOP_WAIT_MS: number = 15_000;

/** How long a daemon that outlived that wait is given to go once it has been killed. */
export const KILL_WAIT_MS: number = 5_000;

/** A process this host did not start, signalled by pid. */
interface SignalledPid {
  /** The pid. */
  pid: number;
  /** When that process started, as the host's kernel says it, or null where it cannot be told. */
  started: string | null;
}

/**
 * Reads when a process started, from `/proc`: with the pid, it says which
 * process this is, since a pid is given to another once its process is gone.
 *
 * @param pid - The pid.
 * @returns The start time as the kernel keeps it (clock ticks since boot); null when there is no such process; undefined when it cannot be told (no `/proc`, or its entry cannot be read).
 */
function processStart_read(pid: number): string | null | undefined {
  try {
    const stat: string = readFileSync(`/proc/${String(pid)}/stat`, 'utf-8');
    // The command's name is in brackets and may hold spaces: the fields are counted after it.
    const fields: string[] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return fields[19];
  } catch (error: unknown) {
    const missing: boolean = typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
    // Not there, on a host that has a `/proc`: no such process. Anything else is not knowing.
    return missing && existsSync('/proc/self/stat') ? null : undefined;
  }
}

/** Said when a daemon stops answering and its exit cannot be proved. */
const STOP_SILENT: string = 'the calypso daemon no longer answers, but its exit could not be confirmed (its process cannot be read from /proc)';

/** What is known of a signalled daemon: gone, still there, or silent with its exit not provable. */
type StopState = 'gone' | 'there' | 'silent';

/** The four directories a session owns. */
export interface SessionDirs {
  config: string;
  runtime: string;
  cache: string;
  tmp: string;
}

/** What the host needs of a child it started. */
export interface SpawnedSession {
  pid: number | undefined;
  stdout: NodeJS.ReadableStream | null;
  stderr: NodeJS.ReadableStream | null;
  stdin: NodeJS.WritableStream | null;
  exitCode: number | null;
  /** The signal that ended it, when one did (`exitCode` stays null then). */
  signalCode?: NodeJS.Signals | null;
  kill(signal?: NodeJS.Signals): boolean;
  once(event: 'exit' | 'error', listener: ((code: number | null) => void) & ((error: Error) => void)): unknown;
}

/** A process spawner with the shape of `child_process.spawn`. */
export type SessionSpawn = (command: string, args: string[], options: { env: NodeJS.ProcessEnv; stdio: ['pipe', 'pipe', 'pipe'] }) => SpawnedSession;

/** Whether a berth's daemon answers on the wire. */
export type LivenessProbe = (berth: Berth) => Promise<BerthLiveness>;

/** What the process host is built from. */
export interface ProcessHostOptions {
  /** Where each identity's subtree goes. */
  stateDir: string;
  /** The chell entry to run. */
  chellEntry: string;
  /** The stratus entry, when this porter can start a stratus session (`:stratus oci`). */
  stratusEntry?: string | null;
  /** Words every stratus session is started with besides its config and tier (tug's `--fake`, `--profile <name>`). */
  stratusArgs?: ReadonlyArray<string>;
  /**
   * The HOME a session is given in place of its own folder's (tug: the operator's own, where `~` in their OCI
   * config, their SSH key and their Red Hat account resolve); every session gets its own when unsaid.
   */
  sessionHome?: string;
  /**
   * The XDG_STATE_HOME a session is given in place of its own folder's (tug: the operator's own, so its stratus keeps
   * its records where a stratus started by hand does, `$XDG_STATE_HOME/stratus`); its own when unsaid.
   */
  sessionStateHome?: string;
  /** The spawner; `child_process.spawn` by default. */
  spawn?: SessionSpawn;
  /** The liveness probe; the berth's instance proof by default (`berthInstance_probe`). */
  alive?: LivenessProbe;
  /** How long a boot may take before it is called failed, in ms. */
  bootTimeoutMs?: number;
  /** How often to look for the berth while booting, in ms. */
  pollMs?: number;
  /** How to signal a process this host did not start; `process.kill` by default. */
  kill?: (pid: number, signal: NodeJS.Signals) => void;
  /** How long a daemon asked to stop is waited for before it is killed, in ms. */
  stopWaitMs?: number;
  /** The filesystem calls that settle a session's folders (a test's double; node's own otherwise). */
  settleFs?: SettleFs;
  /** How long a killed daemon is waited for before the stop is called failed, in ms. */
  killWaitMs?: number;
  /** When a process started (which process a pid is); `/proc` by default. Null: there is no such process. Undefined: it cannot be told. */
  processStart_read?: (pid: number) => string | null | undefined;
}

/** One session this host knows about. */
/**
 * What a session is started as: a chell daemon for a ChRIS login, or a
 * stratus daemon for the same person's cloud.
 */
export type SessionLaunch = ChrisLaunch | StratusLaunch;

/** A chell daemon for a ChRIS login. */
interface ChrisLaunch {
  /** Its kind. */
  kind: 'chris';
  /** The CUBE user. */
  user: string;
  /** The CUBE. */
  cubeUrl: string;
  /** The token the door minted, or null to boot on the one the session saved. */
  token: string | null;
}

/** A stratus daemon for the same person's cloud, or tug's. */
interface StratusLaunch {
  /** Its kind. */
  kind: 'stratus';
  /** The person's OCI config, Red Hat service account and SSH public key. */
  creds: StratusCredentials;
  /** Whether it has the tasks tier. */
  spend: boolean;
  /** Where a READ session is raised. */
  door?: ElevationDoorInfo;
}

export type { ElevationDoorInfo };

interface SessionRecord {
  identity: string;
  child: SpawnedSession | null;
  /** The daemon's pid when adopted from its berth rather than started here. */
  adoptedPid: number | null;
  /** When the adopted process started, as read at adoption and never since: a start is the proof the pid is held to; null (no such process then) and undefined (it could not be read) are no proof, and nothing read later takes their place. */
  adoptedStart?: string | null | undefined;
  lines: BootLine[];
  /** The next row number. */
  serial: number;
  /** Rows still open (`[PENDING]`, `[RETRY]`), by label, to the row they hold. */
  open: Map<string, number>;
  state: 'booting' | 'ready' | 'failed';
  reason?: string;
  listeners: Set<BootListener>;
  starting: Promise<Berth> | null;
}

/** Default spawner: a real child with piped streams. */
const spawn_real: SessionSpawn = (command: string, args: string[], options: { env: NodeJS.ProcessEnv; stdio: ['pipe', 'pipe', 'pipe'] }): SpawnedSession => {
  const child: ChildProcess = childSpawn(command, args, { env: options.env, stdio: options.stdio });
  return child as unknown as SpawnedSession;
};

/**
 * Splits a stream's chunks into lines, handing over each complete one.
 *
 * @param stream - The stream to read.
 * @param onLine - Told each line without its ending.
 */
function stream_lines(stream: NodeJS.ReadableStream | null, onLine: (line: string) => void): void {
  if (stream === null) return;
  let buffered: string = '';
  stream.on('data', (chunk: Buffer | string): void => {
    buffered += chunk.toString();
    let cut: number = buffered.indexOf('\n');
    while (cut !== -1) {
      onLine(buffered.slice(0, cut).replace(/\r$/, ''));
      buffered = buffered.slice(cut + 1);
      cut = buffered.indexOf('\n');
    }
  });
  stream.on('end', (): void => {
    if (buffered.length > 0) onLine(buffered);
    buffered = '';
  });
}

/** A session's folders, settled: its directories, its root, and its own names for home, state and data. */
interface SettledFolders {
  /** The four directories porter names for it. */
  dirs: SessionDirs;
  /** The folder all of them are in. */
  root: string;
  /** HOME, XDG_STATE_HOME and XDG_DATA_HOME, the session's own. */
  own: Record<string, string>;
}

/**
 * Which folder: its device and inode, as the open handle saw them.
 *
 * @example
 * ```ts
 * const rootId: FolderId = sessionDir_settle(root, stateDir);
 * sessionDir_settle(join(root, 'home'), root, undefined, rootId);
 * ```
 */
export interface FolderId {
  /** The device. */
  dev: number;
  /** The inode. */
  ino: number;
}

/** How a session's folder is made. */
interface FolderMaking {
  /** Its parents too. */
  recursive: true;
  /** The mode it is made with. */
  mode: number;
}

/**
 * The filesystem calls settling a folder makes: node's own, or a double that
 * shows which object each one reached.
 *
 * @example
 * ```ts
 * const recorded: SettleFs = { ...nodeCalls, open_chmod: (fd, mode) => { changed.push(fd); fchmodSync(fd, mode); } };
 * sessionDir_settle(dir, root, recorded);
 * ```
 */
export interface SettleFs {
  /** Makes the folder. */
  dir_make: (path: string, options: FolderMaking) => unknown;
  /** Opens it. */
  dir_open: (path: string, flags: number) => number;
  /** Reads what is open. */
  open_stat: (fd: number) => Stats;
  /** Changes what is open. */
  open_chmod: (fd: number, mode: number) => void;
  /** Reads what a name names, without following it. */
  name_stat: (path: string) => Stats;
  /** Where a name leads. */
  path_real: (path: string) => string;
  /** Closes what was opened. */
  open_close: (fd: number) => void;
}

/** Node's own filesystem calls. */
const SETTLE_FS: SettleFs = {
  dir_make: (path: string, options: FolderMaking): unknown => mkdirSync(path, options),
  dir_open: (path: string, flags: number): number => openSync(path, flags),
  open_stat: (fd: number): Stats => fstatSync(fd),
  open_chmod: (fd: number, mode: number): void => { fchmodSync(fd, mode); },
  name_stat: (path: string): Stats => lstatSync(path),
  path_real: (path: string): string => realpathSync(path),
  open_close: (fd: number): void => { closeSync(fd); },
};

/**
 * Writes the file naming a session's identity as a fresh private file put
 * in its place: written whole to a new name made exclusively, 0600, then
 * renamed over the old one, so no file standing at the name (a link, or a
 * second name of another file) is ever written into.
 *
 * @param path - The file.
 * @param identity - The identity it names.
 * @throws {Error} When the file cannot be written whole; the fresh file is removed.
 *
 * @example
 * ```ts
 * identityFile_write('/var/lib/porter/ab12/identity', 'stratus:oci@me@https://cube.example.org/api/v1/');
 * ```
 */
export function identityFile_write(path: string, identity: string): void {
  // The one writer: a fresh temporary, never outliving a write that did not land, so a refused start leaves nothing.
  recordFile_write(path, `${identity}\n`, { mode: 0o600 });
}

/** The most an identity file holds: an identity is a short line. */
const IDENTITY_FILE_MAX: number = 4096;

/**
 * Reads the file naming a session's identity, through a descriptor opened
 * without following a link and without waiting, as a regular file of this
 * account's that holds one short line.
 *
 * @param path - The file.
 * @returns The identity; undefined when there is no file; null when what is there is not such a file.
 *
 * @example
 * ```ts
 * identityFile_read('/var/lib/porter/ab12/identity'); // 'stratus:oci@me@https://cube.example.org/api/v1/'
 * ```
 */
export function identityFile_read(path: string): string | null | undefined {
  let handle: number;
  try {
    handle = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : null;
  }
  try {
    const found: Stats = fstatSync(handle);
    if (!found.isFile() || found.size > IDENTITY_FILE_MAX || (typeof process.getuid === 'function' && found.uid !== process.getuid())) return null;
    const bytes: Buffer = Buffer.alloc(found.size);
    // A read short of the size it said is not the file it said it was.
    if (readSync(handle, bytes, 0, found.size, 0) !== found.size) return null;
    const text: string = bytes.toString('utf-8').trim();
    return text.length > 0 && !text.includes('\n') ? text : null;
  } catch {
    return null;
  } finally {
    closeSync(handle);
  }
}

/**
 * Shows that a folder's own parent is still the folder verified before it.
 * Asked of `<dir>/..`, not of the parent's name: `join` would fold the
 * parent away and ask of the name, which a replacement would answer.
 *
 * @param dir - The folder, already opened.
 * @param parent - What its parent was verified as.
 * @param fs - The filesystem calls.
 * @throws {Error} When the parent is another folder now.
 *
 * @example
 * ```ts
 * parent_confirm('/var/lib/porter/ab12/home', rootId, SETTLE_FS);
 * ```
 */
function parent_confirm(dir: string, parent: FolderId, fs: SettleFs): void {
  const above: Stats = fs.name_stat(`${dir}${sep}..`);
  if (above.dev !== parent.dev || above.ino !== parent.ino) throw new Error(`the session folder ${dir} is no longer under the folder that was checked`);
}

/**
 * Shows that a name still names the folder held open.
 *
 * @param dir - The name.
 * @param found - What the open handle saw.
 * @param fs - The filesystem calls.
 * @throws {Error} When the name is a link now, or names another folder.
 *
 * @example
 * ```ts
 * name_confirm('/var/lib/porter/ab12/home', found, SETTLE_FS);
 * ```
 */
function name_confirm(dir: string, found: Stats, fs: SettleFs): void {
  const named: Stats = fs.name_stat(dir);
  if (named.isSymbolicLink() || named.dev !== found.dev || named.ino !== found.ino) throw new Error(`the session folder ${dir} changed while it was checked`);
}

/**
 * Leaves an open folder 0700, every mode bit counted (setgid and sticky
 * among them), changed through its handle and read back through it.
 *
 * @param handle - The open folder.
 * @param found - What it was seen as.
 * @param dir - Its name, for the words.
 * @param fs - The filesystem calls.
 * @returns What it is now.
 * @throws {Error} When it cannot be made 0700.
 *
 * @example
 * ```ts
 * found = mode_tighten(handle, found, dir, SETTLE_FS);
 * ```
 */
function mode_tighten(handle: number, found: Stats, dir: string, fs: SettleFs): Stats {
  if ((found.mode & 0o7777) === 0o700) return found;
  fs.open_chmod(handle, 0o700);
  const now: Stats = fs.open_stat(handle);
  if ((now.mode & 0o7777) !== 0o700) throw new Error(`the session folder ${dir} could not be made private`);
  return now;
}

/**
 * The path through which a folder held open is reached as that folder:
 * `/proc/self/fd/<fd>`, which on Linux resolves to the opened folder itself
 * whatever has since been put at its name. Where there is no such path, or
 * it does not answer as the folder held, there is nothing safe to make the
 * session's folders through, and setup refuses before making any.
 *
 * @param fd - The open folder.
 * @param fs - The filesystem calls.
 * @returns The path to make things in it through.
 * @throws {Error} When the host gives no path to the open folder itself.
 *
 * @example
 * ```ts
 * anchor_find(rootFd, SETTLE_FS); // '/proc/self/fd/23'
 * ```
 */
function anchor_find(fd: number, fs: SettleFs): string {
  const through: string = `/proc/self/fd/${String(fd)}`;
  let seen: Stats;
  try {
    seen = fs.name_stat(`${through}/.`);
  } catch {
    throw new Error('this host gives no path to an open folder (/proc/self/fd), so a session beside porter cannot be set up safely; run sessions in berths (PORTER_BERTHS=launcher)');
  }
  const held: Stats = fs.open_stat(fd);
  if (seen.dev !== held.dev || seen.ino !== held.ino) throw new Error('/proc/self/fd does not lead to the folder held open, so a session beside porter cannot be set up safely');
  return through;
}

/**
 * Makes a session's folder, or settles one already there: it must be a real
 * folder (not a link), this account's, inside `within`, and it is left 0700
 * whatever mode it had. The folder is opened as a directory without
 * following a link at its own name, and looked at, and tightened, through
 * that open handle: what is checked is what is changed. Its name must still
 * name that same folder afterwards, or the start is refused.
 *
 * @param dir - The folder.
 * @param within - The folder it must lie inside.
 * @param fs - The filesystem calls, node's own unless a test gives a double.
 * @param parent - The folder `within` was verified as: the opened folder's parent must still be it.
 * @returns Which folder was settled (device and inode), for its own children to be checked against.
 * @throws {Error} When the path is a link, not a folder, another account's, outside `within`, or no longer the folder checked.
 *
 * @example
 * ```ts
 * sessionDir_settle('/var/lib/porter/ab12/home', '/var/lib/porter/ab12');
 * ```
 */
export function sessionDir_settle(dir: string, within: string, fs: SettleFs = SETTLE_FS, parent?: FolderId): FolderId {
  // Asked of the names first, so nothing is made outside `within` by a path that leaves it.
  if (!resolve(dir).startsWith(`${resolve(within)}${sep}`)) throw new Error(`the session folder ${dir} lies outside ${within}`);
  fs.dir_make(dir, { recursive: true, mode: 0o700 });
  let handle: number;
  try {
    handle = fs.dir_open(dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  } catch {
    throw new Error(`the session folder ${dir} is not a folder of its own`);
  }
  try {
    let found: Stats = fs.open_stat(handle);
    if (!found.isDirectory()) throw new Error(`the session folder ${dir} is not a folder of its own`);
    // Opened under the folder that was verified, not one put in its place since: asked before anything is changed.
    if (parent !== undefined) parent_confirm(dir, parent, fs);
    if (typeof process.getuid === 'function' && found.uid !== process.getuid()) throw new Error(`the session folder ${dir} belongs to another account`);
    if (!fs.path_real(dir).startsWith(`${fs.path_real(within)}${sep}`)) throw new Error(`the session folder ${dir} lies outside ${within}`);
    // The name still names what is open, asked before anything is changed and again after (agy, attack 0c).
    name_confirm(dir, found, fs);
    // Every mode bit, setgid and sticky among them: the folder is its owner's, and nothing else.
    found = mode_tighten(handle, found, dir, fs);
    name_confirm(dir, found, fs);
    return { dev: found.dev, ino: found.ino };
  } finally {
    fs.open_close(handle);
  }
}

/**
 * A state root held: the path every later use names.
 *
 * @example
 * ```ts
 * const held: StateRootHeld = { ok: true, path: '/home/me/.local/state/porter' };
 * ```
 */
export interface StateRootHeld {
  /** Held. */
  ok: true;
  /** The root, every link on the way resolved. */
  path: string;
}

/**
 * A state root refused: what to say to the operator.
 *
 * @example
 * ```ts
 * if (!root.ok) console.error(root.said);
 * ```
 */
export interface StateRootRefused {
  /** Refused. */
  ok: false;
  /** The refusal, the folder in the way and the remedies. */
  said: string;
}

/**
 * A state root held, or why not in words for the operator.
 *
 * @example
 * ```ts
 * const root: StateRoot = stateRoot_settle(config.stateDir);
 * ```
 */
export type StateRoot = StateRootHeld | StateRootRefused;

/**
 * Holds porter's state root (`trustedRoot_settle`): the path every later use names, or why porter may not keep
 * sessions under it, with the first folder on the way another account could change and the remedies. With such a
 * folder on the way, another account could put links in place of a session's folder and send one person's browser
 * to another person's daemon. A root not made yet, below trusted folders, is a first start.
 *
 * @param stateDir - The state root as configured.
 * @param uid - This account's uid (a test's seam).
 * @returns The resolved root, or what to say.
 *
 * @example
 * ```ts
 * const root: StateRoot = stateRoot_settle(config.stateDir);
 * if (!root.ok) { console.error(root.said); process.exit(1); }
 * ```
 */
export function stateRoot_settle(stateDir: string, uid?: number | null): StateRoot {
  const held: OwnFolder | OwnRefusal = uid === undefined ? trustedRoot_settle(stateDir) : trustedRoot_settle(stateDir, uid);
  if (held.ok) return held;
  const folder: string = held.reason.slice(0, held.reason.lastIndexOf(': '));
  const remedy: string[] = folderMode_isFault(held.reason, folder, uid === undefined ? process.getuid?.() ?? null : uid)
    ? [
        `    Either take group and other write off that folder (chmod go-w ${folder}), if nothing there needs it,`,
        '    or set PORTER_STATE_DIR to a folder on a trusted path. Sessions already kept under the old folder stay there; they are not moved.',
      ]
    : ['    Set PORTER_STATE_DIR to a folder of porter\'s own on a trusted path. Sessions already kept under the old folder stay there; they are not moved.'];
  return {
    ok: false,
    said: [
      `[!] porter's state folder ${stateDir} is not on a trusted path: ${held.reason}.`,
      '    Another account could put links in place of a session\'s folder there and send one person\'s browser to another person\'s daemon, so porter keeps no sessions under it.',
      ...remedy,
    ].join('\n'),
  };
}

/**
 * Whether a refusal's fault is a folder's write bits that its owner may take off: the folder is open to other
 * accounts, is this account's own, and is not sticky (a shared sticky folder such as `/tmp` is meant to be open;
 * the remedy there is a folder of porter's own, never a mode change).
 *
 * @param reason - The refusal.
 * @param folder - The folder it names.
 * @param uid - This account's uid.
 * @returns True when `chmod go-w` is the remedy.
 */
function folderMode_isFault(reason: string, folder: string, uid: number | null): boolean {
  if (!reason.endsWith(': open to other accounts')) return false;
  try {
    const stats: Stats = lstatSync(folder);
    return stats.isDirectory() && (uid === null || stats.uid === uid) && (stats.mode & 0o1000) === 0;
  } catch {
    return false;
  }
}

/** A record and what its probe said. */
interface JudgedBerth {
  /** The record. */
  berth: Berth;
  /** What the probe said. */
  liveness: BerthLiveness;
}

/**
 * Probes every record of one session and chooses: the first live, else the first unverified, else the first dead.
 *
 * @param berths - The session's records.
 * @param probe - The liveness probe.
 * @returns The choice, or null when there are none.
 */
async function berths_judge(berths: Berth[], probe: LivenessProbe): Promise<JudgedBerth | null> {
  let unverified: JudgedBerth | null = null;
  let dead: JudgedBerth | null = null;
  for (const berth of berths) {
    const liveness: BerthLiveness = await probe(berth);
    if (liveness === 'live') return { berth, liveness };
    if (liveness === 'unverified') unverified ??= { berth, liveness };
    else dead ??= { berth, liveness };
  }
  return unverified ?? dead;
}

/**
 * The environment naming a stratus session's door: a READ session asks the person's password once at their CUBE
 * (D14), or, at tug's local door, asks them to confirm; MANAGE after, until they leave it.
 *
 * @param door - The door.
 * @returns The variables calypso reads (`elevation_read`).
 *
 * @example
 * ```ts
 * elevationEnv_build({ confirm: true, user: 'me' }); // { CALYPSO_ELEVATION_CONFIRM: 'me' }
 * ```
 */
export function elevationEnv_build(door: ElevationDoorInfo): Record<string, string> {
  return 'confirm' in door ? { [ELEVATION_CONFIRM_ENV]: door.user } : { [ELEVATION_URL_ENV]: door.cubeUrl, [ELEVATION_USER_ENV]: door.user };
}

/** Sessions as child processes on this host. */
export class ProcessHost implements SessionHost {
  private readonly stateDir: string;
  private readonly chellEntry: string;
  private readonly stratusEntry: string | null;
  private readonly stratusArgs: ReadonlyArray<string>;
  private readonly sessionHome: string | undefined;
  private readonly sessionStateHome: string | undefined;
  private readonly spawner: SessionSpawn;
  /** Whether each stratus session was started with the tasks tier. */
  private readonly armed: Map<string, boolean> = new Map();
  private readonly alive: LivenessProbe;
  private readonly bootTimeoutMs: number;
  private readonly pollMs: number;
  private readonly kill: (pid: number, signal: NodeJS.Signals) => void;
  private readonly stopWaitMs: number;
  private readonly settleFs: SettleFs | undefined;
  private readonly killWaitMs: number;
  private readonly startReader: (pid: number) => string | null | undefined;
  private readonly sessions: Map<string, SessionRecord> = new Map();

  constructor(options: ProcessHostOptions) {
    this.stateDir = options.stateDir;
    this.chellEntry = options.chellEntry;
    this.stratusEntry = options.stratusEntry ?? null;
    this.stratusArgs = options.stratusArgs ?? [];
    this.sessionHome = options.sessionHome;
    this.sessionStateHome = options.sessionStateHome;
    this.spawner = options.spawn ?? spawn_real;
    this.alive = options.alive ?? berthInstance_probe;
    this.bootTimeoutMs = options.bootTimeoutMs ?? 120_000;
    this.pollMs = options.pollMs ?? 250;
    this.kill = options.kill ?? ((pid: number, signal: NodeJS.Signals): void => { process.kill(pid, signal); });
    this.stopWaitMs = options.stopWaitMs ?? STOP_WAIT_MS;
    this.settleFs = options.settleFs;
    this.killWaitMs = options.killWaitMs ?? KILL_WAIT_MS;
    this.startReader = options.processStart_read ?? processStart_read;
  }

  /**
   * The four directories an identity's session owns, under the state dir.
   *
   * @param identity - The normalised identity.
   * @returns The directories; not necessarily existing yet.
   */
  public dirs_build(identity: string): SessionDirs {
    const root: string = join(this.stateDir, berthKey_compute(identity));
    return {
      config: join(root, 'config'),
      runtime: porterSessionRuntime_path(this.stateDir, berthKey_compute(identity)),
      cache: join(root, 'cache'),
      tmp: join(root, 'tmp'),
    };
  }

  /**
   * An identity's records in its session folder: every well-formed record of the folder (held to this account
   * through a trusted path, calypso's own reader) that is this session's by its folder's marker or its own
   * identity (`sightingIdentity_read`). A chell daemon names itself by the identity porter knows it by; a stratus
   * daemon by its cloud identity, which only the marker ties to the session.
   *
   * @param identity - The session.
   * @returns Its records, in folder order.
   */
  private berths_read(identity: string): Berth[] {
    const key: string = berthKey_compute(identity);
    return berthFolder_read(berthFolder_pathIn(this.dirs_build(identity).runtime))
      .map((located: LocatedBerth): Berth => located.berth)
      .filter((berth: Berth): boolean => this.sightingIdentity_read(key, berth) === identity);
  }

  /**
   * An identity's record as probed: its first live record, else its first unverified one (an earlier release's
   * daemon that may still run), else its first dead one. Every record of the session is probed before one is
   * chosen, so a record left by an earlier daemon never hides the one that answers.
   *
   * @param identity - The session.
   * @returns The record and what its probe said, or null when the session has none.
   */
  private async berthJudged_read(identity: string): Promise<JudgedBerth | null> {
    return berths_judge(this.berths_read(identity), this.alive);
  }

  /**
   * Whose a sighted berth is: the identity its folder's marker names (a
   * stratus session's), else the berth's own. A marker that is not a file of
   * this account's own, or an identity that is not the folder's own (its key
   * names the folder; a marker copied from another session's folder is not
   * believed), makes the sighting one to skip.
   *
   * @param folder - The session folder's name, its identity's key.
   * @param berth - The berth found in it.
   * @returns The identity, or null to skip the sighting.
   */
  private sightingIdentity_read(folder: string, berth: Berth): string | null {
    const marked: string | null | undefined = identityFile_read(join(this.stateDir, folder, 'identity'));
    if (marked === null) return null;
    const identity: string = marked ?? berth.identity;
    // An empty identity is nobody's (agy, attack 0d): its key would still name a folder.
    if (identity.trim().length === 0) return null;
    return berthKey_compute(identity) === folder ? identity : null;
  }

  /** @inheritdoc */
  public async sessions_adopt(): Promise<SessionSighting[]> {
    const sightings: SessionSighting[] = [];
    let folders: string[];
    try {
      folders = readdirSync(this.stateDir, { withFileTypes: true }).filter((entry: Dirent): boolean => entry.isDirectory()).map((entry: Dirent): string => entry.name);
    } catch (error: unknown) {
      // No state yet is a first start; a root that is there and cannot be listed is not an empty one.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return sightings;
      throw new Error(`porter's state folder ${this.stateDir} could not be listed (${String((error as NodeJS.ErrnoException).code ?? error)})`);
    }
    for (const folder of folders) {
      // One session at a time: a folder that is refused or cannot be read is said by the reader and passed over,
      // never the end of the others.
      const byIdentity: Map<string, Berth[]> = new Map();
      for (const located of berthFolder_read(berthFolder_pathIn(porterSessionRuntime_path(this.stateDir, folder)))) {
        // Whose it is, before anything is asked of it: a sighting not believed is not probed either.
        const identity: string | null = this.sightingIdentity_read(folder, located.berth);
        if (identity !== null) byIdentity.set(identity, [...(byIdentity.get(identity) ?? []), located.berth]);
      }
      for (const [identity, berths] of byIdentity) {
        const judged: JudgedBerth | null = await berths_judge(berths, this.alive);
        if (judged !== null) sightings.push(this.sighting_take(identity, judged));
      }
    }
    return sightings;
  }


  /**
   * Adopts a sighted session when its record proved itself live. An earlier release's daemon cannot prove it is the
   * one its record names: it is said, never adopted, and never started beside.
   *
   * @param identity - The session.
   * @param judged - Its record and what the probe said.
   * @returns The sighting.
   */
  private sighting_take(identity: string, judged: JudgedBerth): SessionSighting {
    const { berth, liveness } = judged;
    const alive: boolean = liveness === 'live';
    if (liveness === 'unverified') this.unverified_say(identity, berth);
    if (alive && !this.sessions.has(identity)) {
      this.sessions.set(identity, {
        identity,
        child: null,
        adoptedPid: berth.pid ?? null,
        adoptedStart: berth.pid !== undefined ? this.startReader(berth.pid) : undefined,
        lines: [],
        serial: 0,
        open: new Map(),
        state: 'ready',
        listeners: new Set(),
        starting: null,
      });
    }
    return { identity, berth, alive, ...(liveness === 'unverified' ? { unverified: true } : {}) };
  }

  /**
   * Whether an identity's record is an earlier release's daemon that may still run, said when it is.
   *
   * @param identity - The session.
   * @returns What was said, or null when nothing stands in the way.
   */
  private async unverified_read(identity: string): Promise<string | null> {
    const judged: JudgedBerth | null = await this.berthJudged_read(identity);
    return judged?.liveness === 'unverified' ? this.unverified_say(identity, judged.berth) : null;
  }

  /**
   * Says, in porter's log, that a session's record is an earlier release's daemon that may still run.
   *
   * @param identity - The session.
   * @param berth - Its record.
   * @returns What was said.
   */
  private unverified_say(identity: string, berth: Berth): string {
    const said: string = `a daemon of an earlier release may still be running for ${identity} at ${berth.url}: it is neither adopted nor started beside. Stop the old daemon from its original terminal (Ctrl-C at the idle daemon prompt) or through its service manager, then retry.`;
    console.error(`[porter] ${said}`);
    return said;
  }

  /** @inheritdoc */
  public async find(identity: string): Promise<Berth | null> {
    const judged: JudgedBerth | null = await this.berthJudged_read(identity);
    return judged?.liveness === 'live' ? judged.berth : null;
  }

  /** @inheritdoc */
  public async spawn(identity: string, user: string, cubeUrl: string, token: string): Promise<Berth> {
    const existing: SessionRecord | undefined = this.sessions.get(identity);
    if (existing?.starting) return existing.starting;
    const record: SessionRecord = {
      identity,
      child: null,
      adoptedPid: null,
      lines: [],
      serial: 0,
      open: new Map(),
      state: 'booting',
      listeners: new Set(),
      starting: null,
    };
    this.sessions.set(identity, record);
    record.starting = (existing === undefined
      ? this.boot_run(record, { kind: 'chris', user, cubeUrl, token })
      : (async (): Promise<Berth> => {
          try {
            await this.daemon_stop(identity, existing, 'restart');
          } catch (error: unknown) {
            ProcessHost.evidence_keep(record, existing);
            return this.boot_end(record, 'failed', error instanceof Error ? error.message : String(error));
          }
          return this.boot_run(record, { kind: 'chris', user, cubeUrl, token });
        })()).finally((): void => { record.starting = null; });
    return record.starting;
  }

  /** @inheritdoc */
  public stratus_refusal(): string | null {
    return this.stratusEntry === null ? 'this porter has no stratus to start' : null;
  }

  /** @inheritdoc */
  public stratus_armed(identity: string): boolean | null {
    return this.armed.get(identity) ?? null;
  }

  /** @inheritdoc */
  public stratus_begin(identity: string, creds: StratusCredentials, spend: boolean, replace: boolean, door?: ElevationDoorInfo): void {
    const existing: SessionRecord | undefined = this.sessions.get(identity);
    if (existing?.starting) return;
    const launch: SessionLaunch = { kind: 'stratus', creds, spend, ...(door === undefined ? {} : { door }) };
    // A session already up is ended first: the tier is chosen when a daemon
    // starts, never changed under it.
    if (replace) {
      this.relaunch_begin(identity, launch, spend ? 'Restarting with the tasks tier: this session may change the cloud and bill' : 'Restarting read-only: this session changes nothing in the cloud');
      return;
    }
    if (existing !== undefined && (existing.child !== null || existing.adoptedPid !== null)) {
      this.relaunch_begin(identity, launch, 'Starting session');
      return;
    }
    const record: SessionRecord = this.record_new(identity);
    this.sessions.set(identity, record);
    record.starting = this.boot_run(record, launch).finally((): void => { record.starting = null; });
    void record.starting.catch((): void => undefined);
  }

  /** A fresh boot record. */
  private record_new(identity: string): SessionRecord {
    return { identity, child: null, adoptedPid: null, lines: [], serial: 0, open: new Map(), state: 'booting', listeners: new Set(), starting: null };
  }

  /** @inheritdoc */
  public spawn_begin(identity: string, user: string, cubeUrl: string, token: string): void {
    // The failure is already on the boot record for whoever follows it; the
    // promise's own rejection has nobody left to reach.
    void this.spawn(identity, user, cubeUrl, token).catch((): void => undefined);
  }

  /**
   * The folders a session is given, each its own: made 0700, or, found
   * already there, a real folder of this account's inside porter's state
   * and left 0700. Every session keeps its home, state and data (a stratus
   * session's clusters, chell's history) beside its other directories, never
   * porter's own, which every session it starts would share.
   *
   * @param identity - The session's identity.
   * @param marked - Whether the session's identity is written beside its folders (a stratus session's).
   * @returns The folders, and the session's own names for them.
   * @throws {Error} When a folder is a link, not a folder, another account's, or outside porter's state.
   */
  private folders_settle(identity: string, marked: boolean): SettledFolders {
    const fs: SettleFs = this.settleFs ?? SETTLE_FS;
    const dirs: SessionDirs = this.dirs_build(identity);
    const root: string = join(this.stateDir, berthKey_compute(identity));
    const own: Record<string, string> = { HOME: this.sessionHome ?? join(root, 'home'), XDG_STATE_HOME: this.sessionStateHome ?? join(root, 'state'), XDG_DATA_HOME: join(root, 'data') };
    const rootId: FolderId = sessionDir_settle(root, this.stateDir, fs);
    // The root stays open while everything in it is made, and everything is made through it: on Linux a
    // name under /proc/self/fd/<root> resolves inside the folder that was opened, whatever has since been
    // put at the root's name (Node has no mkdirat or openat). A host without it refuses before making any.
    const rootFd: number = fs.dir_open(root, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      const opened: Stats = fs.open_stat(rootFd);
      if (opened.dev !== rootId.dev || opened.ino !== rootId.ino) throw new Error(`the session folder ${root} changed while it was checked`);
      const anchor: string = anchor_find(rootFd, fs);
      for (const name of ['config', 'run', 'cache', 'tmp', 'home', 'state', 'data']) sessionDir_settle(join(anchor, name), anchor, fs, rootId);
      // The daemon's berth names its cloud identity; this names the session's,
      // so a porter restarted adopts it under the key its cookie holds.
      if (marked) identityFile_write(join(anchor, 'identity'), identity);
      // The session is handed names, so the root's name must still be the folder all this was made in.
      const again: Stats = fs.name_stat(root);
      if (again.isSymbolicLink() || again.dev !== rootId.dev || again.ino !== rootId.ino) throw new Error(`the session folder ${root} changed while it was set up`);
    } finally {
      fs.open_close(rootFd);
    }
    return { dirs, root, own };
  }



  /**
   * Settles a session's folders for a boot, or ends the boot as failed with why.
   *
   * @param record - The session.
   * @param launch - What it runs.
   * @returns The folders and the session's own environment.
   */
  private folders_take(record: SessionRecord, launch: SessionLaunch): SettledFolders {
    try {
      return this.folders_settle(record.identity, launch.kind === 'stratus');
    } catch (error: unknown) {
      return this.boot_end(record, 'failed', error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * Builds the child argv and stdin payload for a ChRIS or Stratus session launch.
   *
   * @param record - Session record.
   * @param launch - Launch parameters.
   * @returns The child argument vector and stdin string.
   */
  private launchCommand_build(record: SessionRecord, launch: SessionLaunch): { /** Child argv. */ argv: string[]; /** Child stdin text. */ stdin: string } {
    if (launch.kind === 'chris') {
      const login: string = launch.token !== null ? '--auth-token-stdin' : '--saved-token';
      const argv: string[] = [this.chellEntry, `${launch.user}@${launch.cubeUrl}`, '--daemon', login, '--no-logo'];
      const stdin: string = launch.token !== null ? `${launch.token}\n` : '';
      return { argv, stdin };
    }
    if (this.stratusEntry === null) return this.boot_end(record, 'failed', 'this porter has no stratus to start');
    const config: string[] = launch.creds.ociConfig === null ? [] : ['--config', launch.creds.ociConfig];
    // The person's own, beside their OCI key: under porter the session's `~` is a sandbox of its own, so stratus's
    // defaults would ask again in every new session (or find no SSH key at all), and porter's own HOME is never handed
    // to anyone's session.
    const account: string[] = launch.creds.redhatAccount === null ? [] : ['--redhat-account', launch.creds.redhatAccount];
    const sshKey: string[] = launch.creds.sshKey === null ? [] : ['--ssh-key', launch.creds.sshKey];
    const argv: string[] = [this.stratusEntry, ...config, ...account, ...sshKey, ...this.stratusArgs, ...(launch.spend ? ['--host-control=tasks'] : [])];
    this.armed.set(record.identity, launch.spend);
    return { argv, stdin: '' };
  }

  /**
   * Starts the child and waits for its berth to answer.
   *
   * @param token - The CUBE token the door minted, handed on stdin; null
   *   boots on the token the session saved (`--saved-token`), which refuses
   *   rather than come up offline.
   */
  private async boot_run(record: SessionRecord, launch: SessionLaunch): Promise<Berth> {
    // Never beside a daemon of an earlier release that may still be running: it cannot prove it is gone.
    const unverified: string | null = await this.unverified_read(record.identity);
    if (unverified !== null) return this.boot_end(record, 'failed', unverified);
    const { dirs, own }: SettledFolders = this.folders_take(record, launch);
    if (launch.kind === 'stratus' && launch.door !== undefined) Object.assign(own, elevationEnv_build(launch.door));
    // Never porter's own environment: it holds the key that signs every door cookie (sessionEnv.ts).
    const env: NodeJS.ProcessEnv = sessionEnv_build(process.env, {
      XDG_CONFIG_HOME: dirs.config,
      XDG_RUNTIME_DIR: dirs.runtime,
      XDG_CACHE_HOME: dirs.cache,
      TMPDIR: dirs.tmp,
      // The boot rows are for a greeter that renders them as a terminal
      // would; chalk sees no TTY here and would strip the colour.
      FORCE_COLOR: '3',
      // Last, so the session's own HOME and state win over porter's.
      ...own,
    });
    // The greeter draws the brain itself, from the same frames; the boot's
    // own copy on stdout would stand a second, still brain under the rows.
    const { argv, stdin } = this.launchCommand_build(record, launch);
    const child: SpawnedSession = this.spawner(process.execPath, argv, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    record.child = child;
    const line_note = (channel: 'out' | 'err', raw: string): void => { bootLine_note(record, channel, raw); };
    stream_lines(child.stdout, (text: string): void => line_note('out', text));
    stream_lines(child.stderr, (text: string): void => line_note('err', text));
    child.stdin?.end(stdin);
    let exited: number | null = null as number | null;
    let spawnFailed: string | null = null as string | null;
    child.once('exit', (code: unknown): void => { exited = typeof code === 'number' ? code : 0; });
    child.once('error', (error: unknown): void => { spawnFailed = error instanceof Error ? error.message : String(error); });

    const deadline: number = Date.now() + this.bootTimeoutMs;
    while (Date.now() < deadline) {
      if (spawnFailed !== null) {
        return this.boot_end(record, 'failed', `the session could not be started (${spawnFailed})`);
      }
      if (exited !== null) {
        return this.boot_end(record, 'failed', `the session exited during boot (code ${String(exited)})`);
      }
      const judged: JudgedBerth | null = await this.berthJudged_read(record.identity);
      if (judged?.liveness === 'live') {
        this.boot_end(record, 'ready');
        return judged.berth;
      }
      await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, this.pollMs); });
    }
    const stopped: boolean = await this.bootChild_stop(record.identity, child);
    const timeoutMessage: string = `the session did not answer within ${Math.round(this.bootTimeoutMs / 1000)} s${stopped ? '' : ' (and its child did not stop when killed)'}`;
    return this.boot_end(record, 'failed', timeoutMessage);
  }

  /**
   * Stops a child whose boot timed out: asked first (`SIGTERM`), and killed
   * (`SIGKILL`) if it outlives the wait.
   *
   * @param identity - The session.
   * @param child - The booting child.
   * @returns Whether the child was proved gone.
   */
  private async bootChild_stop(identity: string, child: SpawnedSession): Promise<boolean> {
    child.kill('SIGTERM');
    if (await this.gone_wait(identity, child, this.stopWaitMs) === 'gone') return true;
    child.kill('SIGKILL');
    return await this.gone_wait(identity, child, this.killWaitMs) === 'gone';
  }

  /** Settles a boot and tells everyone following it. */
  private boot_end(record: SessionRecord, state: 'ready', reason?: undefined): void;
  private boot_end(record: SessionRecord, state: 'failed', reason: string): never;
  private boot_end(record: SessionRecord, state: 'ready' | 'failed', reason?: string): void {
    record.state = state;
    record.reason = reason;
    for (const listener of record.listeners) listener.done(state, reason);
    record.listeners.clear();
    if (state === 'failed') throw new Error(reason);
  }

  /** @inheritdoc */
  public boot_follow(identity: string, listener: BootListener): { report: BootReport; release: () => void } | null {
    const record: SessionRecord | undefined = this.sessions.get(identity);
    if (record === undefined) return null;
    const report: BootReport = { lines: [...record.lines], state: record.state, ...(record.reason !== undefined ? { reason: record.reason } : {}) };
    if (record.state === 'booting') record.listeners.add(listener);
    return { report, release: (): void => { record.listeners.delete(listener); } };
  }

  /** @inheritdoc */
  public async evict(identity: string, cause: 'restart' | 'end' = 'end'): Promise<boolean> {
    const record: SessionRecord | undefined = this.sessions.get(identity);
    // The answer waits for the daemon to be gone, and a daemon that will not go is an error, not "ended".
    // The session is forgotten only once it is: a stop that failed keeps what is known of the daemon (its
    // child, or the pid adopted and when that process started), so the next try is held to the same proof.
    const stopped: boolean = await this.daemon_stop(identity, record, cause);
    if (this.sessions.get(identity) === record) this.sessions.delete(identity);
    return stopped;
  }

  /** @inheritdoc */
  public restart_begin(identity: string, user: string, cubeUrl: string, why: RestartWhy = { kind: 'asked' }): Promise<void> {
    const old: SessionRecord | undefined = this.sessions.get(identity);
    let stop_settle: () => void = (): void => undefined;
    const stopped: Promise<void> = new Promise<void>((resolve: () => void): void => { stop_settle = resolve; });
    const record: SessionRecord = {
      identity,
      child: null,
      adoptedPid: null,
      lines: [],
      serial: 0,
      open: new Map(),
      state: 'booting',
      listeners: new Set(),
      starting: null,
    };
    // The new record stands before the old daemon is touched: a greeter that
    // asks for the boot from here on follows this one, never a gap that
    // reads as "up" while nothing is.
    this.sessions.set(identity, record);
    const say = (text: string): void => {
      const line: BootLine = { channel: 'out', text, id: record.serial++ };
      record.lines.push(line);
      for (const listener of record.listeners) listener.line(line);
    };
    record.starting = (async (): Promise<Berth> => {
      say(restartLine_render(why));
      try {
        await this.daemon_stop(identity, old, 'restart');
      } catch (error: unknown) {
        ProcessHost.evidence_keep(record, old);
        return this.boot_end(record, 'failed', error instanceof Error ? error.message : String(error));
      } finally {
        stop_settle();
      }
      if (why.kind !== 'saved-login') say('Starting a fresh calypso daemon on the saved login');
      return this.boot_run(record, { kind: 'chris', user, cubeUrl, token: null });
    })().finally((): void => { record.starting = null; });
    // The failure is already on the boot record for whoever follows it.
    void record.starting.catch((): void => undefined);
    return stopped;
  }

  /**
   * Ends a session's daemon and boots it again on another launch, as one
   * boot a greeter follows from the first word.
   *
   * @param identity - The session.
   * @param launch - What to start in its place.
   * @param first - The first line the greeter shows.
   */
  private relaunch_begin(identity: string, launch: SessionLaunch, first: string): void {
    const old: SessionRecord | undefined = this.sessions.get(identity);
    const record: SessionRecord = this.record_new(identity);
    this.sessions.set(identity, record);
    const line: BootLine = { channel: 'out', text: first, id: record.serial++ };
    record.lines.push(line);
    record.starting = (async (): Promise<Berth> => {
      try {
        await this.daemon_stop(identity, old, 'restart');
      } catch (error: unknown) {
        ProcessHost.evidence_keep(record, old);
        return this.boot_end(record, 'failed', error instanceof Error ? error.message : String(error));
      }
      return this.boot_run(record, launch);
    })().finally((): void => { record.starting = null; });
    void record.starting.catch((): void => undefined);
  }

  /**
   * Keeps, on the record of a restart whose stop failed, what was known of
   * the daemon that would not stop: the next try is held to the same proof.
   *
   * @param record - The failed restart's record, which now stands for the session.
   * @param old - What the host knew of the daemon before the restart.
   */
  private static evidence_keep(record: SessionRecord, old: SessionRecord | undefined): void {
    if (old === undefined) return;
    record.child = old.child;
    record.adoptedPid = old.adoptedPid;
    record.adoptedStart = old.adoptedStart;
  }

  /**
   * Stops a session's daemon and waits until it is gone: asked first
   * (`SIGTERM`), and killed if it outlives the wait. A pid this host did not
   * start is killed only when it is proved to be the process that was asked.
   *
   * @param identity - The session.
   * @param record - What the host knew of it, when it knew anything.
   * @param cause - Why it ends, left for the daemon to say.
   * @returns Whether there was a daemon to stop.
   * @throws {Error} When the daemon is still there after being killed, could not be proved to be the one to kill, or went silent with its exit not provable.
   */
  private async daemon_stop(identity: string, record: SessionRecord | undefined, cause: 'restart' | 'end'): Promise<boolean> {
    const ended: SpawnedSession | SignalledPid | null = await this.process_signal(identity, record, cause);
    if (ended === null) return false;
    const asked: StopState = await this.gone_wait(identity, ended, this.stopWaitMs);
    if (asked === 'gone') return true;
    if (asked === 'silent') throw new Error(STOP_SILENT);
    if ('pid' in ended && 'started' in ended) {
      // Proved again before the harder signal: the process asked to stop may have gone at the last moment
      // and its pid been given to another. Where it cannot be proved, it is not killed.
      const now: 'same' | 'gone' | 'unknown' = this.pid_state(ended);
      if (now === 'gone') return true;
      if (now === 'unknown') throw new Error(`pid ${String(ended.pid)} could not be proved to be the session's calypso daemon (its process cannot be read from /proc); it was asked to stop and did not, and was not killed`);
      this.kill(ended.pid, 'SIGKILL');
    } else {
      ended.kill('SIGKILL');
    }
    const killed: StopState = await this.gone_wait(identity, ended, this.killWaitMs);
    if (killed === 'gone') return true;
    if (killed === 'silent') throw new Error(STOP_SILENT);
    throw new Error('the old calypso daemon did not stop, even when killed');
  }

  /**
   * Says what is known of what was signalled.
   *
   * @param identity - The session.
   * @param ended - The child or pid signalled.
   * @returns Gone, still there, or silent: no longer answering, with nothing to prove its exit by.
   */
  private async gone_check(identity: string, ended: SpawnedSession | SignalledPid): Promise<StopState> {
    if (!('pid' in ended && 'started' in ended)) return ended.exitCode !== null || (ended.signalCode ?? null) !== null ? 'gone' : 'there';
    const now: 'same' | 'gone' | 'unknown' = this.pid_state(ended);
    if (now !== 'unknown') return now === 'gone' ? 'gone' : 'there';
    // Nothing says whether the process is there. Its berth still answering says it is; its berth silent
    // says only that: a process can stop answering and live on.
    return (await this.berthJudged_read(identity))?.liveness === 'live' ? 'there' : 'silent';
  }

  /**
   * Says whether a pid is still the process that was signalled.
   *
   * @param signalled - The pid and when its process started.
   * @returns Same; gone (no such process, or another started since); or unknown, where it cannot be told.
   */
  private pid_state(signalled: SignalledPid): 'same' | 'gone' | 'unknown' {
    if (signalled.started === null) return 'unknown';
    const now: string | null | undefined = this.startReader(signalled.pid);
    if (now === undefined) return 'unknown';
    return now === signalled.started ? 'same' : 'gone';
  }

  /**
   * Leaves a daemon the reason it is ending, then asks it to stop: the child
   * this porter started, or the pid an earlier porter's berth names. The
   * latter only while the berth answers and the pid is still the process it
   * was when adopted, since a pid whose daemon is gone may be somebody
   * else's by now.
   *
   * @returns The child or pid signalled, or null when there was none.
   * @throws {Error} When the adopted pid has become another process.
   */
  private async process_signal(identity: string, record: SessionRecord | undefined, cause: 'restart' | 'end'): Promise<SpawnedSession | SignalledPid | null> {
    if (record?.child && record.child.exitCode === null) {
      this.closing_leave(identity, cause);
      record.child.kill('SIGTERM');
      return record.child;
    }
    const judged: JudgedBerth | null = await this.berthJudged_read(identity);
    return this.pid_signal(identity, record, judged?.berth ?? null, judged?.liveness === 'live', cause);
  }

  /**
   * Asks the daemon a berth or an adoption names by pid to stop, where it
   * may be asked at all.
   *
   * @param identity - The session.
   * @param record - What the host knew of the session.
   * @param berth - The session's berth file as it reads now, or null.
   * @param answers - Whether that berth answers now.
   * @param cause - Why it ends, left for the daemon to say.
   * @returns The pid signalled, or null when nothing says a daemon is there.
   * @throws {Error} When a daemon may be there and nothing may be signalled.
   */
  private pid_signal(identity: string, record: SessionRecord | undefined, berth: Berth | null, answers: boolean, cause: 'restart' | 'end'): SignalledPid | null {
    const pid: number | null = record?.adoptedPid ?? berth?.pid ?? null;
    // No pid, or one that names no single process (0 and negatives signal groups; 1 is the host's own):
    // there is nothing that may be signalled. A berth that answers all the same is a daemon not stopped.
    if (pid === null || !Number.isInteger(pid) || pid <= 1) {
      if (answers) throw new Error('the session\'s berth answers but names no process that can be stopped; nothing was signalled');
      return null;
    }
    const proof: string | null | undefined = record?.adoptedPid === pid ? record.adoptedStart : undefined;
    if (typeof proof === 'string') return this.proved_signal(identity, pid, proof, answers, cause);
    return this.unproved_signal(identity, pid, record, berth?.pid ?? null, answers, cause);
  }

  /**
   * Asks a pid that was never proved to stop, where that may be done at
   * all. Its berth's answer is the only proof there is, and it holds only
   * while the berth still names that pid; such a pid is never killed.
   *
   * @param identity - The session.
   * @param pid - The pid.
   * @param record - What the host knew of the session.
   * @param named - The pid the berth names now, or null.
   * @param answers - Whether the berth answers now.
   * @param cause - Why it ends, left for the daemon to say.
   * @returns The pid signalled, or null when nothing says a daemon is there.
   * @throws {Error} When a daemon may be there and nothing may be signalled: the stop is not confirmed.
   */
  private unproved_signal(identity: string, pid: number, record: SessionRecord | undefined, named: number | null, answers: boolean, cause: 'restart' | 'end'): SignalledPid | null {
    const adopted: boolean = record?.adoptedPid === pid;
    // Known not to be a process when the session was adopted: whatever holds that number now is another.
    if (adopted && record?.adoptedStart === null) {
      if (answers) throw new Error(`pid ${String(pid)} was not a process when the session was adopted, so what holds that number now is not its calypso daemon; nothing was signalled, and the berth still answers`);
      return null;
    }
    if (!answers) {
      // A pid this porter adopted, now silent, with nothing to say whether its process lives.
      if (adopted) throw new Error(STOP_SILENT);
      return null;
    }
    if (named !== pid) throw new Error(`the session's berth no longer names pid ${String(pid)}; nothing was signalled, and the berth still answers`);
    this.closing_leave(identity, cause);
    this.kill(pid, 'SIGTERM');
    return { pid, started: null };
  }

  /**
   * Asks a pid that was proved at adoption to stop, on that proof and not
   * on whether its berth still answers: a daemon whose berth has gone
   * silent, or whose berth file is gone, may still be running.
   *
   * @param identity - The session.
   * @param pid - The pid.
   * @param proof - When its process started, as read at adoption.
   * @param answers - Whether its berth answers now.
   * @param cause - Why it ends, left for the daemon to say.
   * @returns The pid signalled, or null when its process is known to be gone.
   * @throws {Error} When the process cannot be read any more, or the pid is another process while the berth still answers.
   */
  private proved_signal(identity: string, pid: number, proof: string, answers: boolean, cause: 'restart' | 'end'): SignalledPid | null {
    const now: string | null | undefined = this.startReader(pid);
    if (now === undefined) {
      throw new Error(`pid ${String(pid)} could not be proved to be the session's calypso daemon (its process can no longer be read from /proc); it was not signalled`);
    }
    if (now !== proof) {
      // That process is gone. If something still answers at the berth it is not what was adopted.
      if (answers) throw new Error(`pid ${String(pid)} is no longer the session's calypso daemon; it was not signalled`);
      return null;
    }
    this.closing_leave(identity, cause);
    this.kill(pid, 'SIGTERM');
    return { pid, started: proof };
  }

  /** Leaves the reason beside the berth; a daemon that finds none says it was stopped. */
  private closing_leave(identity: string, cause: 'restart' | 'end'): void {
    try {
      closing_write(this.dirs_build(identity).runtime, identity, cause);
    } catch {
      // Unwritable: the daemon still goes, and says only that it stopped.
    }
  }

  /**
   * Waits until a signalled daemon is gone, or can no longer be told about.
   *
   * @param identity - The session.
   * @param ended - The child or pid signalled.
   * @param waitMs - How long to wait.
   * @returns Gone; silent (see {@link gone_check}); or still there when the wait ran out.
   */
  private async gone_wait(identity: string, ended: SpawnedSession | SignalledPid, waitMs: number): Promise<StopState> {
    const deadline: number = Date.now() + waitMs;
    for (;;) {
      const state: StopState = await this.gone_check(identity, ended);
      if (state !== 'there' || Date.now() >= deadline) return state;
      await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, this.pollMs); });
    }
  }
}
