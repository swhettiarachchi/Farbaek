# Stage 318: a corner settled where it's drawn, line ends at one mark, and the field area outside the lot

Stage 317 went live (build 309b8f5bd083). The owner's second real job was generated again on production as the surveyor would (test project 0afaeb2a). The decision is ADR 0322.

## The live walk

- **What stage 317 fixed:** every point placed right on the photo. The independent check saw each point's own number where it was placed, and the misread 5 at the road's far post was settled to 9 by place.
- **The lot:** 2-11-4, 29.28 m², a sliver along the north wall (the print's is 1-2-4-5, 249.16 m²). Farbaek's own audit didn't doubt it.
- **Why:**
  - the wall's upper stroke was read as "11, corner, 4", and drawn straight from 11 to 4;
  - the south-east post's two shots (5 and 6, 12 cm apart) were joined by a line only one read drew;
  - the field area 249.397 is written outside the sliver, where the audit didn't look.

## What was done

- **`src/core/survey/autosurvey/line-places.ts`, `src/core/survey/autosurvey/sketch.ts`:** a corner drawn without a number is settled where it's drawn (`cornerAt`): a surveyed point the fit puts within 40 pixels of it, square between the line's numbers either side; of a mark's points, the nearest; recorded as settled (how "corner").
- **`src/core/survey/sketchintel/interpret.ts`:**
  - a line whose corner was settled so, and whose every leg other drawn lines draw, is a second stroke: drawn once and said on them;
  - two line ends within 0.15 m are one mark, joined when the lot's outline is found (`ONE_MARK_M`), each search with its own record, and said on the lot.
- **`src/core/survey/sketchintel/audit.ts`:** the field area written outside the plan's only lot doubts it when the lot is smaller than it, measured by the plan's own lines.

## Verified

- **`src/core/survey/sketchintel/stage318.test.ts` (synthetic), through settling and drawing:**
  - the wall's second stroke is settled at its corner, drawn once, and the lot is the surveyor's;
  - a corner with no surveyed point at it (a rectangle's far corner) stays square;
  - a corner is never its own neighbour, nor a point that isn't square there;
  - a post 5 cm beside the corner leaves it at the corner; two square points apart settle nothing;
  - a line with a leg nothing else draws is drawn through the point;
  - only the second stroke is dropped, never the lines it rests on, and only its own line says the corner;
  - two copies of a second stroke never stand for each other;
  - a house's corner drawn beside a boundary peg stays a square corner;
  - a free-standing wall's two faces, ending side by side, never join;
  - line ends at one mark close the lot; points farther apart, and a wall's two faces 0.22 m or 0.11 m apart drawn through, never join;
  - the outside figure doubts a sliver, and never a right lot, a larger lot, two figures, an oversized figure, one off the drawing, a far station's drawing, or a plan with two lots.
- **Each rule is load-bearing:** taking out any of these fails a test:
  - the corner by place, its square test, its neighbours, its one-mark rule, or its need for the other lines to draw it;
  - drawing a second stroke once, matching it by both neighbours, counting only lines that are drawn, or never counting another second stroke;
  - the join at one mark, its distance, its line-ends-only rule, or its angle;
  - the outside figure, its limit, its "only smaller", its one-lot rule, or its drawing by the plan's own lines.
- **The sixth production read, replayed in production's order:** the corner settled at 2, 1-2-4-5 = 249.16 m², no doubt, with the printed plan's lines.
- **Every saved read of both real jobs, replayed:** the same plans as before. The sixth read's merged record (no places) gives a wrong lot, now doubted.
- The full suite passes (5,876 tests). `tsc` and `eslint` are clean.

## What two fresh reviews found, now fixed and tested

- **The first version** settled a numberless corner by coordinates: a surveyed point joined to both its neighbours, square between them.
  - A rectangle's far corner fits that too, so a house's or a fence's corner could move to the wrong point and its walls drop silently.
  - It also joined any two points within 0.25 m, so a wall's two faces could join and replace a drawn side.
  - The corner is now settled where it's drawn, and only line ends within 0.15 m join.
- **The second review found four more faults:**
  - a second stroke matched by one neighbour could take down the lines it rests on;
  - the lines that drew the point were said to turn a corner;
  - a free-standing half-brick wall's faces joined at both ends;
  - a house's corner could settle to a boundary peg drawn beside it.
- **What changed:** a corner now needs the read's other lines to draw it, it's matched by both neighbours, second strokes never count as drawing a leg, and a mark's two lines must leave it at an angle.

## Next

- Generate the second job again on production once live, and compare it with the printed plan.
- Still open:
  - a line keeps no places once its read is settled;
  - the south side's two words;
  - post boxes as CP;
  - station and backsight marks;
  - EP drawn.
