/**
 * The plan traced over the sketch, and a check that reads words, marks and clitches, by two families of model (stage 339, ADR 0342).
 * SYNTHETIC: a 20 by 12 m lot on a photo drawn north up at 20 units a metre. No model is called: the answers are written here as a model
 * would give them, and OpenAI is a labelled fake that never reaches the network.
 */
import { describe, expect, it } from "vitest";
import { cleanSketchText } from "../autosurvey/sketch";
import { commonCodes } from "../codes";
import { emptyDocument, type SurveyDocument } from "../document";
import { hasInvisible } from "../import/delimited";
import type { SurveyPoint } from "../parcel";
import { KEEP_KEY } from "../keep-keys";
import { unsaidClitches } from "../clitch-unsaid";
import { planOnSketch } from "./overlay";
import { acceptCheck, checkItems, sketchCheckFindings, type SketchCheck } from "./verify";
import { createOpenAiSketchChecker, OPENAI_SKETCH_CHECK_MODEL } from "../../../server/ai/openai-sketch-checker";

const XY: Record<string, [number, number]> = { 1: [0, 0], 2: [0, 12], 3: [20, 12], 4: [20, 0], 5: [-8, 0], 6: [-8, 12], 7: [-8, 24], 8: [10, -6] };
const POINTS: SurveyPoint[] = Object.entries(XY).map(([pointId, [e, n]]) => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e: 1000 + e, n: 2000 + n, z: null, code: null }));
const id = (l: string) => POINTS.find((p) => p.pointId === l)!.id;
const ph = (l: string) => ({ x: 200 + 20 * XY[l]![0], y: 700 - 20 * XY[l]![1] });
/** Lot 1-2-3-4, with a wall MW along 2 to 3 and a fence WF along 1 to 2; the numbers 1 to 8 read where their points are. */
const doc = (over: Partial<SurveyDocument> = {}): SurveyDocument => ({
  ...emptyDocument(),
  codes: commonCodes(),
  lots: [{ id: "L1", label: "", sup: "", note: "", points: ["1", "2", "3", "4"].map(id) }],
  features: [
    { id: "wall", layer: "WALLS", code: "MW", closed: false, points: [id("2"), id("3")] },
    { id: "fence", layer: "FENCES", code: "WF", closed: false, points: [id("1"), id("2")] },
  ],
  sketch: {
    model: "claude-opus-5-5",
    readAt: "2026-12-01T09:00:00Z",
    files: ["s.jpg"],
    readings: ["1", "2", "3", "4", "5", "6", "7", "8"].map((l, i) => ({ id: `r${i + 1}`, file: "s.jpg", kind: "point" as const, text: l, from: "", to: "", near: "", photo: ph(l) })),
    unreadable: [],
  },
  ...over,
});
/** A check as Farbaek keeps it, from an answer written here. */
const checked = (d: SurveyDocument, answer: Parameters<typeof acceptCheck>[0], model = "claude-sonnet-5-5"): SketchCheck => {
  const items = checkItems(d, POINTS);
  return acceptCheck(answer, items, ["s.jpg"], model, new Date("2026-12-01T09:05:00Z"), cleanSketchText, hasInvisible, [{ point: "4", image: 0, ...ph("4"), used: true }]);
};
const itemOf = (d: SurveyDocument, key: string) => checkItems(d, POINTS).findIndex((it) => it.key === key);

describe("the plan over the sketch", () => {
  it("puts each point where the sketch writes it, draws the plan's lines between, and marks what the check doubted", () => {
    const d0 = doc();
    const check = checked(d0, { items: [{ item: itemOf(d0, "feature:wall"), verdict: "not_drawn", note: "" }], missing: [] });
    const o = planOnSketch({ ...d0, sketch: { ...d0.sketch!, check } }, POINTS, "s.jpg")!;
    expect(o.points.map((p) => [p.label, p.at])).toEqual(["1", "2", "3", "4"].map((l) => [l, [ph(l).x, ph(l).y]]));
    expect(o.lines.find((l) => l.key === "lot:L1")).toMatchObject({ closed: true, doubted: false });
    expect(o.lines.find((l) => l.key === "feature:wall")).toMatchObject({ doubted: true, label: "MW" });
    // A point Farbaek settled by where it's drawn sits where the sketch draws it, not where the fit puts it.
    const settled = { ...d0, sketch: { ...d0.sketch!, settled: [{ file: "s.jpg", x: 777, y: 470, read: "?", to: "4", how: "mark" as const, reads: 1 }] } };
    expect(planOnSketch(settled, POINTS, "s.jpg")!.points.find((p) => p.label === "4")!.at).toEqual([777, 470]);
  });
});

