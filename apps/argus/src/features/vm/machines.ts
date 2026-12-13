/**
 * @file The door of the controller (docs/stratus.adoc, D17 revised, and the D18 amendment): TRUSTED DOMAINS, every Trusted Domain the tenancy holds as an ARGUS listing (its mount kept across draws, so its caps, widths and order are), each naming the kind it stands on (VM, OPENSHIFT, METAL with its engine: a declared host and the CUBEs found on it, read-only, `hosts.ts`), with + NEW TRUSTED DOMAIN; TYPE, the first decision of a new Trusted Domain (the operator, 2026-12-12), the types it can be as a listing over the same markup, each one entry of `DOMAIN_TYPES` so a type added later (k8s, slurm) is one more entry, and only a type this surface can make listed (k8s and slurm are not drawn: a control offers only what can be done); HOST declares this machine's Docker or Podman at a press (`host new <name> --local`) and stands greyed, opening nothing, once this machine is declared; each type's TYPE is the listing's pressable pill; and MACHINE, the facts of a machine this session can only see. Built and held by the controller; reached through its face.
 *
 * Key components:
 * `VmMachines`: TRUSTED DOMAINS as a listing, MACHINE's facts.
 * `DomainRow`, `domainRows_make`: one Trusted Domain as the listing reads it.
 * `DOMAIN_CONTROL`, `DOMAIN_GLYPHS`, `domain_opens`: its row's control, the kind's glyph, a capsule when the row opens.
 * `DomainType`, `DOMAIN_TYPES`: the types a new Trusted Domain can be, declared.
 * `hostLocal_find`, `hostLocalName_pick`, `hostLocal_declare`: HOST, this machine declared as a host.
 * `VmTypes`: TYPE as a listing, a press on a row opening that type's NEW (or, for HOST, declaring it).
 *
 * Typical usage:
 * ```ts
 * const nodes: HTMLElement[] = this.machines.machines_make();
 * ```
 *
 * Dependencies: the controller's face (`VmFace`).
 *
 * @module
 */
import type { ClusterSummary, HostSummary, VmCostRate, VmStatusRow } from '@fnndsc/menu';

import type { VmFace } from './face.js';
import { hostCubes_words, hostKind_words, hostRead_words, hostRow_title, hostState_words } from './hosts.js';
import { MACHINES_KEY, TYPE_KEY, vmCondition_derive } from './model.js';
import { indexTrack_fold } from './parts.js';
import { HOURS_PER_MONTH, money_text } from '../controller/model.js';
import { Listing } from '../roster/listing.js';
import type { ListingControl, ListingTrait } from '../roster/row.js';
import { el } from '../takeover/el.js';
import { pairs_make, section_make } from '../takeover/sections.js';

/** The kinds of foundation a Trusted Domain stands on, as the listing names them. */
export type DomainKind = 'VM' | 'OPENSHIFT' | 'METAL';

/**
 * One Trusted Domain as the listing reads it: its name, the kind it stands
 * on, and the record that kind keeps (a machine's `vm status` row, a
 * cluster's `cluster status` summary, a host's `host status` summary).
 *
 * @example
 * ```ts
 * const row: DomainRow = { kind: 'VM', name: 'store', vm: storeRow, cluster: null, host: null };
 * ```
 */
export interface DomainRow {
  /** What it stands on. */
  kind: DomainKind;
  /** Its name. */
  name: string;
  /** The machine's row, for a VM. */
  vm: VmStatusRow | null;
  /** The cluster's summary, for OpenShift. */
  cluster: ClusterSummary | null;
  /** The host's summary, for metal: read-only, found and never built here. */
  host: HostSummary | null;
}

/**
 * Each kind's glyph, from the console's Nerd Font set (the face the files
 * pane's glyphs are drawn in): a VM a server, an OpenShift cluster the
 * Kubernetes wheel, a metal host a box.
 */
export const DOMAIN_GLYPHS: Readonly<Record<DomainKind, string>> = {
  VM: '\uF233',
  OPENSHIFT: '\u{F10FE}',
  METAL: '\uF1B2',
};

