/**
 * Where Farbaek puts each surveyed point on each sketch photo (stage 315, ADR 0319): the fit of where the numbers it read are written to
 * their surveyed points (ADR 0255), applied to every point, so the independent check can look at each place on the photo and say what the
 * sketch has there. A point read clearly at its own place is given where it's written; the others where the fit puts them. Nothing is
 * taken from these places but which point the check is asked about: no position on the plan comes from a photo.
 */
import { drawnPointIds, type SurveyDocument } from "../document";
import type { SurveyPoint } from "../parcel";
import { correctedReadings } from "./corrected";
import { placedNumbers } from "./findings";
import { photoPlacesRead } from "./placement";
import { PHOTO_MAX } from "./check-record";
import { checkItems } from "./verify";
import { seenFrame } from "./frame";
import { carriedOnPhoto } from "./carry";

/** The most places one check asks about: far more than a sketch numbers. */
export const PLACES_LIMIT = 120;

export interface CheckPlace {
  /** The surveyed point's number. */
  point: string;
  /** Which photo, counting from 0 in the order the photos are sent. */
  image: number;
  x: number;
  y: number;
  /** Whether the plan drew the point when it was placed: only such a point's place can hold approval. */
  used: boolean;
}

/**
 * Each surveyed point's place on each photo with a fit, on the photo (in its pixels, across and down): the points the plan draws first, then
 * the rest, so a mark the plan leaves out is looked at too.
 */
export function checkPlaces(doc: SurveyDocument, points: readonly SurveyPoint[], files: readonly string[]): CheckPlace[] {
  return placesOnPhotos(doc, points, files).slice(0, PLACES_LIMIT).map(({ point, image, x, y, used }) => ({ point, image, x, y, used }));
}

/**
 * The same places for the ink check (stage 347, ADR 0349), each with whether it's where the point's own number is read written: a place
 * only the fit gives, or one a line was carried to, isn't, and the ink check never says a line is missing between such places. Every point,
 * not the check's first 120: a point left off would make the end beside it look clear of others (review of stage 347).
 */
export function inkPlaces(doc: SurveyDocument, points: readonly SurveyPoint[], files: readonly string[]): (CheckPlace & { read: boolean })[] {
  return placesOnPhotos(doc, points, files);
}

function placesOnPhotos(doc: SurveyDocument, points: readonly SurveyPoint[], files: readonly string[]): (CheckPlace & { read: boolean })[] {
  const sketch = doc.sketch;
  if (!sketch) return [];
  const placed = placedNumbers(correctedReadings(sketch.readings, sketch.corrections ?? []));
  const drawn = drawnPointIds(doc);
  const used = new Set([...checkItems(doc, points).flatMap((it) => it.points), ...points.filter((p) => drawn.has(p.id)).map((p) => p.pointId)]);
  const out: (CheckPlace & { read: boolean })[] = [];
  files.forEach((file, image) => {
    const place = photoPlacesRead(placed, points, file);
    if (!place) return;
    // On the photo: within its size in pixels when the read kept it (stage 316), else within the largest Farbaek keeps.
    const size = sketch.sizes?.find((s) => s.file === file);
    // In the frame the reader saw the photo in (review of stage 340): a large photo is seen scaled down, and its places are in that frame.
    const seen = size ? seenFrame(size) : null;
    const [w, h] = seen ? [seen.width, seen.height] : [PHOTO_MAX, PHOTO_MAX];
    // A point a line was carried to is looked at where the sketch's stroke carries on to, not where the fit puts it (stage 343).
    const carried = carriedOnPhoto(doc, points, file, place);
    for (const p of points) {
      const moved = carried.get(p.id);
      const at = moved ? { ...moved, read: false } : place(p);
      const [x, y] = [Math.round(at.x), Math.round(at.y)];
      if (x >= 0 && x <= w && y >= 0 && y <= h) out.push({ point: p.pointId, image, x, y, used: used.has(p.pointId), read: at.read });
    }
  });
  return out.sort((a, b) => Number(b.used) - Number(a.used));
}
