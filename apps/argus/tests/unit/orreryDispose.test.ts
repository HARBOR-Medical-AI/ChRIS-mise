/**
 * @file An orrery scene disposed twice tears down once: its renderer
 * released and its context lost a single time. (Judged here, on the built
 * package argus draws with, so the orrery's own coverage measures only the
 * parts its tests load.)
 */
import { describe, it, expect } from '@jest/globals';
import { Orrery } from '@fnndsc/orrery';
describe('Orrery.dispose', () => {
  it('disposed twice, tears down once: the renderer released and its context lost a single time', () => {
    const said: string[] = [];
    const quiet = (): void => undefined;
    const fields = { clear: quiet, dispose: quiet };
    // The scene's own state, as much of it as its dispose reaches.
    const scene = {
      disposed: false,
      scene_teardown: (Orrery.prototype as unknown as { scene_teardown: () => void }).scene_teardown,
      standing: { standing_dispose: quiet },
      hierarchy: { dispose: (): void => { said.push('hierarchy'); } },
      frames: { frames_dispose: quiet },
      gestures: { detach: quiet },
      hover: { tip_dispose: quiet },
      group: fields, spheres: fields, censusField: fields, starField: fields, labels: fields, tubes: fields,
      // Nothing lit was drawn: no lit-surface table to let go.
      scene: { traverse: quiet },
      renderer: {
        properties: { has: (): boolean => false, get: quiet },
        dispose: (): void => { said.push('dispose'); },
        forceContextLoss: (): void => { said.push('forceContextLoss'); },
        domElement: { remove: (): void => { said.push('remove'); } },
      },
    };
    const dispose: () => void = Orrery.prototype.dispose;
    dispose.call(scene);
    dispose.call(scene);
    expect(said).toEqual(['hierarchy', 'dispose', 'forceContextLoss', 'remove']);
  });
});
