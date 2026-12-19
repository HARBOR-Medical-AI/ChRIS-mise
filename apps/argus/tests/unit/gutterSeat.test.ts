/**
 * @jest-environment jsdom
 */
/**
 * @file The page's gutter marks the seat of the domain on stage, and only that one: a preset applied with its own
 * pane shown is here; a preset whose pane another stands in for (KEYS over the dashboard) leaves no seat current.
 */
import { describe, it, expect } from '@jest/globals';
import { domainHere_is, GUTTER_SEATS, gutterSeats_mark, type GutterStage } from '../../src/app/gutterSeat.js';

/**
 * A stage with a preset applied and the panes it shows.
 *
 * @param preset - The preset applied.
 * @param shown - The panes on stage.
 * @returns The stage.
 */
function stage_make(preset: string, shown: string[]): GutterStage {
  return { activePreset_get: (): string => preset, panes_shown: (): string[] => shown };
}

describe('the seat you are on', () => {
  it('is the domain whose preset is applied and whose own pane is shown', () => {
    expect(domainHere_is(stage_make('files', ['files', 'dag']), 'files')).toBe(true);
    expect(domainHere_is(stage_make('launcher', ['keys']), 'launcher')).toBe(false);
    expect(domainHere_is(stage_make('files', ['files']), 'dag')).toBe(false);
  });

  it('is marked aria-current="page", and every other seat false', () => {
    document.body.innerHTML = GUTTER_SEATS.map((seat): string => `<button id="${seat.button}"></button>`).join('');
    gutterSeats_mark(stage_make('dag', ['dag']), document);
    expect(document.getElementById('gutter-runs')?.getAttribute('aria-current')).toBe('page');
    expect(document.querySelectorAll('[aria-current="page"]').length).toBe(1);
    gutterSeats_mark(stage_make('launcher', ['keys']), document);
    expect(document.querySelectorAll('[aria-current="page"]').length).toBe(0);
    expect(document.getElementById('gutter-dashboard')?.getAttribute('aria-current')).toBe('false');
  });
});
