/**
 * The drawing document: what a surveyor decides about a plan, saved as an
 * append-only version (ADR 0198). It references imported points by id and
 * never holds a coordinate of its own, so editing the drawing can't change a
 * measurement (survey skill, rule 6).
 *
 * Schema 2 (stage 191, ADR 0203) holds several lots, roads, adjoining-land
 * labels, the code library and the structured title of a Sri Lankan plan.
 * Text comes from the surveyor or, marked in `provenance`, from the AI
 * reading the surveyor's own words or an old plan's photo (ADR 0202); a
 * marked item counts only once the surveyor has reviewed it. Schema 1
 * documents are upgraded when read (`parseSurveyDocument`).
 */
import { z } from "zod";
import { CONSTRUCTED_MAX, constructedPointSchema, recipeInputs, type ConstructedPoint } from "./construct";
import { ARCS_PER_LINE } from "./arcs";
import { sketchRecordSchema } from "./autosurvey/sketch";
import { codeEntrySchema, commonCodes, type CodeEntry } from "./codes";
import { CLITCHES_MAX, clitchSchema, onWell, type Clitch } from "./clitch";
import { GRAMMARS } from "./grammar";
import { letteringSchema } from "./lettering/style";
import { CLARITY, PAGE_PARTS, SOURCES_MAX, figuresRecordSchema } from "./oldplan/figures";
import { LINES_MAX, PLAN_AS, SETTLED, ownFactsSchema, readLineSchema } from "./oldplan/lines";

export const LAYER_IDS = [
  "BOUNDARY",
  "POINTS",
  "POINT_NUMBERS",
  "DIMENSIONS",
  "LOT_TEXT",
  "BOUNDARY_MARKS",
  "BUILDINGS",
  "WALLS",
  "FENCES",
  "DRAINS",
  "ROADS",
  "UTILITIES",
  "ADJOINING",
  "TEXT",
  "TITLE",
] as const;
export type LayerId = (typeof LAYER_IDS)[number];

/** What's written beside each field point (stage 344, ADR 0346): its number; its number and code; its number, height and code; or nothing. */
export const FIELD_POINT_LABELS = ["number", "number-code", "number-height-code", "none"] as const;
export type FieldPointLabel = (typeof FIELD_POINT_LABELS)[number];
/** Points hidden one by one, at most (stage 344): a plan's document is kept whole in each version, within 512 KB. */
export const FIELD_HIDDEN_MAX = 2000;

/** Layers a feature (a line or outline through points) can go on. */
export const FEATURE_LAYERS = ["BUILDINGS", "WALLS", "FENCES", "DRAINS", "ROADS", "UTILITIES"] as const satisfies readonly LayerId[];

const text = (max: number) => z.string().max(max).transform((s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ""));
const pointRef = z.string().uuid();
const entityId = z.string().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/);

/** ISO 216 A sizes, mm. A1 (stage 352) is printed only when chosen: automatic paper stops at A2. */
export const PAPER_SIZES = { A4: [210, 297], A3: [297, 420], A2: [420, 594], A1: [594, 841] } as const;
export type PaperSize = keyof typeof PAPER_SIZES;

/** Symbols placed on one plan, at most (stage 346): a plan's document is kept whole in each version, within 512 KB. */
export const PLACED_SYMBOLS_MAX = 500;
/** How large a placed symbol may be drawn, times the library's size on paper. */
export const PLACED_SIZE_MIN = 0.5;
export const PLACED_SIZE_MAX = 3;
/** The same limit on grid coordinates as a surveyed point's (v93). */
const GRID_LIMIT = 100_000_000;

/**
 * A symbol placed on the plan (stage 346, ADR 0348): where it stands (a surveyed point, or grid metres), its turn in degrees clockwise
 * from grid north (the sheet is drawn north-up, so it's the turn on paper too), its size times the library's, the words beside it.
 */
export const placedSymbolSchema = z.strictObject({
  id: entityId,
  /** The library's id for it (symbols/library.ts). One this version doesn't know is drawn as a box with its id, and said. */
  symbol: z.string().min(1).max(40).regex(/^[a-z0-9-]+$/),
  at: z.union([z.strictObject({ point: pointRef }), z.strictObject({ e: z.number().gt(-GRID_LIMIT).lt(GRID_LIMIT), n: z.number().gt(-GRID_LIMIT).lt(GRID_LIMIT) })]),
  rotate: z.number().min(-360).max(360),
  size: z.number().min(PLACED_SIZE_MIN).max(PLACED_SIZE_MAX),
  words: text(24).optional(),
  hidden: z.boolean().optional(),
});
export type PlacedSymbol = z.infer<typeof placedSymbolSchema>;

/** Standard drawing scales offered, as the denominator of 1:N. */
export const STANDARD_SCALES = [100, 200, 250, 500, 1000, 1250, 2000, 2500, 4000, 5000, 10000] as const;

export const featureSchema = z.object({
  id: entityId,
  layer: z.enum(FEATURE_LAYERS),
  /** The code it carries, such as "MW", or empty. */
  code: text(12),
  /** Closed outline (a building) or open line (a wall, a drain). */
  closed: z.boolean(),
  points: z.array(pointRef).min(2).max(500),
  /**
   * Drawn dashed whatever its code says (stage 254, ADR 0262): a line the sketch draws dashed, such as a roof's edge or a proposed line.
   * Absent unless set, so earlier approvals stand.
   */
  dashed: z.boolean().optional(),
  /**
   * Drawn on past its first or last point, as a neighbour's wall carrying on past the land's corner is drawn (stage 261, ADR 0269): a short
   * stub on paper, never a surveyed length. Absent unless set.
   */
  runsOn: z.enum(["start", "end", "both"]).optional(),
  /**
   * A second line drawn parallel to it, `m` metres to its left or right looking along its points (stage 335, ADR 0338): as a practising
   * surveyor draws the reservation strip on each side of a road ("Res. for Drain"): the line of its posts as surveyed, and the strip's edge
   * on the road's side. The two lines are the strip, never the road. Presentation only: nothing is measured from it. Absent unless set, so earlier approvals stand.
   */
  double: z.strictObject({ side: z.enum(["left", "right"]), m: z.number().min(0.01).max(5) }).optional(),
  /** Runs of its points drawn as a circular curve (arcs.ts, ADR 0247), by index in `points`; absent when it has none. */
  arcs: z.array(z.object({ from: z.number().int().min(0).max(499), to: z.number().int().min(0).max(499) })).min(1).max(ARCS_PER_LINE).optional(),
});
export type DrawingFeature = z.infer<typeof featureSchema>;

