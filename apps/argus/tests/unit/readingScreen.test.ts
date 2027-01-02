/**
 * @jest-environment jsdom
 */
/**
 * @file The reading screen and its host: a study opens on its first series and says so at once; views are added,
 * compared, linked and given back; a measurement is listed, saved and read again, one in pixels is kept out of the
 * report; what cannot be opened is said in words; and the host gives the display back as it found it.
 *
 * Seam: the drawing library is a stand-in that keeps each view's stack and index; the session answers from a table.
 */
import { afterEach, beforeAll, describe, it, expect, jest } from '@jest/globals';
import type { PacsStudyModel } from '@fnndsc/menu';

/** What a view of the stand-in library holds. */
class FakeViewport {
  public ids: string[] = [];
  public at: number = 0;
  public presentation: Record<string, unknown> = { zoom: 1, pan: [0, 0], rotation: 0, flipHorizontal: false };
  constructor(public readonly id: string, public readonly element: HTMLElement) {}
  getImageIds(): string[] { return this.ids; }
  getCurrentImageId(): string { return this.ids[this.at] ?? ''; }
  getCurrentImageIdIndex(): number { return this.at; }
  async setStack(ids: string[], at: number): Promise<string> { this.ids = ids; await this.setImageIdIndex(at); return ids[at] ?? ''; }
  async setImageIdIndex(at: number): Promise<string> {
    this.at = at;
    const detail = { imageId: this.ids[at], imageIdIndex: at, newImageIdIndex: at, viewportId: this.id };
    for (const name of ['STACK_NEW_IMAGE', 'IMAGE_RENDERED']) this.element.dispatchEvent(new CustomEvent(name, { detail }));
    return this.ids[at] ?? '';
  }
  getViewPresentation(): Record<string, unknown> { return this.presentation; }
  setViewPresentation(next: Record<string, unknown>): void { this.presentation = { ...this.presentation, ...next }; }
  getProperties(): Record<string, unknown> { return { voiRange: { lower: 0, upper: 100 }, invert: false }; }
  setProperties(): void { /* nothing drawn */ }
  resetProperties(): void { /* nothing drawn */ }
  resetCamera(): void { this.presentation = { zoom: 1, pan: [0, 0], rotation: 0, flipHorizontal: false }; }
  setCamera(): void { /* nothing drawn */ }
  render(): void { /* nothing drawn */ }
  getCanvas(): HTMLCanvasElement { return document.createElement('canvas'); }
  canvasToWorld([x, y]: [number, number]): number[] { return [x, y, 0]; }
  worldToCanvas([x, y]: [number, number, number]): number[] { return [x, y]; }
}

const viewports: Map<string, FakeViewport> = new Map();
let annotations: Array<Record<string, unknown>> = [];
const libraryEvents: EventTarget = new EventTarget();
const groups: Set<string> = new Set();
const named = new Proxy({}, { get: (_held, key): string => String(key) });
const core = {
  RenderingEngine: class {
    enableElement(given: { viewportId: string; element: HTMLElement }): void { viewports.set(given.viewportId, new FakeViewport(given.viewportId, given.element)); }
    disableElement(id: string): void { viewports.delete(id); }
    getViewport(id: string): FakeViewport | undefined { return viewports.get(id); }
    resize(): void { /* nothing drawn */ }
    render(): void { /* nothing drawn */ }
    destroy(): void { viewports.clear(); }
  },
  Enums: { Events: named, ViewportType: { STACK: 'stack' } },
  eventTarget: libraryEvents,
  imageLoader: { loadAndCacheImage: async (id: string): Promise<object> => ({ columns: 1, rows: 1, slope: 1, intercept: 0, getPixelData: (): number[] => [0], data: id.includes('cine') ? { NumberOfFrames: 20 } : {} }) },
  metaData: { get: (kind: string, id: string): unknown => kind === 'imagePlaneModule' && !id.includes('cine')
    ? { imagePositionPatient: [0, 0, Number(/(\d+)\.dcm/.exec(id)?.[1]) * 2 + (id.includes('/old/') ? 30 : 0)], rowCosines: [1, 0, 0], columnCosines: [0, 1, 0], columns: 10, rows: 10, columnPixelSpacing: 1, rowPixelSpacing: 1, frameOfReferenceUID: id.includes('/old/') ? 'B' : 'A' } : undefined,
  addProvider: (): void => undefined, removeProvider: (): void => undefined },
  utilities: { windowLevel: { toWindowLevel: (): object => ({ windowWidth: 100, windowCenter: 50 }) } },
};
const group = new Proxy({}, { get: (): (() => undefined) => (): undefined => undefined });
const tools = {
  ToolGroupManager: {
    createToolGroup: (name: string): unknown => { if (groups.has(name)) return undefined; groups.add(name); return group; },
    destroyToolGroup: (name: string): void => { groups.delete(name); },
  },
  StackScrollTool: { toolName: 'StackScroll' },
  Enums: { Events: named, MouseBindings: named },
  annotation: {
    config: { style: { setToolGroupToolStyles: (): void => undefined } },
    state: { getAllAnnotations: (): unknown[] => annotations, removeAnnotation: (id: string): void => { annotations = annotations.filter((one) => one['annotationUID'] !== id); libraryEvents.dispatchEvent(new Event('ANNOTATION_REMOVED')); } },
  },
};
jest.unstable_mockModule('../../src/features/image/cornerstoneLoad.js', () => ({ cornerstone_load: async (): Promise<unknown> => ({ core, tools, loader: {} }), TOOL_NAMES: {}, COLORMAP_NAMES: {}, toolConfig_derive: (): object => ({}), request_cancel: (): void => undefined }));
jest.unstable_mockModule('../../src/lcars/synth.js', () => ({ synthVoice: { preload: (): void => undefined, cue_play: (): void => undefined, pill_play: (): void => undefined } }));

