/**
 * Three reads that disagree at two marks, settled from the fit of every read (stage 317, ADR 0321). SYNTHETIC: a 19 by 12 m lot between
 * a wall line on the west and a road whose far side has three posts, drawn north up but not to scale, as a field sketch is: the lot
 * at 30 pixels a metre across and 37 down, the road's far side squeezed in towards the lot, and the station written far from its place.
 *
 * The trap, as on a real job: almost every number read clearly is on the one west line, so the fit's width rests on a few numbers, and
 * the three reads gave the far post's number as 9, 6 and 5 and the corner's as 6, 9 and 8.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { applySketch } from "../sketchintel/apply";
import { auditLots } from "../sketchintel/audit";
import { withAutoCorrections } from "../sketchintel/correct";
import { interpretDocument } from "../sketchintel/findings";
import { checkPlaces } from "../sketchintel/places";
import { photoPlaces, type PlacedNumber } from "../sketchintel/placement";
import { mergeSettled, settleRead, settleRivals } from "./line-places";
import { acceptSketch, type SketchReadOutput } from "./sketch";
import { mergeSketchReads } from "./sketch-merge";

const XY: Record<string, [number, number]> = {
  1: [0, 0],
  2: [0, 12],
  4: [19, 12],
  5: [19, 0],
  6: [18.9, 0.1],
  8: [0, -3.2],
  11: [0, 14.1],
  3: [-0.6, 12.1],
  10: [-6.5, 14.4],
  9: [-6.4, 6.2],
  7: [-6.6, -1.8],
  101: [-1.6, 7.7],
  100: [8.2, 6.1],
};
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 500 + e, n: 700 + n, z: null, code: null }));
type At = [number, number];
/** Where each number is written: the lot to scale, the road's far side squeezed in and spread along, the station out of scale. */
const W: Record<string, At> = { 1: [230, 900], 2: [232, 456], 8: [230, 1018], 11: [228, 378], 3: [198, 452], 101: [186, 612], 10: [112, 470], 9: [102, 690], 7: [104, 800], 100: [620, 660], se: [742, 874], ne: [788, 460], se2: [788, 890], low: [98, 800] };
const FILES = ["s.jpg"];

const pt = (text: string, [x, y]: At) => ({ image: 0, kind: "point" as const, text, from: "", to: "", near: "", certain: false, doubt: "", photoX: x, photoY: y });
const line = (points: string[], places: At[], label: string, style: string, runsOn?: "start" | "end" | "both") => ({ image: 0, points, label, style, closes: false, certain: false, ...(runsOn ? { runsOn } : {}), places: places.map(([x, y]) => ({ x, y })) });
const read = (own: ReturnType<typeof pt>[], lines: ReturnType<typeof line>[]): SketchReadOutput =>
  ({ readings: [...["11", "2", "3", "10", "101", "100", "1", "8"].map((n) => pt(n, W[n]!)), ...own], unreadable: [], lines, symbols: [], areas: [] }) as unknown as SketchReadOutput;

// The first read is right; the second swaps 9 and 6; the third reads 5 at the far post and 8 at the corner.
const A = read([pt("9", W[9]!), pt("6", W.se!)], [
  line(["11", "2"], [W[11]!, W[2]!], "MW", "double"),
  line(["2", "?"], [W[2]!, W.ne!], "MW", "double"),
  line(["11", "2", "1", "8"], [W[11]!, W[2]!, W[1]!, W[8]!], "WF", "single", "start"),
  line(["1", "6", "?"], [W[1]!, W.se!, W.se2!], "MW", "double"),
  line(["?", "?"], [W.ne!, W.se2!], "WF", "single", "both"),
  line(["10", "9", "?"], [W[10]!, W[9]!, W.low!], "WF", "single", "both"),
]);
const B = read([pt("6", W[9]!), pt("9", W.se!)], [
  line(["11", "2"], [W[11]!, W[2]!], "MW", "double"),
  line(["11", "2", "1", "8"], [W[11]!, W[2]!, W[1]!, W[8]!], "WF", "single", "start"),
  line(["10", "6"], [W[10]!, W[9]!], "WF", "single", "both"),
  line(["1", "9"], [W[1]!, W.se!], "MW", "double"),
]);
const C = read([pt("5", W[9]!), pt("8", W.se!), pt("7", W[7]!)], [
  line(["11", "2"], [W[11]!, W[2]!], "MW", "double"),
  line(["11", "2", "1", "8"], [W[11]!, W[2]!, W[1]!, W[8]!], "WF", "single", "start"),
  line(["10", "5", "7"], [W[10]!, W[9]!, W[7]!], "WF", "single", "both"),
]);

