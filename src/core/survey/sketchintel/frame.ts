/**
 * The frame a reader sees a photo in (review of stage 340). Claude looks at a photo larger than about 1.2 megapixels (or 1,568 pixels on
 * its long side) scaled down to fit, and gives where things are in that smaller frame. Farbaek shrinks sketch photos to 1,568 pixels on
 * the long side in the browser, so an ordinary 4:3 photo (1568 by 1176, 1.8 megapixels) is seen at about four fifths of its size.
 * Everything placed on a photo by its readings (the plan over the sketch, the check's places, the close-ups) is in this frame, never the
 * file's pixels.
 */

/** Claude's limits for a photo seen whole: its long side, and its pixels (about 1,600 image tokens at 750 pixels each). */
export const SEEN = { longSide: 1_568, pixels: 1_200_000 } as const;

/** The size a photo of these pixels is seen at: itself when within the limits, else scaled down, keeping its shape. */
export function seenFrame(size: { width: number; height: number }): { width: number; height: number; scale: number } {
  const { width, height } = size;
  if (!(width > 0 && height > 0)) return { width, height, scale: 1 };
  let scale = Math.min(1, SEEN.longSide / Math.max(width, height));
  const pixels = width * scale * (height * scale);
  if (pixels > SEEN.pixels) scale *= Math.sqrt(SEEN.pixels / pixels);
  return { width: Math.round(width * scale), height: Math.round(height * scale), scale };
}
