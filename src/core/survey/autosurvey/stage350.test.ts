/**
 * Stage 350 (ADR 0352): everything an old plan or deed shows, understood and put in its place. SYNTHETIC: a made-up lot of 20 by 10 m
 * whose north side is two legs, and a reader's answer faked here. No model is called.
 */
import { describe, expect, it, vi } from "vitest";
import { acceptDraft, applyReview, BriefAnswerSchema, DraftOutputSchema, editableKey, itemWords, lotWordOff, replacedByDraft, withDivisionWord, withEdits, type DraftOutput } from "../ai-draft";
import { titleSentence } from "../description";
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
        detail("neighbour", "Land claimed by Jayasena", "north", 1),
        detail("neighbour", "Land claimed by Perera", "north", 2),
        detail("neighbour", "Land claimed by Rathnayake", "east", 1),
        detail("neighbour", "Land claimed by Silva", "south", 1),
        detail("neighbour", "land claimed by Fernando", "south", 2),
        detail("neighbour", "Road", "west", 1),
      ],
    });
    const labels = r.document.adjoining.map((a) => `${a.text} @ ${legOf(a)}`);
    // North, clockwise round the land, runs west to east: Jayasena on 4-5, Perera on 5-3.
    expect(labels).toEqual(["Land claimed by Jayasena @ 4-5", "Land claimed by Perera @ 3-5", "Land claimed by Rathnayake @ 2-3", "Land claimed by Silva & land claimed by Fernando @ 1-2", "Road @ 1-4"]);
    for (const a of r.document.adjoining) expect(r.document.provenance[`adjoining:${a.id}`]).toEqual({ source: "ai_photo", reviewed: false });
    expect(r.accepted.find((a) => a.label.startsWith("Land claimed by Jayasena"))?.label).toBe("Land claimed by Jayasena, beside the north side between 5 and 4");
    expect(surveyDocumentSchema.safeParse(r.document).success).toBe(true);
  });

  it("leaves Road off a side where the plan draws a road, and never labels a side twice", () => {
    const withRoad = plan({ roads: [{ id: "road-1", name: "", edgeA: [id("6"), id("7")], edgeB: [id("8"), id("9")], width: "feet", start: "", end: "" }], adjoining: [{ id: "adj-0", text: "Land claimed by Rathnayake", lot: "lot-x", from: id("2"), to: id("3") }] });
    const r = read({ placed: [detail("neighbour", "Road", "north", 1), detail("neighbour", "Land claimed by Rathnayake", "east")] }, withRoad);
    expect(r.document.adjoining.map((a) => a.text)).toEqual(["Land claimed by Rathnayake"]);
  });

  it("names the plan's one road and puts its direction texts at the ends they're on, and asks when it can't tell", () => {
    const withRoad = plan({ roads: [{ id: "road-1", name: "", edgeA: [id("6"), id("7")], edgeB: [id("8"), id("9")], width: "feet", start: "", end: "" }] });
    const r = read({ placed: [detail("road", "Temple Road", "north"), detail("road_from", "From Temple Road", "east"), detail("road_to", "To Houses", "west")] }, withRoad);
    expect(r.document.roads[0]).toMatchObject({ name: "Temple Road", start: "To Houses", end: "From Temple Road" });
    expect(r.roadEdits).toEqual(["road-1"]);
    // Taking the item out of the review puts the road's words back, and keeps the road.
    const back = applyReview(withRoad, r, { removed: new Set(["road:road-1"]), confirmed: new Set() });
    expect(back.roads).toEqual(withRoad.roads);
    // Both ends on the same side of the land: asked, not guessed.
    const unsure = read({ placed: [detail("road_from", "From Temple Road", "north"), detail("road_to", "To Houses", "north")] }, withRoad);
    expect(unsure.document.roads[0]).toMatchObject({ start: "", end: "" });
    expect(unsure.questions.some((q) => q.includes("at the road's ends"))).toBe(true);
    // No road drawn: asked.
    expect(read({ placed: [detail("road", "Temple Road", "north")] }).questions.some((q) => q.includes("this plan draws none"))).toBe(true);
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
    const r = read({ placed: [detail("neighbour", "Land claimed by Jayasena", "north_east")] });
    expect(r.document.adjoining).toEqual([]);
    expect(r.questions[0]).toContain("on the north-east");
    const none = read({ placed: [detail("neighbour", "Land claimed by Jayasena", "north")] }, emptyDocument());
    expect(none.document.adjoining).toEqual([]);
    expect(none.questions[0]).toContain("no side of the land here faces north");
  });

  it("labels only the land's outer sides on a plan of several lots", () => {
    // Two lots side by side, sharing the leg 5 to 10 down the middle.
    const p10 = pt("10", 10, 0);
    const pts = [...POINTS, p10];
    const doc = { ...emptyDocument(), lots: [{ id: "lot-a", label: "A", sup: "", note: "", points: [id("1"), p10.id, id("5"), id("4")] }, { id: "lot-b", label: "B", sup: "", note: "", points: [p10.id, id("2"), id("3"), id("5")] }] };
    const placed = placeDetails(doc, pts, [placedAs("neighbour", "Land claimed by Rathnayake", "east"), placedAs("neighbour", "Land claimed by Jayasena", "west")], (p, n) => `${p}-${n.replace(/\W/g, "").slice(0, 10)}`);
    expect(placed.document.adjoining.map((a) => `${a.text} @ ${a.lot}`)).toEqual(["Land claimed by Rathnayake @ lot-b", "Land claimed by Jayasena @ lot-a"]);
  });
});

