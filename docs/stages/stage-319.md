# Stage 319: a line the check finds at the other shot of a post

Stage 318 went live (build af9cd6b14e5b). The owner's second real job was generated again on production as the surveyor would (test project ecd52fe9). The decision is ADR 0323.

## The live walk

- **What stage 318 fixed:**
  - the north wall's second stroke was settled at 2, where its corner is drawn (the reader placed it at 240, 438), and drawn once;
  - the west fence is WF, the north wall MW;
  - the road's far side 10-9 is WF, its 9 settled by place though all three reads gave 6.
- **The lot:** 2-1-6-4, 248.33 m², against the print's 1-2-4-5, 249.16 m². Two reads ended the east fence at 6, the post's second shot 0.12 m from 5.
- **The independent check saw it:** "Leg 6-4 is not drawn… the right side of the lot runs 5 up to 4". It found 4-5 and 6-5 drawn. The audit doubted the lot and held export.

## What was done

- **`src/core/survey/sketchintel/second-reading.ts`:** a line the check doesn't find drawn is left out, however many reads drew it, when the check finds drawn the same line ending at the other shot of the same post (`atOtherShot`):
  - of the same kind, drawn the same way;
  - the same points but one end, within 0.15 m;
  - kept out only while the lots drawn after have the same corners, the post's two shots counted as one (`sameLotsByMark`).

## Verified

- **`src/core/survey/sketchintel/stage319.test.ts` (synthetic):**
  - the east fence read twice to 6 is left out, and the lot is drawn round 5;
  - it stays when the check doesn't find 4-5 drawn or couldn't tell;
  - it stays when 5 is farther than one mark;
  - it stays when the other line differs at both ends, or at a point along it;
  - it stays when the other line is of another kind, or dashed;
  - it stays when leaving it out would draw a larger lot from a line the check couldn't confirm.
- **Each part is load-bearing:** taking out any of these fails a test:
  - the rule itself;
  - the other line being found drawn;
  - its distance;
  - its "one end only";
  - its same kind;
  - its lot guard by mark.
- **The seventh production read, replayed:**
  - 4-6 left out;
  - the lot 1-2-4-5 = 249.16 m², the written 249.397 agreeing, no doubt.
- **Every other saved read of both real jobs gives the same plan,** and both reconstructed reads (the fifth and sixth) still give the surveyor's lot.

## What a fresh review found, now fixed and tested

- **Lots:** the plan only had to keep as many lots. So leaving out a line two reads drew could let a much larger outline, from a line the check couldn't confirm, become the lot. Now the lots must stay the same, but for the post's shot.
- **Kind:** the other line's kind wasn't compared, so a dashed roof line could stand for a wall. Now it must be of the same kind, drawn the same way.

## Next

- Generate the second job again on production once live, and compare it with the printed plan.
- Still open:
  - the south side's word (the print has MW; reads give WF or "WF MW");
  - post boxes as CP;
  - station and backsight marks;
  - EP drawn.
