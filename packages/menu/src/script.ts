/**
 * @file The script screen's models (docs/stratus.adoc, D17): what `play
 * --status`, `vm limits` and `vm cost` answer beneath their rendered text, so
 * a surface lays a script out as its rail, scales its sliders to what the
 * cloud sells and prices a step as its levers move. The page never reads
 * stratus's records: it asks these lines, as chell does.
 *
 * @module
 */
import { z } from 'zod';

import { line_commands, options_bind, type BoundOptions, type OptionShape } from './lineGrammar.js';
import { foundCubeSchema, type ClusterCondition } from './substrate.js';

/** The model kind `play --status` carries. */
export const MANIFEST_STATUS_MODEL_KIND = 'manifest.status' as const;

/** A line whose question the operator answered no: it made nothing past the question, and a play stops there quietly, as a choice, not a refusal. */
export const LINE_DECLINED_MODEL_KIND = 'line.declined' as const;

/** The four states a line stands in, read from what the backend keeps. */
export const LINE_STATES = ['not yet', 'ready', 'done', 'changed'] as const;

/** One line's standing, as `play --status` reads it. */
export const lineStandingSchema = z.object({
  /** The line's number in the script, from one. */
  number: z.number(),
  /** The line as it would run, its references filled. */
  text: z.string(),
  /** Its state; null when no verb reads it. */
  state: z.enum(LINE_STATES).nullable(),
  detail: z.string(),
  /** The task running this line now, as it is mounted (`/proc/steps/<id>`); absent when none does. */
  running: z.string().optional(),
  /** For a line that makes an account: whether its password is saved beforehand, or will be asked when the line runs. Absent when a file gives it, or no account is made. */
  password: z.enum(['saved', 'asked']).optional(),
});

/** What `play --status` answers: the manifest's name and a row per line. */
export const manifestStatusModelSchema = z.object({
  manifest: z.string(),
  lines: z.array(lineStandingSchema),
});

/** The model kind `vm limits` carries. */
export const STRATUS_VM_LIMITS_MODEL_KIND = 'stratus.vm.limits' as const;

/** A range a slider takes: from the least to the most. */
export const limitRangeSchema = z.object({ min: z.number(), max: z.number() });

/** What `vm limits` answers: what the shape sells, in the spec's words. */
export const vmLimitsModelSchema = z.object({
  /** The shape (`VM.Standard.E5.Flex`) and its family (`E5`). */
  shape: z.string(),
  family: z.string(),
  /** vCPUs: the ends, in steps of the cloud's core unit. */
  vcpu: limitRangeSchema.extend({ step: z.number() }),
  /** Memory in GiB: the shape's range, and per vCPU when the cloud bounds it. */
  memory: limitRangeSchema.extend({ perVcpu: limitRangeSchema.nullable() }),
  /** The boot disk and the data volume, in GB. */
  disk: limitRangeSchema,
  data: limitRangeSchema,
});

/** The model kind `vm cost` carries. */
export const STRATUS_VM_COST_MODEL_KIND = 'stratus.vm.cost' as const;
/** `net status`: each network, what is declared of it and what stands, its stack's state read from the tenancy. */
export const STRATUS_NET_STATUS_MODEL_KIND = 'stratus.net.status' as const;
/** `chris status`: each deployed ChRIS, its deploy's record and what runs of it, read from it. */
export const STRATUS_CHRIS_STATUS_MODEL_KIND = 'stratus.chris.status' as const;
/** `chris deploy --plan`: what a deploy would change and restart, read without acting. */
export const STRATUS_CHRIS_PLAN_MODEL_KIND = 'stratus.chris.plan' as const;

/** A VM's spec, as `vm new` declares it. */
export const vmSpecModelSchema = z.object({
  net: z.string(),
  open: z.array(z.number()),
  vcpu: z.number(),
  memory: z.number(),
  disk: z.number(),
  data: z.number(),
  dataBackup: z.enum(['daily', 'none']),
  os: z.string(),
  /** Public SSH for an administrative Linux user (not a ChRIS account): its port, the user, the user's public key, whether it is open; absent when never declared and from an older daemon. */
  ssh: z.object({ port: z.number(), user: z.string(), key: z.string(), on: z.boolean() }).optional(),
});

/** A machine's size as a ChRIS profile needs it: vCPUs, GiB of memory, GB of data. */
export interface ChrisProfileFloor { readonly vcpu: number; readonly memory: number; readonly data: number }

