/**
 * An old plan's figures, checked by tested code (stage 360, ADR 0365). SYNTHETIC: every lot here is made up for the test. Known answers
 * are worked by hand: a 30 by 20 m rectangle on the cardinal bearings is 600 m2, and a 30, 40, 50 m triangle is 600 m2.
 */
import { describe, expect, it } from "vitest";
import { bearingFromDeltas, formatDms, formatQuadrant, toDms } from "../angles";
import { autoDraft } from "../autodraft";
import { emptyDocument } from "../document";
import { fieldBookLots, parseFieldBook } from "../import/fieldbook";
import type { SurveyPoint } from "../parcel";
import {
  CROSSES_WHY,
  FiguresOutputSchema,
  UNIT_METRES,
  bearingHalfUnit,
  checkFigures,
  checkLot,
  coordinatesCsv,
  coordinatesForFile,
  cornerNames,
  figuresFieldBook,
  figuresRecordSchema,
  lotName,
  mergeFigures,
  numberSaid,
  readBearing,
  readDistance,
  unitFromPrinted,
  type FigureLot,
  type FiguresOutput,
  type FiguresRecord,
} from "./figures";

type Leg = FiguresOutput["lots"][number]["legs"][number];
const leg = (from: string, to: string, bearing: string, distance: string, clear: Leg["clear"] = "clear"): Leg => ({ from, to, bearing, distance, clear });
const lotOut = (label: string, legs: Leg[], extent = "", sup = ""): FiguresOutput["lots"][number] => ({ label, sup, extent, from: "table", file: "1", page: "2", part: "bottom", legs });
const out = (lots: FiguresOutput["lots"], more: Partial<FiguresOutput> = {}): FiguresOutput => ({ lots, coordinates: [], distanceUnit: "metres", north: "", scale: "", questions: [], ...more });

const RECTANGLE = [leg("1", "2", "90° 00' 00\"", "30.00"), leg("2", "3", "180° 00' 00\"", "20.00"), leg("3", "4", "270° 00' 00\"", "30.00"), leg("4", "1", "0° 00' 00\"", "20.00")];
const AT = "2026-12-17T10:00:00.000Z";

/** The sides of a ring of local corners, printed as a plan prints them: whole seconds, centimetres. */
function printed(corners: [number, number][], quadrant = false): Leg[] {
  return corners.map(([e, n], i) => {
    const [e2, n2] = corners[(i + 1) % corners.length]!;
    const deg = bearingFromDeltas(e2 - e, n2 - n)!;
    return leg(String(i + 1), String(((i + 1) % corners.length) + 1), quadrant ? formatQuadrant(deg) : formatDms(toDms(deg)), Math.hypot(e2 - e, n2 - n).toFixed(2));
  });
}
/** No two sides parallel, so one wrong figure has one explanation. */
const QUAD: [number, number][] = [
  [0, 0],
  [25.4, 12.1],
  [30.15, -18.25],
  [-4.8, -22.6],
];

const record = (lots: FiguresOutput["lots"], more: Partial<FiguresOutput> = {}): FiguresRecord => mergeFigures(out(lots, more), out(lots, more), AT).record;

describe("reading a printed figure", () => {
  it("reads a bearing with the marks a scan writes, and refuses what it can't be sure of", () => {
    expect(readBearing("123º 45’ 10”")?.degrees).toBeCloseTo(123 + 45 / 60 + 10 / 3600, 9);
    expect(readBearing("N 12° 30' E")?.degrees).toBeCloseTo(12.5, 9);
    expect(readBearing("S 12° 30' W")?.degrees).toBeCloseTo(192.5, 9);
    expect(readBearing("12° 75' 00\"")).toBeNull();
    expect(readBearing("about 45")).toBeNull();
    expect(readBearing("")).toBeNull();
  });

  it("reads a distance with the unit printed beside it, and nothing that could be read two ways", () => {
    expect(readDistance("24.35")).toEqual({ value: 24.35, decimals: 2, unit: null });
    expect(readDistance("24.35 m")).toEqual({ value: 24.35, decimals: 2, unit: "metre" });
    expect(readDistance("120 links")).toEqual({ value: 120, decimals: 0, unit: "link" });
    expect(readDistance("2.50 ch.")).toEqual({ value: 2.5, decimals: 2, unit: "chain" });
    // A decimal comma, chains and links together, a fraction, a word it doesn't know: asked about, never guessed.
    for (const bad of ["24,35", "2 ch 50 l", "24 1/2", "24.35 yds", "0", "-3.2", "abc", ""]) expect(readDistance(bad), bad).toBeNull();
  });

  it("takes a unit from the plan's own words only when they name one", () => {
    expect(unitFromPrinted("Distances in metres")).toBe("metre");
    expect(unitFromPrinted("Links")).toBe("link");
    expect(unitFromPrinted("")).toBeNull();
    expect(unitFromPrinted("feet and links")).toBeNull();
    expect(unitFromPrinted("scale of the plan")).toBeNull();
  });

  it("knows how far a bearing's rounding can turn a side", () => {
    const second = Math.PI / 180 / 3600;
    expect(bearingHalfUnit("123° 45' 10\"")).toBeCloseTo(0.5 * second, 15);
    expect(bearingHalfUnit("123° 45'")).toBeCloseTo(30 * second, 15);
    expect(bearingHalfUnit("N 12° 30' 15.5\" E")).toBeCloseTo(0.05 * second, 15);
    expect(bearingHalfUnit("123.75")).toBeCloseTo(0.005 * 3600 * second, 15);
  });

  it("holds the unit definitions: the international foot and Gunter's chain of 66 feet", () => {
    expect(UNIT_METRES.foot).toBe(0.3048);
    expect(UNIT_METRES.chain).toBeCloseTo(66 * 0.3048, 12);
    expect(UNIT_METRES.link).toBeCloseTo((66 * 0.3048) / 100, 12);
  });
});

