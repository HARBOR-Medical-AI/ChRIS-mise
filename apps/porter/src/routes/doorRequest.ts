/**
 * @file What the door reads off a request by itself: its bearer token, its cookie, and how it wants answering.
 *
 * Pure readers over a request's headers, shared by every route and by the wire's upgrade: none of them asks a
 * store, so whether the door still stands by what a cookie names is the context's question (`requestGrant_read`),
 * not these.
 *
 * Key components:
 * - bearer_extract: the token a request presents as a bearer.
 * - cookie_carried: whether a request carries the door's cookie at all.
 * - cookieGrant_read: the key and grant a signed door cookie names.
 * - request_wantsJson: whether a request would rather be answered in JSON.
 * - CookieHeaders: a request's headers, as far as the door's cookie is concerned.
 *
 * Typical usage:
 * ```ts
 * const named: GrantNamed | null = cookieGrant_read(request.headers.cookie, config.secret);
 * if (request_wantsJson(request)) return { ok: true };
 * ```
 *
 * Dependencies: `@fastify/cookie`'s unsign, the door's cookie name (door.ts) and the grant cookie's form (grants.ts).
 *
 * @module
 */

import { unsign as cookie_unsign } from '@fastify/cookie';
import type { FastifyRequest } from 'fastify';

import { DOOR_COOKIE } from '../door.js';
import { grantCookie_read, type GrantNamed } from '../grants.js';

/**
 * A request's headers, as far as the door's cookie is concerned.
 *
 * @example
 * ```ts
 * const headers: CookieHeaders = { cookie: 'porter=…' };
 * ```
 */
export interface CookieHeaders {
  /** The raw `Cookie` header. */
  cookie?: string | undefined;
}

/**
 * The token a request presents as a bearer.
 *
 * @param request - The request.
 * @returns The token, or null when there is no `Authorization: Bearer` header.
 *
 * @example
 * ```ts
 * bearer_extract(request); // 'pdt_…' or null
 * ```
 */
export function bearer_extract(request: FastifyRequest): string | null {
  const header: string = request.headers.authorization ?? '';
  const match: RegExpMatchArray | null = /^Bearer\s+(\S+)$/i.exec(header);
  return match === null ? null : (match[1] as string);
}

/**
 * Whether a request carries the door's cookie at all, valid or not: what a
 * browser attaches by itself, which is what makes a request one that must
 * say where it came from.
 *
 * @param cookieHeader - The raw `Cookie` request header.
 * @param name - The cookie's name: porter's by default, tug's in tug.
 * @returns True when a cookie of the door's name is among them.
 *
 * @example
 * ```ts
 * cookie_carried(request.headers.cookie); // true
 * ```
 */
export function cookie_carried(cookieHeader: string | undefined, name: string = DOOR_COOKIE): boolean {
  if (cookieHeader === undefined) return false;
  return cookieHeader.split(';').some((part: string): boolean => part.slice(0, Math.max(0, part.indexOf('='))).trim() === name);
}

/**
 * Reads the door's cookie out of a request's `Cookie` header: signed by
 * this door, and of the form a grant is.
 *
 * @param cookieHeader - The raw `Cookie` header.
 * @param secret - The door's signing key.
 * @param name - The cookie's name: porter's by default, tug's in tug.
 * @returns The key and the grant it names, or null.
 *
 * @example
 * ```ts
 * cookieGrant_read(request.headers.cookie, config.secret); // { key, id }
 * ```
 */
export function cookieGrant_read(cookieHeader: string | undefined, secret: string, name: string = DOOR_COOKIE): GrantNamed | null {
  if (cookieHeader === undefined) return null;
  // The one cookie wanted, out of a header that may carry any number: the
  // plugin parses only for a request it decorated, and an upgrade has none.
  let raw: string | undefined;
  for (const part of cookieHeader.split(';')) {
    const cut: number = part.indexOf('=');
    if (cut === -1) continue;
    if (part.slice(0, cut).trim() !== name) continue;
    try {
      raw = decodeURIComponent(part.slice(cut + 1).trim());
    } catch {
      return null;
    }
    break;
  }
  if (raw === undefined) return null;
  const checked = cookie_unsign(raw, secret);
  // Signed by this door, and of the form a grant is: a bare key from before grants is no longer let in.
  return checked.valid && checked.value !== null ? grantCookie_read(checked.value) : null;
}

/**
 * Whether a request would rather be answered in JSON than sent somewhere.
 *
 * @param request - The request.
 * @returns True for a JSON body, or an `Accept` that names JSON and not HTML.
 *
 * @example
 * ```ts
 * return request_wantsJson(request) ? { ok: true } : reply.redirect('/login', 303);
 * ```
 */
export function request_wantsJson(request: FastifyRequest): boolean {
  const contentType: string = request.headers['content-type'] ?? '';
  const accept: string = request.headers.accept ?? '';
  return contentType.includes('application/json') || (accept.includes('application/json') && !accept.includes('text/html'));
}