/** A ChRIS profile as a screen lists it: its name, what it puts up in plain words, the least a machine has for it, and whether it can be deployed. */
export interface ChrisProfileOffer {
  readonly name: string;
  /** What it puts up, in plain words. */
  readonly summary: string;
  /** The least a machine has, or null while it is not set. */
  readonly floor: ChrisProfileFloor | null;
  /** Whether the engine deploys it on a machine; one that is not is listed there and never offered. */
  readonly built: boolean;
  /** Whether the engine deploys it on a cluster. */
  readonly onCluster: boolean;
  /** Whether it puts up the PACS side, whose Orthanc keeps studies. */
  readonly pacs: boolean;
}

/** A disk of Orthanc's own for its studies, in GiB: the least and the most a block volume has on the cloud, and what a screen starts at. */
export const STUDIES_GIB = { least: 50, start: 100, most: 32_768 } as const;

/** The profiles, one source for the engine that deploys them and the screens that list them. */
export const CHRIS_PROFILE_OFFERS: ReadonlyArray<ChrisProfileOffer> = [
  { name: 'minimal', summary: 'CUBE, workers, Postgres, Dragonfly, NATS, pfcon, Caddy', floor: { vcpu: 2, memory: 4, data: 50 }, built: true, onCluster: true, pacs: false },
  { name: 'complete', summary: 'minimal + Orthanc, pfdcm, oxidicom (the PACS side)', floor: null, built: false, onCluster: true, pacs: true },
];

/** What one berth may use: CPUs and GiB of memory. */
export interface BerthLimits {
  /** CPUs. */
  readonly cpus: number;
  /** Memory, in GiB. */
  readonly memoryGib: number;
}

/** What one berth may use when a deploy names none: one CPU, 2 GiB. */
export const BERTH_LIMITS_DEFAULT: BerthLimits = { cpus: 1, memoryGib: 2 };

/** The host berths run on, as its engine or its record reports it. */
export interface HostSize {
  /** CPUs. */
  readonly cpus: number;
  /** Memory, in GiB. */
  readonly memoryGib: number;
}

/** What decides how many berths a host holds: the limits per berth, and the number a policy names when it names one. */
export interface BerthCapacityRule {
  /** What one berth may use. */
  readonly limits: BerthLimits;
  /** The berths the host holds, when the policy says; null: as many as the host holds. */
  readonly holds: number | null;
}

/** The floor of the profile a ChRIS runs when none is named or the name is not listed: the minimal profile's. */
const CHRIS_PROFILE_FLOOR_DEFAULT: ChrisProfileFloor = { vcpu: 2, memory: 4, data: 50 };

/**
 * The floor of the ChRIS profile a host runs: what CUBE takes before any berth.
 *
 * @param profile - The profile's name.
 * @returns Its floor; the minimal profile's when the profile is unknown or has none set.
 *
 * @example
 * ```ts
 * profileFloor_get('minimal'); // { vcpu: 2, memory: 4, data: 50 }
 * ```
 */
export function profileFloor_get(profile: string = 'minimal'): ChrisProfileFloor {
  const floor: ChrisProfileFloor | null | undefined = CHRIS_PROFILE_OFFERS.find((offer): boolean => offer.name === profile)?.floor;
  return floor ?? CHRIS_PROFILE_FLOOR_DEFAULT;
}

/**
 * How many berths a host holds: the memory left of it above the profile's
 * floor, divided by one berth's memory; a policy's own number when it names a
 * smaller one. Memory alone decides: a berth's CPU is a cap on CPUs it shares
 * with CUBE, not a reservation, so it does not count.
 *
 * @param host - The host's size.
 * @param floor - The profile's floor.
 * @param rule - The limits per berth and the policy's own number.
 * @returns The berths it holds, never less than none.
 *
 * @example
 * ```ts
 * berthCapacity_derive({ cpus: 4, memoryGib: 8 }, profileFloor_get(), { limits: { cpus: 1, memoryGib: 2 }, holds: null }); // 2
 * ```
 */
export function berthCapacity_derive(host: HostSize, floor: ChrisProfileFloor, rule: BerthCapacityRule): number {
  const fits: number = Math.max(0, Math.floor((host.memoryGib - floor.memory) / rule.limits.memoryGib));
  return rule.holds === null ? fits : Math.min(fits, rule.holds);
}

/** The model kind `vm status` carries. */
export const STRATUS_VM_STATUS_MODEL_KIND = 'stratus.vm.status' as const;

/** The event a VM's teardown sends as each step begins and ends: its row, as `vm status` reads it. */
export const STRATUS_VM_STATE_EVENT = 'stratus.vm.state' as const;

/** The event a VM's build sends as each of its steps begins and ends, so a surface draws the run from what happened, never from what was printed. */
export const STRATUS_VM_STEP_EVENT = 'stratus.vm.step' as const;

