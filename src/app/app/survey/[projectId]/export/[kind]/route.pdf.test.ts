/**
 * The export route's PDF (stage 362, ADR 0370), end to end: how it is sent to be printed or kept, that a second ask doesn't draw the
 * sheet again, that a kept file is never given for another workspace, version, kind or state of the plan, when an export is written
 * to the project's record, and what a refusal says to a program and to a person. The plan is the Sample project's: SYNTHETIC data.
 * A project "in a workspace" here is that same sample plan handed over by a stand-in for the database.
 */
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ loadAppContext: vi.fn(), loadSurveyProject: vi.fn(), recordExport: vi.fn(), admin: vi.fn(), renderPdf: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/server/workspace/context", () => ({ loadAppContext: mocks.loadAppContext }));
vi.mock("@/server/supabase/server", () => ({ createSupabaseServerClient: async () => ({}) }));
vi.mock("@/server/supabase/admin", () => ({ createSupabaseAdminClient: mocks.admin }));
vi.mock("@/server/survey/read", async (original) => ({ ...(await original<typeof import("@/server/survey/read")>()), loadSurveyProject: mocks.loadSurveyProject }));
vi.mock("@/server/survey/store", async (original) => {
  const real = await original<typeof import("@/server/survey/store")>();
  return { ...real, surveyStore: { ...real.surveyStore, recordExport: mocks.recordExport } };
});
// The real writer, counted: a file given from memory never reaches it.
vi.mock("@/server/survey/pdf", async (original) => {
  const real = await original<typeof import("@/server/survey/pdf")>();
  mocks.renderPdf.mockImplementation(real.renderPdf);
  return { ...real, renderPdf: mocks.renderPdf };
});

import { approvalHash } from "@/core/survey/view";
import { clearExportCache, exportCacheSize } from "@/server/survey/export-cache";
import type { SurveyProjectData } from "@/server/survey/read";
import { sampleProject } from "@/server/survey/sample";
import { GET } from "./route";

const SITE = "https://farbaek.test";
const get = (projectId: string, kind: string, query = "", headers: Record<string, string> = {}) =>
  GET(new Request(`${SITE}/app/survey/${projectId}/export/${kind}${query}`, { headers }), { params: Promise.resolve({ projectId, kind }) });
