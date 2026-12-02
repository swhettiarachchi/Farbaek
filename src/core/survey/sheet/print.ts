/**
 * Printing a finished plan (stage 352, ADR 0354): what the Export step tells the surveyor, said from the sheet as it was composed (the
 * paper Farbaek chose, never the raw "auto" setting; the pages the PDF has; how a ruler checks the print), and the names a PDF viewer
 * gives the pages.
 */
import { fmt } from "../units";
import type { ComposedSheet } from "./compose";
import type { SheetPage } from "./scene";

export interface PrintGuide {
  /** The paper, the way up and the scale, as one phrase: "A4 portrait at 1:500". */
  sheet: string;
  /** What to do, in order. */
  steps: string[];
}

const mm = (v: number) => fmt(v, Number.isInteger(Math.round(v * 10) / 10) ? 0 : 1);

/** The printing steps for a composed sheet. */
export function printGuide(sheet: Pick<ComposedSheet, "pages" | "paper" | "scale" | "printCheck">): PrintGuide {
  const first = sheet.pages[0];
  const way = first && first.widthMm > first.heightMm ? "landscape" : "portrait";
  const fronts = sheet.pages.filter((p) => p.role === "front").length;
  const schedule = sheet.pages.filter((p) => p.role === "overleaf").length;
  const scale = sheet.scale ? `1:${fmt(sheet.scale, 0)}` : null;
  const steps: string[] = [];

  const pages =
    schedule > 0
      ? ` The PDF has ${fronts + schedule} pages: the plan${fronts > 1 ? ` on ${fronts} sheets` : ""}, then the boundaries schedule${schedule > 1 ? ` on ${schedule} pages` : ""}, which goes on the back.`
      : fronts > 1
        ? ` The plan is on ${fronts} sheets, each with its key.`
        : "";
  steps.push(`Print on ${sheet.paper} paper, ${way}.${pages}`);
  steps.push(`In the print window, choose Actual size or 100%, never Fit to page: fitting shrinks the drawing${scale ? `, and it's no longer at ${scale}` : ""}.`);

  const check = sheet.printCheck;
  const bar = check && check.barMetres !== null && check.barMm !== null ? `the scale bar's ${fmt(check.barMetres, Number.isInteger(check.barMetres) ? 0 : 1)} m is ${mm(check.barMm)} mm` : null;
  const line = check?.line ? "the check line is 100 mm" : null;
  if (bar || line) {
    steps.push(`Check the print with a ruler: ${[bar, line].filter(Boolean).join(", and ")}. If it isn't, the printer changed the scale: print it again at Actual size.`);
  }
  steps.push("Sign the printed plan. In Farbaek, approval records the surveyor's review; the signature on paper is what certifies a plan.");

  return { sheet: `${sheet.paper} ${way}${scale ? ` at ${scale}` : ""}`, steps };
}

/** One run of PDF page labels: from a page (counted from 0), the words before the number, and whether each page is numbered. */
export interface PageLabelRun {
  start: number;
  prefix: string;
  numbered: boolean;
}

/**
 * The names a PDF viewer gives the pages (stage 352): "Plan", or "Sheet 1", "Sheet 2" for a drawing over several sheets, then "Schedule",
 * or "Schedule 1", "Schedule 2" for a schedule of several pages. The front pages always come first.
 */
export function pageLabels(pages: readonly Pick<SheetPage, "role">[]): PageLabelRun[] {
  const fronts = pages.filter((p) => p.role === "front").length;
  const schedule = pages.length - fronts;
  const runs: PageLabelRun[] = [];
  if (fronts > 0) runs.push(fronts > 1 ? { start: 0, prefix: "Sheet ", numbered: true } : { start: 0, prefix: "Plan", numbered: false });
  if (schedule > 0) runs.push(schedule > 1 ? { start: fronts, prefix: "Schedule ", numbered: true } : { start: fronts, prefix: "Schedule", numbered: false });
  return runs;
}
