"use server";

/**
 * Survey Studio's drafting assistant (ADR 0202). Both actions return a draft
 * to review, built on the latest saved version; neither saves anything. The
 * surveyor keeps it by saving it as a new version, which checks it again.
 */
import { createHash } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { applyReview, type DraftResult } from "@/core/survey/ai-draft";
import { saveSurveyDrawingAction } from "./actions";
import { withSketchSurveyDate } from "@/core/survey/autosurvey/plan-details";
import { withDrawnBoundaries } from "@/core/survey/autosurvey/boundaries";
import { checkPlaces, inkPlaces } from "@/core/survey/sketchintel/places";
import { closeUpPlaces } from "@/core/survey/sketchintel/close-ups";
import { cutCloseUps } from "@/server/survey/close-ups";
import { measureInk } from "@/server/survey/ink";
import { sketchFileNames, sketchTooSmall } from "@/core/survey/autosurvey/sketch";
import { newPlanDocument, pruneProvenance, surveyDocumentSchema, type SurveyDocument } from "@/core/survey/document";
import { LOCAL_CRS } from "@/core/survey/crs";
import { withDefaults } from "@/core/survey/autosurvey/defaults";
import { oldPlanProjectName, startedSentence } from "@/core/survey/oldplan/start";
import { canChooseAs, inventorySentence, planAs, type InventorySaid } from "@/core/survey/oldplan/inventory";
import { hasSurveyorDetails, loadStartingDefaults } from "@/server/survey/defaults";
import type { SurveyPoint } from "@/core/survey/parcel";
import { applySketch, withoutWaitingSketchItems } from "@/core/survey/sketchintel/apply";
import { withSketchClitches } from "@/core/survey/sketchintel/clitch-reads";
import { withAutoCorrections } from "@/core/survey/sketchintel/correct";
import { interpretDocument, looksLikeAnotherJob, sketchQuestionFindings, strangeNumbers } from "@/core/survey/sketchintel/findings";
import { createAnthropicSketchReader, type SketchImage } from "@/server/ai/sketch-reader";
import { createAnthropicSurveyDrafter, type ReadRequest } from "@/server/ai/survey-drafter";
import { aiForWorkspace } from "@/server/ai/workspace-ai";
import { createSupabaseAdminClient } from "@/server/supabase/admin";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { surveyAiDaily } from "@/server/survey/assistant";
import { BRIEF_LIMITS, PHOTO_LIMITS, draftSurveyPlan, imageTypeOf, pdfPages, readSurveyPhotos, scanLimit, scanName, scanTypeOf, type FiguresSaid, type SurveyDraftDeps } from "@/server/survey/drafting";
import { loadSurveyProject, type SurveyProjectData } from "@/server/survey/read";
import { JobTracker, loadJob } from "@/server/survey/jobs";
import { SKETCH_PHOTOS, checkPlanAgainstSketch, readFieldSketches } from "@/server/survey/sketches";
import { checkItems, inkItems, sketchInkFindings, type SketchCheck } from "@/core/survey/sketchintel/verify";
import { withCarriedLines, withSecondReading } from "@/core/survey/sketchintel/second-reading";
import { withCheckedWords } from "@/core/survey/sketchintel/check-words";
import { imageSize } from "@/core/chat/files";
import { createAnthropicSketchChecker } from "@/server/ai/sketch-checker";
import { SECOND_CHECK_OFF, createOpenAiSketchChecker, secondCheckKey } from "@/server/ai/openai-sketch-checker";
import { loadSketchPhotos, readSketchPhoto } from "@/server/survey/sketch-photos";
import { SURVEY_MESSAGES, surveyStore } from "@/server/survey/store";
import { loadAppContext } from "@/server/workspace/context";
import { createSupabaseWriteDeps } from "@/server/workspace/supabase-writer";
import { CONTRIBUTOR_ROLES } from "@/server/workspace/types";
import type { SupabaseClient } from "@supabase/supabase-js";

export type SurveyDraftState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | ({ status: "done"; source: "ai_brief" | "ai_photo"; baseVersion: number; model: string; /** What the read says of the old plan's printed figures (stage 360). */ figures?: FiguresSaid; /** Whether the scans were kept with the project. */ scansKept?: boolean; /** What the list of the paper's writing came to (stage 361). */ inventory?: InventorySaid } & Pick<DraftResult, "document" | "accepted" | "dropped" | "questions" | "suggestions" | "roadEdits" | "redraw">);

const uuid = z.string().uuid();

function recorder(admin: SupabaseClient): SurveyDraftDeps {
  return {
    async recordAiDraft(i) {
      const { error } = await admin.rpc("app_survey_record_ai_draft", { p_org: i.orgId, p_actor: i.actor, p_project: i.projectId, p_operation: i.operation, p_model: i.model.slice(0, 80), p_accepted: i.accepted, p_dropped: i.dropped, p_questions: i.questions });
      return error ? { ok: false, error: error.message } : { ok: true, value: null };
    },
  };
}

/** The signed-in contributor of the open workspace, with the client that reads as them and the one that writes for them. */
interface Gate {
  orgId: string;
  userId: string;
  user: SupabaseClient;
  admin: SupabaseClient;
}

async function gate(): Promise<{ error: string } | Gate> {
  const ctx = await loadAppContext();
  if (!ctx) redirect("/sign-in");
  if (ctx.mode === "demo") return { error: "The demo workspace is read-only, and its plan is sample data, so drafting is off here." };
  if (!ctx.current) return { error: "Create a workspace first." };
  if (!ctx.writes.enabled) return { error: ctx.writes.reason ?? SURVEY_MESSAGES.NOT_CONFIGURED };
  if (!ctx.role || !CONTRIBUTOR_ROLES.includes(ctx.role)) return { error: SURVEY_MESSAGES.FORBIDDEN };
  const [user, admin] = [await createSupabaseServerClient(), createSupabaseAdminClient()];
  if (!user || !admin) return { error: SURVEY_MESSAGES.NOT_CONFIGURED };
  return { orgId: ctx.current.id, userId: ctx.user.id, user, admin };
}

type AiReady = {
  /** `own`: the workspace's own Anthropic key, not Farbaek's (ADR 0125): what runs on Farbaek's other keys depends on it. */
  ai: { deps: ReturnType<typeof createSupabaseWriteDeps> & SurveyDraftDeps; own: boolean };
  source: { family: "anthropic"; create: (s: { model: string }) => ReturnType<typeof createAnthropicSurveyDrafter> };
  client: Anthropic | undefined;
};

