/**
 * @file CHRIS on the TD controller: the ChRIS on a cluster. Before a first
 * deploy, its settings (name, profile, the addresses, a trusted certificate)
 * and the line they make, which the NEXT card sends; after one, what was put
 * up, each phase of its deploy, and where it answers.
 *
 * Key components:
 * - `TdChris`: the settings, the line, and the CHRIS view.
 * - `chrisLine_build`, `chrisRefusal_derive`: the line and why it is held, pure of DOM.
 *
 * Typical usage:
 * ```ts
 * body.append(...this.chris.chris_make(cluster));
 * ```
 *
 * Dependencies: `@fnndsc/menu` (the names' grammar, the profiles), the controller's face.
 *
 * @module
 */

import { ACTIVITY_WORDS, CHRIS_PROFILE_OFFERS, EMAIL, HOST_NAME, STUDIES_GIB, VM_NAME, word_write, type ChrisPart, type ChrisProfileOffer, type ClusterSummary, type FoundationChris, type StudiesPlace } from '@fnndsc/menu';

import type { TdFace } from './face.js';
import { certificateNeeded_is, LINES, type StepLook } from './model.js';
import { chrisHref_derive, chrisLooks_build, chrisOn_get, taskLooks_build } from './route.js';
import { stepLook_derive, stepTone_classes } from './sections.js';
import { aliveRow_make } from '../../lcars/alive.js';
import { el } from '../takeover/el.js';
import { pairs_make, section_make } from '../takeover/sections.js';

/**
 * What a first deploy is told: each empty one leaves its option off the line.
 *
 * @example
 * ```ts
 * const settings: ChrisSettings = { name: 'blt', profile: 'minimal', porterHost: '', cubeHost: '', email: '' };
 * ```
 */
export interface ChrisSettings {
  /** The ChRIS's own name. */
  name: string;
  /** What goes up. */
  profile: string;
  /** Where people sign in; empty for the cluster's own, or the one it has. */
  porterHost: string;
  /** CUBE's public host; empty for the cluster's own. */
  cubeHost: string;
  /** The Let's Encrypt account a trusted certificate is asked with; empty for the router's own certificate. */
  email: string;
  /** Where Orthanc keeps its studies, when the profile has one; absent, where they are. */
  studies?: StudiesDraft;
}

/**
 * Where the studies go, as the screen holds it while it is written.
 *
 * @example
 * ```ts
 * const draft: StudiesDraft = { own: true, gib: '200' };
 * ```
 */
export interface StudiesDraft {
  /** On a disk of Orthanc's own, or with CUBE's files. */
  own: boolean;
  /** The disk's GiB, as typed. */
  gib: string;
}

/** The profile a deploy takes when none was chosen: the first the engine deploys. */
const PROFILE_DEFAULT: string = CHRIS_PROFILE_OFFERS.find((offer: ChrisProfileOffer): boolean => offer.onCluster)?.name ?? 'minimal';

/** The sign-in address and certificate email being typed for a ChRIS that is up. */
type SignInDraft = Pick<ChrisSettings, 'porterHost' | 'email'>;

/** One label of a host name, which stands under the cluster's apps domain. */
const HOST_LABEL: RegExp = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Whether a profile puts up Orthanc.
 *
 * @param profile - The profile's name.
 * @returns True when it does.
 */
function profilePacs_is(profile: string): boolean {
  return CHRIS_PROFILE_OFFERS.some((offer: ChrisProfileOffer): boolean => offer.name === profile && offer.pacs);
}

/**
 * The studies as the screen first shows them: where they are, else with CUBE's files.
 *
 * @param held - Where the ChRIS has them, or undefined.
 * @returns The draft.
 */
function studiesDraft_make(held: StudiesPlace | undefined): StudiesDraft {
  return { own: typeof held === 'number', gib: String(typeof held === 'number' ? held : STUDIES_GIB.start) };
}

/**
 * Why the studies' disk holds a deploy back, as an instruction, or null.
 *
 * @param draft - Where they go.
 * @param held - Where the ChRIS has them, or undefined.
 * @returns What to correct.
 *
 * @example
 * ```ts
 * studiesRefusal_derive({ own: true, gib: '20' }, undefined); // 'Change ORTHANC STORAGE to deploy: …'
 * ```
 */
