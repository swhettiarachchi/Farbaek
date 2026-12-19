import { describe, expect, it } from "vitest";
import { sampleDocument, SAMPLE_POINTS } from "../fixtures";
import { SURVEY_MODES, stepsFor, type SurveyMode } from "../modes";
import type { Finding } from "../qc";
import { buildPlan } from "../view";
import {
  FRAME_WAIT_MS,
  ORIENTATIONS,
  PAPER_SETTINGS,
  PREPARE_WAIT_MS,
  PRINT_WORDS,
  copyWords,
  entityOf,
  fileNameFrom,
  fixPlace,
  frameable,
  openWords,
  paperName,
  pdfHref,
  printBlockers,
  printWay,
  printsAs,
  quickPapers,
  refusalLines,
  setOrientation,
  setPaper,
  sheetNow,
  stopsWords,
  tabAsked,
} from "./print-ready";

const BASE = "/app/survey/p1";

const stop = (code: string, kind: Finding["target"]["kind"], id?: string): Finding => ({
  code,
  severity: "error",
  message: `${code} is wrong.`,
  target: { kind, ...(id ? { id } : {}) },
  action: `Do something about ${code}.`,
  blocks: ["export", "approval"],
});

/**
 * Every family of check that stops the PDF, with what it's about as the checks themselves give it (qc.ts, the sheet's findings, the
 * clitch, strip and sketch checks), and where each is fixed.
 */
const FAMILIES: { finding: Finding; step: string; tab: string | null }[] = [
  { finding: stop("CRS_MISSING", "project"), step: "settings", tab: null },
  { finding: stop("CRS_NOT_CONFIRMED", "project"), step: "settings", tab: null },
  { finding: stop("NO_POINTS", "project"), step: "import", tab: null },
  // Its action is "import the file again with the columns the other way round".
  { finding: stop("AXES_LOOK_SWAPPED", "project"), step: "import", tab: null },
  { finding: stop("POINTS_DUPLICATE_ID", "project"), step: "points", tab: null },
  { finding: stop("POINT_OUTSIDE_CRS", "point", "pt-1"), step: "points", tab: null },
  { finding: stop("BOUNDARY_NOT_SET", "boundary"), step: "boundary", tab: null },
  { finding: stop("BOUNDARY_MISSING_POINTS", "lot", "lot-1"), step: "boundary", tab: null },
  { finding: stop("BOUNDARY_TOO_FEW", "lot", "lot-1"), step: "boundary", tab: null },
  { finding: stop("BOUNDARY_REPEATS_POINT", "lot", "lot-1"), step: "boundary", tab: null },
  { finding: stop("BOUNDARY_ZERO_LEG", "leg", "lot-1:2"), step: "boundary", tab: null },
  { finding: stop("BOUNDARY_NO_AREA", "lot", "lot-1"), step: "boundary", tab: null },
  { finding: stop("BOUNDARY_SELF_INTERSECTS", "lot", "lot-1"), step: "boundary", tab: null },
  { finding: stop("LOT_CURVE_NOT_FITTED", "leg", "lot-1:0"), step: "boundary", tab: null },
  { finding: stop("LOT_LABEL_MISSING", "lot", "lot-1"), step: "boundary", tab: null },
  { finding: stop("LOT_LABEL_DUPLICATE", "lot", "lot-1"), step: "boundary", tab: null },
  { finding: stop("LOTS_OVERLAP", "lot", "lot-1"), step: "boundary", tab: null },
  { finding: stop("LOTS_GAP", "lot", "lot-1"), step: "boundary", tab: null },
  { finding: stop("ENTIRE_AREA_MISMATCH", "boundary"), step: "boundary", tab: null },
  { finding: stop("FEATURE_MISSING_POINTS", "feature", "f-1"), step: "boundary", tab: null },
  { finding: stop("ROAD_MISSING_POINTS", "road", "r-1"), step: "boundary", tab: null },
  { finding: stop("LOT_CORNER_NOT_SURVEYED", "lot", "lot-1"), step: "boundary", tab: null },
  { finding: stop("LOT_DOUBTED", "lot", "lot-1"), step: "boundary", tab: null },
  { finding: stop("SHEET_EXTRACT_LOT", "lot", "lot-1"), step: "boundary", tab: null },
  // "Choose its leg again on the Lots step", though it's about the project.
  { finding: stop("ADJOINING_NO_LEG", "project", "adj-1"), step: "boundary", tab: null },
  // Beside the drawing: a line's points and a strip's source are given where the line is selected.
  { finding: stop("CONSTRUCTED_CORNER_MISPLACED", "feature", "f-1"), step: "plan", tab: "selection" },
  { finding: stop("CONSTRUCTED_NAME_TAKEN", "project"), step: "plan", tab: "selection" },
  { finding: stop("DIMENSION_MISSING_POINTS", "project", "dim-1"), step: "plan", tab: "selection" },
  { finding: stop("CLITCH_NO_LINE", "project", "c-1"), step: "plan", tab: "selection" },
  { finding: stop("CLITCH_OFF_ITS_LINE", "project", "c-1"), step: "plan", tab: "selection" },
  { finding: stop("STRIP_NOT_DRAWN", "project", "s-1"), step: "plan", tab: "selection" },
  { finding: stop("STRIP_NO_SOURCE", "feature", "f-1"), step: "plan", tab: "selection" },
  // The sheet's own: its paper, scale and words are on the Sheet tab.
  { finding: stop("DRAWING_OFF_SHEET", "sheet"), step: "plan", tab: "sheet" },
  { finding: stop("SCALE_TOO_LARGE_AREA", "sheet"), step: "plan", tab: "sheet" },
  { finding: stop("SHEETS_TOO_MANY", "sheet"), step: "plan", tab: "sheet" },
  { finding: stop("TEXT_OVERFLOW", "sheet"), step: "plan", tab: "sheet" },
  { finding: stop("TEXT_OFF_SHEET", "sheet"), step: "plan", tab: "sheet" },
  { finding: stop("TEXT_SCRIPT_NOT_SUPPORTED", "field", "title"), step: "plan", tab: "sheet" },
  // A check nothing else places is fixed where the plan is changed.
  { finding: stop("SOMETHING_NEW", "project"), step: "plan", tab: "selection" },
];

