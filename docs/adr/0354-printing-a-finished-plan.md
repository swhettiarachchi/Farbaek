# ADR 0354: Printing a finished plan: a scale bar to check it by, A1, named pages and steps said from the sheet

- **Status:** accepted (stage 352, 2026-12-02)
- **Builds on:** ADR 0200 (the vector PDF at exact scale), ADR 0203 (the classic sheet), ADR 0353 (the classic sheet's pieces dragged), ADR 0277 (drafting choices a profile carries).

## Context

The owner asked how a surveyor prints a finished plan professionally: the right paper, scale, way up, layout and notes. Printing already worked: the Sheet tab sets paper, orientation, scale and layout, and the Export step opens a vector PDF whose pages are the paper's size, asking viewers not to scale it (`/PrintScaling /None`). What was missing:

- **The classic sheet, the default, couldn't be checked on paper everywhere.** It had no scale bar, and on A4 portrait no 100 mm check line (the frame is too narrow for it), so a print fitted to the page looked right and was at the wrong scale.
- **The Export step's card read the raw setting:** "Print on auto portrait". It also said the check line was "at the top of the drawing", which isn't where the classic sheet puts it.
- **No A1** for large lands at a large scale.
- **A schedule of several pages wasn't numbered,** and a PDF viewer called the pages 1, 2, 3.
- **The classic signature block never gave the surveyor's registration**, which the panel layout always gives.

## Decision

- **A scale bar on the classic sheet,** on every paper, beside "Scale:- 1:N" and part of the scale piece, so it moves with it when dragged:
  - four parts, with 0, the half and the length in metres under it;
  - its length is a round one (1, 2 or 5 times a power of ten metres) between 15 and 80 mm, the nearest to 50 mm that fits beside the scale: 20 m (40 mm) at 1:500, 50 m (50 mm) at 1:1000. At every standard scale it's a whole number of millimetres, so a ruler reads it;
  - "Print at 100% (actual size)" under it, in small grey writing.
  - It keeps clear of the heading where the note shares its height ("BLOCK OUT PLAN" is wider than "PLAN").
  - A scale piece the surveyor dragged (ADR 0353) takes the bar with it, so the bar is laid out where the piece goes: to the right of the scale line where it fits, else to its left, else not at all (and then the Export step doesn't mention it). The drawing's words keep clear of a moved bar, as of the piece's words.
  - The panel layout keeps its own bar and caption, unchanged.
- **The composed sheet says how a ruler checks it** (`printCheck`): the bar's metres and millimetres, and whether the check line is drawn.
- **The Export step's card is said from the sheet as composed** (`printGuide` in `src/core/survey/sheet/print.ts`):
  - the paper Farbaek chose, the way up and the scale ("A4 portrait at 1:500");
  - the PDF's pages: the plan (on how many sheets), then the boundaries schedule, which goes on the back;
  - Actual size or 100%, never Fit to page;
  - the ruler's check, from what the sheet draws: the bar's length, and the check line where there is one;
  - signing the printed plan;
  - a link back to the Sheet tab to change the paper or scale.
- **A1 paper** (594 by 841 mm, a 15 mm margin), only when chosen. Automatic paper still tries A4, then A3, then A2. The assistant understands "A1" and "a one" said aloud. "A one" is everyday speech too, and "A1" a lot's name, so a paper the model suggests is kept only when the words name it as a paper: written, not after a lot's word ("lot A1"); said, at the end of the words or before what a paper is ("a one landscape"), never in "a one metre wide road". This holds for A2 to A4 as well.
- **A schedule of several pages is numbered** "Page n of N", bottom right inside the frame; one page isn't.
- **The PDF names its pages** for a viewer (PDF page labels): "Plan", or "Sheet 1", "Sheet 2" for a drawing over several sheets, then "Schedule", or "Schedule 1", "Schedule 2". Only a plan's PDF and the block-out plan's: the checks and sources report's pages aren't a plan and a schedule, so it names none.
- **The registration in the classic signature block is the surveyor's choice** (`registrationOnSheet`), absent unless chosen, under their title:
  - as typed when it names itself ("Reg. No. 1234"), else after "Registration:", as the panel layout writes it;
  - off by default because the printed plans the classic sheet was checked against don't carry it, and no recorded rule says a plan must;
  - it carries to the surveyor's next plan and their office profile, as their other drafting choices do.

## Consequences

- **A print can be checked with a ruler on every paper**, A4 portrait included, and the sheet itself says to print at actual size.
- **The Export step never says "auto"** and never points at a check line the sheet doesn't draw.
- **Existing plans print as before**, apart from the scale bar and its note on the classic sheet and the schedule's page numbers. No surveyed figure, offset or field changes. A plan whose scale piece was dragged under stage 351 still exports: its bar goes to whichever side of the scale line has room.
- **No migration.** A1 and `registrationOnSheet` live in the plan document and the profile's body, which Farbaek's own schemas check.
