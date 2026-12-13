/**
 * @jest-environment jsdom
 */
/**
 * @file A files pane lets go of the content view on stage exactly once,
 * whichever way it leaves: the view's own CLOSE, or the pane itself closed
 * (a split Files pane holding a /bin diagram, whose release disposes the
 * diagram's scene and its graphics context).
 */
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, it, expect, jest } from '@jest/globals';

globalThis.ResizeObserver = class {
  observe(): void { /* nothing is laid out here */ }
  unobserve(): void { /* nothing is laid out here */ }
  disconnect(): void { /* nothing is laid out here */ }
} as unknown as typeof ResizeObserver;

const { browser_wire } = await import('../../src/app/browser.js');
const { PanelRoster } = await import('../../src/app/panes.js');
type FilesPanel = import('../../src/features/files/panel.js').FilesPanel;
type BrowserHooks = import('../../src/app/browser.js').BrowserHooks;

/** The files pane's template, read from the page. */
const TEMPLATE: string = ((): string => {
  const html: string = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const found: RegExpExecArray | null = /<template id="tpl-pane-files">([\s\S]*?)<\/template>/.exec(html);
  if (found === null) throw new Error('the page has no files pane template');
  return found[1] as string;
})();

/** A files pane built the way the surface builds one, with what the browser reaches of the host stood in. */
function pane_build(): { dispose: () => void; panel: FilesPanel } {
  const panels = new PanelRoster();
  const context = {
    panels,
    subjects: { pane_leave: (): void => undefined, regard_write: (): void => undefined },
    terminal: { line_note: (): void => undefined, line_run: (): void => undefined },
    client: { line_execute: async (): Promise<{ envelopes: unknown[] }> => ({ envelopes: [] }) },
  };
  const hooks: Partial<BrowserHooks> = {
    vfsUrl_build: (path: string): string => path,
    downloadUrl_build: (path: string): string => path,
    promptUser: (): string | null => null,
    promptHome_get: (): string | null => null,
    template_stamp: (): HTMLElement => {
      const holder: HTMLElement = document.createElement('div');
      holder.innerHTML = TEMPLATE;
      const mount: HTMLElement = holder.firstElementChild as HTMLElement;
      document.body.append(mount);
      return mount;
    },
    pane_find: (mount: HTMLElement, selector: string): HTMLElement => mount.querySelector<HTMLElement>(selector) ?? mount,
  };
  const browser = browser_wire(context as unknown as Parameters<typeof browser_wire>[0], hooks as BrowserHooks);
  const instance = browser.instance_build('files-2', false);
  const panel: FilesPanel | undefined = panels.get('files', 'files-2');
  if (panel === undefined) throw new Error('the pane registered no panel');
  return { dispose: instance.dispose, panel };
}

beforeEach((): void => { document.body.replaceChildren(); });

describe('a files pane releases its content view once', () => {
  it('closing the pane releases the diagram on stage, and nothing after runs it again', () => {
    const { dispose, panel } = pane_build();
    const release = jest.fn();
    panel.contentHtml_show('/bin/pipe', '', { diagram: true, release });
    expect(release).not.toHaveBeenCalled();
    dispose();
    expect(release).toHaveBeenCalledTimes(1);
    panel.listing_restore();
    panel.content_release();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('the view\'s own CLOSE releases it, and the pane closed after does not run it again', () => {
    const { dispose, panel } = pane_build();
    const release = jest.fn();
    panel.contentHtml_show('/bin/pipe', '', { diagram: true, release });
    document.querySelector<HTMLButtonElement>('.files-close-pill')?.click();
    expect(release).toHaveBeenCalledTimes(1);
    dispose();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('a view replaced releases the one it replaces, once', () => {
    const { dispose, panel } = pane_build();
    const first = jest.fn();
    const second = jest.fn();
    panel.contentHtml_show('/bin/a', '', { diagram: true, release: first });
    panel.contentHtml_show('/bin/b', '', { diagram: true, release: second });
    expect(first).toHaveBeenCalledTimes(1);
    dispose();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });
});
