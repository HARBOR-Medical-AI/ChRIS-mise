/**
 * @jest-environment jsdom
 */
/**
 * @file The TD controller's route: where a domain stands on each stop from its
 * sizes to an open ChRIS, the one act that comes next, the line that deploys
 * ChRIS, and the map and card drawn from them.
 */
import { describe, it, expect } from '@jest/globals';
import type { ChrisStatusRow, ClusterSpecModel, ClusterSummary, FoundationChris } from '@fnndsc/menu';

import { chrisLine_build, chrisRefusal_derive } from '../../src/features/controller/chris.js';
import type { ControllerHooks } from '../../src/features/controller/hooks.js';
import { chrisLooks_build, route_build, routeNext_derive, routeOpen_pick, runningSaid_render, type RouteStop } from '../../src/features/controller/route.js';
import { TdController } from '../../src/features/controller/screen.js';
import { userLine_build, userRefusal_derive } from '../../src/features/controller/users.js';

const NAMES: readonly string[] = ['compartment', 'preflight', 'cluster', 'iso', 'infra-plan', 'infra-apply', 'files', 'dns', 'manifests', 'hosts', 'run', 'postinstall', 'workers', 'verify'];
const SPEC: ClusterSpecModel = {
  family: 'E5',
  controlPlane: { count: 1, vcpu: 8, ramGib: 24, bootGib: 200, bootTier: 'ultra' },
  workers: { count: 2, vcpu: 8, ramGib: 40, bootGib: 120, bootTier: 'balanced' },
  chris: { dataGib: 20, databaseGib: 5, queueGib: 1 },
};
const LINE: string = 'chris deploy quay --on quay --profile minimal';

/** A cluster built as far as `done` steps, the next one standing as `state`. */
const cluster_make = (done: number, state: string = 'not done', extra: Partial<ClusterSummary> = {}): ClusterSummary => ({
  name: 'quay', path: '/net/oci/t/clusters/quay', cluster: 'quay.oci.example.org', lastDone: null,
  steps: NAMES.map((name: string, index: number) => ({ folder: `${index}-${name}`, name, state: index < done ? 'done' : index === done ? state : 'not done', evidence: index === done && state === 'failed' ? 'no quota' : 'x' })),
  resources: null, cost: null, condition: done === NAMES.length ? 'UP' : 'PARTLY BUILT', billing: done > 5, origin: 'built', protected: true, refused: {},
  region: 'us-ashburn-1', compartment: null, gone: null, spec: SPEC, next: NAMES[done] ?? null, billingStep: 'infra-apply', running: null, plan: null,
  verify: done === NAMES.length ? { at: '2026-12-28T10:00:00.000Z', checks: [{ name: 'nodes', ok: true, note: '' }, { name: 'dns', ok: true, note: '' }] } : null, asking: null,
  ...extra,
});

const chris_make = (condition: FoundationChris['condition'], states: readonly string[], note: string | null = null): FoundationChris => ({
  name: 'quay', url: condition === 'SERVING' ? 'https://cube.apps.quay.example.org/api/v1/' : null, condition, profile: 'minimal',
  phases: ['deploy', 'seed', 'smoke'].map((name: string, index: number) => ({ name, state: states[index] ?? 'not done', started: null, ended: null, note: states[index] === 'failed' ? note : null })),
});

const stands = (stops: ReadonlyArray<RouteStop>): string[] => stops.map((stop: RouteStop): string => stop.state);

const controller_make = (cluster: ClusterSummary, row: ChrisStatusRow | null = null): { controller: TdController; sent: string[]; reads: string[] } => {
  const sent: string[] = [];
  const reads: string[] = [];
  const hooks: ControllerHooks = {
    run: async (line: string): Promise<void> => { sent.push(line); }, refresh: async (): Promise<void> => undefined, size_read: async () => null as never, chris_read: async (name: string): Promise<ChrisStatusRow | null> => { reads.push(name); return row; },
    stop: (): void => undefined, leave: (): void => undefined, manage_is: (): boolean => true, elevate_ask: null, voice: { pill: (): void => undefined, cue: (): void => undefined },
  };
  const controller: TdController = new TdController(hooks);
  document.body.append(controller.root);
  controller.clusters_take([cluster]);
  controller.cluster_choose('quay');
  controller.view_show('overview');
  return { controller, sent, reads };
};