export function studiesRefusal_derive(draft: StudiesDraft, held: StudiesPlace | undefined): string | null {
  if (!draft.own) return null;
  const least: number = typeof held === 'number' ? held : STUDIES_GIB.least;
  const gib: number = /^\d+$/.test(draft.gib) ? Number(draft.gib) : 0;
  if (gib >= least && gib <= STUDIES_GIB.most) return null;
  return `Change ORTHANC STORAGE to deploy: the disk takes ${String(least)} to ${String(STUDIES_GIB.most)} GiB${typeof held === 'number' ? ', and never shrinks' : ''}.`;
}

/**
 * The line that deploys a ChRIS on a cluster.
 *
 * @param cluster - The cluster.
 * @param settings - What it is told.
 * @returns The line.
 *
 * @example
 * ```ts
 * chrisLine_build('blt', { name: 'blt', profile: 'minimal', porterHost: '', cubeHost: '', email: '' }); // 'chris deploy blt --on blt --profile minimal'
 * ```
 */
export function chrisLine_build(cluster: string, settings: ChrisSettings): string {
  const signIn: string = settings.porterHost === '' ? '' : ` --porter-host ${word_write(settings.porterHost)}`;
  const host: string = settings.cubeHost === '' ? '' : ` --cube-host ${word_write(settings.cubeHost)}`;
  const email: string = settings.email === '' ? '' : ` --acme-email ${word_write(settings.email)}`;
  const studies: string = settings.studies === undefined || !profilePacs_is(settings.profile) ? '' : ` --studies ${settings.studies.own ? word_write(settings.studies.gib) : 'shared'}`;
  return `chris deploy ${word_write(settings.name)} --on ${cluster} --profile ${word_write(settings.profile)}${studies}${signIn}${host}${email}`;
}

/**
 * Why a sign-in address or its certificate's email holds a deploy back, as an instruction, or null.
 *
 * @param draft - What was typed.
 * @param trusted - Whether the ChRIS has a trusted certificate already, whose account it keeps.
 * @returns What to correct.
 *
 * @example
 * ```ts
 * signInWhy_derive({ porterHost: 'hub.example.org', email: '' }, false); // 'Enter CERTIFICATE EMAIL to deploy: …'
 * ```
 */
export function signInWhy_derive(draft: SignInDraft, trusted: boolean): string | null {
  if (draft.porterHost !== '' && !HOST_NAME.test(draft.porterHost) && !HOST_LABEL.test(draft.porterHost)) return 'Change SIGN-IN ADDRESS to deploy: use a host name such as hub.example.org, or leave it empty.';
  if (draft.email !== '' && !EMAIL.test(draft.email)) return 'Change CERTIFICATE EMAIL to deploy: use an email address, or leave it empty.';
  return !trusted && draft.email === '' && certificateNeeded_is(draft.porterHost) ? 'Enter CERTIFICATE EMAIL to deploy: the cluster\'s own certificate does not cover that sign-in address.' : null;
}

/**
 * The task a ChRIS's deploy runs as.
 *
 * @param name - The ChRIS.
 * @returns The task's id.
 *
 * @example
 * ```ts
 * chrisJob_id('blt'); // 'chris-blt-deploy'
 * ```
 */
export function chrisJob_id(name: string): string {
  return `chris-${name}-deploy`;
}

/**
 * Why a first deploy's settings hold it back, as an instruction, or null.
 *
 * @param settings - What it is told.
 * @returns What to correct.
 *
 * @example
 * ```ts
 * chrisRefusal_derive({ name: 'BLT', profile: 'minimal', porterHost: '', cubeHost: '', email: '' }); // 'Change NAME to deploy: …'
 * ```
 */
export function chrisRefusal_derive(settings: ChrisSettings): string | null {
  if (!VM_NAME.test(settings.name)) return 'Change NAME to deploy: use 1 to 32 lowercase letters, digits or hyphens, beginning with a letter.';
  if (settings.cubeHost !== '' && !HOST_NAME.test(settings.cubeHost) && !HOST_LABEL.test(settings.cubeHost)) return 'Change CUBE ADDRESS to deploy: use a host name such as chris.example.org, or leave it empty.';
  const signIn: string | null = signInWhy_derive(settings, false);
  if (signIn !== null) return signIn;
  return settings.studies === undefined || !profilePacs_is(settings.profile) ? null : studiesRefusal_derive(settings.studies, undefined);
}

