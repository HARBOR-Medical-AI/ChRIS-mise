/**
 * @file `chris deploy` as a job (docs/stratus.adoc, D16): ChRIS goes on a
 * built VM after the build, over the bastion path, never through cloud-init
 * (user data is readable by anyone who can read the compartment's
 * instances). The job reaches the VM, waits for its cloud-init, writes the
 * compose file and its environment to the data volume, starts it, waits for
 * CUBE, registers the compute resource the plugin uploads name (a compute
 * already on this pfcon under another name is renamed, its plugins and jobs
 * kept), and checks that `chris` sees the admin API. With a host, it then waits for public
 * DNS to show the VM's address and for the certificate; with a porter, for
 * porter's name and its certificate too. A porter is the latest release on
 * npm at every deploy: its image is built without Docker's layer cache, and
 * the version installed is read back from it for the record. With berths,
 * it pulls the berth image that porter names (a tag that moves, so every
 * deploy pulls) and waits for the launcher's socket.
 *
 * Every line CUBE is asked goes from the VM itself to 127.0.0.1:8000, the
 * admin password in curl's configuration on stdin, never on a command line.
 *
 * @module
 */
import type { JobContext, JobRun } from '@fnndsc/brasa/core';
import { BERTH_LAUNCHER_SECRET_FILE, BERTH_POLICY_FILE } from '@fnndsc/menu';
import { z } from 'zod';

import { apiUrl_derive, BERTH_DIR, caddyfile_render, CHRIS_DIR, compose_render, cubeEnv_render, LAUNCHER_CONTAINER, launcherEnv_render, PFCON_HOST, PFCON_USER, pfconEnv_render, PORTER_IMAGE, PORTER_UID, porterEnv_render, type ChrisSecrets, type ChrisTarget } from './compose.js';
import { berthLimits_equal } from './plan.js';
import { BERTH_LIMITS_DEFAULT, CHRIS_IMAGES, type ChrisProfile } from './profiles.js';
import { adminHome_say, adminHomeProgram_render, CUBE_PYTHON_LINE } from './users.js';
import type { BuildCall, CloudBuilder } from '../cloud/builder.js';
import type { NetStore } from '../net/state.js';
import { json_read } from '../read.js';
import { vm_read } from '../vm/build.js';
import { vmKept_write } from '../vm/keep.js';
import { pause, vmRemote_open, type RemoteAnswer, type VmRemote } from '../vm/remote.js';
import { CHRIS_PORTER_TAG, CHRIS_URL_TAG } from '../vm/state.js';
import type { BerthLimits, VmRecord, VmStore } from '../vm/state.js';

/** What a deploy is asked for. */
export interface DeployRequest {
  readonly vm: string;
  readonly profile: ChrisProfile;
  /** The compute resource's name, as plugin uploads name it. */
  readonly compute: string;
  readonly host: string | null;
  /** The name porter answers to, or null for no porter; needs a host. */
  readonly porter: string | null;
  /** Whether porter starts each person's session in a berth of its own; needs a porter. */
  readonly berths: boolean;
  /** What one berth may use, written to the launcher's policy; the launcher's defaults when absent. */
  readonly berthLimits?: BerthLimits;
  readonly secrets: ChrisSecrets;
}

/** Where npm installed porter, in porter's image. */
const PORTER_INSTALLED: string = '/usr/local/lib/node_modules/@fnndsc/porter';

/** Where porter's release names the berth image its launcher starts berths from, in porter's image. */
const BERTH_IMAGE_MODULE: string = `${PORTER_INSTALLED}/dist/launcher/launcher.js`;

/** A version as npm publishes one, which is what porter's image is asked for. */
const PORTER_VERSION_SHAPE: RegExp = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?$/;

/** The label the launcher puts on every berth, wire and volume it makes. */
const BERTH_LABEL: string = 'org.fnndsc.mise.berth';

/** An image's name, by tag or by digest: what a shell line can carry whole. */
const BERTH_IMAGE_SHAPE: RegExp = /^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/;

/** What a deploy runs over. */
export interface DeployDeps {
  readonly store: VmStore;
  readonly nets: NetStore;
  readonly builder: CloudBuilder;
  /** Reaches the VM; {@link vmRemote_open} when absent. */
  readonly remote_open?: (name: string, call: BuildCall) => Promise<VmRemote>;
  /** The addresses public resolvers give a name. */
  readonly resolve: (host: string) => Promise<string[]>;
  /** Asks a URL from this host; the status, or null when it does not answer. */
  readonly status_get: (url: string) => Promise<number | null>;
  /** Between tries, in milliseconds; scaled down by tests. */
  readonly tickMs?: number;
}

/** The deploy's job id. */
export const CHRIS_JOBS = { deploy: (name: string): string => `chris-${name}-deploy` } as const;

