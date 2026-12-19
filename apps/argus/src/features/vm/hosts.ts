/**
 * @file The Trusted Domains the controller's door reads beside the machines:
 * the clusters `cluster status` reads, and the hosts `host status` reads,
 * each a machine stratus did not build running containers with Docker or
 * Podman, with every CUBE found on it (the operator, 2026-12-12: "a cube
 * created elsewhere should also show up. Stratus might not have creds to
 * manage it but it should still appear"). A host's row is read-only: found,
 * never built here, so it carries no lever, no teardown, no deploy and no
 * cost (a host bills nothing). This module holds the reads and the words a
 * host row says; the listing's markup is the door's (`machines.ts`).
 *
 * Key components:
 * - `DomainReads`: the clusters and hosts as last read, and the reads.
 * - `hostKind_words`, `hostState_words`, `hostCubes_words`, `hostRead_words`: a host row's cells.
 * - `hostRow_title`: what a host row says under the pointer.
 *
 * Typical usage:
 * ```ts
 * const reads: DomainReads = new DomainReads(face, note, land);
 * await reads.others_read((): boolean => reads.hosts.length > 0);
 * ```
 *
 * Dependencies: the controller's face (`VmFace`) for its asks; the models
 * `cluster status` and `host status` answer (`@fnndsc/menu`).
 */
import { clustersModelSchema, hostsModelSchema, STRATUS_CLUSTERS_MODEL_KIND, STRATUS_HOSTS_MODEL_KIND, type ClusterSummary, type FoundCube, type HostSummary } from '@fnndsc/menu';

import type { VmFace } from './face.js';
import type { QuietAnswer } from '../script/hooks.js';

/** What a host row reads in a cell it has nothing for. */
const NOTHING: string = '—';

/**
 * The kind a host stands on, as the listing's KIND column says it: METAL and its engine.
 *
 * @param host - The host as `host status` read it.
 * @returns `METAL · DOCKER`, `METAL · PODMAN`, or `METAL` when no engine answered.
 *
 * @example
 * ```ts
 * hostKind_words(host); // 'METAL · PODMAN'
 * ```
 */
export function hostKind_words(host: HostSummary): string {
  return host.engine === null ? 'METAL' : `METAL · ${host.engine.name.toUpperCase()}`;
}

/**
 * What a host row's STATE says: found and read-only, or why nothing was found.
 *
 * @param host - The host as `host status` read it.
 * @returns `FOUND · READ ONLY` for a host that answered, `UNREACHABLE` for one that did not, `NOT READ` before a read.
 *
 * @example
 * ```ts
 * hostState_words(host); // 'FOUND · READ ONLY'
 * ```
 */
export function hostState_words(host: HostSummary): string {
  if (host.reachable === true) return 'FOUND · READ ONLY';
  return host.reachable === false ? 'UNREACHABLE' : 'NOT READ';
}

/**
 * One found CUBE in a few words: its version, its address, whether it answers.
 *
 * @param cube - The CUBE.
 * @returns `UP · 6.11.0 · http://10.0.0.5:8000/api/v1/`.
 */
function foundCube_words(cube: FoundCube): string {
  // UP or DOWN first: a narrow column cuts the address, never whether it answers.
  return `${cube.up ? 'UP' : 'DOWN'} · ${cube.version} · ${cube.url ?? 'no port published'}`;
}

/**
 * What a host row's CHRIS column says: every CUBE found there, or why none was.
 *
 * @param host - The host as `host status` read it.
 * @returns The CUBEs' words, `;` between two; the reason a host was not reached or read; `no CUBE running` on a host read with none.
 *
 * @example
 * ```ts
 * hostCubes_words(host); // 'UP · 6.11.0 · http://localhost:8000/api/v1/'
 * ```
 */
export function hostCubes_words(host: HostSummary): string {
  if (host.cubes.length > 0) return host.cubes.map(foundCube_words).join('; ');
  if (host.why !== null) return host.why;
  return host.reachable === null ? NOTHING : 'no CUBE running';
}

/**
 * When a host was read, as the READ column says it.
 *
 * @param host - The host.
 * @returns `HH:MM`, or `—` when it was not read.
 *
 * @example
 * ```ts
 * hostRead_words(host); // '19:43'
 * ```
 */
export function hostRead_words(host: HostSummary): string {
  return host.read?.slice(11, 16) ?? NOTHING;
}

/**
 * What a host row says under the pointer: that it is read-only, and how it is read.
 *
 * @param host - The host.
 * @returns The title.
 *
 * @example
 * ```ts
 * hostRow_title(host); // 'lab: found, not built by stratus; read only (host status lab reads it)'
 * ```
 */
