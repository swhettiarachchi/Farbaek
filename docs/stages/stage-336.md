# Stage 336: reservation strips beside a road, and neighbours' details left off

The practising surveyor answered stage 335's questions about plan 2936. The decision is ADR 0339.

- **The strips' widths** come from the old plan or the deed.
- **The lot** runs to the strip's outer edge.
- **No strip** means one line.
- **Neighbours' walls and details** aren't drawn.

## What was done

- **`src/core/survey/strips.ts`:**
  - a reservation strip along a lot's side, with its width, words and source;
  - the lot's corners there worked out at the strip's outer edge (`construct.ts`, kind `strip`);
  - taken off, the lot goes back on its posts exactly;
  - its checks.
- **The plan:** `strips` in the document, the approval covering its posts. Lots are computed with worked-out corners (`view.ts`), and any other worked-out lot corner stops the plan.
- **The sheet** (`sheet/strips.ts`), **PDF and DXF:** the posts' line inside the strip, its words outside, and no number at a worked-out corner. The outer edge is never a line a wall is merged into.
- **The editor** (`strip-editor.tsx`): "Add a reservation strip along a lot's side", and a strip's own panel.
- **The comparison of versions:** strips added, taken out or widened.
- **`sketchintel/apply.ts`:** neighbours' details are left off what a sketch adds. That's a line carried past our corner, and a neighbour's wall continuing our boundary.

## Verified

- `sheet/stage336.test.ts`, 7 cases. `stage262`, `sketchintel` and `evaluate` tests updated to the new rules.
- **Job 2936, redrawn** with the strip along 1 to 2 at 0.306 m:
  - the lot is 252.93 m², exactly the 10.00 P on his print;
  - the road side reads as two lines, with "Res. for Drain";
  - the neighbours' lines are gone.

  Picture: `reports/Plan 2936 evaluation/strips-336.png` (untracked).
- **The first job's reads:** identical before and after.
- **Checks:** survey, server, AI, app survey and design tests pass (1,857). `tsc` and `eslint` are clean.

## Not yet verified

- The strip editor in a browser.
- A production run after the merge, with the strip added as the surveyor would.