const sample = (kind: string, query = "", headers: Record<string, string> = {}) => get("sample", kind, query, headers);
const bytes = async (r: Response) => Buffer.from(await r.arrayBuffer());
const BROWSER = { accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" };

/** A project in a workspace: the sample plan under another id, as the database would hand it over. */
function project(change: (p: SurveyProjectData) => void = () => {}): SurveyProjectData {
  const s = sampleProject();
  const p: SurveyProjectData = { ...s, project: { ...s.project, id: "p-1", name: "Plan of the test land" } };
  change(p);
  return p;
}
const live = (orgId = "o1", more: Record<string, unknown> = {}) => ({ mode: "live", user: { id: "u1", email: "ada@example.com" }, current: { id: orgId, suspension: null, ...more } });

beforeEach(() => {
  clearExportCache();
  for (const m of [mocks.loadAppContext, mocks.loadSurveyProject, mocks.recordExport, mocks.admin]) m.mockReset();
  mocks.renderPdf.mockClear();
  mocks.loadAppContext.mockResolvedValue({ mode: "demo", user: { id: "u1", email: "ada@example.com" }, current: { id: "o1" } });
  mocks.admin.mockReturnValue({});
  mocks.recordExport.mockResolvedValue({ ok: true, value: "00000000-0000-4000-8000-000000000000" });
});

describe("GET /app/survey/<project>/export/pdf: how the PDF is sent", () => {
  it("is shown in place when asked to be, and may then be framed by the app itself and nobody else", async () => {
    const r = await sample("pdf", "?version=1&inline=1");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(r.headers.get("content-disposition")).toMatch(/^inline; filename="[A-Za-z0-9-]+-v1-draft\.pdf"$/);
    expect(r.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
    expect(r.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(r.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toBe("private, no-store");
    const body = await bytes(r);
    expect(body.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(r.headers.get("x-farbaek-sha256")).toBe(createHash("sha256").update(body).digest("hex"));
    expect(Number(r.headers.get("content-length"))).toBe(body.length);
  }, 60_000);

  it("is a download otherwise, named as a draft until it's approved, and may be framed by nobody", async () => {
    const r = await sample("pdf", "?version=1");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="[A-Za-z0-9-]+-v1-draft\.pdf"$/);
    expect(r.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("cross-origin-resource-policy")).toBeNull();
  }, 60_000);

  it("is framed only when asked once and plainly", async () => {
    for (const query of ["?inline=0", "?inline=true", "?inline=1&inline=1", "?inline=1&inline=0", "?inline=0&inline=1"]) {
      const r = await sample("pdf", query);
      expect(r.headers.get("content-security-policy"), query).toBe("frame-ancestors 'none'");
      expect(r.headers.get("x-frame-options"), query).toBe("DENY");
    }
  }, 60_000);

  it("lets no other file be framed, shown in place or not", async () => {
    for (const kind of ["report", "dxf", "csv", "lots", "geojson"]) {
      const r = await sample(kind, "?inline=1");
      expect(r.status, kind).toBe(200);
      expect(r.headers.get("content-security-policy"), kind).toBe("frame-ancestors 'none'");
      expect(r.headers.get("x-frame-options"), kind).toBe("DENY");
    }
    const svg = await sample("svg", "?inline=1");
    expect(svg.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(svg.headers.get("x-frame-options")).toBe("DENY");
  }, 60_000);

  it("answers a HEAD ask as it would the GET, so the app can see what it would frame", async () => {
    const r = await GET(new Request(`${SITE}/app/survey/sample/export/pdf?version=1&inline=1`, { method: "HEAD", headers: { accept: "application/pdf" } }), { params: Promise.resolve({ projectId: "sample", kind: "pdf" }) });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
    // And the frame's own ask, straight after, is given the file that ask made.
    await sample("pdf", "?version=1&inline=1", BROWSER);
    expect(mocks.renderPdf).toHaveBeenCalledTimes(1);
  }, 60_000);
});

describe("a file made once", () => {
  it("is given again without drawing the sheet again: to print, then to keep", async () => {
    const first = await sample("pdf", "?version=1&inline=1");
    const again = await sample("pdf", "?version=1&inline=1");
    const kept = await sample("pdf", "?version=1");
    expect(mocks.renderPdf).toHaveBeenCalledTimes(1);
    const a = await bytes(first);
    expect((await bytes(again)).equals(a)).toBe(true);
    expect((await bytes(kept)).equals(a)).toBe(true);
    expect(kept.headers.get("x-farbaek-sha256")).toBe(first.headers.get("x-farbaek-sha256"));
    // How it's sent is decided afresh each time, never kept with the file.
    expect(kept.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(kept.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(exportCacheSize().files).toBe(1);
  }, 60_000);

  it("is drawn once when two ask at the same moment", async () => {
    const [a, b] = await Promise.all([sample("pdf", "?inline=1"), sample("pdf")]);
    expect(mocks.renderPdf).toHaveBeenCalledTimes(1);
    expect(a.headers.get("x-farbaek-sha256")).toBe(b.headers.get("x-farbaek-sha256"));
  }, 60_000);

  it("is the same file when it has to be made again", async () => {
    const first = (await sample("pdf")).headers.get("x-farbaek-sha256");
    clearExportCache();
    expect((await sample("pdf")).headers.get("x-farbaek-sha256")).toBe(first);
    expect(mocks.renderPdf).toHaveBeenCalledTimes(2);
  }, 60_000);

  it("is never another kind's file", async () => {
    const pdf = await sample("pdf");
    const dxf = await sample("dxf");
    const svg = await sample("svg");
    expect(dxf.headers.get("content-type")).toBe("application/dxf");
    expect(svg.headers.get("content-type")).toBe("image/svg+xml; charset=utf-8");
    expect(new Set([pdf, dxf, svg].map((r) => r.headers.get("x-farbaek-sha256"))).size).toBe(3);
    expect((await sample("svg", "?page=2")).headers.get("x-farbaek-sha256")).not.toBe(svg.headers.get("x-farbaek-sha256"));
    // The report says when it was made, so it is made each time.
    await sample("report");
    await sample("report");
    expect(mocks.renderPdf).toHaveBeenCalledTimes(3);
  }, 60_000);

  it("is never another version's, another project's or another workspace's", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(project());
    const v1 = await get("p-1", "pdf", "?version=1");
    expect(v1.status).toBe(200);
    expect(mocks.renderPdf).toHaveBeenCalledTimes(1);

    // The same plan saved again as version 2.
    mocks.loadSurveyProject.mockResolvedValue(project((p) => void (p.drawing = { ...p.drawing, version: 2 })));
    const v2 = await get("p-1", "pdf", "?version=2");
    expect(mocks.renderPdf).toHaveBeenCalledTimes(2);
    expect(v2.headers.get("content-disposition")).toContain("-v2-draft.pdf");

    // The same plan in another project.
    mocks.loadSurveyProject.mockResolvedValue(project((p) => void (p.project = { ...p.project, id: "p-2" })));
    await get("p-2", "pdf", "?version=1");
    expect(mocks.renderPdf).toHaveBeenCalledTimes(3);

    // The very same rows, read by someone in another workspace: never the first workspace's file.
    mocks.loadAppContext.mockResolvedValue(live("o2"));
    mocks.loadSurveyProject.mockResolvedValue(project());
    await get("p-1", "pdf", "?version=1");
    expect(mocks.renderPdf).toHaveBeenCalledTimes(4);

    // And back in the first, the first file is still there.
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    const back = await get("p-1", "pdf", "?version=1");
    expect(mocks.renderPdf).toHaveBeenCalledTimes(4);
    expect(back.headers.get("x-farbaek-sha256")).toBe(v1.headers.get("x-farbaek-sha256"));
  }, 120_000);

  it("is looked for only after the project was read as the person asking", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(project());
    expect((await get("p-1", "pdf")).status).toBe(200);
    // The database no longer gives them the project: nothing kept is sent.
    mocks.loadSurveyProject.mockResolvedValue(null);
    const gone = await get("p-1", "pdf");
    expect(gone.status).toBe(404);
    expect(await gone.text()).toBe("There's no such survey project, or it isn't in this workspace.");
    // Signed out of every workspace: the same.
    mocks.loadAppContext.mockResolvedValue(null);
    expect((await get("p-1", "pdf")).status).toBe(404);
    expect(mocks.loadSurveyProject).toHaveBeenLastCalledWith({}, "o1", "p-1", undefined);
  }, 60_000);

  it("is made afresh when anything it's drawn from changes without a new version", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    const changes: [string, (p: SurveyProjectData) => void][] = [
      ["a point corrected", (p) => void (p.points = p.points.map((x, i) => (i === 0 ? { ...x, e: x.e + 0.01 } : x)))],
      ["the coordinate system's confirmation withdrawn", (p) => void (p.project = { ...p.project, crsConfirmedAt: null })],
      ["the project renamed", (p) => void (p.project = { ...p.project, name: "Another name" })],
      [
        "the surveyor's details changed",
        (p) => {
          p.drawing = { ...p.drawing, document: { ...p.drawing.document, surveyorUserId: "u1" } };
          p.profiles = [{ user_id: "u1", full_name: "A. Surveyor", designation: "Licensed Surveyor", registration: "LS 1", address: "1 Sample Road", contact: "0110000000", updated_at: "2026-11-15T00:00:00.000Z" }];
        },
      ],
    ];
    mocks.loadSurveyProject.mockResolvedValue(project());
    const seen = new Set([(await get("p-1", "pdf")).headers.get("x-farbaek-sha256")]);
    let made = 1;
    for (const [what, change] of changes) {
      mocks.loadSurveyProject.mockResolvedValue(project(change));
      const r = await get("p-1", "pdf");
      expect(r.status, what).toBe(200);
      expect(mocks.renderPdf, what).toHaveBeenCalledTimes(++made);
      seen.add(r.headers.get("x-farbaek-sha256"));
    }
    // The plan as it first was is still kept, and still the first file.
    mocks.loadSurveyProject.mockResolvedValue(project());
    await get("p-1", "pdf");
    expect(mocks.renderPdf).toHaveBeenCalledTimes(made);
  }, 120_000);

  it("is a new file, no longer a draft, once the version is approved", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(project());
    const draft = await get("p-1", "pdf");
    expect(draft.headers.get("content-disposition")).toContain("-v1-draft.pdf");
    const base = project();
    const content_sha256 = await approvalHash({ document: base.drawing.document, crsId: base.project.crsId, points: base.points });
    const approved = project((p) => void (p.approvals = [{ drawing_version: 1, approved_by: "u1", approved_at: "2026-12-02T09:00:00.000000+00:00", content_sha256, surveyor: { name: "A. Surveyor" }, withdrawn_at: null } as SurveyProjectData["approvals"][number]]));
    mocks.loadSurveyProject.mockResolvedValue(approved);
    const r = await get("p-1", "pdf");
    expect(r.status).toBe(200);
    expect(mocks.renderPdf).toHaveBeenCalledTimes(2);
    expect(r.headers.get("content-disposition")).toMatch(/-v1\.pdf"$/);
    expect(r.headers.get("x-farbaek-sha256")).not.toBe(draft.headers.get("x-farbaek-sha256"));
  }, 60_000);
});

describe("the project's record of its exports", () => {
  const recorded = (sha256: string, created_at = "2026-12-01T10:00:00.000000+00:00") => ({ kind: "pdf", drawing_version: 1, sha256, size_bytes: 1, created_by: "u1", created_at, options: {} });

  it("gains a row the first time a file is made, and none when the same file is opened again", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(project());
    const first = await get("p-1", "pdf", "?inline=1");
    const sha = first.headers.get("x-farbaek-sha256")!;
    expect(mocks.recordExport).toHaveBeenCalledTimes(1);
    expect(mocks.recordExport).toHaveBeenCalledWith({}, { orgId: "o1", userId: "u1" }, expect.objectContaining({ projectId: "p-1", version: 1, kind: "pdf", sha256: sha, size: Number(first.headers.get("content-length")) }));

    // From then on the project's own rows say it was made.
    mocks.loadSurveyProject.mockResolvedValue(project((p) => void (p.exports = [recorded(sha)])));
    for (const query of ["?inline=1", "", "?inline=1"]) expect((await get("p-1", "pdf", query)).status).toBe(200);
    expect(mocks.recordExport).toHaveBeenCalledTimes(1);
    expect(mocks.renderPdf).toHaveBeenCalledTimes(1);

    // After a restart the file is made again, is the same file, and is still not written twice.
    clearExportCache();
    expect((await get("p-1", "pdf")).headers.get("x-farbaek-sha256")).toBe(sha);
    expect(mocks.renderPdf).toHaveBeenCalledTimes(2);
    expect(mocks.recordExport).toHaveBeenCalledTimes(1);
  }, 60_000);

  it("gains a row for a kept file the rows no longer show", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(project());
    await get("p-1", "pdf");
    // The row has dropped out of the last fifty the project reads: the file is given from memory, and written down again.
    await get("p-1", "pdf");
    expect(mocks.renderPdf).toHaveBeenCalledTimes(1);
    expect(mocks.recordExport).toHaveBeenCalledTimes(2);
  }, 60_000);

  it("isn't sent when it can't be recorded, kept or not", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(project());
    mocks.recordExport.mockResolvedValue({ ok: false, code: "UNKNOWN", message: "That didn't work, and nothing was changed. Try again in a moment." });
    const failed = await get("p-1", "pdf");
    expect(failed.status).toBe(500);
    expect(failed.headers.get("x-farbaek-sha256")).toBeNull();
    expect(await failed.text()).toBe("That didn't work, and nothing was changed. Try again in a moment.");
    // The file was made and is kept, and still isn't sent until it's recorded.
    expect((await get("p-1", "pdf")).status).toBe(500);
    expect(mocks.renderPdf).toHaveBeenCalledTimes(1);
    mocks.admin.mockReturnValue(null);
    expect((await get("p-1", "pdf")).status).toBe(503);
    mocks.admin.mockReturnValue({});
    mocks.recordExport.mockResolvedValue({ ok: false, code: "FORBIDDEN", message: "Only owners, admins and members of this workspace can change survey projects." });
    expect((await get("p-1", "pdf")).status).toBe(403);
  }, 60_000);

  it("is closed to a paused workspace and an archived project even for a file already made and recorded", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(project());
    const sha = (await get("p-1", "pdf")).headers.get("x-farbaek-sha256")!;
    const withRow = (change: (p: SurveyProjectData) => void = () => {}) => project((p) => (void (p.exports = [recorded(sha)]), change(p)));
    mocks.loadSurveyProject.mockResolvedValue(withRow());
    expect((await get("p-1", "pdf")).status).toBe(200);

    mocks.loadAppContext.mockResolvedValue(live("o1", { suspension: { at: "2026-12-03T00:00:00Z", notice: "Unpaid." } }));
    const paused = await get("p-1", "pdf");
    expect(paused.status).toBe(403);
    expect(await paused.text()).toBe("Farbaek has paused this workspace, so its survey projects can't change right now.");

    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(withRow((p) => void (p.project = { ...p.project, archivedAt: "2026-12-03T00:00:00Z" })));
    const archived = await get("p-1", "pdf");
    expect(archived.status).toBe(404);
    expect(archived.headers.get("x-farbaek-sha256")).toBeNull();
    expect(mocks.recordExport).toHaveBeenCalledTimes(1);
  }, 60_000);

  it("never has a row for the Sample", async () => {
    await sample("pdf");
    await sample("dxf");
    expect(mocks.recordExport).not.toHaveBeenCalled();
    expect(mocks.admin).not.toHaveBeenCalled();
  }, 60_000);
});

