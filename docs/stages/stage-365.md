# Stage 365: the plan edited by hand

The owner (2026-12-19), "Manual Survey Plan Editing and Drawing Tools (Essential Feature)": after Farbaek draws the plan, the surveyor must be able to change it by hand with professional tools. "Implement this as a fully functional editing engine integrated with the existing plan-generation system, not simply a visual interface with non-functional buttons."

The decision is [ADR 0373](../adr/0373-a-plan-edited-by-hand.md), and how the editor works is in [CAD_ENGINE.md](../survey/CAD_ENGINE.md). This stage is on top of stage 364 and is merged after it.

## What is built

| The brief asked for | What there is |
| --- | --- |
| Move and adjust lines | Pick a line, then drag it, one of its sides or a corner; or type a side's length or bearing and choose which end stays |
| Draw and delete lines | Line, outline, rectangle and curve, by tapping, snapping or typing a distance and bearing or coordinates. Delete, with one step of undo |
| Edit points | Add, name, move and remove drawn points; put a moved corner back on its surveyed point. Surveyed points never move |
| Connect points and edit boundaries | Lines and lots through any points; a corner added to or taken out of a side; lines sharing a corner follow or stay |
| Words and dimensions | Words anywhere on the sheet, and dimension lines between two points |
| Undo and redo | Every edit is one step; a drag is one step; the stack stays after a save |
| Snapping, guides, grid, measuring | Points, crossings, middles, square to a line, guides, lines and the grid, each with its switch; distance, bearing, angle, total and area |
| The assistant checks manual edits | "Check my changes", "What's wrong with this point?", and the sides of a picked line or lot, by tested rules with no AI |
| Accuracy | Every figure worked out again; areas before and after said; a lot with a drawn corner holds approval until the surveyor says it is right; the original survey and every version kept |

## Verified

- **The whole test suite:** 6,988 tests passed and 20 were skipped, none failed (707 files, 2026-12-19). Type check and lint are clean on the changed files.
- **Random editing:** 14 tests move, add and remove corners at random and check that no other line or lot changed, that no surveyed point moved, and that undo gives back exactly what was there. They also ran once at 900 random plans of 12 edits each.
- **In a browser, on the Sample (1440 by 900, dark, and 375 by 812):** drawing a point and a line, adding a corner, dragging, undo and delete, with the words the editor shows after each.
- **The Survey journey** on the local demo: 9 steps, all passed.
- **A second reader went through the editor's code** and found 11 faults, all fixed: among them a right press that drew a point, a delete that could remove something else after the plan had changed under it, and worked-out corners that moved when the line beside them changed. Each has a test or was tried again in the browser. Saving in the middle of an edit has a fix and no browser check: the Sample doesn't save.

## Not verified

- **On production,** and on the surveyor's PC (Windows 7, Chrome 109).
- **With a real project's plan.** Everything above was tried on sample data.
- **Saving from the browser.** The Sample doesn't save, so the save after an edit by hand was tested only in code.

## Next

- Stage 366: an old plan read in the assistant and merged into the plan that is open.