/** The steps of a VM's build that run as tasks, in the order it takes them. */
export const VM_BUILD_STEPS = ['plan-data', 'plan-machine', 'apply-data', 'apply-machine', 'grow', 'host'] as const;

/** One step of a VM's build, begun or ended. */
export const vmStepEventSchema = z.object({
  /** The VM being built. */
  vm: z.string(),
  /** The step. */
  step: z.enum(VM_BUILD_STEPS),
  /** Begun; or ended, done or failed. */
  state: z.enum(['begun', 'done', 'failed']),
  /** What the step has to say once it is done (a plan's counts), in the engine's words, for showing. */
  said: z.string().optional(),
});

/** One step of a VM's build, begun or ended. */
export type VmStepEvent = z.infer<typeof vmStepEventSchema>;

/**
 * What a stratus question is for. A surface that answers a question for the
 * operator (a password already typed into its own row, a restart it already
 * asked about) knows which question it is by this, never by its wording.
 */
export const STRATUS_PROMPT_PURPOSES = {
  /** `vm build`: go on to the apply, with its cost. Subject: `vm`. */
  vmBuild: 'stratus.vm.build',
  /** `vm build` of what the host sets on a machine that stands (its firewall, public SSH): nothing bills. Subject: `vm`. */
  vmBuildHost: 'stratus.vm.build.host',
  /** `chris deploy`: deploy as planned. Subject: `vm`; on a cluster, `chris` and `cluster`. */
  chrisDeploy: 'stratus.chris.deploy',
  /** `chris passwd`: an account's new password, and the same again. Subject: `vm`, `account`. */
  chrisPasswordNew: 'stratus.chris.password.new',
  /** `chris passwd` for the admin: CUBE restarts to take it. Subject: `vm`, `account`. */
  chrisPasswordRestart: 'stratus.chris.password.restart',
  /** `chris user rm`: an account deleted from CUBE, and what it owns with it. Subject: `chris`, `account`. */
  chrisUserRemove: 'stratus.chris.user.remove',
  /** `vm teardown --all`: the VM whole, its data with it; its name typed back. Subject: `vm`. */
  vmTeardown: 'stratus.vm.teardown',
  /** `vm teardown`: the machine and boot disk, its data kept. Subject: `vm`. */
  vmTeardownMachine: 'stratus.vm.teardown.machine',
  /** `net build`: apply the network's plan (nothing a network is made of bills). Subject: `network`. */
  netBuild: 'stratus.net.build',
  /** `net teardown`: the network removed; its name typed back. Subject: `network`. */
  netTeardown: 'stratus.net.teardown',
  /** `cluster build`, first: make the free things a build makes before anything bills. Subject: `cluster`. */
  clusterBuildPrepare: 'stratus.cluster.build.prepare',
  /** `cluster build`, again: resume a build whose billing was accepted, what stands billing on. Subject: `cluster`. */
  clusterBuildResume: 'stratus.cluster.build.resume',
  /** `cluster build`, at the first step that bills: billing starts. Subject: `cluster`. */
  clusterBuildBill: 'stratus.cluster.build.bill',
  /** `cluster build` at its `workers` step, or `cluster grow`: day-2 workers added, each billing. Subject: `cluster`. */
  clusterWorkersBill: 'stratus.cluster.workers.bill',
  /** `cluster teardown`: what the cluster built destroyed; its name typed back. Subject: `cluster`. */
  clusterTeardown: 'stratus.cluster.teardown',
} as const;

/** A purpose a stratus question names. */
export type StratusPromptPurpose = typeof STRATUS_PROMPT_PURPOSES[keyof typeof STRATUS_PROMPT_PURPOSES];

/**
 * What answering a stratus question yes does, for a surface that colours its
 * controls by it: destroys what cannot be had back, starts or keeps billing,
 * or acts otherwise; and, for a question answered by typing a name back, the
 * subject key that holds the name.
 *
 * @example
 * ```ts
 * const teardown: StratusPrompt = { effect: 'destroys', typed: 'vm' };
 * ```
 */
export interface StratusPrompt {
  /** What a yes does. */
  readonly effect: 'destroys' | 'bills' | 'acts';
  /** The subject key whose value is typed back to go on; absent for a yes-or-no or a secret. */
  readonly typed?: 'vm' | 'network' | 'cluster';
}

