/**
 * @file The PACS pane's listing levels (docs/aegis.adoc): the patient, study and series columns as listing traits, the verbs each level offers, the patient rows an answer makes, and the progress each level rolls up from its series. Built and held by the panel; reached through its face.
 *
 * Key components:
 * `PacsColumns`: the patient, study and series levels' traits, verbs, rows and progress.
 *
 * Typical usage:
 * ```ts
 * const traits = this.columns.patientTraits_declare();
 * ```
 *
 * Dependencies: the pane's face (`face.ts`), the listing façade (`roster/`), the series and badge modules.
 *
 * @module
 */
import type { PacsPatient, PacsQueryModel, PacsSeries, PacsStudy } from '@fnndsc/menu';

import { seriesTraits_build } from './badge.js';
import type { PacsFace } from './face.js';
import { studyFolder_derive, seriesVerbs_offered, study_gatherable, type SeriesRow, type StudyRow, type PatientRow, folderKey, elapsed_describe } from './series.js';
import { PACS_LEAD_TRACKS } from './tracks.js';
import { progress_aggregate, progressCell_build, type ListingAction, type ListingProgress, type ListingTrait } from '../roster/row.js';
import { PACS_PATIENT_ROSTER, PACS_SERIES_ROSTER, PACS_STUDY_ROSTER, verbRule_get } from '../roster/verbs.js';

/**
 * The PACS pane's listing levels: each level's columns, its verbs, its rows and its progress.
 *
 * @example
 * ```ts
 * private readonly columns: PacsColumns = new PacsColumns(this.face);
 * ```
 */
export class PacsColumns {
  /**
   * Makes the owner over its screen.
   *
   * @param face - What it reads of the screen and does on it.
   */
  constructor(private readonly face: PacsFace) {}

  /**
   * The patient listing's columns: the outermost level.
   *
   * The level exists for the rows that carry no studies. A cohort's useful
   * answer is usually the MRNs WITHOUT imaging, and those rows can only
   * come from the record of what was asked — nothing derived from studies
   * can mention a patient who has none.
   *
   * ANSWERED carries the row's own age, since a fan-out replays some rows
   * and troubles the PACS for others; sorting by it lifts the stale rows to
   * the top. A row that could not be asked reads UNASKED there, in the
   * error hue, because a dash alone would read as "no answer yet" and a
   * zero would read as "no imaging" — which is the one thing it must never
   * be mistaken for.
   *
   * @returns The traits, in cap order.
   *
   * @example
   * ```ts
   * this.patientTraits = this.columns.patientTraits_declare();
   * ```
   */
  public patientTraits_declare(): ReadonlyArray<ListingTrait<PatientRow>> {
    return [...this.patientLead_declare(), ...this.patientTally_declare()];
  }

  /**
   * A patient row's leading columns: its name, its MRN, and when it was answered (its fold is the listing's control, declared on the level).
   *
   * @returns The traits.
   */
  private patientLead_declare(): Array<ListingTrait<PatientRow>> {
    return [
      {
        key: 'patient',
        label: 'PATIENT',
        className: 'pacs-patient-name',
        width: PACS_LEAD_TRACKS.patient,
        cell: (row: PatientRow): string => row.patient.patientName || '(unknown)',
      },
      {
        key: 'mrn',
        label: 'MRN',
        className: 'pacs-patient-mrn',
        width: PACS_LEAD_TRACKS.mrn,
        cell: (row: PatientRow): string => row.patient.patientId || '—',
      },
      {
        key: 'answered',
        label: 'ANSWERED',
        className: 'pacs-patient-answered',
        width: '12em',
        cell: (row: PatientRow): HTMLElement => {
          const said: HTMLSpanElement = document.createElement('span');
          said.className = row.patient.status === 'unasked'
            ? 'pacs-patient-answered pacs-unasked'
            : 'pacs-patient-answered';
          if (row.patient.status === 'unasked') {
            said.textContent = 'UNASKED';
            // The reason is the operator's next move; the row states the
            // fact and the title carries what went wrong.
            if (row.patient.error !== undefined) said.title = row.patient.error;
            return said;
          }
          const at: string | undefined = row.patient.provenance?.answeredAt;
          said.textContent = at === undefined ? '—' : (elapsed_describe(at) ?? '—');
          if (at !== undefined) said.title = at;
          return said;
        },
        // Ascending puts the oldest first, which is what sorting on this
        // column is for. A row with no answer is not old — it is absent —
        // so it sorts to the far end rather than pretending to be stale.
        compare: (row: PatientRow): number => {
          const at: string | undefined = row.patient.provenance?.answeredAt;
          if (at === undefined) return Number.MAX_SAFE_INTEGER;
          const when: number = Date.parse(at);
          return Number.isNaN(when) ? Number.MAX_SAFE_INTEGER : when;
        },
      },
    ];
  }