/** The AI set up for the workspace, with the day's fair share counted for this person. */
async function aiGate(g: Gate, label: string, kind: "draft" | "read"): Promise<{ error: string } | AiReady> {
  const deps = { ...createSupabaseWriteDeps(g.user, g.admin, g.userId), ...recorder(g.admin) };
  const ai = await aiForWorkspace(g.orgId, deps, { timeout: 180_000, claudeOnly: label });
  if ("error" in ai) return { error: ai.error };
  // Free while it's tested (ADR 0212): a day's fair share for one person on Farbaek's key. A workspace's own key has no such limit.
  if (!ai.own) {
    const daily = surveyAiDaily()[kind];
    const day = await g.admin.rpc("app_rate_limit", { p_key: `survey-${kind}-day:${g.userId}`, p_window_seconds: 86_400, p_limit: daily });
    if (day.error) return { error: "Drafting isn't available right now. Try again in a minute." };
    if (day.data !== true) return { error: `That's ${daily} ${kind === "draft" ? "drafts" : "photo reads"} today, the most for one person while Survey Studio is being tested. It's back tomorrow; everything without AI still works.` };
  }
  const source = { family: "anthropic" as const, create: (s: { model: string }) => createAnthropicSurveyDrafter({ model: s.model, client: ai.client }) };
  return { ai, source, client: ai.client };
}

/** The signed-in contributor, the project's latest version (which must be the one on their screen), and the AI set up for the workspace. */
type Prepared =
  | { error: string }
  | (AiReady & {
      admin: SupabaseClient;
      user: SupabaseClient;
      data: SurveyProjectData;
      common: { orgId: string; userId: string; projectId: string; document: SurveyDocument; points: SurveyProjectData["points"] };
    });

async function prepare(projectId: string, baseVersion: number, label: string, kind: "draft" | "read"): Promise<Prepared> {
  if (!uuid.safeParse(projectId).success || !Number.isInteger(baseVersion)) return { error: SURVEY_MESSAGES.INVALID_REQUEST };
  const g = await gate();
  if ("error" in g) return g;
  const data: SurveyProjectData | null = await loadSurveyProject(g.user, g.orgId, projectId);
  if (!data) return { error: SURVEY_MESSAGES.NOT_FOUND };
  if (data.drawing.version !== baseVersion) return { error: "A newer version of this plan was saved. Reload, then draft again." };
  if (!data.drawing.readable) return { error: "This version couldn't be read, so there's nothing to draft onto. Reload, or ask support." };
  if (kind === "draft" && data.points.length === 0) return { error: "Import the surveyed points first: the draft names lots by their corner points." };
  const ready = await aiGate(g, label, kind);
  if ("error" in ready) return ready;
  return { ...ready, admin: g.admin, user: g.user, data, common: { orgId: g.orgId, userId: g.userId, projectId, document: data.drawing.document, points: data.points } };
}

/**
 * A read's scans kept with the project (stage 360, ADR 0367), once each by the hash of their bytes: only the ones the plan's list
 * names. Where they can't be kept (before schema v113, or past what a project keeps), the read stands without them: the plan still
 * says which file, page and part each detail came from, and the words as printed. Whether a scan is kept is asked of the database
 * wherever it's shown, never written on the plan.
 */
async function keepScans(admin: SupabaseClient, actor: { orgId: string; userId: string }, projectId: string, images: ReadRequest["images"], document: SurveyDocument): Promise<boolean> {
  const listed = document.detailsRead?.sources ?? [];
  const sources = images
    .map((img, i) => ({ name: scanName(img.name, i), mime: img.mediaType, sha256: createHash("sha256").update(img.data).digest("hex"), content: img.data.toString("base64") }))
    .filter((s, i, all) => listed.some((l) => l.sha256 === s.sha256) && all.findIndex((x) => x.sha256 === s.sha256) === i);
  if (sources.length === 0) return false;
  const r = await surveyStore.keepSources(admin, { orgId: actor.orgId, userId: actor.userId }, { projectId, sources }).catch(() => null);
  return r !== null && r.ok;
}

/** "Draft the plan": reads the surveyor's description into a draft to review. */
export async function draftSurveyPlanAction(input: { projectId: string; baseVersion: number; brief: string }): Promise<SurveyDraftState> {
  const brief = typeof input.brief === "string" ? input.brief : "";
  if (brief.length > BRIEF_LIMITS.max) return { status: "error", message: `Keep the description under ${BRIEF_LIMITS.max.toLocaleString("en-US")} characters.` };
  if (brief.trim().length < BRIEF_LIMITS.min) return { status: "error", message: "Describe the job first: the lots and their corner points, the land's name and where it is." };
  const p = await prepare(input.projectId, input.baseVersion, "Drafting survey plans", "draft");
  if ("error" in p) return { status: "error", message: p.error };
  const r = await draftSurveyPlan(p.ai.deps, p.source, { ...p.common, brief });
  if (!r.ok) return { status: "error", message: r.message };
  return { status: "done", source: "ai_brief", baseVersion: p.data.drawing.version, ...r.value };
}

/**
 * The photos or scanned PDFs of an earlier plan or deed sent with a read (stage 296), checked by their own bytes: each a JPEG, PNG or
 * WebP photo within its size, or a PDF within its own; at most six (stage 350), and within what one request carries together.
 */
async function scansOf(form: FormData, what: string): Promise<{ images: ReadRequest["images"] } | { error: string }> {
  const files = form.getAll("photo").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  if (files.length < 1 || files.length > PHOTO_LIMITS.count) return { error: `Choose one to ${PHOTO_LIMITS.count} photos or PDF scans of ${what}.` };
  if (files.reduce((sum, f) => sum + f.size, 0) > PHOTO_LIMITS.totalBytes) return { error: "The photos and scans are too large together. Send fewer, or smaller scans." };
  const images: ReadRequest["images"] = [];
  for (const f of files) {
    const data = Buffer.from(await f.arrayBuffer());
    const mediaType = scanTypeOf(data);
    if (!mediaType) return { error: "Use photos saved as JPEG, PNG or WebP, or scans saved as PDF." };
    if (data.length > scanLimit(mediaType)) return { error: mediaType === "application/pdf" ? `A PDF scan can be up to ${PHOTO_LIMITS.pdfBytes / 1_000_000} MB. Scan it at a lower resolution, or photograph the pages.` : "One of the photos is too large. Choose it again so Farbaek can shrink it." };
    // Checked before the day's allowance is touched: a long PDF is refused here, not after.
    if (mediaType === "application/pdf" && pdfPages(data) > PHOTO_LIMITS.pdfPages) return { error: `A PDF scan can have up to ${PHOTO_LIMITS.pdfPages} pages. Send only the pages with the title, the place and the boundaries.` };
    images.push({ mediaType, data, name: typeof f.name === "string" ? f.name : "" });
  }
  return { images };
}