/**
 * Whether a Trusted Domain's row opens anything: a machine's and a cluster's open their controller; a host's is read-only and opens nothing.
 *
 * @param row - The row.
 * @returns True for a machine or a cluster.
 *
 * @example
 * ```ts
 * if (!domain_opens(row)) return;
 * ```
 */
export function domain_opens(row: DomainRow): boolean {
  return row.host === null;
}

/**
 * The listing's control for a Trusted Domain: its kind's glyph, a capsule on a row that opens, bare on a host's, which opens nothing. The name stays plain.
 *
 * @example
 * ```ts
 * control: DOMAIN_CONTROL,
 * ```
 */
export const DOMAIN_CONTROL: ListingControl<DomainRow> = {
  width: '2.4em',
  face: 'glyph',
  text_read: (row: DomainRow): string => DOMAIN_GLYPHS[row.kind],
  row_opens: domain_opens,
};

/**
 * Every Trusted Domain as listing rows: the machines, then the clusters, then the declared hosts.
 *
 * @param vms - The machines `vm status` read.
 * @param clusters - The clusters `cluster status` read.
 * @param hosts - The hosts `host status` read.
 * @returns The rows.
 *
 * @example
 * ```ts
 * const rows: DomainRow[] = domainRows_make(this.face.vms, this.face.clusters, this.face.hosts);
 * ```
 */
export function domainRows_make(vms: ReadonlyArray<VmStatusRow>, clusters: ReadonlyArray<ClusterSummary>, hosts: ReadonlyArray<HostSummary> = []): DomainRow[] {
  return [
    ...vms.map((vm: VmStatusRow): DomainRow => ({ kind: 'VM', name: vm.name, vm, cluster: null, host: null })),
    ...clusters.map((cluster: ClusterSummary): DomainRow => ({ kind: 'OPENSHIFT', name: cluster.name, vm: null, cluster, host: null })),
    ...hosts.map((host: HostSummary): DomainRow => ({ kind: 'METAL', name: host.name, vm: null, cluster: null, host })),
  ];
}

/**
 * The controller's door: TRUSTED DOMAINS, every Trusted Domain the tenancy holds as a listing, and MACHINE, what one machine this session can only see is.
 *
 * @example
 * ```ts
 * private readonly machines: VmMachines = new VmMachines(this.vmFace);
 * ```
 */
