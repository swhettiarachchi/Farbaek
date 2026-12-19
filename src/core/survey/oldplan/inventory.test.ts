/** The list of an old plan's writing kept with the plan, and what the new plan is beside it (stage 361, ADR 0368, ADR 0369). SYNTHETIC names and numbers throughout. */
import { describe, expect, it } from "vitest";
import { emptyDocument, surveyDocumentSchema, type ReadSource, type SurveyDocument } from "../document";
import { INVENTORY_MISSED, canChooseAs, hasRun, inPieces, inventoryOnSave, inventorySentence, linksTo, planAs, planAsSentence, planIsAs, tokensOf, withInventory } from "./inventory";
import { InventoryOutputSchema, LINES_MAX, LINE_WORDS_MAX, type InventoryOutput } from "./lines";

const SCAN: ReadSource = { name: "old plan.jpg", sha256: "a".repeat(64), kind: "image/jpeg", pages: 1 };
const DEED: ReadSource = { name: "deed.pdf", sha256: "b".repeat(64), kind: "application/pdf", pages: 3 };
const AT = "2026-12-18T10:00:00.000Z";
const NO_OWN = { planNumber: "", planDate: "", surveyedOn: "", by: "", byDesignation: "", lot: "", scale: "", citedNumber: "", citedDate: "", citedBy: "", citedByDesignation: "", citedLots: "" };

const line = (words: string, kind: InventoryOutput["lines"][number]["kind"], more: Partial<InventoryOutput["lines"][number]> = {}): InventoryOutput["lines"][number] => ({ words, kind, hand: "printed", file: "1", page: "1", part: "middle", clear: "clear", ...more });
const answer = (lines: InventoryOutput["lines"], own: Partial<InventoryOutput["own"]> = {}, cut: "no" | "yes" = "no"): InventoryOutput => ({ lines, own: { ...NO_OWN, ...own }, cut });

describe("words set side by side", () => {
  it("are compared without case, spacing or punctuation, in order", () => {
    expect(tokensOf("  Land claimed by: SAMPLE & Road. ")).toEqual(["land", "claimed", "by", "sample", "road"]);
    expect(hasRun(tokensOf("situated at Sample Village in Sample Pattu"), tokensOf("Sample village"))).toBe(true);
    expect(hasRun(tokensOf("Sample Village"), tokensOf("Village Sample"))).toBe(false);
    expect(hasRun(["a"], [])).toBe(false);
    // A comma between thousands is not part of the figure; a comma between two figures is.
    expect(tokensOf("Scale:- 1:1,000")).toEqual(tokensOf("Scale 1 : 1000"));
    expect(tokensOf("12,500.25")).toEqual(["12500", "25"]);
    expect(tokensOf("lots 1,2 and 3,45")).toEqual(["lots", "1", "2", "and", "3", "45"]);
    expect(hasRun(["a"], ["a", "b"])).toBe(false);
  });

  it("join a line to a detail only when one holds the other whole", () => {
    const title = { words: "of an allotment of land marked lot X called SAMPLEWATTA situated at Sample Village", kind: "title" as const };
    expect(linksTo(title, "called SAMPLEWATTA", "sheet.landName")).toBe(true);
    expect(linksTo(title, "SAMPLEWATTA", "sheet.landName")).toBe(true);
    expect(linksTo(title, "called OTHERWATTA", "sheet.landName")).toBe(false);
    // A short word alone is in too many places: a building's P is not the P of an extent in perches.
    expect(linksTo({ words: "P", kind: "feature" }, "0 A. 0 R. 05.00 P.", "sheet.statedExtent")).toBe(false);
    expect(linksTo(title, "X", "sheet.parentLots")).toBe(false);
    // A lot's letter joins the lot it names, and the same single word joins itself.
    expect(linksTo({ words: "X", kind: "lot" }, "marked lot X", "sheet.parentLots")).toBe(true);
    expect(linksTo({ words: "X", kind: "lot" }, "marked lot X", "sheet.landName")).toBe(false);
    expect(linksTo({ words: "Well", kind: "feature" }, "well", "x")).toBe(true);
  });

  it("cut a line too long to keep between words, dropping nothing", () => {
    const long = Array.from({ length: 120 }, (_, i) => `word${i}`).join(" ");
    const pieces = inPieces(long);
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((p) => p.length <= LINE_WORDS_MAX)).toBe(true);
    expect(pieces.join(" ")).toBe(long);
    expect(inPieces("short")).toEqual(["short"]);
    // One unbroken run is cut where it must be.
    expect(inPieces("x".repeat(LINE_WORDS_MAX + 10)).join("")).toBe("x".repeat(LINE_WORDS_MAX + 10));
  });
});

