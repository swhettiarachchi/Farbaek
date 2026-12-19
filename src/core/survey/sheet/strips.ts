/**
 * Reservation strips on the sheet (stage 336, ADR 0339): the lot's side is drawn at the strip's outer edge (its ring holds the worked-out
 * corners there), and this draws the strip's inner edge, the line of the posts as surveyed, so the road side reads as two lines, as on a
 * practising surveyor's plans; and the strip's words ("Res. for Drain") just outside its outer edge, along it. The PDF draws the same.
 */
import type { SurveyPoint } from "../parcel";
import { postsCovered } from "../strips";
import { clitchHalfHeight } from "../clitch";
import { atPage, besideSegment, dressOf, placeText, visible, type DrawCtx } from "./draw";

export function drawStrips(ctx: DrawCtx): void {
  if (!visible(ctx.doc, "BOUNDARY")) return;
  for (const s of ctx.doc.strips ?? []) {
    const [a, b] = [ctx.byId.get(s.from), ctx.byId.get(s.to)];
    const [oa, ob] = [ctx.byId.get(s.corners[0]), ctx.byId.get(s.corners[1])];
    if (!a || !b || !oa || !ob) continue;
    const entity = `strip:${s.id}`;
    const [pa, pb] = [atPage(ctx, a), atPage(ctx, b)];
    // A fence or wall on the posts is that line already: never drawn twice.
    if (!postsCovered(ctx.doc, s, (layer) => visible(ctx.doc, layer))) {
      ctx.out.push({ kind: "path", points: [pa, pb], closed: false, width: ctx.lines.feature, color: "ink", layer: "BOUNDARY", entity });
      ctx.placer.segment(pa, pb);
    }
    const words = s.label.trim();
    if (!words) continue;
    // Outside the outer edge: away from the posts' line, across the strip.
    const [qa, qb] = [atPage(ctx, oa), atPage(ctx, ob)];
    const mid = (p: SurveyPoint, q: SurveyPoint) => ({ e: (p.e + q.e) / 2, n: (p.n + q.n) / 2 });
    const [inner, outer] = [atPage(ctx, mid(a, b)), atPage(ctx, mid(oa, ob))];
    const away: [number, number] = [outer[0] - inner[0], outer[1] - inner[1]];
    const d = dressOf(ctx, entity);
    if (d.hidden) continue;
    const size = ctx.sizes.small * d.k;
    const near = [0.5, 0.35, 0.65, 0.25, 0.75].map((along) => besideSegment(qa[0], qa[1], qb[0], qb[1], away, size, along));
    // Then a row farther out, past a clitch's S on the strip (stage 337): a short strip has no room for its words beside the S.
    const al = Math.hypot(away[0], away[1]) || 1;
    const out = clitchHalfHeight(ctx.markSize ?? ctx.sizes.small, {}) * 2 + 0.5;
    const far = near.map((t) => ({ ...t, x: t.x + (away[0] / al) * out, y: t.y + (away[1] / al) * out }));
    const tries = [...near, ...far];
    placeText(ctx, "BOUNDARY", entity, words, size, tries);
  }
}
