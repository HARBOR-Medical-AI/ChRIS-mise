/**
 * @file OVERVIEW, CLUSTER and CHRIS on the TD controller (docs/stratus.adoc, D13): a cluster's spec and class, its resources, what PLAN and SPEND last said, and the commits each view offers. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `TdSections`: OVERVIEW, CLUSTER and CHRIS.
 * `stepLook_derive`: what the activity mark draws of a step.
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.sections.overview_make(cluster);
 * ```
 *
 * Dependencies: the controller's face (`TdFace`).
 *
 * @module
 */
import { activity_derive, ACTIVITY_IDLE, TORN_DOWN_WORD, type ActivityLook, type ClusterSpecModel, type ClusterSummary } from '@fnndsc/menu';

import type { TdFace } from './face.js';
import { CHRIS_STEPS, classBadge_render, LINES, stepLooks_build, verifyWords_render, type StepLook } from './model.js';
import { alivePill_make, aliveTile_make, aliveValue_make } from '../../lcars/alive.js';
import { el } from '../takeover/el.js';
import { pairs_make, section_make } from '../takeover/sections.js';

/**
 * What the activity mark draws of a step: its activity read now, in the step's own word.
 *
 * @param look - The step.
 * @returns What is drawn.
 *
 * @example
 * ```ts
 * grid.append(aliveTile_make(stepLook_derive(look), look.name));
 * ```
 */
export function stepLook_derive(look: StepLook): ActivityLook {
  return activity_derive(look.activity, Date.now(), { [look.activity.state]: look.word });
}

/**
 * A step's classes beside the mark's: its tone, drawn only while it is not under way (a step under way is the mark's to draw).
 *
 * @param base - The surface's class for the step.
 * @param look - The step.
 * @returns The classes.
 */
export function stepTone_classes(base: string, look: StepLook): string {
  return `${base}${look.tone === 'running' ? '' : ` tdc-step-${look.tone}`}`;
}

/**
 * The TD controller's OVERVIEW, CLUSTER and CHRIS: what a cluster is, what it holds, and the commits each offers.
 *
 * @example
 * ```ts
 * private readonly sections: TdSections = new TdSections(this.face);
 * ```
 */

/**
 * Whether a cluster is a spec written with nothing built: no step done, nothing billing, not torn down or found.
 *
 * @param cluster - The cluster.
 * @returns True when nothing of it is built yet.
 *
 * @example
 * unbuilt_is(cluster); // true for a cluster new'd and never built
 */
export function unbuilt_is(cluster: ClusterSummary): boolean {
  return cluster.origin !== 'found' && cluster.origin !== 'adopted' && cluster.condition !== 'GONE' && cluster.billing !== true && cluster.running == null && !cluster.steps.some((step): boolean => step.state === 'done');
}

/**
 * Whether a cluster stratus builds here has nothing billing yet: never built, or its build is still in the free
 * steps (running or stopped). What it will cost is then the figure that matters, and its spec what decides it.
 *
 * @param cluster - The cluster.
 * @returns True until its first billing step starts.
 *
 * @example
 * unbilled_is(cluster); // true for a build stopped at iso
 */
export function unbilled_is(cluster: ClusterSummary): boolean {
  return cluster.origin !== 'found' && cluster.origin !== 'adopted' && cluster.condition !== 'GONE' && cluster.billing !== true;
}

/**
 * The title over a cluster's class note: where it came from when that is not the usual case, else TORN DOWN, or its lock.
 *
 * @param cluster - The cluster.
 * @returns The title.
 */
