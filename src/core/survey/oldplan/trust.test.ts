/**
 * Trust levels and the trace of where a detail was read (stage 360, ADR 0366 and 0367). SYNTHETIC: a made-up lot, made-up names, and a
 * reader's answer faked here. No model is called.
 */
import { describe, expect, it } from "vitest";
import { acceptDraft, applyReview, type DraftOutput } from "../ai-draft";
import { emptyDocument, pruneProvenance, surveyDocumentSchema, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { checkFigures, mergeFigures, type FiguresOutput } from "./figures";
import { PROVINCE_DISTRICTS, detailTrust, detailsTrust, extentParts, legTrust, lotTrust, sidesCompared, trustCounts, trustSentence } from "./trust";

const pt = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null });
const POINTS = [pt("1", 0, 0), pt("2", 20, 0), pt("3", 20, 10), pt("4", 0, 10)];
const plan = (over: Partial<SurveyDocument> = {}): SurveyDocument => ({ ...emptyDocument(), lots: [{ id: "lot-x", label: "X", sup: "", note: "", points: POINTS.map((p) => p.id) }], ...over });
const empty = (): DraftOutput => ({ lots: [], roads: [], adjoining: [], fields: [], notes: [], questions: [], placed: [], legend: [] });
const SHA = (c: string) => c.repeat(64);
const SOURCES = [
  { name: "old-plan.pdf", sha256: SHA("a"), kind: "application/pdf" as const, pages: 2 },
  { name: "deed.jpg", sha256: SHA("b"), kind: "image/jpeg" as const, pages: 1 },
];
const NOW = new Date("2026-12-17T08:00:00Z");
const read = (o: Partial<DraftOutput>, doc = plan(), sources: typeof SOURCES | null = SOURCES) => acceptDraft({ ...empty(), ...o }, { document: doc, points: POINTS, source: "ai_photo", brief: "", now: NOW, ...(sources ? { sources } : {}) });

