/**
 * @file Each person's credentials for other backends, kept on this host
 * under their ChRIS identity.
 *
 * The ChRIS login is the only login (docs/stratus.adoc, D14). A ChRIS
 * identity is the master, and what it needs to act in another backend hangs
 * off it here: an OCI API key and its config, for `:stratus oci`, the
 * Red Hat service account its cluster builds ask for (`redhat/`), and the
 * SSH public key the cluster's nodes trust (`ssh/`). A
 * session porter starts for a person reads only that person's entry, so no
 * one reaches another's tenancy through the door. Nothing here is sent back
 * over the wire: the files are written on this host (an import run here, or
 * the account the person's own session asks for and keeps) and read by the
 * daemons porter starts here.
 *
 * @module
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { berthKey_compute } from '@fnndsc/calypso/berth';
import { home_expand } from '@fnndsc/fond';

import type { StratusCredentials } from './host/sessionHost.js';

/** The file a person's nodes' SSH public key is kept in, under their `ssh/` folder. */
export const SSH_KEY_FILE: string = 'nodes.pub';

/**
 * The name the key was kept under before {@link SSH_KEY_FILE}: read while it is the only one there. Renaming the
 * file to `nodes.pub` retires it; the fallback goes once no host keeps a key under it.
 */
export const SSH_KEY_FILE_EARLIER: string = 'id_ed25519.pub';

/** One OCI profile, as `~/.oci/config` holds it. */
export interface OciProfile {
  user: string;
  fingerprint: string;
  tenancy: string;
  region: string;
  keyFile: string;
}

/**
 * Reads one profile out of an OCI config file.
 *
 * @param text - The file.
 * @param profile - The profile's name.
 * @returns The profile, or why it is not usable.
 */
export function ociProfile_read(text: string, profile: string = 'DEFAULT'): OciProfile | { error: string } {
  const values: Map<string, string> = new Map();
  let inProfile: boolean = false;
  for (const raw of text.split('\n')) {
    const line: string = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const section: RegExpMatchArray | null = line.match(/^\[(.+)\]$/);
    if (section !== null) { inProfile = section[1] === profile; continue; }
    if (!inProfile) continue;
    const equals: number = line.indexOf('=');
    if (equals > 0) values.set(line.slice(0, equals).trim(), line.slice(equals + 1).trim());
  }
  const missing: string[] = ['user', 'fingerprint', 'tenancy', 'region', 'key_file'].filter((name: string): boolean => !values.has(name));
  if (missing.length > 0) return { error: `profile ${profile} lacks ${missing.join(', ')}` };
  if (values.has('pass_phrase')) return { error: `profile ${profile}'s key has a passphrase; asking for one is not built yet` };
  return {
    user: values.get('user') as string,
    fingerprint: values.get('fingerprint') as string,
    tenancy: values.get('tenancy') as string,
    region: values.get('region') as string,
    keyFile: values.get('key_file') as string,
  };
}

/** Each person's credentials, under porter's state directory. */
export class CredentialStore {
  constructor(private readonly stateDir: string) {}

  /**
   * The folder one person's credentials for one backend live in.
   *
   * @param identity - The person's ChRIS identity (`<user>@<cube url>`).
   * @param backend - The backend (`oci`).
   * @returns The folder; not necessarily there.
   */
  folder_derive(identity: string, backend: string): string {
    return join(this.stateDir, 'creds', berthKey_compute(identity), backend);
  }

  /**
   * The OCI config a person's stratus session starts on, when one is kept.
   *
   * @param identity - The person's ChRIS identity.
   * @returns Its path, or null when this person has none.
   */
  ociConfig_find(identity: string): string | null {
    const path: string = join(this.folder_derive(identity, 'oci'), 'config');
    return existsSync(path) ? path : null;
  }

  /**
   * Where a person's Red Hat service account is kept, there or not yet: their stratus session is started on it, a
   * build asks for it when the file is missing and keeps the answer here (folder 700, file 600), and every later
   * session of theirs finds it. Never porter's own `~/.config/ocm`, which would hand one account to everyone.
   *
   * @param identity - The person's ChRIS identity.
   * @returns The file's path.
   *
   * @example
   * ```ts
   * new CredentialStore('/var/lib/porter').redhatAccount_derive('rudolph@https://cube.example.org/api/v1/');
   * // '/var/lib/porter/creds/<key>/redhat/service-account.env'
   * ```
   */
  redhatAccount_derive(identity: string): string {
    return join(this.folder_derive(identity, 'redhat'), 'service-account.env');
  }

