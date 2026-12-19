import { z } from "zod";
import { SAVE_MAX_CHARS, SAVE_WORDS } from "@/core/survey/saving";
import { readTextCapped } from "@/server/http/body";
import { sameOrigin } from "@/server/sandbox/wiring";
import { loadAppContext } from "@/server/workspace/context";
import { saveSurveyDrawingAction } from "../../actions";

export const dynamic = "force-dynamic";

const Body = z.object({
  baseVersion: z.number().int().min(0),
  document: z.unknown(),
  note: z.string().max(2_000).optional(),
});

const answer = (body: { status: "error"; message: string } | { status: "done"; message: string; version?: number }, status: number) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * POST /app/survey/<project>/drawing: saves the plan on the screen as a new version (stage 369, ADR 0378).
 *
 * The same save as `saveSurveyDrawingAction`, with every check that makes: who is signed in, their role, the document's own rules, its
 * points, what only the server may write, and the version it was drawn from. It is at an address of its own because a server action isn't:
 * an action's name changes with every build, so a page left open across an update could no longer save what was drawn on it.
 * It's a cookie write, so it must come from Farbaek's own pages.
 */
export async function POST(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const refuse = (message: string, status: number) => answer({ status: "error", message }, status);
  if (!sameOrigin(request)) return refuse("This request didn't come from Farbaek.", 403);
  const { projectId } = await params;
  if (!z.uuid().safeParse(projectId).success) return refuse("That project doesn't exist or isn't in this workspace.", 404);
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return refuse(SAVE_WORDS.unread, 400);
  // Asked here too, since the action would send a signed-out person to the sign-in page, which a save can't follow.
  if (!(await loadAppContext())) return refuse(SAVE_WORDS.signedOut, 401);
  const text = await readTextCapped(request, SAVE_MAX_CHARS);
  if (text === null) return refuse(SAVE_WORDS.tooLarge, 413);
  let raw: unknown = null;
  try {
    raw = JSON.parse(text);
  } catch {
    // Left as null: refused just below.
  }
  const body = Body.safeParse(raw);
  if (!body.success) return refuse(SAVE_WORDS.unread, 400);
  const r = await saveSurveyDrawingAction({ projectId, baseVersion: body.data.baseVersion, document: body.data.document, ...(body.data.note ? { note: body.data.note } : {}) });
  if (r.status === "done") return answer({ status: "done", message: r.message, version: r.version }, 200);
  return refuse(r.status === "error" ? r.message : SAVE_WORDS.unread, 409);
}