export class VmMachines {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: VmFace) {}

  /** The Trusted Domains as an ARGUS listing; its mount stays across redraws, so its caps, widths and order do. */
  public machineListing: Listing<DomainRow> | null = null;

  private machineListingMount: HTMLElement | null = null;

  /**
   * TRUSTED DOMAINS: every Trusted Domain the tenancy holds as an ARGUS
   * listing, a row each (its name, the kind it stands on, its condition,
   * address, size, data, ChRIS, cost and read time), a press on the row
   * opening its controller; + NEW TRUSTED DOMAIN under it, which opens TYPE.
   *
   * @returns The door's section.
   *
   * @example
   * ```ts
   * [MACHINES_KEY]: (): HTMLElement[] => this.machines.machines_make(),
   * ```
   */
  public machines_make(): HTMLElement[] {
    const list: HTMLElement = el('section', 'ss-col-wide vm-machines');
    if (this.machineListingMount === null) {
      this.machineListingMount = el('section', 'vm-listing vm-machines-listing');
      this.machineListingMount.setAttribute('aria-label', 'The Trusted Domains the tenancy holds');
      this.machineListing = new Listing<DomainRow>({
        mount: this.machineListingMount,
        traits: this.machineTraits_declare(),
        key: (row: DomainRow): string => `${row.kind}:${row.name}`,
        caps: 'root',
        control: DOMAIN_CONTROL,
        activate: (row: DomainRow): void => { this.domain_open(row); },
        row: { className: (row: DomainRow): string => `vm-row vm-row-${(row.vm?.state ?? row.cluster?.condition ?? (row.host === null ? 'cluster' : 'found')).toLowerCase().replace(/\s+/g, '-')} vm-row-kind-${row.kind.toLowerCase()}`, decorate: (element: HTMLElement, row: DomainRow): void => { element.title = row.host === null ? `opens ${row.name}` : hostRow_title(row.host); } },
        empty: (): HTMLElement => el('p', 'tdc-prose tdc-quiet', 'The tenancy holds no Trusted Domain.'),
      });
    }
    list.append(this.machineListingMount);
    this.machineRows_set();
    const commands: HTMLElement = el('div', 'tdc-commands');
    const add: HTMLButtonElement = el('button', 'tdc-pill tdc-pill-plain vm-new-open', '+ NEW TRUSTED DOMAIN');
    add.type = 'button';
    add.disabled = this.face.busy !== null;
    add.addEventListener('click', (): void => { this.face.view_press(TYPE_KEY); });
    commands.append(add);
    list.append(commands);
    return [list];
  }

  /**
   * Opens a row's controller: a machine's here, a cluster's in the cluster controller; a host's row is read-only and opens nothing.
   *
   * @param row - The row pressed.
   */
  private domain_open(row: DomainRow): void {
    if (this.face.busy !== null || !domain_opens(row)) return;
    this.face.hooks.voice.pill(row.name.toUpperCase());
    if (row.vm !== null) void this.face.vm_open(row.name);
    else this.face.cluster_open(row.name);
  }

  /**
   * The Trusted Domains into the listing, its index track folded (indexTrack_fold).
   *
   * @example
   * ```ts
   * if (this.view === MACHINES_KEY) this.machines.machineRows_set();
   * ```
   */
  public machineRows_set(): void {
    const mount: HTMLElement | null = this.machineListingMount;
    this.machineListing?.rows_set([{ key: 'machines', rows: domainRows_make(this.face.vms, this.face.clusters, this.face.hosts) }], { field: 'machines' });
    if (mount !== null) indexTrack_fold(mount);
  }

  /**
   * The listing's columns: what each Trusted Domain is, read from the tenancy.
   *
   * @returns The columns.
   */
  private machineTraits_declare(): ReadonlyArray<ListingTrait<DomainRow>> {
    const size = (row: VmStatusRow): string => {
      const stands = row.stands ?? null;
      if (stands !== null) return stands.vcpu === null ? 'no machine' : `${stands.vcpu} vCPU · ${stands.memory ?? '?'} GiB · disk ${stands.disk ?? '?'} GB`;
      if (row.state === 'gone') return '—';
      if (row.spec !== null) return `${row.spec.vcpu} vCPU · ${row.spec.memory} GiB (declared)`;
      return row.found?.vcpus != null ? `${row.found.vcpus} vCPU${row.found.memoryGib != null ? ` · ${row.found.memoryGib} GiB` : ''}` : '—';
    };
    const urlHost_read = (url: string): string => url.replace(/^https?:\/\//, '').replace(/\/api\/v1\/?$/, '');
    const vmChris_read = (row: VmStatusRow): string => row.chris?.host ?? (row.chris != null ? urlHost_read(row.chris.url) : row.found?.chris != null ? urlHost_read(row.found.chris.url) : '—');
    // A cluster's ChRIS is its build's chris-deploy step, done.
    const clusterChris_read = (cluster: ClusterSummary): string => (cluster.steps.some((step): boolean => (step.name === 'chris-deploy' || /^\d+-chris-deploy$/.test(step.folder)) && step.state === 'done') ? 'DEPLOYED' : '—');
    // What it bills as it runs, read from the tenancy; nothing read, nothing said.
    const vmCost_read = (row: VmStatusRow): string => { const rate: VmCostRate | null | undefined = this.face.pricing.costRows.get(row.name)?.runs?.rate; return rate == null ? '—' : `${money_text((rate.machineHour + rate.dataHour) * HOURS_PER_MONTH, rate.currency)}/MO`; };
    const clusterCost_read = (cluster: ClusterSummary): string => (cluster.cost == null || cluster.billing === false ? '—' : `${money_text(cluster.cost.hourly * HOURS_PER_MONTH, cluster.cost.currency)}/MO`);
    const clusterState_read = (cluster: ClusterSummary): string => cluster.condition ?? cluster.lastDone ?? 'NOTHING DONE';
    // A host is read-only: found, never built or billed here, so its size, data and cost say nothing.
    const cell_pick = (vm: (row: VmStatusRow) => string, cluster: (row: ClusterSummary) => string, host: (row: HostSummary) => string = (): string => '—') => (row: DomainRow): string => (row.vm !== null ? vm(row.vm) : row.cluster !== null ? cluster(row.cluster) : row.host !== null ? host(row.host) : '—');
    return [
      { key: 'name', label: 'NAME', className: 'vm-cell-name', width: 'minmax(6em, 1fr)', cell: (row: DomainRow): string => row.name, press: { row_opens: domain_opens } },
      { key: 'kind', label: 'KIND', className: 'vm-cell-kind', width: 'minmax(5em, 7em)', cell: (row: DomainRow): string => (row.host === null ? row.kind : hostKind_words(row.host)) },
      { key: 'state', label: 'STATE', className: 'vm-cell-state', width: 'minmax(6em, 9em)', cell: cell_pick((row: VmStatusRow): string => (row.running != null ? `${row.running.what} · since ${row.running.since.slice(11, 16)}` : vmCondition_derive(row, false)), clusterState_read, hostState_words) },
      { key: 'address', label: 'ADDRESS', className: 'vm-cell-address', width: 'minmax(8em, 10em)', shed: 3, cell: cell_pick((row: VmStatusRow): string => row.address ?? '—', (cluster: ClusterSummary): string => cluster.cluster ?? '—', (host: HostSummary): string => host.address) },
      { key: 'size', label: 'SIZE', className: 'vm-cell-size', width: 'minmax(12em, 16em)', shed: 2, cell: cell_pick(size, (): string => '—') },
      { key: 'data', label: 'DATA', className: 'vm-cell-data', width: 'minmax(5em, 6em)', shed: 4, cell: cell_pick((row: VmStatusRow): string => (row.stands != null ? (row.stands.data === null ? 'none' : `${row.stands.data} GB`) : row.spec !== null ? `${row.spec.data} GB` : '—'), (): string => '—'), compare: (row: DomainRow): number => row.vm?.stands?.data ?? row.vm?.spec?.data ?? 0 },
      { key: 'chris', label: 'CHRIS', className: 'vm-cell-chris', width: 'minmax(10em, 14em)', shed: 1, cell: cell_pick(vmChris_read, clusterChris_read, hostCubes_words) },
      { key: 'cost', label: 'COST', className: 'vm-cell-cost', width: 'minmax(6em, 7em)', shed: 5, cell: cell_pick(vmCost_read, clusterCost_read) },
      { key: 'read', label: 'READ', className: 'vm-cell-read', width: 'minmax(4em, 5em)', shed: 6, cell: cell_pick((row: VmStatusRow): string => row.stands?.at.slice(11, 16) ?? '—', (cluster: ClusterSummary): string => cluster.resourcesAt?.slice(11, 16) ?? '—', hostRead_words) },
    ];
  }

  /**
   * MACHINE, for a machine this session can only see: what the tenancy says it is, and why nothing but its teardown is offered.
   *
   * @example
   * ```ts
   * [FACTS_KEY]: (): HTMLElement[] => this.machines.facts_make(),
   * ```
   */
  public facts_make(): HTMLElement[] {
    const row: VmStatusRow | null = this.face.vmRow_get();
    const facts: HTMLElement = section_make('THE MACHINE', 'ss-col-wide', row === null ? 'NOT KEPT HERE' : row.region.toUpperCase());
    if (row === null) {
      facts.append(el('p', 'tdc-prose', `The tenancy runs no machine called ${this.face.vm}.`));
      return [facts];
    }
    facts.append(this.machinePairs_make(row), el('p', 'tdc-prose', this.machineWhy_text(row)));
    return [facts];
  }

  /**
   * Formats the SIZE line for an unheld machine from what was found or declared.
   *
   * @param row - The machine row.
   * @returns The formatted size text.
   */
  private machineSize_text(row: VmStatusRow): string {
    if (row.found != null) {
      return `${row.found.shape ?? '?'}${row.found.vcpus != null ? ` · ${row.found.vcpus} vCPU` : ''}${row.found.memoryGib != null ? ` · ${row.found.memoryGib} GiB` : ''}`;
    }
    if (row.spec !== null) {
      return `${row.spec.vcpu} vCPU · ${row.spec.memory} GiB · disk ${row.spec.disk} GB · data ${row.spec.data} GB`;
    }
    return '—';
  }

  /**
   * Builds the key-value pairs table for an unheld machine on MACHINE.
   *
   * @param row - The machine row.
   * @returns The pairs element.
   */
  private machinePairs_make(row: VmStatusRow): HTMLElement {
    const chris: string = row.found?.chris != null
      ? `${row.found.chris.url} (as its instance's tag says)`
      : row.chris != null ? row.chris.url : 'not said on the machine';
    return pairs_make([
      ['DOING', row.state === 'found' ? (row.found?.state ?? '?') : row.state],
      ['SIZE', this.machineSize_text(row)],
      ['ADDRESS', `${row.address ?? '—'}${row.inside != null ? ` · inside ${row.inside}` : ''}`],
      ['INSTANCE', row.found?.instanceId ?? row.instance ?? '—'],
      ['CHRIS', chris],
    ]);
  }

  /**
   * Explains why only TEARDOWN is offered for a found or keyless machine.
   *
   * @param row - The machine row.
   * @returns The explanation text.
   */
  private machineWhy_text(row: VmStatusRow): string {
    if (row.state === 'found') {
      return row.found?.tagged === true
        ? 'found: built by stratus, and its stacks did not read into this host. TEARDOWN removes it.'
        : 'Made outside stratus: seen here, changed in the cloud\'s own console. TEARDOWN removes it.';
    }
    return 'Read from the tenancy, which keeps no SSH key for it (built before stratus kept keys there): vm build, on the host that holds the key, keeps it. Its size, build and ChRIS need that key; TEARDOWN removes it.';
  }
}

