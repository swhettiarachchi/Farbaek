/**
 * Composes a plan sheet: the drawing at an exact scale, the title and
 * information, the north point, and an overleaf schedule. Two layouts
 * (ADR 0203): the classic Sri Lankan sheet (`classic.ts`) and the panel
 * layout below, with the information in a side or bottom panel and the
 * bearings and distances on the face.
 *
 * Pure and deterministic: the same inputs always give the same sheet.
 * Geometry is never moved to fit text (survey skill, rule 7); text that doesn't
 * fit is reported as a finding instead.
 */
import { BEARING_CONVENTION, formatDms, toDms } from "../angles";
import { PLAIN, arrangeHere, dress, leftOff, ownWords, type Part } from "../lettering/dress";
import { covers } from "../lettering/face";
import type { Lettering, LetterRole } from "../lettering/style";
import { drawClitches, reserveClitches } from "./clitches";
import { partKey, type SHEET_PARTS } from "./entities";
import { drawStrips } from "./strips";
import { drawDimensions } from "./dimensions";
import { drawOwnPoints } from "./own-points";
import { codeOf, codesAreCommonList, entryFor, lookupCode } from "../codes";
import type { CrsRecord } from "../crs";
import { deedExtentFace, entireAreaM2 } from "../deed-extent";
import { PAPER_SIZES, drawnPointIds, lotName, type PaperSize, type SurveyDocument } from "../document";
import { densify } from "../arcs";
import { curveOfLeg, densifyRing, lotCurves } from "../lotcurves";
import { bounds, type Point } from "../geometry";
import type { PlanLots } from "../lots";
import type { SurveyPoint } from "../parcel";
import type { Finding } from "../qc";
import { arpClassic, hectares } from "../formats";
import { fmt, fromSquareMetres, formatArp, toArp } from "../units";
import { SURVEY_ENGINE_VERSION } from "../version";
import { composeClassic } from "./classic";
import { LabelSession, solveLabels } from "./labels";
import { drawTexts } from "./texts";
import { drawPlacedSymbols, drawPlacedWords, legendGlyph, legendPictureWidth, placedAt, reservePlaced, shownPlaced } from "./placed";
import { librarySymbol } from "../symbols/library";
import { sketchNumbers } from "../sketchintel/number-sides";
import { Placer, atPage, textQuad, cornerCode, drawAdjoining, drawCheckLine, drawCorners, drawFeatures, drawLoosePoints, drawLotLabels, drawLots, drawRoads, drawScaleBar, drawSketchNumbers, drawSimpleNorth, overlappingEntities, overlappingLabels, scaleBarMetres, suggestScale, type DrawCtx } from "./draw";
import { textWidth, wrap, type SceneColor, type SceneItem, type SceneText, type SheetPage, type Viewport } from "./scene";
import { MAX_GRID_PLACES, MAX_SHEETS, clipItems, gridEdges, keyToSheets, matchLines, matchSpot, numberSheets, showsDrawing, tileGrid, type Sheet } from "./tiles";
import { drawingLines, drawingText, type SheetTemplate } from "./template";

export { fmt } from "../units";
export { overlappingLabels, suggestScale } from "./draw";

export interface SurveyorDetails {
  name: string;
  designation: string;
  registration: string;
  address: string;
  contact: string;
}

export interface ComposeInput {
  template: SheetTemplate;
  document: SurveyDocument;
  points: readonly SurveyPoint[];
  lots: PlanLots;
  crs: CrsRecord | null;
  /** "Confirmed by A. Perera on 2026-11-15", or null when nobody has confirmed the CRS. */
  crsConfirmation: string | null;
  surveyor: SurveyorDetails | null;
  /** Set when this exact version was approved by its surveyor. */
  approval: { by: string; at: string } | null;
  /** The drawing version, for the plot stamp. */
  version?: number;
  /** Set for a block-out plan: a planned division drawn from this version, worked out by the named engine (blockout.ts). */
  blockOut?: { engine: string };
  /** The labels' placers for this composition (labels.ts): set by `composeSheet` for its two passes. */
  labels?: LabelSession;
  /** Legs left to the boundaries schedule (ADR 0248), by their corners' ids ("a|b", in order), and the note the face carries. */
  scheduledLegs?: { keys: ReadonlySet<string>; note: string };
  /**
   * What the sheet is laid out round when the plan draws nothing yet (stage 344): every surveyed point, while the field points are shown,
   * so a plan just imported shows its points as a CAD drawing does. Absent otherwise: an empty plan has no drawing.
   */
  extentWhenEmpty?: readonly Point[];
}

/** Everything the drawing reaches, or what's given for a plan that draws nothing yet (stage 344). */
export function sheetExtent(input: Pick<ComposeInput, "document" | "extentWhenEmpty">, byId: Map<string, SurveyPoint>): Point[] {
  const drawn = drawnExtent(input.document, byId);
  return drawn.length > 0 ? drawn : [...(input.extentWhenEmpty ?? [])];
}

/**
 * The plot stamp under the frame: which version this sheet is, whether it's
 * approved, and the engine that drew it, so a paper copy found years later can
 * be traced to its exact record (as CAD plot stamps do).
 */
export function plotStamp(input: ComposeInput, w: number, h: number, m: number, size: number): SceneText {
  const state = input.blockOut ? `a planned division worked out by ${input.blockOut.engine}, not a survey` : input.approval ? `approved by the surveyor on ${input.approval.at}` : "draft, not approved";
  const which = input.blockOut ? `block-out plan from version ${input.version ?? "unsaved"}` : input.version ? `version ${input.version}` : "not saved as a version yet";
  // Just under the frame, and at least 5 mm from the paper's edge, where printers still print.
  return { kind: "text", x: w - m, y: Math.min(h - m + 0.6 + size * 0.72, h - 5), text: `Farbaek Survey Studio, ${which}, ${state}. ${SURVEY_ENGINE_VERSION}.`, size, weight: "regular", anchor: "end", font: "sans", rotate: 0, color: "muted", layer: "SHEET", entity: "plot-stamp" };
}

export interface ComposedSheet {
  pages: SheetPage[];
  viewport: Viewport | null;
  /** The scale used, and the one Farbaek would suggest. */
  scale: number | null;
  suggestedScale: number | null;
  /** The paper the sheet was laid out on (resolved when the setting is "auto"). */
  paper: PaperSize;
  findings: Finding[];
  /**
   * How a ruler checks the printed scale (stage 352, ADR 0354): the scale bar's round length and its length on paper (null when the
   * sheet has no room for one), and whether the 100 mm check line is drawn. Null without a scale.
   */
  printCheck?: { barMetres: number | null; barMm: number | null; line: boolean } | null;
}

/** Devanagari to Sinhala, U+0900 to U+0DFF: scripts the embedded fonts can't draw. */
const INDIC = /[ऀ-෿]/;

export const BLANK = "..........................";
export const orBlank = (s: string) => (s.trim() ? s.trim() : BLANK);

/** The model points the plan shows. */
export function drawnPoints(doc: SurveyDocument, byId: Map<string, SurveyPoint>): SurveyPoint[] {
  return [...drawnPointIds(doc)].map((id) => byId.get(id)).filter((p): p is SurveyPoint => Boolean(p));
}

/** Everything the drawing reaches: its points, and where a curve bulges past them (ADR 0247), for the scale and the fit. */
export function drawnExtent(doc: SurveyDocument, byId: Map<string, SurveyPoint>): Point[] {
  const out: Point[] = drawnPoints(doc, byId);
  for (const f of doc.features) {
    if (!f.arcs) continue;
    const pts = f.points.map((id) => byId.get(id));
    if (pts.every((p): p is SurveyPoint => Boolean(p))) out.push(...densify(pts, f.arcs, 0.05));
  }
  // A lot's curves (ADR 0276) reach past its corners too.
  for (const l of doc.lots) {
    if (!l.arcs || l.points.length < 3) continue;
    const pts = l.points.map((id) => byId.get(id));
    if (pts.every((p): p is SurveyPoint => Boolean(p))) out.push(...densifyRing(pts, lotCurves(pts, l.arcs).curves, 0.05));
  }
  return out;
}

/** The plan's entire area (kept in deed-extent.ts, where the deed's extent on the face needs it too). */
export { entireAreaM2 };

