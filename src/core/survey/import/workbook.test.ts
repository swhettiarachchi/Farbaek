/**
 * Excel workbooks (stage 359, ADR 0361). The first tests read a workbook Excel 2010 itself wrote (testdata/excel-2010-synthetic.xlsx:
 * synthetic points, not a real survey, saved without its author's name), so the reader is checked against the program surveyors use.
 * The rest build small workbooks here, to reach the cases Excel won't write on request.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { crc32 as nodeCrc32, deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readSurveyFile } from "../autosurvey/start";
import { excelDate, isDateFormat, isWorkbookName, plainNumber, pointSheets, readWorkbook, sheetNote, sheetSourceName, spreadsheetNotRead, WORKBOOK_LIMITS, type WorkbookSheet } from "./workbook";
import { crc32, unzipEntry, zipEntries, ZipProblem } from "./zip";

const EXCEL = new Uint8Array(readFileSync(join(__dirname, "testdata", "excel-2010-synthetic.xlsx")));

const text = (s: string) => new TextEncoder().encode(s);

/** A ZIP as Excel packs one: deflated parts, a central directory, an end record. Each part's CRC-32 is Node's own, not the reader's. */
function zip(files: Record<string, string | Uint8Array>, o: { store?: boolean; flags?: number; claim?: number; crc?: number } = {}): Uint8Array {
  const parts: Uint8Array[] = [];
  const dir: Uint8Array[] = [];
  let at = 0;
  for (const [name, body] of Object.entries(files)) {
    const raw = typeof body === "string" ? text(body) : body;
    const data = o.store ? raw : new Uint8Array(deflateRawSync(raw));
    const n = text(name);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(6, o.flags ?? 0, true);
    local.setUint16(8, o.store ? 0 : 8, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, o.claim ?? raw.length, true);
    local.setUint16(26, n.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(8, o.flags ?? 0, true);
    central.setUint16(10, o.store ? 0 : 8, true);
    central.setUint32(16, o.crc ?? nodeCrc32(raw), true);
    central.setUint32(20, data.length, true);
    central.setUint32(24, o.claim ?? raw.length, true);
    central.setUint16(28, n.length, true);
    central.setUint32(42, at, true);
    parts.push(new Uint8Array(local.buffer), n, data);
    dir.push(new Uint8Array(central.buffer), n);
    at += 30 + n.length + data.length;
  }
  const dirSize = dir.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, Object.keys(files).length, true);
  end.setUint16(10, Object.keys(files).length, true);
  end.setUint32(12, dirSize, true);
  end.setUint32(16, at, true);
  const all = [...parts, ...dir, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let p = 0;
  for (const a of all) {
    out.set(a, p);
    p += a.length;
  }
  return out;
}

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** A workbook of the given sheets (each the inside of its sheetData), with optional shared strings, styles and workbook properties. */
function book(sheets: Record<string, string>, o: { strings?: string; styles?: string; pr?: string; state?: Record<string, string> } = {}): Uint8Array {
  const names = Object.keys(sheets);
  const files: Record<string, string> = {
    "[Content_Types].xml": "<Types/>",
    "_rels/.rels": `<Relationships><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0"?><workbook ${NS}>${o.pr ?? ""}<sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" ${o.state?.[n] ? `state="${o.state[n]}" ` : ""}r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships>${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rIdS" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="rIdT" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
  };
  names.forEach((n, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = `<?xml version="1.0"?><worksheet ${NS}><sheetData>${sheets[n]}</sheetData></worksheet>`));
  if (o.strings !== undefined) files["xl/sharedStrings.xml"] = `<sst ${NS}>${o.strings}</sst>`;
  if (o.styles !== undefined) files["xl/styles.xml"] = `<styleSheet ${NS}>${o.styles}</styleSheet>`;
  return zip(files);
}

/** The same ZIP with one part's text changed, packed again. */
async function replacePart(bytes: Uint8Array, name: string, change: (xml: string) => string): Promise<Uint8Array> {
  const files: Record<string, string> = {};
  for (const e of zipEntries(bytes)) files[e.name] = new TextDecoder().decode(await unzipEntry(bytes, e, 1_000_000));
  files[name] = change(files[name]!);
  return zip(files);
}

async function sheetsOf(bytes: Uint8Array | Promise<Uint8Array>): Promise<WorkbookSheet[]> {
  bytes = await bytes;
  const r = await readWorkbook(bytes);
  if (!r.ok) throw new Error(r.problem);
  return r.sheets;
}

const problemOf = async (bytes: Uint8Array) => {
  const r = await readWorkbook(bytes);
  return r.ok ? null : r.problem;
};

describe("a workbook Excel 2010 wrote", () => {
  it("gives every sheet as text, line for row, with numbers as the cells hold them", async () => {
    const sheets = await sheetsOf(EXCEL);
    expect(sheets.map((s) => [s.name, s.rows, s.columns, s.problem])).toEqual([["Points", 7, 7, null], ["Notes", 2, 2, null], ["Legs", 4, 6, null]]);
    const points = sheets[0]!;
    expect(points.csv.split("\n")).toEqual([
      "Point,Northing,Easting,Height,Code,Note,Surveyed",
      // The date cell (a formula, formatted yyyy-mm-dd) is a date, never Excel's day number 46329.
      "1,300000.125,500000.5,12.34,PEG,,2026-11-03",
      // B3 shows 300025.41 in Excel (format 0.00): the value it holds is read, with the comma in the code kept in one cell.
      '2,300025.4137,500010.75,12.5,"Wall, masonry",,',
      // B4 and C4 are formulas: the values Excel worked out, as floats.
      `3,${300025.4137 + 10.1},${500010.75 + 0.1},12.61,PEG,,`,
      "4,300012.3,499990.05,,FENCE,,",
      // Row 6 is empty: its line stays, so the hidden row 7 is line 7.
      "",
      "5,300001,499995,11,PEG,,",
      "6A,0.1,1.1,0.30000000000000004,TREE,,",
    ]);
    expect([points.formulas, points.dates, points.hiddenRows, points.joined]).toEqual([3, 1, 1, 0]);
    expect(sheetNote(points)).toBe('Read from the sheet "Points": each number as the cell holds it, at full precision, and each line is that row of the sheet. 3 cells are formulas: the value is what Excel last worked out. 1 cell is a date or a time, written as one. 1 hidden row is read too.');
  });

  it("reads as a points file, with each point's line its row in Excel", async () => {
    const points = (await sheetsOf(EXCEL))[0]!;
    const read = readSurveyFile(sheetSourceName("job.xlsx", points.name), points.csv, null);
    if (!read.ok) throw new Error(read.problem);
    expect(read.read.format).toBe("delimited");
    expect(read.read.hasHeader).toBe(true);
    expect(read.read.points.map((p) => [p.line, p.pointId, p.e, p.n, p.z, p.code])).toEqual([
      [2, "1", 500000.5, 300000.125, 12.34, "PEG"],
      [3, "2", 500010.75, 300025.4137, 12.5, "Wall, masonry"],
      [4, "3", 500010.75 + 0.1, 300025.4137 + 10.1, 12.61, "PEG"],
      [5, "4", 499990.05, 300012.3, null, "FENCE"],
      [7, "5", 499995, 300001, 11, "PEG"],
      [8, "6A", 1.1, 0.1, 0.30000000000000004, "TREE"],
    ]);
  });

  it("reads bearings and distances typed as start and leg rows as a field book, with its closure", async () => {
    const legs = (await sheetsOf(EXCEL))[2]!;
    const read = readSurveyFile(sheetSourceName("job.xlsx", legs.name), legs.csv, null);
    if (!read.ok) throw new Error(read.problem);
    expect(read.read.format).toBe("fieldbook");
    const at = new Map(read.read.points.map((p) => [p.pointId, p]));
    expect(at.get("B")!.e).toBeCloseTo(1030, 9);
    expect(at.get("B")!.n).toBeCloseTo(1000, 9);
    expect(at.get("C")!.e).toBeCloseTo(1030, 9);
    expect(at.get("C")!.n).toBeCloseTo(960, 9);
    // The last leg ends on A, the start: a check, reported and never adjusted. 323° 07' 48" for 50 m misses A by under a millimetre.
    const closure = read.read.notes.find((n) => n.code === "CLOSURE");
    expect(closure?.line).toBe(4);
  });

  it("offers the sheets that could hold points, and names what it keeps", async () => {
    const sheets = await sheetsOf(EXCEL);
    expect(pointSheets(sheets).map((s) => s.name)).toEqual(["Points", "Legs"]);
    expect(sheetSourceName("job.xlsx", "Points")).toBe("job.xlsx (Points).csv");
    expect(sheetSourceName(`${"a".repeat(300)}.xlsx`, "b".repeat(40)).length).toBeLessThanOrEqual(200);
  });
});

describe("cells", () => {
  it("reads shared, inline and formula strings, booleans, and cells without references", async () => {
    const [s] = await sheetsOf(
      book(
        { A: '<row><c t="s"><v>1</v></c><c t="inlineStr"><is><r><t>in</t></r><r><t xml:space="preserve"> line</t></r></is></c><c t="str"><f>A1&amp;"x"</f><v>a &amp; b</v></c><c t="b"><v>1</v></c><c><v>7</v></c></row>' },
        { strings: "<si><t>zero</t></si><si><t>one</t><rPh sb=\"0\" eb=\"1\"><t>PHONETIC</t></rPh></si>" },
      ),
    );
    expect(s!.csv).toBe("one,in line,a & b,TRUE,7");
    expect(s!.formulas).toBe(1);
  });

  it("writes a number as the shortest decimal that is the same float, and never with an exponent", async () => {
    const [s] = await sheetsOf(book({ A: '<row r="1"><c r="A1"><v>1.1000000000000001</v></c><c r="B1"><v>1E-7</v></c><c r="C1"><v>1.5E+21</v></c><c r="D1"><v>-0</v></c><c r="E1"><v>500123.45600000001</v></c></row>' }));
    expect(s!.csv).toBe("1.1,0.0000001,1500000000000000000000,0,500123.456");
    expect(plainNumber(1.25e-9)).toBe("0.00000000125");
    expect(plainNumber(-3e22)).toBe("-30000000000000000000000");
    expect(Number(plainNumber(1.2345678901234567e25))).toBe(1.2345678901234567e25);
  });

  it("keeps empty cells in their columns and empty rows in their lines", async () => {
    const [s] = await sheetsOf(book({ A: '<row r="2"><c r="B2"><v>5</v></c><c r="D2"><v>6</v></c></row><row r="5"><c r="A5"><v>1</v></c></row>' }));
    expect(s!.csv).toBe("\n,5,,6\n\n\n1,,,");
    expect([s!.rows, s!.columns]).toEqual([2, 4]);
  });

  it("quotes what would split a cell or start a comment, and writes a line break inside a cell as a space", async () => {
    const [s] = await sheetsOf(book({ A: '<row><c t="inlineStr"><is><t>#1</t></is></c><c t="inlineStr"><is><t>5" pipe, old</t></is></c><c t="inlineStr"><is><t>two\nlines\there</t></is></c><c t="inlineStr"><is><t>#2</t></is></c></row>' }));
    expect(s!.csv).toBe('"#1","5"" pipe, old",two lines here,#2');
    expect(s!.joined).toBe(1);
    expect(sheetNote(s!)).toContain("A line break or tab inside 1 cell was written as a space.");
  });

  it("keeps a row whose first cell starts with a space and a #, which a reader would take for a comment", async () => {
    const [s] = await sheetsOf(book({ A: '<row><c t="inlineStr"><is><t> #12</t></is></c><c><v>700000</v></c><c><v>450000</v></c></row><row><c t="inlineStr"><is><t>\u00a0#13</t></is></c><c><v>700010</v></c><c><v>450000</v></c></row>' }));
    expect(s!.csv).toBe('" #12",700000,450000\n"\u00a0#13",700010,450000');
  });

  it("reads Excel's own escapes for characters XML can't hold", async () => {
    const [s] = await sheetsOf(book({ A: '<row><c t="s"><v>0</v></c><c t="s"><v>1</v></c><c t="str"><f>A1</f><v>a_x0009_b</v></c></row>' }, { strings: "<si><t>fence_x000D_\nnorth</t></si><si><t>lot_x005F_x0041_</t></si>" }));
    // A carriage return and a line break become one space; an escaped underscore stays an underscore, and what follows it as typed.
    expect(s!.csv).toBe("fence north,lot_x0041_,a b");
    expect(s!.joined).toBe(2);
  });

  it("refuses a sheet with a formula nobody worked out, naming the cell", async () => {
    const sheets = await sheetsOf(book({ A: '<row><c><v>1</v></c><c><v>700000</v></c><c><v>450000</v></c><c r="D1"><f>B1+C1</f></c></row>', B: '<row><c><v>1</v></c><c t="str"><f>""</f><v></v></c><c><v>3</v></c></row>' }));
    expect(sheets[0]!.problem).toBe('The sheet "A" has a formula in cell D1 with no value worked out: the workbook was written by a program and never calculated. Open it in Excel, save it and upload it again.');
    // A formula that gives an empty text has its (empty) value beside it: an empty cell, and no problem.
    expect([sheets[1]!.problem, sheets[1]!.csv]).toEqual([null, "1,,3"]);
  });

  it("gives an empty shared-string cell as empty, never the first string", async () => {
    const [s] = await sheetsOf(book({ A: '<row><c t="s"><v></v></c><c t="s"><v>0</v></c><c><v>2</v></c></row>' }, { strings: "<si><t>first</t></si>" }));
    expect(s!.csv).toBe(",first,2");
  });

  it("says how many hidden columns were read", async () => {
    const xml = '<row><c><v>1</v></c><c><v>2</v></c><c><v>3</v></c><c><v>4</v></c></row>';
    const z = book({ A: xml });
    const plain = (await sheetsOf(z))[0]!;
    expect(plain.hiddenColumns).toBe(0);
    // The same sheet with columns B to C hidden, and a hidden column beyond the table that holds nothing.
    const files = { A: xml };
    const hidden = book(files);
    const withCols = await sheetsOf(replacePart(hidden, "xl/worksheets/sheet1.xml", (x) => x.replace("<sheetData>", '<cols><col min="2" max="3" hidden="1"/><col min="9" max="9" hidden="1"/></cols><sheetData>')));
    expect(withCols[0]!.hiddenColumns).toBe(2);
    expect(withCols[0]!.csv).toBe("1,2,3,4");
    expect(sheetNote(withCols[0]!)).toContain("2 hidden columns are read too.");
  });

  it("takes a cell's date format from the workbook's own list, not from a conditional format", async () => {
    // Format 164 is a plain number in the list; a conditional format's numFmt with the same id is a date, and isn't the cell's.
    const styles = '<numFmts count="1"><numFmt numFmtId="164" formatCode="0.000"/></numFmts><cellXfs><xf numFmtId="164"/></cellXfs><dxfs><dxf><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></dxf></dxfs>';
    const [s] = await sheetsOf(book({ A: '<row><c s="0"><v>46329</v></c><c><v>2</v></c><c><v>3</v></c></row>' }, { styles }));
    expect(s!.csv).toBe("46329,2,3");
    expect(s!.dates).toBe(0);
  });

  it("writes a date-formatted cell as a date, by Excel's own and custom formats, in both calendars", async () => {
    const styles = '<numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy\\ hh:mm"/><numFmt numFmtId="165" formatCode="0.000&quot; m&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="20"/></cellXfs>';
    const row = '<row><c s="1"><v>46329</v></c><c s="2"><v>46329.75</v></c><c s="3"><v>46329</v></c><c s="4"><v>0.5</v></c><c><v>46329</v></c></row>';
    const [s] = await sheetsOf(book({ A: row }, { styles }));
    // A length formatted with a quoted unit (0.000" m") stays a number; an unformatted cell stays a number.
    expect(s!.csv).toBe("2026-11-03,2026-11-03 18:00:00,46329,12:00:00,46329");
    expect(s!.dates).toBe(3);
    const [m] = await sheetsOf(book({ A: '<row><c s="1"><v>0</v></c><c s="1"><v>44867</v></c></row>' }, { styles, pr: '<workbookPr date1904="1"/>' }));
    expect(m!.csv).toBe("1904-01-01,2026-11-03");
  });

  it("knows Excel's day numbers, with the 29 February 1900 Excel believes in", () => {
    expect([excelDate(1, false), excelDate(59, false), excelDate(60, false), excelDate(61, false)]).toEqual(["1900-01-01", "1900-02-28", "1900-02-29", "1900-03-01"]);
    expect(excelDate(46329.999999, false)).toBe("2026-11-04");
    expect(excelDate(0.25, false)).toBe("06:00:00");
    expect(excelDate(-1, false)).toBeNull();
  });

  it("tells a date format from a number format", () => {
    const custom = new Map([[164, "yyyy-mm-dd"], [165, '0.00" m"'], [166, "[h]:mm"], [167, "#,##0.00_);[Red](#,##0.00)"], [168, "0.00E+00"], [169, "General"], [170, "[$-409]d-mmm-yy"], [171, "0.0_m"], [172, "@"]]);
    expect([164, 166, 170].every((id) => isDateFormat(id, custom))).toBe(true);
    expect([165, 167, 168, 169, 171, 172, 0, 1, 2, 9, 49].some((id) => isDateFormat(id, custom))).toBe(false);
    expect([14, 22, 45].every((id) => isDateFormat(id, custom))).toBe(true);
  });

  it("lists a hidden sheet as hidden, and leaves chart sheets out", async () => {
    const sheets = await sheetsOf(book({ Points: "<row><c><v>1</v></c><c><v>2</v></c><c><v>3</v></c></row>", Old: "<row><c><v>1</v></c><c><v>2</v></c><c><v>3</v></c></row>" }, { state: { Old: "hidden" } }));
    expect(sheets.map((s) => [s.name, s.hidden])).toEqual([["Points", false], ["Old", true]]);
    expect(sheetNote(sheets[1]!)).toContain('"Old", which is hidden in Excel');
  });
});

describe("a sheet of bearings and distances", () => {
  const leg = (cells: string[]) => `<row>${cells.map((c) => `<c t="inlineStr"><is><t>${c}</t></is></c>`).join("")}</row>`;

  it("is refused when a comma inside a value would move the values after it along", async () => {
    // Read as it stands, "700,004.21" would give a northing of 700 and an easting of 4.21, with nothing said.
    const start = await sheetsOf(book({ Legs: leg(["start", "P1", "700,004.21", "450,012.34"]) + leg(["leg", "P1", "P2", "90 00 00", "20", "PEG"]) }));
    expect(start[0]!.problem).toBe('The sheet "Legs" has a comma in cell C1 ("700,004.21"). In a sheet of bearings and distances each cell holds one value: type it without the comma (1250.40, not 1,250.40) in Excel, save the workbook and upload it again.');
    expect(start[0]!.csv).toBe("");
    const distance = await sheetsOf(book({ Legs: leg(["start", "P1", "700000", "450000"]) + leg(["leg", "P1", "P2", "90 00 00", "1,250.40", "PEG"]) }));
    expect(distance[0]!.problem).toContain("a comma in cell E2");
    const bearing = await sheetsOf(book({ Legs: leg(["start", "P1", "700000", "450000"]) + leg(["leg", "P1", "P2", "45\uff0c5", "20"]) }));
    expect(bearing[0]!.problem).toContain("a comma in cell D2");
  });

  it("is refused for a comma in a code too, which the field book would respace, and read without one", async () => {
    const [code] = await sheetsOf(book({ Legs: leg(["start", "P1", "700000", "450000"]) + leg(["leg", "P1", "P2", "90 00 00", "20", "PEG, old"]) }));
    expect(code!.problem).toContain('a comma in cell F2 ("PEG, old")');
    const [s] = await sheetsOf(book({ Legs: leg(["start", "P1", "700000", "450000"]) + leg(["leg", "P1", "P2", "90 00 00", "20", "PEG old"]) }));
    expect(s!.csv).toBe("start,P1,700000,450000\nleg,P1,P2,90 00 00,20,PEG old");
    const r = readSurveyFile("legs.csv", s!.csv, null);
    expect(r.ok && r.read.points.map((p) => [p.pointId, p.code])).toEqual([["P1", null], ["P2", "PEG old"]]);
  });
});

describe("what isn't read, and why", () => {
  it("refuses a sheet with an Excel error, naming the cell, and still reads the other sheets", async () => {
    const sheets = await sheetsOf(book({ Bad: '<row r="1"><c r="A1"><v>1</v></c></row><row r="14"><c r="C14" t="e"><v>#REF!</v></c><c r="D14" t="e"><v>#N/A</v></c></row>', Good: "<row><c><v>1</v></c></row>" }));
    expect(sheets[0]!.problem).toBe('The sheet "Bad" holds an Excel error in cell C14 (#REF!), and in 1 more cell. Fix or delete them in Excel, save the workbook and upload it again.');
    expect(sheets[0]!.csv).toBe("");
    expect(sheets[1]!.problem).toBeNull();
    expect(pointSheets(sheets).map((s) => s.name)).toEqual(["Bad"]);
  });

  it("refuses a sheet with a value far outside a points table", async () => {
    const [far] = await sheetsOf(book({ A: `<row r="${WORKBOOK_LIMITS.lastRow + 1}"><c r="A${WORKBOOK_LIMITS.lastRow + 1}"><v>1</v></c></row>` }));
    expect(far!.problem).toContain(`cell A${WORKBOOK_LIMITS.lastRow + 1}, far outside a points table`);
    const [wide] = await sheetsOf(book({ A: '<row r="1"><c r="IW1"><v>1</v></c></row>' }));
    expect(wide!.problem).toContain("cell IW1");
    // A cell out there with nothing in it (formatting alone) is no problem.
    const [empty] = await sheetsOf(book({ A: '<row r="1"><c r="A1"><v>1</v></c><c r="XFD1" s="1"/></row>' }));
    expect(empty!.problem).toBeNull();
  });

  it("says what each other kind of file is", async () => {
    expect(await problemOf(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]))).toContain("protected with a password, or is an Excel 97-2003 file");
    expect(await problemOf(text("point,northing,easting\n1,2,3\n"))).toContain("isn't an Excel workbook, whatever its name says");
    expect(await problemOf(zip({ "word/document.xml": "<w/>" }))).toContain("isn't an Excel workbook");
    expect(await problemOf(zip({ "xl/workbook.bin": "x" }))).toContain("binary workbook (.xlsb)");
    expect(await problemOf(zip({ mimetype: "application/vnd.oasis.opendocument.spreadsheet", "content.xml": "<x/>" }))).toContain("OpenDocument");
    expect(await problemOf(new Uint8Array(WORKBOOK_LIMITS.fileBytes + 1))).toContain("larger than 8 MB");
    expect(spreadsheetNotRead("old.XLS")).toContain("Excel 97-2003 workbook (.xls)");
    expect(spreadsheetNotRead("points.csv")).toBeNull();
    expect([isWorkbookName("a.xlsx"), isWorkbookName("A.XLSM"), isWorkbookName("a.xls"), isWorkbookName("a.xlsx.csv")]).toEqual([true, true, false, false]);
  });

  it("refuses a damaged workbook whole", async () => {
    const good = book({ A: "<row><c><v>1</v></c></row>" });
    expect(await problemOf(good.subarray(0, good.length - 30))).toContain("can't be read");
    expect(await problemOf(book({ A: '<row><c t="s"><v>9</v></c></row>' }, { strings: "<si><t>only</t></si>" }))).toContain('the sheet "A" can\'t be read');
    expect(await problemOf(book({ A: '<row r="3"><c><v>1</v></c></row><row r="2"><c><v>1</v></c></row>' }))).toContain('the sheet "A" can\'t be read');
    expect(await problemOf(book({ A: "<row><c><v>1</v></c>" }))).toContain("isn't well formed");
    expect(await problemOf(book(Object.fromEntries(Array.from({ length: WORKBOOK_LIMITS.sheets + 1 }, (_, i) => [`S${i}`, ""]))))).toContain(`has ${WORKBOOK_LIMITS.sheets + 1} sheets`);
  });
});

describe("the ZIP reader", () => {
  it("reads stored and deflated parts alike", async () => {
    const z = zip({ "a.txt": "hello", "b/c.txt": "x".repeat(5000) }, { store: true });
    const entries = zipEntries(z);
    expect(entries.map((e) => [e.name, e.method, e.size])).toEqual([["a.txt", 0, 5], ["b/c.txt", 0, 5000]]);
    expect(new TextDecoder().decode(await unzipEntry(z, entries[0]!, 100))).toBe("hello");
    const d = zip({ "a.txt": "y".repeat(5000) });
    expect(new TextDecoder().decode(await unzipEntry(d, zipEntries(d)[0]!, 5000))).toBe("y".repeat(5000));
  });

  it("stops unpacking at the limit, whatever size the file claims", async () => {
    // 4 MB of zeros, packed to a few kilobytes, claiming to unpack to 10 bytes.
    const bomb = zip({ "big.xml": new Uint8Array(4 * 1024 * 1024) }, { claim: 10 });
    const entry = zipEntries(bomb)[0]!;
    expect(entry.size).toBe(10);
    expect(bomb.length).toBeLessThan(20_000);
    await expect(unzipEntry(bomb, entry, 100_000)).rejects.toThrow("too large once unpacked");
    // And one that says its size is refused before anything is unpacked.
    const honest = zip({ "big.xml": new Uint8Array(200_000) });
    await expect(unzipEntry(honest, zipEntries(honest)[0]!, 100_000)).rejects.toThrow(ZipProblem);
  });

  it("works out the same CRC-32 as Node, and refuses a part that isn't as it was saved", async () => {
    for (const s of ["", "a", "123456789", "x".repeat(70_000)]) expect(crc32(text(s))).toBe(nodeCrc32(text(s)));
    expect(crc32(text("123456789"))).toBe(0xcbf43926);
    // One byte changed in a stored part: its length is right and it would read as XML, but it isn't what was saved.
    const stored = zip({ "a.xml": "<a>12345</a>" }, { store: true });
    stored[stored.indexOf(0x33)] = 0x38;
    await expect(unzipEntry(stored, zipEntries(stored)[0]!, 1000)).rejects.toThrow("isn't as it was saved");
    const packed = zip({ "a.xml": "<a>12345</a>" }, { crc: 1 });
    await expect(unzipEntry(packed, zipEntries(packed)[0]!, 1000)).rejects.toThrow("isn't as it was saved");
    // Every part of the workbook Excel wrote matches the CRC Excel recorded for it.
    for (const e of zipEntries(EXCEL)) expect((await unzipEntry(EXCEL, e, 1_000_000)).length, e.name).toBe(e.size);
  });

  it("refuses an encrypted part, the ZIP64 form, a missing directory and data that isn't deflate", async () => {
    const locked = zip({ "a.txt": "secret" }, { flags: 1 });
    await expect(unzipEntry(locked, zipEntries(locked)[0]!, 100)).rejects.toThrow("password");
    const big = zip({ "a.txt": "x" });
    new DataView(big.buffer).setUint32(big.length - 22 + 16, 0xffffffff, true);
    expect(() => zipEntries(big)).toThrow("ZIP64");
    expect(() => zipEntries(new Uint8Array(100))).toThrow("damaged or cut short");
    // Bytes that aren't deflate data at all (an invalid block type).
    const junk = zip({ "a.txt": new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]) }, { store: true });
    const e = { ...zipEntries(junk)[0]!, method: 8 };
    await expect(unzipEntry(junk, e, 1000)).rejects.toThrow("can't be unpacked");
  });
});
