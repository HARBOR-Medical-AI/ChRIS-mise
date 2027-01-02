/**
 * @file The PACS query vocabulary: search results as typed envelope payloads.
 *
 * A `pacs query` answers with studies containing series; the terminal renders
 * them as text while a graphical surface reads this model — the same
 * one-command-two-projections pattern as the DAG models. Series carry their
 * instance UIDs so a surface can lower a selection straight to
 * `pacs pull SeriesInstanceUID:<uid>`.
 *
 * @module
 */
import { z } from 'zod';

/** One series within a found study. */
export const pacsSeriesSchema = z.object({
  seriesUID: z.string(),
  description: z.string(),
  modality: z.string(),
  fileCount: z.number().optional(),
  /** The series' own VFS path under the query — the pull's argument. */
  vfsPath: z.string().optional(),
  /** True when CUBE already holds this series (a pull would just confirm). */
  pulled: z.boolean().optional(),
  /** How many files CUBE holds, when known. */
  pulledFiles: z.number().optional(),
  /** The folder CUBE keeps the pulled series in, when known: what an image pane opens. */
  folderPath: z.string().optional(),
});

/** One found study and its series. */
export const pacsStudySchema = z.object({
  studyUID: z.string().optional(),
  /**
   * The PACS that answered for this study, as its canonical identifier.
   *
   * Present when the answer could have come from more than one server —
   * which is when it matters, because two servers may hold the same study
   * and a row that cannot say which one it came from cannot be acted on.
   */
  server: z.string().optional(),
  /** The study's VFS path under the query — a study-level pull's argument. */
  vfsPath: z.string().optional(),
  description: z.string(),
  patientName: z.string(),
  patientId: z.string(),
  date: z.string(),
  modalities: z.string(),
  accession: z.string(),
  series: z.array(pacsSeriesSchema),
});

/**
 * Where an answer came from: the PACS just now, or a query already stored.
 *
 * CUBE keeps every query it has run, so a question asked before can be
 * answered without troubling the PACS. Which of the two happened is a fact
 * about the answer, and it belongs on the model rather than in each
 * surface's rendering: chell says it in a sentence, argus in a pill, and
 * anything later in whatever voice it has — but all of them from one
 * timestamp, said once by the kernel that knows it.
 */
export const pacsProvenanceSchema = z.object({
  /** True when this answer came from a stored query rather than the PACS. */
  replayed: z.boolean(),
  /**
   * When the PACS actually answered, as an ISO timestamp.
   *
   * The age is stated and never acted on. A query naming an accession is a
   * fact about a study that exists; one naming an MRN can gain a match
   * tomorrow. No heuristic separates those reliably, so the surface says
   * how old an answer is and leaves the judgement with the operator.
   */
  answeredAt: z.string(),
});


/**
 * What became of one patient in a query.
 *
 * Three states, not two. A query that could not be asked is not a query
 * that found nothing: rendering a timeout as `0` is exactly the confident
 * stale answer the replay work exists to refuse. The MRNs that come back
 * are by definition the ones WITH imaging, which makes the answer an
 * operator usually wants — the ones without — the invisible half unless
 * absence is a state the model can say.
 */
export const PACS_PATIENT_STATUSES = ['found', 'none', 'unasked'] as const;

/**
 * Open-world, degrading to `unasked`.
 *
 * A status this contract does not know is one this surface cannot claim an
 * answer for, and `unasked` is the only degrade that never reads as a
 * confident zero.
 */
export const pacsPatientStatusSchema = z.enum(PACS_PATIENT_STATUSES).catch('unasked');

/**
 * One patient the query asked about — found, empty-handed, or unreachable.
 *
 * The studies themselves stay where they are, on the model, each carrying
 * its own `patientId`. This level is not a container for them; it is the
 * record of what was ASKED, which is why it exists at all: a miss owns no
 * study, so a level derived from the studies could never mention it.
 */
