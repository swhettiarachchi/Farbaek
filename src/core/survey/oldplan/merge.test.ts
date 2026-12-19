import { describe, expect, it } from "vitest";
import { itemWords } from "../ai-draft";
import { surveyDocumentSchema, type SurveyDocument } from "../document";
import { ALL_POINTS, LAND, SCAN, SCAN_TWO, copyOf, details, field, landPlan, line, noOwn, placed, printedLegs, rawRead, wholeRead } from "./fixture";
import { editedValue, mergeInto, mergePlan, startChoice, type MergeChoice, type MergePlan } from "./merge";
import { buildPlan } from "../view";

const now = new Date("2026-12-19T06:00:00.000Z");
const input = (document: SurveyDocument, raw = wholeRead()) => ({ document, points: ALL_POINTS, raw, now });
const row = (p: MergePlan, key: string) => {
  const found = p.items.find((i) => i.key === key || i.key.startsWith(`${key}:`));
  if (!found) throw new Error(`No ${key} among ${p.items.map((i) => i.key).join(" | ")}`);
  return found;
};
const choice = (over: Partial<Omit<MergeChoice, "taken" | "mine" | "confirmed">> & { taken?: Record<string, string>; mine?: string[]; confirmed?: string[] } = {}): MergeChoice => ({ edits: {}, ...over, taken: new Map(Object.entries(over.taken ?? {})), mine: new Set(over.mine ?? []), confirmed: new Set(over.confirmed ?? []) });

