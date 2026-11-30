# ADR 0335: Clitches, the ownership marks across a boundary

- **Status:** accepted (stage 332, 2026-11-30)
- **Changes:** ADR 0269 (drafting as practising surveyors do): the S-shaped tick it drew beside every wall's code is no longer drawn by itself. ADR 0273 (dimension lines) is the pattern followed.

## Context

The owner sent a photo of the father's print of plan 2936. The father is a practising licensed surveyor. The owner gave his rules for a Sri Lankan drafting convention, the clitch (ownership mark):

- **A half clitch** says the boundary belongs to one side: the side its half piece is drawn on. Its direction and orientation matter, and it must never be reversed by itself.
- **A full clitch** says the boundary belongs to both adjoining lands together. It's the complete symbol, never a half.
- **A building in a lot, and a well (lida),** take a full clitch.
- **The surveyor decides:**
  - The surveyor chooses the ownership and the symbol's direction and place.
  - Ownership is never guessed.
  - A half is never turned into a full by itself.
  - Anything uncertain is put to the surveyor.

On the print the S's cross the road reservation line beside MW and WF, and the road's far side. Two halves are ringed, on the lot's two long walls.

Stage 261 (ADR 0269) had measured that S on a practising surveyor's plan and drawn it as a tick beside every wall's code while walls were lettered small (`wallTicks`). Drawn by itself on every wall, it said each wall was shared. Nobody had decided that.

No published source names the convention (a search on 2026-11-30 found none). It's recorded as this surveyor's practice (STANDARDS_RESEARCH.md S18b).

## Decision

- **A clitch is part of the plan:** `clitches?: Clitch[]` in the document, absent until the first, so earlier approvals stand (`src/core/survey/clitch.ts`). It takes three shapes:
  - a half on a line: two surveyed points next to each other on a line the plan draws, where along them (0 to 1), and its side, left or right looking from the first to the second;
  - a full on a line;
  - a full on a well, with where on the rim it crosses, as a bearing from the well's centre.
- **The schema holds the rules:**
  - a half always carries its side;
  - a full never does;
  - a well's is always full;
  - a line clitch needs two different points.
- **Tied to points, never to a line's id.** Reversing, splitting or redrawing a line, or a sketch read again, keeps the clitch on its two points and its side. Its line is found every time:
  - a building's side first;
  - then any other line;
  - then a lot's side;
  - then a road's edge.
- **Whose land a side is:**
  - the lot whose outline holds a place just off the line;
  - else the adjoining land labelled beside that leg;
  - else "the land on the left looking from 2 to 4".

  The editor and the comparison say it in those words.
- **Drawn from the ground every time** (`sheet/clitches.ts`, both layouts):
  - It uses the shape of the S stage 261 measured. A half reaches 0.85 of the plan's small lettering from its line, and the whole S twice that, on paper at any scale, times its size. That's measured on his print of plan 2936: a half about as far from its line as the wall's code is tall.
  - Left is worked out on the ground and carried to the page, so a new scale, paper, orientation or several sheets keeps it on its land.
  - A line drawn as the lot's side it runs along has its clitch on that side.
  - It's drawn on its line's layer, so it hides and locks with the line. A well's is on Boundary marks.
  - Labels keep clear of it. The PDF draws the same strokes.
- **In the DXF:** the same strokes on the same layers, at the sheet's size turned into ground units.
- **In the editor** (Selected tab):
  - **Adding:** "Add a clitch", on a line by its two point numbers, or on a well. Half or full must be pressed, and a half's side is chosen from the two lands by name. Nothing is chosen for the surveyor. A building's side or a well offers full only.
  - **Selected on the sheet:** it says what it says. Then:
    - Half and Full change it, each a press. Making a full one half asks whose land the half goes on, and nothing changes until the surveyor answers.
    - Its place along the line, its hooks turned the other way, and its size.
    - Remove.
- **The checks** (`clitch-checks.ts`) say, and never settle:
  - **A clitch that can't be drawn stops export and approval,** whether its line is gone, a point is gone, or its well isn't drawn as one. A clitch says whose a boundary is, so it isn't dropped quietly.
  - **A half on a building is a warning,** and it stays half.
  - **Two clitches on one line that say different owners hold the approval.** Different owners are opposite halves, or a half and a full. Two that say the same, kept either way round, don't.
  - **A plan that letters walls small and has a wall without a clitch is told once,** as information, that the S isn't drawn by itself any more.
- **The comparison** names each clitch added, taken out, given another owner (kind or side), or drawn differently.
- **The approval** covers its points, and constructed corners count as the points they're worked out from.

## Consequences

- **Lettering walls small still letters them small, with no S.** An approved plan that had the S prints without it. Its checks say why and ask the surveyor to add each wall's clitch.
- **Reading clitches from field sketches is stage 333.** The reads will offer them for a press, never draw them by themselves.

## After review

A fresh review of the commit found seven real faults, each fixed and tested:

- **A clitch on a curved leg was worked out on its chord,** so a half could print across the wrong side of the curve. It isn't drawn on a curve now, and `CLITCH_ON_CURVE` stops export and approval.
  - The editor doesn't offer a curved leg.
  - A read on one says why it can't go on.
- **A clitch moved onto the lot's side by a rule of its own.**
  - A dashed fence drawn as itself, 0.2 m inside, had its half drawn on the boundary, on the wrong side of the fence.
  - A building's side drawn as the boundary had its S beside the line, not across it.
  - Now one rule, `drawnAsSides` in `sheet/draw.ts`, decides for the line and its clitch.
- **Both side buttons could read "Lot X"** for a wall well inside a lot. When both sides are one land, each is now said as its side of the line (`landsBeside`).
- **A corner worked out from surveyed points that a clitch stood on was pruned with its building.** The save was then refused. It's kept while a clitch uses it, and the clitch is said to have lost its line. The comparison names it "corner".
- **The DXF drew no well rim under a well's clitch.** It draws one now.
  - The DXF's clitch is as tall as the DXF's own small lettering (1.9 mm at the plan's scale), like its other small text, not the sheet's.
- **A half on a wall drawn as the lot's side and one on that side itself weren't compared.** They're compared now as the one printed line.
- **Smaller faults:**
  - a clitch on two shots of one place was dropped quietly; it's now said;
  - Half stayed pressable with the line gone;
  - the well's bearing box kept a value it didn't save.

## Verified

`sheet/stage332.test.ts`, synthetic, 17 cases:

- the schema's rules, and that the approval changes with a side;
- each line kind, the lands named;
- a half on its side only, the same with the points kept the other way round;
- a full across the line, the same height at 1:200 and 1:500;
- its place along the line, its hooks turned, its size;
- its line's layer hidden;
- a well's on its rim;
- every check;
- the DXF's layer, side and height;
- the comparison.

`stage261.test.ts` now checks that no S is drawn by itself.
