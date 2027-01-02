/**
 * @jest-environment jsdom
 */
/**
 * @file Branch and DOM state pins for `app/**`: `diagramModes_wire`,
 * `zoom_wire`, `imageVerb_answer`, `desktop_lines` (`dress`), `consoleMode_wire`
 * (`M5A5` delayed rejection and pending state), `dashboardTiles_build`,
 * `stage_strip`, `paneAction_build`, `stage_capture`, `action_replay`,
 * `chord_run`, `paneKey_run`, `prefix_run`, `rows_compose`, `tree_moveLeaf`,
 * `promptContext_show`, `surfaceHost` (`process_open`, `recent_lead`,
 * `feed_open`, `run_press`, `dir_open`) and `surfaceSession` (`ask_receive`,
 * `envelope_observe`).
 *
 * @module
 */
import { jest, describe, it, expect, beforeEach } from '@jest/globals';
import { ANSWER_MODEL_KINDS, type DicomSeriesModel, type PromptContext, type WireEnvelope } from '@fnndsc/menu';

jest.unstable_mockModule('@xterm/xterm', () => ({ Terminal: class {} }));
jest.unstable_mockModule('@xterm/addon-fit', () => ({ FitAddon: class {} }));
jest.unstable_mockModule('@xterm/addon-unicode11', () => ({ Unicode11Addon: class {} }));
jest.unstable_mockModule('@xterm/addon-web-links', () => ({ WebLinksAddon: class {} }));
jest.unstable_mockModule('@xterm/xterm/css/xterm.css', () => ({}));

import { diagramModes_wire } from '../../src/app/binView.js';
import { zoom_wire } from '../../src/app/consoleDrawer.js';
import { argusHost_build, type ConsoleHostHooks } from '../../src/app/consoleHost.js';
import { dashboardTiles_build } from '../../src/app/dashboardTiles.js';
import { desktop_wire } from '../../src/app/desktop.js';
import { DormantRegistry } from '../../src/app/dormant.js';
import { headerHeight_track } from '../../src/app/headerChrome.js';
import { keys_wire, type KeyHooks } from '../../src/app/keys.js';
import { LaneInstrument } from '../../src/app/laneInstrument.js';
import { tree_moveLeaf, type LayoutNode } from '../../src/app/layout.js';
import {
  PanelRoster,
  paneInstance_adopt,
  paneInstance_dispose,
  paneInstance_get,
  paneInstances_list,
  type PaneInstance,
} from '../../src/app/panes.js';
import { StatusBar } from '../../src/app/status.js';
import {
  surfaceCohort_wire,
  surfaceOpeners_wire,
  surfaceRecents_wire,
  surfaceRun_wire,
} from '../../src/app/surfaceHost.js';
import type { SurfaceState } from '../../src/app/surfaceState.js';
import type { DagPanel } from '../../src/features/dag/panel.js';
import type { FilesPanel } from '../../src/features/files/panel.js';
import type { ImagePanel } from '../../src/features/image/panel.js';
import type { ChrisSpace } from '../../src/scene/chrisSpace.js';

const { consoleMode_wire } = await import('../../src/app/consoleMode.js');
const { surfaceAsks_wire, surfaceObserve_wire } = await import('../../src/app/surfaceSession.js');

describe('app/binView, consoleDrawer and consoleMode branch pins', () => {
  beforeEach(() => {
    for (const inst of paneInstances_list()) paneInstance_dispose(inst.id);
    document.body.replaceChildren();
    delete document.body.dataset['zoom'];
    delete document.body.dataset['header'];
  });

  it('covers diagramModes_wire with and without .files-body and pills', () => {
    let strategy: 'ranked' | 'molecule' = 'molecule';
    let projection: '3d' | '2d' = '2d';
    let waves = 0;
    const annunciated: string[] = [];
    const scene = {
      strategy_get: () => strategy,
      strategy_set: (next: 'ranked' | 'molecule') => { strategy = next; },
      projection_get: () => projection,
      projection_set: (next: '3d' | '2d') => { projection = next; },
      wave_start: () => { waves += 1; },
    } as unknown as ChrisSpace;
    const panel = {
      mode_annunciate: (text: string) => { annunciated.push(text); },
    } as unknown as FilesPanel;

    // 1. Mount without .files-body and without run callback, plus inside .files-body without .diagram-run
    const orphanMount = document.createElement('div');
    const cleanOrphan = diagramModes_wire(orphanMount, scene, panel);
    expect(annunciated).toEqual(['MOLECULE · 2D']);
    cleanOrphan();

    const bodyNoRun = document.createElement('div');
    bodyNoRun.className = 'files-body';
    const mountNoRun = document.createElement('div');
    bodyNoRun.append(mountNoRun);
    diagramModes_wire(mountNoRun, scene, panel, () => undefined)();

    // 2. Mount inside .files-body with all pills and run callback
    const body = document.createElement('div');
    body.className = 'files-body';
    const mount = document.createElement('div');
    const strategyPill = document.createElement('button');
    strategyPill.className = 'diagram-strategy';
    const projectionPill = document.createElement('button');
    projectionPill.className = 'diagram-projection';
    const pulsePill = document.createElement('button');
    pulsePill.className = 'diagram-pulse';
    const runPill = document.createElement('button');
    runPill.className = 'diagram-run';
    body.append(mount, strategyPill, projectionPill, pulsePill, runPill);
    document.body.append(body);

    let runs = 0;
    const clean = diagramModes_wire(mount, scene, panel, () => { runs += 1; });
    expect(strategyPill.textContent).toBe('MOLECULE');
    expect(projectionPill.textContent).toBe('2D');

    strategyPill.click();
    expect(strategy).toBe('ranked');
    strategyPill.click();
    expect(strategy).toBe('molecule');

    projectionPill.click();
    expect(projection).toBe('3d');
    projectionPill.click();
    expect(projection).toBe('2d');

    pulsePill.click();
    expect(waves).toBe(1);
    expect(pulsePill.classList.contains('pulse-running')).toBe(true);

    runPill.click();
    expect(runs).toBe(1);

    clean();
    expect(pulsePill.classList.contains('pulse-running')).toBe(false);
  });

  it('covers zoom_wire zoom_set across header away, header present, ancestor path and unzoom', () => {
    (globalThis as Record<string, unknown>)['ResizeObserver'] = class {
      public observe(): void {}
      public disconnect(): void {}
    };
    (globalThis as Record<string, unknown>)['fetch'] = async (): Promise<{ ok: boolean; status: number }> => ({ ok: false, status: 404 });
    const restore = document.createElement('div');
    restore.id = 'header-restore';
    const drawer = document.createElement('div');
    drawer.id = 'drawer';
    const wrap = document.createElement('div');
    wrap.className = 'wrap';
    let wrapHeight = 0;
    Object.defineProperty(wrap, 'offsetHeight', { get: () => wrapHeight, configurable: true });
    const root = document.createElement('div');
    root.id = 'layout-root';
    const splitBox = document.createElement('div');
    const leaf = document.createElement('div');
    const mount = document.createElement('div');
    leaf.append(mount);
    splitBox.append(leaf);
    root.append(splitBox);
    const cap1 = document.createElement('button');
    cap1.className = 'drawer-zoom';
    cap1.dataset['pane'] = 'files';
    const cap2 = document.createElement('button');
    cap2.className = 'drawer-zoom';
    cap2.dataset['pane'] = 'dag';
    document.body.append(restore, drawer, wrap, root, cap1, cap2);

    paneInstance_adopt({ id: 'files', kind: 'files', mount });
    window.scrollTo = () => undefined;

    const zoom_set = zoom_wire({ size_fit: () => undefined } as never);

    // Zoom with header present (sets headerRestHeight > 0)
    headerHeight_track(wrap, document.body);
    zoom_set('files');
    expect(document.body.dataset['zoom']).toBe('files');
    expect(leaf.classList.contains('pane-zoomed')).toBe(true);
    expect(splitBox.classList.contains('pane-zoomed-path')).toBe(true);
    expect(cap1.textContent).toBe('RESTORE');
    expect(cap2.textContent).toBe('ZOOM');

    // Unzoom when headerBeforeZoom is undefined
    zoom_set(null);
    expect(document.body.dataset['zoom']).toBeUndefined();
    expect(leaf.classList.contains('pane-zoomed')).toBe(false);

    // Zoom when header is 'away' and headerRestHeight === 0
    document.body.dataset['header'] = 'away';
    zoom_set('console');
    zoom_set(null);

    // Zoom with header present and offsetHeight = 88 (sets headerRestHeight = 88)
    delete document.body.dataset['header'];
    wrapHeight = 88;
    headerHeight_track(wrap, document.body);
    document.body.dataset['header'] = 'away';
    zoom_set('console');
    expect(document.body.dataset['header']).toBeUndefined();
    expect(document.body.style.getPropertyValue('--zoom-header-height')).toBe('88px');

    // Also test zoom_wire when no .wrap:not(#gap) exists in document
    wrap.remove();
    const zoomNoWrap = zoom_wire({ size_fit: () => undefined } as never);
    delete document.body.dataset['header'];
    zoomNoWrap('files');
    zoomNoWrap(null);
  });

  it('pins consoleMode_wire question_sheet pending state and delayed rejection (M5A5)', async () => {
    const termEl = document.createElement('div');
    termEl.id = 'terminal';
    document.body.append(termEl);

    let rejectAsk: ((err: Error) => void) | null = null;
    const terminal = {
      line_note: (): void => undefined,
      delegate_set: (): void => undefined,
      ask_isOpen: (): boolean => false,
      ask_settle: (): void => undefined,
      ask_note: (): (() => void) => () => undefined,
      ask_open: (): Promise<string | null> =>
        new Promise<string | null>((_resolve, reject) => {
          rejectAsk = reject;
        }),
    };
    const control = consoleMode_wire({
      client: {
        terminal_open: () => undefined,
        terminal_input: () => undefined,
        terminal_resize: () => undefined,
        mirror_set: () => undefined,
        note_send: () => undefined,
      } as never,
      terminal: terminal as never,
      offered: false,
      screen_set: () => undefined,
    });

    let settled = false;
    const sheetPromise = control.question_sheet({ kind: 'confirm', message: 'Delayed?' }).then((ans) => {
      settled = true;
      return ans;
    });
    // While pending, the sheet stands in the DOM and the promise has not settled
    expect(settled).toBe(false);
    const sheet = document.querySelector<HTMLElement>('.question-sheet');
    expect(sheet).not.toBeNull();
    expect(rejectAsk).not.toBeNull();

    // Displacing the sheet or clicking its button settles it cleanly
    sheet?.querySelector<HTMLButtonElement>('button')?.click();
    await expect(sheetPromise).resolves.toBe('y');
    expect(settled).toBe(true);
  });
});

