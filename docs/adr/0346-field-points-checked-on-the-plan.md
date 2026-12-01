# ADR 0346: Field points, checked on the plan and put away when done

- **Status:** accepted (stage 344, 2026-12-01)
- **Builds on:** ADR 0249 (the sketch's drawing, confirmed by the surveyor), ADR 0268 (a lot's corner or a line's point dragged onto another surveyed point), ADR 0227 (two looks).

## Context

The owner asked, in two messages with freedom over the design, for surveyors to check a generated plan against the field data:

- **Every surveyed point on the drawing** as a CAD-style X with its label, shown as soon as a plan is generated.
- **The field data beside the drawing,** to find missing, wrongly placed or wrongly connected points, and correct them.
- **Each point hidden or shown by itself,** then all of them hidden in one action for a clean final drawing, and shown again any time.
- **Data stays safe:** hiding never deletes field data or changes boundaries, lines, measurements or coordinates.
- **The list and the drawing stay in step,** with no regenerating.

What was there:

- **The sheet drew only some points:** lot corners, marks by their code and the sketch's numbers. A plain shot that's neither drew nothing, so a missed shot couldn't be seen.
- **The Points step was a bare table,** with no link to the drawing.
- **Visibility was per layer only.** A layer change changes the print.
- **New layer ids can't be added.** `doc.layers` is an enum-keyed record, which Zod 4 makes exhaustive, so every stored plan would stop parsing. A missing layer also counts as visible.

How surveyors work:

- **In CAD,** each point has a marker, number, height and description on layers of their own. The office checks the linework against the points and the field book, then switches the point layers off before plotting. The points stay in the file.
- **Coordinates are never dragged.** A wrong shot is observed again, or entered again under a new number, and the drawing is reconnected to it.

## Decision

- **A setting of the plan, `fieldPoints`:**
  - what it holds: shown or not, what's written beside each point (its number, number and code, number, height and code, or nothing), only the points the plan doesn't use, and points hidden one by one (at most 2,000, inside the plan's 512 KB);
  - absent means none drawn, so plans made before it draw, export and hash exactly as they did;
  - a new project and Generate Plan start with it shown (`newPlanDocument`); `emptyDocument` stays as it was, for the Sample, tests and a version that can't be read.
- **Drawn over the composed plan,** never inside it:
  - each front page records where its drawing is;
  - the plan is composed without the setting, then every surveyed point inside the drawing gets a thin X (1.2 mm) and its words, upright and in the sheet's muted ink, before the title block and panels;
  - so the plan's own items, labels, scale and checks are the same whichever way it's set, and a test proves it;
  - no number is written twice: a point the plan already numbers gets only its X;
  - field labels keep clear of everything by a placer of their own, and are never dragged.
- **What's shown prints** (the owner's choice, 2026-12-01). A warning says so on the Check and Export steps, with one press to hide them. It holds nothing back, so a check copy can be printed and approved.
  - While shown, the approval covers every surveyed point, since every one prints.
  - The DXF carries them while they're shown, as the drawing shows them, on layers `FIELD_POINTS` and `FIELD_LABELS`, and none while they're hidden. An export then holds nothing its approval doesn't cover: once hidden, a point imported after approval can't reach an approved plan's DXF.
  - More than 5,000 points to mark: none are drawn, and that's said on the plan and the Points tab. More than 2,000 marked: their numbers are left off the drawing, and that's said too.
- **The Points tab beside the drawing,** first in the plan editor, in every mode:
  - one sentence with real counts;
  - filters (All, Not on the plan, Needs a look, Hidden) and a search;
  - each point's row: what the plan does with it, its coordinates, and its eye;
  - "Points checked: hide them" and "Show the field points".
  - A row tapped brings its point into view; a point tapped on the drawing shows its row's card.
  - The toolbar has the same switch, for full screen on a phone.
- **What each point is,** from the plan every time, never stored (`field-points.ts`):
  - every use the plan makes of it;
  - whether it's on the plan;
  - the points within one mark of it (0.15 m), as two shots of one post;
  - a line's code with no line through it;
  - the findings that name it.
- **Corrections never move a surveyed point.** From a point's card:
  - "Use another point here", by typing a number or tapping a point; the editor's drag rules, now in core (`reconnect.ts`), cover lots, lines, road edges and marks;
  - "Take it off this line";
  - "Draw a line from here".
  - A wrong shot is imported again under a new number and used there; the original stays with its file.
  - A place on a locked layer is never changed. A place that no longer holds the point chosen (an undo since) is refused.
- **Someone who can't change the plan** (a viewer, the Sample) can show and hide the field points on their screen only, and is told so.
- **Elsewhere:**
  - The Points step lists what the plan does with each point, with a link that opens it on the drawing.
  - A point's findings link there too.
  - History says when the field points were shown, hidden or changed.

## Consequences

- **Plain shots are visible** on the plan for the first time. So are points the plan doesn't use and two shots of one mark.
- **Plans made before stage 344 are unchanged.** Their owners can show the field points from the Points tab.
- **Not done here:** a coordinate correction kept beside the original shot, as a new record. It needs a database change, and is for its own stage if the owner wants it.

## Verified

- `src/core/survey/stage344.test.ts`, 23 cases (5 from a fresh review: labels clear of the plan's words and each other, a point's own sheet over several sheets, too many points, locks and a changed place, the DXF only as drawn):
  - the setting's rules;
  - nothing else drawn changes, in both layouts;
  - an X at every point where its coordinates put it, and none at hidden ones;
  - no double numbers, and labels inside the drawing;
  - the empty plan;
  - the warning and the approval;
  - uses, near pairs and words;
  - reconnecting and taking off;
  - the DXF layers, History, and the checks' links.
- Survey, server, app, component and design tests pass; `tsc` and `eslint` are clean.
- Looked at in the demo workspace at 1280 and 375 px, light and dark: the tab, the switch, a row bringing its point into view, and the X's and labels on the drawing.

## Not yet verified

- On production with a real plan, after the merge.
