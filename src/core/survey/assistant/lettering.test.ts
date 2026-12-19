/** Lettering changed in words (stage 371): the brief's own examples, read by the rules, checked, and put on a plan. */
import { describe, expect, it } from "vitest";
import { saysLettering } from "./letter-reader";
import { canonicalize } from "../../trust/canonical-json";
import { surveyDocumentSchema, type SurveyDocument } from "../document";
import { LETTERING_PRESETS } from "../lettering/presets";
import { styleOf } from "../lettering/dress";
import { lineBeside, type LetterTools } from "../lettering/edit";
import type { SceneText } from "../sheet/scene";
import { sampleInput } from "../lettering/fixture";
import { planSheet } from "../view";
import { applyOps, revertPatch, type ApplyTools } from "./apply";
import { checkTurn } from "./check";
import { assistContext } from "./context";
import { describeOp } from "./describe";
import type { PlanOp } from "./ops";
import { readCommand } from "./reader";
import { readWire } from "./wire";

const made = sampleInput();
// As it's kept, with every default written down, so a change compares with what was there.
const input = { ...made, document: surveyDocumentSchema.parse(made.document) };
const tools: ApplyTools = { pages: (document) => planSheet({ ...input, document }).pages, styleOf: (id) => LETTERING_PRESETS.find((p) => p.id === id)?.styles ?? null };
const styles = [{ id: "s1", name: "Father, boundary plans" }, { id: "s2", name: "Office", mine: true }, ...LETTERING_PRESETS.map((p) => ({ id: p.id, name: p.name }))];

const turn = (words: string, doc: SurveyDocument = input.document, selection: readonly string[] = []) => {
  const read = readCommand(words);
  expect(read, words).toMatchObject({ kind: "output" });
  const { refs } = assistContext({ doc, points: input.points, selection, recent: [], step: "plan" });
  return checkTurn({ instruction: words, output: (read as Extract<typeof read, { kind: "output" }>).output, doc, points: input.points, selection, refs, inputMethod: "typed", styles });
};
const put = (words: string, doc: SurveyDocument = input.document, selection: readonly string[] = []) => {
  const t = turn(words, doc, selection);
  const r = applyOps(doc, t.ops, input.points, tools);
  if (!r.ok) throw new Error(r.error);
  return { ...r, turn: t };
};
const texts = (doc: SurveyDocument) => tools.pages(doc).flatMap((p) => p.items).filter((i): i is SceneText => i.kind === "text");
const sizes = (doc: SurveyDocument, role: string) => texts(doc).filter((i) => i.role === role).map((i) => i.size);
const adjoining = `adjoining:${input.document.adjoining[0]!.id}`;
/** Everything of a plan but how its words look and where they stand. */
const survey = (d: SurveyDocument) => canonicalize({ ...d, lettering: null, labelOffsets: null });