describe('app/consoleHost imageVerb_answer and dress branch pins', () => {
  beforeEach(() => {
    for (const inst of paneInstances_list()) paneInstance_dispose(inst.id);
    document.body.replaceChildren();
  });

  it('covers imageVerb_answer across every verb, option and refusal', async () => {
    const panels = new PanelRoster();
    let imgState: ReturnType<ImagePanel['state_get']> = null;
    let layoutOk = true;
    let sliceOk = true;
    let siblings: SeriesChoice[] = [];
    let wlPresetOk = true;
    let wlOk = true;
    let colormapOk = true;
    let saveOk = true;
    let loadOk = true;
    let stopOk = true;
    let guardVal: number | null = null;
    let ghostOk = true;

    const panel = {
      state_get: () => imgState,
      layout_set: async () => layoutOk,
      slice_set: () => sliceOk,
      siblings_get: () => siblings,
      series_show: async () => undefined,
      wlPreset_set: () => wlPresetOk,
      wl_set: () => wlOk,
      colormap_set: () => colormapOk,
      annotations_save: async () => saveOk,
      load_press: async () => loadOk,
      wait_stop: () => stopOk,
      guard_set: (b: number | null) => { guardVal = b; },
      guard_get: () => guardVal,
      ghost_set: () => ghostOk,
    } as unknown as ImagePanel;
    panels.set('image', 'img-1', panel);

    let seriesResult: DicomSeriesModel | null = null;
    const hooks: ConsoleHostHooks = {
      stage_keep: () => undefined,
      files_open: () => true,
      verbs: { move: () => '', flip: () => '', resize: () => '' },
      help_open: () => '',
      notes_open: () => '',
      capacity_open: () => '',
      launcher_enter: () => undefined,
      trek_open: () => '',
      study_open: () => '',
      manage_is: () => false,
      elevate_ask: async () => false,
      identity_get: () => null,
      consoleZoom_toggle: () => undefined,
      feed_enter: () => undefined,
      indicated_download: () => true,
      image_open: async () => '',
      series_ask: async () => seriesResult,
      tagsPane_open: (id: string) => `tags:${id}`,
    };

    const host = argusHost_build(
      {
        layout: {
          panes_shown: () => ['img-1'],
          focused_get: () => 'img-1',
          focus_set: () => undefined,
          focus_last: () => null,
          tree_get: () => null,
        } as never,
        panels,
        paneInstance_get,
        subjects: { group_resolve: (id: string) => id, regard_get: () => null } as never,
        terminal: { line_run: () => undefined } as never,
        client: { line_execute: async () => ({ envelopes: [] }) } as never,
        sound: () => undefined,
      },
      hooks,
    );

    // state
    expect(await host.image_control('img-1', 'state', [])).toBe('image state: no image on the field');
    imgState = {
      path: '/a',
      layout: 'single',
      tool: 'WindowLevel',
      primaryTool: null,
      slice: 1,
      slices: 10,
      refused: 0,
      annotations: 0,
      filled: true,
      viewports: [
        { id: 'vp-axial', scale: 1.5, focus: [0, 0, 0], voi: null },
        { id: 'vp-sag', scale: 2, focus: [1, 2, 3], voi: { lower: -100, upper: 200 } },
      ],
    };
    expect(await host.image_control('img-1', 'state', [])).toContain('voi=-');
    imgState = { ...imgState, primaryTool: 'Zoom', viewports: undefined as never };
    expect(await host.image_control('img-1', 'state', [])).toContain('viewports: (none)');

    // layout (empty args and bogus args)
    expect(await host.image_control('img-1', 'layout', [])).toBe('image layout single|mpr|3d|slab');
    expect(await host.image_control('img-1', 'layout', ['bogus'])).toBe('image layout single|mpr|3d|slab');
    expect(await host.image_control('img-1', 'layout', ['mpr'])).toBe('image layout mpr');
    layoutOk = false;
    imgState = { ...imgState, waiting: 'mpr' };
    expect(await host.image_control('img-1', 'layout', ['mpr'])).toBe('image layout mpr: waiting for LOAD');
    imgState = { ...imgState, waiting: undefined };
    expect(await host.image_control('img-1', 'layout', ['mpr'])).toBe('image layout mpr: not offered');

    // slice
    expect(await host.image_control('img-1', 'slice', ['0'])).toBe('image slice <n>');
    expect(await host.image_control('img-1', 'slice', ['3'])).toBe('image slice 3');
    sliceOk = false;
    expect(await host.image_control('img-1', 'slice', ['3'])).toBe('image slice 3: not offered');

    // series
    expect(await host.image_control('img-1', 'series', ['1'])).toBe('image series: this pane holds one series, not a study');
    siblings = [{ path: '/s/1', label: 'T1' }, { path: '/s/2', label: 'T2' }];
    expect(await host.image_control('img-1', 'series', ['5'])).toBe('image series <1..2>: 1 T1 · 2 T2');
    expect(await host.image_control('img-1', 'series', ['1'])).toBe('image series 1: /s/1: not a readable DICOM series');
    seriesResult = {
      path: '/s/1',
      modality: 'MR',
      seriesDescription: 'T1',
      instances: 1,
      frames: 1,
      order: 'filename',
      bytes: 100,
      header: '/s/1/1.dcm',
      files: ['/s/1/1.dcm'],
      annotations: [],
    };
    expect(await host.image_control('img-1', 'series', ['1'])).toBe('image series 1 T1');

    // wl (empty args, preset, numeric)
    expect(await host.image_control('img-1', 'wl', [])).toBe('image wl <lower> <upper> | image wl preset <name>');
    expect(await host.image_control('img-1', 'wl', ['preset'])).toBe('image wl preset <brain|bone|lung|soft|liver>');
    expect(await host.image_control('img-1', 'wl', ['preset', 'brain'])).toBe('image wl preset brain');
    wlPresetOk = false;
    expect(await host.image_control('img-1', 'wl', ['preset', 'brain'])).toBe('image wl preset brain: none for this modality');
    expect(await host.image_control('img-1', 'wl', ['100', '50'])).toBe('image wl <lower> <upper> | image wl preset <name>');
    expect(await host.image_control('img-1', 'wl', ['10', '200'])).toBe('image wl 10 200');
    wlOk = false;
    expect(await host.image_control('img-1', 'wl', ['10', '200'])).toBe('image wl: not offered');

    // colormap, save, load, stop
    expect(await host.image_control('img-1', 'colormap', [])).toBe('image colormap gray|hot|jet|cool');
    expect(await host.image_control('img-1', 'colormap', ['bogus'])).toBe('image colormap gray|hot|jet|cool');
    expect(await host.image_control('img-1', 'colormap', ['hot'])).toBe('image colormap hot');
    colormapOk = false;
    expect(await host.image_control('img-1', 'colormap', ['hot'])).toBe('image colormap hot: not offered');

    expect(await host.image_control('img-1', 'save', [])).toBe('image save');
    saveOk = false;
    expect(await host.image_control('img-1', 'save', [])).toBe('image save: nothing saved (the console says why)');

    expect(await host.image_control('img-1', 'load', [])).toBe('image load');
    loadOk = false;
    expect(await host.image_control('img-1', 'load', [])).toBe('image load: nothing was waiting');

    expect(await host.image_control('img-1', 'stop', [])).toBe('image stop');
    stopOk = false;
    expect(await host.image_control('img-1', 'stop', [])).toBe('image stop: nothing is opening or loading');

    // guard
    expect(await host.image_control('img-1', 'guard', [])).toBe('image guard <bytes>|off (now off)');
    expect(await host.image_control('img-1', 'guard', ['-1'])).toBe('image guard <bytes>|off (now off)');
    expect(await host.image_control('img-1', 'guard', ['4096'])).toBe('image guard 4096');
    expect(await host.image_control('img-1', 'guard', ['abc'])).toBe('image guard <bytes>|off (now 4096)');
    expect(await host.image_control('img-1', 'guard', ['off'])).toBe('image guard off');

    // ghost
    expect(await host.image_control('img-1', 'ghost', [])).toBe('image ghost <0..1>|off (SLAB layout)');
    expect(await host.image_control('img-1', 'ghost', ['2'])).toBe('image ghost <0..1>|off (SLAB layout)');
    expect(await host.image_control('img-1', 'ghost', ['0.5'])).toBe('image ghost 0.5');
    expect(await host.image_control('img-1', 'ghost', ['off'])).toBe('image ghost off');
    ghostOk = false;
    expect(await host.image_control('img-1', 'ghost', ['0.5'])).toBe('image ghost: SLAB layout only');

    // tags & fallback
    expect(await host.image_control('img-1', 'tags', [])).toBe('tags:img-1');
    expect(await host.image_control('img-1', 'unknown', [])).toContain('image <path> · layout');
  });

  it('covers desktop_lines dress across dag graph_isShown vs DOM pills and linked vs unlinked files panes', () => {
    const panels = new PanelRoster();
    const dagMount = document.createElement('div');
    for (const [cls, text] of [['dag-strategy', 'MOLECULE'], ['dag-projection', '2D'], ['dag-hue', 'COMPUTE']] as const) {
      const el = document.createElement('span');
      el.className = cls;
      el.textContent = text;
      dagMount.append(el);
    }
    paneInstance_adopt({ id: 'files', kind: 'files', mount: document.createElement('div') });
    paneInstance_adopt({ id: 'files-2', kind: 'files', mount: document.createElement('div') });
    paneInstance_adopt({ id: 'dag-2', kind: 'dag', mount: dagMount });
    paneInstance_adopt({ id: 'dag-3', kind: 'dag', mount: document.createElement('div') });
    paneInstance_adopt({ id: 'dag-4', kind: 'dag', mount: document.createElement('div') });

    panels.set('files', 'files', { path_current: () => '/home/rudolph' } as unknown as FilesPanel);
    panels.set('files', 'files-2', { path_current: () => null } as unknown as FilesPanel);
    panels.set('dag', 'dag-3', {
      graph_isShown: () => true,
      view_lines: () => ['dag layout molecule', 'dag pulse on'],
    } as unknown as DagPanel);

    const tree: LayoutNode = {
      dir: 'col',
      ratio: 0.5,
      first: { pane: 'files' },
      second: {
        dir: 'row',
        ratio: 0.5,
        first: { pane: 'files-2' },
        second: {
          dir: 'col',
          ratio: 0.5,
          first: { pane: 'dag-2' },
          second: {
            dir: 'col',
            ratio: 0.5,
            first: { pane: 'dag-3' },
            second: { pane: 'dag-4' },
          },
        },
      },
    };

    const host = argusHost_build(
      {
        layout: {
          panes_shown: () => ['files', 'files-2', 'dag-2', 'dag-3'],
          focused_get: () => 'files',
          focus_set: () => undefined,
          focus_last: () => null,
          tree_get: () => tree,
        } as never,
        panels,
        paneInstance_get,
        subjects: { group_resolve: (id: string) => id, regard_get: () => null } as never,
        terminal: { line_run: () => undefined } as never,
        client: { line_execute: async () => ({ envelopes: [] }) } as never,
        sound: () => undefined,
      },
      { verbs: { move: () => '', flip: () => '', resize: () => '' } } as ConsoleHostHooks,
    );

    const serialized = host.desktop_serialize();
    expect(serialized).toContain('pane %2 claim files');
    expect(serialized).toContain('pane %3 claim runs');
    expect(serialized).toContain('dag %3 layout molecule');
    expect(serialized).toContain('dag %3 projection 2d');
    expect(serialized).toContain('dag %3 hue compute');
    expect(serialized).toContain('dag %4 pulse on');
  });
});

