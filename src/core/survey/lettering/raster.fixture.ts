/** A picture of drawn words for the measuring tests: strokes put down with a round pen on grey paper, a little soft, as a scan is. */
import type { SceneItem, SceneText } from "../sheet/scene";
import { drawnText } from "./drawn";
import type { Grey } from "./fit";

export interface Shot {
  /** Pixels to a millimetre. */
  px: number;
  paper?: number;
  ink?: number;
  /** Uneven paper: how much the light falls off from left to right. */
  shade?: number;
}

/** A page's items as a picture. Words need a stroke face: the fixture has no font to draw the sheet's own with. */
export function shoot(page: { widthMm: number; heightMm: number; items: readonly SceneItem[] }, { px, paper = 222, ink = 60, shade = 0 }: Shot): Grey {
  const [w, h] = [Math.ceil(page.widthMm * px), Math.ceil(page.heightMm * px)];
  const dark = new Float32Array(w * h);
  const line = (ax: number, ay: number, bx: number, by: number, pen: number) => {
    const r = Math.max(0.5, (pen * px) / 2);
    const [x0, x1] = [Math.max(0, Math.floor(Math.min(ax, bx) - r - 1)), Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r + 1))];
    const [y0, y1] = [Math.max(0, Math.floor(Math.min(ay, by) - r - 1)), Math.min(h - 1, Math.ceil(Math.max(ay, by) + r + 1))];
    const [dx, dy] = [bx - ax, by - ay];
    const len2 = dx * dx + dy * dy;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / len2));
        const c = Math.min(1, Math.max(0, r + 0.5 - Math.hypot(ax + dx * t - x - 0.5, ay + dy * t - y - 0.5)));
        if (c > dark[y * w + x]!) dark[y * w + x] = c;
      }
  };
  for (const i of page.items) {
    if (i.kind === "text") {
      const { shape } = drawnText(i as SceneText);
      if (!shape || shape.pen === null) continue;
      let at: [number, number] = [0, 0];
      for (const c of shape.commands) {
        if (c[0] === "Z") continue;
        const to: [number, number] = [c[c.length - 2] as number, c[c.length - 1] as number];
        if (c[0] !== "M") line(at[0] * px, at[1] * px, to[0] * px, to[1] * px, shape.pen);
        at = to;
      }
    } else if (i.kind === "path") {
      const pts = i.closed ? [...i.points, i.points[0]!] : i.points;
      for (let k = 1; k < pts.length; k++) line(pts[k - 1]![0] * px, pts[k - 1]![1] * px, pts[k]![0] * px, pts[k]![1] * px, 0.18);
    }
  }
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const get = (a: number, b: number) => dark[Math.min(h - 1, Math.max(0, b)) * w + Math.min(w - 1, Math.max(0, a))]!;
      const soft = (get(x, y) * 4 + get(x - 1, y) + get(x + 1, y) + get(x, y - 1) + get(x, y + 1)) / 8;
      const lit = paper * (1 - shade * (x / w));
      data[y * w + x] = Math.round(lit - (lit - ink * (lit / paper)) * soft);
    }
  return { w, h, data };
}

/** A part of a picture, px. */
export function cut(g: Grey, x: number, y: number, w: number, h: number): Grey {
  const data = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = g.data[(y + j) * g.w + x + i]!;
  return { w, h, data };
}
