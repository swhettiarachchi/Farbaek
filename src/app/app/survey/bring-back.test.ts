/**
 * "Bring back version N" (stage 307, ADR 0312), run as the server runs it with the database standing in: an earlier version saved as the
 * newest, as it was, only on the version the surveyor saw, and never one that can't be read. SYNTHETIC values only.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyDocument, type SurveyDocument } from "@/core/survey/document";

const { saved, store } = vi.hoisted(() => ({
  saved: [] as Record<string, unknown>[],
  store: { version: 5, earlier: new Map<number, { readable: boolean; document: unknown }>() },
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
      saveDrawing: async (_a: unknown, _b: unknown, input: Record<string, unknown>) => {
        saved.push(input);
        return { ok: true, value: store.version + 1 };
      },
    },
  };
});
vi.mock("@/server/survey/read", () => ({
  loadSurveyProject: async () => ({
    project: { id: "11111111-1111-4111-8111-111111111111", crsId: "LOCAL", crsConfirmedAt: "2026-11-23T10:00:00.000Z" },
    points: [],
    sources: [],
    drawing: { readable: true, document: emptyDocument(), version: store.version },
    versions: [],
    approvals: [],
    exports: [],
    profiles: [],
  }),
  loadSurveyDrawing: async (_c: unknown, _p: string, version: number) => {
    const d = store.earlier.get(version);
    return d ? { id: `d${version}`, version, document: d.document, readable: d.readable, note: null, createdBy: null, createdAt: "2026-11-28T10:00:00.000Z" } : null;
  },
}));

const { bringBackSurveyVersionAction } = await import("./actions");

const PROJECT = "11111111-1111-4111-8111-111111111111";
const form = (fields: Record<string, string | number>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, String(v));
  return f;
};
const titled = (landName: string): SurveyDocument => ({ ...emptyDocument(), sheet: { ...emptyDocument().sheet, landName } });

beforeEach(() => {
  saved.length = 0;
  store.version = 5;
  store.earlier = new Map([
    [2, { readable: true, document: titled("Sample Watta") }],
    [3, { readable: false, document: emptyDocument() }],
  ]);
});

describe("bringing back an earlier version", () => {
  it("saves it as the newest, as it was, on the version the surveyor saw", async () => {
    const r = await bringBackSurveyVersionAction({ status: "idle" }, form({ projectId: PROJECT, baseVersion: 5, version: 2 }));
    expect(r).toEqual({ status: "done", message: "Version 2 is back, saved as version 6. Every version is kept, so version 5 can be brought back too." });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ baseVersion: 5, note: "Brought back version 2" });
    expect((saved[0]!.document as SurveyDocument).sheet.landName).toBe("Sample Watta");
  });

  it("refuses a newer press, a version that can't be read, one not in the history, and the latest itself", async () => {
    expect(await bringBackSurveyVersionAction({ status: "idle" }, form({ projectId: PROJECT, baseVersion: 4, version: 2 }))).toMatchObject({ status: "error" });
    expect(await bringBackSurveyVersionAction({ status: "idle" }, form({ projectId: PROJECT, baseVersion: 5, version: 3 }))).toEqual({ status: "error", message: "Version 3's saved settings can't be read any more, so it can't be brought back." });
    expect(await bringBackSurveyVersionAction({ status: "idle" }, form({ projectId: PROJECT, baseVersion: 5, version: 1 }))).toEqual({ status: "error", message: "Version 1 isn't in this plan's history." });
    expect(await bringBackSurveyVersionAction({ status: "idle" }, form({ projectId: PROJECT, baseVersion: 5, version: 5 }))).toMatchObject({ status: "error" });
    expect(saved).toEqual([]);
  });
});
