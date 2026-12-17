/**
 * Just enough of the ZIP format to open an Excel workbook (stage 359, ADR 0361): the list of files from the central directory, and
 * one file's bytes, stored or deflated. Files are untrusted input (survey skill, rule 11), so every offset is checked against the
 * file's length, an encrypted or ZIP64 file is refused, and a file is unpacked only up to a limit the caller gives: one that claims
 * to be small and unpacks large stops there, whatever its header says. What comes out is checked against the CRC-32 the file
 * records for it, so a part that was changed or damaged on the way is refused, not read.
 *
 * Inflating uses the platform's own DecompressionStream ("deflate-raw": browsers since 2022, Node 18), so no library is added. A
 * browser without it can't open a workbook, and says so.
 */

/** Why a ZIP file couldn't be read, in words for the person who uploaded it. */
export class ZipProblem extends Error {}

export interface ZipEntry {
  name: string;
  /** 0 is stored, 8 is deflated. */
  method: number;
  /** Bytes as packed in the file, and as the directory says they unpack. */
  packed: number;
  size: number;
  /** The CRC-32 the directory records for its unpacked bytes. */
  crc: number;
  /** Where its local header starts. */
  offset: number;
  encrypted: boolean;
}

/** Files at most in one ZIP: a workbook has a few dozen. */
export const ZIP_MAX_ENTRIES = 4_000;

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** Whether the bytes start as a ZIP file does. */
export const startsAsZip = (bytes: Uint8Array) => bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;

/** The files a ZIP holds, from its central directory. */
export function zipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const damaged = () => new ZipProblem("The file is damaged or cut short: its list of contents can't be read.");
  // The end record is in the last 22 bytes, or before a comment of up to 65,535 bytes.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === END) {
      end = i;
      break;
    }
  }
  if (end === -1) throw damaged();
  const count = view.getUint16(end + 10, true);
  const dirSize = view.getUint32(end + 12, true);
  const dirAt = view.getUint32(end + 16, true);
  if (count === 0xffff || dirSize === 0xffffffff || dirAt === 0xffffffff) throw new ZipProblem("The file is in the ZIP64 form, for very large files, which isn't read.");
  if (count > ZIP_MAX_ENTRIES) throw new ZipProblem("The file holds too many parts to be a workbook.");
  if (dirAt + dirSize > end) throw damaged();
  const utf8 = new TextDecoder("utf-8");
  const out: ZipEntry[] = [];
  let at = dirAt;
  for (let n = 0; n < count; n++) {
    if (at + 46 > end || view.getUint32(at, true) !== CENTRAL) throw damaged();
    const flags = view.getUint16(at + 8, true);
    const nameLength = view.getUint16(at + 28, true);
    const next = at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (next > end) throw damaged();
    out.push({
      name: utf8.decode(bytes.subarray(at + 46, at + 46 + nameLength)),
      method: view.getUint16(at + 10, true),
      crc: view.getUint32(at + 16, true),
      packed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      offset: view.getUint32(at + 42, true),
      encrypted: (flags & 1) === 1,
    });
    at = next;
  }
  return out;
}

let crcTable: Uint32Array | null = null;

/** The CRC-32 of some bytes, as ZIP records it. */
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * How much packed data is given to the inflater at a time. Deflate can unpack a thousand times its size, and a browser unpacks a
 * whole written piece before any of it can be counted, so the pieces are small: what one of them can add past the limit is bounded.
 */
const INFLATE_SLICE = 16 * 1024;

/** Inflates raw deflate data, stopping once more than `maxBytes` has come out. */
async function inflate(data: Uint8Array, maxBytes: number, name: string): Promise<Uint8Array> {
  const cantOpen = () => new ZipProblem("This browser can't open Excel workbooks. Save the sheet as CSV and upload that.");
  if (typeof DecompressionStream === "undefined") throw cantOpen();
  let stream: DecompressionStream;
  try {
    stream = new DecompressionStream("deflate-raw");
  } catch {
    // An older browser that has the stream but not this form of it.
    throw cantOpen();
  }
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  // Written a piece at a time while it is read: a stream that isn't read stops taking what's written, so no more is unpacked than
  // is counted, and writing stops with the reading. A write that fails shows as a read that fails.
  let stop = false;
  const wrote = (async () => {
    try {
      for (let at = 0; at < data.length && !stop; at += INFLATE_SLICE) await writer.write(data.subarray(at, at + INFLATE_SLICE) as Uint8Array<ArrayBuffer>);
      if (stop) await writer.abort();
      else await writer.close();
    } catch {
      // Said by the read below.
    }
  })();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) throw new ZipProblem(`The file is too large once unpacked (${name}).`);
      chunks.push(value);
    }
  } catch (e) {
    stop = true;
    await reader.cancel().catch(() => undefined);
    await wrote;
    if (e instanceof ZipProblem) throw e;
    throw new ZipProblem(`The file is damaged: ${name} can't be unpacked.`);
  }
  await wrote;
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

/** One file's bytes, unpacked, of at most `maxBytes`. */
export async function unzipEntry(bytes: Uint8Array, entry: ZipEntry, maxBytes: number): Promise<Uint8Array> {
  const damaged = new ZipProblem(`The file is damaged or cut short: ${entry.name} can't be read.`);
  if (entry.encrypted) throw new ZipProblem("The file is protected with a password, so it can't be read.");
  if (entry.size > maxBytes) throw new ZipProblem(`The file is too large once unpacked (${entry.name}).`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (entry.offset + 30 > bytes.length || view.getUint32(entry.offset, true) !== LOCAL) throw damaged;
  const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
  if (start + entry.packed > bytes.length) throw damaged;
  const data = bytes.subarray(start, start + entry.packed);
  if (entry.method !== 0 && entry.method !== 8) throw new ZipProblem(`The file is packed in a way that isn't read (${entry.name}).`);
  if (entry.method === 0 && entry.packed > maxBytes) throw new ZipProblem(`The file is too large once unpacked (${entry.name}).`);
  const out = entry.method === 0 ? data : await inflate(data, maxBytes, entry.name);
  if (crc32(out) !== entry.crc) throw new ZipProblem(`The file is damaged: ${entry.name} isn't as it was saved.`);
  return out;
}
