/**
 * @file The INDEX instrument: index movement, on the header's resting face.
 *
 * Index movement no command announces — the topology index, one feed's
 * first-visit walk, roster arrivals — is annunciated on the prompt and on
 * the status line as text. This instrument is where it is READ: a
 * permanent row on the resting face that says the index is current when
 * nothing moves (a quiet daemon says so; a blank would be a lie), and one
 * row per movement with a bar while something does. Same prompt context as
 * the status line, one source drawn twice; the bars wear the state hues
 * the listing façade already defines, never a raw colour.
 *
 * @module
 */

import { procOnDisk_format, type PromptContext, type JobsStateTelemetry } from '@fnndsc/menu';

/** What a press on the instrument does. */
export interface IndexInstrumentActs {
  /** The ERRORED figure was pressed: open the runs roster filtered to the feeds it counted. */
  errored_open?: () => void;
  /** Opens the runs roster on the feeds with cancelled jobs. */
  cancelled_open?: () => void;
}

/** The steady-state counts the daemon's telemetry heartbeat carries. */
export interface IndexCounts {
  jobs: number;
  feeds: number;
}

/** One movement the instrument shows: what it is, how far, and how it went. */
interface IndexRow {
  label: string;
  bar: { loaded: number; total: number; state: 'running' | 'done' | 'failed' } | null;
  value: string;
  title: string;
  degraded: boolean;
  /** A press the row carries at its end: its label, and what it does. */
  verb?: { label: string; title: string; act: () => void } | null;
}

/** An ETA for a readout: minutes above a minute, else seconds. */
function eta_format(ms: number): string {
  if (ms >= 60_000) return `${Math.max(1, Math.round(ms / 60_000))} MIN`;
  return `${Math.max(1, Math.round(ms / 1000))} S`;
}

/**
 * A moment as the reader's clock says it.
 *
 * @param epochMs - The moment, in epoch milliseconds.
 * @returns `15:42:10`.
 */
function clock_format(epochMs: number): string {
  return new Date(epochMs).toLocaleTimeString('en-GB', { hour12: false });
}

/** A count for a readout: thin-space groups, as the listing shows sizes. */
function count_format(n: number): string {
  return n.toLocaleString('en-US');
}

/** The header instrument for index movement. */
export class IndexInstrument {
  private readonly mount: HTMLElement;
  private counts: IndexCounts | null = null;
  private context: PromptContext | null = null;
  /** CUBE's pace from the heartbeat, milliseconds per 100-row page. */
  private msPerPage: number | null = null;
  /** Each walk's last observed count and when: the rate an ETA is read from. */
  private readonly walkSamples: Map<number, { loaded: number; at: number; rowsPerMs: number | null }> = new Map();
  private readonly clock: () => number;
  private readonly acts: IndexInstrumentActs;
  private state: JobsStateTelemetry | undefined = undefined;

  /**
   * @param mount - The element the rows are drawn into (`#index-instrument`).
   */
  constructor(mount: HTMLElement, clock: () => number = (): number => Date.now(), acts: IndexInstrumentActs = {}) {
    this.mount = mount;
    this.clock = clock;
    this.acts = acts;
    this.render();
  }

  /**
   * The lab's pulse, from the telemetry heartbeat.
   *
   * @param state - Jobs running and waiting, and the feeds that errored.
   */
  public state_show(state: JobsStateTelemetry): void {
    this.state = state;
    this.render();
  }

  /**
   * CUBE's pace, from the telemetry heartbeat: the fallback an ETA uses
   * before a walk has been observed moving.
   *
   * @param msPerPage - Milliseconds per 100-row page.
   */
  public pace_show(msPerPage: number): void {
    this.msPerPage = msPerPage;
    this.render();
  }

