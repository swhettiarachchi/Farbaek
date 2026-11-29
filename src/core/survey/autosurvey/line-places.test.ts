/**
 * Where a line's numbers are written (stage 312, ADR 0316). SYNTHETIC: a 20 by 12 m lot and the marks round it, on a photo drawn north
 * up at 20 units a metre, so where each point would be written is known.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { interpretDocument } from "../sketchintel/findings";
import { quietSketchItems } from "../exceptions";
import { applySketch } from "../sketchintel/apply";
import { numbersBeside } from "../sketchintel/beside";
import { mergeSettled, settleRead, settleRivals } from "./line-places";
import { rivalDoubt } from "./sketch-merge";
import { acceptSketch, sketchRecordSchema, type SketchReadOutput } from "./sketch";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6], 9: [30, 6], 10: [10, 20], 11: [20.05, 0.03] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const ph = (label: string, dx = 0, dy = 0) => ({ x: 200 + 20 * XY[label]![0] + dx, y: 700 - 20 * XY[label]![1] + dy });
const FILES = ["s.jpg"];

type Reading = SketchReadOutput["readings"][number];
const point = (text: string, at: { x: number; y: number }, o: Partial<Reading> = {}): Reading => ({ image: 0, kind: "point", text, from: "", to: "", near: "", certain: true, doubt: "", photoX: at.x, photoY: at.y, ...o });
/** The numbers read clearly at their own places: enough for the fit. 4 and 11 are left unread. */
const CLEAR = ["1", "2", "3", "5", "6", "7", "8", "9", "10"].map((l) => point(l, ph(l)));
const line = (points: string[], places: ({ x: number; y: number } | null)[], o: Record<string, unknown> = {}) => ({ image: 0, points, places, label: "MW", style: "double", closes: false, certain: false, ...o });
const read = (lines: ReturnType<typeof line>[], readings: Reading[] = CLEAR): SketchReadOutput => ({ readings, unreadable: [], lines: lines as SketchReadOutput["lines"], symbols: [], areas: [] });

describe("a number a line's reader couldn't read", () => {
  it("is the point the fit clearly puts where it's written, and is said", () => {
    const r = settleRead(read([line(["3", "?"], [ph("3"), ph("4", 0, 0)])]), POINTS.filter((p) => p.pointId !== "11"), FILES);
    expect(r.output.lines?.map((l) => l.points)).toEqual([["3", "4"]]);
    expect(r.settled).toEqual([{ image: 0, ...ph("4"), read: "?", to: "4", how: "unread", along: ["3"] }]);
    expect(r.output.lines?.[0]).not.toHaveProperty("places");
  });

  it("stays unread between two points at one mark, or where its point's number is written at another place, and splits its line", () => {
    // 4 and 11 are 6 cm apart: a sketch never tells them apart.
    const near = settleRead(read([line(["3", "?", "1"], [ph("3"), ph("4"), ph("1")])]), POINTS, FILES);
    expect(near.settled).toEqual([]);
    expect(near.output.lines?.map((l) => [l.points, l.runsOn])).toEqual([]);
    const twoEnds = settleRead(read([line(["2", "3", "?", "1", "5"], [ph("2"), ph("3"), ph("4"), ph("1"), ph("5")], { runsOn: "start" })]), POINTS, FILES);
    expect(twoEnds.output.lines?.map((l) => [l.points, l.runsOn])).toEqual([
      [["2", "3"], "both"],
      [["1", "5"], "start"],
    ]);
    // 4's number is written clearly at its own place, 100 units from the mark: the mark isn't 4.
    const written = settleRead(read([line(["3", "?"], [ph("3"), ph("4")])], [...CLEAR, point("4", ph("4", 0, 100))]), POINTS.filter((p) => p.pointId !== "11"), FILES);
    expect(written.output.lines).toEqual([]);
  });

  it("opens a closed outline at it, keeping the side that closed it", () => {
    const r = settleRead(read([line(["1", "2", "3", "?"], [ph("1"), ph("2"), ph("3"), ph("4")], { closes: true })]), POINTS, FILES);
    expect(r.output.lines?.map((l) => [l.points, l.closes, l.runsOn])).toEqual([[["1", "2", "3"], false, "both"]]);
  });
});