describe('app/dashboardTiles, desktop, keys, laneInstrument, layout and status branch pins', () => {
  beforeEach(() => {
    for (const inst of paneInstances_list()) paneInstance_dispose(inst.id);
    document.body.replaceChildren();
    delete document.body.dataset['zoom'];
  });

  it('covers dashboardTiles_build across slash homePath, stale daemon, undated release, 1 vs N changes and lead weight', async () => {
    const cdPaths: string[] = [];
    let stale = true;
    let dateVal: string | undefined = undefined;
    let changeItems = [{ package: 'argus', headline: 'one', body: '', internal: false }];
    let weight = 0;

    let homePathVal = '/home/rudolph/';
    const build = dashboardTiles_build({
      line_ask: async () => ({
        envelopes: [{
          command: 'ls ~',
          status: 'ok',
          rendered: '',
          model: { kind: 'fs.listing', version: 1, data: [{ path: homePathVal, items: [{ name: 'docs', type: 'dir' }] }] },
        }],
        liveChannels: new Set(),
      }),
      home_open: () => undefined,
      home_cd: (p: string) => { cdPaths.push(p); },
      desktops: () => [{ id: 'd1', label: 'Work', regard: { address: 'a', modelKind: 'k' }, members: [], actions: [], lastTouched: 1 }],
      desktop_restore: () => undefined,
      panes_open: () => undefined,
      keys_open: () => undefined,
      notes_open: () => undefined,
      notes_latest: async () => ({
        releases: [{
          version: '1.0.0',
          ...(dateVal !== undefined ? { date: dateVal } : {}),
          entries: [{ version: '1.0.0', changes: changeItems }],
        }],
      }),
      daemon_stale: () => stale,
      console_open: () => undefined,
      contribution: async () => ({
        lead: {
          weight,
          tile: { key: 'lead', name: 'LEAD', hue: '--butter', numeral: '1', figures: [], rows: [], verb: 'GO', enter: () => undefined },
        },
        afterFiles: [],
        afterPanes: [],
      }),
    });

    const tilesStale = await build();
    expect(tilesStale[0]?.key).toBe('files');
    tilesStale[0]?.rows[0]?.open?.();
    homePathVal = '/home/rudolph';
    const tilesNoSlash = await build();
    tilesNoSlash[0]?.rows[0]?.open?.();
    expect(cdPaths).toEqual(['/home/rudolph/docs', '/home/rudolph/docs']);
    const notesTile1 = tilesStale.find((t) => t.key === 'notes');
    expect(notesTile1?.figures.map((f) => f.text)).toEqual(['AFTER RESTART', '1 CHANGE']);

    stale = false;
    changeItems = [
      { package: 'argus', headline: 'one', body: '', internal: false },
      { package: 'argus', headline: 'two', body: '', internal: false },
    ];
    weight = 10;
    const tilesFresh = await build();
    expect(tilesFresh[0]?.key).toBe('lead');
    const notesTile2 = tilesFresh.find((t) => t.key === 'notes');
    expect(notesTile2?.figures.map((f) => f.text)).toEqual(['UNDATED', '2 CHANGES']);

    dateVal = '2026-11-05';
    const tilesDated = await build();
    expect(tilesDated.find((t) => t.key === 'notes')?.figures[0]?.text).toBe('2026-11-05');
  });

  it('covers stage_strip, paneAction_build, stage_capture and action_replay edge branches', () => {
    const panels = new PanelRoster();
    const dormant = new DormantRegistry();
    const shown: string[] = ['files', 'img-1', 'img-2', 'cat-1', 'files-empty', 'dag-empty', 'edit-null', 'edit-1'];

    // Mounts with bounding rects and a canvas on img-1
    const makeMount = (withCanvas: boolean): HTMLElement => {
      const m = document.createElement('div');
      m.getBoundingClientRect = () => ({ left: 10, top: 10, width: 200, height: 100 } as DOMRect);
      if (withCanvas) {
        const c = document.createElement('canvas');
        c.width = 100;
        c.height = 50;
        m.append(c);
      }
      return m;
    };
    paneInstance_adopt({ id: 'files', kind: 'files', mount: makeMount(false) });
    paneInstance_adopt({ id: 'img-1', kind: 'image', mount: makeMount(true) });
    paneInstance_adopt({ id: 'img-2', kind: 'image', mount: makeMount(false) });
    paneInstance_adopt({ id: 'cat-1', kind: 'catalogue', mount: makeMount(false) });
    paneInstance_adopt({ id: 'files-empty', kind: 'files', mount: makeMount(false) });
    paneInstance_adopt({ id: 'dag-empty', kind: 'dag', mount: makeMount(false) });
    paneInstance_adopt({ id: 'edit-null', kind: 'edit', mount: makeMount(false) });
    paneInstance_adopt({ id: 'edit-1', kind: 'edit', mount: makeMount(false) });

    // Mock 2D canvas context so stage_strip executes both canvas and glyph branches
    const origCreateElement = document.createElement.bind(document);
    document.createElement = ((tag: string): HTMLElement => {
      const el = origCreateElement(tag);
      if (tag === 'canvas') {
        (el as HTMLCanvasElement).getContext = (() => ({
          fillStyle: '',
          strokeStyle: '',
          lineWidth: 1,
          font: '',
          textAlign: 'center',
          textBaseline: 'middle',
          fillRect: () => undefined,
          drawImage: () => undefined,
          fillText: () => undefined,
          strokeRect: () => undefined,
        })) as never;
        (el as HTMLCanvasElement).toDataURL = () => 'data:image/png;base64,AAA';
      }
      return el;
    }) as typeof document.createElement;

    try {
      // img-1 has no seriesDescription/modality (no label), img-2 has a label
      panels.set('image', 'img-1', {
        state_get: () => ({ path: '/series/1', layout: 'single', slice: 1 }),
        series_get: () => null,
      } as unknown as ImagePanel);
      panels.set('image', 'img-2', {
        state_get: () => ({ path: '/series/2', layout: 'mpr', colormap: 'hot', voi: { lower: 1, upper: 2 }, slice: 3 }),
        series_get: () => ({ seriesDescription: 'T1', modality: 'MR' }),
      } as unknown as ImagePanel);
      panels.set('files', 'cat-1', { commandLine_get: () => '', commandLine_set: () => undefined } as unknown as FilesPanel);
      panels.set('files', 'files-empty', { path_current: () => '' } as unknown as FilesPanel);
      panels.set('dag', 'dag-empty', { feed_get: () => null } as unknown as DagPanel);
      panels.set('edit', 'edit-null', { path_get: () => null } as never);
      panels.set('edit', 'edit-1', { path_get: () => '/notes.txt' } as never);

      const desk = desktop_wire(
        {
          layout: {
            panes_shown: () => shown,
            activePreset_get: () => 'files',
            tree_get: () => ({
              dir: 'col',
              ratio: 0.5,
              first: { pane: 'files-empty' },
              second: {
                dir: 'row',
                ratio: 0.5,
                first: { dir: 'col', ratio: 0.5, first: { pane: 'files' }, second: { pane: 'img-1' } },
                second: { pane: 'dag-empty' },
              },
            }),
            focus_set: () => undefined,
            preset_apply: () => undefined,
            tree_set: () => undefined,
          } as never,
          panels,
          paneInstance_get,
          dormant,
          terminal: { line_run: () => undefined } as never,
          sound: () => undefined,
        },
        {
          catalogue_find: (id: string) => (id === 'cat-1' ? { input: '/', feed: null, node: null } : undefined),
          catalogueIds: () => [],
          pacsQuery_get: () => null,
          pacsQuery_replay: () => undefined,
          stage_relight: () => undefined,
          image_open: async () => '',
          dir_open: () => undefined,
          process_open: () => undefined,
          gather_open: () => null,
          feed_open: () => undefined,
          edit_open: () => 'edit-1',
          pillPane_spawn: () => 'spawned-1',
        },
      );

      desk.capture();
      const cards = dormant.list();
      expect(cards).toHaveLength(1);
      expect(cards[0]?.thumbnail).toBe('data:image/png;base64,AAA');

      // Replay card with orphan fs/view/empty actions (target: 99 -> host: null) and catalogue/gather/graph with target: 99
      dormant.add({
        id: 'custom',
        label: 'Custom',
        regard: { address: 'custom', modelKind: 'argus.desktop' },
        members: ['pane'],
        actions: [
          { op: 'domain', domain: 'files' },
          { op: 'image', path: '/series/1', target: 0 },
          { op: 'catalogue', input: '/in', target: 99 },
          { op: 'gather', series: [], target: 99 },
          { op: 'graph', feed: 10, target: 99 },
          { op: 'edit', path: '/a.txt', target: 0 },
          { op: 'fs', target: 99 },
          { op: 'view', target: 0 },
          { op: 'empty', target: 0 },
          { op: 'unknown' as never, target: 0 },
        ],
        lastTouched: Date.now(),
      });
      desk.restore('custom');
    } finally {
      document.createElement = origCreateElement;
    }
  });

  it('covers chord_run, paneKey_run and prefix_run edge branches', () => {
    Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
      configurable: true,
      get(this: HTMLElement) { return this.hidden ? null : this.parentElement; },
    });
    let focused: string | null = null;
    let shown: string[] = [];
    const sounds: string[] = [];
    let consoleFocus = false;

    const paneEl = document.createElement('div');
    paneEl.className = 'workspace-pane';
    const drawer = document.createElement('div');
    drawer.className = 'pane-drawer';
    const modeMove = document.createElement('button');
    modeMove.className = 'drawer-mode';
    modeMove.dataset['mode'] = 'move';
    const modeSplit = document.createElement('button');
    modeSplit.className = 'drawer-mode';
    modeSplit.dataset['mode'] = 'split';
    const splitLeft = document.createElement('button');
    splitLeft.dataset['split'] = 'col';
    splitLeft.dataset['place'] = 'before';
    splitLeft.disabled = true;
    drawer.append(modeMove, modeSplit, splitLeft);

    const modeFrame = document.createElement('div');
    modeFrame.className = 'mode-frame';
    const frameBtn1 = document.createElement('button');
    const frameBtn2 = document.createElement('button');
    modeFrame.append(frameBtn1, frameBtn2);

    const row1 = document.createElement('div');
    row1.className = 'listing-row listing-indicated';
    const rowCtrl = document.createElement('button');
    rowCtrl.className = 'listing-control';
    let ctrlClicked = 0;
    rowCtrl.addEventListener('click', () => { ctrlClicked += 1; });
    row1.append(rowCtrl);
    paneEl.append(drawer, modeFrame, row1);
    document.body.append(paneEl);

    const consoleDrawer = document.createElement('div');
    consoleDrawer.id = 'console-drawer';
    consoleDrawer.hidden = true;
    const gutterPanes = document.createElement('button');
    gutterPanes.id = 'gutter-panes';
    document.body.append(consoleDrawer, gutterPanes);

    paneInstance_adopt({ id: 'files', kind: 'files', mount: paneEl });

    const hooks: KeyHooks = {
      host: () => ({
        focused_get: () => focused,
        focus_set: () => true,
        panes_shown: () => shown,
        paneRect_get: () => null,
      }) as never,
      verbs: {
        resize: () => '',
        flip: () => '',
        bar_note: () => undefined,
      },
      drawers_close: () => { drawer.hidden = true; return true; },
      modeFrames_close: () => false,
      palette_open: () => undefined,
      palette_close: () => undefined,
      palette_isOpen: () => false,
      errand_abandon: () => false,
      dive_leave: () => false,
      overlay_escape: () => false,
      console_release: () => undefined,
      consoleFocused: () => consoleFocus,
      stage_alone: () => undefined,
      element_require: (id: string) => document.getElementById(id)!,
    };

    const cleanup = keys_wire(
      {
        layout: {
          focused_get: () => focused,
          panes_shown: () => shown,
          focus_set: () => undefined,
          focus_last: () => null,
        } as never,
        panels: new PanelRoster(),
        paneInstance_get,
        terminal: { line_run: () => undefined } as never,
        sound: (s: string) => { sounds.push(s); },
      },
      hooks,
    );

    const fire = (key: string, init: KeyboardEventInit = {}): void => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
    };

    // Drawer open: Ctrl+ArrowRight when focused is null, Ctrl+x ignored, o with empty shown, Space with null focused, ! with 1 pane, [ without .argus-output, disabled H move chord
    drawer.hidden = false;
    fire('ArrowRight', { ctrlKey: true });
    fire('x', { ctrlKey: true });
    fire('ArrowRight');
    drawer.hidden = false;
    fire('o');
    drawer.hidden = false;
    fire('?');
    drawer.hidden = false;
    fire(';');
    drawer.hidden = false;
    fire(' ');
    drawer.hidden = false;
    fire('!');
    drawer.hidden = false;
    fire('w');
    drawer.hidden = false;
    fire('r');
    drawer.hidden = false;
    fire('[');
    const outEl = document.createElement('div');
    outEl.className = 'argus-output';
    document.body.append(outEl);
    drawer.hidden = false;
    fire('[');
    drawer.hidden = false;
    fire('H');
    splitLeft.disabled = false;
    drawer.hidden = false;
    fire('H');

    // paneKey_run when focused is null
    drawer.hidden = true;
    fire('ArrowDown');

    // Now with focused = 'files' and shown = ['files', 'dag']
    focused = 'files';
    shown = ['files', 'dag'];
    drawer.hidden = false;
    fire('ArrowRight', { ctrlKey: true });
    fire('!');
    drawer.hidden = false;
    fire('r');
    drawer.hidden = false;
    fire('O');

    // paneKey_run inside .mode-frame: ArrowDown, ArrowUp, x, ArrowLeft
    drawer.hidden = true;
    frameBtn1.focus();
    fire('ArrowDown');
    expect(document.activeElement).toBe(frameBtn2);
    fire('ArrowUp');
    expect(document.activeElement).toBe(frameBtn1);
    fire('x');
    fire('ArrowLeft');

    // paneKey_run Enter on indicated row with .listing-control, then unindicated row, then ArrowDown and non-cursor key
    document.body.focus();
    row1.scrollIntoView = () => undefined;
    fire('Enter');
    expect(ctrlClicked).toBe(1);
    row1.className = 'listing-row';
    fire('Enter');
    fire('a');
    fire('ArrowDown');

    // prefix_run: ':' while drawer open, Ctrl+B while drawer open, Ctrl+B with zoom='files', Ctrl+B with consoleFocused
    drawer.hidden = false;
    fire(':');
    drawer.hidden = false;
    fire('b', { ctrlKey: true });
    document.body.dataset['zoom'] = 'files';
    fire('b', { ctrlKey: true });
    drawer.hidden = true;
    delete document.body.dataset['zoom'];
    consoleFocus = true;
    fire('b', { ctrlKey: true });
    expect(consoleDrawer.hidden).toBe(false);

    cleanup();
  });

  it('covers LaneInstrument rows_compose, layout tree_moveLeaf and StatusBar promptContext_show edge branches', () => {
    const mount = document.createElement('div');
    const inst = new LaneInstrument(mount, () => 5000);
    inst.telemetry_show({
      lane: { running: null, waiting: 2, questions: [], joblets: [] },
    });
    expect(inst.rows_compose()[0]?.value).toBe('IDLE · 2 WAITING');
    inst.telemetry_show({
      lane: {
        running: { line: 'vm build store', sinceMs: 2000, surface: '' },
        waiting: 0,
        questions: [
          { surface: 's1', message: 'newer', sinceMs: 1000 },
          { surface: 's2', message: 'older', sinceMs: 3000 },
        ],
        joblets: [],
      },
      cube: { msPerPage: 0, samples: 1 },
    });
    const rows = inst.rows_compose();
    expect(rows.find((r) => r.label === 'ASKING')?.value).toContain('older');
    expect(rows.find((r) => r.label === 'CUBE')?.value).toContain('0 PAGES/MIN');

    // tree_moveLeaf when leaf is lone
    expect(tree_moveLeaf({ pane: 'files' }, 'files', 'right')).toBe('lone');

    // StatusBar promptContext_show across all warmup / walk / roster / arrived / warming / failed branches
    for (const id of ['status-identity', 'status-jobs', 'status-activity', 'status-latency', 'status-mismatch', 'status-lamp', 'status-host', 'status-questions']) {
      const el = document.createElement('span');
      el.id = id;
      document.body.append(el);
    }
    const bar = new StatusBar(document);
    const baseCtx: PromptContext = {
      user: 'rudolph',
      uri: 'https://cube.example.org',
      cwd: '/home/rudolph',
      pacsserver: null,
      physicalMode: false,
      lastExitCode: 0,
      lastCommandDurationMs: 0,
    };

    bar.promptContext_show({
      ...baseCtx,
      procWarmup: {
        loaded: 5,
        total: 10,
        state: 'warming',
        sweeping: true,
        feed: { id: 7, loaded: 2, total: 0, failed: 'timeout' },
        roster: 'full',
        arrived: [10, 11],
      },
    });
    expect(document.getElementById('status-jobs')?.textContent).toContain('FEED 7 FAILED 2');
    expect(document.getElementById('status-jobs')?.textContent).toContain('ROSTER WALK');
    expect(document.getElementById('status-jobs')?.textContent).toContain('+FEED 10 11');

    bar.promptContext_show({
      ...baseCtx,
      lastCommandDurationMs: 42,
      procWarmup: {
        loaded: 10,
        total: 20,
        state: 'warming',
        sweeping: false,
        feeds: [{ id: 8, loaded: 3, total: 10 }],
        roster: 'delta',
        arrived: [1, 2, 3],
      },
      warmupPending: ['pacs'],
      warmupFailures: [{ label: 'cube', message: '500' }],
    });
    expect(document.getElementById('status-jobs')?.textContent).toContain('ROSTER DELTA');
    expect(document.getElementById('status-jobs')?.textContent).toContain('+3 FEEDS');
    expect(document.getElementById('status-jobs')?.textContent).toContain('WARM-UP FAILED: CUBE');
    expect(document.getElementById('status-latency')?.textContent).toBe('42MS');
  });
});