/**
 * A string as curl's configuration file quotes it.
 *
 * @param text - The text.
 * @returns It, quoted.
 */
export function curlQuote(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * Runs a line, refusing a failure.
 *
 * @param remote - The VM.
 * @param line - The line.
 * @param what - What it does, for the refusal.
 * @param input - Its input.
 * @returns Its answer.
 * @throws {Error} When it exits non-zero.
 */
export async function run_must(remote: VmRemote, line: string, what: string, input?: string): Promise<RemoteAnswer> {
  const answer: RemoteAnswer = await remote.run(line, input);
  if (answer.code !== 0) throw new Error(`${what}: exit ${answer.code}: ${(answer.stderr || answer.stdout).trim().split('\n').slice(-3).join(' / ')}`);
  return answer;
}

/**
 * Asks CUBE on the VM as `chris`, the password on stdin.
 *
 * @param remote - The VM.
 * @param secrets - The admin password.
 * @param pathPart - The path under `http://127.0.0.1:8000/`.
 * @param json - A body to POST, when one is sent.
 * @returns The status and the body.
 */
export async function cube_ask(remote: VmRemote, secrets: ChrisSecrets, pathPart: string, json?: unknown): Promise<{ status: number; body: string }> {
  const config: string[] = [`user = ${curlQuote(`chris:${secrets.adminPassword}`)}`, 'header = "Accept: application/json"'];
  if (json !== undefined) config.push(`json = ${curlQuote(JSON.stringify(json))}`);
  const answer: RemoteAnswer = await remote.run(`curl -s -K - -w '\\n%{http_code}' http://127.0.0.1:8000/${pathPart}`, `${config.join('\n')}\n`);
  const lines: string[] = answer.stdout.trimEnd().split('\n');
  const status: number = Number(lines.pop() ?? '0');
  return { status: Number.isFinite(status) ? status : 0, body: lines.join('\n') };
}

/**
 * Waits until a test passes or the time is up.
 *
 * @param test - The test.
 * @param tries - How many tries.
 * @param everyMs - Between tries.
 * @param signal - Stops the wait.
 * @returns Whether it passed.
 */
export async function until(test: () => Promise<boolean>, tries: number, everyMs: number, signal: AbortSignal): Promise<boolean> {
  for (let i: number = 0; i < tries && !signal.aborted; i++) {
    if (await test()) return true;
    await pause(everyMs, signal);
  }
  return false;
}

/**
 * The limits the berth launcher's policy file on the VM holds: what it read
 * when it started. A missing file or one that names none is the defaults.
 *
 * @param remote - The VM.
 * @returns The limits, or null when the file is no policy (the launcher is then restarted to be sure).
 */
async function berthLimits_read(remote: VmRemote): Promise<BerthLimits | null> {
  const answer: RemoteAnswer = await remote.run(`sudo cat ${BERTH_DIR}/${BERTH_POLICY_FILE} 2>/dev/null`);
  if (answer.code !== 0 || answer.stdout.trim() === '') return BERTH_LIMITS_DEFAULT;
  let parsed: unknown;
  try {
    parsed = JSON.parse(answer.stdout);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  const policy: { cpus?: unknown; memoryGib?: unknown } = parsed as { cpus?: unknown; memoryGib?: unknown };
  const cpus: unknown = policy.cpus ?? BERTH_LIMITS_DEFAULT.cpus;
  const memoryGib: unknown = policy.memoryGib ?? BERTH_LIMITS_DEFAULT.memoryGib;
  return typeof cpus === 'number' && typeof memoryGib === 'number' ? { cpus, memoryGib } : null;
}

/**
 * Builds porter's image from the latest release on npm, and reads back the
 * version it holds. The build uses none of Docker's layer cache: a cached
 * `npm install` layer would keep the release an earlier deploy installed.
 * The launcher runs the same image, so the one build serves both.
 *
 * @param remote - The VM.
 * @param context - The job's log.
 * @returns The porter version installed in the image.
 * @throws {Error} When the build fails or the image names no version.
 */
async function porterImage_build(remote: VmRemote, context: JobContext): Promise<string> {
  await run_must(remote, `cd ${CHRIS_DIR} && docker compose build -q --no-cache porter`, 'building porter\'s image');
  const read: RemoteAnswer = await run_must(remote, `docker run --rm --entrypoint node ${PORTER_IMAGE} -p "require('${PORTER_INSTALLED}/package.json').version"`, 'reading the porter version installed');
  const version: string = read.stdout.trim().split('\n').pop() ?? '';
  if (!PORTER_VERSION_SHAPE.test(version)) throw new Error(`reading the porter version installed: ${version || 'nothing'} is not a version`);
  context.log_write(`porter ${version} installed, the latest release on npm`);
  return version;
}

/**
 * Pulls the berth image the porter just built names, before any login waits
 * on it. The name is a tag that moves, so every deploy pulls it.
 *
 * @param remote - The VM.
 * @param context - The job's log.
 * @returns The image's name.
 * @throws {Error} When porter names none or the pull fails.
 */
async function berthImage_pull(remote: VmRemote, context: JobContext): Promise<string> {
  const named: RemoteAnswer = await run_must(remote, `docker run --rm --entrypoint node ${PORTER_IMAGE} --input-type=module -e "console.log((await import('${BERTH_IMAGE_MODULE}')).BERTH_IMAGE_DEFAULT)"`, 'reading the berth image porter names');
  const image: string = named.stdout.trim().split('\n').pop() ?? '';
  if (!BERTH_IMAGE_SHAPE.test(image)) throw new Error(`reading the berth image porter names: ${image || 'nothing'} is not an image's name`);
  context.log_write(`pulling the berth image ${image}`);
  await run_must(remote, `docker pull -q ${image}`, 'pulling the berth image');
  return image;
}

/**
 * Waits for the VM's cloud-init: Docker and the data volume.
 *
 * @param remote - The VM.
 * @param vm - The VM's name, for the refusal.
 * @param tick - Between tries, in milliseconds.
 * @param context - The job's log and stop.
 * @throws {Error} When it has not finished in fifteen minutes.
 */
async function cloudInit_wait(remote: VmRemote, vm: string, tick: number, context: JobContext): Promise<void> {
  context.log_write('waiting for the VM\'s cloud-init (Docker, the data volume)');
  if (!await until(async (): Promise<boolean> => (await remote.run('test -f /var/lib/cloud/stratus-ready')).code === 0, 90, tick, context.signal)) throw new Error(`${vm}: cloud-init did not finish within fifteen minutes (/var/lib/cloud/stratus-ready)`);
}

/**
 * Writes the compose file and its environment to the data volume, each
 * whole: porter's with a porter, the launcher's with berths.
 *
 * @param remote - The VM.
 * @param request - The deploy asked.
 * @param target - The host, the address, porter and the berths.
 * @param berths - Whether porter starts berths.
 * @param context - The job's log.
 */
async function chrisFiles_write(remote: VmRemote, request: DeployRequest, target: ChrisTarget, berths: boolean, context: JobContext): Promise<void> {
  const files: Array<[string, string, string]> = [
    ['compose.yml', compose_render(request.profile, target), '0644'],
    ['cube.env', cubeEnv_render(target, request.secrets), '0600'],
    ['pfcon.env', pfconEnv_render(request.secrets), '0600'],
    ['Caddyfile', caddyfile_render(target), '0644'],
    ...(request.porter !== null ? [['porter.env', porterEnv_render(target, request.secrets), '0600'] as [string, string, string]] : []),
    ...(berths ? [['launcher.env', launcherEnv_render(request.profile, target), '0600'] as [string, string, string]] : []),
  ];
  for (const [file, text, mode] of files) await run_must(remote, `umask 077 && cat > ${CHRIS_DIR}/${file}.new && chmod ${mode} ${CHRIS_DIR}/${file}.new && mv ${CHRIS_DIR}/${file}.new ${CHRIS_DIR}/${file}`, `writing ${file}`, text);
  context.log_write(`wrote ${files.map(([file]): string => file).join(', ')} to ${CHRIS_DIR}`);
}

/**
 * Decides whether the berth launcher is restarted, from the policy file it
 * read when it started, then writes its secret and the new policy.
 *
 * @param remote - The VM.
 * @param request - The deploy asked.
 * @param record - The VM's record as the deploy found it.
 * @param berthLimits - What one berth may use.
 * @param context - The job's log.
 * @returns Whether the launcher, up, reads other limits than these.
 * @throws {Error} When the launcher's secret is missing, or a write fails.
 */
async function berthPolicy_write(remote: VmRemote, request: DeployRequest, record: VmRecord, berthLimits: BerthLimits, context: JobContext): Promise<boolean> {
  const wasLimits: BerthLimits | null = await berthLimits_read(remote);
  const wasUp: boolean = record.chris?.berths === 'launcher' || (await remote.run(`docker inspect -f '{{.State.Running}}' ${LAUNCHER_CONTAINER}`)).stdout.trim() === 'true';
  const launcherRestart: boolean = wasUp && (wasLimits === null || !berthLimits_equal(wasLimits, berthLimits));
  // porter's and the launcher's own user (the image's node) reads the secret and makes the socket; nobody else.
  if (request.secrets.launcherSecret === undefined) throw new Error('berths need the launcher\'s secret');
  await run_must(remote, `sudo install -d -o ${PORTER_UID} -g ${PORTER_UID} -m 0700 ${BERTH_DIR} ${BERTH_DIR}/run`, `making ${BERTH_DIR}`);
  const berthFiles: Array<[string, string, string]> = [[BERTH_LAUNCHER_SECRET_FILE, `${request.secrets.launcherSecret}\n`, '0600'], [BERTH_POLICY_FILE, `${JSON.stringify({ cpus: berthLimits.cpus, memoryGib: berthLimits.memoryGib })}\n`, '0644']];
  for (const [file, text, mode] of berthFiles) await run_must(remote, `sudo sh -c 'umask 077 && cat > ${BERTH_DIR}/${file}.new && chown ${PORTER_UID}:${PORTER_UID} ${BERTH_DIR}/${file}.new && chmod ${mode} ${BERTH_DIR}/${file}.new && mv ${BERTH_DIR}/${file}.new ${BERTH_DIR}/${file}'`, `writing ${file}`, text);
  context.log_write(`wrote ${BERTH_LAUNCHER_SECRET_FILE} and ${BERTH_POLICY_FILE} (${berthLimits.cpus} CPU, ${berthLimits.memoryGib} GiB per berth) to ${BERTH_DIR}, owned by the image's node user`);
  return launcherRestart;
}

/** What the services were started with: porter's version and the berth image, each null when there is none. */
interface ServicesStarted {
  /** The porter version installed in porter's image. */
  readonly porterVersion: string | null;
  /** The berth image pulled. */
  readonly berthImage: string | null;
}

/**
 * What a deploy leaves behind, removed once the services run: the images its
 * builds and pulls took the name from (porter's, a berth's, a service's whose
 * tag moved), and porter's build cache. Left, each deploy keeps another few
 * gigabytes. Docker keeps an image any container has, a stopped one's too; an
 * image with a name, and every volume, is never touched.
 */
export const LEFTOVERS_PRUNE_LINE: string = 'docker image prune -f; docker builder prune -af';

/**
 * Pulls the images, builds porter's, starts the services, removes the images
 * newer ones replaced and the build cache, the berths when they were turned off, and
 * restarts the launcher for changed limits.
 *
 * @param remote - The VM.
 * @param request - The deploy asked.
 * @param record - The VM's record as the deploy found it.
 * @param berths - Whether porter starts berths.
 * @param launcherRestart - Whether the launcher reads other limits than these.
 * @param context - The job's log.
 * @returns The porter version installed and the berth image pulled, each null when there is none.
 */
async function services_start(remote: VmRemote, request: DeployRequest, record: VmRecord, berths: boolean, launcherRestart: boolean, context: JobContext): Promise<ServicesStarted> {
  context.log_write(request.porter !== null ? 'pulling the images, building porter\'s, and starting the services' : 'pulling the images and starting the services');
  await run_must(remote, `cd ${CHRIS_DIR} && docker compose pull -q --ignore-buildable`, 'docker compose pull');
  const porterVersion: string | null = request.porter !== null ? await porterImage_build(remote, context) : null;
  const berthImage: string | null = berths ? await berthImage_pull(remote, context) : null;
  // No service runs pfcon's op-job image: pfcon starts it for each job's copy, upload and delete, so it is pulled here, not at a first job.
  await run_must(remote, `docker pull -q ${CHRIS_IMAGES.pfconOpJob}`, 'pulling pfcon\'s op-job image');
  // Nothing is built here: porter's image is the one just built, which the launcher runs too.
  await run_must(remote, `cd ${CHRIS_DIR} && docker compose up -d --remove-orphans`, 'docker compose up');
  if (!berths && record.chris?.berths === 'launcher') {
    // Berths turned off: the launcher is gone with --remove-orphans; the berths and wires it made go too, the homes kept.
    await run_must(remote, `docker ps -aq --filter label=${BERTH_LABEL} | xargs -r docker rm -f && docker network ls -q --filter label=${BERTH_LABEL} | xargs -r docker network rm`, 'stopping the berths');
    context.log_write('berths off: removed the running berths and their networks; every person\'s home is kept');
  }
  if (launcherRestart) {
    // `up -d` does not recreate the launcher for a changed policy file; it reads the file when it starts.
    await run_must(remote, `cd ${CHRIS_DIR} && docker compose restart berth-launcher`, 'restarting the berth launcher');
    context.log_write('the berth limits changed: restarted the berth launcher to load them; running berths keep their old limits until they next start');
  }
  // Last, and never the deploy's failure: the services are up, and the next deploy clears what this one could not.
  context.log_write('removing the images this deploy replaced, and the build cache');
  const cleared: RemoteAnswer = await remote.run(LEFTOVERS_PRUNE_LINE);
  if (cleared.code !== 0) context.log_write(`some were not removed: ${cleared.stderr.trim().split('\n').at(-1) ?? ''}`);
  return { porterVersion, berthImage };
}

/**
 * Waits for the berth launcher's socket; its last words when it never answers.
 *
 * @param remote - The VM.
 * @param tick - Between tries, in milliseconds.
 * @param context - The job's log and stop.
 * @throws {Error} When it does not answer in five minutes.
 */
async function launcherSocket_wait(remote: VmRemote, tick: number, context: JobContext): Promise<void> {
  context.log_write('waiting for the berth launcher\'s socket');
  const healthy: boolean = await until(async (): Promise<boolean> => (await remote.run(`docker inspect -f '{{.State.Health.Status}}' ${LAUNCHER_CONTAINER}`)).stdout.trim() === 'healthy', 30, tick, context.signal);
  if (!healthy) {
    const logs: RemoteAnswer = await remote.run(`docker logs --tail 5 ${LAUNCHER_CONTAINER} 2>&1`);
    throw new Error(`the berth launcher did not answer on its socket in five minutes: ${logs.stdout.trim().split('\n').join(' / ')}`);
  }
  context.log_write('the berth launcher is up: porter can start a berth for each person');
}

/**
 * Waits for CUBE on the VM, its migrations first; the services' states when it never answers.
 *
 * @param remote - The VM.
 * @param tick - Between tries, in milliseconds.
 * @param context - The job's log and stop.
 * @throws {Error} When it does not answer in ten minutes.
 */
async function cubeUp_wait(remote: VmRemote, tick: number, context: JobContext): Promise<void> {
  context.log_write('waiting for CUBE (migrations first)');
  const up: boolean = await until(async (): Promise<boolean> => {
    const answer: RemoteAnswer = await remote.run('curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8000/api/v1/');
    return answer.stdout.trim() === '200' || answer.stdout.trim() === '401';
  }, 60, tick, context.signal);
  if (!up) {
    const ps: RemoteAnswer = await remote.run(`cd ${CHRIS_DIR} && docker compose ps -a --format '{{.Service}} {{.State}} {{.Status}}'`);
    throw new Error(`CUBE did not answer on 127.0.0.1:8000 in ten minutes; services: ${ps.stdout.trim().split('\n').join('; ')}`);
  }
}

/**
 * Gives the admin its home, which CUBE's own superuser leaves out, so a session signed in as chris has its feeds.
 *
 * @param remote - The VM.
 * @param context - The job's log.
 * @throws {Error} When the program fails or says nothing of the home.
 */
async function adminHome_give(remote: VmRemote, context: JobContext): Promise<void> {
  context.log_write(adminHome_say(await remote.run(CUBE_PYTHON_LINE, adminHomeProgram_render())));
}

/** pfcon's address, as CUBE keeps it for the compute resource. */
const PFCON_URL: string = `http://${PFCON_HOST}:5005/api/v1/`;

/** What the compute-name program did: renamed this pfcon's one other compute, or removed the empty ones and named those holding work. */
const COMPUTE_SAID = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('renamed'), was: z.string() }),
  z.object({ kind: z.literal('tidied'), dropped: z.array(z.string()), held: z.array(z.string()) }),
]);