/** Every stratus question by its purpose: what a yes does, and the name typed back to give it. */
export const STRATUS_PROMPTS: Readonly<Record<StratusPromptPurpose, StratusPrompt>> = {
  [STRATUS_PROMPT_PURPOSES.vmBuild]: { effect: 'bills' },
  [STRATUS_PROMPT_PURPOSES.vmBuildHost]: { effect: 'acts' },
  [STRATUS_PROMPT_PURPOSES.chrisDeploy]: { effect: 'acts' },
  [STRATUS_PROMPT_PURPOSES.chrisPasswordNew]: { effect: 'acts' },
  [STRATUS_PROMPT_PURPOSES.chrisPasswordRestart]: { effect: 'acts' },
  [STRATUS_PROMPT_PURPOSES.chrisUserRemove]: { effect: 'destroys' },
  [STRATUS_PROMPT_PURPOSES.vmTeardown]: { effect: 'destroys', typed: 'vm' },
  [STRATUS_PROMPT_PURPOSES.vmTeardownMachine]: { effect: 'destroys' },
  [STRATUS_PROMPT_PURPOSES.netBuild]: { effect: 'acts' },
  [STRATUS_PROMPT_PURPOSES.netTeardown]: { effect: 'destroys', typed: 'network' },
  [STRATUS_PROMPT_PURPOSES.clusterBuildPrepare]: { effect: 'acts' },
  [STRATUS_PROMPT_PURPOSES.clusterBuildResume]: { effect: 'bills' },
  [STRATUS_PROMPT_PURPOSES.clusterBuildBill]: { effect: 'bills' },
  [STRATUS_PROMPT_PURPOSES.clusterWorkersBill]: { effect: 'bills' },
  [STRATUS_PROMPT_PURPOSES.clusterTeardown]: { effect: 'destroys', typed: 'cluster' },
};

/** What the engine's own file questions are for, beside stratus's: `rm -i` asking before it removes. */
export const FS_PROMPT_PURPOSES = {
  /** `rm -i`: remove a path, or a list of them, that cannot be had back. Subject: `path` (or the count). */
  remove: 'fs.rm',
} as const;

/** A purpose a file question names. */
export type FsPromptPurpose = typeof FS_PROMPT_PURPOSES[keyof typeof FS_PROMPT_PURPOSES];

/** Every question a surface colours by what its yes does, stratus's and the engine's file questions. */
const PROMPT_EFFECTS: Readonly<Record<StratusPromptPurpose | FsPromptPurpose, StratusPrompt>> = {
  ...STRATUS_PROMPTS,
  [FS_PROMPT_PURPOSES.remove]: { effect: 'destroys' },
};

/**
 * What a yes to a question does, and the name typed back, by the purpose it
 * carries; null for a purpose no table names.
 *
 * @param purpose - The purpose a question carries; null when it carries none.
 * @returns What a yes does and the name typed back, or null.
 *
 * @example
 * ```ts
 * promptEffect_get('stratus.vm.teardown'); // { effect: 'destroys', typed: 'vm' }
 * promptEffect_get('fs.rm');               // { effect: 'destroys' }
 * promptEffect_get('argus.raise');         // null
 * ```
 */
export function promptEffect_get(purpose: string | null): StratusPrompt | null {
  if (purpose === null || !Object.prototype.hasOwnProperty.call(PROMPT_EFFECTS, purpose)) return null;
  return PROMPT_EFFECTS[purpose as StratusPromptPurpose | FsPromptPurpose];
}

/**
 * The stratus lines that act outside this host, and so need MANAGE: each
 * verb that refuses in a READ session, and those the operator chose to raise
 * for though they keep a READ answer on this host (`vm new`, `vm protect`,
 * `cluster protect`, `cluster adopt`, `play`). The engine's refusals and a
 * surface's held controls read this one list.
 */
export const STRATUS_ACTING_VERBS = [
  'cluster build', 'cluster grow', 'cluster adopt', 'cluster teardown', 'cluster protect',
  'net build', 'net teardown',
  'vm build', 'vm teardown', 'vm new', 'vm protect',
  'chris deploy', 'chris user add', 'chris user mod', 'chris user rm', 'chris user password', 'chris passwd', 'chris plugin sync',
  'play',
] as const;

/** A stratus line that acts outside this host. */
export type StratusActingVerb = typeof STRATUS_ACTING_VERBS[number];

/**
 * The forms of an acting verb the engine answers at any tier, before it asks
 * for MANAGE: they only read. `chris deploy --plan` says what a deploy would
 * do; `play --status` reads where a script's lines stand, and `play --dry-run`
 * shows the lines a script would run, running none.
 */
export const STRATUS_READ_FORMS: Readonly<Partial<Record<StratusActingVerb, ReadonlyArray<string>>>> = {
  'chris deploy': ['--plan'],
  'play': ['--status', '--dry-run'],
};

/**
 * The options that take a value, of each acting verb that has read forms:
 * the engine binds the word after one as its value, so a read form standing
 * there (`--compute --plan`) is a value, not the read form. Pinned against
 * the declared grammars by stratus's tests.
 */
