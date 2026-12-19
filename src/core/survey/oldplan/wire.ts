/**
 * What the server sends back while an old plan is read for the assistant (stage 366, ADR 0374): one line of JSON for each thing that
 * happened, so the surveyor sees the details, the list of the writing and the figures come in, and a slow read never looks like a
 * stopped one. The last line is the read itself, or why there is none. Pure, and the same on both sides.
 */
import { rawReadSchema, type RawRead } from "./read";

/** The parts of a read, in the words they are told in. */
export const READ_PARTS = ["details", "writing", "figures"] as const;
export type ReadPartName = (typeof READ_PARTS)[number];
export const PART_READ_WORDS: Record<ReadPartName, string> = {
  details: "Title, dates, names and notes",
  writing: "Every line of writing, listed",
  figures: "Bearings, distances and extents, copied twice",
};

export type ReadEvent =
  | { type: "reading"; parts: ReadPartName[] }
  | { type: "part"; part: ReadPartName; came: boolean }
  | { type: "alive" }
  /** `scansKept` is there only when keeping the scans was asked for. */
  | { type: "done"; raw: RawRead; scansKept?: boolean }
  | { type: "failed"; message: string };

export const readEventLine = (e: ReadEvent): string => `${JSON.stringify(e)}\n`;

const isPart = (p: unknown): p is ReadPartName => READ_PARTS.some((x) => x === p);

/** One line, checked: anything this version doesn't know is null, and a read that doesn't fit its form is a failed one, never half taken. */
export function readEventOf(line: string): ReadEvent | null {
  let v: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(line);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    v = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (v.type === "reading") return { type: "reading", parts: Array.isArray(v.parts) ? v.parts.filter(isPart) : [] };
  if (v.type === "part") return isPart(v.part) ? { type: "part", part: v.part, came: v.came === true } : null;
  if (v.type === "alive") return { type: "alive" };
  if (v.type === "failed") return { type: "failed", message: typeof v.message === "string" && v.message ? v.message.slice(0, 600) : "The old plan couldn't be read this time. Try again." };
  if (v.type !== "done") return null;
  const raw = rawReadSchema.safeParse(v.raw);
  if (!raw.success) return { type: "failed", message: "The read came back in a form this page doesn't know: Farbaek may have been updated. Reload the page, then read the old plan again." };
  return { type: "done", raw: raw.data as RawRead, ...(typeof v.scansKept === "boolean" ? { scansKept: v.scansKept } : {}) };
}

/** The whole lines in what has come so far, and what is left of the last one. */
export function takeLines(buffer: string): { lines: string[]; rest: string } {
  const parts = buffer.split("\n");
  const rest = parts.pop() ?? "";
  return { lines: parts.filter((l) => l.trim() !== ""), rest };
}