describe("the brief's own words", () => {
  it("makes all point numbers smaller", () => {
    const r = put("Make all point numbers smaller");
    expect(Math.max(...sizes(r.doc, "points"))).toBeLessThan(Math.max(...sizes(input.document, "points")));
    expect(sizes(r.doc, "title")).toEqual(sizes(input.document, "title"));
    expect(describeOp(r.turn.ops[0]!, { doc: r.doc, points: input.points }).text).toBe("Make the point numbers smaller");
  });

  it("moves the words picked slightly to the left, and by a distance said", () => {
    const a = put("Move this text slightly to the left", input.document, [adjoining]);
    expect(a.doc.labelOffsets[adjoining]).toMatchObject({ dx: -1, dy: 0 });
    const b = put("Move this text 5.5 mm to the right", input.document, [adjoining]);
    expect(b.doc.labelOffsets[adjoining]).toMatchObject({ dx: 5.5, dy: 0 });
  });

  it("increases the title size", () => {
    const r = put("Increase the title size");
    expect(Math.max(...sizes(r.doc, "title")) / Math.max(...sizes(input.document, "title"))).toBeCloseTo(1.25, 2);
  });

  it("changes the measurements to the surveyor's preferred style, and nothing else", () => {
    const t = turn("Change all measurements to my preferred lettering style");
    expect(t.ops).toMatchObject([{ kind: "letter_style", style: { id: "s2", name: "Office" }, roles: ["bearings", "dimensions"], keys: null }]);
    const r = applyOps(input.document, [{ ...(t.ops[0] as Extract<PlanOp, { kind: "letter_style" }>), style: { id: "preset:cad", name: "CAD plan" } }], input.points, tools);
    if (!r.ok) throw new Error(r.error);
    expect(styleOf(r.doc.lettering, "bearings").face).toBe("simplex");
    expect(styleOf(r.doc.lettering, "points").face).toBeUndefined();
  });

  it("makes the description picked narrower, where it stands", () => {
    const r = put("Make this description narrower", input.document, [adjoining]);
    expect(r.doc.lettering?.items?.[adjoining]?.wide).toBeLessThan(1);
    expect(Object.keys(r.doc.lettering?.items ?? {})).toEqual([adjoining]);
  });

  it("turns the words picked along the line beside them", () => {
    const page = tools.pages(input.document)[0]!.items;
    const line = lineBeside(page, adjoining)!;
    const level = put("Make this text level", input.document, [adjoining]);
    const r = put("Rotate the text to follow the boundary line", level.doc, [adjoining]);
    expect(r.doc.lettering?.items?.[adjoining]?.turn).toBeCloseTo(line, 1);
  });

  it("finds the father's style by name, and offers an old plan when none is saved", () => {
    expect(turn("Apply my father's lettering style").ops).toMatchObject([{ kind: "letter_style", style: { id: "s1" }, roles: null, keys: null }]);
    const read = readCommand("Apply my father's lettering style") as { output: Parameters<typeof checkTurn>[0]["output"] };
    const none = checkTurn({ instruction: "Apply my father's lettering style", output: read.output, doc: input.document, points: input.points, selection: [], refs: {}, inputMethod: "typed", styles: styles.slice(2) });
    expect(none.ops).toEqual([]);
    expect(none.question?.choices).toContain("Take the lettering from an old plan");
    expect(turn("Take the lettering from an old plan").ops).toMatchObject([{ kind: "letter_open", what: "learn" }]);
  });

  it("asks which words to turn when none are picked, and turns only words with a line to follow", () => {
    const t = turn("Rotate the text to follow the boundary line");
    expect(t.ops).toEqual([]);
    expect(t.question?.text).toMatch(/^Which words should turn\?/);
    for (const c of t.question!.choices) expect(turn(c).ops, c).toHaveLength(1);
    expect(turn("turn the text 90 degrees").ops).toEqual([]);
    const every = put("turn all the text along the nearest line");
    expect(every.turn.ops).toMatchObject([{ kind: "letter", targets: [{ role: "adjoining" }, { role: "roads" }, { role: "words" }] }]);
    expect(Object.keys(every.doc.lettering!.items!).some((k) => k.startsWith("sheet:"))).toBe(false);
    // What has no line beside it is said once, never piece by piece.
    expect(every.skipped.length).toBeLessThanOrEqual(1);
  });

  it("leans letters by the degrees said, to the side said", () => {
    expect(put("Lean it 15 degrees", input.document, [adjoining]).doc.lettering?.items?.[adjoining]?.slant).toBe(15);
    expect(put("lean the title 12 degrees").doc.lettering?.roles?.title?.slant).toBe(12);
    expect(put("slant the notes 10 degrees to the left").doc.lettering?.roles?.notes?.slant).toBe(-10);
  });

  it("makes two changes said together, each with its own figure", () => {
    const r = put("Make the notes bold and lean 10 degrees");
    expect(styleOf(r.doc.lettering, "notes")).toMatchObject({ weight: "bold", slant: 10 });
    const two = put("make the title 3 mm high and 80% wide");
    expect(two.turn.ops.map((o) => o.kind === "letter" && o.text)).toHaveLength(2);
    expect(styleOf(two.doc.lettering, "title").wide).toBeCloseTo(0.8, 2);
    expect(readCommand("make the title bigger and find the owner")).not.toMatchObject({ output: { ops: [{ op: "set_lettering" }] } });
  });

  it("takes a change back in the words on its button", () => {
    for (const w of ["take back", "take it back", "undo", "take back the last change"]) expect(turn(w).ops, w).toMatchObject([{ kind: "history", action: "undo" }]);
  });

  it("says when the words changed aren't on the sheet", () => {
    const hidden = { ...input.document, fieldPoints: { shown: false, label: "number" as const, hidden: [] }, settings: { ...input.document.settings, showPointNumbers: false } } as SurveyDocument;
    const none = !texts(hidden).some((i) => i.role === "points");
    const r = put("Make all point numbers smaller", hidden);
    expect(r.skipped.some((s) => /shows no point numbers/.test(s.why))).toBe(none);
    expect(put("Make all point numbers smaller").skipped).toEqual([]);
  });

  it("asks what to change about the words picked, with presses that each work", () => {
    expect(turn("Change only the selected text").question?.text).toMatch(/^Which words should it be\?/);
    const t = turn("Change only the selected text", input.document, [adjoining]);
    expect(t.question?.choices).toHaveLength(4);
    for (const c of t.question!.choices) expect(turn(c, input.document, [adjoining]).ops, c).toHaveLength(1);
  });

  it("gives the look of the words picked to all descriptions", () => {
    const bold = put("Make this text bold", input.document, [adjoining]);
    const r = put("Apply this formatting to all descriptions", bold.doc, [adjoining]);
    for (const role of ["title", "bounded", "adjoining"] as const) expect(styleOf(r.doc.lettering, role).weight, role).toBe("bold");
    expect(styleOf(r.doc.lettering, "points").weight).toBeUndefined();
  });

  it("takes a style from a paper in the surveyor's own words for it", () => {
    for (const w of ["Analyse the lettering in this old plan", "Use the same text style as my father's previous survey plans", "Learn the text style from this plan"]) {
      const t = checkTurn({ instruction: w, output: (readCommand(w) as unknown as { output: never }).output, doc: input.document, points: input.points, selection: [], refs: {}, inputMethod: "typed", styles: styles.slice(2) });
      expect(t.ops, w).toMatchObject([{ kind: "letter_open", what: "learn" }]);
    }
    expect(turn("save this lettering as Boundary plans").ops).toMatchObject([{ kind: "letter_open", what: "save", name: "Boundary plans" }]);
  });
});

