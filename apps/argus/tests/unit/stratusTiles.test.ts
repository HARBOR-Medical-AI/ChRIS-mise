/**
 * @jest-environment jsdom
 */
/**
 * @file The stratus composition's tiles: TRUSTED DOMAINS, the clusters from
 * `cluster status` and the machines from `vm status` as one listing, a cluster
 * gone wrong in red, then SCRIPTS, both before FILES; and CAPACITY from
 * `capacity` after it, teaching the line that names a family when there is none.
 */
import { describe, it, expect, jest } from '@jest/globals';
import { limitShort_format, money_text, stratusTiles_make, vmScript_find, zoneShort_format, type StratusTileHooks } from '../../src/compositions/stratus/tiles.js';
import type { ExecuteOutcome } from '../../src/calypso/client.js';
import type { VmStatusRow } from '@fnndsc/menu';
import { vmCondition_derive, vmScript_synthesize } from '../../src/features/vm/model.js';

const CLUSTERS = {
  clusters: [
    { name: 'harbor', path: '/net/oci/t/clusters/harbor', cluster: 'harbor.oci.example.org', lastDone: '09-run', steps: [{ folder: '03-iso', state: 'expired' }, { folder: '09-run', state: 'done' }], resources: { instances: 3 }, cost: { hourly: 0.6213, soFar: 210, currency: 'USD' } },
    { name: 'lab', path: '/net/oci/t/clusters/lab', cluster: null, lastDone: null, steps: [{ folder: '01-preflight', state: 'unknown' }], resources: null },
  ],
};
const CAPACITY = {
  region: 'us-ashburn-1',
  rows: [
    { family: 'E5', limit: 'standard-e5-core-count', zone: 'disG:US-ASHBURN-AD-1', value: 4629, used: 4, available: 4625 },
    { family: 'E5', limit: 'standard-e5-memory-count', zone: null, value: 100, used: null, available: null },
    { family: 'E5', limit: 'standard-e5-core-count', zone: 'disG:US-ASHBURN-AD-2', value: 10, used: 10, available: 0 },
  ],
};

/** The hooks, answering each line with a model or an error, and recording what was asked and opened. */
function hooks_make(answers: Record<string, unknown>, seen: string[], named: string[][] = []): StratusTileHooks {
  return {
    line_ask: async (line: string): Promise<ExecuteOutcome> => {
      const kind: string = line.startsWith('cluster') ? 'stratus.clusters' : line.startsWith('ls') ? 'fs.listing' : line.startsWith('play') ? 'manifest.status' : line === 'vm status' ? 'stratus.vm.status' : line === 'vm cost' ? 'stratus.vm.cost' : 'stratus.capacity';
      const data: unknown = answers[line];
      return (data === undefined
        ? { envelopes: [{ status: 'error', rendered: '', renderedErr: `${line}: refused\n` }] }
        : { envelopes: [{ status: 'ok', rendered: '', model: { kind, data } }] }) as unknown as ExecuteOutcome;
    },
    cluster_open: (name: string): void => { seen.push(`cluster ${name}`); },
    script_open: (path: string): void => { seen.push(`scripts open ${path}`); },
    vm_open: (name: string): void => { seen.push(`vm ${name}`); },
    vmNames_seen: (names: string[]): void => { named.push(['vm', ...names]); },
    home_open: (): void => { seen.push('home'); },
    line_run: (line: string): void => { seen.push(`run ${line}`); },
    capacity_open: (family: string): void => { seen.push(`capacity:${family}`); },
    names_seen: (names: string[]): void => { named.push(names); },
  };
}