/** Production's order (src/server/survey/sketches.ts): each read settled from every read's numbers, merged, rivals settled, drawn. */
function run(reads: SketchReadOutput[]) {
  const all = reads.flatMap((r) => r.readings);
  const each = reads.map((r) => settleRead(r, POINTS, FILES, all));
  const rivals = settleRivals(mergeSketchReads(each[0]!.output, ...each.slice(1).map((s) => s.output)), POINTS, FILES);
  const record = acceptSketch(rivals.output, FILES, "m", new Date("2026-11-29T10:00:00Z"));
  let doc = { ...emptyDocument(), codes: commonCodes(), sketch: { ...record, sizes: [{ file: "s.jpg", width: 960, height: 1280 }] } } as SurveyDocument;
  doc = applySketch(withAutoCorrections(doc, POINTS, new Date()).document, interpretDocument(doc, POINTS)!).document;
  const name = (id: string) => POINTS.find((p) => p.id === id)!.pointId;
  return { doc, record, settled: mergeSettled([...each.map((s) => s.settled), rivals.settled]), name };
}

describe("three reads that disagree at two marks", () => {
  it("are settled by where each number is written, and the lot is the surveyor's", () => {
    const { doc, record, settled, name } = run([A, B, C]);
    expect(doc.lots.map((l) => [...l.points.map(name)].sort())).toEqual([["1", "2", "4", "5"]]);
    expect(auditLots(doc, POINTS).flatMap((a) => a.doubts)).toEqual([]);
    // Every misread at the far post is 9, and at the corner 6; no line keeps a number from the wrong side of the road.
    expect(settled.filter((s) => s.how !== "unread").map((s) => `${s.read}>${s.to}`).sort()).toEqual(["5>9", "6>9", "8>6", "9>6"]);
    const lines = record.drawing!.lines.map((l) => l.points.join("-"));
    for (const wrong of ["10-6", "1-9", "10-5-7"]) expect(lines).not.toContain(wrong);
    expect(record.readings.filter((r) => r.kind === "point").map((r) => r.text).sort()).toEqual(["1", "10", "100", "101", "11", "2", "3", "6", "7", "8", "9"]);
  });

  it("tells the check where each point really is", () => {
    const { doc } = run([A, B, C]);
    const at = (p: string) => checkPlaces(doc, POINTS, FILES).find((x) => x.point === p)!;
    // 6 at the corner, not at the far post; 9 at the far post; 4 and 5 on the east side.
    expect(at("6")).toMatchObject({ x: W.se![0], y: W.se![1] });
    expect(at("9")).toMatchObject({ x: W[9]![0], y: W[9]![1] });
    for (const p of ["4", "5"]) expect(at(p).x).toBeGreaterThan(600);
  });

  it("fits a read that alone has too little across the photo by every read's numbers", () => {
    // The second read's own numbers are almost all on one line: alone, its fit can't tell how wide the lot is drawn.
    const own = settleRead(B, POINTS, FILES);
    const pooled = settleRead(B, POINTS, FILES, [A, B, C].flatMap((r) => r.readings));
    expect(pooled.output.lines!.map((l) => l.points.join("-"))).toEqual(["11-2", "11-2-1-8", "10-9", "1-6"]);
    expect(own.output.lines!.map((l) => l.points.join("-"))).not.toEqual(["11-2", "11-2-1-8", "10-9", "1-6"]);
  });
});

