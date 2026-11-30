/**
 * The checks on a plan's clitches (stage 332, ADR 0335). Each is said, and none changes a clitch: whose a boundary is is the surveyor's to
 * say, so a clitch that can't be drawn, a half on a building, or two that disagree are put to the surveyor, never settled by Farbaek.
 */
import { CLITCH_SHORTEST_M, clitchLeg, isWell, onWell, type Clitch, type ClitchSide, type LineClitch } from "./clitch";
import { drawnAsSides, type DrawCtx } from "./sheet/draw";
import type { SurveyDocument } from "./document";
import type { SurveyPoint } from "./parcel";
import type { Finding } from "./qc";

/** What a line clitch says, the same whichever way round its two points are kept: its line, and "full" or the side of its half. */
function said(c: Extract<Clitch, { from: string }>): { pair: string; says: string } {
  const flip = c.from > c.to;
  const pair = flip ? `${c.to}|${c.from}` : `${c.from}|${c.to}`;
  if (c.kind === "full") return { pair, says: "full" };
  const side: ClitchSide = flip ? (c.side === "left" ? "right" : "left") : c.side;
  return { pair, says: `half:${side}` };
}

/**
 * A line clitch as the line it's printed on (review of stage 332): a wall or building drawn as the lot's side it runs along (stage 261) is
 * printed as that side, so its clitch is said on the side's two corners, its half's side carried over. Any other clitch as it is. Only
 * the plan and its points are read from the drawing context the rule takes.
 */
export function printedAs(doc: SurveyDocument, byId: ReadonlyMap<string, SurveyPoint>, c: LineClitch): LineClitch {
  const leg = clitchLeg(doc, c.from, c.to);
  const f = leg?.featureId ? doc.features.find((x) => x.id === leg.featureId) : undefined;
  const pts = f?.points.map((id) => byId.get(id)).filter((p): p is SurveyPoint => Boolean(p));
  const s = leg && f && pts ? drawnAsSides({ doc, byId } as unknown as DrawCtx, f, pts)?.sides[leg.leg] : null;
  const [pa, pb] = [byId.get(c.from), byId.get(c.to)];
  if (!s || !pa || !pb) return c;
  const same = (pb.e - pa.e) * (s[1].e - s[0].e) + (pb.n - pa.n) * (s[1].n - s[0].n) >= 0;
  if (c.kind === "full") return { ...c, from: s[0].id, to: s[1].id };
  return { ...c, from: s[0].id, to: s[1].id, side: same ? c.side : c.side === "left" ? "right" : "left" };
}

/** The printed line a clitch on two points is on, as a key: the same whichever way round, and for a wall drawn as a side, the side's. */
export function printedLine(doc: SurveyDocument, byId: ReadonlyMap<string, SurveyPoint>, from: string, to: string): string {
  const p = printedAs(doc, byId, { id: "x", kind: "full", from, to, at: 0.5 });
  return [p.from, p.to].sort().join("|");
}

