/**
 * @file A file opened in the files pane (docs/aegis.adoc): its text read and shown (as source, rendered, or a table for CSV and TSV), an image, or why its bytes were refused, standing in place of the listing until it is closed; the listing comes back as it was. Built and held by the panel; reached through its face.
 *
 * Key components:
 * `FileContent`: a file's text, table, image or refusal, in place of the listing.
 *
 * Typical usage:
 * ```ts
 * this.content.content_show(path, text);
 * ```
 *
 * Dependencies: the panel's face (`FilesFace`), the entries (entries.ts).
 *
 * @module
 */
import { editExtension_extract } from '@fnndsc/menu';

import { csvTable_read, type CsvTable } from './csv.js';
import { type CsvRow, CSV_ROW_CAP, type PreviewProvider, downloadPill_build } from './entries.js';
import type { FilesFace } from './face.js';
import { JSON_FILE_PATTERN, jsonPretty_build } from './json.js';
import type { ListingStateParts } from '../roster/declaration.js';
import { Listing } from '../roster/listing.js';
import { more_wire } from '../roster/more.js';
import type { ListingTrait } from '../roster/row.js';
import { document_is, document_render } from '../view/document.js';

/**
 * A file opened in the files pane: its text, a table, an image, or why it was refused, in place of the listing.
 *
 * @example
 * ```ts
 * private readonly content: FileContent = new FileContent(this.face);
 * ```
 */
