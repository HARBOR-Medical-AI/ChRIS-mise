/**
 * @file A cluster's spec: the cluster and the ChRIS on it, in neutral units
 * (vCPU and GiB), as `harbor-oci`'s `spec.yaml` holds them (docs/stratus.adoc,
 * "Three layers, three tools, one spec").
 *
 * The file keeps `harbor-oci`'s shape, so a spec moves between the two: a
 * family and whether the cluster installs in FIPS mode, then `controlPlane`,
 * `workers` and `chris` sections of `key: value` lines. It is read and written here without a YAML library, because only
 * that shape is ever read; anything else refuses by line.
 *
 * @module
 */

import { CLUSTER_NODE_MINIMUMS, type NodeMinimum } from '@fnndsc/menu';

/** One pool of nodes. */
export interface NodePool {
  count: number;
  vcpu: number;
  ramGib: number;
  bootGib: number;
  bootTier: string;
}

/** What ChRIS is given on the cluster. */
export interface ChrisSizing {
  dataGib: number;
  databaseGib: number;
  queueGib: number;
}

/** A cluster's spec. */
export interface ClusterSpec {
  family: string;
  /** Whether OpenShift installs in FIPS mode: fixed at install, never changed after. */
  fips: boolean;
  controlPlane: NodePool;
  workers: NodePool;
  chris: ChrisSizing;
}

/** The spec a new cluster starts from: `harbor-oci`'s compact cluster, FIPS off ({@link FIPS_REFUSAL}). */
export const SPEC_DEFAULT: ClusterSpec = {
  family: 'E5',
  fips: false,
  controlPlane: { count: 3, vcpu: 8, ramGib: 24, bootGib: 200, bootTier: 'ultra' },
  workers: { count: 0, vcpu: 8, ramGib: 32, bootGib: 120, bootTier: 'balanced' },
  chris: { dataGib: 20, databaseGib: 5, queueGib: 1 },
};

/**
 * What a kept `spec.yaml` without a `fips:` line means: no FIPS. Every spec
 * stratus writes carries the line, so a file without it was written by an
 * earlier stratus or by `harbor-oci`, for a cluster installed without FIPS. A new cluster's spec starts from
 * {@link SPEC_DEFAULT}, with FIPS off, and is never read from a file.
 */
export const FIPS_UNWRITTEN: boolean = false;

/**
 * Why FIPS on is not offered: the one route stratus installs by cannot make a
 * FIPS cluster. Red Hat's hosted Assisted Installer writes the install config
 * with an installer that is not FIPS-capable, and refuses `fips: true` ("use
 * the FIPS-capable installer binary for RHEL 9 on a host with FIPS enabled").
 * `cluster new --fips on` is refused with it, and SIZE draws FIPS off with it.
 */
export const FIPS_REFUSAL: string = "Red Hat's hosted Assisted Installer cannot install a FIPS cluster (see issue #1681). Possible routes, not yet proven: FIPS support in the Assisted Installer itself, or the agent-based installer run on a RHEL 9 host with FIPS on";

/** The SSH key types a FIPS cluster's nodes take: RSA and ECDSA. */
export const FIPS_SSH_KEY_TYPES: ReadonlyArray<string> = ['ssh-rsa', 'ecdsa-sha2-nistp256', 'ecdsa-sha2-nistp384', 'ecdsa-sha2-nistp521'];

/**
 * Why a public key cannot go on a FIPS cluster's nodes, when it cannot: FIPS
 * allows RSA and ECDSA keys only, and Red Hat refuses any other type
 * ("SSH key type ssh-ed25519 unavailable when FIPS is enabled").
 *
 * @param key - The OpenSSH public key, one line (`<type> <base64> [comment]`).
 * @returns The refusal, or null when the key's type works with FIPS.
 *
 * @example
 * ```ts
 * sshKeyFips_check('ssh-ed25519 AAAA me'); // 'the key is ssh-ed25519, which a FIPS cluster refuses; use an RSA or ECDSA key (...)'
 * sshKeyFips_check('ecdsa-sha2-nistp384 AAAA me'); // null
 * ```
 */
export function sshKeyFips_check(key: string): string | null {
  const type: string = key.trim().split(/\s+/)[0] ?? '';
  if (FIPS_SSH_KEY_TYPES.includes(type)) return null;
  return `the key is ${type === '' ? 'empty' : type}, which a FIPS cluster refuses; use an RSA or ECDSA key (${FIPS_SSH_KEY_TYPES.join(', ')})`;
}