describe("an old plan set beside the open one", () => {
  it("says what is new and ticks it when it was read plainly", () => {
    const p = mergePlan(input(landPlan()));
    expect(row(p, "sheet.landName")).toMatchObject({ category: "new", old: "Kosgahawatta", now: "", ticked: true, take: "add", group: "title" });
    expect(row(p, "sheet.boundaries.north")).toMatchObject({ category: "new", group: "bounded", ticked: true });
    expect(row(p, "road:road-1:name")).toMatchObject({ category: "new", old: "Temple Road", ticked: true });
    expect(p.items.filter((i) => i.key.startsWith("adjoining:")).map((i) => [i.old, i.category])).toEqual([["Land claimed by A. Sampler", "new"], ["Land claimed by B. Sampler", "new"]]);
    expect(p.counts.new).toBe(p.items.filter((i) => i.category === "new").length);
    expect(p.lines).toBe(15);
  });

  it("points at the same place on the paper when the reader writes the file and page with their words", () => {
    const worded = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(worded) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "file" && typeof x === "string" ? `File ${x}` : k === "page" && typeof x === "string" ? `page ${x}` : worded(x)])) : v;
    const plain = input(landPlan());
    const said = { ...plain, raw: { ...plain.raw, details: worded(plain.raw.details), copies: worded(plain.raw.copies), list: worded(plain.raw.list) } as typeof plain.raw };
    expect(JSON.stringify(said.raw.details)).toContain('"file":"File 1"');
    expect(mergePlan(said)).toEqual(mergePlan(plain));
  });

  it("says what the plan has already, however it is written", () => {
    const doc = landPlan();
    doc.sheet.landName = "KOSGAHAWATTA";
    doc.sheet.previousPlan = { ...doc.sheet.previousPlan, number: "1234", date: "1998-03-15", by: "C. Example" };
    doc.sheet.statedExtent = "0A 2R 8P";
    const p = mergePlan(input(doc));
    expect(row(p, "sheet.landName")).toMatchObject({ category: "same", take: null, why: "Both plans say the same, written a little differently." });
    expect(row(p, "sheet.previousPlan.number")).toMatchObject({ category: "same", why: "Both plans say the same." });
    expect(row(p, "sheet.previousPlan.date").category).toBe("same");
    expect(row(p, "sheet.statedExtent").category).toBe("same");
  });

  it("asks where the two differ, says who wrote the plan's, and never ticks it", () => {
    const doc = landPlan();
    doc.sheet.landName = "Delgahawatta";
    doc.sheet.village = "Otherville";
    doc.provenance["sheet.village"] = { source: "ai_photo", reviewed: false };
    const p = mergePlan(input(doc));
    expect(row(p, "sheet.landName")).toMatchObject({ category: "differs", old: "Kosgahawatta", now: "Delgahawatta", ticked: false, take: "replace", why: "Your plan says something else here." });
    expect(row(p, "sheet.village").why).toContain("read from a scan, and you haven't checked it");
    expect(startChoice(p).taken.has("sheet.landName")).toBe(false);
  });

  it("leaves the old survey's own dates, kind and scale off a new survey, and says so", () => {
    const raw = wholeRead();
    raw.details.fields.push(field("operation", "subdivision", "Resurvey and sub division"));
    const p = mergePlan(input(landPlan(), raw));
    expect(row(p, "own:surveyedOn")).toMatchObject({ category: "not_applicable", old: "10.03.1998", take: null });
    expect(row(p, "own:scale")).toMatchObject({ category: "not_applicable", old: "1:500", ticked: false });
    expect(p.items.some((i) => i.key === "sheet.planNumber" || i.key === "sheet.surveyDate")).toBe(false);
  });

  it("offers them when the new plan is the same plan made again", () => {
    const p = mergePlan({ ...input(landPlan()), as: "same" });
    expect(row(p, "sheet.planNumber")).toMatchObject({ category: "new", old: "1234" });
    expect(row(p, "sheet.surveyDate")).toMatchObject({ category: "new", old: "1998-03-10", edit: "date" });
    expect(row(p, "sheet.planDate").old).toBe("1998-03-15");
    expect(row(p, "own:lot")).toMatchObject({ category: "differs", old: "X", now: "A" });
    expect(row(p, "own:scale").category).toBe("differs");
    expect(p.canChoose).toBe(true);
  });

  it("sets a neighbour beside the one the plan names there, and says where else it has it", () => {
    const doc = landPlan({ adjoining: [{ id: "n1", text: "Land claimed by D. Other", lot: "lot-A", from: ALL_POINTS[1]!.id, to: ALL_POINTS[2]!.id }, { id: "w1", text: "Land claimed by B. Sampler", lot: "lot-A", from: ALL_POINTS[0]!.id, to: ALL_POINTS[1]!.id }] });
    const p = mergePlan(input(doc));
    const [a, b] = p.items.filter((i) => i.key.startsWith("adjoining:"));
    expect(a).toMatchObject({ old: "Land claimed by A. Sampler", now: "Land claimed by D. Other", category: "differs", planKey: "adjoining:n1" });
    expect(b).toMatchObject({ old: "Land claimed by B. Sampler", category: "unclear", take: "add", ticked: false });
    expect(b!.why).toContain("on the west");
  });

  it("gives two neighbours on one side their own rows, and never replaces one label twice", () => {
    const raw = rawRead({ details: details({ placed: [placed("neighbour", "Land claimed by A", "north", "1"), placed("neighbour", "Land claimed by B", "north", "2")] }) });
    const p = mergePlan(input(landPlan({ adjoining: [{ id: "n1", text: "Land of Z", lot: "lot-A", from: ALL_POINTS[1]!.id, to: ALL_POINTS[2]!.id }] }), raw));
    const rows = p.items.filter((i) => i.group === "drawing");
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    expect(rows.filter((r) => r.planKey === "adjoining:n1").length).toBeLessThanOrEqual(1);
    expect(rows.map((r) => r.old).join(" ")).toContain("Land claimed by A");
    expect(rows.map((r) => r.old).join(" ")).toContain("Land claimed by B");
  });

  it("keeps the old plan's codes exactly as it prints them", () => {
    const p = mergePlan(input(landPlan({ codes: [{ code: "BW", meaning: "Barbed Wire", kind: "line", line: "solid", legend: true }] })));
    expect(row(p, "code:bw")).toMatchObject({ category: "differs", old: "Boundary Wall", now: "Barbed Wire" });
    expect(row(p, "code:qz")).toMatchObject({ category: "new", label: "QZ", old: "Queer Zigzag" });
    expect(row(p, "code:qz").why).toContain("added as a mark");
  });

  it("marks what was written by hand for a look, and asks before carrying an old note to a new survey", () => {
    const note = mergePlan(input(landPlan())).items.find((i) => i.group === "notes")!;
    expect(note).toMatchObject({ category: "new", ticked: false, old: "The wall on the north is ruined." });
    expect(note.trust).toMatchObject({ level: "check" });
    expect(note.trust!.why).toContain("It is written by hand on the paper.");
  });

  it("doesn't tick what was hard to read", () => {
    const raw = rawRead({ details: details({ fields: [field("village", "Samp?town", "Samp?town", "unclear"), field("district", "Gampaha", "Gampaha", "partly")] }) });
    const p = mergePlan(input(landPlan(), raw));
    expect(row(p, "sheet.village").trust!.level).toBe("unclear");
    // Kept out of the new things, which can be ticked together, and still there to put on once it is made out.
    expect(row(p, "sheet.village")).toMatchObject({ category: "unclear", take: "add", ticked: false });
    expect(row(p, "sheet.district").ticked).toBe(false);
  });

  it("keeps a thing it can't place in the list of things to place, and compares the figures without offering them", () => {
    const p = mergePlan(input(landPlan()));
    expect(row(p, "place:well")).toMatchObject({ category: "unclear", take: "list", ticked: true });
    const sides = p.items.filter((i) => i.key.startsWith("side:"));
    expect(sides).toHaveLength(5);
    expect(sides.every((s) => s.category === "same" && s.take === null && !s.ticked)).toBe(true);
    expect(p.items.filter((i) => i.group === "measures" || i.group === "points").every((i) => i.take === null)).toBe(true);
  });

  it("changes neither the plan nor the read", () => {
    const [doc, raw] = [landPlan(), wholeRead()];
    const was = JSON.stringify([doc, raw]);
    const p = mergePlan(input(doc, raw));
    mergeInto(input(doc, raw), startChoice(p));
    expect(JSON.stringify([doc, raw])).toBe(was);
  });
});

