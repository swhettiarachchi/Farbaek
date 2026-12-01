/**
 * Field points, checked on the plan and put away when done (stage 344, ADR 0346). SYNTHETIC: the Sample's points and plan (fixtures.ts),
 * and a few points made up here. Nothing is read from a real job.
 */
import { describe, expect, it } from "vitest";
import { emptyDocument, FIELD_HIDDEN_MAX, newPlanDocument, parseSurveyDocument, surveyDocumentSchema, type SurveyDocument } from "./document";
import {
  factLines,
  FIELD_ONE_MARK_M,
  fieldPointFacts,
  naturalCompare,
  onPlanIds,
  pointUses,
  printsFieldPoints,
  setFieldPointsHidden,
  setFieldPointsLabel,
  setFieldPointsOnly,
  setFieldPointsShown,
  showAllFieldPoints,
  summaryWords,
  unknownFieldPoints,
} from "./field-points";
import { SAMPLE_POINTS, sampleDocument } from "./fixtures";
import type { SurveyPoint } from "./parcel";
import { applyTakeOff, checkTakeOff, reconnectPoint } from "./reconnect";
import { crossCentre, placeOnSheets } from "./sheet/field-points";
import { quadsOverlap, textQuad } from "./sheet/draw";
import { toPage, type ScenePath, type SceneText } from "./sheet/scene";
import { approvalHash, buildPlan } from "./view";
import { writeDxf } from "./export/dxf";
import { compareDocuments } from "./compare";
import { exceptionsFor } from "./exceptions";
import { ONE_MARK_M } from "./sketchintel/interpret";

