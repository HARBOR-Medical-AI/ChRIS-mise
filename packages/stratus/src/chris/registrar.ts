/**
 * @file Where a ChRIS's name is kept, when it is not in the tenancy
 * (docs/stratus.adoc, D16): the registrar's records, read and written
 * through its API, so pointing the name at the VM is part of the deploy,
 * asked first, never a page clicked by hand. GoDaddy's Domains v3 API with a
 * Personal Access Token (`domains.dns:update`, `domains.domain:read`) kept
 * on this host in `~/.config/stratus/godaddy`, mode 600, one line.
 *
 * Key components:
 * - `goDaddy_make`: GoDaddy's records, when this host holds its token.
 * - `host_split`, `point_plan`, `pointPlan_words`: a name's zone, and what pointing it changes.
 *
 * Typical usage:
 * ```ts
 * const plan = point_plan(await registrar.records_list('example.org', 'hub'), '192.0.2.7');
 * ```
 *
 * Dependencies: `@fnndsc/fond` (the token's folder), `zod` (GoDaddy's answers).
 *
 * @module
 */
import * as fs from 'fs';
import * as path from 'path';

import { xdgDir_resolve } from '@fnndsc/fond';
import { elements_read } from '@fnndsc/menu';
import { z } from 'zod';

import { json_read } from '../read.js';

/** One DNS record as GoDaddy lists it. */
const godaddyRecordSchema = z.looseObject({ recordId: z.string(), type: z.string(), name: z.string(), data: z.string(), ttl: z.number() });

/** GoDaddy's answer to a records listing: its items, each read on its own. */
const godaddyRecordsSchema = z.looseObject({ items: z.array(z.unknown()).optional() });

/** A record's name alone, to tell whether one that does not read could be the name asked for. */
const godaddyNamedSchema = z.looseObject({ name: z.string() });

/**
 * Whether a listed record could be the name's: it names it, or names nothing readable.
 *
 * @param item - The listed record.
 * @param name - The name asked for.
 * @returns False only for a record that surely names another.
 */
function recordName_couldBe(item: unknown, name: string): boolean {
  const named = godaddyNamedSchema.safeParse(item);
  return !named.success || name_same(named.data.name, name);
}

/**
 * Whether two names in a zone are one: DNS names are the same in any case.
 *
 * @param one - A name.
 * @param other - Another.
 * @returns True when they are one name.
 * @example
 * name_same('CUBE', 'cube'); // true
 */
function name_same(one: string, other: string): boolean {
  return one.toLowerCase() === other.toLowerCase();
}

/** A record at the registrar. */
export interface RegistrarRecord {
  readonly id: string;
  readonly type: string;
  /** Its name in the zone (`cube`, `@`). */
  readonly name: string;
  readonly data: string;
  readonly ttl: number;
}

/** A registrar's records, by zone. */
export interface Registrar {
  /** Its name, for the question (`GoDaddy`). */
  readonly id: string;
  /** Whether a zone's name servers are this registrar's. */
  serves(nameservers: ReadonlyArray<string>): boolean;
  records_list(zone: string, name: string): Promise<RegistrarRecord[]>;
  record_delete(zone: string, id: string): Promise<void>;
  record_create(zone: string, record: { name: string; type: string; data: string; ttl: number }): Promise<void>;
}

/** What pointing a name at an address changes. */
export interface PointPlan {
  /** The records in the way: a CNAME, or an A to another address. */
  readonly remove: ReadonlyArray<RegistrarRecord>;
  /** Whether an A record to the address is to be made. */
  readonly create: boolean;
}

/** The TTL a pointed name gets: ten minutes, so a rebuild elsewhere moves quickly. */
export const POINT_TTL: number = 600;

/**
 * A host's zone and its name in it: the last two labels are the zone.
 *
 * @param host - `cube.chrisproject.org`.
 * @returns `{ zone: 'chrisproject.org', name: 'cube' }`; the zone's own name is `@`.
 */
export function host_split(host: string): { zone: string; name: string } {
  const labels: string[] = host.split('.');
  const zone: string = labels.slice(-2).join('.');
  const name: string = labels.slice(0, -2).join('.');
  return { zone, name: name === '' ? '@' : name };
}