/** The compute-name program's answer. */
type ComputeSaid = z.infer<typeof COMPUTE_SAID>;

/** What the compute-name program's answer line starts with. */
export const COMPUTE_MARK: string = 'stratus-compute';

/**
 * The program that leaves this pfcon one compute resource, under the name
 * asked: CUBE's admin API renames none, so it runs in CUBE's container. With
 * the name asked missing and one other compute on this pfcon, that one is
 * renamed, keeping its plugins and its jobs. With the name asked there, every
 * other compute on this pfcon that holds no plugin and no job (one a deploy
 * under another name registered) is removed; one that holds work is left and
 * said.
 *
 * @param name - The compute's name asked.
 * @returns The Python program.
 * @example
 * await remote.run(CUBE_PYTHON_LINE, computeNameProgram_render('NERC')); // prints 'stratus-compute {"kind": "tidied", …}'
 */
export function computeNameProgram_render(name: string): string {
  const carried: string = Buffer.from(JSON.stringify({ name, url: PFCON_URL }), 'utf-8').toString('base64');
  return [
    'import base64, json',
    'from plugins.models import ComputeResource',
    `ask = json.loads(base64.b64decode('${carried}').decode('utf-8'))`,
    'named = ComputeResource.objects.filter(name=ask["name"]).first()',
    'others = list(ComputeResource.objects.filter(compute_url=ask["url"]).exclude(name=ask["name"]))',
    'if named is None and len(others) == 1:',
    '    ComputeResource.objects.filter(pk=others[0].pk).update(name=ask["name"])',
    '    said = {"kind": "renamed", "was": others[0].name}',
    'else:',
    '    empty = [each for each in others if each.plugins.count() == 0 and each.plugin_instances.count() == 0]',
    '    dropped = [each.name for each in empty] if named is not None else []',
    '    for each in (empty if named is not None else []):',
    '        each.delete()',
    '    said = {"kind": "tidied", "dropped": dropped, "held": [each.name for each in others if each.name not in dropped]}',
    `print("${COMPUTE_MARK} " + json.dumps(said))`,
    '',
  ].join('\n');
}