describe("which file and page a reader says it read from", () => {
  it("reads the number alone, or with its word as some models write it", () => {
    for (const [said, n] of [["1", 1], [" 2 ", 2], ["File 1", 1], ["file 3", 3], ["File #2", 2], ["page 12", 12], ["Photo: 4", 4], ["1 of 2", 1]] as const) expect(numberSaid(said), said).toBe(n);
  });
  it("takes no number from a name, a longer number or nothing at all", () => {
    for (const said of [undefined, "", "first", "1863.jpg", "Plan No. 4", "old plan 2", "file"]) expect(numberSaid(said), String(said)).toBeNaN();
  });
});

describe("two reads set side by side", () => {
  it("keeps nothing beside a figure both reads give, however each wrote it", () => {
    const a = out([lotOut("X", RECTANGLE, "0 A. 0 R. 23.72 P.")]);
    const b = out([lotOut("x", [leg("1", "2", "90 00 00", "30.00"), leg("2", "3", "180°00'00\"", "20.00"), leg("3", "4", "270 00 00", "30.00"), leg("4", "1", "N 0° 00' 00\" E", "20.00")], "0 A. 0 R. 23.72 P.")]);
    const m = mergeFigures(a, b, AT);
    expect(m.record.reads).toBe(2);
    expect(m.record.unit).toBe("metre");
    expect(m.record.lots).toHaveLength(1);
    expect(m.record.lots[0]!.legs.every((g) => g.other === undefined)).toBe(true);
    expect(m.record.lots[0]!.otherExtent).toBeUndefined();
    expect(checkFigures(m.record)[0]!.differing).toBe(0);
    expect(figuresRecordSchema.safeParse(m.record).success).toBe(true);
  });

  it("keeps the second read's figure beside each one it gives differently", () => {
    const b = out([lotOut("X", [RECTANGLE[0]!, leg("2", "3", "180° 00' 00\"", "26.00"), leg("3", "4", "279° 00' 00\"", "30.00"), RECTANGLE[3]!], "0 A. 0 R. 28.72 P.")]);
    const lot = mergeFigures(out([lotOut("X", RECTANGLE, "0 A. 0 R. 23.72 P.")]), b, AT).record.lots[0]!;
    expect(lot.legs[1]!.other).toEqual({ distance: "26.00" });
    expect(lot.legs[2]!.other).toEqual({ bearing: "279° 00' 00\"" });
    expect(lot.legs[0]!.other).toBeUndefined();
    expect(lot.otherExtent).toBe("0 A. 0 R. 28.72 P.");
    expect(checkLot(lot, "metre").differing).toBe(3);
  });

  it("says when the reads count different sides, or only one found a lot", () => {
    const m = mergeFigures(out([lotOut("A", RECTANGLE)]), out([lotOut("A", RECTANGLE.slice(0, 3)), lotOut("B", RECTANGLE)]), AT);
    expect(m.record.lots.map((l) => [l.label, l.otherLegs, l.once])).toEqual([
      ["A", 3, undefined],
      ["B", undefined, true],
    ]);
    // Sides can't be set against each other when the counts differ, so none is marked as differing by guess.
    expect(m.record.lots[0]!.legs.every((g) => g.other === undefined)).toBe(true);
  });

  it("takes the less sure of the two reads for a side's clarity", () => {
    const b = out([lotOut("X", [leg("1", "2", "90° 00' 00\"", "30.00", "partly"), ...RECTANGLE.slice(1)])]);
    expect(mergeFigures(out([lotOut("X", RECTANGLE)]), b, AT).record.lots[0]!.legs[0]!.clear).toBe("partly");
  });

  it("one read alone is kept, and says it stands alone", () => {
    const m = mergeFigures(out([lotOut("X", RECTANGLE)]), null, AT);
    expect(m.record.reads).toBe(1);
    expect(m.record.lots[0]!.once).toBeUndefined();
  });

  it("drops empty rows and lots, caps what it keeps, and never lets a cell break a field book", () => {
    const many = Array.from({ length: 70 }, (_, i) => leg(String(i + 1), String(i + 2), "90° 00' 00\"", "1.00"));
    const m = mergeFigures(out([lotOut("Big", many), lotOut("Empty", [leg("", "", "", "")]), lotOut("X", [leg("1,\n2", "2", "90° 00' 00\"", "30.00"), ...RECTANGLE.slice(1)])]), null, AT);
    expect(m.record.lots.map((l) => l.label)).toEqual(["X"]);
    expect(m.dropped.join(" ")).toContain("Lot Big");
    expect(m.record.lots[0]!.legs[0]!.from).toBe("1 2");
    expect(figuresRecordSchema.safeParse(m.record).success).toBe(true);
  });

  it("points each lot at the kept source it was read from", () => {
    const m = mergeFigures(out([{ ...lotOut("X", RECTANGLE), file: "2", page: "3" }]), null, AT, 4);
    expect([m.record.lots[0]!.file, m.record.lots[0]!.page]).toEqual([6, 3]);
    // A scan the plan already listed keeps its place: this read's second file is the list's first.
    expect(mergeFigures(out([{ ...lotOut("X", RECTANGLE), file: "2", page: "1" }]), null, AT, [3, 1]).record.lots[0]!.file).toBe(1);
    expect(mergeFigures(out([{ ...lotOut("X", RECTANGLE), file: "9", page: "1" }]), null, AT, [3, 1]).record.lots[0]!.file).toBe(3);
    // A figure that isn't one is the first file's first page, never a crash.
    expect(mergeFigures(out([{ ...lotOut("X", RECTANGLE), file: "two", page: "" }]), null, AT).record.lots[0]).toMatchObject({ file: 1, page: 1 });
  });

  it("accepts what the reader's schema allows", () => {
    expect(FiguresOutputSchema.safeParse(out([lotOut("X", RECTANGLE)])).success).toBe(true);
    expect(FiguresOutputSchema.safeParse({ lots: [] }).success).toBe(false);
  });
});

