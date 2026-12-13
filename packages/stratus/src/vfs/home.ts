/**
 * @file `/home/<user>`: the session's home, what this stratus host keeps for
 * the person (docs/stratus.adoc, D4). It stands on the host, apart from the
 * cloud tree under `/net`, so it is there whether or not the cloud answers.
 *
 * `scripts/` is the person's script library, the folder `/scripts/mine`
 * shows: one folder reached by two paths, a write through either landing in
 * the same place. `vms/`, `clusters/`, `chris/` and `hosts/` are the host's
 * records, one read-only file per record, whose text is what the matching
 * status verb shows of it from the record alone (`vm status`, `cluster
 * status`, `chris status`, `host status`); no secret is ever one of them. Beside them stand the
 * manifests the engine ships (`tenant.mise`), so `play ~/tenant.mise` finds
 * one in the home.
 *
 * Key components:
 * - HomeProvider: the mount at `/home`.
 * - HomeShelf: one folder of records, its names and each one's text.
 *
 * Typical usage:
 * ```ts
 * dispatcher.provider_register(new HomeProvider({ home_get: () => session.homeName, scripts, shelves, manifests, owner_get, clock_read }));
 * ```
 *
 * Dependencies: the scripts mount (`vfs/scripts.ts`), which the home's
 * `scripts/` is read and written through.
 *
 * @module
 */
import { Err, Ok, errorStack, vfs_fail, vfs_ok, type Result, type VFSItem, type VFSProvider, type VfsOutcome } from '@fnndsc/fond';

import { SCRIPTS_PREFIX } from './scripts.js';
import type { ShippedManifest } from '../cluster/manifests.js';
import { MINE } from '../scripts/library.js';
import { HOME_PREFIX } from '../session.js';

/** The home's folder of scripts. */
export const HOME_SCRIPTS: string = 'scripts';

/**
 * One folder of the host's records in the home: its name, the verb that
 * changes what it holds, and each record's text.
 *
 * @example
 * ```ts
 * const vms: HomeShelf = { name: 'vms', verb: 'vm', names_list: () => store.names_list(), text_read: (name) => vmText_read(name) };
 * ```
 */
export interface HomeShelf {
  /** The folder's name in the home. */
  readonly name: string;
  /** The verb a record here changes through, for the words of a refused write. */
  readonly verb: string;
  /** The records' names, read now. */
  readonly names_list: () => string[];
  /** One record's text, as its status verb shows it; null when none of that name is kept. */
  readonly text_read: (name: string) => string | null;
}

/**
 * How the home is made.
 *
 * @example
 * ```ts
 * const options: HomeProviderOptions = { home_get: () => 'rudolph', scripts, shelves: [], manifests: [], owner_get: () => 'rudolph', clock_read: () => new Date() };
 * ```
 */
export interface HomeProviderOptions {
  /** The home's folder name under `/home`, read now (it follows the session's identity). */
  readonly home_get: () => string;
  /** The scripts mount, whose `/scripts/mine` is the home's `scripts/`. */
  readonly scripts: VFSProvider;
  /** The folders of records, in listing order. */
  readonly shelves: ReadonlyArray<HomeShelf>;
  /** The manifests shown at the home's top. */
  readonly manifests: ReadonlyArray<ShippedManifest>;
  /** Who rows are shown as owned by. */
  readonly owner_get: () => string;
  /** The clock. */
  readonly clock_read: () => Date;
}

/** What a path under `/home` names. */
interface HomeNode {
  /** What it is: `/home`, the home, under `scripts/`, a folder of records, a file, or nothing. */
  readonly kind: 'top' | 'home' | 'scripts' | 'shelf' | 'file' | 'missing';
  /** For `scripts`, the library's path it stands for. */
  readonly path?: string;
  /** For `shelf`, the folder; for `file`, the folder the record is in (null for a manifest). */
  readonly shelf?: HomeShelf | null;
  /** For `file`, its text. */
  readonly text?: string;
}

/** A path that names nothing of the home. */
const MISSING: HomeNode = { kind: 'missing' };

/** The words a write into the home outside `scripts/` is refused with. */
const HOME_READ_ONLY: string = 'the home holds this host\'s records, read-only: a script is written under ~/scripts/';

/**
 * The home as a mount.
 *
 * @example
 * ```ts
 * const home: HomeProvider = new HomeProvider(options);
 * await home.list('/home/rudolph'); // chris, clusters, hosts, scripts, tenant.mise, vms
 * ```
 */
export class HomeProvider implements VFSProvider {
  /** The folder the mount stands at. */
  readonly prefix: string = HOME_PREFIX;
  private readonly options: HomeProviderOptions;

