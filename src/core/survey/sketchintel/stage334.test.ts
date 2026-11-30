/**
 * A clitch put on its line by where it's drawn on the photo (stage 334, ADR 0337), on SYNTHETIC points: a 20 m square lot X (1, 2, 3, 4)
 * with walls along 1 to 2 and 2 to 3, a post at 3 shot twice (3 and 9, 0.1 m apart) with a line between, and every number written on
 * the photo at a fixed place, so the photo's fit is exact.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { readClitches, withSketchClitches } from "./clitch-reads";
import { acceptDrawing, type SketchClitch } from "./drawing";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [20, 0], 3: [20, 20], 4: [0, 20], 5: [-10, -10], 6: [30, -10], 7: [30, 30], 9: [20.1, 20] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
/** Where a surveyed point's number is written on the photo: 20 px a metre, north up. */
const ph = (n: string) => ({ x: 200 + 20 * XY[n]![0], y: 700 - 20 * XY[n]![1] });
/** A place on the photo along the leg from a to b. */
const along = (a: string, b: string, t: number) => ({ x: ph(a).x + (ph(b).x - ph(a).x) * t, y: ph(a).y + (ph(b).y - ph(a).y) * t });
const at2 = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null });
const line = (fid: string, pts: string[], code = "MW", among: readonly SurveyPoint[] = POINTS) => ({ id: fid, layer: "WALLS" as const, code, closed: false, points: pts.map((n) => among.find((p) => p.pointId === n)!.id) });

