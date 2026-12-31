/**
 * @file A scene whose canvas the browser took away: hidden, given a moment,
 * replaced once, and said to be beyond drawing when a new one is lost too.
 */
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import { CanvasStanding, RENEW_REST_MS, RESTORE_WAIT_MS, type SceneStanding, type WatchedCanvas } from '../src/scene/standing.js';

/** A canvas that can be told its context went or came back. */
class FakeCanvas {
  public readonly style: { visibility: string } = { visibility: '' };
  private readonly heard: Map<string, Set<() => void>> = new Map();
  public addEventListener(name: string, fn: () => void): void { this.heard.set(name, (this.heard.get(name) ?? new Set()).add(fn)); }
  public removeEventListener(name: string, fn: () => void): void { this.heard.get(name)?.delete(fn); }
  public tell(name: 'webglcontextlost' | 'webglcontextrestored'): void { for (const fn of [...(this.heard.get(name) ?? [])]) fn(); }
}

let nowMs: number;
let made: FakeCanvas[];
let said: SceneStanding[];
let refuse: boolean;

/** A watched canvas, and what it says. */
function standing_make(): CanvasStanding {
  made = [new FakeCanvas()];
  return new CanvasStanding(made[0] as unknown as WatchedCanvas, {
    canvas_make: (): WatchedCanvas => {
      if (refuse) throw new Error('Error creating WebGL context.');
      made.push(new FakeCanvas());
      return made[made.length - 1] as unknown as WatchedCanvas;
    },
    standing_say: (standing: SceneStanding): void => { said.push(standing); },
    clock_read: (): number => nowMs,
  });
}

beforeEach((): void => { jest.useFakeTimers(); nowMs = 1_000_000; said = []; refuse = false; });
afterEach((): void => { jest.useRealTimers(); });

describe('a canvas the browser took away', () => {
  it('is hidden, and shown again when the browser gives it back', () => {
    standing_make();
    made[0]!.tell('webglcontextlost');
    expect(made[0]!.style.visibility).toBe('hidden');
    made[0]!.tell('webglcontextrestored');
    jest.advanceTimersByTime(RESTORE_WAIT_MS * 2);
    expect(made[0]!.style.visibility).toBe('');
    expect(made).toHaveLength(1);
    expect(said).toEqual(['lost', 'drawn']);
  });

  it('is replaced when the browser keeps it, and the new one is the one watched', () => {
    const standing = standing_make();
    made[0]!.tell('webglcontextlost');
    jest.advanceTimersByTime(RESTORE_WAIT_MS);
    expect(made).toHaveLength(2);
    made[0]!.tell('webglcontextlost');
    expect(standing.standing_get()).toBe('drawn');
    made[1]!.tell('webglcontextlost');
    expect(standing.standing_get()).toBe('lost');
  });

  it('is not replaced over and over: lost again at once, it waits to be asked', () => {
    const standing = standing_make();
    made[0]!.tell('webglcontextlost');
    jest.advanceTimersByTime(RESTORE_WAIT_MS);
    made[1]!.tell('webglcontextlost');
    jest.advanceTimersByTime(RESTORE_WAIT_MS);
    expect(standing.standing_get()).toBe('failed');
    expect(made).toHaveLength(2);
    standing.canvas_renew();
    expect(standing.standing_get()).toBe('drawn');
    nowMs += RENEW_REST_MS;
    made[2]!.tell('webglcontextlost');
    jest.advanceTimersByTime(RESTORE_WAIT_MS);
    expect(made).toHaveLength(4);
  });

  it('says so when the browser gives no new one, and is quiet once disposed', () => {
    const standing = standing_make();
    refuse = true;
    made[0]!.tell('webglcontextlost');
    jest.advanceTimersByTime(RESTORE_WAIT_MS);
    expect(said).toEqual(['lost', 'failed']);
    refuse = false;
    standing.canvas_renew();
    standing.standing_dispose();
    made[1]!.tell('webglcontextlost');
    jest.advanceTimersByTime(RESTORE_WAIT_MS);
    expect(said).toEqual(['lost', 'failed', 'drawn']);
  });
});
