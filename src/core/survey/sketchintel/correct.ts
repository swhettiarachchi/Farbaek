/**
 * The surveyor's corrections of a sketch's reading (stage 249, ADR 0257): a number the reader got wrong ("10" that is really 20),
 * corrected once, and everything the sketch drew from it redrawn, so a plan comes right in a press instead of by hand.
 *
 * - **A correction is kept beside the reading,** with who made it and when; the reading itself stays as read, so the evidence is never
 *   rewritten. The engine reads the drawing with the corrections applied.
 * - **Redrawing touches only what the sketch drew and nobody has confirmed:** those items the corrected reading no longer proposes are
 *   taken off, and what it now proposes is put on, waiting for the surveyor as before. An item the surveyor confirmed or edited is
 *   never changed; when the correction would change it, it's named, for them to correct on the Lots step.
 */
import type { SketchReading } from "../autosurvey/sketch";
import type { SurveyDocument } from "../document";
import { correctedReadings, numberKey, type SketchCorrection } from "./corrected";
import { applySketch, sketchItemId } from "./apply";
import type { SketchInterpretation } from "./interpret";
import type { SurveyPoint } from "../parcel";
import { interpretDocument, looksLikeAnotherJob, strangeNumbers } from "./findings";

export { correctedDrawing, correctedReadings, numberKey, type SketchCorrection } from "./corrected";

/**
 * The corrections Farbaek makes itself when a sketch is read (stage 252, ADR 0260): only the plain ones the engine would offer in one
 * press (a number written where another surveyed point belongs, whose own number isn't written, and which exactly one point has).
 * Recorded with no person (`by: null`), so every screen says they're Farbaek's; what they draw waits for the surveyor like everything
 * the sketch draws, and each is put back in one press. One round only: a correction never leads to another without the surveyor.
 */
export function autoCorrections(questions: readonly { suggest?: { file: string; reading: string; label: string; to: string } }[], readings: readonly SketchReading[], at: Date, existing: readonly SketchCorrection[] = []): SketchCorrection[] {
  const out: SketchCorrection[] = [];
  // A number written more than once on its photo can't be corrected at one place: a correction renumbers every copy.
  const written = (file: string, text: string) => readings.filter((r) => r.file === file && r.kind === "point" && numberKey(r.text) === numberKey(text)).length;
  for (const q of questions) {
    const s = q.suggest;
    if (!s) continue;
    const raw = readings.find((r) => r.id === s.reading && r.file === s.file && r.kind === "point");
    if (!raw || written(s.file, raw.text) > 1 || out.some((c) => c.file === s.file && numberKey(c.label) === numberKey(raw.text))) continue;
    // The number it would become is written on the photo too, somewhere else (stage 309): both points are on the sketch, so the place
    // only asks. A house's corners 14 and 17, close on the ground, are written close on the sketch, and a sketch isn't drawn to scale.
    // Counted as the numbers now read, with the corrections already made (a re-read keeps them, stage 306).
    if (correctedReadings(readings, existing).some((r) => r.file === s.file && r.kind === "point" && r.id !== raw.id && numberKey(r.text) === numberKey(s.to))) continue;
    out.push({ file: s.file, label: raw.text, to: s.to, by: null, at: at.toISOString() });
  }
  // Two numbers on one photo corrected to the same point would join two corners into one: neither is made.
  return out.filter((c) => out.filter((x) => x.file === c.file && numberKey(x.to) === numberKey(c.to)).length === 1);
}

/**
 * A sketch just read, with Farbaek's plain corrections made (ADR 0260), when they help: kept only if the corrected reading still draws
 * at least as many lots and asks no more questions than the reading as read. Otherwise the reading stays as read, and the questions ask.
 */
export function withAutoCorrections(doc: SurveyDocument, points: readonly SurveyPoint[], at: Date): { document: SurveyDocument; corrections: SketchCorrection[] } {
  const sketch = doc.sketch;
  const asRead = interpretDocument(doc, points);
  if (!sketch || !asRead) return { document: doc, corrections: [] };
  // A sketch that may be another job's (stage 303) is never corrected by Farbaek: where its numbers are written says nothing about this job.
  if (looksLikeAnotherJob(strangeNumbers(asRead))) return { document: doc, corrections: [] };
  const plain = autoCorrections(asRead.questions, sketch.readings, at, sketch.corrections ?? []);
  if (plain.length === 0) return { document: doc, corrections: [] };
  const corrected: SurveyDocument = { ...doc, sketch: { ...sketch, corrections: [...(sketch.corrections ?? []), ...plain] } };
  const after = interpretDocument(corrected, points);
  const lots = (i: SketchInterpretation | null) => i?.proposals.filter((p) => p.kind === "lot").length ?? 0;
  if (!after || lots(after) < lots(asRead) || after.questions.length > asRead.questions.length) return { document: doc, corrections: [] };
  return { document: corrected, corrections: plain };
}

