/**
 * Stage 352 (ADR 0354): printing finished. The classic sheet's scale bar and "Print at 100% (actual size)", A1 paper, the schedule's page
 * numbers, the PDF's page names, the Export step's printing steps, and the registration in the signature block when chosen. Synthetic
 * sample plans only.
 */
import { describe, expect, it } from "vitest";
import { assistContext } from "../assistant/context";
import { checkTurn } from "../assistant/check";
import type { AssistOp } from "../assistant/ops";
import { blockOutSheet, type Division } from "../blockout";
import { readCommand } from "../assistant/reader";
import { crsById } from "../crs";
import { runsText, titleSentence } from "../description";
import { STANDARD_SCALES, settingsSchema, type SurveyDocument } from "../document";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { profileFromPlan, profileSummary } from "../profile";
import { computeLots } from "../lots";
import { barMetres, PRINT_NOTE, registrationLine } from "./classic";
import { composeSheet, overleafPages, type ComposeInput, type SurveyorDetails } from "./compose";
import { quadsOverlap, textQuad } from "./draw";
import { partKey } from "./entities";
import { pageLabels, printGuide } from "./print";
import type { SceneItem, SceneText } from "./scene";
import { SRI_LANKA_CADASTRAL_V1 } from "./template";

const SLD99 = crsById("EPSG:5235")!;
const inputOf = (d: SurveyDocument, surveyor: SurveyorDetails | null = null): ComposeInput => ({ template: SRI_LANKA_CADASTRAL_V1, document: d, points: SAMPLE_POINTS, lots: computeLots(SAMPLE_POINTS, d.lots), crs: SLD99, crsConfirmation: "Confirmed by Test Person on 2026-11-15", surveyor, approval: null });
const sheetOf = (d: SurveyDocument, surveyor: SurveyorDetails | null = null) => composeSheet(inputOf(d, surveyor));
const front = (d: SurveyDocument) => sheetOf(d).pages.find((p) => p.role === "front")!;
const texts = (items: readonly SceneItem[]) => items.filter((i): i is SceneText => i.kind === "text");
const withSettings = (s: Partial<SurveyDocument["settings"]>) => {
  const d = sampleDocument();
  d.settings = { ...d.settings, ...s };
  return d;
};
const SURVEYOR: SurveyorDetails = { name: "A. Sample", designation: "Licensed Surveyor", registration: "1234", address: "1 Sample Road, Sampletown", contact: "" };

describe("the classic scale bar's length", () => {
  it("is a round length nearest 50 mm, a whole number of millimetres at every standard scale", () => {
    const want: Record<number, number> = { 100: 5, 200: 10, 250: 10, 500: 20, 1000: 50, 1250: 50, 2000: 100, 2500: 100, 4000: 200, 5000: 200, 10000: 500 };
    for (const scale of STANDARD_SCALES) {
      const m = barMetres(scale, 200)!;
      expect(m, `1:${scale}`).toBe(want[scale]);
      const mm = (m * 1000) / scale;
      expect(Number.isInteger(mm)).toBe(true);
      expect(mm).toBeGreaterThanOrEqual(40);
      expect(mm).toBeLessThanOrEqual(50);
    }
  });

  it("keeps to the room it has, and gives none when even 15 mm won't fit", () => {
    expect(barMetres(500, 30)).toBe(10);
    expect(barMetres(500, 14)).toBeNull();
  });
});