describe("what lettering never touches", () => {
  const said: [string, readonly string[]][] = [
    ["Make all point numbers smaller", []],
    ["make the measurements 2 mm high", []],
    ["make everything bigger", []],
    ["use the lettering style CAD plan", []],
    ["make the boundary notes capitals", []],
    ["rotate this text 30 degrees", [adjoining]],
    ["move these labels 3 mm up", [adjoining]],
    ["apply this formatting to the point numbers", [adjoining]],
  ];
  it.each(said)("%s", (words, selection) => {
    const r = put(words, input.document, selection);
    expect(r.skipped.filter((s) => s.op !== undefined)).toEqual([]);
    expect(canonicalize(r.doc)).not.toBe(canonicalize(input.document));
    // Not a point, a lot, a figure or a word of the survey changes: only how words look and where they stand.
    expect(survey(r.doc)).toBe(survey(input.document));
    const exact = (d: SurveyDocument) => texts(d).filter((i) => ["points", "codes", "bearings", "lots", "plan-number", "schedule"].includes(i.role ?? "")).flatMap((i) => i.text.split(" ")).sort(); // Word by word: a bigger note may break its lines elsewhere.
    expect(exact(r.doc)).toEqual(exact(input.document));
    const back = revertPatch(r.doc, r.patch);
    expect(back.ok && back.doc).toEqual(input.document);
  });
});

