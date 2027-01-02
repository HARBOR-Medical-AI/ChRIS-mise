/**
 * @file The disks of a VM: how full each is, and what Docker keeps on them.
 * One line is run on the VM, as its login user, and changes nothing.
 *
 * Key components:
 * - VM_DISKS_LINE: the line: `df` of the system and data disks, then Docker's images and volumes.
 * - vmDisks_parse: what it printed, as rows.
 *
 * Typical usage:
 * ```ts
 * const answer: RemoteAnswer = await remote.run(VM_DISKS_LINE);
 * const rows: DiskRow[] = vmDisks_parse(answer.stdout);
 * ```
 *
 * Dependencies: `df` and `docker` on the VM; the ChRIS compose project's volume names (`chris/compose.ts`).
 */
import type { DiskPart, DiskRow } from '@fnndsc/menu';

import { CHRIS_PROJECT } from '../chris/compose.js';

/** Where a VM's data disk is mounted. */
const DATA_MOUNT: string = '/srv/data';

/** What begins the lines Docker's sizes are printed on. */
const PART_MARK: string = 'part';

/** What begins the line naming the disk a kind of Docker's parts is on. */
const HOLDER_MARK: string = 'on';

/** The two kinds of parts: volumes are under Docker's own folder; the rest may be in containerd's, on another disk. */
type PartKind = 'images' | 'volumes';

/**
 * Reads a VM's disks. Which disk holds Docker's images is asked of Docker: a
 * newer one keeps them in containerd's folder, whatever its own folder is
 * set to, so they fill the system disk and not the data disk. Docker counts a volume by walking its files, so it is
 * given a minute; past that, or with no Docker, the disks are still said.
 */
export const VM_DISKS_LINE: string = [
  `df -B1 --output=target,size,used,avail / ${DATA_MOUNT} 2>/dev/null`,
  'root=$(docker info -f \'{{.DockerRootDir}}\' 2>/dev/null)',
  'images=$root',
  'case "$(docker info -f \'{{.DriverStatus}}\' 2>/dev/null)" in *io.containerd.snapshotter*) images=$(containerd config dump 2>/dev/null | sed -n "s/^root = [\'\\"]\\(.*\\)[\'\\"]$/\\1/p"); images=${images:-/var/lib/containerd};; esac',
  `[ -n "$root" ] && printf '${HOLDER_MARK}\\timages\\t%s\\n${HOLDER_MARK}\\tvolumes\\t%s\\n' "$(df --output=target "$images" | tail -1)" "$(df --output=target "$root" | tail -1)"`,
  `timeout 60 docker system df --format '${PART_MARK}\t{{.Type}}\t{{.Size}}' 2>/dev/null`,
  `timeout 60 docker system df -v --format '{{range .Volumes}}${PART_MARK}\t{{.Name}}\t{{.Size}}{{println}}{{end}}' 2>/dev/null`,
  'true',
].join('; ');

/** What each part is called, by Docker's name for it; a volume not named here keeps its own. */
const PART_NAMES: ReadonlyMap<string, string> = new Map([
  ['Images', 'images'],
  ['Containers', 'containers'],
  ['Build Cache', 'build cache'],
  [`${CHRIS_PROJECT}_files`, 'ChRIS files'],
  [`${CHRIS_PROJECT}_db`, 'database'],
  [`${CHRIS_PROJECT}_broker`, 'job queue'],
  [`${CHRIS_PROJECT}_porter`, 'porter'],
]);

/** What Docker counts beside its volumes, kept with its images. */
const DOCKER_TYPES: ReadonlySet<string> = new Set(['Images', 'Containers', 'Build Cache']);

/** Docker's units, which are decimal. */
const DOCKER_UNITS: Readonly<Record<string, number>> = { B: 1, kB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 };

/**
 * A size as Docker writes it, in bytes.
 *
 * @param text - `1.234GB`, `0B`.
 * @returns The bytes, or null when it is no size (`N/A`).
 *
 * @example
 * ```ts
 * dockerSize_parse('1.5GB'); // 1500000000
 * ```
 */
export function dockerSize_parse(text: string): number | null {
  const match: RegExpExecArray | null = /^([\d.]+)\s*(B|kB|MB|GB|TB)$/.exec(text.trim());
  return match === null ? null : Math.round(Number(match[1]) * DOCKER_UNITS[match[2]]);
}

/** One of Docker's parts, and which kind it is. */
interface PartFound {
  /** The kind, which says the disk. */
  readonly kind: PartKind;
  /** The part. */
  readonly part: DiskPart;
}

/**
 * What a part is called: a known one's plain name, an unnamed volume's
 * shortened id, else Docker's name.
 *
 * @param name - Docker's name.
 * @returns The name.
 */
function partName_derive(name: string): string {
  return PART_NAMES.get(name) ?? (/^[0-9a-f]{64}$/.test(name) ? `unnamed volume ${name.slice(0, 12)}` : name);
}

/**
 * One of Docker's parts from its line.
 *
 * @param line - A line the VM printed.
 * @returns The part, or null when the line is none, is the volumes' total (each is named), or the part is empty.
 */
function part_parse(line: string): PartFound | null {
  const [mark, name = '', size = '']: string[] = line.split('\t');
  if (mark !== PART_MARK || name === 'Local Volumes') return null;
  const used: number | null = dockerSize_parse(size);
  if (used === null || used === 0) return null;
  return { kind: DOCKER_TYPES.has(name) ? 'images' : 'volumes', part: { name: partName_derive(name), used } };
}

/**
 * The disks {@link VM_DISKS_LINE} found. A VM whose data is on its system
 * disk has the one disk, said once.
 *
 * @param stdout - What the line printed.
 * @returns One row per disk, each with the parts of Docker's it holds, the largest first.
 *
 * @example
 * ```ts
 * vmDisks_parse('Mounted on 1B-blocks Used Avail\n/ 100 40 60\n'); // [{ where: '/', size: 100, used: 40, free: 60, grows: false, parts: [] }]
 * ```
 */
export function vmDisks_parse(stdout: string): DiskRow[] {
  const lines: string[] = stdout.split('\n');
  const parts: PartFound[] = lines.map(part_parse).filter((found: PartFound | null): found is PartFound => found !== null)
    .sort((a: PartFound, b: PartFound): number => b.part.used - a.part.used);
  const holders: Map<string, string> = new Map(lines.map((line: string): string[] => line.split('\t')).filter(([mark]): boolean => mark === HOLDER_MARK).map(([, kind, mount]): [string, string] => [kind, mount]));
  const rows: Map<string, DiskRow> = new Map();
  for (const line of lines) {
    const match: RegExpExecArray | null = /^(\/\S*)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(line);
    if (match === null) continue;
    rows.set(match[1], { where: match[1], size: Number(match[2]), used: Number(match[3]), free: Number(match[4]), grows: false, parts: [] });
  }
  return [...rows.values()].map((row: DiskRow): DiskRow => ({ ...row, parts: parts.filter((found: PartFound): boolean => holders.get(found.kind) === row.where).map((found: PartFound): DiskPart => found.part) }));
}
