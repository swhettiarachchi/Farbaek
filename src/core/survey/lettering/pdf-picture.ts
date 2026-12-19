/**
 * The scanned picture inside a PDF (stage 371): a scanner's PDF is a photograph with a wrapper round it, kept as a JPEG. Letters are
 * measured from a picture's pixels, so that JPEG is taken out as it is. Nothing of the PDF is run or drawn, and one that holds no such
 * picture (a plan exported from a drawing program, an encrypted file) gives null.
 */

const MARK = { stream: "stream", end: "endstream" } as const;

/** Where some letters stand in the bytes, from a place on, or -1. */
function find(bytes: Uint8Array, word: string, from: number): number {
  const first = word.charCodeAt(0);
  for (let i = from; i <= bytes.length - word.length; i++) {
    if (bytes[i] !== first) continue;
    let k = 1;
    while (k < word.length && bytes[i + k] === word.charCodeAt(k)) k++;
    if (k === word.length) return i;
  }
  return -1;
}

/** The first page-sized JPEG in a PDF, as its own bytes, or null. */
export function pictureInPdf(bytes: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (find(bytes.subarray(0, 1024), "%PDF", 0) < 0) return null;
  const found: { at: number; to: number }[] = [];
  for (let at = find(bytes, MARK.stream, 0); at >= 0; at = find(bytes, MARK.stream, at + 1)) {
    let from = at + MARK.stream.length;
    if (bytes[from] === 13) from++;
    if (bytes[from] === 10) from++;
    const to = find(bytes, MARK.end, from);
    if (to < 0) break;
    // A JPEG starts with these three bytes whatever made it; a picture packed any other way isn't one.
    if (bytes[from] === 0xff && bytes[from + 1] === 0xd8 && bytes[from + 2] === 0xff) found.push({ at: from, to });
    at = to + MARK.end.length - 1;
  }
  const largest = Math.max(0, ...found.map((f) => f.to - f.at));
  // A page's photograph, not a logo beside it: the first of those about as large as the largest.
  const page = found.find((f) => f.to - f.at >= largest * 0.5);
  return page && largest > 10_000 ? new Uint8Array(bytes.slice(page.at, page.to)) : null;
}