describe("where a detail was read", () => {
  it("keeps the source, the page, the part of the page and the words for each detail the reader placed", () => {
    const r = read({
      fields: [
        { field: "village", value: "Udugampola", evidence: "situated at Udugampola", file: "1", page: "2", part: "top", clear: "clear" },
        { field: "district", value: "Gampaha", evidence: "Gampaha District", file: "2", page: "1", part: "middle", clear: "partly" },
      ],
      placed: [{ kind: "neighbour", text: "Land claimed by Jayasena", side: "north", order: "1", evidence: "Land claimed by Jayasena", file: "1", page: "1", part: "top_right", clear: "clear" }],
    });
    const d = r.document.detailsRead!;
    expect(d.sources).toEqual(SOURCES);
    expect(d.trace!["sheet.village"]).toEqual({ file: 1, page: 2, part: "top", clear: "clear", words: "situated at Udugampola" });
    expect(d.trace!["sheet.district"]).toEqual({ file: 2, page: 1, part: "middle", clear: "partly", words: "Gampaha District" });
    const adjoining = r.document.adjoining[0]!;
    expect(d.trace![`adjoining:${adjoining.id}`]).toMatchObject({ file: 1, page: 1, part: "top_right" });
    expect(r.accepted.find((a) => a.key === "sheet.village")?.source).toEqual({ file: 1, page: 2, part: "top", clear: "clear" });
    expect(surveyDocumentSchema.safeParse(r.document).success).toBe(true);
  });

  it("keeps nothing the reader made up: a file that wasn't sent, a page the file doesn't have", () => {
    const r = read({
      fields: [
        { field: "village", value: "Udugampola", evidence: "Udugampola", file: "7", page: "1", part: "top", clear: "clear" },
        { field: "district", value: "Gampaha", evidence: "Gampaha District", file: "1", page: "9", clear: "clear" },
        { field: "province", value: "Western", evidence: "Western Province" },
      ],
    });
    const trace = r.document.detailsRead?.trace ?? {};
    expect(trace["sheet.village"]).toBeUndefined();
    // A page the file doesn't have is its first page, and a part that wasn't said is the whole page.
    expect(trace["sheet.district"]).toMatchObject({ file: 1, page: 1, part: "whole" });
    expect(trace["sheet.province"]).toBeUndefined();
    // The values themselves are still read: where they were seen is the only thing dropped.
    expect(r.document.sheet.village).toBe("Udugampola");
  });

  it("a read that doesn't say what it was made from keeps no trace, as before", () => {
    const r = read({ fields: [{ field: "village", value: "Udugampola", evidence: "Udugampola", file: "1", page: "1", part: "top", clear: "clear" }] }, plan(), null);
    expect(r.document.detailsRead).toBeUndefined();
    expect(r.accepted[0]!.source).toBeUndefined();
  });

  it("a second read adds its scans once and points at its own, never at the first read's", () => {
    const first = read({ fields: [{ field: "village", value: "Udugampola", evidence: "Udugampola", file: "1", page: "1", part: "top", clear: "clear" }] }, plan(), [SOURCES[0]!]);
    const deed = { name: "deed-2.jpg", sha256: SHA("c"), kind: "image/jpeg" as const, pages: 1 };
    const second = read({ fields: [{ field: "district", value: "Gampaha", evidence: "Gampaha District", file: "2", page: "1", part: "left", clear: "clear" }] }, first.document, [SOURCES[0]!, deed]);
    const d = second.document.detailsRead!;
    expect(d.sources!.map((s) => s.name)).toEqual(["old-plan.pdf", "deed-2.jpg"]);
    expect(d.trace!["sheet.village"]!.file).toBe(1);
    expect(d.trace!["sheet.district"]!.file).toBe(2);
  });

  it("forgets where a detail was read once the detail is taken out", () => {
    const r = read({
      fields: [
        { field: "village", value: "Udugampola", evidence: "Udugampola", file: "1", page: "1", part: "top", clear: "clear" },
        { field: "district", value: "Gampaha", evidence: "Gampaha District", file: "1", page: "1", part: "top", clear: "clear" },
      ],
    });
    const kept = pruneProvenance(applyReview(plan(), r, { removed: new Set(["sheet.village"]), confirmed: new Set() }));
    expect(Object.keys(kept.detailsRead?.trace ?? {})).toEqual(["sheet.district"]);
    expect(kept.sheet.village).toBe("");
    expect(surveyDocumentSchema.safeParse(kept).success).toBe(true);
  });
});

