/**
 * An old plan read in the assistant, kept in the surveyor's own browser until they have dealt with it (stage 366, ADR 0374). A read takes
 * minutes and is counted, and the page may reload under it (a deploy, a dropped connection), so the read and every choice made on it are
 * kept as they change: for a week, for this person on this device, gone at sign-out (ADR 0258).
 *
 * What is kept is the reader's answer as it came, never a changed plan, so it is joined to the plan as that is when the page opens
 * again. It is checked by the same form as when it first arrived: one kept by an older Farbaek whose form has changed is put away.
 */
import { z } from "zod";
import { MERGE_GROUPS, type MergeChoice, type MergeGroup } from "./merge";
import { rawReadSchema, type RawRead } from "./read";

const KEPT_VERSION = 1;
const key = z.string().min(1).max(400);
const words = z.string().max(4_000);
const schema = z.object({
  v: z.literal(KEPT_VERSION),
  projectId: z.string().min(1).max(100),
  raw: rawReadSchema,
  words: words,
  /** Still waiting for the surveyor; a read that was dealt with is kept too, so a part of it can be asked for later. */
  open: z.boolean(),
  groups: z.array(z.enum(MERGE_GROUPS)).max(MERGE_GROUPS.length).nullable(),
  scansKept: z.boolean().optional(),
  choice: z
    .object({
      as: z.enum(["same", "resurvey"]).optional(),
      taken: z.array(z.tuple([key, words])).max(2_000),
      mine: z.array(key).max(2_000),
      confirmed: z.array(key).max(2_000),
      off: z.array(key).max(2_000).optional(),
      edits: z.record(key, words),
    })
    .nullable(),
});

/** The last old plan read into this plan's assistant, with the surveyor's choices on it. */
export interface ReadInHand {
  raw: RawRead;
  words: string;
  open: boolean;
  /** The parts they asked about, or null for all of it. */
  groups: MergeGroup[] | null;
  /** Null until they change a tick: the starting ticks then follow the plan as it stands. */
  choice: MergeChoice | null;
  /** Whether the scans were kept with the project, when that was asked for. */
  scansKept?: boolean;
}

export const keepImport = (projectId: string, r: ReadInHand): unknown => ({
  v: KEPT_VERSION,
  projectId,
  raw: r.raw,
  words: r.words.slice(0, 4_000),
  open: r.open,
  groups: r.groups,
  ...(r.scansKept === undefined ? {} : { scansKept: r.scansKept }),
  choice: r.choice ? { ...(r.choice.as ? { as: r.choice.as } : {}), taken: [...r.choice.taken], mine: [...r.choice.mine], confirmed: [...r.choice.confirmed], ...(r.choice.off?.size ? { off: [...r.choice.off] } : {}), edits: { ...r.choice.edits } } : null,
});

export function keptImport(projectId: string, kept: unknown): ReadInHand | null {
  const p = schema.safeParse(kept);
  if (!p.success || p.data.projectId !== projectId) return null;
  const k = p.data;
  return {
    raw: k.raw as RawRead,
    words: k.words,
    open: k.open,
    groups: k.groups,
    ...(k.scansKept === undefined ? {} : { scansKept: k.scansKept }),
    choice: k.choice ? { ...(k.choice.as ? { as: k.choice.as } : {}), taken: new Map(k.choice.taken), mine: new Set(k.choice.mine), confirmed: new Set(k.choice.confirmed), ...(k.choice.off ? { off: new Set(k.choice.off) } : {}), edits: k.choice.edits } : null,
  };
}
