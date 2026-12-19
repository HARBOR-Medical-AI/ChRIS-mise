/**
 * @file The session's answer at the cloud door, worn by every stratus
 * takeover (docs/stratus.adoc, D14): READ, where nothing outside this host
 * changes, or MANAGE. The answer is given once, entering, and never inside a
 * session, so a screen says it in a chip and holds the controls that would
 * act, saying where MANAGE is chosen, rather than let a press read as a
 * request to escalate.
 *
 * @module
 */
import { stratusLine_acts } from '@fnndsc/menu';

/** Why a control that acts is held in a READ session. */
export const READ_HELD: string = 'entered as READ, so nothing outside this host changes. This daemon cannot check a password, so you cannot switch to MANAGE here: run stratus oci manage in the console, or sign in through porter';

/** Why a control that acts asks first in a READ session that can be raised. */
export const READ_ASKS: string = 'asks your password first: this session becomes MANAGE, then the line is sent';

/** What READ means where the session can be raised: the MODE pill's title, and what each acting control does first. */
export const READ_RAISES: string = 'entered as READ, so nothing outside this host changes; a control that makes a change asks your password first and switches this session to MANAGE';

/** How a control that would act is drawn in a READ session: asked for the password first, or held when the session cannot be raised. */
export type ReadHold = 'asks' | 'held' | null;

/**
 * Whether a control is to be held or to ask first. A line acts outside this
 * host when it is one of the engine's own acting verbs
 * (`STRATUS_ACTING_VERBS`, which its READ refusals read too), so a control is
 * held exactly where the engine would refuse or the operator chose to raise.
 *
 * @param line - The line it sends.
 * @param manage - The door's answer (null: no door).
 * @param canElevate - Whether the session can be raised with a password.
 * @returns `asks`, `held`, or null when the control stands.
 */
export function readHold_derive(line: string, manage: boolean | null, canElevate: boolean): ReadHold {
  if (manage !== false || !stratusLine_acts(line)) return null;
  return canElevate ? 'asks' : 'held';
}

/**
 * MODE, as a readout in the header: the door's answer, said, never drawn as a
 * control (a pill is a button; this presses nothing). Its title says what READ
 * or MANAGE means here: a READ session's first acting control asks the
 * password, so nothing needs a press of its own.
 *
 * @param manage - True for MANAGE, false for READ, null when the session has no cloud door (not a stratus session, or not known yet).
 * @param canElevate - Whether a READ session can be raised with a password here, so its title says the ask rather than the hold.
 * @returns The readout, or null when there is none to wear.
 *
 * @example
 * section.append(modeReadout_make(false, true) as HTMLElement); // MODE · READ
 */
export function modeReadout_make(manage: boolean | null, canElevate: boolean = false): HTMLElement | null {
  if (manage === null) return null;
  const readout: HTMLElement = document.createElement('div');
  readout.className = 'tdc-mode';
  readout.dataset['mode'] = manage ? 'MANAGE' : 'READ';
  const label: HTMLElement = document.createElement('span');
  label.className = 'tdc-mode-label';
  label.textContent = 'MODE';
  const name: HTMLElement = document.createElement('span');
  name.className = 'tdc-mode-name';
  name.textContent = manage ? 'MANAGE' : 'READ';
  readout.append(label, name);
  readout.title = manage ? 'Entered as MANAGE: a build, a teardown or a deploy may run, each after its own question.' : canElevate ? READ_RAISES : READ_HELD;
  return readout;
}

/**
 * Where a lock is kept and when it was set, in words, for the screens that draw it.
 *
 * @param lock - The lock's time and whether the tenancy holds it; absent from an older daemon.
 * @returns `kept in the tenancy · set <time> UTC`, `this host only · set <time> UTC`, or null when not said.
 */
export function lockWhere_text(lock: { at: string; kept: boolean } | null | undefined): string | null {
  if (lock === null || lock === undefined) return null;
  const at: string = lock.at.slice(0, 16).replace('T', ' ');
  return lock.kept ? `kept in the tenancy · set ${at} UTC` : `this host only · set ${at} UTC (a MANAGE session saves it to the tenancy)`;
}