describe("what the surveyor takes, put on the plan", () => {
  it("puts on what is ticked, each with where it was read, waiting for a check", () => {
    const doc = landPlan();
    const p = mergePlan(input(doc));
    const m = mergeInto(input(doc), startChoice(p));
    expect(m.document.sheet).toMatchObject({ landName: "Kosgahawatta", alias: "Delgahawatta", village: "Sampletown", district: "Gampaha" });
    expect(m.document.sheet.previousPlan).toMatchObject({ number: "1234", date: "1998-03-15", by: "C. Example" });
    expect(m.document.adjoining.map((a) => a.text)).toEqual(["Land claimed by A. Sampler", "Land claimed by B. Sampler"]);
    expect(m.document.roads[0]).toMatchObject({ name: "Temple Road" });
    expect(m.document.provenance["sheet.landName"]).toEqual({ source: "ai_photo", reviewed: false });
    expect(m.document.detailsRead!.trace!["sheet.landName"]).toMatchObject({ file: 1, words: "Kosgahawatta alias Delgahawatta" });
    expect(m.document.detailsRead!.sources).toEqual([SCAN]);
    expect(m.document.detailsRead!.toPlace).toEqual([{ kind: "well", text: "Well", side: "inside" }]);
    expect(m.undone).toEqual([]);
    expect(surveyDocumentSchema.safeParse(m.document).success).toBe(true);
  });

  it("never touches the land: its points, corners, measurements and settings are as they were", () => {
    const doc = landPlan();
    const m = mergeInto(input(doc), { ...startChoice(mergePlan(input(doc))), taken: new Map(mergePlan(input(doc)).items.filter((i) => i.take).map((i) => [i.key, i.now])) });
    expect(m.document.lots).toEqual(doc.lots);
    expect(m.document.roads.map((r) => [r.edgeA, r.edgeB, r.width])).toEqual(doc.roads.map((r) => [r.edgeA, r.edgeB, r.width]));
    expect(m.document.features).toEqual(doc.features);
    // The scale was taken, as asked, and nothing else of the settings.
    expect({ ...m.document.settings, scale: doc.settings.scale }).toEqual(doc.settings);
  });

  it("leaves what differs alone until it is settled, and counts it", () => {
    const doc = landPlan();
    doc.sheet.landName = "Delgahawatta";
    const m = mergeInto(input(doc), startChoice(mergePlan(input(doc))));
    expect(m.document.sheet.landName).toBe("Delgahawatta");
    expect(m.undecided).toBe(1);
    const took = mergeInto(input(doc), choice({ taken: { "sheet.landName": "Delgahawatta" } }));
    expect(took.document.sheet.landName).toBe("Kosgahawatta");
    expect(took.document.provenance["sheet.landName"]).toEqual({ source: "ai_photo", reviewed: true });
    expect(took.put[0]).toMatchObject({ was: "Delgahawatta", now: "Kosgahawatta", confirmed: true });
    const mine = mergeInto(input(doc), choice({ mine: ["sheet.landName"] }));
    expect(mine.document.sheet.landName).toBe("Delgahawatta");
    expect(mine.undecided).toBe(0);
  });

  it("the plan's own, kept, settles the line of the paper that says the other, and only while the plan's words stand", () => {
    const doc = landPlan();
    doc.sheet.landName = "Otherland";
    doc.sheet.alias = "Othername";
    const m = mergeInto(input(doc), choice({ mine: ["sheet.landName", "sheet.alias"] }));
    const title = m.document.detailsRead!.inventory!.find((l) => l.kind === "title")!;
    expect(title.for).toEqual(["sheet.landName", "sheet.alias"]);
    expect(m.document.detailsRead!.settled?.[title.id]).toBe("right");
    // Left open, the same line waits: only the surveyor's word settles it.
    const open = mergeInto(input(doc), choice({ mine: ["sheet.landName"] })).document;
    const later = structuredClone(m.document);
    later.sheet.landName = "Anotherland";
    const carried = (d: SurveyDocument) => buildPlan({ points: ALL_POINTS, document: d, crsId: "local", crsConfirmation: null, surveyor: null, approval: null }).transfer!.lines.find((l) => l.id === title.id)!;
    expect([m.document, open, later].map((d) => carried(d).state)).toEqual(["carried", "differs", "differs"]);
  });

  it("takes the surveyor's own words over what was read, and refuses half a date", () => {
    const doc = landPlan();
    const m = mergeInto(input(doc), choice({ taken: { "sheet.landName": "", "sheet.previousPlan.date": "" }, edits: { "sheet.landName": "  Kosgahawatta  East ", "sheet.previousPlan.date": "March 1998" } }));
    expect(m.document.sheet.landName).toBe("Kosgahawatta East");
    expect(m.document.provenance["sheet.landName"]!.reviewed).toBe(true);
    expect(m.document.sheet.previousPlan.date).toBe("");
    expect(m.undone).toEqual([{ label: "Its date", why: "What you typed isn't a whole date: give the day, the month and the year." }]);
    expect(editedValue({ key: "sheet.surveyDate", edit: "date" }, "5th March 1998")).toBe("1998-03-05");
  });

  it("one mark for a road waits while any part of it does", () => {
    const doc = landPlan();
    const m = mergeInto(input(doc), choice({ taken: { "road:road-1:name": "", "road:road-1:start": "" }, confirmed: ["road:road-1:start"] }));
    expect(m.document.provenance["road:road-1"]!.reviewed).toBe(false);
    const both = mergeInto(input(doc), choice({ taken: { "road:road-1:name": "", "road:road-1:start": "" }, confirmed: ["road:road-1:name", "road:road-1:start"] }));
    expect(both.document.provenance["road:road-1"]!.reviewed).toBe(true);
  });

  it("adds codes as printed and takes back the word that the list was checked", () => {
    const doc = landPlan({ codes: [{ code: "BW", meaning: "Barbed Wire", kind: "line", line: "solid", legend: true }] });
    doc.provenance.codes = { source: "engine", reviewed: true };
    const m = mergeInto(input(doc), choice({ taken: { "code:qz": "", "code:bw": "Barbed Wire" } }));
    expect(m.document.codes).toEqual([{ code: "BW", meaning: "Boundary Wall", kind: "line", line: "solid", legend: true }, { code: "QZ", meaning: "Queer Zigzag", kind: "mark", line: "solid", legend: true }]);
    expect(m.document.provenance.codes!.reviewed).toBe(false);
  });

  it("joins every line of the paper to what the plan then holds, and leaves out what wasn't taken", () => {
    const doc = landPlan();
    doc.sheet.village = "Sampletown";
    const p = mergePlan(input(doc));
    const m = mergeInto(input(doc), startChoice(p));
    const by = (words: string) => m.document.detailsRead!.inventory!.find((l) => l.words.includes(words))!;
    const neighbour = by("B. Sampler");
    const label = m.document.adjoining.find((a) => a.text.includes("B. Sampler"))!;
    expect(neighbour.for).toContain(`adjoining:${label.id}`);
    expect(itemWords(m.document, neighbour.for![0]!)).toContain("B. Sampler");
    const bare = mergeInto(input(doc), choice());
    expect(bare.document.adjoining).toEqual([]);
    expect(bare.document.detailsRead!.inventory!.find((l) => l.words.includes("B. Sampler"))!.for ?? []).toEqual([]);
    // Every line of the paper is kept, taken or not: nothing read is dropped quietly.
    expect(bare.document.detailsRead!.inventory).toHaveLength(15);
  });

  it("reading the same scan again finds everything there already, and puts nothing on twice", () => {
    const doc = landPlan();
    const first = mergeInto(input(doc), startChoice(mergePlan(input(doc)))).document;
    const p = mergePlan(input(first));
    expect(p.again).toEqual([SCAN]);
    expect(p.items.filter((i) => i.ticked && i.group !== "notes").map((i) => i.key)).toEqual([]);
    expect(p.items.filter((i) => i.category === "differs")).toEqual([]);
    const second = mergeInto(input(first), startChoice(p)).document;
    expect(second.adjoining).toEqual(first.adjoining);
    expect(second.sheet).toEqual(first.sheet);
    expect(second.codes).toEqual(first.codes);
    expect(second.detailsRead!.sources).toHaveLength(1);
    expect(second.detailsRead!.inventory).toHaveLength(15);
  });

  it("works from the plan as it is when the surveyor presses, not as it was when the scan was read", () => {
    const doc = landPlan();
    const c = startChoice(mergePlan(input(doc)));
    const since = structuredClone(doc);
    since.sheet.landName = "Typed while it read";
    const m = mergeInto(input(since), c);
    // Ticked as new, and the plan has filled it since: put on it would write over the surveyor's words.
    expect(m.document.sheet.landName).toBe("Typed while it read");
    expect(m.undone).toContainEqual({ label: "Land called", why: "Your plan has changed here since: it says Typed while it read now." });
  });

  it("a deed, with no number of its own and no list, still goes on", () => {
    const raw = rawRead({ details: details({ fields: [field("landName", "Kosgahawatta")] }), list: { lines: [line("Kosgahawatta", "title")], own: noOwn(), cut: "no" } });
    const m = mergeInto(input(landPlan(), raw), choice({ taken: { "sheet.landName": "" } }));
    expect(m.document.sheet.landName).toBe("Kosgahawatta");
    expect(m.document.detailsRead!.as).toBeUndefined();
  });
});