describe("how far to trust a detail", () => {
  const clear = (words: string) => ({ clear: "clear" as const, words });
  it("calls a plainly read value with nothing against it read clearly, and says so", () => {
    expect(detailTrust("sheet.village", "Udugampola", clear("situated at Udugampola"), NOW)).toEqual({ level: "sure", why: ["The reader saw every character plainly, and nothing checked speaks against it."] });
  });
  it("says nothing about a detail read before it was known how", () => {
    expect(detailTrust("sheet.village", "Udugampola", undefined, NOW)).toBeNull();
  });
  it("lowers the level by the reader's own word, never raises it", () => {
    expect(detailTrust("sheet.village", "Udugampola", { clear: "partly", words: "Udugampola" }, NOW)?.level).toBe("check");
    expect(detailTrust("sheet.village", "Udugampola", { clear: "unclear", words: "Udugampola" }, NOW)?.level).toBe("unclear");
    expect(detailTrust("sheet.village", "Udugampola", clear(""), NOW)).toMatchObject({ level: "check", why: ["No words from the page were kept for it."] });
  });
  it("checks a date as a date", () => {
    expect(detailTrust("sheet.previousPlan.date", "1998-06-03", clear("dated 03.06.1998"), NOW)?.level).toBe("sure");
    expect(detailTrust("sheet.previousPlan.date", "1998-06-03", clear("dated 03.06.98"), NOW)?.level).toBe("sure");
    expect(detailTrust("sheet.previousPlan.date", "2031-06-03", clear("dated 03.06.2031"), NOW)?.why).toContain("The date is in the future.");
    expect(detailTrust("sheet.previousPlan.date", "1998-06-03", clear("dated 03.06.1989"), NOW)?.why).toContain("Its year isn't among the words kept from the page.");
    expect(detailTrust("sheet.previousPlan.date", "June 1998", clear("June 1998"), NOW)?.level).toBe("unclear");
  });
  it("checks an extent written two ways against itself", () => {
    // 5.00 perches is 126.464 m2, and 0.01265 hectares is 126.5 m2: within the half places of the two.
    expect(extentParts("0.01265 Hectares ( 0 A. 0 R. 05.00 P. )")!.diffM2).toBeLessThan(extentParts("0.01265 Hectares ( 0 A. 0 R. 05.00 P. )")!.allowedM2);
    expect(detailTrust("sheet.statedExtent", "0.01265 Hectares ( 0 A. 0 R. 05.00 P. )", clear("0.01265 Hectares ( 0 A. 0 R. 05.00 P. )"), NOW)?.level).toBe("sure");
    // One figure misread (8 for 5): the two ways no longer say the same land.
    expect(detailTrust("sheet.statedExtent", "0.01265 Hectares ( 0 A. 0 R. 08.00 P. )", clear("0.01265 Hectares ( 0 A. 0 R. 08.00 P. )"), NOW)?.why).toContain("Its two ways of writing the extent don't agree with each other: one of them may be misread.");
    expect(extentParts("0 A. 2 R. 04.60 P.")).toBeNull();
    expect(detailTrust("sheet.statedExtent", "about two roods", clear("about two roods"), NOW)?.level).toBe("check");
  });
  it("wants a plan number's figures to be in the words kept from the page", () => {
    expect(detailTrust("sheet.previousPlan.number", "806/1999", clear("Plan No. 806/1999"), NOW)?.level).toBe("sure");
    expect(detailTrust("sheet.previousPlan.number", "866/1999", clear("Plan No. 806/1999"), NOW)?.why).toContain("A figure in it isn't among the words kept from the page.");
    expect(detailTrust("sheet.previousPlan.number", "A/B", clear("Plan No. A/B"), NOW)?.why).toContain("A plan number usually holds a figure, and this has none.");
  });
  it("flags a mark for a character that couldn't be read", () => {
    for (const v of ["Jayas?na", "Jayas[e]na", "Jayas…na", "illegible"]) expect(detailTrust("sheet.landName", v, clear(v), NOW)?.level, v).toBe("check");
  });
  it("knows the districts and provinces only well enough to ask", () => {
    expect(Object.values(PROVINCE_DISTRICTS).flat()).toHaveLength(25);
    expect(Object.keys(PROVINCE_DISTRICTS)).toHaveLength(9);
    expect(detailTrust("sheet.district", "Gampaha", clear("Gampaha District"), NOW)?.level).toBe("sure");
    expect(detailTrust("sheet.district", "Gampaha District", clear("Gampaha District"), NOW)?.level).toBe("sure");
    expect(detailTrust("sheet.district", "Gamapaha", clear("Gamapaha District"), NOW)?.level).toBe("check");
    expect(detailTrust("sheet.province", "North Western Province", clear("North Western Province"), NOW)?.level).toBe("sure");
    expect(detailTrust("sheet.province", "Westren", clear("Westren Province"), NOW)?.level).toBe("check");
  });
  it("asks about a district read under another province, on both", () => {
    const r = read({
      fields: [
        { field: "district", value: "Gampaha", evidence: "Gampaha District", file: "1", page: "1", part: "top", clear: "clear" },
        { field: "province", value: "Southern Province", evidence: "Southern Province", file: "1", page: "1", part: "top", clear: "clear" },
        { field: "village", value: "Udugampola", evidence: "Udugampola", file: "1", page: "1", part: "top", clear: "clear" },
      ],
    });
    const t = detailsTrust(r.document, NOW);
    expect(t.get("sheet.district")).toEqual({ level: "check", why: ["Gampaha isn't a district of the Southern Province: one of the two may be misread."] });
    expect(t.get("sheet.province")?.level).toBe("check");
    expect(t.get("sheet.village")?.level).toBe("sure");
    expect(trustSentence(trustCounts(t.values()), "detail", "details")).toBe("3 details read: 1 read clearly, 2 to check.");
  });
  it("says its counts only for levels that have any", () => {
    expect(trustSentence({ sure: 0, check: 0, unclear: 0 }, "detail", "details")).toBe("");
    expect(trustSentence({ sure: 1, check: 0, unclear: 0 }, "detail", "details")).toBe("1 detail read: 1 read clearly.");
    expect(trustSentence({ sure: 4, check: 1, unclear: 2 }, "figure", "figures")).toBe("7 figures read: 4 read clearly, 1 to check, 2 hard to read.");
  });
});

