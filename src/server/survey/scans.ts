import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SurveyDocument } from "@/core/survey/document";
import type { ReadRequest } from "@/server/ai/survey-drafter";
import { surveyAiDaily } from "./assistant";
import { PHOTO_LIMITS, pdfPages, scanLimit, scanName, scanTypeOf, type SurveyDraftDeps } from "./drafting";
import { surveyStore } from "./store";

/**
 * The scans of an old plan or deed on their way in: checked by their own bytes, kept with the project when the surveyor chose to, and
 * the day's share of reads. The Draft step's actions and the assistant's route (stage 366, ADR 0374) both read through here, so a scan
 * is checked and counted the same way wherever it is uploaded.
 */

/**
 * The photos or scanned PDFs of an earlier plan or deed sent with a read (stage 296), checked by their own bytes: each a JPEG, PNG or
 * WebP photo within its size, or a PDF within its own; at most six (stage 350), and within what one request carries together.
 */
export async function scansOf(form: FormData, what: string): Promise<{ images: ReadRequest["images"] } | { error: string }> {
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
 * A read's scans kept with the project (stage 360, ADR 0367), once each by the hash of their bytes: only the ones the plan's list
 * names. Where they can't be kept (before schema v113, or past what a project keeps), the read stands without them: the plan still
 * says which file, page and part each detail came from, and the words as printed. Whether a scan is kept is asked of the database
 * wherever it's shown, never written on the plan.
 */
export async function keepScans(admin: SupabaseClient, actor: { orgId: string; userId: string }, projectId: string, images: ReadRequest["images"], document: SurveyDocument): Promise<boolean> {
  const listed = document.detailsRead?.sources ?? [];
  const sources = images
    .map((img, i) => ({ name: scanName(img.name, i), mime: img.mediaType, sha256: createHash("sha256").update(img.data).digest("hex"), content: img.data.toString("base64") }))
    .filter((s, i, all) => listed.some((l) => l.sha256 === s.sha256) && all.findIndex((x) => x.sha256 === s.sha256) === i);
  if (sources.length === 0) return false;
  const r = await surveyStore.keepSources(admin, { orgId: actor.orgId, userId: actor.userId }, { projectId, sources }).catch(() => null);
  return r !== null && r.ok;
}

/** Records what a draft or a read came to: which model, how much was kept and left out; never what was read. */
export function draftRecorder(admin: SupabaseClient): SurveyDraftDeps {
  return {
    async recordAiDraft(i) {
      const { error } = await admin.rpc("app_survey_record_ai_draft", { p_org: i.orgId, p_actor: i.actor, p_project: i.projectId, p_operation: i.operation, p_model: i.model.slice(0, 80), p_accepted: i.accepted, p_dropped: i.dropped, p_questions: i.questions });
      return error ? { ok: false, error: error.message } : { ok: true, value: null };
    },
  };
}

/**
 * One more draft or read counted against the day's share for one person on Farbaek's key (ADR 0212: free while it's tested). Null when
 * it may go ahead, or why not. A workspace's own key has no such limit, and isn't asked about here.
 */
export async function dailyShare(admin: SupabaseClient, userId: string, kind: "draft" | "read"): Promise<{ status: 429 | 503; error: string } | null> {
  const daily = surveyAiDaily()[kind];
  const day = await admin.rpc("app_rate_limit", { p_key: `survey-${kind}-day:${userId}`, p_window_seconds: 86_400, p_limit: daily });
  if (day.error) return { status: 503, error: "Drafting isn't available right now. Try again in a minute." };
  if (day.data !== true) return { status: 429, error: `That's ${daily} ${kind === "draft" ? "drafts" : "photo reads"} today, the most for one person while Survey Studio is being tested. It's back tomorrow; everything without AI still works.` };
  return null;
}