describe("the classic sheet's scale line (stage 352)", () => {
  const scaleItems = (d: SurveyDocument) => front(d).items.filter((i) => i.entity === "scale");

  it("draws a bar of four parts beside Scale:-, its figures under it and the print note, as long as the sheet says", () => {
    const d = sampleDocument();
    const sheet = sheetOf(d);
    const items = scaleItems(d);
    const bars = items.filter((i) => i.kind === "path");
    expect(bars).toHaveLength(4);
    const xs = bars.flatMap((b) => (b.kind === "path" ? b.points.map(([x]) => x) : []));
    const length = Math.max(...xs) - Math.min(...xs);
    expect(sheet.printCheck?.barMm).toBeCloseTo(length, 6);
    expect(sheet.printCheck?.barMetres).toBe(barMetres(sheet.scale!, 200));
    const words = texts(items).map((t) => t.text);
    expect(words).toContain(`${sheet.printCheck!.barMetres} m`);
    expect(words).toContain(PRINT_NOTE);
    expect(words.some((w) => w.startsWith("Scale:-"))).toBe(true);
  });

  it("overlaps none of the sheet's other words, on every paper and way up", () => {
    for (const paper of ["A4", "A3", "A2", "A1"] as const) {
      for (const orientation of ["portrait", "landscape"] as const) {
        const page = front(withSettings({ paper, orientation }));
        const mine = texts(page.items.filter((i) => i.entity === "scale"));
        const others = texts(page.items.filter((i) => i.entity !== "scale" && (i.layer === "TITLE" || i.layer === "SHEET")));
        const hit = mine.flatMap((a) => others.filter((b) => quadsOverlap(textQuad(a), textQuad(b))).map((b) => `${a.text} / ${b.text}`));
        expect(hit, `${paper} ${orientation}`).toEqual([]);
        // The bar and its words stay inside the frame.
        const xs = page.items.filter((i) => i.entity === "scale").flatMap((i) => (i.kind === "path" ? i.points.map(([x]) => x) : i.kind === "text" ? [i.x] : []));
        expect(Math.max(...xs), `${paper} ${orientation}`).toBeLessThan(page.widthMm - SRI_LANKA_CADASTRAL_V1.margin[paper]);
      }
    }
  });

  it("moves with the scale piece when the surveyor drags it", () => {
    const d = sampleDocument();
    const before = scaleItems(d).filter((i) => i.kind === "path");
    d.labelOffsets[partKey("scale")] = { dx: 7, dy: -3 };
    const after = scaleItems(d).filter((i) => i.kind === "path");
    expect(after).toHaveLength(before.length);
    after.forEach((p, i) => {
      const [a, b] = [p.kind === "path" ? p.points[0]! : [0, 0], before[i]!.kind === "path" ? before[i]!.points[0]! : [0, 0]];
      expect(a[0]! - b[0]!).toBeCloseTo(7, 9);
      expect(a[1]! - b[1]!).toBeCloseTo(-3, 9);
    });
  });

  it("says whether the check line is drawn: never on A4 portrait, where the bar is the ruler's check", () => {
    expect(sheetOf(withSettings({ paper: "A4", orientation: "portrait" })).printCheck?.line).toBe(false);
    expect(sheetOf(withSettings({ paper: "A3", orientation: "landscape" })).printCheck?.line).toBe(true);
    expect(sheetOf(withSettings({ paper: "A4", orientation: "portrait" })).printCheck?.barMm).toBeGreaterThan(0);
  });

  it("keeps the print note clear of BLOCK OUT PLAN, which is wider than PLAN, wherever the title block isn't spread", () => {
    // The block-out plan's own sheet, as the export makes it.
    const division: Division = { lot: "lot-b1", leg: 0, lines: "square", corner: 0, from: "start", by: "area", shares: [352.46, 352.46, null], rules: { id: "uda-2020" } };
    const made = blockOutSheet({ template: SRI_LANKA_CADASTRAL_V1, crs: SLD99, crsConfirmation: "Sample data: no real survey", surveyor: null, version: 3 }, sampleDocument(), SAMPLE_POINTS, division);
    if (!made.ok) throw new Error(made.error);
    const pages = [made.sheet.pages.find((p) => p.role === "front")!];
    // And the classic sheet laid out as a block-out at scales where the drawing fills its band, so the title block keeps its spacing and the
    // note shares the heading's height.
    for (const paper of ["A4", "A3", "A2", "A1"] as const) {
      for (const orientation of ["portrait", "landscape"] as const) {
        for (const scale of [100, 200, 250] as const) {
          pages.push(composeSheet({ ...inputOf(withSettings({ paper, orientation, scale })), blockOut: { engine: "Test" } }).pages.find((p) => p.role === "front")!);
        }
      }
    }
    for (const [n, page] of pages.entries()) {
      expect(texts(page.items).some((t) => t.text === "BLOCK OUT PLAN"), `page ${n}`).toBe(true);
      const mine = texts(page.items.filter((i) => i.entity === "scale"));
      expect(mine.some((t) => t.text === PRINT_NOTE), `page ${n}`).toBe(true);
      const others = texts(page.items.filter((i) => i.entity !== "scale" && (i.layer === "TITLE" || i.layer === "SHEET")));
      const hit = mine.flatMap((a) => others.filter((b) => quadsOverlap(textQuad(a), textQuad(b))).map((b) => `${a.text} / ${b.text}`));
      expect(hit, `page ${n}`).toEqual([]);
    }
  });

  it("stays on the sheet wherever the scale line itself can be dragged (stage 351), going to its left when the right has no room", () => {
    for (const [paper, orientation] of [["A4", "portrait"], ["A4", "landscape"], ["A3", "portrait"], ["A2", "landscape"]] as const) {
      const page = front(withSettings({ paper, orientation }));
      const words = texts(page.items).find((t) => t.entity === "scale" && t.text.startsWith("Scale:-"))!;
      const xs = textQuad(words).map(([x]) => x);
      const [left, right] = [SRI_LANKA_CADASTRAL_V1.margin[paper], page.widthMm - SRI_LANKA_CADASTRAL_V1.margin[paper]];
      // As far as the scale line's own words can go either way and stay inside the frame.
      for (const dx of [right - Math.max(...xs) - 1, -(Math.min(...xs) - left - 1)]) {
        const d = withSettings({ paper, orientation });
        d.labelOffsets[partKey("scale")] = { dx, dy: 0 };
        const sheet = sheetOf(d);
        const where = `${paper} ${orientation} dx ${dx.toFixed(1)}`;
        expect(sheet.findings.map((f) => f.code), where).not.toContain("TEXT_OFF_SHEET");
        expect(sheet.printCheck?.barMm, where).toBeGreaterThan(0);
        const moved = sheet.pages[0]!.items.filter((i) => i.entity === "scale");
        const all = moved.flatMap((i) => (i.kind === "path" ? i.points.map(([x]) => x) : i.kind === "text" ? textQuad(i).map(([x]) => x) : []));
        expect(Math.min(...all), where).toBeGreaterThanOrEqual(left);
        expect(Math.max(...all), where).toBeLessThanOrEqual(right);
        const bars = moved.filter((i) => i.kind === "path").length;
        expect(bars, where).toBe(4);
      }
    }
  });

  it("keeps the drawing's words off the bar when the scale piece is dragged over the drawing", () => {
    const d = sampleDocument();
    d.labelOffsets[partKey("scale")] = { dx: -20, dy: -90 };
    const page = sheetOf(d).pages[0]!;
    const rects = page.items.filter((i) => i.entity === "scale" && i.kind === "path").flatMap((i) => (i.kind === "path" ? [i.points] : []));
    expect(rects).toHaveLength(4);
    const words = texts(page.items.filter((i) => i.layer !== "TITLE" && i.layer !== "SHEET"));
    const hit = words.filter((w) => rects.some((r) => quadsOverlap(textQuad(w), r))).map((w) => w.text);
    expect(hit).toEqual([]);
  });
});

