/**
 * @file What a pane says when the browser takes its 3D drawing away.
 * @jest-environment jsdom
 */
import { LostDrawing } from '../../src/features/wait/progress.js';

describe('a drawing the browser took away', () => {
  it('says it is being drawn again, then nothing once it is', () => {
    const host: HTMLElement = document.createElement('div');
    const lost: LostDrawing = new LostDrawing(host, (): void => undefined);
    expect(host.children).toHaveLength(0);
    lost.standing_show('lost');
    expect(host.querySelector<HTMLElement>('.wait-progress')!.hidden).toBe(false);
    lost.standing_show('drawn');
    expect(host.querySelector<HTMLElement>('.wait-progress')!.hidden).toBe(true);
  });

  it('offers a button when the browser would not, and the press reaches no pane beneath', () => {
    const host: HTMLElement = document.createElement('div');
    let asked: number = 0;
    let beneath: number = 0;
    host.addEventListener('click', (): void => { beneath += 1; });
    const lost: LostDrawing = new LostDrawing(host, (): void => { asked += 1; });
    lost.standing_show('lost');
    lost.standing_show('failed');
    host.querySelector('button')!.click();
    expect([asked, beneath]).toEqual([1, 0]);
    lost.standing_show('drawn');
    expect(host.querySelector('.drawing-lost')).toBeNull();
  });
});