  /**
   * A patient row's tallies: its progress, its studies and series, and the server that answered.
   *
   * @returns The traits.
   */
  private patientTally_declare(): Array<ListingTrait<PatientRow>> {
    return [
      {
        key: 'progress',
        label: 'PROGRESS',
        className: 'pacs-patient-progress',
        width: '1fr',
        cell: (row: PatientRow): HTMLElement => {
          const holder: HTMLSpanElement = document.createElement('span');
          holder.className = 'pacs-patient-progress';
          this.face.patientTracks.set(row.key, {
            mount: holder,
            uids: row.studies.flatMap((study: PacsStudy): string[] =>
              study.series.map((series: PacsSeries): string => series.seriesUID)),
          });
          this.patientTrack_paint(row.key);
          return holder;
        },
        compare: (row: PatientRow): number => {
          const progress: ListingProgress = this.patientProgress_compute(row);
          return progress.total === 0 ? -1 : progress.done / progress.total;
        },
      },
      {
        key: 'studies',
        shed: 3,
        label: 'STUDIES',
        className: 'pacs-patient-count',
        width: '6em',
        cell: (row: PatientRow): string =>
          row.patient.status === 'unasked' ? '—' : String(row.patient.studyCount),
        compare: (row: PatientRow): number =>
          row.patient.status === 'unasked' ? -1 : row.patient.studyCount,
      },
      {
        key: 'series',
        shed: 2,
        label: 'SERIES',
        className: 'pacs-patient-count',
        width: '5em',
        cell: (row: PatientRow): string =>
          row.patient.status === 'unasked' ? '—' : String(row.patient.seriesCount),
        compare: (row: PatientRow): number =>
          row.patient.status === 'unasked' ? -1 : row.patient.seriesCount,
      },
      {
        key: 'server',
        shed: 1,
        label: 'SERVER',
        className: 'pacs-patient-server',
        width: '9em',
        cell: (row: PatientRow): string => row.patient.server ?? this.face.model?.pacsName ?? '—',
      },
    ];
  }

  /** A patient's progress: every series under it, summed and never averaged. */
  private patientProgress_compute(row: PatientRow): ListingProgress {
    return progress_aggregate(
      row.studies.flatMap((study: PacsStudy): ListingProgress[] =>
        study.series.map((series: PacsSeries): ListingProgress =>
          this.face.badges.seriesProgress.get(series.seriesUID) ?? { done: 0, total: 0 })),
    );
  }

  /**
   * Re-sums a patient's progress from its series and repaints its track.
   *
   * @example
   * ```ts
   * this.patientTrack_paint(row.key);
   * ```
   */
  public patientTrack_paint(patientKey: string): void {
    const track: { mount: HTMLElement; uids: string[] } | undefined = this.face.patientTracks.get(patientKey);
    if (track === undefined) return;
    const parts: ListingProgress[] = track.uids.map(
      (uid: string): ListingProgress => this.face.badges.seriesProgress.get(uid) ?? { done: 0, total: 0 },
    );
    track.mount.replaceChildren(progressCell_build(progress_aggregate(parts)));
  }

  /**
   * The patients this answer is about, and the studies each owns.
   *
   * An answer that names its patients is taken at its word — it knows what
   * was asked, including of whom nothing came back. An older answer, or a
   * single question, carries no patient level, so one is derived from the
   * studies: every patient there is a patient with imaging, which is all
   * such an answer can honestly claim.
   *
   * @param model - The answer on stage.
   * @returns One row per patient, in the answer's own order.
   *
   * @example
   * ```ts
   * const patients: PatientRow[] = this.columns.patientRows_build(model);
   * ```
   */
  public patientRows_build(model: PacsQueryModel): PatientRow[] {
    const owned = (patientId: string, server?: string): PacsStudy[] =>
      model.studies.filter((study: PacsStudy): boolean =>
        study.patientId === patientId && (server === undefined || study.server === undefined || study.server === server));

    if (model.patients !== undefined && model.patients.length > 0) {
      return model.patients.map((patient: PacsPatient, index: number): PatientRow => ({
        patient,
        key: `${patient.patientId}::${patient.server ?? ''}::${index}`,
        studies: owned(patient.patientId, patient.server),
      }));
    }

    const order: string[] = [];
    const grouped: Map<string, PacsStudy[]> = new Map();
    for (const study of model.studies) {
      const id: string = study.patientId;
      if (!grouped.has(id)) { grouped.set(id, []); order.push(id); }
      (grouped.get(id) as PacsStudy[]).push(study);
    }
    return order.map((id: string, index: number): PatientRow => {
      const studies: PacsStudy[] = grouped.get(id) ?? [];
      return {
        key: `${id}::${index}`,
        studies,
        patient: {
          patientId: id,
          ...(studies[0]?.patientName ? { patientName: studies[0].patientName } : {}),
          status: 'found',
          studyCount: studies.length,
          seriesCount: studies.reduce(
            (total: number, study: PacsStudy): number => total + study.series.length, 0),
          ...(model.provenance === undefined ? {} : { provenance: model.provenance }),
        },
      };
    });
  }

