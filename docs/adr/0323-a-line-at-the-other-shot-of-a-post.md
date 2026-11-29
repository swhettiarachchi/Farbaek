# ADR 0323: A line the check finds at the other shot of a post

- **Status:** accepted (stage 319, 2026-11-29)
- **Changes:** ADR 0308 (what the second reading leaves out), ADR 0322 (line ends at one mark).

## Context

Stage 318 went live (build af9cd6b14e5b), and the owner's second real job was generated again on production as the surveyor would (test project ecd52fe9).

- **Stage 318 worked:**
  - the north wall's second stroke was settled at 2 by where its corner is drawn, and drawn once;
  - the west fence is WF, the north wall MW;
  - the road's far side 10-9 is WF, its 9 (read as 6 by all three reads) settled by place.
- **The lot came out 2-1-6-4, 248.33 m², not the print's 1-2-4-5, 249.16 m².**
  - The south-east post was shot twice: 5, and 6, 0.12 m along the south wall.
  - Two reads ended the east fence at 6, one at 5, so the lines the reads agree on went round 6 and cut the corner by 0.12 m.
- **The independent check saw it and said so:**
  - the east fence 4-6 isn't drawn, "the right side runs 5 up to 4";
  - 4-5 and 6-5 are drawn.
  - Farbaek's audit doubted the lot and held export.
  - But the second reading leaves out only a line one read drew, so 4-6 stayed.

## Decision

A line the independent check doesn't find drawn is left out, however many reads drew it, when the check finds drawn the same line ending at the other shot of the same post:
- of the same kind, drawn the same way (a dashed roof line never stands for a wall);
- the same points but one end;
- that end within 0.15 m (ADR 0322's one mark).

It stays out only while every lot drawn after has the corners of one before, the post's two shots counted as one mark. Leaving it out may move a lot's corner to the post's other shot, and nothing else. A larger outline from lines nothing confirmed is never drawn in its place.

A sketch can't show the reads which shot a line ends at, and the check looked at that place. Everything else stays as ADR 0308 has it:
- the plan is redrawn without the line;
- the change is kept only if the plan keeps its lots;
- the line is said with what the check said, and put back in one press.

## Consequences

- **The seventh production read, replayed:**
  - 4-6 is left out;
  - the lot is redrawn as the surveyor's, 1-2-4-5 = 249.16 m²;
  - the written 249.397 agrees;
  - no doubt, with a note that the redrawn lot wasn't itself checked.
- **Every other saved read of both real jobs gives the same plan.**
- **A line the check doesn't find drawn stays:**
  - when the other line isn't found drawn, or the check couldn't tell;
  - when the other line's end is farther than one mark;
  - when it differs at both ends, or at a point along it;
  - when the other line is of another kind, or dashed;
  - when leaving it out would draw another lot.
- **A fresh review** found the last two missing from the first version; both are fixed and tested.
