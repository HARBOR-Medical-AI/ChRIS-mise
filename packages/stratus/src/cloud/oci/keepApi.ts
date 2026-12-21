/**
 * @file What the tenancy keeps for stratus (docs/stratus.adoc, D16): one
 * vault in the tenancy's root compartment, `mise`, with one software key, and
 * a secret per thing stratus built that has secrets of its own (a VM's SSH
 * key, its ChRIS's passwords). The tenancy is the truth about what stratus
 * built, and a host's records only a cache of it: any session, on any host,
 * that holds the tenancy's credentials reads the same secrets back. The vault
 * is made on the first write and kept; a secret dropped is scheduled for
 * deletion, and one written again while scheduled is brought back.
 *
 * The wire only; the builder decides what to keep. Only this folder imports `oci-*`.
 *
 * @module
 */
import * as common from 'oci-common';
import * as keymanagement from 'oci-keymanagement';
import * as secrets from 'oci-secrets';
import * as vault from 'oci-vault';
import { KeepFault, errorStatus_describe } from '../keepFault.js';
import { notFound } from './errors.js';
import { pages_drain } from './pages.js';

/** The vault's and its key's display name. */
export const KEEP_VAULT: string = 'mise';

/** The freeform tag the vault and every secret carry, so a reader of the tenancy sees whose they are. */
const KEEP_TAGS: Record<string, string> = { 'mise-keep': 'stratus' };

/** How long a dropped secret waits before the cloud deletes it: the cloud's shortest. */
const DROP_DAYS: number = 1;

/**
 * The versions a secret keeps: the cloud holds thirty at most and refuses a
 * write beyond (HTTP 400 LimitExceeded), so before each write the older
 * ones are scheduled for deletion, keeping the newest few to read back.
 */
export const KEEP_VERSIONS: number = 5;

/** The calls, in one region. */
export interface OciKeepApi {
  /** A secret's content, or null when the vault or the secret is not there (or the secret is scheduled for deletion). */
  secret_read(name: string): Promise<string | null>;
  /** Writes a secret's content: a new version of one there when its content differs (brought back first when scheduled for deletion), else a new secret; the vault and its key made first when missing. One there that cannot be read is left as it is, and the write fails. */
  secret_write(name: string, content: string, log: (line: string) => void): Promise<void>;
  /** Schedules a secret's deletion; one not there is no error. Answers whether it was there. */
  secret_drop(name: string): Promise<boolean>;
}

/** How the calls authenticate, and where. */
export interface OciKeepApiOptions {
  readonly configFile?: string;
  readonly profile?: string;
  readonly region: string;
  /** How a wait is made; a check hands in one that does not wait. */
  readonly pause?: (ms: number) => Promise<void>;
}

/** Base64 as the cloud writes it: the alphabet, padded to a multiple of four. */
const BASE64: RegExp = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/**
 * A secret's content out of the bundle the cloud answers.
 *
 * @param bundle - The answer to a bundle read.
 * @returns The content as text (empty for an empty secret), or undefined
 *   when the bundle carries none.
 * @throws {KeepFault} When the content is not base64: decoded leniently it
 *   would be some other text, and compared as if it were the secret's.
 */
function content_decode(bundle: secrets.responses.GetSecretBundleByNameResponse): string | undefined {
  const content: unknown = (bundle.secretBundle.secretBundleContent as { content?: unknown } | undefined)?.content;
  if (content === undefined) return undefined;
  if (typeof content !== 'string' || !BASE64.test(content)) throw new KeepFault('the cloud answered content that is not base64');
  return Buffer.from(content, 'base64').toString('utf-8');
}

/** How many times a write looks again and tries again before it gives up. */
const WRITE_TRIES: number = 5;

/** The statuses that say another writer changed the secret since it was read. */
const HTTP_CONFLICTS: ReadonlyArray<number> = [409, 412];

/** Waits a while. */
const pause_default = (ms: number): Promise<void> => new Promise((resolve): void => { setTimeout(resolve, ms); });

/** What the keep's calls run over: its clients, the tenancy's root and how a wait is made, each read once when the calls are made. */
interface KeepWire {
  /** The credential, for the vault's key management client made at the vault's endpoint. */
  readonly provider: common.ConfigFileAuthenticationDetailsProvider;
  readonly vaults: keymanagement.KmsVaultClient;
  readonly secretsOf: vault.VaultsClient;
  readonly bundles: secrets.SecretsClient;
  /** The tenancy's root compartment, where the vault lives. */
  readonly root: string;
  /** How a wait is made. */
  readonly pause_wait: (ms: number) => Promise<void>;
}

