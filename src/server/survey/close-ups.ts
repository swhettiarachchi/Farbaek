import "server-only";
import type { CloseUpPlace } from "@/core/survey/sketchintel/close-ups";
import type { SketchImage } from "@/server/ai/sketch-reader";
import { seenFrame } from "@/core/survey/sketchintel/frame";

/**
 * Close-ups of the sketch photos for the check (stage 340, ADR 0343): a square of the photo round each place, three times larger, as a JPEG.
 * Cut on Farbaek's own server from the photos the surveyor sent; nothing new leaves it beyond these enlargements of those same photos.
 * Fails soft: a photo that can't be cut gives no close-ups, and the check runs on the whole photos as before.
 *
 * The writing along a line (stage 349, ADR 0351) is cut as two strips turned so its line runs across, one each way up, instead of the
 * square: the check says which it read the right way up. A corner or a mark sharing the place keeps its square too.
 */

/** How much larger a close-up is than the photo, and its square's side as a share of the photo's shorter side. */
// The smallest side keeps two places merged into one crop (CLOSE_UPS.samePlace, 60 px apart in the frame seen) both inside it.
export const CLOSE_UP = { zoom: 3, share: 0.18, minSide: 160, maxSide: 360, maxOut: 900, quality: 85 } as const;

export interface CloseUp {
  image: SketchImage;
  /** Which photo it's cut from, counting from 0 in the order the photos are sent. */
  of: number;
  /** The middle of the crop as cut (moved inward at an edge), in the frame the reader saw the photo in, as places are. */
  x: number;
  y: number;
  what: string;
  /** For a strip of writing turned along its line (stage 349): the line's key, and which way up it's turned. */
  key?: string;
  turned?: "along" | "other";
}

/** A strip's height as a share of its width: about the room a code written along a line takes, with the line through it. */
export const STRIP_SHARE = 0.5;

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
      // A place is in the frame the reader saw the photo in (review of stage 340): the file's pixels are that, scaled back up.
      const { scale } = seenFrame({ width: w, height: h });
      const [px, py] = [p.x / scale, p.y / scale];
      if (px < 0 || py < 0 || px > w || py > h) continue;
      const side = Math.round(Math.min(CLOSE_UP.maxSide, Math.min(w, h), Math.max(CLOSE_UP.minSide, Math.min(w, h) * CLOSE_UP.share)));
      const turned = p.turn !== undefined && Number.isFinite(p.turn);
      if (!turned || p.mark) {
        const left = Math.round(Math.min(Math.max(0, px - side / 2), w - side));
        const top = Math.round(Math.min(Math.max(0, py - side / 2), h - side));
        const data = await sharp(photo.data, { failOn: "error" })
          .extract({ left, top, width: side, height: side })
          .resize(Math.min(CLOSE_UP.maxOut, side * CLOSE_UP.zoom))
          .jpeg({ quality: CLOSE_UP.quality })
          .toBuffer();
        out.push({ image: { name: `${photo.name}, close-up ${k + 1}`, mediaType: "image/jpeg", data }, of: p.image, x: Math.round((left + side / 2) * scale), y: Math.round((top + side / 2) * scale), what: p.what });
      }
      if (turned) out.push(...(await turnedStrips(sharp, photo, p, k, { px, py, w, h, side, scale })));
    } catch {
      // A photo sharp can't open gives no close-ups: the check still has the whole photo.
    }
  }
  return out;
}

/**
 * The writing along a line as two strips (stage 349): a square of the photo round it, wide enough to stay full when turned, turned by the
 * place's `turn` so the line runs across, then a strip across its middle, three times larger; and the same strip the other way up. Paper
 * beyond the photo's edge is white. Its middle is the writing itself.
 */
async function turnedStrips(
  sharp: (typeof import("sharp"))["default"],
  photo: SketchImage,
  p: CloseUpPlace,
  k: number,
  at: { px: number; py: number; w: number; h: number; side: number; scale: number },
): Promise<CloseUp[]> {
  const { px, py, w, h, side, scale } = at;
  const big = Math.ceil(side * Math.SQRT2) + 4;
  const [left, top] = [Math.round(px - big / 2), Math.round(py - big / 2)];
  const [inLeft, inTop] = [Math.max(0, left), Math.max(0, top)];
  const [inRight, inBottom] = [Math.min(w, left + big), Math.min(h, top + big)];
  if (inRight - inLeft < 2 || inBottom - inTop < 2) return [];
  const white = { r: 255, g: 255, b: 255, alpha: 1 };
  // sharp extracts before it extends whatever the order of calls: each step is its own pipeline.
  const square = await sharp(photo.data, { failOn: "error" })
    .extract({ left: inLeft, top: inTop, width: inRight - inLeft, height: inBottom - inTop })
    .extend({ left: inLeft - left, top: inTop - top, right: left + big - inRight, bottom: top + big - inBottom, background: white })
    .png()
    .toBuffer();
  const turned = await sharp(square).rotate(p.turn ?? 0, { background: white }).png().toBuffer({ resolveWithObject: true });
  const [tw, th] = [turned.info.width, turned.info.height];
  const stripH = Math.max(8, Math.round(side * STRIP_SHARE));
  const strip = await sharp(turned.data)
    .extract({ left: Math.max(0, Math.floor((tw - side) / 2)), top: Math.max(0, Math.floor((th - stripH) / 2)), width: Math.min(side, tw), height: Math.min(stripH, th) })
    .resize(Math.min(CLOSE_UP.maxOut, side * CLOSE_UP.zoom))
    .png()
    .toBuffer();
  const jpeg = (b: Buffer, half: boolean) => sharp(b).rotate(half ? 180 : 0).jpeg({ quality: CLOSE_UP.quality }).toBuffer();
  const [x, y] = [Math.round(px * scale), Math.round(py * scale)];
  const what = p.what.split("; ")[0]!;
  const key = p.key ? { key: p.key } : {};
  return [
    { image: { name: `${photo.name}, close-up ${k + 1}, turned along its line`, mediaType: "image/jpeg", data: await jpeg(strip, false) }, of: p.image, x, y, what: `${what}, turned so its line runs across`, ...key, turned: "along" },
    { image: { name: `${photo.name}, close-up ${k + 1}, the other way up`, mediaType: "image/jpeg", data: await jpeg(strip, true) }, of: p.image, x, y, what: `${what}, the same turned the other way up`, ...key, turned: "other" },
  ];
}
