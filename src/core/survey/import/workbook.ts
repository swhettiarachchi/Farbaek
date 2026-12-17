/**
 * An Excel workbook's sheets, read as rows of text (stage 359, ADR 0361), so a surveyor's points kept in Excel go to the same readers
 * as a CSV: the point-file reader, or the field book when the rows are `start` and `leg` lines.
 *
 * A workbook (.xlsx, .xlsm) is a ZIP of XML parts. Only cell values are read: never a macro, a link to another file, a picture or a
 * chart. Each sheet becomes comma-separated text whose line n is the sheet's row n, so a problem reported on line 14 is row 14 in Excel.
 * Every row of a table is as wide as its widest row, as in Excel's own CSV; a field book's rows are written as the field book has them.
 *
 * What a cell gives, with nothing guessed and nothing rounded:
 * - **A number** is the value Excel stores (a 64-bit float), written as the shortest decimal that reads back to exactly that value:
 *   what the cell holds, not what its format shows. A cell showing 106.41 that holds 106.4137 gives 106.4137.
 * - **A formula** gives the value Excel last worked out for it, and the sheet says how many there are. A formula with no value
 *   kept beside it (a workbook written by a program and never opened in Excel) makes the sheet unreadable until Excel has saved it.
 * - **A date or a time**, known by the cell's format, is written as a date (2026-11-03) or a time, never as Excel's day number, so
 *   it can't be taken for a coordinate.
 * - **An Excel error** (#REF!, #N/A) makes the whole sheet unreadable until it is fixed: a point's row can't be left half-read.
 * - **Text** is as typed. A line break or a tab inside a cell is written as a space, and counted.
 * - **A field book's cells hold one value each.** A comma inside a cell would move every value after it one place along, so it
 *   makes the sheet unreadable until it is typed without one.
 *
 * Files are untrusted input (survey skill, rule 11): sizes are capped before and after unpacking (zip.ts), the XML is read in one
 * pass (xml.ts), and a workbook that is damaged, protected with a password or in another format is refused whole, with what to do.
 */
import { IMPORT_LIMITS } from "./delimited";
import { XmlProblem, decodeXml, elements, stripXml, textOf } from "./xml";
import { ZipProblem, startsAsZip, unzipEntry, zipEntries } from "./zip";

export const WORKBOOK_LIMITS = {
  /** The workbook as uploaded, bytes. */
  fileBytes: 8 * 1024 * 1024,
  /** Everything read from it once unpacked, bytes. */
  unpackedBytes: 64 * 1024 * 1024,
  /** Sheets in one workbook. */
  sheets: 24,
  /** The last row and the last column a sheet may hold a value in. */
  lastRow: IMPORT_LIMITS.maxRows * 3,
  lastColumn: 256,
} as const;

export interface WorkbookSheet {
  name: string;
  /** Hidden in Excel: still listed, and said to be hidden. */
  hidden: boolean;
  /** Rows that hold a value, and the widest row's cells. */
  rows: number;
  columns: number;
  /** The sheet as comma-separated text, line n being row n. Empty when the sheet has a problem. */
  csv: string;
  /** Cells whose value is a formula's result, cells written as dates or times, and hidden rows read. */
  formulas: number;
  dates: number;
  hiddenRows: number;
  /** Columns hidden in Excel that hold values: read like the rest, and said. */
  hiddenColumns: number;
  /** Cells whose line breaks or tabs were written as spaces. */
  joined: number;
  /** Why this sheet can't be read, with what to do; null when it can. */
  problem: string | null;
}

export type WorkbookRead = { ok: true; sheets: WorkbookSheet[] } | { ok: false; problem: string };

/** A workbook that can't be read, in words for the person who uploaded it. */
class BookProblem extends Error {}

const SAVE_AS = "Open it in Excel, choose Save As and Excel Workbook (.xlsx), and upload that, or save the sheet as CSV.";

/** An OLE compound file: Excel 97-2003 (.xls), and any workbook saved with a password. */
const isOle = (b: Uint8Array) => b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0 && b[4] === 0xa1 && b[5] === 0xb1 && b[6] === 0x1a && b[7] === 0xe1;

/** Whether a file is read as a workbook, by its name: Excel's own XML formats. */
export const isWorkbookName = (name: string) => /\.xls[xm]$/i.test(name);

