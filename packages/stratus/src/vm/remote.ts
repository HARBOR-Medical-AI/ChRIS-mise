/**
 * @file Running a line on a VM through its network's bastion
 * (docs/stratus.adoc, D16): a session opened for the VM's own key, then
 * `ssh` with the bastion as its proxy, one line at a time, its input given
 * on stdin. A new session refuses the key for its first half minute or so,
 * so opening one waits until a first line is admitted.
 *
 * @module
 */
import { spawn } from 'child_process';
import * as path from 'path';
import type { BuildCall, CloudBuilder, ShellSession } from '../cloud/builder.js';
import type { NetStore } from '../net/state.js';
import { vm_read, vmNet_read } from './build.js';
import { sshOption_write, sshProxy_compose } from './quoting.js';
import { VM_USER, type VmStore } from './state.js';

/** What a line on a VM answered. */
export interface RemoteAnswer {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** A VM reached: one line at a time. */
export interface VmRemote {
  /**
   * Runs a line in the VM's shell, as its login user, with the given input;
   * `watch`, when given, sees its output as it comes, before the answer.
   */
  run(line: string, input?: string, watch?: (chunk: string) => void): Promise<RemoteAnswer>;
}

/** How long a session lasts: three hours, the bastion's longest. */
export const SESSION_TTL_SECONDS: number = 10_800;

/**
 * `ssh`'s arguments that reach a VM through a bastion session: the bastion as
 * the proxy, the VM's own key for both hops, the host keys kept in its folder.
 *
 * @param session - The session's id and the bastion's host.
 * @param keyPath - The VM's private key.
 * @param privateIp - The VM's address inside the network.
 * @returns The arguments, the destination last.
 */
export function sshArgs_build(session: ShellSession, keyPath: string, privateIp: string): string[] {
  const common: string[] = sshCommon_build(keyPath);
  const proxy: string = sshProxy_compose(['ssh', ...common], ['-W', '%h:%p'], ['-o', 'Port=22', `${session.sessionId}@${session.host}`]);
  return [...common, '-o', `ProxyCommand=${proxy}`, `${VM_USER}@${privateIp}`];
}

/**
 * The options both hops share: the VM's key and no other, and the host keys
 * kept beside it. The key is named by option, not by `-i`: `-i` wants the
 * file to exist under the name as given and then expands percents in it, so
 * a path with a percent in it could be written neither way.
 *
 * @param keyPath - The VM's private key.
 * @returns The arguments.
 */
export function sshCommon_build(keyPath: string): string[] {
  const known: string = path.join(path.dirname(keyPath), 'known_hosts');
  return ['-o', sshOption_write('IdentityFile', keyPath), '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', sshOption_write('UserKnownHostsFile', known)];
}

/**
 * A VM reached over `ssh` with the given arguments.
 *
 * @param args - From {@link sshArgs_build}.
 * @param signal - Stops a line running.
 * @returns The remote.
 */
export function sshRemote_make(args: ReadonlyArray<string>, signal: AbortSignal): VmRemote {
  return {
    run: (line: string, input?: string, watch?: (chunk: string) => void): Promise<RemoteAnswer> => new Promise((resolve): void => {
      const child = spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=30', ...args, line], { stdio: ['pipe', 'pipe', 'pipe'], signal });
      let stdout: string = '';
      let stderr: string = '';
      child.stdout.on('data', (chunk: Buffer): void => { stdout += chunk.toString(); watch?.(chunk.toString()); });
      child.stderr.on('data', (chunk: Buffer): void => { stderr += chunk.toString(); });
      child.on('error', (error: Error): void => resolve({ code: 255, stdout, stderr: `${stderr}${error.message}` }));
      child.on('close', (code: number | null): void => resolve({ code: code ?? 255, stdout, stderr }));
      child.stdin.end(input ?? '');
    }),
  };
}

/**
 * How long to wait between tries.
 *
 * @param ms - Milliseconds.
 * @param signal - Stops the wait.
 * @returns When it is over.
 */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve): void => {
    if (signal.aborted || ms <= 0) { resolve(); return; }
    // Whichever ends the pause takes the other down with it: the timer's end removes the listener (the
    // callers loop on one signal for a whole build, and a listener left at each pause would pile up on it).
    const abort_take = (): void => { clearTimeout(timer); resolve(); };
    const timer = setTimeout((): void => { signal.removeEventListener('abort', abort_take); resolve(); }, ms);
    signal.addEventListener('abort', abort_take, { once: true });
  });
}

