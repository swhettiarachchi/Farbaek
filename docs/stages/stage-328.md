# Stage 328: one line the reads drew two ways

Stages 326 and 327 went live (build 20f403921ec3). The owner's second real job was generated again on production (test project a524f60d). The decision is ADR 0331.

## The live walk

- **The lot was wrong for the first time in six reads:** 1-6-4-11 = 277.57 m², where the print has 1-5-4-2 = 249.16 m².
- **The reads disagreed in two places:**
  - One read drew the north wall MW straight from 11 to 4; two drew it through the corner at 2.
  - One read ended the east fence WF at 6 and another at 5, two shots of one post 12 cm apart.
- **Why the lot went wrong:** the lines two reads agree on didn't close round anything, because the east side was split. So the lot was taken from every line, and the shortcut made the largest outline.
- **The sheet drew both north walls, and two east fences side by side,** each lettered WF.
- **Everything else was as before:** every line's word, the electric post at 3, the numbers' sides. This read had no short line and none of stage 327's codes, so those weren't put to the test.

## What was done

All in `src/core/survey/sketchintel/interpret.ts`, for merged reads only.

- **Lines that may be the reads' other way of drawing a line:**
  - **A shortcut:** a one-read line whose numbers lie in order on a line of its word and stroke that more reads drew, skipping one number close beside it.
  - **One stroke read to two ends:** two one-read lines of one word and stroke, through the same numbers but their last, with those last numbers within 0.15 m. The one ending at a number no other line reaches is kept. When that doesn't settle it, both are drawn and it's asked.
- **The lot is looked for in three passes:** the lines the reads agree on, then every line but these, then every line.
  - These lines aren't drawn when the lot is found without them, and its outline differs from every line's only where they and the lines they're read as run. Each is said on the line it's read as, which waits for a look.
  - Otherwise they're drawn as before.
- **A second stroke drawn once along only these lines keeps them drawn.** A line set aside is never a road's side. Its note goes into a building that takes the line it's read as.
- **New functions `skippedOn` and `endsApart`** pick out the two shapes. **`SHORTCUT_BEND`** is the fifth.

## Verified

- **`src/core/survey/sketchintel/stage328.test.ts` (synthetic, 18 tests):**
  - **The shortcut:**
    - It isn't drawn, it's said on the wall through the corner, and the lot doesn't go through 11.
    - Nothing changes when the shortcut was drawn by two reads, or has a different word or stroke, or runs to a number off the line. Nothing changes when the corner line was drawn by one read, or for a single read.
    - When the lot closes only with it, it's drawn and the lot is taken with it.
  - **The fence read to two ends:**
    - It ends at the number no other line reaches, in either order of the reads.
    - With both faults, the lot is 1-2-4-5.
    - Neither end reached: both drawn, and asked.
    - Ends further apart than one mark, different words or different reads: both drawn, nothing asked.
  - **What a fresh review found** (below), each as a test.
  - **`skippedOn` and `endsApart`** on their own.
- **The job's latest production read, done again:** lot 1-5-4-2 = 249.16 m², one north wall through 2, one east fence to 5.
- **The job's twelve earlier production reads:** the same lots as before the change.
- **The first job's four production reads:** identical to before.
- **Checks:** every survey test passes (1,200), `tsc` and `eslint` are clean.

## What a fresh review found in the first version

The first version set these lines aside before the lot was looked for, with no limit on how far off the skipped numbers were. A fresh review found:

- **The closing side of an outline was dropped.** The merge gives a side that only one read drew to close an outline as a one-read line beside the run the others drew, of the same word. The first version took it for a shortcut, and the lot was lost. Now a shortcut skips one number close beside it, and is set aside only when the lot closes without it.
- **The check couldn't act.** The line set aside was put among the sources of the line it was read as. When the check didn't find that line, it left out both lines, or a line it never judged. Now a line's sources are its own.
- **The order of the reads decided** which end a fence was kept at when three shots lay within one mark. Now only lines that can't be set aside count as reaching a number.
- **A number reached by a closed line, a road, a dashed line or a line turning a corner with no number** didn't count as reached. Now every line counts.
- **A second stroke with no word along a line set aside was dropped silently.** Now these lines run no leg for a second stroke.
- **It was slow** on large drawings: a line's word was worked out again for every pair of lines. Now it's worked out once per line.

## What a second fresh review found

The second version set these lines aside whenever the lot closed without them. A second review proved five faults:

- **A smaller outline could be taken for the lot.** With the lines a lot needs set aside, any other outline could be taken: a house drawn by one read, or a thin triangle's closing side beside one. Now the lot found without them may differ from every line's only where they and the lines they're read as run.
- **Second strokes were drawn twice.** Taking these lines out of the second-stroke rule meant a stroke drawn twice was drawn twice where they stayed. Where they went, the stroke stood in for them. Now a second stroke along only these lines keeps them drawn.
- **A line set aside could still be a road's far side,** so no road was drawn and the question named a line not on the plan. Now it never is.
- **A building that took the line they're read as lost the note.** Now the building says it.
- **A question about a number written where another point is could be lost,** depending on the reads' order, when it landed on a line set aside. Now only lines still drawn answer it.

Each fault the review proved by running it has a test that fails without its fix (the road and outline tests were checked that way). The building and misplaced-number fixes need a fitted photo to test, and are fixed as the review proved them.

Left as they are:

- **A room that takes a line as its wall keeps none of that line's other notes.** That's true of every note.
- **A number written twice (stage 308) can straighten a line across one of these lines** before it's set aside. That needs a number written twice beside a line read two ways.

## Not yet verified

- **A production read:** after the merge, the second real job is read again on production.
