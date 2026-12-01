/**
 * Stage 345 (ADR 0347): corrections to surveyed points, kept beside the field values. The points and plan are Farbaek's SYNTHETIC
 * sample; every correction here is made up.
 */
import { describe, expect, it } from "vitest";
import {
  changeParts,
  checkCorrection,
  correctionFindings,
  correctionReportLines,
  correctionWords,
  correctionsByPoint,
  fieldValueOf,
  isCorrected,
  lotChangeWords,
  lotsAfter,
  reasonProblem,
  withCorrections,
  type PointCorrection,
  type PointValues,
} from "./corrections";
import { computeLots } from "./lots";
import { asThePlanHasThem, repeatClashes } from "./autosurvey/update";
import { sourceNotes } from "./export/report";
import { fieldBookPointNumbers } from "./import/fieldbook";
import { withConstructed } from "./construct";
import { fieldPointFacts, setFieldPointsShown } from "./field-points";
import { SAMPLE_POINTS, sampleDocument } from "./fixtures";
import type { SurveyPoint } from "./parcel";
import type { Finding } from "./qc";
import { approvalHash, buildPlan } from "./view";

const one = SAMPLE_POINTS.find((p) => p.pointId === "1")!;
const valuesOf = (p: PointValues): PointValues => ({ e: p.e, n: p.n, z: p.z, code: p.code });
const field = valuesOf(one);
let made = 0;
const corr = (point: string, was: PointValues, to: Partial<PointValues>, at: string, extra: Partial<PointCorrection> = {}): PointCorrection => ({
  id: `c${++made}`,
  point,
  e: to.e ?? was.e,
  n: to.n ?? was.n,
  z: "z" in to ? to.z! : was.z,
  code: "code" in to ? to.code! : was.code,
  was,
  restores: false,
  reason: "Easting mistyped in the field book",
  by: "user-1",
  at,
  ...extra,
});
const first = corr(one.id, field, { e: field.e + 0.03 }, "2026-12-01T09:00:00.000Z");
const second = corr(one.id, valuesOf(first), { e: field.e + 0.04, z: 21.4 }, "2026-12-01T09:05:00.000Z", { reason: "Target height was 1.55, not 1.50" });
const back = corr(one.id, valuesOf(second), field, "2026-12-01T10:00:00.000Z", { restores: true, reason: "Checked again: the field book was right" });
const plan = (points: readonly SurveyPoint[], corrections: readonly PointCorrection[] = []) => buildPlan({ points, corrections, document: sampleDocument(), crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });

describe("a point as it is now", () => {
  it("takes its latest correction, whatever order they come in, and leaves the other points as they were", () => {
    const now = withCorrections(SAMPLE_POINTS, [second, first]);
    const p = now.find((x) => x.id === one.id)!;
    expect(valuesOf(p)).toEqual({ e: field.e + 0.04, n: field.n, z: 21.4, code: "CP" });
    for (const x of now) if (x.id !== one.id) expect(x).toBe(SAMPLE_POINTS.find((y) => y.id === x.id));
    // The field values are the first correction's "was", whatever has happened since.
    const mine = correctionsByPoint([second, first]).get(one.id)!;
    expect(mine.map((c) => c.id)).toEqual([first.id, second.id]);
    expect(fieldValueOf(p, mine)).toEqual(field);
    expect(isCorrected(p, mine)).toBe(true);
  });

  it("goes back to its field values with a restore, which stays in its history", () => {
    const now = withCorrections(SAMPLE_POINTS, [first, second, back]);
    const p = now.find((x) => x.id === one.id)!;
    expect(valuesOf(p)).toEqual(field);
    const mine = correctionsByPoint([first, second, back]).get(one.id)!;
    expect(mine).toHaveLength(3);
    expect(isCorrected(p, mine)).toBe(false);
  });

  it("keeps the order it was given for corrections at the same moment", () => {
    const a = corr(one.id, field, { e: field.e + 0.01 }, "2026-12-01T09:00:00.000Z");
    const b = corr(one.id, valuesOf(a), { e: field.e + 0.02 }, "2026-12-01T09:00:00.000Z");
    expect(withCorrections(SAMPLE_POINTS, [a, b]).find((x) => x.id === one.id)!.e).toBe(field.e + 0.02);
  });

  it("has nothing to apply without corrections", () => {
    expect(withCorrections(SAMPLE_POINTS, [])).toEqual(SAMPLE_POINTS);
    expect(fieldValueOf(one, [])).toEqual(field);
    expect(isCorrected(one, [])).toBe(false);
  });
});

