/**
 * Answers to the surveyor's questions about the plan (stage 195), worked out
 * by the tested engine and written by code. The model only picks the
 * question; every figure here comes from computeLots and the checks, never
 * from the model. Areas are grid areas from the corner coordinates, and a
 * stated extent from the title is shown beside the computed one, never in its
 * place (survey skill, rule 5).
 */
import { codeBase, codeOf, codesAreCommonList, entryFor } from "../codes";
import { lotName, unreviewed, usedPointIds, type SurveyDocument } from "../document";
import { arpClassic, hectares } from "../formats";
import { withConstructed } from "../construct";
import { computeLots } from "../lots";
import type { SurveyPoint } from "../parcel";
import { autoDoubt, doubtContext } from "../exceptions";
import { OPEN_STATES, STATE_WORDS, listGap, transferSentence, unlistedScans, type TransferReport } from "../oldplan/transfer";
import type { Finding } from "../qc";
import { printsAs } from "../sheet/print-ready";
import { toArp } from "../units";
import { drawnCount } from "../drawn";
import { changesAnswer, pickedAnswer, type Before } from "./look";
import type { PlanOp } from "./ops";
import type { StepId } from "./reader";
import { cardinalWords, speakDigits } from "./spoken";

export interface AnswerInput {
  doc: SurveyDocument;
  points: readonly SurveyPoint[];
  /** The plan's checks as they stand (buildPlan's findings). */
  findings: readonly Finding[];
  /** The scale the sheet uses now, and the one Farbaek suggests for the paper. */
  scale: number | null;
  suggestedScale: number | null;
  /** The new plan compared with the old plan's own writing (stage 361), when an old plan was read into this one. */
  transfer?: TransferReport | null;
  /** The sheet as it prints now, in a sentence ("Prints on A4 portrait at 1:500."), from the sheet as composed. */
  prints?: string | null;
  /** The version on the screen is the approved one. */
  approved?: boolean;
  /** The plan as it was last saved, with what its checks said then (stage 365); null when nothing has changed since or it isn't known. */
  before?: Before | null;
}

export interface Answer {
  title: string;
  /** Label and value; values in figures, as computed. */
  rows: [string, string][];
  /** A sentence under the rows, when there's something to add. */
  note: string;
  /** What to say aloud, figures digit by digit. */
  speak: string;
  /** Where the thing is dealt with, when it isn't here: a step, and the part of its page. */
  go?: { step: StepId; hash?: string; label: string };
  /**
   * Something the surveyor can do from the answer in one press (stage 363). "print" presses the Plan step's own Print control, which
   * saves first and lists what stops the print: the answer never prints by itself.
   */
  act?: "print";
}

/** A finding that is about the surveyed points or what is drawn through them. */
const ABOUT_POINTS = /^(?:POINTS_|NO_POINTS|AXES_|CRS_|CORNER_|CONSTRUCTED_|FIELD_POINTS|(?:BOUNDARY|FEATURE|ROAD|DIMENSION)_MISSING_POINTS)/;
export const aboutPoints = (f: Pick<Finding, "code" | "target">): boolean => f.target.kind === "point" || ABOUT_POINTS.test(f.code);

const stops = (f: Finding, what: "export" | "approval") => f.blocks.includes(what);
/** What an open check does: the plan still prints, with "Not finished" on every page, or only approval waits for it (ADR 0378). */
const HOLDS = (f: Finding) => (stops(f, "export") ? "Marks the print" : "Holds approval");
const things = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const m2Text = (m2: number) => `${m2.toFixed(2)} m²`;

/**
 * An area as a Sri Lankan surveyor says it: acres, roods and perches, the perches digit by digit after the point ("two roods,
 * nine decimal six five perches"), then hectares. The figures on the screen are the record; this is an aid.
 */
function speakArea(m2: number, perchDecimals: number): string {
  const a = toArp(m2, perchDecimals);
  const parts: string[] = [];
  if (a.acres > 0) parts.push(`${cardinalWords(a.acres)} ${a.acres === 1 ? "acre" : "acres"}`);
  if (a.roods > 0) parts.push(`${cardinalWords(a.roods)} ${a.roods === 1 ? "rood" : "roods"}`);
  const [whole, frac] = a.perches.toFixed(a.perchDecimals).split(".");
  const perches = `${cardinalWords(Number(whole))}${frac && Number(frac) > 0 ? ` decimal ${speakDigits(frac)}` : ""}`;
  parts.push(`${perches} ${perches === "one" ? "perch" : "perches"}`);
  return `${parts.join(", ")}; that's ${speakDigits(hectares(m2))} hectares`;
}
const areaRow = (m2: number, perchDecimals: number): string => `${hectares(m2)} ha (${arpClassic(toArp(m2, perchDecimals))}), ${m2Text(m2)}`;

