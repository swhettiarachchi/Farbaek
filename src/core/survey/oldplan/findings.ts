/**
 * What the plan's checks say about an old plan's printed figures (stage 360, ADR 0365). A plan drawn from them says so on every
 * page that lists its checks: its points were worked out from another plan's figures, not measured. Each sentence is from the
 * tested checks in figures.ts, on the figures as they stand on the plan's record now.
 */
import type { SurveyDocument } from "../document";
import type { Finding } from "../qc";
import { fmt, formatArp, toArp } from "../units";
import { CROSSES_WHY, EXTENT_AGREES_PCT, checkFigures, lotName, type LotCheck } from "./figures";

/** A drawn plan's figures stay as they were when it was drawn, since its points came from them. */
const AFTER_DRAWN = "If a figure is wrong, start another plan from the old plan and correct it before drawing.";

/** Whether a project's points came from an old plan's figures: the server's record of the import says so, whatever the plan's document holds. */
export const fromOldPlanFigures = (sources: readonly { settings: Record<string, unknown> }[]): boolean => sources.some((s) => s.settings.oldPlanFigures === true);

/**
 * `fromFigures` is the server's own record that the project's points were imported from an old plan's figures. It holds even where
 * the plan's document no longer carries the mark: an earlier version brought back, or a draw that put the points in and then failed.
 */
export function oldFigureFindings(doc: SurveyDocument, pointCount: number, fromFigures = false): Finding[] {
  const record = doc.detailsRead?.figures;
  const out: Finding[] = [];
  const marked = record?.drawn !== undefined;
  if (!marked && fromFigures) {
    out.push({
      code: "PLAN_FROM_OLD_FIGURES",
      severity: "professional_review",
      message: "This plan's points were worked out from the bearings and distances an old plan prints, from an assumed starting point. They weren't measured on the ground.",
      target: { kind: "project" },
      detail: "It shows the land as the old plan records it, on local coordinates: its place on a grid isn't known.",
      action: "Check every side against the old plan. A new survey plan needs the land surveyed: this one is a copy of the old plan's figures.",
      blocks: [],
    });
    return out;
  }
  if (!record || record.lots.length === 0) return out;
  const checks = checkFigures(record);
  const names = record.lots.map((_, i) => lotName(record, i));
  if (!record.drawn) {
    // Kept as a record beside a survey's own points, or still waiting to be checked and drawn from.
    if (pointCount === 0)
      out.push({
        code: "OLD_FIGURES_WAITING",
        severity: "information",
        message: `The old plan's bearings and distances for ${record.lots.length === 1 ? `lot ${names[0]}` : `${record.lots.length} lots`} are kept with this plan, not yet drawn.`,
        target: { kind: "project" },
        action: "Check them against the paper on the Draft step, then draw the plan from them.",
        blocks: [],
      });
    return out;
  }
  const drawn = new Set(record.drawn.lots);
  out.push({
    code: "PLAN_FROM_OLD_FIGURES",
    severity: "professional_review",
    message: `This plan's points were worked out from the bearings and distances an old plan prints (${record.drawn.lots.length === 1 ? `lot ${record.drawn.lots[0]}` : `lots ${record.drawn.lots.join(", ")}`}), from an assumed starting point. They weren't measured on the ground.`,
    target: { kind: "project" },
    detail: `It shows the land as the old plan records it, on local coordinates: its place on a grid isn't known.${record.north ? ` The old plan gives its north as: ${record.north}.` : " The old plan doesn't say which north its bearings are from."}`,
    action: "Check every side against the old plan on the Draft step. A new survey plan needs the land surveyed: this one is a copy of the old plan's figures.",
    blocks: [],
  });
  for (const [i, lot] of record.lots.entries()) {
    const name = names[i]!;
    if (!drawn.has(name)) continue;
    const check = checks[i]!;
    const differing = lot.legs.filter((g) => !g.checked && g.other !== undefined).length;
    if (differing > 0)
      out.push({
        code: "OLD_FIGURES_READS_DIFFER",
        severity: "warning",
        message: `Lot ${name} is drawn from figures the two copies of the old plan give differently on ${differing} ${differing === 1 ? "side" : "sides"}.`,
        target: { kind: "project" },
        action: `Compare those sides with the paper on the Draft step, and tick each one that is right. ${AFTER_DRAWN}`,
        blocks: [],
      });
    if (check.closes === "beyond_rounding" && check.misclosure)
      out.push({
        code: "OLD_FIGURES_DONT_CLOSE",
        severity: "warning",
        message: `Lot ${name}'s figures from the old plan miss closing by ${fmt(check.misclosure.linear, 3)} m, more than their rounding explains (${fmt(check.misclosure.roundingM, 3)} m).`,
        target: { kind: "project" },
        detail: check.hint ? `Side ${check.hint.leg + 1}'s ${check.hint.what} alone would explain it, at about ${check.hint.wouldClose}: look there on the paper first.` : "No single figure explains it: a figure is misread, or the old plan's own figures don't close.",
        action: `Check the lot's sides against the paper on the Draft step. Nothing was adjusted to make it close. ${AFTER_DRAWN}`,
        blocks: [],
      });
    if (check.areaDiffPct !== null && check.areaDiffPct > EXTENT_AGREES_PCT && check.areaM2 !== null && check.stated)
      out.push({
        code: "OLD_FIGURES_AREA_DIFFERS",
        severity: "warning",
        message: `Lot ${name}'s figures enclose ${fmt(check.areaM2, 1)} m², and the old plan prints ${check.stated.text} for it (${fmt(check.stated.m2, 1)} m²): ${fmt(check.areaDiffPct, 1)}% apart.`,
        target: { kind: "project" },
        action: `Check the lot's sides and its printed extent against the paper on the Draft step. ${AFTER_DRAWN}`,
        blocks: [],
      });
  }
  return out;
}

