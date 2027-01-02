/**
 * @jest-environment jsdom
 */
/**
 * @file Branch pins for `console/argusLang.ts`, `calypso/client.ts`,
 * `compositions/chris/dicom.ts` and `compositions/chris/lang.ts`, including
 * `M5A3` extension dispatch (`undefined` vs `null` vs value), `outerHTML`
 * states, event details and call counts.
 *
 * @module
 */
import { describe, it, expect, beforeEach } from '@jest/globals';
import type { DicomSeriesModel } from '@fnndsc/menu';

import { ArgusClient } from '../../src/calypso/client.js';
import { chrisDicom_make, type ChrisDicomContext } from '../../src/compositions/chris/dicom.js';
import { chrisLanguage, type ChrisLangHost } from '../../src/compositions/chris/lang.js';
import {
  argusLineRun_make,
  argusLine_run,
  focus_move,
  language_extend,
  RELAYED_MANAGE_REFUSAL,
  type ArgusHost,
  type LanguageExtension,
  type SessionAnswer,
} from '../../src/console/argusLang.js';
import type { ImagePanel, SeriesChoice } from '../../src/features/image/panel.js';
import {
  PanelRoster,
  paneInstance_adopt,
  paneInstance_dispose,
  paneInstances_list,
  type PaneInstance,
} from '../../src/app/panes.js';

function host_make(overrides: Partial<ChrisLangHost> = {}): {
  host: ChrisLangHost;
  calls: string[];
  mounts: Map<string, HTMLElement>;
  rects: Map<string, DOMRect>;
  shown: string[];
} {
  const calls: string[] = [];
  const mounts: Map<string, HTMLElement> = new Map();
  const rects: Map<string, DOMRect> = new Map();
  const shown: string[] = ['files'];
  let focused: string | null = 'files';

  const base: ChrisLangHost = {
    focused_get: (): string | null => focused,
    focus_set: (id: string): boolean => {
      calls.push(`focus_set:${id}`);
      if (!shown.includes(id)) return false;
      focused = id;
      return true;
    },
    focus_last: (): string | null => {
      calls.push('focus_last');
      return null;
    },
    panes_shown: (): string[] => shown,
    paneRect_get: (id: string): DOMRect | null => rects.get(id) ?? null,
    paneMount_get: (id: string): HTMLElement | null => mounts.get(id) ?? null,
    paneKind_get: (id: string): string | null => (id.startsWith('files') ? 'files' : id.startsWith('dag') ? 'dag' : null),
    paneLinked_get: (): boolean => false,
    pane_move: (id: string, side: string): string => `moved ${id} ${side}`,
    pane_flip: (id: string): string => `flipped ${id}`,
    pane_resize: (id: string, side: string, step: number): string => `resized ${id} ${side} ${step}`,
    files_open: (id: string, path: string): boolean => {
      calls.push(`files_open:${id}:${path}`);
      return id === 'files';
    },
    file_download: (id: string): boolean => {
      calls.push(`file_download:${id}`);
      return id === 'files';
    },
    file_delete: (id: string): boolean => {
      calls.push(`file_delete:${id}`);
      return id === 'files';
    },
    help_open: (): string => 'help pane opened',
    notes_open: (): string => 'notes pane opened',
    capacity_open: (family: string): string => `capacity:${family}`,
    consoleZoom_toggle: (): void => { calls.push('consoleZoom_toggle'); },
    launcher_enter: (): void => { calls.push('launcher_enter'); },
    trek_open: (line: string): string => `trek:${line}`,
    study_open: (line: string): string => `study:${line}`,
    manage_is: (): boolean | null => false,
    elevate_ask: async (line: string): Promise<boolean> => {
      calls.push(`elevate_ask:${line}`);
      return true;
    },
    session_switch: async (target: string, manage: boolean): Promise<string> => `switched:${target}:${manage}`,
    stage_keep: (): void => { calls.push('stage_keep'); },
    viewModes_hold: (hold: boolean): void => { calls.push(`viewModes_hold:${hold}`); },
    identity_get: (): string | null => 'rudolph@cube.example.org',
    session_run: async (line: string): Promise<SessionAnswer> => {
      calls.push(`session_run:${line}`);
      return { ok: true, text: 'ok' };
    },
    desktop_serialize: (): string => '# argus view v2 — quoted\nview files',
    feed_enter: (id: number): void => { calls.push(`feed_enter:${id}`); },
    node_immerse: (paneId: string): boolean => paneId === 'dag',
    dag_jump: (paneId: string, target: string, enter?: boolean): boolean => {
      calls.push(`dag_jump:${paneId}:${target}:${Boolean(enter)}`);
      return paneId === 'dag';
    },
    image_control: async (paneId: string, verb: string, args: string[]): Promise<string> =>
      `image_control:${paneId}:${verb}:${args.join(',')}`,
    tags_control: (paneId: string, verb: string, args: string[]): string =>
      `tags_control:${paneId}:${verb}:${args.join(',')}`,
    universe_control: (paneId: string | null, verb: string, args: string[]): string =>
      `universe_control:${paneId}:${verb}:${args.join(',')}`,
    ...overrides,
  };
  return { host: base, calls, mounts, rects, shown };
}

function rect_make(x: number, y: number, width: number = 100, height: number = 100): DOMRect {
  return {
    x,
    y,
    width,
    height,
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({}),
  } as DOMRect;
}

