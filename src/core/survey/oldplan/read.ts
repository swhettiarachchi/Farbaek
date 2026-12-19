/**
 * One read of an old plan's scans, and the one way it is joined to a plan (stage 366, ADR 0374). The reader's four answers (the
 * details, the list of the paper's writing and the two copies of the figures) are kept as they came, so the same read can be joined
 * to the plan as it is at any moment: on the server when the Draft step reads, and in the browser when the surveyor reads a scan from
 * the assistant and goes on working while it is read. Pure: nothing here calls a model, and no figure is checked here (figures.ts).
 */
import { z } from "zod";
import { DraftOutputSchema, acceptDraft, placeSources, type DraftOutput, type DraftResult } from "../ai-draft";
import { READ_SOURCES_MAX, readSourceSchema, type ReadSource, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { FiguresOutputSchema, mergeFigures, type FiguresOutput } from "./figures";
import { withInventory, type InventorySaid } from "./inventory";
import { InventoryOutputSchema, type InventoryOutput } from "./lines";
import type { FiguresRead } from "./start";

/** What the reader answered, as it came, with the scans it was given. */
export interface RawRead {
  /** When it was read, and by which model. */
  at: string;
  model: string;
  /** The scans as they were sent, in their order: a detail's `file` counts into this list, 1 first. */
  sources: ReadSource[];
  details: DraftOutput;
  /** The two copies of the figures, each null when it didn't come back. Null altogether when they weren't asked for. */
  copies: (FiguresOutput | null)[] | null;
  /** Why the figures weren't asked for though they were wanted. */
  notCopied?: string;
  list: InventoryOutput | null;
}

/** The same, checked when it comes back from the browser's own store or over the wire. */
export const rawReadSchema = z.object({
  at: z.string().max(40),
  model: z.string().max(200),
  sources: z.array(readSourceSchema).min(1).max(READ_SOURCES_MAX),
  details: DraftOutputSchema,
  copies: z.array(FiguresOutputSchema.nullable()).max(2).nullable(),
  notCopied: z.string().max(400).optional(),
  list: InventoryOutputSchema.nullable(),
});

export const FIGURES_DRAWN_SAID = "This plan was drawn from the old plan's figures it already keeps, so they were left as they are and not read again. To read the figures afresh, start another plan from the old plan.";
export const SCANS_FULL_SAID = `This plan has been read from ${READ_SOURCES_MAX} scans already, the most it keeps track of, so the figures weren't read. Start another plan from this old plan.`;

/** Why the figures can't be kept on this plan, or null: one drawn from its figures keeps them, and the list of scans has an end. */
export function figuresCantBeKept(doc: SurveyDocument, sent: readonly ReadSource[]): string | null {
  const kept = doc.detailsRead;
  if (kept?.figures?.drawn) return FIGURES_DRAWN_SAID;
  return placeSources(kept?.sources ?? [], sent).place.some((p) => p < 0) ? SCANS_FULL_SAID : null;
}

/**
 * The copies of the figures, joined to a read that came back (stage 360). The first copy stands as the figures and the second beside
 * it wherever it differs; with one copy nothing can be called agreed. A deed, or a page that prints no figures, changes nothing, and
 * figures an earlier read left stay. Nothing here checks a figure: the tested core does that wherever the record is shown.
 */
export function withFigures(result: { document: SurveyDocument }, copies: readonly (FiguresOutput | null)[], sent: readonly ReadSource[], at: string, before: SurveyDocument): { document: SurveyDocument; figures: FiguresRead } {
  const got = copies.filter((c): c is FiguresOutput => c !== null);
  const none = (missed: string): { document: SurveyDocument; figures: FiguresRead } => ({ document: result.document, figures: { reads: got.length === 2 ? 2 : got.length === 1 ? 1 : 0, lots: 0, sides: 0, coordinates: 0, replaces: false, dropped: [], questions: [], missed } });
  // A plan drawn from its figures keeps them as they were then: its points came from them.
  if (before.detailsRead?.figures?.drawn) return none(FIGURES_DRAWN_SAID);
  if (got.length === 0) return none("The old plan's bearings and distances couldn't be copied this time, so none are kept. Read it again for them; the details that were read are not affected.");
  const listed = placeSources(result.document.detailsRead?.sources ?? [], sent);
  if (listed.place.some((p) => p < 0)) return none(SCANS_FULL_SAID);
  const merged = mergeFigures(got[0]!, got[1] ?? null, at, listed.place.map((p) => p + 1));
  // A page the file doesn't have is its first page, as for a detail.
  const record = { ...merged.record, lots: merged.record.lots.map((l) => ({ ...l, page: l.page <= (listed.sources[l.file - 1]?.pages ?? 1) ? l.page : 1 })) };
  const said: FiguresRead = {
    reads: got.length === 2 ? 2 : 1,
    lots: record.lots.length,
    sides: record.lots.reduce((n, l) => n + l.legs.length, 0),
    coordinates: record.coordinates.length,
    replaces: before.detailsRead?.figures !== undefined,
    dropped: merged.dropped,
    questions: merged.questions,
  };
  if (record.lots.length === 0 && record.coordinates.length === 0) return { document: result.document, figures: { ...said, replaces: false } };
  const read = result.document.detailsRead;
  return { document: { ...result.document, detailsRead: { ...(read ?? { toPlace: [], legend: [] }), at, sources: listed.sources, figures: record } }, figures: said };
}

/** A read joined to a plan: what was put on it, what was left out and why, and what its figures and its list came to. */
export type JoinedRead = DraftResult & { figures?: FiguresRead; inventory: InventorySaid };

/**
 * The read joined to `document`, by the same steps wherever it is done: the details put where they belong, then the figures kept as a
 * record, then the list of the paper's writing, last so each line can be joined to the details this read put on the plan.
 */
export function joinRead(raw: RawRead, document: SurveyDocument, points: readonly SurveyPoint[]): JoinedRead {
  const result = acceptDraft(raw.details, { document, points, source: "ai_photo", brief: "", now: new Date(raw.at), sources: raw.sources });
  const figured = raw.notCopied
    ? { document: result.document, figures: { reads: 0 as const, lots: 0, sides: 0, coordinates: 0, replaces: false, dropped: [], questions: [], missed: raw.notCopied } }
    : raw.copies === null
      ? { document: result.document }
      : withFigures(result, raw.copies, raw.sources, raw.at, document);
  const listed = withInventory({ document: figured.document, accepted: result.accepted }, raw.list, raw.sources, raw.at);
  return { ...result, ...figured, document: listed.document, inventory: listed.inventory };
}