/** What a type's row opens through: a new machine here, a new cluster in the cluster controller, or this machine declared as a host and the hosts read again. */
export type DomainTypeFace = Pick<VmFace, 'vmNew_open' | 'clusterNew_open' | 'hosts' | 'hosts_read' | 'line_send' | 'view_press'>;

/**
 * One type a new Trusted Domain can be: the kind it stands on, its name on
 * the row, what it is in one plain line, what runs ChRIS on it, and what a
 * press on its row opens.
 *
 * @example
 * ```ts
 * const vm: DomainType = { kind: 'VM', label: 'VM', what: 'One cloud machine.', runtime: 'Compose', seat_open(face: DomainTypeFace): void { face.vmNew_open(); } };
 * ```
 */
export interface DomainType {
  /** The kind it stands on, as TRUSTED DOMAINS names it. */
  kind: DomainKind;
  /** Its name on the row. */
  label: string;
  /** What it is, in one plain line. */
  what: string;
  /** What runs ChRIS on it. */
  runtime: string;
  /** Why its row opens nothing, read from the hosts declared here (`declared as local`); absent, or null, it opens. */
  held_read?(hosts: ReadonlyArray<HostSummary>): string | null;
  /** Opens its NEW, or makes it at once. */
  seat_open(face: DomainTypeFace): void;
}

