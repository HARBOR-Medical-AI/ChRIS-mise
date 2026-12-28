/**
 * @file The accounts and groups CUBE holds, read in CUBE's container. A ChRIS
 * on a VM is read over its public API (`chris/live.ts`); one on a cluster may
 * answer there with the router's own certificate, which this host does not
 * trust, so it is read where its programs run. It only reads.
 *
 * Key components:
 * - `cubeAccounts_read`: the accounts, or why they were not read.
 * - `accountsProgram_render`: the program that prints them.
 *
 * Typical usage:
 * ```ts
 * const held: AccountsHeld = await cubeAccounts_read(target.runner);
 * ```
 *
 * Dependencies: how CUBE's container is reached (`chris/userRm.ts`).
 *
 * @module
 */

import { z } from 'zod';

import type { ChrisLive } from './live.js';
import type { CubeProgramRun, CubeRunnerMaker } from './userRm.js';
import type { HostResult } from '../kube/chris.js';
import { json_read } from '../read.js';

/**
 * The accounts and groups CUBE holds, and when they were read; null with why when they were not.
 *
 * @example
 * const held: AccountsHeld = { at: '2026-12-28T16:40:00.000Z', accounts: [], accountsWhy: null, groups: ['all_users'] };
 */
export type AccountsHeld = Pick<ChrisLive, 'at' | 'accounts' | 'accountsWhy' | 'groups'>;

/** What the program's answer line starts with. */
const ACCOUNTS_MARK: string = 'stratus-accounts';

/** The answer, as the program prints it. */
const accountsSchema = z.object({
  accounts: z.array(z.object({ username: z.string(), email: z.string(), id: z.number(), groups: z.array(z.string()) })),
  groups: z.array(z.string()),
});

/**
 * The program that prints every account of a person (Django's own
 * `AnonymousUser` is none) with its groups, and every group.
 *
 * @returns The Python program.
 *
 * @example
 * await program_run(accountsProgram_render());
 */
export function accountsProgram_render(): string {
  return [
    'import json',
    'from django.contrib.auth.models import Group, User',
    'users = User.objects.exclude(username="AnonymousUser").order_by("username").prefetch_related("groups")',
    'accounts = [{"username": one.username, "email": one.email, "id": one.pk, "groups": sorted(group.name for group in one.groups.all())} for one in users]',
    'groups = sorted(Group.objects.values_list("name", flat=True))',
    `print("${ACCOUNTS_MARK} " + json.dumps({"accounts": accounts, "groups": groups}))`,
    '',
  ].join('\n');
}

/**
 * The accounts and groups CUBE holds.
 *
 * @param runner - How CUBE's container is reached.
 * @returns What it holds; null accounts with why when it did not answer.
 *
 * @example
 * (await cubeAccounts_read(target.runner)).accounts?.length; // 2
 */
export async function cubeAccounts_read(runner: CubeRunnerMaker): Promise<AccountsHeld> {
  const at: string = new Date().toISOString();
  try {
    const program_run: CubeProgramRun = await runner({ log: (): void => undefined, signal: AbortSignal.timeout(30_000) });
    const answer: HostResult = await program_run(accountsProgram_render());
    const line: string | undefined = answer.stdout.split('\n').find((each: string): boolean => each.startsWith(`${ACCOUNTS_MARK} `));
    if (answer.code !== 0 || line === undefined) throw new Error((answer.stderr || answer.stdout).trim().split('\n').at(-1) || `exit ${String(answer.code)}`);
    const held = json_read(line.slice(ACCOUNTS_MARK.length + 1), accountsSchema, 'the accounts CUBE holds');
    return { at, accounts: held.accounts, accountsWhy: null, groups: held.groups };
  } catch (error: unknown) {
    return { at, accounts: null, accountsWhy: error instanceof Error ? error.message : String(error), groups: null };
  }
}
