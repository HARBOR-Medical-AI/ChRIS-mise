/**
 * @file The jobs of a ChRIS's deploy on a cluster, in the operator's words:
 * which this deploy has, which is running and what it waits for, so a surface
 * says what is happening rather than that something is
 * (docs/stratus.adoc, D20).
 *
 * Key components:
 * - `deployTasks_derive`: the jobs a deploy has, from what it is asked.
 * - `DeployTasks`: where they stand as it runs, kept on the ChRIS's record.
 *
 * Typical usage:
 * ```ts
 * call.tasks?.plan_take(deployTasks_derive(call));
 * call.tasks?.task_start('Certificate');
 * ```
 *
 * Dependencies: the deploy's call, for what it puts up.
 */
import type { ChrisTask } from './store.js';
import type { ChrisCall } from '../kube/chris.js';

/** A job before it runs: its name, and what it does. */
export type PlannedTask = Pick<ChrisTask, 'name' | 'what'>;

/** The jobs' names, as the deploy starts them. */
export const DEPLOY_TASKS = {
  addresses: 'Addresses', certificate: 'Certificate', storage: 'Storage', chris: 'ChRIS', berths: 'Berths', signIn: 'Sign-in page', parts: 'Start-up', check: 'Final check',
} as const;

/**
 * The jobs a deploy has, in the order they run.
 *
 * @param call - The deploy: its addresses and its certificate.
 * @returns The jobs.
 *
 * @example
 * ```ts
 * deployTasks_derive(call).map((one): string => one.name); // ['Addresses', 'Certificate', 'Storage', …]
 * ```
 */
export function deployTasks_derive(call: Pick<ChrisCall, 'cubeHost' | 'porterHost' | 'address' | 'berths'>): PlannedTask[] {
  const trusted: boolean = call.address.acme !== null;
  return [
    { name: DEPLOY_TASKS.addresses, what: `${call.porterHost} and ${call.cubeHost} lead to this cluster` },
    ...(trusted ? [{ name: DEPLOY_TASKS.certificate, what: 'Let\'s Encrypt issues one that browsers trust' }] : []),
    { name: DEPLOY_TASKS.storage, what: 'The space ChRIS keeps its files in' },
    { name: DEPLOY_TASKS.chris, what: 'CUBE, its workers and its databases' },
    ...(call.berths ? [{ name: DEPLOY_TASKS.berths, what: 'A terminal and a private folder for each person' }] : []),
    { name: DEPLOY_TASKS.signIn, what: `People sign in at ${call.porterHost}` },
    { name: DEPLOY_TASKS.parts, what: 'Every part of ChRIS is running' },
    ...(trusted ? [{ name: DEPLOY_TASKS.check, what: 'Both addresses answer with the new certificate' }] : []),
  ];
}

/**
 * Where a deploy's jobs stand: one runs at a time, and starting one ends the one before.
 *
 * @example
 * ```ts
 * const tasks: DeployTasks = new DeployTasks((held) => { record.tasks = held; });
 * ```
 */
export class DeployTasks {
  /** The jobs, in order. */
  private tasks: ChrisTask[] = [];

  /**
   * @param keep - Keeps the jobs each time one changes.
   */
  public constructor(private readonly keep: (tasks: ChrisTask[]) => void) {}

  /**
   * Takes the jobs this deploy has, none started.
   *
   * @param planned - The jobs.
   *
   * @example
   * ```ts
   * tasks.plan_take(deployTasks_derive(call));
   * ```
   */
  public plan_take(planned: ReadonlyArray<PlannedTask>): void {
    this.tasks = planned.map((one: PlannedTask): ChrisTask => ({ ...one, state: 'not done' }));
    this.tasks_keep();
  }

  /**
   * Starts a job, ending the one that ran.
   *
   * @param name - The job.
   *
   * @example
   * ```ts
   * tasks.task_start('Certificate');
   * ```
   */
  public task_start(name: string): void {
    this.running_end('done');
    this.tasks = this.tasks.map((one: ChrisTask): ChrisTask => one.name === name ? { ...one, state: 'running', started: new Date().toISOString() } : one);
    this.tasks_keep();
  }

  /**
   * Says what the running job waits for.
   *
   * @param waiting - It, in a few words.
   *
   * @example
   * ```ts
   * tasks.wait_say('Waiting for Let\'s Encrypt to check both addresses');
   * ```
   */
  public wait_say(waiting: string): void {
    if (this.tasks.some((one: ChrisTask): boolean => one.state === 'running' && one.waiting === waiting)) return;
    this.tasks = this.tasks.map((one: ChrisTask): ChrisTask => one.state === 'running' ? { ...one, waiting } : one);
    this.tasks_keep();
  }

  /**
   * Ends the running job, as the deploy ends.
   *
   * @param state - `done`, or `failed`.
   *
   * @example
   * ```ts
   * tasks.running_end('failed');
   * ```
   */
  public running_end(state: 'done' | 'failed'): void {
    this.tasks = this.tasks.map((one: ChrisTask): ChrisTask => {
      if (one.state !== 'running') return one;
      const ended: ChrisTask = { ...one, state, ended: new Date().toISOString() };
      delete ended.waiting;
      return ended;
    });
    this.tasks_keep();
  }

  /** Keeps a copy of the jobs as they stand. */
  private tasks_keep(): void {
    this.keep(this.tasks.map((one: ChrisTask): ChrisTask => ({ ...one })));
  }
}
