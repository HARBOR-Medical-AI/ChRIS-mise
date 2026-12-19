/**
 * @file What a host's container engine says it runs, read into one shape,
 * and the CUBEs among it (docs/stratus.adoc, "A host with Docker is any
 * host"). Three listings say the same thing three ways: `docker ps --format
 * '{{json .}}'` (one JSON object a line, its ports one string), `podman ps
 * --format json` (one JSON array, its ports objects) and the engine API's
 * `/containers/json`, which Docker and Podman both answer on their sockets.
 * The probe a host is read with (`host/probe.ts`) prints a header line
 * naming the engine before its listing; this reads that answer too.
 *
 * Key components:
 * - EngineContainer: one running container, in one shape.
 * - dockerPs_parse, podmanPs_parse, engineApi_parse: the three listings.
 * - probeAnswer_parse: the probe's whole answer.
 * - cubes_find: the CUBEs among the containers.
 *
 * Typical usage:
 * ```ts
 * const read: ProbeAnswer = probeAnswer_parse(answer.stdout);
 * const cubes: EngineCube[] = cubes_find(read.containers);
 * ```
 *
 * Dependencies: zod, for each listing's rows (a row that does not read is left out).
 *
 * @module
 */
import { z } from 'zod';

/**
 * A port a container is published on, on its host.
 *
 * @example
 * ```ts
 * const port: PublishedPort = { hostPort: 8000, containerPort: 8000 };
 * ```
 */
export interface PublishedPort {
  /** The host's port. */
  readonly hostPort: number;
  /** The container's port it reaches. */
  readonly containerPort: number;
}

/**
 * One running container, as any of the listings says it.
 *
 * @example
 * ```ts
 * const container: EngineContainer = { name: 'chris', image: 'fnndsc/cube:6.11.0', command: 'uvicorn …', ports: [{ hostPort: 8000, containerPort: 8000 }] };
 * ```
 */
export interface EngineContainer {
  /** Its name. */
  readonly name: string;
  /** Its image, as the engine names it. */
  readonly image: string;
  /** What it runs, as the engine says it (possibly cut short). */
  readonly command: string;
  /** Its published ports, tcp only, each once. */
  readonly ports: ReadonlyArray<PublishedPort>;
}

/** The engines a host is read for. */
export type EngineName = 'docker' | 'podman';

/**
 * An engine that answered, and its version.
 *
 * @example
 * ```ts
 * const engine: EngineFound = { name: 'podman', version: '5.2.0' };
 * ```
 */
export interface EngineFound {
  /** Docker or Podman. */
  readonly name: EngineName;
  /** Its version, or null when it did not say. */
  readonly version: string | null;
}

/**
 * What the probe read on a host: the engine that answered, or why none did, and what it runs.
 *
 * @example
 * ```ts
 * const read: ProbeAnswer = { engine: { name: 'docker', version: '27.3.1' }, why: null, containers: [] };
 * ```
 */
export interface ProbeAnswer {
  /** The engine that listed its containers, or null when none did. */
  readonly engine: EngineFound | null;
  /** Why no engine listed, when none did. */
  readonly why: string | null;
  /** What runs. */
  readonly containers: ReadonlyArray<EngineContainer>;
}

/**
 * A CUBE found among a host's containers.
 *
 * @example
 * ```ts
 * const cube: EngineCube = { container: 'chris', image: 'fnndsc/cube:6.11.0', version: '6.11.0', port: 8000 };
 * ```
 */
export interface EngineCube {
  /** Its container's name. */
  readonly container: string;
  /** Its image. */
  readonly image: string;
  /** The image's tag. */
  readonly version: string;
  /** The host port its API is published on, or null when it publishes none. */
  readonly port: number | null;
}

/** The line the probe opens its answer with: the engine and its version, or `none`. */
export const PROBE_ENGINE: string = 'stratus-engine';

/** A line the probe says an engine that would not list with. */
export const PROBE_REFUSED: string = 'stratus-refused';

/** CUBE's image, from Docker Hub or GitHub's registry, with its tag and any digest. */
const CUBE_IMAGE: RegExp = /^(?:(?:docker\.io|ghcr\.io)\/)?fnndsc\/cube(?::([A-Za-z0-9_][A-Za-z0-9_.-]*))?(?:@sha256:[0-9a-f]+)?$/;

/** The port CUBE's API listens on in its container. */
const CUBE_PORT: number = 8000;

/** One `docker ps --format '{{json .}}'` row, its keys in lowerCamelCase. */
const dockerRowSchema = z.looseObject({ names: z.string(), image: z.string(), command: z.string().optional(), ports: z.string().optional() });

