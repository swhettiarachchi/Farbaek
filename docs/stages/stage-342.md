# Stage 342: a line carried on to the point it reaches

On plan 2936's live run, the road's far side was drawn from 10 to 9 only. The surveyor's print draws it to 7, where the sketch has a post's box with no number. Only the second check, by OpenAI's model, saw the line from 9 to 7. The owner said to fix it. The decision is ADR 0344.

## What was done

- **`sketchintel/carry.ts`:**
  - the next surveyed point straight on past a line's end (`straightOn`);
  - the lines to carry, each with what it rests on (`linesToCarry`);
  - the drawing with them carried (`carriedDrawing`).
- **The sketch's record keeps `carried`:** the line, its end, the two numbers, and whether a check or a mark saw it.
- **The engine draws a carried line** to its point, says why on the line, and asks the surveyor to confirm it.
- **After both checks,** the read carries what it can (`withCarriedLines`) and redraws the plan. It says how many lines it carried.

A line is carried only when the reads drew it running on, the point lies straight on from its end (within 0.25 m) with nothing else drawn there, and a check finds the line drawn there or a post or stone is drawn at the point.

## After review

A fresh review found six faults, each now a test:

- **A boundary line cut back at our corner** by the neighbour rule was still carried, and said so. It's now carried only while the plan still draws it running on.
- **A short last stroke** let "straight on" reach a point well to the side. The point is now measured off the stroke carried on, and a stroke under a metre gives no direction.
- **A corner with no number before the end** set the direction from the wrong number. Such a stroke isn't carried.
- **A check's wall carried a fence,** and its finding then went unsaid. A check's line counts only with no word, or one of the line's kind.
- **A check's line round a corner** counted as a straight leg.
- **A carry outlived what it rested on.**
  - A correction or a joined stroke that makes another line reach the point undoes it.
  - Which model saw it is kept with it, said in the past tense, so a later check doesn't change who saw it.

## Verified

- `sketchintel/stage342.test.ts`, 6 cases.
- Survey, server, app survey and design tests pass (3,119). `tsc` and `eslint` are clean.
- **Plan 2936,** the live record run locally: the far side is 10, 9 and 7. The question about 9 to 7 goes, and one says why the line was carried. Nothing else is carried.
- **The first real job:** every run draws exactly as before, and nothing is carried.

## Not yet verified

- A production read after the merge.

## Open

- **Without the second check,** the far side still stops at 9 unless Claude's check sees the line or the box is put at 7 by where it's drawn.
- **The habit for a plain box (CP)** isn't carried to a new project.
- **BS beside corner 2** is still for the surveyor: his print has St there and no BS.
