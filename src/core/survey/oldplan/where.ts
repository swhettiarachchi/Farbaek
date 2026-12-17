/**
 * Where on a scan a detail was read, in words and as a box to show (stage 360, ADR 0367). The reader says which of nine parts of the
 * page it saw a detail in. That is a place to look, never a measurement: the box is drawn to help the eye find the words.
 */
import type { ReadSource, ReadTrace, SurveyDocument } from "../document";
import type { FiguresRecord, PagePart } from "./figures";

export const PART_WORDS: Record<PagePart, string> = {
  top_left: "top left",
  top: "top middle",
  top_right: "top right",
  left: "middle left",
  middle: "middle",
  right: "middle right",
  bottom_left: "bottom left",
  bottom: "bottom middle",
  bottom_right: "bottom right",
  whole: "whole page",
};

/** The kept scans, by their hashes, that no source on the plan's record names: the scans of a read that was never put on the plan. */
export function unusedScans(kept: readonly string[], sources: readonly { sha256: string }[]): string[] {
  const named = new Set(sources.map((s) => s.sha256));
  return [...new Set(kept)].filter((h) => !named.has(h)).slice(0, 24);
}

/** The part as a box on the page, in hundredths of its width and height from the top left. The whole page has no box. */
export function partBox(part: PagePart): { x: number; y: number; w: number; h: number } | null {
  if (part === "whole") return null;
  const col = part.endsWith("left") ? 0 : part.endsWith("right") ? 2 : 1;
  const row = part.startsWith("top") ? 0 : part.startsWith("bottom") ? 2 : 1;
  return { x: (col * 100) / 3, y: (row * 100) / 3, w: 100 / 3, h: 100 / 3 };
}

export interface Where {
  /** The scan it names, or null when the plan's list no longer holds it. */
  source: ReadSource | null;
  page: number;
  part: PagePart;
  /** "old plan.jpg, top right" or "deed.pdf, page 2, bottom middle". */
  said: string;
}

/** A place on one of the plan's scans, said the way a person would point at it. */
export function whereOf(sources: readonly ReadSource[], at: { file: number; page: number; part: PagePart }): Where {
  const source = sources[at.file - 1] ?? null;
  const many = (source?.pages ?? 1) > 1 || source?.kind === "application/pdf";
  const place = at.part === "whole" ? "" : PART_WORDS[at.part];
  const said = [source ? source.name : "A scan no longer listed", many ? `page ${at.page}` : "", place].filter(Boolean).join(", ");
  return { source, page: at.page, part: at.part, said };
}

/** Where one detail of a plan was read, or null when nothing was kept of it. */
export function whereDetail(doc: SurveyDocument, key: string): (Where & { words: string }) | null {
  const trace: ReadTrace | undefined = doc.detailsRead?.trace?.[key];
  if (!trace) return null;
  return { ...whereOf(doc.detailsRead?.sources ?? [], trace), words: trace.words };
}

/** What a read was made from, in a sentence: "Read from old plan.jpg and deed.pdf (3 pages)." */
export function sourcesSentence(sources: readonly ReadSource[]): string {
  if (sources.length === 0) return "";
  const names = sources.map((s) => (s.pages > 1 ? `${s.name} (${s.pages} pages)` : s.name));
  const list = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]!;
  return `Read from ${list}.`;
}

/** A figures record said short, for a review brought back without the read's own count. */
export function figuresCount(record: FiguresRecord): { lots: number; sides: number; coordinates: number } {
  return { lots: record.lots.length, sides: record.lots.reduce((sum, l) => sum + l.legs.length, 0), coordinates: record.coordinates.length };
}