/** The steps the project's bar has (page.tsx), as `stepsFor` is given them. */
const ALL_STEPS = ["import", "points", "draft", "boundary", "plan", "check", "export", "history", "settings"].map((id) => ({ id }));
const barOf = (mode: SurveyMode) => stepsFor(mode, ALL_STEPS, { drawn: true, current: "plan" }).map((s) => s.id);

describe("what stops a plan from printing, and where it's fixed", () => {
  it("gives every family of check its message, what to do, and a link to the step and tab it's fixed on", () => {
    for (const { finding, step, tab } of FAMILIES) {
      expect(fixPlace(finding), finding.code).toEqual({ step, tab });
      const [b] = printBlockers([finding], { base: BASE, mode: "professional" });
      expect(b, finding.code).toBeDefined();
      expect(b!.message).toBe(finding.message);
      expect(b!.action).toBe(finding.action);
      expect(b!.href, finding.code).toBe(`${BASE}?step=${step}${tab ? `&tab=${tab}` : ""}`);
      expect(b!.link.length, finding.code).toBeGreaterThan(0);
    }
  });

  it("lists only what stops the export, in the order given", () => {
    const warn: Finding = { ...stop("LOT_LABEL_CRAMPED", "lot", "lot-1"), severity: "warning", blocks: [] };
    const approval: Finding = { ...stop("OLD_PLAN_NOT_CARRIED", "sheet"), blocks: ["approval"] };
    const out = printBlockers([warn, stop("TEXT_OVERFLOW", "sheet"), approval, stop("CRS_MISSING", "project")], { base: BASE, mode: "express" });
    expect(out.map((b) => b.code)).toEqual(["TEXT_OVERFLOW", "CRS_MISSING"]);
    expect(new Set(out.map((b) => b.id)).size).toBe(2);
    expect(printBlockers([warn, approval], { base: BASE, mode: "express" })).toEqual([]);
  });

  it("never sends anyone to the Check step, and never to a step by a name their bar doesn't show", () => {
    for (const mode of SURVEY_MODES) {
      const bar = barOf(mode);
      for (const { finding } of FAMILIES) {
        const [b] = printBlockers([finding], { base: BASE, mode });
        const where = `${mode} ${finding.code}`;
        expect(b!.href, where).not.toContain("step=check");
        expect(b!.link, where).not.toMatch(/Check step/);
        const named = /the (\w+) step/.exec(b!.link)?.[1];
        // A step named in a link is one of the bar's own, under the name the bar gives it.
        if (named) expect(bar, where).toContain(b!.step);
        if (!bar.includes(b!.step)) expect(b!.link, where).not.toMatch(/\bstep\b/);
      }
    }
  });

  it("in Express says what the link opens where Professional names the step", () => {
    const crs = stop("CRS_MISSING", "project");
    expect(printBlockers([crs], { base: BASE, mode: "professional" })[0]!.link).toBe("Fix it on the Settings step");
    expect(printBlockers([crs], { base: BASE, mode: "express" })[0]!.link).toBe("Open the project's settings");
    expect(printBlockers([crs], { base: BASE, mode: "cad" })[0]!.link).toBe("Open the project's settings");
    const lot = stop("BOUNDARY_NOT_SET", "boundary");
    expect(printBlockers([lot], { base: BASE, mode: "express" })[0]!.link).toBe("Open the lots");
    expect(printBlockers([lot], { base: BASE, mode: "cad" })[0]!.link).toBe("Fix it on the Lots step");
    // The Plan step is in every mode's bar, and its links name the tab.
    for (const mode of SURVEY_MODES) expect(printBlockers([stop("TEXT_OVERFLOW", "sheet")], { base: BASE, mode })[0]!.link).toBe("Open the Sheet tab");
  });

  it("leads the list and counts under the drawing in plain words", () => {
    const n = (count: number) => Array.from({ length: count }, () => ({ code: "LOT_DOUBTED" }));
    expect(openWords(n(1))).toBe('It prints now, marked "Not finished" on every page. One check is still open:');
    expect(openWords(n(3))).toBe('It prints now, marked "Not finished" on every page. 3 checks are still open:');
    expect(copyWords(1)).toBe('Every page is marked "Not finished", because one check is still open. Settle it, and the plan prints without the mark:');
    expect(copyWords(2)).toBe('Every page is marked "Not finished", because 2 checks are still open. Settle them, and the plan prints without the mark:');
    expect(stopsWords(n(1))).toBe('1 check is still open, so it prints marked "Not finished". Press Print to print it now and see it.');
    expect(stopsWords(n(4))).toBe('4 checks are still open, so it prints marked "Not finished". Press Print to print it now and see them.');
    expect(stopsWords(n(2))).not.toMatch(/Check step/);
    const empty = [{ code: "CRS_MISSING" }, { code: "NO_POINTS" }];
    expect(openWords(empty)).toBe("There is nothing on this plan to print yet.");
    expect(stopsWords(empty)).toMatch(/^There is nothing on this plan to print yet/);
  });

  it("prints a plan with nothing open as it is, one with checks open as a marked copy, and nothing only when nothing is on it", () => {
    expect(printsAs([])).toBe("clean");
    for (const { finding } of FAMILIES) expect(printsAs([finding]), finding.code).toBe(finding.code === "NO_POINTS" ? "nothing" : "marked");
    expect(printsAs([{ code: "LOT_DOUBTED" }, { code: "NO_POINTS" }])).toBe("nothing");
  });

  it("offers the surveyor's own word only on a lot Farbaek doubts, with why it doubts it", () => {
    const doubt: Finding = { ...stop("LOT_DOUBTED", "lot", "lot-1"), detail: "The sketch writes 5.2 perches inside it." };
    expect(printBlockers([doubt], { base: BASE, mode: "express" })[0]!.confirm).toEqual({ key: "lot:lot-1", label: "It's right as drawn", done: "The lot is confirmed as drawn.", why: "The sketch writes 5.2 perches inside it." });
    for (const { finding } of FAMILIES) if (finding.code !== "LOT_DOUBTED") expect(printBlockers([finding], { base: BASE, mode: "express" })[0]!.confirm, finding.code).toBeNull();
  });

  it("takes a tab from an address only when it's one a check is fixed on", () => {
    expect(tabAsked("?step=plan&tab=sheet")).toBe("sheet");
    expect(tabAsked("?step=plan&tab=selection")).toBe("selection");
    expect(tabAsked("?step=plan&tab=codes")).toBeNull();
    expect(tabAsked("?step=plan&tab=%3Cscript%3E")).toBeNull();
    expect(tabAsked("")).toBeNull();
  });

  it("finds nothing to stop the sample plan, and says its sheet as it prints", () => {
    const view = buildPlan({ points: SAMPLE_POINTS, document: sampleDocument(), crsId: "EPSG:5235", crsConfirmation: "Sample", surveyor: null, approval: null, version: 1 });
    const stops = printBlockers(view.findings, { base: BASE, mode: "express" });
    expect(stops.map((b) => b.code)).toEqual(view.blocksExport.map((f) => f.code));
    expect(sheetNow(view.sheet)).toMatch(/^Prints on A[1-4] (portrait|landscape) at 1:[\d,]+\.$/);
  });
});

