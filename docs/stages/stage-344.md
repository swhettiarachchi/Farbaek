# Stage 344: field points, checked on the plan and put away when done

The owner asked for every surveyed point to be on the generated plan as a CAD-style X with its label, and for the field data beside the drawing. The surveyor checks each point, corrects what's wrong, then hides the markers for a clean final drawing. The owner gave freedom over the design. The decision is ADR 0346.

## What was done

- **A setting of the plan,** `fieldPoints`, absent on every plan made before. New plans and Generate Plan start with it shown.
- **Drawn over the composed plan:**
  - an X at every surveyed point, with its number (or number and code, or number, height and code);
  - upright, in muted ink;
  - a number never written twice;
  - nothing else on the plan changes.
- **The Points tab,** first beside the drawing:
  - one sentence with counts, then filters and a search;
  - each point's row, with what the plan does with it and an eye;
  - "Points checked: hide them" and back;
  - in step with the drawing both ways.
- **Corrections that never move a point:** "Use another point here" (typed or tapped), "Take it off this line" and "Draw a line from here". The editor's drag rules are now in core (`reconnect.ts`).
- **What prints:** the field points, while shown, with a warning on Check and Export and one press to hide them. The DXF carries them on their own layers while they're shown, and none once hidden.
- **Also:**
  - the Points step's status column and links;
  - a point's findings link to the point on the drawing;
  - History says what changed;
  - viewers can switch the field points on their screen only.

## After review

A fresh review found five faults and a few smaller ones, each fixed and the main ones tested:

- **Field labels never moved aside:** the frame and long lines were kept clear of as whole shapes, covering the drawing. Lines are now kept clear of stroke by stroke.
- **"Show it on the drawing" opened the wrong sheet** of several when a point's X wasn't drawn. A point's sheet is now the one whose drawing it falls in (`placeOnSheets`).
- **Over 5,000 points, nothing was drawn and nothing said.** It's said on the plan and the Points tab, as is numbers left off over 2,000.
- **The Points tab got round layer locks,** and could replace a different point after an undo. Both refused now.
- **Smaller ones:**
  - the DXF carries field points only as the drawing shows them;
  - an error stayed under the next point picked;
  - many points at one spot were slow;
  - a point's sketch finding lost its link to the sketch.

## Verified

- `src/core/survey/stage344.test.ts`, 23 cases. Survey, server, app, component and design tests pass (3,186). `tsc` and `eslint` are clean.
- Looked at in the demo workspace, at 1280 and 375 px, light and dark:
  - the Points tab and its switch;
  - a row tapped bringing its point into view (on a phone, scrolling back to the drawing);
  - the X's and labels.

## Not yet verified

- A real plan on production after the merge: Generate Plan, check every point, hide, export.

## Open

- **A coordinate correction kept beside the original shot,** as a new audited record. It needs a database change: a stage of its own if the owner wants it.