/** A lot: its label as written on the plan ("B" with a raised "1"), its corners in order, and a note such as "Res. for Access, 10ft. wide". */
export const lotSchema = z.object({
  id: entityId,
  /** Up to 40 characters, as written; empty until the surveyor gives one (the checks stop the export until then). */
  label: text(40),
  /** The raised part of the label (B¹, 4ᴬ), or empty. */
  sup: text(6),
  points: z.array(pointRef).max(500),
  note: text(80),
  /**
   * Runs of its corners that are a circular curve (lotcurves.ts, stage 269, ADR 0276), by index in `points`: from the curve's start
   * through points on it to its end. `to` counts on past the last corner when the curve runs through the first (index k is corner
   * k mod the corners' count). Its area includes the curves.
   * Absent when it has none, so earlier plans and approvals are unchanged.
   */
  arcs: z.array(z.object({ from: z.number().int().min(0).max(499), to: z.number().int().min(0).max(998) })).min(1).max(ARCS_PER_LINE).optional(),
});
export type Lot = z.infer<typeof lotSchema>;

/** A road drawn from its two surveyed edges. The width written beside the name is computed from the edges, never typed. */
export const roadSchema = z.object({
  id: entityId,
  name: text(80),
  edgeA: z.array(pointRef).min(2).max(200),
  edgeB: z.array(pointRef).max(200),
  /** How the computed width is written: in feet as on most Sri Lankan plans, in metres, or not at all. */
  width: z.enum(["feet", "metres", "none"]),
  /** Direction texts at the road's ends, such as "To Houses". */
  start: text(60),
  end: text(60),
});
export type Road = z.infer<typeof roadSchema>;

/** A label for adjoining land, outside one leg of a lot, with an arrow to it. */
export const adjoiningSchema = z.object({
  id: entityId,
  text: text(200).pipe(z.string().min(1)),
  lot: entityId,
  /** The leg it lies beside, by its two corners (either way round), so changing the lot's other corners never moves it to another side. */
  from: pointRef,
  to: pointRef,
});
export type Adjoining = z.infer<typeof adjoiningSchema>;

/** Where the leg between two corners sits in a lot's ring (leg i runs from corner i to corner i + 1), either way round, or -1 when the lot has no such leg. */
export function legIndex(lot: Pick<Lot, "points">, from: string, to: string): number {
  const n = lot.points.length;
  if (n < 2) return -1;
  return lot.points.findIndex((id, k) => (id === from && lot.points[(k + 1) % n] === to) || (id === to && lot.points[(k + 1) % n] === from));
}

/** Where a detail is on an old plan, by its north arrow (stage 350): one of eight ways round the land, inside it, or unsure. */
export const DETAIL_SIDES = ["north", "north_east", "east", "south_east", "south", "south_west", "west", "north_west", "inside", "unsure"] as const;
export type DetailSide = (typeof DETAIL_SIDES)[number];

export const OPERATIONS = ["resurvey", "subdivision", "amalgamation", "custom"] as const;
export type Operation = (typeof OPERATIONS)[number];

export const previousPlanSchema = z.object({
  number: text(40),
  date: text(20),
  by: text(80),
  byDesignation: text(60),
  /** The same surveyor's own earlier plan: written "my Plan No. …", without "made by". */
  mine: z.boolean(),
  /** Where it was filed of record, such as a court and case number. */
  filing: text(160),
});
export type PreviousPlan = z.infer<typeof previousPlanSchema>;

export const sheetFieldsSchema = z.object({
  planNumber: text(40),
  /** The date the surveyor signs under, as typed or yyyy-mm-dd. */
  planDate: text(20),
  /** "called …" */
  landName: text(120),
  /** "alias …", several separated by " and " as the surveyor writes them. */
  alias: text(160),
  /** "(Now called & known as …)" */
  nowKnownAs: text(120),
  operation: z.enum(OPERATIONS),
  /** The lot or lots the operation acts on: "B" for a sub division of lot B, "3 & 5" for an amalgamation. */
  parentLots: text(60),
  previousPlan: previousPlanSchema,
  /** For plans the standard sentence can't express: the surveyor's own wording after "being". */
  customClause: text(800),
  village: text(60),
  pattu: text(60),
  korale: text(60),
  gnDivision: text(60),
  dsDivision: text(60),
  district: text(60),
  province: text(60),
  /** Earlier plans in the surveyor's own words, for the panel layout. */
  previousPlans: text(400),
  boundaries: z.object({ north: text(200), east: text(200), south: text(200), west: text(200) }),
  /** The extent stated on a deed or earlier plan, kept apart from the computed area (rule 5). */
  statedExtent: text(80),
  surveyDate: text(20),
  partitionDate: text(20),
  /** How the boundaries were found, printed bottom left. */
  statement: text(200),
  remarks: text(600),
  /** A lot id to draw this sheet as an extract of that one lot, or empty. */
  extractOf: text(40),
});
export type SheetFields = z.infer<typeof sheetFieldsSchema>;

export const TEMPLATES = ["classic", "panel"] as const;
export type TemplateId = (typeof TEMPLATES)[number];

