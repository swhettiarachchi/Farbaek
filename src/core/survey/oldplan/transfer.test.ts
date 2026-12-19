/**
 * The new plan set beside the old one, line by line (stage 361, ADR 0368), on the sheet the labelled Sample really composes.
 * SYNTHETIC names and numbers throughout: no line here is from a real plan.
 */
import { describe, expect, it } from "vitest";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { surveyDocumentSchema, type SurveyDocument } from "../document";
import { stepFor } from "../exceptions";
import { buildPlan } from "../view";
import { givenByKind } from "./inventory";
import type { LineKind, ReadLine } from "./lines";
import { scansWithNoLine, unlistedScans, FRAME_WORDS, OPEN_STATES, STATE_WORDS, TRANSFER_STATES, applyDecisions, atPrintedScale, comparedByHand, datesIn, findOnSheet, listGap, stoodFor, timesOnSheet, printedScale, lineAsNote, settleLine, sheetWords, statedOnFace, transferFinding, transferReport, transferSentence, wordsNotOnSheet, type TransferLine } from "./transfer";

const AT = "2026-12-18T10:00:00.000Z";
const view = (doc: SurveyDocument) => buildPlan({ points: SAMPLE_POINTS, document: doc, crsId: "EPSG:5235", crsConfirmation: "Confirmed (synthetic test)", surveyor: null, approval: null });

let n = 0;
const line = (words: string, kind: LineKind, more: Partial<ReadLine> = {}): ReadLine => ({ id: `t${++n}`, words, kind, clear: "clear", ...more });

/** The Sample with a list of an old plan's writing kept on it. */
function withLines(lines: ReadLine[], change: (d: SurveyDocument) => void = () => {}): SurveyDocument {
  const d = sampleDocument();
  d.detailsRead = { at: AT, toPlace: [], legend: [], inventory: lines };
  change(d);
  expect(surveyDocumentSchema.safeParse(d).success).toBe(true);
  return d;
}
const report = (doc: SurveyDocument) => view(doc).transfer!;
const stateOf = (doc: SurveyDocument, words: string): TransferLine => report(doc).lines.find((l) => l.words === words)!;

describe("what the new plan's sheet writes", () => {
  const sheet = sheetWords(view(sampleDocument()).sheet.pages);

  it("is found word for word, whatever the case, spacing or punctuation", () => {
    expect(findOnSheet(sheet, "PLAN No. SAMPLE-1")).toBe("title");
    expect(findOnSheet(sheet, "plan no sample 1")).toBe("title");
    expect(findOnSheet(sheet, "Scale:- 1:500")).toBe("title");
    expect(findOnSheet(sheet, "Sample Road")).toBe("drawing");
    expect(findOnSheet(sheet, "From Main Road")).toBe("drawing");
    expect(findOnSheet(sheet, "PLAN No. SAMPLE-2")).toBeNull();
    expect(findOnSheet(sheet, "?!")).toBeNull();
  });

  it("is read as a person reads it: a sentence drawn in pieces, a block drawn from the bottom up, a label wrapped over two lines", () => {
    // The title sentence is many small pieces of text, one for each field and the words between.
    expect(findOnSheet(sheet, "called SAMPLE WATTA being resurvey of the existing boundaries & sub division of lot B in Plan No. SAMPLE-0 dated 15.01.2020 made by A. Sample, Licensed Surveyor")).toBe("title");
    // The description's rows are drawn west first; on the paper north is read first.
    expect(findOnSheet(sheet, "Entire land bounded as follows North by :- Land of the sample neighbour East by :- Lot 2 in Plan No. SAMPLE-0")).toBe("title");
    expect(findOnSheet(sheet, "West by :- Land claimed by the sample owner")).toBe("title");
    // A neighbour's name is wrapped beside its side.
    expect(findOnSheet(sheet, "Land claimed by the sample owner", "drawing")).toBe("drawing");
    // A row of the Reference is a code and its meaning.
    expect(findOnSheet(sheet, "MW Masonry Wall")).toBe("title");
  });

  it("finds a letter or a code only as a piece of text that is that and nothing more", () => {
    expect(findOnSheet(sheet, "MW", "drawing")).toBe("drawing");
    expect(findOnSheet(sheet, "P", "drawing")).toBe("drawing");
    // A lot's letter with its raised figure is two pieces of one label.
    expect(findOnSheet(sheet, "B1", "drawing")).toBe("drawing");
    expect(findOnSheet(sheet, "B4", "drawing")).toBeNull();
    // The R of an extent in roods is not a lot called R, and a single figure inside a date is not that figure.
    expect(findOnSheet(sheet, "R")).toBeNull();
    expect(findOnSheet(sheet, "15")).toBeNull();
  });

  it("can be asked for one place: a name in the title block alone isn't on the drawing", () => {
    expect(findOnSheet(sheet, "North by :- Land of the sample neighbour", "drawing")).toBeNull();
    expect(findOnSheet(sheet, "SAMPLE PROVINCE", "drawing")).toBeNull();
    expect(findOnSheet(sheet, "SAMPLE PROVINCE", "title")).toBe("title");
  });

  it("says which words of a line it writes nowhere, as the paper writes them", () => {
    expect(wordsNotOnSheet(sheet, "called SAMPLE WATTA alias OTHERWATTA, of lot 9Z/4")).toEqual(["OTHERWATTA", "9Z/4"]);
    expect(wordsNotOnSheet(sheet, "called SAMPLE WATTA")).toEqual([]);
    // The words a sentence is built from aren't looked for one by one: two plans word the same fact differently.
    expect(wordsNotOnSheet(sheet, "of an on by SAMPLE")).toEqual([]);
    expect(wordsNotOnSheet(sheet, "depicted within the limits thereof, premises known as SAMPLE")).toEqual([]);
    expect(FRAME_WORDS.has("alias")).toBe(true);
    // A figure is always looked for, however short.
    expect(wordsNotOnSheet(sheet, "lot 7")).toEqual(["7"]);
    // A point's number in the schedule overleaf is not the plan writing that figure.
    expect(findOnSheet(sheet, "7")).toBeNull();
    expect(wordsNotOnSheet(sheet, "OTHERWATTA and OTHERWATTA", new Set(["otherwatta"]))).toEqual([]);
  });
});

