/**
 * @file TEARDOWN on the TD controller (docs/stratus.adoc, D13): what goes in order, or what is left of a cluster found gone, the run while it goes, and the guard: the lock, a refusal kept, a teardown's own last refusal, what it stops billing. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `TdTeardown`: what goes, the guard.
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.teardown.teardown_make(cluster);
 * ```
 *
 * Dependencies: the controller's face (`TdFace`).
 *
 * @module
 */
import { activity_derive, type ClusterSummary } from '@fnndsc/menu';

import type { TdFace } from './face.js';
import { HOURS_PER_MONTH, LINES, money_text, teardownLooks_build } from './model.js';
import { aliveRow_make } from '../../lcars/alive.js';
import { el } from '../takeover/el.js';
import { pairs_make, section_make } from '../takeover/sections.js';
import { lockWhere_text, READ_HELD, readHold_derive, type ReadHold } from '../takeover/tier.js';

/** A removal not heard of for the threshold: said as last heard, never as removing now. */
const TEARDOWN_STALE_WORD: string = 'LAST HEARD REMOVING';

/**
 * The TD controller's TEARDOWN: what goes, in order, and the guard.
 *
 * @example
 * ```ts
 * private readonly teardown: TdTeardown = new TdTeardown(this.face);
 * ```
 */