describe("the reader's list, kept with the plan", () => {
  const read = (doc: SurveyDocument = emptyDocument(), accepted: { key: string; label: string; evidence?: string }[] = []) => ({ document: doc, accepted });

  it("keeps every line as printed, with where it was seen and what it was put into", () => {
    const out = answer(
      [
        line("PLAN  No.  S-12", "plan_number", { part: "top_right" }),
        line("called SAMPLEWATTA alias OTHERWATTA", "title"),
        line("B.F.Dn", "feature", { clear: "partly" }),
        line("Corrected 3.4.2001", "note", { hand: "handwritten", clear: "unclear", part: "bottom_left" }),
        line("   ", "other"),
        line("- . -", "other"),
      ],
      { planNumber: "S-12", planDate: "21.09.2026", scale: "1:500" },
    );
    const got = withInventory(read(emptyDocument(), [{ key: "sheet.landName", label: "Land called: SAMPLEWATTA", evidence: "called SAMPLEWATTA" }]), out, [SCAN], AT);
    const kept = got.document.detailsRead!;
    expect(kept.inventory!.map((l) => l.words)).toEqual(["PLAN No. S-12", "called SAMPLEWATTA alias OTHERWATTA", "B.F.Dn", "Corrected 3.4.2001"]);
    expect(kept.inventory!.map((l) => l.id)).toEqual(["t1", "t2", "t3", "t4"]);
    // The abbreviation is the paper's own: never expanded.
    expect(kept.inventory![2]).toMatchObject({ words: "B.F.Dn", kind: "feature", clear: "partly", file: 1, page: 1, part: "middle" });
    expect(kept.inventory![2]!.hand).toBeUndefined();
    expect(kept.inventory![3]).toMatchObject({ hand: "handwritten", clear: "unclear", part: "bottom_left" });
    expect(kept.inventory![1]!.for).toEqual(["sheet.landName"]);
    expect(kept.inventory![0]!.for).toBeUndefined();
    expect(kept.own).toEqual({ planNumber: "S-12", planDate: "21.09.2026", scale: "1:500" });
    expect(kept.sources).toEqual([SCAN]);
    expect(kept.at).toBe(AT);
    expect(got.inventory).toEqual({ lines: 4, total: 4, cut: false });
    expect(surveyDocumentSchema.safeParse(got.document).success).toBe(true);
  });

  it("adds nothing when the same words are read again, and joins them to what the new read filled", () => {
    const first = withInventory(read(), answer([line("Sample Road", "road"), line("MW", "feature")]), [SCAN], AT).document;
    const again = withInventory(read(first, [{ key: "road:r1", label: "The road", evidence: "Sample Road" }]), answer([line("SAMPLE ROAD", "road"), line("MW", "feature"), line("EP", "feature")]), [SCAN], AT);
    expect(again.document.detailsRead!.inventory!.map((l) => `${l.id} ${l.words}`)).toEqual(["t1 Sample Road", "t2 MW", "t3 EP"]);
    expect(again.document.detailsRead!.inventory![0]!.for).toEqual(["road:r1"]);
    expect(again.inventory).toEqual({ lines: 1, total: 3, cut: false });
    // The same words of another kind are another line: a name on the drawing and the same name in the description.
    const both = withInventory(read(), answer([line("Land claimed by A. Sample", "neighbour"), line("Land claimed by A. Sample", "boundary")]), [SCAN], AT);
    expect(both.document.detailsRead!.inventory).toHaveLength(2);
  });

  it("points a second read's lines at its own scan, and keeps the old plan's own facts when a deed prints none", () => {
    const first = withInventory(read(), answer([line("PLAN No. S-12", "plan_number")], { planNumber: "S-12", lot: "X" }), [SCAN], AT).document;
    const second = withInventory(read(first), answer([line("all that allotment of land", "title", { file: "1", page: "2", part: "top" }), line("stray", "other", { file: "7" })]), [DEED], AT);
    const lines = second.document.detailsRead!.inventory!;
    expect(lines[1]).toMatchObject({ id: "t2", file: 2, page: 2, part: "top" });
    // A file the read wasn't given is no place at all.
    expect(lines[2]!.file).toBeUndefined();
    expect(second.document.detailsRead!.sources).toEqual([SCAN, DEED]);
    expect(second.document.detailsRead!.own).toEqual({ planNumber: "S-12", lot: "X" });
  });

  it("holds no more than a plan's share, and says the paper has more", () => {
    const many = answer(Array.from({ length: LINES_MAX + 5 }, (_, i) => line(`line number ${i}`, "other")));
    const got = withInventory(read(), many, [SCAN], AT);
    expect(got.document.detailsRead!.inventory).toHaveLength(LINES_MAX);
    expect(got.inventory).toEqual({ lines: LINES_MAX, total: LINES_MAX, cut: true });
    expect(got.document.detailsRead!.cut).toBe(true);
    expect(surveyDocumentSchema.safeParse(got.document).success).toBe(true);
    expect(withInventory(read(), answer([line("one", "other")], {}, "yes"), [SCAN], AT).inventory.cut).toBe(true);
  });

  it("says so, on the plan too, when the list didn't come back", () => {
    const doc = emptyDocument();
    const got = withInventory(read(doc), null, [SCAN], AT);
    // Nothing else of the plan changes: only the mark that its old plan was never listed.
    expect(got.document).toEqual({ ...doc, detailsRead: { at: AT, toPlace: [], legend: [], unlisted: [SCAN.sha256] } });
    expect(surveyDocumentSchema.safeParse(got.document).success).toBe(true);
    expect(got.inventory.missed).toBe(INVENTORY_MISSED);
    expect(inventorySentence(got.inventory)).toBe(INVENTORY_MISSED);
    expect(inventorySentence(undefined)).toBe("");
    expect(inventorySentence({ lines: 3, total: 3, cut: false })).toContain("3 lines");
    expect(inventorySentence({ lines: 1, total: 1, cut: true })).toContain("more writing than the list holds");
    // An empty answer for a blank page leaves the plan without a record.
    expect(withInventory(read(doc), answer([]), [SCAN], AT).document).toBe(doc);
  });

  it("takes the reader's answer in the form it is asked for", () => {
    expect(InventoryOutputSchema.safeParse(answer([line("PLAN", "heading")])).success).toBe(true);
    expect(InventoryOutputSchema.safeParse({ lines: [{ words: "PLAN" }], own: NO_OWN, cut: "no" }).success).toBe(false);
  });
});

