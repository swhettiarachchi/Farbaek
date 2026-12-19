/**
 * Survey Studio's AI drafting, metered (stage 191, ADR 0202): "Draft the
 * plan" reads the surveyor's description (survey_draft), "Read an old plan"
 * reads photos of an earlier plan or deed (survey_read). Each reserves usage
 * first, is refunded if the call fails, and is checked item by item by
 * `acceptDraft` before anything is shown. Nothing is saved here: the draft
 * goes back to the screen, where the surveyor saves it as a new version if
 * they want it. One audit event records the run, with counts only.
 *
 * A read may also copy the old plan's printed bearings, distances and extents
 * (stage 360, ADR 0365): two more calls beside the first, all three at once,
 * under the one reservation. The copies are set side by side by tested code;
 * a read whose details came back stands even when the figures didn't.
 *
 * Every read of a photo or scan also lists the paper's writing line by line
 * (stage 361, ADR 0368), one more call beside the others under the same
 * reservation: the list the new plan is checked against. A read stands
 * without it, and says the list wasn't made.
 */
import { createHash } from "node:crypto";
import { approxTokens, reserveUnits } from "@/core/billing/rate-card";
import { acceptDraft, placeSources, rawTokens, type DraftResult } from "@/core/survey/ai-draft";
import { READ_SOURCES_MAX, surveyDocumentSchema, type ReadSource, type SurveyDocument } from "@/core/survey/document";
import { INVISIBLE } from "@/core/survey/import/delimited";
import { mergeFigures, type FiguresOutput } from "@/core/survey/oldplan/figures";
import { withInventory, type InventorySaid } from "@/core/survey/oldplan/inventory";
import type { InventoryOutput } from "@/core/survey/oldplan/lines";
import type { FiguresRead } from "@/core/survey/oldplan/start";
import { failureCode, type ClaudeFailure } from "@/server/ai/claude-status";
import type { ProviderUsage } from "@/server/ai/contract-drafter";
import type { SurveyPoint } from "@/core/survey/parcel";
import { TIERS, tierModels } from "@/core/agent/routing";
import { routeModel } from "@/server/ai/routing";
import { platformModels } from "@/server/platform/state";
import {
  SURVEY_DRAFT_PROMPT,
  SURVEY_FIGURES_PROMPT,
  SURVEY_INVENTORY_PROMPT,
  SURVEY_READ_PROMPT,
  SURVEY_READ_TOKENS_PER_IMAGE,
  surveyDraftMessage,
  surveyFiguresMessage,
  surveyInventoryMessage,
  surveyReadMessage,
  type DraftRequest,
  type ReadRequest,
  type SurveyDraftOutcome,
  type SurveyDrafter,
  type SurveyFiguresOutcome,
  type SurveyInventoryOutcome,
} from "@/server/ai/survey-drafter";
import { refundUsage, reserveMetered, resolveMetering, settleUsage, type AiUsageDeps, type FreeUsageDeps, type ModelSource } from "@/server/workspace/ai-usage";
import { fail, requireContributor, type RpcResult, type WriteDeps, type WriteResult } from "@/server/workspace/use-cases";

export const MANUAL_SURVEY_DRAFT = "Add the lots on the Lots step and fill in the title on the Plan step yourself: everything works without AI.";
export const MANUAL_SURVEY_READ = "Type the earlier plan's details into the title on the Plan step yourself.";

export const BRIEF_LIMITS = { min: 20, max: 4_000 } as const;
/**
 * Photos or scans of an earlier plan or deed: a photo as the browser shrank it, or a scanned PDF as it is (stage 296), within the 6 MB a
 * server action carries.
 */
export const PHOTO_LIMITS = { count: 6, bytes: 1_800_000, pdfBytes: 3_000_000, pdfPages: 10, totalBytes: 5_500_000 } as const;

export interface SurveyDraftDeps {
  recordAiDraft(input: { orgId: string; actor: string; projectId: string; operation: "survey_draft" | "survey_read"; model: string; accepted: number; dropped: number; questions: number }): Promise<RpcResult<null>>;
}

