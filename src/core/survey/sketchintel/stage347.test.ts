/**
 * Stage 347 (ADR 0349): ink evidence, the pen ink measured along each line drawn from a sketch photo, with no model. Every image here is
 * SYNTHETIC, drawn into arrays by the test: a pen line, a notebook's ruled lines, noise, a hand's wobble, a gap. The plan is the stage 302
 * test's made-up lot.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "../codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "../document";
import { exceptionsFor, quietSketchItems } from "../exceptions";
import { KEEP_KEY } from "../keep-keys";
import type { SurveyPoint } from "../parcel";
import { buildPlan } from "../view";
import { applySketch } from "./apply";
import { sketchInkSchema, type SketchInk } from "./check-record";
import type { SketchLine } from "./drawing";
import { interpretDocument } from "./findings";
import { INK_MAX_SEGMENTS, inkCounts, inkRecord, inkRoom, segmentInk, type InkImage } from "./ink";
import { checkPlaces, inkPlaces } from "./places";
import { withSecondReading } from "./second-reading";
import { checkItems, inkConfirms, inkItems, sketchCheckFindings, sketchInkFindings } from "./verify";

// The photo: 800 by 600, paper at 230, ruled lines 25 darker every 30 px (below the pen's 40), and a little noise.
const W = 800;
const H = 600;
function paper(opts: { ruled?: boolean; noise?: boolean } = {}): InkImage {
  const gray = new Uint8Array(W * H).fill(230);
  if (opts.ruled) for (let y = 0; y < H; y += 30) for (let x = 0; x < W; x++) gray[y * W + x] = 205;
  if (opts.noise) {
    let seed = 7;
    for (let i = 0; i < gray.length; i++) {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      gray[i] = Math.max(0, Math.min(255, gray[i]! + ((seed % 21) - 10)));
    }
  }
  return { width: W, height: H, gray, paper: new Uint8Array(W * H).fill(230) };
}
/** A pen stroke two pixels wide from a to b, with an optional wobble across it and a gap (a share of the way left bare). */
function pen(img: InkImage, a: { x: number; y: number }, b: { x: number; y: number }, opts: { wobble?: number; gap?: [number, number] } = {}) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const [ux, uy] = [(b.x - a.x) / len, (b.y - a.y) / len];
  for (let t = 0; t <= len; t += 0.5) {
    const share = t / len;
    if (opts.gap && share >= opts.gap[0] && share <= opts.gap[1]) continue;
    const off = (opts.wobble ?? 0) * Math.sin(t / 15);
    for (const w of [-0.5, 0.5]) {
      const x = Math.round(a.x + ux * t - uy * (off + w));
      const y = Math.round(a.y + uy * t + ux * (off + w));
      if (x >= 0 && y >= 0 && x < img.width && y < img.height) img.gray[y * img.width + x] = 60;
    }
  }
  return img;
}