  /**
   * The study listing's columns: the level above the series.
   *
   * ACCESSION earns a column of its own. It is the number a radiologist
   * quotes and a report is filed under, so it is the field an operator
   * arrives holding — a study's identity in the hospital, not a detail to
   * be read out of a run-on label.
   *
   * @returns The traits, in cap order.
   *
   * @example
   * ```ts
   * this.studyTraits = this.columns.studyTraits_declare();
   * ```
   */
  public studyTraits_declare(): ReadonlyArray<ListingTrait<StudyRow>> {
    return [...this.studyLead_declare(), ...this.studyTally_declare()];
  }

  /**
   * A study row's leading columns: its patient, its MRN, and the study (its fold is the listing's control, declared on the level).
   *
   * @returns The traits.
   */
  private studyLead_declare(): Array<ListingTrait<StudyRow>> {
    return [
      {
        key: 'patient',
        label: 'PATIENT',
        className: 'pacs-study-patient',
        width: PACS_LEAD_TRACKS.patient,
        cell: (row: StudyRow): string => row.study.patientName || '(unknown)',
      },
      {
        key: 'mrn',
        label: 'MRN',
        className: 'pacs-study-mrn',
        width: PACS_LEAD_TRACKS.mrn,
        cell: (row: StudyRow): string => row.study.patientId || '—',
      },
      {
        key: 'study',
        label: 'STUDY',
        className: 'pacs-study-desc',
        width: '12em',
        cell: (row: StudyRow): string => row.study.description || '(no description)',
      },
    ];
  }

  /**
   * A study row's progress and facts: its date, accession, modality, server and series.
   *
   * @returns The traits.
   */
  private studyTally_declare(): Array<ListingTrait<StudyRow>> {
    return [
      {
        key: 'progress',
        label: 'PROGRESS',
        className: 'pacs-study-progress',
        width: '1fr',
        // The study's bar is its series' summed. The mount is remembered so
        // a retrieve in flight moves it without a re-render.
        cell: (row: StudyRow): HTMLElement => {
          const holder: HTMLSpanElement = document.createElement('span');
          holder.className = 'pacs-study-progress';
          this.face.studyTracks.set(row.key, {
            mount: holder,
            uids: row.study.series.map((series: PacsSeries): string => series.seriesUID),
          });
          this.studyTrack_paint(row.key);
          return holder;
        },
        compare: (row: StudyRow): number => {
          const progress: ListingProgress = this.studyProgress_compute(row);
          return progress.total === 0 ? -1 : progress.done / progress.total;
        },
      },
      {
        key: 'date',
        label: 'DATE',
        className: 'pacs-study-date',
        width: '7.5em',
        cell: (row: StudyRow): string => row.study.date,
      },
      {
        key: 'accession',
        label: 'ACCESSION',
        className: 'pacs-study-accession',
        width: '9em',
        cell: (row: StudyRow): string => row.study.accession || '—',
      },
      {
        key: 'modality',
        label: 'MODALITY',
        className: 'pacs-study-modalities',
        width: '6.5em',
        cell: (row: StudyRow): string => row.study.modalities,
      },
      {
        key: 'server',
        label: 'SERVER',
        className: 'pacs-study-server',
        width: '9em',
        // A study says which PACS holds it. On a single-server answer that
        // is the server the question was put to, which is still the fact —
        // the column exists so the FORM has one to stand its field in.
        cell: (row: StudyRow): string => row.study.server ?? this.face.model?.pacsName ?? '—',
      },
      {
        key: 'series',
        label: 'SERIES',
        className: 'pacs-study-count',
        // Wide enough for the form's control, which stands in this column
        // (the last one, which a query cannot fill) and reads RE-QUERY on
        // a replayed answer: at 5em that wrapped to two lines.
        width: '6.5em',
        cell: (row: StudyRow): string => String(row.study.series.length),
        compare: (row: StudyRow): number => row.study.series.length,
      },
    ];
  }