type Deps = WriteDeps & AiUsageDeps & FreeUsageDeps & SurveyDraftDeps;

const FAILURES = {
  REFUSED: "The AI declined to read this, so it wasn't counted.",
  INCOMPLETE: "The draft came back incomplete, so it wasn't counted. Try again.",
  PROVIDER_BUSY: "The AI provider is busy, so it wasn't counted. Try again in a minute.",
  PROVIDER_ERROR: "The draft didn't finish, so it wasn't counted. Try again.",
  PROVIDER_OFF: "Farbaek's AI is off right now, so nothing was read or counted. The cause is on Farbaek's side: trying again won't help until it's put right. Everything you enter by hand still works.",
  OWN_KEY_OFF: "Claude didn't accept this workspace's own AI key, so nothing was read or counted. An owner or admin can check the key, and its credit, in Settings.",
} as const satisfies Record<ClaudeFailure, string>;

/** What a read says of an old plan's figures (stage 360): counts of what was copied, never the figures themselves. */
export type FiguresSaid = FiguresRead;

export type SurveyDraftValue = DraftResult & { model: string; figures?: FiguresSaid; /** What the list of the paper's writing came to (stage 361): present on every read of a photo or scan. */ inventory?: InventorySaid };

/** A scan as the plan's list names it: the surveyor's file name without anything unseen in it, or its place in the read. */
export function scanName(name: string | undefined, index: number): string {
  const seen = [...(name ?? "")].filter((c) => !INVISIBLE.test(c)).join("").replace(/\s+/g, " ").trim().slice(0, 200);
  return seen || `Scan ${index + 1}`;
}

const sumUsage = (list: readonly (ProviderUsage | null)[]): ProviderUsage | null => {
  const got = list.filter((u): u is ProviderUsage => u !== null);
  if (got.length === 0) return null;
  return got.reduce((a, b) => ({
    model: a.model,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheWriteTokens: (a.cacheWriteTokens ?? 0) + (b.cacheWriteTokens ?? 0),
    cacheReadTokens: (a.cacheReadTokens ?? 0) + (b.cacheReadTokens ?? 0),
  }));
};

/**
 * The copies of the figures, joined to a read that came back (stage 360). The first copy stands as the figures and the second beside
 * it wherever it differs; with one copy nothing can be called agreed. A deed, or a page that prints no figures, changes nothing, and
 * figures an earlier read left stay. Nothing here checks a figure: the tested core does that wherever the record is shown.
 */
const FIGURES_DRAWN_SAID = "This plan was drawn from the old plan's figures it already keeps, so they were left as they are and not read again. To read the figures afresh, start another plan from the old plan.";
const SCANS_FULL_SAID = `This plan has been read from ${READ_SOURCES_MAX} scans already, the most it keeps track of, so the figures weren't read. Start another plan from this old plan.`;