describe("the report, line by line", () => {
  it("is absent on a plan that keeps no list of an old plan's writing", () => {
    expect(view(sampleDocument()).transfer).toBeUndefined();
    expect(transferReport(sampleDocument(), [])).toBeNull();
  });

  it("says a line is on the new plan where the sheet writes it", () => {
    const doc = withLines([line("PLAN No. SAMPLE-1", "plan_number"), line("SAMPLE DISTRICT", "heading"), line("Sample Road", "road"), line("Land of the sample neighbour", "neighbour"), line("MW", "feature"), line("P Permanent Building", "reference")]);
    const r = report(doc);
    expect(r.lines.map((l) => l.state)).toEqual(["carried", "carried", "carried", "carried", "carried", "carried"]);
    expect(stateOf(doc, "PLAN No. SAMPLE-1").where).toBe("in the title block");
    expect(stateOf(doc, "Sample Road").where).toBe("on the drawing");
    expect(r.open).toBe(0);
    expect(transferFinding(r)).toBeNull();
    expect(view(doc).findings.some((f) => f.code === "OLD_PLAN_NOT_CARRIED")).toBe(false);
  });

  it("says what isn't on it, and offers what one press can do", () => {
    const doc = withLines([line("Subject to a right of way 10 feet wide", "note"), line("Gate", "feature"), line("Land claimed by B. Elsewhere", "neighbour"), line("Sample Road", "road")], (d) => {
      d.detailsRead!.toPlace = [{ kind: "gate", text: "Gate", side: "north" }];
      d.roads = [];
    });
    expect(stateOf(doc, "Subject to a right of way 10 feet wide")).toMatchObject({ state: "missing", fix: "note" });
    expect(stateOf(doc, "Gate")).toMatchObject({ state: "missing", fix: "place" });
    expect(stateOf(doc, "Gate").why).toContain("isn't measured");
    expect(stateOf(doc, "Land claimed by B. Elsewhere")).toMatchObject({ state: "missing", why: "It isn't on the drawing." });
    // The road is named in the description still, and no longer drawn.
    expect(stateOf(doc, "Sample Road")).toMatchObject({ state: "missing", why: "Its words are in the title block, but it isn't on the drawing." });
    expect(stateOf(doc, "Sample Road").fix).toBeUndefined();
    expect(report(doc).open).toBe(4);
  });

  it("holds the plan's approval, never its draft print, while a line waits", () => {
    const doc = withLines([line("Subject to a right of way 10 feet wide", "note"), line("An old remark", "other"), line("A third", "other"), line("A fourth", "other")]);
    const v = view(doc);
    const f = v.findings.find((x) => x.code === "OLD_PLAN_NOT_CARRIED")!;
    expect(f.message).toBe("4 lines of the old plan's writing aren't settled on the new plan.");
    expect(f.detail).toContain('Note: "Subject to a right of way 10 feet wide" (not on the new plan)');
    expect(f.detail).toContain("and 1 more");
    expect(f.blocks).toEqual(["approval"]);
    expect(v.blocksApproval.some((x) => x.code === "OLD_PLAN_NOT_CARRIED")).toBe(true);
    expect(v.blocksExport.some((x) => x.code === "OLD_PLAN_NOT_CARRIED")).toBe(false);
    // The surveyor's list leads to where the lines are settled: their list on the Draft step.
    expect(stepFor(f)).toBe("draft");
    const one = transferFinding(report(withLines([line("Only this", "note")])))!;
    expect(one.message).toBe("1 line of the old plan's writing isn't settled on the new plan.");
  });

  it("says a line was hard to read until someone has looked, wherever it is", () => {
    const hard = line("SAMPLE PROVINCE", "heading", { clear: "partly" });
    const doc = withLines([hard]);
    expect(stateOf(doc, "SAMPLE PROVINCE")).toMatchObject({ state: "unclear", where: "in the title block" });
    expect(stateOf(settleLine(doc, hard.id, "right"), "SAMPLE PROVINCE").state).toBe("carried");
    // Confirming the detail it was read into is looking, too.
    const linked = line("Sample Village", "title", { clear: "unclear", for: ["sheet.village"] });
    const waits = withLines([linked], (d) => {
      d.provenance["sheet.village"] = { source: "ai_photo", reviewed: false };
    });
    expect(stateOf(waits, "Sample Village").state).toBe("unclear");
    waits.provenance["sheet.village"] = { source: "ai_photo", reviewed: true };
    expect(stateOf(waits, "Sample Village")).toMatchObject({ state: "carried", where: "in the title block" });
  });

  it("takes a line read into the plan's fields as carried in the plan's own words, and says when those aren't the paper's", () => {
    const title = line("in the village of Sample within Sample Pattu, Sample Korale", "title", { for: ["sheet.village", "sheet.pattu", "sheet.korale"] });
    const marks = (d: SurveyDocument) => {
      for (const k of ["sheet.village", "sheet.pattu", "sheet.korale", "sheet.previousPlan.date"]) d.provenance[k] = { source: "ai_photo", reviewed: false };
    };
    const doc = withLines([title], marks);
    // The Sample's sheet words its sentence its own way, so the line isn't there word for word.
    expect(findOnSheet(sheetWords(view(doc).sheet.pages), title.words)).toBeNull();
    expect(stateOf(doc, title.words)).toMatchObject({ state: "carried", where: "in the plan's own words" });

    const edited = withLines([title], (d) => {
      marks(d);
      d.sheet.village = "Elsewhere";
    });
    expect(stateOf(edited, title.words)).toMatchObject({ state: "differs", now: "Elsewhere" });
    expect(stateOf(settleLine(edited, title.id, "right"), title.words)).toMatchObject({ state: "carried", where: "in the plan's own words, as you checked it" });

    const emptied = withLines([title], (d) => {
      marks(d);
      d.sheet.village = "";
      d.sheet.pattu = "";
      d.sheet.korale = "";
    });
    expect(stateOf(emptied, title.words)).toMatchObject({ state: "missing", emptied: true, why: "It was read into the plan, and the field is empty now. Fill it in again, or leave it off." });
    // Saying it's right can't put back what isn't there.
    expect(stateOf(settleLine(emptied, title.id, "right"), title.words).state).toBe("missing");

    // A date is the same date however the paper writes it.
    const dated = line("dated 15.01.2020", "date", { for: ["sheet.previousPlan.date"] });
    expect(stateOf(withLines([dated], marks), dated.words).state).toBe("carried");
  });

  it("never lets a name the fields had no room for go unseen", () => {
    const title = line("called SAMPLE WATTA alias OTHERWATTA situated at Sample Village", "title", { for: ["sheet.landName", "sheet.village"] });
    const doc = withLines([title], (d) => {
      d.provenance["sheet.landName"] = { source: "ai_photo", reviewed: false };
      d.provenance["sheet.village"] = { source: "ai_photo", reviewed: false };
    });
    expect(stateOf(doc, title.words)).toMatchObject({ state: "differs", why: "This word of it isn't on the new plan: OTHERWATTA." });
    doc.sheet.alias = "OTHERWATTA";
    expect(stateOf(doc, title.words).state).toBe("carried");
  });

  it("says what a new survey changes on purpose, with the reason and what it prints instead", () => {
    const doc = withLines([line("Scale:- 1:2000", "scale"), line("Registered 4.5.2001", "stamp"), line("Containing in Extent 0 A. 1 R. 02.00 P.", "extent"), line("A. Other, Licensed Surveyor", "surveyor")]);
    expect(stateOf(doc, "Scale:- 1:2000")).toMatchObject({ state: "changed", why: "The new plan's scale is chosen for its paper and the land as surveyed now." });
    expect(stateOf(doc, "Scale:- 1:2000").now).toContain("Scale:- 1:500");
    expect(stateOf(doc, "Registered 4.5.2001").why).toContain("never copied");
    expect(stateOf(doc, "Containing in Extent 0 A. 1 R. 02.00 P.").now).toContain("Containing in Extent");
    expect(stateOf(doc, "A. Other, Licensed Surveyor").why).toContain("surveyor chosen for it");
    expect(report(doc).open).toBe(0);
  });

  it("expects the same plan made again to carry them, and says where it doesn't", () => {
    const same = withLines([line("Scale:- 1:2000", "scale"), line("Registered 4.5.2001", "stamp"), line("PLAN No. S-12", "plan_number"), line("A. Other, Licensed Surveyor", "surveyor")], (d) => {
      d.detailsRead!.as = "same";
    });
    expect(report(same).as).toBe("same");
    expect(stateOf(same, "Scale:- 1:2000")).toMatchObject({ state: "differs", why: "The new plan is drawn at another scale." });
    expect(stateOf(same, "Scale:- 1:2000").fix).toBeUndefined();
    expect(stateOf(same, "PLAN No. S-12")).toMatchObject({ state: "differs", fix: "note" });
    expect(stateOf(same, "PLAN No. S-12").now).toContain("SAMPLE-1");
    // A stamp is never copied, and a surveyor's name comes only from the surveyor's own profile.
    expect(stateOf(same, "Registered 4.5.2001").state).toBe("changed");
    expect(stateOf(same, "A. Other, Licensed Surveyor")).toMatchObject({ state: "changed" });
    expect(stateOf(same, "A. Other, Licensed Surveyor").why).toContain("never a name read off a paper");
  });

  it("draws the same plan at the scale the old plan prints, in one press, and then finds the scale line there", () => {
    const make = (scale: string) =>
      withLines([line("Scale:- 1:1000", "scale")], (d) => {
        d.detailsRead!.as = "same";
        d.detailsRead!.own = { planNumber: "S-12", scale };
      });
    const doc = make("1:1000");
    expect(printedScale(doc)).toBe(1000);
    expect(stateOf(doc, "Scale:- 1:1000")).toMatchObject({ state: "differs", fix: "scale", now: "Scale:- 1:500" });
    const drawn = atPrintedScale(doc)!;
    expect(drawn.settings.scale).toBe(1000);
    expect(stateOf(drawn, "Scale:- 1:1000")).toMatchObject({ state: "carried", where: "in the title block" });
    expect(atPrintedScale(drawn)).toBeNull();
    // Only a scale the paper prints plainly: nothing is worked out from words like these.
    for (const odd of ["", "One inch to a chain", "1:5", "1:500 (reduced)", "2:500"]) {
      expect(printedScale(make(odd))).toBeNull();
      expect(atPrintedScale(make(odd))).toBeNull();
    }
  });

  it("doesn't look on a new survey for the earlier plan the old plan's own title cites", () => {
    const title = line("called SAMPLE WATTA being resurvey of lot 4C/2 in Plan No. 806/1999 made by K. Elder", "title", { for: ["sheet.landName"] });
    const make = (as: "same" | "resurvey") =>
      withLines([title], (d) => {
        d.provenance["sheet.landName"] = { source: "ai_photo", reviewed: false };
        d.detailsRead!.own = { planNumber: "S-12", citedNumber: "806/1999", citedBy: "K. Elder", citedLots: "4C/2" };
        d.detailsRead!.as = as;
      });
    expect(stateOf(make("resurvey"), title.words).state).toBe("carried");
    expect(stateOf(make("same"), title.words)).toMatchObject({ state: "differs" });
    expect(stateOf(make("same"), title.words).why).toContain("4C/2");
  });

  it("never sets the old plan's own surveyor beside the earlier plan's, and finds a surveyor only in the surveyor's own block", () => {
    // The same plan made again: the field that held the old plan's surveyor now holds the surveyor of the plan it cites.
    const name = line("B. Former", "surveyor", { for: ["sheet.previousPlan.by"] });
    const town = line("Sample Village", "surveyor");
    const doc = withLines([name, town], (d) => {
      d.detailsRead!.as = "same";
      d.detailsRead!.own = { planNumber: "S-12", by: "B. Former", citedNumber: "S-3", citedBy: "C. Earlier" };
      d.sheet.previousPlan.number = "S-3";
      d.sheet.previousPlan.by = "C. Earlier";
      d.sheet.village = "Sample Village";
      d.provenance["sheet.previousPlan.by"] = { source: "ai_photo", reviewed: false };
    });
    expect(stateOf(doc, name.words)).toMatchObject({ state: "changed" });
    expect(stateOf(doc, name.words).why).toContain("never a name read off a paper");
    expect(stateOf(doc, name.words).now ?? "").not.toContain("C. Earlier");
    // A word of the old surveyor's address that is also the village's name isn't that surveyor carried.
    expect(findOnSheet(sheetWords(view(doc).sheet.pages), town.words)).toBe("title");
    expect(stateOf(doc, town.words).state).toBe("changed");
    expect(report(doc).open).toBe(0);

    // The same surveyor making the plan again: the new plan's own block prints the name and the address.
    const own = buildPlan({ points: SAMPLE_POINTS, document: doc, crsId: "EPSG:5235", crsConfirmation: "Confirmed (synthetic test)", surveyor: { name: "B. Former", designation: "Licensed Surveyor", registration: "", address: "1 Sample Lane, Sample Village", contact: "" }, approval: null });
    expect(own.transfer!.lines.find((l) => l.words === name.words)).toMatchObject({ state: "carried", where: "in the surveyor's block" });
    expect(own.transfer!.lines.find((l) => l.words === town.words)).toMatchObject({ state: "carried", where: "in the surveyor's block" });

    // A new survey cites the old plan's surveyor in its title: there in the plan's own words.
    const cited = withLines([name], (d) => {
      d.detailsRead!.own = { planNumber: "S-12", by: "B. Former" };
      d.sheet.previousPlan.by = "B. Former";
      d.provenance["sheet.previousPlan.by"] = { source: "ai_photo", reviewed: false };
    });
    expect(stateOf(cited, name.words)).toMatchObject({ state: "carried", where: "in the plan's own words" });
  });

  it("doesn't set a line beside a field the plan's kind has since given another fact, and still does beside one typed over", () => {
    // The old plan's own date, written as no whole date, was read into the earlier plan's date; the same plan made again cites another plan there.
    const dated = line("in the month of March 2019", "date", { for: ["sheet.previousPlan.date"] });
    const base = (d: SurveyDocument) => {
      d.detailsRead!.as = "same";
      d.detailsRead!.own = { planNumber: "S-12", planDate: "March 2019", citedNumber: "S-3", citedDate: "15.01.2020" };
      d.sheet.previousPlan.number = "S-3";
      d.provenance["sheet.previousPlan.date"] = { source: "ai_photo", reviewed: false };
    };
    const moved = withLines([dated], (d) => {
      base(d);
      d.sheet.previousPlan.date = "2020-01-15";
    });
    expect(givenByKind(moved, "sheet.previousPlan.date")).toBe(true);
    // It isn't a difference from the paper: the line simply isn't on the plan.
    expect(stateOf(moved, dated.words).state).toBe("missing");
    expect(stateOf(moved, dated.words).now ?? "").not.toBe("2020-01-15");

    // A date somebody typed there is theirs, and is still set beside the paper's.
    const typed = withLines([dated], (d) => {
      base(d);
      d.sheet.previousPlan.date = "2021-02-02";
    });
    expect(givenByKind(typed, "sheet.previousPlan.date")).toBe(false);
    expect(stateOf(typed, dated.words)).toMatchObject({ state: "differs", now: "2021-02-02" });
    // A detail the plan's kind doesn't fill is never moved on.
    expect(givenByKind(typed, "sheet.village")).toBeUndefined();
  });

  it("sets the old plan's extent beside the plan's own extent line, figure for figure, and offers to give it as stated", () => {
    const words = "Containing in Extent 0 A. 1 R. 02.00 P.";
    const extent = line(words, "extent", { for: ["sheet.statedExtent"] });
    const same = withLines([extent], (d) => {
      d.detailsRead!.as = "same";
      d.sheet.statedExtent = "0 A. 1 R. 02.00 P.";
      d.provenance["sheet.statedExtent"] = { source: "ai_photo", reviewed: false };
    });
    const before = stateOf(same, words);
    expect(before).toMatchObject({ state: "differs", fix: "extent" });
    expect(before.why).toBe("The new plan's extent line gives the extent its own points give. The old plan's extent is kept as the stated extent.");
    expect(before.now).toContain("Containing in Extent");

    // One press: the extent line gives the old plan's extent as stated, and the line is found there.
    const made = applyDecisions(same, { [extent.id]: "extent" });
    expect(made.done).toBe(1);
    expect(made.document.settings.deedExtentOnFace).toBe(true);
    expect(stateOf(made.document, words)).toMatchObject({ state: "carried", where: "on the extent line" });
    // It does nothing a second time.
    expect(applyDecisions(made.document, { [extent.id]: "extent" })).toMatchObject({ done: 0, undone: [words] });
    expect(statedOnFace(made.document)).toBeNull();

    // The same figures in another order are another extent.
    const turned = line("Containing in Extent 1 A. 0 R. 02.00 P.", "extent");
    expect(stateOf(withLines([turned], (d) => void (d.detailsRead!.as = "same")), turned.words).state).toBe("differs");
    // An extent Farbaek can't read is never offered for the face.
    const unread = withLines([extent], (d) => {
      d.detailsRead!.as = "same";
      d.sheet.statedExtent = "about an acre";
    });
    expect(stateOf(unread, words).fix).toBeUndefined();

    // With no lot the extent line is empty, and that is what is said.
    const bare = withLines([extent], (d) => {
      d.detailsRead!.as = "same";
      d.sheet.statedExtent = "0 A. 1 R. 02.00 P.";
      d.provenance["sheet.statedExtent"] = { source: "ai_photo", reviewed: false };
      d.lots = [];
      d.adjoining = [];
    });
    expect(stateOf(bare, words)).toMatchObject({ state: "differs", why: "The new plan has no lot yet, so its extent line is empty. The old plan's extent is kept as the stated extent." });
    expect(stateOf(bare, words).fix).toBeUndefined();
  });

  it("says why a row of the old plan's Reference isn't in the new plan's, and never offers it as a note", () => {
    const used = line("MW Masonry Wall", "reference");
    const unused = line("TP Telephone Post", "reference");
    const other = line("WF Wild Fig", "reference");
    const unknown = line("ZQ Sample Thing", "reference");
    const doc = withLines([line("Reference", "reference"), used, unused, other, unknown], (d) => {
      d.detailsRead!.legend = [{ code: "ZQ", meaning: "Sample Thing" }];
    });
    // The Sample's drawing has a wall coded MW, so its Reference prints the row.
    expect(stateOf(doc, "Reference").state).toBe("carried");
    expect(stateOf(doc, used.words).state).toBe("carried");
    expect(stateOf(doc, unused.words)).toMatchObject({ state: "missing", why: "The Reference lists the codes the drawing uses, and nothing on the new drawing is coded TP yet." });
    expect(stateOf(doc, other.words)).toMatchObject({ state: "differs", now: "WF Wire Fence" });
    expect(stateOf(doc, unknown.words)).toMatchObject({ state: "missing", why: "The plan's code list has no ZQ, so its Reference can't explain it." });
    for (const l of [unused, other, unknown]) expect(stateOf(doc, l.words).fix).toBeUndefined();
    // The surveyor's word still settles one.
    expect(stateOf(settleLine(doc, unused.id, "off"), unused.words).state).toBe("left");
  });

  it("takes what the old plan draws as on the new plan only where the drawing writes it, never for its words in the title block", () => {
    // Read into the bounded-as-follows sentence, and drawn beside the land on the paper.
    const neighbour = line("Land of the sample neighbour", "neighbour", { for: ["sheet.boundaries.north"] });
    const there = withLines([neighbour], (d) => void (d.provenance["sheet.boundaries.north"] = { source: "ai_photo", reviewed: false }));
    expect(stateOf(there, neighbour.words)).toMatchObject({ state: "carried", where: "on the drawing" });
    const gone = withLines([neighbour], (d) => {
      d.provenance["sheet.boundaries.north"] = { source: "ai_photo", reviewed: false };
      d.sheet.boundaries.north = "Land of the sample neighbour & Road";
      d.adjoining = d.adjoining.filter((a) => a.id !== "adj-north");
    });
    expect(stateOf(gone, neighbour.words)).toMatchObject({ state: "missing", why: "Its words are in the title block, but it isn't on the drawing." });

    // A label kept in the plan's record that the drawing doesn't write isn't on the drawing.
    const label = line("Land claimed by the sample owner and family", "neighbour", { for: ["adjoining:adj-west"] });
    const kept = withLines([label], (d) => {
      d.provenance["adjoining:adj-west"] = { source: "ai_photo", reviewed: false };
      d.adjoining.find((a) => a.id === "adj-west")!.text = "Land claimed by the sample owner and family";
    });
    expect(stateOf(kept, label.words)).toMatchObject({ state: "carried", where: "on the drawing" });
    // A lot is drawn as itself: the paper's words for it needn't be the drawing's.
    const lot = line("Lot B1 of this plan", "lot", { for: ["lot:lot-b1"] });
    const lotted = withLines([lot], (d) => void (d.provenance["lot:lot-b1"] = { source: "ai_photo", reviewed: false }));
    expect(stateOf(lotted, lot.words).state).not.toBe("missing");
  });

  it("says a detail the read put on the plan was taken off again", () => {
    const gone = line("Land claimed by C. Former", "neighbour", { for: ["adjoining:was-here"] });
    expect(stateOf(withLines([gone]), gone.words)).toMatchObject({ state: "missing", why: "It was put on the plan from the read, and has since been taken off." });
  });

  it("keeps the surveyor's word on a line, and takes it back", () => {
    const note = line("An old remark", "note");
    const doc = withLines([note, line("SAMPLE DISTRICT", "heading")]);
    const off = settleLine(doc, note.id, "off");
    expect(stateOf(off, "An old remark").state).toBe("left");
    expect(report(off).open).toBe(0);
    expect(report(off).counts).toMatchObject({ left: 1, carried: 1, missing: 0 });
    expect(surveyDocumentSchema.safeParse(off).success).toBe(true);
    const back = settleLine(off, note.id, null);
    expect(back.detailsRead!.settled).toBeUndefined();
    expect(stateOf(back, "An old remark").state).toBe("missing");
    // A line the plan doesn't keep can't be settled.
    expect(settleLine(doc, "t999", "off")).toBe(doc);
  });

  it("takes the surveyor's word that a line is on the plan another way, but never for a stamp or a field left empty", () => {
    const well = line("Well", "feature");
    const stamp = line("Registered 4.5.2001", "stamp");
    const doc = withLines([well, stamp], (d) => {
      d.detailsRead!.toPlace = [{ kind: "well", text: "Well", side: "north" }];
      // The Sample's own well is a point with the code Well; take the word off the drawing for this.
      d.layers.BOUNDARY_MARKS = { visible: false, locked: false };
    });
    expect(stateOf(doc, "Well")).toMatchObject({ state: "missing", fix: "place" });
    const said = settleLine(doc, well.id, "right");
    expect(stateOf(said, "Well")).toMatchObject({ state: "carried", where: "another way, as you checked it" });
    expect(stateOf(settleLine(doc, stamp.id, "right"), stamp.words).state).toBe("changed");
  });

  it("carries out several decisions as one change, and names any it couldn't", () => {
    const a = line("First old remark", "note");
    const b = line("Second old remark", "note");
    const c = line("Third old remark", "other");
    const s = line("Scale:- 1:1000", "scale");
    const doc = withLines([a, b, c, s], (d) => {
      d.detailsRead!.as = "same";
      d.detailsRead!.own = { planNumber: "S-12", scale: "1:1000" };
      d.notes = Array.from({ length: 9 }, (_, i) => `Note ${i}`);
    });
    const made = applyDecisions(doc, { [a.id]: "note", [b.id]: "note", [c.id]: "off", [s.id]: "scale", t999: "off" });
    // The notes hold one more: the second couldn't be added, and is named in the paper's own words.
    expect(made.done).toBe(3);
    expect(made.undone).toEqual(["Second old remark"]);
    expect(made.document.notes.at(-1)).toBe("First old remark");
    expect(made.document.settings.scale).toBe(1000);
    expect(made.document.detailsRead!.settled).toEqual({ [c.id]: "off" });
    expect(surveyDocumentSchema.safeParse(made.document).success).toBe(true);
    const r = report(made.document);
    expect(r.counts).toMatchObject({ carried: 2, left: 1, missing: 1 });
    // Taking a word back, and a decision that changes nothing.
    const back = applyDecisions(made.document, { [c.id]: "back", [s.id]: "scale" });
    expect(back.done).toBe(1);
    expect(back.undone).toEqual(["Scale:- 1:1000"]);
    expect(back.document.detailsRead!.settled).toBeUndefined();
    expect(applyDecisions(doc, {})).toEqual({ document: doc, done: 0, undone: [] });
  });

  it("puts a line in the notes exactly as printed, waiting for the surveyor, and then finds it there", () => {
    const note = line("Subject to a right of way 10 feet wide", "note");
    const doc = withLines([note]);
    const added = lineAsNote(doc, note.id)!;
    expect(added.notes.at(-1)).toBe("Subject to a right of way 10 feet wide");
    expect(added.provenance.notes).toEqual({ source: "ai_photo", reviewed: false });
    expect(stateOf(added, note.words)).toMatchObject({ state: "carried", where: "in the title block" });
    // Not twice, not past what the notes hold, not a line too long for one.
    expect(lineAsNote(added, note.id)).toBeNull();
    const full = withLines([note], (d) => {
      d.notes = Array.from({ length: 10 }, (_, i) => `Note ${i}`);
    });
    expect(lineAsNote(full, note.id)).toBeNull();
    const long = line("x ".repeat(180).trim(), "note");
    expect(lineAsNote(withLines([long]), long.id)).toBeNull();
    expect(stateOf(withLines([long]), long.words).fix).toBeUndefined();
    expect(lineAsNote(doc, "t999")).toBeNull();
  });

  it("lists what waits for the surveyor first, and sums it up in a sentence", () => {
    const doc = withLines([line("SAMPLE DISTRICT", "heading"), line("An old remark", "note"), line("Scale:- 1:2000", "scale"), line("SAMPLE PROVINCE", "heading", { clear: "partly" })], (d) => {
      d.detailsRead!.cut = true;
    });
    const r = report(doc);
    expect(r.lines.map((l) => l.state)).toEqual(["missing", "unclear", "changed", "carried"]);
    expect(r.counts).toEqual({ missing: 1, differs: 0, unclear: 1, changed: 1, carried: 1, left: 0 });
    expect(transferSentence(r)).toBe("1 of the 4 lines of writing on the old plan is on the new plan. 1 isn't on it, 1 was hard to read: they wait for you. 1 changed on purpose. The paper has more writing than the list holds.");
    expect(transferSentence(report(withLines([line("SAMPLE DISTRICT", "heading")])))).toBe("1 of the 1 line of writing on the old plan is on the new plan.");
    for (const s of TRANSFER_STATES) expect(STATE_WORDS[s]).toBeTruthy();
    expect([...OPEN_STATES]).toEqual(["missing", "differs", "unclear"]);
  });

  it("carries where on the scan a line was read, and how it was written", () => {
    const doc = withLines([line("Corrected by hand", "note", { hand: "handwritten", file: 1, page: 2, part: "bottom_left" })], (d) => {
      d.detailsRead!.sources = [{ name: "old plan.pdf", sha256: "a".repeat(64), kind: "application/pdf", pages: 3 }];
    });
    expect(stateOf(doc, "Corrected by hand")).toMatchObject({ hand: "handwritten", file: 1, page: 2, part: "bottom_left" });
  });
});

