/**
 * A made-up old plan for the labelled Sample project (stage 366, ADR 0374), so putting an old plan on a new one can be tried with
 * nothing sent anywhere. Invented like the Sample itself (../fixtures.ts): nobody's land, nobody's name, no real plan's number. Its
 * picture is drawn here from the same points and says on its face that it is a sample. The read is as a reader would answer it, so what
 * happens to it afterwards is what happens to any read.
 *
 * It is made to show each thing that can come up: details the Sample has already, ones it doesn't, two it says differently, a line
 * nobody could read, a well to place, and one side whose printed distance isn't the survey's.
 */
import { bearingFromDeltas, formatDms, toDms } from "../angles";
import { SAMPLE_POINTS } from "../fixtures";
import type { PagePart } from "./figures";
import type { RawRead } from "./read";

const SAMPLE_SHA = "ab8198b2dcd1c0c4c87d76c8e56ebaa5b5893e7b46c7418a3ed8cfd78d1c0b7e";
const SAMPLE_NAME = "Sample old plan.jpg";
/** The old plan's one lot: the whole of the Sample's land, by its corners. */
const RING = SAMPLE_POINTS.slice(0, 7);

type Clear = "clear" | "partly" | "unclear";
const at = (part: PagePart, clear: Clear = "clear") => ({ file: "1", page: "1", part, clear });

const legs = RING.map((a, i) => {
  const b = RING[(i + 1) % RING.length]!;
  const metres = Math.hypot(b.e - a.e, b.n - a.n);
  // One side is printed half a metre longer than the survey has it: a difference for the surveyor to look at, never to be put on.
  return { from: a.pointId, to: b.pointId, bearing: formatDms(toDms(bearingFromDeltas(b.e - a.e, b.n - a.n)!)), distance: (a.pointId === "5" ? metres + 0.52 : metres).toFixed(2), clear: "clear" as const };
});

const WORDS = {
  number: "Plan No. SAMPLE-0",
  title: "Plan of Lot B of the land called Sample Watta alias Sampleduwa",
  situated: "situated at Sample in Sample Pattu of Sample Korale in the District of Sample, Sample Province",
  surveyed: "Surveyed on 10.01.2020",
  north: "North by Land of the sample neighbour and others",
  east: "East by Land claimed by B. Sample",
  south: "South by Sample Road",
  west: "West by Land claimed by the sample owner",
  extent: "Extent 0 A. 2 R. 09.65 P.",
  statement: "The boundaries were surveyed as pointed out by the sample owner.",
  note: "The well is shared with the land on the north.",
  faint: "Drain along the west side closed 20?1",
  signed: "15th January 2020",
  by: "A. Sample, Licensed Surveyor",
} as const;

