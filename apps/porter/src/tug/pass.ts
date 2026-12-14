/**
 * @file tug's one-time passes: the token on the address tug opens, taken once for the door's cookie.
 *
 * tug has no login screen. Starting it (or asking a running one, `tug` again) makes a pass, and the address it
 * prints or opens carries it (`/?token=…`). The first load takes the pass for an HttpOnly, SameSite=Strict cookie and
 * the pass is gone: a second use is refused, and so is one older than its ten minutes. The pass exists because other
 * accounts on a shared host reach this loopback too, and any web page can send a request to it; it is kept only as its
 * SHA-256, never as itself.
 *
 * Key components:
 * - TugPasses: the passes out, made and taken.
 * - TUG_PASS_MS: how long a pass waits to be taken.
 *
 * Typical usage:
 * ```ts
 * const passes: TugPasses = new TugPasses();
 * const pass: string = passes.pass_mint();
 * passes.pass_take(pass); // true, once
 * ```
 *
 * Dependencies: node:crypto.
 *
 * @module
 */

import { createHash, randomBytes } from 'node:crypto';

/** How long a pass waits to be taken: ten minutes, then `tug` again makes another. */
export const TUG_PASS_MS: number = 10 * 60_000;

/**
 * The SHA-256 of a pass, as it is kept.
 *
 * @param pass - The pass.
 * @returns Its hash, hex.
 */
function pass_hash(pass: string): string {
  return createHash('sha256').update(pass, 'utf8').digest('hex');
}

/**
 * The passes out: each kept as its hash with when it lapses, and dropped when taken.
 *
 * @example
 * ```ts
 * const passes: TugPasses = new TugPasses(() => Date.now());
 * ```
 */
export class TugPasses {
  /** The passes out: hash to when it lapses, in ms. */
  private readonly held: Map<string, number> = new Map();
  /** The clock, in ms. */
  private readonly now: () => number;

  /**
   * Holds no pass yet.
   *
   * @param now - The clock, in ms (a test steps its own).
   */
  constructor(now: () => number = (): number => Date.now()) {
    this.now = now;
  }

  /**
   * Makes a pass: 32 random bytes, URL-safe.
   *
   * @returns The pass, to put on the address once; it is not kept.
   *
   * @example
   * ```ts
   * const url: string = `http://127.0.0.1:4182/?token=${passes.pass_mint()}`;
   * ```
   */
  pass_mint(): string {
    const pass: string = randomBytes(32).toString('base64url');
    // Lapsed passes go as a new one is made: the map never holds more than the addresses printed meanwhile.
    for (const [hash, lapses] of this.held) if (lapses <= this.now()) this.held.delete(hash);
    this.held.set(pass_hash(pass), this.now() + TUG_PASS_MS);
    return pass;
  }

  /**
   * Takes a pass: true once, for a pass made here and not lapsed; it is gone after, whatever the answer.
   *
   * @param pass - The pass the address carried.
   * @returns True when it lets the browser in.
   *
   * @example
   * ```ts
   * if (!passes.pass_take(token)) return reply.code(401).send(refused);
   * ```
   */
  pass_take(pass: string): boolean {
    const hash: string = pass_hash(pass);
    const lapses: number | undefined = this.held.get(hash);
    this.held.delete(hash);
    return lapses !== undefined && lapses > this.now();
  }
}