/**
 * "Read an old plan": reads photos or scanned PDFs of an earlier plan or deed into a draft to review, each detail with where it was
 * read. With `figures`, the old plan's printed bearings, distances and extents are copied too (stage 360). The scans are kept with
 * the project only when the surveyor chose that (`keep`), so a detail can show the page it came from.
 */
export async function readOldPlanAction(form: FormData): Promise<SurveyDraftState> {
  // The scans go to Anthropic, and may be kept with the project: only with the surveyor's say-so on this request, as every other read.
  if (form.get("consent") !== "yes") return { status: "error", message: "The old plan or deed is read only when you agree to send its photos or scans to Anthropic for reading." };
  const projectId = String(form.get("projectId") ?? "");
  const baseVersion = Number(form.get("baseVersion"));
  const scans = await scansOf(form, "the old plan or deed");
  if ("error" in scans) return { status: "error", message: scans.error };
  const { images } = scans;
  const p = await prepare(projectId, baseVersion, "Reading old plans", "read");
  if ("error" in p) return { status: "error", message: p.error };
  const r = await readSurveyPhotos(p.ai.deps, p.source, { ...p.common, images, figures: form.get("figures") === "yes" });
  if (!r.ok) return { status: "error", message: r.message };
  // Said only when keeping was asked for: kept, or couldn't be.
  const scansKept = form.get("keep") === "yes" ? await keepScans(p.admin, p.common, projectId, images, r.value.document) : undefined;
  return { status: "done", source: "ai_photo", baseVersion: p.data.drawing.version, ...r.value, ...(scansKept === undefined ? {} : { scansKept }) };
}

export type TitleReadState = { status: "error"; message: string } | { status: "done"; message: string; version: number; filled: number };

/**
 * AutoSurvey's start (stage 294): photos of the deed or an earlier plan, chosen with the survey files, are read into the plan's title
 * as soon as the plan is drawn, with the surveyor's say-so on this request. It's "Read an old plan" with every fact kept: each waits
 * for the surveyor's confirmation on the Plan step, as it would after the Draft step's review, and is saved through the same save. Only
 * what the photo states is taken, never points or measurements, and the photos aren't kept.
 */
export async function readTitleIntoPlanAction(form: FormData): Promise<TitleReadState> {
  if (form.get("consent") !== "yes") return { status: "error", message: "The deed or old plan is read only when you agree to send its photos to Anthropic for reading." };
  const projectId = String(form.get("projectId") ?? "");
  const baseVersion = Number(form.get("baseVersion"));
  const scans = await scansOf(form, "the deed or old plan");
  if ("error" in scans) return { status: "error", message: scans.error };
  const { images } = scans;
  const p = await prepare(projectId, baseVersion, "Reading old plans", "read");
  if ("error" in p) return { status: "error", message: p.error };
  const r = await readSurveyPhotos(p.ai.deps, p.source, { ...p.common, images });
  if (!r.ok) return { status: "error", message: r.message };
  // Only differences from what the surveyor typed, or only things to place (stage 350 review), still count: the list is kept, and the
  // differences are said, to be taken on the Draft step's review.
  const differs = r.value.suggestions?.length ?? 0;
  // Something to place, a Reference, or the paper's writing listed (or marked as not listed), which the plan is checked against: the
  // list of scans alone, which every read now adds to, is not something read.
  const listOf = (d: SurveyDocument) => {
    const k = d.detailsRead;
    return JSON.stringify([k?.toPlace ?? [], k?.legend ?? [], k?.inventory ?? [], k?.own ?? {}, k?.unlisted ?? [], k?.cut === true]);
  };
  const listed = listOf(r.value.document) !== listOf(p.data.drawing.document);
  // An old plan that was itself a resurvey (stage 350 production check): what it cites is said, to be taken on the Draft step's review.
  const citedSaid = r.value.redraw ? ` ${r.value.redraw.said} If your plan redraws that same survey, read the old plan on the Draft step to use it.` : "";
  const differSaid = (differs > 0 ? ` ${differs} ${differs === 1 ? "detail differs" : "details differ"} from what you typed: read the old plan on the Draft step to compare and choose.` : "") + citedSaid;
  if (r.value.accepted.length === 0 && !listed) return { status: "done", message: `Nothing on the deed or old plan could be read into the plan, so it wasn't changed.${differSaid}`, version: baseVersion, filled: 0 };
  // Everything read kept, nothing yet confirmed: the same plan the Draft step saves when the surveyor keeps it all.
  const reviewed = applyReview(p.data.drawing.document, r.value, { removed: new Set(), confirmed: new Set() });
  const n = r.value.accepted.length;
  const saved = await saveSurveyDrawingAction({ projectId, baseVersion, document: reviewed, note: `Details read from a photo of the deed or an old plan: ${n}` });
  if (saved.status !== "done" || saved.version === undefined) return { status: "error", message: saved.status === "error" ? saved.message : "The title couldn't be saved." };
  // Kept with the project when the surveyor chose that (stage 360), so each detail can show the page it was read from: only once
  // the plan's record names them, never for a read that wasn't saved.
  if (form.get("keep") === "yes") await keepScans(p.admin, p.common, projectId, images, reviewed);
  const listSaid = inventorySentence(r.value.inventory);
  const put = n === 0 ? "Nothing new was put on the plan from the deed or old plan." : `${n} ${n === 1 ? "detail" : "details"} read from the deed or old plan and put on the plan, each waiting for you to confirm it.`;
  return { status: "done", message: `${put}${listSaid ? ` ${listSaid}` : ""}${differSaid}`, version: saved.version, filled: n };
}

/** The most open plans a workspace holds: the database's own limit (v93), asked here only to refuse before a read is paid for. */
const PLAN_LIMIT = 200;

/** How many plans the workspace has open, read as the person. Null when it can't be asked: the database still decides. */
async function openPlans(user: SupabaseClient, orgId: string): Promise<number | null> {
  try {
    const { count, error } = await user.from("survey_projects").select("id", { count: "exact", head: true }).eq("org_id", orgId).is("archived_at", null);
    return error || typeof count !== "number" ? null : count;
  } catch {
    return null;
  }
}

export type OldPlanStartState = { status: "error"; message: string; projectId?: string } | { status: "done"; projectId: string; message: string };

/**
 * A plan started from an old plan alone (stage 360, ADR 0365). The scans are read for every detail and, twice, for the printed
 * bearings, distances and extents; only when something was read is a project made, on local coordinates, with everything read saved
 * on it unconfirmed and the figures kept as a record. Nothing is drawn here: the surveyor checks the figures on the Draft step, then
 * draws from them with a press. The scans go to Anthropic only with the surveyor's say-so on this request, and are kept with the
 * project only when they chose that.
 */
