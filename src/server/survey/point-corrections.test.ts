/**
 * Stage 345 (ADR 0347) on the server: a correction in the checks and sources report, and an approval that stops counting once a point
 * it covers is corrected. The project is Farbaek's SYNTHETIC sample; the corrections are made up.
 */
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { withCorrections, type PointCorrection } from "@/core/survey/corrections";
import { reportPages, type ReportInput } from "@/core/survey/export/report";
import { textWidth, type SceneText } from "@/core/survey/sheet/scene";
import { approvalHash, buildPlan } from "@/core/survey/view";
import { approvalStatus, planInputFor } from "./present";
import { reportInputFor } from "./report";
import { sampleProject } from "./sample";
import { correctionsRead, type SurveyProjectData } from "./read";

const texts = (input: ReportInput) => reportPages(input).flatMap((p) => p.items.filter((i): i is SceneText => i.kind === "text"));
const all = (input: ReportInput) => texts(input).map((t) => t.text).join(" ");

function corrected(reason = "Easting mistyped in the field book"): SurveyProjectData {
  const data = sampleProject();
  const one = data.points.find((p) => p.pointId === "1")!;
  const c: PointCorrection = { id: "c1", point: one.id, e: one.e + 0.03, n: one.n, z: one.z, code: one.code, was: { e: one.e, n: one.n, z: one.z, code: one.code }, restores: false, reason, by: null, at: "2026-12-01T09:00:00.000Z" };
  return { ...data, points: withCorrections(data.points, [c]), corrections: [c] };
}

async function reportOf(data: SurveyProjectData): Promise<ReportInput> {
  const input = await planInputFor(data);
  return reportInputFor(data, input, buildPlan(input), new Date("2026-12-01T12:00:00Z"));
}

describe("the checks and sources report", () => {
  it("says there are no corrections when there are none, and that the coordinates are the files' own", async () => {
    const r = await reportOf(sampleProject());
    expect(r.corrections).toEqual([]);
    expect(all(r)).toContain("Corrections to surveyed points");
    expect(all(r)).toContain("None: every point has the values its file gave it.");
    expect(all(r)).not.toContain("except where a correction above says otherwise");
  });

  it("lists each correction with its values before and after, who and why, and says the coordinates aren't all the files' own", async () => {
    const r = await reportOf(corrected());
    expect(r.corrections).toEqual([
      {
        line: "Point 1. Corrected by a former member on 2026-12-01: moved 0.030 m (+0.030 m east, 0.000 m north). Reason: Easting mistyped in the field book",
        values: "From E 500000.000, N 600000.000, height 21.430, code CP. To E 500000.030, N 600000.000, height 21.430, code CP.",
      },
    ]);
    expect(all(r)).toContain("except where a correction above says otherwise");
    // The check says it too.
    expect(r.findings.some((f) => f.code === "POINT_CORRECTED")).toBe(true);
  });

  it("keeps a reason of the longest kind inside the page", async () => {
    const r = await reportOf(corrected("Checked against the field book and the sketch: ".padEnd(300, "x")));
    for (const t of texts(r)) expect(t.x + textWidth(t.text, t.size, t.font)).toBeLessThanOrEqual(192.01);
  });
});

describe("an approval of the version shown", () => {
  it("stops counting once a point it covers is corrected, and counts again when the field values are back", async () => {
    const data = sampleProject();
    const sha = await approvalHash({ document: data.drawing.document, crsId: data.project.crsId, points: data.points });
    const approval = { drawing_version: 1, approved_by: null, approved_at: "2026-12-01T08:00:00.000Z", content_sha256: sha, surveyor: { name: "Sample surveyor" }, withdrawn_at: null };
    expect((await approvalStatus({ ...data, approvals: [approval] })).current).not.toBeNull();
    const after = { ...corrected(), approvals: [approval] };
    expect(await approvalStatus(after)).toEqual({ current: null, lapsed: { reason: "content_changed" } });
    const c = after.corrections[0]!;
    const back: PointCorrection = { ...c, id: "c2", e: c.was.e, restores: true, was: { e: c.e, n: c.n, z: c.z, code: c.code }, at: "2026-12-01T10:00:00.000Z" };
    const restored = { ...data, approvals: [approval], corrections: [c, back], points: withCorrections(data.points, [c, back]) };
    expect((await approvalStatus(restored)).current).not.toBeNull();
  });
});

describe("reading the corrections", () => {
  const row = { id: "c1", point_row: "p1", e: "1000.5", n: "2000", z: null, code: "CP", was_e: "1000", was_n: "2000", was_z: null, was_code: "CP", restores: false, reason: "Mistyped", corrected_by: null, created_at: "2026-12-01T09:00:00Z" };

  it("reads none before schema v110 is applied, when there's no table and so no correction can exist", () => {
    expect(correctionsRead(null, { code: "PGRST205", message: "Could not find the table" })).toEqual([]);
    expect(correctionsRead(null, { code: "42P01", message: "relation does not exist" })).toEqual([]);
  });

  it("can't be trusted on any other error, or a row it can't read, so the project isn't shown", () => {
    expect(correctionsRead(null, { code: "57014", message: "canceling statement due to statement timeout" })).toBeNull();
    expect(correctionsRead([{ ...row, e: "not a number" }], null)).toBeNull();
    expect(correctionsRead(null, null)).toBeNull();
  });

  it("reads each row with the values before it", () => {
    expect(correctionsRead([row], null)).toEqual([{ id: "c1", point: "p1", e: 1000.5, n: 2000, z: null, code: "CP", was: { e: 1000, n: 2000, z: null, code: "CP" }, restores: false, reason: "Mistyped", by: null, at: "2026-12-01T09:00:00Z" }]);
  });
});