describe("a lot worked out from its own figures", () => {
  it("closes a rectangle exactly and gives its area, beside the extent the plan prints", () => {
    const c = checkFigures(record([lotOut("X", RECTANGLE, "0 A. 0 R. 23.72 P.")]))[0]!;
    expect(c.drawable).toBe(true);
    expect(c.closes).toBe("exactly");
    expect(c.perimeterM).toBeCloseTo(100, 9);
    expect(c.areaM2).toBeCloseTo(600, 9);
    // 23.72 perches is 599.946 m2: the figures' 600 m2 is 0.009% away.
    expect(c.stated?.m2).toBeCloseTo(23.72 * 25.29285264, 6);
    expect(c.areaDiffPct).toBeLessThan(0.01);
    expect(c.hint).toBeNull();
    expect(c.shape).toHaveLength(4);
  });

  it("closes a 30, 40, 50 triangle within the rounding of its printed figures", () => {
    const c = checkFigures(record([lotOut("T", [leg("1", "2", "0° 00' 00\"", "40.00"), leg("2", "3", "90° 00' 00\"", "30.00"), leg("3", "1", "216° 52' 12\"", "50.00")])]))[0]!;
    expect(c.closes).toBe("within_rounding");
    expect(c.areaM2).toBeCloseTo(600, 2);
    expect(c.misclosure!.linear).toBeLessThan(c.misclosure!.roundingM);
    // The bound itself: three distances to the centimetre, three bearings to the second over 120 m.
    expect(c.misclosure!.roundingM).toBeCloseTo(0.015 + 120 * ((0.5 / 3600) * (Math.PI / 180)), 9);
  });

  it("a figure printed from true corners always closes within the bound, in either notation", () => {
    for (const quadrant of [false, true]) {
      const c = checkFigures(record([lotOut("Q", printed(QUAD, quadrant))]))[0]!;
      expect(c.closes, String(quadrant)).not.toBe("beyond_rounding");
      // Shoelace by hand over the same corners.
      const twice = QUAD.reduce((sum, [e, n], i) => sum + e * QUAD[(i + 1) % 4]![1] - QUAD[(i + 1) % 4]![0] * n, 0);
      expect(c.areaM2).toBeCloseTo(Math.abs(twice) / 2, 0);
    }
  });

  it("points at the one distance that alone explains a miss, and never changes it", () => {
    const legs = printed(QUAD);
    const right = legs[2]!.distance;
    legs[2] = { ...legs[2]!, distance: (Number(right) + 7).toFixed(2) };
    const rec = record([lotOut("Q", legs)]);
    const c = checkFigures(rec)[0]!;
    expect(c.closes).toBe("beyond_rounding");
    expect(c.misclosure!.linear).toBeCloseTo(7, 1);
    expect(c.hint).toMatchObject({ leg: 2, what: "distance" });
    expect(Math.abs(Number(c.hint!.wouldClose) - Number(right))).toBeLessThanOrEqual(0.03);
    // The record still holds what was read.
    expect(rec.lots[0]!.legs[2]!.distance).toBe(legs[2]!.distance);
  });

  it("points at a bearing with two figures changed places, and at one written backwards", () => {
    const legs = printed(QUAD);
    const right = readBearing(legs[1]!.bearing)!.degrees;
    for (const wrong of [right + 27, right + 180]) {
      const bad = legs.map((g, i) => (i === 1 ? { ...g, bearing: formatDms(toDms(wrong)) } : g));
      const c = checkFigures(record([lotOut("Q", bad)]))[0]!;
      expect(c.closes).toBe("beyond_rounding");
      expect(c.hint).toMatchObject({ leg: 1, what: "bearing" });
      // To the minute, and carrying the figures' rounding: near the right bearing, which is what a pointer to the paper needs.
      expect(c.hint!.wouldClose).toMatch(/^\d{3}\u00b0\d{2}\u2032$/);
      expect(Math.abs(readBearing(c.hint!.wouldClose)!.degrees - right)).toBeLessThan(2 / 60);
    }
  });

  it("points at nothing when two sides could each explain the miss", () => {
    // In a rectangle a long side is 6 m too long, or the side facing it 6 m too short: the figures can't say which.
    const c = checkFigures(record([lotOut("X", [RECTANGLE[0]!, leg("2", "3", "180° 00' 00\"", "26.00"), RECTANGLE[2]!, RECTANGLE[3]!])]))[0]!;
    expect(c.closes).toBe("beyond_rounding");
    expect(c.misclosure!.linear).toBeCloseTo(6, 9);
    expect(c.misclosure!.ratio).toBeCloseTo(106 / 6, 6);
    expect(c.hint).toBeNull();
  });

  it("doesn't work out a lot whose distances have no unit, and does once one is chosen", () => {
    const rec = record([lotOut("X", RECTANGLE)], { distanceUnit: "" });
    expect(rec.unit).toBeNull();
    expect(checkFigures(rec)[0]).toMatchObject({ needsUnit: true, drawable: false, areaM2: null, closes: null });
    const chosen = checkFigures({ ...rec, unit: "link" })[0]!;
    expect(chosen.drawable).toBe(true);
    expect(chosen.areaM2).toBeCloseTo(600 * 0.201168 * 0.201168, 9);
  });

  it("uses the unit printed beside a figure over the plan's own", () => {
    const c = checkFigures(record([lotOut("X", RECTANGLE.map((g) => ({ ...g, distance: `${g.distance} ft` })))]))[0]!;
    expect(c.perimeterM).toBeCloseTo(100 * 0.3048, 9);
  });

  it("counts a side it can't read, and doesn't draw from the rest", () => {
    const c = checkFigures(record([lotOut("X", [leg("1", "2", "9O° 00' 00\"", "30.00"), ...RECTANGLE.slice(1)])]))[0]!;
    expect(c).toMatchObject({ unread: 1, drawable: false, closes: null });
  });

  it("a side the surveyor has checked no longer counts as hard to read", () => {
    const rec = record([lotOut("X", [leg("1", "2", "90° 00' 00\"", "30.00", "unclear"), ...RECTANGLE.slice(1)])]);
    expect(checkFigures(rec)[0]!.unclear).toBe(1);
    const checked: FiguresRecord = { ...rec, lots: [{ ...rec.lots[0]!, legs: rec.lots[0]!.legs.map((g, i) => (i === 0 ? { ...g, checked: true } : g)) }] };
    expect(checkFigures(checked)[0]!.unclear).toBe(0);
  });
});