export const pacsPatientSchema = z.object({
  /** The identifier as the operator asked it, never normalized. */
  patientId: z.string(),
  /**
   * The PACS this row asked. One patient asked of two servers is two rows,
   * because the answers are two facts and one of them may be a miss.
   */
  server: z.string().optional(),
  /** The name the PACS answered with, when it answered at all. */
  patientName: z.string().optional(),
  status: pacsPatientStatusSchema,
  /** How many studies this patient owns in the answer; 0 for a miss. */
  studyCount: z.number(),
  /** How many series across those studies; 0 for a miss. */
  seriesCount: z.number(),
  /**
   * The CUBE query that answered for this patient. A cohort is N queries,
   * so the id belongs per row rather than on the model.
   */
  queryId: z.number().optional(),
  /**
   * Where this row's answer came from. A fan-out replays some rows and
   * troubles the PACS for others, so provenance is per patient as well as
   * per answer.
   */
  provenance: pacsProvenanceSchema.optional(),
  /**
   * Why a patient went unasked, when something said why.
   *
   * Carried so a surface can name the failure rather than showing an
   * unexplained dash; never set for `found` or `none`, where there is
   * nothing to explain.
   */
  error: z.string().optional(),
});

/**
 * The `pacs.query` model: one query's decoded result. `vfsPath` is where the
 * query lives under `/net/pacs/queries` — a query is a persistent CUBE
 * object, re-checkable later.
 */
export const pacsQueryModelSchema = z.object({
  queryId: z.number(),
  vfsPath: z.string(),
  pacsName: z.string(),
  expression: z.string(),
  studies: z.array(pacsStudySchema),
  /**
   * Optional so an envelope from a daemon that predates replay still
   * parses: a surface reads its absence as "freshly queried, age unknown",
   * which is what such a daemon could only ever have meant.
   */
  provenance: pacsProvenanceSchema.optional(),
  /**
   * Where the answer's table was written, when the query was asked to
   * write one (`--csv-to`): the file's path in the store. Absent when
   * nothing was written. A surface reads this, never the words printed.
   */
  written: z.string().optional(),
  /**
   * Where the answer's table was sent when the write was not seen to finish:
   * the content landed, and whether it reached the name is not known. A
   * surface says so rather than that nothing was written.
   */
  writeUnconfirmed: z.string().optional(),
  /**
   * Every patient the query asked about, hits and misses alike.
   *
   * Optional, like `provenance`: an envelope from a daemon that predates
   * the fan-out still parses, and a surface reads its absence as the
   * single-question case it could only have been.
   */
  patients: z.array(pacsPatientSchema).optional(),
});

export type PacsProvenance = z.infer<typeof pacsProvenanceSchema>;
export type PacsPatientStatus = z.infer<typeof pacsPatientStatusSchema>;
export type PacsPatient = z.infer<typeof pacsPatientSchema>;
export type PacsSeries = z.infer<typeof pacsSeriesSchema>;
export type PacsStudy = z.infer<typeof pacsStudySchema>;
export type PacsQueryModel = z.infer<typeof pacsQueryModelSchema>;


/**
 * One registered PACS server, as a surface needs it.
 *
 * The identifier is what CUBE files a query under and what `--pacsserver`
 * names, so it is the value a control lowers to; the numeric id is what
 * `pacs connect` has always accepted and is kept for that. Liveness is NOT
 * carried: CUBE registers servers, it does not test them, and a field that
 * looked like health would be a claim nobody checked.
 */
export const pacsServerSchema = z.object({
  id: z.number(),
  identifier: z.string(),
  /** True for the server this session is currently connected to. */
  active: z.boolean(),
});

/**
 * The `pacs.servers` model: every PACS registered on this CUBE.
 *
 * A surface offering a choice of servers has to know what there is to
 * choose from, and asking CUBE directly would reach around the session
 * that owns the connection. `pacs list` already asks; it now says so in
 * data as well as in text.
 */
export const pacsServersModelSchema = z.object({
  servers: z.array(pacsServerSchema),
});

export type PacsServer = z.infer<typeof pacsServerSchema>;
export type PacsServersModel = z.infer<typeof pacsServersModelSchema>;

