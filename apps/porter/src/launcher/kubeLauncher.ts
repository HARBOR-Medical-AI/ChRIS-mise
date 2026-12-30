/**
 * @file The berth launcher on a cluster (docs/berths.adoc): one pod a
 * person, in a namespace that holds berths and nothing else. It fixes
 * everything about the pod but who it is for: the image, the limits, the
 * places, no key to the cluster, every capability dropped, a read-only root.
 *
 * A person's files are one folder of the shared store, `<key>/`, holding
 * their `home` and their work (`anchors`, `outgoing`). The launcher alone
 * mounts the folder all of them are in; a berth is given its own person's
 * folders one by one, so nothing in it leads to another's.
 *
 * The CUBE token goes in on the stdin of a command run in the pod, to a
 * folder kept in memory: never in the pod's description, which the cluster stores.
 *
 * Key components:
 * - `KubeBerthLauncher`: starts, stops and reports the berths.
 * - `berthPod_spec`: the pod a berth is.
 * - `podStanding_read`: where a pod stands, and why it cannot start.
 *
 * Typical usage:
 * ```ts
 * const launcher: BerthKeeper = new KubeBerthLauncher({ pods, policy, image, prefix: 'mise-berth', store: '/berths', uid: 2000000000 });
 * ```
 *
 * Dependencies: the namespace's API (`kubePods.ts`), the shared store mounted beside it.
 *
 * @module
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { berth_pathIn, berthKey_compute, identity_normalise } from '@fnndsc/calypso/berth';
import { recordFile_write } from '@fnndsc/fond';
import { BERTH_STORE_CLAIM } from '@fnndsc/menu';
import { z } from 'zod';

import type { ExecAnswer, LogFollow, LogLineSink } from './docker.js';
import type { BerthKeeper } from './keeper.js';
import type { KubeAnswer, KubePods } from './kubePods.js';
import { ask_refusal, BERTH_ANCHORS_DIR, BERTH_LABEL, BERTH_OUTGOING_DIR, BERTH_TOKEN_DIR, BERTH_UNREAD, berthEnv_build, BerthRefusal, cohort_word, field_get, lastWords_join, NO_COHORT, seconds_say, type BerthAsk, type BerthState } from './launcher.js';
import type { BerthPolicy } from './policy.js';
import { bootLine_redact } from '../host/bootLines.js';
import { sessionDir_settle, type FolderId } from '../host/processHost.js';
import type { BerthAccess } from '../host/sessionHost.js';

/** The one container of a berth's pod. */
const CONTAINER: string = 'berth';

/** Whose folder a person's folder is, in it. */
const OWNER_FILE: string = 'owner.json';

/** How long a cluster may find no room for a berth before the start is refused, in ms: a berth that is ending frees its own. */
const ROOM_WAIT_MS: number = 20_000;

/** How long a stopped pod has to be gone, in ms. */
const GONE_WAIT_MS: number = 60_000;

/** How long a berth has in all, in ms: under what porter gives a start, so the refusal says why. */
const START_CEILING_MS: number = 280_000;

/** How long a berth that runs may write nothing before it answers, in ms. */
const SILENCE_MS: number = 90_000;

/** How many of a booting berth's latest lines are kept for a refusal. */
const WORDS_KEPT: number = 6;

/** Whose a folder is, as the launcher writes it. */
const ownerSchema = z.object({ identity: z.string(), user: z.string() });

/**
 * How the launcher is set up.
 *
 * @example
 * ```ts
 * const options: KubeLauncherOptions = { pods, policy, image, prefix: 'mise-berth', store: '/berths', uid: 2000000000 };
 * ```
 */
export interface KubeLauncherOptions {
  /** The namespace's API. */
  readonly pods: KubePods;
  /** The limits of a berth, and how many there may be. */
  readonly policy: BerthPolicy;
  /** The image a berth runs, by digest. */
  readonly image: string;
  /** What every name and label begins with. */
  readonly prefix: string;
  /** Where the shared store's folder of berths is mounted here. */
  readonly store: string;
  /** The user every pod of the namespace runs as, the launcher among them. */
  readonly uid: number;
  /** How often to look, in ms. */
  readonly pollMs?: number;
  /** How long to wait for room, in ms. */
  readonly roomMs?: number;
  /** How long a start has in all, in ms. */
  readonly ceilingMs?: number;
  /** How long a running berth may be silent, in ms. */
  readonly silenceMs?: number;
}

