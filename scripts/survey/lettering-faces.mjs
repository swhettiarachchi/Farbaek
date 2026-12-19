/**
 * Makes src/core/survey/lettering/faces-data.ts from the Hershey letter sets (stage 371, ADR 0379).
 *
 *   node scripts/survey/lettering-faces.mjs <folder with the .jhf files>
 *
 * The Hershey Fonts were created by Dr. A. V. Hershey at the U.S. National Bureau of Standards; the .jhf format by James Hurt, Cognition,
 * Inc. They may be used by anyone for any purpose, commercial or otherwise, when the acknowledgement travels with the data, and may be
 * converted to any format but the U.S. NTIS's. Only the data files are read: no code from any library that carries them.
 *
 * Each letter stays as compact as it was: its left and right edges and its strokes, two characters a point, measured from "R". A pen lift
 * is " R". The 96 letters are ASCII 32 to 127, where 127 is the degree sign.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const FILES = { simplex: "rowmans", duplex: "rowmand", complex: "timesr", triplex: "timesrb", italic: "timesi", "italic-bold": "timesib", script: "scripts", "script-bold": "scriptc" };
const folder = process.argv[2];
if (!folder) throw new Error("Give the folder the .jhf files are in.");

function letters(file) {
  const out = [];
  let cur = null;
  for (const line of readFileSync(join(folder, `${file}.jhf`), "latin1").split(/\r?\n/)) {
    if (cur) {
      cur.body += line;
    } else if (line.trim()) cur = { need: Number(line.slice(5, 8)) * 2, body: line.slice(8) };
    if (cur && cur.body.length >= cur.need) {
      out.push(cur.body.slice(0, cur.need));
      cur = null;
    }
  }
  if (out.length !== 96) throw new Error(`${file}: ${out.length} letters, not 96`);
  return out;
}

const body = Object.entries(FILES)
  .map(([id, file]) => `  ${JSON.stringify(id)}: ${JSON.stringify(letters(file).join("\n"))},`)
  .join("\n");
writeFileSync(
  "src/core/survey/lettering/faces-data.ts",
  `/**
 * Made by scripts/survey/lettering-faces.mjs: don't edit by hand.
 *
 * The Hershey Fonts, as their letters' strokes. The Hershey Fonts were originally created by Dr. A. V. Hershey while working at the U.S.
 * National Bureau of Standards. The format of the font data this was made from was originally created by James Hurt, Cognition, Inc.,
 * 900 Technology Park Drive, Billerica, MA 01821. This acknowledgement must stay with the data.
 *
 * Each set is the letters of ASCII 32 to 127 (127 is the degree sign), one a line: its left and right edges, then its strokes, two
 * characters a point measured from "R", " R" where the pen lifts.
 */
export const HERSHEY = {
${body}
} as const;
`,
);
