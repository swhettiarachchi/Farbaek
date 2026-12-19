import { SAVE_WORDS, savedFrom, type Saved } from "@/core/survey/saving";

/** The newest version this page saved of each plan: the page itself knows it only once it has drawn again. */
const newest = new Map<string, number>();
export const lastSavedVersion = (projectId: string): number => newest.get(projectId) ?? 0;

/**
 * Saves the plan on the screen as a new version, at an address that stays the same when Farbaek is updated (stage 369, ADR 0378). It
 * always answers, never throws: what went wrong is said in words, so nothing waits on a save for good.
 */
export async function saveDrawing(projectId: string, plan: { baseVersion: number; document: unknown; note?: string }): Promise<Saved> {
  let res: Response;
  try {
    res = await fetch(`/app/survey/${projectId}/drawing`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(plan), cache: "no-store" });
  } catch {
    return { status: "error", message: SAVE_WORDS.unreachable, unsent: true };
  }
  const saved = savedFrom(res.status, await res.json().catch(() => null));
  if (saved.status === "done" && saved.version) newest.set(projectId, Math.max(saved.version, lastSavedVersion(projectId)));
  return saved;
}

/** The same, with null when no answer came back, for a panel that says that in its own words. */
export async function sendDrawing(projectId: string, plan: { baseVersion: number; document: unknown; note?: string }): Promise<Saved | null> {
  const r = await saveDrawing(projectId, plan);
  return r.status === "error" && r.unsent ? null : r;
}
