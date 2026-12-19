/**
 * @jest-environment jsdom
 */
/**
 * @file Branch and DOM state pins for the script screen and its seat owners:
 * `ChrisSeat`, `ScriptLibrary`, `ScriptLog`, `buildWould_derive`, `NetSeat`,
 * `ScreenPricing`, `ScriptScreen`, `ScreenStrip`, `UsersSeat`, and `VmSeat`,
 * with normalized `outerHTML`, skipped effects, refusals and call counts.
 *
 * @module
 */
import { describe, it, expect } from '@jest/globals';
import {
  MANIFEST_STATUS_MODEL_KIND,
  STRATUS_CHRIS_PLAN_MODEL_KIND,
  STRATUS_CHRIS_STATUS_MODEL_KIND,
  STRATUS_NET_STATUS_MODEL_KIND,
  STRATUS_VM_COST_MODEL_KIND,
  STRATUS_VM_LIMITS_MODEL_KIND,
  STRATUS_VM_STATUS_MODEL_KIND,
  type ChrisPlanModel,
  type ChrisStatusRow,
  type NetStatusRow,
  type VmCostRow,
  type VmLimitsModel,
  type VmStatusRow,
} from '@fnndsc/menu';

import { ChrisSeat } from '../../src/features/script/chrisSeat.js';
import type { ScriptFace } from '../../src/features/script/face.js';
import { LIBRARY_VIEW, type OpenAsk, type QuietAnswer, type ScriptHooks } from '../../src/features/script/hooks.js';
import { ScriptLibrary } from '../../src/features/script/library.js';
import { ScriptLog } from '../../src/features/script/log.js';
import {
  ASK_UNNAMED,
  buildWould_derive,
  lines_build,
  steps_build,
  type RunEnd,
  type ScriptLine,
  type ScriptStep,
} from '../../src/features/script/model.js';
import { NetSeat } from '../../src/features/script/netSeat.js';
import { ScreenPricing } from '../../src/features/script/pricing.js';
import { ScriptScreen } from '../../src/features/script/screen.js';
import { ScreenStrip } from '../../src/features/script/strip.js';
import { UsersSeat } from '../../src/features/script/usersSeat.js';
import { VmSeat } from '../../src/features/script/vmSeat.js';

const LIMITS: VmLimitsModel = {
  shape: 'VM.Standard.E5.Flex',
  family: 'E5',
  vcpu: { min: 2, max: 64, step: 2 },
  memory: { min: 1, max: 512, perVcpu: { min: 1, max: 16 } },
  disk: { min: 50, max: 1000 },
  data: { min: 50, max: 2000 },
};

/** Normalizes timestamps and durations on a clone's outerHTML. */
function html_normalize(root: Element): string {
  const clone: Element = root.cloneNode(true) as Element;
  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE && node.textContent !== null) {
      node.textContent = node.textContent
        .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+Z?)?)?\b/g, '<TS>')
        .replace(/\b\d{2}:\d{2}\b/g, '<HH:MM>')
        .replace(/\b\d+ m \d{2} s\b/g, '<DUR>')
        .replace(/\b\d+ s\b/g, '<DUR>');
    }
    for (const child of [...node.childNodes]) walk(child);
  };
  walk(clone);
  return clone.outerHTML;
}

function model_answer(kind: string, data: unknown, rendered: string = ''): QuietAnswer {
  return { envelopes: [{ command: kind, status: 'ok', rendered, model: { kind, version: 1, data } }] };
}

interface Harness {
  screen: ScriptScreen;
  face: ScriptFace;
  sent: string[];
  pills: string[];
  cues: string[];
  asks: Map<string, () => Promise<QuietAnswer>>;
  runImpl: (line: string) => Promise<boolean | RunEnd>;
  manage: boolean | null;
  elevateResult: boolean | null;
  elevateCalls: string[];
}

function harness_make(): Harness {
  const sent: string[] = [];
  const pills: string[] = [];
  const cues: string[] = [];
  const asks: Map<string, () => Promise<QuietAnswer>> = new Map();
  const elevateCalls: string[] = [];
  const harness: Harness = {
    screen: null as unknown as ScriptScreen,
    face: null as unknown as ScriptFace,
    sent,
    pills,
    cues,
    asks,
    runImpl: async (line: string): Promise<boolean | RunEnd> => {
      sent.push(line);
      return true;
    },
    manage: true,
    elevateResult: true,
    elevateCalls,
  };
  const hooks: ScriptHooks = {
    run: (line: string): Promise<boolean | RunEnd> => harness.runImpl(line),
    ask: (line: string): Promise<QuietAnswer> => {
      const handler = asks.get(line);
      if (handler !== undefined) return handler();
      return Promise.resolve({ envelopes: [] });
    },
    stop: (): void => { sent.push('<stop>'); },
    leave: (): void => { sent.push('<leave>'); },
    manage_is: (): boolean | null => harness.manage,
    get elevate_ask(): ((line: string) => Promise<boolean>) | null {
      if (harness.elevateResult === null) return null;
      return async (line: string): Promise<boolean> => {
        elevateCalls.push(line);
        return harness.elevateResult as boolean;
      };
    },
    voice: {
      pill: (label: string): void => { pills.push(label); },
      cue: (name: 'ack' | 'redalert'): void => { cues.push(name); },
    },
  };
  const screen = new ScriptScreen(hooks);
  document.body.append(screen.root);
  harness.screen = screen;
  harness.face = (screen as unknown as { face: ScriptFace }).face;
  return harness;
}

