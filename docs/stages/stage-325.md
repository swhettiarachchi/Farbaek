# Stage 325: a wall's word and a fence's word along one side, and a mark's code written beside its number

Stage 324 went live (build c85db17fdbc0). The owner's second real job was generated again on production (test project 4cafa69f). The decision is ADR 0328.

## The live walk

- **The lot is the surveyor's for the fourth read in a row:** 1-2-4-5 = 249.16 m².
- **2 is written inside the lot, below-right of its corner, as the surveyor wrote it.** 1, 4, 5, 6, 9, 10 and 11 are on his side too.
- **Two differences from the printed plan:**
  - the south side was drawn WF where the print has MW;
  - the electric post at 3 wasn't drawn, so 3 wasn't numbered.

## What the sketch says, looked at closely

- **South side:** WF is written in its middle, the right way up; MW is written near its east end, beside a short double stroke.
- **The reads gave the side** WF on three saved reads, MW on five and both words on one. The MW near the end was read MW on every read that gave it.
- **The post by corner 2:** EP is written beside 3, and one note read "EP3". The reads named the post's symbol BS, after the box labelled BS beside it (whether BS there is a boundary stone or the backsight is the surveyor's to say: corrected in stage 327).

## What was done

- **`src/core/survey/sketchintel/interpret.ts`:**
  - `wallAndFence`: a wall's word and a fence's word written along one side, at two places, draw the side as the wall, waiting for a look;
    - only the line's own words;
    - never one writing read two ways, marked or not;
    - only a line at least two reads drew.
  - A mark's code written beside a number (`besides`, decided by the surveyed point over every photo) names a post whose own label names no code, and draws a mark when no symbol was read at the point. It never overrides the survey's own mark code, a well or a gate.
- **`account.ts`:** a code written beside a number is accounted as the mark the plan draws there.

## Verified

- **`src/core/survey/sketchintel/stage325.test.ts` (synthetic, 10 tests):**
  - the side drawn as the wall whichever word the reads gave, and said;
  - a contested writing at both ends of a side changes nothing;
  - a line one read drew, a side with one kind of word, and a neighbour's word at a shared corner change nothing;
  - applied once: the plan draws the side as the wall only;
  - EP beside a post read as BS names it, and "EP5" does too;
  - EP beside a number with no symbol draws the mark;
  - nothing is taken:
    - when nearer another number;
    - when farther than 60;
    - when written with another number;
    - when two codes are written beside it;
    - when it's a line's code;
  - never over the survey's own mark code; a post's own code stands;
  - a codeless post where another symbol names the point's code adds nothing and asks nothing;
  - the card names the fence's word written, and the account says the code beside a number is the mark drawn.
- **`stage325-review.test.ts` and `stage325-review-dsr.test.ts` (synthetic, 12 tests):** the review's cases, each failing before its fix.
- **Each rule and each guard is needed:** switching any one off fails a test.
- **Every saved read of both real jobs, replayed:**
  - the second job's south side is MW on every read, as printed: reads 2, 7 and 11 change from WF;
  - its electric post at 3 is drawn on every read, and with it 3's number;
  - no other line of either job changes.
- **Checks:** `tsc` and `eslint` are clean; the full suite passes (5,974).

## What a fresh review found, now fixed and tested

- **Symbols renamed:** a code beside a number renamed any symbol there, a well or a gate too. Now only a code the symbol could be.
- **A symbol's own label counted again:** read again as writing, it became a second mark at the nearest number.
- **MW along a wall became a mark:** on the Survey Department's list MW is also a mark, so MW written along a wall became a mark at its corner.
- **Doubtful writing decided marks:** writing in doubt between two readings, and a number read two ways, chose the mark.
- **Photos judged apart:** a post on one photo and its code on another were judged separately, and different codes on two photos were taken silently.
- **One line taken as one side:** a line round two sides, with a fence's word on one and a wall's on the other, counted as one side.
- **A leading zero lost its mark:** a point numbered with a leading zero got no mark.
- **Wrong wording:** the card named the line's word, not the fence's word written, and the account said a code beside a number wasn't used.
- **Also fixed:** a post with no code at a point another symbol names (EP at 3) asked "nothing is drawn at the point" while EP was drawn.

## Not yet verified

- **A production read:** after the merge, the second real job is read again on production.
