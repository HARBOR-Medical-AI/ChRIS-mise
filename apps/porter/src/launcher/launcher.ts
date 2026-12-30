/**
 * @file The berth launcher (docs/berths.adoc): starts, stops and reports one
 * person's berth, and fixes everything about it but who it is for. The
 * image is mise-berth's latest, pulled before a berth is made from it; the
 * home is the person's own volume, one for life; `/anchors` and `/outgoing`
 * are one work volume per person, both the person's to write, named to the
 * session by `MISE_BERTH_ANCHORS` and `MISE_BERTH_OUTGOING`; the cohort
 * porter names is a label and selects no volume; the CUBE token is written to a tmpfs at
 * `/run/mise/token`, mode 0400 and owned by the person's uid, on stdin,
 * never a command line or the environment; the limits are the spoke's
 * policy and the spoke refuses when full; no Docker socket, no privilege,
 * every capability dropped, no new privileges, a read-only root.
 *
 * The wires (berths.adoc, the topology): each berth hangs off porter on a
 * network of its own, `<prefix>-net-<user>`, whose members are that berth
 * and porter (joined when the berth starts, left when it stops, when porter
 * is a container; a porter on the host reaches the bridge as it is); every
 * berth also stands on `cube-net`, which blocks traffic between its
 * containers and carries only the CUBE API, published at its gateway or by
 * its public name. No berth has a path to another.
 *
 * @module
 */
import { berth_pathIn, berthKey_compute, identity_normalise } from '@fnndsc/calypso/berth';
import { BIND_ENV } from '@fnndsc/calypso/settings';
import { ansi_strip, BERTH_ANCHORS_ENV, BERTH_IMAGE, BERTH_IMAGE_ENV, BERTH_OUTGOING_ENV, berthCapacity_derive, profileFloor_get, type ChrisProfileFloor, type HostSize } from '@fnndsc/menu';

import type { BerthAccess } from '../host/sessionHost.js';
import { bootLine_redact } from '../host/bootLines.js';
import { DockerLogLines, type DockerAnswer, type DockerApi, type LogFollow, type LogLineSink } from './docker.js';
import type { BerthKeeper } from './keeper.js';
import { capacityRefusal_words, type BerthPolicy, type BerthRoom } from './policy.js';

/**
 * The image a berth runs when the deployment names none: mise-berth's
 * `latest`, a tag the Berth image workflow moves at every build on main. The
 * launcher pulls it before it makes a berth, so a berth made after the tag
 * moved runs the newer image.
 */
export const BERTH_IMAGE_DEFAULT: string = BERTH_IMAGE;

/** The label every berth, its networks and its volumes carry: the launcher's prefix. */
export const BERTH_LABEL: string = 'org.fnndsc.mise.berth';

/** Where the token lives inside a berth, on its tmpfs. */
export const BERTH_TOKEN_DIR: string = '/run/mise';

/** Where a berth's anchors stand: the session downloads each into `/anchors/<name>/`. */
export const BERTH_ANCHORS_DIR: string = '/anchors';

/** Where a berth's results are written, and what `berth close` returns as one node. */
export const BERTH_OUTGOING_DIR: string = '/outgoing';

/** The cohort word for a berth porter named no cohort for. */
export const NO_COHORT: string = 'none';

/** A CUBE user name, as CUBE takes one. */
const USER_NAME: RegExp = /^[A-Za-z0-9_.@+-]{1,32}$/;

/** What follows the prefix in a berth container's name: the user as the wire spells them and the identity's key, or, in the legacy name, the key alone. */
const BERTH_NAME_TAIL: RegExp = /^(?:[A-Za-z0-9_.-]+-)?[0-9a-f]{16}$/;

/** What porter asks a berth for. */
export interface BerthAsk {
  readonly user: string;
  /** CUBE's id for the user: the berth's uid. */
  readonly uid: number;
  /** The user-private group: CUBE's id again. */
  readonly gid: number;
  readonly cubeUrl: string;
  /** The user's CUBE token; null asks for the one the launcher holds from the last start. */
  readonly token: string | null;
  /**
   * The cohort (a feed's id) porter names; null or absent for none. It is the berth's
   * `cohort` label and `MISE_COHORT`, and selects no volume: what a berth works on is
   * the anchors its session names. Kept in the API so a porter and a launcher of
   * different releases still speak.
   */
  readonly cohort?: number | null;
}

/** A berth as the launcher reports it. */
export interface BerthState {
  readonly identity: string;
  readonly user: string;
  readonly state: 'running' | 'stopped';
  /** Where its calypso answers, on the berth's own wire, when running. */
  readonly url: string | null;
  /** Its calypso's attach token, when running. */
  readonly token: string | null;
  readonly container: string;
  /** The cohort it holds, or `none`. */
  readonly cohort: string;
  /** Why a running berth's address and token could not be read: it is up, and where it answers is not known. */
  readonly unread?: string;
}

/** One row of the engine's listing, read as a berth of this spoke. */
interface BerthRow {
  /** Its identity label, or '' when absent or blank. */
  identity: string;
  /** Its user label, or '' when absent or blank. */
  user: string;
  /** The cohort it holds, or `none`. */
  cohort: string;
  /** The engine's state for it, or '' when it says none. */
  engineState: string;
  /** Whether it holds its room (running, paused, restarting, removing). */
  up: boolean;
  /** The name the engine lists it by, or ''. */
  shown: string;
}

/** The engine states a container holds its room in, and might answer from. */
const UP_STATES: readonly string[] = ['running', 'paused', 'restarting', 'removing'];

/**
 * A berth label's text, blank or absent alike.
 *
 * @param row - A row of the engine's container listing.
 * @param name - The label after the berth prefix (`identity`, `user`).
 * @returns The label's text, or '' when it is absent, blank or not text.
 */
function labelText_read(row: unknown, name: string): string {
  return labelValue_read(field_get(row, 'Labels'), name);
}

/**
 * A berth label's text from a container's labels, blank or absent alike.
 *
 * @param labels - The labels (a listing row's, or an inspect's Config).
 * @param name - The label after the berth prefix.
 * @returns The text, or ''.
 */