describe("the paper, set one way", () => {
  it("offers Auto, A4 and A3 beside Print, and a larger paper only when the plan is set to it", () => {
    expect(quickPapers("auto")).toEqual(["auto", "A4", "A3"]);
    expect(quickPapers("A3")).toEqual(["auto", "A4", "A3"]);
    expect(quickPapers("A2")).toEqual(["auto", "A4", "A3", "A2"]);
    expect(quickPapers("A1")).toEqual(["auto", "A4", "A3", "A1"]);
    expect(PAPER_SETTINGS).toEqual(["auto", "A4", "A3", "A2", "A1"]);
    expect(ORIENTATIONS).toEqual(["portrait", "landscape"]);
  });

  it("names automatic with the paper it chose", () => {
    expect(paperName("auto", "A4")).toBe("Automatic (A4)");
    expect(paperName("auto", "A3", true)).toBe("Auto (A3)");
    // On a small button that isn't the one chosen, just its name.
    expect(paperName("auto", null, true)).toBe("Auto");
    expect(paperName("auto", null)).toBe("Automatic");
    expect(paperName("A3", "A3")).toBe("A3");
    expect(paperName("A3", null, true)).toBe("A3");
  });

  it("changes the same two settings the Sheet tab changes, and nothing else", () => {
    const d = sampleDocument();
    const before = structuredClone(d);
    setPaper(d, "A3");
    setOrientation(d, "landscape");
    expect(d.settings.paper).toBe("A3");
    expect(d.settings.orientation).toBe("landscape");
    expect({ ...d, settings: { ...d.settings, paper: before.settings.paper, orientation: before.settings.orientation } }).toEqual(before);
  });

  it("says the sheet a chosen paper really gives", () => {
    const d = sampleDocument();
    setPaper(d, "A3");
    setOrientation(d, "landscape");
    const view = buildPlan({ points: SAMPLE_POINTS, document: d, crsId: "EPSG:5235", crsConfirmation: "Sample", surveyor: null, approval: null, version: 1 });
    expect(sheetNow(view.sheet)).toMatch(/^Prints on A3 landscape at 1:/);
  });
});