describe("a lot's corners", () => {
  const lot = (legs: Leg[]): FigureLot => record([lotOut("X", legs)]).lots[0]!;
  it("takes the plan's own corner names when every side joins the next and the last returns", () => {
    expect(cornerNames(lot(RECTANGLE))).toEqual({ ok: true, names: ["1", "2", "3", "4"], made: false });
  });
  it("numbers the corners of a plan that names none, and says it made them", () => {
    expect(cornerNames(lot(RECTANGLE.map((g) => ({ ...g, from: "", to: "" }))), "X-")).toEqual({ ok: true, names: ["X-1", "X-2", "X-3", "X-4"], made: true });
  });
  it("refuses sides that don't join, a ring that doesn't return, a corner named twice and a mix of named and unnamed", () => {
    const why = (legs: Leg[]) => {
      const c = cornerNames(lot(legs));
      return c.ok ? "" : c.why;
    };
    expect(why([RECTANGLE[0]!, leg("5", "3", "180° 00' 00\"", "20.00"), RECTANGLE[2]!, RECTANGLE[3]!])).toContain("Side 1 ends at 2, but side 2 starts at 5");
    expect(why(RECTANGLE.slice(0, 3))).toContain("not back at the first corner 1");
    expect(why([leg("1", "2", "90° 00' 00\"", "30.00"), leg("2", "1", "180° 00' 00\"", "20.00"), leg("1", "2", "270° 00' 00\"", "30.00"), leg("2", "1", "0° 00' 00\"", "20.00")])).toContain("named twice");
    expect(why([{ ...RECTANGLE[0]!, from: "", to: "" }, ...RECTANGLE.slice(1)])).toContain("Some sides name their corners");
    expect(why(RECTANGLE.slice(0, 2))).toContain("Only 2 sides");
  });
});