describe("found reading plan photos on production (2026-12-02)", () => {
  const sentence = (d: SurveyDocument) => titleSentence(d.sheet, d.lots).map((r) => r.text).join("");

  it("writes a parent lot without the sentence's own word, and keeps a pattu's and a korale's words as printed", () => {
    const r = read({
      fields: [
        { field: "parentLots", value: "lot X", evidence: "of an allotment of land marked lot X" },
        { field: "pattu", value: "Ihala", evidence: "in Ihala Pattu" },
        { field: "korale", value: "Pahala", evidence: "of Pahala Korale" },
        { field: "village", value: "Galwatta", evidence: "situated at Galwatta Village" },
      ],
    });
    expect(r.document.sheet).toMatchObject({ parentLots: "X", pattu: "Ihala Pattu", korale: "Pahala Korale" });
    expect(sentence(r.document)).toContain("being resurvey of the existing boundaries of lot X situated at Galwatta Village in Ihala Pattu of Pahala Korale");
    expect(sentence(r.document)).not.toContain("lot lot");
    expect([lotWordOff("Lots 4 and 5"), lotWordOff("Lot No. 7B/3"), lotWordOff("lot"), lotWordOff("Lotus")]).toEqual(["4 and 5", "7B/3", "lot", "Lotus"]);
    // Only the word the plan prints: nothing added that wasn't read.
    expect([withDivisionWord("Ihala", "Ihala", "Pattu"), withDivisionWord("Pahala Korale", "of Pahala Korale", "Korale")]).toEqual(["Ihala", "Pahala Korale"]);
  });

  it("puts words a road carries beside the road, and other words beside the neighbour nearest their place", () => {
    // North, west to east: the road first, then Jayasena. The drain goes beside the road's leg, not the side's longest.
    const byRoad = read({ placed: [detail("neighbour", "Road", "north", 1), detail("neighbour", "Land claimed by Jayasena", "north", 2), detail("words", "Proposed Drain", "north")] });
    expect(byRoad.document.texts?.map((t) => legOf({ from: t.at, to: t.along! }))).toEqual(["4-5"]);
    // A drawn road: the leg nearest it.
    const pts = [...POINTS, pt("10", 2, 16), pt("11", 6, 16), pt("12", 2, 20), pt("13", 6, 20)];
    const drawn = plan({ roads: [{ id: "road-1", name: "", edgeA: [pts[9]!.id, pts[10]!.id], edgeB: [pts[11]!.id, pts[12]!.id], width: "feet", start: "", end: "" }] });
    const nearRoad = acceptDraft({ ...empty(), placed: [detail("words", "Proposed Drain", "north")] }, { document: drawn, points: pts, source: "ai_photo", brief: "", now: new Date("2026-12-02T08:00:00Z") });
    expect(nearRoad.document.texts?.map((t) => [...[t.at, t.along!].map((x) => pts.find((p) => p.id === x)!.pointId)].sort().join("-"))).toEqual(["4-5"]);
    // Words with a place along the side go beside the neighbour at that place.
    const byOrder = read({ placed: [detail("neighbour", "Land claimed by Jayasena", "north", 1), detail("neighbour", "Land claimed by Perera", "north", 2), detail("words", "Old fence", "north", 1)] });
    expect(byOrder.document.texts?.map((t) => legOf({ from: t.at, to: t.along! }))).toEqual(["4-5"]);
    // Nothing to go by: the side's longest leg, as before.
    expect(read({ placed: [detail("words", "Old fence", "north")] }).document.texts?.map((t) => legOf({ from: t.at, to: t.along! }))).toEqual(["3-5"]);
  });

  it("offers the earlier plan an old plan cites, for a plan that redraws the same survey, in one press", () => {
    const doc = plan({ lots: [{ id: "lot-x", label: "", sup: "", note: "", points: ["1", "2", "3", "5", "4"].map(id) }] });
    const cited = { lot: "X", parentLots: "lot 7B/3", planNumber: "512/1998", planDate: "03.06.1998", planBy: "S.T.Gunasekara", planByDesignation: "Licensed Surveyor", evidence: "being resurvey of the existing boundaries of lot 7B/3 in Plan No.512/1998" };
    expect(DraftOutputSchema.safeParse({ ...empty(), cited }).success).toBe(true);
    const r = read({ fields: [{ field: "parentLots", value: "lot X", evidence: "marked lot X" }], cited }, doc);
    // Read as the earlier plan of this land: its own lot is what's resurveyed.
    expect(r.document.sheet.parentLots).toBe("X");
    expect(r.redraw?.said).toBe("The old plan is itself a resurvey of lot 7B/3 in Plan No. 512/1998 dated 03.06.1998 made by S.T.Gunasekara, Licensed Surveyor.");
    expect(r.redraw?.lot).toEqual({ id: "lot-x", label: "X" });
    const kept = applyReview(doc, r, { removed: new Set(), confirmed: new Set() });
    expect(kept.sheet.previousPlan.number).toBe("");
    const taken = applyReview(doc, r, { removed: new Set(), confirmed: new Set(), redraw: true });
    expect(taken.sheet.parentLots).toBe("7B/3");
    expect(taken.sheet.previousPlan).toMatchObject({ number: "512/1998", date: "1998-06-03", by: "S.T.Gunasekara", byDesignation: "Licensed Surveyor" });
    expect(taken.lots[0]!.label).toBe("X");
    expect(sentence(taken)).toContain("marked lot X called");
    expect(sentence(taken)).toContain("resurvey of the existing boundaries of lot 7B/3 in Plan No.512/1998 dated 03.06.1998 made by S.T.Gunasekara, Licensed Surveyor");
    for (const k of ["sheet.parentLots", "sheet.previousPlan.number", "lot:lot-x"]) expect(taken.provenance[k]).toEqual({ source: "ai_photo", reviewed: false });
    expect(surveyDocumentSchema.safeParse(taken).success).toBe(true);
    // What the surveyor typed or checked isn't offered, and a brief cites nothing.
    const typed = structuredClone(doc);
    typed.sheet.previousPlan.number = "1234/2001";
    typed.provenance["sheet.previousPlan.number"] = { source: "ai_photo", reviewed: true };
    expect(read({ cited }, typed).redraw?.values.map((v) => v.key)).not.toContain("sheet.previousPlan.number");
    expect(acceptDraft({ ...empty(), cited }, { document: doc, points: POINTS, source: "ai_brief", brief: "lot X" }).redraw).toBeUndefined();
    // No plan number cited: nothing offered.
    expect(read({ cited: { ...cited, planNumber: "" } }, doc).redraw).toBeUndefined();
  });

  it("asks the reader for the cited plan apart, and for lots and divisions as the sentence writes them", () => {
    expect(SURVEY_READ_PROMPT).toContain('give it in "cited", with the old plan\'s own lot');
    expect(SURVEY_READ_PROMPT).toContain('"lot X" is X');
    expect(SURVEY_READ_PROMPT).toContain('"Ihala Pattu", "Pahala Korale"');
  });
});