let k = 0;
const read = (from: string, to: string, place: { x: number; y: number } | undefined, more: Partial<SketchClitch> = {}): SketchClitch => ({ id: `k${++k}`, file: "s.jpg", from, to, kind: "half", side: "outside", along: "middle", certain: true, ...(place ? { place } : {}), ...more });
const doc = (clitches: SketchClitch[], numbered: readonly string[] = Object.keys(XY), extra: ReturnType<typeof line>[] = []): SurveyDocument =>
  surveyDocumentSchema.parse({
    ...emptyDocument(),
    codes: commonCodes(),
    lots: [{ id: "lotX", label: "X", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }],
    features: [line("south", ["1", "2"]), line("east", ["2", "3"]), line("post", ["3", "9"], "WF"), ...extra],
    sketch: {
      model: "claude-opus-5-5",
      readAt: "2026-11-30T09:00:00Z",
      files: ["s.jpg"],
      readings: numbered.map((n, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point", text: n, from: "", to: "", near: "", photo: ph(n) })),
      unreadable: [],
      drawing: { lines: [], symbols: [], areas: [], clitches },
    },
  });
const pairOf = (d: SurveyDocument) => readClitches(d, POINTS).map((r) => r.pair && r.pair.map((x) => POINTS.find((p) => p.id === x)!.pointId).join("-"));

describe("a clitch whose end couldn't be read", () => {
  it("is put on the drawn line from the end that was read that passes where the mark is", () => {
    const [r] = readClitches(doc([read("2", "?", along("2", "3", 0.4))]), POINTS);
    expect(r!.pair).toEqual([id("2"), id("3")]);
    expect(r!.text).toBe("The sketch draws a clitch on 2 to 3 (MW). Whose it is is yours to say: add it as the sketch draws it, or leave it off.");
    expect(r!.evidence).toContain("It was read on 2 to ?, but a number at its end couldn't be read: where the mark is drawn puts it on the line from 2 to 3.");
    // From 2 to 3, the mark at 0.4 of the way.
    expect(r!.offers[0]!.at).toBeCloseTo(0.4, 6);
  });

  it("is put on its line with neither end read, when the mark is plainly on one line", () => {
    expect(pairOf(doc([read("?", "8", along("1", "2", 0.5))]))).toEqual(["1-2"]);
  });

  it("isn't placed when the mark is off every line, near two lines alike, or the photo's numbers can't be fitted", () => {
    expect(readClitches(doc([read("2", "?", { x: 400, y: 500 })]), POINTS)[0]).toMatchObject({ pair: null, offers: [] });
    // Right at corner 2, where the lines from 2 to 1 and from 2 to 3 meet.
    expect(readClitches(doc([read("2", "?", ph("2"))]), POINTS)[0]).toMatchObject({ pair: null });
    expect(readClitches(doc([read("2", "?", along("2", "3", 0.5))], ["1", "2", "3"]), POINTS)[0]).toMatchObject({ pair: null });
    // A read from before reads gave a place.
    expect(readClitches(doc([read("2", "?", undefined)]), POINTS)[0]).toMatchObject({ pair: null });
  });
});

describe("a clitch read between two shots of one place", () => {
  it("is put on the line through them that passes where the mark is", () => {
    const [r] = readClitches(doc([read("9", "3", along("3", "2", 0.2))]), POINTS);
    expect(r!.pair).toEqual([id("2"), id("3")]);
    expect(r!.evidence).toContain("It was read on 9 to 3, but those are two shots of one place: where the mark is drawn puts it on the line from 2 to 3.");
  });
});

describe("a clitch read on a line the plan draws", () => {
  it("is taken as read, wherever its place is", () => {
    expect(pairOf(doc([read("1", "2", along("2", "3", 0.5))]))).toEqual(["1-2"]);
  });

  it("is drawn as sketched when plain and read as written", () => {
    const d = doc([1, 2, 3].map((r) => read("2", "3", along("2", "3", 0.3), { read: r })));
    expect(withSketchClitches(d, POINTS).document.clitches).toHaveLength(1);
  });

  it("is never drawn by itself when it was put on its line by where it's drawn: which line was Farbaek's working out (review of stage 334)", () => {
    const d = doc([1, 2, 3].map((r) => read("2", "?", along("2", "3", 0.3), { read: r })));
    expect(withSketchClitches(d, POINTS).document.clitches).toBeUndefined();
    const [r] = readClitches(d, POINTS);
    expect(r).toMatchObject({ clear: false, offers: [{ kind: "half", from: id("2"), to: id("3") }] });
    expect(r!.offers[0]!.at).toBeCloseTo(0.3, 6);
  });
});

describe("what the reader gives", () => {
  const clean = (s: string, max: number) => s.trim().slice(0, max);
  it("keeps a clitch's place on the photo, and drops one that isn't a number", () => {
    const base = { lines: [], symbols: [], areas: [] };
    const one = (place: unknown) => acceptDrawing({ ...base, clitches: [{ image: 0, from: "2", to: "?", kind: "half", side: "outside", along: "middle", certain: true, place: place as { x: number; y: number } }] }, ["s.jpg"], clean, () => false).clitches![0]!;
    expect(one({ x: 493, y: 448 }).place).toEqual({ x: 493, y: 448 });
    expect(one({ x: Number.NaN, y: 448 }).place).toBeUndefined();
    expect(one(null).place).toBeUndefined();
  });
});

describe("the review's cases (stage 334)", () => {
  it("measures every line, so a nearer line not through the end that was read keeps it from being placed", () => {
    // A wall 0.6 m inside the east side, 12 px from it on the photo; the mark on the wall, read from 2.
    const inner = [...POINTS, at2("20", 19.4, 2), at2("21", 19.4, 18)];
    const d = doc([read("2", "?", { x: 200 + 20 * 19.4, y: 700 - 20 * 10 })], Object.keys(XY), [line("wall", ["20", "21"], "MW", inner)]);
    expect(readClitches(d, inner)[0]).toMatchObject({ pair: null });
  });

  it("doesn't put a mark past a leg's end on that leg", () => {
    // 2 to 3 runs up the photo from y 700 to 300: a mark 40 px past 3.
    expect(readClitches(doc([read("2", "?", { x: ph("3").x, y: ph("3").y - 40 })]), POINTS)[0]).toMatchObject({ pair: null });
  });

  it("never settles a number two surveyed points share by where the mark is", () => {
    const twice = [...POINTS, { ...POINTS.find((p) => p.pointId === "3")!, id: "00000000-0000-4000-8000-0000000000aa", e: 2000 }];
    expect(readClitches(doc([read("2", "3", along("2", "3", 0.5))]), twice)[0]!.text).toContain("3 is the number of more than one surveyed point");
  });

  it("keeps a read with neither end readable, and says why it couldn't be placed when it isn't", () => {
    expect(pairOf(doc([read("?", "?", along("1", "2", 0.5))]))).toEqual(["1-2"]);
    expect(readClitches(doc([read("?", "?", { x: 400, y: 500 })]), POINTS)[0]!.text).toBe(
      "The sketch draws a clitch on ? to ?, but the numbers at both its ends couldn't be read and where it's drawn doesn't put it plainly on one line the plan draws, so it can't be put on the plan.",
    );
  });

  it("says why a read of two surveyed points that aren't a drawn leg was moved", () => {
    const [r] = readClitches(doc([read("1", "3", along("2", "3", 0.5))]), POINTS);
    expect(r!.evidence).toContain("It was read on 1 to 3, but the plan draws no line from 1 to 3: where the mark is drawn puts it on the line from 2 to 3.");
  });
});
