/**
 * What the assistant does without being asked (stage 363, ADR 0371): what it brings up, which changes it makes at once, and what it
 * says a change did to the checks. All of it is tested rules over the plan as it stands. No model decides any of it, and nothing here
 * writes a value: a question's answer is sent as the surveyor's own instruction, through the same checks as words they typed.
 *
 * Three rules hold it together.
 * - A change to how the sheet looks (layers, a label's place, the paper) is made at once and can be undone. A change to what the plan
 *   says waits for one press, with its values shown. The one exception is today's date in a date that is empty, when the surveyor said
 *   "today": the day is theirs, read by code, and there is nothing it replaces.
 * - A date that already stands is never replaced without that press, and the card says what it replaces and where that came from.
 * - On a copy of an old plan the dates are the old plan's own, so today's is never offered there.
 */
import { getPath } from "../ai-draft";
import { type SurveyDocument } from "../document";
import { planIsAs } from "../oldplan/inventory";
import type { TransferReport } from "../oldplan/transfer";
import type { SurveyPoint } from "../parcel";
import type { Finding } from "../qc";
import { ASSIST_FIELD_KEY, tierOf, type AssistField, type PlanOp } from "./ops";
import type { StepId } from "./reader";

// ---- Which changes wait ---------------------------------------------------------------------------------------------------------------

export const fieldText = (doc: SurveyDocument, field: AssistField): string => {
  const v = getPath(doc, ASSIST_FIELD_KEY[field]);
  return typeof v === "string" ? v.trim() : "";
};

/**
 * The plan is a copy of an old plan (stage 361): made the same plan again, or drawn from the old plan's own printed figures. Its
 * number and dates are the old plan's own.
 */
export const isCopy = (doc: SurveyDocument): boolean => planIsAs(doc) === "same" || Boolean(doc.detailsRead?.figures?.drawn);

/**
 * Whether the device's day can be taken as today: within two days of the server's. A time zone moves it by one at most; a clock
 * that was reset moves it by years. Unknown on the server's side, it can't be.
 */
