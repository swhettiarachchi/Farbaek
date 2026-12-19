/**
 * The assistant as a panel that acts (stage 363, ADR 0371), on the SYNTHETIC sample plan: today's date read by code, the answers about
 * the old plan, printing and the points, which changes are made at once, what a change did to the checks, and what it brings up.
 * No name, number or date here is from a real plan.
 */
import { describe, expect, it } from "vitest";
import { SAMPLE_POINTS, sampleDocument } from "../fixtures";
import { surveyDocumentSchema, type SurveyDocument } from "../document";
import type { ReadLine } from "../oldplan/lines";
import type { Finding } from "../qc";
import { buildPlan } from "../view";
import { answer, aboutPoints } from "./answer";
import { checkTurn } from "./check";
import { assistContext } from "./context";
import { describeOp } from "./describe";
import { ANSWER_TOPICS, AssistOutputSchema, type AssistOp, type AssistOutput, type PlanOp } from "./ops";
import { NEXT_WORDS, aftermath, atOnce, dayIsNear, isCopy, replaces, waitsForYou, whatNext } from "./proactive";
import { readCommand } from "./reader";

const TODAY = "2026-12-18";
const AT = "2026-12-18T10:00:00.000Z";
const view = (doc: SurveyDocument) => buildPlan({ points: SAMPLE_POINTS, document: doc, crsId: "EPSG:5235", crsConfirmation: "Confirmed (synthetic test)", surveyor: null, approval: null });

function turn(instruction: string, ops: AssistOp[], opts: { doc?: SurveyDocument; today?: string | null } = {}) {
  const doc = opts.doc ?? sampleDocument();
  const ctx = assistContext({ doc, points: SAMPLE_POINTS, selection: [], recent: [], step: "plan" });
  const output: AssistOutput = { say: "Done.", ops };
  return checkTurn({ instruction, output, doc, points: SAMPLE_POINTS, selection: [], refs: ctx.refs, inputMethod: "typed", ...(opts.today === null ? {} : { today: opts.today ?? TODAY }) });
}
/** What the local rules make of words, checked against the plan as the bar does. */
function said(words: string, doc: SurveyDocument = sampleDocument()) {
  const read = readCommand(words);
  if (read?.kind !== "output") return null;
  const ctx = assistContext({ doc, points: SAMPLE_POINTS, selection: [], recent: [], step: "plan" });
  return checkTurn({ instruction: words, output: read.output, doc, points: SAMPLE_POINTS, selection: [], refs: ctx.refs, inputMethod: "typed", today: TODAY });
}
const topics = (words: string) => (said(words)?.ops ?? []).map((o) => (o.kind === "answer" ? o.topic : o.kind));

let n = 0;
const line = (words: string, kind: ReadLine["kind"], more: Partial<ReadLine> = {}): ReadLine => ({ id: `t${++n}`, words, kind, clear: "clear", ...more });
/** The Sample with a list of an old plan's writing kept on it (SYNTHETIC lines). */
function withLines(lines: ReadLine[], change: (d: SurveyDocument) => void = () => {}): SurveyDocument {
  const d = sampleDocument();
  d.detailsRead = { at: AT, toPlace: [], legend: [], inventory: lines };
  change(d);
  expect(surveyDocumentSchema.safeParse(d).success).toBe(true);
  return d;
}
const finding = (code: string, blocks: Finding["blocks"], more: Partial<Finding> = {}): Finding => ({ code, severity: "warning", message: `${code} says so.`, target: { kind: "project" }, action: "Do the thing.", blocks, ...more });