export const STRATUS_VALUE_OPTIONS: Readonly<Partial<Record<StratusActingVerb, ReadonlyArray<string>>>> = {
  'chris deploy': ['--on', '--profile', '--compute', '--host', '--porter', '--berths', '--berth-cpus', '--berth-memory', '--admin-password-file', '--cube-host', '--porter-host', '--acme-email', '--issuer', '--studies'],
  'play': ['--param', '--pace', '--text'],
};

/**
 * The acting verb a command's words begin with, or null.
 *
 * @param words - The command's words, quotes read.
 * @returns The verb, or null.
 */
function actingVerb_match(words: ReadonlyArray<string>): StratusActingVerb | null {
  return STRATUS_ACTING_VERBS.find((verb: StratusActingVerb): boolean => verb.split(' ').every((word: string, index: number): boolean => words[index] === word)) ?? null;
}

/**
 * Whether one command acts: it runs an acting verb, and its read forms, if
 * any, are not among the switches the engine binds.
 *
 * @param words - The command's words, quotes read.
 * @returns True when it acts.
 */
function command_acts(words: ReadonlyArray<string>): boolean {
  const verb: StratusActingVerb | null = actingVerb_match(words);
  if (verb === null) return false;
  const reads: ReadonlyArray<string> = STRATUS_READ_FORMS[verb] ?? [];
  const shapes: OptionShape[] = [
    ...(STRATUS_VALUE_OPTIONS[verb] ?? []).map((option: string): OptionShape => ({ long: option.slice(2), value: true })),
    ...reads.map((option: string): OptionShape => ({ long: option.slice(2), value: false })),
  ];
  const bound: BoundOptions = options_bind(words.slice(verb.split(' ').length), shapes);
  return !bound.switches.some((name: string): boolean => reads.includes(`--${name}`));
}

/**
 * The acting verb a line runs, read from its commands as the engine reads
 * them (`line_commands`: quotes removed, `'vm' build` is `vm build`, split
 * at `;`, `&&`, `||`, `|` and `&`): the first command's that runs one, or
 * null for a line that runs none or does not split.
 *
 * @param line - The line.
 * @returns The verb, or null.
 *
 * @example
 * ```ts
 * stratusActingVerb_find('"vm" build store');       // 'vm build'
 * stratusActingVerb_find('echo ok && vm build x');  // 'vm build'
 * stratusActingVerb_find('vm builder');             // null
 * ```
 */
export function stratusActingVerb_find(line: string): StratusActingVerb | null {
  for (const words of line_commands(line.trim()) ?? []) {
    const verb: StratusActingVerb | null = actingVerb_match(words);
    if (verb !== null) return verb;
  }
  return null;
}

/**
 * Whether a line acts outside this host, and so needs MANAGE: any of its
 * commands runs one of the acting verbs, and not in a form the engine
 * answers at any tier (`STRATUS_READ_FORMS`). A read form counts only where
 * the engine binds it as a switch: not as an option's value
 * (`--compute --plan`), not after `--`. A line that does not split is
 * refused by the engine, so it acts on nothing.
 *
 * @param line - The line.
 * @returns True when it acts.
 *
 * @example
 * ```ts
 * stratusLine_acts('vm build store');                   // true
 * stratusLine_acts('chris deploy store --plan');        // false
 * stratusLine_acts('vm status; vm teardown store');     // true
 * stratusLine_acts('play -- --status');                 // true
 * ```
 */
export function stratusLine_acts(line: string): boolean {
  return (line_commands(line.trim()) ?? []).some(command_acts);
}

/** The states a VM stands in, as `vm status` words them: a kept VM's, or `found` for one the tenancy runs that this session keeps no record of. */
export const VM_STATES = ['declared', 'data only', 'data kept', 'built', 'gone', 'found'] as const;