describe('features/script model branch pins', () => {
  it('covers buildWould_derive across missing levers, no-machine runs, disk/data shrink, ports, backup and os', () => {
    const emptyLevers = { vcpu: null, memory: null, disk: null, data: null, dataBackup: null, open: null, os: null };
    expect(buildWould_derive(emptyLevers, { vcpu: null, memory: null, disk: null, data: 200 })).toEqual([
      {
        change: 'creates the machine: ? vCPU · ? GiB · disk ? GB',
        consequence: 'on its existing data volume (200 GB), keeping its data and address',
        tone: 'grow',
      },
    ]);
    expect(buildWould_derive(emptyLevers, { vcpu: null, memory: null, disk: null, data: null })).toEqual([
      {
        change: 'creates the machine and its data volume: ? vCPU · ? GiB · disk ? GB · data ? GB',
        consequence: 'nothing of it exists yet: the data volume starts empty',
        tone: 'grow',
      },
    ]);

    const fullLevers = {
      vcpu: 8,
      memory: 32,
      disk: 40,
      data: 100,
      dataBackup: 'daily',
      open: '80,443',
      os: 'ubuntu-24.04',
    };
    const running = {
      vcpu: 4,
      memory: 16,
      disk: 50,
      data: 200,
      backup: 'none',
      open: [80],
      os: 'ubuntu-26.04',
    };
    const changes = buildWould_derive(fullLevers, running);
    expect(changes.map((c) => [c.change, c.tone])).toEqual([
      ['vCPU 4 → 8, memory 16 → 32 GiB', 'reboot'],
      ['boot disk 50 → 40 GB', 'refused'],
      ['data volume 200 → 100 GB', 'refused'],
      ['open 80 → 80,443', 'grow'],
      ['backups none → daily', 'grow'],
      ['os ubuntu-26.04 → ubuntu-24.04', 'refused'],
    ]);
    expect(changes[4]?.consequence).toContain('backed up each day');
  });
});

describe('ChrisSeat branch pins', () => {
  it('covers chrisSide_make and chrisPlanNote_make across live/offline/porter/accounts/sessions states', () => {
    const { face } = harness_make();
    const seat: ChrisSeat = new ChrisSeat(face);
    const stepWithLine: ScriptStep = steps_build(lines_build('chris deploy store --admin-password-file /etc/pw', []))[0] as ScriptStep;
    const stepRunning: ScriptStep = { ...stepWithLine, running: '/proc/tasks/deploy-1' };
    const stepEmpty: ScriptStep = { ...stepWithLine, lines: [] };

    const rowUnread: ChrisStatusRow = {
      name: 'store',
      url: 'https://cube.example.org/api/v1/',
      porter: null,
      image: null,
      porterVersion: null,
      profile: 'minimal',
      compute: 'store',
      deployed: '2026-11-05T12:00:00Z',
      live: null,
    };
    const unreadHtml: string = html_normalize(seat.chrisSide_make(stepEmpty, rowUnread));
    expect(unreadHtml).toContain('NOT READ');
    expect(unreadHtml).toContain('none deployed');
    expect(unreadHtml).toContain('not recorded by the deploy');

    const rowDead: ChrisStatusRow = {
      ...rowUnread,
      porter: 'https://porter.example.org',
      image: 'ghcr.io/fnndsc/cube:6',
      porterVersion: '0.59.0',
      live: {
        at: '2026-11-05T14:22:00Z',
        cube: { status: null, admin: null },
        porter: null,
        accounts: null,
        accountsWhy: 'unauthorised',
      },
    };
    const deadHtml: string = html_normalize(seat.chrisSide_make(stepRunning, rowDead));
    expect(deadHtml).toContain('READ &lt;HH:MM&gt; UTC');
    expect(deadHtml).toContain('RUNNING NOW');
    expect(deadHtml).toContain('DOES NOT ANSWER');
    expect(deadHtml).toContain('not read: unauthorised');
    expect(deadHtml).toContain('porter 0.59.0');

    const rowPorterDead: ChrisStatusRow = {
      ...rowUnread,
      image: 'ghcr.io/fnndsc/cube:6',
      live: {
        at: '2026-11-05T14:22:00Z',
        cube: { status: 200, admin: false },
        porter: { status: null, ok: false, sessions: null, version: null },
        accounts: [{ username: 'chris', email: 'chris@example.org', staff: true }],
      },
    };
    const porterDeadHtml: string = html_normalize(seat.chrisSide_make(stepWithLine, rowPorterDead));
    expect(porterDeadHtml).toContain('ANSWERS 200 · CHRIS DOES NOT SIGN IN');
    expect(porterDeadHtml).toContain('DOES NOT ANSWER');

    const rowLive: ChrisStatusRow = {
      ...rowUnread,
      live: {
        at: '2026-11-05T14:22:00Z',
        cube: { status: 200, admin: true },
        porter: { status: 200, ok: true, sessions: 2, version: '0.59.2' },
        accounts: [],
      },
    };
    const liveHtml: string = html_normalize(seat.chrisSide_make(stepWithLine, rowLive));
    expect(liveHtml).toContain('ANSWERS 200 · CHRIS SIGNS IN');
    expect(liveHtml).toContain('ANSWERS 200 · 2 OPEN · 0.59.2');

    const rowLiveMinimalPorter: ChrisStatusRow = {
      ...rowUnread,
      live: {
        at: '2026-11-05T14:22:00Z',
        cube: { status: 200, admin: null },
        porter: { status: 200, ok: true, sessions: null, version: null },
        accounts: null,
      },
    };
    expect(html_normalize(seat.chrisSide_make(stepWithLine, rowLiveMinimalPorter))).toContain('ANSWERS 200');

    // chrisPlanNote_make branches
    const lineWithPw: ScriptLine = stepWithLine.lines[0] as ScriptLine;
    const linePlain: ScriptLine = { number: 2, text: 'chris deploy store', state: 'ready', detail: '', running: null };

    seat.chrisPlans.set(lineWithPw.text, {
      vm: 'store',
      first: false,
      asks: false,
      changes: [],
      restarts: [],
      sessions: null,
    });
    expect(seat.chrisPlanNote_make(lineWithPw).textContent).toContain('ALREADY DEPLOYED AS WRITTEN');

    seat.chrisPlans.set(lineWithPw.text, {
      vm: 'store',
      first: true,
      asks: true,
      changes: ['profile minimal → full'],
      restarts: ['porter (image)'],
      sessions: 0,
    });
    const zeroSessText: string = seat.chrisPlanNote_make(lineWithPw).textContent ?? '';
    expect(zeroSessText).toContain('no porter session is open now');
    expect(zeroSessText).toContain(', unless the line names a password file');

    seat.chrisPlans.set(linePlain.text, {
      vm: 'store',
      first: false,
      asks: true,
      changes: ['image updated'],
      restarts: ['CUBE and porter'],
      sessions: 1,
    });
    const oneSessText: string = seat.chrisPlanNote_make(linePlain).textContent ?? '';
    expect(oneSessText).toContain('1 porter session open now ends');
    expect(oneSessText).toContain('RUN shows all of this and asks before anything restarts.');

    seat.chrisPlans.set(linePlain.text, {
      vm: 'store',
      first: true,
      asks: true,
      changes: [],
      restarts: ['CUBE and porter'],
      sessions: 3,
    });
    expect(seat.chrisPlanNote_make(linePlain).textContent).toContain('3 porter sessions open now end');
  });
});

