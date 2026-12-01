# ADR 0339: Reservation strips beside a road, and neighbours' details left off

- **Status:** accepted (stage 336, 2026-12-01)
- **Changes:** ADR 0270 (constructed corners): a lot's corner may now be worked out, but only at a reservation strip's outer edge. ADR 0269 (drafting as practising surveyors do): a line carried on past our land's corner stops there.
- **Builds on:** ADR 0338 (a practising surveyor's conventions, lines drawn double).

## Context

The practising surveyor answered the questions stage 335 raised about his plan 2936 (2026-12-01, through the owner):

1. **The reservation strips' widths** come from the old plan (Plan No.25/2016) or the deed, not the field data.
2. **The lot runs to the strip's outer edge,** at the stakes (St), so its extent includes the strip. The fence posts stand on the strip's inner edge.
3. **Where no strip is reserved,** the posts' line is one line.
4. **Neighbouring properties' details aren't relevant:** "We only need to indicate the boundary line separating our land from the neighbouring properties." Their walls and other details aren't reproduced.

On his print, the double lines beside the road are the strips ("Res. for Drain"), not the road, which runs between their outer edges.

## Decision

- **A reservation strip is part of the plan,** along a lot's side between two surveyed posts: `strips?: { id, lot, from, to, corners, m, label, source }[]`, absent until the first.
  - The surveyor gives its width (from the old plan or the deed, said in `source`) and its words ("Res. for Drain" unless changed).
  - The lot's two corners on that side become corners worked out from the surveyed ones. This is a new constructed kind, `strip`, kept as a recipe and never as a coordinate: the side, carried out by the width away from the lot, meets the lot's next side there.
  - They stand in the lot's ring in place of the posts. The plan names them after their posts with a prime (1', 2') and doesn't number them on the sheet.
  - Lots are now computed with the plan's worked-out corners, so the lot's outline and extent include the strip.
  - Any other worked-out corner in a lot stops export and approval (`LOT_CORNER_NOT_SURVEYED`).
- **On the sheet, PDF and DXF:**
  - the lot's side at the strip's outer edge;
  - the strip's inner edge (the posts' line, as surveyed) drawn as well, so the road side reads as two lines;
  - its words just outside its outer edge, along it, as on his print.

  The outer edge stands for no line, so a wall or fence near it is drawn as itself and never merged into the boundary.
- **In the editor:**
  - "Add a reservation strip along a lot's side": its two posts by number, its width, its words, and where the width is from.
  - Chosen on the sheet: its width, words and source, and Remove, which puts the lot back on its posts exactly.
  - Refused where it can't be drawn: not a lot's side, a side between two lots, two strips meeting at one corner, no source.
- **Checks and the comparison:**
  - each strip is said, as information, with its width and source and that its corners are worked out;
  - one that can't be drawn stops export and approval;
  - a strip added, taken out or widened is said in the comparison of versions.
- **Neighbours' details left off,** when a sketch is applied to the plan, in everything it adds, by one rule (`sketchintel/neighbours.ts`):
  - a line that starts at our corner (two shots of one post count) and runs away outside every lot, never along a lot's side, is a neighbour's wall continuing our boundary, and isn't drawn;
  - a line along our boundary that carries on past one of our corners stops there: only its part beyond the corner is left off;
  - a stretch out and back in the middle of a line along ours is kept, and so is a line that never touches our corner, such as the road's far side.

  Our land is found from the project's points, every lot's corners with a strip's worked-out ones, whether the lot came from this read or was drawn before (a correction redraws only part of a read).
  - What was left off is kept with the reading (`sketch.neighbours`: point numbers and words) and said on the plan as information, until the surveyor draws it.
  - An independent check of the sketch never asks for such a line back.
  - Nothing the surveyor confirmed or drew is touched.
- **Not automatic:** a strip's width isn't in the field data. Farbaek doesn't add strips by itself, and the far side's strip is drawn as a line drawn double (ADR 0338) at the width the surveyor gives.

## Consequences

- **Job 2936, redrawn with the strip** along 1 to 2 at 0.306 m from Plan No.25/2016:
  - the lot is 1'-5-4-2' = 252.93 m², exactly the deed's 10.00 P on his print;
  - the road side reads as two lines, with "Res. for Drain" outside;
  - the neighbours' stubs and the wall from 11 to 2 are gone;
  - the halves are outside, and the far side's strip is double with a full S.
- **The first real job's reads draw exactly as before:** the same lots, lines and houses.
- **The synthetic sketch's two neighbours' walls** (labelled so in its fixture) are no longer drawn.

## After review

A fresh review of the stage found 16 faults, all fixed:

- **The editor dropped a strip's worked-out corners on its next edit** (`refreshCorners` counted only lines). It now keeps a corner a lot, a strip or a clitch stands on.
- **The Lots step and a lot's panel** read and measure the strip's corners by their names (1', 2'). A lot removed takes its strips with it.
- **A label for the land beside a side** follows that side to the strip's edge, and back when the strip is taken off. The approval covers its posts.
- **The assistant's areas** include the strip. A lot with a strip isn't divided into a block-out plan: that's said.
- **The neighbour rule** trims instead of deleting a wall that runs along our side, and knows our land on every redraw.
- **Numbering:** the posts are circled and numbered, never the worked-out corners, on the sheet and in the DXF. The schedule overleaf marks 1' and 2' "worked out" and says from what, and lists the posts.
- **Names** are made only from what a name may hold (ST.1 gives ST1'; nothing usable gives S1).
- **The posts' line** isn't drawn twice when a fence or wall is on the posts.
- **Strips** may run along two opposite sides of a lot, and along two lots' sides that meet at one post.
- **A strip needs its source:** it's never saved without one, and one without it stops export and approval.
- **The comparison** names a strip's corners (1' 2' 3 4). The sketch check reads them as the posts the sketch numbers.

## Verified

- **`sheet/stage336.test.ts`, 19 cases** (12 added after the review, one for each fault or group of faults). The first 7:
  - the lot to the strip's edge and its extent;
  - the strip said, the approval covering its posts;
  - the posts' line inside and the words outside;
  - width changed, and the strip taken off exactly;
  - refusals, and a strip whose lot side is gone;
  - the DXF and the comparison;
  - neighbours' lines left off, with the road's far side kept.
- **`stage262`, `sketchintel` and `evaluate` tests updated** to the new rules.
