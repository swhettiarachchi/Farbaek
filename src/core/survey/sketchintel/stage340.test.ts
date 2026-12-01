/**
 * Close-ups for the check (stage 340, ADR 0343). SYNTHETIC: a 20 by 12 m lot on a photo drawn north up at 20 units a metre, with a wall
 * MW along 2 to 3 and its word written beside it, a fence WF along 1 to 2, and a post at 8. The photo is a blank image made here; no
 * model is called, and OpenAI is a labelled fake that never reaches the network.
 */
import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { checkItems } from "./verify";
import { CLOSE_UPS, closeUpPlaces } from "./close-ups";

vi.mock("server-only", () => ({}));
const { cutCloseUps, CLOSE_UP } = await import("../../../server/survey/close-ups");
const { sketchCheckMessage, SKETCH_CHECK_PROMPT } = await import("../../../server/ai/sketch-checker");
const { createOpenAiSketchChecker } = await import("../../../server/ai/openai-sketch-checker");

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const id = (l: string) => POINTS.find((p) => p.pointId === l)!.id;
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 700 - 20 * XY[l]![1] });
const doc: SurveyDocument = {
  ...emptyDocument(),
  codes: commonCodes(),
  lots: [{ id: "L1", label: "", sup: "", note: "", points: ["1", "2", "3", "4"].map(id) }],
  features: [
    { id: "wall", layer: "WALLS", code: "MW", closed: false, points: [id("2"), id("3")] },
    { id: "fence", layer: "FENCES", code: "WF", closed: false, points: [id("1"), id("2")] },
  ],
  symbols: [{ id: "s1", point: id("8"), code: "CP" }],
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-12-01T09:00:00Z",
    files: ["s.jpg"],
    readings: [
      ...["1", "2", "3", "4", "5", "6", "7", "8"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: ph(l) })),
      // MW written just above the wall, a quarter of the way along it.
      { id: "r9", file: "s.jpg", kind: "feature" as const, text: "MW", from: "", to: "", near: "", photo: { x: 300, y: 430 } },
    ],
    unreadable: [],
  },
} as SurveyDocument;

describe("where the check looks closely", () => {
  it("is the writing along each wall and fence first, then each lot corner and each marked point", () => {
    const places = closeUpPlaces(doc, POINTS, ["s.jpg"]);
    // The wall's word where the sketch writes it; the fence's at the middle of its leg, where no writing was read.
    expect(places[0]).toEqual({ image: 0, x: 300, y: 430, what: "the writing along the MW through 2, 3" });
    expect(places[1]).toEqual({ image: 0, x: 200, y: 580, what: "the writing along the WF through 1, 2" });
    expect(places.slice(2).map((p) => p.what)).toEqual(["point 1", "point 2", "point 3", "point 4", "point 8"]);
    expect(places.length).toBeLessThanOrEqual(CLOSE_UPS.max);
  });

  it("shares one crop between places close together", () => {
    const near = { ...doc, sketch: { ...doc.sketch!, readings: [...doc.sketch!.readings, { id: "r10", file: "s.jpg", kind: "feature" as const, text: "WF", from: "", to: "", near: "", photo: { x: 210, y: 470 } }] } } as SurveyDocument;
    const at2 = closeUpPlaces(near, POINTS, ["s.jpg"]).find((p) => p.what.includes("point 2"))!;
    expect(at2.what).toBe("the writing along the WF through 1, 2; point 2");
  });
});

describe("the close-ups", () => {
  it("are squares of the photo round each place, three times larger, kept inside the photo", async () => {
    const photo = { name: "s.jpg", mediaType: "image/jpeg" as const, data: await sharp({ create: { width: 960, height: 1280, channels: 3, background: { r: 250, g: 248, b: 240 } } }).jpeg().toBuffer() };
    const cut = await cutCloseUps([photo], [{ image: 0, x: 480, y: 640, what: "point 4" }, { image: 0, x: 5, y: 5, what: "a corner of the photo" }, { image: 3, x: 1, y: 1, what: "no such photo" }]);
    expect(cut.map((c) => [c.of, c.what, c.image.mediaType])).toEqual([
      [0, "point 4", "image/jpeg"],
      [0, "a corner of the photo", "image/jpeg"],
    ]);
    const side = Math.round(960 * CLOSE_UP.share);
    for (const c of cut) expect(await sharp(c.image.data).metadata()).toMatchObject({ width: side * CLOSE_UP.zoom, height: side * CLOSE_UP.zoom });
    // A photo that can't be opened gives none, and nothing throws.
    expect(await cutCloseUps([{ ...photo, data: Buffer.from("not a photo") }], [{ image: 0, x: 10, y: 10, what: "x" }])).toEqual([]);
  });

  it("go to both checks after the photos, each listed with what it shows", async () => {
    const photo = { name: "s.jpg", mediaType: "image/jpeg" as const, data: await sharp({ create: { width: 960, height: 1280, channels: 3, background: { r: 250, g: 248, b: 240 } } }).jpeg().toBuffer() };
    const closeUps = await cutCloseUps([photo], [{ image: 0, x: 300, y: 430, what: "the writing along the MW through 2, 3" }]);
    const items = checkItems(doc, POINTS);
    expect(JSON.parse(sketchCheckMessage([photo], items, [], closeUps)).closeUps).toEqual([{ closeUp: 0, image: 0, x: 300, y: 430, what: "the writing along the MW through 2, 3" }]);
    expect(SKETCH_CHECK_PROMPT).toContain("never naming a close-up as an image");
    const calls: RequestInit[] = [];
    const fetcher = (async (_url: string, init: RequestInit) => {
      calls.push(init);
      return new Response(JSON.stringify({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ items: [], missing: [], places: [] }) }] }], usage: {} }));
    }) as unknown as typeof fetch;
    await createOpenAiSketchChecker({ key: "test-key-not-real", fetcher }).check([photo], items, undefined, [], closeUps);
    const content = JSON.parse(String(calls[0]!.body)).input[0].content as { type: string; image_url?: string }[];
    expect(content.map((c) => c.type)).toEqual(["input_image", "input_image", "input_text"]);
    expect(content[1]!.image_url!.startsWith("data:image/jpeg;base64,")).toBe(true);
  });
});
