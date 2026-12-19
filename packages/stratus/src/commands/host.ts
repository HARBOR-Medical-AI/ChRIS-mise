/**
 * @file `host`: the hosts stratus did not build (docs/stratus.adoc, "A host
 * with Docker is any host"). `host new <name> --ssh <user>@<address> [--key
 * <file>]` declares a lab server or a workstation reached over ssh; `host new
 * <name> --local` declares the machine the session runs on. `host forget
 * <name>` drops the record and never touches the host. `host status
 * [<name>…]` reads each host, read-only: whether it answers, its container
 * engine, and every CUBE running there with its address and whether it
 * answers HTTP. A CUBE found so was not deployed by stratus: stratus holds no
 * secret for it and offers no verb that changes it. A bare `host` is `host
 * status`, and `host <name>` that one's.
 *
 * Declared in one record (`hostCommand_make`): its line is parsed against the
 * grammar before anything here runs.
 *
 * Key components:
 * - hostCommand_make: the declaration.
 * - hostRecord_lines, hostStatus_lines: a host's block, from its record and as read.
 * - foundCube_line: one found CUBE's words, which `chris status` shares.
 * - hostCubes_read: every CUBE found on the declared hosts.
 *
 * Typical usage:
 * ```ts
 * declarations.push(hostCommand_make({ hosts, reach: hostReach_default(hosts) }));
 * ```
 *
 * Dependencies: the host store (`host/state.ts`) and the probe (`host/probe.ts`).
 *
 * @module
 */
import { command_declare, type CommandArguments, type CommandDeclaration, type CommandGrammar } from '@fnndsc/brasa/core';
import { envelope_error, envelope_ok, STRATUS_HOSTS_MODEL_KIND, VM_NAME, type CommandEnvelope, type FoundCube, type HostSummary } from '@fnndsc/menu';
import chalk from 'chalk';

import { hostRecordSummary_make, hostSummaries_read, type HostReach } from '../host/probe.js';
import { sshTarget_parse, type DeclaredHost, type HostSpec, type HostStore, type SshTarget } from '../host/state.js';

/**
 * What `host` reads from the session.
 *
 * @example
 * ```ts
 * const context: HostCommandContext = { hosts, reach: hostReach_default(hosts) };
 * ```
 */
export interface HostCommandContext {
  /** The hosts declared here. */
  readonly hosts: HostStore;
  /** How they are reached. */
  readonly reach: HostReach;
}

/** The words a found CUBE is marked with. */
const FOUND_WORDS: string = 'found: not deployed by stratus, read-only';

/**
 * How a host is reached, in words.
 *
 * @param spec - Its spec.
 * @returns The words.
 */
function reach_words(spec: Pick<HostSummary, 'reach' | 'user' | 'address' | 'key'>): string {
  if (spec.reach === 'local') return 'this machine (local)';
  return `ssh ${spec.user ?? ''}@${spec.address}${spec.key === null ? '' : `  key ${spec.key}`}`;
}

/**
 * A host's lines as its record holds them: its name, how it is reached, when
 * declared. What reading it finds follows in `hostStatus_lines`; the home's
 * `hosts/` file is these.
 *
 * @param summary - The host, as its record says it.
 * @returns The lines.
 *
 * @example
 * ```ts
 * hostRecord_lines(hostRecordSummary_make(host)); // ['titan  ssh rudolph@titan.example.org', '  declared 2026-12-12 15:00, not built by stratus: host status titan reads it']
 * ```
 */
export function hostRecord_lines(summary: HostSummary): string[] {
  return [
    `${chalk.bold(summary.name)}  ${reach_words(summary)}`,
    `  declared ${summary.declared.slice(0, 16).replace('T', ' ')}, not built by stratus: host status ${summary.name} reads it`,
  ];
}

/**
 * One found CUBE in words: its container, image, address, whether it answers, and that it is found.
 *
 * @param cube - The CUBE.
 * @returns The line.
 *
 * @example
 * ```ts
 * foundCube_line(cube); // 'cube chris  fnndsc/cube:6.11.0  http://localhost:8000/api/v1/  answers 200  found: not deployed by stratus, read-only'
 * ```
 */