describe("today's date", () => {
  it("is the surveyor's own day, put there by code: the operation carries no date at all", () => {
    const checked = turn("Add today's date to the survey plan.", [{ op: "set_today", field: "planDate", quote: "Add today's date to the survey plan." }]);
    expect(checked.dropped).toEqual([]);
    expect(checked.ops).toEqual([{ kind: "field", field: "planDate", value: TODAY, quote: "Add today's date to the survey plan.", today: true }]);
    // The schema gives the model nowhere to write one.
    expect(AssistOutputSchema.safeParse({ say: "", ops: [{ op: "set_today", field: "planDate", quote: "today", value: "2031-01-01" }] }).success ? Object.keys(AssistOutputSchema.parse({ say: "", ops: [{ op: "set_today", field: "planDate", quote: "today", value: "2031-01-01" }] }).ops[0]!) : []).not.toContain("value");
  });

  it("is filled in only when the surveyor said today, in words that are theirs", () => {
    // The model reaches for today though nobody said it.
    expect(turn("add the date to the plan", [{ op: "set_today", field: "planDate", quote: "add the date to the plan" }]).ops).toEqual([]);
    // A quote that isn't in the instruction.
    expect(turn("add the date", [{ op: "set_today", field: "planDate", quote: "add today's date" }]).ops).toEqual([]);
    // Sinhala and Tamil say it too.
    expect(turn("අද දිනය දාන්න", [{ op: "set_today", field: "planDate", quote: "අද දිනය දාන්න" }]).ops).toHaveLength(1);
    expect(turn("இன்று தேதி", [{ op: "set_today", field: "surveyDate", quote: "இன்று தேதி" }]).ops).toHaveLength(1);
  });

  it("is never guessed: with no day given, or one that isn't a date, nothing is filled in", () => {
    const q = "add today's date";
    expect(turn(q, [{ op: "set_today", field: "planDate", quote: q }], { today: null }).ops).toEqual([]);
    for (const bad of ["18.12.2026", "2026-13-40", "today", ""]) expect(turn(q, [{ op: "set_today", field: "planDate", quote: q }], { today: bad }).ops).toEqual([]);
    expect(turn(q, [{ op: "set_today", field: "planDate", quote: q }], { today: null }).dropped[0]!.why).toMatch(/isn't known here/);
  });

  it("can't be written by the model as a value of its own: a date that isn't in the surveyor's words is left out", () => {
    const checked = turn("add today's date", [{ op: "set_field", field: "planDate", value: "2026-12-18", quote: "add today's date" }]);
    expect(checked.ops).toEqual([]);
    expect(checked.dropped[0]!.why).toMatch(/isn't in what you said/);
  });

  it("names only the new plan's own dates, never the earlier plan's", () => {
    expect(AssistOutputSchema.safeParse({ say: "", ops: [{ op: "set_today", field: "previousPlanDate", quote: "today" }] }).success).toBe(false);
  });
});

describe("which changes are made at once", () => {
  const empty = () => {
    const d = sampleDocument();
    d.sheet.planDate = "";
    return d;
  };
  const layer: PlanOp = { kind: "layer", layer: "WALLS", visible: false, locked: null, quote: "hide the walls" };
  const today: PlanOp = { kind: "field", field: "planDate", value: TODAY, quote: "add today's date", today: true };
  const typed: PlanOp = { kind: "field", field: "village", value: "Sample Village", quote: "village Sample Village" };

  it("how the sheet looks changes at once and can be undone, whoever read the words", () => {
    expect(atOnce(layer, "reader", { doc: sampleDocument(), approved: false })).toBe(true);
    expect(atOnce(layer, "model", { doc: sampleDocument(), approved: false })).toBe(true);
    // An approved version is changed only after a look, whoever read the words.
    expect(atOnce(layer, "model", { doc: sampleDocument(), approved: true })).toBe(false);
    expect(atOnce(layer, "reader", { doc: sampleDocument(), approved: true })).toBe(false);
  });

  it("the whole sheet is laid out again only when the words name the layout", () => {
    const ops = (words: string, value: string) => turn(words, [{ op: "set_sheet", setting: "template", value, quote: words }]);
    expect(ops("use the panel layout", "panel").ops).toEqual([{ kind: "sheet", setting: "template", value: "panel", quote: "use the panel layout" }]);
    // A model reading a layout into other words is dropped, and says why.
    const tidy = ops("make the title block tidier", "panel");
    expect(tidy.ops).toEqual([]);
    expect(tidy.dropped).toEqual([{ what: "The layout", why: "The words don't say panel." }]);
    expect(ops("use the classic layout", "panel").ops).toEqual([]);
  });

  it("what the plan says waits for the surveyor's press", () => {
    for (const engine of ["reader", "model"] as const) {
      expect(atOnce(typed, engine, { doc: sampleDocument(), approved: false })).toBe(false);
      expect(atOnce({ kind: "note_add", text: "A note", quote: "note A note" }, engine, { doc: sampleDocument(), approved: false })).toBe(false);
      expect(atOnce({ kind: "remove", target: "note", index: 0, quote: "remove the note" }, engine, { doc: sampleDocument(), approved: false })).toBe(false);
      expect(atOnce({ kind: "number", setting: "scale", value: 500, quote: "scale 500" }, engine, { doc: sampleDocument(), approved: false })).toBe(false);
    }
  });

  it("today's date goes straight into a date that is empty, and never over one that stands", () => {
    expect(atOnce(today, "reader", { doc: empty(), approved: false, todaySure: true })).toBe(true);
    // A model chooses which date takes today's, so its today is always looked at first: "can I print this today?" fills nothing in.
    expect(atOnce(today, "model", { doc: empty(), approved: false, todaySure: true })).toBe(false);
    // The device's day isn't known to be today (its clock is out, or the server's day isn't known): the date is shown before it is used.
    expect(atOnce(today, "reader", { doc: empty(), approved: false, todaySure: false })).toBe(false);
    expect(atOnce(today, "reader", { doc: empty(), approved: false })).toBe(false);
    expect(describeOp(today, { doc: empty(), points: SAMPLE_POINTS, todaySure: false }).warnings).toEqual(["This is today by this device's clock, which doesn't agree with Farbaek's. Check the date before you use it."]);
    expect(describeOp(today, { doc: empty(), points: SAMPLE_POINTS, todaySure: true }).warnings).toBeUndefined();
    // The date written is said with the change.
    expect(describeOp(today, { doc: empty(), points: SAMPLE_POINTS }).text).toBe("Put today's date, 18.12.2026, in the title: plan date");
    // The sample's plan date is filled in.
    expect(atOnce(today, "reader", { doc: sampleDocument(), approved: false, todaySure: true })).toBe(false);
    expect(atOnce(today, "reader", { doc: empty(), approved: true, todaySure: true })).toBe(false);
    // A date typed from the words is a value like any other.
    expect(atOnce({ kind: "field", field: "planDate", value: TODAY, quote: "plan date 18.12.2026" }, "model", { doc: empty(), approved: false })).toBe(false);
  });

  it("on an old plan made again, today's date waits even in an empty date: its dates are the old plan's own", () => {
    const copy = withLines([line("PLAN No. SAMPLE-1", "plan_number")], (d) => {
      d.sheet.planDate = "";
      d.detailsRead!.as = "same";
    });
    expect(isCopy(copy)).toBe(true);
    expect(atOnce(today, "reader", { doc: copy, approved: false, todaySure: true })).toBe(false);
    // A plan drawn from an old plan's own figures is a copy too, whatever was listed of its writing.
    const drawn = empty();
    // Only the mark that a plan was drawn from the figures matters here.
    drawn.detailsRead = { at: "2026-12-18T10:00:00.000Z", toPlace: [], legend: [], figures: { drawn: { at: "2026-12-18T10:00:00.000Z", lots: [] } } as unknown as NonNullable<NonNullable<SurveyDocument["detailsRead"]>["figures"]> };
    expect(isCopy(drawn)).toBe(true);
    expect(atOnce(today, "reader", { doc: drawn, approved: false, todaySure: true })).toBe(false);
    expect(describeOp(today, { doc: copy, points: SAMPLE_POINTS }).warnings).toEqual(["This plan is an old plan made again, and its dates are the old plan's own. Use today's only if this date is new."]);
    // A new survey read from an old plan isn't a copy.
    const resurvey = withLines([line("PLAN No. SAMPLE-1", "plan_number")], (d) => void (d.sheet.planDate = ""));
    expect(isCopy(resurvey)).toBe(false);
    expect(atOnce(today, "reader", { doc: resurvey, approved: false, todaySure: true })).toBe(true);
  });

  it("takes the device's day as today only when it is within two days of the server's", () => {
    expect(dayIsNear("2026-12-18", "2026-12-18")).toBe(true);
    // A time zone ahead of or behind the server's.
    expect(dayIsNear("2026-12-19", "2026-12-18")).toBe(true);
    expect(dayIsNear("2026-12-16", "2026-12-18")).toBe(true);
    // A clock that was reset, or set wrong.
    expect(dayIsNear("2009-01-01", "2026-12-18")).toBe(false);
    expect(dayIsNear("2026-12-21", "2026-12-18")).toBe(false);
    // The server's day unknown, or either not a date.
    expect(dayIsNear("2026-12-18", undefined)).toBe(false);
    expect(dayIsNear("today", "2026-12-18")).toBe(false);
    expect(dayIsNear("2026-12-18", "soon")).toBe(false);
  });

  it("a turn waits when any one of its changes would", () => {
    expect(waitsForYou([layer], "model", { doc: empty(), approved: false })).toBe(false);
    expect(waitsForYou([layer, today], "reader", { doc: empty(), approved: false, todaySure: true })).toBe(false);
    // A model's today waits, and so the whole turn does.
    expect(waitsForYou([layer, today], "model", { doc: empty(), approved: false, todaySure: true })).toBe(true);
    expect(waitsForYou([layer, typed], "model", { doc: empty(), approved: false })).toBe(true);
    expect(waitsForYou([], "model", { doc: empty(), approved: false })).toBe(false);
  });
});

describe("what a change would replace", () => {
  const today: PlanOp = { kind: "field", field: "surveyDate", value: TODAY, quote: "surveyed today", today: true };

  it("is said on the card before the press, with where the old value came from", () => {
    const d = sampleDocument();
    expect(replaces(today, d)).toEqual({ was: "2026-11-15", read: false });
    expect(describeOp(today, { doc: d, points: SAMPLE_POINTS })).toMatchObject({ text: "Put today's date, 18.12.2026, in the title: survey date", warnings: ["This replaces 15.11.2026."] });
    d.provenance["sheet.surveyDate"] = { source: "ai_photo", reviewed: false };
    expect(describeOp(today, { doc: d, points: SAMPLE_POINTS }).warnings).toEqual(["This replaces 15.11.2026, which was read from the old plan or deed."]);
  });

  it("says nothing when the field is empty or keeps its words", () => {
    const d = sampleDocument();
    d.sheet.surveyDate = "";
    expect(replaces(today, d)).toBeNull();
    expect(describeOp(today, { doc: d, points: SAMPLE_POINTS }).warnings).toBeUndefined();
    d.sheet.surveyDate = TODAY;
    expect(replaces(today, d)).toBeNull();
    // Words, not only dates.
    const village: PlanOp = { kind: "field", field: "village", value: "Another Village", quote: "village Another Village" };
    expect(describeOp(village, { doc: sampleDocument(), points: SAMPLE_POINTS }).warnings).toEqual(['This replaces "Sample".']);
  });
});

describe("the owner's example requests, read without AI", () => {
  it("each reads as what it asks", () => {
    expect(said("Add today's date to the survey plan.")!.ops).toEqual([{ kind: "field", field: "planDate", value: TODAY, quote: "Add today's date to the survey plan.", today: true }]);
    expect(topics("Have you included all the details from the old survey plan I uploaded?")).toEqual(["old_plan"]);
    expect(topics("Some points are incorrect. Please identify and correct them.")).toEqual(["points"]);
    expect(topics("I need all the points in my survey plan to be placed accurately.")).toEqual(["points"]);
    expect(topics("Check whether all measurements and boundaries are accurate.")).toEqual(["checks"]);
    expect(topics("There are missing details in my plan. Can you identify them?")).toEqual(["missing"]);
    expect(topics("Please correct the dimensions and regenerate the plan.")).toContain("dimensions");
    expect(topics("Make this plan ready for printing.")).toEqual(["print"]);
    expect(topics("Generate my new survey plan.")).toEqual(["missing"]);
  });

  it("other ways of saying them read too, and near misses don't", () => {
    for (const w of ["use today's date", "today’s date", "put today's date on the plan", "date it today"]) expect(said(w)!.ops[0]).toMatchObject({ kind: "field", field: "planDate", today: true });
    for (const w of ["surveyed today", "the survey date is today"]) expect(said(w)!.ops[0]).toMatchObject({ kind: "field", field: "surveyDate", today: true });
    for (const w of ["what is missing from the old plan", "compare with the previous plan", "is everything from the old plan on the new plan", "did you transfer all the information from my old plan"]) expect(topics(w)).toEqual(["old_plan"]);
    for (const w of ["is it ready to print", "can I print it", "what stops printing", "what marks the print", "why is it marked not finished", 'what marks it "Not finished"?']) expect(topics(w)).toEqual(["print"]);
    for (const w of ["check the points", "are the points correct", "what's wrong with my points"]) expect(topics(w)).toEqual(["points"]);
    // Not a request for today's date: a date said, yesterday, a road called Today.
    for (const w of ["plan date 18.12.2026", "add yesterday's date", "add a road called today", "what is today's date"]) expect((said(w)?.ops ?? []).some((o) => o.kind === "field" && o.today)).toBe(false);
    // Moving a point is still refused, never answered as a check.
    expect(readCommand("move point 12")).toMatchObject({ kind: "output", output: { ops: [{ op: "cannot", reason: "points" }] } });
  });

  it("every question the assistant offers is read by the local rules, so its buttons work with the AI off", () => {
    for (const words of Object.values(NEXT_WORDS)) {
      const read = readCommand(words);
      expect(read, words).not.toBeNull();
      expect(read!.kind, words).toBe("output");
    }
    expect(said(NEXT_WORDS.today)!.ops[0]).toMatchObject({ field: "planDate", today: true });
    expect(topics(NEXT_WORDS.oldPlan)).toEqual(["old_plan"]);
    expect(topics(NEXT_WORDS.print)).toEqual(["print"]);
    expect(topics(NEXT_WORDS.approval)).toEqual(["missing"]);
    expect(topics(NEXT_WORDS.points)).toEqual(["points"]);
    expect(topics(NEXT_WORDS.ready)).toEqual(["print"]);
  });
});

describe("answers about the whole plan", () => {
  const base = (doc: SurveyDocument, more: Partial<Parameters<typeof answer>[1]> = {}) => ({ doc, points: SAMPLE_POINTS, findings: [] as Finding[], scale: 500, suggestedScale: 500, ...more });
  const ask = (topic: (typeof ANSWER_TOPICS)[number], input: Parameters<typeof answer>[1]) => answer({ kind: "answer", topic, lotId: null, quote: "" }, input);

  it("says there is nothing to compare when no old plan was read", () => {
    const a = ask("old_plan", base(sampleDocument()));
    expect(a.rows).toEqual([]);
    expect(a.note).toMatch(/No old plan's writing has been listed/);
    expect(a.go).toEqual({ step: "draft", label: "Open the Draft step" });
  });

  it("says so when an old plan was read but its writing was never listed, or the list doesn't hold it all", () => {
    const never = sampleDocument();
    never.detailsRead = { at: "2026-12-18T10:00:00.000Z", toPlace: [], legend: [], unlisted: ["a".repeat(64)] };
    const a = ask("old_plan", base(never));
    expect(a.rows).toEqual([["Not compared", "Every line of writing on the old plan"]]);
    expect(a.note).toMatch(/never listed/);
    expect(a.note).toMatch(/can't be approved until then/);
    expect(a.go).toEqual({ step: "draft", hash: "old-plan-transfer", label: "Open the Draft step" });
    // The surveyor's own word that they compared it is said back, never passed off as a check.
    const said = ask("old_plan", base({ ...never, detailsRead: { ...never.detailsRead!, byHand: true } }));
    expect(said.rows).toEqual([]);
    expect(said.note).toMatch(/You said you compared it with the paper yourself/);

    // Every listed line settled, and more on the paper than the list holds.
    const cut = withLines([line("SAMPLE DISTRICT", "heading")], (d) => void (d.detailsRead!.cut = true));
    const c = ask("old_plan", base(cut, { transfer: view(cut).transfer! }));
    expect(c.rows).toContainEqual(["Not compared", "Writing on the paper that the list doesn't hold"]);
    expect(c.note).toMatch(/more writing than the list holds/);
    expect(c.speak).toBe("Every listed line is settled, but the old plan has writing that isn't listed.");
    // Compared by the surveyor: said as theirs, not as every line being there.
    const theirs = withLines([line("SAMPLE DISTRICT", "heading")], (d) => void Object.assign(d.detailsRead!, { cut: true, byHand: true }));
    expect(ask("old_plan", base(theirs, { transfer: view(theirs).transfer! })).speak).toBe("Every listed line is settled, and you said you compared the rest with the paper yourself.");
    // A second scan that was never listed.
    const second = withLines([line("SAMPLE DISTRICT", "heading")], (d) => void (d.detailsRead!.unlisted = ["b".repeat(64)]));
    const s = ask("old_plan", base(second, { transfer: view(second).transfer! }));
    expect(s.rows).toContainEqual(["Not compared", "Every line of writing on one of the scans"]);
    expect(s.note).toMatch(/can't be approved until then/);
    const whole = withLines([line("SAMPLE DISTRICT", "heading")]);
    expect(ask("old_plan", base(whole, { transfer: view(whole).transfer! })).speak).toBe("Every line of the old plan is on the new plan, changed on purpose, or left off by you.");
  });

  it("lists what waits from the old plan in the paper's own words, then the counts, and where to settle it", () => {
    const doc = withLines([line("PLAN No. SAMPLE-1", "plan_number"), line("Sample Road", "road"), line("Reservation for a sample canal, 3 m wide", "note"), line("Sample Vill?ge", "title", { clear: "partly" })]);
    const report = view(doc).transfer!;
    expect(report.open).toBeGreaterThan(0);
    const a = ask("old_plan", base(doc, { transfer: report }));
    expect(a.title).toBe("Against the old plan");
    expect(a.rows.some(([state, words]) => state === "Not on the new plan" && words.startsWith("Reservation for a sample canal"))).toBe(true);
    expect(a.rows.at(-1)![0]).toBe("On the new plan");
    expect(a.note).toMatch(/can't be approved while a line waits/);
    expect(a.note).toMatch(/whether the reader copied the paper right is for your eye/);
    expect(a.go).toEqual({ step: "draft", hash: "old-plan-transfer", label: "Open the list" });
    // Nothing waiting: said plainly, with no claim that the copy is right.
    const settled = withLines([line("PLAN No. SAMPLE-1", "plan_number"), line("Sample Road", "road")]);
    const done = ask("old_plan", base(settled, { transfer: view(settled).transfer! }));
    expect(view(settled).transfer!.open).toBe(0);
    expect(done.note).not.toMatch(/can't be approved/);
    expect(done.speak).toMatch(/^Every line of the old plan is on the new plan/);
  });

  it("says what is still open with what to do, that it prints marked meanwhile, or how it prints when nothing is", () => {
    const stopped = ask("print", base(sampleDocument(), { findings: [finding("TEXT_OFF_SHEET", ["export", "approval"], { message: "A label is off the sheet.", action: "Move it back." }), finding("NO_SURVEYOR", ["approval"])] }));
    expect(stopped.rows).toEqual([["Still open", "A label is off the sheet. Move it back."]]);
    expect(stopped.note).toBe('It prints now, with "Not finished" on every page, because 1 check is still open. Settle it, and it prints without the mark.');
    const clear = ask("print", base(sampleDocument(), { findings: [finding("NO_SURVEYOR", ["approval"])], prints: "Prints on A4 portrait at 1:500." }));
    expect(clear.rows).toEqual([["The sheet", "A4 portrait at 1:500"]]);
    expect(clear.note).toBe("It's ready to print. It prints as a draft, marked so, until you approve it: 1 thing waits before approval. Press Print, and print at 100% (actual size): fitting to the page changes the scale.");
    expect(ask("print", base(sampleDocument(), { approved: true })).note).toMatch(/This is the approved version\./);
  });

  it("offers the Print press whatever is open, with the way to the checks beside it, and holds it back only where nothing is drawn", () => {
    const stopped = ask("print", base(sampleDocument(), { findings: [finding("TEXT_OFF_SHEET", ["export", "approval"])] }));
    expect(stopped.act).toBe("print");
    expect(stopped.go).toEqual({ step: "check", label: "Open the checks" });
    const empty = ask("print", base(sampleDocument(), { findings: [finding("NO_POINTS", ["export", "approval"], { message: "No points have been imported yet." })] }));
    expect(empty.act).toBeUndefined();
    expect(empty.note).toBe("There is nothing on this plan to print yet.");
    const clear = ask("print", base(sampleDocument(), { findings: [finding("NO_SURVEYOR", ["approval"])] }));
    expect(clear.act).toBe("print");
    expect(clear.go).toBeUndefined();
  });

  it("says what the checks find about the points, and that it never moves one", () => {
    const quiet = ask("points", base(sampleDocument()));
    expect(quiet.rows[0]).toEqual(["Surveyed points", String(SAMPLE_POINTS.length)]);
    expect(Number(quiet.rows[1]![1])).toBeGreaterThan(0);
    expect(quiet.note).toMatch(/The checks find nothing wrong with the points/);
    expect(quiet.note).toMatch(/the assistant never moves one/);
    expect(quiet.go).toEqual({ step: "points", label: "Open the Points step" });
    const found = ask("points", base(sampleDocument(), { findings: [finding("POINTS_NEAR_DUPLICATE", [], { target: { kind: "point", id: "x" }, message: "Points 3 and 4 are 2 mm apart." }), finding("NO_SURVEYOR", ["approval"])] }));
    expect(found.rows.slice(2)).toEqual([["To look at", "Points 3 and 4 are 2 mm apart."]]);
    expect(found.note).toMatch(/The checks found 1 thing about the points\./);
    expect(aboutPoints(finding("NO_SURVEYOR", []))).toBe(false);
    expect(aboutPoints(finding("BOUNDARY_MISSING_POINTS", []))).toBe(true);
  });

  it("answers a request to correct the dimensions with where they come from", () => {
    const a = ask("dimensions", base(sampleDocument()));
    expect(a.note).toMatch(/worked out from its points each time the plan is drawn/);
    expect(a.go?.step).toBe("points");
  });

  it("says what the checks can't know when asked whether the measurements are accurate", () => {
    expect(ask("checks", base(sampleDocument())).note).toMatch(/Whether a measurement is right is for your field book\./);
    expect(ask("checks", base(sampleDocument(), { findings: [finding("NO_SURVEYOR", ["approval"])] })).note).toMatch(/Whether a measurement is right is for your field book\./);
  });

  it("answers every topic the model may pick", () => {
    for (const topic of ANSWER_TOPICS) expect(ask(topic, base(sampleDocument())).title, topic).not.toBe("");
  });
});

describe("what a change did to the checks", () => {
  const a = finding("SHEET_MISSING_SURVEY_DATE", ["approval"], { message: "The survey date is empty" });
  const b = finding("TEXT_OFF_SHEET", ["export", "approval"], { message: "A label is off the sheet." });
  const note = finding("STATED_EXTENT_AGREES", []);

  it("says what it settled and what still stands", () => {
    expect(aftermath([a, b, note], [b, note])).toBe('That settled one check: The survey date is empty. 1 still marks the print "Not finished".');
    expect(aftermath([a], [])).toBe("That settled one check: The survey date is empty. No check marks the print or holds approval now.");
    expect(aftermath([a, b], [])).toBe("That settled 2 checks. No check marks the print or holds approval now.");
  });

  it("says what it raised", () => {
    expect(aftermath([a], [a, b])).toBe('It raised one: A label is off the sheet. 1 still marks the print "Not finished", and 1 more waits before approval.');
  });

  it("says nothing when no check that stops anything changed", () => {
    expect(aftermath([a, note], [a])).toBe("");
    expect(aftermath([], [])).toBe("");
    expect(aftermath([a], [{ ...a, message: "Worded another way" }])).toBe("");
  });
});

describe("what the assistant brings up", () => {
  const input = (doc: SurveyDocument, more: Partial<Parameters<typeof whatNext>[0]> = {}) => ({ doc, points: SAMPLE_POINTS, findings: [] as Finding[], approved: false, readOnly: false, ...more });

  it("offers today's date for a plan with none, in one press", () => {
    const d = sampleDocument();
    d.sheet.planDate = "";
    const next = whatNext(input(d));
    expect(next).toEqual([{ id: "plan-date", text: "The plan has no date under the signature. Shall I put today's?", choices: [{ label: "Use today's date", send: NEXT_WORDS.today }, { label: "Not now", dismiss: true }] }]);
    // Never where it can't be changed, and never on an approved version.
    expect(whatNext(input(d, { readOnly: true })).map((p) => p.id)).toEqual(["ready"]);
    expect(whatNext(input(d, { approved: true })).map((p) => p.id)).toEqual(["ready:approved"]);
  });

  it("never offers today's date on an old plan made again", () => {
    const copy = withLines([line("PLAN No. SAMPLE-1", "plan_number")], (d) => {
      d.sheet.planDate = "";
      d.detailsRead!.as = "same";
    });
    const next = whatNext(input(copy, { transfer: view(copy).transfer! }));
    const date = next.find((p) => p.id.startsWith("plan-date"))!;
    expect(date.id).toBe("plan-date:copy");
    expect(date.text).toMatch(/the old plan's own date/);
    expect(JSON.stringify(date.choices)).not.toMatch(/today/i);
  });

  it("puts the old plan's unsettled lines first, counted by code", () => {
    const doc = withLines([line("Reservation for a sample canal, 3 m wide", "note"), line("Sample Road", "road")]);
    const transfer = view(doc).transfer!;
    const next = whatNext(input(doc, { transfer, findings: view(doc).findings }));
    expect(next[0]!.id).toBe(`old-plan:${transfer.open}`);
    expect(next[0]!.text).toMatch(/^1 line of the old plan isn't settled on the new plan yet\./);
    expect(next[0]!.choices).toEqual([{ label: "Show me", send: NEXT_WORDS.oldPlan }, { label: "Open the list", go: "draft", hash: "old-plan-transfer" }]);
    // The finding for those lines isn't said a second time as something waiting before approval.
    expect(next.filter((p) => p.id.startsWith("approval")).every((p) => !p.text.includes("old plan"))).toBe(true);
  });

  it("says what marks a print and what waits before approval, and no more than three things", () => {
    const d = sampleDocument();
    d.sheet.planDate = "";
    const findings = [finding("TEXT_OFF_SHEET", ["export", "approval"], { message: "A label is off the sheet" }), finding("NO_SURVEYOR", ["approval"], { message: "No surveyor is chosen." }), finding("STATED_EXTENT_AGREES", [])];
    const next = whatNext(input(d, { findings }));
    expect(next.map((p) => p.id)).toEqual(["print:1", "approval:1", "plan-date"]);
    expect(next[0]!.text).toBe('The plan prints marked "Not finished" while 1 check is open. The first: A label is off the sheet.');
    expect(next[1]!.text).toBe("1 thing waits for you before the plan can be approved. The first: No surveyor is chosen.");
    const doc = withLines([line("Reservation for a sample canal, 3 m wide", "note")], (x) => void (x.sheet.planDate = ""));
    expect(whatNext(input(doc, { transfer: view(doc).transfer!, findings }))).toHaveLength(3);
  });

  it("leads to the first step when there is nothing to draw from, and says so when nothing is left", () => {
    expect(whatNext({ ...input(sampleDocument()), points: [] })).toEqual([{ id: "no-points", text: "There are no surveyed points yet, so there is nothing to draw. Bring in the survey file first.", choices: [{ label: "Open Import", go: "import" }] }]);
    const bare = sampleDocument();
    bare.lots = [];
    bare.adjoining = [];
    expect(whatNext(input(bare))[0]).toMatchObject({ id: "no-lots", choices: [{ label: "Open Lots", go: "boundary" }] });
    expect(whatNext(input(sampleDocument()))).toEqual([{ id: "ready", text: "The plan is ready to print. It prints as a draft until you approve it on the Export step.", choices: [{ label: "Check it once more", send: NEXT_WORDS.ready }] }]);
  });

  it("a question put away comes back only when the plan's state changes: its id carries the count", () => {
    const one = whatNext(input(sampleDocument(), { findings: [finding("TEXT_OFF_SHEET", ["export"])] }))[0]!.id;
    const two = whatNext(input(sampleDocument(), { findings: [finding("TEXT_OFF_SHEET", ["export"]), finding("LABELS_ON_TITLE", ["export"])] }))[0]!.id;
    expect(one).not.toBe(two);
  });
});

describe("what the model is told for routing", () => {
  it("gets counts only: never a finding's words, never a line of the old plan", () => {
    const doc = withLines([line("Reservation for a sample canal, 3 m wide", "note")]);
    const ctx = assistContext({ doc, points: SAMPLE_POINTS, selection: [], recent: [], step: "plan", facts: { oldPlanOpen: 1, stopsPrinting: 0, stopsApproval: 2 } });
    expect(ctx.plan.oldPlan).toEqual({ linesWaiting: 1 });
    expect(ctx.plan.checksThatStop).toEqual({ printing: 0, approval: 2 });
    expect(JSON.stringify(ctx.plan)).not.toMatch(/canal/);
    expect(assistContext({ doc, points: SAMPLE_POINTS, selection: [], recent: [], step: "plan", facts: { oldPlanOpen: null, stopsPrinting: 0, stopsApproval: 0 } }).plan.oldPlan).toBe("none read");
    // Without facts the plan is told as before.
    expect("oldPlan" in assistContext({ doc, points: SAMPLE_POINTS, selection: [], recent: [], step: "plan" }).plan).toBe(false);
  });
});
