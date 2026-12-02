/**
 * Stage 350 (ADR 0352): everything an old plan or deed shows, understood and put in its place. SYNTHETIC: a made-up lot of 20 by 10 m
 * whose north side is two legs, and a reader's answer faked here. No model is called.
 */
import { describe, expect, it, vi } from "vitest";
import { acceptDraft, applyReview, DraftOutputSchema, editableKey, itemWords, withEdits, type DraftOutput } from "../ai-draft";
import { emptyDocument, surveyDocumentSchema, unreviewed, type SurveyDocument } from "../document";
import { KEEP_KEY } from "../keep-keys";
import type { SurveyPoint } from "../parcel";
import { checkSurvey } from "../qc";
import { computeLots } from "../lots";
import { placeDetails, type PlacedDetail } from "./details-placement";

vi.mock("server-only", () => ({}));
const { SURVEY_READ_PROMPT, SURVEY_DRAFT_PROMPT } = await import("../../../server/ai/survey-drafter");

const pt = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null });
// 1 SW, 2 SE, 3 NE, 5 the north side's middle, 4 NW; 6 and 7 a road's edge west to east, north of the land.
const POINTS = [pt("1", 0, 0), pt("2", 20, 0), pt("3", 20, 10), pt("5", 10, 10), pt("4", 0, 10), pt("6", -5, 14), pt("7", 25, 14), pt("8", -5, 18), pt("9", 25, 18)];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const legOf = (a: { from: string; to: string }) => [a.from, a.to].map((x) => POINTS.find((p) => p.id === x)!.pointId).sort().join("-");

function plan(over: Partial<SurveyDocument> = {}): SurveyDocument {
  return { ...emptyDocument(), lots: [{ id: "lot-x", label: "X", sup: "", note: "", points: ["1", "2", "3", "5", "4"].map(id) }], ...over };
}
const empty = (): DraftOutput => ({ lots: [], roads: [], adjoining: [], fields: [], notes: [], questions: [], placed: [], legend: [] });
const read = (o: Partial<DraftOutput>, doc = plan()) => acceptDraft({ ...empty(), ...o }, { document: doc, points: POINTS, source: "ai_photo", brief: "", now: new Date("2026-12-02T08:00:00Z") });
const checks = (d: SurveyDocument) => checkSurvey({ points: POINTS, document: d, crs: null, crsConfirmed: false, lots: computeLots(POINTS, d.lots), surveyorProfile: false });
const detail = (kind: PlacedDetail["kind"], text: string, side: PlacedDetail["side"], order = 0) => ({ kind, text, side, order: order ? String(order) : "", evidence: text });
/** The same as the placement takes it. */
const placedAs = (kind: PlacedDetail["kind"], text: string, side: PlacedDetail["side"], order = 0): PlacedDetail => ({ kind, text, side, order, evidence: text });

