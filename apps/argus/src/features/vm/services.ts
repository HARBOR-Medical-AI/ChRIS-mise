/**
 * @file The SERVICES seat of the VM controller (docs/stratus.adoc, D17 revised): what the machine's line opens, a row each with what runs beside it, public SSH, ADD SERVICE with its draft (`serviceDraft`, kept across draws) and why an addition is refused, and BUILD saying the change. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `VmServices`: SERVICES' rows, ADD SERVICE, the change.
 *
 * Typical usage:
 * ```ts
 * const box: HTMLElement = this.services.services_make(step);
 * ```
 *
 * Dependencies: the controller's face (`VmFace`).
 *
 * @module
 */
import type { ChrisStatusRow, VmStatusRow } from '@fnndsc/menu';

import type { VmFace } from './face.js';
import { SERVICES_KEY, vmServiceKind_derive, vmServices_change, vmServices_read, serviceDraft_why, type VmServicesDeclared, type VmSshDeclared } from './model.js';
import { READ_HELD_SHORT } from './parts.js';
import type { VmRunsRead } from '../script/hooks.js';
import { line_parse, lineOption_set, stepBuildLine_get, type ScriptLine, type ScriptStep } from '../script/model.js';
import { el } from '../takeover/el.js';
import { section_make } from '../takeover/sections.js';

/**
 * The VM controller's SERVICES seat: what the machine opens, a row each, ADD SERVICE, and BUILD for the change.
 *
 * @example
 * ```ts
 * private readonly services: VmServices = new VmServices(this.vmFace);
 * ```
 */