describe('the route', () => {
  it('puts all fourteen build steps inside three stops and the deploy inside a fourth', () => {
    expect(route_build(cluster_make(0)).map((stop: RouteStop): string => `${stop.key} ${stop.steps.length}`)).toEqual(['size 0', 'prepare 5', 'build 8', 'check 1', 'deploy 3', 'open 0']);
  });

  it('says where the domain stands, and opens the stop it is at', () => {
    expect(stands(route_build(null))).toEqual(['next', 'later', 'later', 'later', 'later', 'later']);
    const running: ClusterSummary = cluster_make(9, 'running', { running: { job: 'quay-build', step: 'hosts', since: null }, condition: 'BUILDING' });
    expect(stands(route_build(running))).toEqual(['done', 'done', 'running', 'later', 'later', 'later']);
    expect(route_build(running)[2]?.said).toBe('5 OF 8 · hosts');
    expect(routeOpen_pick(running, route_build(running))).toBe('build');
    const built: ClusterSummary = cluster_make(14);
    expect(stands(route_build(built))).toEqual(['done', 'done', 'done', 'done', 'next', 'later']);
    expect(route_build(built, undefined, Date.parse('2026-12-28T12:00:00.000Z'))[3]?.said).toMatch(/^2 OF 2 PASS · 2h.* AGO$/);
    expect(routeOpen_pick(built, route_build(built))).toBe('deploy');
    expect(stands(route_build({ ...built, chris: [chris_make('SERVING', ['done', 'done', 'done'])] }))).toEqual(Array(6).fill('done'));
  });

  it('names one act that comes next, and none while a task runs or a question stands', () => {
    expect(routeNext_derive(cluster_make(0), LINE)).toMatchObject({ word: 'NEXT', label: 'BUILD', line: 'cluster build quay' });
    const failed = routeNext_derive(cluster_make(7, 'failed'), LINE);
    expect(failed).toMatchObject({ word: 'STOPPED', label: 'RESUME BUILD', line: 'cluster build quay' });
    expect(failed?.said).toBe('The build stopped at dns: no quota. Everything created so far is kept and still billed. RESUME BUILD continues from dns.');
    expect(routeNext_derive(cluster_make(14), LINE)).toMatchObject({ word: 'NEXT', label: 'DEPLOY CHRIS ON QUAY', line: LINE, settings: true });
    expect(routeNext_derive(cluster_make(9, 'running', { running: { job: 'quay-build', step: 'hosts', since: null } }), LINE)).toBeNull();
    expect(routeNext_derive(cluster_make(14, 'not done', { chris: [chris_make('DEPLOYING', ['done', 'running'])] }), LINE)).toBeNull();
    expect(routeNext_derive(cluster_make(14, 'not done', { chris: [chris_make('FAILED', ['done', 'failed'], 'the store did not answer')] }), LINE)).toMatchObject({
      word: 'STOPPED', label: 'RESUME DEPLOY', line: LINE, settings: false, said: 'The ChRIS deploy stopped at seed: the store did not answer. Everything installed so far is kept. RESUME DEPLOY continues from seed.',
    });
    expect(routeNext_derive(cluster_make(14, 'not done', { chris: [chris_make('SERVING', ['done', 'done', 'done'])] }), LINE)).toMatchObject({ word: 'DONE', label: 'OPEN CHRIS', line: null, href: 'https://cube.apps.quay.example.org/api/v1/' });
  });

  it('a deploy over a ChRIS that already runs names what it adds, and a first one says what it installs', () => {
    const running: FoundationChris = { ...chris_make('DEPLOYING', ['running']), porter: null };
    const note_read = (chris: FoundationChris): string => chrisLooks_build(cluster_make(14, 'not done', { chris: [chris] }))[0]?.note ?? '';
    const CUBE_UP = { name: 'CUBE', what: 'the ChRIS server', up: true };
    // Before its parts are read again, the list is the last deploy's, from before there was a porter.
    expect(note_read({ ...running, parts: [CUBE_UP] })).toBe('Installing the web interface. The rest of ChRIS is already running.');
    expect(note_read({ ...running, porter: 'https://porter.apps.quay.example.org/', parts: [CUBE_UP, { name: 'Orthanc', what: 'the PACS', up: false }, { name: 'porter', what: 'the web interface', up: false }] })).toBe('Installing Orthanc and the web interface. The rest of ChRIS is already running.');
    expect(note_read({ ...running, porter: 'https://porter.apps.quay.example.org/', berths: true, parts: [{ name: 'Berths', what: 'x', up: false }, CUBE_UP] })).toBe('Installing berths. The rest of ChRIS is already running.');
    expect(note_read({ ...running, parts: [{ ...CUBE_UP, up: false }] })).toBe('Installs ChRIS and its web interface');
    expect(note_read({ ...running, porter: 'https://porter.apps.quay.example.org/', berths: true, parts: [CUBE_UP] })).toBe('Updating the web interface and berths. The rest of ChRIS is already running.');
  });

  it('opens the sign-in page once porter is up, and until then offers to add it, on CHRIS too', async () => {
    const up: FoundationChris = { ...chris_make('SERVING', ['done', 'done', 'done']), porter: 'https://porter.apps.quay.example.org/' };
    expect(routeNext_derive(cluster_make(14, 'not done', { chris: [up] }), LINE)).toMatchObject({ word: 'DONE', label: 'OPEN CHRIS', href: 'https://porter.apps.quay.example.org/', line: null });
    const bare: ClusterSummary = cluster_make(14, 'not done', { chris: [{ ...up, porter: null }] });
    expect(routeNext_derive(bare, LINE)).toMatchObject({ word: 'NEXT', label: 'ADD WEB INTERFACE', line: LINE, href: null });
    expect(route_build(bare).at(-1)).toMatchObject({ key: 'open', state: 'next', said: 'NO WEB INTERFACE' });
    const { controller, sent } = controller_make(bare);
    controller.view_show('chris');
    expect(controller.root.querySelector('.tdc-next')?.textContent).toContain('nobody can sign in from a browser');
    expect([...controller.root.querySelectorAll('a')].some((one): boolean => one.textContent === 'OPEN CHRIS')).toBe(false);
    controller.root.querySelector<HTMLButtonElement>('.tdc-next-act')?.click();
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(sent).toEqual([LINE]);
    controller.root.remove();
    const { controller: after } = controller_make(cluster_make(14, 'not done', { chris: [up] }));
    after.view_show('chris');
    expect(after.root.querySelector('.tdc-next')).toBeNull();
    expect([...after.root.querySelectorAll('a')].find((one): boolean => one.textContent === 'OPEN CHRIS')?.href).toBe('https://porter.apps.quay.example.org/');
    after.root.remove();
  });

  it('a later check that found a fault stands before ChRIS, and only an address of the web is opened', () => {
    const faulted: ClusterSummary = cluster_make(14, 'not done', { verify: { at: null, checks: [{ name: 'nodes', ok: false, note: '' }] } });
    expect(route_build(faulted)[3]?.state).toBe('failed');
    expect(routeNext_derive(faulted, LINE)).toMatchObject({ word: 'STOPPED', label: 'VERIFY AGAIN', line: 'cluster verify quay' });
    const odd: FoundationChris = { ...chris_make('SERVING', ['done', 'done', 'done']), url: 'javascript:alert(1)' };
    expect(routeNext_derive(cluster_make(14, 'not done', { chris: [odd] }), LINE)).toMatchObject({ label: null, href: null });
  });

  it('writes the deploy line from its settings, and holds one the engine would refuse', () => {
    const plain = { name: 'quay', profile: 'minimal', porterHost: '', cubeHost: '', email: '' };
    expect(chrisLine_build('quay', plain)).toBe(LINE);
    expect(chrisLine_build('quay', { ...plain, cubeHost: 'chris.example.org', email: 'a@example.org' })).toBe(`${LINE} --cube-host chris.example.org --acme-email a@example.org`);
    expect(chrisLine_build('quay', { ...plain, studies: { own: true, gib: '200' } })).toBe(LINE);
    expect(chrisLine_build('quay', { ...plain, profile: 'complete', studies: { own: true, gib: '200' } })).toBe('chris deploy quay --on quay --profile complete --studies 200');
    expect(chrisRefusal_derive({ ...plain, profile: 'complete', studies: { own: true, gib: '20' } })).toMatch(/^Change ORTHANC STORAGE/);
    expect(chrisRefusal_derive(plain)).toBeNull();
    expect(chrisRefusal_derive({ ...plain, name: 'Quay' })).toMatch(/^Change NAME/);
    expect(chrisRefusal_derive({ ...plain, cubeHost: 'not a host' })).toMatch(/^Change CUBE ADDRESS/);
    expect(chrisRefusal_derive({ ...plain, email: 'nobody' })).toMatch(/^Change CERTIFICATE EMAIL/);
    expect(chrisLine_build('quay', { ...plain, porterHost: 'hub.example.org', email: 'a@example.org' })).toBe(`${LINE} --porter-host hub.example.org --acme-email a@example.org`);
    expect(chrisRefusal_derive({ ...plain, porterHost: 'not a host' })).toMatch(/^Change SIGN-IN ADDRESS/);
    expect(chrisRefusal_derive({ ...plain, porterHost: 'hub.example.org' })).toMatch(/^Enter CERTIFICATE EMAIL/);
    expect(chrisRefusal_derive({ ...plain, porterHost: 'hub' })).toBeNull();
  });
});

