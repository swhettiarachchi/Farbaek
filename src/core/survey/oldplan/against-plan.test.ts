import { describe, expect, it } from "vitest";
import { bearingFromDeltas, formatDms, toDms } from "../angles";
import { emptyDocument, type SurveyDocument } from "../document";
import { area } from "../geometry";
import { KEEP_KEY } from "../keep-keys";
import type { SurveyPoint } from "../parcel";
import { buildPlan } from "../view";
import { againstFindings, againstKey, againstPlan, againstSentence, angleWords, readCoordinate, shiftSentence, sideSentence, turnSentence } from "./against-plan";
import type { FigureLeg, FigureLot, FiguresRecord } from "./figures";

/* Made-up land: a five-sided lot, with no two sides alike. Nobody's survey. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P = (n: number, e: number, north: number, name = String(n)): SurveyPoint => ({ id: id(n), pointId: name, e, n: north, z: null, code: null });
const LAND = [P(1, 1000, 1000), P(2, 1010, 1042), P(3, 1048, 1050), P(4, 1060, 1012), P(5, 1031, 990)];

const plan = (points: readonly SurveyPoint[] = LAND, lots?: SurveyDocument["lots"]): SurveyDocument => ({ ...emptyDocument(), lots: lots ?? [{ id: "lot-X", label: "X", sup: "", points: points.map((p) => p.id), note: "" }] });

const leg = (a: { e: number; n: number }, b: { e: number; n: number }, names: [string, string] = ["", ""], turn = 0): FigureLeg => ({
  from: names[0],
  to: names[1],
  bearing: formatDms(toDms((((bearingFromDeltas(b.e - a.e, b.n - a.n)! + turn) % 360) + 360) % 360)),
  distance: Math.hypot(b.e - a.e, b.n - a.n).toFixed(2),
  clear: "clear",
});
const lot = (ring: readonly SurveyPoint[], over: Partial<FigureLot> & { names?: boolean; turn?: number } = {}): FigureLot => {
  const { names, turn, ...rest } = over;
  return { label: "X", sup: "", extent: "", from: "table", file: 1, page: 1, part: "top_right", legs: ring.map((p, i) => leg(p, ring[(i + 1) % ring.length]!, names ? [p.pointId, ring[(i + 1) % ring.length]!.pointId] : ["", ""], turn ?? 0)), ...rest };
};
const record = (lots: FigureLot[], over: Partial<FiguresRecord> = {}): FiguresRecord => ({ at: "2026-12-19T00:00:00.000Z", reads: 2, unit: "metre", unitPrinted: "metres", north: "", scale: "", lots, coordinates: [], ...over });
const hectares = (ring: readonly SurveyPoint[]) => `${(area(ring) / 10_000).toFixed(4)} ha`;
const round = <T,>(l: readonly T[], k: number) => [...l.slice(k), ...l.slice(0, k)];

describe("the old plan's sides beside this survey's", () => {
  it("agrees side by side, whichever corner the old plan starts from and whichever way it runs", () => {
    for (const ring of [LAND, round(LAND, 2), [...LAND].reverse(), round([...LAND].reverse(), 3)]) {
      const a = againstPlan(plan(), LAND, record([lot(ring)]))!;
      expect(a.lots[0]!.plan).toEqual({ id: "lot-X", name: "X" });
      expect(a.lots[0]!.sides.map((s) => [s.from, s.state])).toEqual(ring.map((p) => [p.pointId, "agrees"]));
      expect(a.mark).toBe("");
      expect(a.differing).toEqual({ sides: 0, extents: 0, points: 0 });
    }
  });

  it("finds the turn between the two norths first, and says it", () => {
    const a = againstPlan(plan(), LAND, record([lot(LAND, { turn: -1.5 })]))!;
    expect(a.lots[0]!.turnDeg).toBeCloseTo(1.5, 3);
    expect(a.lots[0]!.sides.every((s) => s.state === "agrees")).toBe(true);
    expect(turnSentence(a.lots[0]!)).toContain("1\u00b030\u2032 more than the old plan's");
    expect(turnSentence({ turnDeg: 0.01 })).toBe("");
  });

  it("points at the one distance that differs, by how much, and leaves the others alone", () => {
    const l = lot(LAND);
    l.legs[2] = { ...l.legs[2]!, distance: (Number(l.legs[2]!.distance) - 1.4).toFixed(2) };
    const a = againstPlan(plan(), LAND, record([l]))!;
    expect(a.lots[0]!.sides.map((s) => s.state)).toEqual(["agrees", "agrees", "differs", "agrees", "agrees"]);
    expect(a.lots[0]!.sides[2]!.apartM).toBeCloseTo(1.4, 1);
    expect(sideSentence(a.lots[0]!.sides[2]!)).toContain("1.40 m longer now");
    expect(a.differing.sides).toBe(1);
  });

  it("one misread bearing is one difference, not a turn of the whole land", () => {
    const l = lot(LAND);
    l.legs[1] = { ...l.legs[1]!, bearing: "98\u00b012\u203200\u2033" };
    const a = againstPlan(plan(), LAND, record([l]))!;
    expect(Math.abs(a.lots[0]!.turnDeg!)).toBeLessThan(0.01);
    expect(a.lots[0]!.sides.map((s) => s.state)).toEqual(["agrees", "differs", "agrees", "agrees", "agrees"]);
  });

  it("allows for what the old plan's own rounding can hide: links to the whole link", () => {
    const l = lot(LAND);
    l.legs = l.legs.map((g) => ({ ...g, distance: String(Math.round(Number(g.distance) / 0.201168)) }));
    const a = againstPlan(plan(), LAND, record([l], { unit: "link" }))!;
    expect(a.lots[0]!.sides.every((s) => s.state === "agrees")).toBe(true);
  });

  it("goes by the corners' own numbers where they run in order, and a square lot keeps its way round", () => {
    const square = [P(11, 0, 0), P(12, 0, 30), P(13, 30, 30), P(14, 30, 0)];
    const doc = plan(square);
    const named = againstPlan(doc, square, record([lot(round(square, 1), { names: true })]))!;
    expect(named.lots[0]!.how).toBe("names");
    expect(named.lots[0]!.sides.map((s) => `${s.oldFrom}=${s.from}`)).toEqual(["12=12", "13=13", "14=14", "11=11"]);
    // Without numbers every way round fits a square by its distances: the one that turns the land least is the one.
    const bare = againstPlan(doc, square, record([lot(round(square, 2))]))!;
    expect(bare.lots[0]!.sides.map((s) => s.from)).toEqual(["13", "14", "11", "12"]);
    expect(Math.abs(bare.lots[0]!.turnDeg!)).toBeLessThan(0.001);
  });

  it("the same numbers on other marks don't make the same corners", () => {
    // The old plan numbers its corners 1 to 5 too, from another corner of the land.
    const old = round(LAND, 2).map((p, i) => ({ ...p, pointId: String(i + 1) }));
    const a = againstPlan(plan(), LAND, record([lot(old, { names: true })]))!;
    expect(a.lots[0]!.how).toBe("letter");
    expect(a.lots[0]!.sides.map((s) => [s.oldFrom, s.from, s.state])).toEqual([["1", "3", "agrees"], ["2", "4", "agrees"], ["3", "5", "agrees"], ["4", "1", "agrees"], ["5", "2", "agrees"]]);
  });

  it("says why when the sides can't be paired, and compares the extent alone", () => {
    const a = againstPlan(plan(), LAND, record([lot(LAND.slice(0, 4), { extent: "0.2140 Ha" })]))!;
    expect(a.lots[0]!.sides).toEqual([]);
    expect(a.lots[0]!.why).toContain("The old plan gives it 4 sides and this plan 5");
    expect(a.lots[0]!.extent).not.toBeNull();
  });

  it("flags an extent more than one percent apart, and not a closer one", () => {
    const m2 = buildPlan({ points: LAND, document: plan(), crsId: "local", crsConfirmation: null, surveyor: null, approval: null }).lots.sumAreaM2;
    const near = againstPlan(plan(), LAND, record([lot(LAND, { extent: `${(m2 * 1.004 / 10000).toFixed(4)} Ha` })]))!;
    expect(near.lots[0]!.extent!.differs).toBe(false);
    const far = againstPlan(plan(), LAND, record([lot(LAND, { extent: `${(m2 * 1.04 / 10000).toFixed(4)} Ha` })]))!;
    expect(far.lots[0]!.extent!.differs).toBe(true);
    expect(againstSentence(far)).toContain("One extent differs by more than 1%.");
  });

  it("a lot no name, number or shape ties to the plan is left alone", () => {
    const other = [P(21, 0, 0), P(22, 0, 9), P(23, 70, 4)];
    const two = [...LAND, P(31, 1100, 1000), P(32, 1100, 1020), P(33, 1140, 1010)];
    const doc = plan(two, [{ id: "lot-A", label: "A", sup: "", points: LAND.map((p) => p.id), note: "" }, { id: "lot-B", label: "B", sup: "", points: [id(31), id(32), id(33)], note: "" }]);
    const a = againstPlan(doc, two, record([lot(other, { label: "Q" })]))!;
    // Two lots that don't make one piece: there is no whole land to set it beside either.
    expect(a.lots[0]!.plan).toBeNull();
    expect(a.lots[0]!.why).toContain("aren't compared");
    expect(againstFindings(a, [])).toEqual([]);
  });

  it("a piece of the land that has the old lot's letter now isn't taken for the whole of it", () => {
    // Lot 1 of the old plan, divided since into 1 and 2: the old figures are the whole land's.
    const pieces = [
      { id: "one", label: "1", sup: "", points: [id(1), id(2), id(3)], note: "" },
      { id: "two", label: "2", sup: "", points: [id(1), id(3), id(4), id(5)], note: "" },
    ];
    const whole = againstPlan(plan(LAND, pieces), LAND, record([lot(LAND, { label: "1" })]))!.lots[0]!;
    expect(whole).toMatchObject({ how: "whole", plan: { id: "", name: "the whole land" } });
    expect(whole.sides.every((s) => s.state === "agrees")).toBe(true);
    // With no side read, its extent tells the same.
    const extentOnly = againstPlan(plan(LAND, pieces), LAND, record([{ ...lot(LAND, { label: "1" }), legs: [], extent: hectares(LAND) }]))!.lots[0]!;
    expect(extentOnly).toMatchObject({ how: "whole", extent: { differs: false } });
    // Unlike both, it is set beside neither, and why is said.
    const other = [P(21, 0, 0), P(22, 0, 200), P(23, 310, 220), P(24, 300, 0)];
    const none = againstPlan(plan(LAND, pieces), LAND, record([lot(other, { label: "1" })]))!;
    expect(none.lots[0]!.plan).toBeNull();
    expect(none.lots[0]!.why).toBe("Lot 1 on this plan has its letter, but neither its sides nor its extent, so its figures aren't compared.");
    expect(none.mark).toBe("");
  });

  it("a letter still ties two lots when their corners were counted differently and their extents are near", () => {
    const pieces = [
      { id: "x", label: "X", sup: "", points: LAND.map((p) => p.id), note: "" },
      { id: "y", label: "Y", sup: "", points: [id(4), id(5), id(6)], note: "" },
    ];
    const points = [...LAND, P(6, 1070, 980)];
    const four = { ...lot(LAND.slice(0, 4), { label: "X" }), extent: hectares(LAND) };
    const y = lot([points[3]!, points[4]!, points[5]!], { label: "Y" });
    const a = againstPlan(plan(points, pieces), points, record([four, y]))!;
    expect(a.lots[0]).toMatchObject({ how: "letter", plan: { id: "x" }, sides: [], extent: { differs: false } });
    expect(a.lots[0]!.why).toContain("4 sides and this plan 5");
    expect(a.lots[1]).toMatchObject({ how: "letter", plan: { id: "y" } });
  });

  it("nothing is compared on a plan drawn from the figures themselves, or on one that keeps none", () => {
    expect(againstPlan(plan(), LAND, record([lot(LAND)], { drawn: { at: "x", lots: ["X"] } }))).toBeNull();
    expect(againstPlan(plan(), LAND)).toBeNull();
  });
});

describe("the old plan's points beside this survey's", () => {
  const at = (p: SurveyPoint, dE = 0, dN = 0): FiguresRecord["coordinates"][number] => ({ point: p.pointId, northing: (p.n + dN).toFixed(3), easting: (p.e + dE).toFixed(3), clear: "clear" });

  it("says which numbers this survey has, which the plan uses, and which it doesn't have", () => {
    const points = [...LAND, P(9, 1200, 1200)];
    const a = againstPlan(plan(LAND), points, record([lot(LAND, { names: true })], { coordinates: [at(points[5]!), { point: "BM 2", northing: "1000.00", easting: "900.00", clear: "partly" }] }))!;
    expect(Object.fromEntries(a.points.map((p) => [p.name, p.on]))).toEqual({ "9": "surveyed", "BM 2": "absent", "1": "drawn", "2": "drawn", "3": "drawn", "4": "drawn", "5": "drawn" });
    expect(againstSentence(a)).toContain("6 of the old plan's 7 point numbers are in this survey, and 1 isn't.");
  });

  it("flags the one coordinate that is out, and takes a shift common to all of them as another origin", () => {
    const out = againstPlan(plan(), LAND, record([], { coordinates: LAND.map((p, i) => at(p, i === 3 ? 0.8 : 0)) }))!;
    expect(out.shift).toBeNull();
    expect(out.points.filter((p) => p.differs).map((p) => p.name)).toEqual(["4"]);
    const moved = againstPlan(plan(), LAND, record([], { coordinates: LAND.map((p) => at(p, 300, -125)) }))!;
    expect(moved.shift).toMatchObject({ points: 5 });
    expect(moved.points.some((p) => p.differs)).toBe(false);
    expect(shiftSentence(moved.shift)).toContain("325.00 m from this survey's for 5 points alike");
  });

  it("reads a coordinate only where it is plain", () => {
    expect(["1234.567", "1 234.50", "1,234,567.8", "-12.5", "498 120.25 E"].map(readCoordinate)).toEqual([1234.567, 1234.5, 1234567.8, -12.5, 498120.25]);
    expect(["", "12,34", "1.2.3", "about 12", "12 3"].map(readCoordinate)).toEqual([null, null, null, null, null]);
  });
});

describe("what the checks say", () => {
  const l = lot(LAND);
  l.legs[2] = { ...l.legs[2]!, distance: "12.00" };
  const doc: SurveyDocument = { ...plan(), detailsRead: { at: "2026-12-19T00:00:00.000Z", toPlace: [], legend: [], figures: record([l]) } };
  const view = (d: SurveyDocument) => buildPlan({ points: LAND, document: d, crsId: "local", crsConfirmation: null, surveyor: null, approval: null });

  it("holds approval until the surveyor says this survey's figures stand, and asks again when they change", () => {
    const f = view(doc).findings.find((x) => x.code === "OLD_PLAN_FIGURES_DIFFER")!;
    expect(f).toMatchObject({ severity: "professional_review", blocks: ["approval"] });
    expect(f.message).toContain("on 1 side.");
    expect(f.keep!.key).toMatch(KEEP_KEY);
    const said = { ...doc, kept: [f.keep!.key] };
    expect(view(said).findings.find((x) => x.code === "OLD_PLAN_FIGURES_DIFFER")).toMatchObject({ severity: "information", blocks: [] });
    const moved = LAND.map((p, i) => (i === 3 ? { ...p, e: p.e + 0.9 } : p));
    const again = buildPlan({ points: moved, document: said, crsId: "local", crsConfirmation: null, surveyor: null, approval: null }).findings.find((x) => x.code === "OLD_PLAN_FIGURES_DIFFER")!;
    expect(again.blocks).toEqual(["approval"]);
  });

  it("changes nothing on the plan, and says nothing of a plan whose points came from the old plan", () => {
    const was = JSON.stringify(doc);
    againstPlan(doc, LAND);
    expect(JSON.stringify(doc)).toBe(was);
    expect(buildPlan({ points: LAND, document: doc, crsId: "local", crsConfirmation: null, surveyor: null, approval: null, pointsFromOldPlan: true }).against).toBeUndefined();
  });

  it("keeps a key the save takes, and says an angle plainly", () => {
    expect(againstKey({ mark: "0123456789abcdef" })).toMatch(KEEP_KEY);
    expect([angleWords(1.5), angleWords(-0.25), angleWords(0.01)]).toEqual(["1\u00b030\u2032", "15\u2032", "36\u2033"]);
  });
});