/** Another old plan than the whole read's: its own number, surveyor and lot, on a scan of its own. */
const otherPlan = () =>
  rawRead({
    at: "2026-12-19T07:00:00.000Z",
    sources: [SCAN_TWO],
    details: details({ fields: [field("previousPlanNumber", "777", "Plan No. 777"), field("pattu", "Sample Pattu")] }),
    list: { lines: [line("Plan No. 777", "plan_number"), line("Sample Pattu", "title")], own: { ...noOwn(), planNumber: "777", by: "D. Another", lot: "7" }, cut: "no" },
  });
const all = (document: SurveyDocument, raw = wholeRead(), as?: MergePlan["as"]) => mergeInto(input(document, raw), startChoice(mergePlan({ ...input(document, raw), ...(as ? { as } : {}) })));

describe("a second old plan on the same one", () => {
  it("is never given the first one's facts", () => {
    const one = all(landPlan()).document;
    const p = mergePlan(input(one, otherPlan()));
    // The second names no date and no surveyor for itself beyond its own, so neither of the first's is said of it.
    expect(p.items.filter((i) => /1998|C\. Example|Kosgahawatta/.test(`${i.old} ${i.words}`))).toEqual([]);
    expect(row(p, "sheet.previousPlan.number")).toMatchObject({ category: "differs", old: "777", now: "1234", ticked: false });
    expect(p.lines).toBe(2);
  });

  it("leaves the record saying whose facts it keeps until its number is on the plan", () => {
    const one = all(landPlan()).document;
    const kept = all(one, otherPlan()).document;
    expect(kept.sheet.previousPlan.number).toBe("1234");
    expect(kept.sheet.pattu).toBe("Sample Pattu");
    expect(kept.detailsRead!.own).toMatchObject({ planNumber: "1234", by: "C. Example", lot: "X" });
    const p = mergePlan(input(one, otherPlan()));
    const turned = mergeInto(input(one, otherPlan()), choice({ as: p.as, taken: { "sheet.previousPlan.number": "1234" } })).document;
    expect(turned.sheet.previousPlan.number).toBe("777");
    expect(turned.detailsRead!.own).toEqual({ planNumber: "777", by: "D. Another", lot: "7" });
    // Every line of both stays, each with its own scan.
    expect(turned.detailsRead!.inventory).toHaveLength(17);
    expect(turned.detailsRead!.sources!.map((s) => s.name)).toEqual(["old plan.jpg", "field notes.pdf"]);
    expect(turned.detailsRead!.inventory!.find((l) => l.words === "Sample Pattu")!.file).toBe(2);
  });

  it("is cited by a plan that is the first one made again, which stays that", () => {
    const one = all(landPlan(), wholeRead(), "same").document;
    expect(one.detailsRead!.as).toBe("same");
    expect(one.sheet.planNumber).toBe("1234");
    const p = mergePlan(input(one, otherPlan()));
    expect(p.as).toBe("resurvey");
    expect(p.asChanged).toBe(false);
    const two = mergeInto(input(one, otherPlan()), startChoice(p)).document;
    expect(two.sheet.planNumber).toBe("1234");
    expect(two.detailsRead!.as).toBe("same");
    expect(two.detailsRead!.own!.planNumber).toBe("1234");
  });
});