describe("how far to trust a figure", () => {
  type Leg = FiguresOutput["lots"][number]["legs"][number];
  const leg = (from: string, to: string, bearing: string, distance: string, clear: Leg["clear"] = "clear"): Leg => ({ from, to, bearing, distance, clear });
  const RECT = [leg("1", "2", "90° 00' 00\"", "30.00"), leg("2", "3", "180° 00' 00\"", "20.00"), leg("3", "4", "270° 00' 00\"", "30.00"), leg("4", "1", "0° 00' 00\"", "20.00")];
  const out = (legs: Leg[], extent = "0 A. 0 R. 23.72 P."): FiguresOutput => ({ lots: [{ label: "X", sup: "", extent, from: "table", file: "1", page: "1", part: "bottom", legs }], coordinates: [], distanceUnit: "metres", north: "", scale: "", questions: [] });
  const both = (a: FiguresOutput, b: FiguresOutput | null = a) => {
    const record = mergeFigures(a, b, "2026-12-17T10:00:00.000Z").record;
    const check = checkFigures(record)[0]!;
    return { record, lot: record.lots[0]!, check };
  };

  it("is sure of a lot both reads agree on that closes and encloses its printed extent", () => {
    const { lot, check } = both(out(RECT));
    expect(lotTrust(lot, check, true)).toEqual({ level: "sure", why: ["Both reads agree on every figure, and the figures close exactly.", "The area they enclose is within 1% of the extent the plan prints."] });
    expect(lot.legs.every((g) => legTrust(g, check, true).level === "sure")).toBe(true);
  });

  it("is never sure on one read alone", () => {
    const { lot, check } = both(out(RECT), null);
    expect(lotTrust(lot, check, false).level).toBe("check");
    expect(legTrust(lot.legs[0]!, check, false).why).toContain("It wasn't set against a second read side by side, so there is nothing to prove it by.");
  });

  it("names the figure the reads differ on, with both readings", () => {
    const { lot, check } = both(out(RECT), out([RECT[0]!, leg("2", "3", "180° 00' 00\"", "26.00"), RECT[2]!, RECT[3]!]));
    expect(legTrust(lot.legs[1]!, check, true)).toMatchObject({ level: "check", why: ["The two reads differ on the distance: 20.00 and 26.00."] });
    expect(legTrust(lot.legs[0]!, check, true).level).toBe("sure");
    expect(lotTrust(lot, check, true).why).toContain("The two reads differ on 1 figure.");
  });

  it("doesn't trust figures both reads agree on when the lot won't close, or encloses another area", () => {
    const wrong = [RECT[0]!, leg("2", "3", "180° 00' 00\"", "26.00"), RECT[2]!, RECT[3]!];
    const miss = both(out(wrong));
    expect(lotTrust(miss.lot, miss.check, true).why[0]).toContain("miss closing by more than their rounding explains");
    expect(legTrust(miss.lot.legs[0]!, miss.check, true).level).toBe("check");
    const area = both(out(RECT, "0 A. 0 R. 32.72 P."));
    expect(lotTrust(area.lot, area.check, true)).toEqual({ level: "check", why: ["The area its figures enclose isn't the extent the plan prints for it."] });
  });

  it("calls a figure it can't read hard to read, and a side the surveyor checked theirs", () => {
    const { lot, check } = both(out([leg("1", "2", "9O° 00' 00\"", "30.00"), ...RECT.slice(1)]));
    expect(legTrust(lot.legs[0]!, check, true).level).toBe("unclear");
    expect(lotTrust(lot, check, true).level).toBe("unclear");
    expect(legTrust({ ...lot.legs[0]!, checked: true }, check, true)).toEqual({ level: "sure", why: ["You checked this side against the paper."] });
  });

  it("asks for the unit before anything else can be said", () => {
    const { lot, check } = both({ ...out(RECT), distanceUnit: "" });
    expect(lotTrust(lot, check, true).why).toContain("The unit of its distances isn't known: choose it from the paper.");
  });
});

