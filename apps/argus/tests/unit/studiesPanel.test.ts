/**
 * @jest-environment jsdom
 */
/**
 * @file The STUDIES pane: it lists without a question, opens a study, says what it leaves out, and says so when the account may not read imaging.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { PACS_SERIES_LIST_MODEL_KIND, PACS_STUDIES_MODEL_KIND, type PacsHeldSeries, type PacsHeldStudy, type PacsStudiesModel } from '@fnndsc/menu';
import type { ExecuteOutcome } from '../../src/calypso/client.js';
import { heldLine_build } from '../../src/features/studies/answer.js';
import { STUDIES_DENIED, STUDIES_FAILED } from '../../src/features/studies/held.js';
import { StudiesPanel } from '../../src/features/studies/panel.js';

/** One study. */
function study_make(uid: string, date: string, description: string): PacsHeldStudy {
  return {
    studyUID: uid, server: 'ORG', patientId: '7', patientName: 'DOE^JO', birthDate: '', sex: '', date, description, accession: 'A1',
    modalities: ['MR'], seriesCount: 3, folderPath: `/SERVICES/PACS/ORG/p/${uid}`, registeredAt: `${date}T00:00:00Z`,
  };
}

/** A session's answer. */
function outcome_make(over: Partial<PacsStudiesModel>): ExecuteOutcome {
  const data: PacsStudiesModel = {
    studies: [study_make('1', '2026-12-29', 'MRI BRAIN'), study_make('2', '2026-06-17', 'CT HEAD')],
    matched: 2, held: 2, complete: true, since: null, failure: null, ...over,
  };
  return { envelopes: [{ status: 'ok', rendered: '', model: { kind: PACS_STUDIES_MODEL_KIND, data } }] } as unknown as ExecuteOutcome;
}

/** A cohort of its own: what is in it, and who watches. */
const gathered: Set<string> = new Set();
let cohort_changed: () => void = (): void => undefined;
const cohort = {
  gathered_is: (series: PacsHeldSeries): boolean => gathered.has(series.folderPath),
  gather_toggle: (series: PacsHeldSeries): void => {
    if (!gathered.delete(series.folderPath)) gathered.add(series.folderPath);
    cohort_changed();
  },
  cohort_watch: (changed: () => void): (() => void) => { cohort_changed = changed; return (): void => undefined; },
};

/** A session's answer to `pacs series`: two series of two patients. */
function seriesOutcome_make(): ExecuteOutcome {
  const one = (at: number, patientName: string): PacsHeldSeries => ({
    seriesUID: `1.${String(at)}`, number: at, description: `SAG MPRAGE ${String(at)}`, protocol: 'T1', modality: 'MR', folderPath: `/SERVICES/PACS/ORG/p/${String(at)}/00001-SAG`,
    studyUID: String(at), server: 'ORG', patientId: String(at), patientName, date: `2026-0${String(9 - at)}-01`, studyDescription: 'MRI BRAIN',
  });
  const data = { series: [one(1, 'DOE^JO'), one(2, 'ROE^AL')], matched: 2, studies: 2, held: 90, complete: true, since: null, failure: null };
  return { envelopes: [{ status: 'ok', rendered: '', model: { kind: PACS_SERIES_LIST_MODEL_KIND, data } }] } as unknown as ExecuteOutcome;
}

/** Lets the pane's answer land. */
const settle = (): Promise<unknown> => new Promise((resolve: (value: unknown) => void): void => { setTimeout(resolve, 0); });

