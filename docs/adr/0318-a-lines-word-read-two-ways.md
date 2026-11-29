# ADR 0318: A line's word read two ways is settled by how the sketch draws walls

- **Status:** accepted (stage 314, 2026-11-29)
- **Changes:** ADR 0249 (lines read from the sketch), ADR 0304 (the surveyor's sketch habits), ADR 0260 (reads merged).

## Context

Stage 312 went live, and the owner's second real job was generated again on production (test project 94845e5a). The lot came out right: 4-5-1-2, 249.16 m², the surveyor's. The independent check found every line drawn.

But the fences came out as walls. The surveyor writes "WF" turned along each line, and a turned WF looks like MW, the way a turned 6 looks like a 9. Every read gave the word along the west, east and road lines "once as MW and once as WF". The merged line took the first read's word. So the west fence, the east fence and the road's far side were drawn as masonry walls.

The sketch itself settles it. Its one wall, the north side, is drawn double with MW written clearly along it, and the fences are drawn single.

## Decision

- **A line's word read two ways is settled by how the sketch draws walls,** by tested rules, when all of these hold:
  - the sketch draws a wall double with the wall's word written clearly along it (read the same by every read): this sketch draws its walls double;
  - no single line of a wall's word has that word written clearly along it, away from every double line (its own outer stroke aside): then this sketch doesn't keep walls double;
  - the line is drawn single or double, and its own word isn't written clearly along it;
  - a word read two ways is written along the line, nearer it than any other line (placed on the photo by the fit, within 60 units of its path, round a closed line's closing leg, or 200 units on past an end the line is drawn on past);
  - one of the two words is a wall and the other is a word Farbaek knows that isn't.
- **A double line takes the wall's word; a single line takes the other.** The line's card says why, and the line waits for the surveyor's look, never confirmed in one press with the quiet ones. A line still waiting on the plan takes the word its card gives. A line the plan already has under the word as read (drawn from the field codes, say) isn't drawn twice.
- **Otherwise the word stays as read,** and is asked about as before. That covers two walls or two fences to choose between, a word read one way, and a sketch whose walls aren't shown double.

## Consequences

On the live read of the second job:

- **Fences:** the west fence 2-1 and 1-8, the east fence 4-5 and the road's far side 10-9 are now WF.
- **Wall:** the north wall 2-4 stays MW.
- **South side:** WF, as the sketch writes it along most of its length.
- **The first job is unchanged:** the same lots and houses on every read.

The printed plan gives the south side as MW, which the surveyor knew from the ground. Farbaek follows the sketch, and the surveyor confirms.