describe("the details on an old plan, put where they belong", () => {
  it("labels each side's neighbours in order along it, together where there are more than legs, and Road where no road is drawn", () => {
    const r = read({
      placed: [
        detail("neighbour", "Land claimed by Mangala", "north", 1),
        detail("neighbour", "Land claimed by Perera", "north", 2),
        detail("neighbour", "Land claimed by Ranjith", "east", 1),
        detail("neighbour", "Land claimed by Silva", "south", 1),
        detail("neighbour", "land claimed by Fernando", "south", 2),
        detail("neighbour", "Road", "west", 1),
      ],
    });
    const labels = r.document.adjoining.map((a) => `${a.text} @ ${legOf(a)}`);
    // North, clockwise round the land, runs west to east: Mangala on 4-5, Perera on 5-3.
    expect(labels).toEqual(["Land claimed by Mangala @ 4-5", "Land claimed by Perera @ 3-5", "Land claimed by Ranjith @ 2-3", "Land claimed by Silva & land claimed by Fernando @ 1-2", "Road @ 1-4"]);
    for (const a of r.document.adjoining) expect(r.document.provenance[`adjoining:${a.id}`]).toEqual({ source: "ai_photo", reviewed: false });
    expect(r.accepted.find((a) => a.label.startsWith("Land claimed by Mangala"))?.label).toBe("Land claimed by Mangala, beside the north side between 5 and 4");
    expect(surveyDocumentSchema.safeParse(r.document).success).toBe(true);
  });

  it("leaves Road off a side where the plan draws a road, and never labels a side twice", () => {
    const withRoad = plan({ roads: [{ id: "road-1", name: "", edgeA: [id("6"), id("7")], edgeB: [id("8"), id("9")], width: "feet", start: "", end: "" }], adjoining: [{ id: "adj-0", text: "Land claimed by Ranjith", lot: "lot-x", from: id("2"), to: id("3") }] });
    const r = read({ placed: [detail("neighbour", "Road", "north", 1), detail("neighbour", "Land claimed by Ranjith", "east")] }, withRoad);
    expect(r.document.adjoining.map((a) => a.text)).toEqual(["Land claimed by Ranjith"]);
  });

  it("names the plan's one road and puts its direction texts at the ends they're on, and asks when it can't tell", () => {
    const withRoad = plan({ roads: [{ id: "road-1", name: "", edgeA: [id("6"), id("7")], edgeB: [id("8"), id("9")], width: "feet", start: "", end: "" }] });
    const r = read({ placed: [detail("road", "Janatha Mawatha", "north"), detail("road_from", "From 5th Lane", "east"), detail("road_to", "To Houses", "west")] }, withRoad);
    expect(r.document.roads[0]).toMatchObject({ name: "Janatha Mawatha", start: "To Houses", end: "From 5th Lane" });
    expect(r.roadEdits).toEqual(["road-1"]);
    // Taking the item out of the review puts the road's words back, and keeps the road.
    const back = applyReview(withRoad, r, { removed: new Set(["road:road-1"]), confirmed: new Set() });
    expect(back.roads).toEqual(withRoad.roads);
    // Both ends on the same side of the land: asked, not guessed.
    const unsure = read({ placed: [detail("road_from", "From 5th Lane", "north"), detail("road_to", "To Houses", "north")] }, withRoad);
    expect(unsure.document.roads[0]).toMatchObject({ start: "", end: "" });
    expect(unsure.questions.some((q) => q.includes("at the road's ends"))).toBe(true);
    // No road drawn: asked.
    expect(read({ placed: [detail("road", "Janatha Mawatha", "north")] }).questions.some((q) => q.includes("this plan draws none"))).toBe(true);
  });

  it("writes words along a side, and keeps a gate, a well, a building and notes for the surveyor to place", () => {
    const r = read({ placed: [detail("words", "Proposed Drain", "north"), detail("well", "Well", "north_west"), detail("gate", "Gate", "north"), detail("note", "Old fence removed", "inside")], legend: [{ code: "MW", meaning: "Masonry Wall" }] });
    expect(r.document.texts?.map((t) => [t.text, legOf({ from: t.at, to: t.along! })])).toEqual([["Proposed Drain", "3-5"]]);
    expect(r.document.provenance[`text:${r.document.texts![0]!.id}`]).toEqual({ source: "ai_photo", reviewed: false });
    expect(r.document.detailsRead).toEqual({
      at: "2026-12-02T08:00:00.000Z",
      toPlace: [
        { kind: "well", text: "Well", side: "north_west" },
        { kind: "gate", text: "Gate", side: "north" },
        { kind: "note", text: "Old fence removed", side: "inside" },
      ],
      legend: [{ code: "MW", meaning: "Masonry Wall" }],
    });
    // Each waits on the checks, to be placed or set aside in one press.
    const found = checks(r.document).filter((f) => f.code === "DETAILS_TO_PLACE");
    expect(found.map((f) => f.message)).toEqual([
      "The old plan shows Well on the north-west. Farbaek doesn't place it, since where it stands isn't measured.",
      "The old plan shows Gate on the north. Farbaek doesn't place it, since where it stands isn't measured.",
      "The old plan shows Old fence removed inside the land. Farbaek doesn't place it, since where it stands isn't measured.",
    ]);
    expect(found.every((f) => f.blocks.length === 0 && KEEP_KEY.test(f.keep!.key))).toBe(true);
    const kept = { ...r.document, kept: ["place:0"] };
    expect(checks(kept).filter((f) => f.code === "DETAILS_TO_PLACE")).toHaveLength(2);
    // A second read adds to the list, never takes from it.
    const again = read({ placed: [detail("gate", "Gate", "north"), detail("building", "Permanent building", "inside")] }, r.document);
    expect(again.document.detailsRead?.toPlace.map((t) => t.text)).toEqual(["Well", "Gate", "Old fence removed", "Permanent building"]);
  });

  it("asks rather than guesses: a side no leg faces, a neighbour between two sides, and a plan with no lot", () => {
    const r = read({ placed: [detail("neighbour", "Land claimed by Mangala", "north_east")] });
    expect(r.document.adjoining).toEqual([]);
    expect(r.questions[0]).toContain("on the north-east");
    const none = read({ placed: [detail("neighbour", "Land claimed by Mangala", "north")] }, emptyDocument());
    expect(none.document.adjoining).toEqual([]);
    expect(none.questions[0]).toContain("no side of the land here faces north");
  });

  it("labels only the land's outer sides on a plan of several lots", () => {
    // Two lots side by side, sharing the leg 5 to 10 down the middle.
    const p10 = pt("10", 10, 0);
    const pts = [...POINTS, p10];
    const doc = { ...emptyDocument(), lots: [{ id: "lot-a", label: "A", sup: "", note: "", points: [id("1"), p10.id, id("5"), id("4")] }, { id: "lot-b", label: "B", sup: "", note: "", points: [p10.id, id("2"), id("3"), id("5")] }] };
    const placed = placeDetails(doc, pts, [placedAs("neighbour", "Land claimed by Ranjith", "east"), placedAs("neighbour", "Land claimed by Mangala", "west")], (p, n) => `${p}-${n.replace(/\W/g, "").slice(0, 10)}`);
    expect(placed.document.adjoining.map((a) => `${a.text} @ ${a.lot}`)).toEqual(["Land claimed by Ranjith @ lot-b", "Land claimed by Mangala @ lot-a"]);
  });
});