describe("the check reads words, marks and clitches", () => {
  const d0 = doc();
  const answer = {
    items: [{ item: itemOf(d0, "feature:fence"), verdict: "drawn" as const, note: "", written: "MW", clitches: [{ kind: "half" as const, side: "outside" as const }] }],
    missing: [],
    places: [{ place: 0, seen: "number" as const, written: "", note: "", mark: "box" as const, markWriting: "" }],
  };

  it("keeps what it read, and asks where it differs from the plan", () => {
    const check = checked(d0, answer);
    expect(check.items[0]).toMatchObject({ written: "MW", clitches: [{ kind: "half", side: "outside" }] });
    expect(check.places![0]).toMatchObject({ mark: "box" });
    const found = sketchCheckFindings({ ...d0, sketch: { ...d0.sketch!, check } }, POINTS);
    expect(found.find((f) => f.code === "SKETCH_CHECK_WORD")).toMatchObject({ severity: "professional_review", blocks: ["approval"], message: "The WF line through 1, 2: an independent check reads \"MW\" written along it on the sketch, where the plan has WF." });
    expect(found.find((f) => f.code === "SKETCH_CHECK_MARK")!.message).toBe("Where point 4 falls on the sketch, an independent check sees a post's box drawn, and the plan draws no mark at 4.");
    for (const f of found) if (f.keep) expect(f.keep.key).toMatch(KEEP_KEY);
    // The S it sees goes beside the question for that line.
    expect(unsaidClitches({ ...d0, sketch: { ...d0.sketch!, check } }, POINTS).find((u) => u.text.includes("WF"))!.evidence).toContain("An independent check of the sketch sees half an S outside the land drawn on it.");
  });

  it("from a second model, says only what the first didn't, under keys of its own", () => {
    const first = checked(d0, answer);
    const second = checked(d0, { ...answer, items: [{ ...answer.items[0]!, written: "MW" }, { item: itemOf(d0, "feature:wall"), verdict: "not_drawn" as const, note: "", written: "MW", clitches: [] }] }, OPENAI_SKETCH_CHECK_MODEL);
    const found = sketchCheckFindings({ ...d0, sketch: { ...d0.sketch!, check: first, crossCheck: second } }, POINTS);
    expect(found.filter((f) => f.code === "SKETCH_CHECK_WORD")).toHaveLength(1);
    const doubt = found.find((f) => f.code === "SKETCH_CHECK_DOUBT")!;
    expect(doubt.keep!.key).toMatch(/^xcheck:i\d+$/);
    expect(doubt.keep!.key).toMatch(KEEP_KEY);
    expect(doubt.message).toBe("The MW line through 2, 3: a second check of the sketch by GPT-6.1 Terra doesn't find it drawn so.");
  });
});

/** A labelled fake of OpenAI's Responses API: it never reaches the network. */
function fakeOpenAi(body: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

describe("the check on OpenAI", () => {
  const images = [{ name: "s.jpg", mediaType: "image/jpeg" as const, data: Buffer.from([0xff, 0xd8, 0xff]) }];
  const items = checkItems(doc(), POINTS);
  const reply = { items: [], missing: [], places: [] };

  it("sends the photos as images with the check's own instructions, a strict schema, and nothing stored at OpenAI", async () => {
    const f = fakeOpenAi({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(reply) }] }], usage: { input_tokens: 4_000, output_tokens: 300 } });
    const r = await createOpenAiSketchChecker({ key: "test-key-not-real", fetcher: f.fetcher }).check(images, items);
    expect(r).toMatchObject({ ok: true, output: reply, usage: { model: OPENAI_SKETCH_CHECK_MODEL, inputTokens: 4_000, outputTokens: 300 } });
    const sent = JSON.parse(String(f.calls[0]!.init.body));
    expect(sent).toMatchObject({ model: OPENAI_SKETCH_CHECK_MODEL, store: false, text: { format: { type: "json_schema", strict: true } } });
    expect(sent.input[0].content[0]).toEqual({ type: "input_image", image_url: "data:image/jpeg;base64,/9j/", detail: "high" });
    expect(sent.instructions).toContain("read letter by letter by its strokes");
  });

  it("takes a refusal, a cut-off answer or a busy service as no check, never as an answer", async () => {
    const refused = fakeOpenAi({ status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] });
    expect(await createOpenAiSketchChecker({ key: "k", fetcher: refused.fetcher }).check(images, items)).toMatchObject({ ok: false, failure: "REFUSED" });
    const cut = fakeOpenAi({ status: "incomplete", output: [] });
    expect(await createOpenAiSketchChecker({ key: "k", fetcher: cut.fetcher }).check(images, items)).toMatchObject({ ok: false, failure: "INCOMPLETE" });
    const busy = fakeOpenAi({}, 429);
    expect(await createOpenAiSketchChecker({ key: "k", fetcher: busy.fetcher }).check(images, items)).toMatchObject({ ok: false, failure: "PROVIDER_BUSY" });
  });
});
