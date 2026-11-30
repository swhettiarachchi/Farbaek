/**
 * Which way from its point the sketch writes each number (stage 323, ADR 0326), on SYNTHETIC points: a 20 by 12 m lot and five points
 * round it, drawn on photos turned, upright and slanted. No model is called: the sides are written here as the reader gives them.
 */
import { describe, expect, it } from "vitest";
import { acceptSketch, type SketchOutputReading, type SketchReading, type SketchRecord } from "../autosurvey/sketch";
import { settleRivals } from "../autosurvey/line-places";
import { mergeReadings } from "../autosurvey/sketch-merge";
import type { SurveyPoint } from "../parcel";
import { numberSides, sketchNumbers, SIDE_AGREE_DEG } from "./number-sides";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6], 9: [30, 6] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const id = (l: string) => POINTS.find((p) => p.pointId === l)!.id;

type Photo = (e: number, n: number) => { x: number; y: number };
/** Drawn north up, 20 units a metre. */
const upright: Photo = (e, n) => ({ x: 200 + 20 * e, y: 700 - 20 * n });
/** Drawn with north to the right: the book turned a quarter. */
const turned: Photo = (e, n) => ({ x: 300 + 20 * n, y: 300 + 20 * e });
/** Drawn slanted and squashed: east runs down and right, north runs up, a little left. */
const slanted: Photo = (e, n) => ({ x: 300 + 18 * e - 6 * n, y: 600 + 8 * e - 22 * n });

const ACROSS: Record<string, [number, number]> = { above: [0, -1], below: [0, 1], left: [-1, 0], right: [1, 0], "above left": [-1, -1], "above right": [1, -1], "below left": [-1, 1], "below right": [1, 1] };

/** A number written 14 units from its point's place on the photo, on the side named, with the sides the reads gave it. */
function reading(photo: Photo, l: string, sides: string[], n: number, file = "s.jpg", text = l): SketchReading {
  const [e, nn] = XY[l]!;
  const at = photo(e, nn);
  const [dx, dy] = ACROSS[sides[0] ?? "right"]!;
  const k = 14 / Math.hypot(dx, dy);
  return { id: `r${n}`, file, kind: "point", text, from: "", to: "", near: "", photo: { x: Math.round(at.x + dx * k), y: Math.round(at.y + dy * k) }, ...(sides.length ? { sides: sides as SketchReading["sides"] } : {}) };
}

const record = (readings: SketchReading[], more: Partial<SketchRecord> = {}): SketchRecord => ({ model: "claude-opus-5-5", readAt: "2026-11-30T09:00:00Z", files: [...new Set(readings.map((r) => r.file))], readings, unreadable: [], ...more });
/** Every number 1 to 9 written to the right of its point, except those given. */
const sketch = (photo: Photo, given: Record<string, string[]>, file = "s.jpg") => Object.keys(XY).map((l, i) => reading(photo, l, given[l] ?? ["right"], i + 1, file));

const deg = (s: { e: number; n: number }) => (Math.atan2(s.n, s.e) * 180) / Math.PI;
/** Within 2° of a way, either way round: the fit is made from where the numbers are written, a little off their points, so it turns a little. */
const within2 = (s: { e: number; n: number }, want: number) => expect(Math.abs((((deg(s) - want) % 360) + 540) % 360 - 180)).toBeLessThan(2);

