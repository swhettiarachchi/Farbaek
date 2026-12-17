# Stage 359: the survey plan system, audited against the owner's brief and finished

The owner sent two briefs (2026-12-17): "Complete Automated Survey Plan Generation System" and "Continue Development and Complete the Automated Survey Plan Generation System". Both say the same: check first whether the system is already built, don't rebuild what works, finish what is missing, and report. The decisions are ADR 0361 (Excel), ADR 0362 (SVG), ADR 0363 (lettering size) and ADR 0364 (the hand-off from Chat).

## The audit: what was already there

Survey Studio (stages 190 to 355) already did almost all of both briefs. Checked against each section:

| The brief asks for | Already in Survey Studio |
| --- | --- |
| Survey data input: manual entry, CSV, coordinates, bearings and distances, boundaries, references, scale and units | Typed points and a typed field book (bearings and distances); point files (CSV, TXT, DAT, PNEZD and others); Leica GSI, Sokkia SDR, LandXML, Trimble JobXML, GeoJSON; instrument observations worked out from stations; old plans and deeds read for their details; the coordinate system confirmed by the surveyor; scale and paper on the Sheet tab |
| Automated plan generation: boundaries, lengths, area, lots, bearings, distances, coordinates, labels, roads, north arrow, scale bar, legend, title block | AutoSurvey's one press (stages 222 to 355): lots and lines from codes, dimensions and bearings, areas in hectares and A-R-P, roads, adjoining owners, the north point, scale bar, 100 mm check line, Reference (legend), title block, schedule overleaf |
| Professional plan design, customisable | Classic and panel layouts, A4 to A1, scale, orientation, line weight, hatching, label positions, title pieces dragged, words edited on the sheet, office profiles and settings carried to the next plan |
| Validation | About 60 finding codes: coordinates, duplicates, traverse misclosure, lot closure and self-intersection, area against the stated extent, missing fields, sheet overlaps. Each has a severity, its evidence, the next step and whether it blocks export. Nothing is corrected silently |
| Exports: PDF, DXF, print, save, reopen, edit, regenerate | Vector PDF at exact scale, DXF R12, CSV, GeoJSON, lot schedule, checks report; every version kept, History, compare, regenerate |
| Professional review | A plan is a draft until the surveyor approves a version; approval is bound to the plan's hash; no signature, seal or certification is ever generated |
| The eight screens | New project, upload, data editor, generator, live preview, checks, export, saved projects: all present |

## What was missing, and is now built

Four real gaps.

### Excel upload (ADR 0361)