describe('the map', () => {
  it('draws one loop and the card, sends the line as shown, and a press opens another stop or shuts it', async () => {
    const { controller, sent } = controller_make(cluster_make(14));
    const root: HTMLElement = controller.root;
    const loops = (): string[] => [...root.querySelectorAll('.tdc-loop-name')].map((name: Element): string => name.textContent ?? '');
    const stop_press = (key: string): void => { root.querySelector<HTMLButtonElement>(`.tdc-stop[data-stop="${key}"]`)?.click(); };
    expect(loops()).toEqual(['deploy', 'seed', 'smoke']);
    stop_press('check');
    expect(loops()).toEqual(['verify']);
    stop_press('check');
    expect(loops()).toEqual([]);
    const shown: string = root.querySelector('.tdc-next-line')?.textContent ?? '';
    root.querySelector<HTMLButtonElement>('.tdc-next-act')?.click();
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(sent).toEqual([shown]);
    expect(shown).toBe(LINE);
    // The card stands in its own place over the log, never in the body it would cover.
    expect(root.querySelector('.tdc-dock .tdc-next')).not.toBeNull();
    expect(root.querySelector('.tdc-body .tdc-next')).toBeNull();
    controller.dispose(); root.remove();
  });

  it('CHRIS sets the line the card sends, and a redraw keeps the field being typed in', () => {
    const { controller } = controller_make(cluster_make(14));
    controller.view_show('chris');
    const field = (): HTMLInputElement => controller.root.querySelector('#tdc-chris-name') as HTMLInputElement;
    field().focus();
    field().value = 'harbor';
    field().dispatchEvent(new Event('input'));
    expect(controller.root.querySelector('.tdc-next-line')?.textContent).toBe('chris deploy harbor --on quay --profile minimal');
    controller.cluster_take(cluster_make(14));
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe('harbor');
    field().value = 'Not A Name';
    field().dispatchEvent(new Event('input'));
    expect(controller.root.querySelector<HTMLButtonElement>('.tdc-next-act')?.disabled).toBe(true);
    controller.dispose(); controller.root.remove();
  });
});

