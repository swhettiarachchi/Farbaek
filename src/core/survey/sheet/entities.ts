/**
 * What the sheet's drawing entities are, for the editor and the drafting
 * assistant (stage 195): which item a part belongs to, which labels may move,
 * and where an entity sits on the page so the view can zoom to it.
 *
 * Entity ids come from draw.ts and classic.ts: lot:<id>, lot-extent:<id>,
 * leg:<lotId>:<i>, pt:<pointId>, mark:<pointId>, feature:<id>, road:<id>,
 * road-width:<id>, road-dir-0:<id>, road-dir-1:<id>, adjoining:<id>, and the
 * sheet's own parts (north, scalebar, checkline, title, legend...).
 */
import { textBox } from "../lettering/drawn";
import { advanceWidth, type SceneItem, type SheetPage } from "./scene";

/** The item a part belongs to: a lot's legs and extent are the lot, a road's width and direction texts the road, a mark its point. */
export function entityGroup(entity: string): string {
  const [kind, ...rest] = entity.split(":");
  if (kind === "leg") return `lot:${rest[0]}`;
  if (kind === "lot-extent") return `lot:${rest.join(":")}`;
  if (kind === "road-width" || kind === "road-dir-0" || kind === "road-dir-1") return `road:${rest.join(":")}`;
  if (kind === "mark") return `pt:${rest.join(":")}`;
  // A field point's words are its point (stage 344).
  if (kind === "fp") return `pt:${rest.join(":")}`;
  return entity;
}

/** The surveyed or worked-out point an entity is (a point, its mark, its corner or its field label), or null (stage 344). */
export function pointOf(entity: string): string | null {
  const m = /^(pt|mark|corner|fp):(.+)$/.exec(entity);
  return m ? m[2]! : null;
}

/** What selecting an entity selects: a field point's words select the point (stage 344), a placed symbol's words the symbol (stage 346). */
export const selectable = (entity: string): string => (entity.startsWith("fp:") ? `pt:${entity.slice(3)}` : entity.startsWith("symw:") ? `sym:${entity.slice(5)}` : entity);

/** Sheet parts that always print where the layout puts them: they never move. */
const FIXED = new Set(["north", "scalebar", "checkline"]);

/**
 * The classic sheet's own parts a surveyor may drag (stage 351, ADR 0353), each as one piece: the header's surveyor and plan number, the
 * title sentence, district and province, bounded as follows, the extent, the dates, the statement, the signature block, "PLAN", the
 * scale, the Reference and the notes. Each piece's offset is kept under `sheet:<part>`. The north arrow and the check line stay put.
 */
export const SHEET_PARTS = ["surveyor", "plan-number", "title", "region", "boundaries", "extent", "dates", "statement", "signature", "heading", "scale", "legend", "notes"] as const;
const PARTS = new Set<string>(SHEET_PARTS);
/** Where a sheet part's offset is kept. */
export const partKey = (part: string) => `sheet:${part}`;
/** Where an entity's offset is kept, without its drawing: a sheet part's under its piece's key, anything else under its own name. */
export const offsetKeyForEntity = (entity: string) => (PARTS.has(entity) ? partKey(entity) : entity);

/** A sheet item where the surveyor moved its piece, carrying the key its piece's offset is kept under; anything else as it was. */
export function movedPart(item: SceneItem, offsets: Readonly<Record<string, { dx: number; dy: number }>>): SceneItem {
  if (!item.entity || !PARTS.has(item.entity)) return item;
  const key = partKey(item.entity);
  const o = offsets[key];
  const [dx, dy] = o ? [o.dx, o.dy] : [0, 0];
  if (item.kind === "text") return { ...item, x: item.x + dx, y: item.y + dy, offsetKey: key };
  if (dx === 0 && dy === 0) return item;
  if (item.kind === "path") return { ...item, points: item.points.map(([x, y]) => [x + dx, y + dy] as [number, number]) };
  return { ...item, cx: item.cx + dx, cy: item.cy + dy };
}

/** Where a dragged label's offset is kept: its piece's key for a sheet part, else its entity. */
export const offsetKeyOf = (item: SceneItem): string | undefined => (item.kind === "text" && item.offsetKey ? item.offsetKey : item.entity);

/** Whether a scene item is a label that can be moved on paper (the layer's lock is checked by the caller). */
export function movableLabel(item: SceneItem): boolean {
  // A field point's words are placed afresh each time they're drawn (stage 344): never dragged. The title block's words move only as
  // the pieces the classic sheet lays out and moves itself (stage 351); the panel layout's never do.
  if (item.kind === "text" && item.layer === "TITLE") return Boolean(item.entity && item.offsetKey);
  return item.kind === "text" && Boolean(item.entity) && item.layer !== "SHEET" && item.layer !== "FIELD_LABELS" && !FIXED.has(item.entity!);
}

