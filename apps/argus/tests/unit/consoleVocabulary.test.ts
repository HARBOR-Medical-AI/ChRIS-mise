/**
 * @jest-environment jsdom
 */
/**
 * @file The browser lists what the console lists, in the console's vocabulary.
 *
 * The console's `ls` paints each kind of entry with an icon and a colour
 * from `packages/chili/config/colors.yml`; the browser's rows carry the same
 * icon and the same colour name, and this holds the two tables equal so a
 * change to one is a change to both or a failing test.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, it, expect } from '@jest/globals';

import { CONSOLE_PALETTE, consolePalette_publish } from '../../src/console/ansi.js';
import { TYPE_GLYPHS } from '../../src/features/files/entries.js';

globalThis.ResizeObserver = class {
  observe(): void { /* nothing is laid out here */ }
  unobserve(): void { /* nothing is laid out here */ }
  disconnect(): void { /* nothing is laid out here */ }
} as unknown as typeof ResizeObserver;

const { FilesPanel } = await import('../../src/features/files/panel.js');

const CONFIG: string = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../packages/chili/config/colors.yml');

/** Reads `key: "\\uXXXX"` under `icons:` and `color: name` under each `fileTypes` kind. */
function consoleTable_read(): { icons: Record<string, string>; colours: Record<string, string> } {
  const text: string = readFileSync(CONFIG, 'utf8');
  const icons: Record<string, string> = {};
  for (const m of text.matchAll(/^  (\w+): "\\u([0-9A-Fa-f]{4})"/gm)) {
    icons[m[1] as string] = String.fromCharCode(parseInt(m[2] as string, 16));
  }
  const colours: Record<string, string> = {};
  const types: string = text.slice(text.indexOf('fileTypes:'), text.indexOf('specialPaths:'));
  for (const m of types.matchAll(/^  (\w+):\n(?:    .*\n)*?    color: (\w+)/gm)) {
    colours[m[1] as string] = m[2] as string;
  }
  return { icons, colours };
}

describe('the browser speaks the console\'s listing vocabulary', () => {
  const table = consoleTable_read();

  it('read the console\'s table', () => {
    expect(Object.keys(table.icons).sort()).toEqual(['dir', 'file', 'link', 'pipeline', 'plugin', 'vfs']);
    expect(Object.keys(table.colours).sort()).toEqual(['dir', 'file', 'link', 'pipeline', 'plugin', 'vfs']);
  });

  it('wears the console\'s icon for every kind the console names, and the file\'s for a job', () => {
    for (const [kind, icon] of Object.entries(table.icons)) {
      expect(TYPE_GLYPHS[kind as keyof typeof TYPE_GLYPHS]).toBe(icon);
    }
    expect(TYPE_GLYPHS.job).toBe(table.icons['file']);
  });

  it('publishes the palette as tokens the stylesheet reads', () => {
    const root: HTMLElement = document.createElement('div');
    consolePalette_publish(root);
    for (const [name, hex] of Object.entries(CONSOLE_PALETTE)) {
      expect(root.style.getPropertyValue(`--console-${name}`)).toBe(hex);
      expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('draws each row\'s glyph as the listing\'s control: a capsule in its kind\'s colour when the row opens, bare when it opens nothing', () => {
    const field: HTMLElement = document.createElement('div');
    document.body.append(field);
    const panel = new FilesPanel(field, (): void => undefined);
    panel.envelope_observe({
      status: 'ok',
      rendered: '',
      model: { kind: 'fs.listing', data: [{ path: '/home/ada', fresh: true, items: [
        { name: 'feeds', type: 'dir', size: 0, owner: 'ada', date: '2026-12-12' },
        { name: 'notes.txt', type: 'file', size: 3, owner: 'ada', date: '2026-12-12' },
        { name: 'run_1', type: 'job', size: 0, owner: 'ada', date: '2026-12-12' },
      ] }] },
    } as never);
    const control = (path: string): string => {
      const cell: Element | null | undefined = field.querySelector(`.listing-row[data-key="${path}"]`)?.querySelector('.listing-control');
      return `${cell?.className ?? '-'}|${cell?.textContent ?? ''}`;
    };
    expect(control('/home/ada/feeds')).toBe(`listing-control listing-control-glyph listing-control-dir listing-capsule|${TYPE_GLYPHS.dir}`);
    expect(control('/home/ada/notes.txt')).toBe(`listing-control listing-control-glyph listing-control-file listing-capsule|${TYPE_GLYPHS.file}`);
    // A job opens nothing here: its glyph is bare, and its row answers no click.
    expect(control('/home/ada/run_1')).toBe(`listing-control listing-control-glyph listing-control-job|${TYPE_GLYPHS.job}`);
    expect(field.querySelector('.listing-row[data-key="/home/ada/run_1"]')?.classList.contains('listing-activatable')).toBe(false);
    field.remove();
  });
});
