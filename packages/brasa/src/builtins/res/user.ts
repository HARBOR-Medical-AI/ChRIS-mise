/**
 * @file `user`: the accounts of a CUBE, as far as its API goes: listed,
 * shown, made, and given a password or an email. Switching an account off
 * or on, and removing it, CUBE has no call for, and the commands say so.
 *
 * Accounts from a directory (Authentik, LDAP) are the directory's; only
 * what CUBE holds of them is read here.
 *
 * Key components:
 * - userCommand: the declaration, answered as `user` and `users`.
 *
 * Typical usage:
 * ```ts
 * commands_register({ declarations: [userCommand] }, 'backend');
 * ```
 *
 * Dependencies: salsa's account operations; the surface, for a password.
 *
 * @module
 */
import { table_render } from '@fnndsc/chili/screen/screen.js';
import { currentUser_get, type AdminOutcome, type ChrisUser } from '@fnndsc/cumin';
import type { Result } from '@fnndsc/fond';
import { envelope_ok, type CommandEnvelope } from '@fnndsc/menu';
import { account_create, account_credentialsSet, account_find, account_list, accountCreation_isOpen, type GroupMember, type GroupMembershipResult } from '@fnndsc/salsa';
import chalk from 'chalk';

import { command_declare, type CommandArguments, type CommandGrammar } from '../../core/commandDeclaration.js';
import { sudoHint_build } from '../../core/elevation.js';
import { repl_question, repl_questionHidden } from '../../core/question.js';
import { surface_get } from '../../core/surface.js';
import { unavailable_answer, type Unavailable } from '../../core/unavailable.js';
import { adminFailure_answer, adminRefusal_answer } from './adminAnswer.js';

/** The one account CUBE lets change another's email and password. */
const CHRIS: string = 'chris';

/** What a listing from `all_users` leaves out. */
const LIST_CAVEAT: string = "CUBE lists no accounts; these are the members of all_users, which it puts each account it makes in. One taken out of that group is not shown, nor, often, chris.";

/** What a CUBE that makes no accounts through its API says. */
const CREATION_OFF: Unavailable = {
  missing: 'this CUBE has account creation switched off',
  meanwhile: "Use CUBE's admin page, or the directory it takes its users from; on a ChRIS that stratus deployed, its operator has chris user add.",
};

/** Where an account is switched off or on. */
const SWITCHED_THERE: string = "Use CUBE's admin page (the account's Active box).";

/** Where an account is removed. */
const REMOVED_THERE: string = "Use CUBE's admin page; on a ChRIS that stratus deployed, its operator has chris user rm.";

/**
 * `user list`: the accounts in `all_users`, and what that leaves out.
 *
 * @returns The table, or why not.
 */
async function userList_render(): Promise<CommandEnvelope> {
  const listed: GroupMembershipResult<GroupMember[]> = await account_list();
  if (!listed.ok) return adminRefusal_answer('user list', listed.error);
  const rows: Array<Record<string, unknown>> = listed.value.map(({ id, username }: GroupMember): Record<string, unknown> => ({ id, username }));
  return envelope_ok(`${table_render(rows, ['id', 'username'], { title: { title: 'Users', justification: 'center' } })}${chalk.gray(LIST_CAVEAT)}\n`);
}

/**
 * `user inspect <user>`: one account.
 *
 * @param reference - Its name or id.
 * @returns Its fields, or why not.
 */
async function userInspect_render(reference: string): Promise<CommandEnvelope> {
  const found: AdminOutcome = await account_find(reference);
  if (!found.ok) return adminFailure_answer('user inspect', [reference], found);
  return envelope_ok(table_render([found.fields], ['id', 'username', 'email', 'is_staff']));
}

/**
 * Asks for a new password, twice, without showing it.
 *
 * @param line - The command that asks.
 * @param username - Whose it will be.
 * @returns The password, or the refusal when the two differ.
 */
async function newPassword_ask(line: string, username: string): Promise<string | CommandEnvelope> {
  const password: string = await repl_questionHidden(`New password for ${username}: `);
  const again: string = await repl_questionHidden('The same again: ');
  return password === again ? password : adminRefusal_answer(line, 'the two passwords do not match; nothing was changed');
}

