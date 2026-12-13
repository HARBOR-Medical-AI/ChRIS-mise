/**
 * @file A host stratus did not build, kept on this host (docs/stratus.adoc,
 * "A host with Docker is any host"): a lab server, a workstation, or the
 * machine the session runs on, declared by `host new`. One folder per name
 * under `$XDG_STATE_HOME/stratus/hosts/`, beside the clusters, VMs and ChRIS
 * kept there, holding `state.json` (its record, and its spec: how the host is
 * reached) and the host keys ssh learned of it (`known_hosts`). No secret is
 * kept: an ssh key is named by its file, never read.
 *
 * Key components:
 * - HostSpec, DeclaredHost: how a host is reached, and a host as kept.
 * - HostStore: the hosts declared here.
 * - hostStore_beside: the store beside a foundation's.
 * - sshTarget_parse: a `<user>@<address>` word, checked.
 *
 * Typical usage:
 * ```ts
 * const hosts: HostStore = hostStore_beside(clusters.root);
 * hosts.host_declare('titan', { reach: 'ssh', user: 'rudolph', address: 'titan.example.org' });
 * ```
 *
 * Dependencies: the kept folders every stratus record lives in (`kept/specStore.ts`).
 *
 * @module
 */
import * as path from 'path';

import { z } from 'zod';

import { keptRecordSchema, SpecStore, type KeptRecord, type SpecCodec } from '../kept/specStore.js';

/**
 * How a host is reached, as `host new` declares it: never a secret.
 *
 * @example
 * ```ts
 * const spec: HostSpec = { reach: 'ssh', user: 'rudolph', address: 'titan.example.org', key: '~/.ssh/id_ed25519' };
 * ```
 */
export interface HostSpec {
  /** This machine, reached directly; or another, over ssh. */
  readonly reach: 'local' | 'ssh';
  /** The ssh user; absent for the local host. */
  readonly user?: string;
  /** The ssh address (a name or an IP); absent for the local host. */
  readonly address?: string;
  /** The ssh key's file, as named; absent, ssh chooses. */
  readonly key?: string;
}

/** What a host's spec must read as. */
const hostSpecSchema = z.object({
  reach: z.enum(['local', 'ssh']),
  user: z.string().optional(),
  address: z.string().optional(),
  key: z.string().optional(),
});

/**
 * A host as this stratus keeps it: its record's dates and its spec.
 *
 * @example
 * ```ts
 * const host: DeclaredHost = { name: 'titan', created, declared: created, spec: { reach: 'ssh', user: 'rudolph', address: 'titan.example.org' } };
 * ```
 */
export interface DeclaredHost {
  /** Its name, its folder's. */
  readonly name: string;
  /** When it was first declared. */
  readonly created: string;
  /** When its declaration last changed. */
  readonly declared: string;
  /** How it is reached. */
  readonly spec: HostSpec;
}

/** An ssh user: a POSIX login name. */
const SSH_USER: RegExp = /^[A-Za-z_][A-Za-z0-9_.-]{0,31}$/;

/** An ssh address: a host name, an IPv4 or a bare IPv6 address; never a word ssh would read as an option. */
const SSH_ADDRESS: RegExp = /^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/;

/** A host stands in no cloud region: its record's region is empty. */
const HOST_REGION: string = '';

/**
 * A `<user>@<address>` word, as `host new --ssh` takes it.
 *
 * @example
 * ```ts
 * const target: SshTarget = { user: 'rudolph', address: 'titan.example.org' };
 * ```
 */
export interface SshTarget {
  /** The user ssh logs in as. */
  readonly user: string;
  /** The address it reaches. */
  readonly address: string;
}

/**
 * Reads a `<user>@<address>` word.
 *
 * @param word - The word.
 * @returns The user and the address, or null when the word is not one.
 *
 * @example
 * ```ts
 * sshTarget_parse('rudolph@titan.example.org'); // { user: 'rudolph', address: 'titan.example.org' }
 * sshTarget_parse('-oProxyCommand=x');          // null
 * ```
 */