  /**
   * A patient's verbs. Pulling a patient is ONE line over every study of
   * theirs the answer can name, and queues every series those studies hold.
   *
   * @example
   * ```ts
   * this.patientActions = this.columns.patientActions_declare();
   * ```
   */
  public patientActions_declare(): ReadonlyArray<ListingAction<PatientRow>> {
    const addressed = (row: PatientRow): string[] => row.studies
      .map((study: PacsStudy): string | undefined => study.vfsPath)
      .filter((path: string | undefined): path is string => path !== undefined);
    return [
      {
        label: verbRule_get(PACS_PATIENT_ROSTER, 'pullPatient').label({ addressable: true }),
        offered: (row: PatientRow): boolean =>
          verbRule_get(PACS_PATIENT_ROSTER, 'pullPatient').offered({ addressable: addressed(row).length > 0 }),
        run: (row: PatientRow): void => {
          const paths: string[] = addressed(row);
          if (paths.length === 0) return;
          const queued: string[] = row.studies
            .filter((study: PacsStudy): boolean => study.vfsPath !== undefined)
            .flatMap((study: PacsStudy): PacsSeries[] => study.series)
            .filter((series: PacsSeries): boolean => series.vfsPath !== undefined && series.pulled !== true)
            .map((series: PacsSeries): string => series.seriesUID);
          this.face.badges.pull_press(paths, queued);
        },
      },
      {
        // Gathering a patient is gathering each of their studies, saying once
        // what it took and what it could not.
        label: verbRule_get(PACS_PATIENT_ROSTER, 'gatherPatient').label({ addressable: true }),
        offered: (row: PatientRow): boolean => verbRule_get(PACS_PATIENT_ROSTER, 'gatherPatient').offered({
          addressable: row.studies.some((study: PacsStudy): boolean => study_gatherable(study).length > 0),
        }),
        run: (row: PatientRow): void => { this.face.shownActs.studies_gather(row.studies); },
      },
    ];
  }

  /**
   * A study's verbs. Pulling a study queues every series it holds.
   *
   * @example
   * ```ts
   * this.studyActions = this.columns.studyActions_declare();
   * ```
   */
  public studyActions_declare(): ReadonlyArray<ListingAction<StudyRow>> {
    return [
      {
        label: verbRule_get(PACS_STUDY_ROSTER, 'pullStudy').label({ addressable: true, allInCube: false }),
        offered: (row: StudyRow): boolean =>
          verbRule_get(PACS_STUDY_ROSTER, 'pullStudy').offered({ addressable: row.study.vfsPath !== undefined, allInCube: false }),
        run: (row: StudyRow): void => {
          const vfsPath: string | undefined = row.study.vfsPath;
          if (vfsPath === undefined) return;
          // Pulling FETCHES; it does not choose. The series are queued on
          // their badges and nothing enters the cohort — that is GATHER's.
          const queued: string[] = row.study.series
            .filter((series: PacsSeries): boolean => series.vfsPath !== undefined && series.pulled !== true)
            .map((series: PacsSeries): string => series.seriesUID);
          this.face.badges.pull_press([vfsPath], queued);
        },
      },
      {
        // A study is gathered by gathering the series CUBE already holds.
        // The ones that are not home are not swept up silently: the row
        // says what it took and what it could not, because a set says what
        // became of every member. Pulling is the other verb, and it is a
        // fetch, not a choice: it puts nothing in the cohort.
        label: verbRule_get(PACS_STUDY_ROSTER, 'gather').label({ addressable: true, allInCube: false, anyInCube: true }),
        offered: (row: StudyRow): boolean => study_gatherable(row.study).length > 0,
        run: (row: StudyRow): void => { this.face.shownActs.studies_gather([row.study]); },
      },
      {
        // A study whose every series is home can be processed as one folder:
        // the series folders share a parent, and that parent is the input.
        label: verbRule_get(PACS_STUDY_ROSTER, 'process').label({ addressable: true, allInCube: true }),
        offered: (row: StudyRow): boolean => studyFolder_derive(row.study) !== null,
        run: (row: StudyRow): void => {
          const folder: string | null = studyFolder_derive(row.study);
          if (folder !== null) this.face.handlers.process_open(folder);
        },
      },
    ];
  }