/**
 * The vault, active, or null; one still being made is waited on.
 *
 * @param wire - The keep's clients.
 * @returns The vault.
 */
async function vault_find(wire: KeepWire): Promise<keymanagement.models.VaultSummary | null> {
  const { vaults, root, pause_wait } = wire;
  for (let tries: number = 0; tries < 60; tries += 1) {
    const found: keymanagement.models.VaultSummary[] = (await pages_drain((page: string | undefined) => vaults.listVaults({ compartmentId: root, page })))
      .filter((one): boolean => one.displayName === KEEP_VAULT && (one.lifecycleState === 'ACTIVE' || one.lifecycleState === 'CREATING'));
    const active: keymanagement.models.VaultSummary | undefined = found.find((one): boolean => one.lifecycleState === 'ACTIVE');
    if (active !== undefined) return active;
    if (found.length === 0) return null;
    await pause_wait(5000);
  }
  throw new Error(`the vault ${KEEP_VAULT} is still being made after five minutes`);
}

/**
 * The vault's key management, at the vault's own endpoint.
 *
 * @param wire - The keep's clients.
 * @param found - The vault.
 * @returns The client.
 */
function keysClient_make(wire: KeepWire, found: keymanagement.models.VaultSummary): keymanagement.KmsManagementClient {
  const client: keymanagement.KmsManagementClient = new keymanagement.KmsManagementClient({ authenticationDetailsProvider: wire.provider });
  client.endpoint = found.managementEndpoint;
  return client;
}

/**
 * The vault's key, enabled, made when missing and waited on.
 *
 * @param wire - The keep's clients.
 * @param found - The vault.
 * @param log - Where what is made is said.
 * @returns The key's id.
 */
async function key_ensure(wire: KeepWire, found: keymanagement.models.VaultSummary, log: (line: string) => void): Promise<string> {
  const { root, pause_wait } = wire;
  const keys: keymanagement.KmsManagementClient = keysClient_make(wire, found);
  for (let tries: number = 0; tries < 60; tries += 1) {
    const all: keymanagement.models.KeySummary[] = (await pages_drain((page: string | undefined) => keys.listKeys({ compartmentId: root, page }))).filter((one): boolean => one.displayName === KEEP_VAULT);
    const enabled: keymanagement.models.KeySummary | undefined = all.find((one): boolean => one.lifecycleState === 'ENABLED');
    if (enabled !== undefined) return enabled.id;
    if (!all.some((one): boolean => one.lifecycleState === 'CREATING' || one.lifecycleState === 'ENABLING')) {
      log(`the vault ${KEEP_VAULT}: making its key`);
      await keys.createKey({ createKeyDetails: { compartmentId: root, displayName: KEEP_VAULT, freeformTags: KEEP_TAGS, keyShape: { algorithm: keymanagement.models.KeyShape.Algorithm.Aes, length: 32 }, protectionMode: keymanagement.models.CreateKeyDetails.ProtectionMode.Software } });
    }
    await pause_wait(5000);
  }
  throw new Error(`the vault ${KEEP_VAULT}'s key is still being made after five minutes`);
}

/**
 * The vault, made when missing.
 *
 * @param wire - The keep's clients.
 * @param log - Where what is made is said.
 * @returns The vault.
 */
async function vault_ensure(wire: KeepWire, log: (line: string) => void): Promise<keymanagement.models.VaultSummary> {
  const { vaults, root } = wire;
  const found: keymanagement.models.VaultSummary | null = await vault_find(wire);
  if (found !== null) return found;
  log(`the tenancy has no vault ${KEEP_VAULT} in this region: making one (a free virtual vault, made once and kept)`);
  await vaults.createVault({ createVaultDetails: { compartmentId: root, displayName: KEEP_VAULT, freeformTags: KEEP_TAGS, vaultType: keymanagement.models.CreateVaultDetails.VaultType.Default } });
  const made: keymanagement.models.VaultSummary | null = await vault_find(wire);
  if (made === null) throw new Error(`the vault ${KEEP_VAULT} was requested but does not exist`);
  return made;
}

/**
 * A call retried while the cloud answers it with a 5xx, as a vault or key just made does for a while.
 *
 * @param wire - The keep's clients.
 * @param call - The call.
 * @returns Its answer.
 */
