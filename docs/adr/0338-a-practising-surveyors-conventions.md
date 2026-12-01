# ADR 0338: Following a practising surveyor's conventions: lines drawn double, and a wall's S printed as a half

- **Status:** accepted (stage 335, 2026-12-01)
- **Builds on:** ADR 0335 and 0336 (clitches), ADR 0337 (a clitch placed by its mark), ADR 0269 (drafting as practising surveyors do).

## Context

The owner asked for every drawing convention of the father's plans to be learned from the plans themselves, not assumed:

- double lines;
- single lines;
- full and half clitches;
- posts and walls.

The father is a practising licensed surveyor. The owner's answers of 2026-12-01:

1. **The north wall, 2 to 4.** The field notes draw it as a double line with a full clitch. The plan draws one line, MW, with a half clitch.
2. **The south wall, 1 to 5,** should carry a half clitch. The surveyor forgot it on the print.
3. **The road.** Double lines are drawn along both sides of the road, with full clitches, because there are posts on both sides of the road. The generated plan must draw them as his plan does.
4. **Learn everything** from the original plan, item by item, with no assumption.

Plan 2936's print, its sketch and its instrument file were compared item by item. The record is `docs/survey/PRACTISING_SURVEYOR_CONVENTIONS.md`.

**What the comparison found about the road sides.** On each side, the print draws the line through the surveyed posts and a second line toward the road. The gaps were measured on the print and checked against the field data:

- **Land side:**
  - The surveyed lot is 9.851 P.
  - The printed extent is the deed's 10.00 P.
  - Moving the west boundary 0.306 m toward the road gives exactly that.
  - The photo shows the west lines 0.28 to 0.31 m apart.
- **Far side:**
  - A 20 ft road, as printed, from that boundary falls 0.12 to 0.25 m inside the far posts.
  - The photo shows about 0.17 m.

So the second line is the road's boundary from the deed, beside the posts' line.

The owner then added that the double lines are the reservation strips on either side of the road ("Res. for Drain" on the print), not the road itself. Each strip lies between the posts' line and its edge on the road's side, and the road runs between the two strips' outer edges. The lot runs to its strip's outer edge, at the stakes, which is why its extent is 10.00 P.

## Decision

- **A line can be drawn double:** `double: { side, m }` on a plan line, absent unless set. A second line is drawn parallel to it, `m` metres to its left or right looking along its points, with its corners where the legs' parallels meet.
  - **Where it's drawn:** on the sheet, in the PDF and in the DXF, on the line's layer, with its dashes. Not on a curve.
  - **It's presentation:** nothing is measured from it.
  - **In the editor:** "Drawn double", on the side of the land chosen, at a distance in metres.
  - **In the comparison:** a line drawn double differently is said.
- **A clitch on a line drawn double:** a full S is centred between the two lines and reaches past both, as on his road sides. A half on the second line's side reaches past it.
- **A wall the sketch draws as two strokes, with an S on one of them, is printed as one line with a half clitch on that stroke's side.**
  - The reader gives the stroke a whole S is drawn on (inside or outside) for a wall drawn double, and an S read there is a half on that side, never a full.
  - When the reads agree, are sure and gave the line's numbers, it's drawn as sketched, waiting for confirmation.
  - Otherwise it's asked, with a half on either side and no full.
  - A whole S on a single line stays a full clitch.
- **Drawing the reservation strips by itself waits for the surveyor.** A strip's width comes from the deed or the old plan, not the field data, and so does the lot's boundary at its outer edge. So they're asked, with the numbers, before Farbaek does either on its own:
  - Is the line with the posts the posts as surveyed, and the other the road's boundary from Plan 25/2016?
  - Was that boundary placed so the road is 20 ft and the lot 10.00 P?
  - When a road's posts stand on its boundary, is that side one line?
- **His conventions are recorded,** with their evidence and status, in `docs/survey/PRACTISING_SURVEYOR_CONVENTIONS.md`.
- **The way to learn them is part of the survey skill,** in `references/survey/surveyor-conventions.md`:
  - compare item by item;
  - measure, then check against the field data's numbers;
  - give each a status: confirmed, measured or asked;
  - follow only what's confirmed.

## After review

A fresh review found eight real faults, each fixed and tested (`stage335.test.ts`, 13 cases):

- **A building drawn double on the sketch had its S turned into two half offers.** A building takes a full clitch, so it isn't converted.
- **An S across both strokes (a shared wall) couldn't stay full.** The reader now has "across", which stays full. When the stroke isn't said, full or a half on either side is offered, never drawn.
- **A read was "certain" without being sure of the stroke.** Certain now covers the stroke of a whole S on a wall drawn double.
- **The second line was offset from the wall's own points** while the wall is printed on the lot's side. It's now drawn beside the line as printed, so the side and the gap are right.
- **Points retyped the other way round flipped the second line to the other land.** The side now flips with them.
- **The editor named the sides by the first leg only,** which could be two shots of one post. They're now named by the longest leg, with worked-out corners.
- **The second line bent or crossed over at two shots of one post,** and narrowed at a sharp turn. Points under 0.5 m apart are taken as one, and a turn past 120 degrees is cut across.
- **A double wall wasn't found across a number the sketch couldn't read.** The legs between two read numbers now count.
- **The editor's distance went stale after undo.** It now shows the plan's own distance unless it's being typed, and says when what's typed is out of range.

## His answers

- The strips' widths come from the old plan or the deed.
- The lot runs to the strip's outer edge.
- No strip means one line.
- Neighbours' walls and details aren't drawn.

The record has them. Stage 336 builds the strips with their widths and the lot to their edge, and leaves neighbours' walls off.

## Consequences

- **Plans without a double line** draw as before, and keep their approvals.
- **The real job, replayed** with the road sides drawn double at the measured distances and the clitches as printed, matches the print in the following:
  - the halves outside on both walls;
  - each road side as two lines with a full S across both.

  Two differences wait for his answers. His second lines run on past the lot's corners, and the lot's north and south sides end at the road's boundary rather than at the posts.

## Verified

`sheet/stage335.test.ts`, 8 cases:

- **A line drawn double:**
  - absent until set, and its schema;
  - its second line on its side at the paper distance of the ground one;
  - a corner's meeting point;
  - the DXF and the comparison;
  - a full clitch spanning both lines.
- **A wall the sketch draws double:**
  - an S on its outer stroke drawn as a half outside;
  - an unsaid stroke offered as a half on either side;
  - a whole S on a single line kept full.