describe("a copy of a plan that isn't finished", () => {
  /** The sample plan with one lot's label taken off: drawn whole, with a check that keeps it from being finished. */
  const open = () => project((p) => void (p.drawing = { ...p.drawing, document: { ...p.drawing.document, lots: p.drawing.document.lots.map((l, i) => (i === 0 ? { ...l, label: "" } : l)) } }));
  const pages = () => mocks.renderPdf.mock.calls.at(-1)![0] as { items: { kind: string; text?: string; color?: string }[] }[];

  it("is made at once when asked for, with the mark on every page, named and recorded for what it is", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(open());
    const r = await get("p-1", "pdf", "?version=1&inline=1&unfinished=1");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toMatch(/^inline; filename="[A-Za-z0-9-]+-v1-not-finished\.pdf"$/);
    expect(r.headers.get("content-security-policy")).toBe("frame-ancestors 'self'");
    expect((await bytes(r)).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pages().length).toBeGreaterThan(1);
    for (const p of pages()) {
      expect(p.items[0]).toMatchObject({ kind: "text", text: "NOT FINISHED", color: "wash" });
      expect(p.items[1]).toMatchObject({ kind: "text", color: "red" });
      expect(p.items[1]!.text).toMatch(/^NOT FINISHED: \d+ checks? (?:is|are) still open in Farbaek\./);
    }
    const meta = mocks.renderPdf.mock.calls.at(-1)![1] as { title: string; subject: string };
    expect(meta.title).toContain("not finished");
    expect(meta.subject).toMatch(/^Not finished: /);
    const recorded = mocks.recordExport.mock.calls[0]![2] as { kind: string; options: Record<string, unknown> };
    expect(recorded.kind).toBe("pdf");
    expect(recorded.options).toMatchObject({ content: "unfinished", checks: expect.arrayContaining(["LOT_LABEL_MISSING"]) });
  }, 60_000);

  it("is a file of its own: never the one kept for the plan once it's finished", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(open());
    const marked = await get("p-1", "pdf", "?version=1&unfinished=1");
    expect(marked.headers.get("content-disposition")).toMatch(/^attachment; filename="[A-Za-z0-9-]+-v1-not-finished\.pdf"$/);
    mocks.loadSurveyProject.mockResolvedValue(project());
    const clean = await get("p-1", "pdf", "?version=1");
    expect(clean.headers.get("x-farbaek-sha256")).not.toBe(marked.headers.get("x-farbaek-sha256"));
    expect(pages()[0]!.items.some((i) => i.text === "NOT FINISHED")).toBe(false);
  }, 60_000);

  it("is never made without being asked for once and plainly", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(open());
    for (const query of ["", "?unfinished=0", "?unfinished=true", "?unfinished=1&unfinished=1", "?inline=1"]) expect((await get("p-1", "pdf", query)).status, query).toBe(409);
    expect(mocks.renderPdf).not.toHaveBeenCalled();
    // The page a person gets there offers it.
    expect(await (await get("p-1", "pdf", "?version=1", BROWSER)).text()).toContain('<a href="/app/survey/p-1/export/pdf?version=1&amp;inline=1&amp;unfinished=1">');
  }, 60_000);

  it("gives a finished plan as it is, mark or no mark asked for", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(project());
    const r = await get("p-1", "pdf", "?version=1&unfinished=1");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toContain("-v1-draft.pdf");
    expect(pages().some((p) => p.items.some((i) => (i.text ?? "").startsWith("NOT FINISHED")))).toBe(false);
    expect((mocks.recordExport.mock.calls[0]![2] as { options: Record<string, unknown> }).options).not.toHaveProperty("content");
  }, 60_000);

  it("is the PDF only: a drawing file still waits for the checks", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(open());
    for (const kind of ["dxf", "svg"]) expect((await get("p-1", kind, "?version=1&unfinished=1")).status, kind).toBe(409);
  }, 60_000);

  it("isn't made of a version whose settings can't be read: what it would print isn't the plan", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    const p = open();
    mocks.loadSurveyProject.mockResolvedValue({ ...p, drawing: { ...p.drawing, readable: false } });
    const r = await get("p-1", "pdf", "?version=1&unfinished=1", BROWSER);
    expect(r.status).toBe(409);
    expect(await r.text()).not.toContain("unfinished=1");
  }, 60_000);

  it("never says approved and not finished together, on a version approved before this check held approval", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    const p = open();
    const content_sha256 = await approvalHash({ document: p.drawing.document, crsId: p.project.crsId, points: p.points });
    mocks.loadSurveyProject.mockResolvedValue({ ...p, approvals: [{ drawing_version: 1, approved_by: "u1", approved_at: "2026-12-02T09:00:00.000000+00:00", content_sha256, surveyor: { name: "A. Surveyor" }, withdrawn_at: null } as SurveyProjectData["approvals"][number]] });
    const r = await get("p-1", "pdf", "?version=1&unfinished=1");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toContain("-not-finished.pdf");
    const words = pages().flatMap((x) => x.items.map((i) => i.text ?? "")).join(" ");
    expect(words).toContain("NOT FINISHED");
    expect(words).toContain("DRAFT. Not certified");
    expect(words).not.toContain("approved by the surveyor");
  }, 60_000);

  it("isn't made of a plan with nothing on it", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(project((p) => ((p.points = []), void (p.drawing = { ...p.drawing, document: { ...p.drawing.document, lots: [], adjoining: [] } }))));
    const r = await get("p-1", "pdf", "?version=1&unfinished=1", BROWSER);
    expect(r.status).toBe(409);
    expect(await r.text()).not.toContain("unfinished=1");
  }, 60_000);
});

