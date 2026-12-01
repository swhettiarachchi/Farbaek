/**
 * Correcting a surveyed point (stage 345, ADR 0347), and saving a version again for approval, run as the server runs them with the
 * database standing in. The project is Farbaek's SYNTHETIC sample (as a real project id); the corrections are made up.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withCorrections, type PointCorrection } from "@/core/survey/corrections";
import { approvalHash } from "@/core/survey/view";
import type { SurveyProjectData } from "@/server/survey/read";

const { calls, saved, state } = vi.hoisted(() => ({
  calls: [] as Record<string, unknown>[],
  saved: [] as Record<string, unknown>[],
  state: { data: null as unknown, correctResult: { ok: true, value: "c-new" } as { ok: boolean; value?: string; code?: string; message?: string } },
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/server/workspace/context", () => ({
  loadAppContext: async () => ({ mode: "live", current: { id: "org-1" }, user: { id: "user-1" }, role: "owner", writes: { enabled: true, reason: "" } }),
}));
vi.mock("@/server/supabase/admin", () => ({ createSupabaseAdminClient: () => ({}) }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
vi.mock("@/server/survey/store", async () => {
  const actual = await vi.importActual<typeof import("@/server/survey/store")>("@/server/survey/store");
  return {
    ...actual,
    surveyStore: {
      correctPoint: async (_a: unknown, _b: unknown, input: Record<string, unknown>) => {
        calls.push(input);
        return state.correctResult;
      },
      saveDrawing: async (_a: unknown, _b: unknown, input: Record<string, unknown>) => {
        saved.push(input);
        return { ok: true, value: (input.baseVersion as number) + 1 };
      },
    },
  };
});
vi.mock("@/server/survey/read", () => ({ loadSurveyProject: async () => state.data, loadSurveyDrawing: async () => null }));

const { sampleProject } = await import("@/server/survey/sample");
const { correctSurveyPointAction, saveAgainForApprovalAction } = await import("./actions");

const PROJECT = "11111111-1111-4111-8111-111111111111";
const base = (): SurveyProjectData => {
  const s = sampleProject();
  return { ...s, project: { ...s.project, id: PROJECT } };
};
const one = () => base().points.find((p) => p.pointId === "1")!;
const ask = (over: Partial<Parameters<typeof correctSurveyPointAction>[0]> = {}) =>
  correctSurveyPointAction({ projectId: PROJECT, point: one().id, restore: false, e: one().e + 0.03, n: one().n, z: one().z, code: one().code, reason: "Easting mistyped in the field book", ...over });
const approvedOn = async (data: SurveyProjectData) => {
  const sha = await approvalHash({ document: data.drawing.document, crsId: data.project.crsId, points: data.points });
  return { ...data, approvals: [{ drawing_version: data.drawing.version, approved_by: "user-1", approved_at: "2026-12-01T08:00:00.000Z", content_sha256: sha, surveyor: { name: "Sample surveyor" }, withdrawn_at: null }] };
};
const corrected = (data: SurveyProjectData): SurveyProjectData => {
  const p = data.points.find((x) => x.pointId === "1")!;
  const c: PointCorrection = { id: "c1", point: p.id, e: p.e + 0.03, n: p.n, z: p.z, code: p.code, was: { e: p.e, n: p.n, z: p.z, code: p.code }, restores: false, reason: "Easting mistyped", by: "user-1", at: "2026-12-01T09:00:00.000Z" };
  return { ...data, corrections: [c], points: withCorrections(data.points, [c]) };
};
const form = (fields: Record<string, string | number>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, String(v));
  return f;
};

beforeEach(() => {
  calls.length = 0;
  saved.length = 0;
  state.data = base();
  state.correctResult = { ok: true, value: "c-new" };
});

describe("correcting a point", () => {
  it("sends the new values and the reason, and says the field values are kept", async () => {
    const r = await ask();
    expect(r).toEqual({ status: "done", message: "Point 1 is corrected: the plan and its checks use the new values, and its field values are kept." });
    expect(calls).toEqual([{ projectId: PROJECT, point: one().id, e: one().e + 0.03, n: one().n, z: one().z, code: one().code, reason: "Easting mistyped in the field book", restore: false }]);
  });

  it("says an approval that covered the point stops counting, and how to approve again", async () => {
    state.data = await approvedOn(base());
    const r = await ask();
    expect(r.status).toBe("done");
    expect(r.status === "done" && r.message).toContain("The approval of version 1 no longer counts, since it covered this point. To approve the plan again, save it as a new version on the Approve step");
  });

  it("puts the field values back, sending no values of its own, and says when an approval counts again", async () => {
    state.data = corrected(await approvedOn(base()));
    const r = await ask({ restore: true, e: null, n: null, z: null, code: null, reason: "Checked again: the book was right" });
    expect(calls[0]).toMatchObject({ restore: true, e: null, n: null, z: null, code: null });
    expect(r).toEqual({ status: "done", message: "Point 1 has its field values again. The correction stays in its history. The approval of version 1 counts again: it covered these values." });
  });

  it("refuses what can't be right before asking the database", async () => {
    expect(await ask({ reason: "no" })).toMatchObject({ status: "error" });
    expect(await ask({ e: Number.POSITIVE_INFINITY })).toMatchObject({ status: "error" });
    expect(await ask({ e: 1e9 })).toMatchObject({ status: "error" });
    expect(await ask({ e: null })).toMatchObject({ status: "error" });
    expect(await ask({ point: "not-a-uuid" })).toMatchObject({ status: "error" });
    expect(await ask({ point: "00000000-0000-4000-8000-000000009999" })).toEqual({ status: "error", message: "That point isn't in this project. Reload to see its points as they are now." });
    expect(await ask({ e: one().e })).toEqual({ status: "error", message: "The point already has these values, so nothing was saved." });
    expect(await ask({ restore: true, reason: "Back as it was" })).toEqual({ status: "error", message: "Point 1 has its field values already." });
    expect(calls).toEqual([]);
  });

  it("says the database's answers plainly", async () => {
    state.correctResult = { ok: false, code: "QUOTA_EXCEEDED", message: "x" };
    expect(await ask()).toEqual({ status: "error", message: "This project keeps at most 500 corrections, and has them. Import the corrected shots under new numbers instead." });
  });
});

describe("saving a version again so it can be approved", () => {
  it("saves the same drawing as a new version when its approval no longer matches", async () => {
    state.data = corrected(await approvedOn(base()));
    const r = await saveAgainForApprovalAction({ status: "idle" }, form({ projectId: PROJECT, baseVersion: 1 }));
    expect(r).toEqual({ status: "done", message: "Saved as version 2. Check it, then approve it. Version 1 and its approval stay in the history." });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ baseVersion: 1, note: "Saved again for approval: version 1's approval no longer matched the plan" });
  });

  it("refuses when nothing about the approval changed, or the plan moved on", async () => {
    state.data = await approvedOn(base());
    expect(await saveAgainForApprovalAction({ status: "idle" }, form({ projectId: PROJECT, baseVersion: 1 }))).toMatchObject({ status: "error" });
    state.data = corrected(await approvedOn(base()));
    expect(await saveAgainForApprovalAction({ status: "idle" }, form({ projectId: PROJECT, baseVersion: 3 }))).toMatchObject({ status: "error" });
    expect(saved).toEqual([]);
  });
});