export function foundCube_line(cube: FoundCube): string {
  const answers: string = cube.url === null ? chalk.gray('publishes no port') : cube.up ? chalk.green(`answers ${String(cube.status)}`) : chalk.red('does not answer');
  return `cube ${cube.container}  ${cube.image}  ${cube.url ?? ''}${cube.url === null ? '' : '  '}${answers}  ${chalk.gray(FOUND_WORDS)}`;
}

/**
 * What reading a host found, in lines.
 *
 * @param summary - The host, as read.
 * @returns The lines.
 */
function hostRead_lines(summary: HostSummary): string[] {
  if (summary.read === null) return [`  ${chalk.yellow('not read')}: ${summary.why ?? 'not asked'}`];
  if (summary.reachable === false) return [`  ${chalk.red('does not answer')}: ${summary.why ?? ''}`];
  if (summary.engine === null) return [`  answers; its container engine could not be read: ${summary.why ?? ''}`];
  const cubes: string[] = summary.cubes.map((cube: FoundCube): string => `  ${foundCube_line(cube)}`);
  return [`  answers  ${summary.engine.name} ${summary.engine.version ?? chalk.gray('(version unknown)')}`, ...(cubes.length > 0 ? cubes : [chalk.gray('  no CUBE running')])];
}

/**
 * A host's `host status` block: its record's lines, then what reading it found.
 *
 * @param summary - The host, as read.
 * @returns The lines.
 *
 * @example
 * ```ts
 * hostStatus_lines(summary); // ['titan  ssh rudolph@titan.example.org', '  declared …', '  answers  docker 27.3.1', '  cube chris  …']
 * ```
 */
export function hostStatus_lines(summary: HostSummary): string[] {
  return [...hostRecord_lines(summary), ...hostRead_lines(summary)];
}

/**
 * Every CUBE found on the declared hosts, read now.
 *
 * @param context - The hosts and how they are reached.
 * @returns The CUBEs, host by host.
 *
 * @example
 * ```ts
 * const found: FoundCube[] = await hostCubes_read(context);
 * ```
 */
export async function hostCubes_read(context: HostCommandContext): Promise<FoundCube[]> {
  const summaries: HostSummary[] = await hostSummaries_read(context.hosts.hosts_list(), context.reach);
  return summaries.flatMap((summary: HostSummary): FoundCube[] => summary.cubes);
}

/**
 * The words that declare a host, for a refusal or an empty listing.
 */
const NEW_WORDS: string = 'host new <name> --ssh <user>@<address> [--key <file>], or host new <name> --local';

/**
 * The status of every host, or of those named.
 *
 * @param context - The session.
 * @param names - The hosts named; none, every one.
 * @returns The envelope.
 */
async function hostStatus_run(context: HostCommandContext, names: ReadonlyArray<string>): Promise<CommandEnvelope> {
  const all: DeclaredHost[] = context.hosts.hosts_list();
  if (all.length === 0 && names.length === 0) return envelope_ok(`no hosts: ${NEW_WORDS} declares one\n`, { kind: STRATUS_HOSTS_MODEL_KIND, data: { hosts: [] } });
  const missing: string[] = names.filter((name: string): boolean => !all.some((host: DeclaredHost): boolean => host.name === name));
  if (missing.length > 0) {
    const known: string = all.length === 0 ? 'none declared' : all.map((host: DeclaredHost): string => host.name).join(', ');
    return envelope_error('', undefined, `host: ${missing.join(', ')}: no such host (${known}); ${NEW_WORDS} declares one\n`);
  }
  const chosen: DeclaredHost[] = names.length === 0 ? all : all.filter((host: DeclaredHost): boolean => names.includes(host.name));
  const summaries: HostSummary[] = await hostSummaries_read(chosen, context.reach);
  const blocks: string[] = summaries.map((summary: HostSummary): string => hostStatus_lines(summary).join('\n'));
  return envelope_ok(`${blocks.join('\n\n')}\n`, { kind: STRATUS_HOSTS_MODEL_KIND, data: { hosts: summaries } });
}