describe("a refusal", () => {
  /** The sample plan with its lots taken away: nothing to draw, so nothing to export. */
  const noLots = () => project((p) => void (p.drawing = { ...p.drawing, document: { ...p.drawing.document, lots: [], adjoining: [] } }));

  it("is the plain reasons for a program, and is never kept", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(noLots());
    const asked: Record<string, string>[] = [{}, { accept: "application/pdf" }, { accept: "*/*" }];
    for (const headers of asked) {
      const r = await get("p-1", "pdf", "?inline=1", headers);
      expect(r.status).toBe(409);
      expect(r.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(r.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
      expect(r.headers.get("x-frame-options")).toBe("DENY");
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(await r.text()).toMatch(/^This plan can't be exported yet:\n- .+/);
    }
    expect(mocks.renderPdf).not.toHaveBeenCalled();
    expect(mocks.recordExport).not.toHaveBeenCalled();
    expect(exportCacheSize().files).toBe(0);
  }, 60_000);

  it("is a page a person can read when their browser was sent there: what's wrong, what to do, and where", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(noLots());
    const r = await get("p-1", "pdf", "?version=1&inline=1", BROWSER);
    expect(r.status).toBe(409);
    expect(r.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const policy = r.headers.get("content-security-policy")!;
    expect(policy).toMatch(/^default-src 'none'; style-src 'sha256-[A-Za-z0-9+/=]+'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'$/);
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    const html = await r.text();
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<h1>This plan can&#39;t be exported yet</h1>");
    // Each check: its message, what to do, and a link to where it's fixed. Express is the mode until the person chooses another.
    const text = await (await get("p-1", "pdf", "?version=1&inline=1")).text();
    const reasons = text.split("\n").slice(1);
    expect(reasons.length).toBeGreaterThan(0);
    expect(html.match(/<li>/g)).toHaveLength(reasons.length);
    // Three lines a check: the message, what to do, the link.
    expect(html.match(/<li><p>[^<]+<\/p><p>[^<]+<\/p><p><a href="\/app\/survey\/p-1\?step=[a-z]+(?:&amp;tab=[a-z]+)?">[^<]+<\/a><\/p><\/li>/g)).toHaveLength(reasons.length);
    expect(html).toContain('<a href="/app/survey/p-1?step=boundary">Open the lots</a>');
    expect(html).toContain('<a href="/app/survey/p-1?step=plan">Back to the plan</a>');
    expect(html).not.toMatch(/Check step|step=check/);
    // The page runs and loads nothing.
    expect(html).not.toMatch(/<script|<link|<img|<iframe|src=|url\(|@import|javascript:|\son[a-z]+=/i);
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    // Its one block of styles is the one its policy names.
    const styles = /<style>([^<]*)<\/style>/.exec(html)![1]!;
    expect(policy).toContain(`'sha256-${createHash("sha256").update(styles, "utf8").digest("base64")}'`);
    expect(styles).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|color-mix/i);
  }, 60_000);

  it("names the step as the person's own bar does", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(noLots());
    const professional = await (await get("p-1", "pdf", "", { ...BROWSER, cookie: "fb_theme=dark; fb_survey_mode=professional" })).text();
    expect(professional).toContain('<a href="/app/survey/p-1?step=boundary">Fix it on the Lots step</a>');
    const unknown = await (await get("p-1", "pdf", "", { ...BROWSER, cookie: "fb_survey_mode=<b>" })).text();
    expect(unknown).toContain(">Open the lots</a>");
  }, 60_000);

  it("is a page for every other refusal too, with a way back", async () => {
    mocks.loadAppContext.mockResolvedValue(live("o1"));
    mocks.loadSurveyProject.mockResolvedValue(null);
    const missing = await get("p-9", "pdf", "", BROWSER);
    expect(missing.status).toBe(404);
    const html = await missing.text();
    expect(html).toContain("<h1>There&#39;s nothing here to open</h1>");
    expect(html).toContain('<a href="/app/survey">Back to your survey projects</a>');

    const kind = await get("p-1", "exe", "", BROWSER);
    expect(kind.status).toBe(404);
    expect(kind.headers.get("content-type")).toBe("text/html; charset=utf-8");

    const version = await get("p-1", "pdf", "?version=x", BROWSER);
    expect(version.status).toBe(400);
    expect(await version.text()).toContain("That version number isn&#39;t valid.");

    mocks.loadSurveyProject.mockResolvedValue(project());
    mocks.recordExport.mockResolvedValue({ ok: false, code: "UNKNOWN", message: "That didn't work, and nothing was changed. Try again in a moment." });
    const failed = await get("p-1", "pdf", "", BROWSER);
    expect(failed.status).toBe(500);
    const said = await failed.text();
    expect(said).toContain("<h1>The file couldn&#39;t be made</h1>");
    expect(said).toContain('<a href="/app/survey/p-1?step=plan">Back to the plan</a>');
  }, 60_000);

  it("says nothing of what went wrong inside when the making itself fails", async () => {
    mocks.renderPdf.mockRejectedValueOnce(new Error("font file missing at /srv/secret/path"));
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await sample("pdf", "?inline=1", BROWSER);
    expect(r.status).toBe(500);
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    const html = await r.text();
    expect(html).not.toContain("secret");
    expect(html).toContain("The file couldn&#39;t be made");
    expect(quiet).toHaveBeenCalledTimes(1);
    quiet.mockRestore();
    // And the next ask makes it.
    expect((await sample("pdf", "?inline=1")).status).toBe(200);
  }, 60_000);
});