describe("the fit's shape", () => {
  const placed = (l: string, [x, y]: At): PlacedNumber => ({ label: l, file: "f", x, y });
  /** The lot's west line and the road, written where they are: six numbers the right fit agrees with. */
  const right = ["1", "2", "8", "11", "10", "101"].map((l) => placed(l, W[l]!));

  it("is never a mirror image, though a mirrored map passes through more numbers", () => {
    // 4, 5 and 7 misread where a map mirrored about the west line would put them: on the road's side, not the lot's east.
    const mirror = (l: string): At => [2 * 230 - (230 + 30 * XY[l]![0]), 900 - 37 * XY[l]![1]];
    const place = photoPlaces([...right, ...["4", "5", "6", "9"].map((l) => placed(l, mirror(l)))], POINTS, "f")!;
    expect(place).not.toBeNull();
    for (const l of ["4", "5"]) expect(place(POINTS.find((p) => p.pointId === l)!).x).toBeGreaterThan(500);
  });

  it("is never squeezed to a sliver, though a squeezed map passes through more numbers", () => {
    // 4, 5, 6 and 9 misread close beside the west line, where a map squeezing the land 15 to 1 across would put them.
    const squeezed = (l: string): At => [230 + 2 * XY[l]![0], 900 - 37 * XY[l]![1]];
    const place = photoPlaces([...right, ...["4", "5", "6", "9"].map((l) => placed(l, squeezed(l)))], POINTS, "f")!;
    expect(place).not.toBeNull();
    for (const l of ["4", "5"]) expect(place(POINTS.find((p) => p.pointId === l)!).x).toBeGreaterThan(500);
  });

  it("counts one writing read by several reads once, so many reads find the fit one does", () => {
    const one = [...right, placed("9", W[9]!), placed("6", W.se!), placed("100", W[100]!), placed("3", W[3]!)];
    // Five reads of the same writings, each a few pixels apart, and the misreads among them: past the places every triple is tried for,
    // unless each writing counts once.
    const shifted = (dx: number, dy: number) => one.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
    const many = [...one, ...shifted(2, 0), ...shifted(0, -3), ...shifted(-2, 2), ...shifted(3, 3), placed("6", W[9]!), placed("9", W.se!), placed("5", W[9]!), placed("8", W.se!), placed("4", W.se!)];
    const a = photoPlaces(one, POINTS, "f")!;
    const b = photoPlaces(many, POINTS, "f")!;
    for (const p of POINTS) expect(Math.hypot(a(p).x - b(p).x, a(p).y - b(p).y)).toBeLessThan(15);
  });

  it("doesn't depend on the order the numbers were read in, with many misreads, read once or five times", () => {
    // A repeatable scatter of misreads: the plan's numbers written at places that aren't theirs.
    let seed = 12345;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const labels = Object.keys(XY);
    const scatter = (n: number) => Array.from({ length: n }, () => placed(labels[Math.floor(rnd() * labels.length)]!, [40 + 880 * rnd(), 60 + 1160 * rnd()]));
    const clear = [...["1", "2", "8", "10"].map((l) => placed(l, W[l]!)), placed("6", W.se!), placed("4", [788, 456])];
    // One read: the six numbers the fit needs, among 34 misreads, 40 places in all, every triple tried.
    const one = [...clear, ...scatter(34)];
    // Five reads of the same, each a pixel or so apart: 200 places, but forty writings, so every triple of them is still tried.
    const five = [0, 1, 2, 3, 4].flatMap((k) => one.map((p) => ({ ...p, x: p.x + k, y: p.y - k })));
    for (const set of [one, five]) {
      const orders = [set, [...set].reverse(), [...set.filter((_, i) => i % 2 === 0), ...set.filter((_, i) => i % 2 === 1)], [...set.slice(7), ...set.slice(0, 7)]];
      const fits = orders.map((o) => photoPlaces(o, POINTS, "f")!);
      for (const p of POINTS) for (const f of fits.slice(1)) expect(Math.hypot(f(p).x - fits[0]!(p).x, f(p).y - fits[0]!(p).y)).toBeLessThan(0.001);
      // And it's the right one: the lot's east side on the east.
      for (const l of ["4", "5"]) expect(fits[0]!(POINTS.find((p) => p.pointId === l)!).x).toBeGreaterThan(600);
    }
  });
});

describe("the map every clear number agrees with", () => {
  it("is found by trying every triple, where a sample of them misses it", () => {
    // Six numbers read clearly where they're written, among 34 misreads: a repeatable scatter on which 400 sampled triples miss the map.
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const labels = Object.keys(XY);
    const scatter = Array.from({ length: 34 }, () => ({ label: labels[Math.floor(rnd() * labels.length)]!, file: "f", x: 40 + 880 * rnd(), y: 60 + 1160 * rnd() }));
    const clear: [string, At][] = [["1", W[1]!], ["2", W[2]!], ["8", W[8]!], ["10", W[10]!], ["6", W.se!], ["4", [788, 456]]];
    const place = photoPlaces([...clear.map(([label, [x, y]]) => ({ label, file: "f", x, y })), ...scatter], POINTS, "f")!;
    for (const [l, [x, y]] of clear) expect(place(POINTS.find((p) => p.pointId === l)!)).toEqual({ x, y });
  });
});