/**
 * Leaves this pfcon one compute, under the name asked (`computeNameProgram_render`).
 *
 * @param remote - The VM.
 * @param name - The compute's name asked.
 * @param context - The job's log.
 * @throws {Error} When the program fails or says nothing.
 */
async function computeName_settle(remote: VmRemote, name: string, context: JobContext): Promise<void> {
  const answer: RemoteAnswer = await remote.run(CUBE_PYTHON_LINE, computeNameProgram_render(name));
  const line: string | undefined = answer.stdout.split('\n').find((each: string): boolean => each.startsWith(`${COMPUTE_MARK} `));
  if (answer.code !== 0 || line === undefined) throw new Error(`naming the compute resource ${name} in CUBE: exit ${String(answer.code)}: ${(answer.stderr || answer.stdout).trim().split('\n').slice(-3).join(' / ')}`);
  const said: ComputeSaid = json_read(line.slice(COMPUTE_MARK.length + 1), COMPUTE_SAID, 'chris deploy: the compute-name answer');
  if (said.kind === 'renamed') { context.log_write(`renamed the compute resource ${said.was} to ${name}, its plugins and jobs kept`); return; }
  if (said.dropped.length > 0) context.log_write(`removed the empty compute resource${said.dropped.length > 1 ? 's' : ''} ${said.dropped.join(', ')} beside ${name} on this pfcon`);
  if (said.held.length > 0) context.log_write(`left the compute resource${said.held.length > 1 ? 's' : ''} ${said.held.join(', ')} on this pfcon beside ${name}: ${said.held.length > 1 ? 'they hold' : 'it holds'} plugins or jobs`);
}

