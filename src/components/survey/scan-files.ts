import { shrink } from "./photo";

/**
 * Photos and scans of an old plan or a deed, made ready in the browser to be read: a photo shrunk and turned upright, a PDF as it is.
 * The Draft step and the assistant both choose files through here, so the limits and the words are the same.
 */
/** Photos and scans at a time: a plan is often photographed in parts. */
export const SCANS_MOST = 6;
/** One PDF, and everything in one request, under the 6 MB a request carries (the server checks both again: PHOTO_LIMITS). */
export const PDF_MAX = 3_000_000;
export const SCANS_TOTAL = 5_500_000;
export const TOO_LARGE_TOGETHER = "The photos and scans are too large together. Remove one, or use a smaller scan.";

export interface ReadyScan {
  name: string;
  blob: Blob;
  pdf: boolean;
}

const isPdf = (f: File) => f.type === "application/pdf" || /\.pdf$/i.test(f.name);
const isHeic = (f: File) => /heic|heif/i.test(f.type) || /\.(?:heic|heif)$/i.test(f.name);

/** One file made ready, or why it can't be read. */
export async function readyScan(f: File): Promise<{ ok: true; scan: ReadyScan } | { ok: false; why: string }> {
  if (isPdf(f)) {
    if (f.size > PDF_MAX) return { ok: false, why: `${f.name} is larger than ${PDF_MAX / 1_000_000} MB. Scan it at a lower resolution, or photograph its pages.` };
    return { ok: true, scan: { name: f.name, blob: f, pdf: true } };
  }
  try {
    return { ok: true, scan: { name: f.name, blob: await shrink(f), pdf: false } };
  } catch {
    // Most browsers can't open an iPhone's own format; Safari can.
    return { ok: false, why: isHeic(f) ? `This browser can't open ${f.name}: it's in the iPhone's HEIC format. Send the photo to yourself as a JPEG, or take a screenshot of it, then add that.` : `Farbaek couldn't open ${f.name}. Use a JPEG or PNG photo, or a PDF scan.` };
  }
}

/** The file as it is sent, under the surveyor's own name for it, so the plan can say which scan each detail was read from. */
export const scanFile = (s: ReadyScan, i: number) => new File([s.blob], s.name || (s.pdf ? `scan-${i + 1}.pdf` : `photo-${i + 1}.jpg`), { type: s.pdf ? "application/pdf" : "image/jpeg" });