export function sshTarget_parse(word: string): SshTarget | null {
  const at: number = word.lastIndexOf('@');
  if (at <= 0) return null;
  const user: string = word.slice(0, at);
  const address: string = word.slice(at + 1);
  return SSH_USER.test(user) && SSH_ADDRESS.test(address) ? { user, address } : null;
}

/**
 * The spec as its document holds it: JSON, one object.
 *
 * @param _name - The host (the text does not repeat it).
 * @param spec - The spec.
 * @returns The text.
 */
function hostSpec_render(_name: string, spec: HostSpec): string {
  return `${JSON.stringify(spec)}\n`;
}

/**
 * The spec from its text.
 *
 * @param text - The text.
 * @returns The spec, or why it does not read.
 */
function hostSpec_parse(text: string): ReturnType<SpecCodec<HostSpec>['parse']> {
  try {
    const read = hostSpecSchema.safeParse(JSON.parse(text));
    return read.success ? { spec: read.data } : { error: 'not a host\'s spec' };
  } catch {
    return { error: 'not JSON' };
  }
}

/**
 * The hosts declared on this stratus host.
 *
 * @example
 * ```ts
 * const hosts: HostStore = new HostStore(path.join(stateRoot, 'hosts'));
 * ```
 */
export class HostStore extends SpecStore<HostSpec, KeptRecord> {
  /**
   * @param root - The folder the hosts live in.
   */
  constructor(root: string) {
    super(root, { noun: 'host', render: hostSpec_render, parse: hostSpec_parse }, keptRecordSchema);
  }

  /**
   * Declares a host: how it is reached, one write.
   *
   * @param name - The host.
   * @param spec - How it is reached.
   * @returns It, as kept.
   *
   * @example
   * ```ts
   * hosts.host_declare('laptop', { reach: 'local' });
   * ```
   */
  host_declare(name: string, spec: HostSpec): DeclaredHost {
    const record: KeptRecord = this.declare(name, spec, HOST_REGION);
    return { name, created: record.created, declared: record.declared ?? record.created, spec };
  }

  /**
   * One host, its record and its spec.
   *
   * @param name - The host.
   * @returns It, or null when none of that name is kept or it does not read.
   *
   * @example
   * ```ts
   * hosts.host_read('titan'); // { name: 'titan', spec: { reach: 'ssh', … }, … }
   * ```
   */
  host_read(name: string): DeclaredHost | null {
    try {
      const record: KeptRecord | null = this.record_read(name);
      const read = this.spec_read(name);
      if (record === null || read === null || !('spec' in read)) return null;
      return { name, created: record.created, declared: record.declared ?? record.created, spec: read.spec };
    } catch {
      // Deliberate absorption: a record that does not read is refused by its own store, never shown half.
      return null;
    }
  }

  /**
   * Every host that reads, by name.
   *
   * @returns The hosts, sorted by name.
   *
   * @example
   * ```ts
   * hosts.hosts_list(); // [{ name: 'laptop', … }, { name: 'titan', … }]
   * ```
   */
  hosts_list(): DeclaredHost[] {
    return this.names_list().map((name: string): DeclaredHost | null => this.host_read(name)).filter((host: DeclaredHost | null): host is DeclaredHost => host !== null);
  }

  /**
   * The file ssh keeps the host keys it learned of a host in.
   *
   * @param name - The host.
   * @returns The path, in its folder.
   *
   * @example
   * ```ts
   * hosts.knownHosts_derive('titan'); // '…/stratus/hosts/titan/known_hosts'
   * ```
   */
  knownHosts_derive(name: string): string {
    return path.join(this.folder_derive(name), 'known_hosts');
  }
}

/**
 * The host store beside a foundation's: `stratus/hosts` next to `stratus/clusters`.
 *
 * @param foundationRoot - The folder a foundation kind is kept in.
 * @returns The host store.
 *
 * @example
 * ```ts
 * const hosts: HostStore = hostStore_beside(clusters.root);
 * ```
 */
export function hostStore_beside(foundationRoot: string): HostStore {
  return new HostStore(path.join(path.dirname(foundationRoot), 'hosts'));
}
