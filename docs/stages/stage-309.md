# Stage 309: the second reading keeps the lot; no correction into a number written elsewhere

Stage 308 went live (build 91e7fbc0cf16) and was walked on production by generating the owner's real job again from its SDR file and sketch (test project 26b1d2b4). Decision: ADR 0314.

## The walk

- **What the fourth production read gave:**
  - The lot came out at 173.36 m², against the surveyor's 132.70 m². Its outline ran through 21-19-18 and 5-23, both read once.
  - The house came out as three numbered corners, 15.08 m².
- **What the independent check said:** neither line is drawn. It also rejected 21-20-18, reading that number as 10. Leaving out all three would have left no lot, so the second reading left out nothing.
- **A wrong automatic correction:** Farbaek had changed a "14" to 17 by itself. Both are written on the sketch, close together. The change took the house's wall 14-17 off.

## What was done

- `src/core/survey/sketchintel/second-reading.ts`:
  - two lines between the same numbers are two readings of one stroke, and at most one is left out (`byDoubt`, the one-of-each rule);
  - when leaving all out would lose a lot, each is left out alone and kept out only while the lots stay.
- `src/core/survey/sketchintel/correct.ts`: no automatic correction into a number written elsewhere on the photo.

## Review

A fresh review found two real faults in the first version, both fixed with tests:

- **Half a line left out:** grouping by the sketch line's own numbers could leave out half of one drawn line. For example 5-2 and 2-5, the same line read twice, would have had only one left out, while the plan still drew it and said it had redrawn without it. The lines one drawn line was made from now go out together.
- **A guess by drawing order:** when no number told the two readings of a stroke apart, the one listed first was left out, and a wrong lot could be accepted. Now the one left out is the reading whose number is written at the other's point; otherwise neither is.
  - On the owner's fourth read both 19 and 20 are flagged by the fit. Only the "19" is written at 20's place; the stray "20" is at 31's.
- **Smaller:**
  - The test didn't really exercise the placement, so it was rescaled and given swapped-order and no-evidence cases.
  - Numbers are compared as matched points, so corrections and "18." are handled.
  - A correction's target is counted with the corrections already made.

## Verified

- `second-reading.test.ts`:
  - one reading of a stroke is left out, the one through the misplaced number, and the lot kept;
  - each line is tried alone when the rest would still lose the lot.
- `correct.test.ts`:
  - no correction of 14 into a 17 written on the same photo;
  - still made when the 17 is only on another photo.
- **The owner's real job, locally, on all four live reads** (`real-runs.local.test.ts`, never committed, data on D:):
  - the fourth read now gives the lot at 132.70 m² and the house offered at 81.78 m²;
  - the earlier reads are unchanged.
- The sketch tests pass.

## Next

- Live after merge: generate the job again, and check the lot and house.
- The boundaries described from the drawing (the neighbours' names on the sketch).
