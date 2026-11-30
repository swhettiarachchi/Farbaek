# Stage 329: the surveyor's answers

The owner's father answered stage 327's questions (2026-11-30). The decision is ADR 0332.

## His answers

- **IR:** his iron stake is the Department's iron rod.
- **BS:** the box labelled BS beside corner 2 on the second job's sketch is a boundary stone.
- **Line styles:** U, B, BFDn, WLF, LF, MDn and EDn are drawn solid.
- **Short forms:** the ones on the sketch weren't appearing on the generated plan. CTP, Hb, CL, OCP, GS and LMM stay unknown.
- **Sinhala codes:** sometimes written on sketches.

## What the second job showed

- **The sketch writes BS, EP, MW and WF.** The plan drew EP, MW and WF, but not BS.
- **BS wasn't a code.** And the sheet letters a lot's corner only with its code from the instrument, never with a mark the sketch puts there.
- **His print draws the wire fences solid,** and writes CP at each post the sketch draws as a plain box.

## What was done

- **`src/core/survey/codes.ts`:** his lines solid, WF too; BS Boundary Stone as a mark; the IR note; the list as it was before still counts as the unchecked common list.
- **`src/core/survey/sinhala-codes.ts`:** the Department's Sinhala codes from annex 10 pages 27 to 31, checked against the printed pages, each matched whole to the plan's code of the same meaning and kind.
- **`src/core/survey/sketchintel/classify.ts`:** Sinhala codes along lines, in a building's box and on symbols; one the list lacks is said and drawn as its kind.
- **`src/core/survey/sketchintel/interpret.ts`:**
  - A Sinhala mark written beside a number counts as a code.
  - When a symbol's label and the code written beside its number name different marks, the writing is drawn and the label is asked about.
  - A mark's code counts as a number's only when it's at least twice as near that number as any other. If not, it's asked about. Without this, live-8 and live-9 drew BS at 11.
- **`src/core/survey/sheet/draw.ts` (`cornerCode`), `compose.ts`, `src/core/survey/export/dxf.ts`:** a lot's corner is lettered with a mark the sketch gives it, and the Reference lists it.
- **`src/core/survey/codehints.ts`:** one suggestion per meaning and kind.
- **`src/core/survey/sketchintel/drawing.ts`:** the reader keeps Sinhala letters.
- **The abbreviations reference and `docs/survey/STANDARDS_RESEARCH.md`** (S18a, D7, D8) hold his answers.

## Verified

- **`src/core/survey/sketchintel/stage329.test.ts`** (synthetic):
  - his styles, and the net fence still dashed;
  - BS and IR;
  - Sinhala matching, whole and by meaning: Dn to EDn, never යක to his IR or තා to his T;
  - Sinhala on lines, boxes and symbols;
  - one the list lacks;
  - a Sinhala mark beside a number;
  - the BS box drawn as a boundary stone;
  - a corner's mark on the sheet, in the Reference and in the DXF.
- **Changed tests, each for this decision:**
  - `stage325.test.ts`: the writing now wins over a symbol's label naming another mark, and asks.
  - `texts.test.ts`: a mark at a corner is lettered.
  - `stage326.test.ts`: uses the dashed net fence, since a solid stroke along the boundary is drawn as the boundary.
  - `common-codes.test.ts`: the older lists, with their styles.
- **The second job's production read live-12, drawn again:** BS at corner 2, EP at 3, wire fences solid; lot 249.16 as before.
- **Its other reads:** EP at 3 on every one, and BS asked about where the read put the box elsewhere or read none.
- **Every production read's lot is as before.** The first job's four reads are identical.
- **Checks:** survey tests (1,263) and design tests pass; `tsc` and `eslint` are clean.

## What a fresh review found

Seven faults, each fixed and tested in `stage329.test.ts`:

- **A temporary building in Sinhala (තා) was drawn as the list's only building, P.** Now it's drawn without a code and asked about.
- **The account of the sketch's readings said a Sinhala code the plan drew was "not used",** because it compared the writing with the English code. Now a Sinhala code counts as its plan code.
- **A Sinhala line code the list lacks, of a kind Farbaek doesn't draw (ජ, a channel), was drawn sure and never asked about.** Now it's asked, as any unknown word is.
- **The "clearly beside one number" rule counted numbers out of reach.** It refused EP 41 from 2 when the next number was 64 away. Now it counts only numbers within reach.
- **It asked about a symbol's name** ("Well") written between two numbers, though symbols are drawn where the sketch draws them. Now it asks only about marks.
- **The question about a symbol's label came before the check for the point's own surveyed code,** so it said EP was drawn where the survey's CP stood. Now it's asked only when the mark is drawn.
- **The corner-code check (QC) still looked at the instrument's code,** where the sheet letters the sketch's mark. Now both use one rule, which also keeps a numbered own mark (St1) ahead of a given one.

Also from the review:
- Sinhala text is normalised where labels are compared.
- The point editor says a corner's given mark is written beside it.

Left as they are:
- **A plan saved in the first document format rebuilds its code list from the current common list** each time it's read, so its fences turn solid. Saved plans in the current format keep their own list.
- **A single Sinhala letter written alone as a code (ල, ක) is read as that code.**

## Not yet verified

- **A production read after the merge.** A read with Sinhala codes needs a sketch that has them.

## Questions for the surveyor

- **A plain box at a point:** is it always a concrete post? His print writes CP at each one.
- **Corner 2 on the second job's print:** it reads EP and St. Is the boundary stone printed as St, or left off?