describe("the ink along a segment", () => {
  it("finds a pen line drawn between two places, and none on bare or ruled paper", () => {
    const img = pen(paper({ ruled: true, noise: true }), { x: 100, y: 300 }, { x: 700, y: 315 });
    const drawn = segmentInk(img, { x: 100, y: 300 }, { x: 700, y: 315 }, [], true);
    expect(drawn.verdict).toBe("ink");
    expect(drawn.cover).toBeGreaterThan(0.95);
    // Along a ruled line exactly: the notebook's own lines aren't pen.
    expect(segmentInk(img, { x: 100, y: 120 }, { x: 700, y: 120 }, [], true)).toMatchObject({ verdict: "no_ink", alone: true });
    expect(segmentInk(img, { x: 100, y: 500 }, { x: 650, y: 450 }, [], true).verdict).toBe("no_ink");
  });

  it("says bare paper is unclear, never no_ink, when an end isn't where its number is read written", () => {
    const img = paper({ ruled: true });
    expect(segmentInk(img, { x: 100, y: 500 }, { x: 650, y: 450 }, [], false)).toMatchObject({ verdict: "unclear", cover: 0 });
  });

  it("lets each end move as far as a sketch not drawn to scale needs, and no further", () => {
    const { reach } = inkRoom({ width: W, height: H });
    // Drawn 20 to 25 px off the fitted places at each end, differently: found.
    const off = pen(paper(), { x: 125, y: 420 }, { x: 680, y: 425 });
    expect(segmentInk(off, { x: 100, y: 400 }, { x: 700, y: 400 }, [], true).verdict).toBe("ink");
    // Drawn well beyond the reach: not this segment's line.
    const far = pen(paper(), { x: 100, y: 400 + 2 * reach }, { x: 700, y: 400 + 2 * reach });
    expect(segmentInk(far, { x: 100, y: 400 }, { x: 700, y: 400 }, [], true).verdict).toBe("no_ink");
  });

  it("still finds a hand's line that wobbles and has a small gap", () => {
    const img = pen(paper({ noise: true }), { x: 100, y: 200 }, { x: 700, y: 260 }, { wobble: 2, gap: [0.4, 0.48] });
    const r = segmentInk(img, { x: 100, y: 200 }, { x: 700, y: 260 }, [], true);
    expect(r.verdict).toBe("ink");
    expect(r.cover).toBeLessThan(1);
  });

  it("can't say which of two points drawn almost on top of each other a line ends at", () => {
    const img = pen(paper(), { x: 100, y: 300 }, { x: 700, y: 300 });
    const { reach } = inkRoom(img);
    const twin = { x: 700 + reach, y: 300 };
    expect(segmentInk(img, { x: 100, y: 300 }, { x: 700, y: 300 }, [twin], true)).toMatchObject({ verdict: "ink", alone: false });
    expect(segmentInk(img, { x: 100, y: 300 }, { x: 700, y: 300 }, [{ x: 700, y: 300 + 3 * reach }], true).alone).toBe(true);
    // A point beside the way between the ends: a 4 to 5 misread for one drawn 4 to 3 to 5 straight on has ink all along.
    expect(segmentInk(img, { x: 100, y: 300 }, { x: 700, y: 300 }, [{ x: 400, y: 310 }], true)).toMatchObject({ verdict: "ink", alone: false });
  });

  it("keeps one segment's work bounded, even on a large photo along a line half inked", () => {
    // 1568 by 1176, as the browser sends a photo, a 1400 px way with ink on its first half only: the slowest kind to search.
    const big: InkImage = { width: 1568, height: 1176, gray: new Uint8Array(1568 * 1176).fill(230), paper: new Uint8Array(1568 * 1176).fill(230) };
    pen(big, { x: 80, y: 600 }, { x: 1480, y: 600 }, { gap: [0.5, 1] });
    const t0 = performance.now();
    expect(segmentInk(big, { x: 80, y: 600 }, { x: 1480, y: 600 }, [], true).verdict).toBe("unclear");
    // Searching both ends at once took about 800 ms here; each end on its own takes a small part of that.
    expect(performance.now() - t0).toBeLessThan(400);
  });

  it("is unclear for a segment too short to tell, or off the photo", () => {
    const img = pen(paper(), { x: 100, y: 300 }, { x: 700, y: 300 });
    const { skip, reach } = inkRoom(img);
    expect(segmentInk(img, { x: 300, y: 300 }, { x: 300 + 2 * skip + reach, y: 300 }, [], true).verdict).toBe("unclear");
    expect(segmentInk(img, { x: -50, y: 300 }, { x: 700, y: 300 }, [], true).verdict).toBe("unclear");
    expect(segmentInk(img, { x: 100, y: 300 }, { x: 700, y: H + 40 }, [], true).verdict).toBe("unclear");
  });
});