export function withFigures(result: DraftResult, copies: readonly (FiguresOutput | null)[], sent: readonly ReadSource[], at: string, before: SurveyDocument): { document: SurveyDocument; figures: FiguresSaid } {
  const got = copies.filter((c): c is FiguresOutput => c !== null);
  const none = (missed: string): { document: SurveyDocument; figures: FiguresSaid } => ({ document: result.document, figures: { reads: got.length === 2 ? 2 : got.length === 1 ? 1 : 0, lots: 0, sides: 0, coordinates: 0, replaces: false, dropped: [], questions: [], missed } });
  // A plan drawn from its figures keeps them as they were then: its points came from them.
  if (before.detailsRead?.figures?.drawn) return none(FIGURES_DRAWN_SAID);
  if (got.length === 0) return none("The old plan's bearings and distances couldn't be copied this time, so none are kept. Read it again for them; the details that were read are not affected.");
  const listed = placeSources(result.document.detailsRead?.sources ?? [], sent);
  if (listed.place.some((p) => p < 0)) return none(SCANS_FULL_SAID);
  const merged = mergeFigures(got[0]!, got[1] ?? null, at, listed.place.map((p) => p + 1));
  // A page the file doesn't have is its first page, as for a detail.
  const record = { ...merged.record, lots: merged.record.lots.map((l) => ({ ...l, page: l.page <= (listed.sources[l.file - 1]?.pages ?? 1) ? l.page : 1 })) };
  const said: FiguresSaid = {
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

interface Common {
  orgId: string;
  userId: string;
  projectId: string;
  document: SurveyDocument;
  points: readonly SurveyPoint[];
}

/** Only the points the brief names go to the model: the draft may use no others, and the rest are none of its business. */
export function namedPoints(brief: string, points: readonly SurveyPoint[]): DraftRequest["points"] {
  const words = new Set(rawTokens(brief).map((t) => t.toLowerCase()));
  return points.filter((p) => words.has(p.pointId.trim().toLowerCase())).slice(0, 1_000).map((p) => ({ number: p.pointId, code: p.code }));
}

async function run(
  deps: Deps,
  source: ModelSource<SurveyDrafter>,
  input: Common & { operation: "survey_draft" | "survey_read"; promptTokens: number; manual: string; /** How many answers the one reservation pays for: three when the figures are copied too. */ answers?: number },
  call: (drafter: SurveyDrafter) => Promise<SurveyDraftOutcome>,
  check: (outcome: Extract<SurveyDraftOutcome, { ok: true }>) => DraftResult & { figures?: FiguresSaid; inventory?: InventorySaid },
): Promise<WriteResult<SurveyDraftValue>> {
  // Free while Survey Studio is tested (ADR 0212): no plan is read, and nothing is drawn from the workspace.
  const metering = await resolveMetering(deps, input.orgId, input.operation);
  if (!metering.ok) return metering;
  // A deed or an old plan read from its photos (stage 304, ADR 0310) gives the plan's title, description and boundaries: the strongest model
  // the plan allows, never below the standard tier, as a sketch's read. A typed description stays at the standard model.
  const choice = routeModel({ plan: metering.value.plan, family: source.family, step: "review", effort: input.operation === "survey_read" ? "deep" : "balanced" });
  const drafter = source.create(input.operation === "survey_read" && TIERS.indexOf(choice.tier) < TIERS.indexOf("standard") ? { ...choice, model: tierModels(source.family, platformModels())["standard"] } : choice);
  const units = reserveUnits(drafter.model, input.promptTokens + 500, drafter.maxOutputTokens * (input.answers ?? 1));
  const reserved = await reserveMetered(deps, metering.value, { orgId: input.orgId, userId: input.userId, taskId: null, operation: input.operation, units, manual: input.manual });
  if (!reserved.ok) return reserved;

  let outcome: SurveyDraftOutcome;
  try {
    outcome = await call(drafter);
  } catch {
    outcome = { ok: false, failure: "PROVIDER_ERROR", usage: null };
  }
  if (!outcome.ok) {
    await refundUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage: outcome.usage, reason: "failed" });
    return fail(failureCode(outcome.failure), FAILURES[outcome.failure]);
  }
  let result: DraftResult & { figures?: FiguresSaid };
  try {
    result = check(outcome);
  } catch {
    // A failure in Farbaek's own checks is never charged.
    await refundUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage: outcome.usage, reason: "failed" });
    return fail("AI_INCOMPLETE", FAILURES.INCOMPLETE);
  }
  // A draft that wouldn't save is Farbaek's mistake, not the person's: refunded, never charged.
  if (!surveyDocumentSchema.safeParse(result.document).success) {
    await refundUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage: outcome.usage, reason: "failed" });
    return fail("AI_INCOMPLETE", FAILURES.INCOMPLETE);
  }
  await settleUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage: outcome.usage });
  // The audit line is a record, not a gate: the usage is already settled and nothing was saved.
  await deps
    .recordAiDraft({ orgId: input.orgId, actor: input.userId, projectId: input.projectId, operation: input.operation, model: outcome.usage.model, accepted: Math.min(result.accepted.length, 1000), dropped: Math.min(result.dropped.length, 1000), questions: result.questions.length })
    .catch(() => null);
  return { ok: true, value: { ...result, model: outcome.usage.model } };
}