export const settingsSchema = z.object({
  /** classic: the Sri Lankan layout seen on practising surveyors' plans; panel: the stage 190 layout with a side panel. */
  template: z.enum(TEMPLATES),
  /** "auto" picks the smallest of A4, A3 and A2 the drawing fits at the scale; A1 only when chosen (stage 352). */
  paper: z.enum(["auto", "A4", "A3", "A2", "A1"]),
  orientation: z.enum(["landscape", "portrait"]),
  /** The chosen scale denominator, or null to use the suggested one. */
  scale: z.number().int().min(50).max(100_000).nullable(),
  perchDecimals: z.number().int().min(0).max(4),
  secondDecimals: z.number().int().min(0).max(2),
  distanceDecimals: z.number().int().min(2).max(4),
  /** Overleaf boundaries schedule: legs, coordinates and areas. */
  overleaf: z.boolean(),
  /** UDA regulation 9's 75 mm × 50 mm development permit box on the front page (docs/survey/STANDARDS_RESEARCH.md). */
  permitBox: z.boolean(),
  /** Slanted CAD lettering, as on hand-drafted and CAD plans alike. */
  slant: z.boolean(),
  /** Bearings and distances beside each leg on the face. The classic layout keeps them overleaf. */
  faceDimensions: z.boolean(),
  /**
   * With bearings and distances on the face and the schedule overleaf: a leg whose label can't be placed clear of the others is left
   * to the schedule, and the face says which (stage 240, ADR 0248). Absent unless chosen.
   */
  crowdedLegsToSchedule: z.literal(true).optional(),
  /**
   * The classic layout's extent line gives the extent in the deed (the stated extent), as many Sri Lankan resurvey plans do; the extent
   * computed from the survey stays in the boundaries schedule and the checks (stage 244, ADR 0252). The surveyor's choice, absent unless
   * chosen.
   */
  deedExtentOnFace: z.literal(true).optional(),
  /**
   * The classic layout's signature block gives the surveyor's registration under their title, when their details have one (stage 352,
   * ADR 0354). The panel layout always gives it. The surveyor's choice, absent unless chosen: the printed plans it was checked against
   * don't carry it.
   */
  registrationOnSheet: z.literal(true).optional(),
  /**
   * The title sentence writes "depicted in Plan No." before the earlier plan, as some of a practice's plans do; without it, "in Plan
   * No.", as the printed plan the sentence was checked against on production (ADR 0355). The block-out plan's own clause follows it.
   * The surveyor's choice, absent unless chosen.
   */
  depictedIn: z.literal(true).optional(),
  /**
   * The lot's corners drawn without their small circles, as some surveyors draw them (stage 259, ADR 0267). The surveyor's choice, absent
   * unless chosen, so earlier plans and approvals are unchanged.
   */
  noCornerCircles: z.literal(true).optional(),
  /**
   * The lots' letters left off the drawing, as on a plan of one lot its title names (stage 259). The title still names each lot, and the
   * checks still need each one's letter. Absent unless chosen.
   */
  noLotLetters: z.literal(true).optional(),
  /**
   * A wall's code lettered small, with an S-shaped tick across the wall beside it, as on practising surveyors' plans (stage 261, ADR 0269).
   * The surveyor's choice, absent unless chosen.
   */
  wallTicks: z.literal(true).optional(),
  /** The lots' boundaries drawn at the weight of the other lines, as some surveyors draw them (stage 261). Absent unless chosen. */
  thinBoundary: z.literal(true).optional(),
  /**
   * The drawing's line thickness, mm, on paper (stage 304, ADR 0310): every line of the drawing (lots, walls, roads, dimensions, marks) is
   * drawn at it; the frame keeps its own. A new plan starts at 0.13 mm, as a practising surveyor asked, or at the surveyor's own from their
   * last plan. Absent on plans made before it, which keep the template's weights.
   */
  lineMm: z.number().min(0.05).max(1).optional(),
  /** The lots' boundaries at their own thickness, mm, with `lineMm` (stage 304). Absent: as the other lines. */
  boundaryMm: z.number().min(0.05).max(1).optional(),
  /**
   * The size of the drawing's lettering, as a share of the sheet template's (stage 359, ADR 0363): lot names and extents, bearings and
   * distances, point numbers, names beside the land, road names and the words the surveyor placed. The title, the schedule and the frame
   * keep the template's sizes. Absent: the template's own size, as every plan made before has.
   */
  textScale: z.number().min(0.7).max(1.6).optional(),
  /**
   * A drawing that doesn't fit one sheet at the scale chosen is drawn over several sheets at that scale, with match lines and a key
   * to the sheets (stage 268, ADR 0275). Only with a scale chosen; absent unless chosen.
   */
  severalSheets: z.literal(true).optional(),
});
export type DrawingSettings = z.infer<typeof settingsSchema>;

/**
 * ai_brief and ai_photo: read by the AI from the surveyor's words or a photo. engine: suggested by tested code and accepted by the
 * surveyor. auto: drawn by tested code from the field data on import (an inference, such as which marks make the lot), waiting for the
 * surveyor's check like an AI item. ai_assist: made by the drafting assistant from the surveyor's spoken or typed instruction and
 * applied by them after seeing it (stage 195), so it counts as checked.
 */
export const PROVENANCE_SOURCES = ["ai_brief", "ai_photo", "engine", "auto", "ai_assist"] as const;
export type ProvenanceSource = (typeof PROVENANCE_SOURCES)[number];

export const READ_SOURCES_MAX = SOURCES_MAX;
export const READ_TRACE_MAX = 200;
export const READ_SOURCE_KINDS = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
/** A scan an old plan or deed was read from (stage 360). The name is the surveyor's file name; the hash is of the bytes read. */
export const readSourceSchema = z.strictObject({
  name: text(200).pipe(z.string().min(1)),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  kind: z.enum(READ_SOURCE_KINDS),
  pages: z.number().int().min(1).max(60),
});
export type ReadSource = z.infer<typeof readSourceSchema>;
/** Where one detail was read: which source, which page, which part of the page, how clearly, and its words as printed. */
export const readTraceSchema = z.strictObject({
  file: z.number().int().min(1).max(READ_SOURCES_MAX),
  page: z.number().int().min(1).max(60),
  part: z.enum(PAGE_PARTS),
  clear: z.enum(CLARITY),
  words: text(300),
});
export type ReadTrace = z.infer<typeof readTraceSchema>;

