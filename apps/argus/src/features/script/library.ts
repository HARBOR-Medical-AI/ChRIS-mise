/**
 * @file The library of the script screen (docs/stratus.adoc, D17): the sources and scripts `/scripts` lists, read with where each script's lines stand, OPEN on each, PULL with its receipt (what the last PULL said, with when), and whether what it holds was read since it last changed. Built and held by the screen; reached through its face.
 *
 * Key components:
 * `ScriptLibrary`: the library's reading and body, PULL's receipt.
 *
 * Typical usage:
 * ```ts
 * await this.library.library_read();
 * ```
 *
 * Dependencies: the screen's face (`ScriptFace`), `ls /scripts`, `play --status`.
 *
 * @module
 */
import { path_write } from '@fnndsc/menu';

import type { ScriptFace } from './face.js';
import { LIBRARY_VIEW } from './hooks.js';
import { counts_words, lines_build, scriptName_derive, states_count, type StateCounts } from './model.js';
import { answerListings_extract, type Listed } from '../../calypso/answerModel.js';
import { el } from '../takeover/el.js';
import { section_make, pairs_make } from '../takeover/sections.js';

/** One script the library lists. */
interface LibraryScript {
  readonly path: string;
  readonly source: string;
  readonly name: string;
  counts: StateCounts | null;
}

/** One source the library lists. */
interface LibrarySource {
  readonly name: string;
  readonly repo: string;
  readonly cloned: boolean;
  /** Where its clone stands (`<hash> <date> <subject>`), read from git; null when not said. */
  readonly head: string | null;
}

/**
 * Builds a `LibrarySource` from a top-level `/scripts` listing item.
 *
 * @param item - The listing item.
 * @returns The source record.
 */
function sourceEntry_parse(item: Listed['items'][number]): LibrarySource {
  const status: string = item.status ?? '';
  return {
    name: item.name,
    repo: (item.title ?? '').split(' ')[0] ?? '',
    cloned: status.startsWith('cloned'),
    head: /^cloned · at (.+)$/.exec(status)?.[1] ?? null,
  };
}

/**
 * Formats a source's repository and clone state for the SOURCES section.
 *
 * @param source - The library source.
 * @returns The `[label, detail]` pair.
 */
function sourcePair_format(source: LibrarySource): [string, string] {
  const suffix: string = !source.cloned ? ' · NOT CLONED' : source.head !== null ? ` · AT ${source.head}` : '';
  return [source.name.toUpperCase(), `${source.repo}${suffix}`];
}

/**
 * The script screen's library: the sources and scripts `/scripts` holds, each with where its lines stand, and PULL's receipt.
 *
 * @example
 * ```ts
 * protected readonly library: ScriptLibrary = new ScriptLibrary(this.face);
 * ```
 */