/**
 * The word a spec writes for FIPS, and `--fips` takes.
 *
 * @param fips - Whether FIPS is on.
 * @returns `on` or `off`.
 *
 * @example
 * ```ts
 * fips_word(true); // 'on'
 * ```
 */
export function fips_word(fips: boolean): string {
  return fips ? 'on' : 'off';
}

/**
 * Reads `on` or `off`, as `--fips` and `spec.yaml` write them.
 *
 * @param word - The word.
 * @returns Whether FIPS is on, or null for any other word.
 */
function fipsWord_read(word: string): boolean | null {
  if (word === 'on') return true;
  if (word === 'off') return false;
  return null;
}

/**
 * Why a kept cluster's FIPS cannot change, when it cannot: FIPS is set when
 * the installer makes the cluster (its install-config), and never after.
 *
 * @param name - The cluster.
 * @param before - Its FIPS as kept.
 * @param after - Its FIPS as asked now.
 * @param made - Whether the installer has made the cluster, or it was adopted ({@link fipsFixed_read}).
 * @returns The refusal, or null when nothing stands in the way.
 *
 * @example
 * ```ts
 * fipsChange_check('solo', true, false, true); // 'solo: FIPS is set at install, and solo is installed with FIPS on; …'
 * ```
 */
export function fipsChange_check(name: string, before: boolean, after: boolean, made: boolean): string | null {
  if (before === after || !made) return null;
  return `${name}: FIPS is set at install, and ${name} was installed with FIPS ${fips_word(before)}; FIPS ${fips_word(after)} needs a rebuild (the cluster's file store keeps ChRIS's files across a rebuild)`;
}

/**
 * What of a cluster's record says whether its FIPS is fixed.
 *
 * @example
 * const record: FipsRecord = { ids: { clusterId: 'c-1' } };
 */
export interface FipsRecord {
  /** The ids its steps kept: the installer's cluster id once the installer made it. */
  readonly ids: Readonly<Record<string, string>>;
  /** Present when it was adopted, installed elsewhere. */
  readonly adopted?: unknown;
  /** When it was torn down. */
  readonly gone?: string;
}

/**
 * Whether a kept cluster's FIPS is fixed: the installer has made it (its
 * install-config is written then), or it was adopted, installed elsewhere.
 * A cluster torn down is not: what is built again under its name is a new
 * install.
 *
 * @param record - The cluster's record: its installer ids, adoption and teardown.
 * @returns True when FIPS can no longer change.
 *
 * @example
 * ```ts
 * fipsFixed_read({ ids: { clusterId: 'c-1' } }); // true
 * ```
 */
export function fipsFixed_read(record: FipsRecord): boolean {
  if (record.gone !== undefined) return false;
  return record.adopted !== undefined || Object.hasOwn(record.ids, 'clusterId');
}

/**
 * The control-plane sizes a spec takes: one node (single-node OpenShift) or
 * three. etcd, the control plane's store, keeps going only while a majority
 * of its members are up: three ride out the loss of one, while two stop when
 * either fails, which is no safer than one at twice the cost.
 */
export const PLANE_COUNTS: ReadonlyArray<number> = [1, 3];

/**
 * The most workers a single control-plane node takes: Red Hat's tested
 * maximum ("When adding worker nodes to single-node OpenShift clusters, a
 * tested maximum of two worker nodes is recommended", openshift-docs 4.17,
 * nodes/nodes/nodes-sno-worker-nodes.adoc). The operator ruled it a refusal,
 * not a warning (2026-12-13): a single node cannot become three, so more
 * workers mean a STANDARD cluster, whose file store carries ChRIS's files over.
 */
export const SINGLE_PLANE_WORKERS_MAX: number = 2;

/** The sections a spec holds, and the numbers each takes. */
const SECTIONS: Readonly<Record<string, ReadonlyArray<string>>> = {
  controlPlane: ['count', 'vcpu', 'ramGib', 'bootGib', 'bootTier'],
  workers: ['count', 'vcpu', 'ramGib', 'bootGib', 'bootTier'],
  chris: ['dataGib', 'databaseGib', 'queueGib'],
};

/**
 * A copy of a spec, nothing shared.
 *
 * @param spec - The spec.
 * @returns The copy.
 */
export function spec_copy(spec: ClusterSpec): ClusterSpec {
  return { family: spec.family, fips: spec.fips, controlPlane: { ...spec.controlPlane }, workers: { ...spec.workers }, chris: { ...spec.chris } };
}

