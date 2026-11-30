# Stage 326: a line shorter on paper than its word isn't lettered

Stage 325 went live (build ba8b95602f31). The owner's second real job was generated again on production (test project 5fa4dc81). The decision is ADR 0329.

## The live walk

- **The lot is the surveyor's for the fifth read in a row:** 1-2-4-5 = 249.16 m².
- **Every wall and fence word is as printed:** south MW, north MW, west WF, east WF, the road's far side WF, and MW on the wall stub above corner 2.
- **The electric post at 3 is drawn,** from the EP written beside its number.
- **One stray word:** a stroke one read drew between 6 and 5, two shots of the south-east post 12 cm apart, put WF on corner 5.

## What was done

- **First tried:** leaving such a stroke out of the interpretation. A fresh review found it can be what closes a lot or a house, and showed lots and rooms lost (below). Taken back.
- **`src/core/survey/sheet/draw.ts`:** an open line whose length on paper is less than its word's width isn't lettered. The line is drawn and keeps its code in the Reference and the DXF.

## Verified

- **`src/core/survey/sheet/stage326.test.ts` (synthetic, 2 tests):**
  - the 12 cm stroke is drawn but not lettered at 1:500, and a 2 m wall stub keeps its MW;
  - a half-metre line isn't lettered at 1:500 and is at 1:50;
  - the Reference still lists the fence, and the DXF keeps it.
- **Both tests fail without the rule.**
- **The second job's latest production read, drawn again:** no WF on corner 5. Every other word and number is where it was.
- **The first job's sheet is identical,** byte for byte.
- **Checks:** `tsc` and `eslint` are clean; the sheet, plan and export tests pass (224).

## What a fresh review found in the first attempt

Leaving the stroke out of the interpretation assumed the lines through the two shots meet there later. That's true only when each shot ends exactly one line and the lines meet at 30° or more, and only for the lot. Cases it broke:

- **Lot not closed:** the lot didn't close when the neighbour's fence carried on through the post, when two lines ended at it, or at a corner sharper than 30°.
- **Room not closed:** a house corner shot twice no longer closed its room, and the stroke Farbaek had dropped was offered back as a join.
- **Wall ends open:** a free-standing wall's end strokes were dropped, and each face got a false note.
- **Stroke lost silently:** a lone stroke disappeared with no note.

The sheet-only rule leaves all of these as they were.

## Not yet verified

- **A production read:** after the merge, the second real job is read again on production.