describe("what the surveyor typed", () => {
  it("is never overwritten by a read: a different value is offered, and taken in one press", () => {
    const doc = plan();
    doc.sheet.landName = "Batadombagahawatta";
    doc.sheet.village = "Gonahena";
    doc.provenance["sheet.village"] = { source: "auto", reviewed: false };
    const r = read({ fields: [{ field: "landName", value: "Millagahawatta", evidence: "" }, { field: "village", value: "Gonahena South", evidence: "" }, { field: "statement", value: "The boundaries were surveyed as pointed out by the claimant", evidence: "" }, { field: "dsDivision", value: "Attanagalla", evidence: "" }] }, doc);
    expect(r.document.sheet.landName).toBe("Batadombagahawatta");
    expect(r.suggestions).toEqual([{ key: "sheet.landName", label: "Land called", value: "Millagahawatta", current: "Batadombagahawatta" }]);
    // Farbaek's own unchecked fill, the default statement and an empty field take what was read.
    expect(r.document.sheet.village).toBe("Gonahena South");
    expect(r.document.sheet.statement).toBe("The boundaries were surveyed as pointed out by the claimant");
    expect(r.document.sheet.dsDivision).toBe("Attanagalla");
    const taken = applyReview(doc, r, { removed: new Set(), confirmed: new Set(), adopted: new Set(["sheet.landName"]) });
    expect(taken.sheet.landName).toBe("Millagahawatta");
    expect(unreviewed(taken)).toContain("sheet.landName");
  });

  it("can change a read's words before saving, which checks it; dates and kinds are changed on the Plan step", () => {
    const r = read({ fields: [{ field: "landName", value: "Millagahawata", evidence: "" }], placed: [detail("neighbour", "Land claimed by Mangla", "north", 1)] });
    const adj = `adjoining:${r.document.adjoining[0]!.id}`;
    const edited = withEdits(applyReview(plan(), r, { removed: new Set(), confirmed: new Set() }), { "sheet.landName": "Millagahawatta", [adj]: "Land claimed by Mangala", "sheet.surveyDate": "2026-10-14" });
    expect(edited.sheet.landName).toBe("Millagahawatta");
    expect(itemWords(edited, adj)).toBe("Land claimed by Mangala");
    expect(edited.provenance["sheet.landName"]?.reviewed).toBe(true);
    expect(edited.sheet.surveyDate).toBe("");
    expect([editableKey("sheet.surveyDate"), editableKey("sheet.operation"), editableKey("sheet.previousPlan.by"), editableKey(adj)]).toEqual([false, false, true, true]);
  });
});

describe("the reader", () => {
  it("is asked for every detail, where it is by the north arrow, in English as a plan writes it", () => {
    expect(SURVEY_READ_PROMPT).toContain("Details with a place on the plan");
    expect(SURVEY_READ_PROMPT).toContain("Use the north arrow, not the way the page is turned.");
    expect(SURVEY_READ_PROMPT).toContain("written in English letters as a surveyor would spell it on the plan");
    expect(SURVEY_READ_PROMPT).toContain("never say where something stands in metres");
    expect(SURVEY_DRAFT_PROMPT).toContain("placed and legend: leave empty");
  });

  it("still takes an answer from before it, and never places details from a description", () => {
    expect(DraftOutputSchema.safeParse({ lots: [], roads: [], adjoining: [], fields: [], notes: [], questions: [] }).success).toBe(true);
    const brief = acceptDraft({ ...empty(), placed: [detail("neighbour", "Land claimed by Mangala", "north")] }, { document: plan(), points: POINTS, source: "ai_brief", brief: "x" });
    expect(brief.document.adjoining).toEqual([]);
  });
});