/**
 * Where a berth's pod stands.
 *
 * @example
 * ```ts
 * const standing: PodStanding = { at: 'starting', address: null, noRoom: false, stuck: null };
 * ```
 */
export interface PodStanding {
  /** `none`: no pod; `ending`: on its way out; `starting`: placed or being placed; `running`; `ended`: its session stopped. */
  readonly at: 'none' | 'ending' | 'starting' | 'running' | 'ended';
  /** Its address, once it has one. */
  readonly address: string | null;
  /** No machine has room for it. */
  readonly noRoom: boolean;
  /** Why it cannot start, in the cluster's words, or null. */
  readonly stuck: string | null;
}

/** The container states that do not mend themselves in a login's time. */
const STUCK_REASONS: readonly string[] = ['ErrImagePull', 'ImagePullBackOff', 'InvalidImageName', 'CreateContainerConfigError', 'CreateContainerError', 'RunContainerError'];

/**
 * The first member of a JSON list with a field of a value.
 *
 * @param list - The list, or anything else.
 * @param key - The field.
 * @param value - Its value.
 * @returns The member, or undefined.
 */
function member_find(list: unknown, key: string, value: string): unknown {
  return Array.isArray(list) ? (list as unknown[]).find((one: unknown): boolean => field_get(one, key) === value) : undefined;
}

/**
 * Where a pod stands, from what the API says of it.
 *
 * @param pod - The pod, or null for none.
 * @returns Its standing.
 *
 * @example
 * ```ts
 * podStanding_read(null).at; // 'none'
 * ```
 */
export function podStanding_read(pod: unknown): PodStanding {
  if (pod === null) return { at: 'none', address: null, noRoom: false, stuck: null };
  const phase: unknown = field_get(pod, 'status', 'phase');
  const address: unknown = field_get(pod, 'status', 'podIP');
  const waiting: unknown = field_get(member_find(field_get(pod, 'status', 'containerStatuses'), 'name', CONTAINER), 'state', 'waiting');
  const reason: unknown = field_get(waiting, 'reason');
  const scheduled: unknown = member_find(field_get(pod, 'status', 'conditions'), 'type', 'PodScheduled');
  const message: unknown = field_get(waiting, 'message');
  return {
    at: field_get(pod, 'metadata', 'deletionTimestamp') !== undefined ? 'ending' : phase === 'Running' ? 'running' : phase === 'Succeeded' || phase === 'Failed' ? 'ended' : 'starting',
    address: typeof address === 'string' && address !== '' ? address : null,
    noRoom: field_get(scheduled, 'status') === 'False' && field_get(scheduled, 'reason') === 'Unschedulable',
    stuck: typeof reason === 'string' && STUCK_REASONS.includes(reason) ? `${reason}${typeof message === 'string' ? `: ${message.slice(0, 200)}` : ''}` : null,
  };
}

/**
 * A quantity as Kubernetes writes one (`250m`, `12345n`, `512Ki`), as a number.
 *
 * @param text - The quantity.
 * @returns The number, or null when it is none.
 *
 * @example
 * ```ts
 * quantity_parse('2Ki'); // 2048
 * ```
 */
export function quantity_parse(text: unknown): number | null {
  const scale: Map<string, number> = new Map([['n', 1e-9], ['u', 1e-6], ['m', 1e-3], ['', 1], ['k', 1e3], ['M', 1e6], ['G', 1e9], ['Ki', 1024], ['Mi', 1024 ** 2], ['Gi', 1024 ** 3]]);
  const read: RegExpExecArray | null = typeof text === 'string' ? /^(\d+(?:\.\d+)?)(n|u|m|k|M|G|Ki|Mi|Gi)?$/.exec(text) : null;
  return read === null ? null : Number(read[1]) * (scale.get(read[2] ?? '') ?? 1);
}

/**
 * A berth's pod's name: whose it is, as a pod's name may be spelled, and the identity's key.
 *
 * @param prefix - The launcher's prefix.
 * @param identity - The normalised identity.
 * @param user - The CUBE user.
 * @returns The name.
 *
 * @example
 * ```ts
 * berthPod_name('mise-berth', identity, 'Ana_B'); // 'mise-berth-ana-b-<key>'
 * ```
 */
export function berthPod_name(prefix: string, identity: string, user: string): string {
  const spelled: string = user.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return [prefix, ...(spelled === '' ? [] : [spelled]), berthKey_compute(identity)].join('-');
}