async function settled_call<T>(wire: KeepWire, call: () => Promise<T>): Promise<T> {
  const { pause_wait } = wire;
  for (let tries: number = 1; ; tries += 1) {
    try {
      return await call();
    } catch (error: unknown) {
      const status: number | undefined = (error as { statusCode?: number }).statusCode;
      if (status === undefined || status < 500 || tries >= 12) throw error;
      await pause_wait(10_000);
    }
  }
}

/**
 * A secret of a name in the vault, in any state but deleted, or null.
 *
 * @param wire - The keep's clients.
 * @param vaultId - The vault.
 * @param name - The secret's name.
 * @returns The secret.
 */
async function secret_find(wire: KeepWire, vaultId: string, name: string): Promise<vault.models.SecretSummary | null> {
  const { secretsOf, root } = wire;
  const all: vault.models.SecretSummary[] = await pages_drain((page: string | undefined) => secretsOf.listSecrets({ compartmentId: root, vaultId, name, page }));
  return all.find((one): boolean => one.secretName === name && one.lifecycleState !== 'DELETED') ?? null;
}

/**
 * Waits a secret out of its passing states, and answers its tag as it then stands: what a write is bound to.
 *
 * @param wire - The keep's clients.
 * @param secretId - The secret.
 * @returns Its tag.
 */
async function secret_settle(wire: Pick<KeepWire, 'secretsOf' | 'pause_wait'>, secretId: string): Promise<string | undefined> {
  const { secretsOf, pause_wait } = wire;
  for (let tries: number = 0; tries < 60; tries += 1) {
    const answer = await secretsOf.getSecret({ secretId });
    const state: string = answer.secret.lifecycleState;
    if (state === 'ACTIVE') return answer.etag;
    if (state === 'FAILED') throw new Error('the cloud marked the secret as failed');
    await pause_wait(2000);
  }
  throw new Error('the secret is not active after two minutes');
}

/**
 * What a kept secret holds now, with the tag it stands at; unread, it is left as it is.
 *
 * @param wire - The keep's clients.
 * @param found - The vault.
 * @param kept - The secret.
 * @param name - The secret's name.
 * @returns Its tag and its content.
 * @throws {KeepFault} When it cannot be read, or the cloud answers no content.
 */
async function secretHeld_read(wire: KeepWire, found: keymanagement.models.VaultSummary, kept: vault.models.SecretSummary, name: string): Promise<{ tag: string | undefined; held: string }> {
  const { bundles } = wire;
  const tag: string | undefined = await secret_settle(wire, kept.id);
  let held: string | undefined;
  try {
    held = content_decode(await bundles.getSecretBundleByName({ secretName: name, vaultId: found.id }));
  } catch (error: unknown) {
    // Writing unread is how the thirty are spent on a vault that answers no reads.
    const why: string = error instanceof KeepFault ? error.message : errorStatus_describe(error);
    throw new KeepFault(`the secret ${name} exists but could not be read (${why}), so it was left unchanged`);
  }
  if (held === undefined) throw new KeepFault(`the secret ${name} exists but the cloud returned no content for it, so it was left unchanged`);
  return { tag, held };
}

/**
 * A secret's content, or null when the vault or the secret is not there.
 *
 * @param wire - The keep's clients.
 * @param name - The secret's name.
 * @returns Its content.
 */
async function secret_read(wire: KeepWire, name: string): Promise<string | null> {
  const { bundles } = wire;
  const found: keymanagement.models.VaultSummary | null = await vault_find(wire);
  if (found === null) return null;
  try {
    return content_decode(await bundles.getSecretBundleByName({ secretName: name, vaultId: found.id })) ?? null;
  } catch (error: unknown) {
    // A secret scheduled for deletion answers as not there, as a deleted one does.
    if (notFound(error) || (error as { statusCode?: number }).statusCode === 409) return null;
    throw error;
  }
}

/**
 * Verifies that a read secret version carries a non-empty tag before a tag-bound write.
 *
 * @param tag - The version tag read with the current content.
 * @param name - The secret's name.
 * @returns The validated version tag.
 * @throws {KeepFault} When the cloud gave no version tag.
 */
function versionTag_require(tag: string | undefined, name: string): string {
  // Without a tag the write would be bound to nothing, and the cloud would take it whatever the secret had become.
  if (typeof tag !== 'string' || tag.trim() === '') {
    throw new KeepFault(`the secret ${name} exists but the cloud returned no version tag for it, so it was left unchanged`);
  }
  return tag;
}