describe("saying how many details wait", () => {
  it("counts what is still to confirm, by level, and says nothing when nothing waits", async () => {
    const { waitingSentence, trustParts } = await import("./trust");
    expect(waitingSentence({ sure: 1, check: 1, unclear: 1 })).toBe("3 details wait for you: 1 read clearly, 1 to check, 1 hard to read.");
    expect(waitingSentence({ sure: 0, check: 1, unclear: 0 })).toBe("1 detail waits for you: 1 to check.");
    expect(waitingSentence({ sure: 0, check: 0, unclear: 0 })).toBe("");
    expect(trustParts({ sure: 11, check: 2, unclear: 0 })).toBe("11 read clearly, 2 to check");
  });
});

describe("what the fresh review asked of the trust rules", () => {
  type Leg = FiguresOutput["lots"][number]["legs"][number];
  const leg = (from: string, to: string, bearing: string, distance: string): Leg => ({ from, to, bearing, distance, clear: "clear" });
  const RECT = [leg("1", "2", "90° 00' 00\"", "30.00"), leg("2", "3", "180° 00' 00\"", "20.00"), leg("3", "4", "270° 00' 00\"", "30.00"), leg("4", "1", "0° 00' 00\"", "20.00")];
  const out = (legs: Leg[]): FiguresOutput => ({ lots: [{ label: "X", sup: "", extent: "0 A. 0 R. 23.72 P.", from: "table", file: "1", page: "1", part: "bottom", legs }], coordinates: [], distanceUnit: "metres", north: "", scale: "", questions: [] });
  const both = (a: FiguresOutput, b: FiguresOutput | null = a) => {
    const record = mergeFigures(a, b, "2026-12-17T10:00:00.000Z").record;
    return { record, lot: record.lots[0]!, check: checkFigures(record)[0]! };
  };

  it("is never sure of a lot whose closure couldn't be worked out, ticked or not", () => {
    const { lot, check } = both(out([RECT[0]!, { ...RECT[1]!, bearing: "" }, RECT[2]!, RECT[3]!]));
    expect(check).toMatchObject({ unread: 1, closes: null });
    const t = lotTrust(lot, check, true);
    expect(t.level).toBe("check");
    expect(t.why.join(" ")).not.toMatch(/close exactly|close within/);
    const ticked = { ...lot, legs: lot.legs.map((g) => ({ ...g, checked: true })) };
    expect(lotTrust(ticked, check, true).level).toBe("check");
    expect(lotTrust(ticked, check, true).why).toContain("1 side has no bearing or distance Farbaek can read for certain, so its closure can't be worked out.");
  });

  it("doesn't say both reads agree on a side they were never set against", () => {
    const { lot, check } = both(out(RECT), out(RECT.slice(0, 3)));
    expect(lot.otherLegs).toBe(3);
    expect(sidesCompared(true, lot)).toBe(false);
    expect(legTrust(lot.legs[0]!, check, sidesCompared(true, lot))).toEqual({ level: "check", why: ["It wasn't set against a second read side by side, so there is nothing to prove it by."] });
    expect(sidesCompared(true, { once: true })).toBe(false);
    expect(sidesCompared(false, {})).toBe(false);
    expect(sidesCompared(true, {})).toBe(true);
  });

  it("lowers a lot with a faint side, as it lowers the side", () => {
    const { lot, check } = both(out([{ ...RECT[0]!, clear: "partly" }, ...RECT.slice(1)]));
    expect(lotTrust(lot, check, true)).toMatchObject({ level: "check", why: ["1 side has a figure that was faint, smudged or could be another."] });
  });

  it("looks for each figure whole among the words kept", () => {
    const t = (value: string, words: string) => detailTrust("sheet.previousPlan.number", value, { clear: "clear", words })!.level;
    expect(t("293", "Plan No. 2933")).toBe("check");
    expect(t("12", "Plan No. 2933 of 1128")).toBe("check");
    expect(t("2933", "Plan No. 2933")).toBe("sure");
    expect(t("806/1999", "Plan No. 0806 of 1999")).toBe("sure");
  });

  it("allows an extent in acres the rounding of its own last place", () => {
    const parts = extentParts("2.5 Acres (1.0100 Ha)")!;
    expect(parts.allowedM2).toBeCloseTo(0.05 * 4046.8564224 + 0.00005 * 10000, 6);
    expect(parts.diffM2).toBeLessThan(parts.allowedM2);
  });
});

