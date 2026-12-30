/**
 * @file The card a page shows until its session is on the screen.
 *
 * The page's own markup carries two cards. The waiting one stands from the
 * first paint, before any script has run, and says the page is loading, then
 * that it is connecting. The attach form stands only when there is something
 * for the person to do: no token was given, or the attach failed. A person who
 * came through a door has no token to type (the door holds it), so theirs says
 * the session could not be reached and offers to try again or to sign in again.
 *
 * Key components:
 * - {@link startCard_wire}: finds the two cards and gives back how to move between them.
 *
 * Typical usage:
 * - `const card = startCard_wire(login)`, then `card.wait_show()` before an attach and `card.cards_hide()` once it holds.
 *
 * Dependencies:
 * - `lcars/alive.ts`, the one activity mark
 *
 * @module
 */

import { ACTIVITY_IDLE, activity_derive, type ActivityLook } from '@fnndsc/menu';

import { element_require } from '../frame/dom.js';
import { aliveText_make } from '../lcars/alive.js';

/** The class that takes a card off the screen. */
const HIDDEN: string = 'attach-hidden';

/**
 * How the page moves between its cards.
 *
 * @example
 * const card: StartCard = startCard_wire(null);
 */
export interface StartCard {
  /** Connecting: the waiting card alone. */
  wait_show: () => void;
  /** Something for the person to do: the form alone, with why the last attempt failed (empty when none did). */
  form_show: (reason: string) => void;
  /** The session is on the screen: neither card. */
  cards_hide: () => void;
}

/**
 * Finds the page's two cards and words the form for how the person came.
 *
 * @param login - The door's sign-in page when the page came through a door; null where a token is typed.
 * @returns How to move between the cards.
 *
 * @example
 * ```ts
 * const card: StartCard = startCard_wire(throughDoor ? doorUrl_build(window.location.pathname, 'login') : null);
 * card.wait_show();
 * ```
 */
export function startCard_wire(login: string | null): StartCard {
  const wait: HTMLElement = element_require('attach-wait');
  const form: HTMLElement = element_require('attach-form');
  if (login !== null) {
    element_require('attach-words').textContent = 'Could not connect to your session.';
    element_require('attach-token').hidden = true;
    element_require('attach-submit').textContent = 'TRY AGAIN';
    const again: HTMLAnchorElement = element_require('attach-login') as HTMLAnchorElement;
    again.href = login;
    again.hidden = false;
  }
  return {
    wait_show: (): void => {
      const now: number = Date.now();
      const look: ActivityLook = activity_derive({ ...ACTIVITY_IDLE, state: 'running', what: 'connection', since: new Date(now).toISOString(), heardAt: now }, now, { running: 'CONNECTING' });
      element_require('attach-wait-words').replaceChildren(aliveText_make(look));
      form.classList.add(HIDDEN);
      wait.classList.remove(HIDDEN);
    },
    form_show: (reason: string): void => {
      element_require('attach-error').textContent = reason;
      wait.classList.add(HIDDEN);
      form.classList.remove(HIDDEN);
    },
    cards_hide: (): void => {
      wait.classList.add(HIDDEN);
      form.classList.add(HIDDEN);
    },
  };
}
