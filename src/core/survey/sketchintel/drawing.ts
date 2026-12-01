/**
 * What a field sketch draws, as the reader returns it and as Farbaek keeps it (stage 241, ADR 0249): the lines drawn between numbered
 * points with what is written along them, the symbols drawn at points, and the labelled areas. Everything is as drawn and as written:
 * point numbers are text to be matched against the survey, never positions. The schema has no place for a coordinate, a length the
 * reader measured on the photo, or a corrected number, so none can come from a sketch.
 */
import { z } from "zod";

export const SKETCH_LINE_STYLES = ["single", "double", "dashed", "hatched", "crossed", "curved", "other"] as const;
export type SketchLineStyle = (typeof SKETCH_LINE_STYLES)[number];
/** A boundary stone (stage 329) is drawn in field notes as a small box with a dot inside, a practising surveyor's word for the standard. */
export const SKETCH_SYMBOLS = ["well", "tree", "post", "gate", "stone", "other"] as const;
export type SketchSymbolKind = (typeof SKETCH_SYMBOLS)[number];

/** Limits on what one read may keep, so a runaway answer can't fill a document. */
export const DRAWING_LIMITS = { lines: 200, symbols: 60, areas: 40, pointsPerLine: 60, clitches: 180 } as const;
/** The most clitches one read may give (review of stage 333): three reads together keep up to DRAWING_LIMITS.clitches, none crowding out another. */
export const CLITCHES_PER_READ = 60;

/**
 * A clitch as a read sees it (stage 333, ADR 0336): the whole S across a line, half of it on one side, or not clear which; and a half's side
 * as inside the land being surveyed or outside it, since a photo has no left or right that survives the book being turned.
 */
export const SKETCH_CLITCH_KINDS = ["half", "full", "unsure"] as const;
/** "across": a whole S over both strokes of a wall drawn double, a shared wall (review of stage 335). */
export const SKETCH_CLITCH_SIDES = ["inside", "outside", "across", "unsure", "none"] as const;
/** Where along its stretch a clitch is drawn, in words: never a figure measured on the photo, which the reader's answer has no place for. */
export const SKETCH_CLITCH_PLACES = ["near the first", "middle", "near the second"] as const;

