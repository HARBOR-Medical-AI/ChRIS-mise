/**
 * @file Points a ChRIS's public name at the machine or cluster it stands on,
 * where the name's zone is kept: asked first, through the registrar's API when
 * this host holds its token, else said for the operator to do by hand
 * (docs/stratus.adoc, D16 and D20).
 *
 * Key components:
 * - `dns_point`: the name's record, read, asked about and changed.
 *
 * Typical usage:
 * ```ts
 * const pointed = await dns_point(context, 'hub.example.org', '192.0.2.7');
 * ```
 *
 * Dependencies: the registrar, public DNS as the session reads it, brasa's question.
 */
import { repl_confirm } from '@fnndsc/brasa/core';

import { host_split, point_plan, pointPlan_words, POINT_TTL, type Registrar } from './registrar.js';

/**
 * What pointing a name reads of the session.
 *
 * @example
 * ```ts
 * const reach: NameReach = { resolve, nameservers_get, registrar: goDaddy_make() };
 * ```
 */
export interface NameReach {
  /** A host's addresses, as public DNS gives them. */
  readonly resolve: (host: string) => Promise<string[]>;
  /** A zone's name servers, as public DNS gives them. */
  readonly nameservers_get: (zone: string) => Promise<string[]>;
  /** The registrar whose API this host holds a token for, or null. */
  readonly registrar: Registrar | null;
}

/**
 * Whether a session can change names at a registrar.
 *
 * @param context - The session, which may lack any of it.
 * @returns True when it reads public DNS and holds a registrar's token.
 *
 * @example
 * ```ts
 * if (nameReach_is(context)) await dns_point(context, host, address);
 * ```
 */
export function nameReach_is(context: Partial<NameReach>): context is NameReach {
  return context.resolve !== undefined && context.nameservers_get !== undefined && (context.registrar ?? null) !== null;
}

/**
 * What came of pointing a name.
 *
 * @example
 * ```ts
 * const pointed: NamePointed = { line: 'hub.example.org points at 192.0.2.7 at GoDaddy', registrar: 'GoDaddy' };
 * ```
 */
export interface NamePointed {
  /** What was done, in a line. */
  readonly line: string;
  /** The registrar that holds the record now; absent when none was read or changed. */
  readonly registrar?: string;
}

/**
 * Points a host at an address where its zone is kept, asking first: at
 * the registrar, when this host holds its token and the zone's name servers
 * are its; otherwise says what to change by hand. The deploy waits for
 * public DNS either way.
 *
 * @param context - Public DNS and the registrar.
 * @param host - The name.
 * @param address - The VM's address, or the cluster's.
 * @returns What was done, or why it failed.
 *
 * @example
 * ```ts
 * const pointed = await dns_point(context, 'hub.example.org', '192.0.2.7');
 * ```
 */
export async function dns_point(context: NameReach, host: string, address: string): Promise<NamePointed | { /** Why it failed. */ error: string }> {
  if ((await context.resolve(host)).includes(address)) return { line: `${host} already resolves to ${address}` };
  const { zone, name } = host_split(host);
  const servers: string[] = await context.nameservers_get(zone);
  const registrar: Registrar | null = context.registrar !== null && context.registrar.serves(servers) ? context.registrar : null;
  if (registrar === null) return { line: `${host} does not resolve to ${address}: point it there at the DNS host for ${zone} (name servers ${servers.join(', ') || 'unknown'}); the deploy waits for public DNS` };
  try {
    const plan = point_plan(await registrar.records_list(zone, name), address);
    if (plan.remove.length === 0 && !plan.create) return { line: `${host} points at ${address} at ${registrar.id}; public DNS has not caught up yet`, registrar: registrar.id };
    const yes: boolean = await repl_confirm(`chris deploy: at ${registrar.id}, in ${zone}: ${pointPlan_words(plan, name, address)}? [y/N]`);
    if (!yes) return { line: `${zone} at ${registrar.id} not changed; the deploy waits until public DNS resolves ${host} to ${address}` };
    for (const record of plan.remove) await registrar.record_delete(zone, record.id);
    if (plan.create) await registrar.record_create(zone, { name, type: 'A', data: address, ttl: POINT_TTL });
    const longest: number = Math.max(0, ...plan.remove.map((record): number => record.ttl));
    return { line: `${host} points at ${address} at ${registrar.id}${longest > 0 ? ` (resolvers may keep the old answer up to ${longest} s)` : ''}`, registrar: registrar.id };
  } catch (error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