  /**
   * How long a walk has left: from its observed rate (rows per millisecond
   * across the last two counts), else from CUBE's pace with the walk's
   * window of four; null when neither is known.
   *
   * @param feedId - The walk.
   * @param loaded - Rows so far.
   * @param total - Rows in all.
   * @returns Milliseconds, or null.
   */
  private eta_compute(feedId: number, loaded: number, total: number): number | null {
    const now: number = this.clock();
    const previous = this.walkSamples.get(feedId);
    let rowsPerMs: number | null = previous?.rowsPerMs ?? null;
    if (previous !== undefined && loaded > previous.loaded && now > previous.at) {
      rowsPerMs = (loaded - previous.loaded) / (now - previous.at);
    }
    if (previous === undefined || loaded !== previous.loaded) this.walkSamples.set(feedId, { loaded, at: now, rowsPerMs });
    const remaining: number = Math.max(0, total - loaded);
    if (total <= 0) return null;
    if (rowsPerMs !== null && rowsPerMs > 0) return remaining / rowsPerMs;
    if (this.msPerPage !== null && this.msPerPage > 0) return Math.ceil(remaining / 100 / 4) * this.msPerPage;
    return null;
  }

  /**
   * The daemon's steady counts, from the telemetry heartbeat.
   *
   * @param counts - Jobs and feeds the index holds.
   */
  public counts_show(counts: IndexCounts): void {
    this.counts = counts;
    this.render();
  }

  /**
   * The prompt context: the movement in flight, if any, rides here.
   *
   * @param context - The engine-known prompt facts.
   */
  public promptContext_show(context: PromptContext): void {
    this.context = context;
    if (context.procIndex !== undefined) this.counts = { jobs: context.procIndex.jobs, feeds: context.procIndex.feeds };
    this.render();
  }

  /**
   * The rows the current facts call for: the INDEX row always, then one
   * per movement in flight.
   *
   * @returns The rows, in reading order.
   */
  public rows_compose(): IndexRow[] {
    const rows: IndexRow[] = [];
    const warmup = this.context?.procWarmup;
    const failures = this.context?.warmupFailures ?? [];
    const sweeping: boolean = warmup !== undefined && warmup.sweeping !== false;

    // The index row: what the index holds and whether anything ails it.
    rows.push(this.indexRow_compose(warmup, failures, sweeping));
    rows.push(...this.onDiskRows_compose(failures));

    // The lab's pulse: what is running, what waits, what went wrong. The
    // errored figure is a press: it opens the roster filtered to those feeds.
    if (this.state !== undefined) {
      const st = this.state;
      rows.push({
        label: 'RUNNING',
        bar: null,
        value: `${count_format(st.running)} IN ${count_format(st.runningFeeds)} FEEDS · SCHEDULED ${count_format(st.scheduled)}`,
        title: 'Jobs running and waiting across every feed the index holds, from the roster\'s own counters.',
        degraded: false,
        verb: this.acts.errored_open !== undefined
          ? { label: `ERRORED ${count_format(st.errored)} IN ${count_format(st.erroredFeeds)} FEEDS`, title: 'Open the runs roster filtered to the feeds with errored jobs.', act: this.acts.errored_open }
          : null,
      });
    }

    rows.push(...this.cancelledRows_compose());

    // Every feed's topology walk in flight, earliest first, and the walks
    // that stopped while their failure is remembered.
    for (const row of this.walkRows_compose(warmup)) rows.push(row);

    // The roster's own walk: the delta, or the ten-minute full walk.
    if (warmup?.roster !== undefined) {
      rows.push({
        label: 'ROSTER',
        bar: null,
        value: warmup.roster === 'full' ? 'FULL WALK · every feed the identity can see' : 'DELTA · feeds newer than the roster knows',
        title: 'The roster is being brought up to date; the listing answered from the cache and refreshes when arrivals land.',
        degraded: false,
      });
    }

    // Roster arrivals: feeds the index gained in the last half minute.
    const arrived: number[] = warmup?.arrived ?? [];
    if (arrived.length > 0) {
      rows.push({
        label: 'ARRIVED',
        bar: null,
        value: arrived.length <= 3 ? arrived.map((id: number): string => `FEED ${id}`).join(' · ') : `${arrived.length} FEEDS`,
        title: 'Feeds the roster gained: created here, or shared with this identity.',
        degraded: false,
      });
    }
    return rows;
  }