/** Who filled an item, when it wasn't the surveyor, and whether they've reviewed it. Keys name the item: "lot:<id>", "road:<id>", "adjoining:<id>", "feature:<id>", "sheet.<field>". */
export const provenanceSchema = z.record(z.string().min(1).max(80), z.object({ source: z.enum(PROVENANCE_SOURCES), reviewed: z.boolean() }));
export type Provenance = z.infer<typeof provenanceSchema>;

/** The planning rules the plan's lots are checked against (rules.ts, ADR 0207). The surveyor's own minimums carry their source in their words. */
export const planRulesSchema = z.discriminatedUnion("id", [
  z.object({ id: z.literal("uda-2020") }),
  z.object({ id: z.literal("own"), areaM2: z.number().min(0).max(10_000_000), frontageM: z.number().min(0).max(10_000), depthM: z.number().min(0).max(10_000), source: text(200) }),
]);

export const surveyDocumentSchema = z.object({
  schema: z.literal(2),
  lots: z.array(lotSchema).max(60),
  roads: z.array(roadSchema).max(20),
  adjoining: z.array(adjoiningSchema).max(80),
  features: z.array(featureSchema).max(300),
  /** Notes printed as "Note:- …" under the legend. */
  notes: z.array(text(300).pipe(z.string().min(1))).max(10),
  codes: z.array(codeEntrySchema).max(80),
  /**
   * Presentation only: label nudges on paper, millimetres, by entity id, and which of the label's places the nudge was measured from
   * (ADR 0242), so the label stays where it was dragged however the others are placed. Older nudges have no place.
   */
  labelOffsets: z.record(z.string().max(80), z.object({ dx: z.number().min(-200).max(200), dy: z.number().min(-200).max(200), slot: z.number().int().min(0).max(999).optional() })),
  layers: z.record(z.enum(LAYER_IDS), z.object({ visible: z.boolean(), locked: z.boolean() })),
  sheet: sheetFieldsSchema,
  settings: settingsSchema,
  provenance: provenanceSchema,
  /** Near misses the surveyor answered "keep as surveyed" (keys from `nearKey` in lots.ts). Part of the version, so the approval covers the answer. */
  kept: z.array(z.string().min(1).max(120)).max(200).default([]),
  /** The planning rules the lots are checked against, or null. Left out of the approval hash while null, so earlier approvals stand. */
  rules: planRulesSchema.nullable().default(null),
  /**
   * What was read from the surveyor's field sketches (autosurvey/sketch.ts, ADR 0234), or null. Since stage 241 (ADR 0249) its drawing
   * proposes which surveyed points join and what they are, for the surveyor to confirm; positions never come from it.
   */
  sketch: sketchRecordSchema.nullable().default(null),
  /**
   * The office profile the plan was started from, and its version (stage 270, ADR 0277): what the surveyor's corrections on it are
   * learned against. Absent for a plan started without one, so earlier plans and approvals are unchanged.
   */
  fromProfile: z.object({ id: z.string().uuid(), version: z.number().int().min(1) }).optional(),
  /**
   * Symbols drawn at surveyed points whose own codes don't say what they are, such as a well the sketch shows at a point (stage 241).
   * The point is unchanged: only how it's drawn. Absent until one is added, so earlier approvals stand.
   */
  symbols: z.array(z.object({ id: entityId, code: text(12).pipe(z.string().min(1)), point: pointRef })).max(200).optional(),
  /**
   * The surveyor's own sketch habits (stage 298, ADR 0304): on their sketches, a line drawn double, or with x marks, with nothing written
   * along it, is this code; or a small box at a point with nothing written at it is this post (stage 330, ADR 0333). Set only by the surveyor's press, never by Farbaek or a model; carried to their next plans. Absent until the
   * first, so earlier approvals stand.
   */
  sketchHabits: z.array(z.object({ style: z.enum(["double", "crossed", "hatched", "box"]), code: text(12).pipe(z.string().min(1)) })).max(4).optional(),
  /**
   * When the surveyor last said or forgot a sketch habit (stage 298), carried with them: the newest decision is the one a new plan starts
   * from, whichever plan was saved last.
   */
  sketchHabitsSaidAt: z.iso.datetime().optional(),
  /**
   * Words the surveyor writes on the plan (stage 255, ADR 0263): beside a surveyed point, or along the line from it to another, such as
   * "Gate" or "Proposed Drain". Presentation only: nothing is measured from them. Absent until the first, so earlier approvals stand.
   */
  texts: z
    .array(
      z.object({
        id: entityId,
        text: text(80).pipe(z.string().trim().min(1)),
        at: pointRef,
        along: pointRef.optional(),
        /** Drawn this many times the usual size, and turned to this angle on paper, degrees (stage 265, ADR 0273): absent unless set. */
        size: z.number().min(0.5).max(3).optional(),
        turn: z.number().min(-180).max(180).optional(),
      }),
    )
    .max(100)
    .optional(),
  /**
   * Dimension lines the surveyor adds between two surveyed points (stage 265, ADR 0273): drawn beside the line between them, `offset`
   * millimetres of paper to its left looking from `from` to `to` (negative: its right), with the distance worked out from the
   * coordinates, never typed. Absent until the first, so earlier approvals stand.
   */
  dimensions: z.array(z.object({ id: entityId, from: pointRef, to: pointRef, offset: z.number().min(-40).max(40) })).max(100).optional(),
  /**
   * Clitches, the ownership marks drawn across a boundary (stage 332, ADR 0335, clitch.ts): a half on the side whose land the boundary
   * is, a full across it for both lands together, and a full on a building's side or a well. Only the surveyor sets one, and only the
   * surveyor changes its kind or side. Absent until the first, so earlier approvals stand.
   */
  clitches: z
    .array(clitchSchema)
    .max(CLITCHES_MAX)
    .refine((list) => new Set(list.map((c) => c.id)).size === list.length, "Each clitch has its own id.")
    .refine((list) => list.every((c) => onWell(c) || c.from !== c.to), "A clitch stands on a line between two different points.")
    .optional(),
  /**
   * Reservation strips along lots' sides (stage 336, ADR 0339), such as "Res. for Drain" beside a road: the lot runs to the strip's outer
   * edge, `m` metres outside its side through the surveyed posts (`from`, `to`), the width given by the surveyor from the old plan or the
   * deed (`source`). The lot's two corners there are `corners`, worked out (constructed, kind strip) and in its ring in place of the posts;
   * the posts' line is drawn as the strip's inner edge. Absent until the first, so earlier approvals stand.
   */
  strips: z
    .array(
      z.strictObject({
        id: entityId,
        lot: entityId,
        from: pointRef,
        to: pointRef,
        corners: z.tuple([pointRef, pointRef]),
        m: z.number().min(0.01).max(20),
        label: text(40),
        source: text(120),
      }),
    )
    .max(40)
    .optional(),
  /**
   * Corners a sketch draws square that nobody surveyed (stage 262, ADR 0270), as recipes from surveyed points (construct.ts), never
   * coordinates; and the points the surveyor drew by hand while editing the plan (stage 365, ADR 0373), each with the place they gave it.
   * Absent until the first, so earlier approvals stand.
   */
  constructed: z
    .array(constructedPointSchema)
    .max(CONSTRUCTED_MAX)
    .refine((list) => new Set(list.map((c) => c.id)).size === list.length, "Each constructed corner has its own id.")
    .refine((list) => {
      const names = list.flatMap((c) => (c.kind === "square" ? [] : [c.name.toLowerCase()]));
      return new Set(names).size === names.length;
    }, "Each point worked out by hand has its own name.")
    .optional(),
  /**
   * The field points drawn for checking (stage 344, ADR 0346): every surveyed point with a small X and what `label` asks for beside it,
   * as a CAD drawing shows its points, while `shown`; only those the plan doesn't use with `only`; never those `hidden` one by one. Only
   * what's drawn: a point, a line or a measurement never changes, and the field data keeps every point. What's shown prints, until the
   * surveyor hides them for the final plan. Absent on plans made before it, which draw none, so earlier plans and approvals are unchanged.
   */
  fieldPoints: z
    .strictObject({
      shown: z.boolean(),
      label: z.enum(FIELD_POINT_LABELS),
      only: z.literal("unused").optional(),
      hidden: z
        .array(pointRef)
        .max(FIELD_HIDDEN_MAX)
        .refine((l) => new Set(l).size === l.length, "Each hidden point once."),
    })
    .optional(),
  /**
   * The plan's lettering (stage 371, ADR 0379): how each kind of words looks, what is different about single pieces, and words put on the
   * paper by hand. Presentation only: no figure, code or place is kept here, and none is changed by it. Absent until the surveyor sets
   * a style, so earlier plans and approvals are composed exactly as they were.
   */
  lettering: letteringSchema.optional(),
  /**
   * Symbols the surveyor places on the plan from the symbol library (stage 346, ADR 0348): at a surveyed point, which they follow, or at
   * grid coordinates; turned, sized on paper, with words beside them, each hidden or shown, and all of them shown or not. What's drawn
   * only: a point, a line or a measurement never changes, and a symbol never moves the plan's extent. A new kind of symbol takes a row in
   * the Reference, as a new code does, which takes its room from the drawing. Absent until the first, so earlier plans and approvals are
   * unchanged.
   */
  placedSymbols: z
    .strictObject({
      shown: z.boolean(),
      items: z
        .array(placedSymbolSchema)
        .max(PLACED_SYMBOLS_MAX)
        .refine((l) => new Set(l.map((s) => s.id)).size === l.length, "Each placed symbol has its own id."),
    })
    .optional(),
  /**
   * What an old plan or deed shows that Farbaek can't put on the plan itself (stage 350, ADR 0352): a gate, a well or a building where it
   * stands isn't measured, so each waits for the surveyor to place it; and the old plan's Reference, kept to look at. Absent until
   * a read finds any, so earlier plans and approvals are unchanged. What a read could place is on the plan, waiting for confirmation.
   */
  detailsRead: z
    .strictObject({
      at: text(40),
      toPlace: z.array(z.strictObject({ kind: z.enum(["gate", "well", "building", "note"]), text: text(120).pipe(z.string().min(1)), side: z.enum(DETAIL_SIDES) })).max(20),
      legend: z.array(z.strictObject({ code: text(12).pipe(z.string().min(1)), meaning: text(60) })).max(40),
      /**
       * The scans a read was made from (stage 360, ADR 0367): each by its name, the SHA-256 of the bytes that were read, its kind and
       * pages. Whether a copy is kept with the project is the database's to say, never this list's. A detail's `file` counts into this list, 1 first.
       */
      sources: z.array(readSourceSchema).max(READ_SOURCES_MAX).optional(),
      /** Where each detail a read filled was read, by its provenance key: the source, the page, the part of the page, and the words as printed. */
      trace: z
        .record(z.string().min(1).max(80), readTraceSchema)
        .refine((t) => Object.keys(t).length <= READ_TRACE_MAX, "Too many traced details.")
        .optional(),
      /** The old plan's printed bearings, distances and extents (ADR 0365): a record of what it prints, never the survey's own measurements. */
      figures: figuresRecordSchema.optional(),
      /**
       * Everything the old plan writes, line by line as printed (stage 361, ADR 0368): what the comparison of the new plan with the
       * old one is counted from. Words only: the figures are in `figures`. `cut` says a read had more writing than it listed.
       */
      inventory: z
        .array(readLineSchema)
        .max(LINES_MAX)
        .refine((l) => new Set(l.map((x) => x.id)).size === l.length, "Each line has its own id.")
        .optional(),
      cut: z.literal(true).optional(),
      /** The old plan's own number, dates, surveyor, lot and scale as printed, and the earlier plan its title cites. */
      own: ownFactsSchema.optional(),
      /** What the new plan is beside the old one (ADR 0369): the same plan made again, or, when absent or resurvey, a new survey that cites it. */
      as: z.enum(PLAN_AS).optional(),
      /** The surveyor's own word on a line, by its id: the plan has it right as it stands, or it is left off the new plan. */
      settled: z
        .record(z.string().regex(/^t[1-9]\d{0,3}$/), z.enum(SETTLED))
        .refine((s) => Object.keys(s).length <= LINES_MAX, "Too many settled lines.")
        .optional(),
      /** What a line said right was set beside when it was said (transfer.ts): a short mark of the plan's words then. Changed since, the word no longer stands. */
      stood: z
        .record(z.string().regex(/^t[1-9]\d{0,3}$/), z.string().regex(/^[0-9a-f]{8}$/))
        .refine((s) => Object.keys(s).length <= LINES_MAX, "Too many settled lines.")
        .optional(),
      /** The scans, by their hash, that were read while the list of their writing couldn't be made, and not listed since: the new plan isn't checked against them. */
      unlisted: z
        .array(z.string().regex(/^[0-9a-f]{64}$/))
        .min(1)
        .max(READ_SOURCES_MAX)
        .optional(),
      /** The surveyor's own word that they compared with the paper what no list holds. */
      byHand: z.literal(true).optional(),
      /** Scans whose import was taken back (stage 366, take-back.ts): by name and when, so the plan says it was read from them once. */
      takenBack: z.array(z.strictObject({ sha256: z.string().regex(/^[0-9a-f]{64}$/), name: text(200), at: text(40) })).min(1).max(READ_SOURCES_MAX).optional(),
    })
    .optional(),
  /** How the crew writes line codes (grammar.ts, ADR 0243). Left out of the approval hash while Farbaek's, so earlier approvals stand. */
  grammar: z.enum(GRAMMARS).default("farbaek"),
  /** Which member's surveyor profile fills the surveyor block. */
  surveyorUserId: z.string().uuid().nullable(),
});
export type SurveyDocument = z.infer<typeof surveyDocumentSchema>;