describe("what a second look at the comparison found", () => {
  const withSurveyor = (doc: SurveyDocument, name: string) =>
    buildPlan({ points: SAMPLE_POINTS, document: doc, crsId: "EPSG:5235", crsConfirmation: "Confirmed (synthetic test)", surveyor: { name, designation: "Licensed Surveyor", registration: "", address: "1 Sample Lane", contact: "" }, approval: null }).transfer!;

  it("never takes a corner's number for the plan's writing, on either layout", () => {
    for (const layout of ["classic", "panel"] as const) {
      const lot = line("7", "lot");
      const corner = line("7", "other");
      const doc = withLines([lot, corner], (d) => {
        d.settings.template = layout;
        d.settings.faceDimensions = true;
        d.detailsRead!.as = "same";
      });
      const sheet = sheetWords(view(doc).sheet.pages);
      // The face numbers its corners: corner 7 is there for whoever asks for the survey's own marks, and for nobody else.
      expect(findOnSheet(sheet, "7", undefined, true)).toBe("drawing");
      expect(findOnSheet(sheet, "7")).toBeNull();
      expect(timesOnSheet(sheet, "7")).toBe(0);
      expect(wordsNotOnSheet(sheet, "lot 7")).toEqual(["7"]);
      const r = report(doc);
      // A lot lettered 7 isn't on the plan because its corner 7 is numbered; writing the reader could call nothing else may be that corner's number.
      expect(r.lines.find((l) => l.id === lot.id)!.state).toBe("missing");
      expect(r.lines.find((l) => l.id === corner.id)).toMatchObject({ state: "carried", where: "on the drawing" });
    }
  });

  it("says a new survey changed the old plan's number and date only where its title cites them", () => {
    const number = line("PLAN No: 512", "plan_number");
    const date = line("Date: 14.03.1998", "date");
    const surveyed = line("Surveyed on 02.03.1998", "date");
    const file = line("File No. LR/77", "plan_number");
    const own = { planNumber: "512", planDate: "14.03.1998", surveyedOn: "02.03.1998" };
    const cited = withLines([number, date, surveyed, file], (d) => {
      d.detailsRead!.own = own;
      d.sheet.previousPlan.number = "512";
      d.sheet.previousPlan.date = "1998-03-14";
    });
    // The number is in the citation word for word; the date is there as the title words it.
    expect(stateOf(cited, number.words)).toMatchObject({ state: "carried", where: "in the title block" });
    expect(stateOf(cited, date.words).state).toBe("changed");
    expect(report(cited).open).toBe(0);

    // The citation mistyped, or taken out: the old plan's number and date are then nowhere on the new plan.
    const wrong = withLines([number, date, surveyed, file], (d) => {
      d.detailsRead!.own = own;
      d.sheet.previousPlan.number = "521";
      d.sheet.previousPlan.date = "";
    });
    expect(stateOf(wrong, number.words)).toMatchObject({ state: "missing", why: "A new survey cites the plan it was made from, and the new plan's title doesn't cite this number." });
    expect(stateOf(wrong, date.words)).toMatchObject({ state: "missing", why: "A new survey cites the plan it was made from with its date, and the new plan's title doesn't give this date." });
    // The date it was surveyed on, and another file's number, a new survey doesn't carry.
    expect(stateOf(wrong, surveyed.words).state).toBe("changed");
    expect(stateOf(wrong, file.words).state).toBe("changed");
    expect(transferFinding(report(wrong))?.blocks).toEqual(["approval"]);
  });

  it("copies no stamp, and asks about what was written by hand over one", () => {
    const seal = line("REGISTERED SAMPLE LAND REGISTRY", "stamp", { hand: "stamp" });
    const endorsed = line("Case No. 12/5 see order", "stamp", { hand: "handwritten" });
    const doc = withLines([seal, endorsed]);
    expect(stateOf(doc, seal.words).state).toBe("changed");
    expect(stateOf(doc, endorsed.words).state).toBe("missing");
  });

  it("finds an extent only figure for figure with each figure's unit", () => {
    // The Sample's extent line: Containing in Extent 0.22674 Hectares ( 0 A. 2 R. 09.65 P. )
    const part = line("Extent 2 Acres", "extent");
    const one = line("Extent: 0 Acres", "extent");
    const same = line("Extent: 0A 2R 9.65P", "extent");
    const doc = withLines([part, one, same], (d) => void (d.detailsRead!.as = "same"));
    expect(stateOf(doc, part.words).state).toBe("differs");
    // One figure of three isn't the extent.
    expect(stateOf(doc, one.words).state).toBe("differs");
    expect(stateOf(doc, same.words)).toMatchObject({ state: "carried", where: "on the extent line" });
    const roods = withLines([line("Extent 0 A. 9.65 R. 2 P.", "extent")], (d) => void (d.detailsRead!.as = "same"));
    expect(report(roods).lines[0]!.state).toBe("differs");
  });

  it("takes the surveyor's word for the plan's words as they stood, and asks again once they change", () => {
    const east = line("East by :- Lot 5 in Plan No. SAMPLE-9", "boundary", { for: ["sheet.boundaries.east"] });
    const doc = withLines([east], (d) => void (d.provenance["sheet.boundaries.east"] = { source: "ai_photo", reviewed: false }));
    expect(stateOf(doc, east.words).state).toBe("differs");
    const said = settleLine(doc, east.id, "right");
    expect(surveyDocumentSchema.safeParse(said).success).toBe(true);
    expect(said.detailsRead!.stood![east.id]).toBe(stoodFor(doc, east));
    expect(stateOf(said, east.words)).toMatchObject({ state: "carried", where: "in the plan's own words, as you checked it" });
    // The field is changed afterwards, by anyone: the word was given for other words, and the line waits again.
    const changed = structuredClone(said);
    changed.sheet.boundaries.east = "Lot 6 in Plan No. SAMPLE-9";
    expect(stateOf(changed, east.words).state).toBe("differs");
    // Said again, it stands for the new words. Taken back or left off, the mark goes.
    expect(stateOf(settleLine(changed, east.id, "right"), east.words).state).toBe("carried");
    expect(settleLine(said, east.id, null).detailsRead!.stood).toBeUndefined();
    expect(settleLine(said, east.id, "off").detailsRead!.stood).toBeUndefined();
    expect(applyDecisions(doc, { [east.id]: "right" }).document.detailsRead!.stood![east.id]).toBe(stoodFor(doc, east));
  });

  it("keeps a line hard to read until every detail it filled is checked, not one of them", () => {
    const title = line("situated at Sample in Sample Pattu", "title", { clear: "partly", for: ["sheet.village", "sheet.pattu"] });
    const read = (village: boolean, pattu: boolean) =>
      withLines([title], (d) => {
        d.provenance["sheet.village"] = { source: "ai_photo", reviewed: village };
        d.provenance["sheet.pattu"] = { source: "ai_photo", reviewed: pattu };
      });
    expect(stateOf(read(false, false), title.words).state).toBe("unclear");
    expect(stateOf(read(true, false), title.words).state).toBe("unclear");
    expect(stateOf(read(true, true), title.words).state).toBe("carried");
  });

  it("still looks for the names and numbers of a line joined only to a choice", () => {
    const being = line("being a sub division of Lot 9Q in Plan No. OTHER-77", "title", { for: ["sheet.operation"] });
    const doc = withLines([being], (d) => void (d.provenance["sheet.operation"] = { source: "ai_photo", reviewed: false }));
    const got = stateOf(doc, being.words);
    expect(got.state).toBe("differs");
    expect(got.why).toContain("9Q");
    expect(got.why).toContain("OTHER-77");
    // With nothing in it the sheet lacks, it is there in the plan's own words.
    const plain = line("being a sub division of the said land", "title", { for: ["sheet.operation"] });
    const fine = withLines([plain], (d) => void (d.provenance["sheet.operation"] = { source: "ai_photo", reviewed: false }));
    expect(stateOf(fine, plain.words)).toMatchObject({ state: "carried", where: "in the plan's own words" });
  });

  it("knows a date however the paper writes it", () => {
    expect(datesIn("Surveyed on 15th March 1998 and 5.3.1998, also March 7, 1998 and the 2nd day of April, 1998").map((d) => d.iso)).toEqual(["1998-03-05", "1998-03-15", "1998-04-02", "1998-03-07"]);
    // Only a whole calendar date.
    expect(datesIn("March 1998, 31.02.1998, 31st February 1998")).toEqual([]);
    expect(datesIn("Surveyed on 1998 March 15 and signed 1998.04.02").map((d) => d.iso).sort()).toEqual(["1998-03-15", "1998-04-02"]);
    expect(datesIn("In 1998 March 15, 1999").map((d) => d.iso)).toEqual(["1999-03-15"]);
    // The Sample was surveyed on 2026-11-15, printed 15.11.2026.
    for (const words of ["Surveyed on 15th November 2026", "Surveyed on 15/11/2026", "Surveyed on November 15, 2026", "Surveyed on 15.11.2026"]) {
      const l = line(words, "date", { for: ["sheet.surveyDate"] });
      const doc = withLines([l], (d) => void (d.provenance["sheet.surveyDate"] = { source: "ai_photo", reviewed: false }));
      expect(stateOf(doc, words).state, words).toBe("carried");
    }
    const other = line("Surveyed on 16th November 2026", "date", { for: ["sheet.surveyDate"] });
    const off = withLines([other], (d) => void (d.provenance["sheet.surveyDate"] = { source: "ai_photo", reviewed: false }));
    expect(stateOf(off, other.words).state).toBe("differs");
  });

  it("finds a surveyor in the surveyor's block only from the start of a line of it, and says what a citation leaves out", () => {
    const short = line("A. Sampleperson", "surveyor");
    const whole = line("S. A. Sampleperson", "surveyor");
    const doc = withLines([short, whole], (d) => void (d.detailsRead!.as = "same"));
    const r = withSurveyor(doc, "S. A. Sampleperson");
    // "A. Sampleperson" is inside the new surveyor's name, and is another person.
    expect(r.lines.find((l) => l.id === short.id)!.state).toBe("changed");
    expect(r.lines.find((l) => l.id === whole.id)).toMatchObject({ state: "carried", where: "in the surveyor's block" });

    // Cited in the title by name: the address in the same line is said, never passed as carried.
    const full = line("A. Sample, Licensed Surveyor, 12 Otherstreet, Othertown", "surveyor", { for: ["sheet.previousPlan.by"] });
    const cited = withLines([full], (d) => void (d.provenance["sheet.previousPlan.by"] = { source: "ai_photo", reviewed: false }));
    const got = stateOf(cited, full.words);
    expect(got.state).toBe("changed");
    expect(got.why).toContain("by name and title only");
    expect(got.why).toContain("Otherstreet");
    expect(got.why).toContain("Othertown");
  });

  it("asks for each place the paper writes a label in", () => {
    // The Sample's drawing names the neighbour once.
    const twice = line("Land of the sample neighbour", "neighbour", { times: 2 });
    const once = line("Sample Road", "road");
    const doc = withLines([twice, once]);
    expect(stateOf(doc, twice.words)).toMatchObject({ state: "differs", where: "on the drawing", why: "The paper writes this in 2 places. The new plan writes it once." });
    expect(stateOf(doc, once.words).state).toBe("carried");
    // The surveyor's word settles it: one label may stand for both on purpose.
    expect(stateOf(settleLine(doc, twice.id, "right"), twice.words).state).toBe("carried");
  });

  it("says a line is missing when one of the fields it filled was emptied", () => {
    const where = line("situated at Sample in Sample Pattu", "title", { for: ["sheet.village", "sheet.pattu"] });
    const doc = withLines([where], (d) => {
      d.provenance["sheet.village"] = { source: "ai_photo", reviewed: false };
      d.provenance["sheet.pattu"] = { source: "ai_photo", reviewed: false };
      d.sheet.pattu = "";
    });
    // "Sample" is still all over the sheet, so every word of the line is somewhere: the emptied field is what says it isn't carried.
    const got = stateOf(doc, where.words);
    expect(got.state).toBe("missing");
    expect(got.why).toMatch(/^Part of it was read into the plan, and this is empty now: /);
  });

  it("holds approval when the list was never made or was cut, until the surveyor says they compared the rest", () => {
    const none = sampleDocument();
    none.detailsRead = { at: AT, toPlace: [], legend: [], unlisted: ["a".repeat(64)] };
    expect(surveyDocumentSchema.safeParse(none).success).toBe(true);
    expect(listGap(none)).toBe("unlisted");
    const held = view(none).findings.find((f) => f.code === "OLD_PLAN_NOT_CARRIED")!;
    expect(held).toMatchObject({ severity: "professional_review", blocks: ["approval"], message: "The old plan's writing was never listed, so the new plan isn't checked against it." });
    expect(stepFor(held)).toBe("draft");

    // Every listed line is on the plan, but the paper has more than the list holds.
    const cut = withLines([line("SAMPLE DISTRICT", "heading")], (d) => void (d.detailsRead!.cut = true));
    expect(report(cut).open).toBe(0);
    expect(listGap(cut)).toBe("cut");
    expect(view(cut).findings.find((f) => f.code === "OLD_PLAN_NOT_CARRIED")?.message).toBe("The old plan has more writing than the list holds, so the new plan isn't checked against all of it.");
    // With a line waiting as well, one finding says both.
    const both = withLines([line("OTHERWATTA ESTATE", "heading")], (d) => void (d.detailsRead!.cut = true));
    expect(view(both).findings.filter((f) => f.code === "OLD_PLAN_NOT_CARRIED")).toHaveLength(1);
    expect(view(both).findings.find((f) => f.code === "OLD_PLAN_NOT_CARRIED")!.action).toContain("more writing than the list holds");

    // One scan listed and settled, another never listed: the first one's lines don't answer for the second.
    const second = withLines([line("SAMPLE DISTRICT", "heading")], (d) => {
      d.detailsRead!.sources = [
        { name: "old plan.jpg", sha256: "a".repeat(64), kind: "image/jpeg", pages: 1 },
        { name: "overleaf.jpg", sha256: "b".repeat(64), kind: "image/jpeg", pages: 1 },
      ];
      d.detailsRead!.unlisted = ["b".repeat(64)];
    });
    expect(report(second).open).toBe(0);
    expect(listGap(second)).toBe("unlisted");
    expect(unlistedScans(second)).toBe("overleaf.jpg");
    expect(unlistedScans(none)).toBe("one of the scans");
    expect(view(second).findings.find((f) => f.code === "OLD_PLAN_NOT_CARRIED")).toMatchObject({ blocks: ["approval"], message: "Part of the old plan's writing was never listed, so the new plan isn't checked against all of it." });

    // The surveyor's own word that they compared it with the paper clears it, and can be taken back.
    for (const doc of [none, cut, second]) {
      const by = comparedByHand(doc, true);
      expect(surveyDocumentSchema.safeParse(by).success).toBe(true);
      expect(listGap(by)).toBeNull();
      expect(view(by).findings.some((f) => f.code === "OLD_PLAN_NOT_CARRIED")).toBe(false);
      expect(listGap(comparedByHand(by, false))).not.toBeNull();
    }
    // A plan with no read at all has no gap.
    expect(listGap(sampleDocument())).toBeNull();
    expect(transferFinding(null)).toBeNull();
  });
});