describe("what the surveyor typed", () => {
  it("is never overwritten by a read: a different value is offered, and taken in one press", () => {
    const doc = plan();
    doc.sheet.landName = "Kosgahawatta";
    doc.sheet.village = "Galwatta";
    doc.provenance["sheet.village"] = { source: "auto", reviewed: false };
    const r = read({ fields: [{ field: "landName", value: "Delgahawatta", evidence: "" }, { field: "village", value: "Galwatta South", evidence: "" }, { field: "statement", value: "The boundaries were surveyed as pointed out by the claimant", evidence: "" }, { field: "dsDivision", value: "Medawala", evidence: "" }] }, doc);
    expect(r.document.sheet.landName).toBe("Kosgahawatta");
    expect(r.suggestions).toEqual([{ key: "sheet.landName", label: "Land called", value: "Delgahawatta", current: "Kosgahawatta" }]);
    // Farbaek's own unchecked fill, the default statement and an empty field take what was read.
    expect(r.document.sheet.village).toBe("Galwatta South");
    expect(r.document.sheet.statement).toBe("The boundaries were surveyed as pointed out by the claimant");
    expect(r.document.sheet.dsDivision).toBe("Medawala");
    const taken = applyReview(doc, r, { removed: new Set(), confirmed: new Set(), adopted: new Set(["sheet.landName"]) });
    expect(taken.sheet.landName).toBe("Delgahawatta");
    expect(unreviewed(taken)).toContain("sheet.landName");
  });

  it("can change a read's words before saving, which checks it; dates and kinds are changed on the Plan step", () => {
    const r = read({ fields: [{ field: "landName", value: "Delgahawata", evidence: "" }], placed: [detail("neighbour", "Land claimed by Jayasna", "north", 1)] });
    const adj = `adjoining:${r.document.adjoining[0]!.id}`;
    const edited = withEdits(applyReview(plan(), r, { removed: new Set(), confirmed: new Set() }), { "sheet.landName": "Delgahawatta", [adj]: "Land claimed by Jayasena", "sheet.surveyDate": "2026-10-21" });
    expect(edited.sheet.landName).toBe("Delgahawatta");
    expect(itemWords(edited, adj)).toBe("Land claimed by Jayasena");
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
    // A description has nowhere to put what only a photo shows (stage 364): neither its form nor its instructions name those parts.
    for (const part of ["placed", "legend", "cited"]) expect(BriefAnswerSchema.shape).not.toHaveProperty(part);
    expect(SURVEY_DRAFT_PROMPT).not.toMatch(/\b(?:placed|legend|cited)\b/);
  });

  it("still takes an answer from before it, and never places details from a description", () => {
    expect(DraftOutputSchema.safeParse({ lots: [], roads: [], adjoining: [], fields: [], notes: [], questions: [] }).success).toBe(true);
    const brief = acceptDraft({ ...empty(), placed: [detail("neighbour", "Land claimed by Jayasena", "north")] }, { document: plan(), points: POINTS, source: "ai_brief", brief: "x" });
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
    const r = read({ placed: [detail("words", "Proposed Drain", "north"), detail("neighbour", "Land claimed by Jayasena", "north")] }, doc);
    expect(r.document.texts ?? []).toEqual([]);
    expect(r.questions.some((q) => q.includes('"Proposed Drain" on the north'))).toBe(true);
    // A label may stand beside a worked-out corner: the save maps it to its surveyed inputs.
    expect(r.document.adjoining.map((a) => a.text)).toEqual(["Land claimed by Jayasena"]);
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
    const r = read({ fields: [{ field: "previousPlanNumber", value: "2933", evidence: "Plan No. 2933" }, { field: "previousPlanNumber", value: "512/1998", evidence: "Plan No. 512/1998" }] });
    expect(r.document.sheet.previousPlan.number).toBe("2933");
    expect(r.accepted.filter((a) => a.key === "sheet.previousPlan.number")).toEqual([{ key: "sheet.previousPlan.number", label: "Earlier plan No.: 2933", evidence: "Plan No. 2933" }]);
    expect(r.questions[0]).toContain("two ways, 2933 and 512/1998");
  });

  it("labels one neighbour once, however it was read, and Road beside a side with no road drawn there", () => {
    const withLabel = plan({ adjoining: [{ id: "adj-0", text: "Land claimed by Jayasena", lot: "lot-x", from: id("5"), to: id("4") }] });
    expect(read({ placed: [detail("neighbour", "Jayasena", "north")] }, withLabel).document.adjoining).toHaveLength(1);
    const twice = read({ placed: [detail("neighbour", "Land claimed by Rathnayake", "east"), detail("neighbour", "Land claimed by Rathnayake", "east")] });
    expect(twice.document.adjoining.map((a) => a.text)).toEqual(["Land claimed by Rathnayake"]);
    // The road drawn is north of the land: a road beside the west is still labelled.
    const withRoad = plan({ roads: [{ id: "road-1", name: "", edgeA: [id("6"), id("7")], edgeB: [id("8"), id("9")], width: "feet", start: "", end: "" }] });
    expect(read({ placed: [detail("neighbour", "Road", "west"), detail("neighbour", "Road", "north")] }, withRoad).document.adjoining.map((a) => `${a.text} @ ${legOf(a)}`)).toEqual(["Road @ 1-4"]);
  });

  it("keeps what was read for each placed detail, to check a name spelled in English letters against its original", () => {
    const r = read({ placed: [{ kind: "neighbour", text: "Land claimed by Jayasena", side: "north", order: "1", evidence: "මංගල ට අයිති ඉඩම" }] });
    expect(r.accepted.find((a) => a.key.startsWith("adjoining:"))?.evidence).toBe("මංගල ට අයිති ඉඩම");
  });
});