export const DEFAULT_STATEMENT = "The boundaries were surveyed as pointed out by the land owner";

export function emptySheetFields(): SheetFields {
  return {
    planNumber: "",
    planDate: "",
    landName: "",
    alias: "",
    nowKnownAs: "",
    operation: "resurvey",
    parentLots: "",
    previousPlan: { number: "", date: "", by: "", byDesignation: "Licensed Surveyor", mine: false, filing: "" },
    customClause: "",
    village: "",
    pattu: "",
    korale: "",
    gnDivision: "",
    dsDivision: "",
    district: "",
    province: "",
    previousPlans: "",
    boundaries: { north: "", east: "", south: "", west: "" },
    statedExtent: "",
    surveyDate: "",
    partitionDate: "",
    statement: DEFAULT_STATEMENT,
    remarks: "",
    extractOf: "",
  };
}

export function defaultLayers(): SurveyDocument["layers"] {
  return Object.fromEntries(LAYER_IDS.map((id) => [id, { visible: true, locked: false }])) as SurveyDocument["layers"];
}

export function defaultSettings(): DrawingSettings {
  return { template: "classic", paper: "auto", orientation: "portrait", scale: null, perchDecimals: 2, secondDecimals: 0, distanceDecimals: 2, overleaf: true, permitBox: false, slant: true, faceDimensions: false };
}

