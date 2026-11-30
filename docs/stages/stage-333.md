# Stage 333: clitches read from the field sketch

The owner asked for the clitch feature to use AI, so plans come out right with less placing by hand. The decision is ADR 0336.

## What was done

- **`src/server/ai/sketch-reader.ts`, `sketchintel/drawing.ts`:** the reader gives each clitch it sees:
  - its line's two numbers;
  - half, full or unsure;
  - a half's side, inside or outside the land being surveyed;
  - where along the line, in words.
- **Keeping the reads:**
  - every read's clitches are kept apart when reads are merged (`autosurvey/sketch-merge.ts`);
  - the surveyor's corrections of numbers reach them (`corrected.ts`).
- **`sketchintel/clitch-reads.ts`:**
  - one card a line, holding the approval;
  - offering exactly what the reads saw, most first, nothing chosen;
  - said with nothing to press when it can't go on.
- **Pressing the card:**
  - `addSketchClitchAction` adds only an offer the card makes now, worked out again on the server;
  - "Leave it off" saves a keep answer (`keep-keys.ts`).
- **`needs-you.tsx`, `keep-as-surveyed.tsx`:** the card's buttons.

## Drawn as the sketch draws it (the owner, 2026-11-30)

The owner sent his father's print again: the halves on the lot's two long walls are outside the lot, and the picture of the plan had put them inside. His direction: "make plan same as sketch that surveyor upload".

- **A clitch the reads see plainly is drawn as the sketch draws it,** waiting for the surveyor's confirmation (`withSketchClitches`). Plainly means every read alike, at least two reads, none unsure.
- **It's drawn wherever the sketch is read:** on a read, on a corrected number, and on new points.
- **Anything less plain is still a card.**
- **The reader is told to look closely along every line for them,** and that on a wall drawn as two strokes, the side is the stroke the mark is drawn on.
- **The job's sheet, drawn with the print's clitches,** puts each half outside, as the print does: `reports/Plan 2936 evaluation/clitch-as-print-333.png`, untracked.

## The second review

Two medium and six small faults, each fixed (ADR 0336, After review).

## Also: the stage 332 review

Seven faults in the drafting part, fixed and tested (see `stage-332.md`).

## Verified

- `sketchintel/stage333.test.ts`, 19 cases:
  - a plain clitch drawn as sketched, waiting for confirmation;
  - nothing drawn from one read, an unsure read or reads that disagree;
  - a read counted once;
  - the surveyor's own and left-off lines untouched;
  - a new read redraws what nobody confirmed;
  - shared numbers and no-length stretches said;
  - 60 a read kept.
- `sheet/stage332.test.ts`, 24 cases.
- The reader's answer still has no place for a number but the photo's (`sketchintel.test.ts`).
- Survey, server, AI, app survey and design tests pass (1,824). `tsc` and `eslint` are clean.

## Not yet verified

- A real read of a sketch with clitches on production, after the merge.
- The cards and the editor in a browser.
