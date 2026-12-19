/**
 * A plan started from an old plan alone (stage 360, ADR 0365), run as the server runs it with Claude and the database standing in:
 * nothing is sent without the say-so, no project is made unless something was read, everything read is saved unconfirmed with the
 * figures as a record, and the scans are kept only when chosen. SYNTHETIC values only.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyDocument, type SurveyDocument } from "@/core/survey/document";
import { mergeFigures, type FiguresOutput } from "@/core/survey/oldplan/figures";

const { saves, reads, reader, made, kept, audits, limits } = vi.hoisted(() => ({
  limits: { open: null as number | null, saveFails: false },
  saves: [] as Record<string, unknown>[],
  reads: { count: 0, figures: [] as unknown[], points: [] as unknown[] },
  reader: { result: null as unknown },
  made: [] as Record<string, unknown>[],
  kept: [] as Record<string, unknown>[],
  audits: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/server/workspace/context", () => ({
  loadAppContext: async () => ({ mode: "live", current: { id: "org-1" }, user: { id: "22222222-2222-4222-8222-222222222222" }, role: "owner", writes: { enabled: true, reason: "" } }),
}));
vi.mock("@/server/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: async (name: string, args: Record<string, unknown>) => (audits.push({ name, args }), { error: null }) }) }));
// Read as the person: only how many plans the workspace has open is asked of it here.
vi.mock("@/server/supabase/server", () => {
  const chain: Record<string, unknown> = {};
  for (const k of ["from", "select", "eq"]) chain[k] = () => chain;
  chain.is = async () => (limits.open === null ? { count: null, error: { message: "not asked" } } : { count: limits.open, error: null });
  return { createSupabaseServerClient: async () => chain };
});
vi.mock("@/server/workspace/supabase-writer", () => ({ createSupabaseWriteDeps: () => ({}) }));
// The workspace's own key: no daily limit is asked for. Its deps are the ones the action built, as the real one returns them.
vi.mock("@/server/ai/workspace-ai", () => ({ aiForWorkspace: async (_org: string, deps: unknown) => ({ own: true, client: {}, deps }) }));
vi.mock("@/server/survey/defaults", () => ({ loadStartingDefaults: async () => ({ codes: null, settings: null }), loadRecentPlans: async () => [], hasSurveyorDetails: async () => true }));
vi.mock("@/server/survey/read", () => ({
  loadSurveyProject: async () => ({
    project: { id: "11111111-1111-4111-8111-111111111111", crsId: "LOCAL", crsConfirmedAt: "2026-12-17T10:00:00.000Z" },
    points: [],
    sources: [],
    corrections: [],
    drawing: { readable: true, document: made[0]?.document ?? emptyDocument(), version: 1 },
    versions: [],
    approvals: [],
    exports: [],
    profiles: [],
  }),
}));
vi.mock("@/server/survey/store", async () => {
  const actual = await vi.importActual<typeof import("@/server/survey/store")>("@/server/survey/store");
  return {
    ...actual,
    surveyStore: {
      createProject: async (_a: unknown, _b: unknown, input: Record<string, unknown>) => (made.push(input), { ok: true, value: "11111111-1111-4111-8111-111111111111" }),
      keepSources: async (_a: unknown, _b: unknown, input: Record<string, unknown>) => (kept.push(input), { ok: true, value: (input.sources as unknown[]).length }),
    },
  };
});
vi.mock("@/server/survey/drafting", async () => {
  const actual = await vi.importActual<typeof import("@/server/survey/drafting")>("@/server/survey/drafting");
  return {
    ...actual,
    readSurveyPhotos: async (deps: { recordAiDraft: (i: Record<string, unknown>) => Promise<unknown> }, _source: unknown, input: { figures?: boolean; points: unknown[]; projectId: string; orgId: string; userId: string }) => {
      reads.count++;
      reads.figures.push(input.figures);
      reads.points.push(input.points.length);
      const r = reader.result as { ok: boolean };
      // As the real one does once a read is settled: one audit line, for the project it was given.
      if (r.ok) await deps.recordAiDraft({ orgId: input.orgId, actor: input.userId, projectId: input.projectId, operation: "survey_read", model: "claude-test", accepted: 2, dropped: 0, questions: 0 });
      return r;
    },
  };
});
vi.mock("./actions", () => ({
  saveSurveyDrawingAction: async (input: Record<string, unknown>) => {
    saves.push(input);
    if (limits.saveFails) return { status: "error", message: "The database didn't answer." };
    return { status: "done", message: "Saved.", version: 2 };
  },
}));

const { startFromOldPlanAction } = await import("./ai-actions");

const PROJECT = "11111111-1111-4111-8111-111111111111";
const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);
const jpeg = (name = "old plan.jpg") => new File([BYTES], name, { type: "image/jpeg" });
const form = (over: Record<string, string> = {}, files: File[] = [jpeg()]) => {
  const f = new FormData();
  f.set("consent", "yes");
  for (const [k, v] of Object.entries(over)) f.set(k, v);
  for (const file of files) f.append("photo", file);
  return f;
};
type Leg = FiguresOutput["lots"][number]["legs"][number];
const leg = (from: string, to: string, bearing: string, distance: string): Leg => ({ from, to, bearing, distance, clear: "clear" });
const RECT = [leg("1", "2", "90° 00' 00\"", "30.00"), leg("2", "3", "180° 00' 00\"", "20.00"), leg("3", "4", "270° 00' 00\"", "30.00"), leg("4", "1", "0° 00' 00\"", "20.00")];
const COPY: FiguresOutput = { lots: [{ label: "X", sup: "", extent: "0 A. 0 R. 23.72 P.", from: "table", file: "1", page: "1", part: "bottom", legs: RECT }], coordinates: [], distanceUnit: "metres", north: "", scale: "", questions: [] };
const SHA = "c".repeat(64);
/** What a read comes back as: two title details, and (unless told not) the figures of one lot. */
const readBack = (withFigures = true, details = true) => {
  const doc = emptyDocument();
  const document: SurveyDocument = {
    ...doc,
    sheet: details ? { ...doc.sheet, landName: "Sample Watta", previousPlan: { ...doc.sheet.previousPlan, number: "806/1999" } } : doc.sheet,
    provenance: details ? { "sheet.landName": { source: "ai_photo", reviewed: false }, "sheet.previousPlan.number": { source: "ai_photo", reviewed: false } } : {},
    ...(withFigures || details
      ? { detailsRead: { at: "2026-12-17T10:00:00.000Z", toPlace: [], legend: [], sources: [{ name: "old plan.jpg", sha256: SHA, kind: "image/jpeg" as const, pages: 1 }], ...(withFigures ? { figures: mergeFigures(COPY, COPY, "2026-12-17T10:00:00.000Z").record } : {}) } }
      : {}),
  };
  const accepted = details ? ["sheet.landName", "sheet.previousPlan.number"].map((key) => ({ key, label: key, value: "" })) : [];
  return { ok: true, value: { document, accepted, dropped: [], questions: [], model: "claude-test", ...(withFigures ? { figures: { reads: 2, lots: 1, sides: 4, coordinates: 0, replaces: false, dropped: [], questions: [] } } : { figures: { reads: 2, lots: 0, sides: 0, coordinates: 0, replaces: false, dropped: [], questions: [] } }) } };
};