describe("how words are read", () => {
  const one = (words: string, selection: readonly string[] = []) => turn(words, input.document, selection).ops[0];
  it.each([
    ["set the title 3.5 mm high", { targets: [{ kind: "role", role: "title" }], do: { heightMm: 3.5 } }],
    ["set the title size to 3.5 mm", { do: { heightMm: 3.5 } }],
    ["change the size of the title to 2.5 mm", { do: { heightMm: 2.5 } }],
    ["reduce the point number size by 20%", { do: { shift: { scale: 0.8 } } }],
    ["make the codes 20% bigger", { do: { shift: { scale: 1.2 } } }],
    ["make the codes twice as big", { do: { shift: { scale: 2 } } }],
    ["make the surveyor's name much larger", { do: { shift: { scale: 1.6 } } }],
    ["change the title font to CAD Complex", { do: { set: { face: "complex" } } }],
    ["print the road names in italics", { do: { set: { slant: 15 } } }],
    ["underline the headings", { do: { set: { under: true } } }],
    ["capitalise the district", { do: { set: { case: "upper" } } }],
    ["make the plan number bold", { targets: [{ kind: "role", role: "plan-number" }], do: { set: { weight: "bold" } } }],
    ["widen the title slightly", { do: { shift: { wide: 1.08 } } }],
    ["increase the line spacing of the title", { do: { shift: { gap: 1.25 } } }],
    ["make all the text smaller", { targets: [{ kind: "all" }] }],
  ])("%s", (words, want) => expect(one(words)).toMatchObject({ kind: "letter", ...want }));

  it.each([
    ["rotate this text 45 degrees", { shift: { turn: 45 } }],
    ["rotate it 10 degrees anticlockwise", { shift: { turn: -10 } }],
    ["turn this label to 90 degrees", { set: { turn: 90 } }],
    ["make it red", { set: { color: "red" } }],
  ])("%s", (words, does) => expect(one(words, [adjoining])).toMatchObject({ kind: "letter", targets: [{ kind: "item", key: adjoining }], do: does }));

  it("refuses a height no plan is lettered at, with the limits", () => {
    const t = turn("make the title 90 mm high");
    expect(t.ops).toEqual([]);
    expect(t.dropped[0]!.why).toMatch(/0\.6 mm to 15 mm/);
  });

  it("asks which words when none are picked", () => {
    expect(turn("make this text bigger").question?.text).toMatch(/Tap them on the sheet/);
  });

  it("leaves what isn't about how words look to the other rules", () => {
    const op = (w: string) => ((r) => (r?.kind === "output" ? r.output.ops[0]?.op : r?.kind))(readCommand(w));
    expect(op("bigger")).toBe("view");
    expect(op("hide the point numbers")).toBe("set_layer");
    expect(op("set the village to Big Land")).toBe("set_field");
    expect(op("change lot B1 to B2")).toBe("edit_lot");
    expect(op("turn the sheet landscape")).not.toBe("set_lettering");
    expect(op("make lot B from points 1, 2 and 3")).toBe("add_lot");
    expect(op("set the scale to 1:500")).toBe("set_number");
    expect(op("scale 1:500")).toBe("set_number");
    expect(op("make it landscape")).toBe("set_sheet");
    expect(op("set the plan number to 1234")).toBe("set_field");
  });
});