function labelValue_read(labels: unknown, name: string): string {
  const value: unknown = field_get(labels, `${BERTH_LABEL}.${name}`);
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Whether a container's labels name a person (an identity or a user): then it is a berth, never a helper.
 *
 * @param labels - The labels.
 * @returns True when either is there and not blank.
 */
function labels_namePerson(labels: unknown): boolean {
  return labelValue_read(labels, 'identity') !== '' || labelValue_read(labels, 'user') !== '';
}

/**
 * Whether a listed container names a person.
 *
 * @param row - A row of the engine's container listing.
 * @returns True when its labels name an identity or a user.
 */
function row_namesPerson(row: unknown): boolean {
  return labels_namePerson(field_get(row, 'Labels'));
}

/**
 * Whether a listed container is the launcher's own helper (the one that gives a person their volumes), not a berth:
 * by its label, or by the name only a helper takes (a berth's name never ends in `-own`), and only when it names no
 * identity or user (a helper never does).
 *
 * @param row - A row of the engine's container listing.
 * @returns True for a helper.
 */
function row_isHelper(row: unknown): boolean {
  // A helper carries no person: a row that says whose it is is a berth, whatever else it says.
  if (row_namesPerson(row)) return false;
  return field_get(row, 'Labels', `${BERTH_LABEL}.helper`) === 'own' || containerName_read(row).endsWith('-own');
}

/** Why a running berth's file could not be read: the only words status passes on (a file's own text never is). */
export const BERTH_UNREAD: Readonly<Record<'missing' | 'invalid' | 'another' | 'unread', string>> = {
  missing: 'no berth file yet',
  invalid: 'the berth file is not one',
  another: 'the berth file names another identity',
  unread: 'the berth file could not be read',
};

/**
 * Why a berth file could not be read, in the launcher's own words: one of BERTH_UNREAD, whatever the error says.
 *
 * @param error - What reading it threw.
 * @returns The reason status gives.
 */
function berthUnread_say(error: unknown): string {
  const said: string = error instanceof Error ? error.message : '';
  return Object.values(BERTH_UNREAD).includes(said) ? said : BERTH_UNREAD.unread;
}

/** Where a running berth's calypso answers, and its attach token. */
interface BerthAddress {
  /** The address. */
  url: string;
  /** The attach token. */
  token: string;
}

/** A running berth's file as read for its status: its address and token, or why they could not be read. */
interface BerthRead {
  /** The address and token. */
  berth: BerthAddress | null;
  /** Why they could not be read; null when they were, or the berth is not running. */
  unread: string | null;
}

/** A refusal the launcher gives, with the HTTP status it answers. */
export class BerthRefusal extends Error {
  public readonly status: number;

  /**
   * @param status - 400 for a bad ask, 409 for a full spoke, 502 for a berth that did not come up.
   * @param message - Why.
   */
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** How a launcher is set up. */
export interface LauncherOptions {
  readonly docker: DockerApi;
  readonly policy: BerthPolicy;
  /** The image a berth is made from: a tag that moves (pulled before each berth is made), or a digest. */
  readonly image: string;
  /** What every name and label begins with (`mise-berth`): one spoke's berths. */
  readonly prefix: string;
  /** The network CUBE's API is reached on, shared by every berth; made when missing. */
  readonly cubeNetwork: string;
  /** Porter's container, when porter is one: joined to each berth's wire as it starts; null when porter runs on the host. */
  readonly porterContainer: string | null;
  /**
   * The name CUBE answers to (`cube.chrisproject.org`) when the spoke publishes its API on cube-net's gateway: inside
   * each berth that name resolves to the gateway, so the session's URL is the one porter's is; absent, by public DNS.
   */
  readonly cubeHost?: string;
  /** The ChRIS profile the spoke runs, for its floor. */
  readonly profile?: string;
  /**
   * How long a berth that has not answered may go without writing a line to its log, in ms; 90 s by default.
   * A berth whose log still moves is waited for, up to `bootCeilingMs`.
   */
  readonly bootMs?: number;
  /** How long a berth whose log still moves is waited for in all, in ms; 240 s by default. */
  readonly bootCeilingMs?: number;
  /** How often its berth file is looked for, in ms. */
  readonly pollMs?: number;
  /** How long the engine has to give one container's usage for the operator's read, in ms; 3 s by default. */
  readonly statsMs?: number;
  /** How long the engine has to pull the image before a berth is made from the copy the host holds, in ms; 120 s by default. */
  readonly pullMs?: number;
  /** One line per thing worth an operator's eye (a pull that failed, a newer image pulled); silent when absent. */
  readonly log?: (line: string) => void;
}

/** The names a berth's container, wire and volumes take. */
export interface BerthNames {
  /** The berth's container: the prefix, the user as the wire spells them, and the identity's key. */
  readonly container: string;
  /** The legacy name of the same berth's container, the prefix and the key alone; one found under it is removed. */
  readonly containerLegacy: string;
  /** The berth's own wire: porter and this berth. */
  readonly network: string;
  /** The person's home, one for life. */
  readonly home: string;
  /** The person's work volume, `anchors/` and `outgoing/`, mounted at `/anchors` and `/outgoing`. */
  readonly work: string;
  /** The cohort volume a launcher mounted `/incoming` and `/outgoing` from, `<prefix>-<key>-cohort-none`: its `outgoing/` is copied once into the work volume as that is made, and it is never removed. */
  readonly cohortLegacy: string;
}

/**
 * Why a cohort is refused: one named is a feed's id, a whole number above
 * zero. The launcher's API asks this before a followed start begins its
 * stream, so a bad cohort is answered 400 there as everywhere.
 *
 * @param cohort - The cohort asked for, or null or absent for none.
 * @returns The refusal, or null when the cohort is one.
 *
 * @example
 * ```ts
 * cohort_refusal(1.5)?.status; // 400
 * cohort_refusal(7);           // null
 * ```
 */
export function cohort_refusal(cohort: number | null | undefined): BerthRefusal | null {
  if (cohort === null || cohort === undefined || (Number.isInteger(cohort) && cohort > 0)) return null;
  return new BerthRefusal(400, `${String(cohort)}: a cohort is a feed's id`);
}

/**
 * Why an ask is refused before anything is looked at: a user name CUBE does
 * not take, an address that is not one, a cohort that is no feed.
 *
 * @param ask - The ask.
 * @returns The refusal, or null.
 *
 * @example
 * ```ts
 * ask_refusal({ ...ask, user: '../ana' })?.status; // 400
 * ```
 */
export function ask_refusal(ask: BerthAsk): BerthRefusal | null {
  if (!USER_NAME.test(ask.user)) return new BerthRefusal(400, `${ask.user}: not a CUBE user name`);
  if (!URL.canParse(ask.cubeUrl)) return new BerthRefusal(400, `${ask.cubeUrl}: not a URL`);
  return cohort_refusal(ask.cohort);
}

/**
 * A cohort as the berth's label carries it: a feed's id, or `none`.
 *
 * @param cohort - The feed's id, or null.
 * @returns The word.
 */
export function cohort_word(cohort: number | null | undefined): string {
  return cohort === null || cohort === undefined ? NO_COHORT : String(cohort);
}

/**
 * The names a berth's container, wire and volumes take: the prefix and the
 * identity's berth key. The container carries the user too, so a person
 * reads whose it is; the key after it keeps two identities apart whose user
 * names are spelled alike (two people, or one person on two CUBEs), and
 * keeps a name from ending in a helper's `-own`. The volumes are named by
 * the key alone: one home and one work volume per person.
 *
 * @param prefix - The launcher's prefix.
 * @param identity - The normalised identity.
 * @param user - The CUBE user, for the wire's and the container's names.
 * @returns The names.
 *
 * @example
 * ```ts
 * berthNames_derive('mise-berth', identity, 'ana').work; // 'mise-berth-<key>-work'
 * ```
 */
export function berthNames_derive(prefix: string, identity: string, user: string): BerthNames {
  const key: string = berthKey_compute(identity);
  const wire: string = user.replace(/[^A-Za-z0-9_.-]/g, '-');
  return { container: `${prefix}-${wire}-${key}`, containerLegacy: `${prefix}-${key}`, network: `${prefix}-net-${wire}`, home: `${prefix}-${key}-home`, work: `${prefix}-${key}-work`, cohortLegacy: `${prefix}-${key}-cohort-${NO_COHORT}` };
}

/**
 * Whether a container's places are the work volume's: `/anchors` and
 * `/outgoing` both mounted from it. A berth made on the cohort volume
 * (`/incoming` and `/outgoing` from `…-cohort-<feed>`) is not, and is made
 * again rather than handed back. The engine's inspect names a mount twice,
 * as it was asked for (`HostConfig.Mounts`, by `Source` and `Target`) and as
 * it stands (`Mounts`, by `Name` and `Destination`); either is read.
 *
 * @param inspected - The engine's `/containers/<name>/json` answer.
 * @param work - The person's work volume.
 * @returns Whether both places are on it.
 *
 * @example
 * ```ts
 * berthPlaces_check({ Mounts: [{ Name: 'w', Destination: '/anchors' }, { Name: 'w', Destination: '/outgoing' }] }, 'w'); // true
 * ```
 */
export function berthPlaces_check(inspected: unknown, work: string): boolean {
  const asked: unknown = field_get(inspected, 'HostConfig', 'Mounts');
  const standing: unknown = field_get(inspected, 'Mounts');
  const onWork: Set<string> = new Set();
  for (const one of Array.isArray(asked) ? (asked as unknown[]) : []) if (field_get(one, 'Source') === work && typeof field_get(one, 'Target') === 'string') onWork.add(String(field_get(one, 'Target')));
  for (const one of Array.isArray(standing) ? (standing as unknown[]) : []) if (field_get(one, 'Name') === work && typeof field_get(one, 'Destination') === 'string') onWork.add(String(field_get(one, 'Destination')));
  return onWork.has(BERTH_ANCHORS_DIR) && onWork.has(BERTH_OUTGOING_DIR);
}

/**
 * What the one-shot root container runs to give a person's volumes to them:
 * `anchors/` and `outgoing/` made in the work volume (`/v/work`), the home
 * (`/v/home`) and both given to the uid. With `copyOutgoing`, the cohort
 * volume mounted read-only at `/v/old` has its `outgoing/` copied into the
 * work volume's (symbolic links as links, never followed) and the copy given
 * to the uid; a cohort volume with no `outgoing/` copies nothing.
 *
 * @param uid - The person's CUBE id.
 * @param gid - Their group: CUBE's id again.
 * @param copyOutgoing - Whether a cohort volume is mounted at `/v/old` to copy from.
 * @returns The shell command.
 *
 * @example
 * ```ts
 * volumesOwnScript_build(7, 7, false); // 'mkdir -p /v/work/anchors /v/work/outgoing && chown 7:7 /v/home /v/work /v/work/anchors /v/work/outgoing'
 * ```
 */
export function volumesOwnScript_build(uid: number, gid: number, copyOutgoing: boolean): string {
  const owner: string = `${uid}:${gid}`;
  const give: string = `mkdir -p /v/work/anchors /v/work/outgoing && chown ${owner} /v/home /v/work /v/work/anchors /v/work/outgoing`;
  // cp without -p: the copy is made by root and given whole after, since a root with no FOWNER cannot set modes on a file it has given away.
  return copyOutgoing ? `${give} && if [ -d /v/old/outgoing ]; then cp -R /v/old/outgoing/. /v/work/outgoing/ && chown -hR ${owner} /v/work/outgoing; fi` : give;
}

/**
 * Whether a container's name is a berth's under a prefix: `<prefix>-<user>-<key>`,
 * or the legacy `<prefix>-<key>`. A helper (`...-own`), porter, or anything
 * else that shares the prefix is not one.
 *
 * @param prefix - The launcher's prefix.
 * @param name - The container's name, without the engine's leading slash.
 * @returns Whether it names a berth.
 */
export function berthName_matches(prefix: string, name: string): boolean {
  return name.startsWith(`${prefix}-`) && BERTH_NAME_TAIL.test(name.slice(prefix.length + 1));
}

/**
 * A container's name as the engine lists it, without the leading slash.
 *
 * @param row - One row of the engine's container list.
 * @returns The name, or the empty string when the row has none.
 */
function containerName_read(row: unknown): string {
  const names: unknown = field_get(row, 'Names');
  return Array.isArray(names) && typeof names[0] === 'string' ? names[0].replace(/^\//, '') : '';
}

/**
 * The image as a close records it: the tag the launcher runs, with the
 * digest the engine's inspect names for it, so a moving tag such as `latest`
 * still says which build ran.
 *
 * @param image - The launcher's image.
 * @param inspect - The engine's `GET /images/<image>/json` body.
 * @returns `ghcr.io/x/mise-berth:latest@sha256:…`, or the image alone when no digest is named.
 *
 * @example
 * ```ts
 * imageRecord_read('img:latest', { RepoDigests: ['img@sha256:abc'] }); // 'img:latest@sha256:abc'
 * ```
 */
export function imageRecord_read(image: string, inspect: unknown): string {
  if (image.includes('@')) return image;
  const digests: unknown = field_get(inspect, 'RepoDigests');
  const first: unknown = Array.isArray(digests) ? digests.find((one: unknown): boolean => typeof one === 'string' && one.includes('@sha256:')) : undefined;
  return typeof first === 'string' ? `${image}${first.slice(first.indexOf('@'))}` : image;
}

/**
 * What a berth's session is told, the same in a container and in a pod: who
 * it is for, its CUBE, its places, and the image a close records.
 *
 * @param ask - Who it is for.
 * @param imageRecord - The image as a close records it.
 * @returns The environment, by name.
 *
 * @example
 * ```ts
 * berthEnv_build(ask, 'ghcr.io/x/mise-berth:latest')['MISE_HOST_CONTROL']; // 'shell'
 * ```
 */
export function berthEnv_build(ask: BerthAsk, imageRecord: string): Record<string, string> {
  return {
    MISE_USER: ask.user,
    MISE_CUBE_URL: ask.cubeUrl,
    MISE_COHORT: cohort_word(ask.cohort),
    // The session's `berth` verbs read these two; absent, the session is not in a berth.
    [BERTH_ANCHORS_ENV]: BERTH_ANCHORS_DIR,
    [BERTH_OUTGOING_ENV]: BERTH_OUTGOING_DIR,
    [BERTH_IMAGE_ENV]: imageRecord,
    MISE_HOST_CONTROL: 'shell',
    // Porter reaches the session over the network, never loopback.
    [BIND_ENV]: '0.0.0.0',
  };
}

/**
 * The container a berth is: everything fixed here but who it is for. Its
 * places are the home and the work volume's two, `/anchors` and
 * `/outgoing`, both the person's to write (the session downloads anchors and
 * takes write permission from them itself), and the session is told where
 * they are by `MISE_BERTH_ANCHORS` and `MISE_BERTH_OUTGOING`. The image it
 * runs is named to it by `MISE_BERTH_IMAGE`, so a close can record it.
 *
 * @param options - The launcher's image, prefix, networks and policy.
 * @param ask - Who it is for.
 * @param identity - The normalised identity.
 * @param hosts - Host lines for the engine's ExtraHosts; none by default.
 * @param imageRecord - The image as a close records it (the tag with its digest, when known); the launcher's image by default.
 * @returns The engine's create body.
 */
export function berthContainer_spec(options: Pick<LauncherOptions, 'image' | 'prefix' | 'cubeNetwork' | 'policy'>, ask: BerthAsk, identity: string, hosts: ReadonlyArray<string> = [], imageRecord: string = options.image): Record<string, unknown> {
  const names: BerthNames = berthNames_derive(options.prefix, identity, ask.user);
  const limits = options.policy.limits;
  const cohort: string = cohort_word(ask.cohort);
  // nocopy: an empty volume is not filled from the image's mount point, whose root ownership would undo the user's.
  const mount = (target: string, source: string, subpath: string | null, readOnly: boolean): Record<string, unknown> =>
    ({ Type: 'volume', Source: source, Target: target, ReadOnly: readOnly, VolumeOptions: { NoCopy: true, ...(subpath !== null ? { Subpath: subpath } : {}) } });
  return {
    Image: options.image,
    User: `${ask.uid}:${ask.gid}`,
    Hostname: `berth-${ask.user.replace(/[^A-Za-z0-9-]/g, '-').slice(0, 50)}`,
    Env: Object.entries(berthEnv_build(ask, imageRecord)).map(([name, value]: [string, string]): string => `${name}=${value}`),
    Labels: { [BERTH_LABEL]: options.prefix, [`${BERTH_LABEL}.identity`]: identity, [`${BERTH_LABEL}.user`]: ask.user, [`${BERTH_LABEL}.cohort`]: cohort },
    HostConfig: {
      Mounts: [
        mount(`/home/${ask.user}`, names.home, null, false),
        mount(BERTH_ANCHORS_DIR, names.work, 'anchors', false),
        mount(BERTH_OUTGOING_DIR, names.work, 'outgoing', false),
      ],
      Tmpfs: {
        [BERTH_TOKEN_DIR]: `rw,nosuid,nodev,noexec,size=1m,mode=0700,uid=${ask.uid},gid=${ask.gid}`,
        '/tmp': 'rw,nosuid,nodev,size=1g,mode=1777',
      },
      ReadonlyRootfs: true,
      Privileged: false,
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges'],
      NanoCpus: Math.round(limits.cpus * 1e9),
      Memory: Math.round(limits.memoryGib * 1024 ** 3),
      PidsLimit: limits.pids,
      // The berth's own wire is its first network; cube-net its second.
      NetworkMode: names.network,
      ...(hosts.length > 0 ? { ExtraHosts: [...hosts] } : {}),
      RestartPolicy: { Name: 'no' },
    },
    NetworkingConfig: { EndpointsConfig: { [names.network]: {}, [options.cubeNetwork]: {} } },
  };
}

/**
 * A field of a JSON object the engine answered, or undefined.
 *
 * @param body - The body.
 * @param path - The keys, outermost first.
 * @returns The value.
 *
 * @example
 * ```ts
 * field_get({ State: { Running: true } }, 'State', 'Running'); // true
 * ```
 */
export function field_get(body: unknown, ...path: string[]): unknown {
  let at: unknown = body;
  for (const key of path) at = typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined;
  return at;
}

/**
 * What one engine stats sample says of a container, as `docker stats` reads it:
 * CPU is the container's share of the host's CPU time since the sample before,
 * scaled by the CPUs online (a percent of one CPU); memory is the usage less
 * the page cache the kernel can take back.
 *
 * @param body - The engine's `/containers/<id>/stats?stream=false` answer.
 * @returns CPU percent (one decimal), memory in use and the memory limit, in bytes; null where the sample does not say.
 */
export function stats_digest(body: unknown): { cpuPercent: number | null; memoryBytes: number | null; memoryLimitBytes: number | null } {
  const stat_read = (...path: string[]): number | null => {
    const value: unknown = field_get(body, ...path);
    return typeof value === 'number' ? value : null;
  };
  const total: number | null = stat_read('cpu_stats', 'cpu_usage', 'total_usage');
  const before: number | null = stat_read('precpu_stats', 'cpu_usage', 'total_usage');
  const system: number | null = stat_read('cpu_stats', 'system_cpu_usage');
  const systemBefore: number | null = stat_read('precpu_stats', 'system_cpu_usage');
  const percpu: unknown = field_get(body, 'cpu_stats', 'cpu_usage', 'percpu_usage');
  const online: number = stat_read('cpu_stats', 'online_cpus') ?? (Array.isArray(percpu) ? percpu.length : 1);
  let cpuPercent: number | null = null;
  if (total !== null && before !== null && system !== null && systemBefore !== null) {
    const cpuDelta: number = total - before;
    const systemDelta: number = system - systemBefore;
    cpuPercent = cpuDelta > 0 && systemDelta > 0 ? Math.round((cpuDelta / systemDelta) * online * 1000) / 10 : 0;
  }
  const usage: number | null = stat_read('memory_stats', 'usage');
  // Read as `docker stats` reads it: the page cache the kernel can take back is the inactive file pages (cgroup v1 names them total_inactive_file, v2 inactive_file; older engines gave `cache`), and a cache as large as the usage is no cache to be believed.
  const cache: number = stat_read('memory_stats', 'stats', 'total_inactive_file') ?? stat_read('memory_stats', 'stats', 'inactive_file') ?? stat_read('memory_stats', 'stats', 'cache') ?? 0;
  return { cpuPercent, memoryBytes: usage === null ? null : cache < usage ? usage - cache : usage, memoryLimitBytes: stat_read('memory_stats', 'limit') };
}

/** How long the engine has to give one container's stats, in ms, unless the launcher is set otherwise. */
const STATS_ANSWER_MS: number = 3_000;

/**
 * An engine call held to a time: the answer, or a no-answer (status 0) when it fails or is not given in time.
 *
 * @param call - The engine call.
 * @param ms - How long it has.
 * @returns Its answer, or status 0.
 */
async function answer_within(call: Promise<DockerAnswer>, ms: number): Promise<DockerAnswer> {
  let timer: NodeJS.Timeout | undefined;
  const late: Promise<DockerAnswer> = new Promise((resolve: (answer: DockerAnswer) => void): void => { timer = setTimeout((): void => { resolve({ status: 0, body: null }); }, ms); });
  try {
    return await Promise.race([call.catch((): DockerAnswer => ({ status: 0, body: null })), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** How long the engine has to pull the berth image, in ms, unless the launcher is set otherwise: within what porter gives a start. */
const PULL_ANSWER_MS: number = 120_000;

/** How long a berth that has not answered may leave its log silent, in ms, unless the launcher is set otherwise. */
const BOOT_SILENCE_MS: number = 90_000;

/**
 * How long a berth whose log still moves is waited for in all, in ms, unless the launcher is set otherwise: under
 * the 300 s porter gives a start, so the refusal is the launcher's and says why; a pull that took long leaves less.
 */
const BOOT_CEILING_MS: number = 240_000;

/**
 * A span as a refusal says it.
 *
 * @param ms - The span, in ms.
 * @returns Whole seconds, `90 s`.
 *
 * @example
 * seconds_say(90_000); // '90 s'
 */
export function seconds_say(ms: number): string {
  return `${Math.round(ms / 1000)} s`;
}

/** How many of a booting berth's latest log lines are kept for a refusal's words. */
const LAST_WORDS_KEPT: number = 6;

/** How long a berth that stopped has for its last log lines to arrive, in ms. */
const LAST_WORDS_WAIT_MS: number = 1_000;

/**
 * A berth's last words, as a refusal says them: its last three lines with words in them.
 *
 * @param lines - Its latest lines, oldest first.
 * @returns The lines, joined, or `no words`.
 *
 * @example
 * lastWords_join(['[ OK ] CUBE', '', '[FAIL] Plugins none']); // '[ OK ] CUBE / [FAIL] Plugins none'
 */
export function lastWords_join(lines: ReadonlyArray<string>): string {
  return lines.map((line: string): string => ansi_strip(line).trim()).filter((line: string): boolean => line !== '').slice(-3).join(' / ') || 'no words';
}

/** What the engine's pull stream says when the registry gave an image the host did not hold. */
const PULL_NEWER_MARK: string = 'Downloaded newer image';

/**
 * Why a pull did not land, read from the engine's answer to `POST
 * /images/create`: no answer, a status other than 200, or a 200 whose
 * progress stream (one JSON object a line) carries an `error`.
 *
 * @param answer - The engine's answer; status 0 when it gave none in time.
 * @returns The reason in words, or null when the pull landed.
 *
 * @example
 * ```ts
 * pullFailure_read({ status: 200, body: '{"status":"Pulling"}\r\n{"error":"manifest unknown"}\r\n' }); // 'manifest unknown'
 * ```
 */
export function pullFailure_read(answer: DockerAnswer): string | null {
  if (answer.status === 0) return 'the engine gave no answer in time';
  if (answer.status !== 200) {
    const message: unknown = field_get(answer.body, 'message');
    return `the engine answered ${answer.status}${typeof message === 'string' ? `: ${message}` : ''}`;
  }
  // One progress line arrives parsed, as an object; several stay the text they came as, a JSON object a line.
  const said: unknown[] = typeof answer.body === 'string' ? answer.body.split('\n').map((line: string): unknown => { try { return JSON.parse(line); } catch { return null; } }) : [answer.body];
  const failed: unknown = said.map((one: unknown): unknown => field_get(one, 'error')).find((error: unknown): boolean => typeof error === 'string');
  return typeof failed === 'string' ? failed : null;
}

/** A filter on the launcher's label, for the engine's list calls. */
function labelFilter_build(prefix: string, more: Record<string, string[]> = {}): string {
  return encodeURIComponent(JSON.stringify({ label: [`${BERTH_LABEL}=${prefix}`], ...more }));
}

/** The berth launcher: the only holder of the engine. */
export class BerthLauncher implements BerthKeeper {
  private readonly options: LauncherOptions;
  /** The CUBE token and id each running berth was started with, for a restart; memory only. */
  private readonly held: Map<string, { token: string; uid: number; gid: number }> = new Map();
  /** Starts in flight, so two asks for one identity share one start. */
  private readonly starting: Map<string, Promise<BerthState>> = new Map();

  /**
   * @param options - How it is set up.
   */
  constructor(options: LauncherOptions) {
    this.options = options;
  }

  /**
   * How many berths this spoke holds, from the host the engine reports.
   * Memory is rounded up to whole GiB: the engine reports what the kernel
   * leaves after its own reserve (about 7.7 GiB on an 8 GiB machine), and
   * the machine is sized, and counted by every surface, at its nominal GiB.
   * Memory alone decides; a berth's CPUs are a cap on CPUs it shares with
   * CUBE, not counted.
   *
   * @returns The capacity.
   */
  public async capacity_get(): Promise<number> {
    return berthCapacity_derive(await this.host_get(), profileFloor_get(this.options.profile), this.options.policy);
  }

  /**
   * The host the engine reports, memory rounded up to whole GiB, CPUs as reported.
   *
   * @returns Its size.
   */
  private async host_get(): Promise<HostSize> {
    const info: DockerAnswer = await this.options.docker.call('GET', '/info');
    const cpus: unknown = field_get(info.body, 'NCPU');
    const memory: unknown = field_get(info.body, 'MemTotal');
    return { cpus: typeof cpus === 'number' ? cpus : 0, memoryGib: typeof memory === 'number' ? Math.ceil(memory / 1024 ** 3) : 0 };
  }

  /**
   * What a launcher starting finds left behind: helper containers of an
   * earlier run, and wires with no berth on them, removed; cube-net made
   * when missing.
   *
   * @returns What was removed, by name.
   */
  public async orphans_clear(): Promise<string[]> {
    const docker: DockerApi = this.options.docker;
    await this.cubeNetwork_ensure();
    // Nothing is removed or disconnected on an inventory the engine did not give: unknown is never "nobody's".
    const listed: DockerAnswer = await docker.call('GET', `/containers/json?all=true&filters=${labelFilter_build(this.options.prefix)}`);
    if (listed.status !== 200 || !Array.isArray(listed.body)) throw new BerthRefusal(502, `the engine did not list the containers (it answered ${String(listed.status)}); nothing was cleared`);
    const rows: unknown[] = listed.body;
    // A container that names a person is a berth, whatever its name: kept, with its wire; only true helpers go.
    const people: Set<string> = new Set(rows.filter(row_namesPerson).map(containerName_read).filter((name: string): boolean => name !== ''));
    return [...(await this.helpers_clear(rows)), ...(await this.wires_clear(people))];
  }

  /**
   * Removes the helpers an earlier run left: this spoke's, by the id the listing gave.
   *
   * @param rows - The engine's container listing.
   * @returns The helpers removed, by name.
   */
  private async helpers_clear(rows: unknown[]): Promise<string[]> {
    const removed: string[] = [];
    for (const row of rows) {
      const name: string = containerName_read(row);
      const id: unknown = field_get(row, 'Id');
      if (name === '' || typeof id !== 'string' || id === '' || field_get(row, 'Labels', BERTH_LABEL) !== this.options.prefix || !row_isHelper(row)) continue;
      // By the id the listing gave: the helper listed, not whatever holds its name by the time the call lands.
      const answer: DockerAnswer = await this.options.docker.call('DELETE', `/containers/${encodeURIComponent(id)}?force=true`);
      // Said removed only when the engine says it was.
      if (answer.status === 204) removed.push(name);
    }
    return removed;
  }

  /**
   * Removes the wires with no berth on them, porter taken off first; a wire whose members cannot be read is left.
   *
   * @param people - The names of the containers that name a person (berths, whatever their names).
   * @returns The wires removed, by name.
   */
  private async wires_clear(people: ReadonlySet<string>): Promise<string[]> {
    const docker: DockerApi = this.options.docker;
    const removed: string[] = [];
    const wires: DockerAnswer = await docker.call('GET', `/networks?filters=${labelFilter_build(this.options.prefix)}`);
    if (wires.status !== 200 || !Array.isArray(wires.body)) throw new BerthRefusal(502, `the engine did not list the wires (it answered ${String(wires.status)}); no wire was cleared`);
    for (const row of wires.body) {
      const name: unknown = field_get(row, 'Name');
      if (typeof name !== 'string' || !name.startsWith(`${this.options.prefix}-net-`)) continue;
      if (await this.wire_holdsBerth(name, people)) continue;
      await this.porter_leave(name);
      const answer: DockerAnswer = await docker.call('DELETE', `/networks/${name}`);
      if (answer.status === 204) removed.push(name);
    }
    return removed;
  }

  /**
   * Whether a wire carries a berth, or may: one whose members the engine does not give is taken to.
   *
   * @param name - The wire.
   * @param people - The names of the containers that name a person.
   * @returns True when it carries a berth or cannot be read.
   */
  private async wire_holdsBerth(name: string, people: ReadonlySet<string>): Promise<boolean> {
    const inspected: DockerAnswer = await this.options.docker.call('GET', `/networks/${name}`);
    const members: unknown = field_get(inspected.body, 'Containers');
    // Membership the engine did not give whole (no map of members, or a member without a name) may hide a berth.
    if (inspected.status !== 200 || typeof members !== 'object' || members === null || Array.isArray(members)) return true;
    const named: unknown[] = Object.values(members as Record<string, unknown>).map((member: unknown): unknown => field_get(member, 'Name'));
    // A name that is blank, or padded, is not one the engine gives: unreadable.
    if (named.some((memberName: unknown): boolean => typeof memberName !== 'string' || memberName === '' || memberName.trim() !== memberName)) return true;
    // Only a berth keeps its wire, under its name or its legacy one, or by its labels; porter or a helper on the wire does not.
    return (named as string[]).some((memberName: string): boolean => berthName_matches(this.options.prefix, memberName) || people.has(memberName));
  }


  /**
   * Starts a person's berth, or rewrites the token of the one running.
   *
   * @param given - Who it is for, their token, and the cohort.
   * @param onLine - Told each line the berth's log writes while it is waited for, its attach token taken out: a
   *   berth made here from its first line, one found running from the next. A start that joins one already under
   *   way is told none.
   * @returns The berth, running.
   * @throws {BerthRefusal} When the ask is not one, the spoke is full, or the berth does not come up.
   */
  public berth_start(given: BerthAsk, onLine?: LogLineSink): Promise<BerthState> {
    const refused: BerthRefusal | null = ask_refusal(given);
    if (refused !== null) return Promise.reject(refused);
    // No token: a restart on the one the launcher holds from the last start, with its ids.
    const kept = given.token === null ? this.held.get(identity_normalise(given.user, given.cubeUrl)) : undefined;
    if (given.token === null && kept === undefined) return Promise.reject(new BerthRefusal(409, `${given.user}: no token to start a berth on; log in again`));
    const ask: BerthAsk = kept === undefined ? given : { ...given, token: kept.token, uid: kept.uid, gid: kept.gid };
    if (!Number.isInteger(ask.uid) || !Number.isInteger(ask.gid) || ask.uid <= 0 || ask.gid <= 0) return Promise.reject(new BerthRefusal(400, 'a berth runs as the user\'s CUBE id, never root'));
    const identity: string = identity_normalise(ask.user, ask.cubeUrl);
    const running: Promise<BerthState> | undefined = this.starting.get(identity);
    if (running !== undefined) return running;
    const started: Promise<BerthState> = this.start_run(ask, identity, onLine).finally((): void => { this.starting.delete(identity); });
    this.starting.set(identity, started);
    return started;
  }

  /**
   * Stops a person's berth: its container removed, porter taken off its wire
   * and the wire removed; its volumes stay.
   *
   * @param user - The CUBE user.
   * @param cubeUrl - The CUBE.
   * @param restart - True when the berth is stopped to be started again at once: the login held for it is kept, for the start that follows.
   * @returns Whether there was one.
   * @throws {BerthRefusal} When the engine did not stop or remove a container: the berth may still be there.
   */
  public async berth_stop(user: string, cubeUrl: string, restart: boolean = false): Promise<boolean> {
    const identity: string = identity_normalise(user, cubeUrl);
    const names: BerthNames = berthNames_derive(this.options.prefix, identity, user);
    // A start of this berth that is under way is waited for, whoever asked for it and whether or not they
    // are still listening (porter gives up on a slow start; the start goes on here). A stop that looked
    // before the container was made would find nothing, say so, and leave the berth the start then makes.
    const starting: Promise<BerthState> | undefined = this.starting.get(identity);
    if (starting !== undefined) await starting.then((): void => undefined, (): void => undefined);
    const legacy: boolean = await this.container_remove(names.containerLegacy);
    const was: boolean = await this.container_remove(names.container);
    // The held login goes once the berth is gone, and only at an end: a stop that failed keeps it, and so
    // does a stop that a start follows.
    if (!restart) this.held.delete(identity);
    // The wire: porter taken off it and the wire removed. Not there is as good as done; a refusal is said,
    // with the berth itself already stopped, so the stop can be asked again and finish the cleanup.
    const left: DockerAnswer | null = await this.porter_leave(names.network);
    if (left !== null && ![200, 204, 404].includes(left.status)) throw new BerthRefusal(502, `${user}'s berth is stopped, but porter could not be taken off its wire ${names.network} (the engine answered ${String(left.status)})`);
    const unwired: DockerAnswer = await this.options.docker.call('DELETE', `/networks/${names.network}`);
    if (![200, 204, 404].includes(unwired.status)) throw new BerthRefusal(502, `${user}'s berth is stopped, but its wire ${names.network} could not be removed (the engine answered ${String(unwired.status)})`);
    return was || legacy;
  }

  /**
   * Stops and removes one container, and is held to what the engine
   * answers: a berth has one under its name and may have one under its
   * legacy name, `<prefix>-<key>`, so that one identity never has two.
   *
   * @param name - The container's name.
   * @returns Whether there was one.
   * @throws {BerthRefusal} When the engine could not say whether it is there, or did not stop or remove it.
   */
  private async container_remove(name: string): Promise<boolean> {
    const docker: DockerApi = this.options.docker;
    const found: DockerAnswer = await docker.call('GET', `/containers/${name}/json`);
    if (found.status === 404) return false;
    if (found.status !== 200) throw new BerthRefusal(502, `the engine could not say whether ${name} is there (it answered ${String(found.status)})`);
    // Stopped already (304) or gone meanwhile (404) is as good as stopped.
    const stopped: DockerAnswer = await docker.call('POST', `/containers/${name}/stop?t=10`);
    if (![204, 304, 404].includes(stopped.status)) throw new BerthRefusal(502, `the engine did not stop ${name} (it answered ${String(stopped.status)})`);
    const removed: DockerAnswer = await docker.call('DELETE', `/containers/${name}?force=true`);
    if (![204, 404].includes(removed.status)) throw new BerthRefusal(502, `the engine did not remove ${name} (it answered ${String(removed.status)})`);
    return true;
  }

  /**
   * A person's berth as it stands, or every berth of this spoke.
   *
   * @param who - The user and CUBE, or null for all.
   * @returns The berths; a running one whose berth file cannot be read is running, with why it is unread.
   * @throws {BerthRefusal} When the engine does not list the containers: that is not "none are there".
   */
  public async berths_read(who: { user: string; cubeUrl: string } | null): Promise<BerthState[]> {
    const listed: DockerAnswer = await this.options.docker.call('GET', `/containers/json?all=true&filters=${labelFilter_build(this.options.prefix)}`);
    if (listed.status !== 200 || !Array.isArray(listed.body)) throw new BerthRefusal(502, `the engine did not list the berths (it answered ${String(listed.status)})`);
    const rows: unknown[] = listed.body;
    const want: string | null = who === null ? null : identity_normalise(who.user, who.cubeUrl);
    const states: BerthState[] = [];
    for (const listedRow of rows) {
      const row: BerthRow | null = this.berthRow_read(listedRow);
      if (row === null) continue;
      // A berth container without whose it is (a label absent or blank) could be anyone's: when up, said so to every asker.
      if (row.identity === '' || row.user === '') {
        if (row.up) states.push({ identity: '', user: '', state: 'running', url: null, token: null, container: row.shown, cohort: NO_COHORT, unread: 'a running berth container carries no identity' });
        continue;
      }
      if (want !== null && row.identity !== want) continue;
      states.push(await this.berthState_read(row));
    }
    return states;
  }

  /**
   * One row of the engine's listing as a berth of this spoke: null for another spoke's container or a helper.
   *
   * @param listed - The row.
   * @returns What the row says of the berth, labels blank or absent alike.
   */
  private berthRow_read(listed: unknown): BerthRow | null {
    if (field_get(listed, 'Labels', BERTH_LABEL) !== this.options.prefix || row_isHelper(listed)) return null;
    const cohort: unknown = field_get(listed, 'Labels', `${BERTH_LABEL}.cohort`);
    const state: unknown = field_get(listed, 'State');
    const engineState: string = typeof state === 'string' ? state : '';
    // Up is any state the container holds its room in, and might answer from: running, paused, restarting, removing.
    return { identity: labelText_read(listed, 'identity'), user: labelText_read(listed, 'user'), cohort: typeof cohort === 'string' ? cohort : NO_COHORT, engineState, up: UP_STATES.includes(engineState), shown: containerName_read(listed) };
  }

  /**
   * A person's berth as it stands, from its row: where a running one answers, read from its file.
   *
   * @param row - The berth's row, its identity and user known.
   * @returns Its state.
   */
  private async berthState_read(row: BerthRow): Promise<BerthState> {
    const derived: BerthNames = berthNames_derive(this.options.prefix, row.identity, row.user);
    // The container is read under the name the engine lists it by: one under its legacy name is still that person's berth.
    const names: BerthNames = row.shown === '' ? derived : { ...derived, container: row.shown };
    // Only a running one is asked where it answers; paused or restarting, it is up and where it answers is not known.
    const read: BerthRead = !row.up ? { berth: null, unread: null } : row.engineState !== 'running' ? { berth: null, unread: `the berth is ${row.engineState}` } : await this.berth_read(names, row.identity).then((berth): BerthRead => ({ berth, unread: null }), (error: unknown): BerthRead => ({ berth: null, unread: berthUnread_say(error) }));
    return { identity: row.identity, user: row.user, state: row.up ? 'running' : 'stopped', url: read.berth?.url ?? null, token: read.berth?.token ?? null, container: names.container, cohort: row.cohort, ...(read.unread === null ? {} : { unread: read.unread }) };
  }

  /**
   * Every person's berth as the operator reads it: a running berth with one
   * sample of what it uses, and a stopped one that is a home kept (the
   * person's volume labelled `home`, with no container up). A person with
   * neither is absent. Only the people of one CUBE are read: a container or
   * a home made for the same user name on another CUBE is not this person's.
   * A berth is read for no longer than the sample takes: one the engine does
   * not sample in time is running with its usage unread.
   *
   * @param cubeUrl - The CUBE whose people are read.
   * @returns One row a person, by name.
   */
  public async access_read(cubeUrl: string): Promise<BerthAccess[]> {
    const docker: DockerApi = this.options.docker;
    const listed: DockerAnswer = await docker.call('GET', `/containers/json?all=true&filters=${labelFilter_build(this.options.prefix)}`);
    if (listed.status !== 200 || !Array.isArray(listed.body)) throw new BerthRefusal(502, `the engine did not list the berths (it answered ${String(listed.status)})`);
    const up: Map<string, { name: string; cohort: string }> = new Map();
    for (const listedRow of listed.body) {
      const row: BerthRow | null = this.berthRow_read(listedRow);
      if (row === null || !row.up || row.user === '' || row.identity !== identity_normalise(row.user, cubeUrl)) continue;
      // A row the engine lists without a name is still the person's: read under the name the launcher gives it.
      const name: string = row.shown === '' ? berthNames_derive(this.options.prefix, row.identity, row.user).container : row.shown;
      // Two running containers of one identity: the first by name is the one reported, whatever order the engine lists them in.
      const held = up.get(row.user);
      if (held === undefined || name < held.name) up.set(row.user, { name, cohort: row.cohort });
    }
    const kept: Set<string> = await this.homes_read(cubeUrl);
    // The samples are taken together: the engine holds each call for a second to measure the CPU.
    const running: BerthAccess[] = await Promise.all([...up.entries()].map(async ([user, one]): Promise<BerthAccess> => {
      const sample: DockerAnswer = await answer_within(docker.call('GET', `/containers/${encodeURIComponent(one.name)}/stats?stream=false`), this.options.statsMs ?? STATS_ANSWER_MS);
      return { user, state: 'running', cohort: one.cohort, ...(sample.status === 200 ? stats_digest(sample.body) : { cpuPercent: null, memoryBytes: null, memoryLimitBytes: null }) };
    }));
    const stopped: BerthAccess[] = [...kept].filter((user: string): boolean => !up.has(user)).map((user: string): BerthAccess => ({ user, state: 'stopped', cohort: null, cpuPercent: null, memoryBytes: null, memoryLimitBytes: null }));
    return [...running, ...stopped].sort((a: BerthAccess, b: BerthAccess): number => a.user.localeCompare(b.user));
  }
  /**
   * The people of one CUBE who keep a home here, by user name.
   *
   * @param cubeUrl - The CUBE.
   * @returns Their user names.
   * @throws {BerthRefusal} When the engine does not list the volumes.
   */
  private async homes_read(cubeUrl: string): Promise<Set<string>> {
    const homes: DockerAnswer = await this.options.docker.call('GET', `/volumes?filters=${encodeURIComponent(JSON.stringify({ label: [`${BERTH_LABEL}=${this.options.prefix}`, `${BERTH_LABEL}.volume=home`] }))}`);
    const volumes: unknown = field_get(homes.body, 'Volumes');
    // The engine lists none as null (or an empty list); anything else is not a listing.
    if (homes.status !== 200 || (volumes !== null && !Array.isArray(volumes))) throw new BerthRefusal(502, `the engine did not list the homes (it answered ${String(homes.status)})`);
    const kept: Set<string> = new Set();
    for (const row of Array.isArray(volumes) ? volumes : []) {
      const user: unknown = field_get(row, 'Labels', `${BERTH_LABEL}.user`);
      const identity: unknown = field_get(row, 'Labels', `${BERTH_LABEL}.identity`);
      if (typeof user !== 'string') continue;
      // A home made before volumes carried an identity has none to compare: it counts for its user.
      if (identity === undefined || identity === identity_normalise(user, cubeUrl)) kept.add(user);
    }
    return kept;
  }


  /**
   * The start itself: a container under the berth's legacy name is removed
   * first; then a running berth on the same cohort label and on the work
   * volume's places gets the new token; one on another cohort, or one whose
   * `/outgoing` is the cohort volume's, is stopped first; otherwise the spoke's
   * room is checked, the wires and volumes made, the container made and
   * started, porter joined to the wire, the token written, and the berth
   * waited for. A berth made from the image is made from the newest one: the
   * image is pulled first, and a pull that fails falls back on the copy the
   * host holds.
   *
   * @param ask - The ask.
   * @param identity - Its identity.
   * @param onLine - Told each line of the berth's log while it is waited for.
   * @returns The berth.
   */
  private async start_run(ask: BerthAsk, identity: string, onLine?: LogLineSink): Promise<BerthState> {
    const docker: DockerApi = this.options.docker;
    const names: BerthNames = berthNames_derive(this.options.prefix, identity, ask.user);
    const token: string | null = ask.token;
    if (token === null) throw new BerthRefusal(409, `${ask.user}: no token to start a berth on; log in again`);
    await this.container_remove(names.containerLegacy);
    const found: DockerAnswer = await docker.call('GET', `/containers/${names.container}/json`);
    const cohortHeld: unknown = field_get(found.body, 'Config', 'Labels', `${BERTH_LABEL}.cohort`);
    if (found.status === 200 && field_get(found.body, 'State', 'Running') === true && cohortHeld === cohort_word(ask.cohort) && berthPlaces_check(found.body, names.work)) {
      // A porter made again since the berth started has left its wire: joined again before it is handed back.
      await this.porter_join(names.network);
      await this.token_write(names.container, ask, token);
      this.held.set(identity, { token, uid: ask.uid, gid: ask.gid });
      // A berth still booting has no berth file yet: this login joins the wait the first one began.
      const berth = await this.berth_wait(names, identity, false, onLine);
      return { identity, user: ask.user, state: 'running', url: berth.url, token: berth.token, container: names.container, cohort: cohort_word(ask.cohort) };
    }
    // A berth stopped, on another cohort, or on the cohort volume's places: made again from the image; the home and the work volume stay.
    if (found.status === 200) {
      await docker.call('POST', `/containers/${names.container}/stop?t=10`);
      await docker.call('DELETE', `/containers/${names.container}?force=true`);
    }
    // The spoke's room, before anything is made.
    const others: BerthState[] = (await this.berths_read(null)).filter((one: BerthState): boolean => one.state === 'running' && one.identity !== identity);
    const host: HostSize = await this.host_get();
    const floor: ChrisProfileFloor = profileFloor_get(this.options.profile);
    const capacity: number = berthCapacity_derive(host, floor, this.options.policy);
    const room: BerthRoom = { hostGib: host.memoryGib, floorGib: floor.memory, berthGib: this.options.policy.limits.memoryGib };
    if (others.length >= capacity) throw new BerthRefusal(409, capacityRefusal_words(capacity, others.map((one: BerthState): string => one.user), room));
    const imageRecord: string = await this.image_pull();
    await this.cubeNetwork_ensure();
    await this.wire_ensure(names.network, ask.user);
    await this.volumes_ensure(names, ask);
    const made: DockerAnswer = await docker.call('POST', `/containers/create?name=${names.container}`, berthContainer_spec(this.options, ask, identity, await this.cubeHosts_read(), imageRecord));
    if (made.status !== 201) throw new BerthRefusal(502, `${ask.user}'s berth was not made: ${JSON.stringify(made.body)}`);
    const started: DockerAnswer = await docker.call('POST', `/containers/${names.container}/start`);
    if (started.status !== 204 && started.status !== 304) throw new BerthRefusal(502, `${ask.user}'s berth did not start: ${JSON.stringify(started.body)}`);
    await this.porter_join(names.network);
    await this.token_write(names.container, ask, token);
    this.held.set(identity, { token, uid: ask.uid, gid: ask.gid });
    const berth = await this.berth_wait(names, identity, true, onLine);
    return { identity, user: ask.user, state: 'running', url: berth.url, token: berth.token, container: names.container, cohort: cohort_word(ask.cohort) };
  }

  /**
   * Pulls the image before a berth is made from it, so a tag that moved is
   * followed without a redeploy. A pull that fails (the registry away, no
   * answer in time) is said in the log and the copy the host holds is used;
   * with no copy there is nothing to make a berth from.
   *
   * @returns The image as a close records it: its tag with the digest the host holds, or the tag alone when the host names none.
   * @throws {BerthRefusal} When the pull fails and the host holds no copy of the image.
   */
  private async image_pull(): Promise<string> {
    const docker: DockerApi = this.options.docker;
    const image: string = this.options.image;
    const pulled: DockerAnswer = await answer_within(docker.call('POST', `/images/create?fromImage=${encodeURIComponent(image)}`), this.options.pullMs ?? PULL_ANSWER_MS);
    const failure: string | null = pullFailure_read(pulled);
    if (failure === null) {
      if (typeof pulled.body === 'string' && pulled.body.includes(PULL_NEWER_MARK)) this.options.log?.(`pulled a newer berth image ${image}`);
      return imageRecord_read(image, (await docker.call('GET', `/images/${image}/json`)).body);
    }
    const held: DockerAnswer = await docker.call('GET', `/images/${image}/json`);
    if (held.status !== 200) throw new BerthRefusal(502, `the berth image ${image} was not pulled (${failure}) and this host holds no copy of it`);
    this.options.log?.(`the berth image ${image} was not pulled (${failure}): the copy this host holds is used`);
    return imageRecord_read(image, held.body);
  }

  /**
   * The host lines a berth carries: CUBE's name at cube-net's gateway, when the spoke publishes its API there.
   *
   * @returns `cube.chrisproject.org:172.18.0.1`, or none.
   * @throws {BerthRefusal} When cube-net names no gateway.
   */
  private async cubeHosts_read(): Promise<string[]> {
    if (this.options.cubeHost === undefined) return [];
    const found: DockerAnswer = await this.options.docker.call('GET', `/networks/${this.options.cubeNetwork}`);
    const configs: unknown = field_get(found.body, 'IPAM', 'Config');
    const gateway: unknown = Array.isArray(configs) ? (configs as unknown[]).map((one: unknown): unknown => field_get(one, 'Gateway')).find((one: unknown): boolean => typeof one === 'string' && one !== '') : undefined;
    if (typeof gateway !== 'string') throw new BerthRefusal(502, `cube-net ${this.options.cubeNetwork} names no gateway for ${this.options.cubeHost}`);
    return [`${this.options.cubeHost}:${gateway}`];
  }

  /** cube-net, made when missing: a bridge whose containers cannot reach one another, carrying only the CUBE API. */
  private async cubeNetwork_ensure(): Promise<void> {
    const docker: DockerApi = this.options.docker;
    const found: DockerAnswer = await docker.call('GET', `/networks/${this.options.cubeNetwork}`);
    if (found.status === 200) return;
    const made: DockerAnswer = await docker.call('POST', '/networks/create', {
      Name: this.options.cubeNetwork, Driver: 'bridge',
      Options: { 'com.docker.network.bridge.enable_icc': 'false' },
      Labels: { [BERTH_LABEL]: this.options.prefix, [`${BERTH_LABEL}.net`]: 'cube' },
    });
    if (made.status !== 201) throw new BerthRefusal(502, `cube-net ${this.options.cubeNetwork} was not made: ${JSON.stringify(made.body)}`);
  }

  /**
   * A berth's own wire, made when missing: a bridge for porter and that berth.
   *
   * @param network - Its name.
   * @param user - Whose.
   */
  private async wire_ensure(network: string, user: string): Promise<void> {
    const docker: DockerApi = this.options.docker;
    const found: DockerAnswer = await docker.call('GET', `/networks/${network}`);
    if (found.status === 200) return;
    const made: DockerAnswer = await docker.call('POST', '/networks/create', {
      Name: network, Driver: 'bridge',
      Labels: { [BERTH_LABEL]: this.options.prefix, [`${BERTH_LABEL}.net`]: 'wire', [`${BERTH_LABEL}.user`]: user },
    });
    if (made.status !== 201) throw new BerthRefusal(502, `${user}'s wire ${network} was not made: ${JSON.stringify(made.body)}`);
  }

  /**
   * Porter joins a berth's wire, when porter is a container.
   *
   * @param network - The wire.
   */
  private async porter_join(network: string): Promise<void> {
    if (this.options.porterContainer === null) return;
    const joined: DockerAnswer = await this.options.docker.call('POST', `/networks/${network}/connect`, { Container: this.options.porterContainer });
    if (joined.status !== 200 && joined.status !== 403) throw new BerthRefusal(502, `porter did not join ${network}: ${JSON.stringify(joined.body)}`);
  }

  /**
   * Porter leaves a berth's wire, when porter is a container.
   *
   * @param network - The wire.
   * @returns The engine's answer, or null when porter is not a container and joins no wire.
   */
  private async porter_leave(network: string): Promise<DockerAnswer | null> {
    if (this.options.porterContainer === null) return null;
    return this.options.docker.call('POST', `/networks/${network}/disconnect`, { Container: this.options.porterContainer, Force: true });
  }

  /**
   * The person's volumes, made when missing: the home, and the work volume
   * (`anchors/` and `outgoing/`), given to the person's uid by a one-shot
   * container that can change ownership and nothing else. When the work
   * volume is made and the person has the cohort volume `/outgoing` was on
   * before, that volume's `outgoing/` is copied into the work volume's once,
   * by the same container; the cohort volume is mounted read-only and never
   * removed.
   *
   * @param names - The volumes' names.
   * @param ask - Whose.
   */
  private async volumes_ensure(names: BerthNames, ask: BerthAsk): Promise<void> {
    const docker: DockerApi = this.options.docker;
    const fresh: string[] = [];
    for (const [volume, kind] of [[names.home, 'home'], [names.work, 'work']] as const) {
      const found: DockerAnswer = await docker.call('GET', `/volumes/${volume}`);
      if (found.status === 200) continue;
      await docker.call('POST', '/volumes/create', { Name: volume, Labels: { [BERTH_LABEL]: this.options.prefix, [`${BERTH_LABEL}.identity`]: identity_normalise(ask.user, ask.cubeUrl), [`${BERTH_LABEL}.user`]: ask.user, [`${BERTH_LABEL}.volume`]: kind } });
      fresh.push(volume);
    }
    if (fresh.length === 0) return;
    const legacy: string | null = fresh.includes(names.work) && (await docker.call('GET', `/volumes/${names.cohortLegacy}`)).status === 200 ? names.cohortLegacy : null;
    // Volumes never given to the person are removed again, so the next start makes them, gives them and copies anew.
    try {
      await this.volumes_own(names, ask, legacy);
    } catch (error: unknown) {
      for (const volume of fresh) await docker.call('DELETE', `/volumes/${volume}`);
      throw error;
    }
  }

  /**
   * Gives the person's volumes to their uid, `anchors/` and `outgoing/` made in the work volume, and copies a cohort volume's `outgoing/` into it when one is named.
   *
   * @param names - The volumes' names.
   * @param ask - Whose.
   * @param legacy - The cohort volume to copy `outgoing/` from, mounted read-only; null for none.
   * @throws {BerthRefusal} When the one-shot container is not made or does not succeed.
   */
  private async volumes_own(names: BerthNames, ask: BerthAsk, legacy: string | null): Promise<void> {
    const docker: DockerApi = this.options.docker;
    const owner: string = `${names.container}-own`;
    // The helper's name taken by a container that names a person is that person's berth: never removed to make room.
    // Only a helper this launcher made (this spoke's label, no person) is replaced, by the id the engine names it by;
    // a name the engine cannot say the holder of, or one held by anything else, stops the start.
    const occupant: DockerAnswer = await docker.call('GET', `/containers/${owner}/json`);
    if (occupant.status === 200) {
      const labels: unknown = field_get(occupant.body, 'Config', 'Labels');
      if (labels_namePerson(labels)) throw new BerthRefusal(409, `${ask.user}'s volumes were not given to them: the helper's name ${owner} is held by a berth`);
      const heldId: unknown = field_get(occupant.body, 'Id');
      if (field_get(labels, BERTH_LABEL) !== this.options.prefix || typeof heldId !== 'string' || heldId === '') throw new BerthRefusal(409, `${ask.user}'s volumes were not given to them: the helper's name ${owner} is held by a container this launcher did not make`);
      const cleared: DockerAnswer = await docker.call('DELETE', `/containers/${encodeURIComponent(heldId)}?force=true`);
      if (![204, 404].includes(cleared.status)) throw new BerthRefusal(502, `${ask.user}'s volumes were not given to them: the earlier helper was not removed (it answered ${String(cleared.status)})`);
    } else if (occupant.status !== 404) {
      throw new BerthRefusal(502, `${ask.user}'s volumes were not given to them: the engine could not say what holds ${owner} (it answered ${String(occupant.status)})`);
    }
    const made: DockerAnswer = await docker.call('POST', `/containers/create?name=${owner}`, {
      Image: this.options.image,
      User: '0:0',
      Entrypoint: ['sh', '-c', volumesOwnScript_build(ask.uid, ask.gid, legacy !== null)],
      Labels: { [BERTH_LABEL]: this.options.prefix, [`${BERTH_LABEL}.helper`]: 'own' },
      HostConfig: { Binds: [`${names.home}:/v/home`, `${names.work}:/v/work`, ...(legacy !== null ? [`${legacy}:/v/old:ro`] : [])], NetworkMode: 'none', CapDrop: ['ALL'], CapAdd: ['CHOWN', 'DAC_OVERRIDE'], SecurityOpt: ['no-new-privileges'], ReadonlyRootfs: true },
    });
    const madeId: unknown = field_get(made.body, 'Id');
    if (made.status !== 201 || typeof madeId !== 'string' || madeId === '') throw new BerthRefusal(502, `${ask.user}'s volumes were not given to them: ${JSON.stringify(made.body)}`);
    // The helper made is run, waited for and removed by its own id.
    const helperId: string = encodeURIComponent(madeId);
    await docker.call('POST', `/containers/${helperId}/start`);
    const waited: DockerAnswer = await docker.call('POST', `/containers/${helperId}/wait`);
    await docker.call('DELETE', `/containers/${helperId}?force=true`);
    if (field_get(waited.body, 'StatusCode') !== 0) throw new BerthRefusal(502, `${ask.user}'s volumes were not given to them (exit ${String(field_get(waited.body, 'StatusCode'))})`);
  }

  /**
   * Writes the token to the berth's tmpfs as the user, on stdin, mode 0400.
   *
   * @param container - The berth.
   * @param ask - Whose.
   * @param token - The CUBE token.
   */
  private async token_write(container: string, ask: BerthAsk, token: string): Promise<void> {
    const written = await this.options.docker.exec(container, ['sh', '-c', `umask 0377 && cat > ${BERTH_TOKEN_DIR}/.token.new && mv -f ${BERTH_TOKEN_DIR}/.token.new ${BERTH_TOKEN_DIR}/token`], `${ask.uid}:${ask.gid}`, `${token}\n`);
    if (written.code !== 0) throw new BerthRefusal(502, `${ask.user}'s token was not written to the berth: ${written.stderr.trim()}`);
  }

  /**
   * The berth file the session's calypso wrote, its address moved to the container's on its own wire.
   *
   * @param names - The berth's names.
   * @param identity - Whose.
   * @returns Its address and attach token.
   */
  private async berth_read(names: BerthNames, identity: string): Promise<{ url: string; token: string }> {
    const docker: DockerApi = this.options.docker;
    const inspected: DockerAnswer = await docker.call('GET', `/containers/${names.container}/json`);
    const user: unknown = field_get(inspected.body, 'Config', 'User');
    const read = await docker.exec(names.container, ['sh', '-c', `cat ${berth_pathIn(BERTH_TOKEN_DIR, identity)}`], typeof user === 'string' ? user : '65534:65534', null);
    if (read.code !== 0) throw new Error(BERTH_UNREAD.missing);
    // The file holds the attach token: a parse error, which may quote it, is never passed on.
    let berth: unknown;
    try {
      berth = JSON.parse(read.stdout);
    } catch {
      throw new Error(BERTH_UNREAD.invalid);
    }
    // The file is the berth's own word: one that names another identity is not this person's address.
    if (field_get(berth, 'identity') !== identity) throw new Error(BERTH_UNREAD.another);
    const url: unknown = field_get(berth, 'url');
    const token: unknown = field_get(berth, 'token');
    const address: unknown = field_get(inspected.body, 'NetworkSettings', 'Networks', names.network, 'IPAddress');
    if (typeof url !== 'string' || typeof token !== 'string' || typeof address !== 'string' || address === '') throw new Error(BERTH_UNREAD.invalid);
    const at: URL = new URL(url);
    return { url: `${at.protocol}//${address}:${at.port}`, token };
  }

  /**
   * Waits for the session to write its berth file, for as long as the berth runs and its log moves.
   *
   * The log is followed once, as the engine writes it: each line moves the wait on and is told to `onLine`, and the
   * last of them are the refusal's words. A berth that exits first is refused with its last words; one whose log is
   * silent for `bootMs` is refused as silent; one still writing at `bootCeilingMs` is refused as never answering. A
   * boot is as long as its host makes it (a first home, a scanner holding the process), so no fixed time is given to
   * a berth that is plainly still at work.
   *
   * @param names - The berth's names.
   * @param identity - Whose.
   * @param fromStart - Whether its log is followed from its first line (a berth just made) or from now (one found running).
   * @param onLine - Told each line, its attach token taken out.
   * @returns Its address and attach token.
   * @throws {BerthRefusal} When the berth stops, goes silent, or never answers.
   */
  private async berth_wait(names: BerthNames, identity: string, fromStart: boolean, onLine?: LogLineSink): Promise<{ url: string; token: string }> {
    const silenceMs: number = this.options.bootMs ?? BOOT_SILENCE_MS;
    const ceilingMs: number = this.options.bootCeilingMs ?? BOOT_CEILING_MS;
    const began: number = Date.now();
    let movedAt: number = began;
    const recent: string[] = [];
    const line_take: LogLineSink = (line: string, channel: 'out' | 'err'): void => {
      movedAt = Date.now();
      const said: string = bootLine_redact(line);
      recent.push(said);
      if (recent.length > LAST_WORDS_KEPT) recent.shift();
      onLine?.(said, channel);
    };
    let follow: LogFollow = this.options.docker.logs_follow(names.container, fromStart, line_take);
    let followEnded: boolean = false;
    const followEnd_watch = (one: LogFollow): void => { void one.ended.then((): void => { if (one === follow) followEnded = true; }); };
    followEnd_watch(follow);
    const words = (): string => lastWords_join(recent);
    try {
      for (;;) {
        const inspected: DockerAnswer = await this.options.docker.call('GET', `/containers/${names.container}/json`);
        if (field_get(inspected.body, 'State', 'Running') !== true) {
          // The engine ends the stream with the container; its last lines are let land first, briefly.
          await answer_within(follow.ended.then((): DockerAnswer => ({ status: 200, body: null })), LAST_WORDS_WAIT_MS);
          const said: string = recent.length > 0 ? words() : await this.logsTail_read(names.container);
          throw new BerthRefusal(502, `the berth stopped as it started: ${said}`);
        }
        try { return await this.berth_read(names, identity); } catch { /* not yet */ }
        // A stream the engine ended while the berth runs is followed again from now.
        if (followEnded) {
          followEnded = false;
          follow = this.options.docker.logs_follow(names.container, false, line_take);
          followEnd_watch(follow);
        }
        const now: number = Date.now();
        if (now - movedAt >= silenceMs) {
          throw new BerthRefusal(502, `the berth wrote nothing for ${seconds_say(silenceMs)} and did not answer: ${words()}`);
        }
        if (now - began >= ceilingMs) {
          throw new BerthRefusal(502, `the berth was still starting after ${seconds_say(ceilingMs)} and did not answer: ${words()}`);
        }
        await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, this.options.pollMs ?? 500); });
      }
    } finally {
      follow.stop();
    }
  }

  /**
   * A stopped berth's last lines, for its refusal.
   *
   * @param container - The berth.
   * @returns The lines, joined.
   */
  private async logsTail_read(container: string): Promise<string> {
    // The engine's multiplexed stream, read by its frames in their order (stdout and stderr interleaved as written),
    // each stream decoded as its own text; the lines are said as the followed ones are, the token taken out.
    const raw: Buffer = await this.options.docker.bytes_get(`/containers/${container}/logs?stdout=true&stderr=true&tail=6`);
    const lines: string[] = [];
    const reader: DockerLogLines = new DockerLogLines((line: string): void => { lines.push(bootLine_redact(line)); });
    reader.chunk_take(raw);
    reader.end();
    return lastWords_join(lines);
  }
}
