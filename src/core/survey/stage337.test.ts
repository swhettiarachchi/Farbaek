/**
 * Every boundary line's clitch said (stage 337, ADR 0340), on SYNTHETIC points: a 20 m square lot X (1, 2, 3, 4, its inside to the left
 * of each leg) with a wall along 2 to 3, a fence on its posts along 1 to 2 beside a road, a house and a fence inside it, and the road's
 * far side drawn double.
 */
import { describe, expect, it } from "vitest";
import { commonCodes } from "./codes";
import { emptyDocument, surveyDocumentSchema, type SurveyDocument } from "./document";
import type { SurveyPoint } from "./parcel";
import { unsaidClitchFindings, unsaidClitches } from "./clitch-unsaid";
import { addStrip } from "./strips";
import { quadsOverlap, textQuad } from "./sheet/draw";
import { buildPlan } from "./view";

const at = (pointId: string, e: number, n: number): SurveyPoint => ({ id: `00000000-0000-4000-8000-${pointId.padStart(12, "0")}`, pointId, e, n, z: null, code: null });
const E0 = 500_000;
const N0 = 600_000;
const POINTS = [
  at("1", E0, N0), at("2", E0 + 20, N0), at("3", E0 + 20, N0 + 20), at("4", E0, N0 + 20),
  at("5", E0 + 5, N0 + 5), at("6", E0 + 10, N0 + 5), at("7", E0 + 10, N0 + 10), at("8", E0 + 5, N0 + 10),
  at("9", E0 + 2, N0 + 2), at("10", E0 + 2, N0 + 18), at("11", E0 - 2, N0 - 8), at("12", E0 + 22, N0 - 8),
];
const id = (n: string) => POINTS.find((p) => p.pointId === n)!.id;
const line = (fid: string, layer: string, code: string, ns: string[], more: object = {}) => ({ id: fid, layer, code, closed: false, points: ns.map(id), ...more });
const doc = (more: Partial<SurveyDocument> = {}): SurveyDocument =>
  surveyDocumentSchema.parse({
    ...emptyDocument(),
    codes: commonCodes(),
    lots: [{ id: "lotX", label: "X", sup: "", points: ["1", "2", "3", "4"].map(id), note: "" }],
    features: [
      line("wall", "WALLS", "MW", ["2", "3"]),
      line("posts", "FENCES", "WF", ["1", "2"]),
      { ...line("house", "BUILDINGS", "", ["5", "6", "7", "8"]), closed: true },
      line("inner", "FENCES", "WF", ["9", "10"]),
      line("far", "FENCES", "WF", ["11", "12"], { double: { side: "left", m: 0.2 } }),
    ],
    ...more,
  });
const plan = (d: SurveyDocument) => buildPlan({ points: POINTS, document: d, crsId: "LOCAL", crsConfirmation: "Confirmed for this test", surveyor: null, approval: null });
const pair = (a: string, b: string) => [id(a), id(b)].sort().join("|");