describe("a number three reads gave three ways at one place", () => {
  it("is the one whose point is there, though the merge names only the last two it met", () => {
    // As the merge leaves them: 9 met 6, then 6 met 5, so the 9 names the 6, and the 6 and the 5 name each other.
    const clear = ["11", "2", "3", "10", "101", "1", "8", "6"].map((n) => pt(n, n === "6" ? W.se! : W[n]!));
    const at = (text: string, doubt: string, dx: number) => ({ ...pt(text, [W[9]![0] + dx, W[9]![1]]), doubt });
    const merged = {
      readings: [...clear.map((r) => ({ ...r, certain: true })), at("9", "read once as 9 and once as 6", 0), at("6", "read once as 6 and once as 5", 1), at("5", "read once as 5 and once as 6", -1)],
      unreadable: [],
      lines: [],
      symbols: [],
      areas: [],
    } as unknown as SketchReadOutput;
    const r = settleRivals(merged, POINTS, FILES);
    const there = r.output.readings.filter((x) => Math.hypot(x.photoX! - W[9]![0], x.photoY! - W[9]![1]) < 5);
    expect(there.map((x) => [x.text, x.doubt])).toEqual([["9", "read as 9 and as 6 and as 5; written where 9 is"]]);
    expect(r.settled.map((s) => `${s.read}>${s.to}`).sort()).toEqual(["5>9", "6>9"]);
    // The 6 written at its own corner is another writing, and stays.
    expect(r.output.readings.filter((x) => x.text === "6").map((x) => [x.photoX, x.photoY])).toEqual([[W.se![0], W.se![1]]]);
  });
});

// Faults a fresh review found in stage 317, each kept fixed. SYNTHETIC: twelve points on a 5 m grid, drawn at 60 pixels a metre.
describe("every read's numbers, after a fresh review", () => {
  const G: Record<string, [number, number]> = {};
  [0, 5, 10].forEach((n, r) => [0, 5, 10, 15].forEach((e, c) => (G[String(r * 4 + c + 1)] = [e, n])));
  const grid: SurveyPoint[] = Object.entries(G).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 500 + e, n: 700 + n, z: null, code: null }));
  const at = (id: string): At => [100 + 60 * G[id]![0], 1000 - 60 * G[id]![1]];
  const all = (swap: (id: string) => ReturnType<typeof pt> = (id) => pt(id, at(id))) => ({ readings: Object.keys(G).map(swap), unreadable: [], lines: [], symbols: [], areas: [] }) as unknown as SketchReadOutput;

  it("settles one read's misread though another read places the same writing up to the merge's measure apart", () => {
    for (const dx of [45, 55]) {
      const A = all();
      const B = all((id) => (id === "6" ? pt("9", [at("6")[0] + dx, at("6")[1]]) : pt(id, at(id))));
      const pooled = settleRead(B, grid, FILES, [...A.readings, ...B.readings]);
      expect(pooled.settled.map((s) => `${s.read}>${s.to}`)).toEqual(["9>6"]);
      const merged = settleRivals(mergeSketchReads(settleRead(A, grid, FILES, [...A.readings, ...B.readings]).output, pooled.output), grid, FILES);
      expect(merged.output.readings.filter((r) => Math.hypot(r.photoX! - at("6")[0], r.photoY! - at("6")[1]) < 80).map((r) => r.text)).toEqual(["6"]);
    }
  });

  it("never joins two numbers written side by side through a misread between them", () => {
    // 13 is written 35 pixels from 6; the second read gave an 18 between them.
    const with13: SurveyPoint[] = [...grid, { id: "00000000-0000-4000-8000-000000000013", pointId: "13", e: 505.58, n: 705, z: null, code: null }];
    const p13: At = [at("6")[0] + 35, at("6")[1]];
    const A = { ...all(), readings: [...all().readings, pt("13", p13)] };
    const B = { ...all(), readings: [...all().readings, pt("18", [at("6")[0] + 18, at("6")[1]])] };
    const r = settleRivals(mergeSketchReads(A, B), with13, FILES);
    const texts = r.output.readings.map((x) => x.text);
    expect(texts).toContain("13");
    expect(texts).toContain("6");
    expect(r.settled.map((s) => s.read)).not.toContain("13");
  });

  it("places a number read at spread places the same whatever order the reads came in", () => {
    const base = Object.keys(G).filter((i) => i !== "6").map((id) => ({ label: id, file: "f", x: at(id)[0], y: at(id)[1] }));
    const sixes = [0, 50, 100].map((d) => ({ label: "6", file: "f", x: at("6")[0] + d, y: at("6")[1] }));
    // And a point nothing is written at, so the map itself is compared, not only the writings it snaps to.
    const unwritten: SurveyPoint = { id: "00000000-0000-4000-8000-000000000020", pointId: "20", e: 507.5, n: 707.5, z: null, code: null };
    const f1 = photoPlaces([...base, ...sixes], [...grid, unwritten], "f")!;
    const f2 = photoPlaces([...[...sixes].reverse(), ...base.reverse()], [...grid, unwritten], "f")!;
    for (const p of [...grid, unwritten]) expect(Math.hypot(f1(p).x - f2(p).x, f1(p).y - f2(p).y)).toBeLessThan(0.001);
  });
});
