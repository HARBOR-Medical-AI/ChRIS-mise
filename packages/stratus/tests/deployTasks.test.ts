/**
 * @file The jobs of a deploy: which it has, and how they move.
 *
 * @module
 */
import { describe, expect, it } from '@jest/globals';

import type { ChrisTask } from '../src/chris/store.js';
import { DeployTasks, deployTasks_derive } from '../src/chris/tasks.js';
import { imageReach_words } from '../src/kube/berths.js';
import type { ChrisCall } from '../src/kube/chris.js';

/** A deploy's addresses, with a trusted certificate or without. */
const ask_make = (trusted: boolean): Pick<ChrisCall, 'cubeHost' | 'porterHost' | 'address' | 'berths'> => ({
  cubeHost: 'cube.apps.x', porterHost: 'hub.example.org', berths: trusted, address: { acme: trusted ? { email: 'a@example.org', issuer: 'production' } : null } as ChrisCall['address'],
});

describe('the jobs of a deploy', () => {
  it('has a certificate and its check, and berths, only when asked for', () => {
    expect(deployTasks_derive(ask_make(true)).map((one): string => one.name)).toEqual(['Addresses', 'Certificate', 'Storage', 'ChRIS', 'Berths', 'Sign-in page', 'Start-up', 'Final check']);
    expect(deployTasks_derive(ask_make(false)).map((one): string => one.name)).toEqual(['Addresses', 'Storage', 'ChRIS', 'Sign-in page', 'Start-up']);
  });

  it('counts the machines that hold the newest berth image, not those still on the last one', () => {
    expect(imageReach_words({ status: { desiredNumberScheduled: 3, updatedNumberScheduled: 1, numberReady: 2 } })).toMatch(/: 0 of 3 done$/);
    expect(imageReach_words({ status: { desiredNumberScheduled: 3, updatedNumberScheduled: 3, numberReady: 3 } })).toMatch(/: 3 of 3 done$/);
    expect(imageReach_words(null)).toMatch(/: 0 of 0 done$/);
  });

  it('runs one at a time, says what it waits for, and drops that as it ends', () => {
    let held: ChrisTask[] = [];
    let kept: number = 0;
    const tasks: DeployTasks = new DeployTasks((now: ChrisTask[]): void => { held = now; kept += 1; });
    tasks.plan_take([{ name: 'A', what: 'a' }, { name: 'B', what: 'b' }]);
    tasks.task_start('A');
    tasks.wait_say('for c');
    const before: number = kept;
    tasks.wait_say('for c');
    expect(kept).toBe(before);
    expect(held[0]).toMatchObject({ state: 'running', waiting: 'for c' });
    tasks.task_start('B');
    expect(held.map((one: ChrisTask): string => one.state)).toEqual(['done', 'running']);
    expect(held[0]?.waiting).toBeUndefined();
    tasks.running_end('failed');
    expect(held[1]).toMatchObject({ state: 'failed', what: 'b' });
  });
});