/** One `podman ps --format json` row, its keys in lowerCamelCase. */
const podmanRowSchema = z.looseObject({
  names: z.array(z.string()).nullish(),
  image: z.string(),
  command: z.array(z.string()).nullish(),
  ports: z.array(z.looseObject({ hostPort: z.number(), containerPort: z.number(), protocol: z.string().optional() })).nullish(),
});

/** One engine API `/containers/json` row, its keys in lowerCamelCase. */
const apiRowSchema = z.looseObject({
  names: z.array(z.string()).nullish(),
  image: z.string(),
  command: z.string().optional(),
  ports: z.array(z.looseObject({ privatePort: z.number(), publicPort: z.number().optional(), type: z.string().optional() })).nullish(),
});

/**
 * A key as lowerCamelCase: `Names` → `names`, `host_port` → `hostPort`, `PrivatePort` → `privatePort`.
 *
 * @param key - The key, as the engine spells it.
 * @returns The key in lowerCamelCase.
 */
function key_camel(key: string): string {
  const joined: string = key.replace(/_([a-z])/g, (_whole: string, letter: string): string => letter.toUpperCase());
  return `${joined.charAt(0).toLowerCase()}${joined.slice(1)}`;
}

/**
 * A parsed value with every object's keys in lowerCamelCase, as the engines'
 * own spellings are mapped at the boundary.
 *
 * @param value - The parsed JSON.
 * @returns The same value, its keys mapped.
 */
function keys_camel(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(keys_camel);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]: [string, unknown]): [string, unknown] => [key_camel(key), keys_camel(inner)]));
}

/**
 * Ports, each host port once (an engine says one for IPv4 and again for IPv6).
 *
 * @param ports - The ports, as read.
 * @returns The same, deduplicated.
 */
function ports_unique(ports: ReadonlyArray<PublishedPort>): PublishedPort[] {
  const seen: Map<number, PublishedPort> = new Map();
  for (const port of ports) if (!seen.has(port.hostPort)) seen.set(port.hostPort, port);
  return [...seen.values()];
}

/**
 * Docker's ports string (`0.0.0.0:8000->8000/tcp, [::]:8000->8000/tcp`).
 *
 * @param text - The string.
 * @returns The tcp ports it publishes; an exposed port not published, or a range, is left out.
 */
function dockerPorts_parse(text: string): PublishedPort[] {
  const ports: PublishedPort[] = [];
  for (const part of text.split(',')) {
    const match: RegExpExecArray | null = /:(\d+)->(\d+)\/tcp$/.exec(part.trim());
    if (match !== null) ports.push({ hostPort: Number(match[1]), containerPort: Number(match[2]) });
  }
  return ports_unique(ports);
}

/**
 * Rows of a listing, each read by its schema; a row that does not read is left out.
 *
 * @param rows - The rows, as parsed JSON.
 * @param read - Reads one row, or returns null.
 * @returns The containers.
 */
function rows_read(rows: ReadonlyArray<unknown>, read: (row: unknown) => EngineContainer | null): EngineContainer[] {
  return rows.map(read).filter((container: EngineContainer | null): container is EngineContainer => container !== null);
}

/**
 * JSON, or null when the text is not.
 *
 * @param text - The text.
 * @returns The value, or null.
 *
 * @example
 * ```ts
 * json_try('{"Version":"27.3.1"}'); // { Version: '27.3.1' }
 * json_try('not json');             // null
 * ```
 */
