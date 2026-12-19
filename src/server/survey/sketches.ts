/**
 * Reading field sketches (stage 223, ADR 0234), metered like "Read an old plan" (survey_read, free while Survey Studio is tested):
 * usage is reserved first and given back if the call fails or Farbaek's own checks fail. What comes back is kept only as `acceptSketch`
 * passes it, as written; the plan's checks compare it with the coordinates at display time, so nothing here moves or adds a point.
 * The photos are sent to the provider to be read; once the readings are saved, the action keeps the photos read with the plan
 * (ADR 0240), replacing an earlier read's. One audit event records the run, with counts only.
 */
import { approxTokens, reserveUnits } from "@/core/billing/rate-card";
import { SKETCH_LIMITS, acceptSketch, cleanSketchText, sketchRecordSchema, type SketchRecord } from "@/core/survey/autosurvey/sketch";
import { hasInvisible } from "@/core/survey/import/delimited";
import { acceptCheck, sketchCheckSchema, type CheckItem, type SketchCheck } from "@/core/survey/sketchintel/verify";
import { SKETCH_CHECK_PROMPT, sketchCheckMessage, type SketchCheckOutcome, type SketchChecker } from "@/server/ai/sketch-checker";
import { mergeSketchReads } from "@/core/survey/autosurvey/sketch-merge";
import { mergeSettled, settleRead, settleRivals } from "@/core/survey/autosurvey/line-places";
import type { CheckPlace } from "@/core/survey/sketchintel/places";
import type { CloseUp } from "./close-ups";
import { PHOTO_MAX } from "@/core/survey/sketchintel/check-record";
import { imageSize } from "@/core/chat/files";
import type { SurveyPoint } from "@/core/survey/parcel";
import { failureCode, type ClaudeFailure } from "@/server/ai/claude-status";
import type { ProviderUsage } from "@/server/ai/contract-drafter";
import { TIERS, tierModels } from "@/core/agent/routing";
import { routeModel } from "@/server/ai/routing";
import { platformModels } from "@/server/platform/state";
import { SKETCH_READ_PROMPT, SKETCH_TOKENS_PER_IMAGE, sketchReadMessage, type SketchImage, type SketchReadOutcome, type SketchReader } from "@/server/ai/sketch-reader";
import { refundUsage, reserveMetered, resolveMetering, settleUsage, type AiUsageDeps, type FreeUsageDeps, type ModelSource } from "@/server/workspace/ai-usage";
import { fail, requireContributor, type WriteDeps, type WriteResult } from "@/server/workspace/use-cases";
import type { SurveyDraftDeps } from "./drafting";

export const SKETCH_PHOTOS = { count: SKETCH_LIMITS.photos, bytes: SKETCH_LIMITS.photoBytes, total: SKETCH_LIMITS.totalBytes } as const;

/** How many times the photos are read, side by side, and merged (ADR 0260). */
export const READS = 3;

/** Several calls' usage as one, under the first call's model: what the run cost. Null when none reported any. */
function sumUsage(all: readonly ProviderUsage[]): ProviderUsage | null {
  if (all.length === 0) return null;
  return all.reduce((a, b) => ({
    model: a.model,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheWriteTokens: (a.cacheWriteTokens ?? 0) + (b.cacheWriteTokens ?? 0),
    cacheReadTokens: (a.cacheReadTokens ?? 0) + (b.cacheReadTokens ?? 0),
  }));
}
export const MANUAL_SKETCH_READ = "Check the plan against your sketches yourself: everything else works without AI.";