const { ReadingScreen } = await import('../../src/features/reading/screen.js');
const { readingHost_wire } = await import('../../src/app/readingHost.js');

/** One study, each of its series with its number of files. */
function study_make(key: string, date: string, held: ReadonlyArray<readonly [string, number]>): PacsStudyModel {
  const study = { server: 'SITE', studyUID: key, patientId: 'P', patientName: '', birthDate: '', sex: 'F', date, description: `BRAIN ${key}`, accession: '', modalities: ['MR'], seriesCount: held.length, folderPath: `/PACS/${key}`, registeredAt: '2027-01-01T00:00:00Z' };
  return { study, others: [], othersComplete: true, series: held.map(([description, count], at) => ({ seriesUID: `${key}.${String(at)}`, number: at + 1, description, protocol: '', modality: count === 0 ? 'SR' : 'MR', images: count > 0, folderPath: `/PACS/${key}/${String(at)}-${description}`, registeredAt: '2027-01-01T00:00:00Z' })) } as unknown as PacsStudyModel;
}
const now: PacsStudyModel = study_make('new', '2026-12-29', [['LOCALIZER', 3], ['T1', 20], ['FLAIR', 20], ['cine', 1], ['REPORT', 0]]);
const before: PacsStudyModel = study_make('old', '2026-06-17', [['FLAIR', 20]]);
const lone: PacsStudyModel = study_make('lone', '2026-01-01', [['REPORT', 0]]);
now.others = [before.study];
before.others = [now.study];
const counts: Record<string, number> = { LOCALIZER: 3, T1: 20, FLAIR: 20, cine: 1 };
const asked: string[] = [];

/** Holds an answer back, for a test that looks at the wait. */
let held: (line: string) => Promise<void> = async (): Promise<void> => undefined;