describe("a number written where another point belongs", () => {
  it("is that point on a line read with doubt, and a point reading read with doubt is too", () => {
    const r = settleRead(read([line(["5", "9"], [ph("5"), ph("6")])], [...CLEAR, point("10", ph("7", 5, 0), { certain: false, doubt: "written turned" })]), POINTS, FILES);
    expect(r.output.lines?.map((l) => l.points)).toEqual([["5", "6"]]);
    expect(r.output.readings.at(-1)).toMatchObject({ text: "7", certain: false, doubt: "read as 10, written where 7 is" });
    expect(r.settled.map((s) => `${s.read}>${s.to} ${s.how}`)).toEqual(["10>7 misread", "9>6 misread"]);
  });

  it("stands as read on a line the reader was sure of, near its own point, or when it would name a point the line has already", () => {
    expect(settleRead(read([line(["5", "9"], [ph("5"), ph("6")], { certain: true })]), POINTS, FILES).output.lines?.[0]?.points).toEqual(["5", "9"]);
    expect(settleRead(read([line(["5", "6"], [ph("5"), ph("6", 60, 0)])]), POINTS, FILES).settled).toEqual([]);
    expect(settleRead(read([line(["6", "5", "9"], [ph("6"), ph("5"), ph("6")])]), POINTS, FILES).output.lines?.[0]?.points).toEqual(["6", "5", "9"]);
  });

  it("is left as read without places, or places that don't match the numbers, or too few numbers to fit", () => {
    const noPlaces = { image: 0, points: ["5", "9"], label: "MW", style: "double", closes: false, certain: false };
    expect(settleRead(read([noPlaces as ReturnType<typeof line>]), POINTS, FILES).output.lines?.[0]?.points).toEqual(["5", "9"]);
    expect(settleRead(read([line(["5", "9"], [ph("5")])]), POINTS, FILES).output.lines?.[0]?.points).toEqual(["5", "9"]);
    expect(settleRead(read([line(["5", "9"], [ph("5"), ph("6")])], CLEAR.slice(0, 3)), POINTS, FILES).output.lines?.[0]?.points).toEqual(["5", "9"]);
  });
});

describe("one number read two ways", () => {
  it("is the one whose point is where it's written, once the reads are merged", () => {
    const rivals = [point("6", ph("6"), { certain: false, doubt: rivalDoubt("6", "9") }), point("9", ph("6", 3, 2), { certain: false, doubt: rivalDoubt("9", "6") })];
    const r = settleRivals(read([], [...CLEAR.filter((x) => x.text !== "6"), ...rivals]), POINTS, FILES);
    expect(r.output.readings.filter((x) => x.text === "6" || x.text === "9").map((x) => [x.text, x.doubt])).toEqual([
      ["9", ""],
      ["6", "read as 6 and as 9; written where 6 is"],
    ]);
    expect(r.settled).toEqual([{ image: 0, ...ph("6"), read: "9", to: "6", how: "rival" }]);
  });

  it("keeps two numbers written side by side, which no merge said were one", () => {
    const r = settleRivals(read([], [...CLEAR, point("11", ph("4"), { certain: false, doubt: "small" }), point("4", ph("4", 20, 0), { certain: false, doubt: "small" })]), POINTS, FILES);
    expect(r.settled).toEqual([]);
    expect(r.output.readings).toHaveLength(CLEAR.length + 2);
  });
});