/** The page area an entity (or everything in its group) covers, in millimetres: [x, y, width, height], or null when it isn't drawn. */
export function entityBounds(page: SheetPage, entity: string): [number, number, number, number] | null {
  const group = entityGroup(entity);
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  const take = (x: number, y: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const item of page.items) {
    if (!item.entity || (item.entity !== entity && entityGroup(item.entity) !== group)) continue;
    if (item.kind === "path") for (const [x, y] of item.points) take(x, y);
    else if (item.kind === "circle") {
      take(item.cx - item.r, item.cy - item.r);
      take(item.cx + item.r, item.cy + item.r);
    } else {
      // Lettered (stage 371): the letters' real box, turned with them. Else roughly: its size high and about half its size wide per character.
      if (item.look) {
        for (const [x, y] of textBox(item)) take(x, y);
        continue;
      }
      const w = item.text.length * item.size * 0.55;
      const x0 = item.anchor === "start" ? item.x : item.anchor === "end" ? item.x - w : item.x - w / 2;
      take(x0, item.y - item.size);
      take(x0 + w, item.y + item.size * 0.3);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return [minX, minY, maxX - minX, maxY - minY];
}

/**
 * Everything drawn within `reach` millimetres of a place on the page, nearest first, each thing once (stage 365): a line by its stroke, a
 * point by its middle, words by the box round them. What a tap picks is the first; the rest are what lies under it, so something small on a
 * lot's edge can be picked without zooming in on it.
 */
export function entitiesAt(page: Pick<SheetPage, "items">, x: number, y: number, reach: number, hidden?: ReadonlySet<string>): string[] {
  const near = new Map<string, number>();
  const keep = (entity: string, d: number) => {
    const e = selectable(entity);
    if (d <= reach && d < (near.get(e) ?? Infinity)) near.set(e, d);
  };
  for (const item of page.items) {
    if (!item.entity || hidden?.has(item.layer) || FIXED.has(item.entity)) continue;
    if (item.kind === "circle") keep(item.entity, Math.max(0, Math.hypot(item.cx - x, item.cy - y) - item.r));
    else if (item.kind === "text") {
      // The words' box, turned with them: the place is turned back about the words' own point instead.
      const t = (-item.rotate * Math.PI) / 180;
      const [dx, dy] = [x - item.x, y - item.y];
      const [u, v] = [dx * Math.cos(t) - dy * Math.sin(t), dx * Math.sin(t) + dy * Math.cos(t)];
      const w = item.look ? advanceWidth(item.text, item.size, item.font, item.look) : item.text.length * item.size * 0.55;
      const x0 = item.anchor === "start" ? 0 : item.anchor === "end" ? -w : -w / 2;
      keep(item.entity, Math.hypot(Math.max(x0 - u, 0, u - (x0 + w)), Math.max(-item.size - v, 0, v - item.size * 0.3)));
    } else {
      const n = item.points.length;
      for (let k = 0; k < (item.closed ? n : n - 1); k++) {
        const [a, b] = [item.points[k]!, item.points[(k + 1) % n]!];
        const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
        const len2 = ex * ex + ey * ey;
        const s = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - a[0]) * ex + (y - a[1]) * ey) / len2));
        keep(item.entity, Math.hypot(a[0] + ex * s - x, a[1] + ey * s - y));
      }
    }
  }
  return [...near].sort((a, b) => a[1] - b[1]).map(([e]) => e);
}

/** A view that shows an area with a margin, keeping the sheet's proportions: [x, y, width, height]. */
export function viewAround(area: readonly [number, number, number, number], page: Pick<SheetPage, "widthMm" | "heightMm">, margin = 0.35): [number, number, number, number] {
  const [x, y, w, h] = area;
  const aspect = page.widthMm / page.heightMm;
  let vw = Math.max(w, 10) * (1 + 2 * margin);
  let vh = Math.max(h, 10) * (1 + 2 * margin);
  if (vw / vh > aspect) vh = vw / aspect;
  else vw = vh * aspect;
  return [x + w / 2 - vw / 2, y + h / 2 - vh / 2, vw, vh];
}

/** Things of the survey itself: picked in order for what the engine does with them ("a lot from these points"), never along with words. */
const SURVEYED = /^(?:pt|lot):/;

/**
 * What is picked once another piece is tapped with Shift held: what was selected before it counts as the first (stage 371), as it does in
 * every other program, where both are of one kind or both are words. Tapped again, a piece is taken out.
 */
export function pickedWith(picked: readonly string[], selected: string | null, entity: string): string[] {
  if (picked.includes(entity)) return picked.filter((x) => x !== entity);
  const kind = (e: string) => e.slice(0, e.indexOf(":") + 1);
  const first = picked.length === 0 && selected !== null && selected !== entity && (kind(selected) === kind(entity) || (!SURVEYED.test(selected) && !SURVEYED.test(entity))) ? [selected] : [];
  return [...first, ...picked, entity];
}