describe("the figures as a field book the tested import reads", () => {
  const said = { plan: "Plan No. 12/1990", sources: ["old-plan.pdf"] };
  const points = (text: string): SurveyPoint[] => parseFieldBook(text).points.map((p, i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, pointId: p.pointId, e: p.e, n: p.n, z: null, code: p.code }));

  it("writes one lot that the field book reads, closes and names", () => {
    const fb = figuresFieldBook(record([lotOut("X", RECTANGLE, "0 A. 0 R. 23.72 P.")]), [0], said);
    if (!fb.ok) throw new Error(fb.why);
    expect(fb.text.split("\n")[0]).toBe("# Farbaek field book: bearings and distances, unadjusted");
    expect(fb.text).toContain("Copied from an old plan (Plan No. 12/1990), read from old-plan.pdf. The figures are the old plan's, not a new survey's.");
    expect(fb.text).toContain("it doesn't say which north they are from");
    expect(fb.text).toContain("assumed point on local coordinates");
    const read = parseFieldBook(fb.text);
    expect(read.issues.filter((x) => x.severity === "error")).toEqual([]);
    expect(read.points.map((p) => [p.pointId, Number(p.e.toFixed(6)), Number(p.n.toFixed(6))])).toEqual([
      ["1", 1000, 1000],
      ["2", 1030, 1000],
      ["3", 1030, 980],
      ["4", 1000, 980],
    ]);
    // The last side returns to the first corner: the import's own closure check, by the same tested code.
    expect(read.checks).toHaveLength(1);
    expect(read.checks[0]!.linear).toBeLessThan(1e-9);
    expect(read.lots).toEqual([{ line: expect.any(Number), label: "X", sup: "", corners: ["1", "2", "3", "4"] }]);
    expect(fieldBookLots(fb.text)).toHaveLength(1);
  });

  it("draws that lot by its own name, waiting for the surveyor's check", () => {
    const fb = figuresFieldBook(record([lotOut("B", RECTANGLE, "", "1")]), [0], said);
    if (!fb.ok) throw new Error(fb.why);
    const pts = points(fb.text);
    const drafted = autoDraft({ points: pts, document: emptyDocument(), rings: fieldBookLots(fb.text) });
    expect(drafted.document.lots).toHaveLength(1);
    expect(drafted.document.lots[0]).toMatchObject({ label: "B", sup: "1", points: pts.map((p) => p.id) });
    expect(drafted.document.provenance["lot:lot-1"]).toEqual({ source: "auto", reviewed: false });
    expect(drafted.drawn[0]).toBe("Lot B1 through its 4 corners (1, 2, 3, 4), as the field book states them.");
  });

  it("writes links in metres and keeps the printed figure beside each", () => {
    const fb = figuresFieldBook(record([lotOut("X", RECTANGLE)], { distanceUnit: "links", north: "Magnetic North 1987" }), [0], said);
    if (!fb.ok) throw new Error(fb.why);
    expect(fb.text).toContain("# Distances printed in links are written here in metres (1 link = 0.201168 m).");
    expect(fb.text).toContain("it gives its north as: Magnetic North 1987");
    expect(fb.text).toContain("# as printed: 30.00 links\nleg,1,2,90° 00' 00\",6.03504,");
    expect(parseFieldBook(fb.text).points[1]!.e).toBeCloseTo(1000 + 30 * 0.201168, 9);
  });

  it("joins a second lot only through a corner the old plan names in both", () => {
    const b = [leg("2", "5", "90° 00' 00\"", "10.00"), leg("5", "6", "180° 00' 00\"", "20.00"), leg("6", "3", "270° 00' 00\"", "10.00"), leg("3", "2", "0° 00' 00\"", "20.00")];
    const apart = [leg("20", "21", "90° 00' 00\"", "10.00"), leg("21", "22", "180° 00' 00\"", "10.00"), leg("22", "23", "270° 00' 00\"", "10.00"), leg("23", "20", "0° 00' 00\"", "10.00")];
    const fb = figuresFieldBook(record([lotOut("A", RECTANGLE), lotOut("B", b), lotOut("C", apart)]), [0, 1, 2], said);
    if (!fb.ok) throw new Error(fb.why);
    expect(fb.drawn).toEqual(["A", "B"]);
    expect(fb.leftOut).toEqual([{ lot: "C", why: expect.stringContaining("shares no named corner") }]);
    const read = parseFieldBook(fb.text);
    expect(read.issues.filter((x) => x.severity === "error")).toEqual([]);
    expect(read.points.map((p) => p.pointId)).toEqual(["1", "2", "3", "4", "5", "6"]);
    // Lot B closes back on corners lot A reached: two checks more, both exact here.
    expect(read.checks).toHaveLength(3);
    const drafted = autoDraft({ points: points(fb.text), document: emptyDocument(), rings: fieldBookLots(fb.text) });
    expect(drafted.document.lots.map((l) => l.label)).toEqual(["A", "B"]);
  });

  it("starts a later lot at whichever of its corners is already known", () => {
    // Lot B's table begins at corner 5, which lot A never reached: its sides are walked from corner 2.
    const b = [leg("5", "6", "180° 00' 00\"", "20.00"), leg("6", "3", "270° 00' 00\"", "10.00"), leg("3", "2", "0° 00' 00\"", "20.00"), leg("2", "5", "90° 00' 00\"", "10.00")];
    const fb = figuresFieldBook(record([lotOut("A", RECTANGLE), lotOut("B", b)]), [0, 1], said);
    if (!fb.ok) throw new Error(fb.why);
    const read = parseFieldBook(fb.text);
    expect(read.issues.filter((x) => x.severity === "error")).toEqual([]);
    expect(read.points.find((p) => p.pointId === "5")).toMatchObject({ e: 1040, n: 1000 });
    expect(read.lots![1]).toMatchObject({ label: "B", corners: ["5", "6", "3", "2"] });
  });

  it("keeps the numbers of two unnamed lots apart, and draws only the first", () => {
    const bare = RECTANGLE.map((g) => ({ ...g, from: "", to: "" }));
    const fb = figuresFieldBook(record([lotOut("A", bare), lotOut("B", bare)]), [0, 1], said);
    if (!fb.ok) throw new Error(fb.why);
    expect(fb.drawn).toEqual(["A"]);
    expect(fb.text).toContain("start,A-1,1000,1000");
    expect(fb.leftOut[0]!.lot).toBe("B");
  });

  it("refuses when nothing chosen can be drawn, with the reason", () => {
    const noUnit = record([lotOut("X", RECTANGLE)], { distanceUnit: "" });
    expect(figuresFieldBook(noUnit, [0], said)).toEqual({ ok: false, why: "The unit of its distances isn't known yet." });
    expect(figuresFieldBook(noUnit, [], said)).toEqual({ ok: false, why: "Choose at least one lot to draw." });
    expect(figuresFieldBook(noUnit, [7], said)).toEqual({ ok: false, why: "Choose at least one lot to draw." });
  });

  it("writes a listed coordinate table as a points file, for the surveyor to import under the grid they confirm", () => {
    // A plain figure the reader saw clearly goes in the file. One that could be read two ways, or was faint, stays on the screen.
    const rec = mergeFigures(
      out([], {
        coordinates: [
          { point: "A", northing: "512345.67", easting: "498765.43", clear: "clear" },
          { point: "B", northing: "512,345.67", easting: "498 765.43", clear: "clear" },
          { point: "C", northing: "512345.67", easting: "498765.43", clear: "partly" },
        ],
      }),
      null,
      AT,
    ).record;
    expect(rec.coordinates[1]).toMatchObject({ northing: "512,345.67", easting: "498 765.43" });
    expect(coordinatesCsv(rec)).toBe("point,northing,easting\nA,512345.67,498765.43\n");
    expect(coordinatesForFile(rec).held).toBe(2);
  });
});