/** "Draft the plan": the surveyor's description, read into lots, roads, adjoining lands and title fields. */
export async function draftSurveyPlan(deps: Deps, source: ModelSource<SurveyDrafter>, input: Common & { brief: string }): Promise<WriteResult<SurveyDraftValue>> {
  const role = await requireContributor(deps, input.orgId);
  if (!role.ok) return role;
  const brief = input.brief.trim();
  if (brief.length < BRIEF_LIMITS.min) return fail("INVALID_REQUEST", "Describe the job first: the lots and their corner points, the land's name and where it is.");
  if (brief.length > BRIEF_LIMITS.max) return fail("INVALID_REQUEST", `Keep the description under ${BRIEF_LIMITS.max.toLocaleString("en-US")} characters.`);
  if (input.points.length === 0) return fail("INVALID_REQUEST", "Import the surveyed points first: the draft names lots by their corner points.");
  const request: DraftRequest = {
    brief,
    points: namedPoints(brief, input.points),
    codes: input.document.codes.map((c) => ({ code: c.code, meaning: c.meaning })),
    lots: input.document.lots.map((l) => `${l.label}${l.sup}`),
  };
  return run(
    deps,
    source,
    { ...input, operation: "survey_draft", promptTokens: approxTokens(SURVEY_DRAFT_PROMPT) + approxTokens(surveyDraftMessage(request)), manual: MANUAL_SURVEY_DRAFT },
    (d) => d.draft(request),
    (o) => acceptDraft(o.output, { document: input.document, points: input.points, source: "ai_brief", brief }),
  );
}

/**
 * "Read an old plan": photos or scans of an earlier plan or deed, read into the plan's details, each with where it was read (stage
 * 360). With `figures`, the old plan's printed bearings, distances and extents are copied too, twice, and kept as a record.
 */