/** A new plan's line thickness, mm (stage 304): as a practising Sri Lankan surveyor draws, every line at 0.13 mm. */
export const NEW_PLAN_LINE_MM = 0.13;

/** A new plan's field points (stage 344): shown, each with its number, none hidden. */
export const newFieldPoints = (): NonNullable<SurveyDocument["fieldPoints"]> => ({ shown: true, label: "number", hidden: [] });

/**
 * A new plan's first document (stage 344): as `emptyDocument`, with every surveyed point drawn for checking. Only a plan made from now on
 * starts so: `emptyDocument` stays as it was, for the Sample, a version that can't be read, and every test.
 */
export function newPlanDocument(): SurveyDocument {
  return { ...emptyDocument(), fieldPoints: newFieldPoints() };
}

/** A new project's first document: no lots yet, the common codes, the classic layout, lines at 0.13 mm. */
export function emptyDocument(): SurveyDocument {
  return {
    schema: 2,
    lots: [],
    roads: [],
    adjoining: [],
    features: [],
    notes: [],
    codes: commonCodes(),
    labelOffsets: {},
    layers: defaultLayers(),
    sheet: emptySheetFields(),
    settings: { ...defaultSettings(), lineMm: NEW_PLAN_LINE_MM },
    provenance: {},
    kept: [],
    rules: null,
    sketch: null,
    grammar: "farbaek",
    surveyorUserId: null,
  };
}

/**
 * Every surveyed point a document uses, by id: a line's constructed corners (ADR 0270) count as the surveyed points they're worked out
 * from, so the approval covers those. Anything else naming a constructed corner (a lot, a road) names a point that isn't surveyed, and
 * is refused like any unknown point. A point drawn by hand (stage 365, ADR 0373) may be used anywhere and stands on no surveyed point: the
 * approval covers it whole, since its place is in the document itself.
 */
