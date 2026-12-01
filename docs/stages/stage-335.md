# Stage 335: following a practising surveyor's conventions

The owner sent the father's answers about plan 2936 and asked for every drawing convention to be learned from his original plans, with nothing assumed or left out. The decision is ADR 0338. The record of what was learned is `docs/survey/PRACTISING_SURVEYOR_CONVENTIONS.md`.

## The comparison

The print, sketch and field data were set side by side. Every line, mark and clitch on the print was enlarged and listed. The main findings:

- **The north wall (2 to 4)** is one line, MW, with a half clitch outside (Lot 5's side). The sketch draws two strokes with an S on the outer one.
- **The south wall (1 to 5)** has a small hook on Lot 7's side. The owner says it should have a half clitch.
- **Each road side is two lines:** the posts' line as surveyed, and a second line toward the road. Measured:
  - the west gap (0.28 to 0.31 m) is the offset that makes the surveyed 9.851 P the deed's 10.00 P (0.306 m);
  - the far gap (about 0.17 m) fits a 20 ft road from it (0.12 to 0.25 m).

  So the second line is the road's boundary from the deed.
- **The owner's answer:** the double lines are the reservation strips on either side of the road ("Res. for Drain"), not the road. Each strip lies between the posts and the road's edge, and the lot runs to its strip's outer edge, at the stakes.
- **A full S crosses each road side's two lines,** and each neighbour's wall carried past a land-side corner.

## What was done

- **`double` on a plan line** (`document.ts`):
  - drawn by `doubleLine` in `sheet/draw.ts` and in the DXF;
  - compared;
  - set in the line editor ("Drawn double", by side and metres).
- **A clitch on a double line spans both lines** (`clitchTwin`, `sheet/clitches.ts`, the DXF).
- **`sketchintel/clitch-reads.ts`:** an S on a wall the sketch draws double is a half on that stroke's side. The reader is told to give the stroke (`drawing.ts`, `sketch-reader.ts`).
- **The conventions record and the skill reference:**
  - `docs/survey/PRACTISING_SURVEYOR_CONVENTIONS.md`;
  - `.claude/skills/farbaek-survey-studio/references/survey/surveyor-conventions.md`, with its line in the skill's router.

## Verified

- `sheet/stage335.test.ts`, 8 cases.
- **The real job, replayed with:**
  - the road sides drawn double at the measured distances;
  - the S on 2 to 4 read as a whole S on the outer stroke;
  - the halves as printed.

  It draws both halves outside, and each road side as two lines with a full S across both.

## His answers (2026-12-01)

- **Strips:** their widths come from the old plan or the deed.
- **The lot** runs to the strip's outer edge, its extent including the strip.
- **No strip** means one line.
- **Neighbours:** their walls and details aren't drawn, only the boundary.

## Next (stage 336)

- **A reservation strip as part of the plan:** its width given from the old plan or the deed, and the road side's posts line drawn with it.
- **The lot runs to the strip's outer edge.** These are corners worked out from the surveyed ones, a change to the rule that a lot's corner is surveyed. Its computed extent then includes the strip, and "Res. for Drain" is lettered.
- **Neighbours' walls left off:**
  - lines carried on past a lot's corner along its boundary;
  - a neighbour's wall that only continues a side.

  The road's far side stays, since the strips on both sides of the road are drawn. The first job's reads are checked before and after.

## Not yet verified, and asked

- **The father's answers** to the three questions in the conventions record:
  - the road's two lines;
  - posts on the boundary;
  - a neighbour's wall past a corner.

  Until then Farbaek doesn't draw a road's sides double by itself.
- **Still different from the print:** his second lines run on past the lot's corners, and the lot's sides end at the road's boundary.
- **A production read** with the new reader instructions.
