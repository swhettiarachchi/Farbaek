# ADR 0361: Excel workbooks are read as survey data, by Farbaek's own reader

- **Status:** accepted (stage 359, 2026-12-17)
- **Builds on:** ADR 0198 (the survey core), ADR 0258 (files chosen on the start screen), ADR 0358 (the package manager's supply-chain rules).

## Context

The owner's brief for a complete survey-plan system asks for "CSV and Excel upload". Survey Studio read point files, instrument files, LandXML, JobXML, GeoJSON and a typed field book, and told a surveyor with a workbook to save it as CSV first. Many surveyors keep their coordinates in Excel, so that step was the first thing they met.

Reading a workbook is a parsing job on untrusted input: a `.xlsx` is a ZIP of XML parts. The well-known libraries for it are large, and the most used one is no longer published to the registry with fixes. A new dependency also needs the owner's approval and a release that is a week old.

## Decision

- **Farbaek reads `.xlsx` and `.xlsm` itself**, with no new dependency:
  - `src/core/survey/import/zip.ts` reads the ZIP's central directory and unpacks one part at a time with the platform's own `DecompressionStream("deflate-raw")`, which every supported browser and Node have;
  - `src/core/survey/import/workbook.ts` reads the workbook's parts with the XML reader LandXML and JobXML already use.
- **Only cell values are read.** Never a macro, a link to another file, a picture or a chart. A `.xlsm` is read the same way and its macros are never opened.
- **A sheet becomes text the existing readers take**, so nothing about points, codes, columns or problems is decided twice:
  - a sheet whose first row starts `start` or `leg` goes to the field book reader, as typed bearings and distances do;
  - any other sheet with a table of at least three columns goes to the point-file reader, every row as wide as the sheet's widest row, as Excel's own CSV is;
  - line n of the text is row n of the sheet, so "Line 14" in a problem is row 14 in Excel.
- **Nothing is guessed and nothing is rounded:**
  - a number is the value Excel stores, written as the shortest decimal that reads back to exactly that value: what the cell holds, not what its format shows;
  - a formula gives the value Excel last worked out, and the sheet says how many cells are formulas, so the surveyor knows those figures came from a calculation in the workbook;
  - a date or a time is written as a date or a time, never as Excel's day number, so it can't be taken for a coordinate;
  - an Excel error (`#REF!`, `#N/A`) in a sheet refuses that sheet until it is fixed;
  - a formula with no value worked out (a workbook written by a program and never calculated) refuses the sheet, never read as an empty cell or a zero;
  - hidden sheets, hidden rows and hidden columns are read and said, never dropped quietly;
  - a line break, a tab or any other control character inside a cell becomes one space, and the note says so.
- **A comma inside a cell is never allowed to move a column:**
  - in a table of points the cell is quoted, as Excel's own CSV does, and a first cell that starts with `#` is quoted too, so the row isn't taken for a remark;
  - in a sheet of bearings and distances, whose reader has no quoting, a comma in any cell refuses the sheet and names the cell: "700,004.21" typed as text would otherwise become two columns and shift the easting.
- **A damaged file is caught, not read:** each part's CRC-32 is checked after unpacking, as a ZIP reader should, so a changed byte refuses the workbook instead of giving a changed figure.
- **Every sheet with a table is offered.** The start screen lists each as its own file, named `<workbook> (<sheet>).csv`, with a note saying which sheet it is, what was read and which sheets were left out and why. The detailed import shows a "Sheet" choice.
- **What isn't read is refused with what to do:** `.xls`, `.xlsb` and `.ods`, a workbook protected with a password, a damaged one. Each says to save as an Excel workbook (.xlsx) or CSV.
- **Limits, before and after unpacking** (`WORKBOOK_LIMITS`): 8 MiB as uploaded, 64 MiB unpacked in all, 24 sheets, 4,000 ZIP entries, and a sheet with a value far outside a points table is refused. The packed bytes are fed to the unpacker 16 KB at a time and it stops at the limit, so a small file that unpacks to a very large one costs no more than the limit, in memory as in time. ZIP64, encrypted entries and compression other than stored or deflate are refused.
- **The workbook is read in the browser.** What goes to the server is the sheet as text, which the server reads again with the same readers, as it does every survey file. The server never unpacks a workbook.

## Consequences

- **A surveyor uploads the workbook they already have.** No Save As step, and a problem names the Excel row.
- **No dependency was added**, so nothing new can change under the reader, and the reader is small enough to test whole: 28 tests, with a workbook saved by real Excel as a fixture (made-up points, personal information removed).
- **A formula's value is as fresh as the workbook's last save.** Farbaek doesn't recalculate; it says how many cells are formulas.
- **Older and other spreadsheet formats still need a Save As.** Reading `.xls` would need a second, binary reader.
- **Chat doesn't take workbooks yet** (its file list has no spreadsheet kind), so a workbook is uploaded in Survey Studio.
- **No migration.**
