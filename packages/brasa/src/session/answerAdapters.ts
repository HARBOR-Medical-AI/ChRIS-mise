/**
 * @file What each listing's rows are, for numbering.
 *
 * One adapter per model kind, registered once. A listing that has no adapter
 * simply has no numbers, which is the honest default: a model whose rows
 * nobody has said how to name cannot be acted on by index.
 *
 * @module
 */
import path from 'path';

import { patientAddress_format, type PacsHeldSeries, type PacsQueryModel, type PacsSeries, type PacsSeriesListModel, type PacsStudy } from '@fnndsc/menu';

import { AnswerRow, answerAdapter_register, answerFilter_register } from './answer.js';
import { itemType_isContainer } from '../core/itemKinds.js';
import { answerOperands_register } from '../core/variables.js';

/** One target's listing, as `fs.listing` carries it. */
interface FsListing {
  path: string;
  items: Array<{ name: string; type?: string }>;
}

/** A patient as a PACS answer's rows name one. */
interface PacsPatientRef {
  /** The MRN. */
  patientId: string;
  /** The server that answered for them, when the answer says. */
  server?: string;
  /** Their name, when known. */
  patientName?: string;
}

/** A cohort member, as far as numbering reads it. */
interface CohortMember {
  /** Where the member lives. */
  vfsPath?: string;
  /** What it says of itself. */
  description?: string;
  /** `dir`, `file`, or a series. */
  kind?: string;
}

/**
 * A scheduled pipeline's operands: bare, a variable holding one is its
 * nodes' instance ids. A scheduled pipeline is one record, not a listing to
 * number.
 *
 * @param data - The `pipeline.scheduled` model's data.
 * @returns The instance ids, or null when the data holds no nodes.
 */
function pipelineOperands_read(data: unknown): string[] | null {
  const instances: unknown = (data as { instances?: unknown } | null)?.instances;
  if (!Array.isArray(instances)) return null;
  return instances
    .map((node: unknown): unknown => (node as { instanceId?: unknown } | null)?.instanceId)
    .filter((id: unknown): id is number => typeof id === 'number')
    .map((id: number): string => String(id));
}

/**
 * A file listing's rows: paths, in the order the listing rendered them,
 * flattened across targets the way `ls a b` prints them.
 *
 * @param data - The `fs.listing` model's data.
 * @returns The rows, or null when the data is no listing.
 */
function fsListingRows_read(data: unknown): AnswerRow[] | null {
  if (!Array.isArray(data)) return null;
  const rows: AnswerRow[] = [];
  for (const listing of data as FsListing[]) {
    if (listing === null || typeof listing !== 'object' || !Array.isArray(listing.items)) continue;
    for (const item of listing.items) {
      rows.push({
        kind: itemType_isContainer(item.type ?? '') ? 'DIR' : 'FIL',
        values: [path.posix.join(listing.path, item.name)],
        label: item.name,
        text: item.name,
      });
    }
  }
  return rows;
}

/**
 * A PACS answer's patients. An answer that names its patients is taken at
 * its word; one that does not (a single question, an older daemon) has a
 * patient for every study's patient, in the studies' order: the same rows
 * the surface derives, so the numbers land on them.
 *
 * @param model - The answer.
 * @returns Its patients.
 */
function pacsPatients_derive(model: PacsQueryModel): PacsPatientRef[] {
  return Array.isArray(model.patients) && model.patients.length > 0
    ? model.patients
    : (model.studies as PacsStudy[]).reduce((seen: PacsPatientRef[], study: PacsStudy) => {
      if (!seen.some((one): boolean => one.patientId === study.patientId)) {
        seen.push({ patientId: study.patientId, ...(study.patientName !== undefined ? { patientName: study.patientName } : {}) });
      }
      return seen;
    }, []);
}

/**
 * Whether a study is a patient's: the same MRN, and the same server when both say.
 *
 * @param patient - The patient.
 * @param study - The study.
 * @returns True when the study is theirs.
 */
function study_isPatients(patient: PacsPatientRef, study: PacsStudy): boolean {
  return study.patientId === patient.patientId && (patient.server === undefined || study.server === undefined || study.server === patient.server);
}

/**
 * The patient rows: each hands over every series of every study of theirs.
 * A patient the PACS answered nothing for has nothing to hand and wears no
 * number.
 *
 * @param model - The answer.
 * @param patients - Its patients.
 * @returns One row per patient with a series to hand.
 */
