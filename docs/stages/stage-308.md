# Stage 308: a number on a line written twice, read as the copy beside its neighbour

The live walk of stage 306 found a third production read of the owner's real job where a "10" written beside 20 made the boundary's jog read 18-10-20, cutting across the house. Decision: ADR 0313.

## What was done

- `src/core/survey/sketchintel/interpret.ts`: right after the lines are matched, a number in the middle of a line is read as its copy, and the line drawn straight past it, when all of these hold:
  - it is written at its own point and again beside its neighbour on the line;
  - at its own point it alone makes the line cross another where no number is;
  - the line straight past it crosses nothing.

  The line's card says so, and the line waits for the surveyor.
- `src/core/survey/sketchintel/misread-in-line.test.ts` (new).

## Review

A fresh review found real faults, all fixed with tests:

- **The line's own question was lost:** "What is the line …?" was filed under the line's old id, so it counted as answered. Every question about the line now moves to its new id.
- **A wrong guess could hide a misread in the other line**, and let that line be confirmed with the rest. Each line it would have crossed now waits for the surveyor, and says why.
- **The lot's card said nothing:** it now names the line read past a number when the lot is built from it.
- **Dashed or curved lines, and a copy on another photo, could change a line:** they don't now.
- **Two lines could share one id:** when another line is already drawn straight there and is of the same kind, the two are one line read twice, with the evidence kept. Of another kind, the reading is left as read, and the crossing asked about.
  - On the owner's real job this is exactly the case: the sketch also draws 18-20 on its own, so the line read as 18-10-20 joins it.
- The straight leg never crosses the rest of its own line.

## Verified

- `misread-in-line.test.ts`:
  - the top line through 4, 7 and 3 is drawn 4 to 3 when the 7 is written twice, its card saying why, with no crossing asked;
  - written once, it's left as read and the crossing is asked about.
- **The owner's real job, locally, on production's three live reads:**
  - The third read gives the house 35-3-4-6-9-16-15-13-14-17-33-34, 81.98 m² (81.71 printed), without a join.
  - The first two are unchanged: the join 14 to 15 offered, 79.82 m² once joined.
- The sketch tests pass, and `tsc` is clean.

## Next

- Live, after merge: read the real job's sketch on a new plan, and check the house and the line's card.
- Stage 309: the boundaries described from the drawing.