describe("the ink record", () => {
  const img = pen(pen(paper({ ruled: true }), { x: 100, y: 100 }, { x: 700, y: 100 }), { x: 700, y: 100 }, { x: 700, y: 500 });
  const place = (point: string, x: number, y: number, read = true) => ({ point, image: 0, x, y, read });
  const PLACES = [place("A", 100, 100), place("B", 700, 100), place("C", 700, 500), place("D", 100, 500), place("E", 400, 300, false)];
  const at = new Date("2026-12-01T10:00:00Z");

  it("measures each segment of a line in order, a closed outline round to its start, and keeps to its schema", async () => {
    const r = await inkRecord([img], [{ key: "feature:f1", kind: "line", points: ["A", "B", "C"] }, { key: "feature:f2", kind: "outline", points: ["A", "B", "C", "D"] }], PLACES, at);
    expect(r.method).toBe("ink/1");
    expect(r.items.map((it) => it.segments.map((s) => `${s.from}-${s.to} ${s.verdict}`))).toEqual([
      ["A-B ink", "B-C ink"],
      ["A-B ink", "B-C ink", "C-D no_ink", "D-A no_ink"],
    ]);
    expect(r.items[0]!.segments.every((s) => s.read && s.alone)).toBe(true);
    expect(sketchInkSchema.safeParse(r).success).toBe(true);
    expect(inkCounts(r)).toEqual({ ink: 1, bare: 1, unclear: 0 });
  });

  it("keeps a segment it can't measure as unclear: a made corner, a point not placed, a place only the fit gives", async () => {
    const r = await inkRecord([img], [{ key: "feature:f1", kind: "line", points: ["A", "corner", "B", "Z", "C", "E", "D"] }], PLACES, at);
    expect(r.items[0]!.segments.map((s) => `${s.from}-${s.to} ${s.verdict}${s.read ? " read" : ""}`)).toEqual(["A-corner unclear", "corner-B unclear", "B-Z unclear", "Z-C unclear", "C-E unclear", "E-D unclear"]);
    expect(inkCounts(r)).toEqual({ ink: 0, bare: 0, unclear: 1 });
    // Nothing measured at all: no record of the line.
    expect((await inkRecord([img], [{ key: "feature:f3", kind: "line", points: ["A", "Z"] }], PLACES, at)).items).toEqual([]);
    // A photo that couldn't be decoded measures nothing.
    expect((await inkRecord([null], [{ key: "feature:f1", kind: "line", points: ["A", "B"] }], PLACES, at)).items).toEqual([]);
  });

  it("stops at its budget: segments past the time or the count are unclear, unmeasured", async () => {
    let pauses = 0;
    let left = 1;
    const timed = await inkRecord([img], [{ key: "feature:f1", kind: "line", points: ["A", "B", "C", "D"] }], PLACES, at, { pause: async () => void pauses++, timeUp: () => left-- <= 0 });
    expect(timed.items[0]!.segments.map((s) => s.verdict)).toEqual(["ink", "unclear", "unclear"]);
    expect(pauses).toBe(1);
    const many = Array.from({ length: INK_MAX_SEGMENTS + 1 }, (_, i) => ({ key: `feature:f${i}`, kind: "line" as const, points: ["A", "B"] }));
    const counted = await inkRecord([img], many, PLACES, at);
    expect(counted.items).toHaveLength(INK_MAX_SEGMENTS);
  });

  it("measures a segment on every photo that places it: ink on any is ink, bare paper only when all agree", async () => {
    const bare = paper({ ruled: true });
    const two = (k: number) => PLACES.map((p) => ({ ...p, image: k }));
    // The retaken page shows the stroke; the first doesn't.
    const r = await inkRecord([bare, img], [{ key: "feature:f1", kind: "line", points: ["A", "B"] }], [...two(0), ...two(1)], at);
    expect(r.items[0]!.segments[0]).toMatchObject({ verdict: "ink", read: true, alone: true });
    const none = await inkRecord([bare, bare], [{ key: "feature:f1", kind: "line", points: ["A", "B"] }], [...two(0), ...two(1)], at);
    expect(none.items[0]!.segments[0]!.verdict).toBe("no_ink");
    // Bare on one photo, its ends only fitted on the other: not said to be bare.
    const fitted = two(1).map((p) => ({ ...p, read: false }));
    const mixed = await inkRecord([bare, bare], [{ key: "feature:f1", kind: "line", points: ["A", "B"] }], [...two(0), ...fitted], at);
    expect(mixed.items[0]!.segments[0]!.verdict).toBe("unclear");
  });

  it("keeps no record of a line longer than a record holds, rather than part of it", async () => {
    const long = Array.from({ length: 62 }, (_, i) => (i % 2 === 0 ? "A" : "B"));
    const r = await inkRecord([img], [{ key: "feature:long", kind: "line", points: long }, { key: "feature:f1", kind: "line", points: ["A", "B"] }], PLACES, at);
    expect(r.items.map((it) => it.key)).toEqual(["feature:f1"]);
  });

  it("is absent from a plan read before it, which keeps its shape", () => {
    const doc: SurveyDocument = { ...emptyDocument(), sketch: { model: "claude-sonnet-5-5", readAt: "2026-11-28T10:00:00Z", files: ["s.jpg"], readings: [], unreadable: [] } };
    const parsed = surveyDocumentSchema.parse(doc);
    expect(parsed.sketch && "ink" in parsed.sketch).toBe(false);
  });
});