describe("how a press goes", () => {
  it("prints from the app's own frame, and from a new tab on a touch-first device", () => {
    expect(printWay({ touchFirst: false })).toBe("frame");
    expect(printWay({ touchFirst: true })).toBe("tab");
    expect(FRAME_WAIT_MS).toBe(8000);
  });

  it("asks for the PDF to show or to keep", () => {
    expect(pdfHref(BASE, 7, true)).toBe("/app/survey/p1/export/pdf?version=7&inline=1");
    expect(pdfHref(BASE, 7, false)).toBe("/app/survey/p1/export/pdf?version=7");
    // A plan with checks still open is asked for as a marked copy.
    expect(pdfHref(BASE, 7, true, true)).toBe("/app/survey/p1/export/pdf?version=7&inline=1&unfinished=1");
    expect(pdfHref(BASE, 7, false, true)).toBe("/app/survey/p1/export/pdf?version=7&unfinished=1");
  });

  it("frames only the PDF itself, sent to be shown, that says Farbaek alone may frame it", () => {
    const ok = { status: 200, type: "application/pdf", disposition: 'inline; filename="plan-v1.pdf"', policy: "frame-ancestors 'self'", frameOptions: "SAMEORIGIN" };
    expect(frameable(ok)).toBe(true);
    expect(frameable({ ...ok, frameOptions: null })).toBe(true);
    expect(frameable({ ...ok, status: 409 })).toBe(false);
    expect(frameable({ ...ok, type: "text/html; charset=utf-8" })).toBe(false);
    expect(frameable({ ...ok, disposition: 'attachment; filename="plan-v1.pdf"' })).toBe(false);
    expect(frameable({ ...ok, frameOptions: "DENY" })).toBe(false);
    expect(frameable({ ...ok, policy: null })).toBe(false);
    expect(frameable({ ...ok, policy: "frame-ancestors 'none'" })).toBe(false);
    // Two policies arrive joined by a comma: one that refuses is enough to refuse.
    expect(frameable({ ...ok, policy: "default-src 'self'; frame-ancestors 'none', frame-ancestors 'self'" })).toBe(false);
    expect(frameable({ ...ok, policy: "frame-ancestors *" })).toBe(false);
    expect(frameable({ ...ok, policy: "default-src 'none'; frame-ancestors 'self'" })).toBe(true);
  });

  it("names the download from the server's answer, and plainly when it gives nothing usable", () => {
    expect(fileNameFrom('attachment; filename="1204-v4-draft.pdf"')).toBe("1204-v4-draft.pdf");
    expect(fileNameFrom('attachment; filename="a b/c.pdf"')).toBe("a-b-c.pdf");
    expect(fileNameFrom('attachment; filename="../../x.exe"')).toBe("survey-plan.pdf");
    expect(fileNameFrom(null)).toBe("survey-plan.pdf");
  });

  it("reads the server's refusal as lines", () => {
    expect(refusalLines("This plan can't be exported yet:\n- The title is too long. Shorten it.\n- No lots are set. Set them.")).toEqual(["This plan can't be exported yet:", "The title is too long. Shorten it.", "No lots are set. Set them."]);
    expect(refusalLines("")).toEqual([]);
    expect(refusalLines(Array.from({ length: 30 }, (_, i) => `- line ${i}`).join("\n"))).toHaveLength(12);
  });

  it("says everything in plain sentences, with no dash for a pause", () => {
    for (const text of [...Object.values(PRINT_WORDS), openWords([{ code: "A" }, { code: "B" }]), openWords([{ code: "NO_POINTS" }]), copyWords(1), copyWords(2), stopsWords([{ code: "A" }, { code: "B" }])]) {
      expect(text).not.toMatch(/[\u2014\u2013]/);
      expect(text).not.toMatch(/\bCheck step\b/);
    }
  });
});