/**
 * Sets one field of a section, by name: the names were checked against
 * {@link SECTIONS} by the caller.
 *
 * @param spec - The spec.
 * @param section - `controlPlane`, `workers` or `chris`.
 * @param key - The field.
 * @param value - Its value.
 */
function specField_set(spec: ClusterSpec, section: string, key: string, value: number | string): void {
  if (section === 'chris') {
    const chris: ChrisSizing = spec.chris;
    if (key === 'dataGib' || key === 'databaseGib' || key === 'queueGib') chris[key] = Number(value);
    return;
  }
  const pool: NodePool = section === 'workers' ? spec.workers : spec.controlPlane;
  if (key === 'bootTier') pool.bootTier = String(value);
  else if (key === 'count' || key === 'vcpu' || key === 'ramGib' || key === 'bootGib') pool[key] = Number(value);
}

/** The note `spec.yaml` writes beside each control-plane size. */
const PLANE_NOTES: ReadonlyMap<number, string> = new Map<number, string>([
  [1, '                # single-node OpenShift, in one availability domain'],
  [3, '                # one per availability domain'],
]);

/**
 * Whether a spec's control plane is one OpenShift installs: one node or
 * three ({@link PLANE_COUNTS}).
 *
 * A single node takes workers, but not at install time: Red Hat's Assisted
 * Installer refuses workers in a single-node cluster (its
 * `sufficient-masters-count` validation: "Single-node clusters must have a
 * single control plane node and no workers"), and workers join a single-node
 * cluster once it is installed, on OpenShift 4.11 and later. Every cluster's
 * workers, beside one node or three, are the build's day-2 workers
 * ({@link specInstall_derive}, `cluster/workers.ts`). See
 * https://docs.redhat.com/en/documentation/openshift_container_platform/4.13/html/nodes/worker-nodes-for-single-node-openshift-clusters
 *
 * A single node takes at most {@link SINGLE_PLANE_WORKERS_MAX} workers.
 *
 * @param spec - The spec.
 * @returns Why the control plane cannot be built, or null when it can.
 *
 * @example
 * ```ts
 * specPlane_check({ ...SPEC_DEFAULT, controlPlane: { ...SPEC_DEFAULT.controlPlane, count: 2 } }); // 'the control plane is 1 or 3 nodes, …'
 * ```
 */
export function specPlane_check(spec: ClusterSpec): string | null {
  const count: number = spec.controlPlane.count;
  if (!PLANE_COUNTS.includes(count)) {
    return `the control plane is 1 or 3 nodes, not ${String(count)}: etcd needs most of its members up, so 3 survive losing one, and 2 stop when either fails`;
  }
  if (count === 1 && spec.workers.count > SINGLE_PLANE_WORKERS_MAX) {
    return `a single control-plane node takes at most ${String(SINGLE_PLANE_WORKERS_MAX)} workers (Red Hat's tested maximum), not ${String(spec.workers.count)}: for more, build a STANDARD cluster (3 control-plane nodes); the file store keeps ChRIS's files across the rebuild`;
  }
  return null;
}

/**
 * How many of a spec's workers joined with the install. A cluster's control
 * plane always installs alone, whatever its count, and every worker is added
 * after (a day-2 worker), so a new cluster installs none: one mechanism for a
 * single node, three, and a cluster that grows. Only a cluster installed
 * before that holds otherwise: what its record pinned (`installWorkers`), or,
 * planned before anything was pinned (`legacy`), all of a three-node
 * cluster's workers.
 *
 * @param spec - The spec.
 * @param pinned - The count the record pinned (`installWorkers`), when it did.
 * @param legacy - Whether the cluster's infrastructure was planned before the count was pinned.
 * @returns The workers installed with the cluster.
 *
 * @example
 * ```ts
 * workersInstalled_count({ ...SPEC_DEFAULT, workers: { ...SPEC_DEFAULT.workers, count: 3 } }); // 0
 * ```
 */
export function workersInstalled_count(spec: ClusterSpec, pinned?: string, legacy: boolean = false): number {
  const kept: number = Number(pinned);
  if (pinned !== undefined && Number.isInteger(kept) && kept >= 0) return Math.min(kept, spec.workers.count);
  return legacy && spec.controlPlane.count !== 1 ? spec.workers.count : 0;
}