/**
 * The host declared as this machine, if one is: the hosts `host status` read, reached locally.
 *
 * @param hosts - The hosts declared here.
 * @returns The local host, or null.
 *
 * @example
 * ```ts
 * const local: HostSummary | null = hostLocal_find(face.hosts);
 * ```
 */
export function hostLocal_find(hosts: ReadonlyArray<HostSummary>): HostSummary | null {
  return hosts.find((host: HostSummary): boolean => host.reach === 'local') ?? null;
}

/**
 * Why HOST opens nothing: this machine is declared already, and as what.
 *
 * @param hosts - The hosts declared here.
 * @returns `declared as <name>`, or null when this machine is not declared.
 */
function hostLocalHeld_read(hosts: ReadonlyArray<HostSummary>): string | null {
  const local: HostSummary | null = hostLocal_find(hosts);
  return local === null ? null : `declared as ${local.name}`;
}

/**
 * The name HOST declares this machine as: `local`, or `local-2` and on when a host of that name is declared (reached over ssh), so a press never redeclares another host.
 *
 * @param hosts - The hosts declared here.
 * @returns The name, within `host new`'s `^[a-z][a-z0-9-]{0,31}$`.
 *
 * @example
 * ```ts
 * hostLocalName_pick([]); // 'local'
 * ```
 */
