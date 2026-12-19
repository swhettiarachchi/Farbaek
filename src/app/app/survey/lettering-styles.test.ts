/**
 * Saved lettering styles and the lettering taken from an old plan (stages 371 and 373), run as the server runs them with the database and
 * the model standing in: who a style belongs to is kept from the saved row, one style at a time starts a surveyor's plans, and no picture
 * leaves without the say-so on that request. SYNTHETIC values only.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SurveyDocument } from "@/core/survey/document";
import { LETTERING_PRESETS } from "@/core/survey/lettering/presets";

interface Row {
  id: string;
  name: string;
  version: number;
  body: { kind?: string; styles: unknown; about: string; usedBy: string[] };
  updated_at: string;
  archived_at: string | null;
}
const { s } = vi.hoisted(() => ({ s: { rows: [] as Row[], role: "owner", mode: "live", created: [] as Record<string, unknown>[], asked: [] as unknown[], fails: new Set<string>(), project: true } }));
const ME = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const ORG = "44444444-4444-4444-8444-444444444444";
const PROJECT = "11111111-1111-4111-8111-111111111111";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
vi.mock("@/server/workspace/context", () => ({
  loadAppContext: async () => ({ mode: s.mode, current: { id: ORG }, user: { id: ME }, role: s.role, writes: { enabled: true, reason: "" } }),
}));
vi.mock("@/server/supabase/admin", () => ({ createSupabaseAdminClient: () => ({}) }));
vi.mock("@/server/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    from: () => {
      const seen = { kind: undefined as string | null | undefined };
      const q = {
        select: () => q,
        eq: (col: string, v: string) => ((seen.kind = col === "body->>kind" ? v : seen.kind), q),
        is: (col: string, v: null) => ((seen.kind = col === "body->>kind" ? v : seen.kind), q),
        order: () => q,
        limit: async () => ({ data: s.rows.filter((r) => r.archived_at === null && (r.body.kind ?? null) === (seen.kind ?? null)).sort((a, b) => b.updated_at.localeCompare(a.updated_at)), error: null }),
      };
      return q;
    },
  }),
}));
vi.mock("@/server/workspace/supabase-writer", () => ({ createSupabaseWriteDeps: () => ({}) }));
vi.mock("@/server/ai/workspace-ai", () => ({ aiForWorkspace: async () => ({ own: true, client: {}, deps: {} }) }));
vi.mock("@/server/survey/read", () => ({ loadSurveyProject: async () => (s.project ? { project: { id: PROJECT } } : null), loadSurveyDrawing: async () => null }));
vi.mock("@/server/survey/drafting", async () => {
  const actual = await vi.importActual<typeof import("@/server/survey/drafting")>("@/server/survey/drafting");
  return { ...actual, findLettering: async (_d: unknown, _s: unknown, input: unknown) => (s.asked.push(input), { ok: true, value: { turn: 0, frame: null, lines: [] } }) };
});
vi.mock("@/server/survey/store", async () => {
  const actual = await vi.importActual<typeof import("@/server/survey/store")>("@/server/survey/store");
  let tick = 0;
  const at = () => `2026-12-19T10:00:${String(++tick).padStart(2, "0")}.000Z`;
  return {
    ...actual,
    surveyStore: {
      createProject: async (_a: unknown, _b: unknown, input: Record<string, unknown>) => (s.created.push(input), { ok: true, value: PROJECT }),
      saveOfficeProfile: async (_a: unknown, _b: unknown, i: { profileId: string | null; baseVersion: number | null; name: string; body: Row["body"] }) => {
        if (s.fails.has(i.profileId ?? "new")) return { ok: false, code: "DATABASE", message: "Not now." };
        const was = s.rows.find((r) => r.id === i.profileId);
        if (was && was.version !== i.baseVersion) return { ok: false, code: "VERSION_CONFLICT", message: "" };
        const row: Row = { id: was?.id ?? `5555555${s.rows.length}-5555-4555-8555-555555555555`, name: i.name, version: (was?.version ?? 0) + 1, body: i.body, updated_at: at(), archived_at: null };
        s.rows = [...s.rows.filter((r) => r !== was), row];
        return { ok: true, value: { id: row.id, version: row.version } };
      },
      archiveOfficeProfile: async (_a: unknown, _b: unknown, id: string) => {
        s.rows = s.rows.map((r) => (r.id === id ? { ...r, archived_at: at() } : r));
        return { ok: true, value: null };
      },
    },
  };
});

const { archiveLetteringAction, chooseLetteringAction, createSurveyProjectAction, saveLetteringAction } = await import("./actions");
const { findLetteringAction } = await import("./ai-actions");

const cad = LETTERING_PRESETS.find((p) => p.id === "preset:cad")!.styles;
const save = (over: Partial<Parameters<typeof saveLetteringAction>[0]> = {}) => saveLetteringAction({ profileId: null, baseVersion: null, name: "Boundary plans", styles: cad, ...over });
const row = (name: string) => s.rows.find((r) => r.name === name)!;
const newPlan = async () => {
  const f = new FormData();
  f.set("name", "Made up");
  f.set("crs", "LOCAL");
  f.set("confirm", "yes");
  await createSurveyProjectAction({ status: "idle" }, f).catch((e: Error) => expect(e.message).toMatch(/^REDIRECT/));
  return s.created.at(-1)!.document as SurveyDocument;
};

beforeEach(() => {
  Object.assign(s, { rows: [], role: "owner", mode: "live", created: [], asked: [], fails: new Set<string>(), project: true });
});

describe("saved lettering styles", () => {
  it("keeps a style for the workspace, several to a surveyor, each a new version when it's saved again", async () => {
    const a = await save({ about: "From an old plan" });
    expect(a).toMatchObject({ status: "done", message: "Boundary plans is saved. Use it on any plan from this list.", profiles: [{ name: "Boundary plans", version: 1, usedBy: [], about: "From an old plan" }] });
    await save({ name: "Road plans" });
    const again = await save({ profileId: row("Boundary plans").id, baseVersion: 1, styles: { ...cad, roles: { ...cad.roles, title: { wide: 0.8 } } } });
    expect(again).toMatchObject({ status: "done", message: "Boundary plans is saved, as version 2." });
    if (again.status !== "done") throw new Error("not saved");
    expect(again.profiles.map((p) => p.name).sort()).toEqual(["Boundary plans", "Road plans"]);
    expect(again.profiles.find((p) => p.name === "Boundary plans")).toMatchObject({ about: "From an old plan", styles: { roles: { title: { wide: 0.8 } } } });
  });

  it("starts the surveyor's new plans with the one they chose, and only theirs", async () => {
    await save({ mine: true });
    expect((await newPlan()).lettering).toMatchObject({ from: { name: "Boundary plans" }, base: cad.base });
    await save({ name: "Road plans" });
    const chosen = await chooseLetteringAction({ profileId: row("Road plans").id });
    expect(chosen).toMatchObject({ status: "done", message: "Your new plans start with Road plans." });
    expect(row("Boundary plans").body.usedBy).toEqual([]);
    expect(row("Road plans").body.usedBy).toEqual([ME]);
    expect((await newPlan()).lettering?.from?.name).toBe("Road plans");
    expect(await chooseLetteringAction({ profileId: null })).toMatchObject({ status: "done", message: "Your new plans start with the sheet's own lettering." });
    expect((await newPlan()).lettering).toBeUndefined();
  });

  it("leaves another surveyor's choice alone, and never takes a name the browser sends", async () => {
    await save();
    s.rows[0]!.body = { ...s.rows[0]!.body, usedBy: [OTHER] };
    await save({ profileId: s.rows[0]!.id, baseVersion: 1, usedBy: [ME], mine: false } as never);
    expect(s.rows[0]!.body.usedBy).toEqual([OTHER]);
    await chooseLetteringAction({ profileId: s.rows[0]!.id });
    expect(s.rows[0]!.body.usedBy).toEqual([OTHER, ME]);
    await chooseLetteringAction({ profileId: null });
    expect(s.rows[0]!.body.usedBy).toEqual([OTHER]);
  });

  it("says when the choice couldn't be cleared, instead of saying it was", async () => {
    await save({ mine: true });
    s.fails.add(s.rows[0]!.id);
    expect(await chooseLetteringAction({ profileId: null })).toMatchObject({ status: "error", message: expect.stringMatching(/still start with the same style/) });
  });

  it("archives one without touching plans, and refuses what isn't here, isn't named or has changed", async () => {
    await save();
    const id = s.rows[0]!.id;
    expect(await save({ name: "  " })).toMatchObject({ status: "error", message: expect.stringMatching(/Give the style a name/) });
    expect(await save({ styles: {} })).toMatchObject({ status: "error", message: expect.stringMatching(/no lettering of its own to save/) });
    expect(await save({ styles: { base: { scale: 50 } } as never })).toMatchObject({ status: "error", message: expect.stringMatching(/can't be saved as it is/) });
    expect(await save({ profileId: id, baseVersion: 9 })).toMatchObject({ status: "error", message: expect.stringMatching(/Someone saved this style/) });
    expect(await archiveLetteringAction({ profileId: id })).toMatchObject({ status: "done", profiles: [] });
    expect(await archiveLetteringAction({ profileId: id })).toMatchObject({ status: "error" });
    expect(await chooseLetteringAction({ profileId: id })).toMatchObject({ status: "error" });
  });

  it("saves nothing for a viewer or the sample workspace", async () => {
    s.role = "viewer";
    expect((await save()).status).toBe("error");
    s.role = "owner";
    s.mode = "demo";
    expect((await save()).status).toBe("error");
    expect(s.rows).toEqual([]);
  });
});

describe("the lettering of an old plan", () => {
  const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70])], "old plan.jpg", { type: "image/jpeg" });
  const form = (consent: string | null, files = [jpeg()]) => {
    const f = new FormData();
    f.set("projectId", PROJECT);
    if (consent !== null) f.set("consent", consent);
    for (const x of files) f.append("photo", x);
    return f;
  };
  it("sends nothing without the say-so on that request", async () => {
    for (const consent of [null, "", "no", "true", "YES"]) expect(await findLetteringAction(form(consent))).toMatchObject({ status: "error", message: expect.stringMatching(/only when you agree to send/) });
    expect(s.asked).toEqual([]);
  });
  it("sends one picture, with nothing of the plan, for a project this person can open", async () => {
    expect(await findLetteringAction(form("yes"))).toMatchObject({ status: "done", found: { turn: 0 } });
    expect(s.asked).toHaveLength(1);
    expect(Object.keys(s.asked[0] as object).sort()).toEqual(["image", "orgId", "projectId", "userId"]);
    expect(await findLetteringAction(form("yes", [jpeg(), jpeg()]))).toMatchObject({ status: "error" });
    expect(await findLetteringAction(form("yes", []))).toMatchObject({ status: "error" });
    s.project = false;
    expect(await findLetteringAction(form("yes"))).toMatchObject({ status: "error" });
    expect(s.asked).toHaveLength(1);
  });
});
