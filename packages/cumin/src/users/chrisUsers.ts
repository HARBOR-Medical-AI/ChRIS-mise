/**
 * @file ChRIS user identity resource access.
 *
 * @module
 */

import { chrisConnection } from '../connect/chrisConnection.js';
import {
  client_adminUrlEnsure,
  listData_get,
  itemData_get,
  type Client,
  type User,
  type UserGroupList,
  shape_build,
  type Shape,
} from '../chrisapi/adapter.js';
import { collectionPage_wrap, listPages_drain, type ListPage } from '../chrisapi/contract.js';
import { errorStack } from '../error/errorStack.js';
import { Result, Ok, Err } from '../utils/result.js';
import { CHRIS_GROUP_SHAPE, type ChrisGroup } from '../groups/chrisGroups.js';

/**
 * Represents the currently authenticated ChRIS user.
 */
export interface ChrisUser {
  id: number;
  username: string;
  email: string;
  is_staff: boolean;
}

/** The signed-in user as CUBE answers: the id is used as a number and the name as text (a path, a passwd line). */
export const CHRIS_USER_SHAPE: Shape<ChrisUser> = shape_build<ChrisUser>('the current user')(['id', 'number'], ['username', 'string']);

/**
 * Represents the authenticated ChRIS user and their CUBE group memberships.
 *
 * @property user - The currently authenticated user.
 * @property groups - Every CUBE group to which the user belongs.
 */
export interface ChrisIdentity {
  user: ChrisUser;
  groups: ChrisGroup[];
}

/**
 * Verifies that the current CUBE identity may use the local-account endpoint.
 *
 * @returns Success when the current identity has an administrative CUBE link.
 */
export async function localAccount_adminAccessEnsure(): Promise<Result<void>> {
  try {
    const client: Client | null = await chrisConnection.client_get();
    if (!client) throw new Error('Not connected to ChRIS. Please log in.');
    if (!await client_adminUrlEnsure(client)) {
      throw new Error('Administrator privileges are required.');
    }
    return Ok(undefined);
  } catch (error: unknown) {
    errorStack.stack_push('error', error instanceof Error ? error.message : String(error));
    return Err();
  }
}

/** Current user data paired with its ChrisAPI resource. */
interface CurrentUserResource {
  resource: User;
  user: ChrisUser;
}

/**
 * Resolves the current user resource and its typed domain data.
 *
 * @returns The paired ChrisAPI resource and user data, or Err when unavailable.
 */
async function currentUserResource_get(): Promise<Result<CurrentUserResource>> {
  try {
    const client: Client | null = await chrisConnection.client_get();
    if (!client) {
      errorStack.stack_push('error', 'Not connected to ChRIS. Please log in.');
      return Err();
    }

    const resource: User = await client.getUser();
    const user: ChrisUser | null = itemData_get(resource, CHRIS_USER_SHAPE);
    if (!user) {
      errorStack.stack_push('error', 'Current user response carried no data.');
      return Err();
    }
    return Ok({ resource, user });
  } catch (error: unknown) {
    const msg: string = error instanceof Error ? error.message : String(error);
    errorStack.stack_push('error', `Failed to fetch current user: ${msg}`);
    return Err();
  }
}

/**
 * Fetches the currently authenticated user from ChRIS CUBE.
 *
 * @returns A Result containing ChrisUser, or Err on failure.
 */
export async function currentUser_get(): Promise<Result<ChrisUser>> {
  const current: Result<CurrentUserResource> = await currentUserResource_get();
  return current.ok ? Ok(current.value.user) : Err();
}

/**
 * Fetches the authenticated user together with all CUBE group memberships.
 *
 * @returns A Result containing the current user and their groups, or Err on
 *   connection, user, or membership lookup failure.
 */
export async function currentIdentity_get(): Promise<Result<ChrisIdentity>> {
  const current: Result<CurrentUserResource> = await currentUserResource_get();
  if (!current.ok) return Err();

  try {
    const membershipPageSize: number = 1000;
    const groups: ChrisGroup[] = await listPages_drain(
      async (offset: number, limit: number): Promise<ListPage<ChrisGroup>> => {
        const groupList: UserGroupList = await current.value.resource.getGroups({ limit, offset });
        return collectionPage_wrap(groupList, listData_get(groupList, CHRIS_GROUP_SHAPE));
      },
      { pageSize: membershipPageSize },
    );
    return Ok({ user: current.value.user, groups });
  } catch (error: unknown) {
    const msg: string = error instanceof Error ? error.message : String(error);
    errorStack.stack_push('error', `Failed to fetch current identity: ${msg}`);
    return Err();
  }
}
