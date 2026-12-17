/**
 * Survey data handed from Chat to Survey Studio (stage 359, ADR 0364). All coordinates here are SYNTHETIC. The rows found in a message
 * are read by the start screen's own reader in these tests, so "found" means "a survey reader reads it", not only "looks like a table".
 */
import { describe, expect, it } from "vitest";
import { readSurveyFile } from "./autosurvey/start";
import { crsById } from "./crs";
import { couldBeSurveyFile, handOffWords, packSurveyHandOff, PASTED_NAME, readSurveyHandOff, SURVEY_HANDOFF_LIMITS, surveyDataSource, surveyRowsFound, surveyRowsIn } from "./from-chat";
import { IMPORT_LIMITS } from "./import/delimited";

// Point, northing, easting, height, code on the Sri Lanka Grid 1999, where the reader can tell a northing from an easting by its size.
const POINTS = ["1,700000.000,450000.000,12.34,PEG", "2,700000.000,450020.000,12.50,PEG", "3,700020.000,450020.000,12.61,PEG", "4,700020.000,450000.000,12.40,PEG"];
const SLD99 = crsById("EPSG:5235")!;
const read = (rows: string, crs: typeof SLD99 | null = SLD99) => {
  const r = readSurveyFile(PASTED_NAME, rows, crs);
  if (!r.ok) throw new Error(r.problem);
  return r.read;
};

