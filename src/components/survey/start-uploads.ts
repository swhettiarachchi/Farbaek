/**
 * The start screen's files as they're kept in this browser, and back (stage 250, ADR 0258). Only what the screen needs to show them
 * again is kept: a survey file's text, a code library's text, a sketch photo as shrunk, and a document's name. What Farbaek found in
 * each is worked out again, by the same readers, when they come back. Nothing here is trusted by the server, which reads every file again.
 */
import { ADJUST_METHODS, type AdjustMethod } from "@/core/survey/adjust";
import { sketchFileNames } from "@/core/survey/autosurvey/sketch";
import { START_LIMITS, notReadYet, type FileRead } from "@/core/survey/autosurvey/start";
import { LIBRARY_LIMITS, parseCodeLibrary, type LibraryRead } from "@/core/survey/codelib";
import { IMPORT_LIMITS } from "@/core/survey/import/delimited";
import { WORKBOOK_LIMITS, pointSheets, readWorkbook, sheetNote, sheetSourceName } from "@/core/survey/import/workbook";

/** Photos or scans of the deed or an old plan read at a time, and a scanned PDF's limits: the server's PHOTO_LIMITS (drafting.ts). */
export const DEED_LIMITS = { photos: 6, pdfBytes: 3_000_000, totalBytes: 5_500_000 } as const;

/** A survey file's text: UTF-8 first, strictly; a file that isn't (CASS files are often in the Chinese GBK code page) is read as GB18030, and said. */
export async function decodeSurveyText(file: Blob): Promise<{ content: string; encoding: string | null }> {
  const bytes = await file.arrayBuffer();
  try {
    return { content: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: null };
  } catch {
    return { content: new TextDecoder("gb18030").decode(bytes), encoding: "Read as Chinese GB18030 text, the way CASS often writes it. Check the codes read right." };
  }
}

/** One uploaded file and what Farbaek found in it, read here so the surveyor sees it at once. The server reads it all again. */
export type Upload =
  | { key: string; name: string; size: number; kind: "survey-data"; content: string; read: FileRead | null; problem: string | null; encoding: string | null; adjust: AdjustMethod | null }
  /** A field sketch, shrunk as it's added so a photo this device can't open is said at once, not after the plan exists. */
  | { key: string; name: string; size: number; kind: "sketch"; photo: Blob | null; problem: string | null; deed?: true; pdf?: true; /** Taken as an old plan or deed by `sortPhotos`, not by the surveyor's own press (stage 361). */ guessed?: true }
  | { key: string; name: string; size: number; kind: "document"; reason: string }
  /** An office code library (ADR 0237): read here to show, and again on the server. */
  | { key: string; name: string; size: number; kind: "code-library"; content: string; read: LibraryRead };

/**
 * What a photo is taken as before the surveyor says (stage 361). A field sketch is read against the survey's points, so with no
 * survey file on the screen a photo can only be an earlier plan or a deed: it is taken as one, and its card says so. Once a survey
 * file is there, a photo taken that way goes back to being a sketch, as every photo added beside survey data is. A photo the
 * surveyor marked themselves is never changed. No picture is looked at here: this is only which of the two reads a photo gets.
 */
export function sortPhotos(list: readonly Upload[]): Upload[] {
  if (!list.some((u) => u.kind === "survey-data")) return [...list];
  return list.map((u) => (u.kind === "sketch" && !u.pdf && u.guessed ? { key: u.key, name: u.name, size: u.size, kind: u.kind, photo: u.photo, problem: u.problem } : u));
}

/** Photos just added, each taken as an old plan or deed when the screen holds no survey file (see `sortPhotos`). */
export function withNewPhotos(now: readonly Upload[], added: readonly Upload[]): Upload[] {
  const hasData = [...now, ...added].some((u) => u.kind === "survey-data");
  const fresh = added.map((u): Upload => (u.kind === "sketch" && !u.pdf && !u.deed && u.photo && !hasData ? { ...u, deed: true, guessed: true } : u));
  return sortPhotos([...now, ...fresh]);
}