describe("what the plan is, said differently on a second look", () => {
  it("lists every word that changes with it, ticked and said, and nothing changes unsaid", () => {
    const one = all(landPlan()).document;
    expect(one.sheet.previousPlan).toMatchObject({ number: "1234", by: "C. Example" });
    const p = mergePlan({ ...input(one), as: "same" });
    expect(p.asChanged).toBe(true);
    for (const k of ["sheet.previousPlan.number", "sheet.previousPlan.date", "sheet.previousPlan.by"]) expect(row(p, k)).toMatchObject({ category: "differs", take: "replace", ticked: true, old: "" });
    expect(row(p, "sheet.previousPlan.number").why).toContain("doesn't cite itself");
    const again = mergeInto(input(one), startChoice(p));
    expect(again.document.sheet).toMatchObject({ planNumber: "1234", surveyDate: "1998-03-10", previousPlan: { number: "", date: "", by: "" } });
    expect(again.document.detailsRead!.as).toBe("same");
    expect(Object.keys(again.document.provenance).filter((k) => k.startsWith("sheet.previousPlan"))).toEqual([]);
    expect(again.document.detailsRead!.trace!["sheet.previousPlan.number"]).toBeUndefined();
    expect(surveyDocumentSchema.safeParse(again.document).success).toBe(true);
    // Unticked, they stay as the surveyor has them.
    const left = mergeInto(input(one), { ...startChoice(p), taken: new Map(), off: new Set(p.items.map((i) => i.key)) });
    expect(left.put).toEqual([]);
    expect(left.document.sheet).toEqual(one.sheet);
    // And back: what is the old plan's own comes off again.
    const back = mergePlan({ ...input(again.document), as: "resurvey" });
    expect(row(back, "sheet.planNumber")).toMatchObject({ category: "differs", old: "", now: "1234", ticked: true });
    expect(mergeInto(input(again.document), startChoice(back)).document.sheet).toEqual(one.sheet);
  });

  it("takes the old plan's letter off the plan's one lot only while nobody has checked it", () => {
    const bare = landPlan();
    bare.lots[0]!.label = "";
    // A letter is never ticked by itself: the surveyor takes it.
    const start = startChoice(mergePlan({ ...input(bare), as: "same" }));
    expect(start.taken.has("own:lot")).toBe(false);
    const same = mergeInto(input(bare), { ...start, taken: new Map([...start.taken, ["own:lot", ""]]) }).document;
    expect(same.lots[0]!.label).toBe("X");
    const p = mergePlan({ ...input(same), as: "resurvey" });
    expect(row(p, "own:lot")).toMatchObject({ category: "differs", take: "replace", ticked: true, old: "" });
    expect(mergeInto(input(same), startChoice(p)).document.lots[0]!.label).toBe("");
    const sure = structuredClone(same);
    sure.provenance["lot:lot-A"] = { source: "ai_photo", reviewed: true };
    expect(mergePlan({ ...input(sure), as: "resurvey" }).items.some((i) => i.key === "own:lot" && i.take === "replace")).toBe(false);
  });

  it("says nothing of a change when the plan is what it was", () => {
    const one = all(landPlan()).document;
    expect(mergePlan(input(one)).asChanged).toBe(false);
    expect(mergePlan(input(one)).items.filter((i) => i.ticked)).toEqual([]);
  });
});

