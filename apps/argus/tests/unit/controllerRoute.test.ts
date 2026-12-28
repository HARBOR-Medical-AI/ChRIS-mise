/**
 * @jest-environment jsdom
 */
/**
 * @file The TD controller's route: where a domain stands on each stop from its
 * sizes to an open ChRIS, the one act that comes next, the line that deploys
 * ChRIS, and the map and card drawn from them.
 */
import { describe, it, expect } from '@jest/globals';
import type { ClusterSpecModel, ClusterSummary, FoundationChris } from '@fnndsc/menu';

import { chrisLine_build, chrisRefusal_derive } from '../../src/features/controller/chris.js';
import type { ControllerHooks } from '../../src/features/controller/hooks.js';
import { route_build, routeNext_derive, routeOpen_pick, type RouteStop } from '../../src/features/controller/route.js';
import { TdController } from '../../src/features/controller/screen.js';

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

const controller_make = (cluster: ClusterSummary): { controller: TdController; sent: string[] } => {
  const sent: string[] = [];
  const hooks: ControllerHooks = {
    run: async (line: string): Promise<void> => { sent.push(line); }, refresh: async (): Promise<void> => undefined, size_read: async () => null as never,
    stop: (): void => undefined, leave: (): void => undefined, manage_is: (): boolean => true, elevate_ask: null, voice: { pill: (): void => undefined, cue: (): void => undefined },
  };
  const controller: TdController = new TdController(hooks);
  document.body.append(controller.root);
  controller.clusters_take([cluster]);
  controller.cluster_choose('quay');
  controller.view_show('overview');
  return { controller, sent };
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
    expect(failed?.said).toBe('The build stopped at dns: no quota. What it made stays and keeps billing. RESUME BUILD goes on from dns.');
    expect(routeNext_derive(cluster_make(14), LINE)).toMatchObject({ word: 'NEXT', label: 'DEPLOY CHRIS ON QUAY', line: LINE, settings: true });
    expect(routeNext_derive(cluster_make(9, 'running', { running: { job: 'quay-build', step: 'hosts', since: null } }), LINE)).toBeNull();
    expect(routeNext_derive(cluster_make(14, 'not done', { chris: [chris_make('DEPLOYING', ['done', 'running'])] }), LINE)).toBeNull();
    expect(routeNext_derive(cluster_make(14, 'not done', { chris: [chris_make('FAILED', ['done', 'failed'], 'the store did not answer')] }), LINE)).toMatchObject({
      word: 'STOPPED', label: 'RESUME DEPLOY', line: LINE, settings: false, said: 'The ChRIS deploy stopped at seed: the store did not answer. What it installed stays. RESUME DEPLOY goes on from seed.',
    });
    expect(routeNext_derive(cluster_make(14, 'not done', { chris: [chris_make('SERVING', ['done', 'done', 'done'])] }), LINE)).toMatchObject({ word: 'DONE', label: 'OPEN CHRIS', line: null, href: 'https://cube.apps.quay.example.org/api/v1/' });
  });

  it('a later check that found a fault stands before ChRIS, and only an address of the web is opened', () => {
    const faulted: ClusterSummary = cluster_make(14, 'not done', { verify: { at: null, checks: [{ name: 'nodes', ok: false, note: '' }] } });
    expect(route_build(faulted)[3]?.state).toBe('failed');
    expect(routeNext_derive(faulted, LINE)).toMatchObject({ word: 'STOPPED', label: 'VERIFY AGAIN', line: 'cluster verify quay' });
    const odd: FoundationChris = { ...chris_make('SERVING', ['done', 'done', 'done']), url: 'javascript:alert(1)' };
    expect(routeNext_derive(cluster_make(14, 'not done', { chris: [odd] }), LINE)).toMatchObject({ label: null, href: null });
  });

  it('writes the deploy line from its settings, and holds one the engine would refuse', () => {
    const plain = { name: 'quay', profile: 'minimal', cubeHost: '', email: '' };
    expect(chrisLine_build('quay', plain)).toBe(LINE);
    expect(chrisLine_build('quay', { ...plain, cubeHost: 'chris.example.org', email: 'a@example.org' })).toBe(`${LINE} --cube-host chris.example.org --acme-email a@example.org`);
    expect(chrisRefusal_derive(plain)).toBeNull();
    expect(chrisRefusal_derive({ ...plain, name: 'Quay' })).toMatch(/^Change NAME/);
    expect(chrisRefusal_derive({ ...plain, cubeHost: 'not a host' })).toMatch(/^Change CUBE ADDRESS/);
    expect(chrisRefusal_derive({ ...plain, email: 'nobody' })).toMatch(/^Change CERTIFICATE EMAIL/);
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