describe("the old plan's north", () => {
  it("is on the new plan as its north arrow when the paper writes only the letter, on either layout", () => {
    for (const layout of ["classic", "panel"] as const) {
      const letter = line("N", "north");
      const which = line("Magnetic North 1998", "north");
      // The same plan made again: a new survey draws its own north, and says so of both lines.
      const doc = withLines([letter, which], (d) => {
        d.settings.template = layout;
        d.detailsRead!.as = "same";
      });
      expect(sheetWords(view(doc).sheet.pages).north, layout).toBe(true);
      const got = stateOf(doc, letter.words);
      expect(got.state, layout).toBe("carried");
      // The classic sheet draws its N in strokes: the arrow is what carries it.
      if (layout === "classic") expect(got.where).toBe("as the north arrow");
      // Which north it was is words the arrow doesn't say.
      expect(stateOf(doc, which.words).state, layout).toBe("missing");
    }
    // A letter N of another kind isn't the arrow's.
    const lot = withLines([line("N", "lot")], (d) => void (d.detailsRead!.as = "same"));
    expect(stateOf(lot, "N").state).toBe("missing");
    // On a new survey the letter is still the arrow's; which north the old plan used is the new plan's own to say.
    const survey = withLines([line("N", "north"), line("Magnetic North 1998", "north")]);
    expect(stateOf(survey, "N").state).toBe("carried");
    expect(stateOf(survey, "Magnetic North 1998")).toMatchObject({ state: "changed", why: "The new plan draws its own north." });
  });
});

