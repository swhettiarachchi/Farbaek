/**
 * The Survey Department's Sinhala codes (stage 329): Departmental Survey Regulations, chapter XXII, annex 10 ("Data Layers for Digital
 * Survey Plans", "Layers - version 2012"), pages 27 to 31, each read from the page as printed on 2026-11-30, not from the PDF's text,
 * which garbles Sinhala. Every code there has a Sinhala form written beside its English one. A practising surveyor says surveyors
 * sometimes write these on sketches (the owner's father, 2026-11-30).
 *
 * A Sinhala code is matched only whole, as written. It stands for the plan's own code of the same meaning and kind: කවැ is the wire fence,
 * WF; කා, the Department's earth drain Dn, is a list's EDn. Never by letters alone: යක is the Department's IR, an iron rail, and a list's IR
 * that means an iron stake isn't it. One the plan's list has no code of that meaning for is said, never drawn as the nearest-looking code.
 */
import type { CodeEntry, CodeKind } from "./codes";

export interface SinhalaCode {
  /** As the Department prints it. */
  si: string;
  /** The Department's English code beside it. */
  code: string;
  meaning: string;
  kind: CodeKind;
}

const c = (si: string, code: string, meaning: string, kind: CodeKind): SinhalaCode => ({ si: si.normalize("NFC"), code, meaning, kind });

export const SINHALA_CODES: readonly SinhalaCode[] = [
  // Lines, pages 27 to 29.
  c("ඉ", "B", "Bank", "line"),
  c("කණ්ඩිය", "BUND", "Bund", "line"),
  c("මාතා", "BW", "Boundary Wall", "line"),
  c("ගැබැ", "Cu", "Curb", "line"),
  c("කෝවැ", "DF", "Dry Fence", "line"),
  c("අ", "Dh", "Ditch", "line"),
  c("කා", "Dn", "Earth Drain", "line"),
  c("බවැ", "Hg", "Hedge", "line"),
  c("ජ", "C", "Channel", "line"),
  c("ඇළ", "Ela", "Ela", "line"),
  c("යවැ", "IF", "Iron Fence", "line"),
  c("පැවැ", "LF", "Live Fence", "line"),
  c("සිකා", "MDn", "Masonry Drain", "line"),
  c("නි", "R", "Ridge", "line"),
  c("ආතා", "RW", "Retaining Wall", "line"),
  c("ගවැ", "SF", "Stone Fence", "line"),
  c("තාගැ", "TE", "Tar Edge", "line"),
  c("අවි", "U", "Undefined", "line"),
  c("කවැ", "WF", "Wire Fence", "line"),
  c("මාබි", "W", "Wall", "line"),
  c("කපැවැ", "WLF", "Wire Live Fence", "line"),
  c("කදැවැ", "WNF", "Wire Net Fence", "line"),
  // Buildings, page 29: the letter in the building's box.
  c("ස්", "P", "Permanent Building", "outline"),
  c("තා", "T", "Temporary Building", "outline"),
  c("වටැ", "WT", "Water Tank", "symbol"),
  // Points, pages 30 and 31.
  c("ග", "L", "Landmark", "mark"),
  c("පිග", "RL", "Rock Landmark", "mark"),
  c("ක", "BP", "Boundary Post", "mark"),
  c("ල", "M", "Mark", "mark"),
  c("ලී", "St", "Stake", "mark"),
  c("පුග", "AL", "Boundary Stone (Archaeology)", "mark"),
  c("කැග", "FL", "Boundary Stone (Forest)", "mark"),
  c("මාස", "RDM", "Boundary Stone (RDA)", "mark"),
  c("වික", "EP", "Electric Post", "mark"),
  c("දුක", "TP", "Telephone Post", "mark"),
  c("තැපෙ", "PB", "Post Box", "mark"),
  c("ඇ", "N", "Nail", "mark"),
  c("යක", "IR", "Iron Rail", "mark"),
  c("මබි", "Mh", "Manhole", "mark"),
  c("කුබ", "RR", "Refuse Receptacle", "mark"),
  c("වප", "SP", "Stand Pipe", "mark"),
  c("වැ", "V", "Valve or Vent Pipe", "mark"),
  c("මපාල", "SM", "Surface Monument", "symbol"),
  c("භූපාල", "GP", "Geodetic Control Point", "symbol"),
  c("ගස", "Tr", "Tree", "symbol"),
  c("කික", "kmP", "Kilometre Post", "symbol"),
];

/** The Department's Sinhala code written, matched whole (NFC, trimmed), or null. */
export function sinhalaCode(text: string): SinhalaCode | null {
  const t = text.trim().normalize("NFC");
  return t ? (SINHALA_CODES.find((x) => x.si === t) ?? null) : null;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The plan's code a Sinhala code stands for: the list's entry of the same kind and meaning (its own code where the list uses another,
 * as EDn for the Department's Dn), or null when the list has none. `official` is the Department's code, for saying what was written.
 */
export function sinhalaEntry(text: string, codes: readonly CodeEntry[]): { official: SinhalaCode; entry: CodeEntry | null } | null {
  const official = sinhalaCode(text);
  if (!official) return null;
  return { official, entry: codes.find((e) => e.kind === official.kind && same(e.meaning, official.meaning)) ?? null };
}