/**
 * The pod a berth is: everything fixed here but who it is for.
 *
 * @param options - The launcher's image, prefix, policy, store and user.
 * @param ask - Who it is for.
 * @param identity - The normalised identity.
 * @returns The pod.
 *
 * @example
 * ```ts
 * berthPod_spec(options, ask, identity)['kind']; // 'Pod'
 * ```
 */
export function berthPod_spec(options: Pick<KubeLauncherOptions, 'image' | 'prefix' | 'policy' | 'uid'>, ask: BerthAsk, identity: string): Record<string, unknown> {
  const key: string = berthKey_compute(identity);
  const { cpus, memoryGib } = options.policy.limits;
  const memory: string = `${String(Math.round(memoryGib * 1024))}Mi`;
  return {
    apiVersion: 'v1', kind: 'Pod',
    metadata: {
      name: berthPod_name(options.prefix, identity, ask.user),
      labels: { [BERTH_LABEL]: options.prefix, [`${BERTH_LABEL}.key`]: key },
      // An identity is no label: it holds an address.
      annotations: { [`${BERTH_LABEL}.identity`]: identity, [`${BERTH_LABEL}.user`]: ask.user, [`${BERTH_LABEL}.cohort`]: cohort_word(ask.cohort) },
    },
    spec: {
      restartPolicy: 'Never', automountServiceAccountToken: false, enableServiceLinks: false, terminationGracePeriodSeconds: 10,
      hostname: `berth-${key}`,
      securityContext: { runAsNonRoot: true, runAsUser: options.uid, seccompProfile: { type: 'RuntimeDefault' } },
      containers: [{
        name: CONTAINER, image: options.image,
        env: Object.entries(berthEnv_build(ask, options.image)).map(([name, value]: [string, string]) => ({ name, value })),
        securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ['ALL'] } },
        // Memory is held for it, so a cluster without room says so at the login; its CPUs are a cap on CPUs shared.
        resources: { requests: { cpu: '100m', memory }, limits: { cpu: String(cpus), memory } },
        volumeMounts: [
          { name: 'store', mountPath: `/home/${ask.user}`, subPath: `${key}/home` },
          { name: 'store', mountPath: BERTH_ANCHORS_DIR, subPath: `${key}/anchors` },
          { name: 'store', mountPath: BERTH_OUTGOING_DIR, subPath: `${key}/outgoing` },
          { name: 'token', mountPath: BERTH_TOKEN_DIR },
          { name: 'tmp', mountPath: '/tmp' },
        ],
      }],
      volumes: [
        { name: 'store', persistentVolumeClaim: { claimName: BERTH_STORE_CLAIM } },
        { name: 'token', emptyDir: { medium: 'Memory', sizeLimit: '1Mi' } },
        { name: 'tmp', emptyDir: { sizeLimit: '2Gi' } },
      ],
    },
  };
}

/** A pod as the listing gives it, read as a berth. */
interface PodRow {
  /** Its name. */
  readonly name: string;
  /** Whose it is. */
  readonly identity: string;
  /** The CUBE user. */
  readonly user: string;
  /** Its cohort, or `none`. */
  readonly cohort: string;
  /** Where it stands. */
  readonly standing: PodStanding;
}

/** Where a berth's session answers, and its attach token. */
interface BerthAddress {
  /** The address. */
  readonly url: string;
  /** The attach token. */
  readonly token: string;
}

/** What a boot says as it goes, for whoever waits on it. */
interface BootWatch {
  /** When it last said something, in ms. */
  movedAt: number;
  /** Its latest lines. */
  readonly recent: string[];
  /** Told each line. */
  readonly lineTake: LogLineSink;
}

/**
 * The berth launcher on a cluster: the one holder of the namespace's pods.
 *
 * @example
 * ```ts
 * await new KubeBerthLauncher(options).berth_start({ user: 'ana', uid: 7, gid: 7, cubeUrl, token });
 * ```
 */
export class KubeBerthLauncher implements BerthKeeper {
  private readonly options: KubeLauncherOptions;
  /** The CUBE token each running berth was started with, for a restart; memory only. */
  private readonly held: Map<string, string> = new Map();
  /** Starts under way, so two asks for one person share one. */
  private readonly starting: Map<string, Promise<BerthState>> = new Map();