describe("a boundary line without a clitch", () => {
  it("is asked about, each wall or fence along the land's boundary and each line drawn double, never a house or a line inside", () => {
    const asked = unsaidClitches(doc(), POINTS);
    expect(asked.map((u) => [...u.pair].sort().join("|")).sort()).toEqual([pair("1", "2"), pair("2", "3"), pair("11", "12")].sort());
    const wall = asked.find((u) => [...u.pair].sort().join("|") === pair("2", "3"))!;
    expect(wall.text).toBe("No clitch says whose the MW from 2 to 3 is yet. It runs along the land's boundary.");
    // Every choice there is, nothing chosen: full, or a half on either side, named by the land there.
    expect(wall.offers.map((o) => o.words)).toEqual(["full, both lands'", "half, on the side of lot X", "half, on the side of the land on the right looking from 2 to 3"]);
    const f = unsaidClitchFindings(doc(), POINTS).find((x) => x.keep?.key === wall.key)!;
    expect(f).toMatchObject({ code: "CLITCH_UNSAID", severity: "professional_review", blocks: ["approval"], keep: { kept: false } });
  });

  it("isn't asked once a clitch is on it, and says so once the surveyor says it has none", () => {
    const withClitch = doc({ clitches: [{ id: "c1", kind: "half", from: id("2"), to: id("3"), at: 0.5, side: "right" }] });
    expect(unsaidClitches(withClitch, POINTS).some((u) => [...u.pair].sort().join("|") === pair("2", "3"))).toBe(false);
    const key = unsaidClitches(doc(), POINTS).find((u) => [...u.pair].sort().join("|") === pair("2", "3"))!.key;
    const none = unsaidClitchFindings(doc({ kept: [key] }), POINTS).find((x) => x.keep?.key === key)!;
    expect(none).toMatchObject({ code: "CLITCH_NONE_KEPT", severity: "information", blocks: [], message: "No clitch on the MW from 2 to 3, as you said. It runs along the land's boundary." });
    expect(plan(doc({ kept: [key] })).findings.filter((x) => x.code === "CLITCH_UNSAID")).toHaveLength(2);
  });

  it("asks once for a wall read in pieces along one side, named by the side, and not once a piece has its clitch", () => {
    const P13 = at("13", E0 + 20, N0 + 12);
    const PTS = [...POINTS, P13];
    const piece = (fid: string, ids: string[]) => ({ id: fid, layer: "WALLS" as const, code: "MW", closed: false, points: ids });
    const pieces = doc({ features: [piece("w1", [id("2"), P13.id]), piece("w2", [P13.id, id("3")])] });
    const asked = unsaidClitches(pieces, PTS);
    expect(asked.map((u) => u.text)).toEqual(["No clitch says whose the MW along 2 to 3 is yet. It runs along the land's boundary."]);
    // On its longest piece, 13 to 2 (12 m).
    expect([...asked[0]!.pair].sort()).toEqual([id("2"), P13.id].sort());
    const marked = { ...pieces, clitches: [{ id: "c2", kind: "full" as const, from: P13.id, to: id("3"), at: 0.5 }] };
    expect(unsaidClitches(marked, PTS)).toEqual([]);
  });

  it("asks a reservation strip's once, by the posts' line and its code, and a full S there spans the strip", () => {
    const r = addStrip(doc(), POINTS, { from: id("1"), to: id("2"), m: 0.3, source: "Plan No. 25/2016" });
    if ("problem" in r) throw new Error(r.problem);
    const asked = unsaidClitches(r.document, POINTS).filter((u) => [...u.pair].sort().join("|") === pair("1", "2"));
    expect(asked.map((u) => u.text)).toEqual(["No clitch says whose the WF from 1 to 2 is yet. It's the posts' line of the reservation strip beside the road."]);
    const full = { ...r.document, clitches: [{ id: "s1", kind: "full" as const, from: id("1"), to: id("2"), at: 0.5 }] };
    const items = plan(full).sheet.pages[0]!.items;
    const ys = (entity: string) => items.filter((i) => i.kind === "path" && i.entity === entity).flatMap((i) => (i.kind === "path" ? i.points.map((p) => p[1]) : []));
    // South is down the page: the S reaches from the posts' line (the fence) past the strip's outer edge (the lot's side).
    const [postsY, edgeY, s] = [Math.max(...ys("feature:posts")), Math.max(...ys("lot:lotX")), ys("clitch:s1")];
    expect(edgeY).toBeGreaterThan(postsY);
    expect(Math.min(...s)).toBeLessThan(postsY);
    expect(Math.max(...s)).toBeGreaterThan(edgeY);
    // And the strip's words keep clear of it.
    const words = items.find((i) => i.kind === "text" && i.entity === `strip:${r.id}`)!;
    const stroke = items.find((i) => i.kind === "path" && i.entity === "clitch:s1")!;
    const segs = stroke.kind === "path" ? stroke.points.slice(1).map((p, k) => [stroke.points[k]!, p]) : [];
    expect(words.kind === "text" && segs.some((q) => quadsOverlap(textQuad(words), q))).toBe(false);
  });
});

describe("a boundary line without a clitch, after the review", () => {
  const P21 = at("21", E0 + 19.85, N0 + 20.1);
  const P31 = at("31", E0 + 0.15, N0 + 20.1);
  const P13 = at("13", E0 + 10, N0);
  const P14 = at("14", E0 + 12, N0);
  const PTS = [...POINTS, P21, P31, P13, P14];
  const has = (d: SurveyDocument, a: string, b: string) => unsaidClitches(d, PTS).some((u) => [...u.pair].sort().join("|") === [a, b].sort().join("|"));

  it("isn't asked about a fence in one piece once a clitch is on the lot's side it runs along", () => {
    const fence = { id: "top", layer: "FENCES" as const, code: "WF", closed: false, dashed: true, points: [P21.id, P31.id] };
    expect(has(doc({ features: [fence] }), P21.id, P31.id)).toBe(true);
    expect(has(doc({ features: [fence], clitches: [{ id: "c3", kind: "half", from: id("3"), to: id("4"), at: 0.5, side: "right" }] }), P21.id, P31.id)).toBe(false);
  });

  it("asks a strip's once, answered by a clitch on any piece of the fence on its posts", () => {
    const fence = { id: "posts", layer: "FENCES" as const, code: "WF", closed: false, points: [id("1"), P13.id, id("2")] };
    const r = addStrip(doc({ features: [fence] }), PTS, { from: id("1"), to: id("2"), m: 0.3, source: "deed" });
    if ("problem" in r) throw new Error(r.problem);
    expect(has(r.document, id("1"), id("2"))).toBe(true);
    expect(has({ ...r.document, clitches: [{ id: "s2", kind: "full", from: id("1"), to: P13.id, at: 0.5 }] }, id("1"), id("2"))).toBe(false);
  });

  it("never asks about a gate in the boundary", () => {
    const gate = { id: "gate", layer: "FENCES" as const, code: "Gate", closed: false, points: [P13.id, P14.id] };
    expect(has(doc({ features: [gate] }), P13.id, P14.id)).toBe(false);
  });
});
