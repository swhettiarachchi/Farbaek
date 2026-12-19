/**
 * A made-up old plan for tests: an invented number, invented names, and a five-sided land no two sides of which are alike. Nobody's
 * survey. The read is as a reader would answer it, so a test joins it, sets it beside a plan and puts it on by the real steps.
 */
import { createHash } from "node:crypto";
import { bearingFromDeltas, formatDms, toDms } from "../angles";
import { type DraftOutput } from "../ai-draft";
import { emptyDocument, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import type { FiguresOutput, PagePart } from "./figures";
import type { InventoryOutput } from "./lines";
import type { RawRead } from "./read";

export const landId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P = (n: number, e: number, north: number): SurveyPoint => ({ id: landId(n), pointId: String(n), e, n: north, z: null, code: null });
/** Clockwise from the west corner: 1 to 2 faces west, 2 to 3 north, 3 to 4 east, 4 to 5 and 5 to 1 south. */
export const LAND: readonly SurveyPoint[] = [P(1, 1000, 1000), P(2, 1004, 1044), P(3, 1050, 1050), P(4, 1056, 1004), P(5, 1030, 994)];
/** A road along the land's south side: its two edges, west to east. */
export const ROAD_POINTS: readonly SurveyPoint[] = [P(6, 998, 996), P(7, 1030, 989), P(8, 1058, 999), P(9, 996, 990), P(10, 1030, 983), P(11, 1060, 993)];
export const ALL_POINTS: readonly SurveyPoint[] = [...LAND, ...ROAD_POINTS];

export const landPlan = (over: Partial<SurveyDocument> = {}): SurveyDocument => ({
  ...emptyDocument(),
  lots: [{ id: "lot-A", label: "A", sup: "", points: LAND.map((p) => p.id), note: "" }],
  roads: [{ id: "road-1", name: "", edgeA: [landId(6), landId(7), landId(8)], edgeB: [landId(9), landId(10), landId(11)], width: "feet", start: "", end: "" }],
  ...over,
});

export const SCAN = { sha256: createHash("sha256").update("a made-up old plan").digest("hex"), kind: "image/jpeg" as const, name: "old plan.jpg", pages: 1 };
export const SCAN_TWO = { sha256: createHash("sha256").update("a second made-up old plan").digest("hex"), kind: "application/pdf" as const, name: "field notes.pdf", pages: 3 };

type Clear = "clear" | "partly" | "unclear";
const seen = (part: PagePart, clear: Clear = "clear", file = "1", page = "1") => ({ file, page, part, clear });

export const field = (name: DraftOutput["fields"][number]["field"], value: string, evidence = value, clear: Clear = "clear"): DraftOutput["fields"][number] => ({ field: name, value, evidence, ...seen("top", clear) });
export const placed = (kind: NonNullable<DraftOutput["placed"]>[number]["kind"], text: string, side: NonNullable<DraftOutput["placed"]>[number]["side"], order = "1", clear: Clear = "clear"): NonNullable<DraftOutput["placed"]>[number] => ({ kind, text, side, order, evidence: text, ...seen("middle", clear) });
export const line = (words: string, kind: InventoryOutput["lines"][number]["kind"], over: Partial<InventoryOutput["lines"][number]> = {}): InventoryOutput["lines"][number] => ({ words, kind, hand: "printed", file: "1", page: "1", part: "top", clear: "clear", ...over });

export const noOwn = (): InventoryOutput["own"] => ({ planNumber: "", planDate: "", surveyedOn: "", by: "", byDesignation: "", lot: "", scale: "", citedNumber: "", citedDate: "", citedBy: "", citedByDesignation: "", citedLots: "" });

/** The sides of a land as an old plan's table would print them, each with its corner numbers. */
export const printedLegs = (ring: readonly SurveyPoint[], named = true): FiguresOutput["lots"][number]["legs"] =>
  ring.map((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return { from: named ? a.pointId : "", to: named ? b.pointId : "", bearing: formatDms(toDms(bearingFromDeltas(b.e - a.e, b.n - a.n)!)), distance: Math.hypot(b.e - a.e, b.n - a.n).toFixed(2), clear: "clear" as const };
  });

export const copyOf = (over: Partial<FiguresOutput> = {}): FiguresOutput => ({
  lots: [{ label: "X", sup: "", extent: "", from: "table", file: "1", page: "1", part: "top_right", legs: printedLegs(LAND) }],
  coordinates: [],
  distanceUnit: "metres",
  north: "",
  scale: "",
  questions: [],
  ...over,
});

export const details = (over: Partial<DraftOutput> = {}): DraftOutput => ({ lots: [], roads: [], adjoining: [], fields: [], notes: [], questions: [], placed: [], legend: [], ...over });

export const rawRead = (over: Partial<RawRead> = {}): RawRead => ({ at: "2026-12-19T06:00:00.000Z", model: "claude-opus-5-5", sources: [SCAN], details: details(), copies: null, list: { lines: [], own: noOwn(), cut: "no" }, ...over });

/** A whole old plan: title, dates, boundaries, neighbours, a road, its Reference, a note, a well and its figures. */
export const wholeRead = (): RawRead =>
  rawRead({
    details: details({
      fields: [
        field("landName", "Kosgahawatta", "Kosgahawatta alias Delgahawatta"),
        field("alias", "Delgahawatta", "Kosgahawatta alias Delgahawatta"),
        field("village", "Sampletown"),
        field("district", "Gampaha"),
        field("statedExtent", "0 A. 2 R. 08.00 P."),
        field("boundaryNorth", "Land claimed by A. Sampler"),
        field("boundaryEast", "Land claimed by B. Sampler"),
        field("previousPlanNumber", "1234", "Plan No. 1234"),
        field("previousPlanDate", "1998-03-15", "15th March 1998"),
        field("previousPlanBy", "C. Example", "C. Example, Licensed Surveyor"),
        field("surveyDate", "10.03.1998", "Surveyed on 10.03.1998"),
      ],
      placed: [placed("neighbour", "Land claimed by A. Sampler", "north"), placed("neighbour", "Land claimed by B. Sampler", "east"), placed("road", "Temple Road", "south"), placed("road_from", "From Main Road", "west"), placed("road_to", "To Houses", "east"), placed("well", "Well", "inside")],
      legend: [
        { code: "BW", meaning: "Boundary Wall" },
        { code: "QZ", meaning: "Queer Zigzag" },
      ],
    }),
    copies: [copyOf(), copyOf()],
    list: {
      lines: [
        line("Plan No. 1234", "plan_number"),
        line("Kosgahawatta alias Delgahawatta", "title"),
        line("Surveyed on 10.03.1998", "date"),
        line("15th March 1998", "date", { part: "bottom_right" }),
        line("C. Example, Licensed Surveyor", "surveyor", { part: "bottom_right" }),
        line("North by Land claimed by A. Sampler", "boundary"),
        line("Land claimed by B. Sampler", "neighbour", { part: "right" }),
        line("Temple Road", "road", { part: "bottom" }),
        line("From Main Road", "road", { part: "bottom_left" }),
        line("To Houses", "road", { part: "bottom_right" }),
        line("BW Boundary Wall", "reference", { part: "bottom_left" }),
        line("QZ Queer Zigzag", "reference", { part: "bottom_left" }),
        line("The wall on the north is ruined.", "note", { part: "bottom", hand: "handwritten" }),
        line("0 A. 2 R. 08.00 P.", "extent"),
        line("Scale 1:500", "scale", { part: "bottom" }),
      ],
      own: { ...noOwn(), planNumber: "1234", planDate: "15th March 1998", surveyedOn: "10.03.1998", by: "C. Example", byDesignation: "Licensed Surveyor", lot: "X", scale: "1:500" },
      cut: "no",
    },
  });