/**
 * Registers the compute resource plugin uploads name, once: pfcon, in-network.
 *
 * @param remote - The VM.
 * @param request - The deploy asked: the compute's name, the VM, the passwords.
 * @param context - The job's log.
 * @throws {Error} When CUBE refuses the search or the registration.
 */
async function computeResource_register(remote: VmRemote, request: DeployRequest, context: JobContext): Promise<void> {
  await computeName_settle(remote, request.compute, context);
  const found = await cube_ask(remote, request.secrets, `api/v1/computeresources/search/?name=${encodeURIComponent(request.compute)}`);
  if (found.status !== 200) throw new Error(`asking CUBE for the compute resource ${request.compute}: HTTP ${found.status} (is the admin password the one CUBE was made with?)`);
  if (found.body.includes(`"name":"${request.compute}"`) || found.body.includes(`"name": "${request.compute}"`)) {
    context.log_write(`the compute resource ${request.compute} is registered`);
  } else {
    const made = await cube_ask(remote, request.secrets, 'chris-admin/api/v1/computeresources/', {
      name: request.compute,
      compute_url: PFCON_URL,
      compute_user: PFCON_USER,
      compute_password: request.secrets.pfconPassword,
      compute_innetwork: true,
      description: `pfcon on ${request.vm}, in-network, beside CUBE (stratus chris deploy)`,
    });
    if (made.status !== 201) throw new Error(`registering the compute resource ${request.compute}: HTTP ${made.status}: ${made.body.slice(0, 200)}`);
    context.log_write(`registered the compute resource ${request.compute} (pfcon, in-network)`);
  }
}

