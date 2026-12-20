/**
 * @file A long transfer that reports itself: the discovery image's bytes, as
 * they pass from Red Hat into the bucket, said as so many of so many
 * megabytes and how fast.
 *
 * A gigabyte at a few hundred kilobytes a second takes an hour. A step that
 * says nothing for that long reads LAST HEARD on every surface (the three
 * minute rule in `@fnndsc/menu` `activity.ts`), so the transfer says how far
 * it has come as it goes: the step's live detail at most every five seconds,
 * and a log line on each twentieth of the whole and at least once a minute,
 * so the log is not flooded and the step is never silent for long.
 *
 * Key components:
 * - `TransferWatch`: counts bytes and decides when a report is due.
 * - `transfer_watch`: a stream that passes the bytes through, counting them.
 * - `transferSay_make`: a report said through a step's wait, or its log.
 * - `rate_text`: bytes a second, in words (`270 KB/s`).
 *
 * Typical usage:
 * ```ts
 * const body: Readable = transfer_watch(image.body, image.length ?? null, transferSay_make(call));
 * await api.object_put(bucket, object, body, image.length);
 * ```
 *
 * Dependencies: Node.js streams. Sizes are bytes; a megabyte is a million.
 *
 * @module
 */
import { Transform, type Readable, type TransformCallback } from 'node:stream';

import { progress_text, type ActivityCount } from '@fnndsc/menu';

import type { BuildCall } from './builder.js';

/** The shortest time between two reports, in milliseconds. */
export const TRANSFER_REPORT_MS: number = 5_000;

/** A log line goes out at each step of this fraction of the whole. */
export const TRANSFER_LOG_STEP: number = 0.05;

/** The longest time between two log lines, in milliseconds: well under the three-minute stale rule. */
export const TRANSFER_LOG_MS: number = 60_000;

/** Bytes in a megabyte, and in a kilobyte. */
const MB_BYTES: number = 1_000_000;
const KB_BYTES: number = 1_000;

/** Milliseconds in a second. */
const SECOND_MS: number = 1_000;

/**
 * One report of a transfer: how far, in words and counted, and whether it goes in the log.
 *
 * @example
 * ```ts
 * const report: TransferReport = { text: '210 of 1,100 MB · 270 KB/s', count: { current: 210, total: 1100, unit: 'MB' }, logged: true };
 * ```
 */
export interface TransferReport {
  /** The line: `210 of 1,100 MB · 270 KB/s`. */
  readonly text: string;
  /** How far, in whole megabytes. */
  readonly count: ActivityCount;
  /** Whether the line goes in the log as well as on the step. */
  readonly logged: boolean;
}

/** Where a report goes. */
export type TransferSay = (report: TransferReport) => void;

/**
 * Bytes a second, in words.
 *
 * @param bytesPerSecond - The rate.
 * @returns `270 KB/s`, `2.4 MB/s`.
 *
 * @example
 * ```ts
 * rate_text(270_000); // '270 KB/s'
 * ```
 */
export function rate_text(bytesPerSecond: number): string {
  if (bytesPerSecond >= MB_BYTES) return `${(bytesPerSecond / MB_BYTES).toFixed(1)} MB/s`;
  return `${Math.round(bytesPerSecond / KB_BYTES).toLocaleString('en-US')} KB/s`;
}

/**
 * Counts a transfer's bytes and says how far it has come when a report is due:
 * once at the start, then no more often than every five seconds, a log line on
 * each twentieth of the whole or once a minute, and once at the end.
 *
 * @example
 * ```ts
 * const watch: TransferWatch = new TransferWatch(1_100_000_000, (report: TransferReport): void => { console.log(report.text); });
 * watch.bytes_take(65_536);
 * watch.end_say();
 * ```
 */
export class TransferWatch {
  /** The transfer's length in bytes, or null when not known. */
  private readonly total: number | null;
  /** Where each report goes. */
  private readonly say: TransferSay;
  /** The clock, epoch milliseconds. */
  private readonly now: () => number;
  /** When the watch began. */
  private readonly startAt: number;
  /** Bytes so far. */
  private bytes: number = 0;
  /** When the last report went. */
  private reportAt: number;
  /** How many bytes had passed at the last report. */
  private reportBytes: number = 0;
  /** When the last log line went. */
  private loggedAt: number;
  /** Which twentieth of the whole the last log line was in. */
  private loggedStep: number = 0;