/**
 * Classifies an error from `updateSecret`: throws `KeepFault` when the cloud refused the write outright, or returns the status description and whether to pause before retrying.
 *
 * @param error - The error thrown by `updateSecret`.
 * @param name - The secret's name.
 * @param tries - The 1-based attempt number just made.
 * @returns The status description and whether to wait before the next attempt.
 * @throws {KeepFault} When the error is neither a version conflict nor an uncertain 5xx/network failure.
 */
function updateError_classify(
  error: unknown,
  name: string,
  tries: number,
): { /** Status description. */ last: string; /** Whether to pause before the next try. */ pause: boolean } {
  const status: number | undefined = (error as { /** HTTP status code. */ statusCode?: number }).statusCode;
  const changedSince: boolean = status !== undefined && HTTP_CONFLICTS.includes(status);
  const unsure: boolean = status === undefined || status >= 500;
  const last: string = errorStatus_describe(error);
  if (!changedSince && !unsure) throw new KeepFault(`the secret ${name} could not be written (${last})`);
  return { last, pause: unsure && tries < WRITE_TRIES };
}

/**
 * Schedules a secret's older versions for deletion, keeping the newest
 * {@link KEEP_VERSIONS} and every version in use (current, pending, latest);
 * one already scheduled is left as it is, each scheduled once the secret is
 * settled from the last. The cloud deletes them a day on,
 * the shortest it allows, so a secret never reaches its thirty. A version the
 * cloud will not schedule is passed over and said: the write goes on.
 *
 * @param wire - The keep's clients.
 * @param secretId - The secret.
 * @param name - Its name, for what is said.
 * @param log - Where what is scheduled is said.
 * @returns How many versions were scheduled.
 *
 * @example
 * ```ts
 * await versions_prune(wire, kept.id, 'mise-vm-store', log); // 24
 * ```
 */
export async function versions_prune(wire: Pick<KeepWire, 'secretsOf' | 'pause_wait'>, secretId: string, name: string, log: (line: string) => void): Promise<number> {
  const { secretsOf } = wire;
  const all: vault.models.SecretVersionSummary[] = await pages_drain((page: string | undefined) => secretsOf.listSecretVersions({ secretId, page }));
  const inUse: ReadonlySet<string> = new Set(['CURRENT', 'PENDING', 'LATEST']);
  const live: vault.models.SecretVersionSummary[] = all.filter((one): boolean => one.timeOfDeletion == null).sort((a, b): number => b.versionNumber - a.versionNumber);
  const older: vault.models.SecretVersionSummary[] = live.slice(KEEP_VERSIONS).filter((one): boolean => !(one.stages ?? []).some((stage): boolean => inUse.has(stage)));
  const at: Date = new Date(Date.now() + (DROP_DAYS * 24 + 1) * 3_600_000);
  let scheduled: number = 0;
  for (const one of older) {
    try {
      // Each scheduling puts the secret in UPDATING for a moment; the next is refused (409) until it is ACTIVE again.
      await secret_settle(wire, secretId);
      await secretsOf.scheduleSecretVersionDeletion({ secretId, secretVersionNumber: one.versionNumber, scheduleSecretVersionDeletionDetails: { timeOfDeletion: at } });
      scheduled += 1;
    } catch (error: unknown) {
      log(`the secret ${name}: version ${String(one.versionNumber)} not scheduled for deletion (${errorStatus_describe(error)})`);
    }
  }
  if (scheduled > 0) log(`the secret ${name}: ${String(scheduled)} older version${scheduled === 1 ? '' : 's'} scheduled for deletion, the newest ${String(KEEP_VERSIONS)} kept`);
  return scheduled;
}

/**
 * Writes a secret's content: a new version when it differs, else a new secret; the vault and its key made first when missing.
 *
 * @param wire - The keep's clients.
 * @param name - The secret's name.
 * @param content - What it is to hold.
 * @param log - Where what is made is said.
 */
