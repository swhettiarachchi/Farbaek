/**
 * The last look at a plan an old plan was read into (stage 366, ADR 0374): what came across, what was there already, what is still
 * missing, what the two say differently, what waits for the surveyor, and which measurements to look at. It is counted from the plan as
 * it stands and the record it keeps of the read, by tested code alone, so the assistant, the checks report and the server all say the
 * same. It never calls a plan verified: nothing open is said as nothing open, and the surveyor approves.
 */
import { itemWords } from "../ai-draft";
import type { SurveyDocument } from "../document";
import { itemOf } from "../exceptions";
import type { Finding } from "../qc";
import { fmt } from "../units";
import { angleWords, shiftSentence, turnSentence, type AgainstPlan } from "./against-plan";
import { listGap, unlistedScans, type TransferLine, type TransferReport } from "./transfer";
import { sourcesSentence, whereDetail, whereOf } from "./where";

export interface ReportRow {
  /** What it is, and what the two plans say of it. */
  what: string;
  old?: string;
  now?: string;
  /** Where on the scan it was read. */
  where?: string;
  /** What to know or do about it. */
  why?: string;
}

export const REPORT_SECTIONS = ["missing", "conflicts", "confirm", "measures", "transferred", "there", "left"] as const;
export type ReportSectionId = (typeof REPORT_SECTIONS)[number];
export const SECTION_WORDS: Record<ReportSectionId, string> = {
  missing: "Still missing from your plan",
  conflicts: "Said differently on the two plans",
  confirm: "Waiting for you to confirm",
  measures: "Measurements and points to look at",
  transferred: "Brought over from the old plan",
  there: "On your plan already",
  left: "Changed on purpose, or left off by you",
};
/** The sections that hold something for the surveyor to settle. */
const OPEN: ReadonlySet<ReportSectionId> = new Set<ReportSectionId>(["missing", "conflicts", "confirm", "measures"]);

export interface OldPlanReport {
  /** What was read, in a sentence, and when. */
  read: string;
  at: string;
  sections: { id: ReportSectionId; rows: ReportRow[] }[];
  /** Things to settle, in all. */
  open: number;
  /** Writing on the paper no list holds, or null. */
  gap: string | null;
  /** How the figures were set beside the survey's, in sentences. */
  figures: string[];
  /** How many checks mark a print "Not finished", and how many hold approval, now. */
  stops: { printing: number; approval: number };
  /** The whole of it in a sentence or two. */
  verdict: string;
}