/** The drawing part of the reader's answer: added to the readings it already returns (autosurvey/sketch.ts). */
export const SketchDrawingOutput = {
  lines: z
    .array(
      z.object({
        image: z.number().describe("Which photo the line is on, counting from 0 in the order given"),
        points: z
          .array(z.string())
          .describe(
            "The point numbers written along this drawn line, in order from one end to the other, exactly as written: at least its two ends. Where the line passes a numbered point, list that number at its place. Where it turns a square corner with no number, the word corner at that place, between two numbers. Where it ends at or passes a numbered mark whose number can't be read, ? at that place. Never a number that isn't written at the line, and never a guessed one.",
          ),
        places: z
          .array(z.object({ x: z.number(), y: z.number() }))
          .describe(
            "Where each entry in points is on the photo, in the same order: for a number, the middle of its writing, as photoX and photoY are given; for corner or ?, the place on the line. In the photo's pixels as you see it, as photoX and photoY are given. Approximate is fine.",
          ),
        label: z.string().describe("Writing along or beside this line, exactly as written, in the letters it's written in: MW, කවැ, fence, drain, a road's name, an owner's name. Empty when nothing is written there."),
        style: z.enum(SKETCH_LINE_STYLES).describe("single; double (two parallel lines, as walls are drawn); dashed; hatched (short marks across it); crossed (x marks along it); curved; other"),
        closes: z.boolean().describe("True when the line comes back to its first point"),
        runsOn: z
          .enum(["none", "start", "end", "both"])
          .describe("Whether the line is drawn on past its first (start) or last (end) listed number to an end with no number, as a neighbour's wall carrying on past the land's corner; none when it stops at its numbers"),
        certain: z.boolean().describe("True only when every number listed, and the line between them, is clearly drawn and clearly read"),
      }),
    )
    .describe("Every line drawn between numbered points"),
  symbols: z
    .array(
      z.object({
        image: z.number(),
        kind: z.enum(SKETCH_SYMBOLS).describe("well (a circle, often with a number or the word well), tree, post, gate, stone (a boundary stone: a small box with a dot inside), or other"),
        label: z.string().describe("Writing at the symbol, exactly as written, in the letters it's written in (EP, වික), or empty"),
        at: z.string().describe("The point number written at or inside the symbol, exactly as written; ? when no number is written there at all, or it can't be read"),
        place: z
          .object({ x: z.number(), y: z.number() })
          .optional()
          .describe("Where the symbol itself (the box, dot or circle) is on the photo, in the photo's pixels as you see it, as photoX and photoY are given: so Farbaek can tell which surveyed point it's at when no number is written there. Approximate is fine."),
      }),
    )
    .describe("Every symbol drawn: wells, trees, posts, gates and boundary stones, at a numbered point or not"),
  areas: z
    .array(
      z.object({
        image: z.number(),
        label: z.string().describe("Writing inside an area, exactly as written: a lot's letter, P, house, a building's name, an owner's name"),
        around: z.array(z.string()).describe("The point numbers at the area's corners, in order around it, as far as the drawing shows them; empty when its corners aren't numbered"),
      }),
    )
    .describe("Areas the sketch labels: lots, buildings, other people's land"),
  clitches: z
    .array(
      z.object({
        image: z.number(),
        from: z.string().describe("The point number at one end of the stretch of line the clitch is drawn across: the numbered point next to it along that line, exactly as written; ? when it can't be read"),
        to: z.string().describe("The point number at the stretch's other end, the next numbered point along the same line, exactly as written; ? when it can't be read"),
        kind: z.enum(SKETCH_CLITCH_KINDS).describe("full: a whole S-shaped mark across the line, reaching both sides of it; half: half of the S, on one side of the line only, starting at the line; unsure when you can't tell which"),
        side: z.enum(SKETCH_CLITCH_SIDES).describe("Which side of its line the mark is on. For a half: inside (the side of the land being surveyed, the lot or lots as drawn) or outside (a road, a neighbour's land). For a whole S on a line drawn as two strokes (a wall): the stroke it's drawn on, inside (the stroke nearer the land being surveyed) or outside, or across when it crosses both strokes alike. unsure when you can't tell, or when both sides of the line, or neither, are the land being surveyed; none for a whole S on a single line"),
        along: z.enum(SKETCH_CLITCH_PLACES).describe("Where along the stretch it is drawn: near the first number, in the middle, or near the second"),
        certain: z.boolean().describe("True only when the mark is clearly drawn, and whether it's half or full, a half's side, and for a whole S on a wall drawn as two strokes which stroke it's on, are all clear"),
        place: z
          .object({ x: z.number(), y: z.number() })
          .describe("Where the middle of the mark is on the photo, in the same pixels as photoX and photoY are given. Approximate is fine: it's only so Farbaek can tell which drawn line it's on when a number at its end can't be read."),
      }),
    )
    .describe("Clitches: small S-shaped ownership marks drawn across a boundary line or a building's wall (a full one), or half of one on one side of a line (a half one). Empty when there are none."),
};

const text = (max: number) => z.string().max(max);
const pointLabel = text(32).pipe(z.string().min(1));

export const sketchLineSchema = z.object({
  id: z.string().regex(/^l\d{1,3}$/),
  file: text(200),
  points: z.array(pointLabel).min(2).max(DRAWING_LIMITS.pointsPerLine),
  label: text(120),
  style: z.enum(SKETCH_LINE_STYLES),
  closes: z.boolean(),
  certain: z.boolean(),
  /** How many of the merged reads drew it (stage 257, ADR 0265); absent on a single read and on reads from before it. */
  reads: z.number().int().min(1).max(9).optional(),
  /** Drawn on past its first or last number to an end with no number (stage 261, ADR 0269): a neighbour's wall carrying on. Absent: it stops. */
  runsOn: z.enum(["start", "end", "both"]).optional(),
});
export type SketchLine = z.infer<typeof sketchLineSchema>;

export const sketchSymbolSchema = z.object({
  id: z.string().regex(/^s\d{1,3}$/),
  file: text(200),
  kind: z.enum(SKETCH_SYMBOLS),
  label: text(120),
  at: text(32),
  /**
   * A symbol with no number at it, drawn where two shots of one mark are (a corner and the post beside it, stage 338): the points it may
   * be at, from where it's drawn. Never which one: that's asked.
   */
  near: z.array(pointLabel).max(4).optional(),
});
export type SketchSymbol = z.infer<typeof sketchSymbolSchema>;

