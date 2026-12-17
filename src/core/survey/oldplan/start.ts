/**
 * A plan started from an old plan alone (stage 360, ADR 0365): what the project is called, and what the screen says came of the read.
 * Sentences only, each from a count of real things.
 */
import type { SurveyDocument } from "../document";

/** What a read says of the figures, as the server reports it: counts, never the figures. */
export interface FiguresRead {
  /** How many of the two copies came back. None: the figures weren't read this time, and `missed` says so. */
  reads: 0 | 1 | 2;
  lots: number;
  sides: number;
  coordinates: number;
  /** The plan already kept figures from an earlier read, which these take the place of when the read is put on the plan. */
  replaces: boolean;
  dropped: string[];
  questions: string[];
  missed?: string;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * The project's name: the surveyor's own, or one said from what was read (the land's name, else the old plan's number), or the day.
 * Never a name made up: only words the surveyor typed or the read put on the plan.
 */
export function oldPlanProjectName(title: string, doc: SurveyDocument, now: Date): string {
  const typed = title.replace(/\s+/g, " ").trim();
  if (typed) return typed.slice(0, 120);
  const land = doc.sheet.landName.replace(/\s+/g, " ").trim();
  const number = doc.sheet.previousPlan.number.replace(/\s+/g, " ").trim();
  if (land) return `${land}${number ? `, from Plan ${number}` : ""}`.slice(0, 120);
  if (number) return `From Plan ${number}`.slice(0, 120);
  return `From an old plan, ${now.getUTCDate()} ${MONTHS[now.getUTCMonth()]} ${now.getUTCFullYear()}`;
}

const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

/** What the figures part of a read came to, in one or two sentences; empty when the figures weren't asked for. */
export function figuresSentence(f: FiguresRead | undefined): string {
  if (!f) return "";
  if (f.missed) return f.missed;
  if (f.lots === 0 && f.coordinates === 0) return "No bearings, distances or coordinates were found printed on it.";
  const parts: string[] = [];
  if (f.lots > 0) parts.push(`the bearings and distances of ${many(f.lots, "lot", "lots")} (${many(f.sides, "side", "sides")})`);
  if (f.coordinates > 0) parts.push(`${many(f.coordinates, "listed coordinate", "listed coordinates")}`);
  const copied = f.reads === 2 ? "Copied twice and set side by side" : "Copied once, since the second copy didn't come back, so nothing can be called agreed";
  return `${copied}: ${parts.join(" and ")}.${f.replaces ? " They take the place of the figures read before." : ""}`;
}

/** What a plan started from an old plan says when it opens. */
export function startedSentence(details: number, f: FiguresRead | undefined): string {
  const read = details > 0 ? `${many(details, "detail", "details")} read from the old plan and put on the new plan, each waiting for you to confirm it.` : "No title details could be read from the old plan.";
  const figures = f && f.lots > 0 ? ` The figures of ${many(f.lots, "lot", "lots")} are kept for you to check, then draw from.` : f?.missed ? ` ${f.missed}` : " No bearings or distances were found printed on it, so there is nothing to draw from yet.";
  return read + figures;
}
