# ADR 0362: The plan as an SVG, written from the same sheet as the PDF

- **Status:** accepted (stage 359, 2026-12-17)
- **Builds on:** ADR 0200 (the vector PDF at exact scale), ADR 0201 (one sheet scene for the preview, the PDF and the checks), ADR 0354 (printing a finished plan).

## Context

The owner's brief asks for an SVG export beside the PDF and the DXF. A surveyor uses one to put the plan into a report or a drawing program, or to hand a designer the sheet as vectors. The sheet already exists as a scene in millimetres that the editor draws and the PDF prints.

## Decision

- **`sheetSvg(page, meta, options)` in `src/core/survey/export/svg.ts`** writes one page of the composed scene as one SVG file. It is framework-free and deterministic: the same plan gives the same bytes.
- **The file is the paper.** Its width and height are the page's in millimetres, and its `viewBox` is the same numbers, so one unit is one millimetre and a drawing program opens it at scale.
- **Vectors and real text, never a picture:**
  - lines, paths and circles as the scene has them, with their widths and whole dash patterns in millimetres;
  - text as text, so it can be searched and edited, with `textLength` from the same measured widths the PDF is laid out with, so a word takes the room it was given even where the font differs;
  - the scene's layers as groups (`data-layer`), in paint order.
- **Print colours, the PDF's own** (`PRINT_COLORS` in `scene.ts`, now shared by both): black ink on white paper whatever look the app is in.
- **The fonts are embedded** (Geist and Geist Mono, SIL Open Font License) as `@font-face` data in the file, so it looks the same in a browser with no fonts installed. A program that ignores embedded fonts falls back to the system's sans-serif, and `textLength` keeps the words in their places.
- **Nothing in the file can run or call out:** no script, no link, no outside address, no `foreignObject`. Every typed word is escaped. A number that isn't finite stops the export instead of writing a broken file.
- **One file a page.** A sheet with a schedule overleaf, or a drawing over several sheets, gives one SVG each (`?page=N`); the Export step shows a button a page, named as the PDF names its pages.
- **Served as the PDF is:** the same checks hold it back, the file's status line ("DRAFT, version n. Not certified…" or the approval) is in its description, and it is recorded with its SHA-256 before it is sent. It is always a download, never shown inline from Farbaek's own address, and carries a content security policy that allows nothing but its own styles and fonts.
- **It is recorded as a PDF-kind export with `content: "svg"`** in its options, as the block-out plan, the lot schedule and the report already are. The database's list of export kinds has four values, and a fifth would need a migration for no gain to the surveyor: History shows it as "Plan (SVG)".
- **Seen on the way, and left as it is:** the PDF prints only the first two values of a dash pattern, so a match line's long dash, gap, short dash, gap prints there as plain dashes. The SVG and the preview draw the whole pattern. Printing it in the PDF changes how an approved plan prints, which by `version.ts` means a new engine version, and a new engine version ends every approval given so far. That is the owner's decision, so this stage changes no PDF.

## Consequences

- **The three plan exports are one drawing.** The SVG, the PDF and the preview come from the same scene, so they can't disagree about a line or a word; the DXF stays the model in ground units for CAD.
- **The audit trail's kind says `pdf` for an SVG**, with the truth in the record's options and its name. A later migration can add the kind if a report needs to count them apart.
- **An SVG is not a print master.** Printing to scale is the PDF's job (page size, no scaling, the check line); the Export step says so.
- **Sinhala and Tamil still don't print** on the sheet: the fonts have no glyphs for them (unchanged, a known limit).
- **No migration and no dependency.**