describe("the old plan's own number and dates, where only its details give them", () => {
  const bare = () => rawRead({ details: details({ fields: [field("planNumber", "1234", "Plan No. 1234"), field("surveyDate", "1998.03.10", "Surveyed on 1998.03.10"), field("village", "Sampletown")] }) });

  it("are offered to the same plan made again, with where they were read", () => {
    const p = mergePlan({ ...input(landPlan(), bare()), as: "same" });
    expect(row(p, "sheet.surveyDate")).toMatchObject({ category: "new", old: "1998-03-10", words: "Surveyed on 1998.03.10", group: "dates", ticked: true });
    const r = mergeInto(input(landPlan(), bare()), startChoice(p));
    expect(r.document.sheet.surveyDate).toBe("1998-03-10");
    expect(r.document.detailsRead!.trace!["sheet.surveyDate"]).toMatchObject({ file: 1, page: 1, words: "Surveyed on 1998.03.10" });
    expect(surveyDocumentSchema.safeParse(r.document).success).toBe(true);
  });

  it("are asked about when they aren't whole, and left off a new survey", () => {
    const raw = bare();
    raw.details.fields[1] = field("surveyDate", "March 1998", "Surveyed in March 1998");
    const p = mergePlan({ ...input(landPlan(), raw), as: "same" });
    expect(row(p, "own:surveyDate")).toMatchObject({ category: "unclear", old: "March 1998", take: null });
    const fresh = mergePlan({ ...input(landPlan(), raw), as: "resurvey" });
    expect(fresh.items.some((i) => i.key === "sheet.surveyDate" || i.key === "sheet.planNumber")).toBe(false);
    expect(row(fresh, "own:planNumber")).toMatchObject({ category: "not_applicable", old: "1234" });
  });

  it("read two ways are a question, not a choice made here", () => {
    const raw = wholeRead();
    raw.details.fields.push(field("planNumber", "1284", "Plan No. 1284"));
    const p = mergePlan({ ...input(landPlan(), raw), as: "same" });
    expect(row(p, "sheet.planNumber")).toMatchObject({ old: "1234" });
    expect(row(p, "own:planNumber")).toMatchObject({ category: "unclear", old: "1284", take: null });
  });
});

