/**
 * @file A network's spec (docs/stratus.adoc, D16): the address range a
 * `net new <name> --cidr` line declares, in words every cloud understands,
 * and the hosts its bastion admits (`--admit`). The subnet the VMs sit on is
 * the range's first /24; the gateway, the route, the security list and the
 * managed bastion are the driver's.
 *
 * `spec.yaml` is the record of the line, written by `net new`, never by hand.
 *
 * @module
 */
import * as yaml from 'js-yaml';

/** What a network is declared with. */
export interface NetSpec {
  /** The network's address range, IPv4 CIDR, /16 to /24. */
  cidr: string;
  /** The public addresses its bastion admits beside the host that builds it (`--admit`), IPv4 CIDR each; absent, none. */
  admit?: string[];
}

/** What a network is made of, in every cloud's words, as `net plan` says it before a plan is run. */
export const NET_RESOURCES: ReadonlyArray<string> = ['network (the address range)', 'internet gateway', 'route table (the default, routed to the gateway)', 'security list (the default: SSH only from inside the network)', 'subnet (public, the range\'s first /24)', 'bastion (the cloud\'s managed one, admitting this host and the hosts --admit names)'];

/** An IPv4 address with a prefix. */
const CIDR: RegExp = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/;

/** The widest and narrowest range a network may have: OCI's VCN allows /16 at widest, and the subnet is a /24 inside it. */
export const NET_PREFIX_RANGE: Readonly<{ widest: number; narrowest: number }> = { widest: 16, narrowest: 24 };

/**
 * An IPv4 address as a number.
 *
 * @param octets - Its four parts.
 * @returns The address.
 */
function octets_number(octets: ReadonlyArray<number>): number {
  return octets.reduce((sum: number, octet: number): number => sum * 256 + octet, 0);
}

/**
 * An address as dotted text.
 *
 * @param value - The address.
 * @returns `10.20.0.0`.
 */
function number_octets(value: number): string {
  return [24, 16, 8, 0].map((shift: number): number => Math.floor(value / 2 ** shift) % 256).join('.');
}

/**
 * Reads a range, refusing what a network cannot have.
 *
 * @param text - `10.20.0.0/16`.
 * @returns The range in its normal form, or why it is refused.
 */
export function cidr_read(text: string): { cidr: string } | { error: string } {
  const match: RegExpMatchArray | null = CIDR.exec(text.trim());
  if (match === null) return { error: `${text}: not an IPv4 range (10.20.0.0/16)` };
  const octets: number[] = match.slice(1, 5).map(Number);
  const prefix: number = Number(match[5]);
  if (octets.some((octet: number): boolean => octet > 255)) return { error: `${text}: not an IPv4 address` };
  if (prefix < NET_PREFIX_RANGE.widest || prefix > NET_PREFIX_RANGE.narrowest) return { error: `${text}: a network is /${NET_PREFIX_RANGE.widest} to /${NET_PREFIX_RANGE.narrowest}` };
  const address: number = octets_number(octets);
  const size: number = 2 ** (32 - prefix);
  if (address % size !== 0) return { error: `${text}: the address is not the range's first (${number_octets(address - (address % size))}/${prefix})` };
  return { cidr: `${number_octets(address)}/${prefix}` };
}

/**
 * The subnet the VMs sit on: the range's first /24.
 *
 * @param cidr - The network's range, read.
 * @returns `10.20.0.0/24`.
 */
export function subnet_derive(cidr: string): string {
  return `${cidr.split('/')[0]}/24`;
}

/**
 * The spec as `spec.yaml`.
 *
 * @param name - The network.
 * @param spec - Its spec.
 * @returns The file's text.
 */
export function netSpecYaml_render(name: string, spec: NetSpec): string {
  const admit: string[] = spec.admit ?? [];
  return `# The network ${name}, as \`net new\` declared it. Written by stratus; replay the script to change it.\n${yaml.dump({ cidr: spec.cidr, ...(admit.length > 0 ? { admit } : {}) })}`;
}

/**
 * Reads `spec.yaml`.
 *
 * @param text - The file's text.
 * @returns The spec, or why it does not read.
 */
