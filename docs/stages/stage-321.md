# Stage 321: a stroke with no word, drawn where worded lines run, is drawn once

Stage 320 went live (build 5aea2fb21b0d). The owner's second real job was generated again on production as the surveyor would (test project 1f0eaa92). The decision is ADR 0325.

## The live walk

- **The lot is the surveyor's for the second read in a row,** 1-2-4-5 = 249.16 m², with no doubt.
- **Every wall and fence as printed:** north MW, west WF, east WF, south MW, the road's far side WF.
- **Misreads corrected by place:** at the corner post 5, a 7 once and a 3 twice; the far post 9, read as 6 twice.
- **One extra line:** all three reads drew a wordless stroke 11-2 at the top of the west fence. It lies on the fence's own leg, and Farbaek drew it again as a line of unknown kind and asked about it.

## What was done

- **`src/core/survey/sketchintel/interpret.ts`:**
  - `wordless`, in `retrace`: a plain single stroke that nothing names, every leg of which a worded line that will be drawn runs, is drawn once by those lines and said on them;
  - `drawnLegs`: never a line crossing itself (`legsCross`, shared with the check that refuses one), never across a numberless corner;
  - the road's near side carries on along a boundary passing through the lot's corner (`carried`).

## Verified

- **`src/core/survey/sketchintel/stage321.test.ts` (synthetic):**
  - the stroke is drawn once and said on the fence;
  - it stays when a leg of it runs where no worded line does;
  - it stays when it's dashed, closed, or only another wordless line runs there;
  - a worded line is never taken away.
- **Each guard is load-bearing:** taking out any of these fails a test:
  - the rule;
  - its "plain single stroke";
  - its "closed";
  - its "no word";
  - its "worded cover";
  - its "won't be drawn";
  - its "not across a corner";
  - the road's carrying on through a corner.
- **The ninth production read, replayed:** the extra line is gone, and the plan is the print's lot and lines.
- **Every other saved read of both real jobs is unchanged.**

## What a fresh review found, now fixed and tested

- **Vanishing:** a worded line that crosses itself is never drawn, but it counted as drawing the leg, so a stroke beside it vanished.
- **Style:** a double, crossed or curved stroke, or one a habit names, was taken for a stroke with nothing to say.
- **Corners:** a line round a numberless corner counted as the straight leg between its numbers.
- **Roads:** the near side was carried on only along lines ending at the corner, so it shortened once the hook was gone. It now carries on along a boundary passing through.

## Next

- Generate the second job again on production once live.
- Still open: the road's far side running on to 7 on some reads, post boxes as CP, St at the corners, and the lot label, neighbours and road width from the deed.