export class FileContent {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: FilesFace) {}

  /**
   * A table's frame: FILTER for the rows, RAW for the bytes as written, DOWNLOAD for the file itself (when the pane can
   * fetch it), CLOSE to leave the table.
   *
   * @param path - The file's path.
   * @param content - The file's text, for RAW.
   * @returns The frame.
   *
   * @example
   * ```ts
   * const frame: HTMLElement = this.tableFrame_make(path, content);
   * ```
   */
  private tableFrame_make(path: string, content: string): HTMLElement {
    const frame: HTMLElement = document.createElement('aside');
    frame.className = 'mode-frame';
    // A table's verbs live on its frame, as every field's do (aegis.adoc:
    // a-control-lives-where-it-acts): FILTER for the rows, RAW for the
    // bytes as written, DOWNLOAD for the file itself, CLOSE to leave the
    // table. A frame that carried FILTER alone, off and dim above a bright
    // fill, read as no verbs.
    const filter: HTMLButtonElement = document.createElement('button');
    filter.className = 'strategy-pill csv-filter rail-off';
    filter.textContent = 'FILTER OFF';
    filter.title = 'filter the table';
    const raw: HTMLButtonElement = document.createElement('button');
    raw.className = 'strategy-pill csv-raw';
    raw.textContent = 'RAW';
    raw.title = 'the bytes as written';
    raw.addEventListener('click', (): void => this.face.content_show(path, content));
    const closeBlock: HTMLButtonElement = document.createElement('button');
    closeBlock.className = 'strategy-pill csv-close';
    closeBlock.textContent = 'CLOSE';
    closeBlock.title = 'leave the table; the listing beneath returns';
    closeBlock.addEventListener('click', (): void => this.face.listing_restore());
    const fill: HTMLElement = document.createElement('span');
    fill.className = 'mode-fill';
    frame.append(filter, raw, fill);
    const provider: PreviewProvider | null = this.face.preview;
    if (provider !== null) {
      const download: HTMLButtonElement = document.createElement('button');
      download.className = 'strategy-pill csv-download';
      download.textContent = 'DOWNLOAD';
      download.title = 'save this file to your disk';
      download.addEventListener('click', (): void => provider.download(path));
      frame.append(download);
    }
    frame.append(closeBlock);
    return frame;
  }

  /**
   * Presents one file's content in place of the grid, with a CLOSE pill
   * returning to the last listing.
   *
   * @param path - The file's path, shown as the view's header.
   * @param content - The file content, already stripped of ANSI codes.
   */
  /**
   * Opens a delimited file as the table it is.
   *
   * A CSV is a table, and this surface renders every table through one
   * façade — so it is declared into the façade like every other listing,
   * caps from its header record, and gets the frame, the sort and the
   * filter for free. RAW shows the bytes, because sometimes the quoting is
   * the thing being read.
   *
   * @param path - The file's path, shown as the view's header.
   * @param content - The file's text.
   *
   * @example
   * ```ts
   * this.content.contentTable_show(...args);
   * ```
   */
  public contentTable_show(path: string, content: string): void {
    const table: CsvTable = csvTable_read(content, path);
    if (table.caps.length === 0) {
      this.face.content_show(path, content);
      return;
    }
    // A very large table is BOUNDED and says so, never silently cut.
    const shown: string[][] = table.rows.slice(0, CSV_ROW_CAP);
    const capped: boolean = table.rows.length > shown.length;

    this.face.contentRelease_run();
    this.face.contentShown = true;
    this.face.container.parentElement?.classList.add('content-view');
    this.face.container.replaceChildren();
    this.face.diagram_declare(false);

    const view: HTMLElement = document.createElement('section');
    view.className = 'files-content-view files-table-view';
    const header: HTMLElement = document.createElement('header');
    header.className = 'files-path files-content-header';
    const title: HTMLSpanElement = document.createElement('span');
    title.textContent = path;
    const state: HTMLSpanElement = document.createElement('span');
    state.className = 'pane-state';
    header.append(title, state);

    // The field a listing needs: a rule turning through an elbow into the
    // spine, the frame the façade mints its zone into, and the mount.
    const field: HTMLElement = document.createElement('div');
    field.className = 'files-table-field';
    const rule: HTMLElement = document.createElement('span');
    rule.className = 'field-rule';
    const strip: HTMLButtonElement = document.createElement('button');
    strip.className = 'mode-strip';
    strip.title = 'display modes';
    const elbow: HTMLElement = document.createElement('span');
    elbow.className = 'mode-elbow';
    const frame: HTMLElement = this.tableFrame_make(path, content);
    const mount: HTMLElement = document.createElement('div');
    mount.className = 'files-table-rows';
    field.append(rule, strip, elbow, frame, mount);
    view.append(header, field);
    this.face.container.appendChild(view);

    const traits: Array<ListingTrait<CsvRow>> = table.caps.map((cap: string, column: number): ListingTrait<CsvRow> => ({
      key: `c${column}`,
      label: cap.toUpperCase(),
      className: 'files-table-cell',
      cell: (row: CsvRow): string => row.cells[column] ?? '',
      width: 'minmax(6em, 1fr)',
    }));
    const listing: Listing<CsvRow> = new Listing<CsvRow>({
      mount,
      traits,
      key: (row: CsvRow): string => String(row.index),
      chrome: { root: view, prefix: 'csv' },
      state: (parts: ListingStateParts): string => {
        const words: string[] = [];
        // The filter's own summary already counts what it kept out of what
        // it was given, so the plain total would say the same number twice.
        if (parts.filter !== '') words.push(`${parts.filter} ROWS`);
        else words.push(capped
          ? `SHOWING ${shown.length} OF ${table.rows.length} ROWS`
          : `${table.rows.length} ROWS`);
        if (!table.headed) words.push('NO HEADER: COLUMNS NUMBERED');
        return words.join(' · ');
      },
      empty: (): HTMLElement => {
        const note: HTMLElement = document.createElement('div');
        note.className = 'files-note';
        note.textContent = 'NO ROWS';
        return note;
      },
    });
    listing.rows_set(
      [{ key: path, rows: shown.map((cells: string[], index: number): CsvRow => ({ index, cells })) }],
      { field: path },
    );
    this.face.contentRelease = (): void => { mount.replaceChildren(); };
  }

  /**
   * Builds the mode-toggle pills for a text content view: RAW/PRETTY for a
   * JSON file, and SOURCE/RENDERED for a Markdown or AsciiDoc document.
   *
   * @param path - The file's path.
   * @param content - The file's text.
   * @param structured - The pretty-printed JSON fragment, when active.
   * @param raw - Whether RAW mode was requested.
   * @param documentShown - Whether the path names a renderable document.
   * @param rendered - Whether the document is shown as its rendered page.
   * @returns The toggle buttons for the content header.
   */
  private contentPills_build(
    path: string,
    content: string,
    structured: DocumentFragment | null,
    raw: boolean,
    documentShown: boolean,
    rendered: boolean,
  ): HTMLElement[] {
    const pills: HTMLElement[] = [];
    if (structured !== null || (raw && JSON_FILE_PATTERN.test(path) && jsonPretty_build(content) !== null)) {
      const toggle: HTMLButtonElement = document.createElement('button');
      toggle.className = 'files-close-pill';
      toggle.textContent = structured !== null ? 'RAW' : 'PRETTY';
      toggle.addEventListener('click', (): void => { this.face.content_show(path, content, structured !== null); });
      pills.push(toggle);
    }
    if (documentShown) {
      const toggle: HTMLButtonElement = document.createElement('button');
      toggle.className = 'files-close-pill files-render-pill';
      toggle.textContent = rendered ? 'SOURCE' : 'RENDERED';
      toggle.title = rendered ? 'the document as written' : 'the document as its page';
      toggle.addEventListener('click', (): void => { this.face.content_show(path, content, false, !rendered); });
      pills.push(toggle);
    }
    return pills;
  }

  /**
   * Loads the rendered document view or syntax-highlighted source spans into
   * the content body once its engine resolves, if the body is still connected.
   *
   * @param body - The plain-text `<pre>` holding the view meanwhile.
   * @param path - The file's path.
   * @param content - The file's text.
   * @param documentPage - True to render as a document page, false to highlight source.
   */
  private contentBody_enhance(body: HTMLPreElement, path: string, content: string, documentPage: boolean): void {
    if (documentPage) {
      void document_render(path, content).then((article: HTMLElement | null): void => {
        if (article === null || !body.isConnected) return;
        article.classList.add('files-content');
        body.replaceWith(article);
        more_wire(article, { measures: true });
      }).catch((): void => undefined);
      return;
    }
    void import('../edit/syntax.js')
      .then((syntax) => syntax.sourceSpans_build(content, editExtension_extract(path)))
      .then((coloured: DocumentFragment | null): void => {
        if (coloured === null || !body.isConnected) return;
        const chip: Element | null = body.querySelector(':scope > .more-chip');
        body.replaceChildren(coloured);
        if (chip !== null) body.append(chip);
        body.classList.add('files-source');
      })
      .catch((): void => undefined);
  }

  /**
   * Shows a file's text. A JSON file is shown as the structure it is —
   * pretty-printed, its keys, strings, numbers and literals in their own
   * hues — with RAW for the bytes as written; one minified line of a
   * cohort manifest was unreadable as anything. A file that does not
   * parse, or is too large to lay out, is shown as it is. Source in a
   * language the editor knows is shown in its colours. A Markdown or
   * AsciiDoc document opens as its source, and RENDERED shows it as the
   * page it describes (SOURCE goes back).
   *
   * @param path - The file's path, shown as the view's header.
   * @param content - The file's text.
   * @param raw - Show the bytes as written even where a structure is known.
   * @param rendered - Show a document as its rendered page.
   *
   * @example
   * ```ts
   * this.content.content_show(...args);
   * ```
   */
  public content_show(path: string, content: string, raw: boolean = false, rendered: boolean = false): void {
    this.face.diagram_declare(false);
    this.face.contentShown = true;
    this.face.container.parentElement?.classList.add('content-view');
    this.face.container.replaceChildren();

    const header: HTMLElement = document.createElement('header');
    header.className = 'files-path files-content-header';
    const title: HTMLSpanElement = document.createElement('span');
    title.textContent = path;
    const closePill: HTMLButtonElement = document.createElement('button');
    closePill.className = 'files-close-pill';
    closePill.textContent = 'CLOSE';
    closePill.addEventListener('click', (): void => this.face.listing_restore());
    const body: HTMLPreElement = document.createElement('pre');
    body.className = 'files-content';
    const structured: DocumentFragment | null = raw || !JSON_FILE_PATTERN.test(path) ? null : jsonPretty_build(content);
    const documentShown: boolean = document_is(path);
    const pills: HTMLElement[] = this.contentPills_build(path, content, structured, raw, documentShown, rendered);
    header.append(title, ...downloadPill_build(this.face.preview, path), ...pills, closePill);
    if (structured !== null) {
      body.classList.add('files-json');
      body.append(structured);
    } else {
      body.textContent = content;
    }

    this.face.container.append(header, body);
    // The view scrolls without a scrollbar and says how many lines lie below.
    more_wire(body, { measures: true });
    if (structured !== null) return;
    // Colour and render land when their engines have loaded; the plain text
    // holds the view until then, and stays if this view has moved on.
    this.contentBody_enhance(body, path, content, documentShown && rendered);
  }

  /**
   * Presents a refused read in place of the file's contents.
   *
   * A file the operator may list but not read is ordinary: a feed shared
   * with them grants the listing, not the bytes. Rendering nothing made
   * that indistinguishable from an empty file, so the refusal is shown in
   * the session's own words, and the row is remembered as unreadable so
   * the listing carries the same news when it returns.
   *
   * A folder that would not list is shown the same way, under its own
   * lede: a listing refused inside a node's overlay has no bar of its own
   * to say so on, and the field already holds the node's rows.
   *
   * @param path - The file's path, shown as the view's header.
   * @param reason - What the session said when it refused.
   * @param lede - The headline: `READ REFUSED` for a file's bytes, `ACCESS DENIED` or `COULD NOT LIST` for a folder.
   *
   * @example
   * ```ts
   * this.content.contentRefused_show(...args);
   * ```
   */
  public contentRefused_show(path: string, reason: string, lede: string = 'READ REFUSED'): void {
    this.face.diagram_declare(false);
    this.face.denied.add(path);
    this.face.contentShown = true;
    this.face.container.parentElement?.classList.add('content-view');
    this.face.container.replaceChildren();

    const header: HTMLElement = document.createElement('header');
    header.className = 'files-path files-content-header files-content-refused';
    const title: HTMLSpanElement = document.createElement('span');
    title.textContent = path;
    const closePill: HTMLButtonElement = document.createElement('button');
    closePill.className = 'files-close-pill';
    closePill.textContent = 'CLOSE';
    closePill.addEventListener('click', (): void => this.face.listing_restore());
    header.append(title, closePill);

    const body: HTMLElement = document.createElement('div');
    body.className = 'files-refused';
    const headline: HTMLElement = document.createElement('p');
    headline.className = 'files-refused-lede';
    headline.textContent = lede;
    const said: HTMLElement = document.createElement('pre');
    said.className = 'files-refused-said';
    said.textContent = reason;
    body.append(headline, said);

    this.face.container.append(header, body);
  }

  /**
   * Presents one image in place of the grid, streamed from the daemon's
   * `/vfs` route, with a CLOSE pill returning to the last listing.
   *
   * @param path - The file's path, shown as the view's header.
   * @param url - The token-gated `/vfs` URL serving the image bytes.
   *
   * @example
   * ```ts
   * this.content.contentImage_show(...args);
   * ```
   */
  public contentImage_show(path: string, url: string): void {
    this.face.contentShown = true;
    this.face.container.parentElement?.classList.add('content-view');
    this.face.container.replaceChildren();

    const header: HTMLElement = document.createElement('header');
    header.className = 'files-path files-content-header';
    const title: HTMLSpanElement = document.createElement('span');
    title.textContent = path;
    const closePill: HTMLButtonElement = document.createElement('button');
    closePill.className = 'files-close-pill';
    closePill.textContent = 'CLOSE';
    closePill.addEventListener('click', (): void => this.face.listing_restore());
    header.append(title, ...downloadPill_build(this.face.preview, path), closePill);

    const image: HTMLImageElement = document.createElement('img');
    image.className = 'files-image';
    image.src = url;
    image.alt = path;

    this.face.container.append(header, image);
  }

  /**
   * Fills in a content view's summary text after the view is already up.
   *
   * A /bin entry's graph is fetched with the view on screen, and some
   * entries carry a summary above it. Rendering that when it arrives keeps
   * the view immediate rather than holding it back for the slower half.
   *
   * @param html - The summary, already escaped and marked up.
   *
   * @example
   * ```ts
   * this.content.contentText_set(...args);
   * ```
   */
  public contentText_set(html: string): void {
    const view: HTMLElement | null = this.face.container.querySelector<HTMLElement>('.files-content-view');
    if (view === null) return;
    const existing: HTMLElement | null = view.querySelector<HTMLElement>('.files-content');
    const body: HTMLElement = existing ?? document.createElement('pre');
    body.className = 'files-content';
    body.innerHTML = html;
    if (existing === null) {
      const header: HTMLElement | null = view.querySelector<HTMLElement>('.files-content-header');
      header?.after(body);
    }
  }
}