describe('the STUDIES pane', () => {
  let mount: HTMLElement;
  let asked: string[];
  let opened: string[];

  /** The pane, over a session that answers alike every time. */
  function panel_make(outcome: ExecuteOutcome): StudiesPanel {
    return new StudiesPanel(mount, {
      line_ask: async (line: string): Promise<ExecuteOutcome> => { asked.push(line); return outcome; },
      study_open: (path: string): void => { opened.push(path); },
      files_open: (): void => undefined,
      stage_has: (): boolean => true,
      ...cohort,
    });
  }

  beforeEach(() => {
    const page: Document = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    const template = page.getElementById('tpl-pane-studies') as HTMLTemplateElement;
    mount = document.importNode(template.content, true).firstElementChild as HTMLElement;
    document.body.replaceChildren(mount);
    asked = [];
    opened = [];
    gathered.clear();
  });

  it('lists the studies without a question and opens the one whose READ is pressed', async () => {
    const panel: StudiesPanel = panel_make(outcome_make({}));
    panel.stage_enter();
    await settle();
    expect(asked).toEqual(['pacs studies --limit 200']);
    const rows: HTMLElement[] = [...mount.querySelectorAll<HTMLElement>('.studies-row')];
    expect(rows.map((row: HTMLElement): string | null | undefined => row.querySelector('.studies-description')?.textContent)).toEqual(['MRI BRAIN', 'CT HEAD']);
    expect(rows[0]?.querySelector('.studies-patient')?.textContent).toBe('DOE JO');
    expect(mount.querySelector('.pane-state')?.textContent).toBe('2 STUDIES');
    rows[0]?.querySelector<HTMLElement>('.listing-control')?.click();
    expect(opened).toEqual(['/SERVICES/PACS/ORG/p/1']);
    panel.panel_dispose();
  });

  it('says how many it leaves out, and how far back it has read', async () => {
    const panel: StudiesPanel = panel_make(outcome_make({ matched: 1400, held: 1400, complete: false, since: '2026-10-01T05:00:00Z' }));
    panel.stage_enter();
    await settle();
    expect(mount.querySelector('.studies-said')?.textContent).toBe('THE LATEST 2 OF 1,400 · FIND REACHES THE REST');
    expect(mount.querySelector('.pane-state')?.textContent).toBe('1,400 STUDIES · STILL READING · BACK TO 2026-10-01');
    panel.panel_dispose();
  });

  it('asks for what FIND says', async () => {
    const panel: StudiesPanel = panel_make(outcome_make({ studies: [], matched: 0 }));
    (mount.querySelector('.studies-find') as HTMLInputElement).value = ' brain mr ';
    mount.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(asked).toEqual(["pacs studies 'brain' 'mr' --limit 200"]);
    expect(mount.querySelector('.studies-panel')?.textContent).toContain('NO STUDY HOLDS “brain mr”');
    panel.panel_dispose();
  });

  it('tells an account without access so, and never shows it an empty list', async () => {
    const denied = { envelopes: [{ status: 'error', rendered: '', renderedErr: 'membership in the CUBE group pacs_users.' }] } as unknown as ExecuteOutcome;
    const panel: StudiesPanel = panel_make(denied);
    panel.stage_enter();
    await settle();
    expect(mount.querySelector('.studies-panel')?.textContent).toContain(STUDIES_DENIED);
    expect(mount.textContent).not.toContain('NO STUDIES IN CHRIS');
    panel.panel_dispose();
  });

  it('says so in the field when nothing answered, and lists the studies once something does', async () => {
    jest.useFakeTimers();
    let outcome = { envelopes: [{ status: 'error', rendered: '', renderedErr: '\u001b[31mpacs studies: CUBE did not answer\u001b[39m\n' }] } as unknown as ExecuteOutcome;
    const panel: StudiesPanel = new StudiesPanel(mount, {
      line_ask: async (): Promise<ExecuteOutcome> => outcome, study_open: (): void => undefined, files_open: (): void => undefined, stage_has: (): boolean => true, ...cohort,
    });
    panel.stage_enter();
    await jest.advanceTimersByTimeAsync(0);
    expect(mount.querySelector('.studies-panel')?.textContent).toContain(STUDIES_FAILED);
    expect(mount.querySelector('.studies-said')?.textContent).toBe('pacs studies: CUBE did not answer');
    outcome = outcome_make({});
    await jest.advanceTimersByTimeAsync(10_000);
    expect(mount.querySelectorAll('.studies-row')).toHaveLength(2);
    expect(mount.textContent).not.toContain(STUDIES_FAILED);
    panel.panel_dispose();
    jest.useRealTimers();
  });

  it('lists series across studies for a word, and gathers the ones pressed', async () => {
    const panel: StudiesPanel = panel_make(seriesOutcome_make());
    (mount.querySelector('.studies-find') as HTMLInputElement).value = 'mprage';
    mount.querySelector<HTMLElement>('.studies-mode[data-mode="series"]')?.click();
    await settle();
    expect(asked).toEqual(["pacs series 'mprage' --limit 200"]);
    expect(mount.querySelector<HTMLElement>('.studies-body')?.hidden).toBe(true);
    const controls = (): string[] => [...mount.querySelectorAll<HTMLElement>('.found-panel .studies-row .listing-control')].map((one) => one.textContent ?? '');
    expect(mount.querySelector('.pane-state')?.textContent).toBe('2 SERIES');
    expect([...mount.querySelectorAll('.found-panel .studies-row .studies-patient')].map((one) => one.textContent)).toEqual(['DOE JO', 'ROE AL']);
    expect(controls()).toEqual(['GATHER', 'GATHER']);
    mount.querySelectorAll<HTMLElement>('.found-panel .listing-control')[1]?.click();
    expect([...gathered]).toEqual(['/SERVICES/PACS/ORG/p/2/00001-SAG']);
    expect(controls()).toEqual(['GATHER', 'GATHERED']);
    mount.querySelectorAll<HTMLElement>('.found-panel .listing-control')[1]?.click();
    expect(controls()).toEqual(['GATHER', 'GATHER']);
    expect(mount.querySelector('.pane-state')?.textContent).toBe('2 SERIES');
    panel.panel_dispose();
  });

  it('keeps a word from being read as an option', () => {
    expect(heldLine_build('studies', '--limit 5', 200)).toBe("pacs studies 'limit' '5' --limit 200");
  });
});