/**
 * The spec the install is made at: the spec with only the workers that
 * joined with the install ({@link workersInstalled_count}): none, for any
 * cluster planned since every worker is added after.
 *
 * @param spec - The spec.
 * @param installed - The workers installed with it.
 * @returns The install's spec.
 *
 * @example
 * ```ts
 * const install: ClusterSpec = specInstall_derive(spec, 0);
 * ```
 */
export function specInstall_derive(spec: ClusterSpec, installed: number): ClusterSpec {
  const install: ClusterSpec = spec_copy(spec);
  install.workers.count = installed;
  return install;
}

/**
 * The note `spec.yaml` writes beside the workers' count.
 *
 * @param spec - The spec.
 * @returns The note, or none.
 */
function workersNote_derive(spec: ClusterSpec): string {
  if (spec.workers.count === 0) return `                # 0: ${spec.controlPlane.count === 1 ? 'the one node runs everything' : 'compact cluster, schedulable control plane'}`;
  return '                # join once the control plane is installed (day-2)';
}

/**
 * Writes a spec as `spec.yaml`.
 *
 * @param spec - The spec.
 * @returns The file's text.
 */
export function specYaml_render(spec: ClusterSpec): string {
  const pool = (name: string, p: NodePool, note: string): string[] => [
    `${name}:`,
    `  count: ${p.count}${note}`,
    `  vcpu: ${p.vcpu}`,
    `  ramGib: ${p.ramGib}`,
    `  bootGib: ${p.bootGib}`,
    `  bootTier: ${p.bootTier}`,
    '',
  ];
  return [
    '# An OpenShift cluster\'s spec: the cluster and the ChRIS on it, in vCPU and GiB.',
    '# Written by `cluster new`; harbor-oci reads the same shape.',
    '',
    `family: ${spec.family}`,
    `fips: ${fips_word(spec.fips)}                   # set at install, never changed after`,
    '',
    ...pool('controlPlane', spec.controlPlane, PLANE_NOTES.get(spec.controlPlane.count) ?? ''),
    ...pool('workers', spec.workers, workersNote_derive(spec)),
    'chris:',
    `  dataGib: ${spec.chris.dataGib}                # grows, never shrinks`,
    `  databaseGib: ${spec.chris.databaseGib}             # fixed after the first deploy`,
    `  queueGib: ${spec.chris.queueGib}                # fixed after the first deploy`,
    '',
  ].join('\n');
}

/**
 * Applies an indented `key: value` line inside a spec section (`controlPlane`, `workers`, or `chris`).
 *
 * @param spec - The spec being built.
 * @param section - The active section name, or null.
 * @param key - The field name.
 * @param value - The raw value text.
 * @param lineNumber - The 1-based line number for error reporting.
 * @returns `{ section }` on success, or `{ error }` when invalid.
 */
function sectionLine_apply(
  spec: ClusterSpec,
  section: string | null,
  key: string,
  value: string,
  lineNumber: number,
): { /** Active section name. */ section: string | null } | { /** Validation error message. */ error: string } {
  if (section === null || !(SECTIONS[section] ?? []).includes(key)) return { error: `line ${lineNumber}: ${key}: not a field of ${section ?? 'the spec'}` };
  const number: number = Number(value);
  if (key !== 'bootTier' && (!Number.isInteger(number) || number < 0)) return { error: `line ${lineNumber}: ${key}: wants a whole number, not '${value}'` };
  specField_set(spec, section, key, key === 'bootTier' ? value : number);
  return { section };
}

/**
 * Parses and applies one non-empty, comment-stripped line of `spec.yaml`.
 *
 * @param spec - The spec being built.
 * @param section - The active section name, or null.
 * @param line - The comment-stripped line.
 * @param lineNumber - The 1-based line number.
 * @returns The updated section, or `{ error }`.
 */
function specLine_apply(
  spec: ClusterSpec,
  section: string | null,
  line: string,
  lineNumber: number,
): { /** Active section name. */ section: string | null } | { /** Validation error message. */ error: string } {
  const match: RegExpMatchArray | null = /^(\s*)([A-Za-z]+):\s*(\S*)\s*$/.exec(line);
  if (match === null) return { error: `line ${lineNumber}: not a key: value line` };
  const indent: string = match[1] ?? '';
  const key: string = match[2] ?? '';
  const value: string = match[3] ?? '';
  if (indent === '') {
    if (key === 'family' && value !== '') { spec.family = value; return { section: null }; }
    if (key === 'fips') {
      const fips: boolean | null = fipsWord_read(value);
      if (fips === null) return { error: `line ${String(lineNumber)}: fips: wants on or off, not '${value}'` };
      spec.fips = fips;
      return { section: null };
    }
    if (Object.hasOwn(SECTIONS, key) && value === '') return { section: key };
    return { error: `line ${lineNumber}: ${key}: not a spec field` };
  }
  return sectionLine_apply(spec, section, key, value, lineNumber);
}

