import { z } from "zod";
import { surveyDocumentSchema, usedPointIds } from "@/core/survey/document";
import { figuresCantBeKept } from "@/core/survey/oldplan/read";
import { readEventLine, type ReadEvent } from "@/core/survey/oldplan/wire";
import { createAnthropicSurveyDrafter } from "@/server/ai/survey-drafter";
import { aiForWorkspace } from "@/server/ai/workspace-ai";
import { readBytesCapped } from "@/server/http/body";
import { log } from "@/server/observability/log";
import { sameOrigin } from "@/server/sandbox/wiring";
import { createSupabaseAdminClient } from "@/server/supabase/admin";
import { createSupabaseServerClient } from "@/server/supabase/server";
import { readSurveyPhotos } from "@/server/survey/drafting";
import { loadSurveyProject } from "@/server/survey/read";
import { dailyShare, draftRecorder, keepScans, scansOf } from "@/server/survey/scans";
import { loadAppContext } from "@/server/workspace/context";
import { createSupabaseWriteDeps } from "@/server/workspace/supabase-writer";
import { CONTRIBUTOR_ROLES } from "@/server/workspace/types";

export const dynamic = "force-dynamic";
// Four answers are asked for at once, each up to three minutes; the rest is room to keep the scans and send the read back.
export const maxDuration = 300;

/** The scans (5.5 MB together, scans.ts) and the open plan's JSON (up to 1.5 MB, as the assistant's own route takes), with the form round them. */
const MAX_BODY = 7_500_000;
/** Between a part coming in and the next, a word that the read is still going, so nothing in between takes it for a dead connection. */
const ALIVE_MS = 10_000;

const refuse = (message: string, status: number) => Response.json({ ok: false, message }, { status, headers: { "cache-control": "no-store" } });

/**
 * An old plan uploaded in the assistant, read for the plan that is open (stage 366, ADR 0374). Everything that can refuse it (sign in,
 * role, the scans, the plan, the day's share) answers as JSON before the stream opens; then each part is told as it comes back, and the
 * last line is the reader's own answer, checked by the same code as every read. Nothing is put on the plan here: the surveyor sees what
 * the old plan says beside what theirs says, and only what they put on is saved, by the same save as every change.
 *
 * The scans go to the provider only with the surveyor's word on this request, and are kept only when they chose that. Stop in the
 * browser, or leaving the page, ends the calls (request.signal).
 */
