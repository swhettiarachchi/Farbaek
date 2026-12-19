# ADR 0373: A plan edited by hand, with the survey's own points never moved

- **Status:** accepted (stage 365, 2026-12-19)
- **Builds on:** ADR 0201 (one engine for the sheet, the PDF and the DXF), ADR 0270 and ADR 0272 (points worked out from others, kept as recipes), ADR 0347 (an audited correction beside a surveyed point), ADR 0372 (the assistant's own area).

## Context

The owner's brief of 2026-12-19, "Manual Survey Plan Editing and Drawing Tools (Essential Feature)": after Farbaek draws the plan, the surveyor must be able to put it right by hand. Move, draw and delete lines; add, move and remove points; connect them; edit boundaries; shapes, words and dimensions; undo; snapping, guides, a grid and measuring; and the assistant checking what was done. "Implement this as a fully functional editing engine integrated with the existing plan-generation system, not simply a visual interface with non-functional buttons." And: "Never invent coordinates or measurements to make the geometry appear correct."

Until now a line could only run through points that were surveyed or worked out from surveyed ones, and nothing on the sheet but a label could be dragged.

The hard part is not the tools. It is that a plan is evidence. A corner dragged two metres must not look like a corner that was surveyed there.

## Decision

### A moved corner is a new point

- **A surveyed point never moves.** Dragging a corner, typing a side's length or drawing a line into open ground makes a **drawn point** (`D1`, `D2`…), kept in the plan's document with its coordinates to the millimetre, how it came to be there (put on the sheet, typed, or a distance and bearing typed) and which surveyed point it stands in for. The surveyed one stays in the survey, and one press puts the corner back on it.
- **Correcting the survey itself** is still the Points step's audited correction (ADR 0347). That is for a wrong measurement; this is for the plan.
- **Every figure is worked out again** from where the points are: bearings, distances, areas, the schedule, the PDF, the DXF and the SVG. Nothing on the sheet is typed over.

### The checks know

- A **lot with a drawn corner** holds approval until the surveyor says it is right as drawn. Their word is kept against that corner at that place: moved again, it is asked again (`drawn.ts`).
- Other drawn points are said once and stop nothing. Words put on the sheet by hand aren't points of the plan.
- After each edit the sheet says in a sentence what it did: how far the corner moved, each lot's new area and by how much, and any check it raised or settled.

### One set of rules for every way in

- `manual.ts` holds every edit as a function from a document to a new one, or a reason why not. The mouse, the finger, the typed field and the Delete key all go through it. Lines that share a corner follow together or stay, as the surveyor chose.
- `snap.ts` decides where a press lands: a point, a crossing, a middle, square to a line, a guide, a line, the grid, or where it is. Each kind can be switched off, and what it caught is said beside the pointer.
- `hand-tools.ts` is the tools themselves, place by place, with no screen in it.
- One edit is one step of undo. A drag is one edit.

### The tools

Select, line, outline, rectangle, curve, lot, point, words, dimension and measure, in a strip beside the sheet (above it on a phone). Each has a key. While one is in hand its bar is under the sheet, with the next thing to do in one sentence and the places to type: a distance and a bearing, or coordinates. Nothing covers the drawing but one line about what is picked and one about what just changed.

### The assistant checks it

- **"Check my changes"** sets the plan beside its last saved version with no model: each change in words, the checks that came up with it, and words with a measure typed beside a side that moved, which don't follow their line as the sheet's own figures do.
- **"What's wrong with this point?"** looks at one point by rules a surveyor could check with a pencil: two marks in one place, one far from all the rest, a line that turns back at it, a boundary that stops crossing itself once it changes places with its neighbour or leaves.
- **A line or lot picked** is given side by side from its points' coordinates, with which ends are drawn and which are surveyed.
- It brings this up by itself only when a check came up with the changes.
- It moves nothing. The model is told these two kinds of answer exist and no more.

### Trying it on the Sample

The Sample and the demo can be edited on the screen, so the tools can be tried before there is a survey. Nothing there is saved, and the sheet says so.

## Why not the obvious alternatives

- **Let the surveyed point move, and log it.** The record of the survey would then differ from what the instrument measured, on every plan that uses the point.
- **Drawn lines as loose graphics over the sheet.** They would have no bearing, no area and no checks, and wouldn't be in the DXF's layers.
- **Ask before every drag.** A surveyor would turn it off. Undo and a check that holds approval say the same thing at the right time.
- **A CAD library.** The measured candidates bring their own document model, and the sheet's is the one the PDF and the DXF are made from.
- **Let the model find what is wrong.** It would give a confident guess about a coordinate. The rules give a reason that can be checked.

## Consequences

- **A new tool or edit** is a function in `manual.ts` or `hand-tools.ts` with its tests, and the screen only calls it.
- **A drawn point can be anywhere a surveyed one can** in a line, a lot, a road, a dimension or words. It can't be one a strip or a worked point is measured from without saying so.
- **A plan holds** at most 1,000 made points, 300 lines and 60 lots.
- **Typed words don't follow a line.** The assistant finds the ones with a measure in them; it doesn't rewrite them.
- **No migration.** Drawn points are part of the plan's document, and each saved version has its own.