export function hostLocalName_pick(hosts: ReadonlyArray<HostSummary>): string {
  const taken: Set<string> = new Set(hosts.map((host: HostSummary): string => host.name));
  let name: string = 'local';
  for (let count: number = 2; taken.has(name); count++) name = `local-${String(count)}`;
  return name;
}

/**
 * HOST pressed: this machine declared with `host new <name> --local`, run through the console as every seat's line is; the hosts read again, and on a declaration done, TRUSTED DOMAINS, where the host and the CUBEs found on it list.
 *
 * @param face - The controller's lines, hosts and seats.
 * @returns When the hosts are read again.
 *
 * @example
 * ```ts
 * void hostLocal_declare(face);
 * ```
 */
export async function hostLocal_declare(face: DomainTypeFace): Promise<void> {
  const done: boolean = await face.line_send(`host new ${hostLocalName_pick(face.hosts)} --local`, null);
  await face.hosts_read();
  if (done) face.view_press(MACHINES_KEY);
}

/** The types a new Trusted Domain can be, in the order TYPE lists them. Only what can be made here is here: built (VM, OPENSHIFT), or declared at a press (HOST). */
export const DOMAIN_TYPES: ReadonlyArray<DomainType> = [
  {
    kind: 'VM',
    label: 'VM',
    what: 'One cloud machine, sized and built here, with ChRIS and its services on it.',
    runtime: 'Compose',
    seat_open(face: DomainTypeFace): void { face.vmNew_open(); },
  },
  {
    kind: 'OPENSHIFT',
    label: 'OPENSHIFT',
    what: 'An OpenShift cluster sized in the tenancy, ChRIS deployed onto it.',
    runtime: 'Kubernetes',
    seat_open(face: DomainTypeFace): void { face.clusterNew_open(); },
  },
  {
    kind: 'METAL',
    label: 'HOST',
    what: 'This machine\'s Docker or Podman; the CUBEs already running on it list as found.',
    runtime: 'Docker / Podman',
    held_read(hosts: ReadonlyArray<HostSummary>): string | null { return hostLocalHeld_read(hosts); },
    seat_open(face: DomainTypeFace): void { void hostLocal_declare(face); },
  },
];

/**
 * A type's key in the listing: its kind.
 *
 * @param type - The type.
 * @returns Its key.
 */
function typeKey_read(type: DomainType): string {
  return type.kind;
}

/**
 * A type's name on its row.
 *
 * @param type - The type.
 * @returns Its label.
 */
function typeLabel_read(type: DomainType): string {
  return type.label;
}

/**
 * What runs ChRIS on a type.
 *
 * @param type - The type.
 * @returns Its runtime.
 */
function typeRuntime_read(type: DomainType): string {
  return type.runtime;
}

/**
 * READING: what the controller shows while `vm status` reads the tenancy. A
 * transient in the note's markup with nothing to press, so a slow tenancy is
 * never a page that looks finished (the operator, 2026-12-12).
 *
 * @returns The one pane.
 *
 * @example
 * ```ts
 * [READING_KEY]: readingTransient_make,
 * ```
 */
export function readingTransient_make(): HTMLElement[] {
  const pane: HTMLElement = el('section', 'ss-col-wide vm-machines vm-reading');
  const note: HTMLElement = el('div', 'tdc-note');
  note.setAttribute('role', 'status');
  note.setAttribute('aria-live', 'polite');
  note.append(
    el('span', 'tdc-note-title tdc-reading', 'READING THE TENANCY'),
    el('span', 'tdc-prose tdc-quiet', 'vm status, cluster status and host status: the machines, clusters and hosts this host keeps. The Trusted Domains show when they answer.'),
  );
  pane.append(note);
  return [pane];
}

/**
 * What the listing says with no type to list.
 *
 * @returns The line.
 */
function typesNone_make(): HTMLElement {
  return el('p', 'tdc-prose tdc-quiet', 'No type of Trusted Domain can be built here.');
}

/**
 * TYPE: the types a new Trusted Domain can be, as an ARGUS listing in the door's markup.
 *
 * @example
 * ```ts
 * private readonly types: VmTypes = new VmTypes(this.vmFace);
 * ```
 */