export async function startFromOldPlanAction(form: FormData): Promise<OldPlanStartState> {
  if (form.get("consent") !== "yes") return { status: "error", message: "The old plan is read only when you agree to send its photos or scans to Anthropic for reading." };
  const scans = await scansOf(form, "the old plan");
  if ("error" in scans) return { status: "error", message: scans.error };
  const { images } = scans;
  const g = await gate();
  if ("error" in g) return { status: "error", message: g.error };
  // Asked before anything is sent for reading: a workspace at its limit of plans isn't charged for a read it couldn't keep. The
  // database is still the one that decides when the plan is made.
  const open = await openPlans(g.user, g.orgId);
  if (open !== null && open >= PLAN_LIMIT) return { status: "error", message: `This workspace has ${PLAN_LIMIT} survey plans, the most it holds. Archive one you no longer need, then start again. Nothing was sent for reading.` };
  const ready = await aiGate(g, "Reading old plans", "read");
  if ("error" in ready) return { status: "error", message: ready.error };
  const actor = { orgId: g.orgId, userId: g.userId };
  // The surveyor's own carried defaults (sheet, statement, code list), and their name on the plan when they have surveyor details here.
  let document = withDefaults(newPlanDocument(), await loadStartingDefaults(g.user, g.orgId, g.userId));
  if (uuid.safeParse(g.userId).success && (await hasSurveyorDetails(g.user, g.orgId, g.userId))) document = { ...document, surveyorUserId: g.userId };
  // The read's audit line names its project, which exists only once something was read: held until then. A read that starts no
  // project is still on the workspace's record, with no project to name (v113).
  type Audit = Parameters<SurveyDraftDeps["recordAiDraft"]>[0];
  const held: { audit: Audit | null } = { audit: null };
  const deps = { ...ready.ai.deps, recordAiDraft: async (i: Audit) => ((held.audit = i), { ok: true as const, value: null }) };
  const unfiled = async () => {
    const a = held.audit;
    if (!a) return;
    try {
      await g.admin.rpc("app_survey_record_read_unfiled", { p_org: a.orgId, p_actor: a.actor, p_model: a.model.slice(0, 80), p_accepted: a.accepted, p_dropped: a.dropped, p_questions: a.questions });
    } catch {
      // The read's cost is on the usage record either way; this line is the audit's.
    }
  };
  const r = await readSurveyPhotos(deps, ready.source, { ...actor, projectId: "", document, points: [], images, figures: true });
  if (!r.ok) return { status: "error", message: `${r.message} No plan was started.` };
  const figures = r.value.document.detailsRead?.figures;
  if (r.value.accepted.length === 0 && !figures) {
    await unfiled();
    return { status: "error", message: "Nothing on these scans could be read into a plan, so no plan was started. Check that they show the old plan's title and its figures, and that the photos are sharp." };
  }
  // Everything read kept, nothing confirmed: each detail waits for the surveyor, as after any read.
  const reviewed = surveyDocumentSchema.safeParse(applyReview(document, r.value, { removed: new Set(), confirmed: new Set() }));
  if (!reviewed.success) {
    await unfiled();
    return { status: "error", message: "What was read didn't pass the plan's own checks, so no plan was started. Try again." };
  }
  // On local coordinates because the figures give no place on a grid. Farbaek chose that, not the surveyor, so it isn't recorded as
  // confirmed by them: the plan's checks ask them to confirm it before it can be approved.
  const created = await surveyStore.createProject(g.admin, actor, { name: oldPlanProjectName(String(form.get("title") ?? ""), reviewed.data, new Date()), planType: "cadastral", crsId: LOCAL_CRS.id, confirm: false, document });
  if (!created.ok) {
    await unfiled();
    return { status: "error", message: `${created.message} No plan was started.` };
  }
  const projectId = created.value;
  if (held.audit) await ready.ai.deps.recordAiDraft({ ...held.audit, projectId }).catch(() => null);
  // With nothing surveyed afresh, the new plan is the old plan made again (stage 361, ADR 0369): it keeps the old plan's own number
  // and dates, never today's, each waiting for the surveyor like everything read. They can make it a new survey on the Draft step.
  const again = canChooseAs(reviewed.data) ? surveyDocumentSchema.safeParse(planAs(reviewed.data, "same").document) : null;
  const plan = again?.success ? again.data : reviewed.data;
  const first = await loadSurveyProject(g.user, g.orgId, projectId);
  const n = r.value.accepted.length;
  const lots = figures?.lots.length ?? 0;
  const saved = first
    ? await saveSurveyDrawingAction({ projectId, baseVersion: first.drawing.version, document: plan, note: `Read from an old plan: ${n} ${n === 1 ? "detail" : "details"}${lots > 0 ? `, and the printed figures of ${lots} ${lots === 1 ? "lot" : "lots"}` : ""}` })
    : null;
  revalidatePath("/app/survey");
  if (!saved || saved.status !== "done") {
    return { status: "error", projectId, message: `The plan was started, but what was read couldn't be saved on it${saved?.status === "error" ? `: ${saved.message}` : "."} Open it and read the old plan again from its Draft step. No scan was kept.` };
  }
  // Kept only once the plan's record names them: a scan is never kept for a read that wasn't saved.
  if (form.get("keep") === "yes") await keepScans(g.admin, actor, projectId, images, plan);
  const listed = inventorySentence(r.value.inventory);
  return { status: "done", projectId, message: `${startedSentence(n, r.value.figures)}${listed ? ` ${listed}` : ""}${again?.success ? " It is set up as the same plan made again, with the old plan's own number and dates." : ""}` };
}

export type SketchReadState = { status: "idle" } | { status: "error"; message: string } | { status: "done"; message: string; version: number; readings: number; unreadable: number; drawn?: number; questions?: number };

/**
 * AutoSurvey's sketch reading (stage 223, ADR 0234): Claude reads photos of the surveyor's field sketches into readings, as written,
 * saved with the plan as a new version. The plan's checks then compare each measurement with the coordinates. The photos go to
 * Anthropic only with the surveyor's say-so on this request. Farbaek keeps them with the project (ADR 0240), within its limits.
 */
export async function readSketchesAction(form: FormData): Promise<SketchReadState> {
  const r = await readSketches(form);
  // Generate Plan's job never stays open on a read that ended early (a limit, a bad photo, a refused request): its stage says why.
  if (r.status === "error") await closeSketchStage(String(form.get("jobId") ?? ""), String(form.get("projectId") ?? ""), r.message);
  return r;
}