describe("what a third look at the comparison found", () => {
  it("never takes a side's length for the plan's writing: a side of 48.22 m isn't the number 4822", () => {
    for (const layout of ["classic", "panel"] as const) {
      const doc = withLines([], (d) => {
        d.settings.template = layout;
        d.settings.faceDimensions = true;
      });
      const pages = view(doc).sheet.pages;
      const sides = pages.flatMap((p) => p.items).flatMap((i) => (i.kind === "text" && i.layer === "DIMENSIONS" ? [i.text] : []));
      // A side is drawn as its bearing and its length, "088°13′03″  48.22".
      const lengths = sides.flatMap((t) => /(\d+)\.(\d+)$/.exec(t.trim())?.slice(1, 3).join("/") ?? []);
      expect(lengths.length, layout).toBeGreaterThan(0);
      const sheet = sheetWords(pages);
      for (const t of lengths) {
        // Written apart, as a lot "48/22", or run together, as a plan's number.
        for (const words of [t, t.replace("/", "")]) {
          expect(findOnSheet(sheet, words), `${layout} ${words}`).toBeNull();
          expect(timesOnSheet(sheet, words), `${layout} ${words}`).toBe(0);
        }
        // Whoever asks for the survey's own marks still finds it.
        expect(findOnSheet(sheet, t, undefined, true), `${layout} ${t}`).toBe("drawing");
      }
    }
  });

  it("says which scan no listed line came from, and holds nothing for it", () => {
    const scans = [
      { name: "whole sheet.jpg", sha256: "a".repeat(64), kind: "image/jpeg" as const, pages: 1 },
      { name: "corner.jpg", sha256: "b".repeat(64), kind: "image/jpeg" as const, pages: 1 },
    ];
    const at = (file: number) => line("SAMPLE DISTRICT", "heading", { file, page: 1, part: "top" });
    const doc = withLines([at(1)], (d) => void (d.detailsRead!.sources = scans));
    expect(scansWithNoLine(doc)).toMatch(/^No line on this list came from corner\.jpg\./);
    expect(listGap(doc)).toBeNull();
    expect(view(doc).findings.some((f) => f.code === "OLD_PLAN_NOT_CARRIED")).toBe(false);
    // Both listed from; or the scan is marked as never listed, which says more; or a line doesn't say where it came from.
    expect(scansWithNoLine(withLines([at(1), line("SAMPLE ROAD", "road", { file: 2, page: 1, part: "middle" })], (d) => void (d.detailsRead!.sources = scans)))).toBeNull();
    expect(scansWithNoLine(withLines([at(1)], (d) => void Object.assign(d.detailsRead!, { sources: scans, unlisted: ["b".repeat(64)] })))).toBeNull();
    expect(scansWithNoLine(withLines([line("SAMPLE DISTRICT", "heading")], (d) => void (d.detailsRead!.sources = scans)))).toBeNull();
    expect(scansWithNoLine(sampleDocument())).toBeNull();
  });

  it("takes the surveyor's word that a label taken off is on the plan another way", () => {
    const label = line("Land of somebody long since moved", "neighbour", { for: ["adjoining:gone"] });
    const doc = withLines([label], (d) => void (d.detailsRead!.as = "same"));
    expect(stateOf(doc, label.words).state).toBe("missing");
    expect(stateOf(settleLine(doc, label.id, "right"), label.words)).toMatchObject({ state: "carried", where: "another way, as you checked it" });
  });
});