/** What opening a VM's remote needs. */
export interface RemoteDeps {
  readonly store: VmStore;
  readonly nets: NetStore;
  readonly builder: CloudBuilder;
}

/** Between tries, in milliseconds. */
const RETRY_MS: number = 10_000;

/** How many times a line is tried when ssh itself fails to carry it. */
const LINE_TRIES: number = 6;

/**
 * A remote whose every line is tried again when ssh itself failed to carry
 * it: exit 255 with nothing printed, the line never run. A bastion session
 * just made admits a first line and then, for a while, can refuse the next
 * (seen on the store, 2026-11-04: a deploy failed at its second line).
 *
 * @param remote - The remote.
 * @param call - The step's log and stop.
 * @param retryMs - Between tries.
 * @returns The remote, its lines retried.
 */
export function remoteRetried_make(remote: VmRemote, call: BuildCall, retryMs: number): VmRemote {
  return {
    run: async (line: string, input?: string, watch?: (chunk: string) => void): Promise<RemoteAnswer> => {
      for (let tries: number = 1; ; tries += 1) {
        const answer: RemoteAnswer = await remote.run(line, input, watch);
        if (answer.code !== 255 || answer.stdout !== '' || tries >= LINE_TRIES || call.signal.aborted) return answer;
        call.log(`ssh through the bastion failed to run a command (${answer.stderr.trim().split('\n').at(-1) ?? 'exit 255'}); trying again`);
        await pause(retryMs, call.signal);
      }
    },
  };
}

/**
 * Opens a VM: a session on its network's bastion, then a first line tried
 * until it is admitted (three minutes at most); every line after is tried
 * again when ssh itself fails to carry it.
 *
 * @param name - The VM.
 * @param deps - The VMs, the networks, the cloud.
 * @param call - The step's log and stop.
 * @returns The remote.
 * @throws Error - When the VM is not built, the cloud opens no sessions, or no line is admitted.
 */
export async function vmRemote_open(name: string, deps: RemoteDeps, call: BuildCall): Promise<VmRemote> {
  const { record, spec } = vm_read(deps.store, name);
  const privateIp: string | undefined = record.machineOutputs?.['private_ip'];
  if (record.built === undefined || privateIp === undefined) throw new Error(`${name}: not built (vm build ${name})`);
  const bastionId: string | undefined = vmNet_read(deps.nets, spec).outputs['bastion_id'];
  if (bastionId === undefined) throw new Error(`${name}: the network ${spec.net} has no bastion`);
  const open = deps.builder.shellSession_open?.bind(deps.builder);
  if (open === undefined) throw new Error(`the ${deps.builder.id} cloud cannot open shell sessions`);
  const key = deps.store.key_ensure(name);
  const session: ShellSession = await open({ region: record.region, bastionId, privateIp, publicKey: key.publicKey, ttlSeconds: SESSION_TTL_SECONDS, label: name }, call);
  const remote: VmRemote = sshRemote_make(sshArgs_build(session, key.privatePath, privateIp), call.signal);
  const until: number = Date.now() + 3 * 60_000;
  for (;;) {
    const answer: RemoteAnswer = await remote.run('true');
    if (answer.code === 0) break;
    if (Date.now() > until || call.signal.aborted) throw new Error(`${name}: ssh through the bastion was not accepted within three minutes: ${answer.stderr.trim().split('\n').at(-1) ?? ''}`);
    call.log(`ssh not accepted yet (${answer.stderr.trim().split('\n').at(-1) ?? `exit ${answer.code}`}); trying again`);
    await pause(RETRY_MS, call.signal);
  }
  call.log(`reached ${name} at ${privateIp} through the bastion`);
  return remoteRetried_make(remote, call, RETRY_MS);
}
