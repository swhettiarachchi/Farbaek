# Stage 346: the symbol library, and symbols placed by hand

The owner asked for a symbol library beside the generated plan, and for placing any missing survey symbol on the drawing by tapping where it goes. Symbols can then be moved, turned, resized, deleted and hidden, with undo, saved with the plan and exported. The owner gave freedom over the design. The decision is ADR 0348.

## What was done

- **The library:** 38 symbols in six groups, each with the source of its drawing:
  - control and stations: trig station, bench mark, fundamental bench mark, surface monument, geodetic control point, primary and secondary traverse station, instrument station;
  - boundary marks: L, RL, BP, M, St, N, BS, CP, IR, AL, FL, RDM;
  - utilities and fixtures: EP, TP, TFP, Mh, SP, V, WT, PB, TCB, RR, kmP;
  - water and crossings: well, culvert, bridge;
  - gates: gate, gateway;
  - trees: Tr, and a drawn tree (Farbaek's own drawing, said so).
- **The Symbols tab** beside the drawing: search by name, code or Sinhala code, each symbol's picture, the symbols on the plan with their eyes, and one switch for all.
- **Placing:**
  - each tap places one, until Done;
  - it snaps to surveyed points, then to lines on the ground, turning along or across them;
  - a faint preview follows the mouse;
  - boundary and control marks only at surveyed points;
  - what a tap did is said over the drawing.
  - "Place a symbol here" on a point's card in the Points tab.
- **Editing:** where it stands to the millimetre, turn, size, words, eye, another like it, Remove; dragging, Delete, undo and redo.
- **Drawn** on the sheet, the PDF and the DXF (blocks and INSERTs), and listed in the Reference.
- **Also:** the checks (by hand, outside the drawing, unknown) and History.

## Found in the browser and fixed

- **Six tabs didn't fit the panel** and the page scrolled sideways. Tabs now size to the panel and their words.
- **A gate snapped onto a leader's arrow.** Snapping now takes only lines on the ground.
- **A refusal said above the drawing moved it** under the next tap. What a tap did is now said over the drawing.
- **"Trigonometrical station" spilled out of its tile at 375 px.** It's "Trig station" now, as the DSR says, and long names wrap.

## After review

A fresh review found nine faults and two smaller ones, each fixed, the main ones tested:

- **The Selected tab's fields went stale** after a drag or an undo, and leaving one put the old value back. The editor is drawn afresh when the symbol's place or turn changes.
- **A bench mark's height didn't follow its point** when moved or corrected. Words not typed are worked out each time it's drawn.
- **Placing took over drawing a line and choosing a point.** One mode at a time now.
- **A point under a symbol couldn't be tapped.** The symbol's target is under the drawing, and a symbol at a point stands for it when a point is wanted.
- **A gate's paper could hide a corner or mark.** Symbols are drawn before the corners and marks.
- **A symbol across the line between two sheets** was drawn on one only, cut in half. It's drawn on both, each its own part.
- **The wording said a symbol never changes the scale.** A new Reference row takes room from the drawing, as a new code's does: said so now.
- **A symbol whose point is gone** was said to be off the drawing. It has its own warning.
- **A hidden symbol hid its point's X** with "only points not on the plan". It isn't a use now.
- **Smaller ones:** a drag that changed nothing added an undo step; placing while all are switched off placed an unseen symbol (now shown again, and said).

## Verified

- `src/core/survey/stage346.test.ts`, 24 cases.
- Survey, server, app, component and design tests pass (3,425); `tsc` and `eslint` are clean.
- In the browser, with a temporary local page holding the editor on the sample (the Sample itself is read-only): placing free, on a line and at a point; turn, size, hide, Delete, undo, redo; dragging onto a corner.
- The Sample's tab at 375 px in dark: browsable, placing turned off, the reason shown.
- After the review: "Draw a line" ends placing, and a tap on a point under a bench mark is taken as the point.

## On production

- #404 merged 2026-12-01 at 12:40 UTC. Production serves build `31cd926f2bf1`, the id of the merge `c9374c2a`.
- On the yagoda3 live-19 test copy, signed in:
  - an electric post placed free inside the lot;
  - a gate tapped on the masonry wall, snapped onto it and turned 24.4° along it;
  - a bench mark placed at corner 1;
  - all three drawn, and the Reference listing Electric Post, Gate and Bench mark;
  - saved as version 4, then reloaded: all three still there;
  - History, comparing version 3 with 4, said each was placed;
  - removed with Delete and saved as version 5, so the copy is as it was.

## Not yet verified

- The PDF and DXF of a plan with placed symbols on production. Live-19 can't be exported: its lot has no label and Farbaek's own check doubts it, and both stop export (409). The exports' contents are tested in `stage346.test.ts`.
- The DXF opened in CAD.