describe('ScriptLibrary and ScriptLog branch pins', () => {
  it('covers library_read and library_make across errors, non-script entries, uncloned sources and receipts', async () => {
    const { face, asks } = harness_make();
    const lib: ScriptLibrary = new ScriptLibrary(face);

    // Unread library_make
    const unreadNodes = lib.library_make();
    expect(unreadNodes[0]?.textContent).toContain('reading the library: ls /scripts');
    expect(unreadNodes[1]?.textContent).toContain('…');

    // Error in ls /scripts (non-Error throw)
    asks.set('ls /scripts', () => Promise.reject('string failure'));
    await lib.library_read();
    expect(face.parts.log.textContent).toContain('ls /scripts: string failure');

    // Error in ls /scripts (Error throw)
    asks.set('ls /scripts', () => Promise.reject(new Error('err failure')));
    await lib.library_read();
    expect(face.parts.log.textContent).toContain('ls /scripts: err failure');

    // Empty top listing
    asks.set('ls /scripts', async () => ({ envelopes: [] }));
    await lib.library_read();

    // Rich top listing with sources (cloned without head, not cloned, missing title/status), folder error, non-script item, and null status_read
    asks.set('ls /scripts', async () => model_answer('fs.listing', [{
      path: '/scripts',
      items: [
        { name: 'uncloned', type: 'source' },
        { name: 'headless', type: 'source', title: 'https://example.org/repo', status: 'cloned' },
        { name: 'broken', type: 'dir' },
        { name: 'empty', type: 'dir' },
      ],
    }]));
    asks.set('ls /scripts/uncloned', async () => model_answer('fs.listing', [{
      path: '/scripts/uncloned',
      items: [
        { name: 'README.md', type: 'file' },
        { name: 'store.mise', type: 'file' },
      ],
    }]));
    asks.set('ls /scripts/headless', async () => ({ envelopes: [] }));
    asks.set('ls /scripts/broken', () => Promise.reject(new Error('no folder')));
    asks.set('ls /scripts/empty', async () => model_answer('fs.listing', [{ path: '/scripts/empty', items: [] }]));

    // When view is not LIBRARY_VIEW and status_read returns null
    (screen as unknown as { view: string }).view = 'other';
    await lib.library_read();
    expect(lib.sources).toHaveLength(2);
    expect(lib.scripts).toHaveLength(1);
    expect(lib.scripts[0]?.counts).toBeNull();

    lib.sources.push({ name: 'withhead', repo: 'https://example.org/h', cloned: true, head: 'abc1234 2026-11-05' });
    lib.pulled_note('2026-11-05T14:22:00Z', []);
    const madeNodes = lib.library_make();
    expect(madeNodes[1]?.textContent).toContain('NOT CLONED');
    expect(madeNodes[1]?.textContent).toContain('AT abc1234 2026-11-05');
    expect(madeNodes[1]?.textContent).toContain('no output');
  });

  it('covers log_write across LOG_LIMIT trimming, followStep without busy, and steplog trimming', () => {
    const { screen, face } = harness_make();
    const log: ScriptLog = new ScriptLog(face);

    // Fill log past 400
    for (let i = 0; i < 402; i += 1) log.log_write(`line ${i}`, 'note');
    expect(face.parts.log.childElementCount).toBe(400);

    // followStep when not busy
    (screen as unknown as { followStep: string | null }).followStep = '1:vm-build:store';
    log.log_write('followed first', 'out');
    log.log_write('followed second', 'out');
    expect(face.stepLogs.get('1:vm-build:store')).toEqual(['followed first', 'followed second']);

    // busy with step matching view when .tdc-steplog is absent, then present and over 80 lines
    (screen as unknown as { view: string }).view = '1:vm-build:store';
    (screen as unknown as { busy: { line: string; step: string; since: number } }).busy = {
      line: 'vm build store',
      step: '1:vm-build:store',
      since: Date.now(),
    };
    face.parts.body.replaceChildren();
    log.log_write('no box yet', 'out');
    const box: HTMLElement = document.createElement('div');
    box.className = 'tdc-steplog';
    const quiet: HTMLElement = document.createElement('span');
    quiet.className = 'tdc-quiet';
    box.append(quiet);
    face.parts.body.replaceChildren(box);
    face.stepLogs.delete('1:vm-build:store');
    for (let i = 0; i < 82; i += 1) log.log_write(`out ${i}`, 'out');
    expect(box.querySelector('.tdc-quiet')).toBeNull();
    expect(box.childElementCount).toBe(80);
  });
});