  /**
   * The INDEX row: what the index holds, and whether anything ails it (failed, sweeping, or whole and current).
   *
   * @param warmup - The warmup the context carries.
   * @param failures - The warmups that failed.
   * @param sweeping - Whether the topology index is being built.
   * @returns The row.
   */
  private indexRow_compose(warmup: PromptContext['procWarmup'], failures: NonNullable<PromptContext['warmupFailures']>, sweeping: boolean): IndexRow {
    const holds: string = this.counts !== null
      ? `${count_format(this.counts.jobs)} JOBS · ${count_format(this.counts.feeds)} FEEDS`
      : '';
    if (failures.length > 0) {
      return {
        label: 'INDEX',
        bar: null,
        value: `${holds}${holds ? ' · ' : ''}FAILED: ${failures.map((f) => f.label.toUpperCase()).join(' ')}`,
        title: failures.map((f) => `${f.label}: ${f.message}`).join('\n'),
        degraded: true,
      };
    } else if (sweeping && warmup !== undefined) {
      return this.sweepRow_compose(warmup);
    } else {
      return {
        label: 'INDEX',
        bar: null,
        value: holds ? `${holds} · CURRENT` : 'CURRENT',
        title: 'Nothing is moving: the process index is whole and current.',
        degraded: false,
      };
    }
  }

  /**
   * The INDEX row while the index is being built: feeds indexed of all of them (jobs, from an older daemon), and,
   * while a failed walk waits to be tried again, RETRYING with the try and its time: a retry is the index going on,
   * never a failure, so the bar keeps its running hue.
   *
   * @param warmup - The warmup the context carries.
   * @returns The row.
   */
  private sweepRow_compose(warmup: NonNullable<PromptContext['procWarmup']>): IndexRow {
    const total: string = warmup.total !== undefined ? count_format(warmup.total) : '?';
    const counted: string = warmup.unit === 'feeds'
      ? `FEEDS ${count_format(warmup.loaded)} / ${total} INDEXED`
      : `SWEEP ${count_format(warmup.loaded)} / ${total}`;
    const bar: IndexRow['bar'] = { loaded: warmup.loaded, total: warmup.total ?? 0, state: warmup.state === 'failed' ? 'failed' : 'running' };
    if (warmup.retry !== undefined && warmup.state !== 'failed') {
      const at: string = clock_format(warmup.retry.nextAt);
      return {
        label: 'INDEX',
        bar,
        value: `${counted} · RETRYING · TRY ${String(warmup.retry.attempt)} AT ${at}`,
        title: `A feed's walk failed: ${warmup.retry.error}. Every walk pauses and tries again at ${at} (try ${String(warmup.retry.attempt)}); the other feeds go on after it. \`proc retry\` tries now.`,
        degraded: false,
      };
    }
    return {
      label: 'INDEX',
      bar,
      value: `${counted} · ${(warmup.state ?? 'cold').toUpperCase()}`,
      title: warmup.unit === 'feeds'
        ? 'The topology index: every roster feed\'s jobs, read feed by feed.'
        : 'The global topology sweep: every plugin instance CUBE holds, walked page by page.',
      degraded: warmup.state === 'failed',
    };
  }

  /**
   * The ON DISK row: what of the index is kept on disk, while saving works. A failed write is the INDEX row's
   * FAILED: ON DISK instead, so the row is not drawn then.
   *
   * @param failures - The warmups that failed.
   * @returns The row, or none.
   */
  private onDiskRows_compose(failures: NonNullable<PromptContext['warmupFailures']>): IndexRow[] {
    const kept = this.context?.procOnDisk;
    if (kept === undefined || failures.some((f): boolean => f.label === 'On disk')) return [];
    return [{
      label: 'ON DISK',
      bar: null,
      value: procOnDisk_format(kept),
      title: `The /proc index kept on disk: its size, the feeds saved, and the last write (${kept.writtenAt}). A daemon that restarts takes it back and walks only the feeds it lacks.`,
      degraded: false,
    }];
  }