export const sketchAreaSchema = z.object({ id: z.string().regex(/^a\d{1,3}$/), file: text(200), label: text(120).pipe(z.string().min(1)), around: z.array(pointLabel).max(DRAWING_LIMITS.pointsPerLine) });
export type SketchArea = z.infer<typeof sketchAreaSchema>;

/** A clitch as read (stage 333): each read's own, kept apart, so how many reads saw each kind and side can be said. Never applied by itself. */
export const sketchClitchSchema = z.object({
  id: z.string().regex(/^k\d{1,3}$/),
  file: text(200),
  from: pointLabel,
  to: pointLabel,
  kind: z.enum(SKETCH_CLITCH_KINDS),
  side: z.enum(SKETCH_CLITCH_SIDES),
  along: z.enum(SKETCH_CLITCH_PLACES),
  certain: z.boolean(),
  /** Which read gave it, when the photos were read more than once (review of stage 333): never the model's. Absent: one read. */
  read: z.number().int().min(1).max(9).optional(),
  /**
   * Where the mark is on the photo (stage 334), in its pixels as a reading's place: only to tell which drawn line it's on when a number at
   * its end can't be read, never a position on the ground. Absent on reads from before it.
   */
  place: z.object({ x: z.number().min(-1000).max(100_000), y: z.number().min(-1000).max(100_000) }).optional(),
});
export type SketchClitch = z.infer<typeof sketchClitchSchema>;

/** What was read of the sketch's drawing, kept with the plan's version beside the readings. */
export const sketchDrawingSchema = z.object({
  lines: z.array(sketchLineSchema).max(DRAWING_LIMITS.lines),
  symbols: z.array(sketchSymbolSchema).max(DRAWING_LIMITS.symbols),
  areas: z.array(sketchAreaSchema).max(DRAWING_LIMITS.areas),
  /** Clitches the reads saw (stage 333), absent on reads from before it and on reads that saw none. */
  clitches: z.array(sketchClitchSchema).max(DRAWING_LIMITS.clitches).optional(),
});
export type SketchDrawing = z.infer<typeof sketchDrawingSchema>;

export interface DrawingAnswer {
  /** `reads`: when the photos were read more than once and merged, how many of the reads drew the line (stage 257); never the model's. */
  lines: { image: number; points: string[]; label: string; style: string; closes: boolean; certain: boolean; reads?: number; runsOn?: string; places?: ({ x: number; y: number } | null)[] }[];
  symbols: { image: number; kind: string; label: string; at: string; place?: { x: number; y: number } | null; near?: string[] }[];
  areas: { image: number; label: string; around: string[] }[];
  /** `read`: which of the merged reads gave it (stage 333); never the model's. */
  clitches?: { image: number; from: string; to: string; kind: string; side: string; along: string; certain: boolean; read?: number; place?: { x: number; y: number } | null }[];
}

/**
 * The reader's drawing made safe to keep: an element on a photo that wasn't sent, of an unknown style or kind, with a point number
 * carrying invisible characters (which could make two numbers look alike), or a line with fewer than two numbers is dropped. Numbers
 * and labels are kept as written, only trimmed.
 */