function pacsPatientRows_build(model: PacsQueryModel, patients: readonly PacsPatientRef[]): AnswerRow[] {
  const rows: AnswerRow[] = [];
  for (const patient of patients) {
    const theirs: PacsStudy[] = (model.studies as PacsStudy[]).filter((study: PacsStudy): boolean =>
      study_isPatients(patient, study));
    const seriesPaths: string[] = theirs
      .flatMap((study: PacsStudy): PacsSeries[] => (Array.isArray(study.series) ? study.series : []))
      .map((one: PacsSeries): string | undefined => one.vfsPath)
      .filter((one: string | undefined): one is string => typeof one === 'string');
    if (seriesPaths.length === 0) continue;
    rows.push({ kind: 'PAT', address: patientAddress_format(patient), values: seriesPaths, label: patient.patientName || patient.patientId, text: `${patient.patientName ?? ''} (ID: ${patient.patientId})` });
  }
  return rows;
}

/**
 * Builds the `STD` answer row for a single PACS study.
 *
 * @param study - The PACS study.
 * @param studyPath - The VFS path of the study.
 * @param seriesPaths - The VFS paths of its series.
 * @param patients - Derived patient references for parent linkage.
 * @returns The `STD` answer row.
 */
function pacsStudyRow_build(
  study: PacsStudy,
  studyPath: string,
  seriesPaths: readonly string[],
  patients: readonly PacsPatientRef[],
): AnswerRow {
  // A study's patient, by the same match the patients were found with: the
  // parent a filter keeps a study with.
  const owner: PacsPatientRef | undefined = patients.find((patient: PacsPatientRef): boolean => study_isPatients(patient, study));
  const parent: string | undefined = owner === undefined ? undefined : `PAT:${patientAddress_format(owner)}`;
  return {
    kind: 'STD',
    // The study's own path leads, as the address a surface matches on;
    // its series follow, as what a verb is handed.
    values: [studyPath, ...seriesPaths],
    label: study.description || 'study',
    text: [study.description, study.date, study.modalities].filter((one: string): boolean => one !== '').join('   '),
    ...(parent !== undefined ? { parent } : {}),
  };
}

/**
 * Builds the `SER` answer row for a single PACS series.
 *
 * @param one - The PACS series.
 * @param seriesPath - The VFS path of the series.
 * @param studyPath - The parent study's VFS path, if present.
 * @returns The `SER` answer row.
 */
function pacsSeriesRow_build(
  one: PacsSeries,
  seriesPath: string,
  studyPath: string | undefined,
): AnswerRow {
  return {
    kind: 'SER',
    values: [seriesPath],
    label: one.description || one.modality || 'series',
    text: `${one.description || '(no description)'}${one.modality ? ` [${one.modality}]` : ''}${one.fileCount === undefined ? '' : ` ${one.fileCount} files`}`,
    ...(typeof studyPath === 'string' ? { parent: `STD:${studyPath}` } : {}),
  };
}

/**
 * The study and series rows: a study hands over its series, a series
 * itself; each names its parent, which a filter keeps it with.
 *
 * @param model - The answer.
 * @param patients - Its patients, a study's parent found among them.
 * @returns The rows, each study followed by its series.
 */
function pacsStudyRows_build(model: PacsQueryModel, patients: readonly PacsPatientRef[]): AnswerRow[] {
  const rows: AnswerRow[] = [];
  for (const study of model.studies as PacsStudy[]) {
    const series: PacsSeries[] = Array.isArray(study.series) ? study.series : [];
    const seriesPaths: string[] = series
      .map((one: PacsSeries): string | undefined => one.vfsPath)
      .filter((one: string | undefined): one is string => typeof one === 'string');
    if (typeof study.vfsPath === 'string') {
      rows.push(pacsStudyRow_build(study, study.vfsPath, seriesPaths, patients));
    }
    for (const one of series) {
      if (typeof one.vfsPath !== 'string') continue;
      rows.push(pacsSeriesRow_build(one, one.vfsPath, study.vfsPath));
    }
  }
  return rows;
}

/**
 * A PACS answer's rows: its PATIENTS, its STUDIES and its SERIES, each in
 * its own sequence, what the surface's GATHER on each hands over, so
 * `pull @PAT001` and `gather add @STD001` act on the whole of it, while
 * `@SER003` names one series.
 *
 * @param data - The `pacs.query` model's data.
 * @returns The rows, or null when the data holds no studies.
 */
function pacsQueryRows_read(data: unknown): AnswerRow[] | null {
  const model: PacsQueryModel | null = data as PacsQueryModel | null;
  if (model === null || !Array.isArray(model.studies)) return null;
  const patients: PacsPatientRef[] = pacsPatients_derive(model);
  return [...pacsPatientRows_build(model, patients), ...pacsStudyRows_build(model, patients)];
}

/**
 * A cohort member's kind code.
 *
 * @param member - The member.
 * @returns `DIR`, `FIL` or `SER`.
 */
function memberKind_code(member: CohortMember): string {
  return member.kind === 'dir' ? 'DIR' : member.kind === 'file' ? 'FIL' : 'SER';
}

/**
 * A cohort's rows: its members, which is what makes `gather remove @2` read
 * the same way as every other numbered act.
 *
 * @param data - The `gather.cohort` model's data.
 * @returns The rows, or null when the data holds no members.
 */