export function sampleRawRead(now: Date): RawRead {
  const copy = () => ({
    lots: [{ label: "B", sup: "", extent: "0 A. 2 R. 09.65 P.", from: "drawing" as const, file: "1", page: "1", part: "middle" as const, legs }],
    coordinates: [],
    distanceUnit: "metres",
    north: "",
    scale: "1:500",
    questions: [],
  });
  const line = (words: string, kind: NonNullable<RawRead["list"]>["lines"][number]["kind"], part: PagePart, clear: Clear = "clear", hand: "printed" | "handwritten" = "printed") => ({ words, kind, hand, ...at(part, clear) });
  const field = (name: RawRead["details"]["fields"][number]["field"], value: string, evidence: string, part: PagePart = "top") => ({ field: name, value, evidence, ...at(part) });
  const placed = (kind: NonNullable<RawRead["details"]["placed"]>[number]["kind"], text: string, side: NonNullable<RawRead["details"]["placed"]>[number]["side"], part: PagePart) => ({ kind, text, side, order: "1", evidence: text, ...at(part) });
  return {
    at: now.toISOString(),
    model: "sample",
    sources: [{ sha256: SAMPLE_SHA, kind: "image/jpeg", name: SAMPLE_NAME, pages: 1 }],
    details: {
      lots: [],
      roads: [],
      adjoining: [],
      fields: [
        field("landName", "Sample Watta", WORDS.title),
        field("alias", "Sampleduwa", WORDS.title),
        field("village", "Sample", WORDS.situated),
        field("pattu", "Sample Pattu", WORDS.situated),
        field("korale", "Sample Korale", WORDS.situated),
        field("district", "Sample", WORDS.situated),
        field("province", "Sample", WORDS.situated),
        field("statedExtent", "0 A. 2 R. 09.65 P.", WORDS.extent, "bottom"),
        field("statement", WORDS.statement, WORDS.statement, "bottom"),
        field("boundaryNorth", "Land of the sample neighbour and others", WORDS.north, "top_left"),
        field("boundaryEast", "Land claimed by B. Sample", WORDS.east, "top_left"),
        field("boundarySouth", "Sample Road", WORDS.south, "top_left"),
        field("boundaryWest", "Land claimed by the sample owner", WORDS.west, "top_left"),
        field("previousPlanNumber", "SAMPLE-0", WORDS.number, "top_right"),
        field("previousPlanDate", "2020-01-15", WORDS.signed, "bottom_right"),
        field("previousPlanBy", "A. Sample", WORDS.by, "bottom_right"),
        field("previousPlanByDesignation", "Licensed Surveyor", WORDS.by, "bottom_right"),
      ],
      notes: [],
      questions: [],
      placed: [
        placed("neighbour", "Land of the sample neighbour and others", "north", "top"),
        placed("neighbour", "Land claimed by B. Sample", "east", "right"),
        placed("neighbour", "Land claimed by the sample owner", "west", "left"),
        placed("road", "Sample Road", "south", "bottom"),
        placed("road_from", "From Main Road", "west", "bottom_left"),
        placed("road_to", "To the Sample Temple", "east", "bottom_right"),
        placed("well", "Well", "inside", "middle"),
      ],
      legend: [
        { code: "MW", meaning: "Masonry Wall" },
        { code: "ZR", meaning: "Sample Railing" },
      ],
    },
    copies: [copy(), copy()],
    list: {
      lines: [
        line(WORDS.number, "plan_number", "top_right"),
        line(WORDS.title, "title", "top"),
        line(WORDS.situated, "title", "top"),
        line(WORDS.surveyed, "date", "top_left"),
        line(WORDS.north, "boundary", "top_left"),
        line(WORDS.east, "boundary", "top_left"),
        line(WORDS.south, "boundary", "top_left"),
        line(WORDS.west, "boundary", "top_left"),
        line("Lot B", "lot", "middle"),
        line("Well", "feature", "middle"),
        line("Land of the sample neighbour and others", "neighbour", "top"),
        line("Land claimed by B. Sample", "neighbour", "right"),
        line("Land claimed by the sample owner", "neighbour", "left"),
        line("Sample Road", "road", "bottom"),
        line("From Main Road", "road", "bottom_left"),
        line("To the Sample Temple", "road", "bottom_right"),
        line(WORDS.extent, "extent", "bottom"),
        line(WORDS.statement, "note", "bottom"),
        line(WORDS.note, "note", "bottom", "clear", "handwritten"),
        line(WORDS.faint, "note", "bottom", "unclear", "handwritten"),
        line("MW Masonry Wall", "reference", "bottom_left"),
        line("ZR Sample Railing", "reference", "bottom_left"),
        line("Scale 1:500", "scale", "bottom"),
        line(WORDS.signed, "date", "bottom_right"),
        line(WORDS.by, "surveyor", "bottom_right"),
      ],
      own: { planNumber: "SAMPLE-0", planDate: WORDS.signed, surveyedOn: "10.01.2020", by: "A. Sample", byDesignation: "Licensed Surveyor", lot: "B", scale: "1:500", citedNumber: "", citedDate: "", citedBy: "", citedByDesignation: "", citedLots: "" },
      cut: "no",
    },
  };
}

// ---- Its picture ----------------------------------------------------------------------------------------------------------------------