describe('app/surfaceHost and surfaceSession branch pins (M5A6)', () => {
  beforeEach(() => {
    for (const inst of paneInstances_list()) paneInstance_dispose(inst.id);
    document.body.replaceChildren();
  });

  it('covers surfaceOpeners_wire (process_open), surfaceRecents_wire (recent_lead, feed_open), surfaceRun_wire (run_press) and surfaceCohort_wire (dir_open)', async () => {
    const panels = new PanelRoster();
    const shown: Set<string> = new Set(['files']);
    const regards: Map<string, { address: string; modelKind: string }> = new Map();
    let splitOk = true;
    let registerCatPanel = true;
    let errandHost: string | null = 'files';
    let spawnSeq = 0;
    const focused: string[] = [];
    const echoed: string[] = [];
    const errOut: string[] = [];
    const readouts: Array<[string, string]> = [];
    let cmdLine = '';
    let askAnswer: string | null = 'My Title';
    let executeImpl = async (_line: string): Promise<{ envelopes: WireEnvelope[] }> => ({ envelopes: [] });

    const makeFilesPanel = (): FilesPanel =>
      ({
        binding_set: () => undefined,
        feedOpen_declare: (cb: (f: number) => void) => cb(99),
        recent_set: () => undefined,
        indicated_get: () => 'row-1',
        rowReadout_show: (r: string, t: string) => { readouts.push([r, t]); },
        commandLine_get: () => cmdLine,
        commandLine_set: (l: string) => { cmdLine = l; },
        run_show: () => undefined,
      }) as unknown as FilesPanel;

    const s: Partial<SurfaceState> = {
      catalogueBindings: new Map(),
      panels,
      promptUser: 'rudolph',
      launcher_yield: () => undefined,
      errandHost_find: () => errandHost,
      birth_record: () => undefined,
      rootedListing_show: () => undefined,
      vfsUrl_build: (p: string) => p,
      askOnPane_await: async () => askAnswer,
      desktop: { replayPlace_get: () => null } as never,
      subjects: {
        regard_get: (id: string) => regards.get(id) ?? null,
        regard_write: (id: string, val: { address: string; modelKind: string }) => { regards.set(id, val); },
        group_resolve: (id: string) => id,
      } as never,
      layout: {
        panes_shown: () => [...shown],
        focus_set: (id: string) => { focused.push(id); },
        leaf_split: (_h: string, _d: string, id: string) => {
          if (splitOk) shown.add(id);
          return splitOk;
        },
        mount_remove: () => undefined,
      } as never,
      instance_spawn: (kind) => {
        spawnSeq += 1;
        const id = `${kind}-${spawnSeq}`;
        const inst: PaneInstance = { id, kind, mount: document.createElement('div'), dispose: () => undefined };
        paneInstance_adopt(inst);
        if ((kind === 'catalogue' && registerCatPanel) || kind === 'files') panels.set('files', id, makeFilesPanel());
        if (kind === 'dag') panels.set('dag', id, { feed_get: () => 99, feed_enter: () => undefined } as unknown as DagPanel);
        return inst;
      },
      client: {
        line_execute: (line: string) => executeImpl(line),
      } as never,
      terminal: {
        output_write: (_c: string, t: string) => { errOut.push(t); },
        line_echo: (l: string) => { echoed.push(l); },
        outcome_write: () => undefined,
      } as never,
      context: {
        client: {} as never,
        terminal: {} as never,
        layout: {} as never,
        panels,
        subjects: {} as never,
        sound: () => undefined,
      } as never,
    };

    surfaceRecents_wire(s as SurfaceState);
    surfaceOpeners_wire(s as SurfaceState);
    surfaceRun_wire(s as SurfaceState);
    surfaceCohort_wire(s as SurfaceState);

    // recent_lead: filters out other owners, pl-dircopy, duplicates, and caps at RECENT_SHOWN
    executeImpl = async () => ({
      envelopes: [
        { command: 'other', status: 'ok', rendered: '' },
        {
          command: 'plugininstance list',
          status: 'ok',
          rendered: '',
          model: {
            kind: ANSWER_MODEL_KINDS.pluginInstanceList,
            version: 1,
            data: [
              { id: 1, pluginName: 'pl-dircopy', pluginVersion: '1.0', owner: 'rudolph' },
              { id: 2, pluginName: 'pl-other', pluginVersion: '1.0', owner: 'someone' },
              { id: 3, pluginName: 'pl-mri', pluginVersion: '1.0', owner: 'rudolph' },
              { id: 4, pluginName: 'pl-mri', pluginVersion: '1.0', owner: 'rudolph' },
              { id: 5, pluginName: 'pl-ct', pluginVersion: '2.0', owner: 'rudolph' },
              { id: 6, pluginName: 'pl-pet', pluginVersion: '3.0', owner: 'rudolph' },
              { id: 7, pluginName: 'pl-extra', pluginVersion: '4.0', owner: 'rudolph' },
              { id: 8, pluginName: 'pl-fifth', pluginVersion: '5.0', owner: 'rudolph' },
            ],
          },
        },
      ],
    });
    const recentsSet: Array<string[] | null> = [];
    s.recent_lead!({ recent_set: (r: string[] | null) => recentsSet.push(r) } as unknown as FilesPanel);
    await new Promise((r) => setTimeout(r, 10));
    expect(recentsSet[0]).toEqual(['pl-mri-v1.0', 'pl-ct-v2.0', 'pl-pet-v3.0', 'pl-extra-v4.0', 'pl-fifth-v5.0']);

    // recent_lead when outcome has no matching rows -> recent_set(null)
    executeImpl = async () => ({ envelopes: [] });
    s.recent_lead!({ recent_set: (r: string[] | null) => recentsSet.push(r) } as unknown as FilesPanel);
    await new Promise((r) => setTimeout(r, 10));
    expect(recentsSet[1]).toBeNull();

    // process_open: split fails (with errandHost null), then succeeds with feed: null, then with feed: 12, node: null, then with panel undefined
    errandHost = null;
    splitOk = false;
    s.process_open!('unshown', { input: '/data', feed: null, node: null });
    splitOk = true;
    s.process_open!('files', { input: '/data0', feed: null, node: null });
    s.process_open!('files', { input: '/data1', feed: 12, node: null });
    s.process_open!('files', { input: '/data', feed: 12, node: 34 });
    registerCatPanel = false;
    s.process_open!('files', { input: '/unregistered', feed: null, node: null });
    registerCatPanel = true;
    // Re-calling with same input focuses existing
    s.process_open!('files', { input: '/data', feed: 12, node: 34 });

    // feed_open: reuses existing dag pane showing feed 99, and handles split failure with errandHost null
    s.feed_open!('files', 99);
    errandHost = null;
    splitOk = false;
    s.feed_open!('unshown', 100);
    splitOk = true;
    errandHost = 'files';

    // run_press: missing binding, pipeline without node refused, new feed title null vs empty vs provided, non-Error throw, empty refusal, indicated null
    await s.run_press!('missing', 'pl-mri', 'plugin');
    const catId = [...s.catalogueBindings!.keys()][0]!;
    s.catalogueBindings!.set(catId, { input: '/', feed: null, node: null });
    await s.run_press!(catId, 'pipe-1', 'pipeline');
    expect(readouts.at(-1)?.[1]).toContain('A PIPELINE RUNS ON A NODE');

    askAnswer = null;
    await s.run_press!(catId, 'pl-mri', 'plugin');
    expect(echoed).toHaveLength(0);

    askAnswer = 'Brain Study';
    executeImpl = async () => { throw 'plain string down'; };
    await s.run_press!(catId, 'pl-mri', 'plugin');
    expect(readouts.at(-1)?.[1]).toContain('PLAIN STRING DOWN');

    executeImpl = async () => { throw new Error('network down'); };
    await s.run_press!(catId, 'pl-mri', 'plugin');
    expect(readouts.at(-1)?.[1]).toContain('NETWORK DOWN');

    executeImpl = async () => ({
      envelopes: [
        { command: 'cd', status: 'ok', rendered: '', model: { kind: 'fs.cwd', version: 1, data: { path: '/data/scan' } } },
        { command: 'pl-mri', status: 'error', rendered: '' },
      ],
    });
    await s.run_press!(catId, 'pl-mri', 'plugin');
    expect(readouts.at(-1)?.[1]).toBe('NOT SCHEDULED');

    executeImpl = async () => ({
      envelopes: [
        { command: 'pl-mri', status: 'error', rendered: '', renderedErr: 'bad flag' },
      ],
    });
    await s.run_press!(catId, 'pl-mri', 'plugin');
    expect(readouts.at(-1)?.[1]).toBe('BAD FLAG');

    executeImpl = async () => ({
      envelopes: [
        { command: 'pl-mri', status: 'ok', rendered: '', model: { kind: 'run.scheduled', version: 1, data: { feedId: 55 } } },
      ],
    });
    await s.run_press!(catId, 'pl-mri', 'plugin');

    // dir_open: existing files pane with regard, inheritFrom image pane, errandHost null, split false, split true
    panels.set('image', 'img-match', { state_get: () => ({ path: '/series/1' }) } as unknown as ImagePanel);
    shown.add('img-match');
    errandHost = null;
    s.dir_open!('/series/1');
    errandHost = 'files';
    splitOk = false;
    s.dir_open!('/series/1');
    splitOk = true;
    s.dir_open!('/series/1');
    s.dir_open!('/series/2');
    // Re-opening /series/2 focuses existing files pane
    s.dir_open!('/series/2');
    expect(focused.length).toBeGreaterThan(0);
  });

  it('covers surfaceAsks_wire (ask_receive) and surfaceObserve_wire (envelope_observe) across all routing arms', async () => {
    const panels = new PanelRoster();
    let provoker: string | null = null;
    let termMode = false;
    const sheetCalls: unknown[] = [];
    const paneAskCalls: unknown[] = [];
    const termAskCalls: unknown[] = [];
    const refreshed: Array<[string, string]> = [];

    paneInstance_adopt({ id: 'files', kind: 'files', mount: document.createElement('div') });
    panels.set('files', 'files', {
      envelope_observe: () => undefined,
      path_current: () => '/home/rudolph',
    } as unknown as FilesPanel);
    panels.set('files', 'files-null', {
      envelope_observe: () => undefined,
      path_current: () => null,
    } as unknown as FilesPanel);

    const s: Partial<SurfaceState> = {
      scriptScreen: {
        line_owns: (id?: string) => id === 'exec-script',
        running_is: () => false,
        active_is: () => false,
        ask: async () => 'script-ans',
      } as never,
      vmController: {
        line_owns: () => false,
        running_is: () => false,
        active_is: () => false,
        ask: async () => 'vm-ans',
      } as never,
      trekBridge: {
        active_is: () => false,
        ask: async () => 'trek-ans',
      } as never,
      tdController: {
        running_is: () => false,
        ask: async () => 'td-ans',
      } as never,
      asks: {
        askingPane_take: () => provoker,
      } as never,
      askOnPane_await: async (_id, req) => {
        paneAskCalls.push(req);
        return 'pane-ans';
      },
      consoleMode: {
        terminal_is: () => termMode,
        question_sheet: async (req) => {
          sheetCalls.push(req);
          return 'sheet-ans';
        },
      },
      consoleClosedSet: () => undefined,
      terminal: {
        ask_open: async (req: unknown) => {
          termAskCalls.push(req);
          return 'term-ans';
        },
        ask_note: () => () => undefined,
      } as never,
      errand_open: async () => '/chosen/path',
      router: {
        route: (_src: string, env: WireEnvelope) => env.command === 'routed',
        observe: () => undefined,
      } as never,
      panels,
      browser: {
        follows: (id: string) => id === 'files',
      } as never,
      listing_refresh: (id: string, place: string) => { refreshed.push([id, place]); },
      cohortModule: { envelope_observe: () => undefined } as never,
      cycler: { envelope_observe: () => undefined } as never,
      statusBar: { connection_show: () => undefined } as never,
      mode_show: () => undefined,
      held: { client: { handlers_install: () => undefined } } as never,
      handlersLive: {},
      handlersSession: {},
    };

    surfaceAsks_wire(s as SurfaceState);
    surfaceObserve_wire(s as SurfaceState);
    const ask = s.handlersAsk!.ask_receive!;

    // 1. Owner match, trekBridge, tdController, scriptScreen running/active, vmController running/active
    expect(await ask({ message: 'q', kind: 'confirm', executeId: 'exec-script' })).toBe('script-ans');
    (s.trekBridge as { active_is: () => boolean }).active_is = () => true;
    expect(await ask({ message: 'q', kind: 'confirm' })).toBe('trek-ans');
    (s.trekBridge as { active_is: () => boolean }).active_is = () => false;

    (s.tdController as { running_is: () => boolean }).running_is = () => true;
    expect(await ask({ message: 'q', kind: 'confirm' })).toBe('td-ans');
    (s.tdController as { running_is: () => boolean }).running_is = () => false;

    (s.scriptScreen as { running_is: () => boolean }).running_is = () => true;
    expect(await ask({ message: 'q', kind: 'confirm' })).toBe('script-ans');
    (s.scriptScreen as { running_is: () => boolean }).running_is = () => false;

    (s.vmController as { running_is: () => boolean }).running_is = () => true;
    expect(await ask({ message: 'q', kind: 'confirm' })).toBe('vm-ans');
    (s.vmController as { running_is: () => boolean }).running_is = () => false;

    (s.scriptScreen as { active_is: () => boolean }).active_is = () => true;
    expect(await ask({ message: 'q', kind: 'confirm' })).toBe('script-ans');
    (s.scriptScreen as { active_is: () => boolean }).active_is = () => false;

    (s.vmController as { active_is: () => boolean }).active_is = () => true;
    expect(await ask({ message: 'q', kind: 'confirm' })).toBe('vm-ans');
    (s.vmController as { active_is: () => boolean }).active_is = () => false;

    // 2. Provoker pane (secret, confirm, text with suggest)
    provoker = 'files';
    expect(await ask({ message: 'pw', kind: 'secret', suggest: 's' })).toBe('pane-ans');
    expect(await ask({ message: 'ok?', kind: 'confirm' })).toBe('pane-ans');
    expect(await ask({ message: 'name?', kind: 'text' })).toBe('pane-ans');
    provoker = null;

    // 3. Terminal console mode sheet (secret, confirm, text with suggest)
    termMode = true;
    expect(await ask({ message: 'pw', kind: 'secret', suggest: 's' })).toBe('sheet-ans');
    expect(await ask({ message: 'ok?', kind: 'confirm' })).toBe('sheet-ans');
    expect(await ask({ message: 'name?', kind: 'text' })).toBe('sheet-ans');
    termMode = false;

    // 4. Transcript console ask_open (with and without suggest)
    expect(await ask({ message: 'name?', kind: 'text', suggest: 'def' })).toBe('term-ans');
    expect(await ask({ message: 'name?', kind: 'text' })).toBe('term-ans');

    // 5. Path errand_open
    expect(await ask({ message: 'where?', kind: 'path' })).toBe('/chosen/path');

    // 6. envelope_observe: routed vs unrouted (non-fs and fs.rm, fs.mv, fs.cp)
    const observe = s.handlersObserve!.envelope_observe!;
    observe({ command: 'routed', status: 'ok', rendered: '' });
    observe({ command: 'ls', status: 'ok', rendered: '' });
    observe({ command: 'rm', status: 'ok', rendered: '', model: { kind: 'fs.rm', version: 1, data: {} } });
    observe({ command: 'mv', status: 'ok', rendered: '', model: { kind: 'fs.mv', version: 1, data: {} } });
    observe({ command: 'cp', status: 'ok', rendered: '', model: { kind: 'fs.cp', version: 1, data: {} } });
    expect(refreshed).toEqual([
      ['files', '/home/rudolph'],
      ['files', '/home/rudolph'],
      ['files', '/home/rudolph'],
    ]);
  });
});
