# ADR 0317: Farbaek audits the lot it drew, and says when it can't be right

- **Status:** accepted (stage 313, 2026-11-29)
- **Changes:** ADR 0271 (the independent check), ADR 0308 (the second reading), ADR 0235 (what waits for the surveyor).

## Context

Two production reads of the owner's second real job each drew a wrong lot. Each lot was shown only as waiting for the surveyor's confirmation:

- 176.48 m² (test project 9db0a1af);
- 156.14 m² (the owner's own run, b7082dfb).

The surveyor's lot is 249.16 m². The owner found the faults by comparing with their father's printed plan, and asked that Farbaek find its own errors.

The evidence against each lot was already in hand:

- **The independent check** (ADR 0271) said the first lot wasn't drawn so. The second reading then left a line out and drew a new lot that nothing checked.
- **The west fence ran through the middle of the lot.**
- **The surveyor wrote the field area, 249.397, in the middle of the sketch.** The lots measured 29% and 37% less.

Nothing put these together.

## Decision

- **Every lot Farbaek drew from a sketch that the surveyor hasn't confirmed is audited by tested rules.** Only those: such a lot has its own card to confirm it on, so a doubt never leaves the surveyor without a way out. It's doubted when any of these holds:
  - the independent check doesn't find that lot drawn. Only a verdict on the lot as it is now counts, and not one the surveyor kept as drawn;
  - a wall or fence (or a line of a kind Farbaek doesn't know) runs through it, reaching more than 1 m inside and more than 1 m outside. A wall built on the boundary jogs a few centimetres either side of the lot's side, and a house is built up to it; neither is through the land. A drain, a ditch or a bank may cross land, so they never count;
  - the one figure written inside the lot on the sketch, read as the field area, differs from the plan's area (curved sides included) by more than 5%. The figure is a plain number with a decimal point, not within 50 m of any of the survey's coordinates or 5 m of a level, and between half and twice the lot's area. With several figures inside, which is the area isn't settled, so none doubts it.
- **Said beside the doubts, never a doubt alone:**
  - a side resting on a line the check rejected (the check misreads too: on the first job it read a 20 as 10);
  - a lot drawn after the check rejected the one before it (the second reading's lot is often the right one);
  - corners written far from their points (a sketch isn't drawn to scale).
- **A doubted lot is a must-fix.** It holds export and approval until the surveyor corrects the lot, or confirms it on its card. The surveyor's confirmation stands.
- **What agrees is said too:**
  - an area written inside the lot within 1% of its own;
  - coordinates written on the sketch that are a surveyed point's, within 5 mm: a sign the sketch was drawn for this survey. A station set up on round figures is left out: every job has one.

## Consequences

Measured on every production read of the owner's two real jobs:

- **Each wrong lot shown to the surveyor is caught:**
  - the second job's 176.48 m² and 156.14 m² lots, before and after the second reading, on two to three grounds each;
  - the first job's 168.26 m² and 173.36 m² lots, by the check's verdict.
- **No correct lot is doubted.** That is seventeen states of the first job's 132.70 m² lot, and the second job's 249.16 m² lot, whose 249.16 m² agrees with the 249.397 written on the sketch.
- **One gap:** before the independent check has run, the first job's two wrong lots aren't caught. Generate Plan always runs the check before it shows the plan.
- **Both jobs' sketches carry coordinates the survey has:** 101 on the second job, 101 to 104 on the first. Farbaek now says the sketch and the files are one job.

The audit finds a wrong lot. It doesn't yet find the right one: on these reads, the lines needed to close the surveyor's lot were never read. Stage 312 (ADR 0316) fixes that in the reading.