const plan = (document: SurveyDocument, points: readonly SurveyPoint[] = SAMPLE_POINTS) => buildPlan({ points, document, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
const shown = (d: SurveyDocument = sampleDocument()) => setFieldPointsShown(d, true);
const field = (d: SurveyDocument, points: readonly SurveyPoint[] = SAMPLE_POINTS) =>
  plan(d, points).sheet.pages.flatMap((p) => p.items.filter((i) => i.layer === "FIELD_POINTS" || i.layer === "FIELD_LABELS"));
const crosses = (d: SurveyDocument, points: readonly SurveyPoint[] = SAMPLE_POINTS) => field(d, points).filter((i): i is ScenePath => i.kind === "path");
const labelsOf = (d: SurveyDocument, points: readonly SurveyPoint[] = SAMPLE_POINTS) => field(d, points).filter((i): i is SceneText => i.kind === "text");
const id = (n: number) => SAMPLE_POINTS.find((p) => p.pointId === String(n))!.id;

describe("the field points setting", () => {
  it("is absent on plans made before it and on every empty document, and shown on a new plan", () => {
    expect(emptyDocument().fieldPoints).toBeUndefined();
    expect(sampleDocument().fieldPoints).toBeUndefined();
    expect(newPlanDocument().fieldPoints).toEqual({ shown: true, label: "number", hidden: [] });
    // A plan saved before stage 344 reads back without it, and draws none.
    const saved = JSON.parse(JSON.stringify(sampleDocument()));
    expect(parseSurveyDocument(saved)?.fieldPoints).toBeUndefined();
    expect(field(sampleDocument())).toEqual([]);
  });

  it("keeps each hidden point once, and at most 2,000", () => {
    const d = shown();
    expect(surveyDocumentSchema.safeParse({ ...d, fieldPoints: { ...d.fieldPoints!, hidden: [id(1), id(1)] } }).success).toBe(false);
    expect(surveyDocumentSchema.safeParse({ ...d, fieldPoints: { ...d.fieldPoints!, hidden: ["x"] } }).success).toBe(false);
    const many = Array.from({ length: FIELD_HIDDEN_MAX + 1 }, (_, k) => `00000000-0000-4000-9000-${String(k).padStart(12, "0")}`);
    expect(surveyDocumentSchema.safeParse({ ...d, fieldPoints: { ...d.fieldPoints!, hidden: many } }).success).toBe(false);
    expect(setFieldPointsHidden(d, many, true).ok).toBe(false);
  });

  it("is changed only where it's asked, never anything else in the plan", () => {
    const d = shown();
    const rest = (x: SurveyDocument) => ({ ...x, fieldPoints: undefined });
    for (const changed of [setFieldPointsShown(d, false), setFieldPointsLabel(d, "number-code"), setFieldPointsOnly(d, "unused"), (setFieldPointsHidden(d, [id(3)], true) as { doc: SurveyDocument }).doc, showAllFieldPoints(d)]) {
      expect(rest(changed)).toEqual(rest(d));
      expect(surveyDocumentSchema.safeParse(changed).success).toBe(true);
    }
    expect(setFieldPointsOnly(setFieldPointsOnly(d, "unused"), null).fieldPoints).toEqual(d.fieldPoints);
    expect(unknownFieldPoints({ ...d, fieldPoints: { ...d.fieldPoints!, hidden: [id(2), "00000000-0000-4000-8000-000000000999"] } }, new Set(SAMPLE_POINTS.map((p) => p.id)))).toEqual(["00000000-0000-4000-8000-000000000999"]);
  });
});

describe("the field points on the sheet", () => {
  it("changes nothing else the plan draws, whichever way they're set", () => {
    for (const settings of [{}, { faceDimensions: false }, { template: "panel" as const }]) {
      const base = { ...sampleDocument(), settings: { ...sampleDocument().settings, ...settings } };
      const [off, on] = [plan(base), plan(shown(base))];
      const strip = (items: readonly { layer: string }[]) => items.filter((i) => i.layer !== "FIELD_POINTS" && i.layer !== "FIELD_LABELS");
      expect(on.sheet.pages.map((p) => strip(p.items))).toEqual(off.sheet.pages.map((p) => p.items));
      expect(on.sheet.scale).toBe(off.sheet.scale);
      expect(on.lots).toEqual(off.lots);
      expect(on.findings.filter((f) => f.code !== "FIELD_POINTS_SHOWN")).toEqual(off.findings);
    }
  });

  it("draws an X at every surveyed point in the drawing, where its coordinates put it, and not at those hidden", () => {
    const d = shown();
    const page = plan(d).sheet.pages[0]!;
    const xs = crosses(d);
    expect(new Set(xs.map((x) => x.entity))).toEqual(new Set(SAMPLE_POINTS.map((p) => `pt:${p.id}`)));
    for (const x of xs) {
      const p = SAMPLE_POINTS.find((q) => `pt:${q.id}` === x.entity)!;
      const [px, py] = toPage(page.drawing!.viewport, p.e, p.n);
      expect(crossCentre(x)[0]).toBeCloseTo(px, 6);
      expect(crossCentre(x)[1]).toBeCloseTo(py, 6);
    }
    const hid = (setFieldPointsHidden(d, [id(13)], true) as { doc: SurveyDocument }).doc;
    expect(crosses(hid).some((x) => x.entity === `pt:${id(13)}`)).toBe(false);
    expect(crosses(setFieldPointsShown(d, false))).toEqual([]);
    // Only those not on the plan: the building's corners and the road's edges are on it, and lose their X.
    const only = setFieldPointsOnly(d, "unused");
    const on = onPlanIds(d, SAMPLE_POINTS);
    expect(crosses(only).every((x) => !on.has(x.entity!.slice(3)))).toBe(true);
  });

  it("numbers a point only where the plan doesn't already, and keeps the words inside the drawing", () => {
    const d = shown();
    const page = plan(d).sheet.pages[0]!;
    const numbered = new Set(page.items.flatMap((i) => (i.kind === "text" && i.layer === "POINT_NUMBERS" && i.entity?.startsWith("pt:") ? [i.entity.slice(3)] : [])));
    const words = labelsOf(d);
    expect(words.length).toBeGreaterThan(0);
    for (const t of words) {
      expect(numbered.has(t.entity!.slice(3))).toBe(false);
      expect(t.entity!.startsWith("fp:")).toBe(true);
      const [x0, y0, x1, y1] = page.drawing!.area;
      expect(t.x >= x0 && t.x <= x1 && t.y >= y0 && t.y <= y1).toBe(true);
    }
    // The words asked for: the number, then the height and code.
    const full = labelsOf(setFieldPointsLabel(d, "number-height-code")).filter((t) => t.entity === `fp:${id(13)}`).map((t) => t.text);
    expect(full).toEqual(["13", "P"]);
    expect(labelsOf(setFieldPointsLabel(d, "none"))).toEqual([]);
    // Never moved by a saved label offset.
    const dragged = { ...d, labelOffsets: { [`fp:${id(13)}`]: { dx: 40, dy: 40 } } };
    expect(labelsOf(dragged).filter((t) => t.entity === `fp:${id(13)}`).map((t) => [t.x, t.y])).toEqual(labelsOf(d).filter((t) => t.entity === `fp:${id(13)}`).map((t) => [t.x, t.y]));
  });

  it("opens a plan that draws nothing yet on its surveyed points, as a CAD drawing opens on an import", () => {
    const bare = setFieldPointsShown(emptyDocument(), true);
    expect(plan(emptyDocument()).sheet.pages[0]!.drawing).toBeUndefined();
    const v = plan(bare);
    expect(v.sheet.pages[0]!.drawing).toBeDefined();
    expect(crosses(bare)).toHaveLength(SAMPLE_POINTS.length);
  });

  it("says while they're shown, without holding anything back", () => {
    const f = plan(shown()).findings.find((x) => x.code === "FIELD_POINTS_SHOWN")!;
    expect(f.severity).toBe("warning");
    expect(f.blocks).toEqual([]);
    expect(f.message).toBe("The field points are on the drawing: 18 surveyed points print with an X and the words beside it.");
    expect(plan(setFieldPointsShown(shown(), false)).findings.some((x) => x.code === "FIELD_POINTS_SHOWN")).toBe(false);
  });

  it("is covered by the approval: every surveyed point while they print, and as before while they don't", async () => {
    const base = sampleDocument();
    const extra: SurveyPoint = { id: "00000000-0000-4000-8000-000000000099", pointId: "99", e: 500_060, n: 600_060, z: null, code: null };
    const hash = (document: SurveyDocument, points: readonly SurveyPoint[]) => approvalHash({ document, crsId: "LOCAL", points });
    expect(await hash(base, [...SAMPLE_POINTS, extra])).toBe(await hash(base, SAMPLE_POINTS));
    expect(await hash(shown(base), [...SAMPLE_POINTS, extra])).not.toBe(await hash(shown(base), SAMPLE_POINTS));
  });
});

describe("what the plan does with each point", () => {
  it("names every use, and the points not on the plan", () => {
    const d = sampleDocument();
    const uses = pointUses(d, SAMPLE_POINTS);
    expect(uses.get(id(1))!.some((u) => u.kind === "corner" && /^Corner of lot B/.test(u.words) && u.reconnect?.owner === "lot")).toBe(true);
    expect(uses.get(id(18))!.map((u) => u.words)).toContain("Mark EP, by its code");
    const { rows, summary } = fieldPointFacts(d, SAMPLE_POINTS, []);
    expect(rows.map((r) => r.point.pointId)).toEqual(SAMPLE_POINTS.map((p) => p.pointId).sort(naturalCompare));
    expect(summary.total).toBe(18);
    expect(summary.onPlan + summary.marks + summary.notOnPlan).toBe(18);
    expect(summaryWords(summary)).toMatch(/^18 surveyed points/);
  });

  it("finds two shots of one mark, and a line's code with no line through it", () => {
    const pts: SurveyPoint[] = [
      { id: "00000000-0000-4000-8000-000000000001", pointId: "1", e: 0, n: 0, z: null, code: null },
      { id: "00000000-0000-4000-8000-000000000002", pointId: "2", e: 0.12, n: 0, z: null, code: null },
      { id: "00000000-0000-4000-8000-000000000003", pointId: "3", e: 5, n: 5, z: null, code: "MW" },
      { id: "00000000-0000-4000-8000-000000000004", pointId: "4", e: 0.3, n: 0, z: null, code: null },
    ];
    const { rows } = fieldPointFacts(emptyDocument(), pts, []);
    const one = rows.find((r) => r.point.pointId === "1")!;
    expect(one.near.map((n) => [n.point.pointId, Number(n.m.toFixed(2))])).toEqual([["2", 0.12]]);
    expect(factLines(one)).toContain("1 is 0.12 m from 2: two shots of one mark, as a corner and the post beside it are.");
    expect(rows.find((r) => r.point.pointId === "3")!.codedUnused).toMatch(/^Coded MW/);
    expect(rows.find((r) => r.point.pointId === "3")!.needsLook).toBe(true);
    expect(FIELD_ONE_MARK_M).toBe(ONE_MARK_M);
  });

  it("sorts point numbers as a surveyor reads them", () => {
    expect(["10", "2", "10B", "10A", "1", "A2", "A10"].sort(naturalCompare)).toEqual(["1", "2", "10", "10A", "10B", "A2", "A10"]);
  });

  it("is shown only while the setting says so", () => {
    expect(printsFieldPoints(sampleDocument())).toBe(false);
    expect(printsFieldPoints(shown())).toBe(true);
  });
});

describe("the field points in the DXF, History and the checks", () => {
  const dxfOf = (d: SurveyDocument) => {
    const v = plan(d);
    return writeDxf({ document: d, points: SAMPLE_POINTS, lots: v.lots, crs: v.crs, scale: 500, projectName: "Sample", status: "Draft (synthetic test)" }).replace(/\r\n/g, "\n");
  };
  const layer = (dxf: string, name: string) => {
    const at = dxf.indexOf(`\n2\n${name}\n70\n0\n62\n`);
    return at < 0 ? null : Number(dxf.slice(at).split("\n")[6]);
  };

  it("carries every surveyed point on its own layers while they're shown, and nothing on plans made before", () => {
    expect(dxfOf(sampleDocument())).not.toContain("FIELD_");
    const on = dxfOf(shown());
    expect(layer(on, "FIELD_POINTS")).toBe(8);
    expect(layer(on, "FIELD_LABELS")).toBe(8);
    expect(on.split("\n8\nFIELD_POINTS\n").length - 1).toBe(SAMPLE_POINTS.length);
    // While hidden, none: the export holds only what the drawing shows.
    expect(dxfOf(setFieldPointsShown(shown(), false))).not.toContain("FIELD_");
  });

  it("says in History when they were shown or hidden", () => {
    const d = shown();
    expect(compareDocuments(sampleDocument(), d, SAMPLE_POINTS).map((c) => c.text)).toContain("The field points are drawn: every surveyed point with an X and its number.");
    expect(compareDocuments(d, setFieldPointsShown(d, false), SAMPLE_POINTS).map((c) => c.text)).toContain("The field points are hidden: the drawing shows the plan only.");
    const hid = (setFieldPointsHidden(d, [id(3), id(4)], true) as { doc: SurveyDocument }).doc;
    expect(compareDocuments(d, hid, SAMPLE_POINTS).map((c) => c.text)).toContain("2 field points were hidden on the drawing.");
  });

  it("offers to hide them from the checks, and shows a point's finding at the point", () => {
    const v = plan(shown());
    const all = Object.values(exceptionsFor(shown(), SAMPLE_POINTS, v.findings)).flat();
    expect(all.find((e) => e.code === "FIELD_POINTS_SHOWN")?.fieldPoints).toBe(true);
    const pointFinding = { code: "TEST_POINT", severity: "warning" as const, message: "A point to look at.", target: { kind: "point" as const, id: id(5) }, action: "Look at it.", blocks: [] };
    const listed = Object.values(exceptionsFor(sampleDocument(), SAMPLE_POINTS, [pointFinding])).flat();
    expect(listed.find((e) => e.code === "TEST_POINT")?.point).toBe(id(5));
  });
});

describe("review of stage 344", () => {
  it("keeps field labels clear of the plan's words and of each other where there's room", () => {
    const d = shown();
    const page = plan(d).sheet.pages[0]!;
    const own = page.items.filter((i): i is SceneText => i.kind === "text" && i.layer !== "FIELD_LABELS" && i.layer !== "SHEET" && i.layer !== "TITLE");
    const words = page.items.filter((i): i is SceneText => i.kind === "text" && i.layer === "FIELD_LABELS");
    expect(words.length).toBeGreaterThan(0);
    const clashes = words.filter((w) => own.some((o) => quadsOverlap(textQuad(w), textQuad(o))));
    expect(clashes).toEqual([]);
    // Thirty shots 2 m apart in a grid with a lot round them: their numbers find places clear of each other and of the lot's words.
    const row: SurveyPoint[] = Array.from({ length: 30 }, (_, k) => ({ id: `00000000-0000-4000-8000-${String(500 + k).padStart(12, "0")}`, pointId: String(500 + k), e: 500_005 + (k % 6) * 2, n: 600_005 + Math.floor(k / 6) * 2, z: null, code: null }));
    const dense = plan(setFieldPointsShown(sampleDocument(), true), [...SAMPLE_POINTS, ...row]).sheet.pages[0]!.items.filter((i): i is SceneText => i.kind === "text" && i.layer === "FIELD_LABELS");
    const pairs = dense.flatMap((a, i) => dense.slice(i + 1).filter((b) => quadsOverlap(textQuad(a), textQuad(b))));
    expect(pairs).toEqual([]);
  });

  it("finds a point's own sheet on a plan over several, whether or not its X is drawn", () => {
    const several: SurveyDocument = { ...sampleDocument(), settings: { ...sampleDocument().settings, severalSheets: true as const, scale: 200 } };
    const fronts = plan(several).sheet.pages.filter((p) => p.role === "front");
    expect(fronts.length).toBeGreaterThan(1);
    for (const lot of several.lots)
      for (const pid of lot.points) {
        const p = SAMPLE_POINTS.find((x) => x.id === pid)!;
        const at = placeOnSheets(fronts, p)!;
        const [x0, y0, x1, y1] = fronts[at.sheet]!.drawing!.area;
        expect(at.x >= x0 && at.x <= x1 && at.y >= y0 && at.y <= y1).toBe(true);
      }
  });

  it("says when there are too many points to mark, instead of saying nothing", () => {
    const many: SurveyPoint[] = Array.from({ length: 5_001 }, (_, k) => ({ id: `00000000-0000-4000-a000-${String(k).padStart(12, "0")}`, pointId: String(k + 1), e: 500_000 + (k % 100) * 2, n: 600_000 + Math.floor(k / 100) * 2, z: null, code: null }));
    const v = plan(setFieldPointsShown(emptyDocument(), true), many);
    expect(v.fieldPoints?.tooMany).toBe(true);
    expect(v.findings.some((f) => f.code === "FIELD_POINTS_TOO_MANY")).toBe(true);
  });

  it("never changes a place on a locked layer, or one that no longer holds the point chosen", () => {
    const d = sampleDocument();
    const lot = d.lots[0]!;
    const locked = { ...d, layers: { ...d.layers, BOUNDARY: { visible: true, locked: true } } };
    const r = reconnectPoint(locked, SAMPLE_POINTS, { owner: "lot", id: lot.id, index: 0 }, id(8));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problem).toBe("Its layer is locked: unlock it on the Layers tab first.");
    const moved = reconnectPoint(d, SAMPLE_POINTS, { owner: "lot", id: lot.id, index: 0 }, id(8), lot.points[1]);
    expect(moved.ok).toBe(false);
    const line = d.features.find((f) => f.points.length > (f.closed ? 3 : 2));
    if (line) expect(checkTakeOff({ ...d, layers: { ...d.layers, [line.layer]: { visible: true, locked: true } } }, line.id, 0)).toBe("Its layer is locked: unlock it on the Layers tab first.");
  });

  it("exports only the field points the drawing shows", () => {
    const v = plan(shown());
    const dxf = (doc: SurveyDocument) => writeDxf({ document: doc, points: SAMPLE_POINTS, lots: v.lots, crs: v.crs, scale: 500, projectName: "Sample", status: "Draft (synthetic test)" }).replace(/\r\n/g, "\n");
    expect(dxf(setFieldPointsShown(shown(), false))).not.toContain("FIELD_");
    const hid = (setFieldPointsHidden(shown(), [id(13)], true) as { doc: SurveyDocument }).doc;
    expect(dxf(hid).split("\n8\nFIELD_POINTS\n").length - 1).toBe(SAMPLE_POINTS.length - 1);
  });
});

describe("using another point, never moving one", () => {
  it("uses another surveyed point at a lot's corner and says so, and refuses its neighbour", () => {
    const d = sampleDocument();
    const lot = d.lots[0]!;
    const r = reconnectPoint(d, SAMPLE_POINTS, { owner: "lot", id: lot.id, index: 0 }, id(8));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.doc.lots[0]!.points[0]).toBe(id(8));
      expect(r.words).toMatch(/^Corner \d+ is now 8: the area, the legs and the checks are worked out again\.$/);
      expect(surveyDocumentSchema.safeParse(r.doc).success).toBe(true);
    }
    const neighbour = lot.points[1]!;
    const bad = reconnectPoint(d, SAMPLE_POINTS, { owner: "lot", id: lot.id, index: 0 }, neighbour);
    expect(bad.ok).toBe(false);
    expect(reconnectPoint(d, SAMPLE_POINTS, { owner: "lot", id: lot.id, index: 0 }, "00000000-0000-4000-8000-000000000999").ok).toBe(false);
    // The surveyed points are untouched.
    expect(SAMPLE_POINTS.find((p) => p.pointId === "1")!.e).toBe(500_000.0);
  });

  it("takes a point off a line only while the line keeps enough points", () => {
    const d = sampleDocument();
    const line = d.features.find((f) => !f.closed && f.points.length >= 3) ?? d.features[0]!;
    const minimum = line.closed ? 3 : 2;
    if (line.points.length > minimum) {
      expect(checkTakeOff(d, line.id, 0)).toBeNull();
      const next = structuredClone(d);
      applyTakeOff(next, line.id, 0);
      expect(next.features.find((f) => f.id === line.id)!.points).toHaveLength(line.points.length - 1);
    }
    const short = { ...d, features: [{ ...line, points: line.points.slice(0, minimum) }] };
    expect(checkTakeOff(short, line.id, 0)).toMatch(/keeps (two|three) points at least/);
  });
});