export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  if (!sameOrigin(request)) return refuse("This request didn't come from Farbaek.", 403);
  const { projectId } = await params;
  if (!z.uuid().safeParse(projectId).success) return refuse("That project doesn't exist or isn't in this workspace.", 404);
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("multipart/form-data")) return refuse("Those scans couldn't be read.", 400);

  const ctx = await loadAppContext();
  if (!ctx) return refuse("You're signed out. Sign in, then try again.", 401);
  if (ctx.mode === "demo") return refuse("The demo workspace is sample data, so reading scans is off here.", 403);
  if (!ctx.current) return refuse("Create a workspace first.", 403);
  if (!ctx.writes.enabled) return refuse(ctx.writes.reason ?? "Changes are off for this workspace right now.", 403);
  if (!ctx.role || !CONTRIBUTOR_ROLES.includes(ctx.role)) return refuse("Viewers can look at the plan but can't change it.", 403);

  const bytes = await readBytesCapped(request, MAX_BODY);
  if (bytes === null) return refuse("The photos and scans are too large together. Send fewer, or smaller scans.", 413);
  const form = await new Response(bytes as BodyInit, { headers: { "content-type": type } }).formData().catch(() => null);
  if (!form) return refuse("Those scans couldn't be read.", 400);
  if (form.get("consent") !== "yes") return refuse("The old plan is read only when you agree to send its photos or scans to Anthropic for reading.", 400);
  const sent = form.get("document");
  let open: unknown = null;
  try {
    open = typeof sent === "string" ? JSON.parse(sent) : null;
  } catch {
    open = null;
  }
  const doc = surveyDocumentSchema.safeParse(open);
  if (!doc.success) return refuse("The plan on this screen couldn't be read. Reload the page, then try again.", 400);
  const scans = await scansOf(form, "the old plan or deed");
  if ("error" in scans) return refuse(scans.error, 400);

  const [user, admin] = [await createSupabaseServerClient(), createSupabaseAdminClient()];
  if (!user || !admin) return refuse("Survey Studio isn't set up on this server.", 503);
  const orgId = ctx.current.id;
  const userId = ctx.user.id;
  const data = await loadSurveyProject(user, orgId, projectId);
  if (!data) return refuse("That project doesn't exist or isn't in this workspace.", 404);
  // The plan may only use this project's own points.
  const ids = new Set(data.points.map((p) => p.id));
  if ([...usedPointIds(doc.data)].some((id) => !ids.has(id))) return refuse("The plan on this screen uses points that aren't this project's. Reload the page, then try again.", 400);

  const minute = await admin.rpc("app_rate_limit", { p_key: `survey-read:${userId}`, p_window_seconds: 60, p_limit: 4 });
  if (minute.error) return refuse("Reading scans isn't available right now. Try again in a minute.", 503);
  if (minute.data !== true) return refuse("That's several reads in a minute. Wait a moment, then try again.", 429);
  const deps = { ...createSupabaseWriteDeps(user, admin, userId), ...draftRecorder(admin) };
  const ai = await aiForWorkspace(orgId, deps, { timeout: 180_000, claudeOnly: "Reading old plans" });
  if ("error" in ai) return refuse(ai.error, 503);
  if (!ai.own) {
    const spent = await dailyShare(admin, userId, "read");
    if (spent) return refuse(spent.error, spent.status);
  }
  const source = { family: "anthropic" as const, create: (s: { model: string }) => createAnthropicSurveyDrafter({ model: s.model, client: ai.client }) };
  const keep = form.get("keep") === "yes";

  const abort = new AbortController();
  request.signal.addEventListener("abort", () => abort.abort(), { once: true });
  // The browser may have gone while the request was being checked: then the event has already fired.
  if (request.signal.aborted) abort.abort();
  let live = true;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      const tell = (e: ReadEvent) => {
        if (!live) return;
        try {
          controller.enqueue(encoder.encode(readEventLine(e)));
        } catch {
          live = false;
        }
      };
      const alive = setInterval(() => tell({ type: "alive" }), ALIVE_MS);
      const work = async () => {
        const figures = figuresCantBeKept(doc.data, []) === null;
        tell({ type: "reading", parts: figures ? ["details", "writing", "figures"] : ["details", "writing"] });
        const r = await readSurveyPhotos(
          ai.deps,
          source,
          { orgId, userId, projectId, document: doc.data, points: data.points, images: scans.images, figures: true, signal: abort.signal, onPart: (part, came) => tell({ type: "part", part, came }) },
        );
        if (!r.ok) return tell({ type: "failed", message: r.message });
        const scansKept = keep ? await keepScans(admin, { orgId, userId }, projectId, scans.images, r.value.document) : undefined;
        tell({ type: "done", raw: r.value.raw, ...(scansKept === undefined ? {} : { scansKept }) });
      };
      void work()
        .catch((error: unknown) => {
          // The kind of error only: never what was on a scan.
          log("error", "survey.old_plan_read_failed", { reason: error instanceof Error ? error.name : "unknown" });
          tell({ type: "failed", message: "The old plan couldn't be read this time. Try again in a minute." });
        })
        .finally(() => {
          clearInterval(alive);
          if (!live) return;
          live = false;
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        });
    },
    cancel() {
      live = false;
      abort.abort();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store, no-transform",
      // Caddy and Nginx pass each line on at once.
      "x-accel-buffering": "no",
    },
  });
}
