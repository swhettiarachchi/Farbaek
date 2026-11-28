# Stage 307: bring back an earlier version; what the live walk of stage 306 found

Stage 306 went live (build ae273efa8f9a) and was walked on production with the owner's real job split into two visits: day 1's points and the sketch, then day 2's points through "Add to this plan". Decision: ADR 0312.

## The walk

- **Day 1:**
  - 22 points and the sketch: no lot yet, 29 items to look at.
  - The sketch was said to be possibly another job's, since 13 of its 30 numbers weren't in the files.
- **Day 2, `day2.csv` through "Add to this plan":**
  - "18 points: 18 new" was shown at once.
  - One press gave "18 new points added from day2.csv. The plan is updated as version 3. From the sketch, with the new points: 16 items drawn, 0 taken off to be redrawn, each waiting for you."
  - The lot appeared at 132.70 m², the surveyor's own area, and the other-job card went by itself.
- **"See what changed since version 2":**
  - the lot added, with its corners;
  - the lines from the sketch;
  - the well at 19;
  - the 16 items waiting.
- **Found:**
  - The other-job card on day 1 didn't say the points may simply be still to come. Fixed here.
  - Separately, this third production read of the sketch read a line 18-10-20, taking the "10" written beside 20 as point 10, which is inside the land. On the ground the line crosses three walls of the house, so the room isn't found and the house is drawn from its corners (24.64 m²). The plan says so: three cards name the crossing.
  - Making the room search set aside only the leg that crosses most didn't help, because that leg runs through the room itself. The fix belongs in the reading: a number that alone makes its line cross others, and is written twice, should be read without that line.
  - That is the next accuracy stage, not changed here. The local test of all three reads is `house.local.test.ts`, which is never committed.

## What was done

- `src/app/app/survey/actions.ts`: `bringBackSurveyVersionAction`.
- `src/app/app/survey/[projectId]/page.tsx`: "Bring back version N" on each earlier version on the History step.
- `src/components/survey/add-to-plan.tsx`: "Undo this update" in the summary.
- `src/core/survey/sketchintel/findings.ts`, `src/app/app/survey/ai-actions.ts`: the other-job card and message say the points may still be to come.

## Verified

- `bring-back.test.ts`:
  - saved as the newest, as it was, on the version shown;
  - an older press, an unreadable version, one not in the history and the latest itself refused, nothing saved.
- The full suite passes. `tsc` and `eslint` are clean.

## Next

- A number that alone makes its line cross others where no number is: read without it, and asked (the house on the third live read).
- Stage 308, the boundaries described from the drawing.