// The stage 302 test's lot: 10 by 20 m, its top line running on to 5, its right side 2 to 3 read once, and misread once as 5 to 2.
const pt = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 500_000 + e, n: 600_000 + n, z: null, code: null });
const POINTS = [pt("1", 0, 0), pt("2", 10, 0), pt("3", 10, 20), pt("4", 0, 20), pt("5", 12, 20)];
const line = (id: string, points: string[], over: Partial<SketchLine> = {}): SketchLine => ({ id, file: "s.jpg", points, label: "MW", style: "double", closes: false, certain: false, reads: 3, ...over });
const LINES = [line("l1", ["1", "2"]), line("l2", ["2", "3"], { reads: 1 }), line("l3", ["4", "3"]), line("l4", ["3", "5"]), line("l5", ["5", "2"], { certain: false, reads: 1 }), line("l6", ["4", "1"])];
const photo = (e: number, n: number) => ({ x: 100 + 25 * e, y: 560 - 25 * n });
const READINGS = POINTS.map((p, i) => ({ id: `p${i}`, file: "s.jpg", kind: "point" as const, text: p.pointId, from: "", to: "", near: "", photo: photo(p.e - 500_000, p.n - 600_000) }));

function readAndChecked(verdict: (nums: string) => "drawn" | "not_drawn" | "unsure" = (n) => (n === "5,2" || n === "2,5" ? "not_drawn" : "drawn")): SurveyDocument {
  const base: SurveyDocument = { ...emptyDocument(), codes: commonCodes(), sketch: { model: "claude-sonnet-5-5", readAt: "2026-11-28T10:00:00Z", files: ["s.jpg"], readings: READINGS, unreadable: [], drawing: { lines: LINES, symbols: [], areas: [] } } };
  const drawn = applySketch(base, interpretDocument(base, POINTS)!).document;
  const items = checkItems(drawn, POINTS).map((it) => ({ key: it.key, points: it.points, verdict: it.kind === "lot" ? ("drawn" as const) : verdict(it.points.join(",")), note: "" }));
  return { ...drawn, sketch: { ...drawn.sketch!, check: { model: "claude-sonnet-5-5", at: "2026-11-28T10:03:00Z", items, missing: [] } } };
}
const keyOf = (doc: SurveyDocument, nums: string) => checkItems(doc, POINTS).find((it) => it.points.join(",") === nums || [...it.points].reverse().join(",") === nums)!;
/** An ink record saying the same of every segment of the items given. */
function withInk(doc: SurveyDocument, items: { nums: string; verdict: "ink" | "no_ink" | "unclear"; alone?: boolean; read?: boolean }[]): SurveyDocument {
  const ink: SketchInk = {
    method: "ink/1",
    at: "2026-11-28T10:02:00Z",
    items: items.map((x) => {
      const it = keyOf(doc, x.nums);
      return { key: it.key, points: it.points, segments: it.points.slice(1).map((to, i) => ({ from: it.points[i]!, to, verdict: x.verdict, cover: x.verdict === "ink" ? 0.93 : 0.12, alone: x.alone ?? true, read: x.read ?? true })) };
    }),
  };
  return { ...doc, sketch: { ...doc.sketch!, ink } };
}
const listOf = (d: SurveyDocument) => exceptionsFor(d, POINTS, buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed (synthetic test)", surveyor: null, approval: null }).findings);

describe("what the ink measures, and where it's read", () => {
  it("is the lines drawn from the sketch still waiting for the surveyor, not lots or what they confirmed", () => {
    const doc = readAndChecked();
    const keys = inkItems(doc, POINTS).map((it) => it.key);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.every((k) => k.startsWith("feature:"))).toBe(true);
    const first = keys[0]!;
    const confirmed = { ...doc, provenance: { ...doc.provenance, [first]: { source: "ai_photo" as const, reviewed: true } } };
    expect(inkItems(confirmed, POINTS).map((it) => it.key)).not.toContain(first);
  });

  it("is never a line drawn dashed or curved, whose ink doesn't run straight and unbroken between its points", () => {
    const plain = readAndChecked();
    expect(inkItems(plain, POINTS).map((it) => it.points.join(","))).toContain("3,5");
    for (const style of ["dashed", "curved", "other"] as const) {
      const lines = LINES.map((l) => (l.id === "l4" ? { ...l, style } : l));
      const base: SurveyDocument = { ...emptyDocument(), codes: commonCodes(), sketch: { model: "claude-sonnet-5-5", readAt: "2026-11-28T10:00:00Z", files: ["s.jpg"], readings: READINGS, unreadable: [], drawing: { lines, symbols: [], areas: [] } } };
      const drawn = applySketch(base, interpretDocument(base, POINTS)!).document;
      const measured = inkItems(drawn, POINTS).map((it) => it.points.join(","));
      expect(measured.length).toBeGreaterThan(0);
      expect(measured.some((x) => x === "3,5" || x === "5,3")).toBe(false);
    }
  });

  it("knows which places are where a number is read written, and the check's places are unchanged", () => {
    // Two more points, numbered on the photo, so the fit has the six numbers it needs.
    const more = [...POINTS, pt("6", 5, 10), pt("7", 2, 15)];
    const readings = more.map((p, i) => ({ id: `p${i}`, file: "s.jpg", kind: "point" as const, text: p.pointId, from: "", to: "", near: "", photo: photo(p.e - 500_000, p.n - 600_000) }));
    const doc = readAndChecked();
    const all = { ...doc, sketch: { ...doc.sketch!, readings } };
    expect(inkPlaces(all, more, ["s.jpg"]).filter((p) => p.read).map((p) => p.point).sort()).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    // 4's number not read: only the fit places it.
    const without4 = { ...all, sketch: { ...all.sketch, readings: readings.filter((r) => r.text !== "4") } };
    const places = inkPlaces(without4, more, ["s.jpg"]);
    expect(places.find((p) => p.point === "4")).toMatchObject({ read: false, x: 100, y: 60 });
    expect(places.find((p) => p.point === "1")?.read).toBe(true);
    expect(checkPlaces(without4, more, ["s.jpg"]).every((p) => !("read" in p))).toBe(true);
  });

  it("has every point's place, where the check's are cut at 120, so no end looks clear of a point left off", () => {
    // 130 spot heights in a grid inside the lot, besides its numbered points.
    const spots = Array.from({ length: 130 }, (_, i) => pt(`${100 + i}`, 0.5 + (i % 13) * 0.7, 1 + Math.floor(i / 13) * 1.8));
    const more = [...POINTS, pt("6", 5, 10), pt("7", 2, 15), ...spots];
    const readings = [...POINTS, pt("6", 5, 10), pt("7", 2, 15)].map((p, i) => ({ id: `p${i}`, file: "s.jpg", kind: "point" as const, text: p.pointId, from: "", to: "", near: "", photo: photo(p.e - 500_000, p.n - 600_000) }));
    const doc = readAndChecked();
    const all = { ...doc, sketch: { ...doc.sketch!, readings } };
    expect(checkPlaces(all, more, ["s.jpg"])).toHaveLength(120);
    expect(inkPlaces(all, more, ["s.jpg"])).toHaveLength(more.length);
  });
});