const VM_STATUS = { vms: [
  { name: 'store', state: 'built', region: 'us-ashburn-1', spec: { net: 'n', open: [80, 443], vcpu: 2, memory: 8, disk: 50, data: 50, dataBackup: 'daily', os: 'ubuntu-26.04' }, address: '203.0.113.10', inside: '10.20.0.5', protected: true, built: '2026-11-01T00:00:00Z', chris: { profile: 'minimal', compute: 'NERC', host: 'cube.chrisproject.org', url: 'https://cube.chrisproject.org/api/v1/', porter: 'porter.chrisproject.org' } },
  { name: 'blt', state: 'declared', region: 'us-ashburn-1', spec: { net: 'n', open: [], vcpu: 4, memory: 16, disk: 50, data: 1024, dataBackup: 'daily', os: 'ubuntu-26.04' }, address: null, inside: null, protected: true, built: null, chris: null },
] };
const VM_COST = { vms: [
  { name: 'store', declared: true, spec: VM_STATUS.vms[0]!.spec, cost: { machineHour: 0.049, dataHour: 0.003, currency: 'USD' }, changes: [], before: null },
  { name: 'blt', declared: true, spec: VM_STATUS.vms[1]!.spec, cost: { machineHour: 0.1, dataHour: 0.05, currency: 'USD' }, changes: [], before: null },
] };

