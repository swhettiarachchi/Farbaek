# ADR 0341: Every mark the sketch draws, numbered or not

- **Status:** accepted (stage 338, 2026-12-01)
- **Builds on:** ADR 0316 (numbers settled by where they're written), ADR 0333 (the plain-box habit), ADR 0339 (neighbours' details left off).

## Context

The owner asked for every icon, corner and detail on the sketch to be checked. On plan 2936, looked at closely, the reads missed:

- **The post at corner 4.** Its box sits under the lines at the corner, and its number is written sideways, like a flag. His print has CP there.
- **The post at 7,** on the road's far side. Its box has no number written at it at all. The reads stopped the far side at 9, so the plan drew 10 to 9 only. His print draws 10, 9 and 7, with CP at each.
- **The post at 8,** past corner 1 on the neighbour's fence along the road. His print doesn't draw it: neighbours' details aren't drawn.
- **The box with "BS"** beside corner 2. It's drawn between 2, 3 (the electric post, 5 cm from 2) and 11. His print's reference has no BS.
- **The word along the posts' line.** The sketch writes it turned sideways. Close up its letters are W and F, and his print has WF between the corners. All three reads gave MW.

The reader was asked for symbols "drawn at points, with the point number written at or inside each". It wasn't asked for one with no number, and a symbol had no place on the photo. So a box with no number could only be asked about, never put at its point. A line drawn to such a box was read as running on.

## Decision

- **The reader is told:**
  - to give every well, tree, post, gate and stone drawn, at a numbered point or not, looking at every corner, numbered point and line end;
  - to give ? where no number is written at a mark, and the mark's place on the photo;
  - that a line drawn to a box with no number ends there, with ? and its place, not running on;
  - that turned letters are read by their strokes, never their outline: MW and WF turned along a line are easily taken one for the other, and a doubt is said;
  - that a turned 4 can look like an arrowhead or a flag, and a turned 11 like an equals sign.
- **A mark with no number is settled by where it's drawn,** as a line's ? is (ADR 0316):
  - it's put at the surveyed point the fit of the sketch's other numbers clearly puts there;
  - never at a point a mark of its kind is already drawn at;
  - the plan says so, and it waits for a look.
- **Where two shots of one mark are there** (a corner and the post beside it), the points it may be at are kept and named in its question. Which one is never chosen.
- **Two boxes with no number** that two reads drew at two places stay two marks.
- **A mark on a neighbour's line past our corner** is left off with the line's part, kept with the reading, and said.

## Consequences

- **Plan 2936, simulated** with what the told reader would give (each box's place taken from the photo):
  - CP is drawn at 4 and at 7;
  - the far side is 10, 9 and 7;
  - CP at 8 is left off with the fence past corner 1, and said;
  - the BS box is asked about.
- **The first real job's reads draw exactly as before.**
- **WF on the posts' line depends on the model** reading the turned letters. Nothing in the field data can settle it: every point is coded TP. A doubt the reads give is asked, as before (ADR 0318).

## Verified

- `autosurvey/stage338.test.ts`, 5 cases:
  - a mark settled and said;
  - not at a point already marked;
  - two shots of one mark named;
  - two boxes kept apart in the merge;
  - a neighbour's mark left off;
  - the reader's instructions.
- Survey, server, AI, app survey and design tests pass.

## Not yet verified

- A production read with the new instructions: whether the model now gives every box with its place, the far side to 7, and WF.
