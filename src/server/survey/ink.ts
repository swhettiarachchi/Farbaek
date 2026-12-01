import "server-only";
import { seenFrame } from "@/core/survey/sketchintel/frame";
import { inkPaperBlur, inkRecord, type InkImage, type InkItem, type InkPlace, type InkRecord } from "@/core/survey/sketchintel/ink";
import type { SketchImage } from "@/server/ai/sketch-reader";

/**
 * Ink evidence for a read (stage 347, ADR 0349): the photos the surveyor sent, decoded on Farbaek's own server to grey pixels and the
 * paper's own brightness, and the pen ink measured along each line the plan drew from them (`inkRecord`). No model and no other service:
 * nothing leaves the server. Fails soft: a photo that can't be decoded measures nothing, and anything that goes wrong gives no record, so
 * the read goes on as before.
 */

/** How long a read may spend measuring, in ms: the rest of its segments are "unclear". The server keeps answering meanwhile. */
export const INK_TIME_MS = 2000;

/** Let the server's other requests run between segments. */
const breathe = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * The ink record for `items`, with `places` in the frame the reader saw each photo in (as `inkPlaces` gives them), or null when nothing
 * could be measured.
 */
export async function measureInk(photos: readonly SketchImage[], items: readonly InkItem[], places: readonly InkPlace[], at: Date): Promise<InkRecord | null> {
  if (items.length === 0 || places.length === 0) return null;
  try {
    // Loaded only here: a native library that can't load on a server costs the ink record, never the read.
    const sharp = (await import("sharp")).default;
    const started = Date.now();
    const timeUp = () => Date.now() - started > INK_TIME_MS;
    const images: (InkImage | null)[] = [];
    const inFile: InkPlace[] = [];
    for (const [k, photo] of photos.entries()) {
      const these = places.filter((p) => p.image === k);
      if (these.length === 0 || timeUp()) {
        images.push(null);
        continue;
      }
      try {
        const grey = sharp(photo.data, { failOn: "error" }).flatten({ background: "#ffffff" }).greyscale();
        const { data, info } = await grey.clone().raw().toBuffer({ resolveWithObject: true });
        if (info.channels !== 1 || info.width < 64 || info.height < 64) {
          images.push(null);
          continue;
        }
        const paper = await grey.clone().blur(inkPaperBlur(info)).raw().toBuffer();
        images.push({ width: info.width, height: info.height, gray: new Uint8Array(data), paper: new Uint8Array(paper) });
        // A place is in the frame the reader saw the photo in: the file's pixels are that, scaled back up (as close-ups do).
        const { scale } = seenFrame({ width: info.width, height: info.height });
        for (const p of these) inFile.push({ ...p, x: p.x / scale, y: p.y / scale });
      } catch {
        images.push(null);
      }
      await breathe();
    }
    if (images.every((im) => im === null)) return null;
    const record = await inkRecord(images, items, inFile, at, { pause: breathe, timeUp });
    return record.items.length > 0 ? record : null;
  } catch {
    return null;
  }
}