describe("the field book's lot line", () => {
  const book = (...lines: string[]) => ["# Farbaek field book: bearings and distances, unadjusted", "start,1,1000,1000", "leg,1,2,90 00 00,30,", "leg,2,3,180 00 00,20,", "leg,3,4,270 00 00,30,", ...lines].join("\n");
  it("reads a lot through points the legs reach, wherever the line stands", () => {
    expect(parseFieldBook(book("lot,7,A,1,2,3,4")).lots).toEqual([{ line: 6, label: "7", sup: "A", corners: ["1", "2", "3", "4"] }]);
    const above = ["# Farbaek field book: bearings and distances, unadjusted", "lot,X,,1,2,3", "start,1,1000,1000", "leg,1,2,90 00 00,30,", "leg,2,3,180 00 00,20,"].join("\n");
    expect(parseFieldBook(above).lots?.[0]?.corners).toEqual(["1", "2", "3"]);
  });
  it("refuses a lot through a point nobody knows, with too few corners, or naming one twice", () => {
    const errors = (line: string) => parseFieldBook(book(line)).issues.filter((x) => x.severity === "error").map((x) => x.message);
    expect(errors("lot,X,,1,2,9")[0]).toContain("corner 9 isn't a point");
    expect(errors("lot,X,,1,2")[0]).toContain("at least three corners");
    expect(errors("lot,X,,1,2,3,1")[0]).toContain("named twice");
    expect(parseFieldBook(book("lot,X,,1,2,9")).lots).toBeUndefined();
  });
  it("leaves a field book without lot lines exactly as it was", () => {
    const read = parseFieldBook(book());
    expect(read.lots).toBeUndefined();
    expect(read.points).toHaveLength(4);
  });
  it("draws nothing by guess when a stated ring isn't an outline", () => {
    const pts: SurveyPoint[] = [
      [0, 0],
      [10, 10],
      [10, 0],
      [0, 10],
    ].map(([e, n], i) => ({ id: `00000000-0000-4000-8000-00000000000${i + 1}`, pointId: String(i + 1), e: e!, n: n!, z: null, code: "M" }));
    const drafted = autoDraft({ points: pts, document: emptyDocument(), rings: [{ label: "X", sup: "", corners: ["1", "2", "3", "4"] }] });
    expect(drafted.document.lots).toEqual([]);
    expect(drafted.notDrawn[0]).toContain("No lot X");
    // The same points with boundary-mark codes and no stated ring are still drawn the old way.
    expect(autoDraft({ points: pts, document: emptyDocument() }).document.lots).toHaveLength(1);
  });
});