export async function readSurveyPhotos(deps: Deps, source: ModelSource<SurveyDrafter>, input: Common & { images: ReadRequest["images"]; figures?: boolean }): Promise<WriteResult<SurveyDraftValue>> {
  const role = await requireContributor(deps, input.orgId);
  if (!role.ok) return role;
  if (input.images.length < 1 || input.images.length > PHOTO_LIMITS.count) return fail("INVALID_REQUEST", `Choose one to ${PHOTO_LIMITS.count} photos or PDF scans.`);
  // Each within its own size (a PDF as it is, a photo as shrunk), all within one request (stage 296).
  if (input.images.some((i) => i.data.length > scanLimit(i.mediaType))) return fail("INVALID_REQUEST", "One of the photos or scans is too large. Choose it again so Farbaek can shrink it, or scan it at a lower resolution.");
  if (input.images.reduce((sum, i) => sum + i.data.length, 0) > PHOTO_LIMITS.totalBytes) return fail("INVALID_REQUEST", "The photos and scans are too large together. Send fewer, or smaller scans.");
  // A PDF is charged by its pages: refused past a deed's few, and reserved page by page.
  const pages = input.images.map((i) => (i.mediaType === "application/pdf" ? pdfPages(i.data) : 1));
  if (pages.some((n) => n > PHOTO_LIMITS.pdfPages)) return fail("INVALID_REQUEST", `A PDF scan can have up to ${PHOTO_LIMITS.pdfPages} pages. Send only the pages with the title, the place and the boundaries.`);
  // What the plan will say each detail was read from: the file's name, the hash of the bytes that were read, its kind and pages.
  const sent = input.images.map((img, i) => ({ name: scanName(img.name, i), sha256: createHash("sha256").update(img.data).digest("hex"), kind: img.mediaType, pages: Math.min(pages[i]!, 60) }));
  const scanTokens = SURVEY_READ_TOKENS_PER_IMAGE * pages.reduce((a, b) => a + b, 0);
  const detailTokens = approxTokens(SURVEY_READ_PROMPT) + approxTokens(surveyReadMessage()) + scanTokens;
  // The figures aren't asked for, or paid for, where they couldn't be kept: a plan already drawn from its figures, or one whose
  // list of scans is full.
  const kept = input.document.detailsRead;
  const notCopied = !input.figures ? null : kept?.figures?.drawn ? FIGURES_DRAWN_SAID : placeSources(kept?.sources ?? [], sent).place.some((p) => p < 0) ? SCANS_FULL_SAID : null;
  const copy = input.figures === true && notCopied === null;
  const figureTokens = copy ? 2 * (approxTokens(SURVEY_FIGURES_PROMPT) + approxTokens(surveyFiguresMessage(2)) + scanTokens) : 0;
  const listTokens = approxTokens(SURVEY_INVENTORY_PROMPT) + approxTokens(surveyInventoryMessage()) + scanTokens;
  let copies: (FiguresOutput | null)[] = [];
  let list: InventoryOutput | null = null;
  return run(
    deps,
    source,
    { ...input, operation: "survey_read", promptTokens: detailTokens + listTokens + figureTokens, manual: MANUAL_SURVEY_READ, answers: copy ? 4 : 2 },
    async (d) => {
      // The details, the list of the paper's writing and the two copies of the figures at once: one of the others that fails is left
      // out, never the read with it.
      const lost = { ok: false as const, failure: "PROVIDER_ERROR" as const, usage: null };
      const figures = (pass: 1 | 2): Promise<SurveyFiguresOutcome | null> => (copy ? Promise.resolve().then(() => d.figures({ images: input.images, pass })).catch(() => lost) : Promise.resolve(null));
      const [details, listed, first, second] = await Promise.all([
        Promise.resolve().then(() => d.read({ images: input.images })).catch((): SurveyDraftOutcome => lost),
        Promise.resolve().then(() => d.inventory({ images: input.images })).catch((): SurveyInventoryOutcome => lost),
        figures(1),
        figures(2),
      ]);
      copies = [first, second].map((f) => (f?.ok ? f.output : null));
      list = listed.ok ? listed.output : null;
      const usage = sumUsage([details.usage, listed.usage, first?.usage ?? null, second?.usage ?? null]);
      return details.ok ? { ...details, usage: usage ?? details.usage } : { ...details, usage };
    },
    (o) => {
      const at = new Date();
      const result = acceptDraft(o.output, { document: input.document, points: input.points, source: "ai_photo", brief: "", now: at, sources: sent });
      const figured = !input.figures
        ? { document: result.document }
        : notCopied !== null
          ? { document: result.document, figures: { reads: 0 as const, lots: 0, sides: 0, coordinates: 0, replaces: false, dropped: [], questions: [], missed: notCopied } }
          : withFigures(result, copies, sent, at.toISOString(), input.document);
      // The list last, so each line can be joined to the details this read put on the plan.
      const listedDoc = withInventory({ document: figured.document, accepted: result.accepted }, list, sent, at.toISOString());
      return { ...result, ...figured, document: listedDoc.document, inventory: listedDoc.inventory };
    },
  );
}

/**
 * About how many pages a PDF has, to refuse a long one and reserve its cost (stage 296): the page objects it names, or, where they're
 * packed away out of sight, one page for every 250 KB, as a scanned page is. Never fewer than one. Nothing here opens the file further.
 */
export function pdfPages(bytes: Uint8Array): number {
  const text = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
  const named = (text.match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
  return Math.max(1, named, Math.ceil(bytes.length / 250_000));
}

/**
 * A scan of an earlier plan or deed: a photo, or a PDF by its own first bytes (stage 296). Claude reads a PDF's pages itself, so nothing
 * here opens it. Never by the name or the type the browser says.
 */
export function scanTypeOf(bytes: Uint8Array): ReadRequest["images"][number]["mediaType"] | null {
  if (bytes.length >= 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-") return "application/pdf";
  return imageTypeOf(bytes);
}

/** The size a scan may be: a PDF as it is, a photo as the browser shrank it. */
export const scanLimit = (mediaType: ReadRequest["images"][number]["mediaType"]) => (mediaType === "application/pdf" ? PHOTO_LIMITS.pdfBytes : PHOTO_LIMITS.bytes);

/** What a photo's first bytes say it is: JPEG, PNG or WebP, or null. The browser's word for it isn't trusted. */
export function imageTypeOf(bytes: Uint8Array): Exclude<ReadRequest["images"][number]["mediaType"], "application/pdf"> | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}