/** One VM as `vm status` reads it: from the host's records, or found in the tenancy (state `found`, `found` set, no spec). */
export const vmStatusRowSchema = z.object({
  name: z.string(),
  state: z.enum(VM_STATES),
  /** What the tenancy says of a VM this session keeps no record of; absent on a kept one and from an older daemon. */
  found: z.object({
    /** The instance's lifecycle state, lower case (`running`, `stopped`), or `data only` when only its tagged data stack stands. */
    state: z.string(),
    instanceId: z.string().nullable(),
    shape: z.string().nullable(),
    vcpus: z.number().nullable(),
    memoryGib: z.number().nullable(),
    /** Whether it carries stratus's VM tag: built by a stratus session, not this one; else made outside stratus. */
    tagged: z.boolean(),
    /** What runs on it, as `chris deploy` tagged its instance: the CUBE API's address and porter's name; null when untagged. */
    chris: z.object({ url: z.string(), porter: z.string().nullable() }).nullable().optional(),
  }).nullable().optional(),
  /** Its last teardown, once one has started: when, and each step (`machine`, `data`) where it stands; absent from an older daemon. */
  teardown: z.object({
    started: z.string(),
    steps: z.array(z.object({ name: z.string(), state: z.string(), started: z.string().nullable(), ended: z.string().nullable(), note: z.string().nullable() })),
  }).nullable().optional(),
  /** When this host's cache of it was read from the tenancy (built by a session that left no record here), or null; absent from an older daemon. */
  takenFrom: z.string().nullable().optional(),
  /** Whether it is retired: torn down, nothing of it left but what its teardown keeps by default (its data and address, `data kept`) or nothing at all (`gone`). Listed apart, as history; absent from an older daemon. */
  retired: z.boolean().optional(),
  /** Whether the tenancy keeps no SSH key for it and this host holds none either: it is read and torn down, never reached; absent from an older daemon. */
  keyless: z.boolean().optional(),
  /** What the tenancy runs of it, read from the cloud on the last listing (never the declaration), with when; null when nothing runs; absent from an older daemon. */
  stands: z.object({
    at: z.string(), vcpu: z.number().nullable(), memory: z.number().nullable(), disk: z.number().nullable(), data: z.number().nullable(),
    /** The ports open to the internet, the data's backups and the OS, read from the tenancy; absent from an older daemon. */
    open: z.array(z.number()).nullable().optional(), backup: z.string().nullable().optional(), os: z.string().nullable().optional(),
  }).nullable().optional(),
  /** When its spec was last declared, or null; absent from an older daemon. */
  declared: z.string().nullable().optional(),
  /** Whether that declaration is kept in the tenancy (every session reads it), or on this host only; absent from an older daemon. */
  declaredKept: z.boolean().optional(),
  /** Its instance's id, from what the machine's apply left; null without a machine; absent from an older daemon. */
  instance: z.string().nullable().optional(),
  region: z.string(),
  /** Its spec, or null when spec.yaml does not read. */
  spec: vmSpecModelSchema.nullable(),
  /** Its reserved public address, kept by a default teardown; null before the data stack applies. */
  address: z.string().nullable(),
  /** The machine's private address, null without a machine. */
  inside: z.string().nullable(),
  protected: z.boolean(),
  /** The act in flight on it (a build, its disks grown, its teardown), as the session's tasks hold it; null when none runs; absent from an older daemon. */
  running: z.object({ job: z.string(), what: z.string(), since: z.string() }).nullable().optional(),
  /** When the lock was set, and whether the tenancy holds it (false: this host only); absent from an older daemon. */
  lock: z.object({ at: z.string(), kept: z.boolean() }).optional(),
  /** When its machine was last built, ISO 8601; null when it stands without one. */
  built: z.string().nullable(),
  /** The ChRIS deployed on it, or null. */
  chris: z.object({ profile: z.string(), compute: z.string(), host: z.string().nullable(), url: z.string(), porter: z.string().nullable() }).nullable(),
  /** What the machine itself was last set up with by a build (its firewall's ports, public SSH as set up), or null before any; absent from an older daemon. */
  host: z.object({ ports: z.array(z.number()), ssh: z.object({ port: z.number(), user: z.string(), key: z.string(), on: z.boolean() }).nullable() }).nullable().optional(),
});

/** What `vm status` answers: a row per VM kept here. */
export const vmStatusModelSchema = z.object({ vms: z.array(vmStatusRowSchema) });

/** What a spec bills an hour at list price: the machine and the data apart, since a default teardown keeps the data. */
export const vmCostRateSchema = z.object({
  machineHour: z.number(),
  dataHour: z.number(),
  currency: z.string(),
});

/** One VM as `vm cost` priced it. */
export const vmCostRowSchema = z.object({
  name: z.string(),
  /** Whether the VM is declared (`vm new`); a priced name not declared is a what-if. */
  declared: z.boolean(),
  /** The spec priced: the declared one with the line's options over it. */
  spec: vmSpecModelSchema,
  /** Its cost, or null when the cloud gave no list price. */
  cost: vmCostRateSchema.nullable(),
  /** What the line changed from the declared spec (`memory 8 → 16`), empty when nothing or not declared. */
  changes: z.array(z.string()),
  /** The declared spec's cost when the line changed it, so a surface shows the difference. */
  before: vmCostRateSchema.nullable(),
  /** What runs of it costs, priced from what the tenancy answered (only the parts that stand: a machine torn down bills nothing, its kept data its own), with when it was read; null when the tenancy was not read for it; absent from an older daemon or a what-if. */
  runs: z.object({ rate: vmCostRateSchema.nullable(), at: z.string() }).nullable().optional(),
});