/**
 * Reads a kept `spec.yaml`. A file without a `fips:` line reads as FIPS off
 * ({@link FIPS_UNWRITTEN}): it was written before the line, for a cluster
 * installed without FIPS.
 *
 * @param text - The file's text.
 * @returns The spec, or the line it could not read.
 */
export function specYaml_parse(text: string): { spec: ClusterSpec } | { error: string } {
  const spec: ClusterSpec = { ...spec_copy(SPEC_DEFAULT), fips: FIPS_UNWRITTEN };
  let section: string | null = null;
  const lines: string[] = text.split('\n');
  for (let index: number = 0; index < lines.length; index++) {
    const line: string = (lines[index] ?? '').replace(/\s+#.*$/, '').replace(/^#.*$/, '');
    if (line.trim() === '') continue;
    const step = specLine_apply(spec, section, line, index + 1);
    if ('error' in step) return step;
    section = step.section;
  }
  const plane: string | null = specPlane_check(spec);
  return plane === null ? { spec } : { error: `controlPlane: ${plane}` };
}

/**
 * Reads a pool written as `<count>x<vcpu>/<GiB>` (`3x8/24`).
 *
 * @param text - The words.
 * @returns The count, vCPU and GiB, or null.
 */
export function poolArg_parse(text: string): { count: number; vcpu: number; ramGib: number } | null {
  const match: RegExpMatchArray | null = /^(\d+)x(\d+)\/(\d+)$/.exec(text.trim());
  if (match === null) return null;
  return { count: Number(match[1]), vcpu: Number(match[2]), ramGib: Number(match[3]) };
}

/** Map of ChRIS volume option names to their `ChrisSizing` fields. */
const CHRIS_SIZE_OPTIONS: ReadonlyMap<string, keyof ChrisSizing> = new Map<string, keyof ChrisSizing>([
  ['--data', 'dataGib'],
  ['--database', 'databaseGib'],
  ['--queue', 'queueGib'],
]);

/**
 * Whether a pool's nodes are at least what OpenShift needs of them: the one
 * minimum ARGUS marks on SIZE (`CLUSTER_NODE_MINIMUMS`, Red Hat's documented
 * requirements). A pool of no workers has no nodes to hold to it.
 *
 * @param name - `--plane` or `--workers`.
 * @param pool - The pool as written.
 * @returns Why it is too small, or null when it is not.
 */
function poolMinimum_check(name: string, pool: Pick<NodePool, 'count' | 'vcpu' | 'ramGib'>): string | null {
  if (pool.count === 0) return null;
  const least: NodeMinimum = name === '--plane' ? CLUSTER_NODE_MINIMUMS.controlPlane : CLUSTER_NODE_MINIMUMS.workers;
  if (pool.vcpu >= least.vcpu && pool.ramGib >= least.ramGib) return null;
  return `${name}: each ${name === '--plane' ? 'control-plane' : 'worker'} node needs at least ${String(least.vcpu)} vCPU and ${String(least.ramGib)} GiB (Red Hat's minimum), not ${String(pool.vcpu)} vCPU and ${String(pool.ramGib)} GiB`;
}

/**
 * Applies one sizing option from `cluster new` to a spec in place.
 *
 * @param spec - The spec to update.
 * @param name - The option name (`--family`, `--fips`, `--plane`, `--workers`, `--data`, `--database`, `--queue`).
 * @param value - The option value.
 * @returns An error message when invalid, or null when applied.
 */
function specOption_apply(spec: ClusterSpec, name: string, value: string): string | null {
  if (name === '--family') { spec.family = value; return null; }
  if (name === '--fips') {
    const fips: boolean | null = fipsWord_read(value);
    if (fips === null) return `--fips takes on or off, not '${value}'`;
    if (fips) return `--fips on is refused: ${FIPS_REFUSAL}`;
    spec.fips = fips;
    return null;
  }
  if (name === '--plane' || name === '--workers') {
    const pool = poolArg_parse(value);
    if (pool === null) return `${name} takes <count>x<vCPU>/<GiB>, as 3x8/24, not '${value}'`;
    const least: string | null = poolMinimum_check(name, pool);
    if (least !== null) return least;
    Object.assign(name === '--plane' ? spec.controlPlane : spec.workers, pool);
    return null;
  }
  const field: keyof ChrisSizing | undefined = CHRIS_SIZE_OPTIONS.get(name);
  if (field === undefined) return `${name}: unknown option`;
  const number: number = Number(value);
  if (!Number.isInteger(number) || number <= 0) return `${name} wants a whole number of GiB, not '${value}'`;
  spec.chris[field] = number;
  return null;
}

/**
 * Applies `cluster new`'s sizing options to a spec.
 *
 * @param base - The spec to start from.
 * @param options - `--family`, `--fips`, `--plane`, `--workers`, `--data`, `--database`, `--queue`, by name.
 * @returns The spec, or what could not be read.
 */
export function specOptions_apply(base: ClusterSpec, options: ReadonlyMap<string, string>): { spec: ClusterSpec } | { error: string } {
  const spec: ClusterSpec = spec_copy(base);
  for (const [name, value] of options) {
    const error: string | null = specOption_apply(spec, name, value);
    if (error !== null) return { error };
  }
  // Checked once every option is in: `--plane 1x…` and `--workers` are judged together, in any order.
  const plane: string | null = specPlane_check(spec);
  return plane === null ? { spec } : { error: `--plane: ${plane}` };
}

/**
 * What changed between two specs, in `cluster new`'s own words.
 *
 * @param before - The spec kept.
 * @param after - The spec declared now.
 * @returns One phrase per change (`plane 3x8/24 → 3x8/32`); none when equal.
 */
export function clusterSpec_diff(before: ClusterSpec, after: ClusterSpec): string[] {
  const changes: string[] = [];
  if (before.family !== after.family) changes.push(`family ${before.family} → ${after.family}`);
  if (before.fips !== after.fips) changes.push(`fips ${fips_word(before.fips)} → ${fips_word(after.fips)}`);
  const pool_words = (pool: NodePool): string => `${pool.count}x${pool.vcpu}/${pool.ramGib}`;
  if (pool_words(before.controlPlane) !== pool_words(after.controlPlane)) changes.push(`plane ${pool_words(before.controlPlane)} → ${pool_words(after.controlPlane)}`);
  if (pool_words(before.workers) !== pool_words(after.workers)) changes.push(`workers ${pool_words(before.workers)} → ${pool_words(after.workers)}`);
  const sizes: ReadonlyArray<[keyof ChrisSizing, string]> = [['dataGib', 'data'], ['databaseGib', 'database'], ['queueGib', 'queue']];
  for (const [key, label] of sizes) if (before.chris[key] !== after.chris[key]) changes.push(`${label} ${before.chris[key]} → ${after.chris[key]} GiB`);
  return changes;
}

/** One node a spec asks for. */
export interface SpecNode {
  name: string;
  role: 'plane' | 'worker';
  vcpu: number;
  ramGib: number;
  /** Which availability domain it is placed in, as an index into the region's zones. */
  zoneIndex: number;
}

/**
 * The nodes a spec asks for, placed one per zone in turn, as Oracle's stack
 * places them: three control-plane nodes take one zone each, a single one
 * takes the first zone, and workers spread over the zones from the first.
 *
 * @param cluster - The cluster's name, for the nodes' names.
 * @param spec - The spec.
 * @param zones - How many zones the region has.
 * @returns The nodes.
 *
 * @example
 * ```ts
 * specNodes_build('solo', { ...SPEC_DEFAULT, controlPlane: { ...SPEC_DEFAULT.controlPlane, count: 1 } }, 3); // [solo-cp-0 in zone 0]
 * ```
 */
export function specNodes_build(cluster: string, spec: ClusterSpec, zones: number): SpecNode[] {
  const nodes: SpecNode[] = [];
  const count: number = Math.max(zones, 1);
  for (let i: number = 0; i < spec.controlPlane.count; i++) nodes.push({ name: `${cluster}-cp-${i}`, role: 'plane', vcpu: spec.controlPlane.vcpu, ramGib: spec.controlPlane.ramGib, zoneIndex: i % count });
  for (let i: number = 0; i < spec.workers.count; i++) nodes.push({ name: `${cluster}-w-${i}`, role: 'worker', vcpu: spec.workers.vcpu, ramGib: spec.workers.ramGib, zoneIndex: i % count });
  return nodes;
}