/**
 * `user add <name>`: makes an account, where this CUBE makes them for
 * anyone who asks. That is settled before anything is asked.
 *
 * @param username - Its name.
 * @returns What was made, or why not.
 */
async function userAdd_run(username: string): Promise<CommandEnvelope> {
  const open: Awaited<ReturnType<typeof accountCreation_isOpen>> = await accountCreation_isOpen();
  if (typeof open !== 'boolean') return adminRefusal_answer('user add', open.reason);
  if (!open) return unavailable_answer('user add', CREATION_OFF);
  if (!surface_get().capabilities.hiddenInput) return adminRefusal_answer('user add', 'this surface cannot ask for a password without showing it');
  const email: string = await repl_question(`Email address of ${username}: `);
  const password: string | CommandEnvelope = await newPassword_ask('user add', username);
  if (typeof password !== 'string') return password;
  const made: AdminOutcome = await account_create(username, email, password);
  return made.ok ? envelope_ok(`${chalk.green(`Made the account ${username} (${String(made.fields['id'])}).`)}\n`) : adminFailure_answer('user add', [username], made);
}

/** An account whose email and password this session may set. */
interface SettableAccount {
  /** Its id. */
  readonly id: number;
  /** Its name. */
  readonly username: string;
  /** The email it has. */
  readonly email: string;
}

/**
 * Finds an account this session may change, before anything is asked: only
 * the account itself, or `chris`, may.
 *
 * @param line - The command.
 * @param operands - What it was given, the account first.
 * @returns The account, or the refusal.
 */
async function settable_find(line: string, operands: [string, ...string[]]): Promise<{ /** The account. */ account: SettableAccount } | { /** The refusal. */ refusal: CommandEnvelope }> {
  if (!surface_get().capabilities.hiddenInput) return { refusal: adminRefusal_answer(line, 'this surface cannot ask for a password without showing it') };
  const me: Result<ChrisUser> = await currentUser_get();
  if (!me.ok) return { refusal: adminRefusal_answer(line, 'CUBE did not say who you are') };
  const [reference] = operands;
  const { id, username, email } = me.value;
  if (reference === username || reference === String(id)) return { account: { id, username, email } };
  if (username !== CHRIS) {
    const said: CommandEnvelope = adminRefusal_answer(line, `only ${reference} or the account named ${CHRIS} can change that; another administrator cannot`);
    return { refusal: { ...said, renderedErr: `${said.renderedErr ?? ''}${sudoHint_build(line, operands)}` } };
  }
  const found: AdminOutcome = await account_find(reference);
  if (!found.ok) return { refusal: adminFailure_answer(line, operands, found) };
  return { account: { id: Number(found.fields['id']), username: String(found.fields['username']), email: typeof found.fields['email'] === 'string' ? found.fields['email'] : '' } };
}

/**
 * `user passwd <user>`: gives an account a new password; its email stays.
 *
 * @param reference - Its name or id.
 * @returns What was set, or why not.
 */
async function userPasswd_run(reference: string): Promise<CommandEnvelope> {
  const found = await settable_find('user passwd', [reference]);
  if ('refusal' in found) return found.refusal;
  const { id, username, email } = found.account;
  if (email === '') return adminRefusal_answer('user passwd', `CUBE takes a password only with an email, and ${username} has none; give it both with user email ${username} <address>`);
  const password: string | CommandEnvelope = await newPassword_ask('user passwd', username);
  if (typeof password !== 'string') return password;
  const set: AdminOutcome = await account_credentialsSet(id, email, password);
  return set.ok ? envelope_ok(`${chalk.green(`${username} has a new password.`)}\n`) : adminFailure_answer('user passwd', [reference], set);
}

/**
 * `user email <user> <address>`: gives an account a new email. CUBE sets
 * the password in the same call and cannot be told to leave it, so the
 * password is asked for, and becomes the account's.
 *
 * @param reference - Its name or id.
 * @param address - The new address.
 * @returns What was set, or why not.
 */