/**
 * How a lot's figures close, said for the surveyor checking them: the miss, and what the rounding of the printed figures could
 * explain. A sentence about the figures as they stand, never a promise about the land.
 */
export function closureSentence(check: LotCheck): string {
  if (check.sides === 0) return "No sides were read for it.";
  if (check.crosses) return CROSSES_WHY;
  if (!check.misclosure || check.closes === null) {
    if (check.unread > 0) return `Its closure can't be worked out yet: ${check.unread} ${check.unread === 1 ? "side has" : "sides have"} no bearing or distance Farbaek can read for certain.`;
    if (check.needsUnit) return "Its closure can't be worked out yet: the unit of its distances isn't known.";
    if (!check.corners.ok) return `Its closure can't be worked out yet. ${check.corners.why}`;
    return "Its closure can't be worked out yet.";
  }
  const miss = `${fmt(check.misclosure.linear, 3)} m`;
  const room = `${fmt(check.misclosure.roundingM, 3)} m`;
  const round = check.perimeterM !== null ? ` over a perimeter of ${fmt(check.perimeterM, 2)} m` : "";
  if (check.closes === "exactly") return `Its figures close exactly${round}.`;
  if (check.closes === "within_rounding") return `Its figures miss closing by ${miss}${round}, which the rounding of the printed figures explains (up to ${room}).`;
  const first = `Its figures miss closing by ${miss}${round}. The rounding of the printed figures explains up to ${room}.`;
  return check.hint
    ? `${first} Side ${check.hint.leg + 1}'s ${check.hint.what} alone would explain it, at about ${check.hint.wouldClose}: look there on the paper first.`
    : `${first} No single figure explains it: a figure is misread, or the old plan's own figures don't close.`;
}

/** What the two copies made of the plan's own words for its unit, its north or its scale, where they aren't the same. Empty when they are. */
export function copiesSaid(what: "unit" | "north" | "scale", said: string, other: string | undefined): string {
  if (other === undefined) return "";
  const name = what === "unit" ? "the unit of its distances" : what === "north" ? "its north" : "its scale";
  return other === "" || said === "" ? `Only one of the two copies found ${name} ("${said || other}").` : `The two copies give ${name} differently: "${said}" and "${other}".`;
}

/** The area a lot's figures enclose beside the extent the plan prints for it. Empty until the area can be worked out. */
export function areaSentence(check: LotCheck): string {
  if (check.areaM2 === null) return "";
  const area = `${fmt(check.areaM2, 1)} m\u00b2 (${formatArp(toArp(check.areaM2))})`;
  if (!check.stated || check.areaDiffPct === null) return `The area its figures enclose is ${area}. The plan prints no extent for it that Farbaek can read, so there is nothing to set it against.`;
  const diff = Math.abs(check.areaM2 - check.stated.m2);
  return check.areaDiffPct <= EXTENT_AGREES_PCT
    ? `The area its figures enclose is ${area}. The plan prints ${check.stated.text}: they agree within ${EXTENT_AGREES_PCT}%.`
    : `The area its figures enclose is ${area}. The plan prints ${check.stated.text}: they differ by ${fmt(diff, 1)} m\u00b2 (${fmt(check.areaDiffPct, 1)}%).`;
}