describe("what's said about a correction", () => {
  it("says how far the point moved, east and north, and what else changed", () => {
    expect(changeParts(field, { ...field, e: field.e + 0.03 })).toEqual(["moved 0.030 m (+0.030 m east, 0.000 m north)"]);
    expect(changeParts(field, { ...field, e: field.e - 0.003, n: field.n + 0.004, z: null, code: "St" })).toEqual(["moved 0.005 m (-0.003 m east, +0.004 m north)", "height 21.430 to none", "code CP to St"]);
    expect(changeParts(field, field)).toEqual([]);
    expect(correctionWords(second, "you")).toBe("Corrected by you on 2026-12-01: moved 0.010 m (+0.010 m east, 0.000 m north) and height 21.430 to 21.400. Reason: Target height was 1.55, not 1.50");
    expect(correctionWords(back, "Asha Perera")).toBe("Put back to its field values by Asha Perera on 2026-12-01: moved 0.040 m (-0.040 m east, 0.000 m north) and height 21.400 to 21.430. Reason: Checked again: the field book was right");
  });

  it("is information on the checks for a point still corrected, and nothing once it's back", () => {
    const now = withCorrections(SAMPLE_POINTS, [first, second]);
    const [f, ...rest] = correctionFindings(now, [first, second]);
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ code: "POINT_CORRECTED", severity: "information", blocks: [], target: { kind: "point", id: one.id } });
    expect(f!.message).toBe("Point 1 was corrected by hand: moved 0.040 m (+0.040 m east, 0.000 m north) and height 21.430 to 21.400 from its field values.");
    expect(f!.detail).toContain("Reason given: Target height was 1.55, not 1.50");
    expect(correctionFindings(withCorrections(SAMPLE_POINTS, [first, second, back]), [first, second, back])).toEqual([]);
  });

  it("is on the plan's checks, and doesn't by itself put a point under Needs a look", () => {
    const now = withCorrections(SAMPLE_POINTS, [first]);
    const found = plan(now, [first]).findings.filter((x) => x.code === "POINT_CORRECTED");
    expect(found.map((x) => x.target.id)).toEqual([one.id]);
    const facts = (findings: readonly Finding[]) => fieldPointFacts(sampleDocument(), now, findings).rows.find((r) => r.point.id === one.id)!;
    expect(facts(found).findings).toHaveLength(1);
    expect(facts(found).needsLook).toBe(false);
    expect(facts([...found, { ...found[0]!, code: "SOMETHING_ELSE", severity: "warning" }]).needsLook).toBe(true);
  });

  it("lists every correction for the report, newest first, with the values before and after and who made it", () => {
    const lines = correctionReportLines(SAMPLE_POINTS, [first, second, back], (id) => (id === "user-1" ? "Asha Perera" : "a former member"));
    expect(lines.map((l) => l.line)).toEqual([
      `Point 1. ${correctionWords(back, "Asha Perera")}`,
      `Point 1. ${correctionWords(second, "Asha Perera")}`,
      `Point 1. ${correctionWords(first, "Asha Perera")}`,
    ]);
    expect(lines[2]!.values).toBe("From E 500000.000, N 600000.000, height 21.430, code CP. To E 500000.030, N 600000.000, height 21.430, code CP.");
  });
});

describe("the approval covers the values a plan uses", () => {
  const extra: SurveyPoint = { id: "00000000-0000-4000-8000-000000000099", pointId: "99", e: 500_100, n: 600_100, z: null, code: null };
  const points = [...SAMPLE_POINTS, extra];
  const hash = (doc = sampleDocument(), ps: readonly SurveyPoint[] = points) => approvalHash({ document: doc, crsId: "LOCAL", points: ps });

  it("changes when a point the plan uses is corrected, and not for one it doesn't use", async () => {
    const before = await hash();
    expect(await hash(undefined, withCorrections(points, [first]))).not.toBe(before);
    const unused = corr(extra.id, valuesOf(extra), { e: extra.e + 1 }, "2026-12-01T11:00:00.000Z");
    expect(await hash(undefined, withCorrections(points, [unused]))).toBe(before);
    // While the field points print, every point is on the plan, so its approval covers every one.
    const shown = setFieldPointsShown(sampleDocument(), true);
    expect(await hash(shown, withCorrections(points, [unused]))).not.toBe(await hash(shown));
    // Back to the field values, the approval matches again.
    expect(await hash(undefined, withCorrections(points, [first, second, back]))).toBe(before);
  });
});

