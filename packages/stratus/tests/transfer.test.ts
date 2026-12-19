/**
 * @file The discovery image's transfer reports itself: bounded, counted, and never silent for long.
 */
import { describe, expect, it } from '@jest/globals';
import { Readable } from 'node:stream';

import { FakeBuildWorld, FakeCloudBuilder, FAKE_ISO } from '../src/cloud/fake/builder.js';
import type { BuildCall, WaitSaid } from '../src/cloud/builder.js';
import { rate_text, transfer_watch, TransferWatch, TRANSFER_LOG_MS, TRANSFER_REPORT_MS, type TransferReport } from '../src/cloud/transfer.js';

const MB: number = 1_000_000;

describe('a transfer that reports itself', () => {
  it('says how far and how fast, at most every five seconds, and logs each twentieth', () => {
    let clock: number = 0;
    const reports: TransferReport[] = [];
    const watch: TransferWatch = new TransferWatch(1100 * MB, (report: TransferReport): void => { reports.push(report); }, (): number => clock);
    // 1,100 MB in 1 MB chunks, one a second: far more chunks than reports.
    for (let chunk: number = 0; chunk < 1100; chunk++) { clock += 1_000; watch.bytes_take(MB); }
    watch.end_say();
    expect(reports[0]).toEqual({ text: '0 of 1,100 MB', count: { current: 0, total: 1100, unit: 'MB' }, logged: true });
    expect(reports.find((report: TransferReport): boolean => report.count.current === 210)?.text).toBe('210 of 1,100 MB · 1.0 MB/s');
    expect(reports.at(-1)).toMatchObject({ text: '1,100 of 1,100 MB · 1.0 MB/s', logged: true });
    // A report every five seconds of the 1,100, plus the start and the end.
    expect(reports.length).toBeLessThanOrEqual(1100_000 / TRANSFER_REPORT_MS + 2);
    // A log line on each twentieth (55 s apart here, under the minute), plus the start and the end.
    const logged: TransferReport[] = reports.filter((report: TransferReport): boolean => report.logged);
    expect(logged.length).toBeGreaterThanOrEqual(20);
    expect(logged.length).toBeLessThanOrEqual(23);
  });

  it('logs at least once a minute when a twentieth takes longer, so the step is never silent for three', () => {
    let clock: number = 0;
    const logged: number[] = [];
    // 270 KB/s: a twentieth of 1,100 MB takes over three minutes.
    const watch: TransferWatch = new TransferWatch(1100 * MB, (report: TransferReport): void => { if (report.logged) logged.push(clock); }, (): number => clock);
    for (let second: number = 0; second < 1_200; second++) { clock += 1_000; watch.bytes_take(270_000); }
    const gaps: number[] = logged.slice(1).map((at: number, index: number): number => at - (logged[index] as number));
    expect(Math.max(...gaps)).toBeLessThanOrEqual(TRANSFER_LOG_MS);
    // A line a minute, one on each of the six twentieths reached, and the start.
    expect(logged.length).toBeLessThanOrEqual(1_200_000 / TRANSFER_LOG_MS + 6 + 1);
  });

  it('counts without a total when the length is not known', () => {
    let clock: number = 0;
    const reports: TransferReport[] = [];
    const watch: TransferWatch = new TransferWatch(null, (report: TransferReport): void => { reports.push(report); }, (): number => clock);
    clock += 6_000;
    watch.bytes_take(1_620_000);
    expect(reports.at(-1)).toMatchObject({ text: '1 MB · 270 KB/s', count: { current: 1, total: null, unit: 'MB' } });
  });

  it('passes every byte through a stream, counting them, and says the end', async () => {
    const reports: TransferReport[] = [];
    const chunks: Buffer[] = [Buffer.alloc(3), Buffer.alloc(4)];
    const counted: Readable = transfer_watch(Readable.from(chunks), 7, (report: TransferReport): void => { reports.push(report); });
    let bytes: number = 0;
    for await (const chunk of counted) bytes += (chunk as Buffer).length;
    expect(bytes).toBe(7);
    expect(reports.map((report: TransferReport): boolean => report.logged)).toEqual([true, true]);
  });

  it('says a rate in kilobytes or megabytes a second', () => {
    expect([rate_text(270_000), rate_text(2_400_000), rate_text(1_234_567)]).toEqual(['270 KB/s', '2.4 MB/s', '1.2 MB/s']);
  });
});

describe('the fake cloud\'s image copy', () => {
  it('reports in chunks, bounded, through the step\'s wait with its count', async () => {
    const said: Array<{ text: string; said: WaitSaid | undefined }> = [];
    const lines: string[] = [];
    const call: BuildCall = {
      log: (line: string): void => { lines.push(line); }, signal: new AbortController().signal,
      wait_say: (text: string, options?: WaitSaid): void => { said.push({ text, said: options }); },
    };
    await new FakeCloudBuilder(new FakeBuildWorld()).iso_store({ cluster: 'trial', url: 'https://img', region: 'r', compartmentId: 'c' }, call);
    expect(said.length).toBeGreaterThan(2);
    expect(said.length).toBeLessThan(FAKE_ISO.chunks);
    expect(said[0]?.said).toEqual({ progress: { current: 0, total: 1100, unit: 'MB' }, logged: true });
    expect(said.at(-1)?.text).toBe('1,100 of 1,100 MB · 5.5 MB/s');
    expect(said.some((one): boolean => one.said?.logged === false)).toBe(true);
    expect(lines).toEqual(['stored trial-discovery.iso in stratus-iso, linked for 7 days']);
  });
});
