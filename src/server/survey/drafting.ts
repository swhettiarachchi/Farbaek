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
import { acceptDraft, rawTokens, type DraftResult } from "@/core/survey/ai-draft";
import { surveyDocumentSchema, type SurveyDocument } from "@/core/survey/document";
import { INVISIBLE } from "@/core/survey/import/delimited";
import type { FiguresOutput } from "@/core/survey/oldplan/figures";
import type { InventorySaid } from "@/core/survey/oldplan/inventory";
import type { InventoryOutput } from "@/core/survey/oldplan/lines";
import { foundWords, type FoundWords } from "@/core/survey/lettering/learn";
import { figuresCantBeKept, joinRead, type RawRead } from "@/core/survey/oldplan/read";
import type { FiguresRead } from "@/core/survey/oldplan/start";
import { failureCode, type ClaudeFailure } from "@/server/ai/claude-status";
import type { ProviderUsage } from "@/server/ai/contract-drafter";
import type { SurveyPoint } from "@/core/survey/parcel";
import { surveyModel } from "@/server/ai/routing";
import {
  SURVEY_DRAFT_PROMPT,
  SURVEY_FIGURES_PROMPT,
  SURVEY_INVENTORY_PROMPT,
  SURVEY_LETTERING_PROMPT,
  SURVEY_READ_PROMPT,
  SURVEY_READ_TOKENS_PER_IMAGE,
  surveyDraftMessage,
  surveyFiguresMessage,
  surveyInventoryMessage,
  surveyLetteringMessage,
  surveyReadMessage,
  type DraftRequest,
  type ReadRequest,
  type SurveyDraftOutcome,
  type SurveyDrafter,
  type SurveyFiguresOutcome,
  type SurveyInventoryOutcome,
  type SurveyLetteringOutcome,
} from "@/server/ai/survey-drafter";
import { refundUsage, reserveMetered, resolveMetering, settleUsage, type AiUsageDeps, type FreeUsageDeps, type ModelSource } from "@/server/workspace/ai-usage";
import { fail, requireContributor, type RpcResult, type WriteDeps, type WriteResult } from "@/server/workspace/use-cases";

export const MANUAL_SURVEY_DRAFT = "Add the lots on the Lots step and fill in the title on the Plan step yourself: everything works without AI.";
export const MANUAL_SURVEY_LETTERING = "Set the lettering on the Plan step yourself, or use one of the ready-made styles.";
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