/** What `host new`'s line names. */
interface NewOptions {
  /** `--ssh <user>@<address>`. */
  readonly ssh: string | undefined;
  /** `--key <file>`. */
  readonly key: string | undefined;
  /** `--local`. */
  readonly local: boolean;
}

/**
 * The spec a `host new` line declares.
 *
 * @param options - The line's options.
 * @returns The spec, or why the line declares none.
 */
function hostSpec_read(options: NewOptions): HostSpec | string {
  if (options.local === (options.ssh !== undefined)) return 'give one way to reach the host: --ssh <user>@<address>, or --local';
  if (options.local) return options.key === undefined ? { reach: 'local' } : '--key is for a host reached over ssh';
  const target: SshTarget | null = sshTarget_parse(options.ssh ?? '');
  if (target === null) return `${options.ssh ?? ''}: not <user>@<address> (a login name, then a host name or an IP address)`;
  return { reach: 'ssh', user: target.user, address: target.address, ...(options.key !== undefined ? { key: options.key } : {}) };
}

/**
 * Whether two specs say the same thing.
 *
 * @param a - One.
 * @param b - The other.
 * @returns True when they reach the host the same way.
 */
function specs_equal(a: HostSpec, b: HostSpec): boolean {
  return a.reach === b.reach && a.user === b.user && a.address === b.address && a.key === b.key;
}

/**
 * `host new`: declares a host, or says it unchanged, or what changed.
 *
 * @param context - The session.
 * @param name - Its name.
 * @param options - The line's options.
 * @returns The envelope.
 */
function hostNew_run(context: HostCommandContext, name: string, options: NewOptions): CommandEnvelope {
  if (!VM_NAME.test(name)) return envelope_error('', undefined, `host new: ${name}: a host's name is lower-case letters, digits and hyphens, starting with a letter, at most 32\n`);
  const spec: HostSpec | string = hostSpec_read(options);
  if (typeof spec === 'string') return envelope_error('', undefined, `host new: ${name}: ${spec}\n`);
  const other: DeclaredHost | undefined = context.hosts.hosts_list().find((host: DeclaredHost): boolean => host.name !== name && host.spec.reach === 'local');
  if (spec.reach === 'local' && other !== undefined) return envelope_error('', undefined, `host new: ${name}: this machine is already declared, as ${other.name}\n`);
  const kept: DeclaredHost | null = context.hosts.host_read(name);
  if (kept !== null && specs_equal(kept.spec, spec)) return envelope_ok(`${name}: unchanged\n`, { kind: STRATUS_HOSTS_MODEL_KIND, data: { hosts: [hostRecordSummary_make(kept)] } });
  let declared: DeclaredHost;
  try {
    declared = context.hosts.host_declare(name, spec);
  } catch (error: unknown) {
    return envelope_error('', undefined, `host new: ${name}: ${error instanceof Error ? error.message : String(error)}\n`);
  }
  const summary: HostSummary = hostRecordSummary_make(declared);
  const said: string = kept === null ? 'declared' : `changed (it was ${reach_words(hostRecordSummary_make(kept))})`;
  return envelope_ok(`${name}: ${said}\n${hostRecord_lines(summary).join('\n')}\n`, { kind: STRATUS_HOSTS_MODEL_KIND, data: { hosts: [summary] } });
}

/**
 * `host forget`: drops a host's record; the host itself is never touched.
 *
 * @param context - The session.
 * @param name - The host.
 * @returns The envelope.
 */
function hostForget_run(context: HostCommandContext, name: string): CommandEnvelope {
  if (!context.hosts.names_list().includes(name)) return envelope_error('', undefined, `host forget: ${name}: no such host\n`);
  context.hosts.record_forget(name);
  return envelope_ok(`${name}: forgotten; nothing on the host was touched, and what runs there keeps running\n`);
}

/** A host, as a line names it. */
const HOST_OPERAND = { name: 'name', kind: 'host', summary: 'The host' } as const;

