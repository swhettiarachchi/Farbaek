# Stage 352: printing finished

The owner's first request (2026-12-02) asked how a surveyor prints a finished plan professionally: paper, scale, way up, layout and notes. Printing worked, but the classic sheet couldn't be checked with a ruler on A4 portrait, the Export step said "Print on auto portrait", there was no A1, and the schedule's pages weren't numbered. The decision is ADR 0354.

## What was done

- **The classic sheet's scale bar** (`classic.ts`):
  - beside "Scale:- 1:N" on every paper, four parts with 0, the half and the length under it, part of the scale piece so it moves with it;
  - a round length nearest 50 mm that fits (`barMetres`): 20 m is 40 mm at 1:500, a whole number of millimetres at every standard scale;
  - "Print at 100% (actual size)" under it, clear of "BLOCK OUT PLAN" on a block-out plan;
  - where a dragged scale piece (stage 351) leaves no room on the right, to the scale line's left, so the plan still exports; the drawing's words keep off a moved bar.
- **How a ruler checks the print** (`printCheck` on the composed sheet), for both layouts.
- **The Export step's card** (`print.ts`, `page.tsx`):
  - "This plan is laid out on A4 portrait at 1:500", from the sheet as composed, never the raw setting;
  - the pages the PDF has, Actual size or 100% never Fit to page, the ruler's check from what the sheet draws, signing the print;
  - a link to change the paper or scale.
- **A1 paper,** only when chosen, with a 15 mm margin. On the Sheet tab, the office profile and to the assistant ("print on A1", "a one"). A paper the model suggests is kept only when the words name it as a paper, never "a one metre wide road" or "lot A1".
- **The schedule's pages** numbered "Page n of N" when there are several.
- **The PDF's page names** (`pdf.ts`): "Plan" or "Sheet 1", then "Schedule", for a plan's PDF and the block-out plan's, never the checks report's.
- **The survey docs** (sheet specification, data model, CAD engine) list A1 and the registration choice.
- **The registration in the classic signature block,** when the surveyor chooses it on the Sheet tab. It carries to their next plan and their office profile, and the version comparison names it.

## Verified

- **A fresh review** of the change found three real faults, each now fixed with a test that fails without the fix:
  - on a block-out plan, "Print at 100%" was printed over "BLOCK OUT PLAN" wherever the title block wasn't spread;
  - a scale piece dragged right under stage 351 took the bar off the sheet, which blocked the export;
  - the checks and sources report's PDF called its pages "Plan" and "Schedule".
  - It also found that a model's paper change was accepted on "a one metre wide road" or "rename lot A1" (and on "a two" before this stage), now refused, and that the drawing's words didn't keep off a moved bar.
- **`stage352.test.ts` (20 tests):**
  - the bar's length at every standard scale and within the room it has;
  - the bar's four parts, its figures, the note, and its length matching `printCheck`;
  - none of the scale line's words overlapping another word of the sheet, inside the frame, on A4, A3, A2 and A1, both ways up;
  - the bar moving with the scale piece, staying inside the frame as far as the scale line can be dragged either way, on four papers, and the drawing's words keeping off it once moved;
  - the print note clear of "BLOCK OUT PLAN", on the block-out plan's own sheet and on every paper and way up at 1:100, 1:200 and 1:250;
  - a model's paper change kept for "print it on a one", "make it a three please" and "use A2 paper", dropped for "a one metre wide access road", "a one way arrow", "a one perch reservation", "rename lot A1 to B1", "move lot A2 up" and "a two storey house";
  - the check line never on A4 portrait;
  - A1's size and margin, never chosen automatically, and the assistant's "A1" and "a one";
  - the schedule's page numbers, one page unnumbered;
  - the PDF's page names;
  - the card's words, from the chosen paper, with and without a check line or a scale;
  - the registration off by default, under the title when chosen with the date still last, and as typed when it names itself.
- **`pdf.test.ts`:** a plan's PDF catalog names its pages ("Plan", "Schedule"), and any other PDF names none. The objects were read back: `/PageLabels` in the catalog, `/Nums [0 << /P (Plan) >> 1 << /P (Schedule) >>]`.
- **`plan.test.ts`:** the north arrow test finds the arrow by name, since the scale bar is a title-block line on the right too.
- **Pictures** of the sample sheet on A4 both ways up, A3 landscape and A1, and with the registration, from a local harness (not committed): the bar, its figures and the note read clearly and clear the check line and "PLAN".
- **In the browser** (a local dev server with the demo workspace): the card on the Sample's Export step at 1280 and 375 px, light and dark, no sideways scroll; the Sheet tab's A1 and registration choices; the PDF route serving the file with its page names.
- Survey core, components, server, app and design tests (2,048 passed; the only two failures are local-only harnesses that are never committed), `tsc` with 4 GB, `eslint` on every changed file.

## Checked on production

On build 446b7211ce16 (the merge of this stage):

- **The Export step's card** says the sheet as composed (its paper, which way up and its scale), Actual size and never Fit to page, and the ruler's check.
- **The sample plan's PDF** (`/survey/sample-plan.pdf`): its pages are named Plan and Schedule, it asks viewers not to scale it (`/PrintScaling /None`), and the scale bar's four parts, measured from the file's drawing, run exactly 40.000 mm: 20 m at 1:500.
- **The checks and sources report's PDF** names no pages.
- **A test copy's PDF was refused** (409) because its lot's area is doubted: the export guard working, not a fault.

## Not verified yet

- A print on paper at Actual size, the bar measured with a ruler. That needs a printer, so it's the owner's.

## After the production check: "in Plan No." as the print words it

The printed plan read on production says "of lot … in Plan No. …" where the title sentence wrote "depicted in Plan No.". The owner chose to match the print (ADR 0355):

- **The title sentence writes "in Plan No."** ("in my Plan No." for the surveyor's own), and the block-out plan's own clause the same way.
- **"depicted in" is a drafting choice** on the Title tab, under the earlier plan's fields, stored only when on, carried to the next plan and an office profile and learned like the others.
- **The Title tab's field is "Earlier plan No."**, as the in-place editor and the review call it.
- **Checked:** the sentence both ways in `titleSentence` and on the composed sheet, the block-out clause both ways, the setting stored only when on, a profile carrying it; each new test seen to fail with the wording forced either way. The survey tests touched (159), `tsc` with 4 GB, `eslint`.
- **On production** (build c9f095f937c1): the test copy's title sentence and its drawn sheet say "in Plan No.", as the print does.
- **The Title tab's choice on production** (build 85222f8b0282): shown under the earlier plan's number on the test copy, off by default; turned on, the drawn sheet said "depicted in Plan No.", and turned off again it said "in Plan No."; both steps undone, nothing saved.

## Next

- What the production checks found in stage 350's review (a false "replaces the plan's road" line, the buttons' names), fixed on `fix/stage-352-production-check`; see stage 350's notes.