describe("what the new plan is beside the old one", () => {
  const withOwn = (own: NonNullable<NonNullable<SurveyDocument["detailsRead"]>["own"]>, change: (d: SurveyDocument) => void = () => {}): SurveyDocument => {
    const d = emptyDocument();
    // As a read leaves it: the old plan's own number, date and surveyor in the earlier-plan fields, its lot as the lot described.
    d.sheet.previousPlan = { number: "S-12", date: "2026-09-21", by: "A. Sample", byDesignation: "Licensed Surveyor & Leveller", mine: false, filing: "" };
    d.sheet.parentLots = "X";
    for (const k of ["sheet.previousPlan.number", "sheet.previousPlan.date", "sheet.previousPlan.by", "sheet.previousPlan.byDesignation", "sheet.parentLots"]) d.provenance[k] = { source: "ai_photo", reviewed: false };
    d.detailsRead = { at: AT, toPlace: [], legend: [], own };
    change(d);
    return d;
  };
  const OWN = { planNumber: "S-12", planDate: "21.09.2026", surveyedOn: "17.09.2026", by: "A. Sample", byDesignation: "Licensed Surveyor & Leveller", lot: "lot X", scale: "1:500" };
  const CITED = { citedNumber: "S-3/1999", citedDate: "15.12.1999", citedBy: "B. Sample", citedByDesignation: "Licensed Surveyor", citedLots: "4C/2" };

  it("is a new survey that cites the old plan until it is made the same plan again", () => {
    expect(planIsAs(emptyDocument())).toBe("resurvey");
    expect(canChooseAs(emptyDocument())).toBe(false);
    expect(canChooseAs(withOwn(OWN))).toBe(true);
    expect(canChooseAs(withOwn({ scale: "1:500" }))).toBe(false);
  });

  it("made the same plan again, keeps the old plan's own number and dates and cites what it cites", () => {
    const got = planAs(withOwn({ ...OWN, ...CITED }), "same");
    const s = got.document.sheet;
    expect(s.planNumber).toBe("S-12");
    // The original dates, never today's.
    expect(s.planDate).toBe("2026-09-21");
    expect(s.surveyDate).toBe("2026-09-17");
    expect(s.previousPlan).toMatchObject({ number: "S-3/1999", date: "1999-12-15", by: "B. Sample", byDesignation: "Licensed Surveyor" });
    expect(s.parentLots).toBe("4C/2");
    expect(got.document.detailsRead!.as).toBe("same");
    // Everything taken waits for the surveyor's own check.
    for (const k of ["sheet.planNumber", "sheet.planDate", "sheet.surveyDate", "sheet.previousPlan.number", "sheet.parentLots"]) expect(got.document.provenance[k]).toEqual({ source: "ai_photo", reviewed: false });
    expect(got.held).toEqual([]);
    expect(got.took).toContain("Plan number");
    expect(surveyDocumentSchema.safeParse(got.document).success).toBe(true);
    expect(planAsSentence("same", got.took, got.held)).toContain("keeps the old plan's own number and dates");
  });

  it("with no earlier plan cited, doesn't cite the plan itself as its own earlier plan", () => {
    const got = planAs(withOwn(OWN), "same");
    expect(got.document.sheet.previousPlan).toMatchObject({ number: "", date: "", by: "" });
    expect(got.document.sheet.parentLots).toBe("");
    expect(got.document.provenance["sheet.previousPlan.number"]).toBeUndefined();
  });

  it("gives the plan's one unlettered lot the old plan's letter, and no other lot", () => {
    const one = withOwn(OWN, (d) => {
      d.lots = [{ id: "l1", label: "", sup: "", points: ["a", "b", "c"], note: "" }];
    });
    expect(planAs(one, "same").document.lots[0]!.label).toBe("X");
    const named = withOwn(OWN, (d) => {
      d.lots = [{ id: "l1", label: "A", sup: "", points: ["a", "b", "c"], note: "" }];
    });
    expect(planAs(named, "same").document.lots[0]!.label).toBe("A");
    const odd = withOwn({ ...OWN, lot: "lots 4 and 5" }, (d) => {
      d.lots = [{ id: "l1", label: "", sup: "", points: ["a", "b", "c"], note: "" }];
    });
    expect(planAs(odd, "same").document.lots[0]!.label).toBe("");
  });

  it("never writes over what the surveyor typed or confirmed, and says what it left", () => {
    const typed = withOwn({ ...OWN, ...CITED }, (d) => {
      d.sheet.planNumber = "MY-77";
      d.provenance["sheet.previousPlan.number"] = { source: "ai_photo", reviewed: true };
    });
    const got = planAs(typed, "same");
    expect(got.document.sheet.planNumber).toBe("MY-77");
    expect(got.document.sheet.previousPlan.number).toBe("S-12");
    expect(got.held).toEqual(["Plan number", "Earlier plan No."]);
    expect(planAsSentence("same", got.took, got.held)).toContain("Left as you had them: Plan number, Earlier plan No.");
  });

  it("takes a date only where the paper prints a whole one", () => {
    const got = planAs(withOwn({ ...OWN, planDate: "October 2026", surveyedOn: "31.02.2026" }), "same");
    expect(got.document.sheet.planDate).toBe("");
    expect(got.document.sheet.surveyDate).toBe("");
  });

  it("made a new survey again, gives back the number and dates and cites the old plan itself", () => {
    const same = planAs(withOwn({ ...OWN, ...CITED }), "same").document;
    const back = planAs(same, "resurvey");
    const s = back.document.sheet;
    expect(s.planNumber).toBe("");
    expect(s.planDate).toBe("");
    expect(s.surveyDate).toBe("");
    expect(s.previousPlan).toMatchObject({ number: "S-12", date: "2026-09-21", by: "A. Sample", byDesignation: "Licensed Surveyor & Leveller" });
    expect(s.parentLots).toBe("X");
    expect(back.document.detailsRead!.as).toBe("resurvey");
    expect(back.document.provenance["sheet.planNumber"]).toBeUndefined();
    // A number the surveyor confirmed in between stays.
    const kept = structuredClone(same);
    kept.provenance["sheet.planNumber"] = { source: "ai_photo", reviewed: true };
    expect(planAs(kept, "resurvey").document.sheet.planNumber).toBe("S-12");
    expect(planAsSentence("resurvey", back.took, back.held)).toContain("its own number and dates are yours to give");
  });

  it("does nothing on a plan that keeps no facts of an old plan", () => {
    const d = emptyDocument();
    expect(planAs(d, "same")).toEqual({ document: d, took: [], held: [] });
  });
});