describe("which way from its point a number is written, on the ground", () => {
  it("turns a side on the photo into a way on the ground through the photo's fit: above on a book turned a quarter is west", () => {
    const sides = numberSides(record(sketch(turned, { "3": ["above"], "1": ["below right"] })), POINTS);
    // Up the photo is less east on this sketch: west.
    within2(sides.get(id("3"))!, 180);
    // Down the photo is east, right is north: below right is north-east.
    within2(sides.get(id("1"))!, 45);
    expect(sides.get(id("3"))).toMatchObject({ pointId: "3", words: "above", agree: 1, of: 1, file: "s.jpg" });
  });

  it("on a sketch drawn north up, below right is south-east", () => {
    const sides = numberSides(record(sketch(upright, { "2": ["below right"] })), POINTS);
    within2(sides.get(id("2"))!, -45);
    within2(sides.get(id("4"))!, 0);
  });

  it("follows a slanted, squashed sketch: the way on the ground is the one the sketch's drawing turns into the side on the photo", () => {
    const sides = numberSides(record(sketch(slanted, { "3": ["above"] })), POINTS);
    const g = sides.get(id("3"))!;
    // Drawn on the photo, the way on the ground points straight up the photo.
    const there = { x: 18 * g.e - 6 * g.n, y: 8 * g.e - 22 * g.n };
    expect(Math.abs(there.x / Math.hypot(there.x, there.y))).toBeLessThan(0.03);
    expect(there.y).toBeLessThan(0);
    expect(Math.hypot(g.e, g.n)).toBeCloseTo(1, 9);
  });

  it("takes the side most reads agree on, and none when they split", () => {
    const sides = numberSides(record(sketch(upright, { "1": ["below", "below left", "above"], "2": ["left", "right"], "3": ["above", "below"], "4": ["above right", "above right", "below left", "below left"] })), POINTS);
    // Below and below left are 45° apart: they agree (within the 60° that's the same side); above doesn't.
    expect(SIDE_AGREE_DEG).toBe(60);
    const one = sides.get(id("1"))!;
    expect(one).toMatchObject({ agree: 2, of: 3, words: "below" });
    within2(one, -112.5);
    // Half and half says nothing.
    expect(sides.has(id("2"))).toBe(false);
    expect(sides.has(id("3"))).toBe(false);
    expect(sides.has(id("4"))).toBe(false);
  });

  it("says nothing of a number written where another point belongs, nor of one with no side or only on", () => {
    const misplaced = sketch(upright, {}).map((r) => (r.text === "9" ? { ...r, photo: { x: upright(XY["4"]![0], XY["4"]![1]).x + 10, y: upright(XY["4"]![0], XY["4"]![1]).y - 10 }, sides: ["above"] as SketchReading["sides"] } : r));
    expect(numberSides(record(misplaced), POINTS).has(id("9"))).toBe(false);
    const quiet = sketch(upright, {}).map((r) => (r.text === "5" ? (({ sides: _, ...rest }) => (void _, rest))(r) : r));
    expect(numberSides(record(quiet), POINTS).has(id("5"))).toBe(false);
  });

  it("needs the photo's fit: with fewer than six numbers placed there's no way to turn a side, and nothing is said", () => {
    const few = sketch(upright, {}).filter((r) => ["1", "2", "3", "4", "5"].includes(r.text));
    expect(numberSides(record(few), POINTS).size).toBe(0);
    expect(numberSides(null, POINTS).size).toBe(0);
  });

  it("reads a number with the surveyor's correction, and one Farbaek settled by its place, as the point they name", () => {
    // The 4 read as ?, settled to 4 by where it's written; the 6 read as 9 on the photo, corrected to 6 by the surveyor.
    const rs = sketch(upright, { "4": ["above left"], "6": ["below"] }).map((r) => (r.text === "4" ? { ...r, text: "?" } : r.text === "6" ? { ...r, text: "9", photo: { ...r.photo! } } : r));
    const nine = rs.find((r) => r.text === "9" && r.sides?.[0] === "right")!;
    const without = rs.filter((r) => r !== nine);
    const settled: SketchRecord["settled"] = [{ file: "s.jpg", x: rs.find((r) => r.text === "?")!.photo!.x, y: rs.find((r) => r.text === "?")!.photo!.y, read: "?", to: "4", how: "unread", reads: 2 }];
    const corrections: SketchRecord["corrections"] = [{ file: "s.jpg", label: "9", to: "6", by: null, at: "2026-11-30T09:00:00Z" }];
    const sides = numberSides(record(without, { settled, corrections }), POINTS);
    within2(sides.get(id("4"))!, 135);
    within2(sides.get(id("6"))!, -90);
  });

  it("doesn't depend on the order the reads or the readings came in", () => {
    const given = { "1": ["below", "below left", "above"], "3": ["above left", "left", "below left", "above"], "7": ["right", "above right"] };
    const a = numberSides(record(sketch(slanted, given)), POINTS);
    const flipped = sketch(slanted, given)
      .reverse()
      .map((r) => ({ ...r, sides: r.sides ? ([...r.sides].reverse() as SketchReading["sides"]) : undefined }));
    const b = numberSides(record(flipped), POINTS);
    const plain = (m: typeof a) => [...m.values()].map((s) => ({ ...s, e: s.e.toFixed(9), n: s.n.toFixed(9) })).sort((x, y) => x.id.localeCompare(y.id));
    expect(plain(b)).toEqual(plain(a));
  });

  it("takes a side from each photo through that photo's own fit", () => {
    const two = record([...sketch(upright, { "3": ["above"] }, "a.jpg"), ...sketch(turned, { "3": ["left"] }, "b.jpg").map((r, i) => ({ ...r, id: `r${20 + i}` }))]);
    const s = numberSides(two, POINTS).get(id("3"))!;
    // Up on the upright photo is north; left on the turned one is less north: south. They disagree, so nothing.
    expect(s).toBeUndefined();
    const agree = record([...sketch(upright, { "3": ["above"] }, "a.jpg"), ...sketch(turned, { "3": ["right"] }, "b.jpg").map((r, i) => ({ ...r, id: `r${20 + i}` }))]);
    within2(numberSides(agree, POINTS).get(id("3"))!, 90);
    expect(numberSides(agree, POINTS).get(id("3"))).toMatchObject({ agree: 2, of: 2, file: "a.jpg" });
  });
});