describe('NetSeat, ScreenPricing, ScreenStrip, UsersSeat and VmSeat branch pins', () => {
  it('covers netNew_make and netSide_make across unbuilt, standing VMs, gone nets and CIDR comparisons', () => {
    const { face } = harness_make();
    const seat: NetSeat = new NetSeat(face);

    const stepNameless: ScriptStep = {
      key: '1:net-new:',
      label: 'NET NEW',
      kind: 'net new',
      state: 'ready',
      running: null,
      lines: [{ number: 1, text: 'net new', state: 'ready', detail: '', running: null }],
    };
    expect(seat.netNew_make(stepNameless)[0]?.textContent).toContain('net new');

    const stepWithBuild: ScriptStep = steps_build(lines_build('net new harbor --cidr 10.30.0.0/16\nnet build harbor', []))[0] as ScriptStep;
    // Unread net with build line
    expect(html_normalize(seat.netNew_make(stepWithBuild)[2] as Element)).toContain('TEARDOWN');

    // Net read as null row -> NOTHING BUILT
    seat.nets.set('harbor', { row: null, read: '2026-11-05T14:22:00Z' });
    expect(html_normalize(seat.netNew_make(stepWithBuild)[2] as Element)).toContain('TEARDOWN · NOTHING BUILT');

    // Net read as declared, stack null -> NOTHING BUILT
    const declaredNet: NetStatusRow = {
      name: 'harbor',
      state: 'declared',
      cidr: '10.20.0.0/16',
      builtCidr: null,
      compartment: null,
      stands: null,
      stack: null,
      bastion: null,
      admits: null,
    };
    seat.nets.set('harbor', { row: declaredNet, read: '2026-11-05T14:22:00Z' });
    expect(html_normalize(seat.netNew_make(stepWithBuild)[2] as Element)).toContain('TEARDOWN · NOTHING BUILT');

    // Net built, 1 standing VM vs 2 standing VMs
    const builtNet: NetStatusRow = {
      ...declaredNet,
      state: 'built',
      builtCidr: '10.20.0.0/16',
      stack: { id: 'ocid1.stack.1', state: 'SUCCEEDED' },
      bastion: 'ocid1.bastion.1',
      admits: '1.2.3.4/32',
    };
    seat.nets.set('harbor', { row: builtNet, read: '2026-11-05T14:22:00Z' });
    const vmRow = (name: string, net: string, state: VmStatusRow['state'] = 'built'): VmStatusRow => ({
      name,
      state,
      protected: true,
      ip: null,
      shape: null,
      spec: { net, open: [], vcpu: 2, memory: 8, disk: 50, data: 50, dataBackup: 'daily', os: 'ubuntu-26.04' },
    });
    face.vmSeat.vmsSeen.set('store', vmRow('store', 'harbor', 'built'));
    face.vmSeat.vmsSeen.set('gonevm', vmRow('gonevm', 'harbor', 'gone'));
    expect(html_normalize(seat.netNew_make(stepWithBuild)[2] as Element)).toContain('Refused while store still uses it');
    face.vmSeat.vmsSeen.set('pangea', vmRow('pangea', 'harbor', 'built'));
    expect(html_normalize(seat.netNew_make(stepWithBuild)[2] as Element)).toContain('Refused while store, pangea still use it');

    // netSide_make branches
    seat.nets.set('unread-err', { row: null, read: null });
    expect(seat.netSide_make(stepWithBuild, 'unread-err').textContent).toContain('The tenancy was not checked');
    seat.nets.set('absent-net', { row: null, read: '2026-11-05T14:22:00Z' });
    expect(seat.netSide_make(stepWithBuild, 'absent-net').textContent).toContain('No network by that name exists');

    // stands.cidr === null (with cidr !== null and cidr === null)
    seat.nets.set('no-vcn', {
      row: { ...builtNet, cidr: '10.20.0.0/16', stands: { cidr: null, vcn: null, bastion: null, admits: null } },
      read: '2026-11-05T14:22:00Z',
    });
    expect(seat.netSide_make(stepWithBuild, 'no-vcn').textContent).toContain('no VCN for it in the tenancy · 10.20.0.0/16 declared');
    seat.nets.set('no-vcn-nocidr', {
      row: { ...builtNet, cidr: null, stands: { cidr: null, vcn: null, bastion: null, admits: null } },
      read: '2026-11-05T14:22:00Z',
    });
    expect(seat.netSide_make(stepWithBuild, 'no-vcn-nocidr').textContent).toContain('no VCN for it in the tenancy');

    // state === 'gone' (with builtCidr and cidr, and without)
    seat.nets.set('gone-full', {
      row: { ...declaredNet, state: 'gone', builtCidr: '10.10.0.0/16', cidr: '10.20.0.0/16' },
      read: '2026-11-05T14:22:00Z',
    });
    expect(seat.netSide_make(stepWithBuild, 'gone-full').textContent).toContain('none: torn down (was built with 10.10.0.0/16) · 10.20.0.0/16 declared');
    seat.nets.set('gone-bare', {
      row: { ...declaredNet, state: 'gone', builtCidr: null, cidr: null },
      read: '2026-11-05T14:22:00Z',
    });
    expect(seat.netSide_make({ ...stepWithBuild, lines: [] }, 'gone-bare').textContent).toContain('none: torn down');

    // runs === null with cidr === null
    seat.nets.set('decl-nocidr', {
      row: { ...declaredNet, cidr: null, builtCidr: null },
      read: '2026-11-05T14:22:00Z',
    });
    expect(seat.netSide_make(stepWithBuild, 'decl-nocidr').textContent).toContain('—');

    // builtCidr fallback when stands === null, plus THIS LINE on declared vs built, plus runningNote
    seat.nets.set('built-record', {
      row: { ...builtNet, stands: null, cidr: '10.10.0.0/16', builtCidr: '10.20.0.0/16', bastion: 'ocid1.bastion.1', admits: null },
      read: '2026-11-05T14:22:00Z',
    });
    const runningStep: ScriptStep = { ...stepWithBuild, running: '/proc/tasks/net-1' };
    const builtRecText: string = seat.netSide_make(runningStep, 'built-record').textContent ?? '';
    expect(builtRecText).toContain("10.20.0.0/16 (as built, from this host's record) · 10.10.0.0/16 declared");
    expect(builtRecText).toContain('replaces the VCN and subnet');
    expect(builtRecText).toContain('RUNNING NOW');

    seat.nets.set('decl-alter', {
      row: { ...declaredNet, state: 'declared', cidr: '10.20.0.0/16', builtCidr: null },
      read: '2026-11-05T14:22:00Z',
    });
    expect(seat.netSide_make(stepWithBuild, 'decl-alter').textContent).toContain('declares the new range; nothing is built yet');
  });

  it('covers cost_fill across refused, reading, running delta (none, positive, negative), declared and unpriced', () => {
    const { face } = harness_make();
    const pricing: ScreenPricing = face.pricing;
    const step: ScriptStep = steps_build(lines_build('vm new store --vcpu 4 --memory 16 --disk 50 --data 100', []))[0] as ScriptStep;
    const emptyStep: ScriptStep = { ...step, lines: [] };
    const box: HTMLElement = document.createElement('div');

    // Refused
    pricing.stepCostRefused = 'tenancy offline';
    pricing.cost_fill(box, step);
    expect(box.textContent).toContain('not priced: tenancy offline');

    // Unpriced, pricesRead non-null, timer not running on emptyStep
    pricing.stepCostRefused = null;
    (pricing as unknown as { pricesRead: string | null }).pricesRead = '2026-11-05T14:22:00Z';
    pricing.cost_fill(box, emptyStep);
    expect(box.textContent).toContain('pricing the line as it stands…');

    // Priced with null cost, declared with changes, runs present
    const vmRow: VmStatusRow = {
      name: 'store',
      state: 'built',
      protected: true,
      ip: '1.2.3.4',
      shape: 'VM.Standard.E5.Flex',
      spec: { net: 'net1', open: [], vcpu: 4, memory: 16, disk: 50, data: 100, dataBackup: 'daily', os: 'ubuntu-26.04' },
      stands: {
        at: '2026-11-05T14:22:00Z',
        instance: 'UP',
        vcpu: 4,
        memory: 16,
        disk: 50,
        data: 100,
        backup: 'daily',
        open: [],
        os: 'ubuntu-26.04',
      },
    };
    face.vmSeat.vmsSeen.set('store', vmRow);

    const baseCostRow: VmCostRow = {
      name: 'store',
      spec: { vcpu: 4, memory: 16, disk: 50, data: 100, dataBackup: 'daily', shape: 'E5' },
      declared: true,
      changes: ['vCPU 2 → 4'],
      cost: null,
      before: null,
      runs: null,
    };
    (pricing as unknown as { pricesRead: string | null }).pricesRead = null;
    pricing.stepCost = baseCostRow;
    pricing.cost_fill(box, step);
    expect(box.textContent).toContain('NOT PRICED');
    expect(box.textContent).toContain('YES · vCPU 2 → 4');
    expect(box.textContent).toContain("ORACLE'S");

    // With cost and matching runsCost: delta = 0 (NONE), delta > 0 (+), delta < 0 (−)
    const rate4 = { machineHour: 0.1, dataHour: 0.05, totalHour: 0.15, currency: 'USD' };
    const rate2 = { machineHour: 0.05, dataHour: 0.05, totalHour: 0.1, currency: 'USD' };
    const rate8 = { machineHour: 0.2, dataHour: 0.05, totalHour: 0.25, currency: 'USD' };
    const key = 'store@2026-11-05T14:22:00Z';

    pricing.stepCost = { ...baseCostRow, cost: rate4 };
    pricing.runsCost = { key, row: { ...baseCostRow, cost: rate4 } };
    pricing.cost_fill(box, step);
    expect(box.textContent).toContain('NONE');

    pricing.runsCost = { key, row: { ...baseCostRow, cost: rate2 } };
    pricing.cost_fill(box, step);
    expect(box.textContent).toContain('+');

    pricing.runsCost = { key, row: { ...baseCostRow, cost: rate8 } };
    pricing.cost_fill(box, emptyStep);
    expect(box.textContent).toContain('−');
  });

  it('covers strip_paint across name form without effect.name, disabled send guard and Enter key', () => {
    const { screen, face, pills } = harness_make();
    const strip: ScreenStrip = new ScreenStrip(face);
    const answered: string[] = [];

    // Name form with purpose 'stratus.net.teardown', disabled send click, input enable, Enter key
    (screen as unknown as { ask: OpenAsk | null }).ask = {
      message: 'Type name to destroy:',
      kind: 'text',
      about: { mine: true, line: null, purpose: 'stratus.net.teardown', subject: { network: 'store' }, raise: null },
      answer: (val: string): void => { answered.push(val); },
    };
    strip.strip_paint();
    const sendBtn = face.parts.strip.querySelector<HTMLButtonElement>('button.tdc-pill-destroy');
    const input = face.parts.strip.querySelector<HTMLInputElement>('#ss-strip-input');
    expect(sendBtn?.disabled).toBe(true);
    // Pressing Enter while send is disabled hits the `if (send.disabled) return;` guard
    input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(answered).toEqual([]);
    if (input !== null && sendBtn !== null) {
      input.value = 'store';
      input.dispatchEvent(new Event('input'));
      expect(sendBtn.disabled).toBe(false);
      sendBtn.textContent = null;
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
      expect(answered).toEqual([]);
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(answered).toEqual(['store']);
      expect(pills).toContain('');
    }

    // Exercise the defensive secret branches in strip_paint via a stateful kind getter
    let reads = 0;
    (screen as unknown as { ask: OpenAsk | null }).ask = {
      message: 'Secret:',
      get kind(): 'text' | 'secret' {
        reads += 1;
        return reads <= 2 ? 'text' : 'secret';
      },
      about: ASK_UNNAMED,
      answer: (val: string): void => { answered.push(val); },
    };
    strip.strip_paint();
    const secretSend = face.parts.strip.querySelector<HTMLButtonElement>('button.tdc-pill-plain');
    secretSend?.click();
    expect(face.parts.log.textContent).toContain('(hidden)');
  });

  it('covers usersSeat userAdd_fill across door holds, elevate refusal, save refusal and multi-ChRIS', async () => {
    const harness = harness_make();
    const { screen, face } = harness;
    const seat: UsersSeat = (screen as unknown as { usersSeat: UsersSeat }).usersSeat;
    const step: ScriptStep = steps_build(lines_build('chris user add existing --email a@b.co --on store', []))[0] as ScriptStep;

    // READ session held (elevate_ask === null)
    harness.manage = false;
    harness.elevateResult = null;
    face.parts.body.replaceChildren(...seat.users_make(step));
    const heldBtn = face.parts.body.querySelector<HTMLButtonElement>('.ss-user-add button');
    expect(heldBtn?.textContent).toBe('ADD · REFUSED');
    expect(heldBtn?.disabled).toBe(true);

    // READ session that asks (elevate_ask !== null), valid form, MULTIPLE ChRIS seen
    harness.elevateResult = false;
    const chrisRow: ChrisStatusRow = {
      name: 'store',
      url: 'not-a-valid-url',
      porter: null,
      image: null,
      porterVersion: null,
      profile: 'minimal',
      compute: 'store',
      deployed: '2026-11-05T12:00:00Z',
      live: null,
    };
    (screen as unknown as { chrisSeenRead: boolean }).chrisSeenRead = true;
    face.chrisSeen.set('store', chrisRow);
    face.chrisSeen.set('pangea', { ...chrisRow, vm: 'pangea' });
    const stepNoOn: ScriptStep = {
      ...step,
      lines: [{ number: 1, text: 'chris user add existing --email a@b.co', state: 'ready', detail: '', running: null }],
    };
    face.parts.body.replaceChildren(...seat.users_make(stepNoOn));
    const nameInput = face.parts.body.querySelector<HTMLInputElement>('#ss-user-name')!;
    const emailInput = face.parts.body.querySelector<HTMLInputElement>('#ss-user-email')!;

    // Invalid email, then ALREADY A LINE
    nameInput.value = 'existing';
    nameInput.dispatchEvent(new Event('input'));
    emailInput.value = 'not-an-email';
    emailInput.dispatchEvent(new Event('input'));
    expect(face.parts.body.querySelector('.ss-user-add button')?.textContent).toBe('ADD · EMAIL MUST BE AN ADDRESS');
    emailInput.value = 'existing@b.co';
    emailInput.dispatchEvent(new Event('input'));
    expect(face.parts.body.querySelector('.ss-user-add button')?.textContent).toBe('ADD · ALREADY A LINE');

    // NO CHRIS on named VM (`--on missing`)
    const stepOnMissing: ScriptStep = steps_build(lines_build('chris user add existing --email a@b.co --on missing', []))[0] as ScriptStep;
    face.parts.body.replaceChildren(...seat.users_make(stepOnMissing));
    const nameIn2 = face.parts.body.querySelector<HTMLInputElement>('#ss-user-name')!;
    const emailIn2 = face.parts.body.querySelector<HTMLInputElement>('#ss-user-email')!;
    nameIn2.value = 'rudolph';
    nameIn2.dispatchEvent(new Event('input'));
    emailIn2.value = 'rudolph@b.co';
    emailIn2.dispatchEvent(new Event('input'));
    expect(face.parts.body.querySelector('.ss-user-offer')?.textContent).toContain('No ChRIS is deployed on missing');

    // Re-mount stepNoOn for WHICH CHRIS
    face.parts.body.replaceChildren(...seat.users_make(stepNoOn));
    const nameIn3 = face.parts.body.querySelector<HTMLInputElement>('#ss-user-name')!;
    nameIn3.value = 'rudolph';
    nameIn3.dispatchEvent(new Event('input'));
    expect(face.parts.body.querySelector('.ss-user-offer')?.textContent).toContain('stratus runs 2 ChRIS');

    // Single ChRIS in chrisSeen, valid form, door asks -> elevate_ask returns false
    face.chrisSeen.delete('pangea');
    nameIn3.dispatchEvent(new Event('input'));
    const askBtn = face.parts.body.querySelector<HTMLButtonElement>('.ss-user-add button')!;
    expect(askBtn.classList.contains('tdc-pill-asks')).toBe(true);
    askBtn.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(harness.elevateCalls).toHaveLength(1);
    expect(face.lines).toHaveLength(0);

    // Elevate succeeds, but save_send fails (edited stays true)
    harness.elevateResult = true;
    harness.runImpl = async (): Promise<boolean> => false;
    (screen as unknown as { edited: boolean }).edited = true;
    nameIn3.dispatchEvent(new Event('input'));
    face.parts.body.querySelector<HTMLButtonElement>('.ss-user-add button')?.click();
    await new Promise((r) => setTimeout(r, 10));
    expect(face.lines).toHaveLength(1);
  });

  it('covers vmSeat vmNew_make, slider_make and vmUndoing_make across all branches', () => {
    const harness = harness_make();
    const { screen, face } = harness;
    const seat: VmSeat = face.vmSeat;

    face.pricing.limits = LIMITS;
    const stepNamelessVm: ScriptStep = {
      key: 'line-1',
      label: 'VM NEW',
      kind: 'vm new',
      state: 'ready',
      running: null,
      lines: [{ number: 1, text: 'vm new', state: 'ready', detail: '', running: null }],
    };
    expect(seat.vmNew_make(stepNamelessVm).length).toBeGreaterThan(0);
    const stepNoBuild: ScriptStep = steps_build(lines_build('vm new store --vcpu 4 --memory 16 --disk 50 --data 100', []))[0] as ScriptStep;
    const nodesNoBuild = seat.vmNew_make(stepNoBuild);
    expect(nodesNoBuild.map((n) => n.textContent).join(' ')).toContain('DECLARE records the VM; nothing is built.');

    // offerDeclare_is() === false when built !== undefined
    const stepWithBuild: ScriptStep = steps_build(lines_build('vm new store --vcpu 4\nvm build store', []))[0] as ScriptStep;
    const origOfferDeclare = face.offerDeclare_is;
    (face as unknown as { offerDeclare_is: () => boolean }).offerDeclare_is = (): boolean => false;
    expect(seat.vmNew_make(stepWithBuild).map((n) => n.textContent).join(' ')).toContain('BUILD records the size and builds it');
    (face as unknown as { offerDeclare_is: () => boolean }).offerDeclare_is = origOfferDeclare;

    // Slider unknown word & memory without perVcpu
    const line: ScriptLine = stepNoBuild.lines[0] as ScriptLine;
    const customSlider = seat.slider_make(
      line,
      { word: '--custom', label: 'CUSTOM', unit: '', min: 1, max: 10, step: 1 },
      { ...LIMITS, memory: { ...LIMITS.memory, perVcpu: null } },
    );
    const input = customSlider.querySelector<HTMLInputElement>('input')!;
    input.value = '5';
    input.dispatchEvent(new Event('input'));
    expect(line.text).toContain('--custom 5');

    // vmUndoing_make when undoing_shown() is false
    const origUndoing = face.undoing_shown;
    (face as unknown as { undoing_shown: () => boolean }).undoing_shown = (): boolean => false;
    expect(seat.vmNew_make(stepWithBuild).length).toBeGreaterThan(0);
    (face as unknown as { undoing_shown: () => boolean }).undoing_shown = origUndoing;

    // vmUndoing_make when vmsSeenRead is true and row is null vs gone vs protected with tenancy lock
    (seat as unknown as { vmsSeenRead: boolean }).vmsSeenRead = true;
    seat.vmsSeen.clear();
    const absentUndoing = seat.vmNew_make(stepWithBuild);
    expect(absentUndoing.map((n) => n.outerHTML).join('')).toContain('NOTHING BUILT');

    const goneVm: VmStatusRow = {
      name: 'store',
      state: 'gone',
      protected: false,
      ip: null,
      shape: null,
      spec: { net: 'n', open: [], vcpu: 4, memory: 16, disk: 50, data: 100, dataBackup: 'daily', os: 'ubuntu-26.04' },
    };
    seat.vmsSeen.set('store', goneVm);
    expect(seat.vmNew_make(stepWithBuild).map((n) => n.outerHTML).join('')).toContain('THE LOCK · NOTHING TO LOCK');

    const unlockedStandingVm: VmStatusRow = {
      ...goneVm,
      state: 'built',
      protected: false,
      lock: null,
      stands: {
        at: '2026-11-05T14:22:00Z',
        instance: 'RUNNING',
        vcpu: 4,
        memory: 16,
        disk: 50,
        data: 100,
        backup: 'daily',
        open: [80],
        os: 'ubuntu-26.04',
      },
    };
    seat.vmsSeen.set('store', unlockedStandingVm);
    const unlockedHtml = seat.vmNew_make(stepWithBuild).map((n) => n.outerHTML).join('');
    expect(unlockedHtml).toContain('THE LOCK · UNPROTECTED');
    expect(unlockedHtml).toContain('MACHINE EXISTS · DATA EXISTS');

    const lockedVm: VmStatusRow = {
      ...goneVm,
      state: 'built',
      protected: true,
      lock: { at: '2026-11-05T14:22:00Z', kept: true },
      stands: {
        at: '2026-11-05T14:22:00Z',
        instance: 'TERMINATED',
        vcpu: null,
        memory: null,
        disk: null,
        data: null,
        backup: 'none',
        open: [80],
        os: 'ubuntu-26.04',
      },
    };
    seat.vmsSeen.set('store', lockedVm);
    // Also test when session is held so pill.disabled is already true when hold() runs
    harness.manage = false;
    harness.elevateResult = null;
    const lockedHtml = seat.vmNew_make(stepWithBuild).map((n) => n.outerHTML).join('');
    expect(lockedHtml).toContain('THE LOCK · PROTECTED · KEPT IN THE TENANCY');
    expect(lockedHtml).toContain('NO MACHINE · NO DATA');
    expect(screen).toBeDefined();
  });

  it('covers ScriptScreen line_send, rail_draw, header_draw, runningSection_make and side_make edge branches', async () => {
    const harness = harness_make();
    const { screen, face } = harness;

    // Busy lane refusal
    (screen as unknown as { busy: { line: string; step: string | null; since: number } }).busy = {
      line: 'vm build store',
      step: null,
      since: Date.now(),
    };
    expect(await screen.line_send('vm status', null)).toBe(false);
    expect(face.parts.log.textContent).toContain('busy: vm build store is still running');
    (screen as unknown as { busy: null }).busy = null;

    // line_send throwing Error vs non-Error and flushing partial stream
    harness.runImpl = async (): Promise<boolean> => {
      throw new Error('error object boom');
    };
    expect(await screen.line_send('vm status', null)).toBe(false);
    expect(face.parts.log.textContent).toContain('error object boom');

    harness.runImpl = async (): Promise<boolean> => {
      (screen as unknown as { partial: string }).partial = 'partial without newline';
      throw 'raw string error';
    };
    (screen as unknown as { saved: { path: string; at: string; view: string } }).saved = {
      path: '/scripts/mine/store.mise',
      at: '2026-11-05T14:22:00Z',
      view: LIBRARY_VIEW,
    };
    expect(await screen.line_send('vm status', null)).toBe(false);
    expect(face.parts.log.textContent).toContain('raw string error');
    expect(face.parts.log.textContent).toContain('partial without newline');

    // header_draw singular 1 SCRIPT · 1 SOURCE, and path outside /scripts
    const lib = (screen as unknown as { library: ScriptLibrary }).library;
    lib.scripts = [{ path: '/outside.mise', source: '', name: 'outside', counts: null }];
    lib.sources = [{ name: 'std', repo: 'https://example.org', cloned: true, head: null }];
    face.header_draw();
    expect(face.parts.header.textContent).toContain('1 SCRIPT · 1 SOURCE');

    (screen as unknown as { path: string }).path = '/outside.mise';
    (screen as unknown as { rail_draw: () => void }).rail_draw();
    face.header_draw();
    expect(screen.root.textContent).toContain('OUTSIDE THE LIBRARY');

    // runningSection_make with ANSWERED_GOING when answeredGoing is null and lines are present vs empty
    (screen as unknown as { answeredGoing: null }).answeredGoing = null;
    face.steps = [{
      key: 'line-1',
      label: 'VM BUILD',
      kind: 'vm build',
      state: 'ready',
      running: 'answered yes; waiting for its task to start',
      lines: [{ number: 1, text: 'vm build store', state: 'ready', detail: '', running: 'answered yes; waiting for its task to start' }],
    }];
    face.header_draw();
    expect(face.parts.header.textContent).toContain('vm build store: answered yes, starting');
    face.steps = [{
      key: 'line-1',
      label: 'VM BUILD',
      kind: 'vm build',
      state: 'ready',
      running: 'answered yes; waiting for its task to start',
      lines: [],
    }];
    face.header_draw();

    // side_make for empty step lines, chris deploy with chris present vs absent vs unread, and users with chris present
    expect(face.side_make({ key: 'line-1', label: 'OTHER', kind: 'other', state: null, running: null, lines: [] }).textContent).toContain('WHERE IT STANDS');
    const chrisRow: ChrisStatusRow = {
      name: 'store',
      url: 'https://cube.example.org/api/v1/',
      porter: null,
      image: null,
      porterVersion: null,
      profile: 'minimal',
      compute: 'store',
      deployed: '2026-11-05T12:00:00Z',
      live: null,
    };
    face.chrisSeen.set('store', chrisRow);
    const deployStep: ScriptStep = steps_build(lines_build('chris deploy store', []))[0] as ScriptStep;
    const usersStep: ScriptStep = steps_build(lines_build('chris user add ana --email a@b.co --on store', []))[0] as ScriptStep;
    expect(face.side_make(deployStep).textContent).toContain('THE CHRIS · AS IT RUNS');
    expect(face.side_make(usersStep).textContent).toContain('IN THE CHRIS · ITS ACCOUNTS');
  });
});