/** Whether an item on the plan was put there by the sketch and is still waiting for the surveyor (never confirmed, never edited). */
const waiting = (doc: SurveyDocument, key: string) => doc.provenance[key]?.source === "ai_photo" && doc.provenance[key]?.reviewed === false;

export interface Redrawn {
  document: SurveyDocument;
  /** Items taken off: the sketch drew them from the reading before the correction, and nobody had confirmed them. */
  removed: string[];
  /** Items put on from the corrected reading, waiting for the surveyor. */
  added: string[];
  /** Items the surveyor had confirmed or edited that the corrected reading no longer proposes: left as they are, and named. */
  kept: string[];
}

/** Where a sketch item is on the plan, by its id, as its provenance key. */
const keyOf = (doc: SurveyDocument, id: string): string | null =>
  doc.lots.some((l) => l.id === id)
    ? `lot:${id}`
    : doc.features.some((f) => f.id === id)
      ? `feature:${id}`
      : (doc.symbols ?? []).some((s) => s.id === id)
        ? `symbol:${id}`
        : doc.roads.some((r) => r.id === id)
          ? `road:${id}`
          : null;

/**
 * Redraws what a corrected reading changes. `before` is the interpretation the plan was drawn from, `after` the one with the corrections:
 * an item `before` proposed that `after` doesn't is taken off if it's still waiting, or named if the surveyor confirmed it; then the
 * corrected reading's proposals that `before` didn't make are applied as a fresh read's are. What `before` proposed too is never put back:
 * an item the surveyor took off stays off. A sketch lot taken off is replaced by the corrected one even beside a lot drawn by hand.
 */
export function redrawFromCorrection(doc: SurveyDocument, before: SketchInterpretation | null, after: SketchInterpretation | null, points?: readonly SurveyPoint[]): Redrawn {
  const now = new Set((after?.proposals ?? []).map(sketchItemId));
  const gone = (before?.proposals ?? []).map(sketchItemId).filter((id) => !now.has(id));
  // Lines and symbols an earlier version of the reader drew that the sketch as read now doesn't draw at all (three partial outlines inside a
  // house, stage 304): taken off with the rest while nobody has confirmed them. Lots and roads stay: their replacement may not be drawn.
  const proposed = new Set([...(before?.proposals ?? []), ...(after?.proposals ?? [])].map(sketchItemId));
  if (after) for (const x of [...doc.features, ...(doc.symbols ?? [])]) if (x.id.startsWith("sk-") && !proposed.has(x.id) && !gone.includes(x.id) && waiting(doc, keyOf(doc, x.id) ?? "")) gone.push(x.id);
  const next: SurveyDocument = structuredClone(doc);
  const removed: string[] = [];
  const kept: string[] = [];
  for (const id of gone) {
    const key = keyOf(next, id);
    if (!key) continue;
    if (!waiting(next, key)) {
      kept.push(key);
      continue;
    }
    if (key.startsWith("lot:")) next.lots = next.lots.filter((l) => l.id !== id);
    else if (key.startsWith("feature:")) next.features = next.features.filter((f) => f.id !== id);
    else if (key.startsWith("symbol:")) next.symbols = (next.symbols ?? []).filter((s) => s.id !== id);
    else next.roads = next.roads.filter((r) => r.id !== id);
    delete next.provenance[key];
    removed.push(key);
  }
  if (!after) return { document: next, removed, added: [], kept };
  const made = new Set((before?.proposals ?? []).map(sketchItemId));
  const fresh = { ...after, proposals: after.proposals.filter((p) => !made.has(sketchItemId(p))) };
  // Where the land is comes from the whole reading and the project's points, not only what is redrawn (neighbours' lines, stage 336).
  const applied = applySketch(next, fresh, { lotReplaces: removed.some((k) => k.startsWith("lot:")), context: after, ...(points ? { points } : {}) });
  return { document: applied.document, removed, added: applied.added.map((a) => a.key), kept };
}