interface ReportInput {
  doc: SurveyDocument;
  transfer: TransferReport | undefined;
  against: AgainstPlan | undefined;
  findings: readonly Finding[];
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

export function oldPlanReport({ doc, transfer, against, findings }: ReportInput): OldPlanReport | null {
  const read = doc.detailsRead;
  if (!read || !(read.sources?.length || read.inventory?.length || read.figures)) return null;
  const rows: Record<ReportSectionId, ReportRow[]> = { missing: [], conflicts: [], confirm: [], measures: [], transferred: [], there: [], left: [] };
  const sources = read.sources ?? [];
  const placeOf = (l: TransferLine) => (l.file ? { where: whereOf(sources, { file: l.file, page: l.page ?? 1, part: l.part ?? "whole" }).said } : {});
  const keysOf = new Map((read.inventory ?? []).map((l) => [l.id, l.for ?? []]));

  // What the read put on the plan, item by item, with whether the surveyor has checked it.
  const fromScan = new Set<string>();
  for (const [key, p] of Object.entries(doc.provenance)) {
    if (p.source !== "ai_photo") continue;
    fromScan.add(key);
    const at = whereDetail(doc, key);
    const row: ReportRow = { what: itemOf(doc, key).label, now: itemWords(doc, key), ...(at ? { where: at.said, ...(at.words ? { old: at.words } : {}) } : {}) };
    if (p.reviewed) rows.transferred.push(row);
    else rows.confirm.push({ ...row, why: "Compare it with the paper, then say it is right." });
  }
  for (const t of read.toPlace) rows.missing.push({ what: t.text, why: "Where it stands isn't measured, so Farbaek doesn't draw it. Place it yourself if it belongs on the plan." });

  // Every line of the paper's writing.
  for (const l of transfer?.lines ?? []) {
    const row: ReportRow = { what: l.words, ...placeOf(l), ...(l.now ? { now: l.now } : {}), ...(l.why ? { why: l.why } : {}) };
    if (l.state === "missing") rows.missing.push(row);
    else if (l.state === "differs") rows.conflicts.push(row);
    else if (l.state === "unclear") rows.confirm.push(row);
    else if (l.state === "changed" || l.state === "left") rows.left.push(row);
    // Brought over by the read is said above, under its own name; the rest the plan had.
    else if (!(keysOf.get(l.id) ?? []).some((k) => fromScan.has(k))) rows.there.push({ ...row, ...(l.where ? { why: l.where } : {}) });
  }

  // The old plan's figures beside the survey's. Nothing here is put on the plan.
  const figures: string[] = [];
  const settled = findings.some((f) => f.code === "OLD_PLAN_FIGURES_DIFFER" && f.keep?.kept === true);
  if (against) {
    let agree = 0;
    for (const l of against.lots) {
      const turn = turnSentence(l);
      if (turn) figures.push(`Lot ${l.old}: ${turn}`);
      if (l.sides.length === 0 && l.why) figures.push(`Lot ${l.old}: ${l.why}`);
      for (const s of l.sides) {
        if (s.state === "agrees") agree += 1;
        else if (s.state === "unread") rows.measures.push({ what: `Side ${s.from} to ${s.to} of lot ${l.old}`, old: "not read in full", now: `${s.now.bearing}, ${fmt(s.now.metres, 2)} m`, why: "Compare it with the paper yourself." });
        else if (!settled) rows.measures.push({ what: `Side ${s.from} to ${s.to} of lot ${l.old}`, old: [s.old.bearing, s.old.distance].filter(Boolean).join(", "), now: `${s.now.bearing}, ${fmt(s.now.metres, 2)} m`, why: [s.apartM !== null ? `${fmt(Math.abs(s.apartM), 2)} m apart` : "", s.turnDeg !== null && Math.abs(s.turnDeg) > 1 / 60 ? `${angleWords(s.turnDeg)} apart` : ""].filter(Boolean).join(", ") });
      }
      if (l.extent?.differs && !settled) rows.measures.push({ what: `The extent of lot ${l.old}`, old: l.extent.text, now: `${fmt(l.extent.nowM2, 1)} m²`, why: `${fmt(l.extent.pct, 1)}% apart` });
    }
    if (agree > 0) figures.unshift(`${many(agree, "side agrees", "sides agree")} with the old plan's figures.`);
    if (against.shift) figures.push(shiftSentence(against.shift));
    for (const p of against.points) {
      if (p.differs && !settled) rows.measures.push({ what: `Point ${p.name}`, why: `Its coordinates are ${fmt(p.restM ?? 0, 2)} m apart on the two plans.` });
      else if (p.on === "absent") rows.measures.push({ what: `Point ${p.name}`, why: "The old plan names it, and no point of this survey has that number." });
    }
    if (settled) figures.push("Where they differ, you said this survey's figures stand.");
  } else if (read.figures?.drawn) figures.push("This plan was drawn from the old plan's own figures, so there is no survey to set them beside.");
  else if (!read.figures) figures.push("The old plan's bearings and distances weren't read, so they aren't compared.");

  const gapKind = listGap(doc);
  const gap = gapKind === "cut" ? "The paper has more writing than the list holds. Compare the rest with the paper yourself." : gapKind === "unlisted" ? `The writing on ${unlistedScans(doc)} was never listed. Read it again, or compare it with the paper yourself.` : null;
  const sections = REPORT_SECTIONS.filter((id) => rows[id].length > 0).map((id) => ({ id, rows: rows[id] }));
  const open = sections.filter((s) => OPEN.has(s.id)).reduce((n, s) => n + s.rows.length, 0) + (gap ? 1 : 0);
  const stopping = (what: "export" | "approval") => findings.filter((f) => f.blocks.includes(what)).length;
  const stops = { printing: stopping("export"), approval: stopping("approval") };
  const verdict =
    open === 0
      ? `Nothing read from the old plan is left open.${stops.approval > 0 ? ` ${many(stops.approval, "other check waits", "other checks wait")} before approval.` : " The rest is your own look at the sheet, and your approval."}`
      : `${many(open, "thing is", "things are")} still open, so the plan isn't settled against the old plan yet.`;
  return { read: sourcesSentence(sources) || "An old plan was read.", at: read.at, sections, open, gap, figures, stops, verdict };
}

/** The report as lines to print, each section with its rows. */
export function reportRowText(r: ReportRow): string {
  const sides = [r.old ? `old plan: ${r.old}` : "", r.now ? `this plan: ${r.now}` : ""].filter(Boolean).join("; ");
  const stop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
  // Words that end in a stop of their own ("09.65 P.") keep it, in quotes, where more follows them.
  const what = (sides || r.where) && /[.,;:]$/.test(r.what) ? `"${r.what}"` : r.what;
  const first = stop(`${what}${sides ? ` (${sides})` : ""}${r.where ? `, ${r.where}` : ""}`);
  return r.why ? `${first} ${stop(`${r.why.slice(0, 1).toUpperCase()}${r.why.slice(1)}`)}` : first;
}
