# Stage 324: a corner's number inside or outside the lot, as the sketch writes it

Stage 323 went live (build deb65cad0dd9). The owner's second real job was generated again on production (test project 6ed03827). The decision is ADR 0327.

## The live walk

- **The lot is the surveyor's for the third read in a row:** 1-2-4-5 = 249.16 m², with the walls and fences as printed.
- **The reader gave a side for 11 numbers**, over three reads.
- **9 of 11 numbers are written on the surveyor's side:**
  - 1 and 8 on the road side;
  - 6 inside and 5 outside at the south-east corner;
  - 9 and 10 by the far fence, 11 at the top of the road line.
- **The two misses are at the crowded north-west corner:**
  - 2: every read said right, so it was drawn just outside the north wall, where it's written just inside;
  - 3 (the electric post): two reads of three said left, so it was drawn up-left, where it's written below its box.

## Measured first

- **Inside or outside the land's outline, on both real jobs' photos,** by a fresh reader that knew nothing of the answer: 19 of 19 matched a reading by eye.
- **The reader found it easier than the side word.** The hard part was telling which lines make the outline on a sketch with a house and fences inside the land.

## What was done

- **The reader** (`src/server/ai/sketch-reader.ts`, `src/core/survey/autosurvey/sketch.ts`): for each point number, inside, outside or unsure.
  - Every read's answer is kept on the reading (`within`), merged across reads (`sketch-merge.ts`).
  - A writing read as two numbers and settled to one keeps every read's answer (`line-places.ts`).
- **`src/core/survey/sketchintel/number-sides.ts`:** a point's answer, where more than half of the answers agree, an unsure counting against.
- **`src/core/survey/sheet/number-place.ts`:**
  - `interiorAt`, the inside of a lot's corner;
  - `keepWithin`, a corner's way kept inside or outside;
  - `clearOfLines`, for the DXF.
- **`landAt`:** the lots a point is on: a corner's inside, or a side's half of the turn for a corner on its neighbour's side.
- **The sheet** (`draw.ts`, `compose.ts`) and **the DXF** keep a number at a point on a lot's outline on the side the reads say, worked out on the ground once for both (`sketchGroundWay`). Other points follow the side word alone.
- **The sketch report** says inside or outside for each number.

## Verified

- **`src/core/survey/sheet/stage324.test.ts` (synthetic, 9 tests):**
  - the inside of a square corner both ways round, and of a re-entrant one;
  - the way kept, brought inside or taken outside, and a corner of two lots;
  - the DXF's way turned clear of the lot's sides;
  - every read's answer kept and merged, an all-unsure reading too;
  - more than half must agree;
  - on the sheet, a corner's number goes inside though its side word runs along the lot's side, and outside when asked;
  - with no side word agreed, inside goes in the corner's middle and outside in the widest part outside;
  - the DXF and the report follow.
- **`src/core/survey/sheet/stage324-review.test.ts` (synthetic, 8 tests):** the review's cases, each failing before its fix.
- **The sheet, DXF and report tests fail** with inside or outside switched off.
- **The live read, replayed with inside or outside as read by eye:** 2 goes back inside the lot, below the north wall; every other number stays.
- **Every saved read of both real jobs replays exactly as before stage 323,** and the live read to the surveyor's lot.
- **Checks:** `tsc` and `eslint` are clean; the full suite passes (5,951).

## What a fresh review found, now fixed and tested

- **Outside with no side word agreed wasn't kept:** the DXF wrote the number inside the lot, and the sheet could at a re-entrant corner. It now takes the middle of the widest part outside every lot.
- **A lot's corner on its neighbour's side** wasn't counted on the neighbour, so a number asked outside was written inside it.
- **An unsure stopped counting against** when it sat on a reading of its own: a reading whose every answer is unsure is now kept.
- **A lot closed by repeating its first point** had a corner with no inside.
- **The sheet and the DXF could choose different ways on an exact tie:** both now work it out on the ground.

## Not yet verified

- **A production read with the reader's own inside or outside:** after the merge, the second real job is read again on production.
- **3, the electric post's number,** still follows its side word. Which mark a number names is the hard choice there.
