/**
 * Everything a plan's screens and exports show, computed one way: the lots,
 * the checks and the composed sheet, from the immutable points and one
 * drawing version. The approval hash covers exactly what a surveyor sees:
 * the document (with what the AI filled and whether it was reviewed), the
 * coordinates it uses and the engine version.
 */
import { canonicalize, sha256Hex } from "../trust/canonical-json";
import { crsById, type CrsRecord } from "./crs";
import { withConstructed } from "./construct";
import { correctionFindings, type PointCorrection } from "./corrections";
import { placedFindings } from "./symbols/placed";
import { drawnPointIds, usedPointIds, type SurveyDocument } from "./document";
import { fieldPointsFinding, onPlanIds, planPartOf, printsFieldPoints } from "./field-points";
import { computeLots, type PlanLots } from "./lots";
import { againstFindings, againstPlan, type AgainstPlan } from "./oldplan/against-plan";
import { takenBackFindings } from "./oldplan/take-back";
import { PARTS_MAX, letterParts, plainer } from "./lettering/dress";
import { listGap, transferFinding, transferReport, type TransferReport } from "./oldplan/transfer";
import type { ParcelResult, SurveyPoint } from "./parcel";
import { blocked, checkSurvey, SEVERITY_ORDER, type Finding } from "./qc";
import { composeSheet, type ComposedSheet, type SurveyorDetails } from "./sheet/compose";
import { withFieldPoints } from "./sheet/field-points";
import { SRI_LANKA_CADASTRAL_V1 } from "./sheet/template";
import { SURVEY_ENGINE_VERSION } from "./version";

export interface PlanInput {
  points: readonly SurveyPoint[];
  document: SurveyDocument;
  crsId: string;
  /** Who confirmed the CRS and when, already in words; null when nobody has. */
  crsConfirmation: string | null;
  surveyor: SurveyorDetails | null;
  approval: { by: string; at: string } | null;
  /** The drawing version this plan is, for the plot stamp; absent for previews of unsaved edits. */
  version?: number;
  /** The corrections to the points (stage 345), which `points` already carry: here only so the checks can say which were corrected. */
  corrections?: readonly PointCorrection[];
  /** The server's record that the points were imported from an old plan's printed figures (stage 360): the checks then say so. */
  pointsFromOldPlan?: boolean;
}

export interface PlanView {
  crs: CrsRecord | null;
  lots: PlanLots;
  /** The one lot's parcel when the plan has exactly one (or is an extract of one), for single-parcel exports. */
  parcel: ParcelResult | null;
  findings: Finding[];
  sheet: ComposedSheet;
  blocksExport: Finding[];
  /**
   * The export blockers that concern the coordinates or the lots themselves,
   * not the printed sheet: these alone hold back the GeoJSON, which has no
   * sheet. A missing lot doesn't, since the points still export.
   */
  blocksData: Finding[];
  blocksApproval: Finding[];
  /** What the field points drew (stage 344): how many marked, and whether there were too many to mark or to number. Absent without the setting. */
  fieldPoints?: { drawn: number; tooMany: boolean; labelsLeftOff: boolean };
  /** The sheet set beside the old plan it was read from, line by line (stage 361): absent when the plan keeps no list of an old plan's writing. */
  transfer?: TransferReport;
  /** The old plan's printed figures beside the survey's own (stage 366): absent when the plan keeps none, or was drawn from them. */
  against?: AgainstPlan;
}

/**
 * A plan's lots worked out and its sheet composed. Letters are drawn as lines and curves (stage 371), and a plan can ask for more of them
 * than can be drawn and printed: thousands of points in the tables overleaf, in a finely drawn font. Then the tables, and if that isn't
 * enough every word, are laid out again in the sheet's own font, the same on the screen as in print, and the checks say so.
 */
function laidOut(input: PlanInput) {
  const l = input.document.lettering;
  const made = composedOf(input);
  if (!l || letterParts(made.sheet.pages) <= PARTS_MAX) return { ...made, plainer: null };
  const tables = composedOf({ ...input, document: { ...input.document, lettering: plainer(l, "tables") } });
  if (letterParts(tables.sheet.pages) <= PARTS_MAX) return { ...tables, plainer: "tables" as const };
  return { ...composedOf({ ...input, document: { ...input.document, lettering: plainer(l, "all") } }), plainer: "all" as const };
}

/** What's said of a plan whose letters were too many to draw, or null. */
const plainerFinding = (which: "tables" | "all" | null): Finding | null =>
  which && {
    code: "LETTERS_TOO_MANY",
    severity: "information",
    message: which === "tables" ? "The tables overleaf are in the sheet's own font: they hold too many letters to draw in the one you chose." : "This plan's words are in the sheet's own font: the one you chose is too finely drawn for this many words.",
    target: { kind: "sheet" },
    action: which === "tables" ? "Nothing to do. The rest of the plan is lettered as you set it." : "Choose a font with plainer letters on the Text tab, such as CAD Simplex.",
    blocks: [],
  };

