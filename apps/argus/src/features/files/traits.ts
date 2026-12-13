/**
 * @file The columns of the files pane as listing traits: the browser's (name, size, owner, date, and the rest a listing carries) and the catalogue's. Built and held by the panel; reached through its face.
 *
 * Key components:
 * `FileTraits`: the browser's and the catalogue's columns.
 *
 * Typical usage:
 * ```ts
 * const traits: ReadonlyArray<ListingTrait<FileRow>> = this.traits.browserTraits_declare();
 * ```
 *
 * Dependencies: the panel's face (`FilesFace`), the entries (entries.ts).
 *
 * @module
 */
import { executableVersion_parse, type FsListingEntry, type FileRow, HOME_GLYPH, TYPE_GLYPHS, actionKind_derive, entryLook_derive, entry_isFolder } from './entries.js';
import type { FilesFace } from './face.js';
import { size_format } from '../dag/roster.js';
import type { ListingControl, ListingTrait } from '../roster/row.js';

/**
 * The files pane's columns: the browser's and the catalogue's.
 *
 * @example
 * ```ts
 * private readonly traits: FileTraits = new FileTraits(this.face);
 * ```
 */
export class FileTraits {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: FilesFace) {}

  /**
   * The row's CONTROL, as PACS's fold and the feed roster's OPEN: the kind's
   * own glyph — the console's folder, file, cog — a capsule when the row
   * opens (a directory enters, a file shows, a catalogue entry graphs),
   * bare when it opens nothing. No word: the glyph already says what the
   * row is, and what a press does follows from that. `..` is a directory
   * like any other, so it wears the folder; the way home wears the house.
   *
   * @returns The control, for the listing's declaration.
   *
   * @example
   * ```ts
   * control: this.traits.control_declare(),
   * ```
   */
  public control_declare(): ListingControl<FileRow> {
    const kind_read = (row: FileRow): FsListingEntry['type'] => (row.updir ? 'dir' : entryLook_derive(row.entry));
    return {
      width: '2.4em',
      face: 'glyph',
      kind_read,
      row_opens: (row: FileRow): boolean => row.updir || actionKind_derive(row.entry) !== null,
      text_read: (row: FileRow): string => (row.home === true ? HOME_GLYPH : !row.updir && this.face.denied.has(row.path) ? '⃠' : TYPE_GLYPHS[kind_read(row)]),
    };
  }

  /**
   * The browser's own columns: what a file is. The control (the kind's glyph) is the listing's, declared apart (`control_declare`).
   *
   * @returns The columns, in cap order.
   *
   * @example
   * ```ts
   * return this.catalogue ? this.traits.catalogueTraits_declare() : this.traits.browserTraits_declare();
   * ```
   */
  public browserTraits_declare(): ReadonlyArray<ListingTrait<FileRow>> {
    return [
      {
        key: 'name',
        label: 'NAME',
        className: 'files-name',
        // A floor so the name never collapses to a glyph in a narrow pane (a
        // DIR tile split to a third of the stage): it holds a readable width
        // and the pane scrolls to the rest rather than clipping the filename.
        width: 'minmax(12em, 1fr)',
        cell: (row: FileRow): string | HTMLElement => {
          const name: HTMLSpanElement = document.createElement('span');
          name.className = 'files-name';
          // A lead row is a control and carries its label on its capsule
          // (UP); a caption beside it would say the same thing twice.
          name.textContent = row.home === true ? '~' : row.entry.name;
          if (row.home === true) {
            // The way home says where home is, dimmed the way a link says
            // where it points.
            const where: HTMLSpanElement = document.createElement('span');
            where.className = 'files-target';
            where.textContent = row.path;
            name.appendChild(where);
            name.title = `home: ${row.path}`;
          }
          if (!row.updir && row.entry.type === 'link' && row.entry.target !== undefined) {
            // A link says where it points, the way `ls -l` does.
            const target: HTMLSpanElement = document.createElement('span');
            target.className = 'files-target';
            target.textContent = `→ ${row.entry.target}`;
            name.appendChild(target);
            name.title = row.entry.target;
          }
          return name;
        },
        compare: (row: FileRow): string => row.entry.name,
      },
      {
        key: 'type',
        shed: 2,
        label: 'TYPE',
        className: 'files-type',
        width: '6em',
        cell: (row: FileRow): string => (row.updir ? '' : row.entry.type),
      },
      {
        key: 'size',
        label: 'SIZE',
        className: 'files-size',
        width: '6em',
        cell: (row: FileRow): string => (row.updir || entry_isFolder(row.entry) ? '' : size_format(row.entry.size, { bare: true })),
        compare: (row: FileRow): number => row.entry.size,
      },
      {
        key: 'date',
        shed: 3,
        label: 'DATE',
        className: 'files-date',
        width: '7em',
        cell: (row: FileRow): string => (row.updir ? '' : row.entry.date.slice(0, 10)),
        compare: (row: FileRow): string => row.entry.date,
      },
      {
        key: 'owner',
        shed: 1,
        label: 'OWNER',
        className: 'files-owner',
        width: '10em',
        cell: (row: FileRow): string => (row.updir ? '' : row.entry.owner),
      },
    ];
  }

  /**
   * A catalogue's columns: what an executable is, not what a file is —
   * its name, its kind, and the version its name carries. Same control
   * as a browser (the cog shows the graph; the body selects).
   *
   * @returns The columns, in cap order.
   *
   * @example
   * ```ts
   * return this.catalogue ? this.traits.catalogueTraits_declare() : this.traits.browserTraits_declare();
   * ```
   */
  public catalogueTraits_declare(): ReadonlyArray<ListingTrait<FileRow>> {
    const browser: ReadonlyArray<ListingTrait<FileRow>> = this.browserTraits_declare();
    const leading: ReadonlyArray<ListingTrait<FileRow>> = browser.filter(
      (trait: ListingTrait<FileRow>): boolean => trait.key === 'name',
    );
    return [
      ...leading,
      {
        key: 'type',
        label: 'TYPE',
        className: 'files-type',
        width: '6em',
        cell: (row: FileRow): string => (row.updir ? '' : row.entry.type),
      },
      {
        key: 'version',
        label: 'VERSION',
        className: 'files-version',
        width: '7em',
        cell: (row: FileRow): string => (row.updir ? '' : executableVersion_parse(row.entry.name)),
        compare: (row: FileRow): string => executableVersion_parse(row.entry.name),
      },
    ];
  }
}