/** A spreadsheet in a format that isn't read, by its name: what it is and what to upload instead. Null for anything else. */
export function spreadsheetNotRead(name: string): string | null {
  if (/\.xls$/i.test(name)) return `This is an Excel 97-2003 workbook (.xls), which isn't read. ${SAVE_AS}`;
  if (/\.xlsb$/i.test(name)) return `This is an Excel binary workbook (.xlsb), which isn't read. ${SAVE_AS}`;
  if (/\.ods$/i.test(name)) return "OpenDocument spreadsheets aren't read. Save the sheet as an Excel workbook (.xlsx) or as CSV, and upload that.";
  return null;
}

/** "C14" is column 2 (from 0); null when it isn't a cell reference. */
function columnOf(ref: string): number | null {
  const m = /^([A-Za-z]{1,3})[0-9]+$/.exec(ref);
  if (!m) return null;
  let n = 0;
  for (const ch of m[1]!.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Column 2 is "C". */
function columnName(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** A float as plain digits: JavaScript's shortest form that reads back to the same value, with any exponent written out. */
export function plainNumber(n: number): string {
  const s = String(n);
  const m = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
  if (!m) return s;
  const digits = m[2]! + (m[3] ?? "");
  const e = Number(m[4]);
  if (e < 0) return `${m[1]}0.${"0".repeat(-e - 1)}${digits}`;
  return digits.length > e + 1 ? `${m[1]}${digits.slice(0, e + 1)}.${digits.slice(e + 1)}` : `${m[1]}${digits.padEnd(e + 1, "0")}`;
}

const BUILTIN_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

/** Whether a number format shows a date or a time: Excel's own date formats, or a custom one with day, month, year, hour or second letters. */
export function isDateFormat(id: number, custom: ReadonlyMap<number, string>): boolean {
  if (BUILTIN_DATES.has(id)) return true;
  const code = custom.get(id);
  if (!code) return false;
  // An elapsed time: [h], [mm], [ss].
  if (/\[(?:h+|m+|s+)\]/i.test(code)) return true;
  // Quoted text, an escaped or padded character, and the bracketed parts ([Red], [$-409], [>100]) aren't format letters.
  const bare = code.replace(/"[^"]*"/g, "").replace(/[\u005c_*]./g, "").replace(/\[[^\]]*\]/g, "");
  return /[dmyhs]/i.test(bare);
}

const two = (n: number) => String(n).padStart(2, "0");

/** Excel's day number as a date, a time, or both; null when it isn't one (a negative number). */
export function excelDate(serial: number, date1904: boolean): string | null {
  if (!(serial >= 0) || serial > 2_958_465.99999) return null;
  let day = Math.floor(serial);
  let seconds = Math.round((serial - day) * 86_400);
  if (seconds >= 86_400) {
    seconds = 0;
    day += 1;
  }
  const time = `${two(Math.floor(seconds / 3600))}:${two(Math.floor((seconds % 3600) / 60))}:${two(seconds % 60)}`;
  // Day 0 with a time is a time of day alone.
  if (!date1904 && day === 0) return time;
  let date: string;
  if (date1904) date = new Date(Date.UTC(1904, 0, 1) + day * 86_400_000).toISOString().slice(0, 10);
  // Excel's 1900 calendar has a 29 February 1900 that never was (day 60): days before it count from 31 December 1899.
  else if (day === 60) date = "1900-02-29";
  else date = new Date(Date.UTC(1899, 11, day < 60 ? 31 : 30) + day * 86_400_000).toISOString().slice(0, 10);
  return seconds === 0 ? date : `${date} ${time}`;
}

/** Excel writes a character XML can't hold as _xHHHH_ (a carriage return is _x000D_), and an underscore before such a run as _x005F_. */
const excelText = (s: string) => s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));

/** A shared or inline string's text: its runs joined, never the phonetic guide beside them. */
function richText(inner: string): string {
  const runs = elements(inner, "r");
  const parts = runs.length > 0 ? runs.flatMap((r) => elements(r.inner, "t")) : elements(inner, "t").slice(0, 1);
  return parts.map((t) => excelText(decodeXml(textOf(t.inner)))).join("");
}

/** One cell as CSV: quoted when it holds a comma or a quote, or would otherwise start a comment line (the readers trim a line first). */
function csvCell(text: string, first: boolean): string {
  return /[",\uff0c]/.test(text) || (first && text.trimStart().startsWith("#")) ? `"${text.replace(/"/g, '""')}"` : text;
}

interface Relationship {
  id: string;
  type: string;
  target: string;
}

/** A part's relationships, their targets resolved against the folder the part is in. */
function relationships(xml: string, dir: string): Relationship[] {
  return elements(xml, "Relationship")
    .filter((r) => r.attrs.TargetMode !== "External")
    .map((r) => {
      const target = r.attrs.Target ?? "";
      const parts: string[] = [];
      for (const seg of (target.startsWith("/") ? target.slice(1) : dir + target).split("/")) {
        if (seg === "..") parts.pop();
        else if (seg !== "." && seg !== "") parts.push(seg);
      }
      return { id: r.attrs.Id ?? "", type: r.attrs.Type ?? "", target: parts.join("/") };
    });
}

const truthy = (v: string | undefined) => v === "1" || v === "true";

function readSheet(name: string, hidden: boolean, xml: string, strings: readonly string[], dateStyle: readonly boolean[], date1904: boolean): WorkbookSheet {
  const sheet: WorkbookSheet = { name, hidden, rows: 0, columns: 0, csv: "", formulas: 0, dates: 0, hiddenRows: 0, hiddenColumns: 0, joined: 0, problem: null };
  /** Formulas with no value kept beside them, by cell. */
  const unworked: string[] = [];
  /** Each row's cells, at the row's place: row 1 first, an empty row null. */
  const table: (string[] | null)[] = [];
  const errors: string[] = [];
  const damaged = new BookProblem(`The workbook is damaged: the sheet "${name}" can't be read. Open it in Excel, save it again and upload that.`);
  let rowNo = 0;
  for (const row of elements(xml, "row")) {
    const next = row.attrs.r === undefined ? rowNo + 1 : Number(row.attrs.r);
    if (!Number.isInteger(next) || next <= rowNo) throw damaged;
    rowNo = next;
    const cells: string[] = [];
    let col = -1;
    for (const c of elements(row.inner, "c")) {
      const at = c.attrs.r === undefined ? col + 1 : columnOf(c.attrs.r);
      if (at === null || at <= col) throw damaged;
      col = at;
      const v = elements(c.inner, "v")[0];
      const raw = v ? decodeXml(textOf(v.inner)) : null;
      const type = c.attrs.t ?? "n";
      const formula = elements(c.inner, "f").length > 0;
      let text: string;
      if (type === "inlineStr") {
        const is = elements(c.inner, "is")[0];
        text = is ? richText(is.inner) : "";
      } else if (raw === null || raw.trim() === "") {
        // No value: an empty cell. A formula with none was never worked out, and its figure can't be left out unsaid.
        if (formula && type !== "str") unworked.push(`${columnName(col)}${rowNo}`);
        continue;
      } else if (type === "s") {
        const index = Number(raw);
        if (!Number.isInteger(index) || index < 0 || index >= strings.length) throw damaged;
        text = strings[index]!;
      } else if (type === "b") text = raw === "1" ? "TRUE" : raw === "0" ? "FALSE" : raw;
      else if (type === "e") {
        errors.push(`${columnName(col)}${rowNo} (${raw})`);
        text = raw;
      } else if (type === "n") {
        const n = Number(raw);
        if (!Number.isFinite(n)) text = raw;
        else {
          const date = dateStyle[Number(c.attrs.s ?? 0)] === true ? excelDate(n, date1904) : null;
          if (date !== null) sheet.dates += 1;
          text = date ?? plainNumber(n);
        }
      } else text = excelText(raw);
      const flat = text.replace(/[\u0000-\u001f\u007f]+/g, " ");
      if (flat !== text) sheet.joined += 1;
      if (flat.trim() === "") continue;
      if (rowNo > WORKBOOK_LIMITS.lastRow || col >= WORKBOOK_LIMITS.lastColumn) {
        sheet.problem = `The sheet "${name}" has a value in cell ${columnName(col)}${rowNo}, far outside a points table. Delete what is below and to the right of the points in Excel, save it and upload it again.`;
        return sheet;
      }
      if (formula) sheet.formulas += 1;
      while (cells.length < col) cells.push("");
      cells[col] = flat;
    }
    if (cells.length === 0) continue;
    while (table.length < rowNo - 1) table.push(null);
    table.push(cells);
    sheet.rows += 1;
    sheet.columns = Math.max(sheet.columns, cells.length);
    if (truthy(row.attrs.hidden)) sheet.hiddenRows += 1;
  }
  if (errors.length > 0) {
    const more = errors.length - 1;
    sheet.problem = `The sheet "${name}" holds an Excel error in cell ${errors[0]}${more > 0 ? `, and in ${more} more ${more === 1 ? "cell" : "cells"}` : ""}. Fix or delete ${more > 0 ? "them" : "it"} in Excel, save the workbook and upload it again.`;
    return sheet;
  }
  if (unworked.length > 0) {
    const more = unworked.length - 1;
    sheet.problem = `The sheet "${name}" has a formula in cell ${unworked[0]}${more > 0 ? `, and in ${more} more ${more === 1 ? "cell" : "cells"},` : ""} with no value worked out: the workbook was written by a program and never calculated. Open it in Excel, save it and upload it again.`;
    return sheet;
  }
  // Columns hidden in Excel that hold values are read like the rest, and counted so it can be said.
  for (const col of elements(xml, "col")) {
    if (!truthy(col.attrs.hidden)) continue;
    const from = Math.max(1, Number(col.attrs.min));
    const to = Math.min(sheet.columns, Number(col.attrs.max));
    if (Number.isInteger(from) && Number.isInteger(to) && to >= from) sheet.hiddenColumns += to - from + 1;
  }
  // A field book (rows that begin "start" or "leg") is written as the field book's own lines: plain commas, nothing after the last cell.
  // A table of points has every row as wide as the widest, as Excel's own CSV has, so a column that is empty on some rows stays a column.
  const fieldBook = /^(?:start|leg)$/i.test(table.find((r) => r !== null)?.[0]?.trim() ?? "");
  if (fieldBook) {
    // The field book's line has no way to hold a comma inside a value: "1,250.40" would be read as 1 and the rest moved along,
    // and a code such as "PEG, old" would come out respaced. So a comma in any cell stops the sheet, naming the cell.
    for (let r = 0; r < table.length; r++) {
      const at = (table[r] ?? []).findIndex((cell) => /[,\uff0c]/.test(cell));
      if (at === -1) continue;
      sheet.problem = `The sheet "${name}" has a comma in cell ${columnName(at)}${r + 1} ("${table[r]![at]!.slice(0, 40)}"). In a sheet of bearings and distances each cell holds one value: type it without the comma (1250.40, not 1,250.40) in Excel, save the workbook and upload it again.`;
      return sheet;
    }
  }
  sheet.csv = table
    .map((cells) => {
      if (cells === null) return "";
      if (fieldBook) return cells.join(",");
      return Array.from({ length: sheet.columns }, (_, i) => csvCell(cells[i] ?? "", i === 0)).join(",");
    })
    .join("\n");
  return sheet;
}

async function read(bytes: Uint8Array): Promise<WorkbookSheet[]> {
  if (bytes.length > WORKBOOK_LIMITS.fileBytes) throw new BookProblem(`This workbook is larger than ${WORKBOOK_LIMITS.fileBytes / 1024 / 1024} MB. Keep only the sheet with this survey's points, or save that sheet as CSV.`);
  if (isOle(bytes)) throw new BookProblem(`This workbook is protected with a password, or is an Excel 97-2003 file under a newer name. Save it without a password as an Excel workbook (.xlsx), and upload that.`);
  if (!startsAsZip(bytes)) throw new BookProblem(`This isn't an Excel workbook, whatever its name says. ${SAVE_AS}`);
  const entries = new Map(zipEntries(bytes).map((e) => [e.name.toLowerCase(), e]));
  let room: number = WORKBOOK_LIMITS.unpackedBytes;
  const utf8 = new TextDecoder("utf-8");
  const part = async (name: string): Promise<string | null> => {
    const entry = entries.get(name.toLowerCase());
    if (!entry) return null;
    const raw = await unzipEntry(bytes, entry, room);
    room -= raw.length;
    return stripXml(utf8.decode(raw));
  };

  const root = await part("_rels/.rels");
  const bookPath = (root ? relationships(root, "").find((r) => r.type.endsWith("/officeDocument"))?.target : null) || "xl/workbook.xml";
  const book = await part(bookPath);
  if (book === null) {
    if (entries.has("xl/workbook.bin")) throw new BookProblem(spreadsheetNotRead("book.xlsb")!);
    if (entries.has("content.xml") && entries.has("mimetype")) throw new BookProblem(spreadsheetNotRead("book.ods")!);
    throw new BookProblem(`This isn't an Excel workbook, whatever its name says. ${SAVE_AS}`);
  }
  const dir = bookPath.slice(0, bookPath.lastIndexOf("/") + 1);
  const rels = relationships((await part(`${dir}_rels/${bookPath.slice(dir.length)}.rels`)) ?? "", dir);
  const date1904 = truthy(elements(book, "workbookPr")[0]?.attrs.date1904);
  // Looked up by id in one step each: a workbook is untrusted, and a search per sheet through every relationship is slow by design.
  const relById = new Map(rels.map((r) => [r.id, r]));
  const listed = elements(book, "sheet").map((s) => {
    const rid = Object.entries(s.attrs).find(([k]) => /(?:^|:)id$/.test(k) && k !== "sheetId")?.[1] ?? "";
    return { name: (s.attrs.name ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim() || "Sheet", hidden: (s.attrs.state ?? "visible") !== "visible", rel: relById.get(rid) };
  });
  const sheets = listed.filter((s) => s.rel?.type.endsWith("/worksheet"));
  if (sheets.length === 0) throw new BookProblem("This workbook has no worksheet with cells to read.");
  if (sheets.length > WORKBOOK_LIMITS.sheets) throw new BookProblem(`This workbook has ${sheets.length} sheets. Save the sheet with this survey's points as its own workbook or as CSV, and upload that.`);

  const sharedXml = await part(rels.find((r) => r.type.endsWith("/sharedStrings"))?.target ?? `${dir}sharedStrings.xml`);
  const strings = sharedXml ? elements(sharedXml, "si").map((si) => richText(si.inner)) : [];
  const stylesXml = await part(rels.find((r) => r.type.endsWith("/styles"))?.target ?? `${dir}styles.xml`);
  const custom = new Map<number, string>();
  let dateStyle: boolean[] = [];
  if (stylesXml) {
    // The workbook's own number formats, from their list: a conditional format carries a numFmt too, which isn't a cell's.
    for (const f of elements(elements(stylesXml, "numFmts")[0]?.inner ?? "", "numFmt")) custom.set(Number(f.attrs.numFmtId), f.attrs.formatCode ?? "");
    const xfs = elements(stylesXml, "cellXfs")[0];
    if (xfs) dateStyle = elements(xfs.inner, "xf").map((x) => isDateFormat(Number(x.attrs.numFmtId ?? 0), custom));
  }

  const out: WorkbookSheet[] = [];
  for (const s of sheets) {
    const xml = await part(s.rel!.target);
    if (xml === null) throw new BookProblem(`The workbook is damaged: the sheet "${s.name}" is missing from it. Open it in Excel, save it again and upload that.`);
    out.push(readSheet(s.name, s.hidden, xml, strings, dateStyle, date1904));
  }
  return out;
}

/** Every worksheet of a workbook, as text. A workbook that can't be read is refused whole, with why and what to do. */
export async function readWorkbook(bytes: Uint8Array): Promise<WorkbookRead> {
  try {
    return { ok: true, sheets: await read(bytes) };
  } catch (e) {
    if (e instanceof BookProblem) return { ok: false, problem: e.message };
    if (e instanceof ZipProblem) return { ok: false, problem: `This workbook can't be read. ${e.message} Open it in Excel, save it again and upload that, or save the sheet as CSV.` };
    if (e instanceof XmlProblem) return { ok: false, problem: "The workbook is damaged: one of its parts isn't well formed. Open it in Excel, save it again and upload that." };
    // Anything else is a fault in the reader or the browser: the workbook is refused with words, never lost without any.
    return { ok: false, problem: "This workbook couldn't be read here. Save the sheet with the points as CSV in Excel, and upload that." };
  }
}

/** The sheets worth offering: those with a row of three or more cells (a point, an easting and a northing), or a problem to tell. */
export const pointSheets = (sheets: readonly WorkbookSheet[]): WorkbookSheet[] => sheets.filter((s) => s.problem !== null || s.columns >= 3);

/** The name a sheet's text is kept under: the workbook's name and the sheet's, so the stored source says where it came from. */
export function sheetSourceName(fileName: string, sheet: string): string {
  return `${fileName.slice(0, 150)} (${sheet.slice(0, 31)}).csv`;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What to tell the surveyor about a sheet that was read: where its numbers come from, and anything that isn't a plain value. */
export function sheetNote(sheet: WorkbookSheet): string {
  const out = [`Read from the sheet "${sheet.name}"${sheet.hidden ? ", which is hidden in Excel" : ""}: each number as the cell holds it, at full precision, and each line is that row of the sheet.`];
  if (sheet.formulas > 0) out.push(`${count(sheet.formulas, "cell is a formula", "cells are formulas")}: the value is what Excel last worked out.`);
  if (sheet.dates > 0) out.push(`${count(sheet.dates, "cell is a date or a time", "cells are dates or times")}, written as one.`);
  if (sheet.hiddenRows > 0) out.push(`${count(sheet.hiddenRows, "hidden row is", "hidden rows are")} read too.`);
  if (sheet.hiddenColumns > 0) out.push(`${count(sheet.hiddenColumns, "hidden column is", "hidden columns are")} read too.`);
  if (sheet.joined > 0) out.push(`A line break or tab inside ${count(sheet.joined, "cell", "cells")} was written as a space.`);
  return out.join(" ");
}
