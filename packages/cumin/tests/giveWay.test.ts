import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { personRead_run, way_give, WAY_LINGER_MS, WAY_WAIT_MAX_MS } from '../src/chrisapi/giveWay';

describe('giving way', () => {
  beforeEach(() => { jest.useFakeTimers({ now: Date.now() + 3_600_000 }); });
  afterEach(() => { jest.useRealTimers(); });

  /** Starts giving way and says, when asked, whether it has ended. */
  function walk_start(): () => boolean {
    let on: boolean = false;
    void way_give().then((): void => { on = true; });
    return (): boolean => on;
  }

  it('lets a walk straight on when nobody is waiting', async () => {
    const on = walk_start();
    await jest.advanceTimersByTimeAsync(0);
    expect(on()).toBe(true);
  });

  it('holds a walk through a person\'s read and a little after', async () => {
    let end: (value: string) => void = (): void => undefined;
    const read = personRead_run((): Promise<string> => new Promise((resolve): void => { end = resolve; }));
    const on = walk_start();
    await jest.advanceTimersByTimeAsync(5_000);
    expect(on()).toBe(false);
    end('images');
    expect(await read).toBe('images');
    await jest.advanceTimersByTimeAsync(WAY_LINGER_MS - 500);
    expect(on()).toBe(false);
    await jest.advanceTimersByTimeAsync(1_000);
    expect(on()).toBe(true);
  });

  it('clears the way after a read that failed, and never holds a walk for good', async () => {
    await expect(personRead_run((): Promise<void> => Promise.reject(new Error('no')))).rejects.toThrow('no');
    await jest.advanceTimersByTimeAsync(WAY_LINGER_MS);
    void personRead_run((): Promise<void> => new Promise((): void => undefined));
    const on = walk_start();
    await jest.advanceTimersByTimeAsync(WAY_WAIT_MAX_MS - 1_000);
    expect(on()).toBe(false);
    await jest.advanceTimersByTimeAsync(2_000);
    expect(on()).toBe(true);
  });
});
