/**
 * The symbol library (stage 346, ADR 0348): the symbols a surveyor places on a plan by hand, each drawn in millimetres of paper round its
 * insertion point, the same way on the screen, in the PDF and as a DXF block. Every entry says where its drawing comes from:
 * - official: drawn as the Survey Department draws it (DSR chapter XII §12.29, or chapter XXII annex 10);
 * - official code: the Department's code, written beside a dot, as printed plans write it (annex 10 draws no picture for these);
 * - surveyor: as a practising licensed surveyor's plans draw it (the owner's father, 2026-11-30, `abbreviations.md`);
 * - farbaek: no standard drawing was found, so it's Farbaek's own, and the library says so.
 * Read 2026-12-01 from survey.gov.lk/sdweb/pdf/surveydocuments/DSR_english/ (chapters XII and XXII).
 */
import { SINHALA_CODES } from "../sinhala-codes";

export const SYMBOL_CATEGORIES = ["control", "boundary", "utilities", "water", "access", "trees"] as const;
export type SymbolCategory = (typeof SYMBOL_CATEGORIES)[number];
export const CATEGORY_NAMES: Record<SymbolCategory, string> = {
  control: "Control and stations",
  boundary: "Boundary marks",
  utilities: "Utilities and fixtures",
  water: "Water and crossings",
  access: "Gates",
  trees: "Trees",
};

export type SourceStatus = "official" | "official-code" | "surveyor" | "farbaek";
export const SOURCE_WORDS: Record<SourceStatus, string> = {
  official: "Drawn as the Survey Department draws it",
  "official-code": "The Survey Department's code, written beside a dot as printed plans do",
  surveyor: "As a practising surveyor's plans draw it",
  farbaek: "Farbaek's own drawing: no standard drawing was found",
};

/** One stroke or shape of a symbol, in mm of paper, round its insertion point (0, 0), y down, upright. */
export type GlyphPart =
  | { kind: "path"; points: [number, number][]; closed?: boolean; fill?: "ink" | "paper"; dash?: number[]; noStroke?: boolean }
  | { kind: "circle"; cx: number; cy: number; r: number; fill?: "ink" | "paper" };

export interface LibrarySymbol {
  id: string;
  name: string;
  category: SymbolCategory;
  /** The code it stands for, as plans write it: what the Reference explains, and what the search finds. */
  code?: string;
  /** Its drawing: a mark (a small open circle with its words beside it), a dot alone, or parts. */
  draw: "mark" | "dot" | GlyphPart[];
  /** Half its width on paper at its usual size, mm: the room it takes, for labels to keep clear of and for picking it. */
  r: number;
  /** On a line it snaps to, its x axis turns along the line (a gate in a wall) or across it (a culvert on a drain). */
  turn?: "along" | "across";
  /** Only at a surveyed point: a boundary or control mark drawn where nothing was measured would be a false statement on a plan. */
  atPoint?: true;
  /** The words beside it at first: its code, its point's height, or fixed words. Absent: none. */
  words?: { from: "code" } | { from: "height"; lead?: string } | { text: string };
  /** How the Reference lists it: by its code, with its picture, or not at all (a word written on the plan, like "Well"). */
  legend: "code" | "picture" | "none";
  source: { status: SourceStatus; ref: string };
}

/** The small open circle a mark is drawn as, mm: as the plan draws a coded point (drawLoosePoints). */
export const MARK_R = 0.5;
/** A boundary stone's dot, mm, as the plan draws it at a corner. */
export const DOT_R = 0.55;

const square = (side: number): [number, number][] => {
  const h = side / 2;
  return [[-h, -h], [h, -h], [h, h], [-h, h]];
};
/** A quarter circle of radius r round (cx, cy), from angle a0 to a1 degrees (clockwise on paper, 0 is +x), as short chords. */
const arc = (cx: number, cy: number, r: number, a0: number, a1: number, steps = 8): [number, number][] =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const t = ((a0 + ((a1 - a0) * i) / steps) * Math.PI) / 180;
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)] as [number, number];
  });
/** A tree's crown: a circle with soft bumps, as maps draw one. */
const crown = (r: number): [number, number][] =>
  Array.from({ length: 48 }, (_, i) => {
    const t = (i / 48) * Math.PI * 2;
    const k = r + 0.16 * Math.abs(Math.sin(4 * t));
    return [k * Math.cos(t), k * Math.sin(t)] as [number, number];
  });