  /**
   * Starts a watch, and says so.
   *
   * @param total - The transfer's length in bytes, or null when not known.
   * @param say - Where each report goes.
   * @param now - The clock, epoch milliseconds.
   */
  constructor(total: number | null, say: TransferSay, now: () => number = Date.now) {
    this.total = total;
    this.say = say;
    this.now = now;
    this.startAt = now();
    this.reportAt = this.startAt;
    this.loggedAt = this.startAt;
    this.report_send(this.startAt, true, null);
  }

  /**
   * Counts bytes that passed, and reports when one is due.
   *
   * @param count - How many.
   */
  bytes_take(count: number): void {
    this.bytes += count;
    const at: number = this.now();
    if (at - this.reportAt < TRANSFER_REPORT_MS) return;
    const step: number = this.step_derive();
    this.report_send(at, step > this.loggedStep || at - this.loggedAt >= TRANSFER_LOG_MS, (this.bytes - this.reportBytes) / ((at - this.reportAt) / SECOND_MS));
  }

  /** Says the end in the log: how much passed, and how fast on the whole. */
  end_say(): void {
    const at: number = this.now();
    const took: number = (at - this.startAt) / SECOND_MS;
    this.report_send(at, true, took > 0 ? this.bytes / took : null);
  }

  /**
   * Which twentieth of the whole the bytes so far are in; 0 when the whole is not known.
   *
   * @returns The step.
   */
  private step_derive(): number {
    return this.total === null || this.total <= 0 ? 0 : Math.floor(this.bytes / this.total / TRANSFER_LOG_STEP);
  }

  /**
   * Sends one report.
   *
   * @param at - Its time.
   * @param logged - Whether it goes in the log.
   * @param rate - Bytes a second, or null when not yet known.
   */
  private report_send(at: number, logged: boolean, rate: number | null): void {
    const count: ActivityCount = { current: Math.floor(this.bytes / MB_BYTES), total: this.total === null ? null : Math.round(this.total / MB_BYTES), unit: 'MB' };
    const text: string = rate === null ? progress_text(count) : `${progress_text(count)} · ${rate_text(rate)}`;
    this.reportAt = at;
    this.reportBytes = this.bytes;
    if (logged) { this.loggedAt = at; this.loggedStep = this.step_derive(); }
    this.say({ text, count, logged });
  }
}

/**
 * A stream that passes a transfer's bytes through, counting them, and says the end when they have all passed.
 *
 * @param body - The bytes.
 * @param total - Their length, or null when not known.
 * @param say - Where each report goes.
 * @param now - The clock, epoch milliseconds.
 * @returns The same bytes, counted on the way.
 *
 * @example
 * ```ts
 * await api.object_put(bucket, object, transfer_watch(image.body, image.length ?? null, transferSay_make(call)), image.length);
 * ```
 */
export function transfer_watch(body: Readable, total: number | null, say: TransferSay, now: () => number = Date.now): Readable {
  const watch: TransferWatch = new TransferWatch(total, say, now);
  const counted: Transform = new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback): void {
      watch.bytes_take(chunk.length);
      done(null, chunk);
    },
    flush(done: TransformCallback): void {
      watch.end_say();
      done();
    },
  });
  body.on('error', (error: Error): void => { counted.destroy(error); });
  return body.pipe(counted);
}

/**
 * Where a step's transfer reports go: its wait, which keeps the line and the count on the step's record (and logs
 * the line when the report says so), or its log alone when the step has no wait.
 *
 * @param call - The step.
 * @returns Where each report goes.
 *
 * @example
 * ```ts
 * const say: TransferSay = transferSay_make(call);
 * ```
 */
export function transferSay_make(call: BuildCall): TransferSay {
  return (report: TransferReport): void => {
    if (call.wait_say !== undefined) call.wait_say(report.text, { progress: report.count, logged: report.logged });
    else if (report.logged) call.log(report.text);
  };
}
