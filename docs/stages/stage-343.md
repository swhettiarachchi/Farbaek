# Stage 343: the other shot of a post, read by most reads, and a carried point on its stroke

Plan 2936 was read on production after stage 342 (build 271e6467043e, project "yagoda3 live-19 stage 342"). The owner said to fix what it showed, and pointed out that the far side is one straight line on the sketch. The decision is ADR 0345.

## The live run

- **Generate Plan sends Claude's check only.** The far side was read 10 to 9, running on, and Claude's check didn't see the line to 7, so nothing was carried. That's as designed.
- **Read again on the Draft step with the OpenAI check:** GPT-6.1 Terra found 9 to 7.
  - The far side was carried and drawn 10, 9 and 7.
  - It's said and asked: "Farbaek carried the line 10, 9 and 7 ("WF") on from 9 to 7…".
  - The second check's request for 9 to 7 went.
- **The same read drew the lot round 6, not 5:** 4-6-1-2, 248.33 m², against his 249.16 m². Two reads drew the east fence to 6 and one to 5, and both checks found 4 to 5.
- **The picture drew the far side bent at 9,** with 7 about 70 pixels off the stroke.

## What was done

- **A line left out for the other shot of a post names the line the check finds instead,** and its reads count for that line. The lot then closes round the post the check finds, from lines the reads agree on, and the guard of stage 319 lets it.
- **Both lines say so,** and the read's message no longer says every left-out line was read once with doubt.
- **A point a line was carried to is drawn on the photo straight on along the stroke** (`carriedOnPhoto`).
  - The same place is used for the picture, the check's places and the close-ups.
  - A check's verdict on a point is shown only where it looked.

## After review

A fresh review found four faults, each now a test:

- **The picture hid a doubt the findings still raised,** at a point drawn at its settled place. A check's verdict is now compared with where the check is asked to look today (`checkPlaces`), not with where the point is drawn.
- **Counted reads outlived a correction.** Whether a left-out line's twin is still its twin is worked out again from the lines as corrected (`other-shot.ts`). Its reads count only while the twin is the same stroke ending at the other shot, 0.15 m or less away, and was drawn by fewer reads.
- **A line left out once, with doubt, named a twin,** and the message said its reads counted where nothing was counted. Only a line read more than once names one, and the message says only what's true.
- **The message named the twin by its numbers as read.** It now uses the numbers as corrected.

## Verified

- `sketchintel/stage343.test.ts`, 6 cases. Survey, server, app survey and design tests pass (3,126). `tsc` and `eslint` are clean.
- **Plan 2936, the live-19 record run locally:**
  - 4-6 left out, lot 1-5-4-2, 249.16 m², the print's;
  - far side 10-9-7;
  - 7 on the stroke at (100, 785), beside its box.
- **Live-18** draws as before.
- **The first real job:** every run draws exactly as before.

## Not yet verified

- A production read after the merge.

## Open

- **Generate Plan never offers the second check;** only a read from the Draft step does. Without it, the far side stops at 9.
- **The habit for a plain box (CP)** isn't carried to a new project.
- **BS beside corner 2** is still for the surveyor.