/**
 * An Excel workbook as the start screen's files (stage 359, ADR 0361): each sheet that could hold points is its own survey file, its
 * cells as text, read by the same readers as a CSV and again by the server. A sheet that can't be read keeps its reason, and a
 * workbook with no table of points says so. What is kept and sent is the text, named after the workbook and the sheet.
 */
export async function workbookUploads(file: File, nextKey: () => string): Promise<Upload[]> {
  const unread = (name: string, problem: string): Upload => ({ key: nextKey(), name, size: file.size, kind: "survey-data", content: "", read: null, problem, encoding: null, adjust: null });
  if (file.size > WORKBOOK_LIMITS.fileBytes) return [unread(file.name, `This workbook is larger than ${WORKBOOK_LIMITS.fileBytes / 1024 / 1024} MB. Keep only the sheet with this survey's points, or save that sheet as CSV.`)];
  const book = await readWorkbook(new Uint8Array(await file.arrayBuffer()));
  if (!book.ok) return [unread(file.name, book.problem)];
  const sheets = pointSheets(book.sheets);
  if (sheets.length === 0) return [unread(file.name, "No sheet of this workbook has a table of points: each row needs at least a point number, an easting and a northing.")];
  // Sheets too narrow to hold points (a cover page, a list of notes) are left out, and said on the first sheet's card.
  const left = book.sheets.filter((s) => s.rows > 0 && !sheets.includes(s)).map((s) => `"${s.name}"`);
  const leftOut = left.length === 0 ? "" : left.length === 1 ? ` The sheet ${left[0]} has no row of three cells, so it holds no points and isn't read.` : ` The sheets ${left.join(", ")} have no row of three cells, so they hold no points and aren't read.`;
  return sheets.map((s, i) => {
    const name = sheetSourceName(file.name, s.name);
    if (s.problem) return unread(name, s.problem);
    if (s.csv.length > IMPORT_LIMITS.maxBytes) return unread(name, `The sheet "${s.name}" is larger than ${IMPORT_LIMITS.maxBytes / 1024 / 1024} MB as text. Keep only this survey's points on it.`);
    return { key: nextKey(), name, size: s.csv.length, kind: "survey-data", content: s.csv, read: null, problem: null, encoding: sheetNote(s) + (i === 0 ? leftOut : ""), adjust: null };
  });
}

/** One file as it's kept: nothing worked out from it, and nothing that couldn't be used. */
export type KeptUpload =
  | { name: string; size: number; kind: "survey-data"; content: string; encoding: string | null; adjust: AdjustMethod | null }
  | { name: string; size: number; kind: "sketch"; photo: Blob; deed?: true; pdf?: true }
  | { name: string; size: number; kind: "document" }
  | { name: string; size: number; kind: "code-library"; content: string };

/** What the start screen keeps: its files, the title typed and the grid chosen. Never the consent to read sketches: that's asked again. */
export interface KeptStart {
  v: 1;
  title: string;
  crsId: string;
  uploads: KeptUpload[];
  /** When Generate Plan was pressed with these files: a refresh before its answer can't tell whether the plan was made. */
  sentAt?: number;
}

/** The files to keep: a file too large to use, or a photo this device couldn't open, isn't kept, since it can't be sent anyway. */
export function toKept(uploads: readonly Upload[], title: string, crsId: string, sentAt?: number): KeptStart {
  const kept: KeptUpload[] = [];
  for (const u of uploads) {
    if (u.kind === "survey-data") {
      if (u.content) kept.push({ name: u.name, size: u.size, kind: u.kind, content: u.content, encoding: u.encoding, adjust: u.adjust });
    } else if (u.kind === "sketch") {
      if (u.photo) kept.push({ name: u.name, size: u.size, kind: u.kind, photo: u.photo, ...(u.deed ? { deed: true as const } : {}), ...(u.pdf ? { pdf: true as const } : {}) });
    } else if (u.kind === "document") kept.push({ name: u.name, size: u.size, kind: u.kind });
    else kept.push({ name: u.name, size: u.size, kind: u.kind, content: u.content });
  }
  return { v: 1, title: title.slice(0, 200), crsId: crsId.slice(0, 40), uploads: kept, ...(sentAt !== undefined ? { sentAt } : {}) };
}