const FAILURES = {
  REFUSED: "The AI declined to read these sketches, so it wasn't counted.",
  INCOMPLETE: "The sketches couldn't be read completely, so it wasn't counted. Try again.",
  PROVIDER_BUSY: "The AI provider is busy, so it wasn't counted. Try again in a minute.",
  PROVIDER_ERROR: "Reading the sketches didn't finish, so it wasn't counted. Try again.",
  PROVIDER_OFF: "Farbaek's AI is off right now, so the sketches weren't read and nothing was counted. The cause is on Farbaek's side: trying again won't help until it's put right.",
  OWN_KEY_OFF: "Claude didn't accept this workspace's own AI key, so the sketches weren't read and nothing was counted. An owner or admin can check the key, and its credit, in Settings.",
} as const satisfies Record<ClaudeFailure, string>;

type Deps = WriteDeps & AiUsageDeps & FreeUsageDeps & SurveyDraftDeps;

export async function readFieldSketches(
  deps: Deps,
  source: ModelSource<SketchReader>,
  input: { orgId: string; userId: string; projectId: string; images: readonly SketchImage[]; now: Date; points?: readonly SurveyPoint[] },
): Promise<WriteResult<SketchRecord>> {
  const role = await requireContributor(deps, input.orgId);
  if (!role.ok) return role;
  const { images } = input;
  if (images.length < 1 || images.length > SKETCH_PHOTOS.count) return fail("INVALID_REQUEST", `Choose one to ${SKETCH_PHOTOS.count} sketch photos.`);
  if (images.some((i) => i.data.length > SKETCH_PHOTOS.bytes) || images.reduce((s, i) => s + i.data.length, 0) > SKETCH_PHOTOS.total) {
    return fail("INVALID_REQUEST", "The sketch photos are too large together. Choose them again so Farbaek can shrink them.");
  }

  const metering = await resolveMetering(deps, input.orgId, "survey_read");
  if (!metering.ok) return metering;
  // Tracing a surveyor's linework decides the whole plan (ADR 0249): the strongest model the plan allows, and never below the standard
  // tier, since a fast model can't follow a sketch's lines reliably. Reads are rare and capped per person per day.
  const choice = routeModel({ plan: metering.value.plan, family: source.family, step: "review", effort: "deep" });
  const reader = source.create(TIERS.indexOf(choice.tier) < TIERS.indexOf("standard") ? { ...choice, model: tierModels(source.family, platformModels())["standard"] } : choice);
  const promptTokens = approxTokens(SKETCH_READ_PROMPT) + approxTokens(sketchReadMessage(images)) + SKETCH_TOKENS_PER_IMAGE * images.length;
  // Read three times, side by side (stages 252 and 257, ADRs 0260 and 0265): a model misses a different line each time, and adds a
  // different stray one. What any read saw is kept, merged, and each line says how many reads drew it, so the lot comes from what they
  // agree on.
  const units = READS * reserveUnits(reader.model, promptTokens + 500, reader.maxOutputTokens);
  const reserved = await reserveMetered(deps, metering.value, { orgId: input.orgId, userId: input.userId, taskId: null, operation: "survey_read", units, manual: MANUAL_SKETCH_READ });
  if (!reserved.ok) return reserved;

  const once = (): Promise<SketchReadOutcome> => reader.read(images).catch((): SketchReadOutcome => ({ ok: false, failure: "PROVIDER_ERROR", usage: null }));
  const outcomes = await Promise.all(Array.from({ length: READS }, once));
  // Every read's usage is counted, a failed one's too; one read that worked is used alone.
  const usage = sumUsage(outcomes.flatMap((o) => (o.usage ? [o.usage] : [])));
  const worked = outcomes.filter((o): o is Extract<SketchReadOutcome, { ok: true }> => o.ok);
  if (worked.length === 0) {
    const first = outcomes[0] as Extract<SketchReadOutcome, { ok: false }>;
    await refundUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage, reason: "failed" });
    return fail(failureCode(first.failure), FAILURES[first.failure]);
  }
  // Each read's numbers settled by where they're written (stage 312, ADR 0316), before the reads are merged; then the numbers the reads
  // gave differently at one place. Each photo is fitted once, from every read's numbers (stage 317, ADR 0321), so a number one read got
  // wrong is placed by where the others read it. Without the points, a line's ? only splits it.
  const files = images.map((i) => i.name);
  const allReads = worked.flatMap((w) => w.output.readings);
  const settledReads = worked.map((w) => settleRead(w.output, input.points ?? [], files, allReads));
  const rivals = settleRivals(mergeSketchReads(settledReads[0]!.output, ...settledReads.slice(1).map((s) => s.output)), input.points ?? [], files);
  // Only what the record can keep: one entry it can't must never fail the whole read.
  const fits = (s: string) => s.trim().length > 0 && s.length <= 32;
  const settled = mergeSettled([...settledReads.map((s) => s.settled), rivals.settled])
    .flatMap((s) => {
      const along = (s.along ?? []).filter(fits).slice(0, 4);
      return files[s.image] !== undefined && fits(s.read) && fits(s.to) ? [{ file: files[s.image]!, x: Math.round(s.x), y: Math.round(s.y), read: s.read, to: s.to, how: s.how, reads: Math.min(s.reads, 9), ...(along.length > 0 ? { along } : {}) }] : [];
    })
    // A mark put at its point by its place goes first: without its entry the plan would say its number was written there (review of stage 338).
    .sort((x, y) => Number(y.how === "mark") - Number(x.how === "mark"))
    .slice(0, 60);
  const outcome = { ok: true as const, output: rivals.output, usage: usage ?? worked[0]!.usage };
  let record: SketchRecord;
  try {
    // Each photo's size, as it was read: a place on it is in these pixels (stage 316).
    const sizes = images.flatMap((im) => {
      const s = imageSize(new Uint8Array(im.data));
      return s && s.width >= 1 && s.height >= 1 && s.width <= PHOTO_MAX && s.height <= PHOTO_MAX ? [{ file: im.name, width: s.width, height: s.height }] : [];
    });
    record = sketchRecordSchema.parse({ ...acceptSketch(outcome.output, files, outcome.usage.model, input.now), ...(settled.length > 0 ? { settled } : {}), ...(sizes.length > 0 ? { sizes } : {}) });
  } catch {
    // A failure in Farbaek's own checks is never charged.
    await refundUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage: outcome.usage, reason: "failed" });
    return fail("AI_INCOMPLETE", FAILURES.INCOMPLETE);
  }
  await settleUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage: outcome.usage });
  // The audit line is a record, not a gate: the usage is already settled.
  await deps
    .recordAiDraft({
      orgId: input.orgId,
      actor: input.userId,
      projectId: input.projectId,
      operation: "survey_read",
      model: outcome.usage.model,
      accepted: Math.min(record.readings.length, 1000),
      dropped: Math.min(Math.max(outcome.output.readings.length - record.readings.length, 0), 1000),
      questions: Math.min(record.unreadable.length, 100),
    })
    .catch(() => null);
  return { ok: true, value: record };
}

