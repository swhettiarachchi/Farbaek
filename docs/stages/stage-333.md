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

## Also: the stage 332 review

Seven faults in the drafting part, fixed and tested (see `stage-332.md`).

## Verified

- `sketchintel/stage333.test.ts`, 12 cases.
- `sheet/stage332.test.ts`, 24 cases.
- The reader's answer still has no place for a number but the photo's (`sketchintel.test.ts`).
- Survey, server, AI, app survey and design tests pass (1,817). `tsc` and `eslint` are clean.

## Not yet verified

- A real read of a sketch with clitches on production, after the merge.
- The cards and the editor in a browser.