describe('console/argusLang branch pins', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    delete document.body.dataset['header'];
    window.localStorage.clear();
    language_extend(chrisLanguage(() => host_make().host));
  });

  it('covers focus_move across null focus, missing rects, all 4 directions and score ties', () => {
    const { host, rects, shown, calls } = host_make({ focused_get: () => null });
    expect(focus_move(host, 'right')).toBeNull();

    const h2 = host_make();
    expect(focus_move(h2.host, 'right')).toBeNull();

    h2.shown.push('p-null', 'p-right-near', 'p-right-far', 'p-left', 'p-up', 'p-down');
    h2.rects.set('files', rect_make(200, 200));
    h2.rects.set('p-right-far', rect_make(500, 300));
    h2.rects.set('p-right-near', rect_make(350, 200));
    h2.rects.set('p-left', rect_make(50, 200));
    h2.rects.set('p-up', rect_make(200, 50));
    h2.rects.set('p-down', rect_make(200, 400));

    expect(focus_move(h2.host, 'right')).toBe('p-right-near');
    h2.host.focus_set('files');
    expect(focus_move(h2.host, 'left')).toBe('p-left');
    h2.host.focus_set('files');
    expect(focus_move(h2.host, 'up')).toBe('p-up');
    h2.host.focus_set('files');
    expect(focus_move(h2.host, 'down')).toBe('p-down');

    // No candidate in direction
    h2.host.focus_set('p-left');
    expect(focus_move(h2.host, 'left')).toBeNull();
    expect(shown).toBeDefined();
    expect(rects).toBeDefined();
    expect(calls).toBeDefined();
  });

  it('covers frameSubject_run across view, header, console and listing sort/filter', async () => {
    const { host, mounts, calls } = host_make();

    // view files when replayPanes is null, then during replayPanes active after desktop clear
    const gutterFiles = document.createElement('button');
    gutterFiles.id = 'gutter-files';
    let gutterClicked = 0;
    gutterFiles.addEventListener('click', () => { gutterClicked += 1; });
    document.body.append(gutterFiles);
    expect(await argusLine_run(host, 'view files')).toBe('view files');
    await argusLine_run(host, 'desktop clear');
    expect(await argusLine_run(host, 'view unknown')).toContain("view: unknown given 'unknown'");
    expect(await argusLine_run(host, 'view files')).toBe('view files');
    expect(gutterClicked).toBe(2);

    // header restore, stats, dag, away (from undefined, stats, dag, away), unknown
    const p1 = document.createElement('button');
    p1.className = 'panel-1';
    const p2 = document.createElement('button');
    p2.className = 'panel-2';
    const restore = document.createElement('button');
    restore.id = 'header-restore';
    document.body.append(p1, p2, restore);

    expect(await argusLine_run(host, 'header restore')).toBe('header restored');
    expect(await argusLine_run(host, 'header stats')).toBe('header stats');
    expect(await argusLine_run(host, 'header dag')).toBe('header dag');
    expect(await argusLine_run(host, 'header away')).toBe('header away');
    document.body.dataset['header'] = 'stats';
    expect(await argusLine_run(host, 'header away')).toBe('header away');
    document.body.dataset['header'] = 'dag';
    expect(await argusLine_run(host, 'header away')).toBe('header away');
    document.body.dataset['header'] = 'away';
    expect(await argusLine_run(host, 'header away')).toBe('header away');
    expect(await argusLine_run(host, 'header unknown')).toBe("header: unknown face 'unknown' (stats|dag|away|restore)");

    // console: no drawer vs drawer present
    expect(await argusLine_run(host, 'console open')).toBe('console: no drawer');
    const drawer = document.createElement('div');
    drawer.id = 'drawer';
    drawer.className = 'drawer-closed';
    const toggle = document.createElement('button');
    toggle.id = 'drawer-toggle';
    toggle.addEventListener('click', () => drawer.classList.toggle('drawer-closed'));
    document.body.append(drawer, toggle);

    expect(await argusLine_run(host, 'console open')).toBe('console open');
    expect(await argusLine_run(host, 'console open')).toBe('console already open');
    expect(await argusLine_run(host, 'console close')).toBe('console close');
    expect(await argusLine_run(host, 'console close')).toBe('console already closed');
    expect(await argusLine_run(host, 'console toggle')).toBe('console toggle');
    expect(await argusLine_run(host, 'console zoom')).toBe('console zoom');
    expect(calls).toContain('consoleZoom_toggle');
    expect(await argusLine_run(host, 'console height abc')).toBe('console height <px>');
    expect(await argusLine_run(host, 'console height 260')).toBe('console height 260');
    expect(drawer.style.height).toBe('260px');
    expect(await argusLine_run(host, 'console unknown')).toBe("console: unknown verb 'unknown' (open|close|toggle|zoom|height)");

    // listings sort & filter: no pane vs mounted pane vs document fallback
    expect(await argusLine_run(host, 'file sort name')).toBe('file sort: no files pane');
    expect(await argusLine_run(host, 'runs %99 sort name')).toBe('runs sort: no DAG pane');
    const filesMount = document.createElement('div');
    const filesPane = document.createElement('div');
    filesPane.className = 'pane-files';
    const rosterEvents: unknown[] = [];
    filesPane.addEventListener('argus:roster', (ev: Event) => {
      rosterEvents.push((ev as CustomEvent).detail);
    });
    filesMount.append(filesPane);
    mounts.set('files', filesMount);

    expect(await argusLine_run(host, 'file sort')).toBe('file sort <column> [asc|desc]');
    expect(await argusLine_run(host, 'file sort name')).toBe('file sorted by name asc');
    expect(await argusLine_run(host, 'file sort size desc')).toBe('file sorted by size desc');
    expect(await argusLine_run(host, 'file filter off')).toBe('file filter off');
    expect(await argusLine_run(host, 'file filter report 2026')).toBe('file filtered: report 2026');
    expect(rosterEvents).toEqual([
      { op: 'sort', key: 'name', dir: 'asc' },
      { op: 'sort', key: 'size', dir: 'desc' },
      { op: 'filter', text: '' },
      { op: 'filter', text: 'report 2026' },
    ]);
  });

  it('covers paneSubject_run across all pane and file verbs', async () => {
    const { host, mounts, shown, rects } = host_make();
    const mount = document.createElement('div');
    mounts.set('files', mount);

    // pane split: invalid side, no drawer, with drawer (no new pane vs new pane created during replay)
    expect(await argusLine_run(host, 'pane split diagonal')).toBe('pane split left|right|above|below');
    expect(await argusLine_run(host, 'pane split right')).toBe("pane split: 'files' has no drawer");

    const splitRight = document.createElement('button');
    splitRight.dataset['split'] = 'col';
    splitRight.dataset['place'] = 'after';
    const zoomBtn = document.createElement('button');
    zoomBtn.className = 'drawer-zoom';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'drawer-close';
    const bindFs = document.createElement('button');
    bindFs.className = 'drawer-bind';
    bindFs.dataset['bind'] = 'fs';
    const claimFiles = document.createElement('button');
    claimFiles.className = 'empty-go-files';
    const modePill = document.createElement('button');
    modePill.className = 'files-view';
    modePill.textContent = 'LIST';
    modePill.addEventListener('click', () => { modePill.textContent = 'CARDS'; });
    const cwdOn = document.createElement('button');
    cwdOn.className = 'drawer-cwdbind';
    cwdOn.dataset['follow'] = 'on';
    const homeBtn = document.createElement('button');
    homeBtn.className = 'files-home';
    const backBtn = document.createElement('button');
    backBtn.className = 'files-back';
    mount.append(splitRight, zoomBtn, closeBtn, bindFs, claimFiles, modePill, cwdOn, homeBtn, backBtn);

    expect(await argusLine_run(host, 'pane split right')).toBe('split right: (no pane created)');
    await argusLine_run(host, 'desktop clear');
    splitRight.addEventListener('click', () => { shown.push('files-2'); });
    expect(await argusLine_run(host, 'pane split right')).toBe('split right: files-2');

    // move, zoom, close, close all, bind, claim, flip, resize, focus, unknown
    expect(await argusLine_run(host, 'pane move diagonal')).toBe('pane move left|right|above|below');
    expect(await argusLine_run(host, 'pane move left')).toBe('moved files left');
    expect(await argusLine_run(host, 'pane zoom')).toBe('zoomed files');
    expect(await argusLine_run(host, 'pane @files-2 zoom')).toBe('pane zoom: no drawer');
    expect(await argusLine_run(host, 'pane close')).toBe('closed files');
    expect(await argusLine_run(host, 'pane @files-2 close')).toBe('pane close: no drawer');
    expect(await argusLine_run(host, 'pane close all')).toBe('closed 1 pane');

    expect(await argusLine_run(host, 'pane bind invalid')).toBe('pane bind unlinked|fs|viewer');
    expect(await argusLine_run(host, 'pane bind fs')).toBe('bind fs');
    expect(await argusLine_run(host, 'pane bind viewer')).toBe('pane bind: no drawer');

    expect(await argusLine_run(host, 'pane claim unknown')).toContain('pane claim files');
    expect(await argusLine_run(host, 'pane claim files')).toBe('claiming files as files');
    expect(await argusLine_run(host, 'pane @files-2 claim files')).toBe("pane claim: 'files-2' is not an unlinked pane");

    expect(await argusLine_run(host, 'pane flip')).toBe('flipped files');
    expect(await argusLine_run(host, 'pane resize invalid')).toBe('pane resize left|right|up|down [percent]');
    expect(await argusLine_run(host, 'pane resize right')).toBe('resized files right 0.05');
    expect(await argusLine_run(host, 'pane resize right 90')).toBe('pane resize: the step is a percent, 1 to 70');
    expect(await argusLine_run(host, 'pane resize right 20')).toBe('resized files right 0.2');

    expect(await argusLine_run(host, 'pane focus last')).toBe('pane focus last: no pane was focused before this one');
    expect(await argusLine_run(host, 'pane focus @files-2')).toBe('focused files-2');
    expect(await argusLine_run(host, 'pane focus @nope')).toBe("no pane 'nope'");
    rects.set('files-2', rect_make(300, 100));
    rects.set('files', rect_make(100, 100));
    expect(await argusLine_run(host, 'pane focus left')).toBe('focused files');
    expect(await argusLine_run(host, 'pane focus up')).toBe('pane focus: nothing up of here');
    expect(await argusLine_run(host, 'pane unknownverb')).toBe("pane: unknown verb 'unknownverb'");

    // file verbs on 'files'
    await argusLine_run(host, 'pane focus @files');
    expect(await argusLine_run(host, 'file cards')).toBe('file cards');
    expect(await argusLine_run(host, 'file preview')).toBe('file preview: no files mode frame');
    expect(await argusLine_run(host, 'file open')).toBe('file open <folder>');
    expect(await argusLine_run(host, 'file open /home/rudolph')).toBe('file open /home/rudolph');
    expect(await argusLine_run(host, 'file follow')).toBe('file follow');
    expect(await argusLine_run(host, 'file root')).toBe("file root: not offered by 'files'");
    expect(await argusLine_run(host, 'file home')).toBe('file home');
    expect(await argusLine_run(host, 'file back')).toBe('file back');
    expect(await argusLine_run(host, 'file download')).toBe('file download');
    expect(await argusLine_run(host, 'file delete')).toBe('file delete');

    // file verbs on 'files-2' (focused, without mount/controls and files_open/download/delete returning false)
    await argusLine_run(host, 'pane focus @files-2');
    expect(await argusLine_run(host, 'file open /home/rudolph')).toBe("file open: 'files-2' is not a files pane");
    expect(await argusLine_run(host, 'file home')).toBe("file home: not offered by 'files-2'");
    expect(await argusLine_run(host, 'file download')).toBe('file download: nothing indicated');
    expect(await argusLine_run(host, 'file delete')).toBe('file delete: nothing indicated');
    const origExt = chrisLanguage(() => host);
    language_extend({
      ...origExt,
      subjects: { ...origExt.subjects, file: new Set(['home', 'back', 'download', 'delete', 'follow', 'root', 'open', 'list', 'cards', 'preview', 'sort', 'filter', '@files-2']) },
    });
    expect(await argusLine_run(host, 'file @files-2 unknown')).toBe('file home|back|download|delete|sort|filter|follow|root|list|cards|preview');
    language_extend(origExt);

    // file when no files pane on stage
    const noFilesHost = host_make({ paneKind_get: () => 'dag' }).host;
    expect(await argusLine_run(noFilesHost, 'file home')).toBe('file home: no files pane on stage');
  });

  it('covers argusLine_run top-level subjects, M5A3 extension dispatch (absent, null, value) and desktop_handle', async () => {
    const { host, calls } = host_make();

    expect(await argusLine_run(host, '')).toBeNull();
    expect(await argusLine_run(host, 'argus keys')).toContain('prefix chords');
    expect(await argusLine_run(host, 'argus verbs')).toContain('pane [@id|%n] split');
    expect(await argusLine_run(host, 'back')).toBe('back');
    expect(await argusLine_run(host, 'trek --credits')).toBeNull();
    expect(await argusLine_run(host, 'trek --seed 7')).toBe('trek:trek --seed 7');

    // chris & stratus
    expect(await argusLine_run(host, 'chris')).toBe('switched:chris:false');
    expect(await argusLine_run(host_make({ manage_is: () => null }).host, 'chris extra')).toBe('chris: takes no words (it returns to your ChRIS session)');
    expect(await argusLine_run(host_make({ manage_is: () => true }).host, 'chris plugin sync --on harbor')).toBeNull();
    expect(await argusLine_run(host, 'stratus aws')).toBe('stratus: aws: the only cloud is oci');
    expect(await argusLine_run(host, 'stratus oci read extra')).toBe('stratus oci: takes one word, read or manage');
    expect(await argusLine_run(host, 'stratus oci bogus')).toContain('stratus oci: bogus: unknown word');

    const relayedRun = argusLineRun_make('relayed');
    expect(await argusLine_run(host, 'stratus oci manage', undefined, relayedRun)).toBe(RELAYED_MANAGE_REFUSAL);
    expect(relayedRun.failed).toBe(true);

    expect(await argusLine_run(host, 'stratus oci')).toContain('MODE READ (stratus oci manage asks your password once)');
    expect(await argusLine_run(host, 'stratus oci manage')).toBe('stratus oci: MODE MANAGE');

    const alreadyManage = host_make({ manage_is: () => true }).host;
    expect(await argusLine_run(alreadyManage, 'stratus oci')).toBe('stratus oci: this is your cloud session, MODE MANAGE');
    expect(await argusLine_run(alreadyManage, 'stratus oci manage')).toBe('stratus oci: MODE MANAGE already');

    const declineManage = host_make({ manage_is: () => false, elevate_ask: async () => false }).host;
    const localRun = argusLineRun_make('here');
    expect(await argusLine_run(declineManage, 'stratus oci manage', undefined, localRun)).toBe('stratus oci manage: not raised; MODE READ');
    expect(localRun.failed).toBe(true);

    const doorlessHost = host_make({ manage_is: () => null }).host;
    expect(await argusLine_run(doorlessHost, 'stratus oci')).toBe('switched:stratus:false');
    expect(await argusLine_run(doorlessHost, 'stratus oci manage')).toBe('switched:stratus:true');

    // attach, dashboard, launcher, help, notes, capacity
    expect(await argusLine_run(host, 'attach')).toContain('attach — this session');
    expect(await argusLine_run(host, 'attach --reveal')).toContain('attach — this session');
    expect(await argusLine_run(host, 'dashboard')).toBe('dashboard');
    expect(await argusLine_run(host, 'launcher')).toBe('dashboard');
    expect(await argusLine_run(host, 'help keys')).toContain('prefix chords');
    expect(await argusLine_run(host, 'help verbs')).toContain('pane [@id|%n] split');
    expect(await argusLine_run(host, 'help pane')).toBe('help pane opened');
    expect(await argusLine_run(host, 'help @pane', ['help', 'pane', 'extra'])).toBe('help pane opened');
    expect(await argusLine_run(host, 'notes pane')).toBe('notes pane opened');
    expect(await argusLine_run(host, 'capacity pane')).toBe('capacity:');
    expect(await argusLine_run(host, 'capacity pane E5')).toBe('capacity:E5');

    // M5A3: extension.run returning undefined (falls through) vs null (handled-null) vs string (handled-value)
    let extMode: 'absent' | 'null' | 'value' = 'absent';
    let paneEvaluated = 0;
    const customExt: LanguageExtension = {
      subjects: { custom: null },
      views: {},
      claims: {},
      listings: {},
      chords: [],
      lines: [],
      run: (_f, _s, pane) => {
        if (extMode === 'absent') return undefined;
        if (extMode === 'null') return null;
        paneEvaluated += 1;
        return `handled:${pane()}`;
      },
    };
    language_extend(customExt);
    extMode = 'absent';
    // Falls through to paneSubject_run which returns null for unknown subject
    expect(await argusLine_run(host, 'custom verb')).toBeNull();
    // And when no target pane exists, falling through hits `custom: no target pane`
    const unfocusedHost = host_make({ focused_get: () => null, panes_shown: () => [] }).host;
    expect(await argusLine_run(unfocusedHost, 'custom verb')).toBe('custom: no target pane (nothing focused?)');
    // Handled-null returns null directly WITHOUT calling target_resolve or hitting `no target pane`!
    extMode = 'null';
    expect(await argusLine_run(unfocusedHost, 'custom verb')).toBeNull();
    expect(paneEvaluated).toBe(0);
    // Handled-value returns the string and evaluates pane() lazily
    extMode = 'value';
    expect(await argusLine_run(host, 'custom verb')).toBe('handled:files');
    expect(paneEvaluated).toBe(1);

    // Restore chrisLanguage
    language_extend(chrisLanguage(() => host));

    // desktop_handle branches
    expect(await argusLine_run(host, 'desktop list')).toBe('(no desktops saved)');
    window.localStorage.setItem('other.key', '1');
    window.localStorage.setItem('argus.desktop.work', 'view files');
    expect(await argusLine_run(host, 'desktop list')).toBe('work');
    expect(await argusLine_run(host, 'desktop show')).toContain('view files');
    expect(await argusLine_run(host, 'desktop show work')).toBe('view files');
    expect(await argusLine_run(host, 'desktop show missing')).toBe("(no desktop 'missing')");
    expect(await argusLine_run(host, 'desktop share')).toContain('view files');
    expect(await argusLine_run(host, 'desktop save')).toBe('desktop save <name>');
    expect(await argusLine_run(host, 'desktop save work2')).toBe("saved 'work2' (local + CFS)");

    const cfsFailHost = host_make({
      session_run: async (): Promise<SessionAnswer> => ({ ok: false, text: 'disk full\ndetail' }),
    }).host;
    expect(await argusLine_run(cfsFailHost, 'desktop save work3')).toBe("saved 'work3' (local; CFS unavailable: disk full)");
    expect(await argusLine_run(host, 'desktop delete work2')).toContain("deleted 'work2'");

    // desktop load: local, remote fallback, missing, and path load (own vs colleague)
    expect(await argusLine_run(host, 'desktop load work')).toContain("loaded 'work'");
    expect(await argusLine_run(cfsFailHost, 'desktop load missing')).toBe("(no desktop 'missing')");
    expect(await argusLine_run(cfsFailHost, 'desktop load ~/bad.desk')).toBe('desktop load: cannot read ~/bad.desk');

    const remoteDeskHost = host_make({
      session_run: async (): Promise<SessionAnswer> => ({ ok: true, text: 'view files' }),
    }).host;
    expect(await argusLine_run(remoteDeskHost, 'desktop load remote1')).toContain("loaded 'remote1'");
    expect(await argusLine_run(remoteDeskHost, 'desktop load ~/own.desk')).toContain('loaded ~/own.desk');
    expect(await argusLine_run(remoteDeskHost, 'desktop load /home/rudolph/own.desk')).toContain('loaded /home/rudolph/own.desk');
    const anonDeskHost = host_make({
      identity_get: () => null,
      session_run: async (): Promise<SessionAnswer> => ({ ok: true, text: 'view files' }),
    }).host;
    const loadPromise = argusLine_run(anonDeskHost, 'desktop load /colleague/shared.desk');
    await new Promise((r) => setTimeout(r, 10));
    document.querySelector<HTMLElement>('.view-ask')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(await loadPromise).toContain('a view from /colleague/shared.desk was not run');
    expect(await argusLine_run(host, 'desktop unknown arg')).toContain('desktop save|load|show|list|delete');
    expect(calls.length).toBeGreaterThan(0);
  });
});