export function netSpecYaml_parse(text: string): { spec: NetSpec } | { error: string } {
  let value: unknown;
  try {
    value = yaml.load(text);
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  if (value === null || typeof value !== 'object' || typeof (value as { cidr?: unknown }).cidr !== 'string') return { error: 'spec.yaml: no cidr' };
  const fields: Readonly<Record<string, unknown>> = value as Readonly<Record<string, unknown>>;
  const read = cidr_read(fields['cidr'] as string);
  if ('error' in read) return read;
  const admitValue: unknown = fields['admit'];
  if (admitValue === undefined || admitValue === null) return { spec: { cidr: read.cidr } };
  if (!Array.isArray(admitValue) || admitValue.some((one: unknown): boolean => typeof one !== 'string')) return { error: 'spec.yaml: admit is a list of addresses' };
  const admit = admit_read((admitValue as string[]).join(','));
  return 'error' in admit ? admit : { spec: { cidr: read.cidr, ...(admit.admit.length > 0 ? { admit: admit.admit } : {}) } };
}

/** The hosts a bastion admits, read. */
interface AdmitList {
  /** The ranges, normal form, sorted, without repeats. */
  admit: string[];
}

/** One range, read. */
interface RangeRead {
  /** The range in normal form. */
  cidr: string;
}

/** Why a value is refused, in the words the line refuses with. */
interface Refusal {
  /** Why. */
  error: string;
}

/**
 * Reads the hosts a bastion admits: public IPv4 addresses or ranges, comma separated. A bare address is a /32. The
 * whole internet (`/0`) and private ranges are refused: a bastion admits named hosts from outside, never everyone.
 *
 * @param text - `134.174.21.22,73.167.233.252/32`.
 * @returns The ranges in normal form, sorted and without repeats, or why one is refused.
 *
 * @example
 * admit_read('134.174.21.22'); // { admit: ['134.174.21.22/32'] }
 */
export function admit_read(text: string): AdmitList | Refusal {
  const admit: string[] = [];
  for (const word of text.split(',').map((one: string): string => one.trim()).filter((one: string): boolean => one !== '')) {
    const one = admitOne_read(word.includes('/') ? word : `${word}/32`);
    if ('error' in one) return one;
    if (!admit.includes(one.cidr)) admit.push(one.cidr);
  }
  return { admit: admit.sort() };
}

/** The private and reserved ranges a bastion never admits: they are not where a host reaches a cloud from. */
const PRIVATE_RANGES: ReadonlyArray<readonly [number, number]> = [[10, 8], [127, 8], [0, 8]];

/**
 * Reads one host range a bastion admits.
 *
 * @param text - `134.174.21.22/32`.
 * @returns The range in normal form, or why it is refused.
 */
function admitOne_read(text: string): RangeRead | Refusal {
  const match: RegExpMatchArray | null = CIDR.exec(text);
  if (match === null) return { error: `--admit ${text}: not an IPv4 address or range (134.174.21.22)` };
  const octets: number[] = match.slice(1, 5).map(Number);
  const prefix: number = Number(match[5]);
  if (octets.some((octet: number): boolean => octet > 255) || prefix > 32) return { error: `--admit ${text}: not an IPv4 address or range` };
  if (prefix < 16) return { error: `--admit ${text}: a bastion admits named hosts, /16 at widest` };
  const first: number = octets[0] ?? 0;
  const second: number = octets[1] ?? 0;
  const isPrivate: boolean = PRIVATE_RANGES.some(([octet]): boolean => octet === first) || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168);
  if (isPrivate) return { error: `--admit ${text}: a private address; a bastion admits the public address a host reaches the cloud from` };
  const address: number = octets_number(octets);
  const size: number = 2 ** (32 - prefix);
  return { cidr: `${number_octets(address - (address % size))}/${String(prefix)}` };
}

/**
 * The addresses a network's bastion admits: the host that builds it, then the spec's, without repeats.
 *
 * @param spec - The network's spec.
 * @param host - This host's public address, as a /32.
 * @returns The list.
 *
 * @example
 * admitted_derive({ cidr: '10.20.0.0/16', admit: ['73.167.233.252/32'] }, '134.174.21.22/32'); // ['134.174.21.22/32', '73.167.233.252/32']
 */
export function admitted_derive(spec: NetSpec, host: string): string[] {
  return [host, ...(spec.admit ?? []).filter((one: string): boolean => one !== host)];
}

/**
 * What changed between two specs, a line each.
 *
 * @param before - The spec kept.
 * @param after - The spec declared now.
 * @returns `cidr 10.20.0.0/16 → 10.30.0.0/16`, or nothing when they agree.
 */
export function netSpec_diff(before: NetSpec, after: NetSpec): string[] {
  const changes: string[] = before.cidr === after.cidr ? [] : [`cidr ${before.cidr} → ${after.cidr}`];
  const was: string = (before.admit ?? []).join(', ') || 'none';
  const now: string = (after.admit ?? []).join(', ') || 'none';
  if (was !== now) changes.push(`admit ${was} → ${now}`);
  return changes;
}