/** The session: studies and series from the table, a refusal for any other. */
async function ask(line: string): Promise<never> {
  asked.push(line);
  await held(line);
  const path: string = /(\/PACS\/[^'" ]+)/.exec(line)?.[1] ?? '';
  const answer = (kind: string, data: unknown): never => ({ envelopes: [{ rendered: '', renderedErr: '', model: { kind, data } }] }) as never;
  if (line.startsWith('pacs images')) {
    const count: number = counts[path.split('-').pop() ?? ''] ?? 0;
    return answer('pacs.images', { folderPath: path, files: Array.from({ length: count }, (_, at) => `${path}/${String(at)}.dcm`), order: 'filename', bytes: 1 });
  }
  const found: PacsStudyModel | undefined = [now, before, lone].find((one) => `${path}/`.startsWith(`${one.study.folderPath}/`));
  return found === undefined ? ({ envelopes: [{ rendered: '', renderedErr: 'study: no study in ChRIS is there' }] } as never) : answer('pacs.study', found);
}

const settle = async (): Promise<void> => { for (let turn: number = 0; turn < 30; turn++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const said = (root: ParentNode, selector: string): string[] => [...root.querySelectorAll<HTMLElement>(selector)].filter((one) => !one.hidden).map((one) => one.textContent ?? '');
const press = (root: ParentNode, selector: string, words: string): void => {
  const found = [...root.querySelectorAll<HTMLElement>(selector)].find((one) => one.textContent?.includes(words) === true);
  if (found === undefined) throw new Error(`no ${words} among ${said(root, selector).join(', ')}`);
  found.click();
};
const tool = (root: ParentNode, key: string): void => { root.querySelector<HTMLElement>(`button[data-tool="${key}"]`)?.click(); };

const noted: string[] = [];
const saved: string[] = [];
let screen: InstanceType<typeof ReadingScreen> | null = null;
async function screen_open(which: string): Promise<HTMLElement> {
  screen = new ReadingScreen({
    line_ask: ask, url_resolve: (path) => `http://host${path}`, home_get: () => '/home/ann', file_put: async (path) => { saved.push(path); return 201; },
    screen_leave: () => undefined, pane_open: () => undefined, process_open: () => undefined, line_note: (line) => { noted.push(line); }, press_sound: () => undefined,
  });
  document.body.append(screen.root);
  await screen.study_open(which);
  await settle();
  return screen.root;
}

beforeAll(() => {
  (globalThis as Record<string, unknown>)['ResizeObserver'] = class { observe(): void { /* no layout here */ } disconnect(): void { /* none */ } };
  (window as unknown as Record<string, unknown>)['matchMedia'] = (): object => ({ matches: false, addEventListener: (): void => undefined });
  (globalThis as Record<string, unknown>)['IntersectionObserver'] = class { observe(): void { /* no layout here */ } unobserve(): void { /* none */ } disconnect(): void { /* none */ } };
  (globalThis as Record<string, unknown>)['ImageData'] = class {};
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  globalThis.fetch = (async () => ({ ok: false, status: 404 })) as never;
});
afterEach(() => { screen?.screen_dispose(); screen = null; annotations = []; asked.length = 0; noted.length = 0; saved.length = 0; });

describe('the reading screen', () => {
  it('opens a study on its first series that is not a planning one, at the middle image', async () => {
    const root = await screen_open('/PACS/new');
    expect(said(root, '.rd-cap')).toEqual(['T111 / 20']);
    expect(said(root, '.rd-top-views')).toEqual(['1 VIEW']);
    expect(root.querySelectorAll('.rd-card')).toHaveLength(5);
    expect(asked.slice(0, 2).every((line) => line.startsWith('pacs study'))).toBe(true);
  });

  it('opens on the series a path names', async () => {
    const root = await screen_open('/PACS/new/2-FLAIR');
    expect(said(root, '.rd-cap')).toEqual(['FLAIR11 / 20']);
  });

  it('gives each image of a file of many a place of its own, counted from 1', async () => {
    const root = await screen_open('/PACS/new');
    press(root, '.rd-card', 'CINE');
    await settle();
    expect(said(root, '.rd-cap')).toEqual(['CINE11 / 20']);
    const ids: string[] = [...viewports.values()][0]?.ids ?? [];
    expect([ids[0]?.slice(-8), ids[19]?.slice(-9)]).toEqual(['&frame=1', '&frame=20']);
  });

  it('fills more views, and compares with the other study, linked from where both stood', async () => {
    const root = await screen_open('/PACS/new');
    press(root, '.rd-card', 'FLAIR');
    await settle();
    tool(root, 'layout');
    press(root, '.rd-choice', '4 VIEWS');
    await settle();
    expect(said(root, '.rd-top-views')).toEqual(['4 VIEWS']);
    expect(viewports.size).toBe(4);
    press(root, 'button', 'COMPARE');
    await settle();
    expect(said(root, '.rd-top-views')).toEqual(['2 VIEWS • SCROLL LINKED']);
    expect(said(root, '.rd-cap').map((one) => one.slice(0, 10))).toEqual(['2026-06-17', '2026-12-29']);
    const [older, newer] = [...root.querySelectorAll('.rd-pixels')].map((pixels) => [...viewports.values()].find((one) => one.element === pixels));
    await newer?.setImageIdIndex(14);
    await settle();
    expect([older?.at, newer?.at]).toEqual([14, 14]);
    press(root, 'button', 'END COMPARE');
    await settle();
    expect(said(root, '.rd-top-views')).toEqual(['1 VIEW']);
  });

  it('lists what is measured, and keeps what is in pixels out of the report', async () => {
    const root = await screen_open('/PACS/new');
    const id: string = [...viewports.values()][0]?.getCurrentImageId() ?? '';
    annotations = [{ annotationUID: 'u', metadata: { toolName: 'Length', referencedImageId: id }, data: { cachedStats: { i: { length: 32, unit: 'px' } } } }];
    libraryEvents.dispatchEvent(new Event('ANNOTATION_COMPLETED'));
    await settle();
    expect(said(root, '.rd-measure-value')).toEqual(['LENGTH 32.0 px']);
    press(root, '.rd-act', 'SAVE');
    await settle();
    expect(said(root, '.rd-measures-said')).toEqual(['NOTHING SAVED · 1 IN PIXELS LEFT OUT']);
    expect(saved).toEqual([]);
    root.querySelector<HTMLElement>('.rd-measure button:last-child')?.click();
    await settle();
    expect(annotations).toEqual([]);
  });

  it('runs a bar over every wait on the session: another study, one beside it, the pictures of its series', async () => {
    const root = await screen_open('/PACS/new');
    const waits = (): string[] => said(root, '.wait-progress');
    expect(waits()).toEqual([]);
    /** Holds back the answers that name some words, until let go. */
    const answers_hold = (words: string): (() => void) => {
      let go: () => void = () => undefined;
      const gate: Promise<void> = new Promise((resolve) => { go = resolve; });
      held = (line) => (line.includes(words) ? gate : Promise.resolve());
      return go;
    };
    /** Makes a press whose answer is held back: what the bars say meanwhile, and that none is left after. */
    const wait_see = async (words: string, act: () => void): Promise<string[]> => {
      const go = answers_hold(words);
      act();
      await settle();
      const seen: string[] = waits();
      go();
      await settle();
      expect(waits()).toEqual([]);
      return seen;
    };

    expect(await wait_see('/PACS/old', () => { press(root, 'button', 'COMPARE'); })).toContain('OPENING 2026-06-17');
    press(root, 'button', 'END COMPARE');
    await settle();
    expect(await wait_see('/PACS/old', () => { press(root, '.rd-study', '2026-06-17'); })).toContain('OPENING 2026-06-17');
    expect(await wait_see('--look', () => { press(root, '.rd-study', '2026-12-29'); })).toEqual(['FINDING PICTURES']);
    expect(await wait_see('pacs images', () => { press(root, '.rd-card', 'FLAIR'); })).toEqual(['OPENING FLAIR']);
    held = async () => undefined;
  });

  it('never shows one study under another\'s name: the picture is away until the named series has one', async () => {
    const root = await screen_open('/PACS/new');
    const drawn = (): Array<string | undefined> => [...root.querySelectorAll<HTMLElement>('.rd-view')].map((view) => view.dataset['drawn']);
    expect(drawn()).toEqual(['true']);
    let go: () => void = () => undefined;
    const gate: Promise<void> = new Promise((resolve) => { go = resolve; });
    held = (line) => (line.startsWith('pacs images') && line.includes('/PACS/old') ? gate : Promise.resolve());
    press(root, 'button', 'COMPARE');
    await settle();
    expect(said(root, '.rd-cap')[0]).toContain('2026-06-17');
    expect(drawn()).toEqual(['false', 'true']);
    // Drawing again what the library still holds does not bring it back.
    root.querySelector('.rd-view .rd-pixels')?.dispatchEvent(new CustomEvent('IMAGE_RENDERED'));
    expect(drawn()[0]).toBe('false');
    go();
    await settle();
    expect(drawn()).toEqual(['true', 'true']);
    held = async () => undefined;
  });

  it('says in words what it cannot open', async () => {
    expect(said(await screen_open('/PACS/none'), '.rd-refused')[0]).toContain('no study in ChRIS is there');
    screen?.screen_dispose();
    expect(said(await screen_open('/PACS/lone'), '.rd-refused')[0]).toContain('NO IMAGES IN THIS STUDY');
  });
});

describe('its host', () => {
  it('takes the whole display, leaves on Esc, and gives the display back as it was', async () => {
    const shown: string[] = [];
    const host = readingHost_wire({ client: { line_execute: ask }, terminal: { line_note: (line: string): void => { noted.push(line); } } } as never, {
      url_resolve: (path: string) => path, home: () => '/home/ann', studies_show: () => { shown.push('studies'); }, image_open: () => undefined, process_open: (folder: string) => { shown.push(folder); },
    } as never);
    document.title = 'ARGUS';
    expect(host.study_open('')).toContain('study <folder>');
    expect(host.active_is()).toBe(false);
    host.study_open('/PACS/new/');
    await settle();
    expect([host.active_is(), document.body.dataset['takeover'], document.title]).toEqual([true, 'study', 'ARGUS · STUDY']);
    host.study_open('/PACS/old');
    await settle();
    expect(document.querySelectorAll('.rd-screen')).toHaveLength(1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect([host.active_is(), document.body.dataset['takeover'], document.title]).toEqual([false, undefined, 'ARGUS']);
    host.study_open('/PACS/new');
    await settle();
    press(document, 'button', 'PROCESS');
    expect(shown).toEqual(['studies', '/PACS/new']);
  });
});
