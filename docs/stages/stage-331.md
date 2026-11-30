# Stage 331: a box with a dot is a boundary stone only when the sketch writes it

Stage 330 went live (build b397fe62cf4b). The owner's second real job was generated again on production (test project 68bd405a). The decision is ADR 0334.

## The live walk

- **The lot was right again:** 1-5-4-2 = 249.16 m².
- **The plain-box habit's card was on the live site,** on the post question, worded as built. It wasn't pressed: saying the habit is the surveyor's.
- **A regression from stage 329:** the plan drew boundary stones at 10, 8 and 6, where the sketch has plain small boxes, the surveyor's concrete posts.
  - The reader called them "stone", the box with a dot, with nothing written at them.
  - At 10 and 6 another read called the same box a post.
  - Only 2, with BS written, was right.
- **Also this read:** no word along the west side, so it isn't lettered WF as on the print.

## What was done

- **`src/core/survey/sketchintel/classify.ts`:** a stone is named only by its writing (a code, or words for a boundary stone). With nothing written, the surveyor's plain-box habit names it.
- **`src/core/survey/sketchintel/interpret.ts`:**
  - a code written beside its number names it;
  - a post read at that point or one shot from it decides;
  - a habit-drawn one waits for a look;
  - otherwise it's asked, offering the habit, using the list's own code for a boundary stone, and letting the survey's own mark stand.
- **`src/core/survey/sketchintel/apply.ts`:** saying or forgetting the habit covers these boxes too.
- **`src/core/survey/autosurvey/sketch-merge.ts`:** the reads' merge keeps a symbol's writing whichever read comes first.

## Verified

- **Tests** (`stage329.test.ts` and `stage330.test.ts`, 53 between them):
  - a stone with BS written is BS;
  - one with nothing written is asked about, with the habit offered, or drawn CP by the habit, waiting;
  - a post at the point or one shot away decides;
  - EP written beside its number draws EP, once;
  - the Department's list, which has no boundary stone, says so;
  - a survey-coded point keeps its code;
  - different codes beside the number are said, and so is writing that names nothing;
  - the merge keeps BS in either order.
- **The production read that went wrong (live-15), done again:** BS at 2 and EP at 3. With the habit as CP: also CP at 10, 8 and 5.
- **The job's other saved reads:** the same symbols and lot as before, with and without the habit.
- **The first job's reads:** identical.
- **Checks:** survey, server AI and design tests pass (1,701); `tsc` and `eslint` are clean.

## What a fresh review found

Eight points, each fixed and tested:

- **A box only one read saw a dot in (8) had no route to the surveyor's concrete post.** Its card now offers the habit, and the habit names it.
- **Any writing at a stone that wasn't a code (a "5", "post") still drew BS by its shape.** Now only a code or words for a boundary stone do.
- **The reads' merge kept the first read's symbol, so the order decided whether BS was read.**
- **A plain post and a stone at one point, with EP beside the number, drew EP twice.**
- **The advice named BS on a list with no boundary stone.**
- **The question was asked where the survey's own code already settles the point.**
- **The post decided only at the exact same number,** not at the other shot 0.12 m away.
- **Different codes written beside the number weren't said.**

## Not yet verified

- **A production read after the merge.**
- **The boundary stones already drawn at 10, 8 and 6 on test project 68bd405a** stay there until that plan is read again.