describe("found checking stage 350 on production after stage 352", () => {
  it("never says an old plan's photo replaces the road it only named, nor the labels it added beside the plan's", () => {
    const doc = plan({ roads: [{ id: "road-1", name: "", edgeA: [id("6"), id("7")], edgeB: [id("8"), id("9")], width: "feet", start: "", end: "" }], adjoining: [{ id: "adj-0", text: "Land claimed by Rathnayake", lot: "lot-x", from: id("2"), to: id("3") }] });
    const r = read({ placed: [detail("road", "Temple Road", "north"), detail("neighbour", "Land claimed by Silva", "south")] }, doc);
    const reviewed = applyReview(doc, r, { removed: new Set(), confirmed: new Set() });
    expect(reviewed.roads[0]?.name).toBe("Temple Road");
    expect(reviewed.adjoining.map((a) => a.text)).toEqual(["Land claimed by Rathnayake", "Land claimed by Silva"]);
    expect(replacedByDraft(doc, reviewed)).toEqual({ lots: 0, roads: 0, adjoining: 0 });
  });

  it("says what a description's own lot and road take the place of, and nothing once every drafted one is taken out", () => {
    const doc = plan({ roads: [{ id: "road-1", name: "Old Road", edgeA: [id("6"), id("7")], edgeB: [id("8"), id("9")], width: "feet", start: "", end: "" }], adjoining: [{ id: "adj-0", text: "Land claimed by Rathnayake", lot: "lot-x", from: id("2"), to: id("3") }] });
    const r = acceptDraft(
      {
        ...empty(),
        lots: [{ label: "A", sup: "", note: "", corners: ["1", "2", "3", "4"], evidence: "Lot A, points 1 2 3 4" }],
        roads: [{ name: "New Road", edgeA: ["6", "7"], edgeB: ["8", "9"], start: "", end: "", evidence: "New Road along 6 7 and 8 9" }],
      },
      { document: doc, points: POINTS, source: "ai_brief", brief: "Lot A, points 1 2 3 4. New Road along 6 7 and 8 9.", now: new Date("2026-12-02T08:00:00Z") },
    );
    const reviewed = applyReview(doc, r, { removed: new Set(), confirmed: new Set() });
    expect(replacedByDraft(doc, reviewed)).toEqual({ lots: 1, roads: 1, adjoining: 1 });
    const drafted = r.accepted.filter((a) => a.key.startsWith("lot:") || a.key.startsWith("road:")).map((a) => a.key);
    expect(drafted).toHaveLength(2);
    const kept = applyReview(doc, r, { removed: new Set(drafted), confirmed: new Set() });
    expect(replacedByDraft(doc, kept)).toEqual({ lots: 0, roads: 0, adjoining: 0 });
  });
});