const CHECK_FAILURES = {
  REFUSED: "The AI declined to check the plan against the sketch, so it wasn't counted.",
  INCOMPLETE: "The check against the sketch didn't finish, so it wasn't counted.",
  PROVIDER_BUSY: "The AI provider is busy, so the check against the sketch wasn't counted. Try it again in a minute.",
  PROVIDER_ERROR: "The check against the sketch didn't finish, so it wasn't counted.",
  PROVIDER_OFF: "Farbaek's AI is off right now, so the plan wasn't checked against the sketch and nothing was counted. The cause is on Farbaek's side.",
  OWN_KEY_OFF: "Claude didn't accept this workspace's own AI key, so the plan wasn't checked against the sketch and nothing was counted. An owner or admin can check the key in Settings.",
} as const satisfies Record<ClaudeFailure, string>;

/**
 * An independent check of the plan against the sketch's photos (stage 263, ADR 0271), metered as a sketch read (survey_read): one call,
 * usage reserved first and given back if it fails or Farbaek's own checks refuse its answer. What comes back is kept only as
 * `acceptCheck` passes it; it never changes the plan.
 */
export async function checkPlanAgainstSketch(
  deps: Deps,
  source: ModelSource<SketchChecker>,
  input: { orgId: string; userId: string; projectId: string; images: readonly SketchImage[]; items: readonly CheckItem[]; now: Date; places?: readonly CheckPlace[]; closeUps?: readonly CloseUp[] },
  /** A checker of its own (stage 339: OpenAI's second check), used as it is instead of the source's routed model. */
  opts: { checker?: SketchChecker } = {},
): Promise<WriteResult<SketchCheck>> {
  const role = await requireContributor(deps, input.orgId);
  if (!role.ok) return role;
  const { images, items } = input;
  if (images.length < 1 || images.length > SKETCH_PHOTOS.count) return fail("INVALID_REQUEST", `Choose one to ${SKETCH_PHOTOS.count} sketch photos.`);
  if (items.length === 0) return fail("INVALID_REQUEST", "The plan draws nothing to check against the sketch yet.");
  const metering = await resolveMetering(deps, input.orgId, "survey_read");
  if (!metering.ok) return metering;
  // The same model a read takes (never below the standard tier): judging a hand-drawn line needs it as much as reading one does.
  const choice = routeModel({ plan: metering.value.plan, family: source.family, step: "review", effort: "deep" });
  const checker = opts.checker ?? source.create(TIERS.indexOf(choice.tier) < TIERS.indexOf("standard") ? { ...choice, model: tierModels(source.family, platformModels())["standard"] } : choice);
  const places = input.places ?? [];
  const closeUps = input.closeUps ?? [];
  // A close-up is up to 900 pixels square, about two thirds of a photo as input (stage 340).
  const promptTokens = approxTokens(SKETCH_CHECK_PROMPT) + approxTokens(sketchCheckMessage(images, items, places, closeUps)) + SKETCH_TOKENS_PER_IMAGE * images.length + Math.ceil(SKETCH_TOKENS_PER_IMAGE * 0.7 * closeUps.length);
  const reserved = await reserveMetered(deps, metering.value, { orgId: input.orgId, userId: input.userId, taskId: null, operation: "survey_read", units: reserveUnits(checker.model, promptTokens + 500, checker.maxOutputTokens), manual: MANUAL_SKETCH_READ });
  if (!reserved.ok) return reserved;
  const outcome = await checker.check(images, items, undefined, places, closeUps).catch((): SketchCheckOutcome => ({ ok: false, failure: "PROVIDER_ERROR", usage: null }));
  if (!outcome.ok) {
    await refundUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage: outcome.usage, reason: "failed" });
    return fail(failureCode(outcome.failure), CHECK_FAILURES[outcome.failure]);
  }
  let check: SketchCheck;
  try {
    check = sketchCheckSchema.parse(acceptCheck(outcome.output, items, images.map((i) => i.name), outcome.usage.model, input.now, cleanSketchText, hasInvisible, places, closeUps));
  } catch {
    // A failure in Farbaek's own checks is never charged.
    await refundUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage: outcome.usage, reason: "failed" });
    return fail("AI_INCOMPLETE", CHECK_FAILURES.INCOMPLETE);
  }
  await settleUsage(deps, { orgId: input.orgId, entryId: reserved.value.entryId, usage: outcome.usage });
  await deps
    .recordAiDraft({
      orgId: input.orgId,
      actor: input.userId,
      projectId: input.projectId,
      operation: "survey_read",
      model: outcome.usage.model,
      accepted: Math.min(check.items.filter((v) => v.verdict === "drawn").length, 1000),
      dropped: Math.min(check.items.filter((v) => v.verdict !== "drawn").length, 1000),
      questions: Math.min(check.missing.length, 100),
    })
    .catch(() => null);
  return { ok: true, value: check };
}