  /** A study's progress: its series' summed, never averaged. */
  private studyProgress_compute(row: StudyRow): ListingProgress {
    return progress_aggregate(
      row.study.series.map(
        (series: PacsSeries): ListingProgress =>
          this.face.badges.seriesProgress.get(series.seriesUID) ?? { done: 0, total: 0 },
      ),
    );
  }

  /**
   * The series listing's columns, declared once for caps, cells and order.
   *
   * STATE holds a badge rather than text, because a retrieve in flight is a
   * picture and a fraction at once; it still sorts and filters, by the name
   * of what it is doing.
   *
   * @returns The traits, in cap order.
   *
   * @example
   * ```ts
   * traits: this.traits_declare(),
   * ```
   */
  public traits_declare(): ReadonlyArray<ListingTrait<SeriesRow>> {
    return seriesTraits_build<SeriesRow>(
      (row: SeriesRow): PacsSeries => row.series,
      (series: PacsSeries): HTMLElement => this.face.badges.badge_build(series),
    );
  }

  /**
   * A series' verbs. A series already in CUBE is gathered, not pulled; one
   * that carries no UID is offered PULL and refused it, which says more
   * than hiding the capsule would.
   *
   * @returns The actions, in capsule order.
   *
   * @example
   * ```ts
   * this.actions = this.columns.actions_declare();
   * ```
   */
  public actions_declare(): ReadonlyArray<ListingAction<SeriesRow>> {
    return [
      {
        label: verbRule_get(PACS_SERIES_ROSTER, 'gather').label({ inCube: true, folderKnown: true, addressable: true }),
        offered: (row: SeriesRow): boolean => seriesVerbs_offered(row.series).gather,
        selected: (row: SeriesRow): boolean => this.face.handlers.gathered_is(row.series.seriesUID),
        run: (row: SeriesRow): void => this.face.shownActs.gather_note(row.study, row.series),
      },
      {
        // A series CUBE holds is an image: the verb rides the row it acts
        // on, and only once the kernel can say where the series landed.
        label: verbRule_get(PACS_SERIES_ROSTER, 'image').label({ inCube: true, folderKnown: true, addressable: true }),
        offered: (row: SeriesRow): boolean => seriesVerbs_offered(row.series).image,
        selected: (row: SeriesRow): boolean => row.series.folderPath !== undefined && (this.face.litFolders.get(folderKey(row.series.folderPath))?.viewer ?? false),
        run: (row: SeriesRow): void => {
          if (row.series.folderPath !== undefined) this.face.handlers.image_open(row.series.folderPath);
        },
      },
      {
        // The same landed series as a browser: its own CFS folder, opened
        // into the series' group so it stands beside the viewer.
        label: verbRule_get(PACS_SERIES_ROSTER, 'dir').label({ inCube: true, folderKnown: true, addressable: true }),
        offered: (row: SeriesRow): boolean => seriesVerbs_offered(row.series).dir,
        selected: (row: SeriesRow): boolean => row.series.folderPath !== undefined && (this.face.litFolders.get(folderKey(row.series.folderPath))?.browser ?? false),
        run: (row: SeriesRow): void => {
          if (row.series.folderPath !== undefined) this.face.handlers.dir_open(row.series.folderPath);
        },
      },
      {
        label: verbRule_get(PACS_SERIES_ROSTER, 'process').label({ inCube: true, folderKnown: true, addressable: true }),
        offered: (row: SeriesRow): boolean => seriesVerbs_offered(row.series).image,
        run: (row: SeriesRow): void => {
          if (row.series.folderPath !== undefined) this.face.handlers.process_open(row.series.folderPath);
        },
      },
      {
        label: verbRule_get(PACS_SERIES_ROSTER, 'pull').label({ inCube: false, folderKnown: false, addressable: true }),
        offered: (row: SeriesRow): boolean => seriesVerbs_offered(row.series).pull,
        disabled: (row: SeriesRow): boolean => row.series.vfsPath === undefined,
        run: (row: SeriesRow): void => this.face.badges.seriesPull_press(row.series),
      },
    ];
  }

  /**
   * Re-sums a study's progress from its series and repaints its track.
   *
   * @example
   * ```ts
   * this.studyTrack_paint(row.key);
   * ```
   */
  public studyTrack_paint(studyKey: string): void {
    const track: { mount: HTMLElement; uids: string[] } | undefined = this.face.studyTracks.get(studyKey);
    if (track === undefined) return;
    const parts: ListingProgress[] = track.uids.map(
      (uid: string): ListingProgress => this.face.badges.seriesProgress.get(uid) ?? { done: 0, total: 0 },
    );
    track.mount.replaceChildren(progressCell_build(progress_aggregate(parts)));
  }
}