/** The parts of a read of a photo or scan, each said as it comes back: the plan's details, its writing, and its figures copied twice. */
export type ReadPart = "details" | "writing" | "figures";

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
  const drafter = source.create(surveyModel(source.family));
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
export async function readSurveyPhotos(deps: Deps, source: ModelSource<SurveyDrafter>, input: Common & { images: ReadRequest["images"]; figures?: boolean; /** Ends the read when the surveyor stops it or leaves the page. */ signal?: AbortSignal; /** Told of each part as it comes back, with whether it did. */ onPart?: (part: ReadPart, came: boolean) => void }): Promise<WriteResult<SurveyDraftValue & { raw: RawRead }>> {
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
  const notCopied = input.figures ? figuresCantBeKept(input.document, sent) : null;
  const copy = input.figures === true && notCopied === null;
  const figureTokens = copy ? 2 * (approxTokens(SURVEY_FIGURES_PROMPT) + approxTokens(surveyFiguresMessage(2)) + scanTokens) : 0;
  const listTokens = approxTokens(SURVEY_INVENTORY_PROMPT) + approxTokens(surveyInventoryMessage()) + scanTokens;
  let copies: (FiguresOutput | null)[] = [];
  let list: InventoryOutput | null = null;
  const came: { raw?: RawRead } = {};
  const read = await run(
    deps,
    source,
    { ...input, operation: "survey_read", promptTokens: detailTokens + listTokens + figureTokens, manual: MANUAL_SURVEY_READ, answers: copy ? 4 : 2 },
    async (d) => {
      // The details, the list of the paper's writing and the two copies of the figures at once: one of the others that fails is left
      // out, never the read with it.
      const lost = { ok: false as const, failure: "PROVIDER_ERROR" as const, usage: null };
      const figures = (pass: 1 | 2): Promise<SurveyFiguresOutcome | null> => (copy ? Promise.resolve().then(() => d.figures({ images: input.images, pass }, input.signal)).catch(() => lost) : Promise.resolve(null));
      const told = <T extends { ok: boolean }>(part: ReadPart, outcome: T): T => {
        input.onPart?.(part, outcome.ok);
        return outcome;
      };
      const [details, listed, [first, second]] = await Promise.all([
        Promise.resolve().then(() => d.read({ images: input.images }, input.signal)).catch((): SurveyDraftOutcome => lost).then((o) => told("details", o)),
        Promise.resolve().then(() => d.inventory({ images: input.images }, input.signal)).catch((): SurveyInventoryOutcome => lost).then((o) => told("writing", o)),
        Promise.all([figures(1), figures(2)]).then(([a, b]) => {
          if (copy) input.onPart?.("figures", a?.ok === true || b?.ok === true);
          return [a, b] as const;
        }),
      ]);
      copies = [first, second].map((f) => (f?.ok ? f.output : null));
      list = listed.ok ? listed.output : null;
      const usage = sumUsage([details.usage, listed.usage, first?.usage ?? null, second?.usage ?? null]);
      return details.ok ? { ...details, usage: usage ?? details.usage } : { ...details, usage };
    },
    (o) => {
      const raw: RawRead = { at: new Date().toISOString(), model: o.usage.model, sources: sent, details: o.output, copies: copy ? copies : null, ...(notCopied !== null ? { notCopied } : {}), list };
      came.raw = raw;
      return joinRead(raw, input.document, input.points);
    },
  );
  if (!read.ok) return read;
  return { ok: true, value: { ...read.value, raw: came.raw! } };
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

/**
 * "Take the lettering from an old plan" (stage 371, ADR 0381): where each kind of words stands on one picture of it. One call, metered as a
 * read. Nothing about the new plan is sent with it, nothing it says goes on a plan, and the picture isn't kept: the surveyor's own device
 * measures the letters from the places given here.
 */
export async function findLettering(deps: Deps, source: ModelSource<SurveyDrafter>, input: { orgId: string; userId: string; projectId: string; image: ReadRequest["images"][number]; signal?: AbortSignal }): Promise<WriteResult<FoundWords>> {
  const role = await requireContributor(deps, input.orgId);
  if (!role.ok) return role;
  if (input.image.mediaType === "application/pdf") return fail("INVALID_REQUEST", "Letters are measured from a picture. Send a photo of the plan, or a scan saved as JPEG or PNG.");
  if (input.image.data.length > PHOTO_LIMITS.bytes) return fail("INVALID_REQUEST", "The picture is too large. Choose it again so Farbaek can shrink it.");
  const metering = await resolveMetering(deps, input.orgId, "survey_read");
  if (!metering.ok) return metering;
  const drafter = source.create(surveyModel(source.family));
  const units = reserveUnits(drafter.model, approxTokens(SURVEY_LETTERING_PROMPT) + approxTokens(surveyLetteringMessage()) + SURVEY_READ_TOKENS_PER_IMAGE + 500, drafter.maxOutputTokens);
  const reserved = await reserveMetered(deps, metering.value, { orgId: input.orgId, userId: input.userId, taskId: null, operation: "survey_read", units, manual: MANUAL_SURVEY_LETTERING });
  if (!reserved.ok) return reserved;
  let outcome: SurveyLetteringOutcome;
  try {
    outcome = await drafter.lettering({ images: [input.image] }, input.signal);
  } catch {
    outcome = { ok: false, failure: "PROVIDER_ERROR", usage: null };
  }
  const refund = () => refundUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage: outcome.usage, reason: "failed" });
  if (!outcome.ok) {
    await refund();
    return fail(failureCode(outcome.failure), LETTERING_FAILURES[outcome.failure] ?? FAILURES[outcome.failure]);
  }
  const found = foundWords(outcome.output);
  // Words were listed and none of them could be used: Farbaek's miss, refunded. A picture with no plan's words on it was read all the same.
  if (found.turn === 0 && found.lines.length === 0 && outcome.output.lines.length > 0) {
    await refund();
    return fail("AI_INCOMPLETE", LETTERING_FAILURES.INCOMPLETE!);
  }
  await settleUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage: outcome.usage });
  await deps
    .recordAiDraft({ orgId: input.orgId, actor: input.userId, projectId: input.projectId, operation: "survey_read", model: outcome.usage.model, accepted: found.lines.length, dropped: Math.max(0, Math.min(1000, outcome.output.lines.length - found.lines.length)), questions: 0 })
    .catch(() => null);
  return { ok: true, value: found };
}
/** Said in this read's own words where the general ones speak of a draft. */
const LETTERING_FAILURES: Partial<Record<ClaudeFailure, string>> = {
  INCOMPLETE: "The words on the old plan couldn't be found this time, so it wasn't counted. Try again, or use a sharper photo.",
  PROVIDER_ERROR: "The old plan wasn't read, so it wasn't counted. Try again.",
};