describe("A1 paper (stage 352)", () => {
  it("is a choice, laid out on 594 by 841 mm with its own margin, and never picked by itself", () => {
    expect(settingsSchema.shape.paper.safeParse("A1").success).toBe(true);
    const sheet = sheetOf(withSettings({ paper: "A1", orientation: "portrait" }));
    expect(sheet.paper).toBe("A1");
    expect([sheet.pages[0]!.widthMm, sheet.pages[0]!.heightMm]).toEqual([594, 841]);
    const frame = sheet.pages[0]!.items.find((i) => i.kind === "path" && i.layer === "SHEET");
    expect(frame?.kind === "path" ? frame.points[0] : null).toEqual([15, 15]);
    // Automatic paper stops at A2, even at a scale nothing smaller fits.
    expect(sheetOf(withSettings({ paper: "auto", scale: 100 })).paper).not.toBe("A1");
    expect(sheetOf(withSettings({ paper: "A1", template: "panel" })).paper).toBe("A1");
  });

  it("is understood when said or typed to the assistant", () => {
    for (const words of ["print on A1", "print on a one landscape"]) {
      const r = readCommand(words);
      if (r?.kind !== "output") throw new Error(`not read locally: ${words}`);
      const doc = sampleDocument();
      const ctx = assistContext({ doc, points: SAMPLE_POINTS, selection: [], recent: [], step: "plan" });
      const turn = checkTurn({ instruction: words, output: r.output, doc, points: SAMPLE_POINTS, selection: [], refs: ctx.refs, inputMethod: "voice" });
      expect(turn.ops[0], words).toMatchObject({ kind: "sheet", setting: "paper", value: "A1" });
    }
  });
});

