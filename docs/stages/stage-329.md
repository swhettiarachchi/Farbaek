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
- **The second job's production read live-12, drawn again:** a dot for the boundary stone at corner 2, EP at 3, wire fences solid; lot 249.16 as before.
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

## The road's far side, broken at 9

The owner circled point 9 on the redrawn second job: the road's far side looked broken there, where his father's plan draws one straight line.

- **Why:** the reads drew it as two lines, 10 to 9 carrying on past 9, and 9 to 7. The plan drew a 5 mm stub past 9 beside the line 9 to 7, so two strokes showed side by side. 9 itself lies 0.12 m off the straight line from 10 to 7, which is 0.24 mm at 1:500, too small to see.
- **Fix (`continuedAt` in `src/core/survey/sheet/draw.ts`, used by the sheet and the DXF):** a line doesn't carry on past an end where another line the plan draws goes on from it within 20° of straight. That line is the continuation. Where the next line turns away, the stub stays.
- **Also:** the boundary stone's dot is drawn over every other mark, so the electric post's circle at 3, beside corner 2, no longer hides it.
- **Verified:** three tests (no stub where the line goes on straight; the stub kept where it turns; the DXF the same), each failing without the rule. live-12 redrawn: one line through 9, and the dot at corner 2.

## Not yet verified

- **A production read after the merge.** A read with Sinhala codes needs a sketch that has them.

## His second answers, and what they changed

- **A plain small box on his sketch is a concrete post.** That's his own convenience: the standard is a dot with CP beside it.
- **A boundary stone:**
  - field notes draw it as a small box with a dot inside;
  - the printed plan draws a dot alone;
  - a wooden peg is printed as St.
- **The first version of this stage lettered BS at corner 2 and listed it in the Reference, which his plans don't do.** Now:
  - **BS is a dot alone:** a code entry can say so (`dot`, in `codes.ts`), and BS isn't in the Reference.
  - **The sheet** fills the corner's circle with a dot. The DXF writes a filled donut and no code.
  - **The code list** shows a box for it on every mark: "Drawn as a dot alone, with no code beside it".
  - **The sketch reader has a "stone" symbol** for the box with a dot inside, read as the list's boundary stone.
  - **Other marks keep their look,** a small open circle with the code beside it. Whether they're dots too, as the standard concrete post is, is asked.
- **Not done here:** his plain box as a concrete post. That's his habit, not the standard, so it will be a sketch habit he says on a card. The card exists only for lines today.
- **Verified:**
  - `stage329.test.ts` (now 25 tests):
    - the BS entry, and a corner's EP lettered and listed;
    - CP still an open circle with its code;
    - BS as a dot alone at a corner and off the lot, with nothing in the Reference and a donut in the DXF;
    - a numbered BS1 at a corner, the same;
    - a dot alone only for a mark, and a version comparison that sees it change;
    - the stone symbol read as BS, never as the Department's sunk-stone station;
    - no question when one read saw a stone and another a post in one box.
  - live-12 redrawn: a dot at corner 2, EP at 3.
  - The first job is identical.
  - **Not looked at in a browser:** the code list's new box. Checked by `tsc`, `eslint` and the design tests only.
- **A third fresh review found nine points, fixed:**
  - a numbered boundary stone (BS1) got no dot;
  - on the Department's list, a stone was read as its station on a sunk stone;
  - the dot was a choice nobody could see or change, and stayed on a code changed off a mark;
  - the point editor said a corner's mark is written beside it;
  - the DXF dot was an open circle;
  - reads disagreeing on post or stone at one box asked a stray question;
  - the reader's prompt didn't name the stone;
  - a version comparison didn't see the dot change;
  - every mark had been made a filled dot, which his answer didn't say. That's taken back, and asked instead.