function classNoteTitle_derive(cluster: ClusterSummary): string {
  const badge: string | null = classBadge_render(cluster);
  if (badge !== null) return badge;
  if (cluster.gone !== null && cluster.gone !== undefined) return TORN_DOWN_WORD;
  return cluster.protected !== false ? 'PROTECTED' : 'UNPROTECTED';
}
export class TdSections {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: TdFace) {}

  public overview_make(cluster: ClusterSummary): HTMLElement[] {
    const spec: HTMLElement = section_make('SPEC · THE CLUSTER', 'tdc-col-spec');
    // What the cluster is comes first; for one found in the tenancy, that is what the cloud said of it.
    spec.append(this.classNote_make(cluster), ...this.spec_make(cluster.spec, cluster.origin === 'found'), el('span', 'tdc-section-title tdc-gap', 'SPEC · CHRIS ON IT'), this.chrisSpec_make(cluster.spec));
    return [spec, this.overviewSteps_make(cluster), this.overviewGlance_make(cluster)];
  }

  /**
   * Builds the STEPS column on OVERVIEW: the step grid, the billing boundary, the cluster commands, and any PLAN or SPEND receipt.
   *
   * @param cluster - The cluster.
   * @returns The section.
   */
  private overviewSteps_make(cluster: ClusterSummary): HTMLElement {
    const counted: string = cluster.resourcesAt != null ? ` · RESOURCES READ ${cluster.resourcesAt.slice(11, 16)} UTC` : '';
    const title: string = cluster.origin === 'found' ? 'STEPS · AS REPORTED BY THE CLOUD' : 'STEPS · INFRASTRUCTURE, THEN CHRIS';
    const steps: HTMLElement = section_make(title, 'tdc-col-steps', `PRESS A STEP TO SEE ITS PROGRESS${counted}`);
    const grid: HTMLElement = el('div', 'tdc-step-grid');
    for (const look of stepLooks_build(cluster, this.face.heard_get(cluster))) grid.append(this.stepCell_make(look));
    steps.append(grid, el('div', 'tdc-billing-line', `BILLING STARTS AT ${(cluster.billingStep ?? 'infra-apply').toUpperCase()} · EVERY STEP FROM THERE ON RUNS ON PAID MACHINES`));
    const running = cluster.running ?? null;
    // The cluster's actions stand at the top of the screen, always in view ({@link overviewActions_make}); the column says what they do.
    if (running !== null) {
      const kind: string = running.job.endsWith('-teardown') ? 'teardown' : 'build';
      steps.append(el('p', 'tdc-prose tdc-quiet', `PLAN and VERIFY come back when the ${kind} ends.`));
    } else if (cluster.condition === 'GONE' && cluster.origin !== 'found' && cluster.spec != null) {
      steps.append(el('p', 'tdc-prose tdc-quiet', `BUILD AGAIN, at the top of the screen, opens SIZE with ${cluster.name}'s sizes, FIPS and CUBE address as they were. Change anything there. Nothing is made until BUILD there, which asks first.`));
    } else if (unbuilt_is(cluster)) {
      steps.append(el('p', 'tdc-prose tdc-quiet', 'Its spec is written and nothing is built. BUILD, at the top of the screen, first asks you to approve what it creates, then asks again before anything bills.'));
    } else if (unbilled_is(cluster) && cluster.next != null) {
      steps.append(el('p', 'tdc-prose tdc-quiet', `BUILD, at the top of the screen, goes on from ${cluster.next}. Nothing bills before ${cluster.billingStep ?? 'infra-apply'}: the build stops there and asks, with the cost.`));
    } else {
      // PLAN writes a plan job in the tenancy's Resource Manager and nothing else: said here, and its answer after.
      steps.append(el('p', 'tdc-prose tdc-quiet', 'PLAN, at the top of the screen, creates a plan job in Resource Manager. Nothing is built, changed or billed. VERIFY only reads.'));
    }
    this.receiptNotes_append(steps, cluster);
    return steps;
  }

  /**
   * OVERVIEW's actions for the screen's action slot, always in view: while a build runs, BUILD on the run in flight
   * (PLAN and VERIFY wait for it, never drawn refused); on a torn-down cluster, BUILD AGAIN; else PLAN, VERIFY and BUILD.
   *
   * @param cluster - The cluster.
   * @returns The pills.
   *
   * @example
   * slot.append(...this.sections.overviewActions_make(cluster));
   */
  public overviewActions_make(cluster: ClusterSummary): HTMLElement[] {
    if (cluster.running != null) {
      const building: HTMLElement | null = this.buildRunning_make(cluster);
      return building === null ? [] : [building];
    }
    if (cluster.condition === 'GONE') return cluster.origin !== 'found' && cluster.spec != null ? [this.buildAgain_make(cluster)] : [];
    // A spec written and nothing built: BUILD starts it; there is nothing yet to plan a change to or verify.
    // loop: td-build
    if (unbuilt_is(cluster)) return [this.face.linePill_make('BUILD', LINES.build(cluster.name), 'bill', cluster.refused?.['build'])];
    return [
      // loop: td-plan
      this.face.linePill_make('PLAN', LINES.plan(cluster.name), 'plain', cluster.refused?.['plan']),
      // loop: td-verify
      this.face.linePill_make('VERIFY', LINES.verify(cluster.name), 'plain', cluster.refused?.['verify']),
      // loop: td-build
      this.face.linePill_make('BUILD', LINES.build(cluster.name), 'bill', cluster.refused?.['build']),
    ];
  }

  /**
   * BUILD AGAIN on a torn-down cluster: opens SIZE with it as it was, one press short of the build.
   *
   * @param cluster - The torn-down cluster.
   * @returns The pill.
   */
  private buildAgain_make(cluster: ClusterSummary): HTMLButtonElement {
    // loop: td-new-commit
    const again: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-bill', 'BUILD AGAIN');
    again.type = 'button';
    again.title = `opens SIZE with ${cluster.name} as it was: change anything there, then BUILD`;
    again.addEventListener('click', (): void => { this.face.hooks.voice.pill('BUILD AGAIN'); this.face.view_show('size'); });
    return again;
  }

  /**
   * BUILD while the cluster's build runs: the activity mark's pill, with the step and its clock, breathing, and opens
   * BUILD (where KILL and FOLLOW are) when pressed; null when no build runs, and BUILD is the line it sends.
   *
   * @param cluster - The cluster.
   * @returns The pill, or null.
   */
  private buildRunning_make(cluster: ClusterSummary): HTMLElement | null {
    const running = cluster.running;
    if (running === null || running === undefined || running.job.endsWith('-teardown')) return null;
    const heard = this.face.heard_get(cluster);
    // How far the step has come, when it counts (the image copy's megabytes): the pill says it beside the step.
    const progress = cluster.steps.find((step): boolean => step.name === running.step)?.progress ?? null;
    const look: ActivityLook = activity_derive({ ...ACTIVITY_IDLE, state: 'running', what: running.step ?? 'between steps', since: running.since, heardAt: heard.heardAt, followed: heard.followed, progress }, Date.now());
    // loop: td-build
    const pill: HTMLElement = alivePill_make(look, 'BUILD', { what: (running.step ?? 'between steps').toUpperCase(), className: 'tdc-pill tdc-pill-bill', key: cluster.name });
    pill.title = `${this.face.runRefusal_get(cluster) ?? ''}; opens PROGRESS, where you can KILL or FOLLOW the build`;
    pill.addEventListener('click', (): void => { this.face.hooks.voice.pill('BUILD'); this.face.view_show('build'); });
    return pill;
  }

  /**
   * One cell in OVERVIEW's step grid, opening BUILD when pressed. A step in flight breathes, says RUNNING with
   * its clock, and in place of its note what it waits on, when it said.
   *
   * @param look - The step's presentation.
   * @returns The button cell.
   */
  private stepCell_make(look: StepLook): HTMLElement {
    const drawn: ActivityLook = stepLook_derive(look);
    // The activity mark draws the tile: its name, what it waits on in place of its note, and its word and clock.
    const cell: HTMLElement = aliveTile_make(drawn, look.name, {
      tag: 'button', className: `${stepTone_classes('tdc-step', look)}${look.billFrom ? ' tdc-step-billfrom' : ''}${look.unheld ? ' tdc-step-unheld' : ''}`,
      how: look.note, key: look.cluster, parts: { name: 'tdc-step-name', detail: 'tdc-step-note', line: 'tdc-step-word' },
    });
    if (look.held !== null) cell.setAttribute('aria-label', `${cell.getAttribute('aria-label') ?? look.name}, ${look.held}`);
    cell.title = drawn.detail ?? look.note;
    // The record's word, and beside it what the tenancy holds of what the step makes (a-change-is-a-loop, clause 1).
    cell.prepend(el('span', 'tdc-step-n', look.n));
    if (look.held !== null) cell.append(el('span', 'tdc-step-held', look.held));
    cell.addEventListener('click', (): void => { this.face.hooks.voice.pill(look.name); this.face.view_show('build'); });
    return cell;
  }

  /**
   * Appends the last PLAN and SPEND receipts to the OVERVIEW steps column when they belong to this cluster and it stands.
   *
   * @param steps - The section to append into.
   * @param cluster - The cluster.
   */
  private receiptNotes_append(steps: HTMLElement, cluster: ClusterSummary): void {
    if (cluster.condition === 'GONE') return;
    if (this.face.planned !== null && this.face.planned.cluster === cluster.name) {
      const box: HTMLElement = el('div', 'tdc-note tdc-note-found tdc-note-planned');
      box.append(el('span', 'tdc-note-title', `PLANNED · ${this.face.planned.at.slice(11, 16)}`), ...this.face.planned.said.map((one: string): HTMLElement => el('span', 'tdc-mono', one)));
      steps.append(box);
    }
  }

  /**
   * Builds THE CLUSTER AT A GLANCE on OVERVIEW: its address, verify summary, running step, and compartment resources.
   *
   * @param cluster - The cluster.
   * @returns The section.
   */
  private overviewGlance_make(cluster: ClusterSummary): HTMLElement {
    const glance: HTMLElement = section_make('AT A GLANCE', 'tdc-col-glance');
    const verify: string = cluster.verify == null
      ? this.verifyUnkept_render(cluster)
      : `${cluster.condition === 'GONE' ? 'BEFORE TEARDOWN: ' : ''}${verifyWords_render(cluster.verify.checks)} · ${(cluster.verify.at ?? '').slice(0, 19).replace('T', ' ')}`;
    const running: string = cluster.running == null ? 'nothing' : cluster.running.step ?? 'between steps';
    const costs: Array<[string, string]> = this.face.costRows_get(cluster);
    // Before anything bills, what it will cost leads, right under BUILD: it is what the press commits to.
    const leading: Array<[string, string]> = unbilled_is(cluster) ? costs : [];
    const pairs: HTMLElement = pairs_make([...leading, ['ADDRESS', cluster.cluster ?? '?'], ['VERIFY', verify], ['RUNNING', running], ...(leading.length === 0 ? costs : [])]);
    const runningValue: Element | undefined = pairs.querySelectorAll('.tdc-pair-value')[leading.length + 2];
    if (runningValue !== undefined) this.glanceRunning_fill(runningValue, cluster);
    glance.append(pairs);
    glance.append(el('span', 'tdc-section-title tdc-gap', 'RESOURCES IN ITS COMPARTMENT'));
    glance.append(this.resources_make(cluster));
    glance.append(el('p', 'tdc-prose tdc-quiet', 'Nodes per zone and projects are in the cluster\'s folder (cluster/).'));
    return glance;
  }

  /**
   * RUNNING at a glance, while a task runs: the step, then the activity mark's value (its word, its clock
   * ticking, and what the step waits on when it said), which reads LAST HEARD when not heard lately.
   *
   * @param value - RUNNING's value, which names the step.
   * @param cluster - The cluster.
   */
  private glanceRunning_fill(value: Element, cluster: ClusterSummary): void {
    const running = cluster.running;
    if (running === null || running === undefined) return;
    const heard = this.face.heard_get(cluster);
    const waiting: string | null = cluster.steps.find((step): boolean => step.name === running.step)?.waiting ?? null;
    const look: ActivityLook = activity_derive({ ...ACTIVITY_IDLE, state: 'running', what: running.step ?? 'between steps', since: running.since, heardAt: heard.heardAt, followed: heard.followed, waiting }, Date.now());
    value.append(' · ', aliveValue_make(look, { className: 'tdc-glance-running', key: cluster.name }));
  }

  private spec_make(spec: ClusterSpecModel | null | undefined, found: boolean = false): HTMLElement[] {
    if (spec === null || spec === undefined) return [el('p', 'tdc-prose', found ? 'No spec on this host. ADOPT reads the spec from its stack.' : 'No spec saved.')];
    const pool = (one: ClusterSpecModel['controlPlane']): string => `${one.count} × ${one.vcpu} vCPU · ${one.ramGib} GiB · ${one.bootGib} GiB ${one.bootTier.toUpperCase()}`;
    return [
      pairs_make([['FAMILY', spec.family], ['FIPS', `${spec.fips ? 'ON' : 'OFF'} · SET AT INSTALL`], ['CONTROL PLANE', pool(spec.controlPlane)], ['WORKERS', spec.workers.count === 0 ? '0 · COMPACT, CONTROL PLANE RUNS WORKLOADS' : pool(spec.workers)]]),
    ];
  }

  private chrisSpec_make(spec: ClusterSpecModel | null | undefined): HTMLElement {
    if (spec === null || spec === undefined) return el('p', 'tdc-prose', '—');
    return pairs_make([['DATA', `${spec.chris.dataGib} GiB · GROWS, NEVER SHRINKS`], ['DATABASE · QUEUE', `${spec.chris.databaseGib} GiB · ${spec.chris.queueGib} GiB · FIXED`]]);
  }

  private classNote_make(cluster: ClusterSummary): HTMLElement {
    const note: HTMLElement = el('div', `tdc-note tdc-note-${cluster.origin ?? 'built'}`);
    note.append(el('span', 'tdc-note-title', classNoteTitle_derive(cluster)));
    if (cluster.origin === 'adopted') {
      note.append(el('span', 'tdc-prose', 'Adopted: you can plan against it but not build on it. Its steps show what the cloud reported; the rest stay UNKNOWN until you run VERIFY.'));
      // The next step, on the panel: the credentials the cloud does not keep are copied here by hand.
      note.append(el('span', 'tdc-prose tdc-quiet', `NEXT: copy its kubeconfig and CUBE token into ${cluster.folder != null ? `${cluster.folder}/auth/` : 'its auth/ folder on this host'} (the cloud does not store them), then run VERIFY.`));
      note.append(el('span', 'tdc-prose tdc-quiet', `BUILD is blocked: ${cluster.refused?.['build'] ?? 'adopted'}`));
    } else if (cluster.origin === 'found' && cluster.condition === 'GONE') {
      // Nothing of it is left in the tenancy but what carries its tag: its stack and its compartment (docs/stratus.adoc, D15).
      note.append(el('span', 'tdc-prose', `Torn down, or never built: nothing of it is running and its stack is empty. These still carry its tag: ${this.face.teardown.leftovers_words(cluster)}. REMOVE WHAT IS LEFT deletes these after you type the cluster\'s name to confirm. You do not need to adopt it first.`));
      // loop: td-teardown
      note.append(this.face.linePill_make('REMOVE WHAT IS LEFT', LINES.teardown(cluster.name), 'destroy', cluster.refused?.['teardown']));
    } else if (cluster.origin === 'found') {
      // Found in the tenancy by its tag and read from the cloud: address, spec and condition shown; acting on it waits on ADOPT (docs/stratus.adoc, D15).
      note.append(el('span', 'tdc-prose', 'Found in the tenancy by its tag. Its address and spec come from its stack; its condition comes from what runs in its compartment. ADOPT saves a record on this host and nothing else: nothing is built or billed. Once adopted, you can PLAN against it, VERIFY it after copying its kubeconfig here, and TEAR DOWN it once unprotected. You cannot build on an adopted cluster.'));
      // loop: td-adopt
      note.append(this.face.linePill_make('ADOPT', LINES.adopt(cluster.name), 'plain', cluster.refused?.['adopt']));
    } else if (cluster.gone !== null && cluster.gone !== undefined) {
      note.append(el('span', 'tdc-prose', `Torn down ${cluster.gone.slice(0, 16).replace('T', ' ')}. Its spec and record are kept.`));
    } else {
      note.append(el('span', 'tdc-prose', cluster.protected !== false ? `Protected. Teardown is blocked until you unprotect it (\`cluster protect ${cluster.name} off\`).` : 'Unprotected. Teardown is allowed, and asks you to type the cluster\'s name to confirm.'));
    }
    return note;
  }

  private resources_make(cluster: ClusterSummary): HTMLElement {
    if (cluster.resources === null) return el('p', 'tdc-prose tdc-quiet', 'not read');
    const rows: Array<[string, string]> = Object.entries(cluster.resources).filter(([, count]): boolean => count > 0).map(([kind, count]): [string, string] => [kind.toUpperCase(), String(count)]);
    // What the tenancy holds in its compartment, counted from the cloud, with when (a-change-is-a-loop, clause 1).
    const read: string = cluster.resourcesAt == null ? 'read from the tenancy' : `read from the tenancy ${cluster.resourcesAt.slice(11, 16)} UTC`;
    // The TD controller's bare box has always worn an empty class attribute: kept, so its markup is unchanged.
    const box: HTMLElement = Object.assign(el('div', ''), { className: '' });
    box.append(rows.length === 0 ? el('p', 'tdc-prose', 'nothing running') : pairs_make(rows, 'tdc-pairs-narrow'), el('p', 'tdc-prose tdc-quiet', read));
    return box;
  }

  public cluster_make(cluster: ClusterSummary): HTMLElement[] {
    const checks: HTMLElement = section_make('VERIFY · TEN CHECKS', 'tdc-col-wide', cluster.verify?.at ? `LAST RUN ${cluster.verify.at.slice(0, 19).replace('T', ' ')} UTC` : 'NOT RUN ON THIS HOST');
    if (cluster.verify === null || cluster.verify === undefined) {
      checks.append(el('p', 'tdc-prose', `${this.verifyUnkept_render(cluster)}. VERIFY runs the checks through the cluster's kubeconfig, which stays on the host, and saves the results.`));
    } else {
      checks.append(this.verifyGrid_make(cluster.verify.checks));
    }
    const note: HTMLElement = el('div', 'tdc-note tdc-note-bill');
    note.append(el('span', 'tdc-note-title', 'ONE CHECK WRITES'), el('span', 'tdc-prose', 'The block-volume probe creates a claim and a pod, writes, reads back, then removes both. It runs only with the tasks tier; without it, VERIFY skips it and runs the other nine.'));
    const commands: HTMLElement = el('div', 'tdc-commands');
    // loop: td-verify
    commands.append(this.face.linePill_make('VERIFY', LINES.verify(cluster.name), 'plain', cluster.refused?.['verify']));
    checks.append(note, commands);
    const side: HTMLElement = section_make('RESOURCES IN ITS COMPARTMENT', 'tdc-col-side');
    side.append(this.resources_make(cluster), el('span', 'tdc-section-title tdc-gap', 'ACCESS'), pairs_make([['KUBECONFIG', 'ON THE HOST · NEVER SHOWN HERE'], ['KUBEADMIN', 'ON THE HOST · NEVER SHOWN HERE']]), el('p', 'tdc-prose tdc-quiet', 'Nodes per zone and the cluster\'s projects are in the cluster\'s folder (cluster/).'));
    return [checks, side];
  }

  /**
   * Builds the ten-check grid on CLUSTER from a kept verify reading.
   *
   * @param checks - The verify checks.
   * @returns The grid element.
   */
  private verifyGrid_make(checks: NonNullable<ClusterSummary['verify']>['checks']): HTMLElement {
    const grid: HTMLElement = el('div', 'tdc-checks');
    for (const check of checks) {
      const [tone, mark]: [string, string] = check.ok === true ? ['pass', '✓'] : check.ok === false ? ['fail', '✗'] : ['skip', '–'];
      grid.append(
        el('span', `tdc-check-mark tdc-check-${tone}`, mark),
        el('span', 'tdc-check-name', check.name),
        el('span', 'tdc-check-detail', check.detail),
        el('span', `tdc-check-how${check.how === 'writes' ? ' tdc-bill' : ''}`, check.how.toUpperCase()),
      );
    }
    return grid;
  }

  public chris_make(cluster: ClusterSummary): HTMLElement[] {
    const storage: HTMLElement = section_make('STORAGE · CHRIS', 'tdc-col-spec');
    storage.append(this.chrisSpec_make(cluster.spec), el('p', 'tdc-prose tdc-bill', 'DATA can grow with a new spec and a plan, but never shrinks. DATABASE and QUEUE are fixed at the first deploy.'));
    const steps: HTMLElement = section_make('CHRIS STEPS', 'tdc-col-steps');
    const looks: StepLook[] = stepLooks_build(cluster).filter((look: StepLook): boolean => CHRIS_STEPS.includes(look.name));
    for (const look of looks) {
      const row: HTMLElement = el('div', `tdc-chris-step tdc-step-${look.tone}`);
      const head: HTMLElement = el('div', 'tdc-chris-step-head');
      head.append(el('span', 'tdc-chris-step-name', look.name.toUpperCase()), el('span', 'tdc-chris-step-word', look.word));
      row.append(head, el('span', 'tdc-prose', look.note === '' ? '—' : look.note));
      steps.append(row);
    }
    const commands: HTMLElement = el('div', 'tdc-commands');
    const smoke: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-plain', 'SMOKE AGAIN · LATER');
    smoke.type = 'button';
    smoke.disabled = true;
    smoke.title = 'The build runs the smoke test once, as its last step. Running it again is not available yet.';
    commands.append(smoke);
    steps.append(commands);
    const cube: HTMLElement = section_make('THE CUBE', 'tdc-col-glance');
    const attach: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-plain', 'ATTACH · LATER');
    attach.type = 'button';
    attach.disabled = true;
    attach.title = 'cluster attach starts the cluster session. Not available yet.';
    cube.append(pairs_make([['SIGN-IN', 'THE TRUSTED DOMAIN\'S'], ['CUBE', cluster.steps.some((step): boolean => step.name === 'chris-deploy' && step.state === 'done') ? `cube.apps.${cluster.cluster ?? ''}` : 'NOT DEPLOYED']]),
      el('p', 'tdc-prose', 'ATTACH starts the cluster session: a second daemon on the ChRIS backend, signed in through the cluster\'s own sign-in. This session never sees the CUBE token, and that one never sees a cloud key.'), attach);
    return [storage, steps, cube];
  }

  /**
   * What verify says when no checks are kept: the step's own line, or that it has not run.
   *
   * @param cluster - The cluster.
   * @returns The words.
   */
  private verifyUnkept_render(cluster: ClusterSummary): string {
    const step = cluster.steps.find((one): boolean => one.name === 'verify');
    return step !== undefined && step.state !== 'not done' ? `${(step.evidence ?? step.state).toUpperCase()} · CHECKS NOT SAVED` : 'NOT RUN';
  }
}