/**
 * Checks that `chris` sees the admin API, which the plugin uploads register through.
 *
 * @param remote - The VM.
 * @param secrets - The admin password.
 * @param context - The job's log.
 * @throws {Error} When it does not.
 */
async function adminApi_check(remote: VmRemote, secrets: ChrisSecrets, context: JobContext): Promise<void> {
  const root = await cube_ask(remote, secrets, 'api/v1/');
  if (root.status !== 200 || !root.body.includes('/chris-admin/')) throw new Error(`chris cannot reach the admin API at /api/v1/ (HTTP ${root.status}): plugin uploads would fail`);
  context.log_write('chris can reach the admin API: plugin uploads can register');
}

/**
 * Says on the machine itself what runs there; a tag that cannot be written
 * is said, never the deploy's failure.
 *
 * @param deps - The deploy's deps.
 * @param request - The deploy asked.
 * @param instanceId - The machine.
 * @param url - CUBE's address.
 * @param context - The job's log and stop.
 */
async function instance_tagRun(deps: DeployDeps, request: DeployRequest, instanceId: string, url: string, context: JobContext): Promise<void> {
  try {
    // The caller asked that it is there: read once more here, as the call reads it.
    await deps.builder.instance_tag?.({ region: deps.store.record_read(request.vm)?.region ?? '', instanceId, tags: { [CHRIS_URL_TAG]: url, ...(request.porter !== null ? { [CHRIS_PORTER_TAG]: request.porter } : {}) } }, { log: (line: string): void => context.log_write(line), signal: context.signal });
  } catch (error: unknown) {
    context.log_write(`could not tag the instance as running ChRIS (${error instanceof Error ? error.message : String(error)}): other sessions reading the tenancy will not know it runs ChRIS`);
  }
}