  /**
   * Where a person's SSH public key is kept, there or not yet: their stratus session is started on it, and a
   * cluster's nodes trust it. The file is `ssh/nodes.pub`, named for what it is for and not for a key type, since a
   * FIPS cluster takes RSA or ECDSA keys only. A key filed under the earlier name, `ssh/id_ed25519.pub`, is still
   * read while no `nodes.pub` stands beside it ({@link SSH_KEY_FILE_EARLIER}). A build's preflight names this path
   * when the file is missing; the operator puts there the public key (one line) the person chose. Never porter's own
   * `~/.ssh`, which would hand one key to everyone.
   *
   * @param identity - The person's ChRIS identity.
   * @returns The file's path.
   *
   * @example
   * ```ts
   * new CredentialStore('/var/lib/porter').sshKey_derive('rudolph@https://cube.example.org/api/v1/');
   * // '/var/lib/porter/creds/<key>/ssh/nodes.pub'
   * ```
   */
  sshKey_derive(identity: string): string {
    const folder: string = this.folder_derive(identity, 'ssh');
    const named: string = join(folder, SSH_KEY_FILE);
    const earlier: string = join(folder, SSH_KEY_FILE_EARLIER);
    return !existsSync(named) && existsSync(earlier) ? earlier : named;
  }

  /**
   * The credential files a person's stratus session starts on.
   *
   * @param identity - The person's ChRIS identity.
   * @returns Their OCI config, Red Hat account and SSH public key, or null when no OCI config is filed for them.
   *
   * @example
   * ```ts
   * const filed: StratusCredentials | null = creds.stratusCreds_find(owner);
   * if (filed !== null) host.stratus_begin(stratusIdentity_derive(owner), filed, false, false);
   * ```
   */
  stratusCreds_find(identity: string): StratusCredentials | null {
    const ociConfig: string | null = this.ociConfig_find(identity);
    return ociConfig === null ? null : { ociConfig, redhatAccount: this.redhatAccount_derive(identity), sshKey: this.sshKey_derive(identity) };
  }

  /**
   * Files a person's existing OCI key under their ChRIS identity: the key
   * copied in, and a config naming the copy. Run on this host, by its
   * operator; never over the wire.
   *
   * @param identity - The person's ChRIS identity.
   * @param configPath - The OCI config to take the profile from.
   * @param profile - Which profile.
   * @returns What was kept, or why nothing was.
   */
  oci_import(identity: string, configPath: string, profile: string = 'DEFAULT'): { config: string; user: string; tenancy: string } | { error: string } {
    const source: string = credsPath_resolve(configPath);
    if (!existsSync(source)) return { error: `${source}: no such file` };
    const read: OciProfile | { error: string } = ociProfile_read(readFileSync(source, 'utf-8'), profile);
    if ('error' in read) return read;
    const keySource: string = credsPath_resolve(read.keyFile);
    if (!existsSync(keySource)) return { error: `${keySource}: the profile's key is not there` };
    const folder: string = this.folder_derive(identity, 'oci');
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    chmodSync(folder, 0o700);
    const key: string = join(folder, 'key.pem');
    copyFileSync(keySource, key);
    chmodSync(key, 0o600);
    const config: string = join(folder, 'config');
    writeFileSync(config, `[DEFAULT]\nuser=${read.user}\nfingerprint=${read.fingerprint}\ntenancy=${read.tenancy}\nregion=${read.region}\nkey_file=${key}\n`, { encoding: 'utf-8', mode: 0o600 });
    chmodSync(config, 0o600);
    return { config, user: read.user, tenancy: read.tenancy };
  }
}

/**
 * A path from an OCI config or the operator's line, absolute: its `~` the
 * home folder (fond's one rule), and a relative path taken from porter's
 * working folder, since the copy is filed under another folder.
 *
 * @param path - A path.
 * @returns It, absolute.
 *
 * @example
 * ```ts
 * credsPath_resolve('~/.oci/config'); // '/home/porter/.oci/config'
 * ```
 */
export function credsPath_resolve(path: string): string {
  return resolve(home_expand(path));
}