export function usedPointIds(doc: SurveyDocument): Set<string> {
  // The first recipe for an id, as the plan's build takes it (a document never holds two: the schema refuses them).
  const made = new Map<string, NonNullable<SurveyDocument["constructed"]>[number]>();
  for (const c of doc.constructed ?? []) if (!made.has(c.id)) made.set(c.id, c);
  const byHand = (id: string) => made.get(id)?.kind === "drawn";
  const inputs = (id: string) => {
    const c = made.get(id);
    return c ? recipeInputs(c) : [id];
  };
  // A clitch on a building's side may stand on a constructed corner too, which counts as the points it's worked out from.
  const lines = [...doc.features.flatMap((f) => f.points), ...(doc.clitches ?? []).flatMap(clitchPoints)].flatMap(inputs);
  // A lot's corner at a reservation strip's edge (stage 336) counts as the surveyed points it's worked out from, as a line's does, and so
  // does a label for adjoining land beside that side.
  const lotCorners = [...doc.lots.flatMap((l) => l.points), ...doc.adjoining.flatMap((a) => [a.from, a.to])].flatMap(inputs);
  const others = [...(doc.strips ?? []).flatMap((s) => [s.from, s.to]), ...doc.roads.flatMap((r) => [...r.edgeA, ...r.edgeB]), ...(doc.symbols ?? []).map((s) => s.point), ...(doc.texts ?? []).flatMap((t) => (t.along ? [t.at, t.along] : [t.at])), ...(doc.dimensions ?? []).flatMap((x) => [x.from, x.to]), ...placedPointIds(doc)];
  return new Set([...lotCorners, ...lines, ...others].filter((id) => !byHand(id)));
}

/** The surveyed points placed symbols stand at (stage 346), hidden ones too: the approval covers them, and a save checks they're here. */
export function placedPointIds(doc: SurveyDocument): string[] {
  return (doc.placedSymbols?.items ?? []).flatMap((s) => ("point" in s.at ? [s.at.point] : []));
}

/** Every point the drawing draws, constructed corners too, and points added by themselves, but not the points a corner is only squared to: for its extent. */
export function drawnPointIds(doc: SurveyDocument): Set<string> {
  return new Set([...(doc.constructed ?? []).flatMap((c) => (c.kind === "drawn" && c.own ? [c.id] : [])), ...doc.lots.flatMap((l) => l.points), ...(doc.strips ?? []).flatMap((s) => [s.from, s.to]), ...doc.roads.flatMap((r) => [...r.edgeA, ...r.edgeB]), ...doc.adjoining.flatMap((a) => [a.from, a.to]), ...doc.features.flatMap((f) => f.points), ...(doc.symbols ?? []).map((s) => s.point), ...(doc.texts ?? []).flatMap((t) => (t.along ? [t.at, t.along] : [t.at])), ...(doc.dimensions ?? []).flatMap((x) => [x.from, x.to]), ...(doc.clitches ?? []).flatMap(clitchPoints)]);
}

/** The surveyed points a clitch stands on: its line's two, or its well's. */
export const clitchPoints = (c: Clitch): string[] => (onWell(c) ? [c.point] : [c.from, c.to]);

/**
 * The document without constructed corners no line uses any more, and without the field once none is left (so approvals stand). A point
 * drawn by hand stays while anything at all uses it (a road, a dimension line, words, a symbol, a corner worked out from it), and one the
 * surveyor added by itself stays until they take it off (stage 365).
 */
export function pruneConstructed(doc: SurveyDocument): SurveyDocument {
  if (doc.constructed === undefined) return doc;
  // A clitch on a building's side may stand on one: kept while it does, so the clitch is said to have lost its line, not refused on save.
  const used = new Set([...doc.features.flatMap((f) => f.points), ...(doc.clitches ?? []).flatMap(clitchPoints), ...doc.lots.flatMap((l) => l.points), ...(doc.strips ?? []).flatMap((s) => s.corners)]);
  const stands = (c: ConstructedPoint) => used.has(c.id);
  const byHand = new Set([...drawnPointIds(doc), ...placedPointIds(doc), ...doc.constructed.filter(stands).flatMap(recipeInputs)]);
  const kept = doc.constructed.filter((c) => (c.kind === "drawn" ? c.own === true || byHand.has(c.id) : stands(c)));
  if (kept.length === doc.constructed.length && kept.length > 0) return doc;
  const { constructed: _, ...rest } = doc;
  void _;
  return kept.length > 0 ? { ...rest, constructed: kept } : rest;
}

/** A lot's label as plain text, "B1" for B with a raised 1. */
export const lotName = (lot: Pick<Lot, "label" | "sup">) => `${lot.label}${lot.sup}`;

/** Whether the item a provenance key names is still in the document (a removed lot's mark is just left over). */
export function provenanceLive(doc: SurveyDocument, key: string): boolean {
  const has = (prefix: string, ids: { id: string }[]) => ids.some((x) => `${prefix}${x.id}` === key);
  if (key.startsWith("lot:")) return has("lot:", doc.lots);
  if (key.startsWith("road:")) return has("road:", doc.roads);
  if (key.startsWith("adjoining:")) return has("adjoining:", doc.adjoining);
  if (key.startsWith("feature:")) return has("feature:", doc.features);
  if (key.startsWith("symbol:")) return has("symbol:", doc.symbols ?? []);
  if (key.startsWith("clitch:")) return has("clitch:", doc.clitches ?? []);
  // Words on the plan an old plan's read put there (stage 350): a mark only while the words are on the plan.
  if (key.startsWith("text:")) return has("text:", doc.texts ?? []);
  return true;
}

/** The document without marks for items it no longer has. */
export function pruneProvenance(doc: SurveyDocument): SurveyDocument {
  const provenance = Object.fromEntries(Object.entries(doc.provenance).filter(([k]) => provenanceLive(doc, k)));
  // Where a detail was read is kept only while the detail a photo read filled is still on the plan (stage 360).
  const trace = doc.detailsRead?.trace;
  if (!doc.detailsRead || !trace) return { ...doc, provenance };
  const live = Object.fromEntries(Object.entries(trace).filter(([k]) => provenance[k]?.source === "ai_photo"));
  const rest = { ...doc.detailsRead };
  delete rest.trace;
  return { ...doc, provenance, detailsRead: Object.keys(live).length > 0 ? { ...rest, trace: live } : rest };
}

/** Items the AI filled that the surveyor hasn't reviewed yet, of those still on the plan. */
export function unreviewed(doc: SurveyDocument): string[] {
  return Object.entries(doc.provenance)
    .filter(([k, p]) => p.source !== "engine" && !p.reviewed && provenanceLive(doc, k))
    .map(([k]) => k);
}

// ---------------------------------------------------------------------------
// Schema 1 (stage 190), read and upgraded.