/**
 * The TD controller's CHRIS: the settings of a first deploy, and the ChRIS once there is one.
 *
 * @example
 * ```ts
 * private readonly chris: TdChris = new TdChris(this.face);
 * ```
 */
export class TdChris {
  /** What the operator set, by cluster; a cluster not touched takes the defaults. */
  private readonly settings: Map<string, ChrisSettings> = new Map();
  /** The profile chosen for a ChRIS that is up, by cluster, until its deploy puts it there. */
  private readonly wanted: Map<string, string> = new Map();
  /** Where the studies of a ChRIS that is up are to go, by cluster, while its Orthanc is chosen or its disk grown. */
  private readonly studies: Map<string, StudiesDraft> = new Map();
  /** The sign-in address being typed for a ChRIS that is up, by cluster, until its deploy puts it there. */
  private readonly signIns: Map<string, SignInDraft> = new Map();

  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: TdFace) {}

  /**
   * The settings a deploy on a cluster goes with: a ChRIS already there keeps its own name and profile.
   *
   * @param cluster - The cluster.
   * @returns The settings.
   */
  private settings_get(cluster: ClusterSummary): ChrisSettings {
    const chris: FoundationChris | null = chrisOn_get(cluster);
    // What its record keeps (CUBE's host, the certificate) is not said again: a deploy sent again goes on with it.
    if (chris !== null) return { name: chris.name, profile: chris.profile ?? PROFILE_DEFAULT, porterHost: '', cubeHost: '', email: '' };
    const kept: ChrisSettings | undefined = this.settings.get(cluster.name);
    if (kept !== undefined) return kept;
    const made: ChrisSettings = { name: cluster.name, profile: PROFILE_DEFAULT, porterHost: '', cubeHost: '', email: '', studies: studiesDraft_make(undefined) };
    this.settings.set(cluster.name, made);
    return made;
  }

  /**
   * The line that deploys ChRIS on a cluster, or goes on with its deploy, as the settings stand.
   *
   * @param cluster - The cluster.
   * @returns The line.
   *
   * @example
   * ```ts
   * this.face.chris.line_get(cluster); // 'chris deploy blt --on blt --profile minimal'
   * ```
   */
  public line_get(cluster: ClusterSummary): string {
    return chrisLine_build(cluster.name, this.settings_get(cluster));
  }

  /**
   * Why the settings hold a first deploy back, or null.
   *
   * @param cluster - The cluster.
   * @returns What to correct.
   *
   * @example
   * ```ts
   * this.face.chris.refusal_get(cluster); // null
   * ```
   */
  public refusal_get(cluster: ClusterSummary): string | null {
    return chrisOn_get(cluster) === null ? chrisRefusal_derive(this.settings_get(cluster)) : null;
  }

  /**
   * CHRIS: its settings or what was put up, its deploy's phases, and its storage.
   *
   * @param cluster - The cluster.
   * @param storage - What the spec gives it, as drawn on OVERVIEW.
   * @returns The view's sections.
   *
   * @example
   * ```ts
   * body.append(...this.chris.chris_make(cluster, storage));
   * ```
   */
  public chris_make(cluster: ClusterSummary, storage: HTMLElement): HTMLElement[] {
    const chris: FoundationChris | null = chrisOn_get(cluster);
    const what: HTMLElement = chris === null ? this.settingsSection_make(cluster) : this.standing_make(cluster, chris);
    const disks: HTMLElement = section_make('STORAGE · CHRIS', 'tdc-col-glance');
    disks.append(storage, el('p', 'tdc-prose tdc-bill', `${cluster.fileStore === true ? '' : 'DATA can grow with a new spec and a plan, but never shrinks. '}DATABASE and QUEUE are fixed at the first deploy.`));
    // Once it is up, its deploy's steps are on the map: its users take their place.
    // While another profile is chosen, what it needs stands there instead: it and its pill are then seen without scrolling.
    const middle: HTMLElement = chris?.condition === 'SERVING' ? this.change_make(cluster.name, chris) ?? this.face.users.users_make(cluster.name, chris) : this.phases_make(cluster, chris);
    return [what, middle, disks];
  }

  /**
   * The settings of a first deploy, each with what it does.
   *
   * @param cluster - The cluster.
   * @returns The section.
   */
  private settingsSection_make(cluster: ClusterSummary): HTMLElement {
    const settings: ChrisSettings = this.settings_get(cluster);
    const section: HTMLElement = section_make('CHRIS · SETTINGS', 'tdc-col-spec');
    const own: string = cluster.cluster === null ? 'the cluster\'s own' : `cube.apps.${cluster.cluster}`;
    section.append(
      this.field_make('NAME', 'name', settings, cluster.name, 'What this ChRIS is called here. It cannot be changed after the first deploy.'),
      this.profiles_make(settings.profile, (profile: string): void => { settings.profile = profile; }),
      ...(settings.studies !== undefined && profilePacs_is(settings.profile) ? [this.studies_make(settings.studies, undefined, (): void => { this.face.map.next_refresh(); })] : []),
      this.field_make('SIGN-IN ADDRESS', 'porterHost', settings, own.replace(/^cube\./, 'porter.'), 'Where people sign in, such as hub.example.org. Leave it empty for the cluster\'s own address.'),
      this.field_make('CUBE ADDRESS', 'cubeHost', settings, own, 'Where programs reach CUBE\'s API. Leave it empty for the cluster\'s own address.'),
      this.field_make('CERTIFICATE EMAIL', 'email', settings, 'you@example.org', 'Your address for Let\'s Encrypt, which then issues a certificate browsers trust. Leave it empty for the cluster\'s own certificate, which browsers warn about.'),
    );
    return section;
  }

  /**
   * One setting: its label, its field, and what it does.
   *
   * @param label - Its label.
   * @param key - Which setting.
   * @param settings - The settings it writes.
   * @param placeholder - What an empty field stands for.
   * @param what - What it does.
   * @returns The row.
   */
  private field_make(label: string, key: Exclude<keyof ChrisSettings, 'profile' | 'studies'>, settings: ChrisSettings, placeholder: string, what: string): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-setting');
    const input: HTMLInputElement = el('input', 'tdc-name-input');
    input.id = `tdc-chris-${key}`;
    input.value = settings[key];
    input.placeholder = placeholder;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.addEventListener('input', (): void => { settings[key] = input.value.trim(); this.face.map.next_refresh(); });
    const name: HTMLElement = el('label', 'tdc-pair-label', label);
    name.setAttribute('for', input.id);
    row.append(name, input, el('span', 'tdc-prose tdc-quiet', what));
    return row;
  }

  /**
   * PROFILE: what goes up, a pill each; one the engine does not deploy yet is drawn and is not a choice.
   *
   * @param chosen - The profile chosen.
   * @param choose - Takes another choice, before the screen is drawn again.
   * @returns The row.
   */
  private profiles_make(chosen: string, choose: (profile: string) => void): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-setting');
    const pills: HTMLElement = el('div', 'tdc-families');
    for (const offer of CHRIS_PROFILE_OFFERS) {
      const pill: HTMLButtonElement = el('button', `tdc-family${offer.name === chosen ? ' tdc-family-on' : ''}`, offer.onCluster ? offer.name.toUpperCase() : `${offer.name.toUpperCase()} · NOT YET`);
      pill.type = 'button';
      pill.disabled = !offer.onCluster;
      pill.setAttribute('aria-pressed', offer.name === chosen ? 'true' : 'false');
      pill.addEventListener('click', (): void => { this.face.hooks.voice.pill(offer.name); choose(offer.name); this.face.screen_draw(); });
      pills.append(pill);
    }
    row.append(el('span', 'tdc-pair-label', 'PROFILE'), pills, el('span', 'tdc-prose tdc-quiet', CHRIS_PROFILE_OFFERS.find((offer: ChrisProfileOffer): boolean => offer.name === chosen)?.summary ?? ''));
    return row;
  }

  /**
   * ORTHANC STORAGE: with CUBE's files, or on a disk of Orthanc's own with its size. Studies once placed stay, so only their disk's size is then a choice.
   *
   * @param draft - Where they go, which it writes.
   * @param held - Where the ChRIS has them, or undefined before a deploy placed them.
   * @param changed - Called after each key in the size.
   * @returns The row.
   */
  private studies_make(draft: StudiesDraft, held: StudiesPlace | undefined, changed: () => void): HTMLElement {
    const row: HTMLElement = el('div', 'tdc-setting');
    const pills: HTMLElement = el('div', 'tdc-families');
    for (const [label, own] of [['WITH CUBE\'S FILES', false], ['OWN DISK', true]] as Array<[string, boolean]>) {
      if (held !== undefined && own !== draft.own) continue;
      const pill: HTMLButtonElement = el('button', `tdc-family${own === draft.own ? ' tdc-family-on' : ''}`, label);
      pill.type = 'button';
      pill.setAttribute('aria-pressed', own === draft.own ? 'true' : 'false');
      pill.addEventListener('click', (): void => { this.face.hooks.voice.pill(label); draft.own = own; this.face.screen_draw(); });
      pills.append(pill);
    }
    if (draft.own) pills.append(...this.studiesSize_make(draft, changed));
    const what: string = draft.own
      ? 'A separate disk, billed for its full size. It can be made bigger later, not smaller.'
      : 'Orthanc shares CUBE\'s storage. You pay only for the space its images use.';
    row.append(el('span', 'tdc-pair-label', 'ORTHANC STORAGE'), pills, el('span', 'tdc-prose tdc-quiet', what));
    return row;
  }

  /**
   * The size of the studies' own disk: its field and its unit.
   *
   * @param draft - Where the studies go, which it writes.
   * @param changed - Called after each key.
   * @returns The field and the unit.
   */
  private studiesSize_make(draft: StudiesDraft, changed: () => void): HTMLElement[] {
    const input: HTMLInputElement = el('input', 'tdc-name-input tdc-studies-gib');
    input.id = 'tdc-chris-studies';
    input.value = draft.gib;
    input.inputMode = 'numeric';
    input.autocomplete = 'off';
    input.setAttribute('aria-label', 'GiB of the studies\' own disk');
    input.addEventListener('input', (): void => { draft.gib = input.value.trim(); changed(); });
    return [input, el('span', 'tdc-prose', 'GiB')];
  }

  /**
   * The profile chosen for a ChRIS that is up: another one until its deploy puts it there, else the one it runs.
   *
   * @param cluster - The cluster.
   * @param chris - The ChRIS.
   * @returns The profile.
   */
  private wanted_get(cluster: string, chris: FoundationChris): string {
    const now: string = chris.profile ?? PROFILE_DEFAULT;
    const wanted: string = this.wanted.get(cluster) ?? now;
    if (wanted === now) this.wanted.delete(cluster);
    return wanted;
  }

  /**
   * PROFILE of a ChRIS that is up, and the studies of the Orthanc it runs, whose own disk can grow.
   *
   * @param cluster - The cluster.
   * @param chris - The ChRIS.
   * @returns The rows.
   */
  private profileStanding_make(cluster: string, chris: FoundationChris): HTMLElement[] {
    const wanted: string = this.wanted_get(cluster, chris);
    const row: HTMLElement = this.profiles_make(wanted, (profile: string): void => { this.wanted.set(cluster, profile); this.studies.delete(cluster); });
    row.classList.add('tdc-setting-stacked');
    const same: boolean = wanted === (chris.profile ?? PROFILE_DEFAULT);
    return [row, ...(same && profilePacs_is(wanted) ? this.changeRows_make(cluster, chris, wanted) : [])];
  }

  /**
   * The change to another profile, in the users' place while it is chosen: where the studies go, and the pill that deploys it.
   *
   * @param cluster - The cluster.
   * @param chris - The ChRIS.
   * @returns The section, or null while no other profile is chosen.
   */
  private change_make(cluster: string, chris: FoundationChris): HTMLElement | null {
    const wanted: string = this.wanted_get(cluster, chris);
    if (wanted === (chris.profile ?? PROFILE_DEFAULT)) return null;
    const section: HTMLElement = section_make(`SWITCH TO ${wanted.toUpperCase()}`, 'tdc-col-steps');
    section.append(...this.changeRows_make(cluster, chris, wanted));
    return section;
  }

  /**
   * SIGN-IN ADDRESS of a ChRIS that is up: its field, then, once another is typed, the email its certificate needs, the
   * DNS record to add, and the pill that deploys it.
   *
   * @param cluster - The cluster.
   * @param chris - The ChRIS.
   * @returns The rows; none before it has a web interface.
   */
  private signIn_make(cluster: ClusterSummary, chris: FoundationChris): HTMLElement[] {
    const href: string | null = chrisHref_derive(chris);
    if (chris.porter == null || href === null) return [];
    const now: string = new URL(href).host;
    const draft: SignInDraft = this.signIns.get(cluster.name) ?? { porterHost: '', email: '' };
    this.signIns.set(cluster.name, draft);
    const send: HTMLElement = el('div', 'tdc-user-send');
    const trusted: boolean = chris.trusted === true;
    const field_make = (label: string, key: keyof SignInDraft, placeholder: string): HTMLElement => {
      const row: HTMLElement = el('div', 'tdc-setting tdc-setting-stacked');
      const input: HTMLInputElement = el('input', 'tdc-name-input');
      input.id = `tdc-standing-${key}`;
      input.value = draft[key];
      input.placeholder = placeholder;
      input.spellcheck = false;
      input.autocomplete = 'off';
      const name: HTMLElement = el('label', 'tdc-pair-label', label);
      name.setAttribute('for', input.id);
      input.addEventListener('input', (): void => { draft[key] = input.value.trim(); send_draw(); });
      row.append(name, input);
      return row;
    };
    const email: HTMLElement = field_make('CERTIFICATE EMAIL', 'email', 'you@example.org');
    email.append(el('span', 'tdc-prose tdc-quiet', 'Your address for Let\'s Encrypt, which issues the certificate browsers trust.'));
    const send_draw = (): void => {
      const changes: boolean = draft.porterHost !== '' && draft.porterHost !== now;
      email.hidden = !changes || trusted;
      if (!changes) { send.replaceChildren(); return; }
      const why: string | null = signInWhy_derive(draft, trusted);
      const line: string = chrisLine_build(cluster.name, { name: chris.name, profile: chris.profile ?? PROFILE_DEFAULT, porterHost: draft.porterHost, cubeHost: '', email: trusted ? '' : draft.email });
      // loop: td-chris-sign-in
      const pill: HTMLButtonElement = this.face.linePill_make('CHANGE ADDRESS', line, 'bill');
      if (why !== null) pill.disabled = true;
      const record: string = certificateNeeded_is(draft.porterHost) && cluster.cluster !== null ? `If stratus has the key to your domain's DNS at GoDaddy, it adds the record and asks you first. Otherwise add it yourself: ${draft.porterHost} CNAME cube.apps.${cluster.cluster}. ` : '';
      send.replaceChildren(pill, el('span', 'tdc-prose tdc-quiet', why ?? `${record}You approve the plan before anything changes. People who are signed in have to sign in again at the new address.`));
    };
    send_draw();
    return [field_make('SIGN-IN ADDRESS', 'porterHost', now), email, send];
  }

  /**
   * ORTHANC STORAGE, for a profile with Orthanc, and the pill that sends the deploy.
   *
   * @param cluster - The cluster.
   * @param chris - The ChRIS.
   * @param wanted - The profile chosen.
   * @returns The rows.
   */
  private changeRows_make(cluster: string, chris: FoundationChris, wanted: string): HTMLElement[] {
    const send: HTMLElement = el('div', 'tdc-user-send');
    if (!profilePacs_is(wanted)) {
      this.change_draw(send, cluster, chris, wanted, null);
      return [send];
    }
    const draft: StudiesDraft = this.studies.get(cluster) ?? studiesDraft_make(chris.studies);
    this.studies.set(cluster, draft);
    const studies: HTMLElement = this.studies_make(draft, chris.studies, (): void => { this.change_draw(send, cluster, chris, wanted, draft); });
    studies.classList.add('tdc-setting-stacked');
    this.change_draw(send, cluster, chris, wanted, draft);
    return [studies, send];
  }

  /**
   * The pill that changes a ChRIS that is up, with what it does or what holds it back; nothing while nothing changes.
   *
   * @param send - Where they stand.
   * @param cluster - The cluster.
   * @param chris - The ChRIS.
   * @param wanted - The profile chosen.
   * @param studies - Where its studies go, or null for a profile without Orthanc.
   */
  private change_draw(send: HTMLElement, cluster: string, chris: FoundationChris, wanted: string, studies: StudiesDraft | null): void {
    const now: string = chris.profile ?? PROFILE_DEFAULT;
    const grows: boolean = studies?.own === true && typeof chris.studies === 'number' && studies.gib !== String(chris.studies);
    if (wanted === now && !grows) { send.replaceChildren(); return; }
    const refusal: string | null = studies === null ? null : studiesRefusal_derive(studies, chris.studies);
    const line: string = chrisLine_build(cluster, { name: chris.name, profile: wanted, porterHost: '', cubeHost: '', email: '', ...(studies === null ? {} : { studies }) });
    // loop: td-chris-profile
    const pill: HTMLButtonElement = this.face.linePill_make(wanted === now ? 'GROW THE DISK' : `SWITCH TO ${wanted.toUpperCase()}`, line, 'bill');
    if (refusal !== null) pill.disabled = true;
    const said: string = `Currently ${wanted === now ? `${String(chris.studies)} GiB` : now.toUpperCase()}. You approve the plan before anything changes. Users and data are kept.`;
    send.replaceChildren(pill, el('span', 'tdc-prose tdc-quiet', refusal ?? said));
  }

  /**
   * What is said of a ChRIS on a cluster, a label and a value each.
   *
   * @param chris - The ChRIS.
   * @param up - Whether it runs.
   * @returns The facts.
   */
  private facts_build(chris: FoundationChris, up: boolean): Array<[string, string]> {
    const deployed: string | null | undefined = chris.phases.find((phase): boolean => phase.name === 'deploy')?.ended;
    return [
      ['NAME', chris.name], ...(up ? [] : [['PROFILE', (chris.profile ?? 'NOT SAID').toUpperCase()]] as Array<[string, string]>), ['CONDITION', chris.condition],
      ...(chris.porter === undefined ? [] : [['SIGN IN AT', chris.porter ?? 'NO WEB INTERFACE YET']] as Array<[string, string]>), [chris.porter === undefined ? 'ADDRESS' : 'CUBE API', chris.url ?? 'NONE YET'], ['DEPLOYED', deployed == null ? 'NOT YET' : `${deployed.slice(0, 16).replace('T', ' ')} UTC`],
      ...(chris.berths === undefined ? [] : [['BERTHS', chris.berths ? 'ON · A POD FOR EACH PERSON' : 'OFF · NO TERMINAL']] as Array<[string, string]>),
      ...(up && chris.parts !== undefined ? [['PARTS UP', chris.parts.filter((part: ChrisPart): boolean => part.up).map((part: ChrisPart): string => part.name).join(' · ')]] as Array<[string, string]> : []),
      ['ADMIN', 'chris · PASSWORD ON THE HOST, NEVER SHOWN HERE'],
    ];
  }

  /**
   * The ChRIS on the cluster, as its deploy recorded it.
   *
   * @param cluster - The cluster.
   * @param chris - The ChRIS.
   * @returns The section.
   */
  private standing_make(cluster: ClusterSummary, chris: FoundationChris): HTMLElement {
    const section: HTMLElement = section_make('CHRIS · AS DEPLOYED', 'tdc-col-spec');
    const up: boolean = chris.condition === 'SERVING';
    // First: what can be done stands above the facts, which a short screen scrolls to.
    if (up) section.append(...this.profileStanding_make(cluster.name, chris), ...this.signIn_make(cluster, chris));
    section.append(pairs_make(this.facts_build(chris, up)));
    const href: string | null = chrisHref_derive(chris);
    if (up && href !== null) {
      const open: HTMLAnchorElement = el('a', 'tdc-pill tdc-pill-plain', 'OPEN CHRIS');
      open.href = href;
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      open.addEventListener('click', (): void => { this.face.hooks.voice.pill('OPEN CHRIS'); });
      section.append(open);
    }
    return section;
  }

  /**
   * The parts of the ChRIS, each with what it does and whether it runs.
   *
   * @param parts - The parts.
   * @param coming - Whether the deploy is putting them up now.
   * @returns The list.
   */
  private parts_make(parts: ReadonlyArray<ChrisPart>, coming: boolean): HTMLElement {
    const list: HTMLElement = el('ul', 'tdc-parts');
    for (const part of parts) {
      const item: HTMLElement = el('li', `tdc-part${part.up ? ' tdc-part-up' : ''}`);
      item.append(el('span', 'tdc-part-name', part.name), el('span', 'tdc-part-what', part.what), el('span', 'tdc-part-word', part.up ? 'UP' : coming ? 'STARTING' : 'NOT UP'));
      list.append(item);
    }
    return list;
  }

  /**
   * The jobs of a deploy: each by name, where it stands, and under it what it does or waits for.
   *
   * @param jobs - The jobs.
   * @returns The list.
   */
  private jobs_make(jobs: ReadonlyArray<StepLook>): HTMLElement {
    const list: HTMLElement = el('div', 'tdc-jobs');
    for (const job of jobs) {
      list.append(aliveRow_make(stepLook_derive(job), job.name, { className: `tdc-job${stepTone_classes('', job)}`, how: job.note, key: job.cluster, parts: { name: 'tdc-job-name', detail: 'tdc-job-what', line: 'tdc-job-word' } }));
    }
    return list;
  }

  /**
   * What stands under a phase: what it said, and under an unfinished deploy its jobs, or its parts from a stratus that tells none.
   *
   * @param cluster - The cluster.
   * @param chris - The ChRIS on it, or null.
   * @param look - The phase.
   * @returns The elements.
   */
  private phaseBody_make(cluster: ClusterSummary, chris: FoundationChris | null, look: StepLook): HTMLElement[] {
    const why: string = chris?.phases.find((phase): boolean => phase.name === look.name)?.note ?? look.note;
    const deploying: FoundationChris | null = look.name === 'deploy' && chris?.condition !== 'SERVING' ? chris : null;
    const jobs: StepLook[] = deploying === null ? [] : taskLooks_build(cluster, deploying, this.face.heard_get(cluster));
    const body: HTMLElement[] = why !== '' && (jobs.length === 0 || look.tone !== 'running') ? [el('span', 'tdc-prose', why)] : [];
    if (jobs.length > 0) body.push(this.jobs_make(jobs));
    else if (deploying?.parts !== undefined) body.push(this.parts_make(deploying.parts, look.tone === 'running'));
    return body;
  }

  /**
   * DEPLOY · STEPS: each phase, where it stands and what it said, with FOLLOW while one runs that is not followed from here.
   *
   * @param cluster - The cluster.
   * @param chris - The ChRIS on it, or null.
   * @returns The section.
   */
  private phases_make(cluster: ClusterSummary, chris: FoundationChris | null): HTMLElement {
    const section: HTMLElement = section_make('DEPLOY · STEPS', 'tdc-col-steps');
    const looks: StepLook[] = chrisLooks_build(cluster, this.face.heard_get(cluster));
    for (const look of looks) {
      const row: HTMLElement = el('div', `tdc-chris-step ${stepTone_classes('', look).trim()}`);
      row.append(aliveRow_make(stepLook_derive(look), look.name.toUpperCase(), { className: 'tdc-chris-step-head', key: cluster.name, parts: { name: 'tdc-chris-step-name', line: 'tdc-chris-step-word' } }));
      row.append(...this.phaseBody_make(cluster, chris, look));
      section.append(row);
    }
    if (chris?.condition === 'DEPLOYING' && !this.face.following_is(cluster.name)) {
      const commands: HTMLElement = el('div', 'tdc-commands');
      // loop: td-follow
      commands.append(el('span', 'tdc-commands-label', `${ACTIVITY_WORDS.running} · IT GOES ON IF YOU LEAVE`), el('span', 'tdc-flex'), this.face.linePill_make('FOLLOW', LINES.wait(chrisJob_id(chris.name)), 'quiet'));
      section.append(commands);
    }
    return section;
  }
}
