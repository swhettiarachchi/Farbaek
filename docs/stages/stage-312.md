# Stage 312: a line's numbers settled by where they're written

The owner gave a second real job from their father to reproduce: the SDR, the field sketch, the DXF point export and the printed plan. The decision is ADR 0316.

## The walk

Generated on production with the SDR and the sketch photo, as the surveyor would (test project 9db0a1af, build 5b986526692f):

- **The lot:** 9-10-6-1, 176.48 m². The printed plan's lot is 1-2-4-5, 249.16 m² from the coordinates.
- **Why:**
  - the turned 6 and 9 were read both ways at two places;
  - corner 4's number wasn't readable;
  - "WF" wasn't on the common list.
- **Right already:** the survey date, 2026-10-12, from "12/10/2026" on the sketch.

Also measured from the files:
- The DXF holds only the point export, identical to the SDR.
- No ring of surveyed points gives the printed 0.02530 ha. As on the first job, it's the deed's extent: 3.8 m² more than the lot.

## What was done

- `src/core/survey/codes.ts`: WF (Wire Fence, dashed) on the common list. Plans given the list before it still count as the common list.
- `src/core/survey/sketchintel/drawing.ts`, `src/server/ai/sketch-reader.ts`: the reader gives each line's places, and ? for a number it can't read.
- `src/core/survey/autosurvey/line-places.ts` (new):
  - `settleRead` settles each read by place: a ?, a misread number on a doubtful line, and a misread point reading;
  - `settleRivals` settles the merged reads' rival numbers;
  - `mergeSettled` keeps what was settled once per place;
  - a ? left over splits its line.
- `src/core/survey/autosurvey/sketch-merge.ts`: `rivalDoubt`, so only the merge's own rivals are settled as one reading.
- `src/server/survey/sketches.ts`, `src/app/app/survey/ai-actions.ts`: each read is settled with the surveyed points before the merge, and the record keeps `settled`.
- `src/core/survey/autosurvey/sketch.ts`: the record's `settled`.
- `src/core/survey/sketchintel/interpret.ts`, `findings.ts`: a line through a number settled there says so, asks the surveyor to look, and isn't confirmed with the quiet lines.

## Verified

- `line-places.test.ts` (synthetic):
  - a ? at a corner becomes its point;
  - it stays unread between two points at one mark, or where its point's number is written elsewhere;
  - a split keeps the run-on ends, and a closed outline opens at the ?;
  - a misread number on a doubtful line and a misread point reading are settled;
  - a sure line, a number near its own point and a number the line already passes are left as read;
  - lines without places, or with too few numbers for a fit, are left as read;
  - rivals are settled, and two numbers side by side are both kept;
  - the reads are counted;
  - the line's evidence and question appear, it is kept out of the one-press group, and a line through the same point elsewhere says nothing.
- `sketches.test.ts`: three reads with the points give the line to the corner, and `settled` with 3 reads. Without the points, nothing is drawn from the ?.
- `common-codes.test.ts`: WF draws as a fence, and the earlier list is still the common list.
- The production read of the real job, replayed locally with the places a reader would give (real data on D:, never committed), draws the surveyor's lot: 1-5-4-2, 249.16 m².
- The full suite passes. `tsc` and `eslint` are clean.

## What a fresh review found, now fixed and tested

- A number settled next to a corner word was never said, so its line could be confirmed with the quiet ones. The numbers beside it are now found past corner words (`sketchintel/beside.ts`, shared by both sides).
- Two readings of one writing were decided by reading order: the fit included them, so the first one sat at its own writing. The fit now leaves them out. Test: a 1.5 times nearer point isn't taken, in either order.
- A number read clearly at its own place, given only a rough place on a line, could be rewritten to an unwritten point nearby. It now stands when its own writing is within 300 units. Both tests fail without their fixes.
- An empty reading or a long label beside a settled number could fail the whole read. Only what the record can keep is kept.
- A line never settles two numbers to one point.
- A ? as a point reading, a symbol's number or an area's corner is dropped.
- A number two reads placed 40 to 60 units apart is said once.

## Next

- Once merged, generate the second job again on production and compare it with the printed plan.
- Then:
  - this surveyor's post boxes as concrete posts (asked once, like a line habit);
  - the station and backsight marks left unasked;
  - a line's word read two ways.