  /**
   * @param options - How it is set up.
   */
  constructor(options: KubeLauncherOptions) {
    this.options = options;
  }

  /** @inheritdoc */
  public capacity_get(): Promise<number | null> {
    return Promise.resolve(this.options.policy.holds);
  }

  /** @inheritdoc */
  public berth_start(ask: BerthAsk, onLine?: LogLineSink): Promise<BerthState> {
    const refused: BerthRefusal | null = ask_refusal(ask);
    if (refused !== null) return Promise.reject(refused);
    const identity: string = identity_normalise(ask.user, ask.cubeUrl);
    const token: string | null = ask.token ?? this.held.get(identity) ?? null;
    if (token === null) return Promise.reject(new BerthRefusal(409, `${ask.user}: no token to start a berth on; log in again`));
    const under: Promise<BerthState> | undefined = this.starting.get(identity);
    if (under !== undefined) return under;
    const started: Promise<BerthState> = this.start_run(ask, identity, token, onLine).finally((): void => { this.starting.delete(identity); });
    this.starting.set(identity, started);
    return started;
  }

  /** @inheritdoc */
  public async berth_stop(user: string, cubeUrl: string, restart: boolean = false): Promise<boolean> {
    const identity: string = identity_normalise(user, cubeUrl);
    // A start under way is waited for: a stop that looked before its pod was made would leave the berth it makes.
    await this.starting.get(identity)?.then((): void => undefined, (): void => undefined);
    const was: boolean = await this.pod_remove(berthPod_name(this.options.prefix, identity, user));
    if (!restart) this.held.delete(identity);
    return was;
  }

  /** @inheritdoc */
  public async berths_read(who: { /** The CUBE user. */ user: string; /** The CUBE. */ cubeUrl: string } | null): Promise<BerthState[]> {
    const wanted: string | null = who === null ? null : identity_normalise(who.user, who.cubeUrl);
    const rows: PodRow[] = (await this.rows_read()).filter((row: PodRow): boolean => wanted === null || row.identity === wanted);
    return Promise.all(rows.map((row: PodRow): Promise<BerthState> => this.state_read(row)));
  }

  /** @inheritdoc */
  public async access_read(cubeUrl: string): Promise<BerthAccess[]> {
    const own_is = (one: { /** Whose. */ readonly identity: string; /** The user. */ readonly user: string }): boolean => one.identity === identity_normalise(one.user, cubeUrl);
    const up: PodRow[] = (await this.rows_read()).filter((row: PodRow): boolean => own_is(row) && row.standing.at !== 'ended' && row.standing.at !== 'none');
    const running: BerthAccess[] = await Promise.all(up.map((row: PodRow): Promise<BerthAccess> => this.usage_read(row)));
    const stopped: BerthAccess[] = this.owners_read().filter((one): boolean => own_is(one) && !up.some((row: PodRow): boolean => row.user === one.user))
      .map((one): BerthAccess => ({ user: one.user, state: 'stopped', cohort: null, cpuPercent: null, memoryBytes: null, memoryLimitBytes: null }));
    return [...running, ...stopped].sort((a: BerthAccess, b: BerthAccess): number => a.user.localeCompare(b.user));
  }

  /**
   * A running berth with what it uses, when the cluster's metrics say.
   *
   * @param row - The berth.
   * @returns Its row.
   */
  private async usage_read(row: PodRow): Promise<BerthAccess> {
    const answer: KubeAnswer = await this.options.pods.usage_read(row.name).catch((): KubeAnswer => ({ status: 0, body: null }));
    const usage: unknown = field_get(member_find(field_get(answer.body, 'containers'), 'name', CONTAINER), 'usage');
    const cpu: number | null = quantity_parse(field_get(usage, 'cpu'));
    return {
      user: row.user, state: 'running', cohort: row.cohort,
      cpuPercent: cpu === null ? null : Math.round(cpu * 1000) / 10,
      memoryBytes: quantity_parse(field_get(usage, 'memory')),
      memoryLimitBytes: this.options.policy.limits.memoryGib * 1024 ** 3,
    };
  }

  /**
   * Everyone with a folder in the store.
   *
   * @returns Whose each is; a folder that does not say is left out.
   */
  private owners_read(): Array<z.infer<typeof ownerSchema>> {
    return readdirSync(this.options.store, { withFileTypes: true }).filter((entry): boolean => entry.isDirectory()).flatMap((entry): Array<z.infer<typeof ownerSchema>> => {
      try {
        return [ownerSchema.parse(JSON.parse(readFileSync(join(this.options.store, entry.name, OWNER_FILE), 'utf-8')))];
      } catch {
        return [];
      }
    });
  }