/** What `vm cost` answers: a row per VM priced. */
export const vmCostModelSchema = z.object({
  vms: z.array(vmCostRowSchema),
  /** When the session read the cloud's price list (once, kept for the session), or null before; absent from an older session. */
  pricesRead: z.string().nullable().optional(),
});

/** One person's berth as porter answers the operator: up with what it uses, or stopped with the home kept. */
export const chrisBerthSchema = z.object({
  user: z.string(),
  state: z.enum(['running', 'stopped']),
  /** The cohort a running berth holds (`none` for no cohort); null when stopped. */
  cohort: z.string().nullable(),
  /** CPU use as a percent of one CPU, memory in use and its limit in bytes; null when stopped or not sampled. */
  cpuPercent: z.number().nullable(),
  memoryBytes: z.number().nullable(),
  memoryLimitBytes: z.number().nullable(),
});

/** What runs of a deployed ChRIS, read from it over HTTPS (never the deploy's record), with when. */
export const chrisLiveSchema = z.object({
  at: z.string(),
  cube: z.object({ url: z.string(), status: z.number().nullable(), admin: z.boolean().nullable() }),
  porter: z.object({ url: z.string(), status: z.number().nullable(), sessions: z.number().nullable(), version: z.string().nullable() }).nullable(),
  /** Each account with its CUBE id and groups; id and groups are absent from an older daemon. */
  accounts: z.array(z.object({ username: z.string(), email: z.string(), id: z.number().nullable().optional(), groups: z.array(z.string()).optional() })).nullable(),
  accountsWhy: z.string().nullable(),
  /** CUBE's groups, read with the accounts; absent from an older daemon. */
  groups: z.array(z.string()).nullable().optional(),
  /** Porter's berths by person: a running one with what it uses, a stopped one as the home kept; null when not read; absent from an older daemon. */
  berths: z.array(chrisBerthSchema).nullable().optional(),
  /** Why the berths were not read; absent from an older daemon. */
  berthsWhy: z.string().nullable().optional(),
  /** True when porter answered that it starts no berths: a definite answer, not a failed read; absent from an older daemon. */
  berthsOff: z.boolean().optional(),
});

/** One VM's ChRIS as `chris status` answers it: what was deployed, and what runs. */
export const chrisStatusRowSchema = z.object({
  /** The VM's name, or the ChRIS's own on a cluster. */
  vm: z.string(),
  /** The cluster it stands on; null on a VM; absent from an older daemon. */
  cluster: z.string().nullable().optional(),
  profile: z.string(),
  compute: z.string(),
  url: z.string(),
  host: z.string().nullable(),
  porter: z.string().nullable(),
  deployed: z.string(),
  /** The CUBE image and porter version the last deploy put up, or null on a record from before deploys kept them. */
  image: z.string().nullable(),
  porterVersion: z.string().nullable(),
  /** Whether the last deploy put berths behind porter; absent from an older daemon. */
  berths: z.boolean().optional(),
  /** What one berth may use, as the last deploy wrote it; null on a record from before limits (the launcher's defaults ran); absent from an older daemon. */
  berthLimits: z.object({ cpus: z.number(), memoryGib: z.number() }).nullable().optional(),
  /** What runs, read from it; null when it was not read (no deploy, or asked not to). */
  live: chrisLiveSchema.nullable(),
});

export const chrisStatusModelSchema = z.object({
  chris: z.array(chrisStatusRowSchema),
  /** The CUBEs found running on declared hosts, read-only (not deployed by stratus); absent from an older daemon. */
  found: z.array(foundCubeSchema).optional(),
});

/** One network as `net status` answers it: declared, built, and what the tenancy says of its stack. */
export const netStatusRowSchema = z.object({
  name: z.string(),
  /** `built`, `declared`, `gone`, or `found` (built by stratus, not kept in this session). */
  state: z.string(),
  cidr: z.string().nullable(),
  /** The CIDR its last build made it with, or null before a build (or on a record from before builds kept it). */
  builtCidr: z.string().nullable(),
  /** Its VCN as the tenancy answers it: the range it holds (null when the tenancy holds no VCN of it), with when it was read; null when not read; absent from an older daemon. */
  stands: z.object({ cidr: z.string().nullable(), at: z.string() }).nullable().optional(),
  /** Its stack as the tenancy answers it, or null when none is found. */
  stack: z.object({ id: z.string(), state: z.string() }).nullable(),
  bastion: z.string().nullable(),
  admits: z.string().nullable(),
  subnet: z.string().nullable(),
});