describe("what a second look at the list found", () => {
  const read = (doc: SurveyDocument = emptyDocument()) => ({ document: doc, accepted: [] });
  const OWN = { planNumber: "S-12", planDate: "21.09.2026", surveyedOn: "17.09.2026", by: "A. Sample", byDesignation: "Licensed Surveyor & Leveller", lot: "lot X", scale: "1:500" };

  it("counts the places one read lists a label in, and never counts a second read of the same sheet", () => {
    const wells = answer([line("Well", "feature"), line("Sample Road", "road"), line("Well", "feature")]);
    const first = withInventory(read(), wells, [SCAN], AT);
    const lines = first.document.detailsRead!.inventory!;
    expect(lines.map((l) => [l.words, l.times])).toEqual([["Well", 2], ["Sample Road", undefined]]);
    expect(surveyDocumentSchema.safeParse(first.document).success).toBe(true);
    // The same sheet read again lists them again: still two wells, not four.
    const again = withInventory(read(first.document), wells, [SCAN], AT);
    expect(again.document.detailsRead!.inventory!.map((l) => l.times)).toEqual([2, undefined]);
    expect(again.inventory.lines).toBe(0);
    // A read that finds a third raises the count.
    const third = withInventory(read(first.document), answer([line("Well", "feature"), line("Well", "feature"), line("Well", "feature")]), [SCAN], AT);
    expect(third.document.detailsRead!.inventory![0]!.times).toBe(3);
  });

  it("marks a read whose list didn't come back, and takes the mark off once a list is made", () => {
    const missed = withInventory(read(), null, [SCAN], AT).document;
    expect(missed.detailsRead!.unlisted).toEqual([SCAN.sha256]);
    const listed = withInventory(read(missed), answer([line("PLAN", "heading")]), [SCAN], AT).document;
    expect(listed.detailsRead!.unlisted).toBeUndefined();
    expect(listed.detailsRead!.inventory).toHaveLength(1);
    // A list that fails later, with lines already kept, changes nothing.
    expect(withInventory(read(listed), null, [SCAN], AT).document).toBe(listed);
  });

  it("takes back the surveyor's word that they compared the rest by hand when a read lists more, or finds more cut off", () => {
    const base = withInventory(read(), answer([line("PLAN", "heading")], {}, "yes"), [SCAN], AT).document;
    const byHand: SurveyDocument = { ...base, detailsRead: { ...base.detailsRead!, byHand: true } };
    expect(surveyDocumentSchema.safeParse(byHand).success).toBe(true);
    // The same lines read again: their word stands.
    expect(withInventory(read(byHand), answer([line("PLAN", "heading")], {}, "yes"), [SCAN], AT).document.detailsRead!.byHand).toBe(true);
    // Another line, or another place for a line: it no longer covers the paper.
    expect(withInventory(read(byHand), answer([line("PLAN", "heading"), line("SAMPLE DISTRICT", "heading")]), [SCAN], AT).document.detailsRead!.byHand).toBeUndefined();
    expect(withInventory(read(byHand), answer([line("PLAN", "heading"), line("PLAN", "heading")]), [SCAN], AT).document.detailsRead!.byHand).toBeUndefined();
    const whole = withInventory(read(), answer([line("PLAN", "heading")]), [SCAN], AT).document;
    const said: SurveyDocument = { ...whole, detailsRead: { ...whole.detailsRead!, byHand: true } };
    expect(withInventory(read(said), answer([line("PLAN", "heading")], {}, "yes"), [SCAN], AT).document.detailsRead!.byHand).toBeUndefined();
  });

  it("takes the lot's letter back when the same plan made again becomes a new survey, and leaves one the surveyor gave", () => {
    const start = emptyDocument();
    start.lots = [{ id: "l1", label: "", sup: "", points: ["a", "b", "c"], note: "" }];
    start.detailsRead = { at: AT, toPlace: [], legend: [], own: OWN };
    const same = planAs(start, "same").document;
    expect(same.lots[0]!.label).toBe("X");
    const back = planAs(same, "resurvey");
    expect(back.document.lots[0]!.label).toBe("");
    expect(back.took).toContain("The lot's letter");
    // Checked by the surveyor, or lettered by them: it is theirs.
    const checked = structuredClone(same);
    checked.provenance["lot:l1"] = { source: "ai_photo", reviewed: true };
    expect(planAs(checked, "resurvey").document.lots[0]!.label).toBe("X");
    const typed = structuredClone(start);
    typed.lots[0]!.label = "X";
    expect(planAs(typed, "resurvey").document.lots[0]!.label).toBe("X");
    const renamed = structuredClone(same);
    renamed.lots[0]!.label = "Y";
    expect(planAs(renamed, "resurvey").document.lots[0]!.label).toBe("Y");
  });
});