/** One study CUBE holds, as a list of studies shows it. */
export const pacsHeldStudySchema = z.object({
  /** The study's instance UID. */
  studyUID: z.string(),
  /** The PACS it came from, as its identifier. */
  server: z.string(),
  /** The patient's identifier. */
  patientId: z.string(),
  /** The patient's name. */
  patientName: z.string(),
  /** The patient's birth date, or empty. */
  birthDate: z.string(),
  /** The patient's sex, or empty. */
  sex: z.string(),
  /** The study's date. */
  date: z.string(),
  /** The study's description. */
  description: z.string(),
  /** The accession number, or empty. */
  accession: z.string(),
  /** The modalities of its series, each once. */
  modalities: z.array(z.string()),
  /** How many series it has. */
  seriesCount: z.number(),
  /** The folder its series' folders are in: what an image pane opens. */
  folderPath: z.string(),
  /** When CUBE registered the latest of its series, as an ISO timestamp. */
  registeredAt: z.string(),
});

/**
 * The `pacs.studies` model: studies CUBE holds, the latest first, and how
 * much of CUBE they were looked for in.
 */
export const pacsStudiesModelSchema = z.object({
  /** The studies shown. */
  studies: z.array(pacsHeldStudySchema),
  /** How many studies answer the question, those the limit left out included. */
  matched: z.number(),
  /** How many studies the session's index holds. */
  held: z.number(),
  /** Whether the index has every study CUBE holds; false while it is still being read. */
  complete: z.boolean(),
  /** While it is not complete: studies registered before this are not in it yet. */
  since: z.string().nullable(),
  /** Why reading older studies stopped short, or null. */
  failure: z.string().nullable(),
});

/** One series CUBE holds, with what its study says of it, as a list of series across studies shows it. */
export const pacsHeldSeriesSchema = z.object({
  /** The series' instance UID, or empty. */
  seriesUID: z.string(),
  /** Its number in the study, or null when its folder's name has none. */
  number: z.number().nullable(),
  /** Its description, or empty. */
  description: z.string(),
  /** The protocol it was made with, or empty. */
  protocol: z.string(),
  /** Its modality, or empty. */
  modality: z.string(),
  /** The folder its files are in: what a cohort takes and a reading screen opens. */
  folderPath: z.string(),
  /** Its study's instance UID. */
  studyUID: z.string(),
  /** The PACS it came from, as its identifier. */
  server: z.string(),
  /** The patient's identifier. */
  patientId: z.string(),
  /** The patient's name. */
  patientName: z.string(),
  /** The study's date. */
  date: z.string(),
  /** The study's description. */
  studyDescription: z.string(),
});

/** The `pacs.series` model: series CUBE holds, those of the latest study first, and how much of CUBE they were looked for in. */
export const pacsSeriesListModelSchema = z.object({
  /** The series shown. */
  series: z.array(pacsHeldSeriesSchema),
  /** How many series answer the question, those the limit left out included. */
  matched: z.number(),
  /** In how many studies those are. */
  studies: z.number(),
  /** How many series the session's index holds. */
  held: z.number(),
  /** Whether the index has every series CUBE holds; false while it is still being read. */
  complete: z.boolean(),
  /** While it is not complete: series registered before this are not in it yet. */
  since: z.string().nullable(),
  /** Why reading older series stopped short, or null. */
  failure: z.string().nullable(),
});

/** One series CUBE holds, with what its study says of it. */
export type PacsHeldSeries = z.infer<typeof pacsHeldSeriesSchema>;
/** Series CUBE holds, and how much of CUBE they were looked for in. */
export type PacsSeriesListModel = z.infer<typeof pacsSeriesListModelSchema>;

/** The envelope kind of a list of series. */
export const PACS_SERIES_LIST_MODEL_KIND = 'pacs.series' as const;

/** One study CUBE holds, as a list of studies shows it. */
export type PacsHeldStudy = z.infer<typeof pacsHeldStudySchema>;
/** Studies CUBE holds, and how much of CUBE they were looked for in. */
export type PacsStudiesModel = z.infer<typeof pacsStudiesModelSchema>;

/** The studies model's envelope kind. */
export const PACS_STUDIES_MODEL_KIND = 'pacs.studies' as const;

/** The servers model's envelope kind. */
export const PACS_SERVERS_MODEL_KIND = 'pacs.servers' as const;