function gatherCohortRows_read(data: unknown): AnswerRow[] | null {
  const state = data as { series?: CohortMember[] } | null;
  if (state === null || !Array.isArray(state.series)) return null;
  return state.series
    .filter((member): boolean => typeof member.vfsPath === 'string')
    .map((member): AnswerRow => ({
      kind: memberKind_code(member),
      values: [member.vfsPath as string],
      label: member.description ?? path.posix.basename(member.vfsPath as string),
      text: `${member.description ?? path.posix.basename(member.vfsPath as string)} ${member.vfsPath as string}`,
    }));
}

/**
 * The rows of a list of series across studies. Each is known by its folder, which is what a cohort takes.
 *
 * @param data - The `pacs.series` model's data.
 * @returns The rows, or null when the data holds no series.
 */
function pacsSeriesRows_read(data: unknown): AnswerRow[] | null {
  const model: PacsSeriesListModel | null = data as PacsSeriesListModel | null;
  if (model === null || !Array.isArray(model.series)) return null;
  return model.series.map((one: PacsHeldSeries): AnswerRow => ({
    kind: 'SER',
    values: [one.folderPath],
    label: one.description,
    text: [one.description, one.protocol, one.modality, one.patientId, one.patientName, one.date, one.studyDescription].join(' '),
  }));
}

/**
 * A list of series kept to those a filter kept.
 *
 * @param data - The `pacs.series` model's data.
 * @param keep - The rows kept.
 * @returns The list, kept.
 */
function pacsSeries_filter(data: unknown, keep: ReadonlySet<string>): unknown {
  const model: PacsSeriesListModel = data as PacsSeriesListModel;
  return { ...model, series: model.series.filter((one: PacsHeldSeries): boolean => keep.has(`SER:${one.folderPath}`)) };
}

/**
 * A file listing kept to the rows a filter kept (`KIND:address`), as the
 * same kind of model, so it renders, numbers and travels as before (#1100).
 *
 * @param data - The `fs.listing` model's data.
 * @param keep - The rows kept.
 * @returns The listing, kept.
 */
function fsListing_filter(data: unknown, keep: ReadonlySet<string>): unknown {
  return (Array.isArray(data) ? (data as FsListing[]) : []).map((listing: FsListing) => ({
    ...listing,
    items: listing.items.filter((item) => keep.has(`${itemType_isContainer(item.type ?? '') ? 'DIR' : 'FIL'}:${path.posix.join(listing.path, item.name)}`)),
  }));
}

/**
 * A PACS answer kept to the studies, series and patients a filter kept.
 *
 * @param data - The `pacs.query` model's data.
 * @param keep - The rows kept.
 * @returns The answer, kept.
 */
function pacsQuery_filter(data: unknown, keep: ReadonlySet<string>): unknown {
  const model: PacsQueryModel = data as PacsQueryModel;
  const studies: PacsStudy[] = (model.studies as PacsStudy[])
    .filter((study: PacsStudy): boolean => typeof study.vfsPath === 'string' && keep.has(`STD:${study.vfsPath}`))
    .map((study: PacsStudy): PacsStudy => ({ ...study, series: study.series.filter((one: PacsSeries): boolean => typeof one.vfsPath === 'string' && keep.has(`SER:${one.vfsPath}`)) }));
  const patients = Array.isArray(model.patients) ? model.patients.filter((patient): boolean => keep.has(`PAT:${patientAddress_format(patient)}`)) : undefined;
  return { ...model, studies, ...(patients !== undefined ? { patients } : {}) };
}

/**
 * A cohort kept to the members a filter kept, the rest of its state as it was.
 *
 * @param data - The `gather.cohort` model's data.
 * @param keep - The rows kept.
 * @returns The cohort, kept.
 */
function gatherCohort_filter(data: unknown, keep: ReadonlySet<string>): unknown {
  const state = data as { series?: CohortMember[] } & Record<string, unknown>;
  return { ...state, series: (state.series ?? []).filter((member): boolean => keep.has(`${memberKind_code(member)}:${member.vfsPath ?? ''}`)) };
}

/**
 * Registers the adapters. Called once, when the engine is created.
 */
export function answerAdapters_register(): void {
  answerOperands_register('pipeline.scheduled', pipelineOperands_read);
  answerAdapter_register('fs.listing', fsListingRows_read);
  answerAdapter_register('pacs.query', pacsQueryRows_read);
  answerAdapter_register('pacs.series', pacsSeriesRows_read);
  answerAdapter_register('gather.cohort', gatherCohortRows_read);
  answerFilter_register('fs.listing', fsListing_filter);
  answerFilter_register('pacs.query', pacsQuery_filter);
  answerFilter_register('pacs.series', pacsSeries_filter);
  answerFilter_register('gather.cohort', gatherCohort_filter);
}