  /**
   * @param options - Its home, scripts, records and manifests.
   */
  constructor(options: HomeProviderOptions) {
    this.options = options;
  }

  /**
   * The segments of a path below `/home`.
   *
   * @param pathStr - A path at or under the mount.
   * @returns Its segments after `/home`; none for the mount itself.
   */
  private segments_split(pathStr: string): string[] {
    const absolute: string = pathStr.startsWith('/') ? pathStr : `/${pathStr}`;
    const clean: string = absolute.length > 1 && absolute.endsWith('/') ? absolute.slice(0, -1) : absolute;
    if (clean === this.prefix) return [];
    return clean.slice(this.prefix.length + 1).split('/');
  }

  /**
   * What a path names.
   *
   * @param pathStr - A path at or under the mount.
   * @returns The node; another person's home and any name the home does not hold are missing.
   */
  private node_resolve(pathStr: string): HomeNode {
    const segments: string[] = this.segments_split(pathStr);
    if (segments.length === 0) return { kind: 'top' };
    const [user, entry, ...rest] = segments;
    if (user !== this.options.home_get()) return MISSING;
    if (segments.length === 1) return { kind: 'home' };
    if (entry === HOME_SCRIPTS) return { kind: 'scripts', path: [SCRIPTS_PREFIX, MINE, ...rest].join('/') };
    const shelf: HomeShelf | undefined = this.options.shelves.find((one: HomeShelf): boolean => one.name === entry);
    if (shelf !== undefined) return this.shelfNode_resolve(shelf, rest);
    const manifest: ShippedManifest | undefined = this.options.manifests.find((one: ShippedManifest): boolean => one.name === entry);
    return manifest !== undefined && rest.length === 0 ? { kind: 'file', text: manifest.text, shelf: null } : MISSING;
  }

  /**
   * What a path inside a folder of records names.
   *
   * @param shelf - The folder.
   * @param rest - The segments after it.
   * @returns The folder, one record's file, or missing.
   */
  private shelfNode_resolve(shelf: HomeShelf, rest: ReadonlyArray<string>): HomeNode {
    if (rest.length === 0) return { kind: 'shelf', shelf };
    const name: string = rest[0] ?? '';
    if (rest.length > 1 || name === '' || !shelf.names_list().includes(name)) return MISSING;
    const text: string | null = shelf.text_read(name);
    return text === null ? MISSING : { kind: 'file', text, shelf };
  }

  /**
   * A row.
   *
   * @param name - Its name.
   * @param type - Its type.
   * @param size - Its size: bytes for a file, entries for a folder.
   * @returns The row.
   */
  private item_make(name: string, type: string, size: number): VFSItem {
    return { name, type, size, owner: this.options.owner_get(), date: this.options.clock_read().toISOString() };
  }

  /**
   * The home's own rows: its folders of records, `scripts/`, the manifests.
   *
   * @returns The rows, sorted by name.
   */
  private async home_list(): Promise<VFSItem[]> {
    const scripts: Result<VFSItem[]> = await this.options.scripts.list([SCRIPTS_PREFIX, MINE].join('/'));
    const items: VFSItem[] = [
      ...this.options.shelves.map((shelf: HomeShelf): VFSItem => this.item_make(shelf.name, 'dir', shelf.names_list().length)),
      this.item_make(HOME_SCRIPTS, 'dir', scripts.ok ? scripts.value.length : 0),
      ...this.options.manifests.map((manifest: ShippedManifest): VFSItem => this.item_make(manifest.name, 'file', Buffer.byteLength(manifest.text))),
    ];
    return items.sort((a: VFSItem, b: VFSItem): number => a.name.localeCompare(b.name));
  }

  /**
   * One folder of records' rows: a file per record.
   *
   * @param shelf - The folder.
   * @returns The rows; a record whose text does not read is left out.
   */
  private shelf_list(shelf: HomeShelf): VFSItem[] {
    const items: VFSItem[] = [];
    for (const name of [...shelf.names_list()].sort()) {
      const text: string | null = shelf.text_read(name);
      if (text !== null) items.push(this.item_make(name, 'file', Buffer.byteLength(text)));
    }
    return items;
  }

  /**
   * Proves that a path under `/home` is not there: another person's home,
   * or a name the home does not hold, is not this session's, so a reader may
   * look for it on the host's disk (a checkout under the host's own home).
   *
   * @param pathStr - A path at or under `/home`.
   * @returns True when nothing of the home is there.
   *
   * @example
   * ```ts
   * await home.absence_prove('/home/rudolph/src/infra/store.mise'); // true
   * ```
   */
  async absence_prove(pathStr: string): Promise<boolean> {
    const node: HomeNode = this.node_resolve(pathStr);
    if (node.kind === 'missing') return true;
    if (node.kind === 'scripts') return this.options.scripts.absence_prove?.(node.path ?? '') ?? false;
    return false;
  }