describe('calypso/client message_handle branch pins', () => {
  it('covers message_handle across invalid payload and every ServerMessage case', () => {
    const received: string[] = [];
    const fakeSocket = { send: () => undefined, close: () => undefined } as unknown as WebSocket;
    const ClientCtor = ArgusClient as unknown as new (s: WebSocket, h: Record<string, unknown>, t: string) => ArgusClient;
    const client = new ClientCtor(fakeSocket, {
      progress_receive: () => { received.push('progress'); },
      event_receive: () => { received.push('event'); },
      watched_receive: () => { received.push('watched'); },
      stale_receive: () => { received.push('stale'); },
      closing_receive: () => { received.push('closing'); },
      promptline_receive: () => { received.push('promptline'); },
      telemetry_receive: () => { received.push('telemetry'); },
      regard_receive: () => { received.push('regard'); },
      session_receive: () => { received.push('session'); },
      ambient_receive: () => { received.push('ambient'); },
      ask_receive: async () => 'y',
      edit_receive: () => true,
      surfaceLine_receive: async () => ({ rendered: 'ok', status: 'ok' }),
      close_handle: () => { received.push('close'); },
    }, 'tok');
    const handle = (msg: unknown): void => {
      (client as unknown as { message_handle: (p: string) => void }).message_handle(
        typeof msg === 'string' ? msg : JSON.stringify(msg),
      );
    };

    handle('not-json');
    handle({ type: 'unknown_type' });
    handle({ type: 'result', id: '1', envelopes: [] });
    handle({ type: 'complete', id: '1', prefix: '', candidates: [] });
    handle({ type: 'output', id: '1', channel: 'data', chunk: 'hi' });
    handle({ type: 'progress', id: '1', operation: 'task', phase: 'working' });
    handle({ type: 'event', id: 'e1', kind: 'k', data: {} });
    handle({
      type: 'session',
      surface: 's1',
      envelope: { command: 'ls', status: 'ok', rendered: '' },
    });
    handle({ type: 'watched', subject: '/a', state: 'live' });
    handle({ type: 'stale', stale: true });
    handle({ type: 'elevated', granted: true });
    handle({ type: 'surfaceLine', lineId: 'l1', line: 'view files', terminal: 't1' });
    handle({ type: 'terminalOpened', terminalId: 't1', replay: '' });
    handle({ type: 'terminalData', terminalId: 't1', data: 'abc' });
    handle({ type: 'terminalExit', terminalId: 't1', code: 0 });
    handle({ type: 'closing', cause: 'restart' });
    handle({ type: 'numbered', id: 1, source: 'ls', rows: 1, handles: [] });
    handle({
      type: 'promptline',
      context: {
        user: 'rudolph',
        uri: 'https://cube',
        cwd: '/home/rudolph',
        pacsserver: null,
        physicalMode: false,
        lastExitCode: 0,
        lastCommandDurationMs: 1,
      },
    });
    handle({ type: 'telemetry', index: { jobs: 1, feeds: 1 } });
    handle({ type: 'regard', regard: { address: '/a', groupId: 'g1', paneId: 'p1' } });
    handle({ type: 'error', id: '1', reason: 'boom' });
    handle({ type: 'prompt', promptId: 'p1', message: 'ask?', hidden: false });
    handle({ type: 'pipe', pipeId: 'pi1', command: 'cat', input: '' });
    handle({ type: 'shell', shellId: 'sh1', command: 'ls' });
    handle({ type: 'edit', editId: 'ed1', path: '/a.txt', content: 'hi' });
    handle({ type: 'deliver', deliverId: 'd1', path: '/a.txt', filename: 'a.txt' });
    handle({ type: 'consoleNote', text: 'default branch' });

    expect(received).toEqual(
      expect.arrayContaining(['progress', 'event', 'watched', 'stale', 'closing', 'promptline', 'telemetry', 'regard', 'session']),
    );
  });
});