  /**
   * A row for every feed's topology walk in flight, earliest first, and for each walk that stopped while its failure is
   * remembered; the ETA samples of walks no longer in flight are let go first.
   *
   * @param warmup - The warmup the context carries.
   * @returns The rows.
   */
  private walkRows_compose(warmup: PromptContext['procWarmup']): IndexRow[] {
    const rows: IndexRow[] = [];
    const walks = warmup?.feeds ?? (warmup?.feed !== undefined ? [warmup.feed] : []);
    for (const known of Array.from(this.walkSamples.keys())) {
      if (!walks.some((w): boolean => w.id === known)) this.walkSamples.delete(known);
    }
    for (const feed of walks) {
      const total: string = feed.total > 0 ? count_format(feed.total) : '?';
      if (feed.failed !== undefined) {
        rows.push({
          label: `FEED ${feed.id}`,
          bar: { loaded: feed.loaded, total: feed.total, state: 'failed' },
          value: `FAILED AT ${count_format(feed.loaded)} / ${total} · ${feed.failed.toUpperCase()}`,
          title: 'The walk stopped; the next visit to the feed starts it again.',
          degraded: true,
        });
      } else {
        const eta: number | null = this.eta_compute(feed.id, feed.loaded, feed.total);
        rows.push({
          label: `FEED ${feed.id}`,
          bar: { loaded: feed.loaded, total: feed.total, state: 'running' },
          value: `INDEXING ${count_format(feed.loaded)} / ${total}${eta !== null ? ` · ETA ${eta_format(eta)}` : ''}`,
          title: 'A feed is being indexed on its first visit; it opens when the walk lands.',
          degraded: false,
        });
      }
    }
    return rows;
  }

  /**
   * The cancelled jobs, when there are any: a cancelled job is work nobody
   * has, and most are ChRIS giving up on one it could not start.
   *
   * @returns The row, or none.
   */
  private cancelledRows_compose(): IndexRow[] {
    const cancelled: number = this.state?.cancelled ?? 0;
    if (cancelled === 0) return [];
    const roster_open: (() => void) | undefined = this.acts.cancelled_open;
    return [{
      label: 'CANCELLED',
      bar: null,
      value: `${count_format(cancelled)} IN ${count_format(this.state?.cancelledFeeds ?? 0)} FEEDS`,
      title: 'Jobs that were cancelled, by a person or by ChRIS when it could not run them.',
      degraded: false,
      verb: roster_open === undefined ? null : { label: 'SHOW', title: 'Open the runs roster filtered to the feeds whose jobs were cancelled.', act: roster_open },
    }];
  }

  /** Draws the rows. */
  private render(): void {
    const rows: IndexRow[] = this.rows_compose();
    this.mount.replaceChildren();
    for (const row of rows) {
      const line: HTMLDivElement = document.createElement('div');
      line.className = 'index-row telemetry-row';
      line.classList.toggle('status-degraded', row.degraded);
      line.title = row.title;
      const label: HTMLSpanElement = document.createElement('span');
      label.className = 'telemetry-label';
      label.textContent = row.label;
      line.appendChild(label);
      if (row.bar !== null) {
        const track: HTMLSpanElement = document.createElement('span');
        track.className = `index-bar listing-progress listing-progress-${row.bar.state}`;
        const fill: HTMLSpanElement = document.createElement('span');
        fill.className = 'listing-progress-fill';
        const percent: number = row.bar.total > 0 ? Math.min(100, Math.round((row.bar.loaded / row.bar.total) * 100)) : 0;
        fill.style.width = `${percent}%`;
        track.appendChild(fill);
        line.appendChild(track);
      }
      const value: HTMLSpanElement = document.createElement('span');
      value.className = 'telemetry-value';
      value.textContent = row.value;
      line.appendChild(value);
      if (row.verb !== undefined && row.verb !== null) {
        const press: HTMLButtonElement = document.createElement('button');
        press.type = 'button';
        press.className = 'index-verb pacs-capsule';
        press.textContent = row.verb.label;
        press.title = row.verb.title;
        press.addEventListener('click', row.verb.act);
        line.appendChild(press);
      }
      this.mount.appendChild(line);
    }
  }
}