/** Key title fields a finished plan needs, and their names. */
const KEY_FIELDS: [keyof SurveyDocument["sheet"], string][] = [
  ["planNumber", "Plan number"],
  ["landName", "Land name"],
  ["village", "Village"],
  ["district", "District"],
  ["province", "Province"],
  ["surveyDate", "Survey date"],
];

export function answer(op: Extract<PlanOp, { kind: "answer" }>, input: AnswerInput): Answer {
  const { doc, points } = input;
  if (op.topic === "changes") return changesAnswer(input);
  if (op.topic === "picked") return pickedAnswer(input, op.entity ?? null);
  // A lot running to a reservation strip's edge (stage 336) is measured there, as the plan draws it.
  const plan = computeLots(withConstructed(points, doc), doc.lots);
  const decimals = doc.settings.perchDecimals;
  switch (op.topic) {
    case "total_area": {
      const m2 = plan.outlineAreaM2 ?? (plan.sumAreaM2 > 0 ? plan.sumAreaM2 : null);
      if (m2 === null) return { title: "The land's area", rows: [], note: "There are no lots with corners yet, so there's no area to give. Give the lots' corners first.", speak: "There are no lots yet, so there's no area." };
      const rows: [string, string][] = [["Computed", areaRow(m2, decimals)]];
      if (doc.sheet.statedExtent.trim()) rows.push(["Stated in the title", doc.sheet.statedExtent.trim()]);
      return {
        title: "The land's area",
        rows,
        note: `The grid area by the coordinate method, from the corner points${plan.outlineAreaM2 === null && doc.lots.length > 1 ? " (the sum of the lots: they don't join into one outline)" : ""}.${rows.length > 1 ? " A stated extent never replaces the computed one." : ""}`,
        speak: `The land is ${speakArea(m2, decimals)}.`,
      };
    }
    case "lot_area":
    case "perimeter": {
      const results = op.lotId ? plan.lots.filter((r) => r.lot.id === op.lotId) : plan.lots;
      const usable = results.filter((r) => r.parcel);
      const area = op.topic === "lot_area";
      if (usable.length === 0) return { title: area ? "Lot areas" : "Perimeters", rows: [], note: "No lot has its corners yet.", speak: "No lot has its corners yet." };
      const rows = usable.slice(0, 20).map((r): [string, string] => [`Lot ${lotName(r.lot) || "without a label"}`, area ? areaRow(r.parcel!.areaM2, decimals) : `${r.parcel!.perimeterM.toFixed(2)} m`]);
      const first = usable[0]!;
      return {
        title: area ? (usable.length === 1 ? `Lot ${lotName(first.lot)}'s area` : "Lot areas") : usable.length === 1 ? `Lot ${lotName(first.lot)}'s perimeter` : "Perimeters",
        rows,
        note: area ? "Grid areas by the coordinate method." : "The sum of each lot's legs, in grid metres.",
        speak: usable.length === 1 ? (area ? `Lot ${lotName(first.lot)} is ${speakArea(first.parcel!.areaM2, decimals)}.` : `Lot ${lotName(first.lot)}'s perimeter is ${speakDigits(first.parcel!.perimeterM.toFixed(2))} metres.`) : `${usable.length} lots; the figures are on the screen.`,
      };
    }
    case "checks": {
      const blocking = input.findings.filter((f) => f.blocks.includes("approval") || f.blocks.includes("export"));
      // What the checks can and can't say, so "is it accurate?" gets an honest answer: they compare the plan with itself.
      const limit = "The checks compare the plan with itself: each lot's shape, overlaps and gaps, and a stated extent against the computed one. Whether a measurement is right is for your field book.";
      const others = input.findings.length - blocking.length;
      if (blocking.length === 0) return { title: "What the checks say", rows: others > 0 ? [["To look at", `${things(others, "note", "notes")} that ${others === 1 ? "stops" : "stop"} nothing`]] : [], note: `No check holds approval or marks the print. ${limit}`, speak: "No check holds approval or marks the print." };
      return {
        title: "What the checks say",
        rows: blocking.slice(0, 8).map((f): [string, string] => [HOLDS(f), f.message]),
        note: `${blocking.length > 8 ? `And ${blocking.length - 8} more on the Check step.` : "Each is on the Check step with what to do."} ${limit}`,
        speak: `${blocking.length} ${blocking.length === 1 ? "check is" : "checks are"} still open; ${blocking.length === 1 ? "it's" : "they're"} on the screen.`,
        // The press opens the list in every mode, Express included, whose bar doesn't show that step.
        go: { step: "check", label: "Open the checks" },
      };
    }
    case "missing": {
      const rows: [string, string][] = [];
      const empty = KEY_FIELDS.filter(([k]) => !String(doc.sheet[k] ?? "").trim()).map(([, name]) => name);
      if (empty.length) rows.push(["Title fields still empty", empty.join(", ")]);
      // Only what waits for a confirmation of its own (ADR 0235): what the AI filled in, and drawn items tested code doubts.
      const context = doubtContext(input.findings);
      const waiting = unreviewed(doc).filter((k) => doc.provenance[k]?.source !== "auto" || autoDoubt(doc, points, k, context) !== null).length;
      if (waiting) rows.push(["Waiting for your confirmation", `${waiting} ${waiting === 1 ? "item" : "items"}`]);
      if (doc.lots.length === 0) rows.push(["Lots", "None yet"]);
      // Each check that holds approval or marks the print, by what it says, so the surveyor knows what to do, not just how many.
      const blocking = input.findings.filter((f) => f.blocks.includes("approval") || f.blocks.includes("export"));
      for (const f of blocking.slice(0, 6)) rows.push([HOLDS(f), f.message]);
      const more = blocking.length > 6 ? ` And ${blocking.length - 6} more checks on the Check step.` : "";
      // Said as everything, the checks past the six shown included.
      const n = rows.length + Math.max(0, blocking.length - 6);
      return {
        title: "What's still needed",
        rows,
        note: n ? (blocking.length ? `Each check is on the Check step with what to do.${more}` : "") : "Nothing obvious is missing. Look over the sheet, then approve it on the Export step.",
        speak: n ? `${n === 1 ? "One thing is" : `${cardinalWords(Math.min(n, 999))} things are`} still needed; they're on the screen.` : "Nothing obvious is missing.",
        ...(blocking.length > 0 ? { go: { step: "check" as const, label: "Open the checks" } } : {}),
      };
    }
    case "old_plan": {
      const r = input.transfer;
      // What of the paper's writing no list holds (a scan was never listed, or the paper has more than the list holds), unless
      // the surveyor has said they compared it themselves.
      const gap = listGap(input.doc);
      const read = input.doc.detailsRead;
      const byHand = gap === null && read?.byHand === true;
      if (!r && (gap !== null || byHand)) {
        const go = { step: "draft" as const, hash: "old-plan-transfer", label: "Open the Draft step" };
        if (!gap) return { title: "Against the old plan", rows: [], note: "No list of the old plan's writing was made, so nothing here sets the new plan beside it. You said you compared it with the paper yourself.", speak: "No list of the old plan's writing was made. You said you compared it with the paper yourself.", go };
        return {
          title: "Against the old plan",
          rows: [["Not compared", "Every line of writing on the old plan"]],
          note: "The old plan was read, but its writing was never listed, so the new plan isn't checked against it line by line. On the Draft step, read the old plan again to make the list, or say there that you compared it with the paper yourself. The plan can't be approved until then.",
          speak: "The old plan's writing was never listed, so the new plan isn't checked against it.",
          go,
        };
      }
      if (!r) return { title: "Against the old plan", rows: [], note: "No old plan's writing has been listed for this plan, so there's nothing to compare it with. Add the old plan here in the chat, or read it on the Draft step: every line of it is then checked against the new plan.", speak: "No old plan has been read into this plan.", go: { step: "draft", label: "Open the Draft step" } };
      const rows: [string, string][] = [];
      // What waits first, in the paper's own words, then the counts.
      const open = r.lines.filter((l) => OPEN_STATES.has(l.state));
      for (const l of open.slice(0, 8)) rows.push([STATE_WORDS[l.state], l.now ? `${l.words} (the plan prints: ${l.now})` : l.words]);
      if (open.length > 8) rows.push(["And", `${open.length - 8} more that wait for you`]);
      if (r.counts.changed > 0) rows.push([STATE_WORDS.changed, things(r.counts.changed, "line", "lines")]);
      if (r.counts.left > 0) rows.push([STATE_WORDS.left, things(r.counts.left, "line", "lines")]);
      rows.push([STATE_WORDS.carried, things(r.counts.carried, "line", "lines")]);
      if (gap) rows.push(["Not compared", gap === "cut" ? "Writing on the paper that the list doesn't hold" : `Every line of writing on ${unlistedScans(input.doc)}`]);
      const rest =
        gap === "cut"
          ? " What the list doesn't hold is for you to compare with the paper, and to say so on the Draft step. The plan can't be approved until then."
          : gap === "unlisted"
            ? ` The writing on ${unlistedScans(input.doc)} was never listed: read it again on the Draft step, or compare it with the paper yourself and say so there. The plan can't be approved until then.`
            : byHand
              ? " You said you compared with the paper yourself what isn't listed."
              : "";
      const kind = r.as === "same" ? "It is set up as the same plan made again." : "It is set up as a new survey of the land, so its own number, dates and surveyor replace the old plan's.";
      return {
        title: "Against the old plan",
        rows,
        note: `${transferSentence(r)} ${kind}${r.open > 0 ? " The plan can't be approved while a line waits: each has what to do beside it." : ""}${rest} Figures are compared as written; whether the reader copied the paper right is for your eye.`,
        speak: r.open === 0 ? (gap ? "Every listed line is settled, but the old plan has writing that isn't listed." : byHand ? "Every listed line is settled, and you said you compared the rest with the paper yourself." : "Every line of the old plan is on the new plan, changed on purpose, or left off by you.") : `${r.open === 1 ? "One line" : `${cardinalWords(Math.min(r.open, 999))} lines`} of the old plan ${r.open === 1 ? "waits" : "wait"} for you; they're on the screen.`,
        go: { step: "draft", hash: "old-plan-transfer", label: "Open the list" },
      };
    }
    case "print": {
      const blocking = input.findings.filter((f) => stops(f, "export"));
      const waiting = input.findings.filter((f) => stops(f, "approval") && !stops(f, "export")).length;
      const sheet = input.prints?.trim() ?? "";
      if (blocking.length > 0) {
        // An open check marks the paper and never holds it back (ADR 0378); only a sheet with nothing on it can't print.
        const nothing = printsAs(blocking) === "nothing";
        const one = blocking.length === 1;
        return {
          title: "Ready to print?",
          rows: blocking.slice(0, 8).map((f): [string, string] => [nothing ? "Needed first" : "Still open", `${f.message} ${f.action}`.trim()]),
          note: nothing
            ? "There is nothing on this plan to print yet."
            : `It prints now, with "Not finished" on every page, because ${things(blocking.length, "check is", "checks are")} still open.${blocking.length > 8 ? ` ${blocking.length - 8} more are on the list Print shows.` : ""} Settle ${one ? "it" : "them"}, and it prints without the mark.`,
          speak: nothing ? "There is nothing on this plan to print yet." : `It prints now, marked not finished: ${one ? "one check is" : `${cardinalWords(Math.min(blocking.length, 999))} checks are`} still open, and ${one ? "it's" : "they're"} on the screen.`,
          go: { step: "check", label: "Open the checks" },
          ...(nothing ? {} : { act: "print" as const }),
        };
      }
      const draft = input.approved ? "This is the approved version." : `It prints as a draft, marked so, until you approve it${waiting > 0 ? `: ${things(waiting, "thing waits", "things wait")} before approval` : ""}.`;
      return {
        title: "Ready to print?",
        rows: sheet ? [["The sheet", sheet.replace(/^Prints on /, "").replace(/\.$/, "")]] : [],
        note: `It's ready to print. ${draft} Press Print, and print at 100% (actual size): fitting to the page changes the scale.`,
        speak: "It's ready to print.",
        act: "print",
      };
    }
    case "points": {
      const used = usedPointIds(doc);
      const onPlan = points.filter((p) => used.has(p.id)).length;
      const byHand = drawnCount(doc);
      const found = input.findings.filter(aboutPoints);
      const rows: [string, string][] = [
        ["Surveyed points", String(points.length)],
        ["Drawn through", String(onPlan)],
        ...(byHand > 0 ? [["Drawn by hand, not surveyed", String(byHand)] as [string, string]] : []),
      ];
      for (const f of found.slice(0, 8)) rows.push([stops(f, "export") || stops(f, "approval") ? HOLDS(f) : "To look at", f.message]);
      const more = found.length > 8 ? ` And ${found.length - 8} more on the Check step.` : "";
      return {
        title: "The points",
        rows,
        note: `${found.length === 0 ? "The checks find nothing wrong with the points: none out of range, none doubled, every corner the plan uses is there." : `The checks found ${things(found.length, "thing", "things")} about the points.${more}`} A surveyed point is the survey's record, so the assistant never moves one. One that is wrong is corrected on the Points step, where the reason is kept beside the surveyed value. To look into one point, pick it on the sheet and ask about it.`,
        speak: found.length === 0 ? "The checks find nothing wrong with the points." : `The checks found ${found.length === 1 ? "one thing" : `${cardinalWords(Math.min(found.length, 999))} things`} about the points; ${found.length === 1 ? "it's" : "they're"} on the screen.`,
        go: { step: "points", label: "Open the Points step" },
      };
    }
    case "dimensions": {
      const face = doc.settings.faceDimensions;
      const byHand = drawnCount(doc);
      return {
        title: "The dimensions",
        rows: [
          ["Bearings and distances", face ? "On the face of the plan" : "Not on the face of the plan"],
          ["Worked out from", `${points.length} surveyed ${points.length === 1 ? "point" : "points"}${byHand > 0 ? `, and ${byHand} drawn by hand` : ""}`],
        ],
        note: "Every bearing, distance and area on the sheet is worked out from its points each time the plan is drawn, so a figure can't drift from its points and there is nothing to correct on the figure itself. If one is wrong, a point under it is: correct a surveyed point on the Points step, with the reason kept, or a drawn one on the sheet, and every figure that uses it follows.",
        speak: "Every figure on the sheet is worked out from its points each time the plan is drawn.",
        go: { step: "points", label: "Open the Points step" },
      };
    }
    // A short form means what this plan's own list says it means (stage 366). One that isn't listed is said to be missing, never guessed.
    case "code": {
      const said = op.code ?? "";
      const entry = entryFor(doc.codes, said);
      const code = entry?.code ?? said;
      const used = points.filter((p) => [codeOf(p.code), codeBase(codeOf(p.code))].includes(code)).length;
      const rows: [string, string][] = [...(entry ? ([[code, entry.meaning]] as [string, string][]) : []), ...(used ? ([["Points with it", String(used)]] as [string, string][]) : [])];
      if (!entry) return { title: `What ${code} means`, rows, note: `${code} isn't in this plan's list of codes, so Farbaek doesn't say what it means. If you know it, add it with its meaning on the Codes panel.`, speak: `${code} isn't in this plan's list of codes.` };
      return {
        title: `What ${code} means`,
        rows,
        note: `From this plan's own list of codes, on the Codes panel.${codesAreCommonList(doc.codes) ? " It is still Farbaek's common list: check it before you rely on it." : ""}`,
        speak: `${code} is ${entry.meaning}.`,
      };
    }
    case "always_printed":
      return { title: "On every sheet", rows: [], note: "The north point, the scale bar and the title block always print: they're already on the sheet.", speak: "The north point, scale bar and title block are always on the sheet." };
    case "scale": {
      const rows: [string, string][] = [];
      if (input.scale) rows.push(["This sheet", `1:${input.scale}${doc.settings.scale === null ? " (chosen by Farbaek for the paper)" : ""}`]);
      if (input.suggestedScale && input.suggestedScale !== input.scale) rows.push(["Fits the paper", `1:${input.suggestedScale}`]);
      return { title: "The scale", rows, note: rows.length ? "Print at 100% (actual size): fitting to the page changes the scale." : "The scale shows once the lots have their corners.", speak: input.scale ? `The scale is one to ${speakDigits(String(input.scale))}.` : "There's no scale yet." };
    }
  }
}