/**
 * Records the deploy on the VM's record: its profile, compute, address and
 * images, porter's version and the berths' image and limits when there are.
 *
 * @param deps - The deploy's deps.
 * @param request - The deploy asked.
 * @param url - CUBE's address.
 * @param started - The porter version and the berth image the services started with.
 * @param berthLimits - What one berth may use.
 */
function chrisRecord_write(deps: DeployDeps, request: DeployRequest, url: string, started: ServicesStarted, berthLimits: BerthLimits): void {
  const { porterVersion, berthImage } = started;
  deps.store.record_update(request.vm, (current: VmRecord): void => {
    current.chris = { profile: request.profile.name, compute: request.compute, host: request.host, url, deployed: new Date().toISOString(), image: CHRIS_IMAGES.cube, ...(request.host !== null ? { dns: 'waiting' } : {}), ...(request.porter !== null && porterVersion !== null ? { porter: request.porter, porterVersion } : {}), ...(berthImage !== null ? { berths: 'launcher' as const, berthImage, berthLimits: { cpus: berthLimits.cpus, memoryGib: berthLimits.memoryGib } } : {}) };
  });
}

/**
 * Waits for public DNS to give the host the VM's address and for Caddy's
 * certificate; with a porter, for porter's name and its door too.
 *
 * @param deps - The deploy's deps: how a name resolves and a URL answers.
 * @param request - The deploy asked: porter's name.
 * @param host - The host, which public DNS is to give the address.
 * @param address - The VM's address.
 * @param url - CUBE's address.
 * @param tick - Between tries, in milliseconds.
 * @param context - The job's log and stop.
 * @throws {Error} When a name does not resolve or a door does not answer yet (a deploy again resumes here).
 */
async function publicNames_wait(deps: DeployDeps, request: DeployRequest, host: string, address: string, url: string, tick: number, context: JobContext): Promise<void> {
  context.log_write(`waiting for public DNS to resolve ${host} to ${address} (checking each minute, for up to an hour)`);
  const seen: boolean = await until(async (): Promise<boolean> => (await deps.resolve(host)).includes(address), 60, tick * 6, context.signal);
  if (!seen) throw new Error(`${host} does not resolve to ${address} yet: run chris deploy again to resume from here`);
  context.log_write(`${host} resolves to ${address}; waiting for Caddy's certificate`);
  const secure: boolean = await until(async (): Promise<boolean> => { const status: number | null = await deps.status_get(url); return status === 200 || status === 401; }, 30, tick, context.signal);
  if (!secure) throw new Error(`${url} does not answer over HTTPS yet: Caddy may still be getting the certificate; run chris deploy again to resume from here`);
  context.log_write(`${url} answers over HTTPS`);
  if (request.porter !== null) {
    const porter: string = request.porter;
    const door: string = `https://${porter}/login`;
    context.log_write(`waiting for public DNS to resolve ${porter} to ${address}, then for porter's certificate`);
    if (!await until(async (): Promise<boolean> => (await deps.resolve(porter)).includes(address), 60, tick * 6, context.signal)) throw new Error(`${porter} does not resolve to ${address} yet: run chris deploy again to resume from here`);
    if (!await until(async (): Promise<boolean> => await deps.status_get(door) === 200, 30, tick, context.signal)) throw new Error(`${door} does not answer over HTTPS yet: Caddy may still be getting the certificate, or porter is still starting; run chris deploy again to resume from here`);
    context.log_write(`${door} answers over HTTPS: porter's login page`);
  }
}

/**
 * Opens a remote session to the target VM using `deps.remote_open` or the bastion opener.
 *
 * @param deps - The deploy's deps.
 * @param vm - The VM's name.
 * @param call - The build call.
 * @returns The opened remote.
 */
function deployRemote_open(deps: DeployDeps, vm: string, call: BuildCall): Promise<VmRemote> {
  const open = deps.remote_open ?? ((name: string, inner: BuildCall): Promise<VmRemote> => vmRemote_open(name, { store: deps.store, nets: deps.nets, builder: deps.builder }, inner));
  return open(vm, call);
}

/**
 * Prepares the ChRIS directory, renders and writes compose/env files, and writes the berth launcher policy when berths are enabled.
 *
 * @param remote - The VM.
 * @param request - The deploy asked.
 * @param record - The VM's record as the deploy found it.
 * @param address - The VM's public IP address.
 * @param context - The job's log.
 * @returns The rendered target, whether porter starts berths, the berth limits, and whether the berth launcher must restart.
 */