describe("a paper change the assistant's model suggests (stage 352)", () => {
  const paperTurn = (instruction: string, value: string) => {
    const doc = sampleDocument();
    const ctx = assistContext({ doc, points: SAMPLE_POINTS, selection: [], recent: [], step: "plan" });
    const ops: AssistOp[] = [{ op: "set_sheet", setting: "paper", value, quote: instruction }];
    return checkTurn({ instruction, output: { say: "", ops }, doc, points: SAMPLE_POINTS, selection: [], refs: ctx.refs, inputMethod: "voice" });
  };

  it("is kept when the words name the paper, written or said", () => {
    for (const [words, paper] of [["print on A1", "A1"], ["print it on a one", "A1"], ["make it a three please", "A3"], ["a four landscape", "A4"], ["Prepare this plan for A3 printing", "A3"], ["use A2 paper", "A2"]] as const) {
      expect(paperTurn(words, paper).ops[0], words).toMatchObject({ kind: "sheet", setting: "paper", value: paper });
    }
  });

  it("is dropped when the words only sound like a paper: everyday speech, or a lot's name", () => {
    for (const [words, paper] of [["add a one metre wide access road", "A1"], ["draw a one way arrow on the road", "A1"], ["make a one perch reservation", "A1"], ["rename lot A1 to B1", "A1"], ["move lot A2 up", "A2"], ["add a two storey house", "A2"]] as const) {
      expect(paperTurn(words, paper).ops, words).toEqual([]);
    }
  });
});

describe("the schedule's pages and the PDF's page names (stage 352)", () => {
  it("numbers a schedule of several pages, and leaves one page unnumbered", () => {
    const d = sampleDocument();
    const style = { w: 210, h: 297, m: 8, text: { heading: 3, body: 2.4, tableBody: 2.2, small: 1.9 }, frame: 0.6, thin: 0.18, planCaption: "PLAN No." };
    const one = overleafPages(inputOf(d), style);
    expect(one).toHaveLength(1);
    expect(texts(one[0]!.items).some((t) => t.text.startsWith("Page "))).toBe(false);
    // The same schedule on short pages runs over several.
    const many = overleafPages(inputOf(d), { ...style, h: 90 });
    expect(many.length).toBeGreaterThan(1);
    many.forEach((p, i) => expect(texts(p.items).filter((t) => t.text.startsWith("Page ")).map((t) => t.text)).toEqual([`Page ${i + 1} of ${many.length}`]));
  });

  it("names the plan, its sheets and the schedule for a PDF viewer", () => {
    expect(pageLabels([{ role: "front" }])).toEqual([{ start: 0, prefix: "Plan", numbered: false }]);
    expect(pageLabels([{ role: "front" }, { role: "overleaf" }])).toEqual([
      { start: 0, prefix: "Plan", numbered: false },
      { start: 1, prefix: "Schedule", numbered: false },
    ]);
    expect(pageLabels([{ role: "front" }, { role: "front" }, { role: "overleaf" }, { role: "overleaf" }])).toEqual([
      { start: 0, prefix: "Sheet ", numbered: true },
      { start: 2, prefix: "Schedule ", numbered: true },
    ]);
  });
});

