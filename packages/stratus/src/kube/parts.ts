/**
 * @file The parts of a ChRIS on a cluster as the operator names them, and
 * which of them run: what a deploy shows while it waits, and what a ChRIS
 * that is up is said to have. And the one part that has to start after
 * another: oxidicom connects to RabbitMQ once, as it starts, and never again,
 * so one that started before RabbitMQ did loses every study it is sent.
 *
 * Key components:
 * - `parts_derive`: the parts, each with whether all of its workloads rolled out.
 * - `oxidicom_restart`: oxidicom started again when RabbitMQ is newer than it.
 *
 * Typical usage:
 * ```ts
 * call.parts_keep?.(parts_derive(call.profile, (workload) => rolled.has(workload)));
 * ```
 *
 * Dependencies: the cluster's Kubernetes API.
 *
 * @module
 */

import type { ChrisPart } from '@fnndsc/menu';

import type { ChrisCall } from './chris.js';
import { object_find, pause_wait } from './objects.js';
import { profilePacs_is } from '../chris/profiles.js';

/** A part: its name, what it does in plain words, and its workloads, after `<release>-`. */
interface PartMade {
  /** Its name. */
  readonly name: string;
  /** What it does. */
  readonly what: string;
  /** Its workloads. */
  readonly workloads: ReadonlyArray<string>;
}

/** What every ChRIS on a cluster is made of. */
const PARTS_CORE: ReadonlyArray<PartMade> = [
  { name: 'porter', what: 'the web interface, where people sign in', workloads: ['porter'] },
  { name: 'CUBE', what: 'the ChRIS server', workloads: ['heart', 'server', 'cache'] },
  { name: 'Workers', what: 'run CUBE\'s background jobs', workloads: ['worker-mains', 'worker-register', 'worker-heavy', 'worker-background', 'worker-periodic'] },
  { name: 'pfcon', what: 'runs plugins', workloads: ['pfcon'] },
  { name: 'Postgres', what: 'the database', workloads: ['postgresql'] },
  { name: 'RabbitMQ', what: 'the job queue', workloads: ['rabbitmq'] },
  { name: 'NATS', what: 'progress messages', workloads: ['nats'] },
];

/** What a ChRIS with berths adds; its workloads are in a namespace of their own, so the deploy says whether they run. */
const PART_BERTHS: Omit<ChrisPart, 'up'> = { name: 'Berths', what: 'a terminal and a private folder for each person' };

/** What a profile with a PACS adds. */
const PARTS_PACS: ReadonlyArray<PartMade> = [
  { name: 'Orthanc', what: 'the PACS', workloads: ['orthanc'] },
  { name: 'PFDCM', what: 'queries the PACS', workloads: ['chris-pfdcm'] },
  { name: 'oxidicom', what: 'receives studies for CUBE', workloads: ['oxidicom'] },
];

/** A pod, as far as this file reads it. */
interface PodSeen {
  /** Its metadata. */
  readonly metadata: { /** Its name. */ readonly name: string };
  /** Its status. */
  readonly status?: {
    /** Its conditions. */
    readonly conditions?: ReadonlyArray<{ /** Which. */ readonly type?: string; /** `True` once it holds. */ readonly status?: string; /** Since when. */ readonly lastTransitionTime?: string }>;
    /** Its containers. */
    readonly containerStatuses?: ReadonlyArray<{ /** Where one stands. */ readonly state?: { /** Set while it runs. */ readonly running?: { /** Since when. */ readonly startedAt?: string } } }>;
  };
}

/**
 * The parts of a ChRIS, each with whether it runs.
 *
 * @param profile - The profile.
 * @param isUp - Whether a workload, named after `<release>-`, has rolled out.
 * @param berths - Whether berths run, or null for a ChRIS without them.
 * @returns The parts, berths and those of the PACS side first, since a deploy that adds them is about them.
 *
 * @example
 * parts_derive('complete', () => false).map((one) => one.name); // ['Orthanc', 'PFDCM', 'oxidicom', 'CUBE', …]
 */
export function parts_derive(profile: string, isUp: (workload: string) => boolean, berths: boolean | null = null): ChrisPart[] {
  const made: ReadonlyArray<PartMade> = [...(profilePacs_is(profile) ? PARTS_PACS : []), ...PARTS_CORE];
  return [
    ...(berths === null ? [] : [{ ...PART_BERTHS, up: berths }]),
    ...made.map((part: PartMade): ChrisPart => ({ name: part.name, what: part.what, up: part.workloads.every(isUp) })),
  ];
}

/**
 * The pods of a workload.
 *
 * @param call - The step.
 * @param prefix - What their names begin with.
 * @returns The pods.
 */
async function pods_read(call: ChrisCall, prefix: string): Promise<PodSeen[]> {
  const found = await object_find(call.kube, `/api/v1/namespaces/${call.release.namespace}/pods`) as { /** The pods. */ items?: PodSeen[] } | null;
  return (found?.items ?? []).filter((pod: PodSeen): boolean => pod.metadata.name.startsWith(prefix));
}

/**
 * Since when a pod is ready.
 *
 * @param pod - The pod.
 * @returns The time in milliseconds, or null while it is not.
 */
function podReady_since(pod: PodSeen): number | null {
  const ready = pod.status?.conditions?.find((one): boolean => one.type === 'Ready' && one.status === 'True');
  return ready?.lastTransitionTime === undefined ? null : Date.parse(ready.lastTransitionTime);
}

/**
 * Starts oxidicom again when it started before RabbitMQ was ready, and waits
 * until the new one is.
 *
 * @param call - The step, once every workload has rolled out.
 * @throws {Error} When the new one is not ready in time.
 *
 * @example
 * await oxidicom_restart(call);
 */
export async function oxidicom_restart(call: ChrisCall): Promise<void> {
  const prefix: string = `${call.release.release}-oxidicom-`;
  const queueSince: number = Math.max(0, ...(await pods_read(call, `${call.release.release}-rabbitmq-`)).map((pod: PodSeen): number => podReady_since(pod) ?? 0));
  const stale: string[] = (await pods_read(call, prefix))
    .filter((pod: PodSeen): boolean => Date.parse(pod.status?.containerStatuses?.[0]?.state?.running?.startedAt ?? '') <= queueSince)
    .map((pod: PodSeen): string => pod.metadata.name);
  if (stale.length === 0) return;
  call.log('starting oxidicom again: RabbitMQ started after it, and it does not connect twice');
  for (const name of stale) await call.kube.delete(`/api/v1/namespaces/${call.release.namespace}/pods/${name}`);
  const deadline: number = Date.now() + call.waits.rolloutWaitMs;
  while (!call.signal.aborted) {
    if ((await pods_read(call, prefix)).some((pod: PodSeen): boolean => !stale.includes(pod.metadata.name) && podReady_since(pod) !== null)) return;
    if (Date.now() >= deadline) throw new Error('oxidicom did not start again');
    await pause_wait(call.waits.pollMs, call.signal);
  }
}
