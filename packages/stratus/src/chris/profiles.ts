/**
 * @file ChRIS profiles (docs/stratus.adoc, D16): what a `chris deploy
 * --profile` names, as data. A profile is the all-in-one CUBE, never a half
 * one: it always has a compute (pfcon, in-network, running plugins through
 * the host's Docker). It names its services and its floor; a target below
 * the floor is refused and told by how much. No profile carries the ChRIS
 * UI: the UI is porter and ARGUS, which `chris deploy --porter` adds beside
 * any profile.
 *
 * @module
 */

import { CHRIS_PROFILE_OFFERS, type ChrisProfileFloor, type ChrisProfileOffer } from '@fnndsc/menu';

import type { BerthLimits } from '../vm/state.js';

/** The images a profile runs, pinned. */
export const CHRIS_IMAGES = {
  cube: 'ghcr.io/fnndsc/cube:6.12.0',
  // pfcon 6 with CUBE 6.12: pfcon 6 renamed its jobs API, which CUBE 6.11 still called and 6.12 calls.
  pfcon: 'ghcr.io/fnndsc/pfcon:6.0.7',
  // What pfcon 6 runs each data operation of an in-network job in (copy, upload, delete): pfcon's own version.
  pfconOpJob: 'ghcr.io/fnndsc/pfconopjob:6.0.7',
  postgres: 'docker.io/library/postgres:17',
  // The broker and CUBE's shared cache, two servers of one image: the version CUBE 6.12's compose runs.
  dragonfly: 'docker.dragonflydb.io/dragonflydb/dragonfly:v2.0.2',
  nats: 'docker.io/library/nats:2.10.20-alpine3.20',
  caddy: 'docker.io/library/caddy:2.10',
  alpine: 'docker.io/library/alpine:3.22',
  // The full image, not slim: calypso's node-pty builds from source on Linux.
  node: 'docker.io/library/node:24.11.1-bookworm',
} as const;

/** The npm dist-tag a deploy with `--porter` installs porter from: the latest published, with the chell, calypso and ARGUS it brings. */
export const PORTER_DIST_TAG: string = 'latest';

/** What one berth may use when the deploy names none: the berth launcher's own defaults. */
export const BERTH_LIMITS_DEFAULT: BerthLimits = { cpus: 1, memoryGib: 2 };

/** A profile: its services and the least it runs on. */
export interface ChrisProfile {
  readonly name: string;
  readonly summary: string;
  /** The compose services it runs. */
  readonly services: ReadonlyArray<string>;
  /** The least a target has: vCPUs, GiB of memory, GB of data. */
  readonly floor: ChrisProfileFloor;
}

/** The compose services each deployed profile runs. */
const PROFILE_SERVICES: Readonly<Record<string, ReadonlyArray<string>>> = {
  minimal: ['db', 'dragonfly', 'cache', 'nats', 'files-fix', 'migrate', 'chris', 'worker-mains', 'worker-register', 'worker-heavy', 'worker-background', 'worker-periodic', 'scheduler', 'pfcon', 'caddy'],
};

/**
 * The profiles the engine deploys, by name: the menu's built offers with their services. What each is and its floor are the menu's, the one source the screens list them from.
 *
 * @returns The deployable profiles.
 */
function profiles_build(): Record<string, ChrisProfile> {
  const profiles: Record<string, ChrisProfile> = {};
  for (const offer of CHRIS_PROFILE_OFFERS) {
    const services: ReadonlyArray<string> | undefined = PROFILE_SERVICES[offer.name];
    if (!offer.built || offer.floor === null || services === undefined) continue;
    profiles[offer.name] = { name: offer.name, summary: offer.summary, services, floor: offer.floor };
  }
  return profiles;
}

/** The profiles, by name. */
export const CHRIS_PROFILES: Readonly<Record<string, ChrisProfile>> = profiles_build();

/** The profiles a cluster's deploy takes, by name: the menu's offers for a cluster. */
export const CLUSTER_PROFILES: ReadonlyArray<string> = CHRIS_PROFILE_OFFERS.filter((offer: ChrisProfileOffer): boolean => offer.onCluster).map((offer: ChrisProfileOffer): string => offer.name);

/**
 * Whether a profile puts up the PACS side: Orthanc, PFDCM and oxidicom.
 *
 * @param profile - The profile's name.
 * @returns True when it does.
 *
 * @example
 * profilePacs_is('complete'); // true
 */
export function profilePacs_is(profile: string): boolean {
  return CHRIS_PROFILE_OFFERS.some((offer: ChrisProfileOffer): boolean => offer.name === profile && offer.pacs);
}

/**
 * Why a target is below a profile's floor, a line each.
 *
 * @param profile - The profile.
 * @param target - The target's vCPUs, memory and data.
 * @returns The shortfalls, empty when it fits.
 */
export function floor_short(profile: ChrisProfile, target: { vcpu: number; memory: number; data: number }): string[] {
  const short: string[] = [];
  if (target.vcpu < profile.floor.vcpu) short.push(`${target.vcpu} vCPU, ${profile.floor.vcpu - target.vcpu} short of ${profile.floor.vcpu}`);
  if (target.memory < profile.floor.memory) short.push(`${target.memory} GiB, ${profile.floor.memory - target.memory} short of ${profile.floor.memory}`);
  if (target.data < profile.floor.data) short.push(`data ${target.data} GB, ${profile.floor.data - target.data} short of ${profile.floor.data}`);
  return short;
}
