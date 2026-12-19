import "server-only";
import { createHash } from "node:crypto";
import { canonicalize } from "@/core/trust/canonical-json";
import { SRI_LANKA_CADASTRAL_V1, SRI_LANKA_CLASSIC_V1 } from "@/core/survey/sheet/template";
import { SURVEY_ENGINE_VERSION } from "@/core/survey/version";

/**
 * A plan's finished PDF, kept in the server's memory so a second open, a download after a print, or the print frame after its first
 * ask doesn't draw the sheet again (stage 362, ADR 0370).
 *
 * What a file is kept under is the SHA-256 of everything that decides its bytes, so a file is only ever given back for a request that
 * would have made the very same one:
 *
 * - whose it is: the workspace and the project. The route reads the project as the signed-in person first, through row level security,
 *   on every request; a kept file is looked for only after that read succeeds, and the workspace is in its key as well;
 * - what was asked: the kind of file and its options (the page of an SVG, the division of a block-out plan, a copy of an unfinished plan);
 * - which drawing: the version, its whole document, whether it could be read, and when it was saved (the PDF's own date);
 * - what it's drawn from: every point as it is now (a correction to a point changes the key), the corrections themselves, the
 *   coordinate system and who confirmed it, the surveyor's details, the approval (by whom and when, or none), whether the points came
 *   from an old plan's figures, and the project's name (the PDF's title when the plan has no number);
 * - what drew it: the engine's version and both sheet templates' ids and versions, with this cache's own format number.
 *
 * Anything left out of that list must not change the file. A part that can't be written as canonical JSON gives no key, and the file is
 * made afresh, never guessed at.
 *
 * It lives on `globalThis`: the server holds more than one copy of a module (the routes and the pages each have one), and a copy of
 * its own for each would keep the same file twice and miss the other's. A new deploy starts a new process with nothing kept.
 */

export interface KeptExport {
  body: Buffer;
  sha256: string;
  /** The file's name, as the route sends it. */
  name: string;
  /** What the export's record says the file holds. */
  options: Record<string, unknown>;
}

export interface ExportKeyParts {
  orgId: string;
  projectId: string;
  projectName: string;
  kind: string;
  /** The page asked for (an SVG's), 1 otherwise. */
  page: number;
  /** A block-out plan's division as it was asked, else null. */
  division: string | null;
  /** A plan with checks still open was asked for as a marked copy (stage 369). */
  unfinished: boolean;
  version: number;
  readable: boolean;
  createdAt: string;
  document: unknown;
  points: unknown;
  corrections: unknown;
  crsId: string;
  crsConfirmation: string | null;
  surveyor: unknown;
  approval: unknown;
  pointsFromOldPlan: boolean;
}

/** Raised when what a kept file holds changes shape, so files kept by an older build of this module are never read by a newer one. */
const FORMAT = 1;

/** The most kept at once, the largest single file kept, and how many files. A plan's PDF is a few hundred kilobytes. */
export const EXPORT_CACHE_LIMITS = { totalBytes: 32 * 1024 * 1024, fileBytes: 8 * 1024 * 1024, files: 64 } as const;

interface Store {
  files: Map<string, KeptExport>;
  bytes: number;
  /** Files being made now, so two asks for the same file at once draw it once. */
  making: Map<string, Promise<unknown>>;
}

const SLOT = Symbol.for("farbaek.survey.export-cache");

function store(): Store {
  const g = globalThis as { [SLOT]?: Store };
  g[SLOT] ??= { files: new Map(), bytes: 0, making: new Map() };
  return g[SLOT];
}

/**
 * A copy with the members that aren't there (undefined) left out, as a stored document has them. Only plain objects and lists are
 * opened: anything else (a date, a number that isn't one) is left for canonical JSON to take or refuse.
 */
function withoutAbsent(value: unknown, open: Set<object> = new Set()): unknown {
  if (value === null || typeof value !== "object") return value;
  if (open.has(value)) throw new Error("A part of the key holds itself.");
  const proto: unknown = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return value;
  open.add(value);
  const out = Array.isArray(value) ? value.map((v) => withoutAbsent(v, open)) : Object.fromEntries(Object.entries(value).flatMap(([k, v]) => (v === undefined ? [] : [[k, withoutAbsent(v, open)]])));
  open.delete(value);
  return out;
}

/** The key a file is kept under, or null when it can't be worked out (and so nothing is kept or given back). */
export function exportCacheKey(parts: ExportKeyParts): string | null {
  try {
    const drawnBy = { engine: SURVEY_ENGINE_VERSION, templates: [SRI_LANKA_CADASTRAL_V1, SRI_LANKA_CLASSIC_V1].map((t) => `${t.id}@${t.version}`), format: FORMAT };
    return createHash("sha256").update(canonicalize(withoutAbsent({ ...parts, drawnBy }))).digest("hex");
  } catch {
    return null;
  }
}

/** A kept file, moved to the newest end so the least lately used goes first. */
export function keptExport(key: string | null): KeptExport | null {
  if (!key) return null;
  const s = store();
  const found = s.files.get(key);
  if (!found) return null;
  s.files.delete(key);
  s.files.set(key, found);
  return found;
}

/** Keeps a file, dropping the least lately used until it fits. A file over the single-file limit isn't kept. */
export function keepExport(key: string | null, file: KeptExport): void {
  if (!key || file.body.length > EXPORT_CACHE_LIMITS.fileBytes) return;
  const s = store();
  const old = s.files.get(key);
  if (old) {
    s.bytes -= old.body.length;
    s.files.delete(key);
  }
  s.files.set(key, file);
  s.bytes += file.body.length;
  for (const [oldest, f] of s.files) {
    if (s.bytes <= EXPORT_CACHE_LIMITS.totalBytes && s.files.size <= EXPORT_CACHE_LIMITS.files) break;
    s.files.delete(oldest);
    s.bytes -= f.body.length;
  }
}

/**
 * Runs `make` once for a key however many ask at the same moment: the others wait for the first. Without a key each ask runs its own.
 * A failure is given to everyone waiting and nothing of it is remembered.
 */
export function makeOnce<T>(key: string | null, make: () => Promise<T>): Promise<T> {
  if (!key) return make();
  const s = store();
  const running = s.making.get(key) as Promise<T> | undefined;
  if (running) return running;
  const started = make().finally(() => {
    if (s.making.get(key) === started) s.making.delete(key);
  });
  s.making.set(key, started);
  return started;
}

/** How much is kept, for tests. */
export function exportCacheSize(): { files: number; bytes: number } {
  const s = store();
  return { files: s.files.size, bytes: s.bytes };
}

/** Forgets every kept file, for tests. */
export function clearExportCache(): void {
  const s = store();
  s.files.clear();
  s.making.clear();
  s.bytes = 0;
}

/**
 * Whether this very file is already in the project's record (stage 362): the same version, kind and SHA-256 among the exports the
 * project reads back (its last fifty), so opening a file again doesn't write another row. Once a version is approved, only a row
 * written since that approval counts, because "approved and exported" is read from the rows written after it.
 */
export function alreadyRecorded(exports: readonly { kind: string; drawing_version: number; sha256: string; created_at: string }[], file: { version: number; kind: string; sha256: string; approvedAt: string | null }): boolean {
  return exports.some((e) => e.drawing_version === file.version && e.kind === file.kind && e.sha256 === file.sha256 && (file.approvedAt === null || e.created_at >= file.approvedAt));
}