export function hostRow_title(host: HostSummary): string {
  return `${host.name}: found, not built by stratus. Read only; \`host status ${host.name}\` shows it.`;
}

/**
 * What the reads reach of the controller: its asks and its model reader.
 *
 * @example
 * ```ts
 * const face: DomainReadsFace = vmFace;
 * ```
 */
export type DomainReadsFace = Pick<VmFace, 'hooks' | 'model_take'>;

/**
 * Takes what a read brought into the controller: the controller notes what
 * stood before `take`, runs it, and draws.
 */
export type DomainLand = (take: () => void) => void;

/**
 * The Trusted Domains read beside the machines: the clusters and the hosts,
 * each the answer to the latest ask for it (an older answer that comes back
 * after a newer is not put over it).
 *
 * @example
 * ```ts
 * const reads: DomainReads = new DomainReads(face, (text: string): void => { log(text); }, (take: () => void): void => { take(); draw(); });
 * ```
 */
export class DomainReads {
  /** The clusters `cluster status` read: Trusted Domains on OpenShift. */
  public clusters: ClusterSummary[] = [];
  /** The hosts `host status` read: Trusted Domains on metal, read-only. */
  public hosts: HostSummary[] = [];
  /** How many times the clusters have been asked for. */
  private clustersAsked: number = 0;
  /** How many times the hosts have been asked for. */
  private hostsAsked: number = 0;

  /**
   * @param face - The controller's asks and model reader.
   * @param note - Writes a note to the VM LOG: a read that threw says so there.
   * @param land - Takes an answer into the controller.
   */
  constructor(private readonly face: DomainReadsFace, private readonly note: (text: string) => void, private readonly land: DomainLand) {}

  /**
   * The Trusted Domains not on a VM that stand: the clusters not GONE, and every declared host.
   *
   * @returns The count.
   *
   * @example
   * ```ts
   * const standing: number = machines + reads.standing_count();
   * ```
   */
  public standing_count(): number {
    return this.clusters.filter((one: ClusterSummary): boolean => one.condition !== 'GONE').length + this.hosts.length;
  }

  /**
   * Asks `cluster status` and `host status` together, never waited on by the
   * machines: the tenancy and an ssh host can each take seconds to answer.
   * The promise returned settles when every read has answered, or sooner,
   * once one has answered and `found` says a Trusted Domain is read: the door
   * holds READING on it while it has nothing to list, so it never shows TYPE
   * over a Trusted Domain still being read.
   *
   * @param found - Whether any Trusted Domain is read, the machines included.
   * @returns When the door may stop holding READING.
   *
   * @example
   * ```ts
   * const others: Promise<void> = this.domains.others_read((): boolean => this.domains_any());
   * ```
   */
  public others_read(found: () => boolean): Promise<void> {
    const reads: Array<Promise<void>> = [this.clusters_read(), this.hosts_read()];
    return new Promise((resolve: () => void): void => {
      let left: number = reads.length;
      const read_settle = (): void => { left -= 1; if (left === 0 || found()) resolve(); };
      for (const read of reads) void read.then(read_settle);
    });
  }

  /** `cluster status`, for the listing's OPENSHIFT rows. */
  private async clusters_read(): Promise<void> {
    const mine: number = ++this.clustersAsked;
    const answer: QuietAnswer | null = await this.answer_read('cluster status');
    const model = answer === null ? null : this.face.model_take(answer, STRATUS_CLUSTERS_MODEL_KIND, (data: unknown) => clustersModelSchema.safeParse(data));
    if (model === null || mine !== this.clustersAsked) return;
    this.land((): void => { this.clusters = model.clusters; });
  }

  /**
   * `host status`, for the listing's METAL rows and TYPE's HOST: each declared host and the CUBEs found on it.
   *
   * @returns When the answer is taken.
   *
   * @example
   * ```ts
   * await reads.hosts_read();
   * ```
   */
  public async hosts_read(): Promise<void> {
    const mine: number = ++this.hostsAsked;
    const answer: QuietAnswer | null = await this.answer_read('host status');
    const model = answer === null ? null : this.face.model_take(answer, STRATUS_HOSTS_MODEL_KIND, (data: unknown) => hostsModelSchema.safeParse(data));
    if (model === null || mine !== this.hostsAsked) return;
    this.land((): void => { this.hosts = model.hosts; });
  }

  /**
   * Asks a line quietly; one that throws is noted in the VM LOG.
   *
   * @param line - The line.
   * @returns Its answer, or null when the ask threw.
   */
  private async answer_read(line: string): Promise<QuietAnswer | null> {
    try {
      return await this.face.hooks.ask(line);
    } catch (error: unknown) {
      this.note(`${line}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }
}