describe("the list as a save from the browser may leave it", () => {
  type Read = NonNullable<SurveyDocument["detailsRead"]>;
  const stored = (more: Partial<Read> = {}): Read => ({
    at: AT,
    toPlace: [],
    legend: [],
    inventory: [
      { id: "t1", words: "PLAN No. SAMPLE-1", kind: "plan_number", clear: "clear", for: ["sheet.previousPlan.number"] },
      { id: "t2", words: "Well", kind: "feature", clear: "partly", times: 2 },
    ],
    ...more,
  });

  it("is whatever is sent while nothing is stored", () => {
    const sent = stored();
    expect(inventoryOnSave(undefined, sent)).toBe(sent);
    expect(inventoryOnSave({ at: AT, toPlace: [], legend: [] }, sent)).toBe(sent);
    expect(inventoryOnSave(undefined, undefined)).toBeUndefined();
  });

  it("keeps every stored line as it was read, whatever the save sends in its place", () => {
    const had = stored();
    // A line taken out, and one reworded, made clear and counted once.
    const sent: Read = { ...had, inventory: [{ id: "t2", words: "Wall", kind: "note", clear: "clear" }] };
    const got = inventoryOnSave(had, sent)!;
    expect(got.inventory).toEqual(had.inventory);
    // No record sent at all: the list stays.
    expect(inventoryOnSave(had, undefined)!.inventory).toEqual(had.inventory);
    expect(surveyDocumentSchema.safeParse({ ...emptyDocument(), detailsRead: got }).success).toBe(true);
  });

  it("takes what a save adds: a new line, another detail a line filled, another place it is written in", () => {
    const had = stored();
    const sent: Read = {
      ...had,
      inventory: [
        { ...had.inventory![0]!, for: ["sheet.planNumber"] },
        { ...had.inventory![1]!, times: 3 },
        { id: "t3", words: "SAMPLE DISTRICT", kind: "heading", clear: "clear" },
      ],
    };
    const got = inventoryOnSave(had, sent)!.inventory!;
    expect(got[0]!.for).toEqual(["sheet.previousPlan.number", "sheet.planNumber"]);
    expect(got[1]!.times).toBe(3);
    expect(got[2]).toEqual({ id: "t3", words: "SAMPLE DISTRICT", kind: "heading", clear: "clear" });
    // A count never goes down.
    expect(inventoryOnSave(had, { ...had, inventory: [{ ...had.inventory![1]!, times: undefined }] })!.inventory![1]!.times).toBe(2);
  });

  it("never clears that the paper has more than the list holds, or that no list was made", () => {
    const cut = stored({ cut: true });
    const sent: Read = { ...cut };
    delete sent.cut;
    expect(inventoryOnSave(cut, sent)!.cut).toBe(true);
    const mark = [SCAN.sha256];
    const never: Read = { at: AT, toPlace: [], legend: [], unlisted: mark };
    expect(inventoryOnSave(never, { at: AT, toPlace: [], legend: [] })!.unlisted).toEqual(mark);
    expect(inventoryOnSave(never, undefined)!.unlisted).toEqual(mark);
    // A list made since takes the mark off, as a read does.
    const listed = inventoryOnSave(never, stored())!;
    expect(listed.unlisted).toBeUndefined();
    expect(listed.inventory).toHaveLength(2);
    // A second scan never listed stays marked beside the first one's lines, until a read made since takes the mark off: the same
    // paper photographed twice lists no new line.
    const second = stored({ unlisted: [DEED.sha256] });
    expect(inventoryOnSave(second, stored())!.unlisted).toEqual([DEED.sha256]);
    expect(inventoryOnSave(second, stored({ at: "2026-12-19T10:00:00.000Z" }))!.unlisted).toBeUndefined();
    expect(inventoryOnSave(stored(), stored({ unlisted: [DEED.sha256] }))!.unlisted).toEqual([DEED.sha256]);
  });

  it("leaves the surveyor's own words on the list to the save", () => {
    const had = stored({ settled: { t1: "right" }, stood: { t1: "0a1b2c3d" }, as: "same", cut: true });
    const sent: Read = { ...had, settled: { t2: "off" }, as: "resurvey", byHand: true };
    delete sent.stood;
    const got = inventoryOnSave(had, sent)!;
    expect(got.settled).toEqual({ t2: "off" });
    expect(got.stood).toBeUndefined();
    expect(got.as).toBe("resurvey");
    expect(got.byHand).toBe(true);
    // The old plan's own facts stay when the save sends none.
    const own = { planNumber: "S-12" };
    expect(inventoryOnSave(stored({ own }), stored())!.own).toEqual(own);
  });
});