/**
 * What it takes to point a name at an address.
 *
 * @param records - The name's records now.
 * @param address - The address.
 * @returns What goes and whether an A record is made.
 */
export function point_plan(records: ReadonlyArray<RegistrarRecord>, address: string): PointPlan {
  const remove: RegistrarRecord[] = records.filter((record: RegistrarRecord): boolean => record.type === 'CNAME' || (record.type === 'A' && record.data !== address) || record.type === 'AAAA');
  const create: boolean = !records.some((record: RegistrarRecord): boolean => record.type === 'A' && record.data === address);
  return { remove, create };
}

/**
 * A plan in words, for the question.
 *
 * @param plan - The plan.
 * @param name - The name in the zone.
 * @param address - The address.
 * @returns `remove CNAME cube → router-default…, add A cube → 129.80.133.219 (TTL 600)`.
 */
export function pointPlan_words(plan: PointPlan, name: string, address: string): string {
  const words: string[] = plan.remove.map((record: RegistrarRecord): string => `remove ${record.type} ${record.name} → ${record.data}`);
  if (plan.create) words.push(`add A ${name} → ${address} (TTL ${POINT_TTL})`);
  return words.join(', ');
}

/**
 * Where the GoDaddy token is kept.
 *
 * @param env - The environment.
 * @returns `$XDG_CONFIG_HOME/stratus/godaddy`, or under `~/.config`.
 */
export function goDaddyToken_path(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(xdgDir_resolve('config', env), 'stratus', 'godaddy');
}

/**
 * GoDaddy, when its token is kept on this host.
 *
 * @param tokenFile - The token's file.
 * @param fetcher - The fetch to ask with.
 * @returns The registrar, or null when there is no token.
 */
export function goDaddy_make(tokenFile: string = goDaddyToken_path(), fetcher: typeof fetch = fetch): Registrar | null {
  if (!fs.existsSync(tokenFile)) return null;
  const base: string = 'https://api.godaddy.com/v3/domains/zones';
  const ask = async (method: string, url: string, body?: unknown): Promise<Response> => {
    const token: string = fs.readFileSync(tokenFile, 'utf-8').trim();
    const response: Response = await fetcher(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`GoDaddy ${method} ${url.slice(base.length)}: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
    return response;
  };
  return {
    id: 'GoDaddy',
    serves: (nameservers: ReadonlyArray<string>): boolean => nameservers.length > 0 && nameservers.every((server: string): boolean => /\.domaincontrol\.com\.?$/i.test(server)),
    async records_list(zone: string, name: string): Promise<RegistrarRecord[]> {
      const answer = json_read(await (await ask('GET', `${base}/${encodeURIComponent(zone)}/dns-records?name=${encodeURIComponent(name)}&pageSize=100`)).text(), godaddyRecordsSchema, `GoDaddy records of ${name}.${zone}`);
      const items: unknown[] = answer.items ?? [];
      // A record that does not read is left out only when it is surely another name's: one that could be this name's is refused, before anything is changed.
      const unread: number = items.findIndex((item: unknown): boolean => !godaddyRecordSchema.safeParse(item).success && recordName_couldBe(item, name));
      if (unread >= 0) throw new Error(`GoDaddy records of ${name}.${zone}: record #${String(unread + 1)} cannot be read and may be this name's, so nothing was changed`);
      return elements_read(items, godaddyRecordSchema).kept.filter((item): boolean => name_same(item.name, name)).map((item): RegistrarRecord => ({ id: item.recordId, type: item.type, name: item.name, data: item.data, ttl: item.ttl }));
    },
    async record_delete(zone: string, id: string): Promise<void> {
      await ask('DELETE', `${base}/${encodeURIComponent(zone)}/dns-records/${encodeURIComponent(id)}`);
    },
    async record_create(zone: string, record: { name: string; type: string; data: string; ttl: number }): Promise<void> {
      await ask('POST', `${base}/${encodeURIComponent(zone)}/dns-records`, record);
    },
  };
}
