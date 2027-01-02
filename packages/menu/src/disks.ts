/**
 * @file What `df` answers in a stratus session: how full the disks of each
 * VM and cluster are, in bytes, as the surfaces read it.
 *
 * Key components:
 * - disksModelSchema: the answer, place by place.
 * - diskRowSchema: one disk, file system or volume claim.
 *
 * Typical usage:
 * ```ts
 * const model: DisksModel = disksModelSchema.parse(envelope.model?.data);
 * ```
 *
 * Dependencies: zod.
 */
import { z } from 'zod';

/** The model kind `df` carries. */
export const STRATUS_DISKS_MODEL_KIND = 'stratus.disks' as const;

/** Something that takes room on a disk. */
export const diskPartSchema = z.object({
  /** What it is (`images`, `ChRIS files`). */
  name: z.string(),
  /** Its bytes. */
  used: z.number(),
});

/** Something that takes room on a disk, as `df` answers it. */
export type DiskPart = z.infer<typeof diskPartSchema>;

/** One disk, file system or volume claim. */
export const diskRowSchema = z.object({
  /** Where it is: a mount point, a claim's namespace and name, a node. */
  where: z.string(),
  /** Its size in bytes, or null when it is not said or it has no fixed size. */
  size: z.number().nullable(),
  /** The bytes used, or null when not said. */
  used: z.number().nullable(),
  /** The bytes an ordinary process may still write, or null when not said or it has no fixed size. */
  free: z.number().nullable(),
  /** Whether it takes what it is given and bills for it, so it has no size to fill. */
  grows: z.boolean(),
  /** What is known to take its room. */
  parts: z.array(diskPartSchema),
  /** Why its use is not said. */
  why: z.string().optional(),
});

/** One disk as `df` answers it. */
export type DiskRow = z.infer<typeof diskRowSchema>;

/** The disks of one VM or cluster. */
export const diskPlaceSchema = z.object({
  name: z.string(),
  kind: z.enum(['vm', 'cluster']),
  rows: z.array(diskRowSchema),
  /** Why none, or not all, could be read. */
  why: z.string().optional(),
});

/** One VM's or cluster's disks as `df` answers them. */
export type DiskPlace = z.infer<typeof diskPlaceSchema>;

/** What `df` answers. */
export const disksModelSchema = z.object({
  places: z.array(diskPlaceSchema),
});

/** What `df` answers, read back. */
export type DisksModel = z.infer<typeof disksModelSchema>;