- **Farbaek's own reader**, no dependency: `zip.ts` (the ZIP directory, unpacked with the platform's `DecompressionStream`) and `workbook.ts` (`.xlsx` and `.xlsm` parts into each sheet's rows).
- **A sheet goes to the readers that already exist:** a table of points to the point-file reader, `start` and `leg` rows to the field book. Line n is row n in Excel.
- **Nothing guessed or rounded:** a number is what the cell holds, not what its format shows; a formula gives Excel's last value and is counted; a formula with no value worked out refuses the sheet; a date is written as a date; an Excel error refuses the sheet; hidden sheets, rows and columns are read and said.
- **A comma in a cell never moves a column:** quoted in a table of points; in a sheet of bearings and distances it refuses the sheet and names the cell.
- **A damaged file is refused:** each part's CRC-32 is checked after unpacking.
- **On the start screen** each sheet with a table is a file of its own, with a note saying what was read and which sheets were left out. The detailed import has a "Sheet" choice.
- **Refused with what to do:** `.xls`, `.xlsb`, `.ods`, a password, a damaged file. Limits before and after unpacking.

### SVG export (ADR 0362)

- **`sheetSvg`** writes a page of the same sheet scene the PDF prints: the paper's size in millimetres, vectors, real text, layers as groups, print colours, the fonts embedded, nothing that can run or call out.
- **The Export step** offers it beside the PDF and DXF, a button a page when the sheet has several.
- **Served and recorded as the PDF is:** held back by the same checks, the status line in its description, its SHA-256 recorded before it is sent, always a download.
- **Seen on the way, and left for the owner:** the PDF prints a dash pattern's first dash and gap only, so a match line (long dash, short dash) prints as plain dashes there, while the preview and the SVG draw the whole pattern. Changing the PDF changes how an approved plan prints, which needs a new engine version and ends every approval given so far. No PDF changed in this stage.

### Lettering size (ADR 0363)

- **"Lettering on the drawing"** on the Sheet tab: Smaller (85%), Standard, Larger (115%), Larger (130%).
- **Only the drawing's words** are sized. The title, notes, schedule, frame, north point, scale bar and check line keep their sizes, no line or point moves, and a clitch's S keeps its size (it is a symbol).
- **Everywhere alike:** the preview, PDF, SVG and DXF (whose words are placed from their lettered heights); carried to the next plan; said in a version's changes.

### "Generate a survey plan from this data" in Chat (ADR 0364)

- **A chip under the answer, "Make the survey plan",** when the person's message is about a land survey's plan (tested words, no model; a questionnaire never offers it).
- **It carries the data, as typed:** the rows in the person's message, from the table's first row to its last with every line between them, and the text files they attached. Never an answer's words.
- **It waits in the tab's own storage,** for that person only, ten minutes at most, and never in an address.
- **Survey Studio's start screen shows it as a read file** and says where it came from, and what couldn't be brought (rows in another part of the message, a file too large, nothing at all). Files chosen there before stay beside it. Nothing is made until the surveyor checks it and presses Generate Plan.
- **The model is told** not to draw a plan or work out its figures, and to point to Survey Studio.

## After a fresh review

A fresh agent read the risky files before the PR, as every stage's are. It found real faults, all fixed here with tests:

| Found | Fixed |
| --- | --- |
| In a sheet of bearings and distances, a comma inside a cell moved every column after it ("700,004.21" as text became two cells) | A comma in any cell of such a sheet refuses the sheet and names the cell |
| Chat's hand-off took the longest unbroken run of rows, so a line that wasn't a row (a remark, a point named "BM 1") left the rows before it behind, unsaid | The table is carried from its first row to its last with every line between; rows elsewhere in the message are counted and said |
| The start screen's "from your chat" line stayed after its files were removed, and files kept from an earlier visit were replaced without a word | The line is counted from the files on the screen; kept files stay beside the carried ones and both are said |
| The data waited in storage every tab shares, for whoever opened the start screen next | It waits in the tab's own storage, marked with the person it is for, and what an earlier press left is removed first |
| A file too large or too slow to bring was dropped without a word | It is named on the start screen, and so is an empty hand-off |
| A formula with no stored value was read as an empty cell | It refuses the sheet |
| Unpacking a workbook could hold far more than the limit in memory before stopping | The packed bytes are fed 16 KB at a time and unpacking stops at the limit |
| A changed byte in a workbook could give a changed figure | Each part's CRC-32 is checked |
| Hidden columns, Excel's `_xHHHH_` escapes, a first cell starting with `#`, an empty shared string | Each read rightly or said |
| The lettering size scaled the clitch's S on the sheet but not in the DXF, and the DXF's words kept their old places at a larger size | The S keeps its size everywhere; the DXF places words from their lettered heights; its notes keep theirs |
| The chip could be pressed twice, and its hint promised more than it always did | It is busy while it works, and its hint says what it does |
| The Sinhala phrases matched one ending only, and a request typed under 600 characters of rows was missed | Every ending matches, and the end of a long message is read |
| The PDF's dash change altered an approved plan's print with no new engine version | Taken back: no PDF changes in this stage (see above) |

## What was verified

- **Unit tests, new or grown:** workbook and ZIP reader 28, SVG writer 15, export route 6, lettering size 17, rows from Chat and the hand-off 24, Chat's offer 4, the PDF's dashes 1.
- **Checks:** the full `vitest run` after the review's fixes: 669 files passed and 7 skipped; 6,481 tests passed and 20 skipped (6,458 before this stage's review fixes added theirs). `tsc --noEmit` clean. `eslint` clean on the 43 changed and new files.
- **Journeys in a real browser** against this branch's demo (`pnpm qa:journeys --only=survey,survey-data-in`): 2 journeys, 9 steps, all passed. They hold the Export step's PDF, DXF and SVG links, the SVG's size in millimetres and its download, the data from Chat arriving and being taken once, what wasn't brought being said, an empty and a stale hand-off, the workbook's sheets read as files, and an `.xls` refused.
- **Looked at in the browser,** at 800 px and 375 px, light and dark: the start screen with data from Chat and an Excel workbook together (the same point numbers at different places in the two files were reported, as they should be); the Export step; the Sheet tab's lettering choice; Professional mode's nine steps. No sideways scroll.
- **Independent readers:**
  - the SVG read back with linkedom in tests; the sample's SVG parsed by Chrome's XML reader (well formed, 98 texts, no script, no outside address), drawn by Chrome as an image at 794 by 1123 px (A4 at 96 to the inch), and opened from disk in headless Chrome, which asked for nothing but the file and loaded its font from inside it;
  - the workbook fixture was saved by real Excel (Excel 2010), not built by the reader's own tests, and the reader's CRC-32 is checked against Node's own.

### Not verified here

- **The chip in Chat, pressed for real.** The demo's Chat never sends, so no answer is there to carry it. Its rules, the data it leaves and the start screen's side each have tests, and the journey starts where the chip leaves off.
- **The lettering choice changed in the browser.** The sample project is read-only, so the choice is shown but off there. Its effect on both layouts and the DXF is held by 17 tests.
- **The detailed import's "Sheet" choice,** for the same reason. It uses the same reader and the same note as the start screen, which was walked.
- **AutoCAD or ZWCAD opening the DXF at a larger lettering size.** No CAD program is on this PC; the DXF's text heights and places are checked by reading the file back.

## Known limits

- **`.xls`, `.xlsb` and `.ods` aren't read.** They need a Save As to `.xlsx` or CSV.
- **A formula's value is as fresh as the workbook's last save.** Farbaek doesn't recalculate.
- **Chat can't take a workbook or a sketch photo for the hand-off;** both are added on the start screen.
- **An SVG export is recorded under the `pdf` kind** with `content: "svg"` in its options, because the database's list of kinds has four values. History names it "Plan (SVG)". A one-line migration could add the kind later.
- **An SVG is not the print master:** printing to scale is the PDF's job.
- **The PDF prints a match line as plain dashes** (a plan over several sheets only). The fix is one line and needs the owner's word, because it comes with a new engine version.
- **Chat's hand-off brings one table from a message.** Rows in another part of it are counted and said, not brought.
- **Lettering is one size for the whole drawing,** not per kind of word.
- **Unchanged from before:** no transformation between coordinate systems (the surveyor confirms one and the plan stays in it); the sheet's fonts have no Sinhala or Tamil glyphs; no DWG (DXF R12 opens in AutoCAD and ZWCAD); a plan is never certified by Farbaek.

## What's next

- The owner's merge, then a check on production: an Excel upload, the SVG, the lettering choice and the chip in Chat with a real account (the demo's Chat never sends).
- The owner's decision on the PDF's match line: print its whole pattern and raise the engine version (every approved plan then needs approving again), or leave it.
- `.xls` if surveyors ask for it.
