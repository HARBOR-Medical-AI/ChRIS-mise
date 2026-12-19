/**
 * @file The network seats of the script screen (docs/stratus.adoc, D17): NET NEW's form and DECLARE/BUILD, NET BUILD's RUN, and beside each what stands of the network as `net status` read it from the tenancy. It owns that reading (`nets`), forgotten whenever the screen reads its standing again. Built and held by the screen; reached through its face.
 *
 * Key components:
 * `NetSeat`: NET NEW's and NET BUILD's bodies, the network's side column, `nets`.
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.netSeat.netNew_make(step);
 * ```
 *
 * Dependencies: the screen's face (`ScriptFace`), `net status`.
 *
 * @module
 */
import { netStatusModelSchema, STRATUS_NET_STATUS_MODEL_KIND, type NetStatusRow, type VmStatusRow } from '@fnndsc/menu';

import type { ScriptFace } from './face.js';
import type { QuietAnswer } from './hooks.js';
import { line_parse, lineOption_get, stepBuildLine_get, type ScriptLine, type ScriptStep } from './model.js';
import { answerModel_extract } from '../../calypso/answerModel.js';
import { el } from '../takeover/el.js';
import { section_make, pairs_make } from '../takeover/sections.js';

/**
 * How a network's CIDR reads in the side column against what stands in the tenancy.
 *
 * @param row - The network status row.
 * @returns The CIDR text.
 */
function netCidr_text(row: NetStatusRow): string {
  const stands = row.stands ?? null;
  const runs: string | null = stands !== null ? stands.cidr : row.builtCidr;
  const how: string = stands !== null ? 'read from the VCN in the tenancy' : 'as built, from this host\'s record';
  const declared: string = row.cidr !== null ? ` · ${row.cidr} declared` : '';
  if (stands !== null && stands.cidr === null) return `no VCN for it in the tenancy${declared}`;
  // Torn down, nothing of it stands: the range it was built with is history, not what stands.
  if (row.state === 'gone') {
    const builtWith: string = row.builtCidr !== null ? ` (was built with ${row.builtCidr})` : '';
    return `none: torn down${builtWith}${declared}`;
  }
  if (runs === null) return row.cidr ?? '—';
  return row.cidr === null || row.cidr === runs ? `${runs} (${how})` : `${runs} (${how})${declared}`;
}

/**
 * The `THIS LINE` row when the step's `--cidr` differs from what stands or is declared.
 *
 * @param step - The network step.
 * @param row - The network status row.
 * @returns Zero or one `[label, detail]` pair.
 */
function netLineChange_rows(step: ScriptStep, row: NetStatusRow): Array<[string, string]> {
  const asked: string | null = lineOption_get(step.lines[0]?.text ?? '', '--cidr');
  const against: string | null = row.stands?.cidr ?? (row.state === 'built' ? row.builtCidr : row.cidr);
  if (asked === null || against === null || asked === against) return [];
  const effect: string = row.state === 'built'
    ? ': replaces the VCN and subnet and every machine on them (refused unless --allow-alter)'
    : ': declares the new range; nothing is built yet';
  return [['THIS LINE', `${against} → ${asked}${effect}`]];
}

/**
 * The key-value pairs describing a network that exists in the tenancy or host records.
 *
 * @param step - The network step.
 * @param row - The network status row.
 * @returns The pairs element.
 */
function netStanding_pairs(step: ScriptStep, row: NetStatusRow): HTMLElement {
  const stack: string = row.stack === null ? 'none found in the tenancy' : `${row.stack.state.toUpperCase()} · ${row.stack.id}`;
  const bastion: string = row.bastion === null ? '—' : `${row.bastion}${row.admits !== null ? ` · admits ${row.admits}` : ''}`;
  return pairs_make([
    ['STATE', row.state.toUpperCase()],
    ['CIDR', netCidr_text(row)],
    ...netLineChange_rows(step, row),
    ['STACK', stack],
    ['BASTION', bastion],
  ]);
}