  /**
   * Lists a folder of the home.
   *
   * @param pathStr - The folder.
   * @returns Its rows, or a failure said on the error stack.
   *
   * @example
   * ```ts
   * await home.list('/home/rudolph/vms'); // Ok([{ name: 'store', type: 'file', … }])
   * ```
   */
  async list(pathStr: string): Promise<Result<VFSItem[]>> {
    const node: HomeNode = this.node_resolve(pathStr);
    if (node.kind === 'top') return Ok([this.item_make(this.options.home_get(), 'dir', 0)]);
    if (node.kind === 'home') return Ok(await this.home_list());
    if (node.kind === 'scripts') return this.options.scripts.list(node.path ?? '');
    if (node.kind === 'shelf' && node.shelf) return Ok(this.shelf_list(node.shelf));
    errorStack.stack_push('error', `Cannot list ${pathStr}: ${node.kind === 'file' ? 'Not a directory' : 'No such file or directory'}`);
    return Err();
  }

  /**
   * Reads a file of the home as text.
   *
   * @param pathStr - The file.
   * @returns Its text, or why not.
   *
   * @example
   * ```ts
   * await home.read('/home/rudolph/clusters/harbor'); // vfs_ok('harbor  harbor.oci.chrisproject.org\n…')
   * ```
   */
  async read(pathStr: string): Promise<VfsOutcome<string>> {
    const bytes: VfsOutcome<Buffer> = await this.readBinary(pathStr);
    return bytes.ok ? vfs_ok(bytes.value.toString('utf-8')) : bytes;
  }

  /**
   * Reads a file of the home.
   *
   * @param pathStr - The file.
   * @returns Its bytes, or why not.
   *
   * @example
   * ```ts
   * await home.readBinary('/home/rudolph/tenant.mise'); // vfs_ok(<Buffer …>)
   * ```
   */
  async readBinary(pathStr: string): Promise<VfsOutcome<Buffer>> {
    const node: HomeNode = this.node_resolve(pathStr);
    if (node.kind === 'file') return vfs_ok(Buffer.from(node.text ?? '', 'utf-8'));
    if (node.kind === 'scripts') return this.options.scripts.readBinary?.(node.path ?? '') ?? vfs_fail('ENOENT');
    if (node.kind === 'missing') return vfs_fail('ENOENT');
    return vfs_fail('EISDIR');
  }

  /**
   * Writes a file under `scripts/`; anywhere else in the home is read-only.
   *
   * @param pathStr - The file.
   * @param content - Its content, whole.
   * @returns Done, or `EROFS` naming what changes a record.
   *
   * @example
   * ```ts
   * await home.write('/home/rudolph/scripts/a.mise', 'vm new a\n'); // vfs_ok(true), in /scripts/mine/a.mise
   * ```
   */
  async write(pathStr: string, content: string | Buffer): Promise<VfsOutcome> {
    const node: HomeNode = this.node_resolve(pathStr);
    if (node.kind === 'scripts') return this.options.scripts.write?.(node.path ?? '', content) ?? vfs_fail('EROFS', HOME_READ_ONLY);
    const shelf: HomeShelf | null = node.shelf ?? this.shelf_find(pathStr);
    if (shelf !== null) return vfs_fail('EROFS', `~/${shelf.name} holds this host's records, read-only here: a record changes through ${shelf.verb}`);
    return vfs_fail('EROFS', HOME_READ_ONLY);
  }

  /**
   * Copies a file of the home to a path in it, which only `scripts/` takes.
   *
   * @param src - The file.
   * @param dest - Where the copy goes.
   * @returns Done, or why not.
   *
   * @example
   * ```ts
   * await home.cp('/home/rudolph/vms/store', '/home/rudolph/scripts/store.txt'); // vfs_ok(true)
   * ```
   */
  async cp(src: string, dest: string): Promise<VfsOutcome> {
    const from: VfsOutcome<Buffer> = await this.readBinary(src);
    if (!from.ok) return from;
    return this.write(dest, from.value);
  }

  /**
   * The folder of records a path is under, for a path that names nothing yet.
   *
   * @param pathStr - A path under the home.
   * @returns The folder, or null.
   */
  private shelf_find(pathStr: string): HomeShelf | null {
    const [user, entry] = this.segments_split(pathStr);
    if (user !== this.options.home_get()) return null;
    return this.options.shelves.find((one: HomeShelf): boolean => one.name === entry) ?? null;
  }
}
