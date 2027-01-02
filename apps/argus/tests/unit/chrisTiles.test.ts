/**
 * @jest-environment jsdom
 */
/**
 * @file The ChRIS composition's tiles: CLOUD stands only where a porter can
 * be asked, and runs the console's own line.
 */
import { describe, it, expect } from '@jest/globals';
import { PACS_STUDIES_MODEL_KIND, type PacsStudiesModel, type WireEnvelope } from '@fnndsc/menu';
import { chrisTiles_make, type ChrisTileHooks } from '../../src/compositions/chris/tiles.js';
import type { ExecuteOutcome } from '../../src/calypso/client.js';
import type { LauncherTile } from '../../src/features/launcher/panel.js';

/** The hooks, with a cloud door or none. */
function hooks_make(cloud_enter: (() => void) | null): ChrisTileHooks {
  return {
    line_ask: async (): Promise<ExecuteOutcome> => ({ envelopes: [] } as unknown as ExecuteOutcome),
    studies_show: (): void => undefined, study_open: (): void => undefined, tiles_repaint: (): void => undefined,
    universe_show: (): void => undefined, runs_show: (): void => undefined, feed_enter: (): void => undefined,
    line_offer: (): void => undefined, pacs_query: (): string => '', pacs_open: (): void => undefined,
    cloud_enter,
  };
}

/** A `pacs.studies` envelope of one study. */
function studiesEnvelope_make(over: Partial<PacsStudiesModel>): WireEnvelope {
  const data: PacsStudiesModel = {
    studies: [{
      studyUID: '1.2', server: 'ORG', patientId: '7', patientName: 'DOE^JO', birthDate: '', sex: '', date: '2026-12-29', description: 'MRI BRAIN',
      accession: '', modalities: ['MR'], seriesCount: 3, folderPath: '/SERVICES/PACS/ORG/p/s', registeredAt: '2026-12-29T00:00:00Z',
    }],
    matched: 1234, held: 1234, complete: true, since: null, failure: null, ...over,
  };
  return { status: 'ok', rendered: '', model: { kind: PACS_STUDIES_MODEL_KIND, data } } as WireEnvelope;
}

describe('the ChRIS tiles', () => {
  it('place CLOUD after the UNIVERSE through a porter, and nowhere without one', async () => {
    const entered: string[] = [];
    const withDoor = await chrisTiles_make(hooks_make((): void => { entered.push('cloud'); }))();
    expect(withDoor.afterPanes.map((tile: LauncherTile): string => tile.key)).toEqual(['universe', 'cloud']);
    const cloud: LauncherTile = withDoor.afterPanes[1] as LauncherTile;
    expect(cloud.name).toBe('CLOUD');
    expect(cloud.verb).toBe('ENTER YOUR CLOUD SESSION');
    expect(cloud.rows.map((row): string => row.text)).toEqual(['enter as READ · look only', 'a line that would act asks your password · MANAGE then']);
    cloud.enter();
    cloud.rows[1]?.open?.();
    expect(entered).toEqual(['cloud', 'cloud']);
    const withoutDoor = await chrisTiles_make(hooks_make(null))();
    expect(withoutDoor.afterPanes.map((tile: LauncherTile): string => tile.key)).toEqual(['universe']);
  });

  it('paint IMAGING STUDIES without waiting for its answer, then paint again with it', async () => {
    let answer_send: (outcome: ExecuteOutcome) => void = (): void => undefined;
    let painted: number = 0;
    const opened: string[] = [];
    const asked: string[] = [];
    const contribution_get = chrisTiles_make({
      ...hooks_make(null),
      line_ask: (line: string): Promise<ExecuteOutcome> => {
        asked.push(line);
        if (!line.startsWith('pacs studies')) return Promise.resolve({ envelopes: [] } as unknown as ExecuteOutcome);
        return new Promise((resolve: (outcome: ExecuteOutcome) => void): void => { answer_send = resolve; });
      },
      tiles_repaint: (): void => { painted++; },
      study_open: (path: string): void => { opened.push(path); },
    });
    const first: LauncherTile | undefined = (await contribution_get()).afterFiles[0];
    expect(first?.name).toBe('IMAGING STUDIES');
    expect(first?.figures).toEqual([{ text: 'READING' }]);
    answer_send({ envelopes: [studiesEnvelope_make({ complete: false, since: '2026-12-25T00:00:00Z' })] } as unknown as ExecuteOutcome);
    await new Promise((resolve: (value: unknown) => void): void => { setTimeout(resolve, 0); });
    expect(painted).toBe(1);
    const second: LauncherTile | undefined = (await contribution_get()).afterFiles[0];
    expect(second?.figures).toEqual([{ text: '1,234 SO FAR' }]);
    expect(second?.rows[0]?.text).toBe('2026-12-29  MRI BRAIN');
    expect(second?.rows[0]?.text).not.toContain('DOE');
    second?.rows[0]?.open?.();
    expect(opened).toEqual(['/SERVICES/PACS/ORG/p/s']);
    expect(asked).toContain('pacs studies --limit 4');
  });

  it('say NO ACCESS to an account CUBE refuses, never an empty list', async () => {
    const contribution_get = chrisTiles_make({
      ...hooks_make(null),
      line_ask: async (): Promise<ExecuteOutcome> => ({ envelopes: [{ status: 'error', rendered: '', renderedErr: 'PACS needs membership in the CUBE group pacs_users.' }] } as unknown as ExecuteOutcome),
    });
    await contribution_get();
    await new Promise((resolve: (value: unknown) => void): void => { setTimeout(resolve, 0); });
    expect((await contribution_get()).afterFiles[0]?.figures).toEqual([{ text: 'NO ACCESS' }]);
  });
});