describe('the users of a ChRIS on a cluster', () => {
  const serving: ClusterSummary = cluster_make(14, 'not done', { chris: [chris_make('SERVING', ['done', 'done', 'done'])] });
  const row: ChrisStatusRow = {
    vm: 'quay', cluster: 'quay', profile: 'minimal', compute: 'quay', url: 'https://cube.apps.quay.example.org/api/v1/', host: null, porter: null, deployed: '2026-12-28T16:35:24Z', image: null, porterVersion: null,
    live: { at: '2026-12-28T16:40:00Z', cube: { url: 'https://cube.apps.quay.example.org/api/v1/', status: 200, admin: null }, porter: null, accountsWhy: null, groups: ['all_users', 'pacs_users'],
      accounts: [{ username: 'chris', email: 'dev@example.org', id: 1, groups: ['all_users'] }, { username: 'jorge', email: 'jorge@example.org', id: 2, groups: ['all_users', 'pacs_users'] }] },
  };
  const settle = async (): Promise<void> => { for (let at: number = 0; at < 10; at += 1) await Promise.resolve(); };
  const button_find = (controller: TdController, label: string): HTMLButtonElement | undefined => [...controller.root.querySelectorAll<HTMLButtonElement>('button')].find((one): boolean => one.textContent === label);

  it('writes the line that adds one, and says what holds it back', () => {
    expect(userLine_build('quay', { name: 'jorge', email: 'j@example.org', groups: ' pacs_users, radiology ' })).toBe('chris user add jorge --email j@example.org --groups pacs_users,radiology --on quay');
    expect(userRefusal_derive({ name: 'jo', email: '', groups: '' }, [])).toContain('Change USER NAME');
    expect(userRefusal_derive({ name: 'jorge', email: 'j@example.org', groups: '' }, row.live?.accounts ?? [])).toContain('jorge already exists');
    expect(userRefusal_derive({ name: 'anabela', email: '', groups: '' }, [])).toContain('Change EMAIL');
    expect(userRefusal_derive({ name: 'anabela', email: 'jorge@example.org', groups: '' }, row.live?.accounts ?? [])).toContain('belongs to jorge');
    expect(userRefusal_derive({ name: 'anabela', email: 'a@example.org', groups: 'bad group' }, [])).toContain('Change GROUPS');
    expect(userRefusal_derive({ name: 'anabela', email: 'a@example.org', groups: 'pacs_users' }, [])).toBeNull();
  });

  it('lists them once CHRIS is opened, adds one by its line, and reads them again after', async () => {
    const { controller, sent, reads } = controller_make(serving, row);
    expect(reads).toEqual([]);
    button_find(controller, 'ADD USERS')?.click();
    expect(controller.root.textContent).toContain('READING USERS');
    await settle();
    expect(controller.root.textContent).toContain('jorge@example.org · pacs_users');
    // The admin is listed and never deleted from here: one account, one DELETE.
    expect([...controller.root.querySelectorAll('button')].filter((one): boolean => one.textContent === 'DELETE')).toHaveLength(1);
    expect(button_find(controller, 'ADD USER')?.disabled).toBe(true);
    for (const [id, value] of [['name', 'anabela'], ['email', 'ana@example.org']]) {
      const input = controller.root.querySelector<HTMLInputElement>(`#tdc-user-${id}`) as HTMLInputElement;
      input.value = value as string;
      input.dispatchEvent(new Event('input'));
    }
    // The groups are CUBE's own, offered by name; all_users is every account's, so no button.
    expect(button_find(controller, 'all_users')).toBeUndefined();
    button_find(controller, 'pacs_users')?.click();
    expect(button_find(controller, 'pacs_users')?.getAttribute('aria-pressed')).toBe('true');
    button_find(controller, 'ADD USER')?.click();
    await settle();
    expect(sent).toEqual(['chris user add anabela --email ana@example.org --groups pacs_users --on quay']);
    expect(reads.length).toBeGreaterThan(1);
    controller.dispose();
  });

  it('changes what a ChRIS that is up is made of: another profile brings the pill that sends its deploy, the one it runs takes it away', async () => {
    const { controller, sent } = controller_make(serving, row);
    controller.view_show('chris');
    await settle();
    expect(button_find(controller, 'MINIMAL')?.getAttribute('aria-pressed')).toBe('true');
    button_find(controller, 'COMPLETE')?.click();
    expect(controller.root.textContent).toContain('Currently MINIMAL.');
    button_find(controller, 'MINIMAL')?.click();
    expect(button_find(controller, 'SWITCH TO COMPLETE')).toBeUndefined();
    button_find(controller, 'COMPLETE')?.click();
    button_find(controller, 'SWITCH TO COMPLETE')?.click();
    await settle();
    expect(sent).toEqual(['chris deploy quay --on quay --profile complete --studies shared']);
    controller.dispose();
  });

  it('takes the size of the studies\' own disk, holding the change until it fits', async () => {
    const { controller, sent } = controller_make(serving, row);
    controller.view_show('chris');
    await settle();
    button_find(controller, 'COMPLETE')?.click();
    button_find(controller, 'OWN DISK')?.click();
    const size_type = (gib: string): void => {
      const input = controller.root.querySelector<HTMLInputElement>('#tdc-chris-studies') as HTMLInputElement;
      input.value = gib;
      input.dispatchEvent(new Event('input'));
    };
    size_type('20');
    expect(button_find(controller, 'SWITCH TO COMPLETE')?.disabled).toBe(true);
    size_type('250');
    button_find(controller, 'SWITCH TO COMPLETE')?.click();
    await settle();
    expect(sent).toEqual(['chris deploy quay --on quay --profile complete --studies 250']);
    controller.dispose();
  });

  it('draws the jobs of a deploy under way, and says the running one and what it waits for, on the map too', () => {
    const at: string = new Date().toISOString();
    const tasks = [
      { name: 'Addresses', state: 'done', started: at, ended: at, note: 'hub.example.org leads to this cluster', waiting: null },
      { name: 'Certificate', state: 'running', started: at, ended: null, note: 'Let\'s Encrypt issues one that browsers trust', waiting: 'Waiting for Let\'s Encrypt' },
      { name: 'Storage', state: 'not done', started: null, ended: null, note: 'The space ChRIS keeps its files in', waiting: null },
    ];
    const parts = [{ name: 'Berths', what: 'x', up: false }, { name: 'CUBE', what: 'the ChRIS server', up: true }];
    const coming: ClusterSummary = cluster_make(14, 'not done', { chris: [{ ...chris_make('DEPLOYING', ['running', 'not done', 'not done']), porter: 'https://porter.apps.quay.example.org/', parts, tasks }] });
    expect(chrisLooks_build(coming)[0]?.note).toBe('Certificate: Waiting for Let\'s Encrypt');
    const { controller } = controller_make(coming);
    controller.view_show('chris');
    const rows: HTMLElement[] = [...controller.root.querySelectorAll<HTMLElement>('.tdc-job')];
    expect(rows.map((one): string | null | undefined => one.querySelector('.tdc-job-name')?.textContent)).toEqual(['Addresses', 'Certificate', 'Storage']);
    expect(rows.map((one): string | undefined => one.dataset['alive'])).toEqual(['done', 'running', 'idle']);
    expect(rows[1]?.querySelector('.tdc-job-what')?.textContent).toBe('Waiting for Let\'s Encrypt');
    expect(controller.root.textContent).not.toContain('Installing berths');
    controller.dispose();
  });

  it('moves the sign-in address of a ChRIS that is up: nothing until another is typed, then the DNS record, the email its certificate needs, and the line', async () => {
    const up: FoundationChris = { ...chris_make('SERVING', ['done', 'done', 'done']), porter: 'https://porter.apps.quay.example.org/', berths: true };
    const type_in = (controller: { root: HTMLElement }, id: string, value: string): void => {
      const input: HTMLInputElement = controller.root.querySelector(id) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    const { controller, sent } = controller_make(cluster_make(14, 'not done', { chris: [{ ...up, trusted: false }] }));
    controller.view_show('chris');
    const email = (): HTMLElement => (controller.root.querySelector('#tdc-standing-email') as HTMLElement).parentElement as HTMLElement;
    expect((controller.root.querySelector('#tdc-standing-porterHost') as HTMLInputElement).placeholder).toBe('porter.apps.quay.example.org');
    expect(button_find(controller, 'CHANGE ADDRESS')).toBeUndefined();
    expect(email().hidden).toBe(true);
    type_in(controller, '#tdc-standing-porterHost', 'hub.example.org');
    expect(email().hidden).toBe(false);
    expect(button_find(controller, 'CHANGE ADDRESS')?.disabled).toBe(true);
    expect(controller.root.textContent).toContain('Enter CERTIFICATE EMAIL to deploy');
    type_in(controller, '#tdc-standing-email', 'ops@example.org');
    expect(controller.root.textContent).toContain('hub.example.org CNAME cube.apps.');
    button_find(controller, 'CHANGE ADDRESS')?.click();
    await settle();
    expect(sent).toEqual([`${LINE} --porter-host hub.example.org --acme-email ops@example.org`]);
    type_in(controller, '#tdc-standing-porterHost', 'porter.apps.quay.example.org');
    expect(button_find(controller, 'CHANGE ADDRESS')).toBeUndefined();
    controller.dispose();
    // One that has a trusted certificate keeps its account.
    const trusted = controller_make(cluster_make(14, 'not done', { chris: [{ ...up, trusted: true }] }));
    trusted.controller.view_show('chris');
    type_in(trusted.controller, '#tdc-standing-porterHost', 'hub.example.org');
    button_find(trusted.controller, 'CHANGE ADDRESS')?.click();
    await settle();
    expect(trusted.sent).toEqual([`${LINE} --porter-host hub.example.org`]);
    trusted.controller.dispose();
  });

  it('makes berths the next step of a ChRIS that is up without them, on every view, only where the cluster can keep people\'s files', async () => {
    const up_make = (berths: boolean | undefined): FoundationChris => ({ ...chris_make('SERVING', ['done', 'done', 'done']), porter: 'https://porter.apps.quay.example.org/', ...(berths === undefined ? {} : { berths }) });
    const without: ClusterSummary = cluster_make(14, 'not done', { fileStore: true, chris: [up_make(false)] });
    for (const view of ['overview', 'chris'] as const) {
      const { controller, sent } = controller_make(without);
      controller.view_show(view);
      button_find(controller, 'ADD BERTHS')?.click();
      await settle();
      expect(sent).toEqual([`${LINE} --berths on`]);
      controller.dispose();
    }
    for (const [berths, fileStore] of [[true, true], [false, false], [undefined, true]] as const) {
      expect(routeNext_derive(cluster_make(14, 'not done', { fileStore, chris: [up_make(berths)] }), LINE)?.label).toBe('OPEN CHRIS');
    }
  });

  it('shows each part a deploy puts up, the PACS side among them, and which run', () => {
    const parts = [{ name: 'Orthanc', what: 'the PACS', up: true }, { name: 'oxidicom', what: 'receives studies for CUBE', up: false }];
    const coming: ClusterSummary = cluster_make(14, 'not done', { chris: [{ ...chris_make('DEPLOYING', ['running', 'not done', 'not done']), profile: 'complete', parts }] });
    const { controller } = controller_make(coming, row);
    controller.view_show('chris');
    expect([...controller.root.querySelectorAll('.tdc-part')].map((one): string | null => one.textContent)).toEqual(['Orthancthe PACSUP', 'oxidicomreceives studies for CUBESTARTING']);
    expect(controller.root.textContent).toContain('sends an image from Orthanc to CUBE');
    controller.dispose();
  });

  it('says PENDING for a phase the deploy has yet to start, never RUNNING', () => {
    const between: ClusterSummary = cluster_make(14, 'not done', { chris: [chris_make('DEPLOYING', ['done', 'done', 'pending'])] });
    const smoke = chrisLooks_build(between).at(-1);
    expect([smoke?.word, smoke?.activity.state, smoke?.activity.waiting]).toEqual(['PENDING', 'waiting', null]);
  });

  it('grows the studies\' own disk once it is there, and offers no move', async () => {
    const own: ClusterSummary = cluster_make(14, 'not done', { chris: [{ ...chris_make('SERVING', ['done', 'done', 'done']), profile: 'complete', studies: 100 }] });
    const { controller, sent } = controller_make(own, row);
    controller.view_show('chris');
    await settle();
    expect(button_find(controller, 'WITH CUBE\'S FILES')).toBeUndefined();
    expect(button_find(controller, 'GROW THE DISK')).toBeUndefined();
    const input = controller.root.querySelector<HTMLInputElement>('#tdc-chris-studies') as HTMLInputElement;
    input.value = '150';
    input.dispatchEvent(new Event('input'));
    button_find(controller, 'GROW THE DISK')?.click();
    await settle();
    expect(sent).toEqual(['chris deploy quay --on quay --profile complete --studies 150']);
    controller.dispose();
  });

  it('says why they were not read, once, and reads again only when asked', async () => {
    const { controller, reads } = controller_make(serving, null);
    controller.view_show('chris');
    await settle();
    expect(controller.root.textContent).toContain('Its users could not be read');
    controller.view_show('overview');
    controller.view_show('chris');
    expect(reads).toHaveLength(1);
    button_find(controller, 'READ AGAIN')?.click();
    expect(reads).toHaveLength(2);
    controller.dispose();
  });

  it('says the deploy runs while it does, never nothing', () => {
    expect(runningSaid_render(cluster_make(14, 'not done', { chris: [chris_make('DEPLOYING', ['done', 'done', 'running'])] }))).toBe('chris deploy · smoke');
    expect(runningSaid_render(serving)).toBe('nothing');
  });
});