/** The model's envelope kind. */
export const PACS_QUERY_MODEL_KIND = 'pacs.query' as const;

/**
 * The address a patient row answers to: what a surface matches a numbered
 * handle on, and what the kernel puts on a `PAT` row. A patient has no
 * path of its own — its series do — so the address is minted from what
 * names it in the answer: the identifier as asked, and the PACS asked.
 *
 * @param patient - The patient, as the answer carries it.
 * @returns A stable string no path could be.
 */
export function patientAddress_format(patient: { patientId: string; server?: string | undefined }): string {
  return `pacs:patient:${patient.server ?? '-'}:${patient.patientId}`;
}

/**
 * The DICOM modality codes (PS3.3 C.7.3.1.1.1, defined terms), as a closed
 * set. A surface that must say nothing it does not recognise, a screen-safe
 * answer, shows a modality only when it is one of these.
 */
export const PACS_MODALITIES: ReadonlySet<string> = new Set([
  'AR', 'ASMT', 'AU', 'BDUS', 'BI', 'BMD', 'CR', 'CT', 'CTPROTOCOL', 'DG', 'DOC', 'DX', 'ECG', 'EPS', 'ES',
  'FID', 'GM', 'HC', 'HD', 'IO', 'IOL', 'IVOCT', 'IVUS', 'KER', 'KO', 'LEN', 'LS', 'M3D', 'MG', 'MR', 'NM',
  'OAM', 'OCT', 'OP', 'OPM', 'OPT', 'OPTBSV', 'OPTENF', 'OPV', 'OSS', 'OT', 'PLAN', 'PR', 'PT', 'PX', 'REG',
  'RESP', 'RF', 'RG', 'RTDOSE', 'RTIMAGE', 'RTINTENT', 'RTPLAN', 'RTRAD', 'RTRECORD', 'RTSEGANN', 'RTSTRUCT',
  'RWV', 'SEG', 'SM', 'SMR', 'SR', 'SRF', 'STAIN', 'TEXTUREMAP', 'TG', 'US', 'VA', 'XA', 'XC',
]);

/**
 * Whether a value is a list of DICOM modality codes and nothing else: one
 * code, or several joined by `\`, `,` or `/` as PACS write ModalitiesInStudy.
 *
 * @param value - The value, as it arrived.
 * @returns True when every part is a known code.
 *
 * @example
 * ```typescript
 * modality_isKnown('MR\\CT'); // true
 * modality_isKnown('MRN-TEST-0001'); // false
 * ```
 */
export function modality_isKnown(value: string): boolean {
  const parts: string[] = value.split(/[\\,/]/);
  return parts.length > 0 && parts.every((part: string): boolean => PACS_MODALITIES.has(part));
}

/**
 * One option a PACS query line takes, as a surface that builds or reads the
 * line must know it: its long name, whether it takes a value, and whether a
 * value left out is a question rather than a refusal.
 *
 * @example
 * ```typescript
 * const csvTo: PacsQueryOption = { long: 'csv-to', value: true, asks: true };
 * ```
 */
export interface PacsQueryOption {
  /** Its long name, without the dashes. */
  readonly long: string;
  /** True when it takes a value. */
  readonly value: boolean;
  /** True when, given no value, the value is asked for. */
  readonly asks: boolean;
}

/**
 * The options of `query` and `pacs query`, in the order a line is written
 * with them. The kernel's grammar for the line holds the same options, and a
 * test holds the two together, so a surface reads and writes a query line
 * with the grammar the kernel parses it with.
 */
export const PACS_QUERY_OPTIONS: ReadonlyArray<PacsQueryOption> = [
  { long: 'anon', value: false, asks: false },
  { long: 'title', value: true, asks: false },
  { long: 'pacsserver', value: true, asks: false },
  { long: 'patients', value: true, asks: false },
  { long: 'csv', value: false, asks: false },
  { long: 'force', value: false, asks: false },
  { long: 'table', value: false, asks: false },
  { long: 'series', value: false, asks: false },
  { long: 'fresh', value: false, asks: false },
  { long: 'csv-to', value: true, asks: true },
];