export function clitchFindings(doc: SurveyDocument, points: readonly SurveyPoint[]): Finding[] {
  const out: Finding[] = [];
  const byId = new Map(points.map((p) => [p.id, p]));
  const num = (id: string) => byId.get(id)?.pointId;
  const where = { kind: "project" as const };
  const action = "Open it from the list under Add a clitch on the Selected tab.";
  const lines: { pair: string; says: string; own: string; from: string; to: string }[] = [];
  // A wall or building drawn as the lot's side it runs along is compared with a clitch on the side itself, as one printed line.
  for (const c of doc.clitches ?? []) {
    if (onWell(c)) {
      const p = byId.get(c.point);
      if (!p) out.push({ code: "CLITCH_MISSING_POINT", severity: "error", message: "A well's clitch is at a point that's no longer in the survey, so it isn't drawn.", target: where, action: `${action} Remove it, or add it again at the well.`, blocks: ["export", "approval"] });
      else if (!isWell(doc, p)) out.push({ code: "CLITCH_NOT_ON_WELL", severity: "error", message: `A well's clitch is at ${p.pointId}, which isn't drawn as a well, so it isn't drawn.`, target: where, action: `${action} Remove it, or give ${p.pointId} the well's code or symbol.`, blocks: ["export", "approval"] });
      continue;
    }
    const [a, b] = [num(c.from), num(c.to)];
    if (!a || !b) {
      out.push({ code: "CLITCH_MISSING_POINT", severity: "error", message: "A clitch is on a line through a point that's no longer in the survey, so it isn't drawn.", target: where, action: `${action} Remove it, or add it again on the line it was on.`, blocks: ["export", "approval"] });
      continue;
    }
    const leg = clitchLeg(doc, c.from, c.to);
    if (!leg) {
      out.push({ code: "CLITCH_NO_LINE", severity: "error", message: `A clitch is on ${a} to ${b}, which no line, lot or road on the plan runs along any more, so it isn't drawn.`, detail: "A clitch says whose a boundary is, so it isn't dropped quietly.", target: where, action: `${action} Draw the line again, or remove the clitch, or add it again on the line it belongs on.`, blocks: ["export", "approval"] });
      continue;
    }
    if (leg.curved) {
      out.push({ code: "CLITCH_ON_CURVE", severity: "error", message: `A clitch is on ${a} to ${b}, which is drawn as a curve. A clitch isn't drawn on a curve yet, so it isn't drawn.`, detail: "Worked out on the curve's chord, a half could print across the wrong side of the line, so it's left off rather than drawn wrong.", target: where, action: `${action} Remove it, or put it on a straight line.`, blocks: ["export", "approval"] });
      continue;
    }
    const [pa, pb] = [byId.get(c.from)!, byId.get(c.to)!];
    if (Math.hypot(pb.e - pa.e, pb.n - pa.n) < CLITCH_SHORTEST_M) {
      out.push({ code: "CLITCH_NO_LINE", severity: "error", message: `A clitch is on ${a} to ${b}, which are in one place, so it has no line to cross and isn't drawn.`, target: where, action: `${action} Remove it, or add it again on the line it belongs on.`, blocks: ["export", "approval"] });
      continue;
    }
    if (leg.kind === "building" && c.kind === "half")
      out.push({ code: "CLITCH_HALF_ON_BUILDING", severity: "warning", message: `A half clitch is on the building's side from ${a} to ${b}. A building in a lot takes a full clitch, as you draw them.`, target: where, action: `${action} Make it full if that's what you meant. It stays half until you say.`, blocks: [] });
    const printed = printedAs(doc, byId, c);
    lines.push({ ...said(printed), own: said(c).pair, from: num(printed.from) ?? a, to: num(printed.to) ?? b });
  }
  // Two clitches on one line that say different owners: a legal plan can't say both, and only the surveyor knows which is right.
  const byPair = new Map<string, typeof lines>();
  for (const l of lines) byPair.set(l.pair, [...(byPair.get(l.pair) ?? []), l]);
  for (const list of byPair.values()) {
    if (new Set(list.map((l) => l.says)).size < 2) continue;
    const { from, to } = list[0]!;
    const sides = new Set(list.filter((l) => l.says.startsWith("half")).map((l) => l.says));
    const detail = sides.size > 1 ? "One half clitch says it belongs to the land on one side, another to the land on the other." : "A half clitch says it belongs to one side's land, and a full clitch that it belongs to both together.";
    out.push({ code: "CLITCHES_DISAGREE", severity: "warning", message: `The clitches on ${from} to ${to} don't say the same owner.`, detail, target: where, action: `${action} Keep the one that's right and remove the other.`, blocks: ["approval"] });
  }
  // Stage 261 drew an S beside every wall's code while walls were lettered small. That S is a clitch, so it's no longer drawn by itself.
  if (doc.settings.wallTicks === true) {
    const on = new Set(lines.map((l) => l.own));
    const bare = doc.features.filter((f) => !f.closed && f.layer === "WALLS" && f.points.every((id, i) => i === 0 || !on.has([f.points[i - 1]!, id].sort().join("|"))));
    if (bare.length > 0)
      out.push({
        code: "WALLS_WITHOUT_CLITCH",
        severity: "information",
        message: bare.length === 1 ? "A wall has no clitch. Walls lettered small no longer get an S beside them by themselves." : `${bare.length} walls have no clitch. Walls lettered small no longer get an S beside them by themselves.`,
        detail: "The S is a clitch: a half on one side says the wall is that land's, and a full one that it's both lands' together. Only you can say which.",
        target: where,
        action: "Add each wall's clitch on the Selected tab, as you know it.",
        blocks: [],
      });
  }
  return out;
}
