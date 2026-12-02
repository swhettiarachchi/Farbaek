/**
 * A read waiting for the surveyor's review, kept in their browser while they check it (stage 353, ADR 0356).
 *
 * A description or an old plan read into a draft lives only on the page until it's saved. A deploy restarts the server, so a save
 * pressed while one lands fails and the page may reload: before this, the read and every choice made on it were lost. So the review is
 * kept as it changes, in the browser's own store (ADR 0258: per person, gone at sign-out), and brought back when the page opens again
 * on the same version of the plan, for a week from the read.
 *
 * - **Only the same plan:** a review is brought back only on the version it was read on. The server saves a draft only on that
 *   version, so a review of an older one could never be saved; it's put away and the surveyor is told why, and whether their own save
 *   of it may have gone through.
 * - **Checked again:** what comes back is parsed as the plan's document is, so a review kept by an older Farbaek whose plan format
 *   has changed since is put away, never shown half read.
 * - **Nothing trusted from it:** what's kept is the surveyor's own review on their own device, and the save checks everything again on
 *   the server, as it does for a review that never left the page.
 */
import { z } from "zod";
import type { DraftResult } from "./ai-draft";
import { surveyDocumentSchema } from "./document";

/** The format's number: a review kept in another format is put away. */
const KEPT_VERSION = 1;
/** How long a read waits for its review: a week from when it was read, however often it's opened (the store's own limit, ADR 0258). */
export const REVIEW_KEPT_MS = 7 * 24 * 3_600_000;
/** A changed word is cut to this when it's kept; saving cuts it again to what its field holds. */
const EDIT_MAX = 2_000;

const key = z.string().min(1).max(200);
// Generous: a lot's label lists its corners and the notes' label every note, so a read's own words are never what makes it unreadable.
const words = z.string().max(20_000);
const keys = z.array(key).max(2_000);

const keptSchema = z.object({
  v: z.literal(KEPT_VERSION),
  projectId: z.string().min(1).max(100),
  /** When the read was first kept, in milliseconds since 1970 on this device. */
  since: z.number().finite(),
  /** Set just before its save is sent, so a reload that finds the plan moved on can say the save may have gone through. */
  sent: z.boolean(),
  result: z.object({
    source: z.enum(["ai_brief", "ai_photo"]),
    /** The plan's version the read was made on, which the save goes onto. */
    baseVersion: z.number().int().nonnegative(),
    model: z.string().max(200),
    document: surveyDocumentSchema,
    accepted: z.array(z.object({ key, label: words, evidence: words.optional() })).max(2_000),
    dropped: z.array(z.object({ what: words, why: words })).max(500),
    questions: z.array(words).max(200),
    suggestions: z.array(z.object({ key, label: words, value: words, current: words })).max(500).optional(),
    roadEdits: keys.optional(),
    redraw: z
      .object({
        said: words,
        values: z.array(z.object({ key, value: words })).max(50),
        lot: z.object({ id: key, label: words }).optional(),
      })
      .optional(),
  }),
  review: z.object({
    removed: keys,
    confirmed: keys,
    adopted: keys,
    redraw: z.boolean(),
    edits: z.record(key, z.string().max(EDIT_MAX)).refine((e) => Object.keys(e).length <= 2_000),
  }),
});

/** The read as the page holds it: the draft, which source it came from, the version it was read on and the model that read it. */
export type KeptResult = DraftResult & { source: "ai_brief" | "ai_photo"; baseVersion: number; model: string };

/** The surveyor's choices on it so far. */
export interface KeptChoices {
  removed: ReadonlySet<string>;
  confirmed: ReadonlySet<string>;
  adopted: ReadonlySet<string>;
  redraw: boolean;
  edits: Readonly<Record<string, string>>;
}

/** What's kept: the read and the choices, as plain values a browser's store takes. */
export type KeptReview = z.input<typeof keptSchema>;

/** A review as it's kept, for one project: `since` is when the read was first kept, `sent` whether its save is on its way. */
export function keepReview(projectId: string, result: KeptResult, choices: KeptChoices, kept: { since: number; sent?: boolean }): KeptReview {
  const { source, baseVersion, model, document, accepted, dropped, questions, suggestions, roadEdits, redraw } = result;
  return {
    v: KEPT_VERSION,
    projectId,
    since: kept.since,
    sent: kept.sent === true,
    result: { source, baseVersion, model, document, accepted, dropped, questions, ...(suggestions ? { suggestions } : {}), ...(roadEdits ? { roadEdits } : {}), ...(redraw ? { redraw } : {}) },
    review: {
      removed: [...choices.removed],
      confirmed: [...choices.confirmed],
      adopted: [...choices.adopted],
      redraw: choices.redraw,
      edits: Object.fromEntries(Object.entries(choices.edits).map(([k, v]) => [k, v.slice(0, EDIT_MAX)])),
    },
  };
}

/**
 * What a kept review is now:
 * - `back`: brought back as it was;
 * - `moved`: read on a version the plan has moved on from, and whether its save had been sent;
 * - `expired`: read more than a week ago;
 * - `unreadable`: not one this Farbaek can read, or another project's.
 */
export type BroughtBack =
  | { status: "back"; since: number; result: KeptResult; choices: KeptChoices }
  | { status: "moved"; readOn: number; sent: boolean }
  | { status: "expired" }
  | { status: "unreadable" };

/** A kept review, for the plan as it is now: only on the same project and the same version of its plan, and within a week of the read. */
export function bringBack(kept: unknown, plan: { projectId: string; version: number }, now: number): BroughtBack {
  const parsed = keptSchema.safeParse(kept);
  if (!parsed.success || parsed.data.projectId !== plan.projectId) return { status: "unreadable" };
  const { since, sent, result, review } = parsed.data;
  if (now - since > REVIEW_KEPT_MS || since > now + 3_600_000) return { status: "expired" };
  if (result.baseVersion !== plan.version) return { status: "moved", readOn: result.baseVersion, sent };
  // Choices about items no longer in the read are dropped, so nothing points at what isn't there.
  const inRead = new Set(result.accepted.map((a) => a.key));
  const offered = new Set((result.suggestions ?? []).map((s) => s.key));
  return {
    status: "back",
    since,
    result,
    choices: {
      removed: new Set(review.removed.filter((k) => inRead.has(k))),
      confirmed: new Set(review.confirmed.filter((k) => inRead.has(k))),
      adopted: new Set(review.adopted.filter((k) => offered.has(k))),
      redraw: review.redraw && result.redraw !== undefined,
      edits: Object.fromEntries(Object.entries(review.edits).filter(([k]) => inRead.has(k))),
    },
  };
}