describe("the side as the reader gives it", () => {
  const out = (r: Partial<SketchOutputReading>): SketchOutputReading => ({ image: 0, kind: "point", text: "4", from: "", to: "", near: "", photoX: 100, photoY: 100, ...r });

  it("keeps a point number's side, and every read's when several reads gave the same writing", () => {
    const merged = mergeReadings(mergeReadings([out({ side: "below" })], [out({ side: "below left", photoX: 110 })]), [out({ side: "on", photoX: 95 })]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.sides).toEqual(["below", "below left", "on"]);
    const rec = acceptSketch({ readings: merged, unreadable: [] }, ["s.jpg"], "claude-opus-5-5", new Date("2026-11-30T09:00:00Z"));
    // On is kept too: a read that couldn't tell counts against a side.
    expect(rec.readings[0]!.sides).toEqual(["below", "below left", "on"]);
    // Only on from every read is kept too (stage 324): it counts against a side another reading of the same point gives.
    const none = acceptSketch({ readings: mergeReadings([out({ side: "on" })], [out({ side: "on", photoX: 104 })]), unreadable: [] }, ["s.jpg"], "claude-opus-5-5", new Date("2026-11-30T09:00:00Z"));
    expect(none.readings[0]!.sides).toEqual(["on", "on"]);
  });

  it("counts a read that couldn't tell against the side: above, on, on is no side; above, above, on is above, 2 of 3", () => {
    const one = numberSides(record(sketch(upright, { "3": ["above", "on", "on"] })), POINTS);
    expect(one.has(id("3"))).toBe(false);
    const two = numberSides(record(sketch(upright, { "3": ["above", "above", "on"] })), POINTS);
    expect(two.get(id("3"))).toMatchObject({ agree: 2, of: 3, words: "above" });
  });

  it("judges two sides on one photo as the reader names them, before the fit's stretch: neighbours agree, a quarter turn apart don't", () => {
    // Stretched 1.5 times, within the 1.1 to 1.7 the real jobs' fits showed: below left and left are neighbours.
    const squashed: Photo = (e, n) => ({ x: 300 + 28.83 * e + 3.214 * n, y: 700 - 3.214 * e - 21.17 * n });
    expect(numberSides(record(sketch(squashed, { "3": ["below left", "left"] })), POINTS).get(id("3"))).toMatchObject({ agree: 2, of: 2 });
    // North drawn twice as long as east: above right and below right, a quarter turn apart on the photo, come 53° apart on the ground.
    const stretched: Photo = (e, n) => ({ x: 300 + 10 * e, y: 700 - 20 * n });
    const quarter = sketchNumbers(record(sketch(stretched, { "3": ["above right", "below right"] })), POINTS);
    expect(quarter.written.has(id("3"))).toBe(true);
    expect(quarter.sides.has(id("3"))).toBe(false);
    expect(quarter.asked.get(id("3"))).toBe(2);
  });

  it("keeps both reads' sides when one writing was read as two numbers and settled to one", () => {
    // Read once as 6 written above its mark, once as 9 written below it: the same writing, settled to 6 by its place. The reads disagree.
    const pid = (l: string) => id(l);
    const at = (e: number, n: number) => upright(e, n);
    const read = (sixReadAs: string, sixSide: SketchOutputReading["side"]): SketchOutputReading[] =>
      Object.entries(XY).map(([l, [e, n]]) => {
        const p = at(e, n);
        const six = l === "6";
        return { image: 0, kind: "point", text: six ? sixReadAs : l, from: "", to: "", near: "", photoX: six ? p.x : p.x + 14, photoY: six ? p.y - 14 : p.y, side: six ? sixSide : "right" };
      });
    const settled = settleRivals({ readings: mergeReadings(read("6", "above"), read("9", "below")), unreadable: [] }, POINTS, ["s.jpg"]);
    expect(settled.settled.map((s) => `${s.read}>${s.to}`)).toEqual(["9>6"]);
    const rec = acceptSketch(settled.output, ["s.jpg"], "claude-opus-5-5", new Date("2026-11-30T09:00:00Z"));
    expect(rec.readings.find((r) => r.text === "6")!.sides).toEqual(["above", "below"]);
    expect(numberSides(rec, POINTS).has(pid("6"))).toBe(false);
    // Both reads saying above: the side stands, 2 of 2.
    const agreed = settleRivals({ readings: mergeReadings(read("6", "above"), read("9", "above")), unreadable: [] }, POINTS, ["s.jpg"]);
    const both = acceptSketch(agreed.output, ["s.jpg"], "claude-opus-5-5", new Date("2026-11-30T09:00:00Z"));
    expect(numberSides(both, POINTS).get(pid("6"))).toMatchObject({ agree: 2, of: 2, words: "above" });
  });

  it("keeps no side for anything but a point number, nor for none or a word it doesn't know; on is kept", () => {
    const rec = acceptSketch(
      {
        readings: [out({ kind: "distance", text: "12.45", side: "below" as SketchOutputReading["side"] }), out({ side: "none" }), out({ text: "5", side: "on" }), out({ text: "6", side: "sideways" as unknown as SketchOutputReading["side"] }), out({ text: "7" })],
        unreadable: [],
      },
      ["s.jpg"],
      "claude-opus-5-5",
      new Date("2026-11-30T09:00:00Z"),
    );
    expect(rec.readings.map((r) => r.sides)).toEqual([undefined, undefined, ["on"], undefined, undefined]);
  });
});
