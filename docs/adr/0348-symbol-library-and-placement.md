# ADR 0348: The symbol library and symbols placed by hand

- **Status:** accepted (stage 346, 2026-12-01)
- **Builds on:** ADR 0346 (field points checked on the plan), ADR 0347 (corrections to surveyed points), ADR 0249 (a symbol given to a point), ADR 0275 (a plan over several sheets).

## Context

After Generate Plan a surveyor often needs a symbol the field codes didn't give: a bench mark at a station, a culvert across a drain, a gate in a wall, an electric post the sketch shows. The owner asked for a symbol library beside the plan, placement by tapping the drawing, and full control afterwards (move, turn, resize, delete, hide, undo), kept apart from the field data, with freedom to design it as experienced surveyors would want.

What was there:

- **Nothing could be placed freely.** Only text labels moved, by a paper offset (`labelOffsets`).
- **The one kind of symbol** was a code given to a surveyed point (`doc.symbols`, stage 241), drawn as a small circle or a circle with a cross.
- **The DXF** wrote such a symbol as a POINT and its words, with no shape.
- **A new layer id** in the plan document would stop every stored plan parsing (zod's enum records are exhaustive), as stage 344 found.

What the sources say (read 2026-12-01: DSR chapters XII and XXII from survey.gov.lk, Carlson's and Civil 3D's manuals, the survey skill's `abbreviations.md`):

- **Drawn shapes for some symbols** (annex 10, layer OBJ-MAN-MADE):
  - the bench mark: a bar with three strokes fanning down, the height beside it;
  - the surface monument: a square with a dot;
  - the geodetic control point: a square with a cross;
  - the culvert and the bridge;
  - the gate and the gateway.
- **Station sizes on paper** (§12.29): a trig station is a 3.0 mm triangle; a primary traverse station a 2.0 mm square, a secondary one a 2.0 mm circle.
- **Most point features are written as a code only** (layer POINT-FS): EP, TP, TFP, Mh, SP, V, Tr, kmP, the boundary marks. On a printed plan that's a dot with the code beside it, as the owner's father confirmed.
- **Text keeps its size on paper** at any scale (§22.3.1). CAD tools do the same for symbols: Civil 3D's "use drawing scale", Carlson's scaler, MicroStation's annotation cells.
- **Carlson turns a symbol to the nearest line,** along it or across it (culverts), and builds a legend from what the drawing uses.

## Decision

- **A plan setting, `placedSymbols`:** whether they're shown, and the symbols. Absent until the first, so every earlier plan parses, draws and hashes as it did. Each symbol has:
  - its library id;
  - where it stands: a surveyed point, which it follows if the point is corrected (ADR 0347), or grid metres to the millimetre;
  - its turn, in degrees clockwise from grid north, which is the turn on paper since the sheet is drawn north-up;
  - its size, 0.5 to 3 times the library's size on paper;
  - its words, up to 24 characters. Left out, they're the library's usual words, worked out each time it's drawn: a bench mark's height follows its point when the symbol moves or the point is corrected. Typed, they're the surveyor's own; empty is none;
  - whether it's hidden.
  - At most 500 per plan.
  - Removing the last one takes the setting away, so the plan hashes as before any was placed.
- **Never a surveyed point, line or measurement.**
  - A symbol is presentation only. It doesn't change the plan's extent: `drawnPointIds` doesn't include it. A new kind of symbol takes a row in the Reference, as a new code does, and that row takes its room from the drawing.
  - A point it stands at is in `usedPointIds`, so the approval covers that point's coordinates and a save checks it's in the project.
- **The library** (`src/core/survey/symbols/library.ts`): 38 symbols in six groups, each drawn in millimetres round its insertion point. The same parts draw the library's picture, the sheet, the PDF and the DXF block. Every entry says where its drawing comes from:
  - **official**: as the Survey Department draws it, with the reference;
  - **official code**: the Department's code, written beside a dot as printed plans do;
  - **surveyor**: as the owner's father's plans draw it;
  - **farbaek**: no standard drawing was found (one, a drawn tree), and the library says so.
  - Two of the annex's drawings are read from the order of its words: which drawing is the bridge and which the culvert, and that the dotted bench mark is the fundamental one. Their entries say so.
- **Boundary and control marks only at a surveyed point.** A boundary stone or a bench mark drawn where nothing was measured would be a false statement on a legal plan. The library refuses it with that reason.
  - A point already drawn as the same code (an EP shot shows EP) isn't given it twice, and one point holds a symbol once.
- **Placing it:**
  - A symbol chosen in the Symbols tab (beside Points, in the panel beside the drawing) starts placement mode.
  - Each tap on the drawing places one, as CAD's insert repeats, until Done or Esc.
  - It snaps to the nearest surveyed point within 14 screen pixels (anchored to it), else onto the nearest line on the ground within reach, turning along it (a gate) or across it (a culvert, a bridge), else stays where it was tapped.
  - Lines on the ground are boundaries, walls, fences, drains, roads, buildings and utilities. Never a leader's arrow, a dimension, a clitch or the frame.
  - Alt, or the bar's switch, places without snapping. A faint preview follows the mouse.
  - What a tap did, or why it was refused, is said over the drawing, never above it: a line appearing above would move the drawing under the next tap (found in the browser check).
  - "Place a symbol here" on a point's card in the Points tab aims the library at that point.
- **Editing one** (Selected tab):
  - where it stands, to the millimetre, or "Free it from the point";
  - its turn: typed, 15° at a time, or along or across the nearest line;
  - its size and words;
  - its eye, "Place another like this", and Remove in two presses.
  - Dragging moves it with the same snapping. A mouse drags at once; a finger only once it's selected, as for labels.
  - Delete removes it. Every change is one undo step.
- **Drawn** on a scene-only layer, `SYMBOLS`, on every sheet any part of it reaches, clipped there as a line is:
  - their room is kept in the label placer before the plan's words, so nothing is written over a symbol;
  - they're drawn after the lines and lots, so a gate's paper mask opens the wall under it, and before the corners and marks, which it never hides;
  - their words are placed last, and dragged like any label.
- **The Reference** lists a coded symbol by its code, with the plan's own code list's meaning where it has one, and a drawn one by its picture and name, in both templates.
- **The DXF** (R12):
  - one block per symbol used, drawn in mm, y up;
  - each symbol an INSERT on layer `SYMBOLS` at its grid place, rotation `-turn`, scale `size × plan scale / 1000`, so it plots at the PDF's size;
  - its words on `SYMBOL_WORDS`;
  - only while shown, never the hidden ones.
  - R12 has no entity that hides what's under it, so a gate's opening stays drawn in the wall in CAD.
- **Checks** (information, nothing held back):
  - how many are placed by hand away from surveyed points, since they show where something is, not a measured position;
  - one outside every sheet's drawing, which doesn't print;
  - one this version doesn't know, drawn as a box with its id (a warning);
  - one at a point that isn't in the project, which isn't drawn (a warning).
- **One mode at a time:** starting a line or choosing a point ends placing. A symbol at a surveyed point stands for that point when a point is wanted (drawing a line, choosing one, the Points tab); its tap target is under the drawing, so the point and the symbol's words over it are tapped themselves.
- **A hidden symbol isn't a use of its point,** so with "only points not on the plan" the point's X is drawn.
- **History** says what was placed, moved, turned or sized, given words, hidden or removed, by name and place.

## Consequences

- A surveyor adds what Generate Plan missed without regenerating, and the PDF, the DXF and the approval carry it.
- Surveyed data stays as it was: a symbol never moves a point or a line, and a point it stands at keeps its field record (ADR 0347).
- **Not done here:**
  - the voice assistant placing symbols;
  - symbols sized on the ground, such as a tree's canopy to scale;
  - per-category hiding.

## Verified

- `src/core/survey/stage346.test.ts`, 24 cases (5 from a fresh review: a bench mark's height following its point, hidden symbols and their points, a gone point, a symbol across two sheets, a gate's paper under the corners):
  - the setting's absence and limits, and the approval;
  - the library's entries, sources and room, and its search (Sinhala codes too);
  - where a symbol may go, snapping, and turning to a line;
  - drawing at two scales, turned and sized, following a corrected point, hidden and switched off;
  - words kept clear both ways;
  - the Reference;
  - DXF blocks and INSERTs;
  - the checks, History and the Points tab.
- Survey, server, app, component and design tests pass (3,425); `tsc` and `eslint` are clean.
- In the browser (a temporary local page with the editor on the sample, since the Sample is read-only):
  - an electric post placed free;
  - a gate snapped onto a boundary and turned 2.9° along it (on the line to the millimetre);
  - a bench mark refused off a point, then placed at point 5 with its height;
  - its turn, size, hide, Delete, undo and redo;
  - a post dragged onto a corner and pinned to it.
  - The Sample's tab browsable at 375 px in dark, with placing turned off and the reason shown.
  - After the review: "Draw a line" ending placing, and a tap on a point under a bench mark taken as the point.

## Not yet verified

- On production on a real plan: place, save, reopen, export the PDF and the DXF, and open the DXF in CAD.
