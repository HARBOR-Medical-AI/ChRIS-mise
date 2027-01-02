/**
 * @file The study index: every imaging study CUBE holds, kept where a list can be read from it.
 *
 * CUBE lists PACS series and not studies, in an order of its own, and a large
 * CUBE holds about a hundred thousand of them: a list of studies asked of it
 * each time would take minutes. So the series are walked once and folded into
 * studies here, and only what arrived since is asked for after that.
 *
 * A study keeps the ids of its series and not their records: opening a study
 * asks CUBE for them, so a study that is gone is found gone when it is opened.
 *
 * Key components:
 * - StudyEntry: one study.
 * - SeriesRow: one series as the walk read it, folded into its study.
 * - StudyIndex: the studies, and how far back the walk has reached.
 * - studyIndex_get: the session's own index.
 *
 * Typical usage:
 * ```ts
 * const index: StudyIndex = studyIndex_get();
 * index.series_note(row);
 * const studies: StudyEntry[] = index.studies_all();
 * ```
 *
 * Dependencies: the identity epoch, which gives each identity an index of its own.
 *
 * @module
 */
import { identityChange_listen, identityPartition_make } from '../connect/identityEpoch';

/** Separates the PACS from the study in a key: a PACS name may hold anything printable. */
const KEY_SEPARATOR: string = '\u001e';

/**
 * One series of CUBE's, as the walk read it.
 *
 * @example
 * ```ts
 * index.series_note(row);
 * ```
 */
export interface SeriesRow {
  /** CUBE's id of the series. */
  readonly seriesId: number;
  /** The PACS it came from. */
  readonly pacs: string;
  /** Its study's instance UID. */
  readonly studyUID: string;
  /** The patient's identifier. */
  readonly patientId: string;
  /** The patient's name. */
  readonly patientName: string;
  /** The patient's birth date, or empty. */
  readonly birthDate: string;
  /** The patient's sex, or empty. */
  readonly sex: string;
  /** The study's date. */
  readonly date: string;
  /** The study's description. */
  readonly description: string;
  /** The accession number, or empty. */
  readonly accession: string;
  /** The series' modality, or empty. */
  readonly modality: string;
  /** The series' instance UID, or empty. */
  readonly seriesUID: string;
  /** The series' description, or empty. */
  readonly seriesDescription: string;
  /** The protocol the series was made with, or empty. */
  readonly protocol: string;
  /** The folder the series' files are in, as an absolute ChRIS path. */
  readonly folder: string;
  /** When CUBE registered it, as an ISO timestamp. */
  readonly registeredAt: string;
}

/**
 * One series of a study, as the index holds it.
 *
 * @example
 * ```ts
 * const folder: string = `${study.folder}/${series.leaf}`;
 * ```
 */
export interface SeriesEntry {
  /** CUBE's id of it. */
  id: number;
  /** Its instance UID, or empty. */
  uid: string;
  /** Its description, or empty. */
  description: string;
  /** The protocol it was made with, or empty. */
  protocol: string;
  /** Its modality, or empty. */
  modality: string;
  /** The last part of its folder's path; the study's folder is the rest. */
  leaf: string;
}

/**
 * One study: what its series say of it, and which they are.
 *
 * @example
 * ```ts
 * const count: number = study.series.length;
 * ```
 */
export interface StudyEntry {
  /** The PACS it came from. */
  pacs: string;
  /** Its instance UID. */
  studyUID: string;
  /** The patient's identifier. */
  patientId: string;
  /** The patient's name. */
  patientName: string;
  /** The patient's birth date, or empty. */
  birthDate: string;
  /** The patient's sex, or empty. */
  sex: string;
  /** The study's date. */
  date: string;
  /** The study's description. */
  description: string;
  /** The accession number, or empty. */
  accession: string;
  /** The modalities of its series, each once, sorted. */
  modalities: string[];
  /** The folder its series' folders are in. */
  folder: string;
  /** When CUBE registered the latest of its series. */
  registeredAt: string;
  /** Its series, in no order. */
  series: SeriesEntry[];
}

/**
 * The index as it is kept on disk.
 *
 * @example
 * ```ts
 * const snapshot: StudyIndexSnapshot = index.snapshot_create();
 * ```
 */
export interface StudyIndexSnapshot {
  /** The studies. */
  studies: StudyEntry[];
  /** How far back the walk has reached, or null before it began. */
  floor: string | null;
  /** Whether the walk has reached the first series CUBE holds. */
  complete: boolean;
}

/**
 * The studies CUBE holds, as far as they have been walked.
 *
 * @example
 * ```ts
 * const index: StudyIndex = new StudyIndex();
 * index.series_note(row); // true: new to the index
 * ```
 */
export class StudyIndex {
  /** The studies, by PACS and instance UID. */
  private readonly studies: Map<string, StudyEntry> = new Map<string, StudyEntry>();
  /** The series held, by CUBE's id. */
  private readonly seriesHeld: Set<number> = new Set<number>();
  /** How far back the walk has reached. */
  private floor: string | null = null;
  /** Whether the walk has reached the first series. */
  private complete: boolean = false;