describe("the model held to the words", () => {
  const model = (words: string, parts: { name: string; value: string }[], selection: readonly string[] = [], op = "set_lettering") => {
    const { output } = readWire({ say: "", ops: [{ op, quote: words, parts }] } as never);
    return checkTurn({ instruction: words, output, doc: input.document, points: input.points, selection, refs: assistContext({ doc: input.document, points: input.points, selection, recent: [], step: "plan" }).refs, inputMethod: "typed", styles });
  };
  it("takes a change the words ask for", () => {
    expect(model("the numbers by the corners are hard to read, points bigger please", [{ name: "target", value: "points" }, { name: "change", value: "bigger" }]).ops).toMatchObject([{ kind: "letter", targets: [{ kind: "role", role: "points" }] }]);
  });
  it("leaves out kinds and changes the words don't ask for", () => {
    expect(model("make the title bigger", [{ name: "target", value: "points" }, { name: "change", value: "bigger" }]).ops).toEqual([]);
    expect(model("make the title bigger", [{ name: "target", value: "all" }, { name: "change", value: "bigger" }]).ops).toEqual([]);
    expect(model("make the title bigger", [{ name: "target", value: "title" }, { name: "change", value: "red" }]).ops).toEqual([]);
    expect(model("make the title bigger", [{ name: "target", value: "selection" }, { name: "change", value: "bigger" }], [adjoining]).ops).toEqual([]);
  });
  // What Claude Sonnet 5.5 answered to these three, asked by hand with this form on 2026-12-19, word for word.
  const answered = (words: string, ops: [string, string, Record<string, string>][]) => {
    const wire = { say: "", ops: ops.map(([op, quote, parts]) => ({ op, quote, parts: Object.entries(parts).map(([name, value]) => ({ name, value })) })) };
    return checkTurn({ instruction: words, output: readWire(wire as never).output, doc: input.document, points: input.points, selection: [], refs: assistContext({ doc: input.document, points: input.points, selection: [], recent: [], step: "plan" }).refs, inputMethod: "typed", styles });
  };
  it("takes several changes said in one breath, misspelt", () => {
    const t = answered("my father plans have owners names little bit big and narrow letters, and dont print the well word. also title too heavy make fine", [
      ["set_lettering", "owners names little bit big", { target: "adjoining", change: "bigger", amount: "slight" }],
      ["set_lettering", "narrow letters", { target: "adjoining", change: "narrower", amount: "slight" }],
      ["ask", "dont print the well word", { question: "Which words do you mean by the well word?", choices: "Notes" }],
      ["set_lettering", "title too heavy make fine", { target: "title", change: "thinner" }],
    ]);
    expect(t.dropped).toEqual([]);
    expect(t.ops.map((o) => ("text" in o ? o.text : o.kind))).toEqual(["Make the boundary notes a little bigger", "Make the boundary notes a little narrower", "Make the title lighter"]);
    expect(t.question?.text).toMatch(/well word/);
  });
  it("changes how the figures look and never a bearing or a point's number", () => {
    const t = answered("make the bearing from 2 to 3 read 84 15 20 and all measurements in red small letters, point 5 number should be 6", [
      ["cannot", "make the bearing from 2 to 3 read 84 15 20", { reason: "points" }],
      ["set_lettering", "all measurements in red", { target: "measurements", change: "red" }],
      ["set_lettering", "all measurements in red small letters", { target: "measurements", change: "smaller" }],
      ["cannot", "point 5 number should be 6", { reason: "points" }],
    ]);
    expect(t.ops).toMatchObject([{ kind: "letter", do: { set: { color: "red" } } }, { kind: "letter", do: { shift: {} } }]);
    expect(t.ops).toHaveLength(2);
    const r = applyOps(input.document, t.ops, input.points, tools);
    expect(r.ok && survey(r.doc)).toBe(survey(input.document));
  });
  it("takes a change said in Sinhala", () => {
    const t = answered("ඉඩම් අයිතිකරුවන්ගේ නම් ටිකක් ලොකු කරන්න, දිනයන් කළු තද අකුරින් දාන්න", [
      ["set_lettering", "ඉඩම් අයිතිකරුවන්ගේ නම් ටිකක් ලොකු කරන්න", { target: "adjoining", change: "bigger", amount: "slight" }],
      ["set_lettering", "දිනයන් කළු තද අකුරින් දාන්න", { target: "dates", change: "black" }],
      ["set_lettering", "දිනයන් කළු තද අකුරින් දාන්න", { target: "dates", change: "bold" }],
    ]);
    expect(t.dropped).toEqual([]);
    expect(t.ops).toHaveLength(3);
  });

  it("says which lettering there is when the one asked for isn't here", () => {
    expect(model("write the title in Garamond", [{ name: "target", value: "title" }, { name: "change", value: "font" }, { name: "font", value: "Garamond" }]).dropped[0]!.why).toMatch(/font file of your own/);
  });
});
// The tools are the editor's own: only the sheets and the styles are asked of them.
void (tools satisfies LetterTools);