export function dayIsNear(device: string, server: string | undefined, days = 2): boolean {
  if (!server) return false;
  const a = Date.parse(`${device}T00:00:00Z`);
  const b = Date.parse(`${server}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= days * 86_400_000;
}

/** What decides whether a change waits: the plan, whether this version is approved, and whether the device's day is known to be today. */
export interface WaitContext {
  doc: SurveyDocument;
  approved: boolean;
  todaySure?: boolean;
}

/** Whether one change is made at once (with Undo), by who read it and what the plan holds. */
export function atOnce(op: PlanOp, engine: "reader" | "model", ctx: WaitContext): boolean {
  // How the sheet looks, whoever read the words. An approved version is changed only after a look.
  if (tierOf(op) === "now") return !ctx.approved;
  // Today's date, in a date nobody has filled in, when tested rules read the surveyor's own words as asking for it and the device's
  // day is known to be today. A model choosing which date takes today's, an approved plan, a copy of an old plan (whose dates are
  // the old plan's own) and a clock that may be wrong all wait for a look, with the date shown.
  if (op.kind === "field" && op.today === true) return engine === "reader" && ctx.todaySure === true && !ctx.approved && !isCopy(ctx.doc) && fieldText(ctx.doc, op.field) === "";
  return false;
}

/** Whether a turn's changes wait in a card for the surveyor's press: they do when any one of them would. */
export function waitsForYou(changes: readonly PlanOp[], engine: "reader" | "model", ctx: WaitContext): boolean {
  return changes.some((o) => !atOnce(o, engine, ctx));
}

/**
 * What a title field's new value would replace, for the card to say before the press: the words that stand there now, and whether
 * they were read from a paper (an old plan, a deed). Null when the field is empty or would keep its words.
 */
export function replaces(op: PlanOp, doc: SurveyDocument): { was: string; read: boolean } | null {
  if (op.kind !== "field" || typeof op.value !== "string") return null;
  const was = fieldText(doc, op.field);
  if (!was || was === op.value.trim()) return null;
  return { was, read: doc.provenance[ASSIST_FIELD_KEY[op.field]]?.source === "ai_photo" };
}

/** What the card says before a title field is changed: what it replaces, and that a copy's dates are the old plan's. */
export function fieldWarnings(op: PlanOp, doc: SurveyDocument, shown: (value: string) => string): string[] {
  if (op.kind !== "field") return [];
  const out: string[] = [];
  const r = replaces(op, doc);
  if (r) out.push(`This replaces ${shown(r.was)}${r.read ? ", which was read from the old plan or deed" : ""}.`);
  if (op.today === true && isCopy(doc)) out.push("This plan is an old plan made again, and its dates are the old plan's own. Use today's only if this date is new.");
  return out;
}

// ---- What a change did to the checks ----------------------------------------------------------------------------------------------------

const keyOf = (f: Finding) => `${f.code}|${f.target.kind}|${f.target.id ?? ""}`;
const blocking = (f: Finding) => f.blocks.includes("export") || f.blocks.includes("approval");

/**
 * What a change did to the checks that mark a print or hold approval, in a sentence or two: which it cleared, which it raised, and how
 * many still stand. Empty when it changed none of them, so a change of paper says nothing here.
 */
export function aftermath(before: readonly Finding[], after: readonly Finding[]): string {
  const was = new Map(before.filter(blocking).map((f) => [keyOf(f), f]));
  const is = new Map(after.filter(blocking).map((f) => [keyOf(f), f]));
  const cleared = [...was].filter(([k]) => !is.has(k)).map(([, f]) => f);
  const raised = [...is].filter(([k]) => !was.has(k)).map(([, f]) => f);
  if (cleared.length === 0 && raised.length === 0) return "";
  const parts: string[] = [];
  if (cleared.length === 1) parts.push(`That settled one check: ${trimmed(cleared[0]!.message)}`);
  else if (cleared.length > 1) parts.push(`That settled ${cleared.length} checks.`);
  if (raised.length === 1) parts.push(`It raised one: ${trimmed(raised[0]!.message)}`);
  else if (raised.length > 1) parts.push(`It raised ${raised.length} checks: the first is that ${lowerFirst(trimmed(raised[0]!.message))}`);
  const print = [...is.values()].filter((f) => f.blocks.includes("export")).length;
  const approve = is.size - print;
  parts.push(is.size === 0 ? "No check marks the print or holds approval now." : print > 0 ? `${print} still ${print === 1 ? "marks" : "mark"} the print "Not finished"${approve > 0 ? `, and ${approve} more ${approve === 1 ? "waits" : "wait"} before approval` : ""}.` : `${approve} still ${approve === 1 ? "waits" : "wait"} before approval.`);
  return parts.join(" ");
}

const trimmed = (s: string) => {
  const t = s.trim();
  const short = t.length > 160 ? `${t.slice(0, 157).trimEnd()}…` : t;
  return /[.!?…]$/.test(short) ? short : `${short}.`;
};
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

// ---- What it brings up ----------------------------------------------------------------------------------------------------------------

export type NextChoice =
  /** Sent to the assistant as the surveyor's own instruction, through the same checks as typed words. */
  | { label: string; send: string }
  /** Goes to where the thing is dealt with. */
  | { label: string; go: StepId; hash?: string }
  /** Puts the question away until the plan's state changes. */
  | { label: string; dismiss: true };

export interface NextPrompt {
  /** Its kind and the state it was asked in, so a question put away comes back only when that state changes. */
  id: string;
  text: string;
  choices: NextChoice[];
}

export interface NextInput {
  doc: SurveyDocument;
  points: readonly SurveyPoint[];
  /** The plan's checks as they stand (buildPlan's findings). */
  findings: readonly Finding[];
  /** The new plan against the old plan's own writing, when one was read. */
  transfer?: TransferReport | null;
  approved: boolean;
  /** The plan can't be changed here (the sample, a viewer): questions that would change it aren't asked. */
  readOnly: boolean;
  /** How many checks came up with changes made since the plan was saved (stage 365); none, or nothing changed, is 0. */
  raisedByEdits?: number;
}

/** The words each question's answer sends. The local rules read every one of them, so they work with the AI off. */
export const NEXT_WORDS = {
  oldPlan: "what is missing from the old plan",
  print: "why is the print marked not finished",
  approval: "what is still needed",
  today: "add today's date to the plan",
  points: "check the points",
  ready: "is it ready to print",
  changes: "check my changes",
} as const;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What the assistant brings up now, most pressing first, at most three: what the old plan has that the new one doesn't, what marks a
 * print "Not finished", what waits before approval, a date nobody has filled in, and, when nothing is left, that the plan is ready. Each is a
 * fact from the plan with one press to act on it.
 */
export function whatNext(input: NextInput): NextPrompt[] {
  const { doc, points, findings } = input;
  const out: NextPrompt[] = [];
  const print = findings.filter((f) => f.blocks.includes("export"));
  const approve = findings.filter((f) => f.blocks.includes("approval") && !f.blocks.includes("export"));
  const open = input.transfer?.open ?? 0;

  if (points.length === 0) {
    // Nothing to draw from yet. An old plan read alone still has its writing to settle.
    if (open === 0) return [{ id: "no-points", text: "There are no surveyed points yet, so there is nothing to draw. Bring in the survey file first.", choices: [{ label: "Open Import", go: "import" }] }];
  } else if (doc.lots.length === 0) {
    out.push({ id: "no-lots", text: `${count(points.length, "point is", "points are")} in, and no lot is drawn through them yet.`, choices: [{ label: "Open Lots", go: "boundary" }] });
  }

  const raised = input.raisedByEdits ?? 0;
  if (raised > 0)
    out.push({
      id: `changes:${raised}`,
      text: `${count(raised, "check came up", "checks came up")} with your changes since the plan was saved. Shall I go through what changed?`,
      choices: [
        { label: "Check my changes", send: NEXT_WORDS.changes },
        { label: "Not now", dismiss: true },
      ],
    });

  if (open > 0) {
    out.push({
      id: `old-plan:${open}`,
      text: `${count(open, "line", "lines")} of the old plan ${open === 1 ? "isn't" : "aren't"} settled on the new plan yet. The plan can't be approved until ${open === 1 ? "it is" : "they are"}.`,
      choices: [
        { label: "Show me", send: NEXT_WORDS.oldPlan },
        { label: "Open the list", go: "draft", hash: "old-plan-transfer" },
      ],
    });
  }

  if (print.length > 0) {
    out.push({ id: `print:${print.length}`, text: `The plan prints marked "Not finished" while ${count(print.length, "check is", "checks are")} open. The first: ${trimmed(print[0]!.message)}`, choices: [{ label: "Show me", send: NEXT_WORDS.print }] });
  }

  // The old plan's lines are one of these already, and are said above.
  const waiting = approve.filter((f) => f.code !== "OLD_PLAN_NOT_CARRIED");
  if (waiting.length > 0) {
    out.push({ id: `approval:${waiting.length}`, text: `${count(waiting.length, "thing waits", "things wait")} for you before the plan can be approved. The first: ${trimmed(waiting[0]!.message)}`, choices: [{ label: "Show me", send: NEXT_WORDS.approval }] });
  }

  // The date under the signature. Today's is offered only for a plan made now: a copy of an old plan carries the old plan's own date.
  if (!input.readOnly && !input.approved && doc.lots.length > 0 && fieldText(doc, "planDate") === "") {
    out.push(
      isCopy(doc)
        ? { id: "plan-date:copy", text: "The date under the signature is empty. This is a copy of an old plan, so it is the old plan's own date: type it as the paper prints it.", choices: [{ label: "Not now", dismiss: true }] }
        : {
            id: "plan-date",
            text: "The plan has no date under the signature. Shall I put today's?",
            choices: [
              { label: "Use today's date", send: NEXT_WORDS.today },
              { label: "Not now", dismiss: true },
            ],
          },
    );
  }

  if (out.length === 0 && doc.lots.length > 0) {
    out.push({
      id: input.approved ? "ready:approved" : "ready",
      text: input.approved ? "This version is approved, and ready to print." : "The plan is ready to print. It prints as a draft until you approve it on the Export step.",
      choices: [{ label: "Check it once more", send: NEXT_WORDS.ready }],
    });
  }
  return out.slice(0, 3);
}
