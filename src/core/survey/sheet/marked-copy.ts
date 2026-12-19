/**
 * A copy of a plan that isn't finished (stage 369, ADR 0378): the sheet as it is, printed at once for checking, with a mark nobody can
 * miss on every page. The mark is drawn before everything else on the page, so it lies under the plan and hides nothing of it, and it is
 * part of the page itself: there is no way to print the sheet without it while a check is open.
 *
 * Nothing about the plan changes. No line moves, no check is settled, and the copy is never called ready, approved or verified.
 */
import type { Finding } from "../qc";
import { textWidth, type SceneItem, type SheetPage } from "./scene";

/** The words across every page, in capitals because they are a stamp on paper. */
export const NOT_FINISHED = "NOT FINISHED";

/** How much of the page's diagonal the mark takes. */
const ACROSS = 0.66;

/** Checks that leave nothing on the sheet to print: a copy of it would be a blank page with a mark on it. */
const NOTHING_DRAWN: ReadonlySet<string> = new Set(["NO_POINTS"]);

/** Whether a plan with these checks open can be printed as a marked copy. */
export const copyPrints = (open: readonly Pick<Finding, "code">[]): boolean => !open.some((f) => NOTHING_DRAWN.has(f.code));

/** The line above the sheet's frame, on every page. */
export const copyLine = (open: number): string => `NOT FINISHED: ${open === 1 ? "1 check is" : `${open} checks are`} still open in Farbaek. For checking only. Do not sign it or give it out as the plan.`;

function marks(page: Pick<SheetPage, "widthMm" | "heightMm">, open: number): SceneItem[] {
  const { widthMm: w, heightMm: h } = page;
  const diagonal = Math.hypot(w, h);
  const size = (diagonal * ACROSS) / textWidth(NOT_FINISHED, 1);
  // Up the page from the bottom left to the top right, about the page's middle.
  const rotate = -(Math.atan2(h, w) * 180) / Math.PI;
  const line = copyLine(open);
  // In the margin above the frame, inside what an office printer can reach.
  const small = Math.min(2.6, (w * 0.9) / textWidth(line, 1));
  return [
    { kind: "text", x: w / 2, y: h / 2, text: NOT_FINISHED, size, weight: "bold", font: "sans", anchor: "middle", rotate, color: "wash", layer: "SHEET" },
    { kind: "text", x: w / 2, y: 6.4, text: line, size: small, weight: "bold", font: "sans", anchor: "middle", rotate: 0, color: "red", layer: "SHEET" },
  ];
}

/** Every page of the sheet with the mark on it. The pages given are left as they were. */
export function markedCopy(pages: readonly SheetPage[], open: number): SheetPage[] {
  return pages.map((p) => {
    const under = marks(p, open);
    return { ...p, items: [...under, ...p.items], ...(p.drawing ? { drawing: { ...p.drawing, end: p.drawing.end + under.length } } : {}) };
  });
}