async function secret_write(wire: KeepWire, name: string, content: string, log: (line: string) => void): Promise<void> {
  const { secretsOf, root, pause_wait } = wire;
  const found: keymanagement.models.VaultSummary = await vault_ensure(wire, log);
  const keyId: string = await key_ensure(wire, found, log);
  const body: vault.models.Base64SecretContentDetails = { contentType: vault.models.Base64SecretContentDetails.contentType, content: Buffer.from(content, 'utf-8').toString('base64') };
  const kept: vault.models.SecretSummary | null = await secret_find(wire, found.id, name);
  if (kept === null) {
    const made = await settled_call(wire, () => secretsOf.createSecret({ createSecretDetails: { compartmentId: root, vaultId: found.id, keyId, secretName: name, freeformTags: KEEP_TAGS, secretContent: body } }));
    await secret_settle(wire, made.secret.id);
    return;
  }
  if (kept.lifecycleState === 'PENDING_DELETION') await secretsOf.cancelSecretDeletion({ secretId: kept.id });
  // Pruning serves the write and never stands in its way: a listing the cloud refuses is said, and the write goes on.
  try {
    await versions_prune(wire, kept.id, name, log);
  } catch (error: unknown) {
    log(`the secret ${name}: its older versions were not pruned (${errorStatus_describe(error)})`);
  }
  // Every update makes a version and the cloud holds thirty at once, so
  // a write of what the secret already holds is not made. Each try
  // reads the secret's tag and then its content, compares, and writes
  // bound to that tag (`ifMatch`): the cloud refuses the write if the
  // secret changed since. After a refusal like that, or an answer that
  // does not say whether the write was made (a 5xx, no answer), the
  // secret is read again before anything else: a write that did land
  // then compares equal, and no second version is made of it.
  let last: string = 'no status';
  for (let tries: number = 1; tries <= WRITE_TRIES; tries += 1) {
    const now: { tag: string | undefined; held: string } = await secretHeld_read(wire, found, kept, name);
    if (now.held === content) return;
    const ifMatch: string = versionTag_require(now.tag, name);
    try {
      await secretsOf.updateSecret({ secretId: kept.id, ifMatch, updateSecretDetails: { secretContent: body } });
    } catch (error: unknown) {
      const classified = updateError_classify(error, name, tries);
      last = classified.last;
      if (classified.pause) await pause_wait(10_000);
      continue;
    }
    await secret_settle(wire, kept.id);
    return;
  }
  // The last write's fate is not known either. One more look, and no
  // more writes: if it landed, the secret holds what was to be kept.
  if ((await secretHeld_read(wire, found, kept, name)).held === content) return;
  throw new KeepFault(`the secret ${name} could not be written (${last}, after ${WRITE_TRIES} tries)`);
}

/**
 * Schedules a secret's deletion; one not there is no error.
 *
 * @param wire - The keep's clients.
 * @param name - The secret's name.
 * @returns Whether it was there.
 */
async function secret_drop(wire: KeepWire, name: string): Promise<boolean> {
  const { secretsOf } = wire;
  const found: keymanagement.models.VaultSummary | null = await vault_find(wire);
  if (found === null) return false;
  const kept: vault.models.SecretSummary | null = await secret_find(wire, found.id, name);
  if (kept === null || kept.lifecycleState === 'PENDING_DELETION') return false;
  const when: Date = new Date(Date.now() + DROP_DAYS * 24 * 3_600_000 + 60_000);
  await secretsOf.scheduleSecretDeletion({ secretId: kept.id, scheduleSecretDeletionDetails: { timeOfDeletion: when } });
  return true;
}

/**
 * The keep's calls over the SDK.
 *
 * @param options - The profile and the region.
 * @returns The calls.
 */
export function ociKeepApi_make(options: OciKeepApiOptions): OciKeepApi {
  const provider: common.ConfigFileAuthenticationDetailsProvider = new common.ConfigFileAuthenticationDetailsProvider(options.configFile, options.profile);
  const regional = <T extends { regionId?: string }>(client: T): T => { client.regionId = options.region; return client; };
  const vaults: keymanagement.KmsVaultClient = regional(new keymanagement.KmsVaultClient({ authenticationDetailsProvider: provider }));
  const secretsOf: vault.VaultsClient = regional(new vault.VaultsClient({ authenticationDetailsProvider: provider }));
  const bundles: secrets.SecretsClient = regional(new secrets.SecretsClient({ authenticationDetailsProvider: provider }));
  const root: string = provider.getTenantId();
  const pause: (ms: number) => Promise<void> = options.pause ?? pause_default;
  const wire: KeepWire = { provider, vaults, secretsOf, bundles, root, pause_wait: pause };
  // Each call answers the module function's own promise: no tick is added between the caller and the wire.
  return {
    secret_read: (name: string): Promise<string | null> => secret_read(wire, name),
    secret_write: (name: string, content: string, log: (line: string) => void): Promise<void> => secret_write(wire, name, content, log),
    secret_drop: (name: string): Promise<boolean> => secret_drop(wire, name),
  };
}