describe('the stratus tiles', () => {
  it('TRUSTED DOMAINS leads, before FILES: the clusters, then each VM kept here with its state, the ChRIS on it or its size, and what they bill together; a row opens its controller, the count every Trusted Domain', async () => {
    const seen: string[] = [];
    const named: string[][] = [];
    const answers: Record<string, unknown> = {
      'cluster status': CLUSTERS, capacity: CAPACITY, 'vm status': VM_STATUS, 'vm cost': VM_COST,
      'ls /scripts': [{ path: '/scripts', items: [{ name: 'chrisproject', type: 'source', status: 'cloned' }] }],
      'ls /scripts/chrisproject': [{ path: '/scripts/chrisproject', items: [{ name: 'store.mise', type: 'script' }] }],
      'play /scripts/chrisproject/store.mise --status': { manifest: 'store', lines: [{ number: 1, text: 'net new n --cidr 10.0.0.0/16', state: 'done', detail: '' }, { number: 2, text: 'vm new store --net n --vcpu 2 --memory 8 --disk 50 --data 50 --os ubuntu-26.04', state: 'done', detail: '' }, { number: 3, text: 'vm build store', state: 'done', detail: '' }] },
    };
    const tiles = await stratusTiles_make(hooks_make(answers, seen, named))();
    const foundations = tiles.beforeFiles![0]!;
    expect(foundations.name).toBe('TRUSTED DOMAINS');
    // The bill counts what stands in the cloud: the clusters and the built store, not the declared blt.
    expect(foundations.figures.map((f) => [f.text, f.errored ?? false])).toEqual([['4 TRUSTED DOMAINS', false], ['1 NEEDS A LOOK', true], ['$0.67/H', false]]);
    expect(foundations.rows.map((r) => [r.text, r.errored])).toEqual([
      ['harbor  OPENSHIFT  09-run  $0.62/h  harbor.oci.example.org', true],
      ['lab  OPENSHIFT  NOTHING DONE', false],
      ['store  VM  RUNNING  cube.chrisproject.org  $0.05/h', false],
      ['blt  VM  DECLARED  4 vCPU · 16 GiB  $0.15/h', false],
    ]);
    foundations.rows[0]!.open!();
    foundations.rows[2]!.open!();
    foundations.rows[3]!.open!();
    foundations.figures[0]!.open!();
    foundations.enter();
    expect(seen).toEqual(['cluster harbor', 'vm store', 'vm blt', 'vm ', 'vm ']);
    expect(named).toContainEqual(['vm', 'store', 'blt']);
    expect(vmScript_find([{ path: '/s/a.mise', source: 's', standing: '', running: null, lines: ['vm new storex --net n'] }], 'store')).toBeNull();
    // With no VM answer the tile still stands, with the clusters alone.
    const none = await stratusTiles_make(hooks_make({ 'cluster status': CLUSTERS, capacity: CAPACITY }, []))();
    expect(none.beforeFiles![0]!.figures.map((f) => f.text)).toEqual(['2 TRUSTED DOMAINS', '1 NEEDS A LOOK', '$0.62/H']);
  });

  it('TRUSTED DOMAINS lists a VM the tenancy runs that this session keeps no record of, as found, with what the cloud says it is doing', async () => {
    const found = { vms: [{
      name: 'store', state: 'found', region: 'us-ashburn-1', spec: null, address: '129.158.63.113', inside: '10.20.0.234', protected: false, built: null, chris: null,
      found: { state: 'running', instanceId: 'ocid1.instance.store', shape: 'VM.Standard.E5.Flex', vcpus: 2, memoryGib: 8, tagged: true },
    }] };
    const tiles = await stratusTiles_make(hooks_make({ 'cluster status': { clusters: [] }, capacity: CAPACITY, 'vm status': found, 'vm cost': { vms: [] } }, []))();
    const foundations = tiles.beforeFiles![0]!;
    expect(foundations.figures.map((f) => f.text)).toEqual(['1 TRUSTED DOMAIN']);
    expect(foundations.rows.map((r) => r.text)).toEqual(['store  VM  FOUND · RUNNING  129.158.63.113']);
    expect(vmCondition_derive(found.vms[0] as VmStatusRow, false)).toBe('FOUND · RUNNING');
    expect(vmScript_synthesize(found.vms[0] as VmStatusRow)).toContain('--vcpu 2 --memory 8');
  });

  it('SCRIPTS stands between the frame\'s FILES and CAPACITY: each script in the library with where its lines stand, a row opening the script screen on it', async () => {
    const seen: string[] = [];
    const answers: Record<string, unknown> = {
      'cluster status': CLUSTERS, capacity: CAPACITY,
      'ls /scripts': [{ path: '/scripts', items: [{ name: 'chrisproject', type: 'source', status: 'cloned' }, { name: 'mine', type: 'dir' }] }],
      'ls /scripts/chrisproject': [{ path: '/scripts/chrisproject', items: [{ name: 'store.mise', type: 'script' }, { name: 'README.md', type: 'file' }] }],
      'ls /scripts/mine': [{ path: '/scripts/mine', items: [{ name: 'try.mise', type: 'script' }] }],
      'play /scripts/chrisproject/store.mise --status': { manifest: 'store', lines: [{ number: 1, text: 'net new n --cidr 10.0.0.0/16', state: 'done', detail: '' }, { number: 2, text: 'vm build s', state: 'changed', detail: '' }] },
    };
    const tiles = await stratusTiles_make(hooks_make(answers, seen))();
    const scripts = tiles.beforeFiles![1]!;
    expect(scripts.name).toBe('SCRIPTS');
    expect(scripts.figures.map((f) => f.text)).toEqual(['2 SCRIPTS', 'CHANGED SINCE BUILT']);
    expect(scripts.rows.map((r) => [r.text, r.errored])).toEqual([['store  CHRISPROJECT  1 DONE · 1 CHANGED', true], ['try  MINE  NOT READ', false]]);
    scripts.rows[0]!.open!();
    scripts.enter();
    expect(seen).toEqual(['scripts open /scripts/chrisproject/store.mise', 'scripts open ']);
    // A script with a step running says so in place of its counts, and the tile says a step runs.
    const building = await stratusTiles_make(hooks_make({
      ...answers,
      'play /scripts/chrisproject/store.mise --status': { manifest: 'store', lines: [{ number: 1, text: 'net new n --cidr 10.0.0.0/16', state: 'done', detail: '' }, { number: 2, text: 'vm build s', state: 'ready', detail: '', running: '/proc/steps/vm-s-apply-machine' }] },
    }, []))();
    expect(building.beforeFiles![1]!.figures.map((f) => f.text)).toEqual(['2 SCRIPTS', 'A STEP IS RUNNING']);
    expect(building.beforeFiles![1]!.rows[0]!.text).toBe('store  CHRISPROJECT  RUNNING · VM BUILD');
    // With no library answer the tile still stands, empty.
    const none = await stratusTiles_make(hooks_make({ 'cluster status': CLUSTERS, capacity: CAPACITY }, []))();
    expect(none.beforeFiles![1]!.figures).toEqual([{ text: 'NONE' }]);
    const malformed = await stratusTiles_make(hooks_make({ 'cluster status': CLUSTERS, capacity: CAPACITY, 'ls /scripts': [{}] }, []))();
    expect(malformed.beforeFiles![1]!.figures).toEqual([{ text: 'NONE' }]);
    // When steps_build throws on the first script of two, the per-script recovery keeps its texts and reads the second.
    const twoScripts: Record<string, unknown> = {
      'cluster status': CLUSTERS, capacity: CAPACITY, 'vm status': VM_STATUS, 'vm cost': VM_COST,
      'ls /scripts': [{ path: '/scripts', items: [{ name: 'mine', type: 'dir' }] }],
      'ls /scripts/mine': [{ path: '/scripts/mine', items: [{ name: 'first.mise', type: 'script' }, { name: 'second.mise', type: 'script' }] }],
      'play /scripts/mine/first.mise --status': { manifest: 'first', lines: [{ number: 1, text: 'vm new store --net n --vcpu 2 --memory 8 --disk 50 --data 50 --os ubuntu-26.04', state: 'done', detail: '' }] },
      'play /scripts/mine/second.mise --status': { manifest: 'second', lines: [{ number: 1, text: 'net new n --cidr 10.0.0.0/16', state: 'done', detail: '' }] },
    };
    const atSpy = jest.spyOn(Array.prototype, 'at').mockImplementationOnce(() => {
      throw new Error('steps_build boom');
    });
    const recovered = await stratusTiles_make(hooks_make(twoScripts, []))();
    atSpy.mockRestore();
    expect(recovered.beforeFiles![1]!.rows.map((r) => [r.text, r.errored])).toEqual([
      ['first  MINE  NOT READ', false],
      ['second  MINE  1 DONE', false],
    ]);
  });

  it('a cluster found in the tenancy and not adopted reads its condition in place of a last step, and one with nothing left reads GONE and is counted apart', async () => {
    const found = { clusters: [
      { name: 'harbor', path: '/net/oci/t/clusters/harbor', cluster: 'harbor.oci.example.org', lastDone: null, steps: [], resources: null, origin: 'found', condition: 'UP' },
      { name: 'quay', path: '/net/oci/t/clusters/quay', cluster: null, lastDone: null, steps: [], resources: null, origin: 'found', condition: 'GONE' },
    ] };
    const tiles = await stratusTiles_make(hooks_make({ 'cluster status': found, capacity: CAPACITY }, [], []))();
    expect(tiles.beforeFiles![0]!.rows.map((r) => r.text)).toEqual(['harbor  OPENSHIFT  RUNNING · NOT ADOPTED  harbor.oci.example.org', 'quay  OPENSHIFT  TORN DOWN']);
    expect(tiles.beforeFiles![0]!.figures.map((f) => f.text)).toEqual(['1 TRUSTED DOMAIN', '1 TORN DOWN']);
  });

  it('order the home: TRUSTED DOMAINS then SCRIPTS before FILES, CAPACITY after it, and no lead to move them', async () => {
    const named: string[][] = [];
    const tiles = await stratusTiles_make(hooks_make({ 'cluster status': CLUSTERS, capacity: CAPACITY, 'vm status': VM_STATUS, 'vm cost': VM_COST }, [], named))();
    expect(tiles.beforeFiles!.map((tile) => tile.name)).toEqual(['TRUSTED DOMAINS', 'SCRIPTS']);
    expect(tiles.afterFiles.map((tile) => tile.name)).toEqual(['CAPACITY']);
    expect(tiles.lead).toBeUndefined();
    // The paint tells the language the clusters, so `cluster harbor` opens the controller before it has read them.
    expect(named.filter((names: string[]): boolean => names[0] !== 'vm')).toEqual([['harbor', 'lab']]);
    expect(money_text(1, 'EUR')).toBe('EUR 1.00');
    expect(tiles.about?.['files']?.text).toContain('one folder per cluster this session knows');
  });

  it('place CAPACITY after FILES: per zone, free of permitted, red where nothing is free', async () => {
    const seen: string[] = [];
    const tiles = await stratusTiles_make(hooks_make({ 'cluster status': CLUSTERS, capacity: CAPACITY }, seen))();
    const capacity = tiles.afterFiles[0]!;
    expect(capacity.figures).toEqual([{ text: 'US-ASHBURN-1' }]);
    expect(capacity.rows.map((r) => [r.text, r.errored])).toEqual([
      ['E5  US-ASHBURN-AD-1  core  4625 / 4629 FREE', false],
      ['E5  REGION  memory  100 PERMITTED', false],
      ['E5  US-ASHBURN-AD-2  core  0 / 10 FREE', true],
    ]);
    // A row opens the CAPACITY pane on its family; the tile on every family (#1284).
    capacity.rows[0]!.open!();
    capacity.enter();
    expect(seen).toEqual(['capacity:E5', 'capacity:']);
  });

  it('count none with no clusters, and open the pane with nothing read', async () => {
    const seen: string[] = [];
    const tiles = await stratusTiles_make(hooks_make({ 'cluster status': { clusters: [] } }, seen))();
    expect(tiles.beforeFiles![0]!.figures.map((f) => f.text)).toEqual(['0 TRUSTED DOMAINS']);
    const capacity = tiles.afterFiles[0]!;
    expect(capacity.figures).toEqual([{ text: 'NOT READ' }]);
    capacity.rows[0]!.open!();
    expect(seen).toEqual(['capacity:']);
    const refused = await stratusTiles_make(hooks_make({}, []))();
    expect(refused.beforeFiles![0]!.rows).toEqual([]);
  });

  it('paints TRUSTED DOMAINS without waiting on a slow capacity, and paints again when it lands', async () => {
    const seen: string[] = [];
    let capacity_answer: (answer: ExecuteOutcome) => void = (): void => {};
    const slow: Promise<ExecuteOutcome> = new Promise<ExecuteOutcome>((resolve: (answer: ExecuteOutcome) => void): void => { capacity_answer = resolve; });
    const asked: string[] = [];
    const base: StratusTileHooks = hooks_make({ 'cluster status': CLUSTERS, capacity: CAPACITY }, seen);
    const hooks: StratusTileHooks = {
      ...base,
      line_ask: (line: string): Promise<ExecuteOutcome> => { asked.push(line); return line === 'capacity' ? slow : base.line_ask(line); },
      repaint: (): void => { seen.push('repaint'); },
      capacityGraceMs: 20,
    };
    const source = stratusTiles_make(hooks);
    const first = await source();
    expect(first.beforeFiles![0]!.figures[0]?.text).toBe('2 TRUSTED DOMAINS');
    expect(first.afterFiles[0]!.figures).toEqual([{ text: 'READING' }]);
    expect(seen).toEqual([]);
    // A second paint while the first capacity is on its way asks for no second one.
    await source();
    expect(asked.filter((line: string): boolean => line === 'capacity')).toHaveLength(1);
    capacity_answer(await base.line_ask('capacity'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual(['repaint']);
    // The repaint's ask answers at once, and the tile reads the region.
    const painted = await source();
    expect(asked.filter((line: string): boolean => line === 'capacity')).toHaveLength(2);
    expect(painted.afterFiles[0]!.figures).toEqual([{ text: 'US-ASHBURN-1' }]);
  });

  it('shortens zones and limits to what a tile has room for', () => {
    expect(zoneShort_format('disG:US-ASHBURN-AD-1')).toBe('US-ASHBURN-AD-1');
    expect(zoneShort_format('us-east-1a')).toBe('us-east-1a');
    expect(zoneShort_format(null)).toBe('REGION');
    expect(limitShort_format({ family: 'A1', limit: 'standard-a1-memory-count', zone: null, value: 1, used: null, available: null })).toBe('memory');
    expect(limitShort_format({ family: 'GPU', limit: 'gpu-a10-count', zone: null, value: 1, used: null, available: null })).toBe('a10');
  });
});
