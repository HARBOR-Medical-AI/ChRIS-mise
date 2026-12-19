/**
 * @file A new machine on the VM controller (docs/stratus.adoc, D17 revised; a-change-is-a-loop, clause 3): NEW · SPEC, the name typed and the network chosen, the levers over a line kept across redraws and name edits (`newDraft`), its price and its one commit, BUILD. The build itself is the controller's to run. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `VmNew`: NEW · SPEC's form, its line and its commit.
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.newMachine.new_make();
 * ```
 *
 * Dependencies: the controller's face (`VmFace`).
 *
 * @module
 */
import { VM_NAME, type VmLimitsModel, type VmStatusRow } from '@fnndsc/menu';

import type { VmFace } from './face.js';
import { NEW_KEY, vmNewLine_compose } from './model.js';
import { UNNAMED, NET_DEFAULT } from './parts.js';
import { line_parse, line_render, vmSliders_build, type ScriptLine, type ScriptStep } from '../script/model.js';
import { el } from '../takeover/el.js';
import { section_make } from '../takeover/sections.js';

/**
 * A new machine on the VM controller: its name, its network and its line as the levers leave it, priced, before anything is sent.
 *
 * @example
 * ```ts
 * private readonly newMachine: VmNew = new VmNew(this.vmFace);
 * ```
 */
