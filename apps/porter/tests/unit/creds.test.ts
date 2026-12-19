/**
 * @file Each person's credentials for other backends, filed under their
 * ChRIS identity: an OCI profile read, a key copied in at mode 600.
 */
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CredentialStore, credsPath_resolve, ociProfile_read } from '../../src/creds.js';

const OWNER: string = 'rudolph@https://cube.example.org/api/v1/';

describe('the credential store', () => {
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'porter-creds-')); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('reads one profile, and refuses one that lacks a part or has a passphrase', () => {
    const text: string = '[DEFAULT]\nuser=u\nfingerprint=f\ntenancy=t\nregion=r\nkey_file=~/k.pem\n[OTHER]\nuser=x\n';
    expect(ociProfile_read(text)).toEqual({ user: 'u', fingerprint: 'f', tenancy: 't', region: 'r', keyFile: '~/k.pem' });
    expect(ociProfile_read(text, 'OTHER')).toEqual({ error: 'profile OTHER lacks fingerprint, tenancy, region, key_file' });
    expect(ociProfile_read(`${text.split('[OTHER]')[0]}pass_phrase=x\n`)).toMatchObject({ error: expect.stringContaining('has a passphrase') });
  });

  it('files a key under the person, mode 600, beside a config naming the copy', () => {
    writeFileSync(join(root, 'key.pem'), 'PRIVATE');
    writeFileSync(join(root, 'config'), `[DEFAULT]\nuser=u\nfingerprint=f\ntenancy=t\nregion=r\nkey_file=${join(root, 'key.pem')}\n`);
    const store: CredentialStore = new CredentialStore(join(root, 'state'));
    expect(store.ociConfig_find(OWNER)).toBeNull();
    const kept = store.oci_import(OWNER, join(root, 'config'));
    expect(kept).toMatchObject({ user: 'u', tenancy: 't' });
    const config: string = store.ociConfig_find(OWNER) as string;
    expect(statSync(config).mode & 0o777).toBe(0o600);
    expect(readFileSync(config, 'utf-8')).toContain(`key_file=${join(store.folder_derive(OWNER, 'oci'), 'key.pem')}`);
    expect(statSync(join(store.folder_derive(OWNER, 'oci'), 'key.pem')).mode & 0o777).toBe(0o600);
    expect(store.ociConfig_find('someone@https://cube.example.org/api/v1/')).toBeNull();
    expect(store.oci_import(OWNER, join(root, 'nope'))).toMatchObject({ error: expect.stringContaining('no such file') });
  });

  it('keeps each person\'s Red Hat account and SSH key beside their OCI key, and starts a session only for one with a key filed', () => {
    const store: CredentialStore = new CredentialStore(join(root, 'state'));
    const other: string = 'someone@https://cube.example.org/api/v1/';
    expect(store.redhatAccount_derive(OWNER)).toBe(join(store.folder_derive(OWNER, 'redhat'), 'service-account.env'));
    expect(store.redhatAccount_derive(OWNER)).not.toBe(store.redhatAccount_derive(other));
    expect(store.sshKey_derive(OWNER)).toBe(join(store.folder_derive(OWNER, 'ssh'), 'nodes.pub'));
    expect(store.sshKey_derive(OWNER)).not.toBe(store.sshKey_derive(other));
    expect(store.stratusCreds_find(OWNER)).toBeNull();
    writeFileSync(join(root, 'key.pem'), 'PRIVATE');
    writeFileSync(join(root, 'config'), `[DEFAULT]\nuser=u\nfingerprint=f\ntenancy=t\nregion=r\nkey_file=${join(root, 'key.pem')}\n`);
    store.oci_import(OWNER, join(root, 'config'));
    // The account file need not be there: the session's build asks for it and keeps it at this path.
    expect(store.stratusCreds_find(OWNER)).toEqual({ ociConfig: store.ociConfig_find(OWNER), redhatAccount: store.redhatAccount_derive(OWNER), sshKey: store.sshKey_derive(OWNER) });
    expect(store.stratusCreds_find(other)).toBeNull();
  });
});

describe("the nodes' SSH key", () => {
  let root: string;
  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'porter-ssh-')); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('is ssh/nodes.pub; a key under the earlier name is read only while nodes.pub is not there', () => {
    const store: CredentialStore = new CredentialStore(join(root, 'state'));
    const folder: string = store.folder_derive(OWNER, 'ssh');
    // Nothing filed: the new name, where the preflight tells the operator to put it.
    expect(store.sshKey_derive(OWNER)).toBe(join(folder, 'nodes.pub'));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'id_ed25519.pub'), 'ssh-ed25519 AAAA old\n');
    expect(store.sshKey_derive(OWNER)).toBe(join(folder, 'id_ed25519.pub'));
    // Renamed, or a new key filed: nodes.pub wins, whatever stands beside it.
    writeFileSync(join(folder, 'nodes.pub'), 'ecdsa-sha2-nistp384 AAAA new\n');
    expect(store.sshKey_derive(OWNER)).toBe(join(folder, 'nodes.pub'));
  });
});

describe('credsPath_resolve', () => {
  it('makes `~` the home folder, as everywhere', () => {
    expect(credsPath_resolve('~/.oci/config')).toBe(join(homedir(), '.oci/config'));
  });

  // Where porter differs from fond's rule, and relies on it: an OCI config's key is copied under another
  // folder, so a relative path is made absolute from porter's working folder before it is read.
  it('makes a relative path absolute from the working folder', () => {
    expect(credsPath_resolve('keys/oci.pem')).toBe(resolve(process.cwd(), 'keys/oci.pem'));
  });
});