const A10 = (page: string, words: string) => ({ status: "official" as const, ref: `DSR chapter XXII, annex 10, p.${page}: ${words}` });
const CODE = (words: string) => ({ status: "official-code" as const, ref: `DSR chapter XXII, annex 10, layer POINT-FS: ${words}` });
const SURVEYOR = (words: string) => ({ status: "surveyor" as const, ref: `A practising licensed surveyor's Reference legends, 2026-11-30: ${words}` });

const mark = (id: string, code: string, name: string, category: SymbolCategory, source: LibrarySymbol["source"], atPoint = false): LibrarySymbol => ({
  id,
  name,
  category,
  code,
  draw: "mark",
  r: MARK_R,
  words: { from: "code" },
  legend: "code",
  source,
  ...(atPoint ? { atPoint: true as const } : {}),
});

/** The bench mark: a bar with three strokes fanning down from its middle, the height beside it (annex 10, p.30). */
const BENCH: GlyphPart[] = [
  { kind: "path", points: [[-2.5, 0], [2.5, 0]] },
  { kind: "path", points: [[0, 0], [-1.45, 2.5]] },
  { kind: "path", points: [[0, 0], [0, 2.9]] },
  { kind: "path", points: [[0, 0], [1.45, 2.5]] },
];

export const SYMBOL_LIBRARY: readonly LibrarySymbol[] = [
  // Control and stations: only at a surveyed point.
  {
    id: "trig-station",
    name: "Trig station",
    category: "control",
    draw: [{ kind: "path", points: [[0, -1.732], [1.5, 0.866], [-1.5, 0.866]], closed: true }],
    r: 1.8,
    atPoint: true,
    legend: "picture",
    source: { status: "official", ref: "DSR chapter XII §12.29: trig stations are triangles with 3.0 mm sides (red on field plans; printed here in ink)" },
  },
  { id: "bench-mark", name: "Bench mark", category: "control", draw: BENCH, r: 2.9, atPoint: true, words: { from: "height" }, legend: "picture", source: A10("30", "a bar with three strokes below, the height beside it") },
  {
    id: "fundamental-bench-mark",
    name: "Fundamental bench mark",
    category: "control",
    code: "FBM",
    draw: [...BENCH, { kind: "circle", cx: 0, cy: -0.9, r: 0.65, fill: "ink" }],
    r: 2.9,
    atPoint: true,
    words: { from: "height", lead: "FBM " },
    legend: "picture",
    source: A10("30", "the bench mark drawn with a dot above it, and FBM with its value. The annex doesn't say this drawing is the FBM's: check it with your practice"),
  },
  { id: "surface-monument", name: "Surface monument", category: "control", code: "SM", draw: [{ kind: "path", points: square(3), closed: true }, { kind: "circle", cx: 0, cy: 0, r: 0.45, fill: "ink" }], r: 2.2, atPoint: true, legend: "picture", source: A10("29", "a square with a dot at its centre") },
  {
    id: "geodetic-control-point",
    name: "Geodetic control point",
    category: "control",
    code: "GP",
    draw: [{ kind: "path", points: square(3), closed: true }, { kind: "path", points: [[-1.5, -1.5], [1.5, 1.5]] }, { kind: "path", points: [[1.5, -1.5], [-1.5, 1.5]] }],
    r: 2.2,
    atPoint: true,
    legend: "picture",
    source: A10("29", "a square with a cross from corner to corner"),
  },
  { id: "traverse-primary", name: "Primary traverse station", category: "control", draw: [{ kind: "path", points: square(2), closed: true }], r: 1.5, atPoint: true, legend: "picture", source: { status: "official", ref: "DSR chapter XII §12.29: primary traverse pickets are 2.0 mm squares (blue on field plans; printed here in ink)" } },
  { id: "traverse-secondary", name: "Secondary traverse station", category: "control", draw: [{ kind: "circle", cx: 0, cy: 0, r: 1 }], r: 1, atPoint: true, legend: "picture", source: { status: "official", ref: "DSR chapter XII §12.29: secondary traverse pickets are circles 2.0 mm across (blue on field plans; printed here in ink)" } },
  { id: "instrument-station", name: "Instrument station", category: "control", draw: [{ kind: "circle", cx: 0, cy: 0, r: 1 }, { kind: "circle", cx: 0, cy: 0, r: 0.25, fill: "ink" }], r: 1, atPoint: true, legend: "picture", source: SURVEYOR("a circle with a dot, the station's number and coordinates beside it, as his sketches draw it") },

  // Boundary marks: only at a surveyed point, a dot with its code.
  mark("landmark", "L", "Landmark", "boundary", CODE("L, landmark"), true),
  mark("rock-landmark", "RL", "Rock landmark", "boundary", CODE("RL, rock landmark"), true),
  mark("boundary-post", "BP", "Boundary post", "boundary", CODE("BP, boundary post"), true),
  mark("mark", "M", "Mark", "boundary", CODE("M, a mark on a cement floor, boundary wall or wall"), true),
  mark("stake", "St", "Stake", "boundary", CODE("St, stake; a wooden peg in the surveyor's answer"), true),
  mark("nail", "N", "Nail", "boundary", CODE("N, brass or iron nail"), true),
  mark("concrete-post", "CP", "Concrete post", "boundary", SURVEYOR("CP, a dot with CP beside it. The Department writes BP for a boundary post"), true),
  mark("iron-stake", "IR", "Iron stake", "boundary", SURVEYOR("IR, his iron stake, the same mark as the Department's iron rod. The Department's annex 10 IR is an iron rail"), true),
  { id: "boundary-stone", name: "Boundary stone", category: "boundary", code: "BS", draw: "dot", r: DOT_R, atPoint: true, legend: "none", source: SURVEYOR("a dot alone, with no code and nothing in the Reference") },
  mark("archaeology-stone", "AL", "Boundary stone, Archaeology Department", "boundary", CODE("AL"), true),
  mark("forest-stone", "FL", "Boundary stone, Forest Department", "boundary", CODE("FL"), true),
  mark("rda-stone", "RDM", "Boundary stone, Road Development Authority", "boundary", CODE("RDM"), true),

  // Utilities and fixtures: anywhere, a dot with its code.
  mark("electric-post", "EP", "Electric post", "utilities", CODE("EP, electric post")),
  mark("telephone-post", "TP", "Telephone post", "utilities", CODE("TP, telephone post")),
  mark("transformer", "TFP", "Transformer post", "utilities", CODE("TFP, transformer")),
  mark("manhole", "Mh", "Manhole", "utilities", CODE("Mh, manhole")),
  mark("stand-pipe", "SP", "Stand pipe", "utilities", CODE("SP, stand pipe")),
  mark("valve", "V", "Valve or vent pipe", "utilities", CODE("V, valve or vent pipe")),
  mark("water-tank", "WT", "Water tank", "utilities", A10("29", "WT, the abbreviation only")),
  mark("post-box", "PB", "Post box", "utilities", CODE("PB, post box")),
  mark("telephone-box", "TCB", "Telephone call box", "utilities", CODE("TCB, telephone call box")),
  mark("refuse-receptacle", "RR", "Refuse receptacle", "utilities", CODE("RR, refuse receptacle")),
  mark("kilometre-post", "kmP", "Kilometre post", "utilities", CODE("kmP, kilometre post")),

  // Water and crossings.
  { id: "well", name: "Well", category: "water", draw: [{ kind: "circle", cx: 0, cy: 0, r: 1.3 }], r: 1.3, words: { text: "Well" }, legend: "none", source: SURVEYOR("a circle with Well written beside it, as the plan draws a well now") },
  {
    id: "culvert",
    name: "Culvert",
    category: "water",
    draw: [
      { kind: "path", points: [[-0.9, -1.5], [0, -0.5], [0.9, -1.5]] },
      { kind: "path", points: [[-0.9, 1.5], [0, 0.5], [0.9, 1.5]] },
    ],
    r: 1.8,
    turn: "across",
    legend: "picture",
    source: A10("29", "two chevrons facing each other. The annex shows the bridge's and the culvert's drawings side by side; which is which is read from the order of the words"),
  },
  {
    id: "bridge",
    name: "Bridge",
    category: "water",
    draw: [
      { kind: "path", points: [[-3, -1.2], [-2.4, -0.6], [2.4, -0.6], [3, -1.2]] },
      { kind: "path", points: [[-3, 1.2], [-2.4, 0.6], [2.4, 0.6], [3, 1.2]] },
    ],
    r: 3.3,
    turn: "across",
    legend: "picture",
    source: A10("29", "two parallel lines with their ends flared. The annex shows the bridge's and the culvert's drawings side by side; which is which is read from the order of the words"),
  },

  // Gates: in a wall or fence, along it. The paper under the opening hides the line there.
  {
    id: "gate",
    name: "Gate",
    category: "access",
    draw: [
      { kind: "path", points: [[-1.5, -0.35], [1.5, -0.35], [1.5, 0.35], [-1.5, 0.35]], closed: true, fill: "paper", noStroke: true },
      { kind: "path", points: arc(-1.5, 0, 1.5, 0, -90) },
      { kind: "path", points: arc(1.5, 0, 1.5, 180, 270) },
      { kind: "path", points: [[-1.5, 0], [1.5, 0]], dash: [0.4, 0.3] },
    ],
    r: 2.2,
    turn: "along",
    legend: "picture",
    source: A10("29", "an opening in the line, a leaf turning up from each side, and a dashed line across it"),
  },
  {
    id: "gateway",
    name: "Gateway",
    category: "access",
    draw: [
      { kind: "path", points: [[-1.2, -0.35], [1.2, -0.35], [1.2, 0.35], [-1.2, 0.35]], closed: true, fill: "paper", noStroke: true },
      { kind: "circle", cx: 0, cy: 0, r: 0.4, fill: "ink" },
    ],
    r: 1.3,
    turn: "along",
    legend: "picture",
    source: A10("29", "an opening in the line with a dot in it"),
  },

  // Trees.
  mark("tree", "Tr", "Tree", "trees", CODE("Tr, tree")),
  { id: "tree-drawn", name: "Tree, drawn", category: "trees", draw: [{ kind: "path", points: crown(1.3), closed: true }, { kind: "circle", cx: 0, cy: 0, r: 0.15, fill: "ink" }], r: 1.5, legend: "picture", source: { status: "farbaek", ref: "No standard drawing found: the Department writes Tr. A crown with a dot for its trunk" } },
];

