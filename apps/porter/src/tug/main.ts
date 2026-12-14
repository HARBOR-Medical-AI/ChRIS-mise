/**
 * @file The `tug` entry (`porter --tug`, and `@fnndsc/tug`'s bin): this machine's stratus session, behind a door on
 * loopback, opened by a one-time address.
 *
 * A tug already up for this account is asked for a fresh address instead of starting a second. Otherwise the state
 * folder is settled, the door is bound on loopback (anything else refused), the session begun read-only, the
 * running record written, and the address printed. tug prints the address; it does not start a browser (a program
 * started from here is a host write the repository's lint holds to review, and none is sanctioned for a browser).
 * Stopping tug (Ctrl-C) ends its session.
 *
 * Key components:
 * - tug_start: the entry, over a command line and an environment.
 * - TUG_DEFAULT_PORT: re-exported from config.ts.
 *
 * Typical usage:
 * ```ts
 * await tug_start(process.argv.slice(2), process.env);
 * ```
 *
 * Dependencies: porter's process host and state root; the tug application, config and record.
 *
 * @module
 */

import { existsSync } from 'node:fs';

import { chellEntry_locate, stratusEntry_locate } from '../config.js';
import { cloud_describe, tugApp_build, type TugApp } from './app.js';
import { TUG_USAGE, tugArgs_parse, tugConfig_resolve, type TugArgParseResult, type TugConfig } from './config.js';
import { tugRecord_write, tugRunning_ask } from './record.js';
import { ProcessHost, stateRoot_settle, type StateRoot } from '../host/processHost.js';

export { TUG_DEFAULT_PORT } from './config.js';

/**
 * Says the address, and how to reach it from elsewhere.
 *
 * @param url - The address with its pass.
 * @param config - The tug's facts.
 * @param already - Whether a tug was already up.
 */
function address_print(url: string, config: TugConfig, already: boolean): void {
  console.log(already ? '[+] tug is already up for this account; a fresh address, good for one browser, once, for ten minutes:' : '[+] open this address in a browser on this machine; it lets one browser in, once, within ten minutes:');
  console.log(`    ${url}`);
  console.log(`    from another machine: ssh -L ${String(config.port)}:localhost:${String(config.port)} <this host>, then open it there`);
}

/**
 * Says what this tug serves.
 *
 * @param config - The tug's facts.
 * @param root - The state folder.
 */
function banner_print(config: TugConfig, root: string): void {
  console.log(`[+] TUG at http://127.0.0.1:${String(config.port)}/ for ${config.user}: stratus, on this machine only`);
  console.log(`    state:  ${root} (the door's); the session's records: ${config.stateHome}/stratus`);
  console.log(`    cloud:  ${cloud_describe(config)}`);
  console.log('    tier:   read-only; MANAGE is asked for in the session, and confirmed there');
}

/**
 * Reads the line and the facts, or ends tug saying why.
 *
 * @param argv - The words after the command.
 * @param env - The environment.
 * @returns The facts, or null when tug has answered already (its usage).
 */
function config_take(argv: ReadonlyArray<string>, env: NodeJS.ProcessEnv): TugConfig | null {
  const ask: TugArgParseResult = tugArgs_parse(argv);
  if ('refusal' in ask) {
    console.error(`[!] tug: ${ask.refusal}\n${TUG_USAGE}`);
    return process.exit(1);
  }
  if (ask.mode === 'help') { console.log(TUG_USAGE); return null; }
  try {
    return tugConfig_resolve(ask, env);
  } catch (error: unknown) {
    console.error(`[!] tug: ${error instanceof Error ? error.message : String(error)}`);
    return process.exit(1);
  }
}

/**
 * Binds the door, or ends tug saying why (most often: the port is taken).
 *
 * @param tug - The application.
 * @param config - The tug's facts.
 */
async function door_bind(tug: TugApp, config: TugConfig): Promise<void> {
  try {
    await tug.app.listen({ host: config.host, port: config.port });
  } catch (error: unknown) {
    const taken: boolean = error instanceof Error && 'code' in error && error.code === 'EADDRINUSE';
    console.error(taken
      ? `[!] tug: port ${String(config.port)} is taken by something that is not this account's tug; tug --port <another>`
      : `[!] tug: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

/**
 * The entry: a fresh address from the tug already up, or a tug started and its address printed.
 *
 * @param argv - The words after the command.
 * @param env - The environment.
 * @returns When the door stands (it serves until stopped) or tug has answered.
 *
 * @example
 * ```ts
 * await tug_start(['--fake', '--port', '4190'], process.env);
 * ```
 */
export async function tug_start(argv: ReadonlyArray<string>, env: NodeJS.ProcessEnv): Promise<void> {
  const config: TugConfig | null = config_take(argv, env);
  if (config === null) return;
  if (!existsSync('/proc/self/fd')) {
    console.error('[!] tug needs Linux: porter\'s session host reaches its folders through /proc/self/fd');
    return process.exit(1);
  }
  const root: StateRoot = stateRoot_settle(config.stateDir);
  if (!root.ok) { console.error(root.said); return process.exit(1); }
  const running: string | null = await tugRunning_ask(root.path);
  if (running !== null) { address_print(running, config, true); return; }
  const host: ProcessHost = new ProcessHost({ stateDir: root.path, chellEntry: chellEntry_locate(), stratusEntry: stratusEntry_locate(), stratusArgs: config.stratusArgs, sessionHome: config.home, sessionStateHome: config.stateHome });
  const refusal: string | null = host.stratus_refusal();
  if (refusal !== null) { console.error(`[!] tug: ${refusal}`); return process.exit(1); }
  const tug: TugApp = await tugApp_build({ config: { ...config, stateDir: root.path }, host, line_say: (line: string): void => { console.log(`[+] ${line}`); } });
  await door_bind(tug, config);
  await tug.session_adopt();
  tug.session_begin();
  tugRecord_write(root.path, { pid: process.pid, port: config.port, instance: tug.instance, mint: tug.mintKey });
  banner_print(config, root.path);
  address_print(tug.address_mint(), config, false);
  const tug_stop = async (): Promise<void> => {
    await tug.session_end();
    await tug.app.close();
    process.exit(0);
  };
  process.once('SIGINT', (): void => { void tug_stop(); });
  process.once('SIGTERM', (): void => { void tug_stop(); });
}
