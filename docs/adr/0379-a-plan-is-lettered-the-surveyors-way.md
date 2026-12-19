# ADR 0379: A plan is lettered the surveyor's way

- **Status:** accepted (stage 371, 2026-12-19)
- **Builds on:** ADR 0201 (one scene for the screen, the PDF and the checks), ADR 0353 (words edited on the sheet), ADR 0363 (the lettering's size), ADR 0373 (a plan edited by hand).

## Context

The owner's brief of 2026-12-19: every word of a finished plan must be the surveyor's to letter (its font, height, width, spacing, thickness, lean, turn and place), on the sheet itself, with styles kept for a surveyor and used on their next plans. The plans it is measured against are a practising surveyor's own prints, lettered in AutoCAD.

Until now a plan had one lettering: Geist, leaning or not, at four sizes.

Two facts shaped the answer:

- **CAD lettering isn't a font of the kind a browser loads.** It is single strokes drawn with a pen of one thickness at every height. No web font has that, because an outline gets thicker as it gets taller.
- **What is approved is the printed plan.** A font that loads on one computer and not on another changes a legal document.

## Decision

### How words look is kept apart from what they say and where the land is

The plan's document gains one optional part, `lettering` (`src/core/survey/lettering/style.ts`):

- **`base`**: every word, unless its kind says otherwise.
- **`roles`**: 24 kinds of words in the surveyor's own terms (title, plan number, dates, point numbers, codes, measurements, boundary notes and so on).
- **`items`**: what is different about one piece, the angle it's turned to, or that it isn't printed.
- **`words`**: words put on the paper by hand, at a share of the frame, so they keep their place on another paper.
- **`faces`**: up to two fonts the surveyor brought.

There is no field in it for a point, a coordinate, a figure or a code, so no change to it can alter one. Where words are dragged is kept where it was before (`labelOffsets`). Capitals are never changed on words that identify or measure something (`EXACT_ROLES`): "St" isn't "ST". Within a sentence lettered in capitals, a figure with its letters ("123a"), a unit ("6.00 m") and a lot's letter or an earlier plan's number stay as they were typed.

A plan without `lettering` is composed exactly as before, which is checked on 128 plans drawn by the old and the new code.

### A face is data, drawn by one function

A face (`face.ts`) is a set of letters as strokes or outlines. `drawn.ts` turns a text into lines once, and the screen, the PDF and the SVG all draw those lines. The checks measure the same ones. So what's printed is what was seen, at every paper size, and nothing has to load or be trusted to a viewer. Each draws them a word at a time (`shapePieces`): Chrome draws one long thin filled shape of many letters so faintly at some sizes that a line can't be read. The words are still in the PDF as text nobody sees, so a plan can be searched and copied from.

Eight CAD faces are built in: the **Hershey fonts**, the public stroke letters AutoCAD's own romans, romand, romanc, romant, italic and script fonts were drawn from. A DXF names the AutoCAD font of each, so the plan opens in CAD in the same lettering. Their terms ask that the acknowledgement travels with the data, so it stands at the top of `faces-data.ts` and in the script that makes it.

### A surveyor's own font is read in their browser and kept with the plan

A `.ttf` is read by our own reader (`truetype.ts`), every read checked against the file's end, with limits on size, count and depth. The letters a plan can need are kept as outlines with the plan, so it opens in the same letters anywhere. The file itself goes nowhere. A font whose own settings say it may not be kept in documents is refused. CFF fonts (`.otf`) are said to be unreadable.

### On the sheet

- **Text tab:** one set of controls for what's picked, for a kind of words, or for every word.
- **The frame round the picked words** resizes from its corners, widens from its ends, and turns by a handle. A finger has the same.
- Two taps open the words to type. Shift+click picks several. A look can be copied to others. Words can be turned along the nearest line, left off the print, duplicated and added.
- Every change is one step of undo, saved by the same save.

### Styles are kept for a workspace, and each surveyor chooses theirs

A style (`profile.ts`) is kept in `survey_office_profiles` (v105), told apart by `kind: "lettering"`: the same versions, limits, reading rules and audit record, and no migration. It holds how words look, never words. Each surveyor says which style their new plans start with. The server takes that name from who is signed in, never from the browser. A plan copies the style it's given, so changing a style later never changes a plan already made.

## Why not the obvious alternatives

- **Web fonts and CSS.** A browser, a PDF and an SVG each lay a font out their own way, and none draws a pen of one thickness.
- **An AutoCAD font file.** Those are Autodesk's. The Hershey data they come from is free to use.
- **An editor library on a canvas.** The sheet already has its own drawing, dragging, snapping and undo (ADR 0373). A second model of the page would drift from the one that prints.
- **A new table.** The profiles table has every rule a style needs.

## Consequences

- **A new kind of words on the sheet** needs its entry in `LETTER_ROLES`, its key in `roleOfKey`, and its words in `words.ts`.
- **A new place that draws a text** asks `drawnText`, never the text's font by itself.
- **A plan with a font of its own is larger:** at most 45,000 characters a font.
- **A plan's letters have a limit.** They're drawn as lines and curves, at most 1,000 to a letter and a million to a plan. Past that the tables overleaf, then every word, are drawn in the sheet's own font, on the screen as in print, and a finding says so. At the limit a plan prints in about half a second.
- **A height out of reach isn't set.** Words go from 0.4 to 3 times the sheet's own height. One asked for outside that is refused with the heights it can be, never brought quietly inside.
- **A DXF is the drawing on the ground.** It has no title block, and so none of the words put on the paper by hand. The Export step says so.
- **Words a font lacks letters for** are drawn in the sheet's font, and a finding says so.
- **Not a claim of a match.** "Drawn by hand" is inspired by handwriting. A surveyor's own hand can't be reproduced by a font, and nothing here says it can.