describe("two copies that disagree are never settled silently", () => {
  const twice = (a: Partial<FiguresOutput>, b: Partial<FiguresOutput>) => mergeFigures(out([lotOut("X", RECTANGLE)], a), out([lotOut("X", RECTANGLE)], b), AT).record;

  it("takes the unit as read only where every copy names the same one", () => {
    expect(twice({ distanceUnit: "metres" }, { distanceUnit: "links" })).toMatchObject({ unit: null, unitPrinted: "metres", unitOther: "links" });
    expect(twice({ distanceUnit: "" }, { distanceUnit: "links" })).toMatchObject({ unit: null, unitPrinted: "links", unitOther: "" });
    expect(twice({ distanceUnit: "metres" }, { distanceUnit: "" })).toMatchObject({ unit: null, unitPrinted: "metres", unitOther: "" });
    const agreed = twice({ distanceUnit: "metres" }, { distanceUnit: "Metres." });
    expect(agreed.unit).toBe("metre");
    expect(agreed.unitOther).toBeUndefined();
    expect(mergeFigures(out([lotOut("X", RECTANGLE)], { distanceUnit: "links" }), null, AT).record.unit).toBe("link");
    // Until the unit is known, nothing is worked out: the same lot is 600 m2 in metres and 24.3 m2 in links.
    expect(checkFigures(twice({ distanceUnit: "metres" }, { distanceUnit: "links" }))[0]).toMatchObject({ needsUnit: true, drawable: false, areaM2: null });
  });

  it("names a unit only from a plain statement of it", () => {
    for (const [words, unit] of [["metres", "metre"], ["Distances in links", "link"], ["All measurements are in feet.", "foot"], ["m", "metre"], ["Chains", "chain"]] as const) expect(unitFromPrinted(words)).toBe(unit);
    for (const words of ["No unit printed; probably links", "not in metres", "Bearings from M.N.", "Scale 1 chain to an inch", "1 cm = 5 m", "metres and links", ""]) expect(unitFromPrinted(words)).toBeNull();
    // A 1 read as an l is not a unit.
    expect(readDistance("24.35l")).toBeNull();
  });

  it("keeps the other copy's north and scale beside the first's", () => {
    const r = twice({ north: "Grid North", scale: "1:500" }, { north: "Magnetic North", scale: "1:500" });
    expect(r).toMatchObject({ north: "Grid North", northOther: "Magnetic North", scale: "1:500" });
    expect(r.scaleOther).toBeUndefined();
  });

  it("sees an extent that differs only in its decimal point", () => {
    const pair = (a: string, b: string) => mergeFigures(out([lotOut("X", RECTANGLE, a)]), out([lotOut("X", RECTANGLE, b)]), AT).record.lots[0]!.otherExtent;
    expect(pair("0 A. 0 R. 23.72 P.", "0 A. 0 R. 2.372 P.")).toBe("0 A. 0 R. 2.372 P.");
    expect(pair("1.25 Ha", "12.5 Ha")).toBe("12.5 Ha");
    expect(pair("0.2140 Ha", "02.140 Ha")).toBe("02.140 Ha");
    // The same land written with other spacing is the same land.
    expect(pair("0 A. 0 R. 23.72 P.", "0A 0R 23.72P")).toBeUndefined();
  });

  it("keeps a corner the copies name differently, and counts it until the surveyor settles the side", () => {
    const b = [RECTANGLE[0]!, { ...RECTANGLE[1]!, to: "7" }, { ...RECTANGLE[2]!, from: "7" }, RECTANGLE[3]!];
    const r = mergeFigures(out([lotOut("X", RECTANGLE)]), out([lotOut("X", b)]), AT).record;
    expect(r.lots[0]!.legs[1]!.other).toEqual({ to: "7" });
    expect(r.lots[0]!.legs[2]!.other).toEqual({ from: "7" });
    expect(checkFigures(r)[0]!.differing).toBe(2);
    const ticked = { ...r, lots: [{ ...r.lots[0]!, legs: r.lots[0]!.legs.map((g) => ({ ...g, checked: true })) }] };
    expect(checkFigures(ticked)[0]!.differing).toBe(0);
  });

  it("keeps every side either copy found where they count them differently", () => {
    const r = mergeFigures(out([lotOut("X", RECTANGLE.slice(0, 3))]), out([lotOut("X", RECTANGLE)]), AT).record;
    expect(r.lots[0]!.legs).toHaveLength(4);
    expect(r.lots[0]!.otherLegs).toBe(3);
    expect(r.lots[0]!.legs.every((g) => g.other === undefined)).toBe(true);
  });

  it("keeps a side with no figures as a side still to read, so a lot never closes across the gap", () => {
    const bare = RECTANGLE.map((g) => ({ ...g, from: "", to: "" }));
    const gap = [bare[0]!, bare[1]!, { ...bare[2]!, bearing: "", distance: "" }, bare[3]!];
    const r = mergeFigures(out([lotOut("X", gap)]), out([lotOut("X", gap)]), AT).record;
    expect(r.lots[0]!.legs).toHaveLength(4);
    expect(checkFigures(r)[0]).toMatchObject({ unread: 1, drawable: false, closes: null, areaM2: null });
    expect(figuresFieldBook(r, [0], { plan: "", sources: [] }).ok).toBe(false);
  });

  it("keeps a coordinate the copies give differently, or only one found, out of the file", () => {
    const c = (point: string, northing: string, easting: string) => ({ point, northing, easting, clear: "clear" as const });
    const r = mergeFigures(out([], { coordinates: [c("A", "512345.67", "498765.43"), c("B", "512300.00", "498700.00")] }), out([], { coordinates: [c("A", "512845.67", "498765.43"), c("B", "512300.00", "498700.00"), c("C", "512200.00", "498600.00")] }), AT).record;
    expect(r.coordinates.map((x) => [x.point, x.other, x.once])).toEqual([
      ["A", { northing: "512845.67" }, undefined],
      ["B", undefined, undefined],
      ["C", undefined, true],
    ]);
    expect(coordinatesForFile(r).held).toBe(2);
    expect(coordinatesCsv(r)).toBe("point,northing,easting\nB,512300.00,498700.00\n");
  });

  it("doesn't guess at a comma in a figure, and keeps it as printed", () => {
    expect(readBearing("90,30")).toBeNull();
    const r = record([lotOut("X", [leg("1", "2", "90,30", "1,234.50"), ...RECTANGLE.slice(1)], "2,267 m²")]);
    expect(r.lots[0]!.legs[0]).toMatchObject({ bearing: "90,30", distance: "1,234.50" });
    expect(r.lots[0]!.extent).toBe("2,267 m²");
    expect(checkFigures(r)[0]!.unread).toBe(1);
  });
});