beforeEach(() => {
  saves.length = 0;
  made.length = 0;
  kept.length = 0;
  audits.length = 0;
  reads.count = 0;
  reads.figures = [];
  reads.points = [];
  limits.open = null;
  limits.saveFails = false;
  reader.result = readBack();
});

describe("starting a plan from an old plan alone", () => {
  it("reads the details and the figures, then makes a project on local coordinates with everything saved unconfirmed", async () => {
    const r = await startFromOldPlanAction(form());
    expect(r).toEqual({ status: "done", projectId: PROJECT, message: "2 details read from the old plan and put on the new plan, each waiting for you to confirm it. The figures of 1 lot are kept for you to check, then draw from." });
    // The figures are asked for, and the read has no points to lean on.
    expect(reads).toMatchObject({ count: 1, figures: [true], points: [0] });
    expect(made).toHaveLength(1);
    // Named from what was read, on local coordinates, and by the person who has surveyor details here.
    expect(made[0]).toMatchObject({ name: "Sample Watta, from Plan 806/1999", crsId: "LOCAL", confirm: false, planType: "cadastral" });
    expect((made[0]!.document as SurveyDocument).surveyorUserId).toBe("22222222-2222-4222-8222-222222222222");
    // The project starts empty; what was read is its second version, so the history says what happened.
    expect((made[0]!.document as SurveyDocument).sheet.landName).toBe("");
    expect(saves).toHaveLength(1);
    expect(saves[0]).toMatchObject({ projectId: PROJECT, baseVersion: 1, note: "Read from an old plan: 2 details, and the printed figures of 1 lot" });
    const doc = saves[0]!.document as SurveyDocument;
    expect(doc.sheet.landName).toBe("Sample Watta");
    expect(doc.provenance["sheet.landName"]).toEqual({ source: "ai_photo", reviewed: false });
    expect(doc.detailsRead!.figures!.lots).toHaveLength(1);
    // Nothing is drawn by starting: no lot, no point.
    expect(doc.lots).toEqual([]);
    // The read's audit line names the project that now exists.
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ name: "app_survey_record_ai_draft", args: { p_project: PROJECT, p_operation: "survey_read" } });
    // Not chosen: the scans aren't kept.
    expect(kept).toEqual([]);
  });

  it("uses the surveyor's own name for the plan, and keeps the scans only when they chose that", async () => {
    reader.result = (() => {
      const r = readBack();
      // The plan's list names the scan by the hash of the bytes that were sent.
      return r;
    })();
    const r = await startFromOldPlanAction(form({ title: "  Perera   land ", keep: "yes" }));
    expect(r.status).toBe("done");
    expect(made[0]!.name).toBe("Perera land");
    // Kept only where the plan's list names the scan: this read's list names another hash, so nothing is kept for it.
    expect(kept).toEqual([]);
    const { createHash } = await import("node:crypto");
    const sha = createHash("sha256").update(BYTES).digest("hex");
    const back = readBack();
    back.value.document.detailsRead!.sources = [{ name: "old plan.jpg", sha256: sha, kind: "image/jpeg", pages: 1 }];
    reader.result = back;
    await startFromOldPlanAction(form({ keep: "yes" }));
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ projectId: PROJECT, sources: [{ name: "old plan.jpg", mime: "image/jpeg", sha256: sha }] });
  });

  it("makes no project without the say-so, for what isn't a scan, when the read fails, or when nothing was read", async () => {
    expect(await startFromOldPlanAction(form({ consent: "" }))).toMatchObject({ status: "error" });
    expect(await startFromOldPlanAction(form({}, [new File(["GIF89a"], "plan.gif", { type: "image/gif" })]))).toMatchObject({ status: "error" });
    expect(await startFromOldPlanAction(form({}, []))).toMatchObject({ status: "error" });
    expect(reads.count).toBe(0);
    reader.result = { ok: false, code: "AI_BUSY", message: "The AI provider is busy, so it wasn't counted. Try again in a minute." };
    expect(await startFromOldPlanAction(form())).toEqual({ status: "error", message: "The AI provider is busy, so it wasn't counted. Try again in a minute. No plan was started." });
    // Nothing was spent on a read that failed, so nothing is recorded for it.
    expect(audits).toEqual([]);
    reader.result = readBack(false, false);
    expect(await startFromOldPlanAction(form())).toMatchObject({ status: "error", message: expect.stringMatching(/^Nothing on these scans could be read into a plan, so no plan was started\./) });
    expect(made).toEqual([]);
    expect(saves).toEqual([]);
  });

  it("starts a plan from the details alone when the old plan prints no figures, and says there is nothing to draw from", async () => {
    reader.result = readBack(false, true);
    const r = await startFromOldPlanAction(form());
    expect(r).toMatchObject({ status: "done", message: "2 details read from the old plan and put on the new plan, each waiting for you to confirm it. No bearings or distances were found printed on it, so there is nothing to draw from yet." });
    expect(saves[0]!.note).toBe("Read from an old plan: 2 details");
  });
});