  /**
   * The berths the cluster lists.
   *
   * @returns Them.
   * @throws {BerthRefusal} When it does not list them: that is not "none are there".
   */
  private async rows_read(): Promise<PodRow[]> {
    const listed: KubeAnswer = await this.options.pods.api_call('GET', `/pods?labelSelector=${encodeURIComponent(`${BERTH_LABEL}=${this.options.prefix}`)}`);
    const items: unknown = field_get(listed.body, 'items');
    if (listed.status !== 200 || !Array.isArray(items)) throw new BerthRefusal(502, `the cluster did not list the berths (it answered ${String(listed.status)})`);
    return items.map((pod: unknown): PodRow => {
      const note_read = (name: string): string => { const value: unknown = field_get(pod, 'metadata', 'annotations', `${BERTH_LABEL}.${name}`); return typeof value === 'string' ? value : ''; };
      return { name: String(field_get(pod, 'metadata', 'name')), identity: note_read('identity'), user: note_read('user'), cohort: note_read('cohort') || NO_COHORT, standing: podStanding_read(pod) };
    });
  }

  /**
   * A listed berth with where it answers.
   *
   * @param row - The berth.
   * @returns Its state; a running one whose address cannot be read says why.
   */
  private async state_read(row: PodRow): Promise<BerthState> {
    const base = { identity: row.identity, user: row.user, container: row.name, cohort: row.cohort };
    if (row.standing.at === 'ended' || row.standing.at === 'none') return { ...base, state: 'stopped', url: null, token: null };
    if (row.standing.at !== 'running' || row.standing.address === null) return { ...base, state: 'running', url: null, token: null, unread: `the berth is ${row.standing.at}` };
    const read: BerthAddress | string = await this.address_read(row.name, row.identity, row.standing.address);
    return typeof read === 'string' ? { ...base, state: 'running', url: null, token: null, unread: read } : { ...base, state: 'running', ...read };
  }

  /**
   * The start itself: a running berth gets the new token; otherwise the
   * person's folders are made, their pod made and placed, the token written,
   * and the session waited for. A start that fails takes its pod away.
   *
   * @param ask - The ask.
   * @param identity - Whose.
   * @param token - The CUBE token.
   * @param onLine - Told each line as it boots.
   * @returns The berth.
   */
  private async start_run(ask: BerthAsk, identity: string, token: string, onLine?: LogLineSink): Promise<BerthState> {
    const name: string = berthPod_name(this.options.prefix, identity, ask.user);
    const fresh: boolean = podStanding_read(await this.pod_find(name)).at !== 'running';
    if (fresh) {
      await this.pod_remove(name);
      await this.room_check(identity);
      this.folders_make(ask, identity);
      const made: KubeAnswer = await this.options.pods.api_call('POST', '/pods', berthPod_spec(this.options, ask, identity));
      if (made.status !== 201) throw new BerthRefusal(502, `${ask.user}'s berth was not made: ${this.answer_say(made)}`);
    }
    try {
      const berth: BerthAddress = await this.berth_wait(name, ask, identity, token, fresh, onLine);
      this.held.set(identity, token);
      return { identity, user: ask.user, state: 'running', ...berth, container: name, cohort: cohort_word(ask.cohort) };
    } catch (error: unknown) {
      if (fresh) await this.pod_remove(name).catch((): boolean => false);
      throw error;
    }
  }

  /**
   * Refuses one berth more than the policy holds, when it names a number.
   *
   * @param identity - Who asks: their own is not counted.
   * @throws {BerthRefusal} When it is full.
   */
  private async room_check(identity: string): Promise<void> {
    const holds: number | null = this.options.policy.holds;
    if (holds === null) return;
    const up: PodRow[] = (await this.rows_read()).filter((row: PodRow): boolean => row.identity !== identity && row.standing.at !== 'ended');
    if (up.length >= holds) throw new BerthRefusal(409, `this ChRIS holds ${String(holds)} berth${holds === 1 ? '' : 's'}, in use by ${up.map((row: PodRow): string => row.user).sort().join(', ')}`);
  }

