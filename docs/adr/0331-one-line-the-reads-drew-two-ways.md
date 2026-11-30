# ADR 0331: One line the reads drew two ways

- **Status:** accepted (stage 328, 2026-11-30)
- **Changes:** ADR 0265 (three reads, and the lot from what they agree on). Between the lines the reads agree on and every line, the lot is looked for once more, without the lines that may be the reads' other way of drawing a line. When it's found that way, those lines aren't drawn.

## Context

Stages 326 and 327 went live (build 20f403921ec3). The owner's second real job was generated again on production (test project a524f60d). For the first time in six reads the lot was wrong: 1-6-4-11 = 277.57 m², where the surveyor's print has 1-5-4-2 = 249.16 m². Neither stage caused it. The three reads disagreed in two places.

- **A shortcut.** Two reads drew the north wall MW, double, from 11 through 2 to 4, turning at 2 as the sketch does. One read drew it straight from 11 to 4, missing the corner, and the plan drew both walls. Corner 2 lies 2.89 m off the 20.27 m from 11 to 4.
- **One stroke read to two ends.** The east fence WF runs from 4 to the south-east post. That post is shot twice, 5 and 6, 12 cm apart. One read ended the fence at 6 and another at 5, so the plan drew two fences side by side.

The lot is taken from the lines at least two reads drew, while those close round an outline (ADR 0265). With the east side split, they closed round nothing. The lot was then taken from every line, and the shortcut made the largest outline.

## Decision

These rules apply only to merged reads, which say how many reads drew each line.

- **A shortcut may be the line it cuts across.** All of these hold:
  - only one read drew it;
  - all its numbers lie on a line that at least two reads drew, of the same word and stroke (single, double) as each will be drawn;
  - it runs through those numbers once each, in the same order, either way along;
  - it skips exactly one number of that line, and that number lies within a fifth of the shortcut's length off it.

  On the job that share is 14%. A rectangle's closing side skips two numbers, and a triangle's lies far off it.
- **One stroke read to two ends may be one line.** All of these hold:
  - two lines, each drawn by only one read;
  - they have the same word and stroke;
  - they run through the same numbers but their last;
  - their last numbers are one mark apart: within 0.15 m, as for two line ends at one mark (ADR 0322).

  The line ends at the number no other line on the sketch reaches, of any kind, because each shot was taken for a line. On the job, 6 is where the south wall ends, so the fence ends at 5.
  - Only lines nothing here may set aside count as reaching a number, so the order of the reads never decides.
  - Both lines are drawn and a question is asked when either of these holds: both numbers or neither are reached, or one line could end three ways.
- **The lot settles it.** The lot is looked for in this order:
  1. the lines the reads agree on;
  2. every line but these;
  3. every line.

  These lines aren't drawn when both of these hold:
  - the lot is found by the first or second pass;
  - its outline differs from the one every line closes round only at numbers these lines, or the lines they're read as, run through.

  Otherwise another outline, such as a house or a part of the land, could be taken for the lot because a line it needs was left out. When they aren't drawn, each is said on the line it's read as, and that line waits for the surveyor's look. Otherwise they're drawn as read, as before.

  A side one read drew to close the land is never set aside. The merge gives such a side as a line only one read drew, beside a run all three drew.
- **Never across:**
  - lines of different words or strokes, or on different photos;
  - a closed line, a dashed line or a road;
  - a line with a corner that has no number.

  A line that's another's second stroke (ADR 0322, ADR 0325) is left to that rule. A second stroke drawn once along only these lines keeps them drawn, so it's never lost with them.
- **A line set aside isn't in the sources of the line it's read as.** The check (stage 319) leaves out a line's sources when it doesn't find the line, and it never judged this one.
- **A line set aside is never a road's far side**, nor a neighbour's wall carrying the road's near side on. Its note goes with the line it's read as into a building that takes that line as a wall.
- **Never from one read alone.** A single read says nothing of how many reads drew a line.

## Consequences

- **The job's latest production read, done again:** the lot is 1-5-4-2 = 249.16 m², the print's. The north wall is drawn once, through 2, and the east fence once, to 5.
- **The job's twelve earlier production reads give the same lots as before.** The first job's four production reads are identical.
- **A line the reads agree on, beside one read's other way of drawing it, now waits for the surveyor's look.**
- **A line read two ways is still drawn, as before, when the lot comes from a lot area with numbered corners.**