describe("the data rows in a message", () => {
  it("are taken as typed, without the words around them", () => {
    const rows = surveyRowsIn(`Generate a survey plan from this data:\n\n${POINTS.join("\n")}\n\nIt is my uncle's land in 2 lots, about 15.8 perches.`);
    expect(rows).toBe(POINTS.join("\n"));
    expect(read(rows!).points.map((p) => [p.pointId, p.e, p.n])).toEqual([["1", 450000, 700000], ["2", 450020, 700000], ["3", 450020, 700020], ["4", 450000, 700020]]);
    // On a local grid nothing tells a northing from an easting: the reader says so and guesses nothing.
    const local = readSurveyFile(PASTED_NAME, rows!, null);
    expect(local.ok).toBe(false);
    if (!local.ok) expect(local.problem).toMatch(/can't tell which column is which/);
  });

  it("keep the line of column names above them", () => {
    const rows = surveyRowsIn(`Please make the survey plan.\nPoint,Northing,Easting,Height,Code\n${POINTS.join("\n")}\nThanks`);
    expect(rows!.split("\n")[0]).toBe("Point,Northing,Easting,Height,Code");
    expect(rows!.split("\n")).toHaveLength(5);
    // With its names, the reader takes the second column as the northing, as the person said.
    expect(read(rows!, null).points[1]).toMatchObject({ pointId: "2", n: 700000, e: 450020 });
  });

  it("are found between fences, in tabs, in semicolons and in spaces", () => {
    expect(surveyRowsIn("Here:\n```csv\n" + POINTS.join("\n") + "\n```\nand some words 1, 2, 3")).toBe(POINTS.join("\n"));
    const tabs = POINTS.map((p) => p.replace(/,/g, "\t"));
    expect(surveyRowsIn(`survey plan please\n${tabs.join("\n")}`)).toBe(tabs.join("\n"));
    const semis = POINTS.map((p) => p.replace(/,/g, ";"));
    expect(surveyRowsIn(semis.join("\n"))).toBe(semis.join("\n"));
    const spaced = ["A 1000.00 1000.00", "B 1030.00 1000.00", "C 1030.00 960.00"];
    expect(surveyRowsIn(`My points are\n${spaced.join("\r\n")}\nplease draw them`)).toBe(spaced.join("\n"));
    expect(surveyRowsIn("We sold 1, 2, 3\nand then 4, 5, 6\nand later 7, 8, 9")).toBeNull();
  });

  it("are a field book when they are bearings and distances, read with its closure", () => {
    const book = ["start,A,1000,1000", "leg,A,B,90 00 00,30,PEG", "leg,B,C,180 00 00,40,PEG", "leg,C,A,323 07 48,50,PEG"];
    const rows = surveyRowsIn(`Generate a survey plan from these bearings and distances:\n${book.join("\n")}\n(measured last week)`);
    expect(rows).toBe(book.join("\n"));
    const r = read(rows!);
    expect(r.format).toBe("fieldbook");
    expect(r.points.map((p) => p.pointId)).toEqual(["A", "B", "C"]);
  });

  it("are never made from sentences, lists or too few rows", () => {
    for (const none of [
      "Generate a survey plan from this data",
      "In 2020 we had 15 sales and in 2021 we had 30.\nIn 2022 we had 45 sales and 3 returns.\nIn 2023 we had 60 sales and 10 returns.",
      "1. First, measure the land\n2. Then, mark 4 corners\n3. Finally, draw it",
      "The lot is 20 m by 30 m, 600 m2, 23.7 perches.",
      POINTS.slice(0, 2).join("\n"),
      "Point,Northing,Easting\n(no rows yet)",
      "",
    ])
      expect(surveyRowsIn(none), none).toBeNull();
  });

  it("carry a row the reader will refuse as it was typed, so the reader says what is wrong with it", () => {
    const refused = (rows: string[]) => {
      // Carried whole, exactly as typed: nothing is dropped, filled in or put right on the way.
      expect(surveyRowsIn(`survey plan from:\n${rows.join("\n")}`)).toBe(rows.join("\n"));
      const r = readSurveyFile(PASTED_NAME, rows.join("\n"), SLD99);
      expect(r.ok).toBe(false);
      return r.ok ? "" : r.problem;
    };
    // The second northing is typed with letters O, not zeros. Under column names the reader names the line and the cell.
    expect(refused(["Point,Northing,Easting", "1,700000,450000", "2,7OOOOO,450020", "3,700020,450020", "4,700020,450000"])).toMatch(/^Line 3, point 2: the northing "7OOOOO" isn't a plain number/);
    // Without names it can no longer tell which column is which, and says that instead of guessing.
    expect(refused(["1,700000,450000", "2,7OOOOO,450020", "3,700020,450020", "4,700020,450000"])).toMatch(/can't tell which column is which/);
    // A coordinate left out.
    expect(refused(["Point,Northing,Easting,Code", "1,700000,450000,PEG", "2,700000,,PEG", "3,700020,450020,PEG", "4,700020,450000,PEG"])).toMatch(/^Line 3/);
  });
});

describe("a table with a line in it that isn't a row", () => {
  // The fault a fresh review found: the longest unbroken run was taken, so the rows before a line like these were left behind unsaid.
  it("is carried whole, from its first row to its last, with that line as typed", () => {
    const named = ["1,700000,450000", "2,700000,450020", "BM 1,700010,450010", "3,700020,450020", "4,700020,450000", "5,700030,450000", "6,700030,450020"];
    expect(surveyRowsFound(`Survey plan from:\n${named.join("\n")}\nthanks`)).toEqual({ rows: named.join("\n"), leftOut: 0 });
    // A point named in two words is a point: the reader takes all seven.
    expect(read(`Point,Northing,Easting\n${named.join("\n")}`).points.map((p) => p.pointId)).toEqual(["1", "2", "BM 1", "3", "4", "5", "6"]);
    for (const odd of ["corner post beside the old well, see sketch", "2a,,450020", "(the next ones are along the road)", ""]) {
      const lines = [...POINTS.slice(0, 2), odd, ...POINTS.slice(2)];
      expect(surveyRowsFound(lines.join("\n")), odd).toEqual({ rows: lines.join("\n"), leftOut: 0 });
    }
  });

  it("lets the reader name a line of words left inside it, rather than dropping it or the rows around it", () => {
    const lines = ["Point,Northing,Easting,Height,Code", ...POINTS.slice(0, 2), "(the next ones are along the road)", ...POINTS.slice(2)];
    const rows = surveyRowsIn(lines.join("\n"))!;
    expect(rows).toBe(lines.join("\n"));
    const r = readSurveyFile(PASTED_NAME, rows, SLD99);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problem).toMatch(/^Line 4/);
  });

  it("starts and ends on a row whose point has a two-word name", () => {
    const lines = ["BM 1,700010,450010", ...POINTS.map((p) => p.split(",").slice(0, 3).join(",")), "TP 2,700040,450040"];
    expect(surveyRowsIn(`my points\n${lines.join("\n")}\nplease draw`)).toBe(lines.join("\n"));
  });

  it("is two tables when more than two lines part them, and says how many rows the other had", () => {
    const small = ["9,1,1", "8,2,2", "7,3,3"];
    expect(surveyRowsFound(`${small.join("\n")}\nsome words\nand more words\nand a third line\n${POINTS.join("\n")}`)).toEqual({ rows: POINTS.join("\n"), leftOut: 3 });
    // A lone row elsewhere in the message is counted too.
    expect(surveyRowsFound(`${POINTS.join("\n")}\n\n\n\nAlso there is a well at\nW,700005,450005`)).toEqual({ rows: POINTS.join("\n"), leftOut: 1 });
    // Two short tables a blank line and a remark apart are one.
    expect(surveyRowsFound(`${POINTS.slice(0, 2).join("\n")}\n\nand the back two:\n${POINTS.slice(2).join("\n")}`)?.rows.split("\n")).toHaveLength(6);
  });

  it("takes the table the person fenced, and counts the rows outside it", () => {
    const loose = ["9,1,1", "8,2,2", "7,3,3", "6,4,4", "5,5,5"];
    expect(surveyRowsFound(`${loose.join("\n")}\nThe real ones:\n\`\`\`\n${POINTS.join("\n")}\n\`\`\``)).toEqual({ rows: POINTS.join("\n"), leftOut: 5 });
    // A fence that was never closed still marks what follows it.
    expect(surveyRowsFound(`\`\`\`\n${POINTS.join("\n")}`)).toEqual({ rows: POINTS.join("\n"), leftOut: 0 });
    // Points and a field book are different tables, never joined.
    const book = ["start,A,1000,1000", "leg,A,B,90 00 00,30", "leg,B,C,180 00 00,40"];
    expect(surveyRowsFound(`${POINTS.join("\n")}\n${book.join("\n")}`)).toEqual({ rows: POINTS.join("\n"), leftOut: 3 });
  });
});

describe("what a conversation has for Survey Studio", () => {
  const user = (content: string, files: { id: string; name: string; kind: string }[] = []) => ({ role: "user", content, files });
  const answer = (content: string) => ({ role: "assistant", content, files: [] });

  it("is the newest of the person's messages with data, even when the request came after it", () => {
    const src = surveyDataSource([user(POINTS.join("\n")), answer("These look like points."), user("Generate a survey plan from this data")]);
    expect(src).toEqual({ rows: POINTS.join("\n"), leftOut: 0, attachments: [], skipped: [] });
  });

  it("is never taken from an answer", () => {
    expect(surveyDataSource([user("make a survey plan"), answer(POINTS.join("\n"))])).toEqual({ rows: null, leftOut: 0, attachments: [], skipped: [] });
  });

  it("includes the message's text files a survey reader may read, and no pictures, PDFs or code", () => {
    const files = [
      { id: "f1", name: "points.csv", kind: "text" },
      { id: "f2", name: "job.xml", kind: "text" },
      { id: "f3", name: "sketch.jpg", kind: "image" },
      { id: "f4", name: "deed.pdf", kind: "pdf" },
      { id: "f5", name: "script.py", kind: "text" },
      { id: "f6", name: "PNEZD", kind: "text" },
    ];
    expect(surveyDataSource([user("survey plan from the attached file", files)]).attachments).toEqual([{ id: "f1", name: "points.csv" }, { id: "f2", name: "job.xml" }, { id: "f6", name: "PNEZD" }]);
    expect(couldBeSurveyFile({ name: "notes.md", kind: "text" })).toBe(false);
  });

  it("names the files there was no room for", () => {
    const files = Array.from({ length: 8 }, (_, i) => ({ id: `f${i}`, name: `part${i}.csv`, kind: "text" }));
    const src = surveyDataSource([user(POINTS.join("\n"), files)]);
    expect(src.attachments).toHaveLength(SURVEY_HANDOFF_LIMITS.files - 1);
    expect(src.skipped).toEqual(["part5.csv", "part6.csv", "part7.csv"]);
  });
});

describe("the data as it waits in the browser", () => {
  const now = 1_800_000_000_000;
  const one = [{ name: PASTED_NAME, content: POINTS.join("\n") }];

  it("holds what the survey readers hold", () => {
    expect(SURVEY_HANDOFF_LIMITS.fileChars).toBe(IMPORT_LIMITS.maxBytes);
  });

  it("comes back as it was packed, with what wasn't brought", () => {
    const files = [...one, { name: "job.csv", content: "a,1,2\nb,3,4\nc,5,6" }];
    const packed = packSurveyHandOff({ files, leftOut: 4, skipped: ["late.csv"] }, now);
    expect(readSurveyHandOff(packed, now + 5_000)).toEqual({ files, leftOut: 4, skipped: ["late.csv"] });
    // Rows of tabs and quotes double in storage and still come back whole.
    const tabs = [{ name: "tabs.tsv", content: "1\t2\t\"3\"\n".repeat(200_000) }];
    expect(readSurveyHandOff(packSurveyHandOff({ files: tabs }, now), now)?.files).toEqual(tabs);
  });

  it("names a file that is empty, larger than a reader takes, or one too many, and never carries it", () => {
    const huge = { name: "huge.csv", content: "1".repeat(IMPORT_LIMITS.maxBytes + 1) };
    expect(readSurveyHandOff(packSurveyHandOff({ files: [{ name: "empty.csv", content: "  \n" }, huge, ...one] }, now), now)).toEqual({ files: one, leftOut: 0, skipped: ["empty.csv", "huge.csv"] });
    const many = Array.from({ length: 9 }, (_, i) => ({ name: `f${i}.csv`, content: "1,2,3" }));
    const back = readSurveyHandOff(packSurveyHandOff({ files: many }, now), now)!;
    expect(back.files).toHaveLength(SURVEY_HANDOFF_LIMITS.files);
    expect(back.skipped).toEqual(["f6.csv", "f7.csv", "f8.csv"]);
  });

  it("says so when nothing could be brought", () => {
    const none = readSurveyHandOff(packSurveyHandOff({ files: [] }, now), now);
    expect(none).toEqual({ files: [], leftOut: 0, skipped: [] });
    expect(handOffWords(none!, 0)).toBe("Farbaek found no rows of survey data and no file it could bring from your chat. Add your files here: an Excel workbook, a photo of a sketch or a PDF is added on this screen.");
  });

  it("is dropped once it has waited too long, or claims to be from the future", () => {
    const packed = packSurveyHandOff({ files: one }, now);
    expect(readSurveyHandOff(packed, now + SURVEY_HANDOFF_LIMITS.ageMs + 1)).toBeNull();
    expect(readSurveyHandOff(packed, now - 120_000)).toBeNull();
  });

  it("is only for the person it was left for", () => {
    const mine = packSurveyHandOff({ files: one, viewer: "user-a" }, now);
    expect(readSurveyHandOff(mine, now, "user-a")?.files).toEqual(one);
    expect(readSurveyHandOff(mine, now, "user-b")).toBeNull();
    // Left by a Chat that didn't know who was there: not for a screen that does.
    expect(readSurveyHandOff(packSurveyHandOff({ files: one }, now), now, "user-b")).toBeNull();
    // The demo's start screen knows nobody, and shows nothing that is anyone's.
    expect(readSurveyHandOff(mine, now, null)?.files).toEqual(one);
  });

  it("is checked before use: anything that isn't what Farbaek packed is nothing", () => {
    for (const raw of [null, "", "not json", "[]", "null", '{"v":2,"at":1,"files":[]}', JSON.stringify({ v: 1, at: "now", files: [] }), JSON.stringify({ v: 1, at: now, files: "x" }), JSON.stringify({ v: 1, at: now }), "x".repeat(SURVEY_HANDOFF_LIMITS.totalChars * 3)])
      expect(readSurveyHandOff(raw, now)).toBeNull();
    const mixed = JSON.stringify({ v: 1, at: now, leftOut: "many", skipped: [5, "a\u0000.csv"], __proto__: { files: [] }, files: [{ name: 5, content: "1,2,3" }, { name: "ok.csv", content: "1,2,3" }, null, { name: "big.csv", content: "1".repeat(IMPORT_LIMITS.maxBytes + 1) }, { name: "../..\\evil\u0000.csv", content: "4,5,6" }] });
    expect(readSurveyHandOff(mixed, now)).toEqual({ files: [{ name: "ok.csv", content: "1,2,3" }, { name: "..-..-evil.csv", content: "4,5,6" }], leftOut: 0, skipped: ["a.csv"] });
  });
});

describe("what the start screen says about it", () => {
  it("says where the files came from, and that nothing is made yet", () => {
    expect(handOffWords({ leftOut: 0, skipped: [] }, 1)).toBe("This is the survey data from your chat, as you gave it. Check what Farbaek read below, add anything else the plan needs, then press Generate Plan. Nothing is made until you do.");
    expect(handOffWords({ leftOut: 0, skipped: [] }, 3)).toMatch(/^These are the 3 files of survey data from your chat, as you gave them\./);
  });

  it("says what wasn't brought, in whole sentences", () => {
    expect(handOffWords({ leftOut: 1, skipped: [] }, 1)).toContain("1 more line of your message reads as a row, in another part of it, and wasn't brought: add it here if it belongs to this survey.");
    expect(handOffWords({ leftOut: 5, skipped: ["big.csv", "old.txt"] }, 1)).toMatch(/5 more lines of your message read as rows, in another part of it, and weren't brought: add them here if they belong to this survey\. big\.csv, old\.txt couldn't be brought from Chat \(too large, or it couldn't be read back\): add them here\.$/);
    expect(handOffWords({ leftOut: 0, skipped: ["big.csv"] }, 0)).toMatch(/^Farbaek found no rows.*big\.csv couldn't be brought from Chat.*add it here\.$/);
  });
});