export class TdTeardown {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: TdFace) {}

  /**
   * Derives the section heading for WHAT GOES on TEARDOWN.
   *
   * @param gone - Whether the cluster was found gone.
   * @param tearing - Whether its teardown runs now.
   * @param torn - Whether it was torn down from here.
   * @param partly - Whether its teardown stopped part way.
   * @returns The heading text.
   */
  private goesTitle_derive(gone: boolean, tearing: boolean, torn: boolean, partly: boolean): string {
    if (gone) return 'WHAT IS LEFT · TO REMOVE';
    if (tearing) return 'BEING REMOVED · IN THIS ORDER';
    if (torn) return 'REMOVED · IN THIS ORDER';
    if (partly) return 'REMOVED AND LEFT · IN THIS ORDER';
    return 'TEARDOWN REMOVES · IN THIS ORDER';
  }

  /**
   * Builds the strip of teardown step blocks for a cluster that was not found gone.
   *
   * @param cluster - The cluster.
   * @returns The strip element.
   */
  private teardownStrip_make(cluster: ClusterSummary): HTMLElement {
    // Every step the kernel runs, in its order, each an activity mark: EXISTS or NOT COUNTED until it goes; REMOVING while it does,
    // breathing in the destroy red, its clock ticking and what its job is doing in place of how; GONE with when, and
    // how long it took, once it has.
    const strip: HTMLElement = el('div', 'tdc-teardown-strip');
    for (const look of teardownLooks_build(cluster, this.face.heard_get(cluster))) {
      const drawn = activity_derive(look.activity, Date.now(), { [look.activity.state]: look.word, stale: TEARDOWN_STALE_WORD });
      strip.append(aliveRow_make(drawn, look.what, {
        className: `tdc-strip-step tdc-teardown-step${look.tone === 'going' ? '' : ` tdc-step-${look.tone}`}`, hue: '--tdc-destroy', at: look.tone !== 'going', key: cluster.name,
        how: look.note ?? look.how, staleWord: TEARDOWN_STALE_WORD, parts: { name: 'tdc-strip-name', detail: 'tdc-teardown-how', line: 'tdc-strip-word' },
      }));
    }
    return strip;
  }

  /**
   * What goes, in order, as blocks the kernel's steps move; for a cluster found gone, what is left of it.
   *
   * @param cluster - The cluster.
   * @param gone - Whether it was found gone.
   * @param tearing - Whether its teardown runs.
   * @param torn - Whether it was torn down from here.
   * @param partly - Whether its teardown stopped part way.
   * @returns The section.
   */
  private teardownGoes_make(cluster: ClusterSummary, gone: boolean, tearing: boolean, torn: boolean, partly: boolean): HTMLElement {
    const goes: HTMLElement = section_make(this.goesTitle_derive(gone, tearing, torn, partly), 'tdc-col-wide', 'ONLY WHAT THIS TRUSTED DOMAIN CREATED');
    if (gone) {
      const list: HTMLElement = el('div', 'tdc-teardown-rows');
      for (const [what, how] of [
        ['the stack itself', 'emptied by an earlier teardown; it still has the tag, which is why the cluster shows up as found'],
        ['its compartment and the image bucket', 'only if stratus created them (clusters/<name>); a compartment created elsewhere stays and loses the tag'],
      ]) list.append(el('span', 'tdc-destroy-mark', '−'), el('span', 'tdc-teardown-what', what), el('span', 'tdc-teardown-how', how));
      goes.append(list);
    } else {
      goes.append(this.teardownStrip_make(cluster));
    }
    goes.append(el('p', 'tdc-prose tdc-quiet', 'Nothing else is touched: the DNS zone, the tag namespace and other clusters\' resources stay. Teardown counts the stack and volumes when it runs, and asks you to type the cluster\'s name to confirm.'));
    return goes;
  }

  /**
   * The lock and its pills: LIFT THE LOCK, or LOCK AGAIN beside TEAR DOWN, said as the session's door holds them.
   *
   * @param cluster - The cluster.
   * @returns The note.
   */
  private teardownLock_make(cluster: ClusterSummary): HTMLElement {
    // In a READ session the teardown asks the password before anything, where the session can be raised; where it cannot, the pill says so.
    const hold: ReadHold = readHold_derive(LINES.teardown(cluster.name), this.face.hooks.manage_is(), this.face.hooks.elevate_ask !== null);
    const askFirst: string = hold === 'asks' ? ' This session is READ: TEAR DOWN asks for your password first, then for the cluster\'s name.' : hold === 'held' ? ` This session is READ and cannot be switched to MANAGE here: ${READ_HELD}.` : '';
    const lock: HTMLElement = el('div', `tdc-note ${cluster.protected !== false ? 'tdc-note-locked' : 'tdc-note-refused'}`);
    lock.append(el('span', 'tdc-note-title', cluster.protected !== false ? 'PROTECTED' : 'UNPROTECTED'), el('span', 'tdc-prose', (cluster.protected !== false
      ? `Teardown is blocked. New clusters start protected, so one mistyped or replayed command cannot remove a tenant. UNPROTECT (\`cluster protect ${cluster.name} off\`) removes the protection and nothing else. TEAR DOWN then lists what it removes and what stops billing, and asks you to type the cluster\'s name to confirm.`
      : `Teardown is allowed. TEAR DOWN lists what it removes and asks you to type the cluster\'s name to confirm. PROTECT (\`cluster protect ${cluster.name} on\`) blocks teardown again.`) + askFirst));
    const where: string | null = lockWhere_text(cluster.lock);
    if (where !== null) lock.append(el('span', 'tdc-prose tdc-quiet ss-lock-where', where.toUpperCase()));
    const commands: HTMLElement = el('div', 'tdc-commands');
    // loop: td-lock
    if (cluster.protected !== false) commands.append(this.face.linePill_make('UNPROTECT', LINES.protect(cluster.name, false), 'quiet'));
    // loop: td-lock, td-teardown
    else commands.append(this.face.linePill_make('PROTECT', LINES.protect(cluster.name, true), 'quiet'), el('span', 'tdc-flex'), this.face.linePill_make('TEAR DOWN', LINES.teardown(cluster.name), 'destroy', cluster.refused?.['teardown']));
    lock.append(commands);
    return lock;
  }

  public teardown_make(cluster: ClusterSummary): HTMLElement[] {
    const gone: boolean = cluster.origin === 'found' && cluster.condition === 'GONE';
    const running = cluster.running;
    const tearing: boolean = running != null && running.job.endsWith('-teardown');
    const torn: boolean = !gone && cluster.condition === 'GONE';
    const partly: boolean = cluster.condition === 'PARTLY TORN';
    const goes: HTMLElement = this.teardownGoes_make(cluster, gone, tearing, torn, partly);

    if (tearing && running != null) {
      // The teardown runs: the task's clock, its log and KILL stand where the guard stood, until the cluster is GONE.
      const side: HTMLElement = el('div', 'tdc-col-middle');
      side.append(this.face.buildRun.running_make(cluster, running), this.face.buildRun.stepLog_make(running));
      return [goes, side];
    }
    const guard: HTMLElement = section_make('PROTECTION', 'tdc-col-side');
    if (torn) {
      guard.append(this.tornNote_make(cluster));
      return [goes, guard];
    }
    const refused: string | undefined = cluster.refused?.['teardown'];
    const protectedOnly: boolean = refused !== undefined && refused.startsWith('protected');
    if (partly && (refused === undefined || protectedOnly)) guard.append(this.partlyNote_make(cluster));
    if (refused !== undefined && !protectedOnly) {
      const box: HTMLElement = el('div', 'tdc-note tdc-note-refused');
      box.append(el('span', 'tdc-note-title', 'TEARDOWN BLOCKED'), el('span', 'tdc-mono', `cluster teardown: ${cluster.name}: Operation not permitted: ${refused}`));
      guard.append(box);
      return [goes, guard];
    }
    if (gone) {
      guard.append(this.goneNote_make(cluster));
      return [goes, guard];
    }
    guard.append(this.teardownLock_make(cluster));
    this.guardTail_append(guard, cluster);
    return [goes, guard];
  }

  /**
   * Builds the TORN DOWN note for a cluster torn down from this host.
   *
   * @param cluster - The cluster.
   * @returns The note element.
   */
  private tornNote_make(cluster: ClusterSummary): HTMLElement {
    // Torn down from here: said as such, with when; the line is refused by name and no lock stands.
    const box: HTMLElement = el('div', 'tdc-note tdc-note-found');
    const when: string = cluster.gone == null ? '' : `${cluster.gone.slice(0, 16).replace('T', ' ')} `;
    box.append(el('span', 'tdc-note-title', 'TORN DOWN'), el('span', 'tdc-prose', `${cluster.name} was torn down ${when}and nothing of it bills. Its record and spec stay on this host. A torn-down cluster cannot be built again; use + NEW to make a new one.`));
    return box;
  }

  /**
   * Builds the STOPPED PART WAY note for a partly torn cluster.
   *
   * @param cluster - The cluster.
   * @returns The note element.
   */
  private partlyNote_make(cluster: ClusterSummary): HTMLElement {
    // Stopped part way: what stands is on the left; TEAR DOWN resumes at the first step not done, the lock still its guard.
    const box: HTMLElement = el('div', 'tdc-note tdc-note-refused');
    const first: string = teardownLooks_build(cluster).find((look): boolean => look.tone === 'stands' || look.tone === 'failed')?.what ?? 'nothing';
    const lockSuffix: string = cluster.protected !== false ? '. The cluster is protected again, so UNPROTECT it first' : '';
    box.append(el('span', 'tdc-note-title', 'STOPPED PART WAY'), el('span', 'tdc-prose', `The teardown started ${cluster.teardown?.started.slice(0, 16).replace('T', ' ') ?? ''} and stopped. What it removed is marked REMOVED on the left. TEAR DOWN continues from ${first} and asks for the name again${lockSuffix}.`));
    return box;
  }

  /**
   * Builds the NOTHING TO PROTECT note with REMOVE WHAT IS LEFT for a cluster found gone.
   *
   * @param cluster - The cluster.
   * @returns The note element.
   */
  private goneNote_make(cluster: ClusterSummary): HTMLElement {
    // Nothing a lock would keep: the line goes straight to the name typed back.
    const box: HTMLElement = el('div', 'tdc-note tdc-note-found');
    box.append(el('span', 'tdc-note-title', 'NOTHING TO PROTECT'), el('span', 'tdc-prose', `Nothing of ${cluster.name} is running and its stack is empty, so there is nothing to protect. Teardown still asks you to type the cluster\'s name to confirm.`));
    const commands: HTMLElement = el('div', 'tdc-commands');
    // loop: td-teardown
    commands.append(el('span', 'tdc-flex'), this.face.linePill_make('REMOVE WHAT IS LEFT', LINES.teardown(cluster.name), 'destroy'));
    box.append(commands);
    return box;
  }

  /**
   * Appends the last teardown refusal and the billing-stops pairs to THE GUARD section.
   *
   * @param guard - The guard section.
   * @param cluster - The cluster.
   */
  private guardTail_append(guard: HTMLElement, cluster: ClusterSummary): void {
    // The last teardown refused for a reason of the world, kept by the kernel until one starts: said here, coming back too.
    const refusedLast = cluster.teardownRefused ?? null;
    if (refusedLast !== null) {
      const box: HTMLElement = el('div', 'tdc-note tdc-note-refused tdc-note-teardown-refused');
      const bills: string = cluster.cost != null ? ` Nothing was removed; it still bills ${money_text(cluster.cost.hourly, cluster.cost.currency)} an hour.` : ' Nothing was removed.';
      box.append(el('span', 'tdc-note-title', `TEARDOWN REFUSED · ${refusedLast.at.slice(0, 16).replace('T', ' ')} UTC`), el('span', 'tdc-prose', `${refusedLast.why}.${bills}`), el('span', 'tdc-prose tdc-quiet', 'Fix the cause, then TEAR DOWN again. VERIFY checks the cluster through its kubeconfig.'));
      guard.append(box);
    }
    // What a teardown stops billing, beside the pills (a-change-is-a-loop, clause 2): the cluster's rate as spend reads it.
    if (cluster.cost != null && cluster.gone === null) {
      guard.append(pairs_make([['TEAR DOWN STOPS', `${money_text(cluster.cost.hourly * HOURS_PER_MONTH, cluster.cost.currency, 0)} A MONTH · ${money_text(cluster.cost.hourly, cluster.cost.currency)} AN HOUR`], ['STILL BILLS', 'nothing of this cluster; the DNS zone, the tag namespace and other clusters are not part of it']]));
    }
  }

  /**
   * What a found cluster with nothing left still carries: its stack, its compartment, what the compartment holds.
   *
   * @example
   * ```ts
   * const left: string = this.face.teardown.leftovers_words(cluster);
   * ```
   */
  public leftovers_words(cluster: ClusterSummary): string {
    const held: string[] = Object.entries(cluster.resources ?? {}).filter(([, count]): boolean => count > 0).map(([kind, count]): string => `${count} ${kind}`);
    const parts: string[] = [];
    if (cluster.compartment !== null && cluster.compartment !== undefined) parts.push(`its compartment${held.length > 0 ? ` (with ${held.join(', ')})` : ' (empty)'}`);
    parts.push('its stack, if there is one');
    return parts.join(' and ');
  }
}