function composedOf(input: PlanInput) {
  const crs = crsById(input.crsId);
  const shown = input.document;
  // The plan is worked out without its field points (stage 344, ADR 0346), which are drawn over it afterwards: its lots, labels, scale and
  // checks are the same whether they're shown or hidden.
  const doc = planPartOf(shown);
  // Constructed corners (ADR 0270), worked out from the surveyed points. A lot's corners are surveyed, except at a reservation strip's
  // outer edge (stage 336, ADR 0339), worked out from them; the checks stop any other constructed corner in a lot.
  const points = withConstructed(input.points, doc);
  const lots = computeLots(points, doc.lots);
  const single = doc.sheet.extractOf ? lots.lots.find((r) => r.lot.id === doc.sheet.extractOf) : lots.lots.length === 1 ? lots.lots[0] : undefined;
  const parcel = single?.parcel ?? null;
  // A plan that draws nothing yet is laid out round its surveyed points while they're shown, as a CAD drawing opens on an import.
  const empty = printsFieldPoints(shown) && drawnPointIds(doc).size === 0;
  const composed = composeSheet({ template: SRI_LANKA_CADASTRAL_V1, document: doc, points, lots, crs, crsConfirmation: input.crsConfirmation, surveyor: input.surveyor, approval: input.approval, version: input.version, ...(empty ? { extentWhenEmpty: input.points } : {}) });
  const field = shown.fieldPoints ? withFieldPoints(composed, shown, input.points, onPlanIds(doc, input.points)) : null;
  return { crs, shown, doc, points, lots, parcel, sheet: field ? field.sheet : composed, composed, field };
}

/** The sheet alone, without the checks: for a change that has to see what it comes to before it's kept (stage 371). */
export const planSheet = (input: PlanInput): ComposedSheet => laidOut(input).sheet;

export function buildPlan(input: PlanInput): PlanView {
  const { crs, shown, doc, points, lots, parcel, sheet, composed, field, plainer: letters } = laidOut(input);
  const drawnPlainer = plainerFinding(letters);
  const said = field ? fieldPointsFinding(shown, field.drawn, field.tooMany) : null;
  // The sheet as it will print, set beside the old plan's own writing (stage 361, ADR 0368): what isn't carried is one of the checks.
  const transfer = transferReport(doc, sheet.pages);
  const notCarried = transferFinding(transfer, listGap(doc));
  // The figures the old plan prints, beside the survey's own (stage 366, ADR 0374): only compared, and only where the points are a survey's.
  const against = input.pointsFromOldPlan === true ? null : againstPlan(doc, input.points);
  const findings = [...checkSurvey({ points, crs, crsConfirmed: input.crsConfirmation !== null, document: doc, lots, surveyorProfile: input.surveyor !== null, pointsFromOldPlan: input.pointsFromOldPlan === true }), ...composed.findings, ...(drawnPlainer ? [drawnPlainer] : []), ...(said ? [said] : []), ...correctionFindings(input.points, input.corrections ?? []), ...placedFindings(doc, input.points, drawnSymbols(composed)), ...(notCarried ? [notCarried] : []), ...againstFindings(against, doc.kept), ...takenBackFindings(doc)].sort(
    (x, y) => SEVERITY_ORDER.indexOf(x.severity) - SEVERITY_ORDER.indexOf(y.severity),
  )
  // What a plan can't be printed clean with, it can't be approved with either (stage 369, ADR 0378).
  .map((f) => (f.blocks.includes("export") && !f.blocks.includes("approval") ? { ...f, blocks: [...f.blocks, "approval" as const] } : f));
  const blocksExport = blocked(findings, "export");
  const blocksData = blocksExport.filter((f) => f.target.kind !== "sheet" && f.target.kind !== "field" && f.code !== "BOUNDARY_NOT_SET");
  return { crs, lots, parcel, findings, sheet, blocksExport, blocksData, blocksApproval: blocked(findings, "approval"), ...(field ? { fieldPoints: { drawn: field.drawn, tooMany: field.tooMany, labelsLeftOff: field.labelsLeftOff } } : {}), ...(transfer ? { transfer } : {}), ...(against ? { against } : {}) };
}

/** The placed symbols a composed sheet drew, on any of its pages (stage 346): the others are outside every drawing. */
function drawnSymbols(sheet: ComposedSheet): Set<string> {
  return new Set(sheet.pages.flatMap((p) => p.items.flatMap((i) => (i.layer === "SYMBOLS" && i.entity?.startsWith("sym:") ? [i.entity.slice(4)] : []))));
}

/** The SHA-256 of what a surveyor approves: canonical JSON (RFC 8785) of the document, the CRS and every point it uses. */
export async function approvalHash(input: { document: SurveyDocument; crsId: string; points: readonly SurveyPoint[] }): Promise<string> {
  // While the field points are shown every surveyed point prints, so the approval covers every one (stage 344); otherwise those it uses.
  const used = printsFieldPoints(input.document) ? new Set(input.points.map((p) => p.id)) : usedPointIds(input.document);
  const points = input.points
    .filter((p) => used.has(p.id))
    .map((p) => ({ id: p.id, point: p.pointId, e: p.e, n: p.n, z: p.z, code: p.code }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // A document with no kept near misses, no planning rules and no sketch readings hashes as one saved before those fields existed,
  // so earlier approvals still match.
  // The same for the code grammar while it's Farbaek's own (ADR 0243).
  const { kept, rules, sketch, grammar, ...rest } = input.document;
  const document = { ...rest, ...(kept.length > 0 ? { kept } : {}), ...(rules ? { rules } : {}), ...(sketch ? { sketch } : {}), ...(grammar && grammar !== "farbaek" ? { grammar } : {}) };
  return sha256Hex(canonicalize({ engine: SURVEY_ENGINE_VERSION, crs: input.crsId, document, points }));
}