const BY_ID = new Map(SYMBOL_LIBRARY.map((s) => [s.id, s]));
export const librarySymbol = (id: string): LibrarySymbol | null => BY_ID.get(id) ?? null;

/** A symbol's Sinhala code, as the Department prints it beside the English one, when it has one: the search finds it by that too. */
export function sinhalaFor(s: LibrarySymbol): string | null {
  if (!s.code) return null;
  return SINHALA_CODES.find((c) => c.code === s.code)?.si ?? null;
}

/**
 * The symbols a search finds: by name, code (as written, any case), Sinhala code or category, each word of the search somewhere in
 * them. Empty finds every one, in the library's order.
 */
export function searchSymbols(query: string): LibrarySymbol[] {
  const words = query.normalize("NFC").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...SYMBOL_LIBRARY];
  return SYMBOL_LIBRARY.filter((s) => {
    const hay = [s.name, s.code ?? "", sinhalaFor(s) ?? "", CATEGORY_NAMES[s.category]].join(" ").normalize("NFC").toLowerCase();
    return words.every((w) => hay.includes(w));
  }).sort((a, b) => Number((b.code ?? "").toLowerCase() === words.join(" ")) - Number((a.code ?? "").toLowerCase() === words.join(" ")));
}

/** A symbol's parts as drawn, mm round its insertion point: a mark is its small circle, a dot its dot. */
export function glyphParts(s: LibrarySymbol): GlyphPart[] {
  if (s.draw === "mark") return [{ kind: "circle", cx: 0, cy: 0, r: MARK_R, fill: "paper" }];
  if (s.draw === "dot") return [{ kind: "circle", cx: 0, cy: 0, r: DOT_R, fill: "ink" }];
  return s.draw;
}