export class VmServices {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: VmFace) {}

  /** A service being added: its kind, port, and for public SSH the user and the key or key file. */
  private serviceDraft: { kind: 'WEB' | 'CUSTOM' | 'SSH'; port: string; user: string; key: string } = { kind: 'CUSTOM', port: '', user: 'ops', key: '' };

  /**
   * What SERVICES' line would change against what runs, in words.
   *
   * @example
   * ```ts
   * const words: string[] = this.servicesChange_get();
   * ```
   */
  public servicesChange_get(): string[] {
    const step: ScriptStep | undefined = this.face.steps.find((each: ScriptStep): boolean => each.key === SERVICES_KEY);
    const line: ScriptLine | undefined = step?.lines[0];
    const row: VmStatusRow | null = this.face.vmRow_get();
    if (line === undefined || row === null) return [];
    const runs = this.face.runs_get(line_parse(line.text).subject ?? '');
    return vmServices_change(vmServices_read(line.text, row.spec?.ssh ?? null), runs?.open ?? null, row.host);
  }

  /**
   * SERVICES, one pane (the operator, 2026-11-07): what the machine opens to
   * the internet, a row each, what answers there and whether the tenancy
   * opens it; public SSH with its user, key and warning; ADD SERVICE; the
   * change against what runs and BUILD saying it. A build in flight stands
   * at the top as one run, as on SPEC.
   *
   * @example
   * ```ts
   * if (step.key === SERVICES_KEY) return [this.services.services_make(step)];
   * ```
   */
  public services_make(step: ScriptStep): HTMLElement {
    const line: ScriptLine = step.lines[0] as ScriptLine;
    const built: ScriptLine | undefined = stepBuildLine_get(step);
    const row: VmStatusRow | null = this.face.vmRow_get();
    const runs = this.face.runs_get(line_parse(line.text).subject ?? '');
    const declared: VmServicesDeclared = vmServices_read(line.text, row?.spec?.ssh ?? null);
    const pane: HTMLElement = section_make('THE SERVICES', 'ss-col-wide vm-services', runs === null ? 'NOT BUILT YET' : `OPEN IN THE TENANCY · READ ${runs.at.slice(11, 16)} UTC`);
    const ours: boolean = this.face.build.run !== null && this.face.build.run.vm === this.face.vm;
    if (ours && this.face.build.run !== null) pane.append(this.face.build.run_make(this.face.build.run));
    pane.append(
      this.servicesList_make(line, declared, row, runs),
      this.serviceAdd_make(line, declared.open, declared.ssh !== null),
    );
    const words: string[] = this.servicesChange_get();
    if (!ours || (this.face.build.run?.outcome != null && words.length > 0)) pane.append(this.servicesCommit_make(step, line, built, words));
    // The line as it will run: SERVICES writes on the same `vm new` line as SPEC.
    pane.append(this.servicesScript_make(line));
    return pane;
  }

  /**
   * Builds the list of open ports and public SSH declared on the machine's line.
   *
   * @param line - The `vm new` line.
   * @param declared - What the line declares open.
   * @param row - The machine status row, or null.
   * @param runs - What runs of the machine in the tenancy, or null.
   * @returns The services list element.
   */
  private servicesList_make(line: ScriptLine, declared: VmServicesDeclared, row: VmStatusRow | null, runs: VmRunsRead | null): HTMLElement {
    const list: HTMLElement = el('div', 'vm-services-list');
    list.append(this.serviceHead_make());
    for (const port of declared.open) list.append(this.serviceRow_make(line, port, declared.open, runs?.open ?? null));
    if (declared.ssh !== null) list.append(this.sshRow_make(line, declared.ssh, row));
    if (declared.open.length === 0 && declared.ssh === null) {
      list.append(el('p', 'tdc-prose tdc-quiet', 'Nothing is open to the internet. The only way in is through the network\'s bastion.'));
    }
    return list;
  }

  /**
   * Builds the THE SCRIPT block showing the numbered `vm new` line on SERVICES.
   *
   * @param line - The `vm new` line.
   * @returns The script section element.
   */
  private servicesScript_make(line: ScriptLine): HTMLElement {
    const script: HTMLElement = el('div', 'vm-size-lines');
    script.append(el('span', 'tdc-section-title', `THE SCRIPT · ${this.face.path === '' ? 'NOT WRITTEN YET' : this.face.path}`), this.face.rows.lineBoxNumbered_make(line));
    return script;
  }

  /** The services list's head row. */
  private serviceHead_make(): HTMLElement {
    const head: HTMLElement = el('div', 'vm-service vm-service-head');
    for (const word of ['KIND', 'PORT', 'WHAT ANSWERS', 'IN THE TENANCY', '']) head.append(el('span', 'tdc-pair-label', word));
    return head;
  }

  /** One port the line opens: its kind, what answers there (read live for the web's), whether the tenancy opens it, REMOVE. */
  private serviceRow_make(line: ScriptLine, port: number, open: ReadonlyArray<number>, runs: ReadonlyArray<number> | null): HTMLElement {
    const kind: 'WEB' | 'CUSTOM' = vmServiceKind_derive(port);
    const answers: string = this.serviceAnswers_text(kind);
    const item: HTMLElement = el('div', 'vm-service');
    item.append(
      el('span', `vm-service-kind vm-service-${kind.toLowerCase()}`, kind),
      el('span', 'vm-service-port', String(port)),
      el('span', 'vm-service-answers', answers),
      el('span', 'ss-field-runs', runs === null ? '—' : runs.includes(port) ? 'OPEN' : 'NOT OPEN YET'),
    );
    const remove: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-quiet vm-service-remove', 'REMOVE');
    remove.type = 'button';
    remove.disabled = this.face.busy !== null;
    remove.addEventListener('click', (): void => {
      this.face.hooks.voice.pill('REMOVE');
      const rest: number[] = open.filter((each: number): boolean => each !== port);
      line.text = lineOption_set(line.text, '--open', rest.length === 0 ? 'none' : rest.join(','));
      this.face.edited = true;
      this.face.screen_draw();
    });
    item.append(remove);
    return item;
  }

  /**
   * Describes what answers on a declared port, reading live status for WEB ports.
   *
   * @param kind - Whether the port is `WEB` or `CUSTOM`.
   * @returns The WHAT ANSWERS cell text.
   */
  private serviceAnswers_text(kind: 'WEB' | 'CUSTOM'): string {
    const chris: ChrisStatusRow | null = this.face.chrisRow_get(this.face.vm);
    if (kind === 'CUSTOM' || chris === null) return 'no stratus service on this port';
    const live = chris.live;
    const cube: string = live === null ? '(not read)' : live.cube.status === null ? 'does not answer' : `answers ${live.cube.status}`;
    const porter: string = chris.porter === null ? '' : ` · porter ${live?.porter == null ? '(not read)' : live.porter.status === null ? 'does not answer' : `answers ${live.porter.status}`}`;
    const at: string = live === null ? '' : ` · read ${live.at.slice(11, 16)}`;
    return `Caddy: CUBE ${cube}${porter}${at}`;
  }

  /** Public SSH: its port, user and key, open or closed as declared and as the machine was set up, the warning, OPEN or CLOSE. */
  private sshRow_make(line: ScriptLine, ssh: VmSshDeclared, row: VmStatusRow | null): HTMLElement {
    const box: HTMLElement = el('div', 'vm-service-ssh');
    const item: HTMLElement = el('div', 'vm-service');
    const machine: string = this.sshMachine_words(row);
    const key: string = this.sshKey_words(ssh);
    item.append(
      el('span', 'vm-service-kind vm-service-ssh-kind', 'PUBLIC SSH'),
      el('span', 'vm-service-port', ssh.port === null ? '—' : String(ssh.port)),
      el('span', 'vm-service-answers', `${ssh.on ? 'open' : 'closed'} for ${ssh.user} · ${key} · password login off · sudo`),
      el('span', 'ss-field-runs', machine),
    );
    const toggle: HTMLButtonElement = el('button', `tdc-pill${ssh.on ? ' tdc-pill-quiet' : ''} vm-service-remove`, ssh.on ? 'CLOSE' : 'OPEN');
    toggle.type = 'button';
    toggle.disabled = this.face.busy !== null;
    toggle.hidden = !ssh.on && ssh.port === null;
    toggle.addEventListener('click', (): void => {
      this.face.hooks.voice.pill(toggle.textContent ?? '');
      line.text = lineOption_set(line.text, '--ssh', ssh.on ? 'off' : String(ssh.port));
      this.face.edited = true;
      this.face.screen_draw();
    });
    item.append(toggle);
    box.append(item, el('p', 'tdc-prose ss-would-reboot vm-service-warning', ssh.on
      ? `SSH port ${ssh.port ?? '?'} is open to the internet. Anyone can try to connect, but only ${ssh.user}'s key gets in, and ${ssh.user} has sudo. You can still reach the machine through the network's bastion without it.`
      : `Closed. ${ssh.user} and its key stay on the machine; OPEN opens the port again.`));
    return box;
  }

  /**
   * Formats the IN THE TENANCY cell for public SSH from the machine's host status.
   *
   * @param row - The machine status row, or null.
   * @returns The cell text.
   */
  private sshMachine_words(row: VmStatusRow | null): string {
    const host = row?.host?.ssh ?? null;
    if (host === null) return 'NOT SET UP YET';
    return host.on ? `SET UP · OPEN ON ${host.port}` : `SET UP · CLOSED (${host.user} KEPT)`;
  }

  /**
   * Formats the short description of the declared SSH public key or key file.
   *
   * @param ssh - The declared SSH settings.
   * @returns The key description text.
   */
  private sshKey_words(ssh: VmSshDeclared): string {
    if (ssh.keyFile !== null) return `key from ${ssh.keyFile}`;
    if (ssh.key === null) return 'no key';
    const parts: string[] = ssh.key.split(' ');
    const comment: string = parts[2] !== undefined ? ` (${parts.slice(2).join(' ')})` : '';
    return `key …${(parts[1] ?? '').slice(-10)}${comment}`;
  }

  /** ADD SERVICE: a kind, a port, and for public SSH its user and public key (pasted, or a key file on this host); ADD writes it on the line. */
  private serviceAdd_make(line: ScriptLine, open: ReadonlyArray<number>, sshDeclared: boolean): HTMLElement {
    const box: HTMLElement = el('div', 'vm-service-add');
    box.append(el('span', 'tdc-section-title', 'ADD SERVICE'));
    const kinds: HTMLElement = el('div', 'tdc-families');
    const draft = this.serviceDraft;
    const sshPort: number | null = vmServices_read(line.text, this.face.vmRow_get()?.spec?.ssh ?? null).ssh?.port ?? null;
    // Only kinds that can be added are offered: WEB while 80 or 443 is free, public SSH while none is declared.
    const webFree: number[] = [80, 443].filter((port: number): boolean => !open.includes(port));
    for (const kind of ['WEB', 'CUSTOM', 'SSH'] as const) {
      if (kind === 'SSH' && sshDeclared) continue;
      if (kind === 'WEB' && webFree.length === 0) continue;
      const pill: HTMLButtonElement = el('button', `tdc-family${draft.kind === kind ? ' tdc-family-on' : ''}`, kind === 'SSH' ? 'PUBLIC SSH' : kind);
      pill.type = 'button';
      pill.disabled = this.face.busy !== null;
      pill.addEventListener('click', (): void => { this.serviceDraft = { ...draft, kind, port: kind === 'WEB' ? String(webFree[0] ?? '') : kind === 'SSH' ? '2222' : '' }; this.face.screen_draw(); });
      kinds.append(pill);
    }
    box.append(kinds);
    const add: HTMLButtonElement = el('button', 'tdc-pill vm-service-add-go', 'ADD');
    const needs: HTMLElement = el('span', 'tdc-prose ss-would-refused vm-service-needs', '');
    // ADD stands only when the service as typed can be added; until then what it still needs is said in its place.
    const add_redraw = (): void => {
      const why: string | null = serviceDraft_why(draft, open, sshPort);
      add.hidden = why !== null;
      add.disabled = this.face.busy !== null;
      needs.textContent = why === null ? '' : `to add: ${why.toLowerCase()}`;
      needs.hidden = why === null;
    };
    const field = (label: string, value: string, placeholder: string, set: (value: string) => void, opts: { wide?: boolean; type?: string; min?: string; max?: string; locked?: boolean } = {}): HTMLElement => {
      const row: HTMLElement = el('div', `tdc-name-row${opts.wide === true ? ' vm-service-key' : ''}`);
      const tag: HTMLElement = el('label', 'tdc-pair-label', label);
      const input: HTMLInputElement = el('input', 'tdc-name-input');
      input.id = `vm-service-${label.toLowerCase().replace(/\s+/g, '-')}`;
      tag.setAttribute('for', input.id);
      if (opts.type !== undefined) input.type = opts.type;
      if (opts.min !== undefined) input.min = opts.min;
      if (opts.max !== undefined) input.max = opts.max;
      input.value = value;
      input.placeholder = placeholder;
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.disabled = this.face.busy !== null || opts.locked === true;
      input.addEventListener('input', (): void => { set(input.value); add_redraw(); });
      row.append(tag, input);
      return row;
    };
    // A web service is 80 or 443, whichever is free: chosen by the kind, never typed.
    box.append(field('PORT', draft.port, draft.kind === 'WEB' ? '80 or 443' : '1–65535', (value: string): void => { this.serviceDraft = { ...this.serviceDraft, port: value.trim() }; Object.assign(draft, { port: value.trim() }); }, { type: 'number', min: '1', max: '65535', locked: draft.kind === 'WEB' }));
    if (draft.kind === 'SSH') {
      box.append(
        field('USER', draft.user, 'ops · a Linux user, not a ChRIS account', (value: string): void => { Object.assign(draft, { user: value.trim() }); }),
        field('PUBLIC KEY', draft.key, 'ssh-ed25519 AAAA… you@host, or a .pub file on this host (~/.ssh/id_ed25519.pub)', (value: string): void => { Object.assign(draft, { key: value.trim() }); }, { wide: true }),
        el('p', 'tdc-prose ss-would-reboot', 'Public SSH opens a port to the internet for one admin user, key only, with sudo. Off by default; you can reach the machine through the network\'s bastion without it.'),
      );
    }
    add.type = 'button';
    add.addEventListener('click', (): void => {
      if (serviceDraft_why(draft, open, sshPort) !== null) return;
      this.face.hooks.voice.pill('ADD');
      const port: number = Number(draft.port);
      if (draft.kind === 'SSH') {
        let text: string = lineOption_set(line.text, '--ssh', String(port));
        text = lineOption_set(text, '--ssh-user', draft.user === '' ? 'ops' : draft.user);
        text = draft.key.startsWith('/') || draft.key.startsWith('~/')
          ? lineOption_set(lineOption_set(text, '--ssh-key', ''), '--ssh-key-file', draft.key)
          : lineOption_set(lineOption_set(text, '--ssh-key-file', ''), '--ssh-key', draft.key);
        line.text = text;
      } else {
        line.text = lineOption_set(line.text, '--open', [...open, port].sort((a: number, b: number): number => a - b).join(','));
      }
      this.serviceDraft = { kind: 'CUSTOM', port: '', user: 'ops', key: '' };
      this.face.edited = true;
      this.face.screen_draw();
    });
    add_redraw();
    box.append(add, needs);
    return box;
  }

  /** SERVICES' change against what runs, and BUILD saying it; nothing to change, nothing offered. */
  private servicesCommit_make(step: ScriptStep, line: ScriptLine, built: ScriptLine | undefined, words: string[]): HTMLElement {
    const box: HTMLElement = el('div', 'vm-change vm-services-change');
    if (words.length === 0) {
      // Nothing differs: one quiet line, never a block.
      box.classList.add('vm-change-none');
      box.append(el('span', 'tdc-prose tdc-quiet', 'nothing changes · the tenancy already opens what the line declares'));
      return box;
    }
    // One line a change, then the cost and BUILD naming them: no big words when there are several.
    const list: HTMLElement = el('div', 'vm-change-lines');
    for (const word of words) list.append(el('span', `vm-change-line${/SSH/.test(word) && !/closed/.test(word) ? ' ss-would-reboot' : ''}`, word));
    box.append(list, el('span', 'vm-change-money', 'no change in cost: a port is only a firewall rule, in the tenancy and on the machine'));
    // A READ session that cannot raise is told why there is no BUILD: a button that cannot be pressed is not drawn.
    if (built !== undefined && this.face.hold_derive(built.text) === 'held') box.append(el('p', 'tdc-prose tdc-quiet vm-commit-says', READ_HELD_SHORT));
    else if (built !== undefined) {
      // loop: vm-services-build
      const build: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-bill ss-build vm-build', `BUILD · ${words.length === 1 ? words[0] : `${words.length} changes`}`);
      build.type = 'button';
      build.disabled = this.face.busy !== null;
      build.addEventListener('click', (): void => { this.face.hooks.voice.pill('BUILD'); void this.face.declaredBuild_send(line.text, built.text, step.key); });
      box.append(build, el('span', 'tdc-prose tdc-quiet vm-commit-says', 'plans, then asks before anything opens or closes; then sets up the machine over the bastion'));
    }
    return box;
  }
}
