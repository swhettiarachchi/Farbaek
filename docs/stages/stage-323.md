# Stage 323: point numbers where the sketch writes them

The owner asked for every point number on the field sketch to appear on the plan in the same arrangement as the sketch. Coordinates stay authoritative: a number is placed beside its point, and no point is moved. The decision is ADR 0326.

## Measured first

- **Two ways to learn which side of its mark a number is written on,** measured on both real jobs' photos by a fresh reader that knew nothing of the answer: 36 numbers.
- **The mark's place in pixels was the harder answer.** Which mark a number names is the hard choice, and a pixel place doesn't settle it.
- **The side in a word agreed with a reading by eye within one step of eight for 23 of 25 numbers.** Both misses came from choosing a different mark.
- **So the reader gives a side word,** and Farbaek uses a side only where the reads agree.

## What was done

- **The reader** (`src/server/ai/sketch-reader.ts`, `src/core/survey/autosurvey/sketch.ts`): each point number's side, as seen on the photo as given, or on when it can't tell.
  - Every read's answer is kept on the reading (`sides`), merged across reads (`sketch-merge.ts`).
  - A writing read as two numbers and settled to one keeps both reads' answers (`settleRivals` in `line-places.ts`).
- **`src/core/survey/sketchintel/number-sides.ts` (new):**
  - turns each side into a direction on the ground through the photo's fit (`photoFrame` in `placement.ts`);
  - only for a number written where its own point belongs;
  - only where more than half of the answers agree, an on counting against;
  - agreement is judged on the photo as the reader names the sides when they're on one photo, and on the ground across photos;
  - the result doesn't depend on the order the reads came in;
  - follows the surveyor's corrections and numbers settled by their place.
- **`src/core/survey/sheet/number-place.ts` (new):** the places for a number.
  - The lines the sheet shows from its point split the space round it.
  - The sketch's side is the part the number is written in, within a quarter turn of its way.
  - Places are numbered the same whatever the lines or the fit do (the plan's own eight, then 24 fixed ways at 15°), so a dragged number stays.
- **The sheet** (`draw.ts`, `compose.ts`, `classic.ts`), once the sketch's sides are read:
  - every lot corner is numbered, on the sketch's side where it has one;
  - each other point the sketch numbers and the plan draws is numbered (`drawSketchNumbers`);
  - on the classic layout without bearings and distances on the face, a corner's number is a label apart from its mark, so the mark keeps its place;
  - the Point numbers layer hides them;
  - a check, `NUMBERS_OFF_SKETCH_SIDE` (information), names the numbers with no clear room on the sketch's side, counted only where a sheet shows the point.
- **The DXF** writes a number on the sketch's side with its mark's code under it, as one block.
- **The sketch report** says each number's side and how many reads agree. Otherwise it says why no side was used.

## Verified

- **`src/core/survey/sketchintel/number-sides.test.ts` (synthetic, 14 tests):**
  - above on a book turned a quarter is west;
  - below right on an upright sketch is south-east;
  - a slanted, squashed sketch is followed;
  - the side most reads agree on is taken, and none when they split;
  - a read that couldn't tell counts against: above, on, on is no side;
  - on one photo, neighbouring sides agree and a quarter turn apart don't, even where the fit's stretch brings them within 60° on the ground. That test fails without the fix;
  - a writing read as 6 above and as 9 below, settled to 6, gives no side; read above twice, it does;
  - nothing comes from a misplaced number, or from a photo with no fit;
  - corrections and settled numbers are followed;
  - order makes no difference;
  - each photo turns its side through its own fit;
  - the reader's answers are kept and merged.
- **`src/core/survey/sheet/stage323.test.ts` (synthetic, 17 tests):**
  - the places between a corner's lines;
  - the same numbering whatever the lines;
  - the quarter-turn side, a narrow part's middle;
  - numbers inside a lot's corner when the sketch writes them there;
  - every corner numbered;
  - no numbers without sides unless bearings and distances are on the face;
  - the layer hides them;
  - a dragged number stays, from all 32 places, when a wall is added from its corner;
  - a mark on the classic face stays, dragged or not;
  - hidden lines number nothing and split nothing;
  - a wall's ends are numbered on their sides;
  - the DXF's number and code don't overlap;
  - the report says why a side wasn't used;
  - a corner too sharp to hold its number is said.
- **The reviewer's own failing scenarios now pass.** One can't run as written: its DXF check looks for the code where it used to be.
- **The second real job** (the latest production read, with the sides read by eye from the father's sketch):
  - 2 inside the lot below-right of its corner;
  - 1 on the road side;
  - 6 inside and 5 outside at the south-east corner;
  - 4 numbered away from the lot;
  - 8, 9, 10 and 11 at the road's and fence's points, as written.
- **The first real job:** 22 numbers at 1:500. Four have no clear room on their side, and the checks say so.
- **Every saved read of both real jobs replays unchanged.**
- **Checks:**
  - `tsc` and `eslint` are clean;
  - the survey, AI, survey component and design tests pass (1,554);
  - the full suite passes (5,934).

## What a fresh review found, now fixed and tested

- **Dragging:**
  - a number dragged from one of the sketch's places moved when a line was added through its corner, because those places were worked out from the lines and the fit;
  - a mark dragged on the classic face moved once the corner's number joined its label.
- **Agreement was judged on the ground,** where the fit's stretch changes angles: neighbouring sides could disagree, and a quarter turn apart could agree.
- **Reads that were lost or uncounted:**
  - a rival reading's side was lost when the settle kept the other number;
  - a read that couldn't tell (on) didn't count against a side.
- **In the DXF,** a number on the sketch's side could land on its mark's code.
- **The report** said the reads disagreed when the number couldn't be tied to its point.
- **A point with no line, or one,** could never be reported as off its side.
- **Also fixed:**
  - hidden lines split the space round a point;
  - a sheet that doesn't show a corner could cancel the check for it.

## Not yet verified

- **A production read with the new reader:** saved reads have no sides. After the merge, the second real job is read again on production to see the reader's own sides on the father's sketch.

## Next

- Read job 2936 again on production and compare each number's side with the sketch.