describe("the old plan's bearings and distances, kept from an earlier read", () => {
  const worked = () => {
    const doc = all(landPlan()).document;
    const side = doc.detailsRead!.figures!.lots[0]!.legs[1]!;
    side.distance = "46.00";
    side.checked = true;
    return doc;
  };

  it("stay as the surveyor put them right, whatever the same scan says again", () => {
    const doc = worked();
    const p = mergePlan(input(doc));
    const r = mergeInto(input(doc), startChoice(p));
    expect(r.document.detailsRead!.figures).toEqual(doc.detailsRead!.figures);
    // A fresh read of the scan that copies the same figures takes nothing from them either.
    const anew = { ...wholeRead(), at: "2026-12-19T09:00:00.000Z" };
    expect(mergeInto(input(doc, anew), startChoice(mergePlan(input(doc, anew)))).document.detailsRead!.figures!.lots[0]!.legs[1]).toMatchObject({ distance: "46.00", checked: true });
  });

  it("give way to another read's only on the surveyor's tick", () => {
    const doc = worked();
    const raw = otherPlan();
    const copy = copyOf({ lots: [{ label: "7", sup: "", extent: "", from: "table", file: "1", page: "1", part: "left", legs: printedLegs(LAND.slice(0, 4)) }] });
    const read = { ...raw, copies: [copy, copy] as [typeof copy, typeof copy] };
    const p = mergePlan(input(doc, read));
    expect(row(p, "figures")).toMatchObject({ category: "unclear", take: "replace", ticked: false, old: "1 lot of 4 sides", now: "1 lot of 5 sides" });
    expect(row(p, "figures").why).toContain("1 side you checked or put right");
    expect(mergeInto(input(doc, read), startChoice(p)).document.detailsRead!.figures).toEqual(doc.detailsRead!.figures);
    const taken = mergeInto(input(doc, read), choice({ as: p.as, taken: { figures: row(p, "figures").now } })).document;
    expect(taken.detailsRead!.figures!.lots.map((l) => [l.label, l.file])).toEqual([["7", 2]]);
    expect(surveyDocumentSchema.safeParse(taken).success).toBe(true);
  });
});