describe('compositions/chris/dicom and lang branch pins', () => {
  beforeEach(() => {
    for (const inst of paneInstances_list()) paneInstance_dispose(inst.id);
    document.body.replaceChildren();
  });

  it('covers imagePane_resolve and image_open across volume, file, series, study subfolders, stop, superseded and failure', async () => {
    const panels = new PanelRoster();
    const shown: Set<string> = new Set(['files']);
    const regards: Map<string, { address: string; modelKind: string }> = new Map();
    const groups: Map<string, string> = new Map([['files', 'g1']]);
    let splitOk = true;
    let errandHost: string | null = 'files';
    let replayPlace: { dir: 'row' | 'col'; before: boolean } | null = null;
    const notes: string[] = [];
    let spawnCount = 0;

    let checkLatest = true;
    let stopFn: (() => void) | null = null;
    let retryFn: (() => void) | null = null;
    const fakeImagePanel = {
      opening_show: (_folder: string, onStop?: () => void, onRetry?: () => void): number => {
        stopFn = onStop ?? null;
        retryFn = onRetry ?? null;
        return 1;
      },
      opening_checkIsLatest: (): boolean => checkLatest,
      opening_fail: (): void => undefined,
      volume_show: async (): Promise<void> => undefined,
      series_show: async (): Promise<void> => undefined,
      dispose: (): void => undefined,
    } as unknown as ImagePanel;

    let executeHandler = async (_line: string): Promise<{ envelopes: Array<{ command: string; status: 'ok'; rendered: string; model?: { kind: string; version: number; data: unknown } }> }> => ({
      envelopes: [],
    });

    const ctx: ChrisDicomContext = {
      client: () => ({ line_execute: (line: string) => executeHandler(line) }) as never,
      terminal: () => ({ line_note: (t: string) => notes.push(t) }) as never,
      layout: () => ({
        panes_shown: () => [...shown],
        leaf_split: (_h: string, _d: string, id: string) => {
          if (splitOk) shown.add(id);
          return splitOk;
        },
        mount_remove: () => undefined,
        focus_set: () => undefined,
      }) as never,
      panels: () => panels,
      subjects: () => ({
        regard_get: (id: string) => regards.get(id) ?? null,
        regard_write: (id: string, val: { address: string; modelKind: string }) => { regards.set(id, val); },
        group_resolve: (id: string) => groups.get(id) ?? id,
      }) as never,
      desktop: () => ({ replayPlace_get: () => replayPlace }) as never,
      errandHost_find: () => errandHost,
      instance_spawn: (): PaneInstance => {
        spawnCount += 1;
        const id = `image-${spawnCount}`;
        const inst: PaneInstance = { id, kind: 'image', mount: document.createElement('div'), dispose: () => undefined };
        paneInstance_adopt(inst);
        panels.set('image', id, fakeImagePanel);
        return inst;
      },
      launcher_yield: () => undefined,
      birth_record: () => undefined,
      vfsUrl_build: (p: string) => p,
    };

    const dicom = chrisDicom_make(ctx);

    // 1. No host to open beside
    errandHost = null;
    expect(await dicom.image_open(null, '/series/a')).toBe('image: no pane to open beside');

    // 2. leaf_split returns false
    errandHost = 'files';
    splitOk = false;
    replayPlace = { dir: 'row', before: true };
    expect(await dicom.image_open('files', '/series/a')).toBe('image: no pane to open beside');

    // 3. Volume open (spawns image pane and sets anchor when fromId === null)
    splitOk = true;
    replayPlace = null;
    const openedIds: string[] = [];
    expect(await dicom.image_open(null, '/vol/brain.nii.gz', {}, (id) => openedIds.push(id))).toBe('image /vol/brain.nii.gz');
    expect(openedIds).toHaveLength(1);

    // 4. Reuses existing shown pane by anchor address when fromId === null
    expect(await dicom.image_open(null, '/vol/brain.nii.gz')).toBe('image /vol/brain.nii.gz');

    // 5. Direct fromId that is already an image pane
    const imgId = openedIds[0]!;
    expect(await dicom.image_open(imgId, '/vol/brain.nii.gz')).toBe('image /vol/brain.nii.gz');

    // 6. Reuses image pane in same group as fromId
    groups.set(imgId, 'g1');
    expect(await dicom.image_open('files', '/vol/brain.nii.gz')).toBe('image /vol/brain.nii.gz');

    // 7. DICOM series not found (study folder with subfolders also empty) -> failure
    expect(await dicom.image_open(imgId, '/study/empty')).toBe(
      'image: /study/empty: not a readable DICOM series, study, or volume',
    );

    // 8. Study folder with 2 subfolders, second has a readable series
    const seriesModel: DicomSeriesModel = {
      path: '/study/s1/sub2',
      modality: 'MR',
      seriesDescription: 'T1',
      instances: 2,
      frames: 1,
      order: 'filename',
      bytes: 1024,
      header: '/study/s1/sub2/001.dcm',
      files: ['/study/s1/sub2/001.dcm', '/study/s1/sub2/002.dcm'],
      annotations: [],
    };
    executeHandler = async (line: string) => {
      if (line.startsWith('ls ')) {
        return {
          envelopes: [{
            command: line,
            status: 'ok',
            rendered: '',
            model: {
              kind: 'fs.listing',
              version: 1,
              data: [{ path: '/study/s1/', items: [{ name: 'sub1', type: 'dir' }, { name: 'sub2', type: 'dir' }] }],
            },
          }],
        };
      }
      if (line.includes('/study/s1/sub2')) {
        return {
          envelopes: [{
            command: line,
            status: 'ok',
            rendered: '',
            model: { kind: 'dicom.series', version: 1, data: seriesModel },
          }],
        };
      }
      return { envelopes: [] };
    };
    expect(await dicom.image_open(imgId, '/study/s1/')).toBe('image /study/s1/sub2 (2 of 2 series)');

    // 9. Single DICOM file with force: true
    executeHandler = async (line: string) => ({
      envelopes: [{
        command: line,
        status: 'ok',
        rendered: '',
        model: { kind: 'dicom.series', version: 1, data: seriesModel },
      }],
    });
    expect(await dicom.image_open(null, '/study/s1/sub2/002.dcm', { force: true })).toBe('image /study/s1/sub2');

    // 10. Superseded check
    checkLatest = false;
    expect(await dicom.image_open(imgId, '/study/s1/sub2/002.dcm')).toBe(
      'image /study/s1/sub2/002.dcm: a later open took the pane',
    );
    checkLatest = true;

    // 11. Aborted during subfolders_ask (hits L277 break and L285 stopped_say)
    executeHandler = async (line: string) => {
      if (line.startsWith('ls ')) {
        stopFn?.();
        return {
          envelopes: [{
            command: line,
            status: 'ok',
            rendered: '',
            model: {
              kind: 'fs.listing',
              version: 1,
              data: [{ path: '/study/s1/', items: [{ name: 'sub1', type: 'dir' }] }],
            },
          }],
        };
      }
      return { envelopes: [] };
    };
    expect(await dicom.image_open(imgId, '/study/s1/')).toBe('image: /study/s1/: stopped');

    // 12. Aborted during series_ask
    executeHandler = async () => {
      stopFn?.();
      return { envelopes: [] };
    };
    expect(await dicom.image_open(imgId, '/study/s1/sub2')).toBe('image: /study/s1/sub2: stopped');
    retryFn?.();
    await new Promise((r) => setTimeout(r, 10));
    expect(notes.length).toBeGreaterThan(0);
  });

  it('covers chris/lang dag_run and node_run across every verb and mode frame state', async () => {
    const { host, mounts } = host_make({ focused_get: () => 'dag', panes_shown: () => ['dag'] });
    language_extend(chrisLanguage(() => host));

    // Without mount (no mode frame / no DAG pane)
    expect(await argusLine_run(host, 'dag layout ranked')).toBe('dag layout ranked|molecule');
    expect(await argusLine_run(host, 'dag projection 2d')).toBe('dag projection 2d|3d');
    expect(await argusLine_run(host, 'dag scale time')).toBe('dag scale time|size');
    expect(await argusLine_run(host, 'dag hue status')).toBe('dag hue status|compute');
    expect(await argusLine_run(host, 'dag draw spheres')).toBe('dag draw spheres|stars');
    expect(await argusLine_run(host, 'dag pulse on')).toBe('dag pulse: no mode frame');
    expect(await argusLine_run(host, 'dag pulse off')).toBe('dag pulse: no mode frame');
    expect(await argusLine_run(host, 'dag pulse invalid')).toBe('dag pulse on|off');
    expect(await argusLine_run(host, 'dag pulse')).toBe('dag pulse: no mode frame');
    expect(await argusLine_run(host, 'dag census')).toBe('dag census: no mode frame');
    expect(await argusLine_run(host, 'dag gravity')).toBe('dag gravity: no mode frame');
    expect(await argusLine_run(host, 'dag select')).toBe('dag select <feed or job>');
    expect(await argusLine_run(host, 'dag select 42')).toBe('selecting 42');
    expect(await argusLine_run(host, 'dag enter')).toBe('dag enter <job>');
    expect(await argusLine_run(host, 'dag enter 42')).toBe('entering 42');
    expect(await argusLine_run(host, 'dag refresh')).toBe('dag refresh: no DAG pane');
    expect(await argusLine_run(host, 'dag physics reset')).toBe('dag physics: no DAG pane');
    expect(await argusLine_run(host, 'dag unknown')).toContain("dag: unknown verb 'unknown'");

    // With mount containing mode pills and .pane-dag
    const mount = document.createElement('div');
    const dagPane = document.createElement('div');
    dagPane.className = 'pane-dag';
    const physicsEvents: unknown[] = [];
    dagPane.addEventListener('argus:dag-physics', (ev: Event) => physicsEvents.push((ev as CustomEvent).detail));
    const pills: Array<[string, string]> = [
      ['dag-strategy', 'RANKED'],
      ['dag-projection', '2D'],
      ['dag-scale', 'TIME'],
      ['dag-hue', 'STATUS'],
      ['dag-draw', 'SPHERES'],
      ['dag-pulse', 'PULSE ON'],
      ['dag-census', 'CENSUS'],
      ['dag-gravity', 'GRAVITY OFF'],
    ];
    for (const [cls, text] of pills) {
      const btn = document.createElement('button');
      btn.className = cls;
      btn.textContent = text;
      dagPane.append(btn);
    }
    const drawer = document.createElement('div');
    drawer.className = 'dag-drawer';
    const refreshBtn = document.createElement('button');
    refreshBtn.className = 'drawer-child';
    refreshBtn.textContent = 'REFRESH';
    drawer.append(refreshBtn);
    dagPane.append(drawer);
    mount.append(dagPane);
    mounts.set('dag', mount);

    expect(await argusLine_run(host, 'dag layout ranked')).toBe('layout ranked');
    expect(await argusLine_run(host, 'dag projection 2d')).toBe('projection 2d');
    expect(await argusLine_run(host, 'dag scale time')).toBe('scale time');
    expect(await argusLine_run(host, 'dag hue status')).toBe('hue status');
    expect(await argusLine_run(host, 'dag draw spheres')).toBe('draw spheres');
    expect(await argusLine_run(host, 'dag pulse on')).toBe('pulse on');
    expect(await argusLine_run(host, 'dag pulse')).toBe('pulse toggled');
    expect(await argusLine_run(host, 'dag gravity off')).toBe('gravity off');
    expect(await argusLine_run(host, 'dag refresh')).toBe('refreshing');
    expect(await argusLine_run(host, 'dag physics reset')).toBe('physics reset');
    expect(await argusLine_run(host, 'dag physics bogus')).toBe("dag physics: unknown term 'bogus' (charge|link|collide|gravity|reset)");
    expect(await argusLine_run(host, 'dag physics charge')).toBe('physics charge on');
    expect(await argusLine_run(host, 'dag physics link off')).toBe('physics link off');
    expect(physicsEvents).toEqual(['reset', { term: 'charge', on: true }, { term: 'link', on: false }]);

    // When dag_jump returns false (on a non-dag pane)
    const nonDagHost = host_make({ focused_get: () => 'files', panes_shown: () => ['files'] }).host;
    language_extend(chrisLanguage(() => nonDagHost));
    expect(await argusLine_run(nonDagHost, 'dag select 42')).toBe('dag select: no RUNS pane (view runs)');
    expect(await argusLine_run(nonDagHost, 'dag enter 42')).toBe('dag enter: no RUNS pane (view runs)');
  });
});