async function userEmail_run(reference: string, address: string): Promise<CommandEnvelope> {
  const found = await settable_find('user email', [reference, address]);
  if ('refusal' in found) return found.refusal;
  const { id, username } = found.account;
  const password: string = await repl_questionHidden(`CUBE sets the password with the email. Password ${username} is to have (the one it has, to keep it): `);
  const again: string = await repl_questionHidden('The same again: ');
  if (password !== again) return adminRefusal_answer('user email', 'the two passwords do not match; nothing was changed');
  const set: AdminOutcome = await account_credentialsSet(id, address, password);
  return set.ok ? envelope_ok(`${chalk.green(`${username} now has the email ${address}, and the password just given.`)}\n`) : adminFailure_answer('user email', [reference, address], set);
}

/** The account a subcommand acts on. */
const USER_OPERAND = { name: 'user', kind: 'word', summary: "The account's name or id" } as const;

/** What a `user` line may hold: one operation on one account, or the list. */
const USER_GRAMMAR = {
  subcommands: {
    list: { summary: 'List the accounts in all_users, the nearest CUBE has to a list' },
    inspect: { summary: "Show an account's id, name, email, and whether it is an administrator's", operands: [USER_OPERAND] },
    add: { summary: 'Make an account, where this CUBE allows it: asks for its email, then a hidden password twice', operands: [{ name: 'username', kind: 'word', summary: 'Its name, 4 to 32 characters' }] },
    passwd: { summary: 'Give an account a new password: your own, or as chris anybody\'s', operands: [USER_OPERAND] },
    email: { summary: 'Give an account a new email, and with it a password, which CUBE sets together', operands: [USER_OPERAND, { name: 'address', kind: 'word', summary: 'The new address' }] },
    disable: { summary: 'Switch an account off (not available: CUBE has no call for it)', unavailable: { missing: 'CUBE has no call to switch an account off', meanwhile: SWITCHED_THERE }, operands: [USER_OPERAND] },
    enable: { summary: 'Switch an account back on (not available: CUBE has no call for it)', unavailable: { missing: 'CUBE has no call to switch an account on', meanwhile: SWITCHED_THERE }, operands: [USER_OPERAND] },
    remove: { summary: 'Remove an account (not available: CUBE has no call for it)', unavailable: { missing: 'CUBE has no call to remove an account', meanwhile: REMOVED_THERE }, operands: [USER_OPERAND] },
  },
} as const satisfies CommandGrammar;

/**
 * Runs one `user` line.
 *
 * @param args - The line, parsed.
 * @returns The accounts, the account, what was changed, or the refusal.
 */
async function user_run(args: CommandArguments<typeof USER_GRAMMAR>): Promise<CommandEnvelope> {
  switch (args.subcommand) {
    case 'list': return userList_render();
    case 'inspect': return userInspect_render(args.operands.user);
    case 'add': return userAdd_run(args.operands.username);
    case 'passwd': return userPasswd_run(args.operands.user);
    case 'email': return userEmail_run(args.operands.user, args.operands.address);
  }
}

/**
 * `user <list|inspect|add|passwd|email|disable|enable|remove> …`: the declaration.
 *
 * @example
 * ```ts
 * commands_register({ declarations: [userCommand] }, 'backend');
 * ```
 */
export const userCommand = command_declare({
  name: 'user',
  aliases: ['users'],
  grammar: USER_GRAMMAR,
  help: {
    summary: "A CUBE's accounts: list, show and make them, and change a password or an email",
    description: "List the accounts of this CUBE, show one, make one where the CUBE allows it, and change a password or an email. Anybody may change their own; for another account CUBE takes it only from chris (sudo user passwd …, signed in as chris). disable, enable and remove are named here and refuse, because CUBE has no call for them: a function this CUBE does not have exits 69. Accounts from a directory (Authentik, LDAP) are changed there.",
    category: 'Admin',
    examples: ['user list', 'user inspect jack.bivowac', 'user passwd jack.bivowac', 'sudo user passwd jack.bivowac', 'user add jack.bivowac'],
  },
  handler: user_run,
});