export function json_try(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * `docker ps --format '{{json .}}'`: one JSON object a line.
 *
 * @param text - What it printed.
 * @returns The containers; a line that does not read is left out.
 *
 * @example
 * ```ts
 * dockerPs_parse('{"Names":"chris","Image":"fnndsc/cube:6.11.0","Ports":"0.0.0.0:8000->8000/tcp"}');
 * // [{ name: 'chris', image: 'fnndsc/cube:6.11.0', command: '', ports: [{ hostPort: 8000, containerPort: 8000 }] }]
 * ```
 */
export function dockerPs_parse(text: string): EngineContainer[] {
  const lines: string[] = text.split('\n').map((line: string): string => line.trim()).filter((line: string): boolean => line !== '');
  return rows_read(lines.map(json_try), (row: unknown): EngineContainer | null => {
    const read = dockerRowSchema.safeParse(keys_camel(row));
    if (!read.success) return null;
    return { name: read.data.names.split(',').at(0) ?? '', image: read.data.image, command: read.data.command ?? '', ports: dockerPorts_parse(read.data.ports ?? '') };
  });
}

/**
 * `podman ps --format json`: one JSON array.
 *
 * @param text - What it printed.
 * @returns The containers; none when it is not an array.
 *
 * @example
 * ```ts
 * podmanPs_parse('[{"Names":["chris"],"Image":"docker.io/fnndsc/cube:6.11.0","Ports":[{"host_port":8000,"container_port":8000,"protocol":"tcp"}]}]');
 * ```
 */
export function podmanPs_parse(text: string): EngineContainer[] {
  const value: unknown = json_try(text.trim() === '' ? '[]' : text);
  if (!Array.isArray(value)) return [];
  return rows_read(value, (row: unknown): EngineContainer | null => {
    const read = podmanRowSchema.safeParse(keys_camel(row));
    if (!read.success) return null;
    const ports: PublishedPort[] = (read.data.ports ?? []).filter((port): boolean => (port.protocol ?? 'tcp') === 'tcp').map((port): PublishedPort => ({ hostPort: port.hostPort, containerPort: port.containerPort }));
    return { name: read.data.names?.at(0) ?? '', image: read.data.image, command: (read.data.command ?? []).join(' '), ports: ports_unique(ports) };
  });
}

/**
 * The engine API's `/containers/json`, as Docker and Podman answer it on their sockets.
 *
 * @param value - The parsed body.
 * @returns The containers; none when it is not an array.
 *
 * @example
 * ```ts
 * engineApi_parse([{ Names: ['/chris'], Image: 'fnndsc/cube:6.11.0', Command: 'uvicorn', Ports: [{ PrivatePort: 8000, PublicPort: 8000, Type: 'tcp' }] }]);
 * ```
 */
export function engineApi_parse(value: unknown): EngineContainer[] {
  if (!Array.isArray(value)) return [];
  return rows_read(value, (row: unknown): EngineContainer | null => {
    const read = apiRowSchema.safeParse(keys_camel(row));
    if (!read.success) return null;
    const ports: PublishedPort[] = [];
    for (const port of read.data.ports ?? []) if (port.publicPort !== undefined && (port.type ?? 'tcp') === 'tcp') ports.push({ hostPort: port.publicPort, containerPort: port.privatePort });
    return { name: (read.data.names?.at(0) ?? '').replace(/^\//, ''), image: read.data.image, command: read.data.command ?? '', ports: ports_unique(ports) };
  });
}

/**
 * The probe's whole answer: its header (`stratus-engine docker 27.3.1`, or
 * `stratus-engine none` after a `stratus-refused <engine> <why>` line for
 * each engine that would not list), then the engine's listing.
 *
 * @param stdout - What the probe printed.
 * @returns The engine, why none answered, and the containers.
 *
 * @example
 * ```ts
 * probeAnswer_parse('stratus-engine podman 5.2.0\n[]\n'); // { engine: { name: 'podman', version: '5.2.0' }, why: null, containers: [] }
 * ```
 */
export function probeAnswer_parse(stdout: string): ProbeAnswer {
  const lines: string[] = stdout.split('\n');
  const refused: string[] = [];
  for (let index: number = 0; index < lines.length; index += 1) {
    const words: string[] = (lines[index] ?? '').trim().split(/\s+/);
    if (words[0] === PROBE_REFUSED) refused.push(`${words[1] ?? 'engine'}: ${words.slice(2).join(' ') || 'could not list containers'}`);
    if (words[0] !== PROBE_ENGINE) continue;
    const name: string | undefined = words[1];
    if (name !== 'docker' && name !== 'podman') break;
    const listing: string = lines.slice(index + 1).join('\n');
    return { engine: { name, version: words[2] ?? null }, why: null, containers: name === 'docker' ? dockerPs_parse(listing) : podmanPs_parse(listing) };
  }
  return { engine: null, why: refused.length > 0 ? refused.join('; ') : 'no working docker or podman found there', containers: [] };
}

/**
 * The CUBEs among a host's containers: CUBE's image, running its API (its
 * workers run the same image under celery, and are not a CUBE of their own).
 *
 * @param containers - What runs.
 * @returns The CUBEs, each with the port its API is published on.
 *
 * @example
 * ```ts
 * cubes_find(containers); // [{ container: 'chris', image: 'fnndsc/cube:6.11.0', version: '6.11.0', port: 8000 }]
 * ```
 */
export function cubes_find(containers: ReadonlyArray<EngineContainer>): EngineCube[] {
  const cubes: EngineCube[] = [];
  for (const container of containers) {
    const match: RegExpExecArray | null = CUBE_IMAGE.exec(container.image);
    if (match === null || /\bcelery\b/.test(container.command)) continue;
    const api: PublishedPort | undefined = container.ports.find((port: PublishedPort): boolean => port.containerPort === CUBE_PORT) ?? container.ports.at(0);
    const tag: string | undefined = match.at(1);
    cubes.push({ container: container.name, image: container.image, version: tag ?? 'latest', port: api?.hostPort ?? null });
  }
  return cubes;
}