describe("a line the check doesn't find, with ink along it", () => {
  it("isn't left out when ink runs the whole way between numbers read where it ends, clear of other points", () => {
    const doc = readAndChecked();
    expect(withSecondReading(doc, POINTS, new Date()).leftOut.map((l) => l.line)).toEqual(["l5"]);
    const inked = withInk(doc, [{ nums: "5,2", verdict: "ink" }]);
    expect(inkConfirms(inked, POINTS, keyOf(inked, "5,2"))).toBe(true);
    expect(withSecondReading(inked, POINTS, new Date()).leftOut).toEqual([]);
  });

  it("is still left out when the ink can't tell its ends apart from another point's, or its numbers weren't read there", () => {
    const doc = readAndChecked();
    expect(withSecondReading(withInk(doc, [{ nums: "5,2", verdict: "ink", alone: false }]), POINTS, new Date()).leftOut.map((l) => l.line)).toEqual(["l5"]);
    expect(withSecondReading(withInk(doc, [{ nums: "5,2", verdict: "ink", read: false }]), POINTS, new Date()).leftOut.map((l) => l.line)).toEqual(["l5"]);
    expect(withSecondReading(withInk(doc, [{ nums: "5,2", verdict: "unclear" }]), POINTS, new Date()).leftOut.map((l) => l.line)).toEqual(["l5"]);
  });

  it("is still left out when another shot of the same post is within a mark of an end on the ground, however far apart its number is written", () => {
    const inked = withInk(readAndChecked(), [{ nums: "5,2", verdict: "ink" }]);
    const withTwin = [...POINTS, pt("15", 12.08, 20.05)];
    expect(inkConfirms(inked, withTwin, keyOf(inked, "5,2"))).toBe(false);
    expect(withSecondReading(inked, withTwin, new Date()).leftOut.map((l) => l.line)).toEqual(["l5"]);
  });

  it("says the measure on the check's own card", () => {
    const inked = withInk(readAndChecked(), [{ nums: "5,2", verdict: "ink" }]);
    const doubt = sketchCheckFindings(inked, POINTS).find((f) => f.code === "SKETCH_CHECK_DOUBT")!;
    expect(doubt.detail).toBe("Farbaek measured the pen ink along it on the photo: a pen line runs the whole way, between numbers read where it ends.");
  });
});

