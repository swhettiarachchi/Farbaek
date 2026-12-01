# ADR 0345: The other shot of a post, read by most reads

- **Status:** accepted (stage 343, 2026-12-01)
- **Builds on:** ADR 0323 (a line left out for the other shot of the same post), ADR 0265 (the lot from lines two reads agree on), ADR 0344 (a line carried on to the point it reaches).

## Context

Plan 2936 was read on production after stage 342 (build 271e6467043e). The far side was carried to 7 on the second check's word. But the south-east corner went wrong:

- **The post there is shot twice,** 5 and 6, 0.12 m apart.
- **The reads disagreed:** two drew the east fence from 4 to 6, one from 4 to 5.
- **The lot was drawn round 6:** 4-6-1-2, 248.33 m². The surveyor's print has 5-1-2-4, 249.16 m².
- **Both checks agreed with the print:** each found 4 to 5 drawn, and neither found 4 to 6 or that lot.

The second reading has a rule for this (ADR 0323): a line whose twin ends at the other shot of the same post, and which the check finds instead, is left out. It found 4 to 6. But left out, the lines two reads agree on no longer closed: 4 to 5 was drawn by one read. So the lot fell back to every line. The largest outline then ran round the north wall's outer stroke, which one read drew from 11, the neighbour's point past corner 2. The lot became 1-5-4-11, 278.39 m². The rule's guard (the lot may only move to the post's other shot) refused that, rightly. So 4 to 6 stayed, and the lot stayed wrong.

The picture of the plan over the sketch also drew the far side bent at 9. The sketch draws 10, 9 and 7 as one straight stroke. No number is written at 7, so the picture put 7 where the fit of the other numbers puts it, about 70 pixels off the stroke.

## Decision

- **A line left out for the other shot of a post names the line the check finds instead** (`leftOut[].instead`, kept with the reading).
  - The reads that drew the left-out line count for that line: its reads are at least theirs.
  - The reads agree on the stroke; they differ only on which shot of the post it ends at, and the check looked there.
  - Only lines both read by count, and never a line that's itself left out.
  - A line left out because it was read once with doubt names none, and counts for nothing.
- **Both lines say so.** The line left out says the check finds the other one drawn instead. The line its reads count for says whose reads count for it, and waits for the surveyor. Putting the left-out line back undoes both.
- **The guard stays.** The lot may still only move to the post's other shot.
- **A point a line was carried to is drawn on the photo where the sketch's stroke carries on to.**
  - It's placed straight on from where the stroke's last two numbers are placed, as far past the end as the ground's distances say.
  - The check is asked about it there too, and the close-ups are cut there.
  - What a check saw at a point is shown in the picture only where the check looked for it, within 40 pixels.
  - A picture's place only: nothing on the plan comes from a photo.

## Consequences

- **Plan 2936, the live-19 record run locally:**
  - 4 to 6 is left out, and the lot is 1-5-4-2, 249.16 m², the print's;
  - the far side is still carried to 7;
  - in the picture, 7 sits on the stroke beside its box, and 10, 9 and 7 run straight.
- **The first real job draws exactly as before,** run by run.
- **Live-18 draws as before.**

## Verified

- `sketchintel/stage343.test.ts`, 4 cases:
  - the lot drawn round the post the check finds, said on both lines and put back in one press;
  - reads counted only from a line named and still drawn, and the record's checks;
  - a carried point placed on its stroke, and the check asked there;
  - a check's verdict shown only where it looked.
- Survey, server, app survey and design tests pass. `tsc` and `eslint` are clean.

## Not yet verified

- A production read after the merge.