async function closeSketchStage(jobId: string, projectId: string, message: string): Promise<void> {
  if (!jobId) return;
  try {
    const ctx = await loadAppContext();
    if (!ctx || ctx.mode !== "live" || !ctx.current || !ctx.role || !CONTRIBUTOR_ROLES.includes(ctx.role)) return;
    const [user, admin] = [await createSupabaseServerClient(), createSupabaseAdminClient()];
    if (!user || !admin) return;
    const job = await loadJob(user, jobId, projectId);
    if (!job || job.state !== "running") return;
    await JobTracker.resume(admin, ctx.current.id, job).stage("sketches", "failed", message);
  } catch {
    // The job is a record: it never stands in the way of the answer.
  }
}

async function readSketches(form: FormData): Promise<SketchReadState> {
  const projectId = String(form.get("projectId") ?? "");
  const baseVersion = Number(form.get("baseVersion"));
  if (form.get("consent") !== "yes") return { status: "error", message: "Sketches are read only when you agree to send their photos to Anthropic for reading." };
  // A second check by OpenAI's model only with the surveyor's own say-so on this request (stage 339).
  const wantsSecond = form.get("consentOpenAi") === "yes";
  const files = form.getAll("photo").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
  if (files.length < 1 || files.length > SKETCH_PHOTOS.count) return { status: "error", message: `Choose one to ${SKETCH_PHOTOS.count} sketch photos.` };
  if (files.some((f) => f.size > SKETCH_PHOTOS.bytes) || files.reduce((s, f) => s + f.size, 0) > SKETCH_PHOTOS.total) {
    return { status: "error", message: "The sketch photos are too large together. Choose them again so Farbaek can shrink them." };
  }
  let images: SketchImage[] = [];
  // Each photo's name is its own: a phone camera names every shot "image.jpg", and a reading opens its photo by name.
  const names = sketchFileNames(files.map((f) => f.name));
  for (const [n, f] of files.entries()) {
    const data = Buffer.from(await f.arrayBuffer());
    const mediaType = imageTypeOf(data);
    if (!mediaType) return { status: "error", message: "Use sketch photos or scans saved as JPEG, PNG or WebP." };
    // Too small to read (stage 303): never sent, whatever the browser did. A sketch's numbers would come back guessed.
    const size = imageSize(new Uint8Array(data));
    const small = size ? sketchTooSmall(size.width, size.height, names[n]!) : null;
    if (small) return { status: "error", message: small };
    images.push({ name: names[n]!, mediaType, data });
  }
  const p = await prepare(projectId, baseVersion, "Reading field sketches", "read");
  if ("error" in p) return { status: "error", message: p.error };
  // A sketch added to a plan already read (stage 306, ADR 0311): read with the photos the plan keeps, so the earlier sketches' readings
  // aren't lost, and every photo is kept again with the new read. The same photo sent again is read once.
  const earlierRecord = form.get("withStored") === "yes" ? p.data.drawing.document.sketch : null;
  if (earlierRecord) {
    const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    const sent = new Set(images.map((im) => sha(im.data)));
    const earlier: SketchImage[] = [];
    let found = 0;
    for (const photo of await loadSketchPhotos(p.user, projectId, earlierRecord.readAt)) {
      const got = await readSketchPhoto(p.user, projectId, photo.id);
      if (!got) continue;
      const data = Buffer.from(got.content, "base64");
      const mediaType = imageTypeOf(data);
      if (!mediaType) continue;
      found++;
      if (sent.has(sha(data))) continue;
      sent.add(sha(data));
      earlier.push({ name: photo.fileName, mediaType, data });
    }
    // Every photo the earlier readings came from, or none of this: a read without one of them would lose what it said (stage 306 review).
    if (found < earlierRecord.files.length) return { status: "error", message: `${earlierRecord.files.length - found} of the ${earlierRecord.files.length} sketch photos this plan was read from ${earlierRecord.files.length - found === 1 ? "isn't" : "aren't"} kept with it, so reading the new sketch would lose what ${earlierRecord.files.length - found === 1 ? "it says" : "they say"}. Read every sketch again from the Draft step, choosing all the photos.` };
    if (earlier.length + images.length > SKETCH_PHOTOS.count) return { status: "error", message: `This plan keeps ${earlier.length} sketch ${earlier.length === 1 ? "photo" : "photos"} already, and Farbaek reads up to ${SKETCH_PHOTOS.count} together. Add ${Math.max(0, SKETCH_PHOTOS.count - earlier.length)} at most.` };
    if ([...earlier, ...images].reduce((sum, im) => sum + im.data.length, 0) > SKETCH_PHOTOS.total) return { status: "error", message: "The new sketch photos and the ones this plan keeps are too large to read together. Add fewer, or smaller photos." };
    const all = [...earlier, ...images];
    const names = sketchFileNames(all.map((im) => im.name));
    images = all.map((im, k) => ({ ...im, name: names[k]! }));
  }
  // Generate Plan's job, when this read is its last stage (ADR 0239): read through row-level security, so only the workspace's own.
  const jobRow = await loadJob(p.user, String(form.get("jobId") ?? ""), projectId);
  const job = jobRow && jobRow.state === "running" ? JobTracker.resume(p.admin, p.common.orgId, jobRow) : null;
  const end = async (state: "done" | "failed", detail: string) => job?.stage("sketches", state, detail);
  const source = { family: "anthropic" as const, create: (s: { model: string }) => createAnthropicSketchReader({ model: s.model, client: p.client }) };
  const r = await readFieldSketches(p.ai.deps, source, { orgId: p.common.orgId, userId: p.common.userId, projectId, images, now: new Date(), points: p.data.points });
  if (!r.ok) {
    await end("failed", r.message);
    return { status: "error", message: r.message };
  }
  const record = r.value;
  const photos = `${images.length} ${images.length === 1 ? "sketch" : "sketches"}`;
  const drawingParts = (record.drawing?.lines.length ?? 0) + (record.drawing?.symbols.length ?? 0) + (record.drawing?.areas.length ?? 0);
  // Nothing read for certain is no reason for a new version, and earlier readings stay as they were.
  if (record.readings.length === 0 && drawingParts === 0) await end("done", "Nothing on the photos could be read.");
  if (record.readings.length === 0 && drawingParts === 0) return { status: "done", message: `Nothing on the ${photos} could be read, so the plan wasn't changed.`, version: baseVersion, readings: 0, unreadable: record.unreadable.length };
  // New readings replace earlier ones, and with them any "keep as surveyed" answers to the earlier ones. The drawing's proposals
  // (ADR 0249) are put on the plan in the same version, each waiting for the surveyor: positions all come from the surveyed points.
  let drawn = 0;
  let asked = 0;
  let corrected: string[] = [];
  const withReadings = (document: SurveyDocument, points: readonly SurveyPoint[]) => {
    // What an earlier read drew and nobody has confirmed goes: the new read draws what it reads (stage 256). The surveyor's own stays.
    // A new read's check answers for itself: the earlier answers to readings and to a check go with them (stage 263).
    // Photos read again with a new one (stage 306): the surveyor's corrections of their numbers and the strokes they joined on them go on.
    const again = (xs: readonly { file: string }[] | undefined) => (earlierRecord ? (xs ?? []).filter((x) => record.files.includes(x.file)) : []);
    const corrections = again(earlierRecord?.corrections) as NonNullable<typeof record.corrections>;
    const joins = again(earlierRecord?.joins) as NonNullable<typeof record.joins>;
    const carried = { ...record, ...(corrections.length > 0 ? { corrections } : {}), ...(joins.length > 0 ? { joins } : {}) };
    const read = pruneProvenance({ ...withoutWaitingSketchItems(document), sketch: carried, kept: document.kept.filter((k) => !k.startsWith("sketch:") && !k.startsWith("check:") && !k.startsWith("xcheck:") && !k.startsWith("ink:") && !k.startsWith("left:") && !(k.startsWith("join:") && !earlierRecord) && !(k.startsWith("clitch:") && !earlierRecord)) });
    // The plain misreads the engine would offer to correct in one press are corrected now, as Farbaek's, before anything is drawn, when
    // that helps (ADR 0260): what they draw waits for the surveyor as everything from a sketch does, and each is put back in one press.
    const auto = withAutoCorrections(read, points, new Date());
    corrected = auto.corrections.map((c) => `${c.label} as ${c.to}`);
    const base: SurveyDocument = auto.document;
    const interpretation = interpretDocument(base, points);
    if (!interpretation) return withSketchSurveyDate(base);
    const sketched = applySketch(base, interpretation, { points });
    // The clitches the sketch draws plainly, drawn as it draws them, each waiting for the surveyor (stage 333): the rest are asked.
    const withClitches = withSketchClitches(sketched.document, points);
    const applied = { ...sketched, document: withClitches.document };
    drawn = sketched.added.length + withClitches.added.length;
    // Only the questions the plan's checks show: those already answered, or beyond the checks' limit, aren't counted.
    asked = sketchQuestionFindings(interpretDocument(applied.document, points), applied.document).length;
    // The date written on the sketch, when the plan has none (stage 304).
    return withSketchSurveyDate(applied.document);
  };
  const actor = { orgId: p.common.orgId, userId: p.common.userId };
  const drafted = withReadings(p.data.drawing.document, p.data.points);
  // An independent check of what was just drawn against the same photos (stage 263, ADR 0271): its verdicts go with the sketch's record,
  // which only reading writes. A check that doesn't run leaves the read as it is, and that's said.
  let check: SketchCheck | null = null;
  let crossCheck: SketchCheck | null = null;
  let checkNote = "";
  let crossNote = "";
  const secondKey = wantsSecond ? secondCheckKey(p.ai) : null;
  if (wantsSecond && !secondKey) crossNote = ` ${SECOND_CHECK_OFF}`;
  const items = checkItems(drafted, p.data.points);
  // The pen ink along each line drawn from the photos (stage 347, ADR 0349), measured on Farbaek's own server while the checks wait for
  // their models: no model makes it and nothing leaves the server. One that can't run leaves no record, and the read goes on as before:
  // what it measures is worked out inside the same guard (review of stage 347).
  const inkRun = (async () => measureInk(images, inkItems(drafted, p.data.points), inkPlaces(drafted, p.data.points, images.map((im) => im.name)), new Date()))().catch(() => null);
  if (items.length > 0) {
    const checkSource = { family: "anthropic" as const, create: (s: { model: string }) => createAnthropicSketchChecker({ model: s.model, client: p.client }) };
    // Where Farbaek puts each surveyed point on the photos (stage 315): the check says what the sketch has at each place.
    const places = checkPlaces(drafted, p.data.points, images.map((im) => im.name));
    // Close-ups of the writing along each line and each corner and mark (stage 340): the check reads small things enlarged.
    const closeUps = await cutCloseUps(images, closeUpPlaces(drafted, p.data.points, images.map((im) => im.name))).catch(() => []);
    const input = { orgId: p.common.orgId, userId: p.common.userId, projectId, images, items, now: new Date(), places, closeUps };
    // The second check by another company's model (stage 339), alongside, when the surveyor agreed: one doesn't wait for the other.
    const [c, x] = await Promise.all([checkPlanAgainstSketch(p.ai.deps, checkSource, input), secondKey ? checkPlanAgainstSketch(p.ai.deps, checkSource, input, { checker: createOpenAiSketchChecker({ key: secondKey }) }) : Promise.resolve(null)]);
    if (c.ok) check = c.value;
    else checkNote = ` ${c.message}`;
    if (x?.ok) crossCheck = x.value;
    else if (x) crossNote = ` The second check by OpenAI's model didn't run: ${x.message}`;
  }
  const ink = await inkRun;
  // The ink record goes with the sketch's record before the check's corrections, so a line the photo shows a pen line along stays.
  const withInk = (d: SurveyDocument): SurveyDocument => (ink && d.sketch ? { ...d, sketch: { ...d.sketch, ink } } : d);
  // The check's verdicts, and what they correct by themselves (stage 302, ADR 0308): a line drawn from one doubtful read that the check
  // doesn't find drawn is left out, and what it drew redrawn, each said on the plan with a press to put it back.
  let leftOut = 0;
  const withCheck = (d: SurveyDocument, pts: readonly SurveyPoint[]): SurveyDocument => {
    if (!check || !d.sketch) return d;
    const second = withSecondReading({ ...d, sketch: { ...d.sketch, check } }, pts, new Date());
    leftOut = second.leftOut.length;
    // What the read says it drew and asks is said of the plan as saved, after the second reading's corrections.
    if (leftOut > 0) {
      drawn = Math.max(0, drawn + second.added.length - second.removed.length);
      asked = sketchQuestionFindings(interpretDocument(second.document, pts), second.document).length;
    }
    return second.document;
  };
  // What adjoins each side, from the drawing as the check left it (stage 311): only empty descriptions, each waiting for the surveyor.
  // The second check goes with the record as it is: it corrects nothing by itself, it only doubts.
  const withCross = (d: SurveyDocument): SurveyDocument => (crossCheck && d.sketch ? { ...d, sketch: { ...d.sketch, crossCheck } } : d);
  // A word the reads weren't sure of, settled by a check's reading of it the right way up on a close-up turned along its line (stage 349,
  // ADR 0351): after both checks, so a second check that reads another word stops it, and before lines are carried on.
  let wordsSettled = 0;
  const withWords = (d: SurveyDocument, pts: readonly SurveyPoint[]): SurveyDocument => {
    const c = withCheckedWords(d, pts, new Date());
    wordsSettled = c.words.length;
    if (wordsSettled > 0) asked = sketchQuestionFindings(interpretDocument(c.document, pts), c.document).length;
    return c.document;
  };
  // A line the sketch draws running on, carried to the surveyed point straight on where a check finds it drawn or a post is drawn there
  // (stage 342, ADR 0344): after both checks, so either one's finding counts, and before what adjoins each side is worked out.
  let carriedOn = 0;
  const withCarry = (d: SurveyDocument, pts: readonly SurveyPoint[]): SurveyDocument => {
    const c = withCarriedLines(d, pts, new Date());
    carriedOn = c.carried.length;
    if (carriedOn > 0) {
      drawn = Math.max(0, drawn + c.added.length - c.removed.length);
      asked = sketchQuestionFindings(interpretDocument(c.document, pts), c.document).length;
    }
    return c.document;
  };
  const next = withDrawnBoundaries(withCarry(withWords(withCross(withCheck(withInk(drafted), p.data.points)), p.data.points), p.data.points), p.data.points);
  // Said from the version actually saved: the retry below works the drawing out again on the newest version.
  const noteFor = () => `Read ${photos} with Claude: ${record.readings.length} things as written${drawn > 0 ? `, ${drawn} drawn from the sketch` : ""}${corrected.length > 0 ? `; Farbaek read ${corrected.join(" and ")}` : ""}${check ? "; checked against the sketch" : ""}${leftOut > 0 ? `; left out ${leftOut} ${leftOut === 1 ? "line" : "lines"} the check doesn't find` : ""}${carriedOn > 0 ? `; carried ${carriedOn} ${carriedOn === 1 ? "line" : "lines"} on to a point` : ""}${wordsSettled > 0 ? `; took the check's word on ${wordsSettled} ${wordsSettled === 1 ? "line" : "lines"}` : ""}`.slice(0, 200);
  if (!surveyDocumentSchema.safeParse(next).success) return { status: "error", message: "The readings didn't pass the plan's own checks, so nothing was saved." };
  let saved = await surveyStore.saveDrawing(p.admin, actor, { projectId, baseVersion, document: next, note: noteFor() });
  if (!saved.ok) {
    // Reading can take minutes, and the plan may have been saved meanwhile. The readings touch nothing else in it, so they go onto
    // the newest version once, rather than being lost after the read was counted.
    const latest = await loadSurveyProject(p.user, p.common.orgId, projectId);
    if (latest && latest.drawing.readable && latest.drawing.version !== baseVersion) {
      const again = withDrawnBoundaries(withCarry(withWords(withCross(withCheck(withInk(withReadings(latest.drawing.document, latest.points)), latest.points)), latest.points), latest.points), latest.points);
      if (surveyDocumentSchema.safeParse(again).success) saved = await surveyStore.saveDrawing(p.admin, actor, { projectId, baseVersion: latest.drawing.version, document: again, note: noteFor() });
    }
  }
  if (!saved.ok) {
    await end("failed", `Read, but not saved: ${saved.message}`);
    return { status: "error", message: `The sketches were read, but the readings couldn't be saved: ${saved.message}` };
  }
  // The photos read, kept with the plan so each reading can be seen beside its evidence (ADR 0240). Keeping them never undoes the
  // reading: if they can't be kept (the v103 migration not applied, the project's 50 MB used), the readings stand and that is said.
  const kept = await surveyStore
    .keepSketches(p.admin, actor, { projectId, readAt: record.readAt, photos: images.map((im) => ({ name: im.name, mime: im.mediaType, sha256: createHash("sha256").update(im.data).digest("hex"), content: im.data.toString("base64") })) })
    .catch(() => null);
  const keptNote = kept?.ok ? "" : " The photos couldn't be kept with the plan, so they aren't shown beside the readings.";
  const fromDrawing = drawn > 0 ? ` ${drawn} ${drawn === 1 ? "item was" : "items were"} drawn from the sketch, each waiting for your confirmation.` : "";
  const fixed = corrected.length > 0 ? ` Farbaek read ${corrected.join(" and ")}, from where ${corrected.length === 1 ? "it's" : "they're"} written: check ${corrected.length === 1 ? "it" : "them"} on the plan.` : "";
  const questions = asked > 0 ? ` ${asked} ${asked === 1 ? "question" : "questions"} the sketch couldn't settle ${asked === 1 ? "is" : "are"} in the checks.` : "";
  // A sketch that may be another job's (stage 303): said in the read's own answer, before anything else.
  const odd = strangeNumbers(interpretDocument(next, p.data.points));
  const otherJob = looksLikeAnotherJob(odd) ? ` ${odd.strange.length} of the ${odd.total} numbers on it aren't in your survey files: their points may still be to come (add them with Add to this plan), or it may be another job's sketch, or too unclear to read.` : "";
  const crossSaid = crossCheck ? ` ${check ? "Checked again" : "Checked"} by OpenAI's model: ${checkSummary(crossCheck)}` : crossNote;
  const leftSaid = leftOut > 0 ? ` Farbaek left out ${leftOut} ${leftOut === 1 ? "line" : "lines"} that the check doesn't find drawn, and redrew the plan without ${leftOut === 1 ? "it" : "them"}: put ${leftOut === 1 ? "it" : "any"} back in one press.` : "";
  const carriedSaid = carriedOn > 0 ? ` Farbaek carried ${carriedOn === 1 ? "a line" : `${carriedOn} lines`} the sketch draws running on to the next surveyed point straight on, where a check finds ${carriedOn === 1 ? "it" : "them"} drawn or the sketch draws a post or stone there: check ${carriedOn === 1 ? "it" : "them"} on the plan.` : "";
  const bare = sketchInkFindings(next, p.data.points).filter((f) => f.code === "SKETCH_INK_MISSING").length;
  const inkSaid = bare > 0 ? ` The photos show no pen line along ${bare === 1 ? "a line" : `${bare} lines`} drawn from them, where ${bare === 1 ? "its" : "their"} numbers are written: ${bare === 1 ? "it's" : "they're"} in the checks.` : "";
  const wordsSaid = wordsSettled > 0 ? ` Farbaek drew ${wordsSettled === 1 ? "a line" : `${wordsSettled} lines`} with the word the check read along ${wordsSettled === 1 ? "it" : "them"} the right way up, where the reads weren't sure of it: check ${wordsSettled === 1 ? "it" : "them"} on the plan.` : "";
  const checked = (check ? ` ${checkSummary(check)}` : checkNote) + crossSaid + (check ? leftSaid + wordsSaid : "") + carriedSaid + inkSaid;
  await end("done", `${record.readings.length} things read${drawn > 0 ? `, ${drawn} drawn from the sketch` : ""}, saved as version ${saved.value}.${keptNote}`);
  revalidatePath(`/app/survey/${projectId}`);
  return { status: "done", message: `Read ${record.readings.length} things from the ${photos}, saved as version ${saved.value}.${otherJob}${fromDrawing}${fixed}${questions}${checked}${keptNote}`, version: saved.value, readings: record.readings.length, unreadable: record.unreadable.length, drawn, questions: asked };
}