  /**
   * A person's folders in the store, made when missing, closed to everyone else.
   *
   * @param ask - Whose.
   * @param identity - Their identity, which the folder keeps.
   */
  private folders_make(ask: BerthAsk, identity: string): void {
    const own: string = join(this.options.store, berthKey_compute(identity));
    const made: FolderId = sessionDir_settle(own, this.options.store);
    for (const name of ['home', 'anchors', 'outgoing']) sessionDir_settle(join(own, name), own, undefined, made);
    recordFile_write(join(own, OWNER_FILE), `${JSON.stringify({ identity, user: ask.user })}\n`);
  }

  /**
   * A pod, or null for none.
   *
   * @param name - Its name.
   * @returns It.
   * @throws {BerthRefusal} When the cluster could not say.
   */
  private async pod_find(name: string): Promise<unknown> {
    const found: KubeAnswer = await this.options.pods.api_call('GET', `/pods/${name}`);
    if (found.status === 404) return null;
    if (found.status !== 200) throw new BerthRefusal(502, `the cluster could not say whether ${name} is there (it answered ${String(found.status)})`);
    return found.body;
  }

  /**
   * Deletes a pod and waits until it is gone: the next one takes its name.
   *
   * @param name - Its name.
   * @returns Whether there was one.
   * @throws {BerthRefusal} When it is not deleted, or not gone in time.
   */
  private async pod_remove(name: string): Promise<boolean> {
    const asked: KubeAnswer = await this.options.pods.api_call('DELETE', `/pods/${name}`);
    if (asked.status === 404) return false;
    if (asked.status !== 200 && asked.status !== 202) throw new BerthRefusal(502, `the cluster did not stop ${name}: ${this.answer_say(asked)}`);
    const deadline: number = Date.now() + GONE_WAIT_MS;
    while (await this.pod_find(name) !== null) {
      if (Date.now() >= deadline) throw new BerthRefusal(502, `${name} was told to stop and is still there after ${seconds_say(GONE_WAIT_MS)}`);
      await this.poll_wait();
    }
    return true;
  }

  /**
   * What the API said, for a refusal.
   *
   * @param answer - The answer.
   * @returns Its message, or its status.
   */
  private answer_say(answer: KubeAnswer): string {
    const message: unknown = field_get(answer.body, 'message');
    return typeof message === 'string' ? message : `the cluster answered ${String(answer.status)}`;
  }

  /**
   * One pause between two looks.
   *
   * @returns When it is over.
   */
  private poll_wait(): Promise<void> {
    return new Promise((resolve: () => void): void => { setTimeout(resolve, this.options.pollMs ?? 1000); });
  }

  /**
   * Waits for a berth to be placed, to run, and for its session to answer.
   *
   * @param name - Its pod.
   * @param ask - Whose.
   * @param identity - Their identity.
   * @param token - The CUBE token, written once it runs.
   * @param fromStart - Whether its log is read from its first line.
   * @param onLine - Told each line.
   * @returns Where it answers.
   * @throws {BerthRefusal} When there is no room, it cannot start, it stops, goes silent or never answers.
   */
  private async berth_wait(name: string, ask: BerthAsk, identity: string, token: string, fromStart: boolean, onLine?: LogLineSink): Promise<BerthAddress> {
    const began: number = Date.now();
    const watch: BootWatch = this.watch_make(onLine);
    let follow: LogFollow | null = null;
    try {
      for (;;) {
        const standing: PodStanding = podStanding_read(await this.pod_find(name));
        this.standing_check(standing, ask, Date.now() - began, watch);
        const address: string | null = standing.at === 'running' ? standing.address : null;
        if (address !== null && follow === null) {
          watch.movedAt = Date.now();
          follow = this.options.pods.logs_follow(name, CONTAINER, fromStart, watch.lineTake);
          await this.token_write(name, ask, token);
        }
        const read: BerthAddress | null = address === null ? null : await this.answer_look(name, identity, address, watch);
        if (read !== null) return read;
        await this.poll_wait();
      }
    } finally {
      follow?.stop();
    }
  }