export function acceptDrawing(answer: DrawingAnswer, files: readonly string[], clean: (s: string, max: number) => string, invisible: (s: string) => boolean): SketchDrawing {
  const onPhoto = (image: number) => Number.isInteger(image) && image >= 0 && image < files.length;
  const labels = (xs: readonly string[]) => xs.map((x) => clean(x, 32)).filter((x) => x && !invisible(x));
  const lines: SketchLine[] = [];
  for (const l of answer.lines) {
    if (lines.length >= DRAWING_LIMITS.lines || !onPhoto(l.image) || !(SKETCH_LINE_STYLES as readonly string[]).includes(l.style)) continue;
    if (l.points.some((p) => invisible(p))) continue;
    // A number left empty can't be skipped: joining its neighbours would draw a leg the sketch never drew.
    if (l.points.some((p) => !clean(p, 32))) continue;
    const pts = labels(l.points).slice(0, DRAWING_LIMITS.pointsPerLine);
    const label = clean(l.label, 120);
    if (pts.length < 2 || invisible(label)) continue;
    const reads = typeof l.reads === "number" && Number.isInteger(l.reads) && l.reads >= 1 && l.reads <= 9 ? { reads: l.reads } : {};
    // A closed outline has no ends to carry on past.
    const runsOn = !l.closes && (l.runsOn === "start" || l.runsOn === "end" || l.runsOn === "both") ? { runsOn: l.runsOn as "start" | "end" | "both" } : {};
    lines.push({ id: `l${lines.length + 1}`, file: files[l.image]!, points: pts, label, style: l.style as SketchLineStyle, closes: Boolean(l.closes), certain: Boolean(l.certain), ...reads, ...runsOn });
  }
  const symbols: SketchSymbol[] = [];
  for (const s of answer.symbols) {
    if (symbols.length >= DRAWING_LIMITS.symbols || !onPhoto(s.image) || !(SKETCH_SYMBOLS as readonly string[]).includes(s.kind)) continue;
    // A ? left over (no number written at it, and not settled by its place) is no number.
    const [label, read] = [clean(s.label, 120), clean(s.at, 32)];
    const at = [...read].every((c) => c === "?") ? "" : read;
    if (invisible(label) || invisible(at)) continue;
    const near = !at && Array.isArray(s.near) ? labels(s.near).slice(0, 4) : [];
    symbols.push({ id: `s${symbols.length + 1}`, file: files[s.image]!, kind: s.kind as SketchSymbolKind, label, at, ...(near.length >= 2 ? { near } : {}) });
  }
  const areas: SketchArea[] = [];
  for (const a of answer.areas) {
    if (areas.length >= DRAWING_LIMITS.areas || !onPhoto(a.image)) continue;
    const label = clean(a.label, 120);
    if (!label || invisible(label) || a.around.some((p) => invisible(p))) continue;
    // Corners with one left empty aren't a ring the sketch numbers: the area is kept without them, and asked about.
    const around = a.around.some((p) => !clean(p, 32)) ? [] : labels(a.around).slice(0, DRAWING_LIMITS.pointsPerLine);
    areas.push({ id: `a${areas.length + 1}`, file: files[a.image]!, label, around });
  }
  const clitches: SketchClitch[] = [];
  for (const c of answer.clitches ?? []) {
    if (clitches.length >= DRAWING_LIMITS.clitches || !onPhoto(c.image)) continue;
    if (!(SKETCH_CLITCH_KINDS as readonly string[]).includes(c.kind) || !(SKETCH_CLITCH_SIDES as readonly string[]).includes(c.side)) continue;
    const [from, to] = [clean(c.from, 32), clean(c.to, 32)];
    // Both ends unreadable is kept: its place on the photo may still say which line it's on (review of stage 334).
    if (!from || !to || invisible(from) || invisible(to) || (from === to && from !== "?")) continue;
    const along = (SKETCH_CLITCH_PLACES as readonly string[]).includes(c.along) ? (c.along as SketchClitch["along"]) : "middle";
    // A full one has no side; a half keeps the side read, or unsure.
    // A full one keeps the stroke it's drawn on when its line is drawn as two (a wall, stage 335); a half keeps its side, or unsure.
    const side = c.kind === "full" ? (c.side === "inside" || c.side === "outside" || c.side === "across" ? c.side : "none") : c.side === "none" || c.side === "across" ? "unsure" : c.side;
    const read = typeof c.read === "number" && Number.isInteger(c.read) && c.read >= 1 && c.read <= 9 ? { read: c.read } : {};
    const onPhotoAt = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= -1000 && v <= 100_000;
    const place = c.place && onPhotoAt(c.place.x) && onPhotoAt(c.place.y) ? { place: { x: c.place.x, y: c.place.y } } : {};
    clitches.push({ id: `k${clitches.length + 1}`, file: files[c.image]!, from, to, kind: c.kind as SketchClitch["kind"], side: side as SketchClitch["side"], along, certain: Boolean(c.certain), ...read, ...place });
  }
  return { lines, symbols, areas, ...(clitches.length > 0 ? { clitches } : {}) };
}