describe("a line drawn from the sketch with bare paper where it was read", () => {
  const doc = withInk(readAndChecked(() => "drawn"), [{ nums: "3,5", verdict: "no_ink" }]);
  const item = keyOf(doc, "3,5");

  it("is said once, as a note on its line that holds nothing back, kept as drawn in a press", () => {
    const found = sketchInkFindings(doc, POINTS);
    expect(found).toHaveLength(1);
    const f = found[0]!;
    expect(f).toMatchObject({ code: "SKETCH_INK_MISSING", severity: "professional_review", blocks: [], target: { kind: "feature", id: item.key.slice("feature:".length) }, keep: { key: "ink:i0", kept: false } });
    expect(f.message).toBe(`The photo shows no pen line between ${item.points[0]} and ${item.points[1]}, which the line through ${item.points.join(", ")} was read to run.`);
    expect(f.detail).toContain("12% of the way");
    expect(KEEP_KEY.test(f.keep!.key)).toBe(true);
    expect(listOf(doc).note.some((e) => e.code === "SKETCH_INK_MISSING" && e.keep?.key === "ink:i0")).toBe(true);
    const kept = { ...doc, kept: [...doc.kept, "ink:i0"] };
    expect(sketchInkFindings(kept, POINTS).map((x) => x.code)).toEqual(["SKETCH_INK_KEPT"]);
  });

  it("isn't asked once the surveyor confirmed the line, changed its numbers, or the ends weren't read", () => {
    const confirmed = { ...doc, provenance: { ...doc.provenance, [item.key]: { source: "ai_photo" as const, reviewed: true } } };
    expect(sketchInkFindings(confirmed, POINTS)).toEqual([]);
    const moved = { ...doc, sketch: { ...doc.sketch!, ink: { ...doc.sketch!.ink!, items: doc.sketch!.ink!.items.map((it) => ({ ...it, points: ["3", "4"] })) } } };
    expect(sketchInkFindings(moved, POINTS)).toEqual([]);
    expect(sketchInkFindings(withInk(readAndChecked(() => "drawn"), [{ nums: "3,5", verdict: "unclear", read: false }]), POINTS)).toEqual([]);
  });

  it("goes on the check's card instead when the check doubts the same line", () => {
    const doubted = withInk(readAndChecked((n) => (n === "3,5" || n === "5,3" ? "not_drawn" : "drawn")), [{ nums: "3,5", verdict: "no_ink" }]);
    expect(sketchInkFindings(doubted, POINTS)).toEqual([]);
    const card = sketchCheckFindings(doubted, POINTS).find((f) => f.code === "SKETCH_CHECK_DOUBT" && f.target.id === item.key.slice("feature:".length))!;
    expect(card.detail).toBe(`Farbaek measured the pen ink along it on the photo and finds none between ${item.points[0]} and ${item.points[1]}.`);
  });

  it("keeps its line out of the lines confirmed together", () => {
    const plain = readAndChecked(() => "drawn");
    const quiet = quietSketchItems(plain, POINTS);
    expect(quiet).toContain(item.key);
    expect(quietSketchItems(doc, POINTS)).not.toContain(item.key);
  });
});