/** What a check found, in a sentence (ADR 0271). */
function checkSummary(check: SketchCheck): string {
  const doubted = check.items.filter((v) => v.verdict !== "drawn").length;
  const drawnSo = check.items.length - doubted;
  const parts = [`${drawnSo} of ${check.items.length} ${check.items.length === 1 ? "item" : "items"} drawn so there`];
  if (doubted > 0) parts.push(`${doubted} doubted`);
  if (check.missing.length > 0) parts.push(`${check.missing.length} ${check.missing.length === 1 ? "line" : "lines"} on the sketch not on the plan`);
  return `Farbaek checked the plan against the sketch: ${parts.join(", ")}. What it doubts is in the checks.`;
}

export type SketchCheckState = { status: "idle" } | { status: "error"; message: string } | { status: "done"; message: string; version: number };

/**
 * "Check against the sketch again" (stage 263, ADR 0271): the photos kept with the plan's last read are checked once more against the
 * plan as it is now, after the surveyor's corrections. The photos go to Anthropic again only with the surveyor's say-so on this request.
 * The verdicts replace the last check's, saved as a new version; nothing else changes.
 */
export async function checkSketchAgainAction(form: FormData): Promise<SketchCheckState> {
  const projectId = String(form.get("projectId") ?? "");
  const baseVersion = Number(form.get("baseVersion"));
  if (form.get("consent") !== "yes") return { status: "error", message: "The plan is checked only when you agree to send the sketch photos to Anthropic again." };
  const wantsSecond = form.get("consentOpenAi") === "yes";
  const p = await prepare(projectId, baseVersion, "Checking the plan against the sketch", "read");
  if ("error" in p) return { status: "error", message: p.error };
  const secondKey = wantsSecond ? secondCheckKey(p.ai) : null;
  const doc = p.data.drawing.document;
  const record = doc.sketch;
  if (!record) return { status: "error", message: "The sketches haven't been read for this plan yet: read them first." };
  const kept = await loadSketchPhotos(p.user, projectId, record.readAt);
  const images: SketchImage[] = [];
  for (const photo of kept.slice(0, SKETCH_PHOTOS.count)) {
    const got = await readSketchPhoto(p.user, projectId, photo.id);
    if (!got) continue;
    const data = Buffer.from(got.content, "base64");
    const mediaType = imageTypeOf(data);
    if (mediaType) images.push({ name: photo.fileName, mediaType, data });
  }
  if (images.length === 0) return { status: "error", message: "The photos of the last read weren't kept with the plan, so it can't be checked against them. Read the sketches again." };
  const items = checkItems(doc, p.data.points);
  const checkSource = { family: "anthropic" as const, create: (s: { model: string }) => createAnthropicSketchChecker({ model: s.model, client: p.client }) };
  const places = checkPlaces(doc, p.data.points, images.map((im) => im.name));
  const closeUps = items.length > 0 ? await cutCloseUps(images, closeUpPlaces(doc, p.data.points, images.map((im) => im.name))).catch(() => []) : [];
  const input = { orgId: p.common.orgId, userId: p.common.userId, projectId, images, items, now: new Date(), places, closeUps };
  // The pen ink measured again along the lines still waiting (stage 347), on Farbaek's own server while the checks run.
  const inkRun = (async () => measureInk(images, inkItems(doc, p.data.points), inkPlaces(doc, p.data.points, images.map((im) => im.name)), new Date()))().catch(() => null);
  const [c, x] = await Promise.all([checkPlanAgainstSketch(p.ai.deps, checkSource, input), secondKey ? checkPlanAgainstSketch(p.ai.deps, checkSource, input, { checker: createOpenAiSketchChecker({ key: secondKey }) }) : Promise.resolve(null)]);
  const ink = await inkRun;
  if (!c.ok && !x?.ok) return { status: "error", message: `${c.message}${x ? ` The second check by OpenAI's model didn't run either: ${x.message}` : ""}` };
  // A new check answers for itself: answers to the last one's doubts go. The last second check goes with them whether or not one ran this
  // time, since what it didn't repeat was measured against the last first check (review of stage 339). When only the second check ran,
  // the first check's last answers stay, and it's kept as the first check's companion.
  const withCheck = (d: SurveyDocument): SurveyDocument => {
    if (!d.sketch) return d;
    const { crossCheck: _old, ...rest } = d.sketch;
    void _old;
    return {
      ...d,
      kept: d.kept.filter((k) => !k.startsWith("xcheck:") && !(c.ok && k.startsWith("check:")) && !(ink && k.startsWith("ink:"))),
      sketch: { ...rest, ...(c.ok ? { check: c.value } : {}), ...(x?.ok ? { crossCheck: x.value } : {}), ...(ink ? { ink } : {}) },
    };
  };
  const next = withCheck(doc);
  if (!surveyDocumentSchema.safeParse(next).success) return { status: "error", message: "The check didn't pass the plan's own checks, so nothing was saved." };
  const actor = { orgId: p.common.orgId, userId: p.common.userId };
  let saved = await surveyStore.saveDrawing(p.admin, actor, { projectId, baseVersion, document: next, note: "Checked the plan against the sketch" });
  if (!saved.ok) {
    // The plan was saved while it was checked: the verdicts are kept by item and points, so they go onto the newest version once, if it
    // is still the same read, rather than being lost after the check was counted.
    const latest = await loadSurveyProject(p.user, p.common.orgId, projectId);
    if (latest && latest.drawing.readable && latest.drawing.version !== baseVersion && latest.drawing.document.sketch?.readAt === record.readAt) {
      const again = withCheck(latest.drawing.document);
      if (surveyDocumentSchema.safeParse(again).success) saved = await surveyStore.saveDrawing(p.admin, actor, { projectId, baseVersion: latest.drawing.version, document: again, note: "Checked the plan against the sketch" });
    }
  }
  if (!saved.ok) return { status: "error", message: `The plan was checked, but the result couldn't be saved: ${saved.message}` };
  revalidatePath(`/app/survey/${projectId}`);
  const secondSaid = x?.ok ? ` ${c.ok ? "Checked again" : "Checked"} by OpenAI's model: ${checkSummary(x.value)}` : x ? ` The second check by OpenAI's model didn't run: ${x.message}` : wantsSecond ? ` ${SECOND_CHECK_OFF}` : "";
  return { status: "done", message: `${c.ok ? checkSummary(c.value) : `Claude's check didn't run: ${c.message}`}${secondSaid} Saved as version ${saved.value}.`, version: saved.value };
}