describe("a scan whose writing was never listed", () => {
  const read = (doc: SurveyDocument = emptyDocument(), accepted: { key: string; label: string; evidence: string }[] = []) => ({ document: doc, accepted });
  const first = () => withInventory(read(), answer([line("PLAN No. S-12", "plan_number")]), [SCAN], AT).document;

  it("is marked beside another scan's lines, and the mark goes only when that scan is listed", () => {
    const missed = withInventory(read(first()), null, [DEED], AT);
    expect(missed.document.detailsRead!.inventory).toHaveLength(1);
    expect(missed.document.detailsRead!.unlisted).toEqual([DEED.sha256]);
    expect(missed.inventory.missed).toBe(INVENTORY_MISSED);
    expect(surveyDocumentSchema.safeParse(missed.document).success).toBe(true);
    // The first scan read again says nothing of the second.
    const same = withInventory(read(missed.document), answer([line("PLAN No. S-12", "plan_number")]), [SCAN], AT).document;
    expect(same.detailsRead!.unlisted).toEqual([DEED.sha256]);
    const listed = withInventory(read(same), answer([line("all that allotment of land", "title")]), [DEED], AT).document;
    expect(listed.detailsRead!.unlisted).toBeUndefined();
    expect(listed.detailsRead!.inventory).toHaveLength(2);
  });

  it("takes back the surveyor's word that they compared the rest by hand: it was said before this scan was read", () => {
    const marked = withInventory(read(), null, [SCAN], AT).document;
    const byHand: SurveyDocument = { ...marked, detailsRead: { ...marked.detailsRead!, byHand: true } };
    // The same scan failing again changes nothing they said.
    expect(withInventory(read(byHand), null, [SCAN], AT).document).toBe(byHand);
    const more = withInventory(read(byHand), null, [DEED], AT).document.detailsRead!;
    expect(more.unlisted).toEqual([SCAN.sha256, DEED.sha256]);
    expect(more.byHand).toBeUndefined();
  });

  it("is marked when the answer holds no line of a paper that was plainly read, whatever it says of more", () => {
    for (const cut of ["yes", "no"] as const) {
      const got = withInventory(read(), answer([], { planNumber: "S-12" }, cut), [SCAN], AT);
      expect(got.document.detailsRead!.own).toEqual({ planNumber: "S-12" });
      expect(got.document.detailsRead!.unlisted).toEqual([SCAN.sha256]);
      expect(got.document.detailsRead!.cut).toBeUndefined();
      expect(got.inventory.missed).toBe(INVENTORY_MISSED);
      expect(surveyDocumentSchema.safeParse(got.document).success).toBe(true);
    }
    // Details were read from it, so it isn't a blank page.
    expect(withInventory(read(emptyDocument(), [{ key: "sheet.village", label: "Village", evidence: "Sample Village" }]), answer([]), [SCAN], AT).document.detailsRead!.unlisted).toEqual([SCAN.sha256]);
  });

  it("leaves a lot's letter that was read with the lot when the plan becomes a new survey again", () => {
    const start = emptyDocument();
    start.lots = [{ id: "l1", label: "X", sup: "", points: ["a", "b", "c"], note: "" }];
    start.provenance["lot:l1"] = { source: "ai_photo", reviewed: false };
    start.detailsRead = { at: AT, toPlace: [], legend: [], own: { planNumber: "S-12", lot: "X" }, as: "same", sources: [SCAN], trace: { "lot:l1": { file: 1, page: 1, part: "middle", clear: "clear", words: "Lot X" } } };
    expect(planAs(start, "resurvey").document.lots[0]!.label).toBe("X");
  });
});
