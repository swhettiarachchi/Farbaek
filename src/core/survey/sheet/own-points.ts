/**
 * The points the surveyor added by themselves (stage 365, ADR 0373): a small upright cross and the point's name, on the points' layers. One
 * a line or a lot runs through is drawn as that line's point is, not twice. It isn't a mark: nothing was found there, so it has no circle
 * and no code.
 */
import { atPage, dressOf, moved, pointsOnLines, text, textQuad, visible, type DrawCtx } from "./draw";
import { textWidth } from "./scene";

/** Half the cross's arm on paper, mm. */
export const OWN_POINT_MM = 0.9;

/** The ids of the points added by themselves that no line runs through. */
export function ownPointIds(doc: DrawCtx["doc"]): Set<string> {
  const used = new Set([...pointsOnLines(doc, false), ...doc.lots.flatMap((l) => l.points)]);
  return new Set((doc.constructed ?? []).flatMap((c) => (c.kind === "drawn" && c.own && !used.has(c.id) ? [c.id] : [])));
}

export function drawOwnPoints(ctx: DrawCtx): void {
  const { doc } = ctx;
  const ids = ownPointIds(doc);
  for (const id of ids) {
    const p = ctx.byId.get(id);
    if (!p) continue;
    const [x, y] = atPage(ctx, p);
    const entity = `pt:${id}`;
    const a = OWN_POINT_MM;
    if (visible(doc, "POINTS")) {
      const ink = { closed: false, width: ctx.lines.thin, color: "ink" as const, layer: "POINTS" as const, entity };
      ctx.out.push({ kind: "path", points: [[x - a, y], [x + a, y]], ...ink }, { kind: "path", points: [[x, y - a], [x, y + a]], ...ink });
      ctx.placer.add([[x - a, y - a], [x + a, y - a], [x + a, y + a], [x - a, y + a]]);
    }
    if (!visible(doc, "POINT_NUMBERS")) continue;
    const d = dressOf(ctx, entity);
    if (d.hidden) continue;
    const size = ctx.sizes.small * d.k;
    const r = a + 0.6 + textWidth(p.pointId, size, "sans", d.look) / 2;
    const tries = [-45, 45, 135, -135, 0, 180, -90, 90].map((deg) => {
      const t = (deg * Math.PI) / 180;
      return { x: x + Math.cos(t) * r, y: y + Math.sin(t) * (a + 0.4 + size * 0.5) + size * 0.35 };
    });
    const quad = (t: { x: number; y: number }) => textQuad({ kind: "text", x: t.x, y: t.y, text: p.pointId, size, rotate: 0, weight: "regular", anchor: "middle", font: "sans", color: "ink", layer: "POINT_NUMBERS", entity, ...d.put });
    const m = moved(ctx, [entity]);
    const k = ctx.placer.choose(`own:${id}`, tries.map((t) => [quad(t)]), { pinned: m.pinned, slot: m.slot, ...(m.shift ? { shift: m.shift } : {}) });
    text(ctx, "POINT_NUMBERS", entity, tries[k]!.x, tries[k]!.y, p.pointId, size, { slot: k });
  }
}
