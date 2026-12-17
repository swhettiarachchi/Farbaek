/**
 * "Draw the plan from these figures" (stage 360, ADR 0365), run as the server runs it with the database standing in: the old plan's
 * figures on the plan's record become a field book, imported by the same tested reader as any other, and the plan is drawn from it
 * with the record marked. Refused wherever the figures would sit among surveyed points or on a grid. SYNTHETIC: a made-up lot of
 * 30 by 20 m.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyDocument, type SurveyDocument } from "@/core/survey/document";
import { mergeFigures, type FiguresOutput } from "@/core/survey/oldplan/figures";

const { calls, stored, state } = vi.hoisted(() => ({
  calls: [] as { kind: string; input: Record<string, unknown> }[],
  stored: [] as { pointId: string; e: number; n: number; z: number | null; code: string | null }[],
  state: { crs: "LOCAL", document: null as unknown, version: 4, forgotten: 2 },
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
vi.mock("@/server/supabase/server", () => {
  const chain: Record<string, unknown> = {};
  for (const k of ["from", "select", "eq", "is"]) chain[k] = () => chain;
  chain.maybeSingle = async () => ({ data: { crs_id: state.crs } });
  return { createSupabaseServerClient: async () => chain };
});
vi.mock("@/server/survey/store", async () => {
  const actual = await vi.importActual<typeof import("@/server/survey/store")>("@/server/survey/store");
  return {
    ...actual,
    surveyStore: {
      importPoints: async (_a: unknown, _b: unknown, input: Record<string, unknown>) => {
        calls.push({ kind: "import", input });
        const points = input.points as { point_id: string; e: number; n: number; z: number | null; code: string }[];
        stored.push(...points.map((p) => ({ pointId: p.point_id, e: p.e, n: p.n, z: p.z, code: p.code || null })));
        return { ok: true, value: { source_id: "source-1", added: points.length, skipped: 0 } };
      },
      saveDrawing: async (_a: unknown, _b: unknown, input: Record<string, unknown>) => {
        calls.push({ kind: "draw", input });
        return { ok: true, value: state.version + 1 };
      },
      forgetSources: async (_a: unknown, _b: unknown, projectId: string) => {
        calls.push({ kind: "forget", input: { projectId } });
        return { ok: true, value: state.forgotten };
      },
    },
  };
});
vi.mock("@/server/survey/defaults", () => ({ loadStartingDefaults: async () => ({ codes: null, settings: null }), loadRecentPlans: async () => [], hasSurveyorDetails: async () => false }));
vi.mock("@/server/survey/profiles", () => ({ loadOfficeProfiles: async () => [], loadProfileChoice: async () => null, loadProfileVersions: async () => [] }));
vi.mock("@/server/survey/read", () => ({
  loadSurveyProject: async () => ({
    project: { id: "11111111-1111-4111-8111-111111111111", crsId: state.crs, crsConfirmedAt: "2026-12-17T08:00:00.000Z" },
    points: stored.map((p, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, ...p })),
    sources: [],
    corrections: [],
    drawing: { readable: true, document: state.document, version: state.version },
    versions: [],
    approvals: [],
    exports: [],
    profiles: [],
  }),
}));

const { drawFromOldPlanFiguresAction, forgetKeptScansAction } = await import("./actions");

const PROJECT = "11111111-1111-4111-8111-111111111111";
type Leg = FiguresOutput["lots"][number]["legs"][number];
const leg = (from: string, to: string, bearing: string, distance: string): Leg => ({ from, to, bearing, distance, clear: "clear" });
const RECT = [leg("1", "2", "90° 00' 00\"", "30.00"), leg("2", "3", "180° 00' 00\"", "20.00"), leg("3", "4", "270° 00' 00\"", "30.00"), leg("4", "1", "0° 00' 00\"", "20.00")];
const copy = (legs: Leg[], more: Partial<FiguresOutput> = {}): FiguresOutput => ({ lots: [{ label: "X", sup: "", extent: "0 A. 0 R. 23.72 P.", from: "table", file: "1", page: "1", part: "bottom", legs }], coordinates: [], distanceUnit: "metres", north: "Magnetic North 1987", scale: "", questions: [], ...more });
const planWith = (legs: Leg[] = RECT, more: Partial<FiguresOutput> = {}): SurveyDocument => {
  const record = mergeFigures(copy(legs, more), copy(legs, more), "2026-12-17T08:00:00.000Z").record;
  const doc = emptyDocument();
  return { ...doc, sheet: { ...doc.sheet, previousPlan: { ...doc.sheet.previousPlan, number: "806/1999" } }, detailsRead: { at: record.at, toPlace: [], legend: [], sources: [{ name: "old plan.jpg", sha256: "a".repeat(64), kind: "image/jpeg", pages: 1 }], figures: record } };
};

beforeEach(() => {
  calls.length = 0;
  stored.length = 0;
  state.crs = "LOCAL";
  state.version = 4;
  state.document = planWith();
});

describe("drawing a plan from an old plan's figures", () => {
  it("writes the chosen lot as a field book, imports it, and draws the lot by its own name with the record marked", async () => {
    const r = await drawFromOldPlanFiguresAction({ projectId: PROJECT, baseVersion: 4, lots: [0] });
    expect(r).toMatchObject({ status: "done", version: 5 });
    if (r.status !== "done") return;
    expect(r.message).toBe("Drawn from the old plan's figures as version 5: lot X, from an assumed starting point on local coordinates. It shows the land as the old plan records it, not as a new survey measured it.");
    expect(calls.map((c) => c.kind)).toEqual(["import", "draw"]);
    const imported = calls[0]!.input;
    expect(imported).toMatchObject({ format: "fieldbook", fileName: "Figures copied from the old plan.txt" });
    // The source that is kept says what it is, in its own words.
    expect(String(imported.content)).toContain("# Copied from an old plan (806/1999), read from old plan.jpg. The figures are the old plan's, not a new survey's.");
    expect(String(imported.content)).toContain("it gives its north as: Magnetic North 1987");
    // From the assumed start: east along 90°, south along 180°.
    const at = (id: string) => stored.find((p) => p.pointId === id)!;
    expect([at("1").e, at("1").n]).toEqual([1000, 1000]);
    expect(at("2").e).toBeCloseTo(1030, 6);
    expect(at("2").n).toBeCloseTo(1000, 6);
    expect(at("3").e).toBeCloseTo(1030, 6);
    expect(at("3").n).toBeCloseTo(980, 6);
    expect(at("4").e).toBeCloseTo(1000, 6);
    expect(at("4").n).toBeCloseTo(980, 6);
    expect(stored).toHaveLength(4);
    const drawn = calls[1]!.input.document as SurveyDocument;
    expect(drawn.lots.map((l) => l.label)).toEqual(["X"]);
    expect(drawn.lots[0]!.points).toHaveLength(4);
    // Farbaek's own drawing, waiting for the surveyor like any other.
    expect(drawn.provenance[`lot:${drawn.lots[0]!.id}`]).toEqual({ source: "auto", reviewed: false });
    expect(drawn.detailsRead!.figures!.drawn).toMatchObject({ lots: ["X"] });
    expect(calls[1]!.input.baseVersion).toBe(4);
  });

  it("converts a distance printed in links, and says so in the kept source", async () => {
    state.document = planWith([leg("1", "2", "90° 00' 00\"", "100"), leg("2", "3", "180° 00' 00\"", "100"), leg("3", "4", "270° 00' 00\"", "100"), leg("4", "1", "0° 00' 00\"", "100")], { distanceUnit: "links", lots: [{ label: "X", sup: "", extent: "", from: "table", file: "1", page: "1", part: "bottom", legs: [leg("1", "2", "90° 00' 00\"", "100"), leg("2", "3", "180° 00' 00\"", "100"), leg("3", "4", "270° 00' 00\"", "100"), leg("4", "1", "0° 00' 00\"", "100")] }] });
    const r = await drawFromOldPlanFiguresAction({ projectId: PROJECT, baseVersion: 4, lots: [0] });
    expect(r.status).toBe("done");
    expect(String(calls[0]!.input.content)).toContain("# Distances printed in links are written here in metres (1 link = 0.201168 m).");
    expect(String(calls[0]!.input.content)).toContain("# as printed: 100 links");
    expect(stored.find((p) => p.pointId === "2")!.e).toBeCloseTo(1020.1168, 6);
  });

  it("draws nothing among surveyed points, on a grid, over drawn lots, on a stale version or without figures", async () => {
    stored.push({ pointId: "9", e: 5, n: 5, z: null, code: null });
    expect(await drawFromOldPlanFiguresAction({ projectId: PROJECT, baseVersion: 4, lots: [0] })).toMatchObject({ status: "error", message: expect.stringMatching(/already has points/) });
    stored.length = 0;
    state.crs = "EPSG:5235";
    expect(await drawFromOldPlanFiguresAction({ projectId: PROJECT, baseVersion: 4, lots: [0] })).toMatchObject({ status: "error", message: expect.stringMatching(/only in a project on local coordinates/) });
    state.crs = "LOCAL";
    expect(await drawFromOldPlanFiguresAction({ projectId: PROJECT, baseVersion: 3, lots: [0] })).toMatchObject({ status: "error", message: expect.stringMatching(/newer version/) });
    state.document = { ...planWith(), lots: [{ id: "lot-1", label: "A", sup: "", note: "", points: [] }] };
    expect(await drawFromOldPlanFiguresAction({ projectId: PROJECT, baseVersion: 4, lots: [0] })).toMatchObject({ status: "error", message: expect.stringMatching(/already has lots drawn/) });
    state.document = emptyDocument();
    expect(await drawFromOldPlanFiguresAction({ projectId: PROJECT, baseVersion: 4, lots: [0] })).toMatchObject({ status: "error", message: expect.stringMatching(/keeps no bearings and distances/) });
    expect(await drawFromOldPlanFiguresAction({ projectId: "nope", baseVersion: 4, lots: [0] })).toMatchObject({ status: "error" });
    expect(await drawFromOldPlanFiguresAction({ projectId: PROJECT, baseVersion: 4, lots: [] })).toMatchObject({ status: "error" });
    expect(calls).toEqual([]);
  });

  it("refuses a lot whose figures can't be drawn yet, with why, and imports nothing", async () => {
    // A side with no bearing: the shape can't be worked out, and nothing is guessed for it.
    state.document = planWith([RECT[0]!, leg("2", "3", "", "20.00"), RECT[2]!, RECT[3]!]);
    const r = await drawFromOldPlanFiguresAction({ projectId: PROJECT, baseVersion: 4, lots: [0] });
    expect(r).toMatchObject({ status: "error", message: "A side has no bearing or distance Farbaek can read for certain." });
    // No unit said by the plan, none chosen: never assumed to be metres.
    state.document = planWith(RECT, { distanceUnit: "" });
    expect(await drawFromOldPlanFiguresAction({ projectId: PROJECT, baseVersion: 4, lots: [0] })).toMatchObject({ status: "error", message: "The unit of its distances isn't known yet." });
    expect(calls).toEqual([]);
  });
});

describe("removing the scans kept with a plan", () => {
  it("removes them and says how many, leaving the plan as it is", async () => {
    expect(await forgetKeptScansAction({ projectId: PROJECT })).toEqual({ status: "done", message: "2 scans removed. What was read from them stays on the plan." });
    state.forgotten = 0;
    expect(await forgetKeptScansAction({ projectId: PROJECT })).toEqual({ status: "done", message: "No scans were kept with this plan." });
    state.forgotten = 2;
    expect(await forgetKeptScansAction({ projectId: "nope" })).toMatchObject({ status: "error" });
    expect(calls.map((c) => c.kind)).toEqual(["forget", "forget"]);
  });
});