/**
 * The numbers written away from the sketch's side of their point (stage 323): on a plan over several sheets, only those no sheet wrote on
 * that side, since a corner two sheets share is written on each.
 */
function offSide(ctxs: readonly DrawCtx[]): string[] {
  const notes = ctxs.flatMap((c) => c.sideNotes ?? []);
  const on = new Set(notes.filter((x) => x.on).map((x) => x.pointId));
  return [...new Set(notes.filter((x) => !x.on && !on.has(x.pointId)).map((x) => x.pointId))];
}

function mergeContexts(ctxs: readonly DrawCtx[]): { outside: string[]; joined: { what: string; offM: number }[]; cramped: string[] } {
  const counts = ctxs.map((c) => {
    const m = new Map<string, number>();
    for (const w of c.outside) m.set(w, (m.get(w) ?? 0) + 1);
    return m;
  });
  const outside = [...counts[0]!.keys()].flatMap((w) => Array.from({ length: Math.min(...counts.map((m) => m.get(w) ?? 0)) }, () => w));
  const joined = new Map<string, { what: string; offM: number }>();
  for (const j of ctxs.flatMap((c) => c.joined ?? [])) if ((joined.get(j.what)?.offM ?? -1) < j.offM) joined.set(j.what, j);
  return { outside, joined: [...joined.values()], cramped: [...new Set(ctxs.flatMap((c) => c.cramped))] };
}

/** Findings that apply to every layout: crowded labels, scripts the fonts can't draw. */
export function commonFindings(pages: SheetPage[], drawing: SceneItem[] | SceneItem[][], scale: number | null, findings: Finding[], frame: { inner: [number, number, number, number]; ctx: DrawCtx | DrawCtx[] | null } | null = null): void {
  // A plan over several sheets (ADR 0275) has a drawing and a context per sheet: each sheet's labels are checked on their own page, and
  // what the contexts noted is said once.
  const drawings: SceneItem[][] = drawing.length > 0 && Array.isArray(drawing[0]) ? (drawing as SceneItem[][]) : [drawing as SceneItem[]];
  const ctxs: DrawCtx[] = frame?.ctx ? (Array.isArray(frame.ctx) ? frame.ctx : [frame.ctx]) : [];
  // One sheet: what its context noted, as it was. Several: a word is off the sheet only when no sheet found it a place (each sheet's
  // context finds no place for the words of the others); a wall along a boundary once, at its farthest; a cramped lot once.
  const merged = ctxs.length === 0 ? null : ctxs.length === 1 ? { outside: ctxs[0]!.outside, joined: ctxs[0]!.joined ?? [], cramped: ctxs[0]!.cramped } : mergeContexts(ctxs);
  if (frame) {
    // Nothing may run past the sheet's border: what's cut off on paper is missing from a legal document.
    const [x0, y0, x1, y1] = frame.inner;
    const off = pages.filter((p) => p.role === "front").flatMap((p) => p.items.filter((i): i is SceneText => i.kind === "text" && i.entity !== "plot-stamp")).filter((t) => textQuad(t).some(([x, y]) => x < x0 - 0.2 || x > x1 + 0.2 || y < y0 - 0.2 || y > y1 + 0.2));
    const outside = [...new Set([...(merged?.outside ?? []), ...off.map((t) => t.text)])];
    if (outside.length > 0) {
      findings.push({ code: "TEXT_OFF_SHEET", severity: "error", message: "Some text runs past the sheet's border, so it would be cut off.", target: { kind: "sheet" }, detail: outside.slice(0, 4).map((t) => `"${t.slice(0, 40)}"`).join(", "), action: "Shorten it, choose a larger sheet or scale, or drag the label inside the border.", blocks: ["export"] });
    }
    // Lines drawn as the boundary they run along (stage 261, ADR 0269): said, so nothing is hidden by it.
    const joined = merged?.joined ?? [];
    if (joined.length > 0) {
      const most = Math.max(...joined.map((j) => j.offM));
      findings.push({
        code: "LINES_DRAWN_AS_BOUNDARY",
        severity: "information",
        message: `${joined.length === 1 ? "A line runs" : `${joined.length} lines run`} along the lot's boundary, within a wall's thickness of it, so the boundary is drawn for ${joined.length === 1 ? "it" : "them"} on the sheet.`,
        target: { kind: "sheet" },
        detail: joined.slice(0, 6).map((j) => j.what).join(", ") + (joined.length > 6 ? ", and more" : "") + `. The farthest point lies ${most.toFixed(2)} m from the boundary.`,
        action: "Nothing to do when these walls are the boundary. The exported drawing keeps every line as surveyed.",
        blocks: [],
      });
    }
    if (merged && merged.cramped.length > 0) {
      findings.push({ code: "LOT_LABEL_CRAMPED", severity: "warning", message: `The label of lot ${merged.cramped.join(", lot ")} is bigger than the lot${scale ? ` at 1:${scale}` : ""}.`, target: { kind: "sheet" }, action: "It's written at the lot's widest point. Check it reads clearly, or choose a larger scale.", blocks: [] });
    }
  }
  // Numbers the sketch writes on one side of their point that the sheet had to write elsewhere (stage 323, ADR 0326).
  const offSketch = offSide(ctxs);
  if (offSketch.length > 0) {
    findings.push({
      code: "NUMBERS_OFF_SKETCH_SIDE",
      severity: "information",
      message: `${offSketch.length === 1 ? `Point ${offSketch[0]}'s number is` : `${offSketch.length} point numbers are`} written on another side of ${offSketch.length === 1 ? "its point" : "their points"} than the sketch shows${scale ? ` at 1:${scale}` : ""}.`,
      target: { kind: "sheet" },
      detail: `${offSketch.length === 1 ? "Point" : "Points"} ${offSketch.slice(0, 8).join(", ")}${offSketch.length > 8 ? ", and more" : ""}: on the sketch's side, ${offSketch.length === 1 ? "it" : "each"} would cover a line or another label.`,
      action: "Nothing to do when it reads clearly. To write it where the sketch does, drag it there in the editor, or choose a larger scale.",
      blocks: [],
    });
  }
  const crowded = drawings.flatMap((d) => overlappingLabels(d));
  if (crowded.length > 0) {
    findings.push({
      code: "LABELS_OVERLAP",
      severity: "warning",
      message: `${crowded.length === 1 ? "A label overlaps" : `${crowded.length} labels overlap`} another label or a point${scale ? ` at 1:${scale}` : ""}.`,
      target: { kind: "sheet" },
      detail: crowded.slice(0, 6).map((p) => `"${p[0]}" and "${p[1]}"`).join(", ") + (crowded.length > 6 ? ", and more" : ""),
      // Labels are already placed together (ADR 0242); these still touch, or one of them was moved by hand.
      action: "Farbaek moved the labels it could to clear them, and these still touch. Drag one of them clear in the editor, or choose a larger scale.",
      blocks: [],
    });
  }
  lettering(pages, findings, ctxs[0]?.doc ?? null);
  // The sheet's fonts (Geist) have Latin letters only: Sinhala, Tamil or other South Asian text would print as empty boxes.
  const unprintable = pages.flatMap((p) => p.items).find((i) => i.kind === "text" && INDIC.test(i.text));
  if (unprintable && unprintable.kind === "text") {
    findings.push({ code: "TEXT_SCRIPT_NOT_SUPPORTED", severity: "error", message: "Sinhala and Tamil text can't be printed on the sheet yet: it would come out as empty boxes.", target: { kind: "sheet" }, detail: `For example "${unprintable.text.slice(0, 40)}".`, action: "Write the sheet's fields in English for now. Sinhala and Tamil on the sheet come in a later stage.", blocks: ["export"] });
  }
}

