/**
 * Clitches on the sheet (stage 332, ADR 0335): each across its line, at its place along it, the half on the side the surveyor said, at
 * the paper size of the plan's small lettering whatever the scale. Worked out from the ground every time the sheet is drawn, so a new
 * scale, paper, orientation or sheet of several keeps it on its line and its side. The PDF draws the same strokes.
 */
import { CLITCH_SHORTEST_M, clitchHalfHeight, clitchLeg, clitchStroke, clitchTwin, onWell, stripTwin, type Clitch } from "../clitch";
import type { LayerId } from "../document";
import type { SurveyPoint } from "../parcel";
import { SYMBOL_R_MM, atPage, drawnAsSides, visible, type DrawCtx } from "./draw";

type Page = [number, number];

/** The room kept round a clitch's strokes from any lettering, paper millimetres. */
const CLITCH_ROOM_MM = 0.5;

function unit(x: number, y: number): Page {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

/** The page direction of a ground direction (de, dn) at a point: the drawing's north is up and its east right, at any scale. */
function onPage(ctx: DrawCtx, at: Pick<SurveyPoint, "e" | "n">, de: number, dn: number): Page {
  const [x0, y0] = atPage(ctx, at);
  const [x1, y1] = atPage(ctx, { e: at.e + de, n: at.n + dn });
  return unit(x1 - x0, y1 - y0);
}

/** A clitch's stroke on the page and the layer it's drawn on, or null when its line or well isn't there to draw it on. */
export function clitchOnPage(ctx: DrawCtx, c: Clitch): { points: Page[]; layer: LayerId } | null {
  // A symbol, not lettering: it keeps the template's measure when the drawing's words are made larger or smaller (ADR 0363).
  const h = clitchHalfHeight(ctx.markSize ?? ctx.sizes.small, c);
  if (onWell(c)) {
    const p = ctx.byId.get(c.point);
    if (!p) return null;
    const rad = (c.bearing * Math.PI) / 180;
    // Square off the well's rim, outwards, where the bearing from its centre crosses it; the rim runs along it.
    const n = onPage(ctx, p, Math.sin(rad), Math.cos(rad));
    const [x, y] = atPage(ctx, p);
    const centre: Page = [x + n[0] * SYMBOL_R_MM, y + n[1] * SYMBOL_R_MM];
    return { points: clitchStroke("full", centre, [-n[1], n[0]], n, h, c.mirror === true), layer: "BOUNDARY_MARKS" };
  }
  const leg = clitchLeg(ctx.doc, c.from, c.to);
  const a = ctx.byId.get(c.from);
  const b = ctx.byId.get(c.to);
  // A curved leg isn't drawn on (the checks say so): a clitch worked out on its chord could print across the wrong side of the curve.
  if (!leg || leg.curved || !a || !b || Math.hypot(b.e - a.e, b.n - a.n) < CLITCH_SHORTEST_M) return null;
  let pa = atPage(ctx, a);
  let pb = atPage(ctx, b);
  // A line or building drawn as the lot's side it runs along (a wall a few centimetres inside it, stage 261) is drawn on that side: so
  // is its clitch, by the very rule the line is drawn by.
  const f = leg.featureId ? ctx.doc.features.find((x) => x.id === leg.featureId) : undefined;
  const pts = f?.points.map((id) => ctx.byId.get(id)).filter((p): p is SurveyPoint => Boolean(p));
  const side = f && pts ? drawnAsSides(ctx, f, pts)?.sides[leg.leg] : null;
  if (side) {
    const [s0, s1] = [atPage(ctx, side[0]), atPage(ctx, side[1])];
    const foot = (p: Page): Page => {
      const len2 = (s1[0] - s0[0]) ** 2 + (s1[1] - s0[1]) ** 2 || 1;
      const t = ((p[0] - s0[0]) * (s1[0] - s0[0]) + (p[1] - s0[1]) * (s1[1] - s0[1])) / len2;
      return [s0[0] + (s1[0] - s0[0]) * t, s0[1] + (s1[1] - s0[1]) * t];
    };
    [pa, pb] = [foot(pa), foot(pb)];
  }
  const u = unit(pb[0] - pa[0], pb[1] - pa[1]);
  const len = Math.hypot(b.e - a.e, b.n - a.n);
  // Left looking from the first point to the second on the ground, carried to the page: the page's y runs down, so it's worked out, not assumed.
  const left = onPage(ctx, a, -(b.n - a.n) / len, (b.e - a.e) / len);
  const n: Page = c.kind === "half" && c.side === "right" ? [-left[0], -left[1]] : left;
  let centre: Page = [pa[0] + (pb[0] - pa[0]) * c.at, pa[1] + (pb[1] - pa[1]) * c.at];
  // On a line drawn double (stage 335): a full S spans both its lines, as a practising surveyor draws one on a road's side; a half on the
  // second line's side reaches past it.
  let reach = h;
  // A reservation strip's posts' line (stage 336) spans the strip the same way.
  const twin = clitchTwin(f, leg.leg, c.from) ?? stripTwin(ctx.doc, ctx.byId, c.from, c.to);
  if (twin) {
    const gap = (twin.m * 1000) / ctx.v.scale;
    const toward: Page = twin.onLeft ? left : [-left[0], -left[1]];
    if (c.kind === "full") {
      centre = [centre[0] + toward[0] * (gap / 2), centre[1] + toward[1] * (gap / 2)];
      reach = h + gap / 2;
    } else if (toward[0] * n[0] + toward[1] * n[1] > 0) reach = h + gap;
  }
  return { points: clitchStroke(c.kind, centre, u, n, reach, c.mirror === true), layer: leg.layer };
}

/** The clitches as they'll be drawn, each with its line's layer: hidden with it. */
function shown(ctx: DrawCtx): { c: Clitch; points: Page[]; layer: LayerId }[] {
  return (ctx.doc.clitches ?? []).flatMap((c) => {
    const drawn = clitchOnPage(ctx, c);
    return drawn && visible(ctx.doc, drawn.layer) ? [{ c, ...drawn }] : [];
  });
}

/**
 * Their room, kept before the lines' codes are placed (as on the surveyor's plans, a code is written beside its line's clitch, never over
 * it): called before the lines are drawn, so every label placed after keeps clear.
 */
export function reserveClitches(ctx: DrawCtx): void {
  // Every stroke of it with a little room round it, so a word never touches the S's tail where it curls beyond its line (stage 337: a
  // strip's words did, their width being estimated).
  for (const { points } of shown(ctx))
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i]!, points[i + 1]!];
      const [ux, uy] = unit(b[0] - a[0], b[1] - a[1]);
      const [nx, ny] = [-uy * CLITCH_ROOM_MM, ux * CLITCH_ROOM_MM];
      ctx.placer.add([[a[0] + nx - ux * CLITCH_ROOM_MM, a[1] + ny - uy * CLITCH_ROOM_MM], [b[0] + nx + ux * CLITCH_ROOM_MM, b[1] + ny + uy * CLITCH_ROOM_MM], [b[0] - nx + ux * CLITCH_ROOM_MM, b[1] - ny + uy * CLITCH_ROOM_MM], [a[0] - nx - ux * CLITCH_ROOM_MM, a[1] - ny - uy * CLITCH_ROOM_MM]]);
    }
}

/** The plan's clitches, on their lines' layers. Their room was kept by `reserveClitches`. */
export function drawClitches(ctx: DrawCtx): void {
  for (const { c, points, layer } of shown(ctx)) ctx.out.push({ kind: "path", points, closed: false, width: ctx.lines.thin, color: "ink", layer, entity: `clitch:${c.id}` });
}
