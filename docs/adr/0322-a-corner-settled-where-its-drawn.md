# ADR 0322: A corner settled where it's drawn, line ends at one mark, and the field area outside the lot

- **Status:** accepted (stage 318, 2026-11-29)
- **Changes:** ADR 0270 (square corners without numbers), ADR 0265 (the lot from lines the reads agree on), ADR 0317 (Farbaek's own audit).

## Context

Stage 317 went live (build 309b8f5bd083), and the owner's second real job was generated again on production as the surveyor would (test project 0afaeb2a). Stage 317 worked: every point was placed right on the photo, and the independent check saw each point's own number where it was placed. But the lot came out as a 29.28 m² sliver, 2-11-4, where the printed plan's is 1-2-4-5 = 249.16 m². Farbaek's own audit did not doubt it.

- **The north wall's second stroke was read as a line of its own.** The wall is drawn double. Its upper stroke turns off the end of the west fence (11) beside the wall's corner, and two reads gave it as "11, corner, 4": a square corner with no number.
  - Farbaek drew it straight from 11 to 4, and the lot closed round the sliver between it and the wall.
  - The sketch's own lines already join 11 to 2 and 2 to 4, square at 2 (89.2°): the corner is 2.
- **The lot couldn't close where it should.** The south-east post was shot twice, 5 and 6, 12 cm apart: one mark on the sketch. Two reads ended the east fence at 5 and the south wall at 6, and only one read drew a line between them. So the lines the reads agree on didn't close round the lot.
- **The audit had nothing to go on.** The field area, 249.397, is written in the middle of the land, outside the sliver. The audit only weighed a figure written inside the lot, and the check found the sliver "drawn".

## Decision

- **A corner a line turns with no number is settled where it's drawn, as a "?" is.** The reader gives the corner's place on the photo. The corner is a surveyed point when all of these hold:
  - the fit puts the point within 40 pixels of the corner's place;
  - it's square (within 10°) between the line's numbers either side, and not one of them;
  - the read's other lines already draw it to both of those numbers.
  - Several such points at one mark on the ground (a corner and the post 5 cm beside it): the one drawn nearest.
  - Several apart: none.
  - No such point (an unsurveyed house corner, even beside a boundary peg, or a rectangle's far corner): it's made square as before (ADR 0270).
  - Coordinates alone can't say which of a square corner's two places is drawn, so they never decide it.
- **A line whose corner was settled so, and whose every leg other drawn lines draw, is a second stroke.** A double wall's other stroke is drawn once, by those lines, and said on each.
  - "Its corner" means the point's two neighbours on that line are the numbers the corner lay between. So the lines that drew the point are never taken for it, and carry no corner wording.
  - Another second stroke never counts as drawing a leg, so two copies can't stand for each other.
  - A line with a leg nothing else draws keeps it, with the corner at the point, and waits for the surveyor's look.
- **Two line ends within 0.15 m are one mark, when their lines leave it at an angle of at least 30°.** A post shot twice: a sketch can't draw the shots apart, so a line ending at one and a line ending at the other meet there when the lot's outline is found, however many reads drew them.
  - Only line ends join, and only lines leaving at an angle: a wall's two faces, drawn through or ending side by side, never do.
  - The lot says where it runs from one to the other.
- **The field area written outside the plan's only lot doubts it, when the lot is smaller.** The figure must be:
  - the only area figure written outside the lot;
  - written within the drawing (among the places of the points the plan's lines and lot use, so a far station widens nothing);
  - no larger than what those lines cover;
  - larger than the lot by more than 5%.
  A figure outside a lot drawn larger than it is the neighbour's, or something else, and says nothing.

## Consequences

- **The sixth production read, replayed in production's order** with each read's places from the photo:
  - the corner is settled at 2 by two reads, and the stroke drawn once;
  - the lot is the surveyor's, 1-2-4-5 = 249.16 m², with no doubt;
  - the lines are the printed plan's (north wall MW, west fence WF 11-2-1-8, east fence WF, south wall MW, the road's far side WF).
- **Replayed from its merged record,** which keeps no places, the corner can't be settled, and the wrong lot it gives is doubted.
- **With the old lot finder, the audit doubts every wrong lot the second job's reads gave,** the sliver included, and not the right one.
- **Every other saved read of both jobs gives the same plan as before.**
- **Two fresh reviews found faults, each now fixed and tested:**
  - a first version settled the corner by coordinates (a rectangle's far corner fits too) and joined any two points within 0.25 m (a wall's two faces);
  - the second found:
    - a second stroke matched by one neighbour (it could take down the lines it rests on);
    - corner wording on the lines that drew the point;
    - a free-standing wall's faces joined at both ends;
    - a house corner settled to a boundary peg beside it.
- **What production gives can only be seen on the next read.**
