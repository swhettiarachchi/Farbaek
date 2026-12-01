import "server-only";
import type { CloseUpPlace } from "@/core/survey/sketchintel/close-ups";
import type { SketchImage } from "@/server/ai/sketch-reader";

/**
 * Close-ups of the sketch photos for the check (stage 340, ADR 0343): a square of the photo round each place, three times larger, as a JPEG.
 * Cut on Farbaek's own server from the photos the surveyor sent; nothing new leaves it beyond these enlargements of those same photos.
 * Fails soft: a photo that can't be cut gives no close-ups, and the check runs on the whole photos as before.
 */

/** How much larger a close-up is than the photo, and its square's side as a share of the photo's shorter side. */
export const CLOSE_UP = { zoom: 3, share: 0.18, minSide: 96, maxSide: 360, maxOut: 900, quality: 85 } as const;

export interface CloseUp {
  image: SketchImage;
  /** Which photo it's cut from, counting from 0 in the order the photos are sent. */
  of: number;
  /** The middle of the crop on that photo, in its pixels. */
  x: number;
  y: number;
  what: string;
}

export async function cutCloseUps(photos: readonly SketchImage[], places: readonly CloseUpPlace[]): Promise<CloseUp[]> {
  if (places.length === 0) return [];
  // Loaded only here: a native library that can't load on a server costs the close-ups, never the read.
  let sharp: (typeof import("sharp"))["default"];
  try {
    sharp = (await import("sharp")).default;
  } catch {
    return [];
  }
  const out: CloseUp[] = [];
  for (const [k, p] of places.entries()) {
    const photo = photos[p.image];
    if (!photo) continue;
    try {
      const meta = await sharp(photo.data, { failOn: "error" }).metadata();
      const [w, h] = [meta.width ?? 0, meta.height ?? 0];
      if (w < CLOSE_UP.minSide || h < CLOSE_UP.minSide) continue;
      const side = Math.round(Math.min(CLOSE_UP.maxSide, Math.max(CLOSE_UP.minSide, Math.min(w, h) * CLOSE_UP.share)));
      const left = Math.round(Math.min(Math.max(0, p.x - side / 2), w - side));
      const top = Math.round(Math.min(Math.max(0, p.y - side / 2), h - side));
      const data = await sharp(photo.data, { failOn: "error" })
        .extract({ left, top, width: side, height: side })
        .resize(Math.min(CLOSE_UP.maxOut, side * CLOSE_UP.zoom))
        .jpeg({ quality: CLOSE_UP.quality })
        .toBuffer();
      out.push({ image: { name: `${photo.name}, close-up ${k + 1}`, mediaType: "image/jpeg", data }, of: p.image, x: p.x, y: p.y, what: p.what });
    } catch {
      // A photo sharp can't open gives no close-ups: the check still has the whole photo.
    }
  }
  return out;
}