export class VmNew {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: VmFace) {}

  /**
   * Starts a new machine afresh: no name, on the network given, its line at the levers' floor.
   *
   * @param net - The network it starts on.
   *
   * @example
   * ```ts
   * this.newMachine.form_reset(this.vms.find((row: VmStatusRow): boolean => row.spec !== null)?.spec?.net ?? NET_DEFAULT);
   * ```
   */
  public form_reset(net: string): void {
    this.newForm = { name: '', net };
    this.newDraft = { number: 1, text: vmNewLine_compose(UNNAMED, this.newForm.net), state: null, detail: '', running: null };
  }

  /** The new machine's name and network, before it is declared. */
  public newForm: { name: string; net: string } = { name: '', net: '' };

  /** The new machine's line as the levers leave it, before anything is sent: its sizes kept across redraws and name edits. */
  public newDraft: ScriptLine = { number: 1, text: vmNewLine_compose(UNNAMED, NET_DEFAULT), state: null, detail: '', running: null };

  /**
   * SIZE for a machine not yet named: its name, its network, its levers and its price, then BUILD, its one commit; nothing is sent before it.
   *
   * @example
   * ```ts
   * [NEW_KEY]: (): HTMLElement[] => this.newMachine.new_make(),
   * ```
   */
  public new_make(): HTMLElement[] {
    const form: HTMLElement = section_make('A NEW MACHINE', 'ss-col-form', 'NOTHING IS SENT BEFORE BUILD');
    const field = (key: 'name' | 'net', label: string, placeholder: string): HTMLElement => {
      const row: HTMLElement = el('div', 'tdc-name-row');
      const tag: HTMLElement = el('label', 'tdc-pair-label', label);
      const input: HTMLInputElement = el('input', 'tdc-name-input');
      input.id = `vm-new-${key}`;
      tag.setAttribute('for', input.id);
      input.value = this.newForm[key];
      input.placeholder = placeholder;
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.addEventListener('input', (): void => { this.newForm[key] = input.value.trim(); this.newLine_redraw(); });
      row.append(tag, input);
      return row;
    };
    form.append(field('name', 'NAME', 'a hostname label, e.g. store'), field('net', 'NETWORK', NET_DEFAULT));
    if (this.face.pricing.limits === null) {
      form.append(el('p', 'tdc-prose tdc-quiet', 'reading the shape\'s limits: vm limits'));
    } else {
      const limits: VmLimitsModel = this.face.pricing.limits;
      const group: HTMLElement = el('div', 'tdc-lever-group');
      group.append(el('span', 'tdc-section-title', `SIZE · ${limits.shape}`));
      for (const spec of vmSliders_build(limits)) group.append(this.face.vmSeat.slider_make(this.newDraft, spec, limits));
      form.append(group);
    }
    // loop: vm-new-commit
    const commit: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-bill vm-new-commit', 'BUILD');
    commit.type = 'button';
    commit.addEventListener('click', (): void => { this.face.hooks.voice.pill('BUILD'); void this.face.new_build(); });
    const commands: HTMLElement = el('div', 'tdc-commands');
    commands.append(commit, el('span', 'tdc-commands-label', 'writes its script, declares it, then plans and asks before anything bills'));
    const lineBox: HTMLElement = el('div', 'ss-line ss-line-none');
    lineBox.dataset['line'] = '1';
    lineBox.append(el('span', 'ss-line-state', '—'), el('code', 'tdc-mono ss-line-text vm-new-line', this.newLine_text()));
    form.append(commands, lineBox,
      el('p', 'tdc-prose tdc-quiet ss-new-writes', `BUILD writes /scripts/mine/${this.newForm.name === '' ? '<name>' : this.newForm.name}.mise with this line and its build, declares the machine, then builds it. The plan, the cost and the question appear here before anything bills; once the data volume exists, you are asked again about the machine itself. Nothing is sent before BUILD.`));
    this.newCommit_redraw(commit);
    const side: HTMLElement = section_make('COST · AS SIZED', 'ss-col-side tdc-col-cost', 'FROM THE PRICE LIST · vm cost');
    const box: HTMLElement = el('div', 'ss-cost');
    side.append(box);
    this.face.pricing.cost_fill(box, this.newStep_get());
    return [form, side];
  }

  /**
   * The new machine's form as a seat, so the shared levers and price read it.
   *
   * @example
   * ```ts
   * if (box !== null) this.pricing.cost_fill(box, this.newMachine.newStep_get());
   * ```
   */
  public newStep_get(): ScriptStep {
    return { key: NEW_KEY, label: 'NEW · SIZE', kind: 'vm new', lines: [this.newDraft], state: null, running: null };
  }

  /**
   * The new machine's line: its name and network from the fields, its sizes from the levers.
   *
   * @example
   * ```ts
   * this.lines = lines_build(vmScript_complete(`${this.newMachine.newLine_text()}\n`, name), []);
   * ```
   */
  public newLine_text(): string {
    const parts = line_parse(this.newDraft.text);
    const options: Array<[string, string]> = parts.options.map(([word, value]): [string, string] => [word, word === '--net' ? (this.newForm.net || NET_DEFAULT) : value]);
    return line_render({ ...parts, subject: this.newForm.name || UNNAMED, options });
  }

  private newLine_redraw(): void {
    this.newDraft.text = this.newLine_text();
    const text: HTMLElement | null = this.face.parts.body.querySelector('.vm-new-line');
    if (text !== null) text.textContent = this.newDraft.text;
    const commit: HTMLButtonElement | null = this.face.parts.body.querySelector('.vm-new-commit');
    if (commit !== null) this.newCommit_redraw(commit);
    this.face.header_draw();
  }

  /**
   * Updates the new machine's BUILD button label and disabled state.
   *
   * @param commit - The BUILD button element.
   *
   * @example
   * ```ts
   * this.newMachine.newCommit_redraw(commit);
   * ```
   */
  public newCommit_redraw(commit: HTMLButtonElement): void {
    const refusal: string | null = this.newRefusal_derive();
    commit.textContent = refusal === null ? 'BUILD' : `BUILD · ${refusal}`;
    commit.disabled = refusal !== null || this.face.busy !== null;
  }

  /**
   * Derives why the new machine's BUILD button is held, or null when ready.
   *
   * @returns The refusal label, or null.
   */
  private newRefusal_derive(): string | null {
    const name: string = this.newForm.name;
    // Held until priced: BUILD bills, so the offer's price stands before it can be pressed (a-change-is-a-loop, clause 2).
    const priced: boolean = this.face.pricing.stepCost !== null && this.face.pricing.stepCost.cost !== null;
    if (name === '') return 'NAME IT';
    if (!VM_NAME.test(name)) return 'NAME MUST BE A HOSTNAME';
    if (this.face.vms.some((row: VmStatusRow): boolean => row.name === name)) return 'ALREADY IN THE TENANCY';
    if (this.newForm.net === '') return 'NETWORK';
    if (!priced) return 'PRICING';
    return null;
  }
}