const legacyLegendSchema = z.object({ code: text(12).pipe(z.string().min(1)), meaning: text(60).pipe(z.string().min(1)) });
const legacySchema = z.object({
  schema: z.literal(1),
  boundary: z.array(pointRef).max(500),
  features: z.array(featureSchema).max(200),
  labelOffsets: z.record(z.string().max(80), z.object({ dx: z.number().min(-200).max(200), dy: z.number().min(-200).max(200) })),
  layers: z.record(z.enum(LAYER_IDS.filter((l) => l !== "ADJOINING") as [LayerId, ...LayerId[]]), z.object({ visible: z.boolean(), locked: z.boolean() })),
  sheet: z.object({
    planNumber: text(40),
    planDate: text(20),
    lot: text(40),
    landName: text(120),
    village: text(60),
    gnDivision: text(60),
    dsDivision: text(60),
    district: text(60),
    province: text(60),
    previousPlans: text(400),
    boundaries: z.object({ north: text(160), east: text(160), south: text(160), west: text(160) }),
    statedExtent: text(80),
    surveyDate: text(20),
    remarks: text(600),
    legend: z.array(legacyLegendSchema).max(30),
  }),
  settings: z.object({
    paper: z.enum(["A4", "A3", "A2"]),
    orientation: z.enum(["landscape", "portrait"]),
    scale: z.number().int().min(50).max(100_000).nullable(),
    perchDecimals: z.number().int().min(0).max(4),
    secondDecimals: z.number().int().min(0).max(2),
    distanceDecimals: z.number().int().min(2).max(4),
    overleaf: z.boolean(),
    permitBox: z.boolean(),
  }),
  surveyorUserId: z.string().uuid().nullable(),
});

/** Stage 190's starting legend, codes and meanings, which new projects got before anyone checked it. */
const STAGE_190_EXAMPLES: [string, string][] = [
  ["MW", "Masonry wall"],
  ["MDn", "Masonry drain"],
  ["CP", "Concrete post"],
  ["EP", "Electric post"],
  ["TP", "Telephone post"],
  ["St", "Stake"],
  ["M", "Mark"],
  ["P", "Permanent building"],
  ["NF", "Net fence"],
  ["RW", "Retaining wall"],
];

/**
 * Codes from a schema 1 legend: the common entry's drawing kind where the code
 * matches, its own meaning kept. A legend still exactly stage 190's starting
 * examples was never checked, so it becomes the common list, which the checks
 * hold until the surveyor marks it checked.
 */
function codesFromLegend(legend: { code: string; meaning: string }[]): CodeEntry[] {
  const common = commonCodes();
  // Only an untouched list: a surveyor who rewrote a meaning keeps their words.
  if (legend.length === STAGE_190_EXAMPLES.length && legend.every((e, i) => e.code === STAGE_190_EXAMPLES[i]![0] && e.meaning === STAGE_190_EXAMPLES[i]![1])) return common;
  const out = legend.map((e) => {
    const known = common.find((c) => c.code === e.code);
    return known ? { ...known, meaning: e.meaning } : { code: e.code, meaning: e.meaning, kind: "mark" as const, line: "solid" as const, legend: true };
  });
  for (const c of common) if (!out.some((o) => o.code === c.code)) out.push(c);
  return out;
}

/**
 * Early schema 2 documents (saved while stage 191 was being built) named an
 * adjoining land's leg by its number; it's now the leg's two corners. A
 * label whose lot is gone is dropped, as the checks would have reported it.
 */
function legsAsCorners(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || (raw as { schema?: unknown }).schema !== 2) return raw;
  const doc = raw as { lots?: unknown; adjoining?: unknown };
  if (!Array.isArray(doc.adjoining) || !Array.isArray(doc.lots)) return raw;
  const lots = doc.lots as { id?: unknown; points?: unknown }[];
  const adjoining = (doc.adjoining as Record<string, unknown>[]).flatMap((a) => {
    if (typeof a.leg !== "number" || "from" in a) return [a];
    const lot = lots.find((l) => l.id === a.lot);
    const pts = Array.isArray(lot?.points) ? (lot!.points as unknown[]) : [];
    if (pts.length < 2) return [];
    const { leg, ...rest } = a;
    const k = (leg as number) % pts.length;
    return [{ ...rest, from: pts[k], to: pts[(k + 1) % pts.length] }];
  });
  return { ...doc, adjoining };
}

/**
 * Reads a stored document of either schema: schema 2 as it is, schema 1
 * upgraded (its boundary becomes the first lot, its legend the code library,
 * in the panel layout it was drawn with). Null when it matches neither.
 */
export function parseSurveyDocument(raw: unknown): SurveyDocument | null {
  const v2 = surveyDocumentSchema.safeParse(legsAsCorners(raw));
  if (v2.success) return v2.data;
  const v1 = legacySchema.safeParse(raw);
  if (!v1.success) return null;
  const d = v1.data;
  const { lot, legend, ...sheet } = d.sheet;
  return {
    schema: 2,
    // An empty lot stays empty: the checks ask for a label rather than inventing one.
    lots: d.boundary.length > 0 ? [{ id: "lot-1", label: lot.trim(), sup: "", points: d.boundary, note: "" }] : [],
    roads: [],
    adjoining: [],
    features: d.features,
    notes: [],
    codes: codesFromLegend(legend),
    labelOffsets: Object.fromEntries(Object.entries(d.labelOffsets).map(([k, v]) => [k === "lot" ? "lot:lot-1" : k === "lot-extent" ? "lot-extent:lot-1" : k, v])),
    layers: { ...defaultLayers(), ...d.layers },
    sheet: { ...emptySheetFields(), ...sheet, statement: "" },
    settings: { ...defaultSettings(), ...d.settings, template: "panel", slant: false, faceDimensions: true },
    provenance: {},
    kept: [],
    rules: null,
    sketch: null,
    grammar: "farbaek",
    surveyorUserId: d.surveyorUserId,
  };
}