  /**
   * One look at whether a running berth's session answers.
   *
   * @param name - Its pod.
   * @param identity - Whose.
   * @param address - The pod's address.
   * @param watch - What it said, and when.
   * @returns Where it answers, or null while it does not.
   * @throws {BerthRefusal} When it has been silent too long.
   */
  private async answer_look(name: string, identity: string, address: string, watch: BootWatch): Promise<BerthAddress | null> {
    const read: BerthAddress | string = await this.address_read(name, identity, address);
    if (typeof read !== 'string') return read;
    const silence: number = this.options.silenceMs ?? SILENCE_MS;
    if (Date.now() - watch.movedAt >= silence) throw new BerthRefusal(502, `the berth wrote nothing for ${seconds_say(silence)} and did not answer: ${lastWords_join(watch.recent)}`);
    return null;
  }

  /**
   * What a boot's lines are kept in and told through, the attach token taken out.
   *
   * @param onLine - Told each line.
   * @returns The watch.
   */
  private watch_make(onLine?: LogLineSink): BootWatch {
    const watch: BootWatch = {
      movedAt: Date.now(), recent: [],
      lineTake: (line: string, channel: 'out' | 'err'): void => {
        const said: string = bootLine_redact(line);
        watch.movedAt = Date.now();
        watch.recent.push(said);
        if (watch.recent.length > WORDS_KEPT) watch.recent.shift();
        onLine?.(said, channel);
      },
    };
    return watch;
  }

  /**
   * Refuses a berth that will not come up.
   *
   * @param standing - Where its pod stands.
   * @param ask - Whose.
   * @param waited - How long it has been waited for, in ms.
   * @param watch - What it said.
   * @throws {BerthRefusal} When it will not.
   */
  private standing_check(standing: PodStanding, ask: BerthAsk, waited: number, watch: BootWatch): void {
    if (standing.at === 'none' || standing.at === 'ending' || standing.at === 'ended') throw new BerthRefusal(502, `the berth stopped as it started: ${lastWords_join(watch.recent)}`);
    if (standing.stuck !== null) throw new BerthRefusal(502, `${ask.user}'s berth cannot start: ${standing.stuck}`);
    if (standing.noRoom && waited >= (this.options.roomMs ?? ROOM_WAIT_MS)) throw new BerthRefusal(409, `the cluster has no room for another berth of ${String(this.options.policy.limits.memoryGib)} GiB; someone must sign out first, or its administrator add room`);
    const ceiling: number = this.options.ceilingMs ?? START_CEILING_MS;
    if (waited >= ceiling) throw new BerthRefusal(502, `the berth was still starting after ${seconds_say(ceiling)}: ${lastWords_join(watch.recent)}`);
  }

  /**
   * Writes the CUBE token into the berth's memory, on a command's stdin, for its user alone.
   *
   * @param name - The pod.
   * @param ask - Whose.
   * @param token - The token.
   * @throws {BerthRefusal} When it was not written.
   */
  private async token_write(name: string, ask: BerthAsk, token: string): Promise<void> {
    const script: string = `umask 0377 && IFS= read -r line && printf '%s\\n' "$line" > ${BERTH_TOKEN_DIR}/.token.new && mv -f ${BERTH_TOKEN_DIR}/.token.new ${BERTH_TOKEN_DIR}/token`;
    const written: ExecAnswer = await this.options.pods.command_run(name, CONTAINER, ['sh', '-c', script], token);
    if (written.code !== 0) throw new BerthRefusal(502, `${ask.user}'s token was not written to the berth: ${written.stderr.trim()}`);
  }

  /**
   * Where a berth's session answers, from the file it writes once it listens.
   *
   * @param name - The pod.
   * @param identity - Whose it must be.
   * @param address - The pod's address.
   * @returns It, or why it could not be read, in the launcher's own words: the file holds a token.
   */
  private async address_read(name: string, identity: string, address: string): Promise<BerthAddress | string> {
    try {
      const read: ExecAnswer = await this.options.pods.command_run(name, CONTAINER, ['cat', berth_pathIn(BERTH_TOKEN_DIR, identity)], null);
      if (read.code !== 0) return BERTH_UNREAD.missing;
      const berth: unknown = JSON.parse(read.stdout);
      if (field_get(berth, 'identity') !== identity) return BERTH_UNREAD.another;
      const url: unknown = field_get(berth, 'url');
      const token: unknown = field_get(berth, 'token');
      if (typeof url !== 'string' || typeof token !== 'string') return BERTH_UNREAD.invalid;
      const at: URL = new URL(url);
      return { url: `${at.protocol}//${address.includes(':') ? `[${address}]` : address}:${at.port}`, token };
    } catch {
      return BERTH_UNREAD.unread;
    }
  }
}
