# Survey Studio plan editor

The plan editor is the Plan step of a project: [`plan-editor.tsx`](../../src/components/survey/plan-editor.tsx), drawn with [`sheet-svg.tsx`](../../src/components/survey/sheet-svg.tsx). It edits the plan's document, and the sheet is composed again from it after every change. Since stage 365 ([ADR 0373](../adr/0373-a-plan-edited-by-hand.md)) it draws and changes geometry too.

**One rule above the rest: a surveyed point never moves.** A corner moved by hand becomes a new point, named and marked as drawn, and the surveyed one stays in the survey.

## What it edits

| Kind of edit | Examples | What happens to the figures |
| --- | --- | --- |
| **How it looks** | Label places, layers, paper, scale, the title block's pieces | Nothing. The figures stay as worked out |
| **Words and fields** | The title, dates, boundaries, legend, notes, words on the sheet | Nothing on the geometry |
| **Lines and lots by hand** | Moving, drawing, joining, splitting, deleting; a side's length or bearing typed | Every bearing, distance and area that uses the line is worked out again |
| **Which points a line runs through** | Point numbers typed in order, on the Selected tab or the Lots step | The same |
| **The survey's own points** | | Never here. A wrong one is corrected on the Points step, kept beside the surveyed value with its reason ([ADR 0347](../adr/0347-audited-corrections-to-surveyed-points.md)) |

## The parts

| File | What it holds |
| --- | --- |
| [`construct.ts`](../../src/core/survey/construct.ts) | The points a plan makes: square corners, meeting points, offsets, strip corners, and `drawn` ones (their coordinates to the millimetre, how they came, the surveyed point they stand in for) |
| [`manual.ts`](../../src/core/survey/manual.ts) | Every edit by hand as a function: a document in, a document and a sentence out, or a reason why not |
| [`hand-tools.ts`](../../src/core/survey/hand-tools.ts) | The drawing tools place by place, the sides of a line, what uses a point |
| [`snap.ts`](../../src/core/survey/snap.ts) | Where a press lands, the grid, typed distances, bearings and coordinates, measuring |
| [`drawn.ts`](../../src/core/survey/drawn.ts) | What the checks say of drawn points, and what an edit did to the areas |
| [`sheet/own-points.ts`](../../src/core/survey/sheet/own-points.ts) | Drawing a point added by itself |
| [`assistant/look.ts`](../../src/core/survey/assistant/look.ts) | The assistant's "check my changes" and "what's wrong with this point" |
| [`draw/`](../../src/components/survey/draw/) | The screen: the tool strip, the bar under the sheet, the overlay while drawing, the panel for a picked line or point |

Nothing on the screen decides geometry. A new tool or edit is a function in `manual.ts` or `hand-tools.ts` with its tests first.

## The tools

| Tool | Key | Does |
| --- | --- | --- |
| Select | `V` | Picks what is tapped. Drag a line, one of its sides or its corners |
| Line | `L` | Through points or open ground, until Finish. Its first point again closes it |
| Outline | `O` | A closed shape |
| Rectangle | `R` | One side, then its depth, square to it |
| Curve | `C` | Three places: start, on the curve, end |
| Lot | `B` | A lot's boundary, then its name |
| Point | `P` | By a tap or by coordinates |
| Words | `T` | Where they are tapped |
| Dimension | `D` | Between two points, then how far off it stands |
| Measure | `M` | Distance, bearing, angle, total and area, drawing nothing |

While a tool is in hand, its bar is under the sheet: the next thing to do in one sentence, what the line is drawn as, the typed places (a distance and a bearing from the last place, or coordinates), take the last place back, and Finish. `Backspace` takes a place back, `Enter` finishes, `Escape` leaves.

**On a phone** the strip is above the sheet and the bar is two short rows, with the typed places behind "Type".

## Snapping, the grid and guides

- A press lands on a point first, then a crossing, a middle, square to a line, a guide from the last places, a line, and the grid. What it caught is said beside the pointer.
- Each kind is switched on its own under the sliders button, and kept in the browser. `Alt` (or `Option`) held lets go of all of them.
- The grid (`G`) is drawn on the ground at a spacing that stays readable, from 0.5 m to 100 m, and runs over the whole canvas.
- The reach is in pixels of the screen, so it is the same at every zoom.

## Changing a line by hand

- **Pick, then drag.** A line has to be picked before a drag moves it, so panning never moves anything by accident. A corner, a side or the whole line is dragged; what is under the pointer is told by the cursor.
- **Tap a picked lot or line again** to pick one side of it. The Selected tab then takes its length and bearing, and which end stays.
- **Lines that share a corner** follow it, unless the surveyor switches that off.
- **Putting back.** "Put it back" on a drawn corner that took a surveyed point's place.
- **Deleting** asks nothing, says what went with it, and is one step of undo. A surveyed point can't be deleted.
- **A locked layer** refuses every change and says where it is unlocked.

## What it says after an edit

One line over the sheet: what moved and how far, each lot whose area changed and by how much, and the checks the edit raised or settled. It has Undo beside it. It is drawn away from where the edit was.

## The checks

| Code | When | Holds |
| --- | --- | --- |
| `LOT_CORNERS_DRAWN` | A lot has a corner nobody surveyed | Approval, until the surveyor says it is right as drawn. Asked again if that corner moves |
| `LOT_CORNERS_DRAWN_KEPT` | They said so | Nothing |
| `POINTS_DRAWN_BY_HAND` | Other lines or points drawn by hand | Nothing |

The checks that were there (a boundary that crosses itself, overlaps and gaps between lots, a stated extent that differs, points very close together) run on the plan as edited.

## Pan and zoom

The view is a rectangle on the sheet in millimetres. The wheel and pinch zoom about the pointer, a drag on open paper pans, the arrow keys pan, `0` shows the whole sheet. When an edit makes the sheet lay itself out again (a line drawn far out changes the scale), the same ground stays in view.

## Undo, redo and versions

- A stack of whole documents. Typing in one field is one step; a drag is one step; an assistant's change is one step.
- `Ctrl+Z`, and `Ctrl+Shift+Z` or `Ctrl+Y`.
- Saving writes a new version. The editor stays open across a save with its undo, its view and its tool.
- The History step lists every version, sets one beside the one before it in words (a drawn corner by its name and how far it moved), and brings an earlier one back as a new version.

## The assistant and hand edits

- **"Check my changes"**: each change since the last saved version, the checks that came up with it, and words with a measure typed beside a side that moved. Those words don't follow a line; the sheet's own figures do.
- **"What's wrong with this point?"**, for the picked point or one named: its coordinates, what uses it, and the doubts the rules find with the reason for each.
- **"What are the dimensions of this boundary?"**: each side from its points' coordinates, and which ends are drawn.
- All three are tested rules and work with the AI off. The assistant moves nothing.

## Who can

- **On the Sample and in the demo** everything can be tried on the screen and nothing is saved.
- **Someone who can't change the plan** gets Measure, zooming and picking.

## What goes out

Drawn points are ordinary points to the engine: the PDF, the SVG, the DXF, the schedule and the Excel file are made from the same document. In the DXF a point added by itself is on a layer of its own, so it is never taken for a surveyed one.

## Limits

- 1,000 made points, 300 lines, 60 lots, 500 points in a line, a side of 10 km at most.
- Typed words with a figure in them don't follow a line. The assistant finds them; the surveyor changes them.
- SVG draws the sheet. A very large topographic drawing would need another renderer, and any new dependency needs the owner's approval.
- Nothing is imported as a backdrop to trace over.