export const netStatusModelSchema = z.object({
  /** When the tenancy was searched, or null when it was not. */
  read: z.string().nullable(),
  nets: z.array(netStatusRowSchema),
});

/** What a deploy would do, read without acting: the changes to the line's record, the services it restarts and what that ends. */
export const chrisPlanModelSchema = z.object({
  /** The line's operand: the VM, or with a target the ChRIS's name. */
  vm: z.string(),
  /** The foundation the ChRIS stands on when it is not the VM the operand names (`chris deploy <name> --on <cluster>`); absent for a VM's. */
  target: z.object({ kind: z.enum(['cluster', 'vm']), name: z.string() }).optional(),
  /** `host none → cube.example.org`, one per option changed; empty when the line is what was deployed. */
  changes: z.array(z.string()),
  /** What restarts, each with why: `porter (0.9.10 → 0.9.11)`; empty when a replay restarts nothing. */
  restarts: z.array(z.string()),
  /** Porter's open sessions, which a porter restart ends; null when not read. */
  sessions: z.number().nullable(),
  /** Whether the deploy asks before acting (anything restarts or changes). */
  asks: z.boolean(),
  /** Whether nothing was deployed there before; absent from an older daemon. */
  first: z.boolean().optional(),
});

export type LineState = (typeof LINE_STATES)[number];
export type LineStandingModel = z.infer<typeof lineStandingSchema>;
export type ManifestStatusModel = z.infer<typeof manifestStatusModelSchema>;
export type VmLimitsModel = z.infer<typeof vmLimitsModelSchema>;
export type VmSpecModel = z.infer<typeof vmSpecModelSchema>;
export type VmCostRate = z.infer<typeof vmCostRateSchema>;
export type VmCostRow = z.infer<typeof vmCostRowSchema>;
export type VmCostModel = z.infer<typeof vmCostModelSchema>;
export type ChrisBerthModel = z.infer<typeof chrisBerthSchema>;
export type ChrisLiveModel = z.infer<typeof chrisLiveSchema>;
export type ChrisStatusRow = z.infer<typeof chrisStatusRowSchema>;
export type ChrisStatusModel = z.infer<typeof chrisStatusModelSchema>;
export type ChrisPlanModel = z.infer<typeof chrisPlanModelSchema>;
export type NetStatusRow = z.infer<typeof netStatusRowSchema>;
export type NetStatusModel = z.infer<typeof netStatusModelSchema>;
export type VmState = (typeof VM_STATES)[number];
export type VmStatusRow = z.infer<typeof vmStatusRowSchema>;
export type VmStatusModel = z.infer<typeof vmStatusModelSchema>;

/*
 * The words a Trusted Domain's state wears on a surface: one map for a
 * cluster's condition and a VM's state, so every screen and tile says the
 * same thing. The wire keeps its own keys (`GONE`, `built`); these are what an
 * operator reads. What stands and runs reads RUNNING, never BUILT or UP; what
 * was torn down reads TORN DOWN, never GONE (nothing of it runs or bills, and
 * only a build brings it back); a command in flight reads BUSY, so RUNNING
 * keeps one meaning.
 */

/** What a Trusted Domain reads while a command of its own runs. */
export const BUSY_WORD: string = 'BUSY';

/** What a torn-down Trusted Domain reads. */
export const TORN_DOWN_WORD: string = 'TORN DOWN';

/** What a Trusted Domain that stands and runs reads. */
export const RUNNING_WORD: string = 'RUNNING';

/** The cluster conditions that read otherwise than their key. */
const CLUSTER_WORDS: Readonly<Partial<Record<ClusterCondition, string>>> = Object.freeze({
  GONE: TORN_DOWN_WORD,
  UP: RUNNING_WORD,
  SERVING: RUNNING_WORD,
});

/** The VM states that read otherwise than their key, upper-cased. */
const VM_WORDS: Readonly<Partial<Record<VmState, string>>> = Object.freeze({
  built: RUNNING_WORD,
  gone: TORN_DOWN_WORD,
});

/**
 * A cluster's condition as an operator reads it.
 *
 * @param condition - The condition `cluster status` carries.
 * @returns The word.
 *
 * @example
 * clusterConditionWord_render('GONE'); // 'TORN DOWN'
 */
export function clusterConditionWord_render(condition: ClusterCondition): string {
  return CLUSTER_WORDS[condition] ?? condition;
}

/**
 * A VM's state as an operator reads it.
 *
 * @param state - The state `vm status` carries.
 * @returns The word, upper-cased.
 *
 * @example
 * vmStateWord_render('built'); // 'RUNNING'
 */
export function vmStateWord_render(state: VmState): string {
  return VM_WORDS[state] ?? state.toUpperCase();
}
