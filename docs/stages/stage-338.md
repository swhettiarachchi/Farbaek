# Stage 338: every mark the sketch draws, numbered or not

The owner asked for every icon, corner and detail on the sketch to be checked, after the clitches (stage 337). The decision is ADR 0341.

## What the reads missed on plan 2936

- **The CP box at corner 4,** whose number is written sideways.
- **The CP box at 7** on the road's far side, with no number at all. The far side stopped at 9.
- **The CP box at 8,** past corner 1 on the neighbour's fence. His print doesn't draw it.
- **The box with "BS"** beside corner 2.
- **WF along the posts' line,** written sideways and read as MW.

## What was done

- **The reader's instructions** (`sketch-reader.ts`):
  - every mark, numbered or not, with ? and its place on the photo;
  - a line drawn to an unnumbered box ends there;
  - turned letters read by their strokes (MW and WF);
  - turned numbers that look like marks.
- **Symbols carry their place** (`drawing.ts`). One with no number is settled at the surveyed point drawn there (`line-places.ts`, how `mark`). Where two shots of one mark are, the points are kept as `near` and named in its question (`interpret.ts`).
- **The merge** keeps two unnumbered boxes at two places apart.
- **A mark on a neighbour's line past our corner** is left off with it and said (`apply.ts`, `neighbours.ts`).

## After review

A fresh review of stages 337 and 338 found six faults, all fixed:

- **A fence along a curved lot side** was taken for a neighbour's, with its posts: our land is now traced along its arcs.
- **A question offered a clitch on a curved leg,** which can't be drawn there: never offered now.
- **A clitch on the lot's side** didn't answer a fence read as one piece.
- **A clitch on a piece of a strip's fence** didn't answer the strip's question.
- **A gate, a drain or a utility line** along the boundary was asked about: only walls and fences are now.
- **A mark with no number could be settled at the wrong point.** It's now only a post or a stone, and a number written right beside it is its own. A box read twice is one mark.

Also: where two shots of one mark are is kept through the merge, and a mark settled by place keeps its record when the settled list is cut.

## Verified

- `autosurvey/stage338.test.ts`, 7 cases, and 3 more in `stage337.test.ts` for the review. Survey, server, AI, app survey and design tests pass (1,867). `tsc` and `eslint` are clean.
- **Plan 2936, simulated** (`sim-2936-marks.local.test.ts`, untracked):
  - CP at 4 and 7, and the far side 10-9-7;
  - CP at 8 left off with the fence past corner 1;
  - the BS box asked about.
- **The first real job's reads:** identical.

## Not yet verified

- A production read with the new instructions.
- **Still open, asked of the owner:** what the BS box at corner 2 is, since his print's reference has no BS; and CP at corner 1 and St at the strip's corners, which his print has and the sketch doesn't draw.
