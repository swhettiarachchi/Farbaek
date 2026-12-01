/**
 * Stage 347 (ADR 0349) on the server: the pen ink measured on a photo as the surveyor's browser sends it, decoded by sharp, with places
 * in the frame the reader saw it in; and the checks and sources report's sentence. The photo is SYNTHETIC, drawn by the test.
 */
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import sharp from "sharp";
import { reportPages, type ReportInput } from "@/core/survey/export/report";
import type { SceneText } from "@/core/survey/sheet/scene";
import { seenFrame } from "@/core/survey/sketchintel/frame";
import { checkItems } from "@/core/survey/sketchintel/verify";
import { buildPlan } from "@/core/survey/view";
import { measureInk } from "./ink";
import { planInputFor } from "./present";
import { reportInputFor } from "./report";
import { sampleProject } from "./sample";

// Larger than the reader sees, so its places are scaled: 2400 by 1800, a pen line from A to B, nothing from B to C.
const [W, H] = [2400, 1800];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#ececec"/><line x1="300" y1="300" x2="2100" y2="330" stroke="#3a3a3a" stroke-width="5"/></svg>`;
const photo = async () => ({ name: "s.jpg", mediaType: "image/jpeg" as const, data: await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer() });
const { scale } = seenFrame({ width: W, height: H });
const seen = (point: string, x: number, y: number, read = true) => ({ point, image: 0, x: x * scale, y: y * scale, read });
const PLACES = [seen("A", 300, 300), seen("B", 2100, 330), seen("C", 2100, 1500)];

describe("the ink on a photo the surveyor sent", () => {
  it("is measured from the photo's own pixels, its places scaled back from the frame the reader saw", async () => {
    expect(scale).toBeLessThan(0.6);
    const r = await measureInk([await photo()], [{ key: "feature:f1", kind: "line", points: ["A", "B", "C"] }], PLACES, new Date("2026-12-01T10:00:00Z"));
    expect(r?.items[0]?.segments.map((s) => `${s.from}-${s.to} ${s.verdict}`)).toEqual(["A-B ink", "B-C no_ink"]);
  });

  it("gives no record for a photo it can't decode, or nothing to measure, and never throws", async () => {
    const broken = { name: "x.jpg", mediaType: "image/jpeg" as const, data: Buffer.from("not a photo") };
    expect(await measureInk([broken], [{ key: "feature:f1", kind: "line", points: ["A", "B"] }], PLACES, new Date())).toBeNull();
    expect(await measureInk([await photo()], [], PLACES, new Date())).toBeNull();
    expect(await measureInk([await photo()], [{ key: "feature:f1", kind: "line", points: ["A", "B"] }], [], new Date())).toBeNull();
  });
});

const texts = (input: ReportInput) => reportPages(input).flatMap((p) => p.items.filter((i): i is SceneText => i.kind === "text"));
const all = (input: ReportInput) => texts(input).map((t) => t.text).join(" ");

describe("the checks and sources report", () => {
  it("counts the lines the ink was measured along, by what it found, of those still on the plan as measured", async () => {
    const data = sampleProject();
    const lines = checkItems(data.drawing.document, data.points).slice(0, 3);
    expect(lines).toHaveLength(3);
    const seg = (from: string, to: string, verdict: "ink" | "no_ink" | "unclear") => ({ from, to, verdict, cover: verdict === "ink" ? 0.9 : verdict === "no_ink" ? 0.1 : 0.5, alone: true, read: true });
    const all3 = (it: (typeof lines)[number], verdict: "ink" | "no_ink" | "unclear") => ({ key: it.key, points: it.points, segments: it.points.slice(1).map((to, i) => seg(it.points[i]!, to, verdict)) });
    const ink = {
      method: "ink/1",
      at: "2026-12-01T10:00:00.000Z",
      // The last two are lines no longer on the plan as measured: not counted.
      items: [all3(lines[0]!, "ink"), all3(lines[1]!, "no_ink"), all3(lines[2]!, "unclear"), { ...all3(lines[2]!, "ink"), key: "feature:gone" }, { ...all3(lines[0]!, "no_ink"), key: lines[0]!.key + "x" }],
    };
    const doc = { ...data.drawing.document, sketch: { model: "claude-sonnet-5-5", readAt: "2026-12-01T09:59:00.000Z", files: ["s.jpg"], readings: [], unreadable: [], ink } };
    const withSketch = { ...data, drawing: { ...data.drawing, document: doc } };
    const input = await planInputFor(withSketch);
    const r = reportInputFor(withSketch, input, buildPlan(input), new Date("2026-12-01T12:00:00Z"));
    expect(r.sketch?.ink).toEqual({ ink: 1, bare: 1, unclear: 1 });
    expect(all(r)).toContain("Farbaek measured the pen ink on the photos along 3 lines drawn from them, from the photos' pixels with no model: 1 with a pen line the whole way, 1 with bare paper where it was read and 1 unclear.");
    // A plan read before it says nothing of ink.
    const before = { ...withSketch, drawing: { ...withSketch.drawing, document: { ...doc, sketch: { ...doc.sketch, ink: undefined } } } };
    const input2 = await planInputFor(before);
    expect(all(reportInputFor(before, input2, buildPlan(input2), new Date("2026-12-01T12:00:00Z")))).not.toContain("pen ink");
  });
});
