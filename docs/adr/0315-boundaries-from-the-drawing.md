# ADR 0315: North, East, South and West are filled from what the plan draws

- **Status:** accepted (stage 311, 2026-11-29)
- **Changes:** ADR 0310 (plan details filled in), ADR 0251 (roads read from the sketch).

## Context

A plan's title says what adjoins the land on each side: "North by", "East by", "South by" and "West by". Until now the surveyor typed all four, even when the plan already draws the road along one side, or the Lots step already names a neighbour beside it. A deed read into the title fills them, but most jobs come without one.

The names of adjoining lands written on a field sketch were read, but nothing used them.

Walking the owner's real job also showed a road named "MW". The sketch writes "MW" beside the road for the masonry wall along it. "MW" is a code on the plan's own list, and "Mw." can also be short for Mawatha, so the name rule took it.

## Decision

- **What counts as adjoining a side** comes only from what the plan already has:
  - a road whose surveyed edge runs along the side, within 0.5 m of both its ends: its name, or "Road" when it has none;
  - a neighbour the Lots step places beside the side;
  - a neighbour's name written on the sketch outside the lot, read without doubt, and written within 150 photo units of a side. It is placed by where the numbers are written on that photo (the placement fit, ADR 0255).
- **Which way a side faces** is its outward normal, to the nearest of north, east, south and west, with grid north up. This is tested geometry, never a model. Several things on one side are joined with " & ".
- **Only an empty field is filled.** It is marked as drawn for the surveyor, and its card on the "Needs you" list says what each part rests on. A field the surveyor typed is never touched.
- **Only for a plan of one lot.** A subdivision's whole land isn't one lot's outline, so its four sides wait for the surveyor.
- **The fill runs wherever a plan is drawn:** Generate Plan (after the second reading), drawing from the points, and Add to this plan.
- **A code on the plan's list is never a road's name.** A road the reader saw but wrote only as a code is drawn without a name, for the surveyor to give, when exactly one far side is drawn across from the lot.

## Consequences

On the owner's real job, two of the three reads tried locally now fill "North by" as "Road", from the road along 21 to 22. The printed plan's "North by" also ends with the road. The third read draws no road, so nothing is filled. The lot stays 132.70 m² on all three.

A neighbour's name on the printed plan comes from the deed or the surveyor. Farbaek fills only what the drawing shows, so the surveyor still adds the neighbours the sketch doesn't name.