// Faults a fresh review found in stage 312, each kept fixed.
describe("settling by place, after a fresh review", () => {
  it("knows the numbers beside a settled one past a corner word, so its line still says so", () => {
    expect(numbersBeside(["3", "corner", "4", "1"], 2, false)).toEqual(["3", "1"]);
    expect(numbersBeside(["3", "corner", "4"], 2, false)).toEqual(["3"]);
    expect(numbersBeside(["1", "2", "corner"], 0, true)).toEqual(["2"]);
    const r = settleRead(read([line(["3", "corner", "?"], [ph("3"), ph("4", -40, -40), ph("4")])]), POINTS.filter((p) => p.pointId !== "11"), FILES);
    expect(r.settled.map((s) => [s.to, s.along])).toEqual([["4", ["3"]]]);
  });

  it("settles two readings of one writing by the fit without them, whichever came first", () => {
    // The writing is 0.4 of the way from where 1 is to where 8 is: 1 is only 1.5 times nearer, so neither is taken.
    const w = { x: 200 + 0.4 * 200, y: 700 + 0.4 * 120 };
    const pair = [point("1", w, { certain: false, doubt: rivalDoubt("1", "8") }), point("8", { x: w.x + 2, y: w.y }, { certain: false, doubt: rivalDoubt("8", "1") })];
    const others = CLEAR.filter((x) => x.text !== "1" && x.text !== "8");
    expect(settleRivals(read([], [...others, ...pair]), POINTS, FILES).settled).toEqual([]);
    expect(settleRivals(read([], [...others, ...pair.reverse()]), POINTS, FILES).settled).toEqual([]);
  });

  it("leaves a number read clearly at its own place when a line gives it only a rough place, near a point never written", () => {
    const withUnwritten = [...POINTS, { id: "00000000-0000-4000-8000-000000000014", pointId: "14", e: 1018, n: 2020, z: null, code: null }];
    const r = settleRead(read([line(["3", "10"], [ph("3"), ph("10", 160, 0)])]), withUnwritten, FILES);
    expect(r.output.lines?.[0]?.points).toEqual(["3", "10"]);
  });

  it("never settles two numbers on one line to one point, keeps a ? to its line, and settles an empty reading never", () => {
    const twice = settleRead(read([line(["3", "?", "?"], [ph("3"), ph("4"), ph("4", 5, 5)])]), POINTS.filter((p) => p.pointId !== "11"), FILES);
    expect(twice.output.lines?.map((l) => [l.points, l.runsOn])).toEqual([[["3", "4"], "end"]]);
    const stray = settleRead({ ...read([]), readings: [...CLEAR, point("?", ph("4"))], symbols: [{ image: 0, kind: "post", label: "", at: "?" }], areas: [{ image: 0, label: "P", around: ["1", "?", "3"] }] }, POINTS, FILES);
    expect(stray.output.readings).toHaveLength(CLEAR.length);
    expect(stray.output.symbols?.[0]?.at).toBe("");
    expect(stray.output.areas?.[0]?.around).toEqual([]);
    const empty = [point("", ph("6"), { certain: false, doubt: rivalDoubt("", "6") }), point("6", ph("6"), { certain: false, doubt: rivalDoubt("6", "") })];
    expect(settleRivals(read([], [...CLEAR.filter((x) => x.text !== "6"), ...empty]), POINTS, FILES).settled).toEqual([]);
  });

  it("says once a number two reads placed a little apart, as the merge does", () => {
    const one = { image: 0, x: 600, y: 700, read: "?", to: "4", how: "unread" as const };
    expect(mergeSettled([[one], [{ ...one, x: 650 }]]).map((s) => s.reads)).toEqual([2]);
  });
});

describe("what was settled, on the plan", () => {
  it("is said once per place with the reads that settled it, kept with the reading, and on the line it's on, which waits for the surveyor", () => {
    const one = { image: 0, x: 600, y: 700, read: "?", to: "4", how: "unread" as const };
    expect(mergeSettled([[one], [one, { ...one, read: "9", to: "6", how: "misread" as const }], [{ ...one, x: 610 }]])).toEqual([
      { ...one, reads: 3 },
      { ...one, read: "9", to: "6", how: "misread", reads: 1 },
    ]);
    const output = read([line(["3", "?"], [ph("3"), ph("4")]), line(["2", "3"], [ph("2"), ph("3")], { certain: true }), line(["1", "2"], [ph("1"), ph("2")], { certain: true }), line(["4", "1"], [ph("4"), ph("1")], { certain: true })]);
    const settled = settleRead(output, POINTS.filter((p) => p.pointId !== "11"), FILES);
    const record = sketchRecordSchema.parse({ ...acceptSketch(settled.output, FILES, "claude-opus-5-5", new Date("2026-11-29T06:00:00Z")), settled: mergeSettled([settled.settled]).map((s) => ({ file: "s.jpg", x: s.x, y: s.y, read: s.read, to: s.to, how: s.how, reads: s.reads, ...(s.along ? { along: s.along } : {}) })) });
    const doc: SurveyDocument = { ...emptyDocument(), codes: commonCodes(), sketch: record };
    const read2 = interpretDocument(doc, POINTS.filter((p) => p.pointId !== "11"))!;
    const wall = read2.proposals.find((p) => p.kind === "line" && p.evidence[0]!.includes("through 3 and 4"))!;
    expect(wall.evidence).toContain("The number at 4 couldn't be read on the sketch: it's written where point 4 is, going by where the other numbers are written, so Farbaek takes it as 4.");
    expect(read2.questions.filter((q) => q.item === wall.id).map((q) => q.text)).toEqual(['On the line 3 and 4 ("MW"), Farbaek read the number it couldn\'t read as 4 by where it\'s written on the sketch.']);
    const applied = applySketch(doc, read2).document;
    expect(quietSketchItems(applied, POINTS.filter((p) => p.pointId !== "11"))).not.toContain(`feature:${wall.id}`);
    // The line 4 to 1 passes 4 too, but nothing was settled on it.
    const side = read2.proposals.find((p) => p.kind === "line" && p.evidence[0]!.includes("through 4 and 1"))!;
    expect(side.evidence.join(" ")).not.toContain("couldn't be read");
    expect(read2.questions.some((q) => q.item === side.id)).toBe(false);
  });
});