  /**
   * Folds one series into its study.
   *
   * The study's own facts are those of the first series noted; a fact that
   * one lacked is taken from a later one.
   *
   * @param row - The series.
   * @returns True when the index did not hold it.
   *
   * @example
   * ```ts
   * index.series_note(row);
   * ```
   */
  public series_note(row: SeriesRow): boolean {
    if (this.seriesHeld.has(row.seriesId)) return false;
    this.seriesHeld.add(row.seriesId);
    const cut: number = row.folder.lastIndexOf('/');
    const series: SeriesEntry = {
      id: row.seriesId, uid: row.seriesUID, description: row.seriesDescription, protocol: row.protocol, modality: row.modality, leaf: row.folder.slice(cut + 1),
    };
    const key: string = `${row.pacs}${KEY_SEPARATOR}${row.studyUID}`;
    const held: StudyEntry | undefined = this.studies.get(key);
    if (held === undefined) {
      this.studies.set(key, {
        pacs: row.pacs, studyUID: row.studyUID, patientId: row.patientId, patientName: row.patientName,
        birthDate: row.birthDate, sex: row.sex, date: row.date, description: row.description, accession: row.accession,
        modalities: row.modality === '' ? [] : [row.modality],
        folder: row.folder.slice(0, Math.max(cut, 0)),
        registeredAt: row.registeredAt, series: [series],
      });
      return true;
    }
    held.series.push(series);
    if (row.modality !== '' && !held.modalities.includes(row.modality)) held.modalities = [...held.modalities, row.modality].sort();
    if (Date.parse(row.registeredAt) > Date.parse(held.registeredAt)) held.registeredAt = row.registeredAt;
    held.patientName ||= row.patientName;
    held.birthDate ||= row.birthDate;
    held.sex ||= row.sex;
    held.description ||= row.description;
    held.accession ||= row.accession;
    return true;
  }

  /**
   * Every study held, in no order.
   *
   * @returns The studies.
   *
   * @example
   * ```ts
   * index.studies_all().length;
   * ```
   */
  public studies_all(): StudyEntry[] {
    return [...this.studies.values()];
  }

  /**
   * How many series are held.
   *
   * @returns The count.
   *
   * @example
   * ```ts
   * index.series_count(); // 97574
   * ```
   */
  public series_count(): number {
    return this.seriesHeld.size;
  }

  /**
   * When the latest series held was registered: where asking for new ones begins.
   *
   * @returns An ISO timestamp, or null when nothing is held.
   *
   * @example
   * ```ts
   * index.newest_get(); // '2027-01-01T10:00:00Z'
   * ```
   */
  public newest_get(): string | null {
    let newest: string | null = null;
    for (const study of this.studies.values()) {
      if (newest === null || Date.parse(study.registeredAt) > Date.parse(newest)) newest = study.registeredAt;
    }
    return newest;
  }

  /**
   * How far back the walk has reached.
   *
   * @returns An ISO timestamp, or null before the walk began.
   *
   * @example
   * ```ts
   * index.floor_get();
   * ```
   */
  public floor_get(): string | null {
    return this.floor;
  }

  /**
   * Whether every series registered before the walk began has been read.
   *
   * @returns True once the walk has reached the first.
   *
   * @example
   * ```ts
   * index.complete_is();
   * ```
   */
  public complete_is(): boolean {
    return this.complete;
  }

  /**
   * Records how far back the walk has reached.
   *
   * @param at - The start of the last window read, as an ISO timestamp.
   * @param complete - Whether nothing older is left.
   *
   * @example
   * ```ts
   * index.floor_set('2026-12-01T00:00:00Z', false);
   * ```
   */
  public floor_set(at: string, complete: boolean): void {
    this.floor = at;
    this.complete = complete;
  }

  /**
   * The index as it is to be kept on disk.
   *
   * @returns The snapshot; its studies are the index's own, to be written and not changed.
   *
   * @example
   * ```ts
   * JSON.stringify(index.snapshot_create());
   * ```
   */
  public snapshot_create(): StudyIndexSnapshot {
    return { studies: this.studies_all(), floor: this.floor, complete: this.complete };
  }

  /**
   * Takes a snapshot in place of what is held.
   *
   * @param snapshot - A validated snapshot.
   *
   * @example
   * ```ts
   * index.snapshot_restore(snapshot);
   * ```
   */
  public snapshot_restore(snapshot: StudyIndexSnapshot): void {
    this.index_clear();
    for (const study of snapshot.studies) {
      this.studies.set(`${study.pacs}${KEY_SEPARATOR}${study.studyUID}`, study);
      for (const one of study.series) this.seriesHeld.add(one.id);
    }
    this.floor = snapshot.floor;
    this.complete = snapshot.complete;
  }

  /**
   * Empties the index: a change of identity, or a walk begun again.
   *
   * @example
   * ```ts
   * index.index_clear();
   * ```
   */
  public index_clear(): void {
    this.studies.clear();
    this.seriesHeld.clear();
    this.floor = null;
    this.complete = false;
  }
}

/** The session's own index. */
const indexOwn: StudyIndex = new StudyIndex();

/** The index as each piece of work is to see it: work begun as someone else is handed a spare. */
const indexShared: StudyIndex = identityPartition_make(indexOwn, (): StudyIndex => new StudyIndex());

identityChange_listen((): void => { indexOwn.index_clear(); });

/**
 * The session's study index.
 *
 * @returns The index of the identity now connected.
 *
 * @example
 * ```ts
 * studyIndex_get().studies_all();
 * ```
 */
export function studyIndex_get(): StudyIndex {
  return indexShared;
}