describe("a trace never says more than the read it came from", () => {
  const neighbour = (text: string, side: "north" | "south", order: string, file: string, part: "top" | "bottom_right", clear: "clear" | "unclear") => ({ kind: "neighbour" as const, text, side, order, evidence: text, file, page: "1", part, clear });

  it("matches a placed detail by its whole words, not by a word they share", () => {
    const r = read({ placed: [neighbour("Lane", "north", "1", "1", "top", "clear"), neighbour("Lane Reservation claimed by Fernando", "south", "1", "2", "bottom_right", "unclear")] });
    const key = r.accepted.find((a) => a.label.includes("Fernando"))!.key;
    expect(r.document.detailsRead!.trace![key]).toMatchObject({ file: 2, part: "bottom_right", clear: "unclear" });
    expect(detailsTrust(r.document, NOW).get(key)?.level).toBe("unclear");
  });

  it("takes the least clear of the details one placed item carries", () => {
    const r = read({ placed: [neighbour("Land of Perera", "north", "1", "1", "top", "clear"), neighbour("Land of S??va", "north", "2", "1", "top", "unclear")] });
    const joined = r.accepted.filter((a) => a.key.startsWith("adjoining:"));
    expect(joined).toHaveLength(1);
    expect(r.document.detailsRead!.trace![joined[0]!.key]).toMatchObject({ file: 1, clear: "unclear" });
  });

  it("drops what an earlier read said of a field once a later read fills it again without saying where", () => {
    const first = read({ fields: [{ field: "village", value: "Udugampola", evidence: "situated at Udugampola", file: "1", page: "2", part: "top", clear: "clear" }] });
    expect(detailsTrust(first.document, NOW).get("sheet.village")?.level).toBe("sure");
    const second = read({ fields: [{ field: "village", value: "Uduwela", evidence: "village of Uduw?la" }] }, first.document);
    expect(second.document.sheet.village).toBe("Uduwela");
    expect(second.document.detailsRead?.trace?.["sheet.village"]).toBeUndefined();
    expect(detailsTrust(second.document, NOW).get("sheet.village")).toBeUndefined();
  });
});