describe("what the Selected tab opens on", () => {
  it("names the thing a check is about as the sheet names it, and nothing where the check names nothing drawn", () => {
    expect(entityOf({ kind: "lot", id: "l1" })).toBe("lot:l1");
    expect(entityOf({ kind: "feature", id: "f2" })).toBe("feature:f2");
    expect(entityOf({ kind: "road", id: "r3" })).toBe("road:r3");
    expect(entityOf({ kind: "point", id: "00000000-0000-4000-8000-000000000007" })).toBe("pt:00000000-0000-4000-8000-000000000007");
    // A leg is its lot's: the lot is selected, whatever its id holds.
    expect(entityOf({ kind: "leg", id: "l1:3" })).toBe("lot:l1");
    expect(entityOf({ kind: "leg", id: "a:b:0" })).toBe("lot:a:b");
    expect(entityOf({ kind: "leg", id: "l1" })).toBeNull();
    for (const kind of ["lot", "feature", "road", "point", "leg", "sheet", "field", "project", "boundary"] as const) expect(entityOf({ kind })).toBeNull();
    expect(entityOf({ kind: "sheet", id: "x" })).toBeNull();
    expect(entityOf({ kind: "field", id: "planDate" })).toBeNull();
  });

  it("is carried by a check fixed on the Selected tab, and by no other", () => {
    // A strip with no source is given one beside the drawing.
    const [strip] = printBlockers([stop("STRIP_NO_SOURCE", "feature", "f2")], { base: BASE, mode: "professional" });
    expect(strip).toMatchObject({ step: "plan", tab: "selection", entity: "feature:f2" });
    const [unnamed] = printBlockers([stop("STRIP_NO_SOURCE", "feature")], { base: BASE, mode: "professional" });
    expect(unnamed).toMatchObject({ step: "plan", tab: "selection", entity: null });
    // A lot's check is fixed on the Lots step: there is no tab to open on it here.
    const [onLot] = printBlockers([stop("LOTS_OVERLAP", "lot", "l1")], { base: BASE, mode: "professional" });
    expect(onLot).toMatchObject({ step: "boundary", entity: null });
    const [onSheet] = printBlockers([stop("TEXT_OVERFLOW", "sheet")], { base: BASE, mode: "professional" });
    expect(onSheet).toMatchObject({ tab: "sheet", entity: null });
    const [elsewhere] = printBlockers([stop("CRS_MISSING", "project")], { base: BASE, mode: "professional" });
    expect(elsewhere!.entity).toBeNull();
  });

  it("gives up on a save that never answers, well after a slow one would have", () => {
    expect(PREPARE_WAIT_MS).toBeGreaterThanOrEqual(30_000);
    expect(PREPARE_WAIT_MS).toBeLessThanOrEqual(120_000);
    expect(PRINT_WORDS.blockedAbove).toContain("listed above");
  });
});