export class VmTypes {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: VmFace) {}

  /** The types as an ARGUS listing; its mount stays across redraws, so its caps and widths do. */
  public typeListing: Listing<DomainType> | null = null;

  private typeListingMount: HTMLElement | null = null;

  /**
   * TYPE: a row per type a new Trusted Domain can be, its TYPE a pill, a press on the row opening that type's NEW; HOST, once this machine is declared, greyed and opening nothing.
   *
   * @returns The seat's section.
   *
   * @example
   * ```ts
   * [TYPE_KEY]: (): HTMLElement[] => this.types.types_make(),
   * ```
   */
  public types_make(): HTMLElement[] {
    const list: HTMLElement = el('section', 'ss-col-wide vm-machines vm-types');
    if (this.typeListingMount === null) {
      this.typeListingMount = el('section', 'vm-listing vm-types-listing');
      this.typeListingMount.setAttribute('aria-label', 'The types a new Trusted Domain can be');
      this.typeListing = new Listing<DomainType>({
        mount: this.typeListingMount,
        traits: this.typeTraits_declare(),
        key: typeKey_read,
        caps: 'root',
        activate: this.type_open.bind(this),
        activatable: this.type_opens.bind(this),
        row: { className: this.typeRow_class.bind(this), decorate: this.typeRow_decorate.bind(this) },
        empty: typesNone_make,
      });
    }
    list.append(this.typeListingMount);
    this.typeListing?.rows_set([{ key: 'types', rows: [...DOMAIN_TYPES] }], { field: 'types' });
    indexTrack_fold(this.typeListingMount);
    return [list];
  }

  /**
   * Opens a type's NEW; nothing while a line runs.
   *
   * @param type - The row pressed.
   */
  private type_open(type: DomainType): void {
    if (this.face.busy !== null || !this.type_opens(type)) return;
    this.face.hooks.voice.pill(type.label);
    type.seat_open(this.face);
  }

  /**
   * Why a type's row opens nothing, as the hosts read now say: HOST once this machine is declared.
   *
   * @param type - The type.
   * @returns The why, or null when the row opens.
   */
  private typeHeld_read(type: DomainType): string | null {
    return type.held_read?.(this.face.hosts) ?? null;
  }

  /**
   * What a type is, in one plain line; on a held row, why it opens nothing.
   *
   * @param type - The type.
   * @returns Its line.
   */
  private typeWhat_read(type: DomainType): string {
    return this.typeHeld_read(type) ?? type.what;
  }

  /**
   * Whether a type's row opens: its pill, a press on the row.
   *
   * @param type - The type.
   * @returns True unless the type is held.
   */
  private type_opens(type: DomainType): boolean {
    return this.typeHeld_read(type) === null;
  }

  /**
   * A type's row classes, in the door's markup: a held row greyed, as a profile not offered is.
   *
   * @param type - The type.
   * @returns The classes.
   */
  private typeRow_class(type: DomainType): string {
    return `vm-row vm-row-type vm-row-kind-${type.kind.toLowerCase()}${this.type_opens(type) ? '' : ' vm-row-unoffered'}`;
  }

  /**
   * A type's row title: what a press makes, or why it makes nothing.
   *
   * @param element - The row.
   * @param type - The type.
   */
  private typeRow_decorate(element: HTMLElement, type: DomainType): void {
    const held: string | null = this.typeHeld_read(type);
    element.title = held === null ? `a new ${type.label} Trusted Domain` : `this machine is ${held}`;
  }

  /**
   * The listing's columns: the type (a pill on a row that opens), what it is (or, on a held row, why it opens nothing), what runs ChRIS on it.
   *
   * @returns The columns.
   */
  private typeTraits_declare(): ReadonlyArray<ListingTrait<DomainType>> {
    const type_opens: (type: DomainType) => boolean = this.type_opens.bind(this);
    return [
      { key: 'type', label: 'TYPE', className: 'vm-cell-name', width: 'minmax(7em, 9em)', cell: typeLabel_read, press: { row_opens(type: DomainType): boolean { return type_opens(type); } } },
      { key: 'what', label: 'WHAT IT IS', className: 'vm-cell-what', width: 'minmax(16em, 1fr)', cell: this.typeWhat_read.bind(this) },
      { key: 'runs', label: 'RUNS', className: 'vm-cell-runs', width: 'minmax(7em, 9em)', shed: 1, cell: typeRuntime_read },
    ];
  }
}