describe("never more than was asked", () => {
  const model = (words: string, target: string, change = "bigger", selection: readonly string[] = [], op = "set_lettering", extra: { name: string; value: string }[] = []) => {
    const { refs } = assistContext({ doc: input.document, points: input.points, selection, recent: [], step: "plan" });
    const { output } = readWire({ say: "", ops: [{ op, quote: words, parts: [{ name: "target", value: target }, { name: "change", value: change }, { name: "amount", value: "some" }, ...extra] }] } as never);
    return checkTurn({ instruction: words, output, doc: input.document, points: input.points, selection, refs, inputMethod: "typed", styles });
  };
  it.each(["make this text bigger", "make these words bigger", "make it bigger", "make the selected label bigger"])("\"%s\" is for what's picked, whatever it's taken as", (words) => {
    for (const target of ["all", "text", "selection"]) expect(model(words, target, "bigger", [adjoining]).ops, target).toMatchObject([{ kind: "letter", targets: [{ kind: "item", key: adjoining }] }]);
    const none = model(words, "all");
    expect(none.ops).toEqual([]);
    expect(none.question?.text).toMatch(/Tap them on the sheet/);
  });
  it("is for every word when the words say so, even with one picked", () => {
    expect(model("make all the text bigger", "all", "bigger", [adjoining]).ops).toMatchObject([{ targets: [{ kind: "all" }] }]);
    expect(model("make this plan's lettering bigger", "all", "bigger", [adjoining]).ops).toMatchObject([{ targets: [{ kind: "all" }] }]);
  });

  it("gives a saved style to the words it was asked for", () => {
    const use = (words: string, target = "all", selection: readonly string[] = []) => model(words, target, "bigger", selection, "use_lettering", [{ name: "style", value: "Office" }]);
    expect(use("use the lettering style Office").ops).toMatchObject([{ kind: "letter_style", roles: null, keys: null }]);
    expect(use("use the lettering style Office on this text", "all", [adjoining]).ops).toMatchObject([{ kind: "letter_style", roles: null, keys: [adjoining] }]);
    expect(use("use the lettering style Office on this plan", "all", [adjoining]).ops).toMatchObject([{ kind: "letter_style", roles: null, keys: null }]);
    const which = use("use the lettering style Office for the title only");
    expect(which.ops).toEqual([]);
    expect(which.question).toMatchObject({ text: 'Which words should take the style "Office"?', choices: ["Use the lettering style Office for the title", "Use the lettering style Office for all the words"] });
    // Each choice it offers is one it can carry out.
    expect(turn(which.question!.choices[0]!).ops).toMatchObject([{ kind: "letter_style", roles: ["title"], keys: null }]);
    expect(turn(which.question!.choices[1]!).ops).toMatchObject([{ kind: "letter_style", roles: null, keys: null }]);
  });

  it.each([
    ["make the road wider", "Make the road names wider"],
    ["increase the road width", "Make the road names wider"],
    ["increase the area", "Make the extent text bigger"],
    ["make the lots smaller", "Make the lot numbers smaller"],
    ["reduce the distances", "Make the measurements smaller"],
    ["make the coordinates bigger", "Make the coordinate list bigger"],
  ])("\"%s\" is about the land, so it's asked about", (words, choice) => {
    const t = turn(words);
    expect(t.ops).toEqual([]);
    expect(t.question?.text).toMatch(/^Do you mean how the .+ (?:is|are) written\? Lettering changes nothing on the land\.$/);
    expect(t.question?.choices).toEqual([choice]);
    expect(turn(choice).ops).toMatchObject([{ kind: "letter" }]);
  });
  it("asks the same when the model takes the land for its lettering", () => {
    expect(model("the boundary should be longer, make it bigger", "bounded").ops).toEqual([]);
    expect(model("increase the extent", "extent").question?.choices).toEqual(["Make the extent text bigger"]);
    expect(model("the bearings and distances are hard to read, make them bigger", "measurements").ops).toMatchObject([{ kind: "letter" }]);
  });
});

describe("words sent with a scan", () => {
  it("are about its lettering only when they say so and ask for nothing it says", () => {
    for (const w of ["Analyse the lettering style used in this old plan", "use this plan's text style", "copy the typography", "Learn the font from this"]) expect(saysLettering(w), w).toBe(true);
    for (const w of ["Use this old plan to make my new plan", "Read the details and keep the lettering", "Import the points and the font", "style", "read the handwriting"]) expect(saysLettering(w), w).toBe(false);
  });
});