/** What the surveyor's lettering leaves off the sheet, and words a face hasn't the letters for (stage 371, ADR 0379). */
function lettering(pages: readonly SheetPage[], findings: Finding[], doc: SurveyDocument | null): void {
  const off = leftOff(doc);
  if (off.length > 0) {
    findings.push({ code: "WORDS_LEFT_OFF", severity: "information", message: `${off.reduce((n, [, c]) => n + c, 0) === 1 ? "A piece of the plan's words is" : `${off.reduce((n, [, c]) => n + c, 0)} pieces of the plan's words are`} left off the sheet, as you chose.`, target: { kind: "sheet" }, detail: off.map(([name, c]) => (c > 1 ? `${name} (${c})` : name)).join(", "), action: "Check nothing the plan must say is missing. Show them again on the Text tab.", blocks: [] });
  }
  const lacking = [...new Set(pages.flatMap((p) => p.items).flatMap((i) => (i.kind === "text" && i.look?.face && !covers(i.look.face, i.text) ? [i.text] : [])))];
  if (lacking.length > 0) {
    findings.push({ code: "FACE_LACKS_LETTERS", severity: "information", message: `${lacking.length === 1 ? "A piece of text has" : `${lacking.length} pieces of text have`} a letter or sign the chosen font doesn't, so ${lacking.length === 1 ? "it is" : "they are"} drawn in the sheet's own font.`, target: { kind: "sheet" }, detail: lacking.slice(0, 4).map((t) => `"${t.slice(0, 40)}"`).join(", "), action: "Choose another font for it, or leave it.", blocks: [] });
  }
}

/**
 * The sheet, with its labels placed together (ADR 0242): drawn once recording each label's candidates, solved, and drawn again with
 * the solved places when that improves anything. `greedy` keeps the first pass, each label at its first free place, for comparison.
 */
/** A sheet's front pages: one, or one per sheet of a plan over several (ADR 0275). */
const fronts = (s: ComposedSheet) => s.pages.filter((p) => p.role === "front");

export function composeSheet(input: ComposeInput, placement: "solved" | "greedy" = "solved"): ComposedSheet {
  const placed = (inp: ComposeInput) => {
    const once = (labels: LabelSession) => (inp.document.settings.template === "classic" ? composeClassic({ ...inp, labels }) : composePanel({ ...inp, labels }));
    const first = new LabelSession();
    const sheet = once(first);
    if (placement === "greedy") return sheet;
    const solved = first.placers.map(solveLabels);
    if (solved.every((x) => x === null)) return sheet;
    return once(new LabelSession(solved.map((x) => x?.plan ?? null)));
  };
  const sheet = placed(input);
  const st = input.document.settings;
  if (!st.crowdedLegsToSchedule || !st.faceDimensions || !st.overleaf || input.blockOut || sheet.pages.length < 2 || sheet.scale === null) return sheet;
  // The scale and paper the crowding was judged at are kept, so the note's own lines can't move the drawing to another scale or paper.
  const held: ComposeInput = { ...input, document: { ...input.document, settings: { ...st, scale: sheet.scale, paper: sheet.paper } } };
  const chosen = new Map<string, CrowdedLeg>();
  let result: ComposedSheet | null = null;
  // Leaving labels off moves the others, which can crowd legs that were clear: those are added, a few rounds at most. The set only grows.
  for (let round = 0, current = sheet; round < 4; round++) {
    // Every front page: a plan over several sheets (ADR 0275) has crowded legs on any of them.
    const more = crowdedLegs(input.lots, fronts(current).flatMap((p) => overlappingEntities(p.items))).filter((l) => !chosen.has(l.key));
    if (more.length === 0) break;
    for (const l of more) chosen.set(l.key, l);
    current = placed({ ...held, scheduledLegs: { keys: new Set(chosen.keys()), note: scheduleNote([...chosen.values()]) } });
    result = current;
  }
  if (!result) return sheet;
  // Kept only when the face is clearer and nothing new stops the export; otherwise every leg is lettered, and the checks say why.
  const stops = (s: ComposedSheet) => new Set(s.findings.filter((f) => f.blocks.includes("export")).map((f) => f.code));
  const before = stops(sheet);
  const newStop = [...stops(result)].some((c) => !before.has(c));
  const crowding = (s: ComposedSheet) => fronts(s).reduce((n, p) => n + overlappingLabels(p.items).length, 0);
  if (newStop || crowding(result) >= crowding(sheet)) {
    sheet.findings.push({ code: "LEGS_NOT_SCHEDULED", severity: "information", message: "Leaving the crowded legs to the boundaries schedule didn't make the face clearer at this scale, so every leg is lettered on it.", target: { kind: "sheet" }, action: "Choose a larger scale or sheet, or drag the crowded labels clear in the editor.", blocks: [] });
    return sheet;
  }
  const legs = [...chosen.values()];
  result.findings.push({ code: "LEGS_IN_SCHEDULE", severity: "information", message: `${legs.length === 1 ? "A leg is" : `${legs.length} legs are`} too crowded to letter clearly on the face, so ${legs.length === 1 ? "its bearing and distance are" : "their bearings and distances are"} left to the boundaries schedule, as the sheet says.`, target: { kind: "sheet" }, detail: `${legs.length === 1 ? "Leg" : "Legs"} ${legList(legs)}.`, action: "Choose a larger scale or sheet to letter them on the face, or turn this off on the Sheet tab.", blocks: [] });
  return result;
}

interface CrowdedLeg {
  key: string;
  from: string;
  to: string;
  distance: number;
}

/** Every leg, by its corners' numbers: "3 to 4, 5 to 6 and 7 to 8". The plan names each one, never "and 2 more". */
const legList = (legs: readonly CrowdedLeg[]) => {
  const named = legs.map((l) => `${l.from} to ${l.to}`);
  return named.length === 1 ? named[0]! : `${named.slice(0, -1).join(", ")} and ${named.at(-1)}`;
};

/** The face's note on the legs left to the schedule. */
const scheduleNote = (legs: readonly CrowdedLeg[]) =>
  `The bearings and distances of ${legs.length === 1 ? "leg" : "legs"} ${legList(legs)} are in the boundaries schedule: there's no room to letter them clearly at this scale.`;

/**
 * The legs whose labels overlap another label or a point, fewest first: a leg overlapping a non-leg label is left to the schedule; of
 * two legs overlapping each other, the shorter (its label is the one squeezed). Each overlap is settled once.
 */
function crowdedLegs(lots: PlanLots, pairs: readonly [string | undefined, string | undefined][]): CrowdedLeg[] {
  const legOf = (entity: string | undefined) => {
    const m = entity ? /^leg:(.+):(\d+)$/.exec(entity) : null;
    if (!m) return null;
    const parcel = lots.lots.find((r) => r.lot.id === m[1])?.parcel;
    const leg0 = parcel?.legs[Number(m[2])];
    if (!parcel || !leg0) return null;
    // A curve (ADR 0276) is lettered as its chord, from its first point to its last: so it's left to the schedule as that.
    const cv = curveOfLeg(parcel.curves, Number(m[2]), parcel.vertices.length);
    const leg = cv ? { from: leg0.from, to: parcel.vertices[cv.curve.to % parcel.vertices.length]!, distance: cv.curve.chordDistance } : leg0;
    const [a, b] = leg.from.id < leg.to.id ? [leg.from, leg.to] : [leg.to, leg.from];
    return { key: `${a.id}|${b.id}`, from: leg.from.pointId, to: leg.to.pointId, distance: leg.distance };
  };
  const out = new Map<string, CrowdedLeg>();
  for (const [ea, eb] of pairs) {
    if (ea === eb) continue;
    const a = legOf(ea);
    const b = legOf(eb);
    if (!a && !b) continue;
    if ((a && out.has(a.key)) || (b && out.has(b.key))) continue;
    const drop = a && b ? (a.distance <= b.distance ? a : b) : (a ?? b)!;
    out.set(drop.key, drop);
  }
  return [...out.values()];
}

export class Column {
  y: number;
  readonly items: SceneItem[] = [];
  overflow = false;
  constructor(
    readonly x: number,
    readonly top: number,
    readonly w: number,
    readonly bottom: number,
    readonly lettering?: Lettering,
  ) {
    this.y = top;
  }
  /** Room of `h` mm for a drawing in the column (a key to the sheets): its top, or null and overflow when it doesn't fit. */
  reserve(h: number): number | null {
    if (!this.fits(h)) {
      this.overflow = true;
      return null;
    }
    const top = this.y;
    this.y += h;
    return top;
  }
  fits(h: number): boolean {
    return this.y + h <= this.bottom;
  }
  text(t: string, plain: number, opts: Partial<{ weight: "regular" | "bold"; font: "sans" | "mono"; color: SceneColor; anchor: "start" | "middle"; indent: number; gap: number; role: LetterRole; under: LetterRole; part: (typeof SHEET_PARTS)[number]; exact: readonly Part[] }> = {}): void {
    const indent = opts.indent ?? 0;
    // As the surveyor letters this kind of words (stage 371, ADR 0379), and this piece of the sheet, which the classic layout has too.
    const d = opts.role ? dress(this.lettering, opts.role, opts.part ? partKey(opts.part) : undefined, opts.under) : PLAIN;
    if (d.hidden) return;
    const size = plain * d.k;
    const lines = wrap(d.say(t, opts.exact), size, this.w - indent - 2, opts.font ?? "sans", d.look);
    // A word too long to wrap (a plan number with no spaces) would run past the panel's edge: that's overflow too.
    if (lines.some((line) => textWidth(line, size, opts.font ?? "sans", d.look) > this.w - indent - 1)) this.overflow = true;
    for (const line of lines) {
      const lh = size * 1.32 * d.gap;
      if (!this.fits(lh)) {
        this.overflow = true;
        return;
      }
      this.y += lh;
      const x = opts.anchor === "middle" ? this.x + this.w / 2 : this.x + 1 + indent;
      this.items.push({ kind: "text", x, y: this.y - size * 0.28, text: line, size, weight: opts.weight ?? "regular", font: opts.font ?? "sans", anchor: opts.anchor ?? "start", rotate: 0, color: opts.color ?? "ink", layer: "TITLE", ...(opts.role ? { role: opts.role } : {}), ...d.put });
    }
    this.y += opts.gap ?? 0;
  }
  rule(width: number): void {
    if (!this.fits(2)) {
      this.overflow = true;
      return;
    }
    this.y += 1.6;
    this.items.push({ kind: "path", points: [[this.x, this.y], [this.x + this.w, this.y]], closed: false, width, color: "ink", layer: "SHEET" });
    this.y += 1.6;
  }
  box(h: number, caption: string, size: number, width: number, boxW = this.w - 2): void {
    if (!this.fits(h + size * 1.6)) {
      this.overflow = true;
      return;
    }
    const x = this.x + 1;
    const top = this.y + 0.8;
    this.items.push({ kind: "path", points: [[x, top], [x + boxW, top], [x + boxW, top + h], [x, top + h]], closed: true, width, color: "ink", layer: "SHEET" });
    this.items.push({ kind: "text", x: x + 1.5, y: top + h - 1.5, text: caption, size, weight: "regular", font: "sans", anchor: "start", rotate: 0, color: "muted", layer: "SHEET" });
    this.y = top + h + 0.8;
  }
}

/**
 * The legend: the codes the plan shows, as the library defines them: marks at
 * lot corners, lines and outlines drawn, and loose marks and symbols within
 * the drawing (an electric post on a road verge). Then the symbols the
 * surveyor placed (stage 346): a coded one by its code, a drawn one by its
 * picture (`picture`, the symbol library's id) and name.
 */
export function usedCodes(doc: SurveyDocument, lots: PlanLots, points: readonly SurveyPoint[] = []): { code: string; meaning: string; picture?: string }[] {
  const codes = new Set<string>();
  // What each corner is lettered with: its own mark, or a mark the sketch gives it (stage 329). A numbered code is its list's code (St1 is
  // St, a stake), so the Reference explains it.
  for (const r of lots.lots)
    for (const v of r.parcel?.vertices ?? []) {
      const code = cornerCode(doc, v);
      if (code) codes.add(entryFor(doc.codes, code)?.code ?? code);
    }
  for (const f of doc.features) if (f.code.trim()) codes.add(f.code.trim());
  const box = bounds(drawnExtent(doc, new Map(points.map((p) => [p.id, p]))));
  const corners = new Set(lots.lots.flatMap((r) => r.parcel?.vertices.map((v) => v.id) ?? []));
  for (const p of points) {
    // A symbol the plan gives the point (stage 255) is what it's drawn as, so it's what the Reference lists; a lot's corner is drawn as a
    // corner whatever it's given, so there it isn't.
    const given = corners.has(p.id) ? undefined : (doc.symbols ?? []).find((x) => x.point === p.id)?.code;
    const e = lookupCode(doc.codes, given ?? codeOf(p.code));
    if (!box || !e || (e.kind !== "mark" && e.kind !== "symbol")) continue;
    if (p.e >= box.minE && p.e <= box.maxE && p.n >= box.minN && p.n <= box.maxN) codes.add(e.code);
  }
  // Placed symbols that draw: a coded one explained by the plan's own code list (it decides), else by the symbol library's name for it.
  const placedNames = new Map<string, string>();
  const pictures: { code: string; meaning: string; picture: string }[] = [];
  const byId = new Map(points.map((p) => [p.id, p]));
  for (const s of shownPlaced(doc)) {
    const entry = librarySymbol(s.symbol);
    if (!entry || !placedAt(s, byId)) continue;
    if (entry.legend === "code" && entry.code) {
      codes.add(entryFor(doc.codes, entry.code)?.code ?? entry.code);
      placedNames.set(entry.code, entry.name);
    } else if (entry.legend === "picture" && !pictures.some((x) => x.picture === entry.id)) pictures.push({ code: "", meaning: entry.name, picture: entry.id });
  }
  const out: { code: string; meaning: string; picture?: string }[] = [];
  for (const c of codes) {
    const e = lookupCode(doc.codes, c);
    if (e && !e.legend) continue;
    out.push({ code: e?.code ?? c, meaning: e?.meaning ?? placedNames.get(c) ?? "" });
  }
  // In the library's order, unknown codes last.
  const order = (c: string) => {
    const i = doc.codes.findIndex((e) => e.code === c);
    return i < 0 ? 999 : i;
  };
  return [...out.sort((a, b) => order(a.code) - order(b.code)), ...pictures];
}

/** A drawing context on a page. */
export function drawCtx(out: SceneItem[], v: Viewport, input: ComposeInput, sizes: DrawCtx["sizes"], lines: DrawCtx["lines"], slant: number, bounds: DrawCtx["bounds"] = null): DrawCtx {
  const numbers = sketchNumbers(input.document.sketch, input.points);
  const placer = input.labels ? input.labels.placer(bounds) : new Placer(null, bounds);
  placer.holds = input.document.lettering !== undefined;
  return { out, v, doc: input.document, byId: new Map(input.points.map((p) => [p.id, p])), sizes, lines, slant, placer, bounds, cramped: [], outside: [], sides: numbers.sides, written: numbers.written, within: numbers.within, answered: numbers.answered };
}

function composePanel(input: ComposeInput): ComposedSheet {
  const { template: t, document: doc } = input;
  const findings: Finding[] = [];
  const paper: PaperSize = doc.settings.paper === "auto" ? "A3" : doc.settings.paper;
  const [pa, pb] = PAPER_SIZES[paper];
  const landscape = doc.settings.orientation === "landscape";
  const { w, h } = landscape ? { w: pb, h: pa } : { w: pa, h: pb };
  const m = t.margin[paper];
  const front: SceneItem[] = [];

  front.push({ kind: "path", points: [[m, m], [w - m, m], [w - m, h - m], [m, h - m]], closed: true, width: t.lines.frame, color: "ink", layer: "SHEET" });

  let vp: { x: number; y: number; w: number; h: number };
  const columns: Column[] = [];
  if (landscape) {
    const pw = Math.min(t.panel.landscapeMax, Math.max(t.panel.landscapeMin, w * t.panel.landscapeShare));
    const x0 = w - m - pw;
    front.push({ kind: "path", points: [[x0, m], [x0, h - m]], closed: false, width: t.lines.panel, color: "ink", layer: "SHEET" });
    columns.push(new Column(x0 + 2, m + 2, pw - 4, h - m - 2));
    vp = { x: m + 6, y: m + 6, w: x0 - m - 12, h: h - 2 * m - 12 };
  } else {
    const bh = Math.min(t.panel.portraitMax, Math.max(t.panel.portraitMin, h * t.panel.portraitShare));
    const y0 = h - m - bh;
    const mid = w / 2;
    front.push({ kind: "path", points: [[m, y0], [w - m, y0]], closed: false, width: t.lines.panel, color: "ink", layer: "SHEET" });
    front.push({ kind: "path", points: [[mid, y0], [mid, h - m]], closed: false, width: t.lines.panel, color: "ink", layer: "SHEET" });
    columns.push(new Column(m + 2, y0 + 2, mid - m - 4, h - m - 2), new Column(mid + 2, y0 + 2, w - m - mid - 4, h - m - 2));
    vp = { x: m + 6, y: m + 6, w: w - 2 * m - 12, h: y0 - m - 12 };
  }

  const byId = new Map(input.points.map((p) => [p.id, p]));
  const b = bounds(sheetExtent(input, byId));
  let viewport: Viewport | null = null;
  let suggested: number | null = null;
  let scale: number | null = null;
  // The template's sizes for the sheet's own furniture (the north arrow, the scale bar, the check line), and the surveyor's lettering
  // size over them for the drawing's words (stage 359, ADR 0363).
  const plainSizes = { label: t.text.label, small: t.text.small, lotLabel: t.text.body * 1.35, body: t.text.body, heading: t.text.heading };
  const sizes = drawingText(doc.settings, plainSizes);
  const strokes = drawingLines(doc.settings, t.lines);
  const slant = doc.settings.slant ? 12 : 0;
  // One sheet's drawing: everything in the drawing area, at the viewport given, words kept within `bounds`.
  const drawPlan = (out: SceneItem[], v: Viewport, bounds: [number, number, number, number], reserve: (ctx: DrawCtx) => void = () => {}): DrawCtx => {
    const ctx = drawCtx(out, v, input, sizes, strokes, slant, bounds);
    ctx.markSize = plainSizes.small;
    reserve(ctx);
    // The symbols the surveyor placed (stage 346): their room first, so every word the plan writes keeps clear of them.
    reservePlaced(ctx);
    const first = input.lots.lots.find((r) => r.parcel && r.parcel.vertices.length >= 3)?.parcel ?? null;
    drawRoads(ctx, doc.roads);
    // The clitches' room first (stage 332), so the lines' codes are written beside them, never over them.
    reserveClitches(ctx);
    drawFeatures(ctx, first ? atPage(ctx, first.labelAt) : null);
    drawLots(ctx, input.lots, { legLabels: doc.settings.faceDimensions, highlight: doc.sheet.extractOf || null, secondDecimals: doc.settings.secondDecimals, distanceDecimals: doc.settings.distanceDecimals, scheduled: input.scheduledLegs?.keys });
    // The symbols the surveyor placed (stage 346), over the lines they open (a gate in a wall), under the corners and marks.
    drawPlacedSymbols(ctx);
    drawCorners(ctx, input.lots, { numbers: true, circles: doc.settings.noCornerCircles !== true });
    drawLoosePoints(ctx, input.points, input.lots);
    drawOwnPoints(ctx);
    // Reservation strips (stage 336, ADR 0339): the posts' line inside each, and its words outside.
    drawStrips(ctx);
    // The surveyor's clitches (stage 332, ADR 0335), across their lines and wells, before the numbers and words, which keep clear of them.
    drawClitches(ctx);
    drawSketchNumbers(ctx, input.lots, { corners: false });
    if (doc.settings.noLotLetters !== true) drawLotLabels(ctx, input.lots, { extentUnder: input.lots.lots.length === 1 ? (a) => formatArp(toArp(a, doc.settings.perchDecimals)) : null, highlight: doc.sheet.extractOf || null });
    drawAdjoining(ctx, doc.adjoining, input.lots);
    // The surveyor's dimension lines (stage 265, ADR 0273), before the words, which keep clear of them.
    drawDimensions(ctx, doc.dimensions ?? [], doc.settings.distanceDecimals);
    drawTexts(ctx, first ? atPage(ctx, first.labelAt) : null);
    drawPlacedWords(ctx);
    const furniture: DrawCtx = { ...ctx, sizes: plainSizes };
    drawSimpleNorth(furniture, v.x + v.w - 10, v.y + 12, input.crs?.kind === "local");
    drawScaleBar(furniture, v.x + 4, v.y + v.h - 6, true);
    if (v.w >= 104) drawCheckLine(furniture, v.x + 2, v.y + 6);
    // What the surveyor lined up or turned, once every label has its place (stage 371, ADR 0379).
    arrangeHere(out, doc.lettering, textQuad);
    return ctx;
  };
  // The sheets the drawing is cut into (ADR 0275), when it doesn't fit one at the scale chosen and the surveyor asked for that.
  let cut: { sheets: Sheet[]; cols: number; rows: number; parts: { sheet: Sheet; viewport: Viewport; items: SceneItem[]; ctx: DrawCtx }[] } | null = null;
  const drawings: SceneItem[][] = [];
  const contexts: DrawCtx[] = [];
  if (b) {
    suggested = suggestScale(b.maxE - b.minE, b.maxN - b.minN, vp.w, vp.h);
    scale = doc.settings.scale ?? suggested;
    if (scale === null) {
      findings.push({ code: "SCALE_TOO_LARGE_AREA", severity: "error", message: "The drawing is too large for any standard scale on this sheet.", target: { kind: "sheet" }, action: "Choose a larger sheet, or choose a scale and draw it over several sheets.", blocks: ["export"] });
    } else {
      viewport = { ...vp, scale, centreE: (b.minE + b.maxE) / 2, centreN: (b.minN + b.maxN) / 2 };
      const kmm = 1000 / scale;
      const tooBig = (b.maxE - b.minE) * kmm > vp.w || (b.maxN - b.minN) * kmm > vp.h;
      const grid = tooBig && doc.settings.severalSheets === true && doc.settings.scale !== null ? tileGrid(b, vp, scale) : null;
      // Over several sheets (ADR 0275): the grid places drawn to find those that show the drawing, up to a limit past which the scale
      // is plainly wrong; then twelve sheets at most. Fewer than two that show anything is one sheet after all.
      let refused = false;
      if (grid && grid.tiles.length > MAX_GRID_PLACES) {
        refused = true;
        findings.push({ code: "SHEETS_TOO_MANY", severity: "error", message: `At 1:${scale} the drawing spans ${grid.cols} by ${grid.rows} sheets; Farbaek draws a plan over ${MAX_SHEETS} sheets at most.`, target: { kind: "sheet" }, action: suggested ? `Use 1:${suggested} on one sheet, a smaller scale, or a larger sheet.` : "Use a smaller scale or a larger sheet.", blocks: ["export"] });
      } else if (grid && grid.tiles.length > 1) {
        const area: [number, number, number, number] = [vp.x, vp.y, vp.x + vp.w, vp.y + vp.h];
        const at = scale;
        const drawn = grid.tiles.map((g) => {
          const v: Viewport = { ...vp, scale: at, centreE: g.centreE, centreN: g.centreN };
          const raw: SceneItem[] = [];
          // Where a neighbouring sheet could continue the drawing, its match line's words: kept clear before anything is placed.
          const ctx = drawPlan(raw, v, area, (c) => gridEdges(g.col, g.row, grid.cols, grid.rows).forEach((e) => c.placer.add(matchSpot(area, e, t.text.small).quad)));
          return { g, v, ctx, items: clipItems(raw, area, 0.5) };
        });
        const shown = drawn.filter((d) => showsDrawing(d.items, area));
        if (shown.length > MAX_SHEETS) {
          refused = true;
          findings.push({ code: "SHEETS_TOO_MANY", severity: "error", message: `At 1:${scale} the drawing needs ${shown.length} sheets; Farbaek draws a plan over ${MAX_SHEETS} at most.`, target: { kind: "sheet" }, action: suggested ? `Use 1:${suggested} on one sheet, a smaller scale, or a larger sheet.` : "Use a smaller scale or a larger sheet.", blocks: ["export"] });
        } else if (shown.length >= 2) {
          const sheets = numberSheets(shown.map((d) => d.g));
          cut = { sheets, cols: grid.cols, rows: grid.rows, parts: shown.map((d, i) => ({ sheet: sheets.find((s) => s.col === d.g.col && s.row === d.g.row) ?? sheets[i]!, viewport: d.v, items: d.items, ctx: d.ctx })) };
          cut.parts.sort((p, q) => p.sheet.n - q.sheet.n);
          viewport = cut.parts[0]?.viewport ?? viewport;
          for (const p of cut.parts) {
            drawings.push(p.items);
            contexts.push(p.ctx);
          }
          findings.push({ code: "SHEETS_SPLIT", severity: "information", message: `At 1:${scale} the drawing is drawn over ${sheets.length} sheets, each with match lines to the next and a key to the sheets.`, target: { kind: "sheet" }, action: "Check each sheet. The boundaries schedule overleaf covers the whole plan.", blocks: [] });
        }
      }
      if (!cut && tooBig && !refused) {
        findings.push({ code: "DRAWING_OFF_SHEET", severity: "error", message: `At 1:${scale} the drawing doesn't fit the sheet.`, target: { kind: "sheet" }, detail: `It needs ${fmt((b.maxE - b.minE) * kmm, 0)} × ${fmt((b.maxN - b.minN) * kmm, 0)} mm; the drawing area is ${fmt(vp.w, 0)} × ${fmt(vp.h, 0)} mm.`, action: suggested ? `Use 1:${suggested}, a larger sheet, or draw it over several sheets at this scale (Sheet tab).` : "Use a larger sheet, or draw it over several sheets at this scale (Sheet tab).", blocks: ["export"] });
      }
      if (!cut) {
        const drawing: SceneItem[] = [];
        contexts.push(drawPlan(drawing, viewport, [vp.x - 4, vp.y - 4, vp.x + vp.w + 4, vp.y + vp.h + 4]));
        drawings.push(drawing);
      }
    }
  }

  const crsLine = !input.crs
    ? "Coordinate system: not set."
    : input.crs.kind === "local"
      ? `Coordinates: ${input.crs.name}.${input.crsConfirmation ? ` ${input.crsConfirmation}.` : ""}`
      : `${t.captions.grid}: ${input.crs.name}${input.crs.epsg ? ` (EPSG:${input.crs.epsg})` : ""}. ${input.crsConfirmation ? `${input.crsConfirmation}.` : "Not confirmed by a person."}`;
  const notes = [
    crsLine,
    `${BEARING_CONVENTION} Distances are horizontal grid distances in metres.`,
    scale ? `Scale 1:${fmt(scale, 0)} on ${paper}. Print at 100% (actual size): fitting to the page changes the scale.` : "",
    `Prepared with Farbaek Survey Studio (${SURVEY_ENGINE_VERSION}).`,
    input.scheduledLegs?.note ?? "",
  ].filter(Boolean);

  // One front page: the frame, the drawing (or this sheet's part of it), and the panel, with the sheet's own key when it's one of several.
  let overflow = false;
  const frontPage = (drawing: SceneItem[], part: { sheet: Sheet; viewport: Viewport } | null): SheetPage => {
    const items: SceneItem[] = [...front, ...drawing];
    const cols = columns.map((c) => new Column(c.x, c.top, c.w, c.bottom, doc.lettering));
    if (part && cut) items.push(...matchLines([vp.x, vp.y, vp.x + vp.w, vp.y + vp.h], part.sheet, cut.sheets, t.text.small, strokes.thin));
    const panels = buildPanels(input, notes, part && cut ? { self: part.sheet, sheets: cut.sheets, cols: cut.cols, rows: cut.rows } : null);
    if (landscape) {
      for (const p of panels) p(cols[0]!);
    } else {
      const split = Math.ceil(panels.length / 2);
      panels.slice(0, split).forEach((p) => p(cols[0]!));
      panels.slice(split).forEach((p) => p(cols[1]!));
    }
    for (const c of cols) items.push(...c.items);
    if (cols.some((c) => c.overflow)) overflow = true;
    items.push(plotStamp(input, w, h, m, 1.6));
    // Where the drawing is (stage 344), for the field points drawn over it once the plan is composed: after the drawing, before the panels.
    const v = part ? part.viewport : viewport;
    const area: [number, number, number, number] = part ? [vp.x, vp.y, vp.x + vp.w, vp.y + vp.h] : [vp.x - 4, vp.y - 4, vp.x + vp.w + 4, vp.y + vp.h + 4];
    const drawn = v ? { drawing: { area, end: front.length + drawing.length, viewport: v, small: t.text.small, thin: strokes.thin } } : {};
    return { widthMm: w, heightMm: h, role: "front", items, ...(part ? { viewport: part.viewport, sheet: { n: part.sheet.n, of: cut!.sheets.length } } : {}), ...drawn };
  };
  const pages: SheetPage[] = cut ? cut.parts.map((p) => frontPage(p.items, p)) : [frontPage(drawings[0] ?? [], null)];
  if (overflow) {
    findings.push({ code: "TEXT_OVERFLOW", severity: "error", message: "The sheet's text doesn't all fit in its panel.", target: { kind: "sheet" }, action: "Choose a larger sheet or landscape, or shorten the longest fields.", blocks: ["export"] });
  }
  // Words the surveyor put on the paper by hand (stage 371): on the first sheet, where they were put.
  pages[0]!.items.push(...ownWords(doc, { x: m, y: m, w: w - 2 * m, h: h - 2 * m }, t.text.body, slant, textQuad));
  if (doc.settings.overleaf) pages.push(...overleafPages(input, { w, h, m, text: t.text, frame: t.lines.frame, thin: t.lines.thin, planCaption: t.captions.planNumber }));
  commonFindings(pages, drawings, scale, findings, { inner: [m, m, w - m, h - m], ctx: contexts });
  // The panel layout draws its scale bar under every drawing, and the check line where the drawing is at least 104 mm wide.
  const barM = scale && viewport ? scaleBarMetres(scale) : null;
  const printCheck = scale && viewport ? { barMetres: barM, barMm: barM === null ? null : (barM * 1000) / scale, line: vp.w >= 104 } : null;
  return { pages, viewport, scale, suggestedScale: suggested, paper, findings, printCheck };
}

type Panel = (c: Column) => void;

function buildPanels(input: ComposeInput, notes: string[], several: { self: Sheet; sheets: readonly Sheet[]; cols: number; rows: number } | null = null): Panel[] {
  const { template: t, document: doc } = input;
  const cap = t.captions;
  const s = doc.sheet;
  const T = t.text;
  const panels: Panel[] = [];
  const area = entireAreaM2(input.lots);
  const lots = doc.lots.map(lotName).filter(Boolean);

  panels.push((c) => {
    c.text(`${cap.planNumber} ${orBlank(s.planNumber)}`, T.title, { weight: "bold", anchor: "middle", gap: 1, role: "plan-number", part: "plan-number" });
    if (lots.length) {
      const [word, names] = [lots.length === 1 ? cap.lot : "Lots", lots.join(", ")];
      c.text(`${word} ${names}`, T.heading, { weight: "bold", anchor: "middle", gap: 0.6, role: "title", part: "title", exact: [[word.length, word.length + 1 + names.length]] });
    }
    c.text(`${cap.planOf} ${orBlank(s.landName)}`, T.body, { anchor: "middle", role: "title", part: "title" });
    const where = [s.village.trim(), s.pattu.trim(), s.korale.trim(), s.gnDivision.trim() && `${s.gnDivision.trim()} GN Division`, s.dsDivision.trim() && `${s.dsDivision.trim()} DS Division`, s.district.trim() && `${s.district.trim()} District`, s.province.trim() && `${s.province.trim()} Province`].filter(Boolean).join(", ");
    c.text(`${cap.situatedAt} ${where || BLANK}`, T.body, { anchor: "middle", gap: 0.6, role: "title", part: "title" });
    if (!input.approval) c.text("DRAFT. Not certified: the plan is certified only by the licensed surveyor's signature on the printed sheet.", T.small, { color: "red", anchor: "middle" });
    c.rule(t.lines.panel);
  });

  // A plan over several sheets (ADR 0275): which sheet this is, and the key to them all with this one marked.
  if (several) {
    panels.push((c) => {
      c.text(`Sheet ${several.self.n} of ${several.sheets.length}`, T.heading, { weight: "bold" });
      const boxH = Math.min(18, ((c.w - 2) / several.cols) * several.rows);
      const top = c.reserve(boxH + 1.5);
      if (top !== null) c.items.push(...keyToSheets({ x: c.x + 1, y: top + 1, w: c.w - 2, h: boxH }, several.self, several.sheets, several.cols, several.rows, T.small, t.lines.thin));
      c.text("Each sheet continues where its match lines say.", T.small, { color: "muted" });
      c.rule(t.lines.panel);
    });
  }

  panels.push((c) => {
    c.text(cap.extent, T.heading, { weight: "bold", role: "subheading", under: "extent", part: "extent" });
    if (area !== null) {
      c.text(formatArp(toArp(area, doc.settings.perchDecimals)), T.title * 0.86, { weight: "bold", role: "extent", part: "extent" });
      c.text(`${fmt(fromSquareMetres(area, "ha"), 4)} ha, ${fmt(area, 2)} m²`, T.body, { role: "extent", part: "extent" });
      c.text(`${cap.computedArea} (coordinate method).`, T.small, { color: "muted", role: "extent", part: "extent" });
    } else {
      c.text("Not computed: the boundary isn't complete.", T.body, { color: "muted" });
    }
    if (s.statedExtent.trim()) c.text(`${cap.statedExtent}: ${s.statedExtent.trim()}`, T.body, { role: "extent", part: "extent" });
    c.rule(t.lines.panel);
  });

  panels.push((c) => {
    c.text(cap.boundaries, T.heading, { weight: "bold", role: "subheading", under: "bounded", part: "boundaries" });
    c.text(`${cap.north}: ${orBlank(s.boundaries.north)}`, T.body, { role: "bounded", part: "boundaries" });
    c.text(`${cap.east}: ${orBlank(s.boundaries.east)}`, T.body, { role: "bounded", part: "boundaries" });
    c.text(`${cap.south}: ${orBlank(s.boundaries.south)}`, T.body, { role: "bounded", part: "boundaries" });
    c.text(`${cap.west}: ${orBlank(s.boundaries.west)}`, T.body, { role: "bounded", part: "boundaries" });
    c.rule(t.lines.panel);
  });

  panels.push((c) => {
    c.text(cap.legend, T.heading, { weight: "bold", role: "subheading", under: "reference", part: "legend" });
    const used = usedCodes(doc, input.lots, input.points);
    if (used.length === 0) c.text("No codes used yet.", T.body, { color: "muted" });
    for (const e of used) {
      // A placed symbol's picture (stage 346), where a code would be, its name beside it.
      if (e.picture) {
        const top = c.y;
        c.text(e.meaning, T.body, { indent: legendPictureWidth(T.body), role: "reference", part: "legend" });
        if (c.y > top) c.items.push(...legendGlyph(e.picture, c.x + 1 + legendPictureWidth(T.body) / 2, top + (T.body * 1.32) / 2, T.body * 0.55, t.lines.thin));
        continue;
      }
      c.text(`${e.code}  ${e.meaning || "(not in the code library)"}`, T.body, { role: "reference", part: "legend", exact: [[0, e.code.length]] });
    }
    if (codesAreCommonList(doc.codes) && used.some((u) => !u.picture)) c.text("Common usage, not yet reviewed by the surveyor.", T.small, { color: "red" });
    c.rule(t.lines.panel);
  });

  panels.push((c) => {
    c.text(cap.survey, T.heading, { weight: "bold", role: "subheading", under: "dates" });
    c.text(`${cap.surveyedOn}: ${orBlank(s.surveyDate)}`, T.body, { role: "dates", part: "dates" });
    c.text(`${cap.planDate}: ${orBlank(s.planDate)}`, T.body, { role: "dates" });
    c.text(`${cap.previousPlans}: ${orBlank(s.previousPlans)}`, T.body, { role: "dates" });
    if (s.remarks.trim()) c.text(`${cap.remarks}: ${s.remarks.trim()}`, T.body, { role: "notes" });
    c.rule(t.lines.panel);
  });

  panels.push((c) => {
    c.text(cap.surveyor, T.heading, { weight: "bold", role: "subheading", under: "surveyor" });
    const p = input.surveyor;
    if (p) {
      c.text(p.name, T.body, { weight: "bold", role: "surveyor-name" });
      if (p.designation.trim()) c.text(p.designation, T.body, { role: "surveyor" });
      if (p.registration.trim()) c.text(`Registration: ${p.registration}`, T.body, { role: "surveyor" });
      if (p.address.trim()) c.text(p.address, T.small, { role: "surveyor" });
      if (p.contact.trim()) c.text(p.contact, T.small, { role: "surveyor" });
    } else c.text("Not chosen yet.", T.body, { color: "muted" });
    c.box(15, cap.signature, T.small, t.lines.thin);
    c.box(18, cap.seal, T.small, t.lines.thin, 30);
    c.rule(t.lines.panel);
  });

  if (doc.settings.permitBox) {
    panels.push((c) => {
      c.box(50, cap.permit, T.small, t.lines.thin, 75);
    });
  }

  panels.push((c) => {
    for (const n of notes) c.text(n, T.small, { color: "muted", role: "notes" });
  });
  return panels;
}

export interface OverleafStyle {
  w: number;
  h: number;
  m: number;
  text: { heading: number; body: number; tableBody: number; small: number };
  frame: number;
  thin: number;
  planCaption: string;
  /** Degrees of lean for the sheet's lettering, or 0. */
  slant?: number;
  /** Shown under the plan number on every overleaf page, e.g. "DRAFT …". */
  banner?: { text: string; color: SceneColor } | null;
  /** Extra lines after the areas: the grid, the bearing convention, the engine. */
  notes?: string[];
  /** Extents written as on the classic sheet's face: hectares to 5 decimals and "0 A. 2 R. 04.60 P.". */
  classicExtent?: boolean;
}

/**
 * The boundaries schedule overleaf: for each lot its legs (from, to, bearing,
 * distance) and area, the coordinates of every corner used, and the entire
 * land's extent. Pages break as needed, repeating each table's header.
 */
export function overleafPages(input: ComposeInput, st: OverleafStyle): SheetPage[] {
  const { document: doc } = input;
  // The same figures in the same words as the front page, so the two never read differently.
  const extentWords = (a: number) =>
    st.classicExtent ? `${hectares(a)} Hectares ( ${arpClassic(toArp(a, doc.settings.perchDecimals))} )` : `${fmt(fromSquareMetres(a, "ha"), 6)} ha, ${formatArp(toArp(a, doc.settings.perchDecimals))}`;
  const usable = input.lots.lots.filter((r) => r.parcel && r.parcel.vertices.length >= 3);
  if (usable.length === 0) return [];
  const { w, h, m } = st;
  // As the surveyor letters the schedule (stage 371, ADR 0379): a little taller at most, and never wider than its column.
  const d = dress(doc.lettering, "schedule");
  const tall = Math.min(1.4, Math.max(0.7, d.k));
  const T = { heading: st.text.heading * tall, body: st.text.body * tall, tableBody: st.text.tableBody * tall, small: st.text.small * tall };
  const worn = (s: string, size: number, font: "sans" | "mono", room: number) => {
    const { look } = d;
    const need = look ? textWidth(s, size, font, look) : 0;
    return { role: "schedule", ...d.put, ...(look && need > room ? { look: { ...look, wide: ((look.wide ?? 1) * room) / need, track: Math.min(0, look.track ?? 0) } } : {}) };
  };
  const rowH = T.tableBody * 1.55 * d.gap;
  const pages: SheetPage[] = [];
  let items: SceneItem[] = [];
  let y = 0;
  const top = m + 6;
  const bottom = h - m - 8;
  const left = m + 6;
  const right = w - m - 6;
  const span = right - left;
  const slant = st.slant ? { slant: st.slant } : {};
  const header = () => {
    items.push({ kind: "path", points: [[m, m], [w - m, m], [w - m, h - m], [m, h - m]], closed: true, width: st.frame, color: "ink", layer: "SHEET" });
    items.push({ kind: "text", x: left, y: top + T.heading, text: `${st.planCaption} ${orBlank(doc.sheet.planNumber)}`, size: T.heading, weight: "bold", font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "TITLE", ...slant, ...worn(`${st.planCaption} ${orBlank(doc.sheet.planNumber)}`, T.heading, "sans", span * 0.6) });
    items.push({ kind: "text", x: right, y: top + T.heading, text: "Boundaries schedule", size: T.heading, weight: "regular", font: "sans", anchor: "end", rotate: 0, color: "muted", layer: "TITLE", ...slant, ...worn("Boundaries schedule", T.heading, "sans", span * 0.36) });
    y = top + T.heading + 3;
    if (st.banner) {
      y += T.small * 1.4;
      items.push({ kind: "text", x: left, y, text: st.banner.text, size: T.small, weight: "regular", font: "sans", anchor: "start", rotate: 0, color: st.banner.color, layer: "TITLE" });
    }
    y += 3;
  };
  const newPage = () => {
    if (items.length) pages.push({ widthMm: w, heightMm: h, role: "overleaf", items });
    items = [];
    header();
  };
  const heading = (s: string) => {
    if (y + rowH * 3 > bottom) newPage();
    y += T.heading * 1.4;
    items.push({ kind: "text", x: left, y, text: s, size: T.heading, weight: "bold", font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "TITLE", ...slant, ...worn(s, T.heading, "sans", span) });
    y += 2;
  };
  const table = (cols: { title: string; x: number; anchor: "start" | "end" }[], rows: string[][]) => {
    // Each column's room: up to the next one, or back to the one before for a column lined up on its right.
    const rooms = cols.map((c, i) => (c.anchor === "start" ? (cols[i + 1] ? (cols[i + 1]!.anchor === "start" ? cols[i + 1]!.x - c.x : (cols[i + 1]!.x - c.x) / 2) : right - c.x) : c.x - (cols[i - 1] ? (cols[i - 1]!.anchor === "end" ? cols[i - 1]!.x : (cols[i - 1]!.x + c.x) / 2) : left)) - 1.5);
    const head = () => {
      y += rowH;
      cols.forEach((col, i) => items.push({ kind: "text", x: col.x, y, text: col.title, size: T.tableBody, weight: "bold", font: "sans", anchor: col.anchor, rotate: 0, color: "ink", layer: "TITLE", ...worn(col.title, T.tableBody, "sans", rooms[i]!) }));
      items.push({ kind: "path", points: [[left, y + 1], [right, y + 1]], closed: false, width: st.thin, color: "ink", layer: "SHEET" });
    };
    head();
    for (const r of rows) {
      if (y + rowH > bottom) {
        newPage();
        head();
      }
      y += rowH;
      r.forEach((cell, i) => items.push({ kind: "text", x: cols[i]!.x, y, text: cell, size: T.tableBody, weight: "regular", font: i === 0 ? "sans" : "mono", anchor: cols[i]!.anchor, rotate: 0, color: "ink", layer: "TITLE", ...worn(cell, T.tableBody, i === 0 ? "sans" : "mono", rooms[i]!) }));
    }
    y += 2;
  };
  const paragraph = (l: string) => {
    for (const part of wrap(l, T.body, span, "sans", d.look)) {
      if (y + rowH > bottom) newPage();
      y += T.body * 1.4 * d.gap;
      items.push({ kind: "text", x: left, y, text: part, size: T.body, weight: "regular", font: "sans", anchor: "start", rotate: 0, color: "ink", layer: "TITLE", role: "schedule", ...d.put });
    }
  };

  newPage();
  for (const r of usable) {
    const p = r.parcel!;
    heading(`Lot ${lotName(r.lot)}${r.lot.note.trim() ? ` (${r.lot.note.trim()})` : ""}`);
    table(
      [
        { title: "From", x: left, anchor: "start" },
        { title: "To", x: left + span * 0.2, anchor: "start" },
        { title: "Bearing", x: left + span * 0.66, anchor: "end" },
        { title: "Distance (m)", x: right, anchor: "end" },
      ],
      // A curve (ADR 0276) is one row, from its first point to its last, with its chord's bearing and distance; its radius and length
      // along the arc follow the table.
      p.legs.flatMap((l, i) => {
        const cv = curveOfLeg(p.curves, i, p.vertices.length);
        if (cv && !cv.first) return [];
        const to = cv ? p.vertices[cv.curve.to % p.vertices.length]! : l.to;
        const bearing = cv ? cv.curve.chordBearing : l.bearing;
        return [[l.from.pointId, to.pointId, bearing === null ? "" : formatDms(toDms(bearing, doc.settings.secondDecimals)), fmt(cv ? cv.curve.chordDistance : l.distance, doc.settings.distanceDecimals) + (cv ? " (chord)" : "")]];
      }),
    );
    for (const c of p.curves) {
      const [a, b] = [p.vertices[c.from % p.vertices.length]!, p.vertices[c.to % p.vertices.length]!];
      const through = Array.from({ length: c.to - c.from - 1 }, (_, k) => p.vertices[(c.from + 1 + k) % p.vertices.length]!.pointId).join(", ");
      paragraph(`${a.pointId} to ${b.pointId} is a circular curve through ${through}: radius ${fmt(c.radius, 3)} m, ${fmt(c.arcLength, 3)} m along the arc. The bearing and distance above are its chord's.`);
    }
    paragraph(`Area ${fmt(p.areaM2, 3)} m², ${extentWords(p.areaM2)}${p.curves.length > 0 ? ", including the curves' segments" : ""}. Perimeter ${fmt(p.perimeterM, 3)} m${p.curves.length > 0 ? ", along the arcs" : ""}.`);
  }

  const seen = new Set<string>();
  const corners = usable.flatMap((r) => r.parcel!.vertices).filter((v) => (seen.has(v.id) ? false : (seen.add(v.id), true)));
  // A reservation strip's corners (stage 336) are worked out, not surveyed: said in their row, with the strip's posts after them.
  const strips = (doc.strips ?? []).filter((x) => x.corners.some((c) => seen.has(c)));
  const madeAt = new Set(strips.flatMap((x) => x.corners));
  const byId = new Map(input.points.map((q) => [q.id, q]));
  const posts = strips.flatMap((x) => [x.from, x.to]).filter((id) => !seen.has(id) && (seen.add(id), true)).flatMap((id) => byId.get(id) ?? []);
  heading("Coordinates of the corners");
  table(
    [
      { title: "Point", x: left, anchor: "start" },
      { title: "Easting (m)", x: left + span * 0.42, anchor: "end" },
      { title: "Northing (m)", x: left + span * 0.66, anchor: "end" },
      { title: "Elevation (m)", x: left + span * 0.84, anchor: "end" },
      { title: "Code", x: right, anchor: "end" },
    ],
    [...corners, ...posts].map((p) => [p.pointId, fmt(p.e, 3), fmt(p.n, 3), p.z === null ? "" : fmt(p.z, 3), madeAt.has(p.id) ? "worked out" : (p.code ?? "")]),
  );
  for (const x of strips) {
    const name = (id: string) => byId.get(id)?.pointId ?? "?";
    paragraph(`${name(x.corners[0])} and ${name(x.corners[1])} are worked out at the outer edge of the reservation strip along ${name(x.from)} to ${name(x.to)} (${x.label || "a reservation"}), ${fmt(x.m, 2)} m outside the posts, from ${x.source}: not surveyed.`);
  }

  heading("Extent");
  const total = entireAreaM2(input.lots);
  if (total !== null) paragraph(`Entire land: ${fmt(total, 3)} m², ${extentWords(total)}, by the coordinate method on grid coordinates${input.lots.lots.some((r) => (r.parcel?.curves.length ?? 0) > 0) ? ", with the circular segments of its curves" : ""}.`);
  paragraph("1 perch = 25.29285264 m² (from the international yard); 40 perches = 1 rood; 4 roods = 1 acre.");
  if (doc.sheet.statedExtent.trim()) paragraph(`Stated extent (as given, not computed): ${doc.sheet.statedExtent.trim()}.`);
  // When the face gives the deed's extent (ADR 0252), the schedule says so beside the computed one.
  if (deedExtentFace(doc, input.lots).shown) paragraph("The front of the plan gives the extent in the deed; the extent above is computed from this survey.");
  for (const n of st.notes ?? [BEARING_CONVENTION, `Computed by ${SURVEY_ENGINE_VERSION}.`]) paragraph(n);
  pages.push({ widthMm: w, heightMm: h, role: "overleaf", items });
  // A schedule of several pages says which each is, bottom right inside the frame (stage 352), so printed pages go back in order.
  if (pages.length > 1) {
    pages.forEach((p, i) => p.items.push({ kind: "text", x: right, y: h - m - 3, text: `Page ${i + 1} of ${pages.length}`, size: T.small, weight: "regular", font: "sans", anchor: "end", rotate: 0, color: "muted", layer: "TITLE", ...slant }));
  }
  return pages;
}