describe("the Export step's printing steps (stage 352)", () => {
  it("names the paper Farbaek chose, never the automatic setting, with the pages and the ruler's checks", () => {
    const sheet = sheetOf(withSettings({ paper: "auto", orientation: "portrait" }));
    const guide = printGuide(sheet);
    expect(guide.sheet).toBe(`${sheet.paper} portrait at 1:${sheet.scale}`);
    expect(guide.steps.join(" ")).not.toContain("auto");
    expect(guide.steps[0]).toBe(`Print on ${sheet.paper} paper, portrait. The PDF has 2 pages: the plan, then the boundaries schedule, which goes on the back.`);
    expect(guide.steps[1]).toContain("Actual size or 100%, never Fit to page");
    expect(guide.steps[2]).toBe(`Check the print with a ruler: the scale bar's ${sheet.printCheck!.barMetres} m is ${sheet.printCheck!.barMm} mm. If it isn't, the printer changed the scale: print it again at Actual size.`);
    expect(guide.steps.at(-1)).toContain("Sign the printed plan");
  });

  it("adds the check line where it's drawn, and leaves out a ruler check the sheet can't give", () => {
    const wide = printGuide(sheetOf(withSettings({ paper: "A3", orientation: "landscape", overleaf: false })));
    expect(wide.steps[0]).toBe("Print on A3 paper, landscape.");
    expect(wide.steps[2]).toContain(", and the check line is 100 mm.");
    const blank = printGuide({ pages: [{ widthMm: 210, heightMm: 297, role: "front", items: [] }], paper: "A4", scale: null, printCheck: null });
    expect(blank.sheet).toBe("A4 portrait");
    expect(blank.steps).toHaveLength(3);
    expect(blank.steps.some((s) => s.includes("ruler"))).toBe(false);
  });
});

describe("the registration in the classic signature block (stage 352)", () => {
  const signature = (d: SurveyDocument) => texts(sheetOf(d, SURVEYOR).pages[0]!.items.filter((i) => i.entity === "signature"));

  it("is left out unless chosen, as on the plans it was checked against", () => {
    const words = signature(sampleDocument()).map((t) => t.text);
    expect(words.some((w) => w.includes("1234"))).toBe(false);
  });

  it("goes under the title when chosen, with the date still last and still its field", () => {
    const sig = signature(withSettings({ registrationOnSheet: true })).sort((a, b) => a.y - b.y);
    expect(sig.map((t) => t.text).slice(0, 3)).toEqual(["A. Sample", "Licensed Surveyor", "Registration: 1234"]);
    expect(sig.at(-1)!.source).toBe("sheet.planDate");
    expect(sig.filter((t) => t.source).map((t) => t.source)).toEqual(["sheet.planDate"]);
  });

  it("is written as typed when it names itself", () => {
    expect([registrationLine("Reg. No. 1234"), registrationLine("Licence 45"), registrationLine(" 1234 ")]).toEqual(["Reg. No. 1234", "Licence 45", "Registration: 1234"]);
  });
});

describe("the earlier plan in the title sentence, after the production check (ADR 0355)", () => {
  const sentenceOn = (d: SurveyDocument) => texts(front(d).items).map((t) => t.text).join(" ");

  it("writes \"in Plan No.\" as the printed plan does, and \"depicted in\" only when the surveyor chooses it", () => {
    const plain = sampleDocument();
    expect(runsText(titleSentence(plain.sheet, plain.lots, null, plain.settings))).toContain("sub division of lot B in Plan No.SAMPLE-0 dated");
    expect(sentenceOn(plain)).not.toMatch(/\bdepicted\b/);
    const chosen = withSettings({ depictedIn: true });
    expect(runsText(titleSentence(chosen.sheet, chosen.lots, null, chosen.settings))).toContain("sub division of lot B depicted in Plan No.SAMPLE-0 dated");
    expect(sentenceOn(chosen)).toMatch(/\bdepicted\b/);
    // Stored only when on: a plan that never chose it stores nothing.
    expect(settingsSchema.safeParse({ ...plain.settings, depictedIn: false }).success).toBe(false);
    expect(settingsSchema.safeParse(chosen.settings).success).toBe(true);
  });

  it("is carried by an office profile made from the plan, as the other drafting choices are", () => {
    const body = profileFromPlan(withSettings({ depictedIn: true }), null);
    expect(body.sheet?.depictedIn).toBe(true);
    expect(profileSummary({ id: "77777777-7777-4777-8777-777777777777", name: "P", version: 1, body, updatedAt: "" })).toContain("1 drafting choice");
    expect(profileFromPlan(sampleDocument(), null).sheet?.depictedIn).toBeUndefined();
  });
});