export class ScriptLibrary {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: ScriptFace) {}

  /**
   * Notes what a PULL said, with when: its receipt stands in the library until the next PULL.
   *
   * @param at - When, ISO: taken before what it said is read, as the lane always took it.
   * @param said - Its last lines, the empty ones left out.
   *
   * @example
   * ```ts
   * if (line === 'scripts pull') this.library.pulled_note(new Date().toISOString(), this.busyOut.filter((one: string): boolean => one.trim() !== '').slice(-6));
   * ```
   */
  public pulled_note(at: string, said: string[]): void {
    this.pulled = { at, said };
  }

  /**
   * Marks what the library holds as changed since it was read (SAVE wrote into it): it is read again when it is shown; PULL's receipt stays.
   *
   * @example
   * ```ts
   * this.library.stale_mark();
   * ```
   */
  public stale_mark(): void {
    this.libraryRead = false;
  }

  public scripts: LibraryScript[] = [];

  public sources: LibrarySource[] = [];

  public libraryRead: boolean = false;

  /** The last answer of a line that changes only this host's clones (PULL), with when: its receipt stands in the library, not only in the log. */
  public pulled: { at: string; said: string[] } | null = null;

  /**
   * Appends the `.mise` scripts found inside one `/scripts/<folder>` listing.
   *
   * @param folder - The source folder name.
   * @param listed - The extracted listing for that folder.
   * @param scripts - The target list to append to.
   */
  private folderScripts_append(folder: string, listed: Listed[], scripts: LibraryScript[]): void {
    for (const item of listed[0]?.items ?? []) {
      if (item.type !== 'script' && !item.name.endsWith('.mise')) continue;
      scripts.push({ path: `/scripts/${folder}/${item.name}`, source: folder, name: scriptName_derive(item.name), counts: null });
    }
  }

  /**
   * Applies one script's line standings and redraws the library body when shown.
   *
   * @param script - The script to populate `counts` on.
   * @param standings - The standings read for `script.path`.
   */
  private scriptStanding_apply(script: LibraryScript, standings: Awaited<ReturnType<ScriptFace['status_read']>>): void {
    script.counts = standings === null ? null : states_count(lines_build(standings.lines.map((line): string => line.text).join('\n'), standings.lines));
    if (this.face.view === LIBRARY_VIEW) this.face.body_draw();
  }

  public async library_read(): Promise<void> {
    const sources: LibrarySource[] = [];
    const scripts: LibraryScript[] = [];
    try {
      const top: Listed[] = answerListings_extract(await this.face.hooks.ask('ls /scripts'));
      const folders: string[] = [];
      for (const item of top[0]?.items ?? []) {
        if (item.type === 'source') sources.push(sourceEntry_parse(item));
        folders.push(item.name);
      }
      for (const folder of folders) {
        let listed: Listed[] = [];
        try { listed = answerListings_extract(await this.face.hooks.ask(`ls ${path_write(`/scripts/${folder}`)}`)); } catch { continue; }
        this.folderScripts_append(folder, listed, scripts);
      }
    } catch (error: unknown) {
      this.face.log_add(`ls /scripts: ${error instanceof Error ? error.message : String(error)}`, 'note');
    }
    this.sources = sources;
    this.scripts = scripts;
    this.libraryRead = true;
    this.face.screen_draw();
    for (const script of scripts) {
      const standings = await this.face.status_read(script.path);
      this.scriptStanding_apply(script, standings);
    }
  }

  /**
   * Builds one script row for the library list.
   *
   * @param script - The script entry.
   * @returns The row element.
   */
  private scriptRow_make(script: LibraryScript): HTMLElement {
    const isOpen: boolean = script.path === this.face.path;
    const row: HTMLElement = el('div', `ss-script${isOpen ? ' ss-script-open' : ''}`);
    const standing: string = script.counts === null ? 'READING' : counts_words(script.counts);
    row.append(el('span', 'ss-script-name', script.name), el('span', 'ss-script-source', script.source.toUpperCase()), el('span', 'ss-script-standing', standing));
    const open: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-plain', isOpen ? 'OPEN · SHOWN' : 'OPEN');
    open.type = 'button';
    open.title = `opens ${script.path}`;
    open.disabled = this.face.busy !== null;
    open.addEventListener('click', (): void => { this.face.hooks.voice.pill('OPEN'); void this.face.script_open(script.path); });
    row.append(open);
    return row;
  }

  /**
   * Builds the SOURCES side section with PULL and its receipt.
   *
   * @returns The section element.
   */
  private sourcesSection_make(): HTMLElement {
    const sources: HTMLElement = section_make('SOURCES', 'ss-col-side', 'GIT REPOSITORIES');
    if (this.sources.length === 0) {
      sources.append(el('p', 'tdc-prose tdc-quiet', this.libraryRead ? 'no sources yet (add one with scripts add)' : '…'));
    } else {
      sources.append(pairs_make(this.sources.map(sourcePair_format)));
    }
    const commands: HTMLElement = el('div', 'tdc-commands');
    // loop: ss-pull
    commands.append(this.face.rows.linePill_make('PULL', 'scripts pull', null, 'quiet'), el('span', 'tdc-commands-label', 'FAST-FORWARDS THIS HOST\'S CLONES · NOTHING IN THE CLOUD CHANGES'));
    // What the last PULL did, with when: its receipt, here beside PULL (a-change-is-a-loop, clause 5).
    if (this.pulled !== null) {
      const said: string = this.pulled.said.length === 0 ? 'no output' : this.pulled.said.join(' · ');
      sources.append(pairs_make([[`PULLED · ${this.pulled.at.slice(11, 16)}`, said]]));
    }
    sources.append(commands);
    sources.append(el('p', 'tdc-prose tdc-quiet', 'MINE holds this host\'s working copies; SAVE writes them.'));
    return sources;
  }

  /**
   * Builds the SCRIPTS and SOURCES sections for the library view.
   *
   * @returns The library view elements.
   *
   * @example
   * ```ts
   * body.append(...this.library.library_make());
   * ```
   */
  public library_make(): HTMLElement[] {
    const scripts: HTMLElement = section_make('SCRIPTS', 'ss-col-wide', `${this.scripts.length} IN THE LIBRARY`);
    if (!this.libraryRead) {
      scripts.append(el('p', 'tdc-prose tdc-quiet', 'reading the library: ls /scripts'));
    } else if (this.scripts.length === 0) {
      scripts.append(el('p', 'tdc-prose', 'No scripts yet. Add a git repository as a source with `scripts add <name> <repo> [--folder <folder>]`; it is cloned to this host. /scripts/mine/ holds this host\'s own scripts.'));
    } else {
      const rows: HTMLElement = el('div', 'ss-scripts');
      for (const script of this.scripts) rows.append(this.scriptRow_make(script));
      scripts.append(rows);
    }
    scripts.append(el('p', 'tdc-prose tdc-quiet', 'A script declares what should exist. Open one to see its lines as steps, each with the state `play --status` reads from this host\'s records (not the cloud). Edits are saved to a working copy under /scripts/mine/; use git to send them back to a repository.'));
    return [scripts, this.sourcesSection_make()];
  }
}