async function targetFiles_prepare(
  remote: VmRemote,
  request: DeployRequest,
  record: VmRecord,
  address: string,
  context: JobContext,
): Promise<readonly [ChrisTarget, boolean, BerthLimits, boolean]> {
  await run_must(remote, `sudo install -d -o ubuntu -g ubuntu -m 0750 ${CHRIS_DIR}`, `making ${CHRIS_DIR}`);
  const berths: boolean = request.berths && request.porter !== null;
  const berthLimits: BerthLimits = request.berthLimits ?? BERTH_LIMITS_DEFAULT;
  // The launcher alone is given the group that owns Docker's socket.
  const dockerGid: number | null = berths ? Number((await run_must(remote, 'stat -c %g /var/run/docker.sock', 'reading the group of Docker\'s socket')).stdout.trim()) : null;
  if (dockerGid !== null && !Number.isInteger(dockerGid)) throw new Error('reading the group of Docker\'s socket: not a number');
  const target: ChrisTarget = { host: request.host, address, porter: request.porter, berths: dockerGid !== null ? { dockerGid } : null };
  await chrisFiles_write(remote, request, target, berths, context);
  // What the launcher read when it started is the policy file on the VM, not the record, which a failed run leaves behind; read it before it is written again.
  const launcherRestart: boolean = berths ? await berthPolicy_write(remote, request, record, berthLimits, context) : false;
  return [target, berths, berthLimits, launcherRestart];
}

/**
 * The deploy's job.
 *
 * @param request - The VM, the profile, the compute, the host, the secrets.
 * @param deps - What it runs over.
 * @returns The job's work.
 */
export function chrisDeployRun_make(request: DeployRequest, deps: DeployDeps): JobRun {
  return async (context: JobContext): Promise<void> => {
    const call: BuildCall = { log: (line: string): void => context.log_write(line), signal: context.signal };
    const tick: number = deps.tickMs ?? 10_000;
    const { record } = vm_read(deps.store, request.vm);
    const address: string | undefined = record.dataOutputs?.['public_ip'];
    if (address === undefined) throw new Error(`${request.vm}: it has no public address`);
    const remote: VmRemote = await deployRemote_open(deps, request.vm, call);

    await cloudInit_wait(remote, request.vm, tick, context);

    const [target, berths, berthLimits, launcherRestart] = await targetFiles_prepare(remote, request, record, address, context);

    const started: ServicesStarted = await services_start(remote, request, record, berths, launcherRestart, context);
    if (berths) await launcherSocket_wait(remote, tick, context);
    await cubeUp_wait(remote, tick, context);
    await adminHome_give(remote, context);
    await computeResource_register(remote, request, context);
    await adminApi_check(remote, request.secrets, context);

    const url: string = apiUrl_derive(target);
    // What runs here, said on the machine itself, so a session reading the tenancy (one that keeps no record of this
    // VM) knows it is CUBE at this address.
    const instanceId: string | undefined = deps.store.record_read(request.vm)?.machineOutputs?.['instance_id'];
    if (instanceId !== undefined && deps.builder.instance_tag !== undefined) await instance_tagRun(deps, request, instanceId, url, context);
    chrisRecord_write(deps, request, url, started, berthLimits);
    await kept_write(deps, request.vm, context);
    if (request.host === null) {
      const outside: number | null = await deps.status_get(url);
      context.log_write(`from here: ${url} answers ${outside ?? 'nothing'}`);
      return;
    }

    await publicNames_wait(deps, request, request.host, address, url, tick, context);
    deps.store.record_update(request.vm, (current: VmRecord): void => { if (current.chris !== undefined) current.chris.dns = 'seen'; });
    await kept_write(deps, request.vm, context);
  };
}

/**
 * Keeps the deploy's record and passwords in the tenancy beside the VM's SSH
 * key, so any session on any host manages this ChRIS; one the tenancy could
 * not keep is said loudly, and the host's copy holds them till a replay keeps them.
 *
 * @param deps - The deploy's deps.
 * @param vm - The VM.
 * @param context - The job's log and stop.
 * @returns Whether the tenancy keeps them now.
 */
export async function kept_write(deps: DeployDeps, vm: string, context: JobContext): Promise<boolean> {
  if (deps.builder.keep_write === undefined) return false;
  try {
    const kept: string | null = await vmKept_write(deps.builder, deps.store, vm, deps.store.record_read(vm)?.region ?? '', { log: (line: string): void => context.log_write(line), signal: context.signal });
    if (kept !== null) context.log_write(`${vm}: saved ${kept} in the tenancy`);
    return kept !== null;
  } catch (error: unknown) {
    context.log_write(`${vm}: NOT saved in the tenancy (${error instanceof Error ? error.message : String(error)}): only this host has ChRIS's passwords until chris deploy ${vm} runs again`);
    return false;
  }
}