/** A symbol this version of Farbaek doesn't know, drawn as a small box so it isn't lost: its id is written beside it. */
export const UNKNOWN_PARTS: GlyphPart[] = [{ kind: "path", points: square(2), closed: true }];

/** The furthest any part reaches from the insertion point, mm: every entry's `r` must cover it (a test checks). */
export function reach(parts: readonly GlyphPart[]): number {
  let m = 0;
  for (const p of parts) {
    if (p.kind === "circle") m = Math.max(m, Math.hypot(p.cx, p.cy) + p.r);
    else for (const [x, y] of p.points) m = Math.max(m, Math.hypot(x, y));
  }
  return m;
}

/**
 * A symbol's parts placed on paper: turned `rotate` degrees clockwise about its insertion point, times `size`, at (x, y). Circles keep
 * their shape; paths turn point by point.
 */
export function placeParts(parts: readonly GlyphPart[], x: number, y: number, rotate: number, size: number): GlyphPart[] {
  const t = (rotate * Math.PI) / 180;
  const [c, s] = [Math.cos(t), Math.sin(t)];
  const at = (px: number, py: number): [number, number] => [x + (px * c - py * s) * size, y + (px * s + py * c) * size];
  return parts.map((p) =>
    p.kind === "circle" ? { ...p, ...{ cx: at(p.cx, p.cy)[0], cy: at(p.cx, p.cy)[1], r: p.r * size } } : { ...p, points: p.points.map(([px, py]) => at(px, py)), ...(p.dash ? { dash: p.dash.map((d) => d * size) } : {}) },
  );
}