const str = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max;
const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;
const isBlob = (x: unknown): x is Blob => typeof Blob !== "undefined" && x instanceof Blob;

/**
 * The files back, as the screen shows them before reading them again: survey files and libraries are read by the caller, as when
 * they were added. Anything kept that doesn't look like this code wrote it is left out, so a damaged entry can't break the screen.
 */
export function fromKept(value: unknown, nextKey: () => string): { title: string; crsId: string; uploads: Upload[]; sent: boolean } | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<KeptStart>;
  if (v.v !== 1 || !Array.isArray(v.uploads)) return null;
  const uploads: Upload[] = [];
  for (const raw of v.uploads.slice(0, START_LIMITS.files)) {
    if (!raw || typeof raw !== "object") continue;
    const u = raw as Record<string, unknown>;
    if (!str(u.name, 300) || !u.name || !num(u.size)) continue;
    const base = { key: nextKey(), name: u.name, size: u.size };
    if (u.kind === "survey-data" && str(u.content, IMPORT_LIMITS.maxBytes)) {
      const adjust = typeof u.adjust === "string" && (ADJUST_METHODS as readonly string[]).includes(u.adjust) ? (u.adjust as AdjustMethod) : null;
      // A workbook sheet's note (stage 359) is longer than an encoding's.
      uploads.push({ ...base, kind: "survey-data", content: u.content, read: null, problem: null, encoding: str(u.encoding, 900) ? u.encoding : null, adjust });
    } else if (u.kind === "sketch" && isBlob(u.photo)) {
      // A PDF is only ever the deed (stage 296): kept without its mark, it comes back as the deed, never as a sketch.
      uploads.push({
        ...base,
        kind: "sketch",
        photo: u.photo,
        problem: null,
        ...(u.deed === true || u.pdf === true ? { deed: true as const } : {}),
        ...(u.pdf === true ? { pdf: true as const } : {}),
      });
    } else if (u.kind === "document") {
      uploads.push({ ...base, kind: "document", reason: notReadYet(u.name) });
    } else if (u.kind === "code-library" && str(u.content, LIBRARY_LIMITS.bytes)) {
      uploads.push({ ...base, kind: "code-library", content: u.content, read: parseCodeLibrary(u.content) });
    }
  }
  return { title: str(v.title, 200) ? v.title : "", crsId: str(v.crsId, 40) ? v.crsId : "", uploads, sent: num(v.sentAt) };
}

/** Sketch photos kept until their read is saved: which run they belong to, and the photos as sent. */
export interface KeptSketches {
  v: 1;
  jobId: string | null;
  /** When the plan's sketches had last been read as these were kept (null for none): a newer read is what reading these makes. */
  before: string | null;
  photos: { name: string; blob: Blob }[];
}

/** The photos back, or null when what's kept isn't photos this code wrote. */
export function keptSketches(value: unknown): KeptSketches | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<KeptSketches>;
  if (v.v !== 1 || !Array.isArray(v.photos) || v.photos.length === 0 || v.photos.length > 6) return null;
  const photos = v.photos.filter((p): p is { name: string; blob: Blob } => !!p && typeof p === "object" && str(p.name, 300) && isBlob(p.blob));
  if (photos.length !== v.photos.length) return null;
  return { v: 1, jobId: str(v.jobId, 40) ? v.jobId : null, before: str(v.before, 40) ? v.before : null, photos };
}

/**
 * Whether the photos kept here were read after all: the plan has a read newer than the one it had when they were kept, from photos named
 * exactly as the server names these. No clock is compared, so a phone naming every shot "image.jpg" can't make an earlier read pass.
 */
export function readAlready(kept: { before: string | null; names: readonly string[] }, record: { readAt: string; files: readonly string[] } | null): boolean {
  if (!record || record.readAt === kept.before) return false;
  const names = sketchFileNames(kept.names);
  return names.length === record.files.length && names.every((n, i) => record.files[i] === n);
}
