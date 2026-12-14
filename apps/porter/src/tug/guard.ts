/**
 * @file Where a request to tug says it is going, and where it came from.
 *
 * tug answers only as this machine's loopback at its own port. Every request, the wire's upgrade included, must name
 * that in its `Host` (`127.0.0.1:<port>`, `localhost:<port>`, `[::1]:<port>`): a page on another site that has had
 * its own name pointed at 127.0.0.1 (DNS rebinding) sends its own name, and is refused. A request that says where it
 * came from (`Origin`) must say the same address; and one that changes something while it carries tug's cookie must
 * say where it came from at all. A program with no cookie (a second `tug` asking for a pass) is not a browser being
 * steered, and is asked only its `Host`.
 *
 * Key components:
 * - tugHosts_list: the `Host` values tug answers to at a port.
 * - tugRequest_refusal: why a request is refused, or null.
 *
 * Typical usage:
 * ```ts
 * const refused: string | null = tugRequest_refusal(request.headers, request.method, port, carried);
 * ```
 *
 * Dependencies: porter's origin rules (origin.ts).
 *
 * @module
 */

import { method_isSafe, originHeader_read } from '../origin.js';

/**
 * A request's headers, as far as the guard reads them.
 *
 * @example
 * ```ts
 * const headers: GuardHeaders = { host: '127.0.0.1:4182', origin: 'http://127.0.0.1:4182' };
 * ```
 */
export interface GuardHeaders {
  /** The `Host` it named. */
  readonly host?: string | undefined;
  /** The `Origin` it said it came from, as it arrived. */
  readonly origin?: string | string[] | undefined;
}

/**
 * The `Host` values tug answers to: its loopback names at its port.
 *
 * @param port - The port tug listens on.
 * @returns `127.0.0.1:<port>`, `localhost:<port>`, `[::1]:<port>`.
 *
 * @example
 * ```ts
 * tugHosts_list(4182); // ['127.0.0.1:4182', 'localhost:4182', '[::1]:4182']
 * ```
 */
export function tugHosts_list(port: number): string[] {
  return ['127.0.0.1', 'localhost', '[::1]'].map((name: string): string => `${name}:${String(port)}`);
}

/**
 * Why a request is refused, or null when tug takes it.
 *
 * @param headers - Its `Host` and `Origin`.
 * @param method - Its method.
 * @param port - The port tug listens on.
 * @param cookieCarried - Whether it carries tug's cookie.
 * @returns The refusal's words, or null.
 *
 * @example
 * ```ts
 * tugRequest_refusal({ host: 'evil.example:4182' }, 'GET', 4182, false); // 'tug answers only as …'
 * ```
 */
export function tugRequest_refusal(headers: GuardHeaders, method: string | undefined, port: number, cookieCarried: boolean): string | null {
  const hosts: string[] = tugHosts_list(port);
  const host: string = (headers.host ?? '').toLowerCase();
  if (!hosts.includes(host)) return `tug answers only as ${hosts.join(', ')}, not ${headers.host ?? 'a request that names no host'}`;
  const origins: string[] = hosts.map((one: string): string => `http://${one}`);
  if (headers.origin !== undefined) {
    const origin: string | null = originHeader_read(headers.origin);
    if (origin === null || !origins.includes(origin)) return `tug takes no request from ${Array.isArray(headers.origin) ? headers.origin.join(', ') : headers.origin}: only from ${origins.join(', ')}`;
    return null;
  }
  if (cookieCarried && !method_isSafe(method)) return 'tug takes no change on its cookie from a request that does not say where it came from';
  return null;
}