describe("what a start leaves behind when it doesn't end in a plan", () => {
  it("asks how many plans the workspace has before anything is sent for reading", async () => {
    limits.open = 200;
    expect(await startFromOldPlanAction(form())).toEqual({ status: "error", message: "This workspace has 200 survey plans, the most it holds. Archive one you no longer need, then start again. Nothing was sent for reading." });
    expect(reads.count).toBe(0);
    limits.open = 199;
    expect(await startFromOldPlanAction(form())).toMatchObject({ status: "done" });
  });

  it("puts a read that started no plan on the workspace's record, with no project to name", async () => {
    reader.result = readBack(false, false);
    await startFromOldPlanAction(form());
    expect(audits).toEqual([{ name: "app_survey_record_read_unfiled", args: { p_org: "org-1", p_actor: "22222222-2222-4222-8222-222222222222", p_model: "claude-test", p_accepted: 2, p_dropped: 0, p_questions: 0 } }]);
    expect(made).toEqual([]);
  });

  it("doesn't record the coordinate system as confirmed by a person who was never asked", async () => {
    await startFromOldPlanAction(form());
    expect(made[0]).toMatchObject({ crsId: "LOCAL", confirm: false });
  });

  it("keeps no scan when what was read couldn't be saved, and says which plan was started", async () => {
    const { createHash } = await import("node:crypto");
    const back = readBack();
    back.value.document.detailsRead!.sources = [{ name: "old plan.jpg", sha256: createHash("sha256").update(BYTES).digest("hex"), kind: "image/jpeg", pages: 1 }];
    reader.result = back;
    limits.saveFails = true;
    const r = await startFromOldPlanAction(form({ keep: "yes" }));
    expect(r).toEqual({ status: "error", projectId: PROJECT, message: "The plan was started, but what was read couldn't be saved on it: The database didn't answer. Open it and read the old plan again from its Draft step. No scan was kept." });
    expect(kept).toEqual([]);
  });
});
