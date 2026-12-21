/**
 * @file BUILD on the TD controller (docs/stratus.adoc, D13): the build's steps as a strip, the task running with its time and KILL (armed by one press, sent by the second, disarmed by KEEP IT RUNNING; `killArmed`), the receipt of the last KILL (`killed`), and the build's log. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `TdBuildRun`: BUILD's strip, the task running and KILL, its log.
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.buildRun.build_make(cluster);
 * ```
 *
 * Dependencies: the controller's face (`TdFace`).
 *
 * @module
 */
import { activity_derive, ACTIVITY_IDLE, ACTIVITY_WORDS, type ActivityLook, type ClusterSummary } from '@fnndsc/menu';

import type { TdFace } from './face.js';
import { LINES, stepLooks_build } from './model.js';
import { stepLook_derive, stepTone_classes } from './sections.js';
import { aliveRow_make, aliveValue_make } from '../../lcars/alive.js';
import { el } from '../takeover/el.js';
import { pairs_make, section_make } from '../takeover/sections.js';

/**
 * The TD controller's BUILD: the build's steps as a strip, the task running with KILL, and the build's log.
 *
 * @example
 * ```ts
 * private readonly buildRun: TdBuildRun = new TdBuildRun(this.face);
 * ```
 */
export class TdBuildRun {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: TdFace) {}

  /**
   * A build, teardown or play sent: the last KILL's receipt is done with.
   *
   * @example
   * ```ts
   * if (/^(cluster (build|teardown)|play) /.test(line)) this.buildRun.killed_forget();
   * ```
   */
  public killed_forget(): void {
    this.killed = null;
  }

  /** The task whose KILL was pressed once: the second press stops it, KEEP IT RUNNING disarms it. */
  private killArmed: string | null = null;

  /** The last KILL sent from this screen: the cluster, the task, the step it was in, and when; its receipt stands on BUILD and OVERVIEW. */
  public killed: { cluster: string; job: string; step: string | null; at: string } | null = null;

  public build_make(cluster: ClusterSummary): HTMLElement[] {
    const middle: HTMLElement = el('div', 'tdc-col-middle');
    const running = cluster.running;
    if (running !== null && running !== undefined) middle.append(this.running_make(cluster, running));
    else { const killed: HTMLElement | null = this.killed_make(cluster); if (killed !== null) middle.append(killed); }
    middle.append(this.planSection_make(cluster));
    return [this.strip_make(cluster), middle, this.stepLog_make(running ?? null)];
  }

  /**
   * THE PLAN on BUILD: the kept plan's counts and resource groups, or why none is kept, with PLAN and BUILD · THROUGH RUN.
   *
   * @param cluster - The cluster.
   * @returns The section.
   */
  private planSection_make(cluster: ClusterSummary): HTMLElement {
    const plan: HTMLElement = section_make('THE PLAN', 'tdc-plan', cluster.plan?.at ? `MADE ${cluster.plan.at.slice(0, 16).replace('T', ' ')}` : undefined);
    if (cluster.plan === null || cluster.plan === undefined) {
      const empty: string = cluster.origin === 'adopted'
        ? 'No plan saved. PLAN (with the tasks tier) plans against the adopted cluster; applying a plan is blocked.'
        : 'No plan yet. BUILD makes one at infra-plan; planning bills nothing.';
      plan.append(el('p', 'tdc-prose', empty));
    } else {
      plan.append(this.planCounts_make(cluster.plan), this.planRows_make(cluster.plan));
    }
    const commands: HTMLElement = el('div', 'tdc-commands');
    // loop: td-plan, td-build
    commands.append(this.face.linePill_make('PLAN', LINES.plan(cluster.name), 'plain', cluster.refused?.['plan']), el('span', 'tdc-flex'), this.face.linePill_make('BUILD · THROUGH RUN', LINES.build(cluster.name), 'bill', cluster.refused?.['build']));
    plan.append(commands);
    return plan;
  }

  /**
   * The three count boxes of a kept plan: TO CREATE, TO CHANGE (with tag drift noted), and TO DESTROY.
   *
   * @param plan - The cluster's kept plan.
   * @returns The counts row.
   */
  private planCounts_make(plan: NonNullable<ClusterSummary['plan']>): HTMLElement {
    const counts: HTMLElement = el('div', 'tdc-plan-counts');
    const count_make = (label: string, value: number, tone: string, note?: string): HTMLElement => {
      const box: HTMLElement = el('div', `tdc-plan-count tdc-plan-${tone}`);
      box.append(el('span', 'tdc-plan-count-label', label), el('span', 'tdc-plan-count-value', String(value)));
      if (note !== undefined) box.append(el('span', 'tdc-plan-count-note', note));
      return box;
    };
    const driftNote: string | undefined = plan.drift > 0 ? `${plan.drift} ORACLE-TAGS DRIFT · ${plan.change + plan.replace} REAL CHANGES` : undefined;
    counts.append(
      count_make('TO CREATE', plan.create, 'create'),
      count_make('TO CHANGE', plan.change + plan.replace + plan.drift, 'change', driftNote),
      count_make('TO DESTROY', plan.destroy, 'destroy'),
    );
    return counts;
  }

  /**
   * The resource groups of a kept plan, up to 14 rows.
   *
   * @param plan - The cluster's kept plan.
   * @returns The rows element.
   */
  private planRows_make(plan: NonNullable<ClusterSummary['plan']>): HTMLElement {
    const rows: HTMLElement = el('div', 'tdc-plan-rows');
    const marks: Readonly<Record<string, string>> = { create: '+', change: '~', drift: '~', replace: '±', destroy: '−' };
    const suffixes: Readonly<Record<string, string>> = { drift: ' · tag drift', replace: ' · replaced' };
    for (const group of plan.groups.slice(0, 14)) {
      const mark: string = Object.hasOwn(marks, group.action) ? (marks[group.action] as string) : '?';
      const suffix: string = Object.hasOwn(suffixes, group.action) ? (suffixes[group.action] as string) : '';
      const more: string = group.names.length > 4 ? ` … ${group.names.length - 4} more` : '';
      rows.append(
        el('span', `tdc-plan-mark tdc-plan-${group.action}`, mark),
        el('span', 'tdc-plan-kind', `${group.kind}${suffix}`),
        el('span', 'tdc-plan-n', String(group.count)),
        el('span', 'tdc-plan-names', group.names.slice(0, 4).join(' · ') + more),
      );
    }
    return rows;
  }

  /**
   * The task running on a cluster (its build, or its teardown): the step, since when, and KILL and FOLLOW on it.
   *
   * @param cluster - The cluster.
   * @param running - Its task.
   * @returns The section.
   *
   * @example
   * ```ts
   * if (running !== null && running !== undefined) middle.append(this.running_make(cluster, running));
   * ```
   */
  public running_make(cluster: ClusterSummary, running: NonNullable<ClusterSummary['running']>): HTMLElement {
    const teardown: boolean = running.job.endsWith('-teardown');
    const now: HTMLElement = section_make(`${ACTIVITY_WORDS.running} · ${(running.step ?? 'between steps').toUpperCase()}`, 'tdc-running', `/proc/steps/${running.job}`);
    now.append(pairs_make([['SINCE', ''], ['THE TASK', `keeps running if you close every screen or restart the daemon${teardown ? '. What it removes is listed alongside, in order; the cluster reads TORN DOWN when it ends' : ''}`]]));
    // SINCE is the activity mark's value: when the task started, its clock ticking, and what its step waits on now.
    now.querySelector('.tdc-pair-value')?.replaceWith(aliveValue_make(this.task_look(cluster, running), { at: true, className: 'tdc-pair-value', key: cluster.name }));
    const controls: HTMLElement = el('div', 'tdc-commands');
    const following: boolean = this.face.following_is(cluster.name);
    const armed: boolean = this.killArmed === running.job;
    // KILL sent and the task not stopped yet: it stops when the step it is in ends; said so, and not offered again.
    const stopping: boolean = this.killed !== null && this.killed.job === running.job;
    // loop: td-kill
    const kill: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-destroy', armed ? 'KILL · NOW' : 'KILL');
    kill.hidden = stopping;
    kill.type = 'button';
    kill.title = `stops following, then runs: ${LINES.kill(running.job)}`;
    // KILL asks in place before it sends (a-change-is-a-loop, clause 4): the first press says what stopping leaves, the second stops it.
    kill.addEventListener('click', (): void => {
      this.face.hooks.voice.pill(armed ? 'KILL' : 'KILL · NOW');
      if (!armed) { this.killArmed = running.job; this.face.screen_draw(); return; }
      this.killArmed = null;
      // KILL's receipt, kept on the panel: what was stopped, at which step, and when, read with the cluster again after.
      this.killed = { cluster: cluster.name, job: running.job, step: running.step ?? null, at: new Date().toISOString() };
      void this.kill_send(running.job);
    });
    if (stopping) {
      const sent: HTMLElement = el('div', 'tdc-note tdc-note-refused tdc-note-killed');
      sent.append(el('span', 'tdc-note-title', `KILL SENT · ${(this.killed as { at: string }).at.slice(11, 16)} · STOPPING`), el('span', 'tdc-prose', `It stops when ${running.step ?? 'the current step'} ends. What it created stays${cluster.billing === true ? ' and keeps billing' : ''}. The screen refreshes until it has stopped.`));
      controls.append(sent);
    }
    if (armed) {
      const stop: HTMLElement = el('div', 'tdc-note tdc-note-refused');
      stop.append(el('span', 'tdc-note-title', 'KILL STOPS IT PART WAY'), el('span', 'tdc-prose', teardown
        ? 'What it removed stays removed; what is left stays and still bills. TEAR DOWN continues from the first step not done.'
        : `${running.step ?? 'The step'} stops where it is. What it created stays, and keeps billing if it bills. BUILD · THROUGH RUN asks first, then continues from the first step not done.`));
      const back: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet', 'KEEP IT RUNNING');
      back.type = 'button';
      back.addEventListener('click', (): void => { this.face.hooks.voice.pill('KEEP IT RUNNING'); this.killArmed = null; this.face.screen_draw(); });
      stop.append(back);
      now.append(stop);
    }
    // A build is followed by its own line again; a teardown's line would ask again, so its task is waited on by id.
    // loop: td-follow
    const follow: HTMLButtonElement = following ? el('button', 'tdc-pill tdc-pill-quiet', 'STOP FOLLOWING') : this.face.linePill_make('FOLLOW', teardown ? LINES.wait(running.job) : LINES.follow(cluster.name), 'quiet');
    if (following) {
      follow.type = 'button';
      follow.title = 'Ctrl-C: stops following; the task keeps running';
      follow.addEventListener('click', (): void => { this.face.hooks.voice.pill('STOP FOLLOWING'); this.face.hooks.stop(); });
    }
    controls.append(kill, el('span', 'tdc-commands-label', 'ASKS THE TASK TO STOP · DOES NOT FORCE IT'), el('span', 'tdc-flex'), follow);
    now.append(controls);
    return now;
  }

  /**
   * The task running, as the activity mark draws it: since it started, and what its step waits on now.
   *
   * @param cluster - The cluster.
   * @param running - Its task.
   * @returns What is drawn.
   */
  private task_look(cluster: ClusterSummary, running: NonNullable<ClusterSummary['running']>): ActivityLook {
    const heard = this.face.heard_get(cluster);
    const waiting: string | null = running.job.endsWith('-teardown')
      ? cluster.teardown?.steps.find((step): boolean => step.state === 'running')?.waiting ?? null
      : cluster.steps.find((step): boolean => step.name === running.step)?.waiting ?? null;
    return activity_derive({ ...ACTIVITY_IDLE, state: 'running', what: running.job, since: running.since, heardAt: heard.heardAt, followed: heard.followed, waiting }, Date.now());
  }

  /**
   * KILL's receipt: the task stopped, at the step it was in, with what that
   * step now reads and what the steps after it read, from the cluster read
   * again; gone once a build or teardown runs again.
   *
   * @param cluster - The cluster.
   * @returns The note, or null when no kill was sent for it.
   */
  private killed_make(cluster: ClusterSummary): HTMLElement | null {
    const killed = this.killed;
    if (killed === null || killed.cluster !== cluster.name) return null;
    const at = cluster.steps.find((step): boolean => (step.name ?? '') === killed.step);
    const note: HTMLElement = el('div', 'tdc-note tdc-note-refused tdc-note-killed');
    const where: string = killed.step === null ? 'the task' : `${killed.step} (now ${(at?.state ?? 'not read').toUpperCase()})`;
    note.append(el('span', 'tdc-note-title', `KILLED · ${killed.at.slice(11, 16)}`), el('span', 'tdc-prose', `${killed.job} was stopped in ${where}. What it created stays${cluster.billing === true ? ' and keeps billing' : ''}. BUILD · THROUGH RUN asks first, then continues from the first step not done.`));
    return note;
  }

  private async kill_send(job: string): Promise<void> {
    // The build's line holds the lane while it follows: stop following first, then ask the task to stop.
    if (this.face.busy !== null) {
      this.face.hooks.stop();
      for (let i: number = 0; i < 100 && this.face.busy !== null; i++) await new Promise((resolve): void => { setTimeout(resolve, 100); });
    }
    if (this.face.busy === null) await this.face.line_send(LINES.kill(job));
    else {
      // The follow did not let go of the prompt: a KILL pressed is never dropped, it goes to the daemon beside the follow.
      this.face.note_add(`${LINES.kill(job)}: the follow did not stop within 10 s, so the kill is sent beside it`);
      await this.face.hooks.run(LINES.kill(job));
    }
    // The kill's receipt is the task stopped: the clusters are read again until it no longer runs (a minute at most).
    for (let i: number = 0; i < 30; i++) {
      const now: ClusterSummary | null = this.face.cluster_get();
      if (now === null || now.running === null || now.running === undefined || now.running.job !== job) break;
      await new Promise((resolve): void => { setTimeout(resolve, 2000); });
      await this.face.hooks.refresh();
    }
    this.face.screen_draw();
  }

  /**
   * THE STEP'S LOG: the lines of the build, plan or teardown followed from here.
   *
   * @param running - The task running, or null.
   * @returns The section.
   *
   * @example
   * ```ts
   * side.append(this.face.buildRun.running_make(cluster, running), this.face.buildRun.stepLog_make(running));
   * ```
   */
  public stepLog_make(running: ClusterSummary['running'] | null): HTMLElement {
    const logBox: HTMLElement = section_make('THE STEP\'S LOG', 'tdc-col-steplog', this.face.stepLogLine ?? (running ? `/proc/steps/${running.job}/log` : undefined));
    const lines: HTMLElement = el('div', 'tdc-steplog');
    const shown: string[] = this.face.stepLog.slice(-60);
    if (shown.length === 0) lines.append(el('span', 'tdc-quiet', running ? `press FOLLOW to show it here, or run: cat /proc/steps/${running.job}/log` : 'nothing run from this screen yet'));
    for (const one of shown) lines.append(el('span', 'tdc-steplog-line', one));
    logBox.append(lines);
    return logBox;
  }

  private strip_make(cluster: ClusterSummary): HTMLElement {
    const strip: HTMLElement = section_make('STEPS', 'tdc-col-strip');
    for (const look of stepLooks_build(cluster, this.face.heard_get(cluster))) {
      if (look.billFrom) strip.append(el('div', 'tdc-billing-from', 'BILLING FROM HERE'));
      // The activity mark draws the row; the strip has room for the name and the word only, the wait in its title.
      strip.append(aliveRow_make(stepLook_derive(look), look.name, { className: stepTone_classes('tdc-strip-step', look), how: look.note, key: cluster.name, parts: { name: 'tdc-strip-name', line: 'tdc-strip-word' } }));
    }
    return strip;
  }
}