describe("one mark for several things", () => {
  it("isn't settled by a note checked beside one nobody has looked at", () => {
    const raw = rawRead({ list: { lines: [line("The wall on the north is ruined.", "note"), line("A second note altogether", "note")], own: noOwn(), cut: "no" } });
    const p = mergePlan(input(landPlan(), raw));
    const notes = p.items.filter((i) => i.group === "notes");
    const taken = Object.fromEntries(notes.map((i) => [i.key, i.now]));
    expect(mergeInto(input(landPlan(), raw), choice({ taken, confirmed: [notes[1]!.key] })).document.provenance.notes).toMatchObject({ reviewed: false });
    expect(mergeInto(input(landPlan(), raw), choice({ taken, confirmed: notes.map((i) => i.key) })).document.provenance.notes).toMatchObject({ reviewed: true });
    // Nor on a plan that has an unchecked note of its own from an earlier read.
    const had = landPlan({ notes: ["An earlier note"], provenance: { notes: { source: "ai_photo", reviewed: false } } });
    expect(mergeInto(input(had, raw), choice({ taken, confirmed: notes.map((i) => i.key) })).document.provenance.notes).toMatchObject({ reviewed: false });
  });
});

describe("words too long for their place on the plan", () => {
  it("are never ticked, say why, and go on once they are put shorter", () => {
    const lots = Array.from({ length: 22 }, (_, i) => i + 1).join(", ");
    const raw = rawRead({ list: { lines: [line(`Lots ${lots}`, "title"), line("Plan No. 1234", "plan_number")], own: { ...noOwn(), planNumber: "1234", citedNumber: "99", citedLots: lots }, cut: "no" } });
    const p = mergePlan({ ...input(landPlan(), raw), as: "same" });
    const item = row(p, "sheet.parentLots");
    expect(item).toMatchObject({ category: "unclear", ticked: false, take: "add", edit: "words" });
    expect(item.why).toContain("holds 60");
    const taken = { [item.key]: item.now };
    const no = mergeInto(input(landPlan(), raw), choice({ as: "same", taken }));
    expect(no.document.sheet.parentLots).toBe("");
    expect(no.undone[0]!.why).toContain("longer than the 60 characters");
    expect(surveyDocumentSchema.safeParse(no.document).success).toBe(true);
    expect(mergeInto(input(landPlan(), raw), choice({ as: "same", taken, edits: { [item.key]: "1 to 22" } })).document.sheet.parentLots).toBe("1 to 22");
  });
});

describe("a list that is full", () => {
  it("names what didn't fit among the things to place", () => {
    const doc = landPlan();
    const things = Array.from({ length: 20 }, (_, i) => ({ kind: "gate" as const, text: `Gate ${i + 1}`, side: "inside" as const }));
    doc.detailsRead = { at: "2026-12-01T00:00:00.000Z", toPlace: things, legend: [] };
    const p = mergePlan(input(doc));
    const r = mergeInto(input(doc), startChoice(p));
    expect(r.document.detailsRead!.toPlace).toHaveLength(20);
    expect(r.undone.find((u) => /holds 20/.test(u.why))).toBeDefined();
    expect(surveyDocumentSchema.safeParse(r.document).success).toBe(true);
  });
});