describe("setting lots beside each other", () => {
  const said = { plan: "", sources: [] };
  const SQUARE = [leg("1", "2", "90° 00' 00\"", "10.00"), leg("2", "3", "180° 00' 00\"", "10.00"), leg("3", "4", "270° 00' 00\"", "10.00"), leg("4", "1", "0° 00' 00\"", "10.00")];
  const errors = (text: string) => parseFieldBook(text).issues.filter((i) => i.severity === "error");

  it("leaves out a lot that numbers its corners from 1 again", () => {
    const book = figuresFieldBook(record([lotOut("A", RECTANGLE), lotOut("B", SQUARE)]), [0, 1], said);
    if (!book.ok) throw new Error(book.why);
    expect(book.drawn).toEqual(["A"]);
    expect(book.leftOut).toHaveLength(1);
    expect(book.leftOut[0]!.why).toMatch(/^Its figures put corner 2 20\.000 m from where lot A's figures put the corner of that name, more than the rounding of the figures explains/);
    expect(book.text).not.toContain("lot,B");
  });

  it("leaves out a lot whose figures give a shared side another length", () => {
    const b = [leg("2", "5", "90° 00' 00\"", "10.00"), leg("5", "6", "180° 00' 00\"", "25.00"), leg("6", "3", "270° 00' 00\"", "10.00"), leg("3", "2", "0° 00' 00\"", "25.00")];
    const book = figuresFieldBook(record([lotOut("A", RECTANGLE), lotOut("B", b)]), [0, 1], said);
    if (!book.ok) throw new Error(book.why);
    expect(book.drawn).toEqual(["A"]);
    expect(book.leftOut[0]!.why).toMatch(/corner 3 5\.000 m from where lot A's/);
  });

  it("draws a lot beside another where their figures agree, spelling a shared corner as the first lot does", () => {
    const a = RECTANGLE.map((g) => ({ ...g, from: `P${g.from}`, to: `P${g.to}` }));
    const b = [leg("p2", "P5", "90° 00' 00\"", "10.00"), leg("P5", "P6", "180° 00' 00\"", "20.00"), leg("P6", "P.3", "270° 00' 00\"", "10.00"), leg("P 3", "P2", "0° 00' 00\"", "20.00")];
    const book = figuresFieldBook(record([lotOut("A", a), lotOut("B", b)]), [0, 1], said);
    if (!book.ok) throw new Error(book.why);
    expect(book.drawn).toEqual(["A", "B"]);
    expect(book.joined).toEqual([]);
    expect(errors(book.text)).toEqual([]);
    expect(new Set(parseFieldBook(book.text).points.map((p) => p.pointId))).toEqual(new Set(["P1", "P2", "P3", "P4", "P5", "P6"]));
    expect(book.text).toContain("lot,B,,P2,P5,P6,P3");
  });

  it("says so when one corner name alone sets a lot beside another", () => {
    const b = [leg("3", "7", "90° 00' 00\"", "10.00"), leg("7", "8", "180° 00' 00\"", "10.00"), leg("8", "9", "270° 00' 00\"", "10.00"), leg("9", "3", "0° 00' 00\"", "10.00")];
    const book = figuresFieldBook(record([lotOut("A", RECTANGLE), lotOut("B", b)]), [0, 1], said);
    if (!book.ok) throw new Error(book.why);
    expect(book.drawn).toEqual(["A", "B"]);
    expect(book.joined).toEqual(["Lot B is set beside lot A by the one corner name they share (3). The figures can't confirm it is the same corner: check it on the paper."]);
  });

  it("doesn't draw a lot whose sides cross", () => {
    // The rectangle's corners taken 1, 2, 4, 3: a bow tie.
    const bow = [leg("1", "2", "90° 00' 00\"", "30.00"), leg("2", "4", "236° 18' 36\"", "36.06"), leg("4", "3", "90° 00' 00\"", "30.00"), leg("3", "1", "303° 41' 24\"", "36.06")];
    const r = record([lotOut("X", bow)]);
    expect(checkFigures(r)[0]).toMatchObject({ drawable: false, crosses: true, areaM2: null });
    expect(figuresFieldBook(r, [0], said)).toEqual({ ok: false, why: CROSSES_WHY });
  });

  it("calls an untitled lot by its place, and keeps made-up corner numbers short", () => {
    const bare = SQUARE.map((g) => ({ ...g, from: "", to: "" }));
    const r = record([lotOut("A", RECTANGLE), lotOut("", bare)]);
    expect(lotName(r, 1)).toBe("2");
    const book = figuresFieldBook(r, [1], said);
    if (!book.ok) throw new Error(book.why);
    expect(book.drawn).toEqual(["2"]);
    expect(book.text).toContain("lot,2,,L2-1,L2-2,L2-3,L2-4");
    const long = record([lotOut("A", RECTANGLE), lotOut("Lot 1 depicted in Plan No 2933 (part)", bare)]);
    expect(checkFigures(long)[1]!.corners).toMatchObject({ ok: true, names: ["L2-1", "L2-2", "L2-3", "L2-4"] });
    expect(errors((figuresFieldBook(long, [1], said) as { text: string }).text)).toEqual([]);
  });

  it("cleans a name saved from a browser before anything is checked or written", () => {
    const r = record([lotOut("X", RECTANGLE)]);
    const crafted = { ...r, lots: [{ ...r.lots[0]!, label: "X,Y\n#", legs: r.lots[0]!.legs.map((g, i) => (i === 1 ? { ...g, to: "3,4\n#" } : i === 2 ? { ...g, from: "3,4\n#" } : g)) }] };
    const saved = figuresRecordSchema.parse(crafted);
    expect(saved.lots[0]!.label).toBe("X Y #");
    expect(saved.lots[0]!.legs[1]!.to).toBe("3 4 #");
    const book = figuresFieldBook(saved, [0], said);
    if (!book.ok) throw new Error(book.why);
    expect(book.text.split("\n").filter((l) => l.startsWith("leg,")).every((l) => l.split(",").length === 6)).toBe(true);
    expect(errors(book.text)).toEqual([]);
  });

  it("takes bearings printed with every second at 00 as rounded to the minute", () => {
    const toTheMinute = checkFigures(record([lotOut("X", RECTANGLE)]))[0]!.misclosure!.roundingM;
    const toTheSecond = checkFigures(record([lotOut("X", [leg("1", "2", "90° 00' 01\"", "30.00"), ...RECTANGLE.slice(1)])]))[0]!.misclosure!.roundingM;
    expect(toTheMinute).toBeCloseTo(4 * 0.005 + (100 * (0.5 / 60) * Math.PI) / 180, 9);
    expect(toTheSecond).toBeCloseTo(4 * 0.005 + (100 * (0.5 / 3600) * Math.PI) / 180, 9);
  });
});