const [WIDE, TALL] = [1050, 1485];
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** The sample old plan as a drawing: its words where the read says they are, the land from the Sample's points, and "SAMPLE" across it. */
export function sampleOldPlanSvg(): string {
  const x = (e: number) => 215 + (e - 499_998) * 11.2;
  const y = (n: number) => 1015 - (n - 600_000) * 11.2;
  const text = (px: number, py: number, s: string, size = 21, more = "") => `<text x="${px}" y="${py}" font-size="${size}" ${more}>${esc(s)}</text>`;
  const ring = RING.map((p) => `${x(p.e).toFixed(1)},${y(p.n).toFixed(1)}`).join(" ");
  const [cx, cy] = [RING.reduce((s, p) => s + x(p.e), 0) / RING.length, RING.reduce((s, p) => s + y(p.n), 0) / RING.length];
  const sides = legs
    .map((l, i) => {
      const [a, b] = [RING[i]!, RING[(i + 1) % RING.length]!];
      const [mx, my] = [(x(a.e) + x(b.e)) / 2, (y(a.n) + y(b.n)) / 2];
      const turn = (Math.atan2(y(b.n) - y(a.n), x(b.e) - x(a.e)) * 180) / Math.PI;
      const upright = turn > 90 || turn < -90 ? turn + 180 : turn;
      // Inside the line, towards the middle of the land.
      const d = Math.hypot(cx - mx, cy - my) || 1;
      const [tx, ty] = [mx + ((cx - mx) / d) * 22, my + ((cy - my) / d) * 22];
      return `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" font-size="15" text-anchor="middle" dominant-baseline="middle" transform="rotate(${upright.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)})">${esc(`${l.bearing}  ${l.distance}`)}</text>`;
    })
    .join("");
  const corners = RING.map((p) => {
    const d = Math.hypot(x(p.e) - cx, y(p.n) - cy) || 1;
    return `<circle cx="${x(p.e).toFixed(1)}" cy="${y(p.n).toFixed(1)}" r="5" fill="#fbf9f3" stroke="#26262c" stroke-width="2"/>${text(x(p.e) + ((x(p.e) - cx) / d) * 20, y(p.n) + ((y(p.n) - cy) / d) * 20 + 6, p.pointId, 18, 'text-anchor="middle"')}`;
  }).join("");
  const well = SAMPLE_POINTS.find((p) => p.code === "Well")!;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDE} ${TALL}" width="${WIDE}" height="${TALL}" font-family="Georgia, 'Times New Roman', serif" fill="#26262c">`,
    `<rect width="${WIDE}" height="${TALL}" fill="#fbf9f3"/><rect x="28" y="28" width="${WIDE - 56}" height="${TALL - 56}" fill="none" stroke="#26262c" stroke-width="2"/>`,
    `<text x="${WIDE / 2}" y="800" font-size="210" font-weight="700" text-anchor="middle" fill="#26262c" opacity="0.07" transform="rotate(-38 ${WIDE / 2} 760)">SAMPLE</text>`,
    text(1010, 78, WORDS.number, 26, 'text-anchor="end" font-weight="700"'),
    text(WIDE / 2, 140, WORDS.title, 25, 'text-anchor="middle"'),
    text(WIDE / 2, 176, WORDS.situated, 19, 'text-anchor="middle"'),
    text(56, 232, WORDS.surveyed),
    text(56, 272, "Bounded as follows", 21, 'font-weight="700"'),
    ...[WORDS.north, WORDS.east, WORDS.south, WORDS.west].map((w, i) => text(56, 302 + i * 28, w)),
    text(WIDE / 2 - 10, 462, "Land of the sample neighbour and others", 20, 'text-anchor="middle"'),
    text(925, 730, "Land claimed by B. Sample", 20, 'text-anchor="middle" transform="rotate(90 925 730)"'),
    text(120, 760, "Land claimed by the sample owner", 20, 'text-anchor="middle" transform="rotate(-90 120 760)"'),
    `<polygon points="${ring}" fill="none" stroke="#26262c" stroke-width="3" stroke-linejoin="round"/>`,
    sides,
    corners,
    text(cx, cy + 40, "Lot B", 30, 'text-anchor="middle" font-weight="700"'),
    `<circle cx="${x(well.e).toFixed(1)}" cy="${y(well.n).toFixed(1)}" r="9" fill="none" stroke="#26262c" stroke-width="2"/>${text(x(well.e) + 16, y(well.n) + 6, "Well", 18)}`,
    `<path d="M150 1042H900M150 1084H900" stroke="#26262c" stroke-width="2"/>`,
    text(WIDE / 2, 1070, "Sample Road", 20, 'text-anchor="middle"'),
    text(56, 1114, "From Main Road", 18),
    text(1000, 1114, "To the Sample Temple", 18, 'text-anchor="end"'),
    text(WIDE / 2, 1160, WORDS.extent, 22, 'text-anchor="middle" font-weight="700"'),
    text(WIDE / 2, 1194, WORDS.statement, 19, 'text-anchor="middle"'),
    text(330, 1240, WORDS.note, 22, 'font-family="\'Segoe Print\', \'Comic Sans MS\', cursive" fill="#2d3f73"'),
    text(330, 1278, WORDS.faint, 22, 'font-family="\'Segoe Print\', \'Comic Sans MS\', cursive" fill="#2d3f73" opacity="0.45"'),
    text(56, 1240, "Reference", 21, 'font-weight="700"'),
    text(56, 1270, "MW  Masonry Wall", 19),
    text(56, 1298, "ZR  Sample Railing", 19),
    text(WIDE / 2, 1376, "Scale 1:500", 21, 'text-anchor="middle"'),
    text(1000, 1376, WORDS.signed, 19, 'text-anchor="end"'),
    text(1000, 1404, WORDS.by, 19, 'text-anchor="end"'),
    text(WIDE / 2, 1438, "A sample made up by Farbaek. Not a real plan, and nobody's land.", 17, 'text-anchor="middle"'),
    "</svg>",
  ].join("");
}