describe("after the review of stage 350", () => {
  it("keeps a 'placed, or not needed' answer alive on the checks, so a save never drops it", () => {
    const r = read({ placed: [detail("well", "Well", "north_west")] });
    const kept = checks({ ...r.document, kept: ["place:0"] }).find((f) => f.keep?.key === "place:0");
    expect(kept).toMatchObject({ code: "DETAILS_PLACED", keep: { key: "place:0", kept: true }, blocks: [] });
  });

  it("writes words only along a leg between two surveyed points, never at a corner Farbaek worked out", () => {
    // The north side's middle worked out by a tape offset: 10 m from 4 towards 3.
    const M = "00000000-0000-4000-8000-0000000000aa";
    const doc = plan({ constructed: [{ id: M, kind: "offset", name: "M1", from: id("4"), toward: id("3"), along: 10, out: 0 }], lots: [{ id: "lot-x", label: "X", sup: "", note: "", points: [id("1"), id("2"), id("3"), M, id("4")] }] });
    const r = read({ placed: [detail("words", "Proposed Drain", "north"), detail("neighbour", "Land claimed by Mangala", "north")] }, doc);
    expect(r.document.texts ?? []).toEqual([]);
    expect(r.questions.some((q) => q.includes('"Proposed Drain" on the north'))).toBe(true);
    // A label may stand beside a worked-out corner: the save maps it to its surveyed inputs.
    expect(r.document.adjoining.map((a) => a.text)).toEqual(["Land claimed by Mangala"]);
  });

  it("holds a value the surveyor confirmed, even Farbaek's default, and compares dates as dates", () => {
    const doc = plan();
    doc.provenance["sheet.operation"] = { source: "ai_brief", reviewed: true };
    doc.sheet.previousPlan.date = "01.05.2010";
    const r = read({ fields: [{ field: "operation", value: "subdivision", evidence: "" }, { field: "previousPlanDate", value: "01.05.2010", evidence: "" }] }, doc);
    expect(r.document.sheet.operation).toBe("resurvey");
    expect(r.suggestions?.map((x) => x.key)).toEqual(["sheet.operation"]);
  });

  it("takes a field read twice once, the first, and asks about the second", () => {
    const r = read({ fields: [{ field: "previousPlanNumber", value: "2933", evidence: "Plan No. 2933" }, { field: "previousPlanNumber", value: "806/1999", evidence: "Plan No. 806/1999" }] });
    expect(r.document.sheet.previousPlan.number).toBe("2933");
    expect(r.accepted.filter((a) => a.key === "sheet.previousPlan.number")).toEqual([{ key: "sheet.previousPlan.number", label: "Depicted in Plan No.: 2933", evidence: "Plan No. 2933" }]);
    expect(r.questions[0]).toContain("two ways, 2933 and 806/1999");
  });

  it("labels one neighbour once, however it was read, and Road beside a side with no road drawn there", () => {
    const withLabel = plan({ adjoining: [{ id: "adj-0", text: "Land claimed by Mangala", lot: "lot-x", from: id("5"), to: id("4") }] });
    expect(read({ placed: [detail("neighbour", "Mangala", "north")] }, withLabel).document.adjoining).toHaveLength(1);
    const twice = read({ placed: [detail("neighbour", "Land claimed by Ranjith", "east"), detail("neighbour", "Land claimed by Ranjith", "east")] });
    expect(twice.document.adjoining.map((a) => a.text)).toEqual(["Land claimed by Ranjith"]);
    // The road drawn is north of the land: a road beside the west is still labelled.
    const withRoad = plan({ roads: [{ id: "road-1", name: "", edgeA: [id("6"), id("7")], edgeB: [id("8"), id("9")], width: "feet", start: "", end: "" }] });
    expect(read({ placed: [detail("neighbour", "Road", "west"), detail("neighbour", "Road", "north")] }, withRoad).document.adjoining.map((a) => `${a.text} @ ${legOf(a)}`)).toEqual(["Road @ 1-4"]);
  });

  it("keeps what was read for each placed detail, to check a name spelled in English letters against its original", () => {
    const r = read({ placed: [{ kind: "neighbour", text: "Land claimed by Mangala", side: "north", order: "1", evidence: "මංගල ට අයිති ඉඩම" }] });
    expect(r.accepted.find((a) => a.key.startsWith("adjoining:"))?.evidence).toBe("මංගල ට අයිති ඉඩම");
  });
});