/** What a `host` line may hold. */
const HOST_GRAMMAR = {
  operands: [{ name: 'name', kind: 'host', optional: true, summary: 'A host: host <name> shows its status' }],
  bare: { summary: 'Every declared host\'s status: whether it answers, its engine, the CUBEs running there' },
  subcommands: {
    status: { summary: 'Read each host: whether it answers, its container engine, every CUBE running there', operands: [{ name: 'names', kind: 'host', optional: true, repeat: true, summary: 'The hosts; none, every one' }] },
    new: {
      summary: 'Declare a host stratus did not build, reached over ssh or this machine',
      operands: [{ name: 'name', kind: 'word', summary: 'Its name, a DNS label' }],
      options: {
        ssh: { long: 'ssh', summary: 'Reach it over ssh as this user at this address', value: { name: 'user@address', kind: 'word' } },
        key: { long: 'key', summary: 'The ssh key file to reach it with; none, ssh chooses', value: { name: 'file', kind: 'hostPath' } },
        local: { long: 'local', summary: 'The machine this session runs on, reached directly' },
      },
    },
    forget: { summary: 'Drop a host\'s record; the host itself is never touched', operands: [HOST_OPERAND] },
  },
} as const satisfies CommandGrammar;

/**
 * Runs one `host` line.
 *
 * @param context - The session.
 * @param args - The line, parsed.
 * @returns The envelope.
 */
async function hostLine_run(context: HostCommandContext, args: CommandArguments<typeof HOST_GRAMMAR>): Promise<CommandEnvelope> {
  switch (args.subcommand) {
    case null: return hostStatus_run(context, args.operands.name === undefined ? [] : [args.operands.name]);
    case 'status': return hostStatus_run(context, args.operands.names);
    case 'new': return hostNew_run(context, args.operands.name, { ssh: args.options.ssh, key: args.options.key, local: args.options.local });
    case 'forget': return hostForget_run(context, args.operands.name);
  }
}

/** What `help host` says of it. */
const HOST_DESCRIPTION: string = 'A host is a machine stratus did not build that runs containers with Docker or Podman: a lab server, a workstation, or the machine this session runs on. host new <name> --ssh <user>@<address> [--key <file>] declares one reached over ssh (batch mode, never a prompt; its host key is learned at first contact and kept with its record); host new <name> --local declares this machine, whose engine is read on its API socket. On a host already declared, host new says unchanged or what changed. The record says only how the host is reached and is kept on this stratus host (under ~/hosts/), never a secret: the key is named by its file and read by ssh alone. host forget <name> drops the record and never touches the host. host status reads each host, read-only: whether it answers, its engine and version, and every CUBE running there (the fnndsc/cube image, from Docker Hub or ghcr.io; its workers are not counted), with its version (the image\'s tag), the port it is published on, its address (http://<address>:<port>/api/v1/, localhost for this machine) and whether it answers HTTP there (any answer is up; no credential is ever sent). A CUBE found so was not deployed by stratus: stratus holds no secret for it and offers no verb that changes it; chris status lists it as found. Reading a host needs the session to be allowed to start programs on its host (--host-control=shell).';

/**
 * `host`: the declaration, over the session's hosts.
 *
 * @param context - The session.
 * @returns The declaration.
 *
 * @example
 * ```ts
 * commands_register({ declarations: [hostCommand_make(context)] }, 'backend');
 * ```
 */
export function hostCommand_make(context: HostCommandContext): CommandDeclaration<typeof HOST_GRAMMAR> {
  const hostLine_handle = (args: CommandArguments<typeof HOST_GRAMMAR>): Promise<CommandEnvelope> => hostLine_run(context, args);
  return command_declare({
    name: 'host',
    grammar: HOST_GRAMMAR,
    help: {
      summary: 'Declare hosts stratus did not build, and read the CUBEs running on them',
      category: 'Resources',
      description: HOST_DESCRIPTION,
      examples: ['host new titan --ssh rudolph@titan.example.org --key ~/.ssh/id_ed25519', 'host new laptop --local', 'host', 'host status titan', 'host forget titan'],
    },
    handler: hostLine_handle,
  });
}