/**
 * The script screen's network seats: NET NEW and NET BUILD, and what stands of each network beside its line.
 *
 * @example
 * ```ts
 * protected readonly netSeat: NetSeat = new NetSeat(this.face);
 * ```
 */
export class NetSeat {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: ScriptFace) {}

  /**
   * Forgets what stands of every network: read again when a seat draws it, after any line (the line may have changed it).
   *
   * @example
   * ```ts
   * this.netSeat.nets_forget();
   * ```
   */
  public nets_forget(): void {
    this.nets.clear();
  }

  /** What stands of each network, by name, as `net status` answered it with when it read the tenancy (null while asked). */
  public readonly nets: Map<string, { row: NetStatusRow | null; read: string | null } | null> = new Map();

  /**
   * Builds the TEARDOWN pill and its explanation when a `net new` step also holds its `net build` line.
   *
   * @param step - The `net new` step.
   * @param name - The network name.
   * @returns The extra elements to place beside BUILD.
   */
  private netTeardown_extra(step: ScriptStep, name: string): HTMLElement[] {
    // loop: ss-net-teardown
    const teardown: HTMLButtonElement = this.face.rows.linePill_make('TEARDOWN', `net teardown ${name}`, step.key, 'destroy');
    teardown.title = `runs: net teardown ${name} (refused while anything stands on it)`;
    const row: NetStatusRow | null = this.nets.get(name)?.row ?? null;
    const standing: string[] = [...this.face.vmSeat.vmsSeen.values()]
      .filter((vm: VmStatusRow): boolean => vm.spec?.net === name && vm.state !== 'gone')
      .map((vm: VmStatusRow): string => vm.name);
    const unbuilt: boolean = this.nets.has(name) && (row === null || (row.state !== 'built' && row.stack === null));
    const standClause: string = `${standing.join(', ')} still use${standing.length === 1 ? 's' : ''} it: run TEARDOWN · ALL on ${standing.length === 1 ? 'its' : 'their'} VM NEW seat first`;
    if (unbuilt) {
      teardown.disabled = true;
      teardown.textContent = 'TEARDOWN · NOTHING BUILT';
      teardown.title = 'this network is not built; there is nothing to tear down';
    } else if (standing.length > 0) {
      teardown.disabled = true;
      teardown.textContent = 'TEARDOWN · REFUSED';
      teardown.title = standClause;
    }
    const why: string = standing.length > 0
      ? `Refused while ${standing.join(', ')} still use${standing.length === 1 ? 's' : ''} it: run TEARDOWN · ALL on ${standing.length === 1 ? 'its' : 'their'} VM NEW seat first. `
      : '';
    return [
      el('span', 'tdc-flex'),
      teardown,
      el('span', 'tdc-prose tdc-quiet ss-teardown-says', `${why}TEARDOWN removes the gateway, subnet and bastion, then the compartment, and asks you to type the name to confirm. A network costs nothing.`),
    ];
  }

  public netNew_make(step: ScriptStep): HTMLElement[] {
    const line: ScriptLine = step.lines[0] as ScriptLine;
    const built: ScriptLine | undefined = stepBuildLine_get(step);
    const parts = line_parse(line.text);
    const name: string = parts.subject ?? '';
    const extra: HTMLElement[] = built === undefined ? [] : this.netTeardown_extra(step, name);
    return [
      this.face.rows.lineBoxNumbered_make(line),
      ...(built === undefined ? [] : [this.face.rows.lineBoxNumbered_make(built)]),
      // loop: ss-net-declare, ss-net-build
      this.face.rows.declareRow_make(step, line, built, extra),
      pairs_make([['NETWORK', name || '—'], ['ON OCI', 'a compartment of that name, its VCN, subnet, gateway, route and bastion']]),
      this.face.edits.optionField_make(line, '--cidr', 'CIDR', '10.20.0.0/16'),
      el('p', 'tdc-prose tdc-quiet', built === undefined
        ? 'DECLARE records the network; nothing is built. Running it again with the same values changes nothing.'
        : 'DECLARE records the network and builds nothing. BUILD records it and builds it: it shows the plan and asks before applying; building again does nothing. The bastion admits only this host\'s address.'),
    ];
  }

  public netBuild_make(step: ScriptStep): HTMLElement[] {
    const line: ScriptLine = step.lines[0] as ScriptLine;
    const name: string = line_parse(line.text).subject ?? '';
    // loop: ss-net-teardown
    const teardown: HTMLButtonElement = this.face.rows.linePill_make('TEARDOWN', `net teardown ${name}`, step.key, 'destroy');
    teardown.title = `runs: net teardown ${name} (refused while anything stands on it)`;
    return [
      this.face.rows.lineBoxNumbered_make(line),
      // loop: ss-net-build
      this.face.rows.runRow_make(step, line, 'bill', [el('span', 'tdc-flex'), teardown]),
      pairs_make([['NETWORK', name], ['BUILDS', 'the compartment, VCN, subnet, gateway, route, security list and bastion; asks before applying']]),
      el('p', 'tdc-prose tdc-quiet', 'A build shows its plan and asks first; building again does nothing. The bastion admits only this host\'s address.'),
    ];
  }

  /**
   * What stands of a network beside its lines (a-change-is-a-loop, clauses
   * 1 and 2): its state, the CIDR declared against the one its last build
   * made, its stack as the tenancy answers it, its bastion and the address it
   * admits, with when the tenancy was read; the line's own standing said under it.
   *
   * @param step - The seat.
   * @param net - The network.
   * @returns The side column.
   *
   * @example
   * ```ts
   * : step.kind === 'net new' || step.kind === 'net build' ? this.netSeat.netSide_make(step, vm)
   * ```
   */
  public netSide_make(step: ScriptStep, net: string): HTMLElement {
    if (!this.nets.has(net)) this.net_ask(net);
    const read = this.nets.get(net) ?? null;
    const aside: string = read?.read == null ? 'NOT READ' : `READ FROM THE TENANCY ${read.read.slice(11, 16)} UTC`;
    const side: HTMLElement = section_make('THE NETWORK · AS IT STANDS', 'ss-col-side', aside);
    const row: NetStatusRow | null = read?.row ?? null;
    if (read === null) {
      side.append(el('p', 'tdc-prose tdc-quiet', 'reading the network: net status'));
    } else if (row === null) {
      const absentText: string = read.read == null
        ? 'The tenancy was not checked, and this host has no record of a network by that name, so whether it exists is unknown.'
        : 'No network by that name exists on this host or in the tenancy.';
      side.append(el('p', 'tdc-prose', absentText));
    } else {
      side.append(netStanding_pairs(step, row));
    }
    const said: string = step.lines.map((line: ScriptLine): string => line.detail).filter((detail: string): boolean => detail !== '').join('; ');
    if (said !== '') side.append(pairs_make([['DETAIL', said]]));
    const running: HTMLElement | null = this.face.runningNote_make(step);
    if (running !== null) side.append(running);
    // An edit not saved is said here as on any seat, with SAVE.
    side.append(this.face.edits.editedSlot_make());
    return side;
  }

  /**
   * Asks what stands of a network, once per name until a line runs.
   *
   * @param net - The network.
   */
  private net_ask(net: string): void {
    this.nets.set(net, null);
    // Every network, so one this host and the tenancy hold nothing of is read as absent (with when), never as unread.
    void this.face.hooks.ask('net status').then((answer: QuietAnswer): void => {
      const model = answerModel_extract(answer, STRATUS_NET_STATUS_MODEL_KIND, (data: unknown) => netStatusModelSchema.safeParse(data));
      this.nets.set(net, { row: model?.nets.find((one: NetStatusRow): boolean => one.name === net) ?? null, read: model?.read ?? null });
      this.face.screen_draw();
    }, (): void => { this.nets.set(net, { row: null, read: null }); });
  }
}