describe("what a correction does to the lots, before it's saved", () => {
  it("gives each lot the point is a corner of, with its area before and after, by the plan's own code", () => {
    const doc = sampleDocument();
    const next = { ...field, e: field.e - 0.5 };
    const changes = lotsAfter(doc, SAMPLE_POINTS, one.id, next);
    expect(changes.map((c) => c.lot)).toEqual(["B1"]);
    const area = (ps: readonly SurveyPoint[]) => computeLots(withConstructed(ps, doc), doc.lots).lots[0]!.parcel!.areaM2;
    expect(changes[0]!.beforeM2).toBeCloseTo(area(SAMPLE_POINTS), 9);
    expect(changes[0]!.afterM2).toBeCloseTo(area(SAMPLE_POINTS.map((p) => (p.id === one.id ? { ...p, e: next.e } : p))), 9);
    expect(changes[0]!.afterM2!).toBeGreaterThan(changes[0]!.beforeM2!);
  });

  it("gives nothing for a point no lot uses", () => {
    const ten = SAMPLE_POINTS.find((p) => !sampleDocument().lots.some((l) => l.points.includes(p.id)))!;
    expect(lotsAfter(sampleDocument(), SAMPLE_POINTS, ten.id, { ...valuesOf(ten), e: ten.e + 1 })).toEqual([]);
  });

  it("says each lot's change in a sentence", () => {
    expect(lotChangeWords({ lot: "B1", beforeM2: 1200, afterM2: 1212.345 })).toBe("Lot B1: 1,200.00 m² now, 1,212.35 m² after (12.35 m² more).");
    expect(lotChangeWords({ lot: "B1", beforeM2: 1200, afterM2: 1199.5 })).toBe("Lot B1: 1,200.00 m² now, 1,199.50 m² after (0.50 m² less).");
    expect(lotChangeWords({ lot: "B1", beforeM2: 1200, afterM2: 1200 })).toBe("Lot B1: 1,200.00 m², the same after.");
    expect(lotChangeWords({ lot: "B1", beforeM2: 1200, afterM2: null })).toBe("Lot B1: 1,200.00 m² now, and it wouldn't close after.");
  });
});

describe("the correction form's values", () => {
  const ok = { e: "500000.03", n: "600000", z: "21.43", code: "CP", reason: "Easting mistyped" };

  it("reads numbers in metres and empty height or code as none", () => {
    expect(checkCorrection(ok, one)).toEqual({ ok: true, values: { e: 500000.03, n: 600000, z: 21.43, code: "CP" } });
    expect(checkCorrection({ ...ok, z: " ", code: "" }, one)).toEqual({ ok: true, values: { e: 500000.03, n: 600000, z: null, code: null } });
  });

  it("never reads a comma, which could be a decimal mark or a thousands one", () => {
    expect(checkCorrection({ ...ok, e: "500000,03" }, one).ok).toBe(false);
    expect(checkCorrection({ ...ok, e: "500,000.03" }, one).ok).toBe(false);
    expect(checkCorrection({ ...ok, z: "21,5" }, one).ok).toBe(false);
  });

  it("refuses what the database would: words, numbers too large, a missing reason, and the values it has now", () => {
    expect(checkCorrection({ ...ok, n: "north" }, one)).toMatchObject({ ok: false });
    expect(checkCorrection({ ...ok, e: "100000000" }, one)).toMatchObject({ ok: false });
    expect(checkCorrection({ ...ok, z: "100000" }, one)).toMatchObject({ ok: false });
    expect(checkCorrection({ ...ok, code: "x".repeat(65) }, one)).toMatchObject({ ok: false });
    expect(checkCorrection({ ...ok, reason: "no" }, one)).toMatchObject({ ok: false });
    expect(checkCorrection({ ...ok, e: "500000", n: "600000.000" }, one)).toEqual({ ok: false, message: "These are the values it has now: change one to correct it." });
    expect(reasonProblem("a\nb c")).not.toBeNull();
    expect(reasonProblem("x".repeat(301))).not.toBeNull();
    expect(reasonProblem("  Wrong target height  ")).toBeNull();
  });
});

describe("a file added to a plan whose points are corrected", () => {
  const asImported = [{ pointId: "7", e: 1000, n: 2000, z: 10, code: "CP" }];
  const now = [{ pointId: "7", e: 1000.5, n: 2000, z: 10, code: "CP" }];
  const file = (e: number) => ({ points: [{ pointId: "7", e, n: 2000, z: 10, code: "CP", line: 1 }] });

  it("takes a repeat with the values it was imported with, or those it was corrected to, and sends the imported ones", () => {
    expect(repeatClashes(asImported, now, file(1000))).toEqual([]);
    expect(repeatClashes(asImported, now, file(1000.5))).toEqual([]);
    expect(asThePlanHasThem(asImported, file(1000.5).points)[0]).toMatchObject({ e: 1000, n: 2000 });
  });

  it("says a repeat somewhere else against where the plan has it now", () => {
    const [c, ...rest] = repeatClashes(asImported, now, file(1003));
    expect(rest).toEqual([]);
    expect(c!.pointId).toBe("7");
    expect(c!.metres).toBeCloseTo(2.5, 9);
  });
});

describe("a field book measured from a corrected point", () => {
  it("knows which points a book starts from, runs legs from or closes on", () => {
    const text = ["# Farbaek field book: bearings and distances, unadjusted", "start,A1,600000,500000", "leg,A1,7,45 00 00,10.000,CP", "leg,7,8,90 00 00,5.000,", "leg,8,A1,225 00 00,7.071,"].join("\n");
    expect([...fieldBookPointNumbers(text)].sort()).toEqual(["7", "8", "A1"]);
  });

  it("says so in the source's notes, with the values the points had then", () => {
    expect(sourceNotes({ fromCorrected: [{ point: "7", e: 1000.5, n: 2000 }] })).toEqual(["Worked out from a point as corrected by hand at the time: 7 (E 1000.500, N 2000.000)."]);
    expect(sourceNotes({ fromCorrected: "nonsense" })).toEqual([]);
  });
});
