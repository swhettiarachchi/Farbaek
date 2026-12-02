# ADR 0353: The plan's words are changed where they're printed, and the title block's pieces drag

- **Status:** accepted (stage 351, 2026-12-02)
- **Builds on:** ADR 0352 (details read from an old plan or deed and put in place), ADR 0261 (the Selected tab), ADR 0242 (where a label is drawn, and a drag's offset from it), ADR 0203 (the classic sheet), ADR 0201 (one scene for the screen, the PDF and the checks).

## Context

The owner asked for the details a plan reads from an old plan or deed to be easy to put right: dragged into place, and their words edited directly. Stage 350 reads them and puts them in place. What the editor offered:

- **Labels in the drawing could be dragged** (adjoining lands, words, roads), with alignment guides. Their words were changed in side panels.
- **The title block couldn't be moved or edited on the sheet.** The classic layout placed every piece itself and never applied an offset to them, so the editor didn't offer them for dragging. Tapping one said "change them on the Sheet tab".

On a father's printed plan the title block's pieces aren't always where Farbaek's layout puts them: a long sentence, a short one, a signature block moved to make room. And a surveyor checking a plan reads it on the sheet, not in a list of fields.

## Decision

- **Every printed word knows its field.** A scene text carries `source` when its words come from a field of the plan:
  - the title sentence's parts by field (land name, alias, now called, the lots it was, the earlier plan's number, date, surveyor, title and filing, village, pattu, korale): each `Run` of `titleSentence` carries its `field`, and runs join only within one field. The sentence's printed words are unchanged: its lines break only where it has a space, and a piece's spaces go into where it stands, never into its words, since a browser drops a text's leading space;
  - the plan number, district and province, each bounded-as-follows row, the statement, the survey and partition dates, the date signed, and each of the plan's notes (`note:<i>`);
  - in the drawing, by what a label is: an adjoining land's words, words on the plan, a road's name and the directions at its ends.
- **What's worked out has no source.** The extent, the scale, a road's width, a leg's figures and the one line for "Surveyed & partitioned on" (two fields) are never typed over on the sheet. Those dates are changed on the Sheet tab.
- **Tapping words twice** (or selecting them and pressing "Change … here" on the Selected tab) opens the field over them on the sheet. Enter or Save keeps it as one undo step, Escape or Cancel leaves it. Keys and presses stay in the field, so typing never zooms or moves the sheet.
  - `withWords` (`src/core/survey/sheet/in-place.ts`) keeps the words in their field, trimmed, within the document's own limits. A date must be a date. A drawn label needs words (it's removed on the Selected tab), and an emptied note is taken off the notes.
  - Changing a field Farbaek filled checks it, as typing it in the panels does. A road's words don't check the road: its edges may still wait, as a lot's name typed alone doesn't check the lot.
- **The classic sheet's own parts drag as pieces:** the surveyor's lines and the plan number at the top; the title sentence; district and province; bounded as follows; the extent; the dates; the statement; the signature block; "PLAN"; the scale; the Reference; the notes.
  - A piece's offset is kept in `labelOffsets` under `sheet:<part>`, within the 200 mm the document already allows. `movedPart` moves every item of the piece (words, the Reference's underline, a symbol's picture in the legend) and marks its words with the key, so the editor drags it with the same code and guides as a label.
  - "Put it back" takes the offset away.
  - The north arrow and the 100 mm check line stay where the sheet puts them: the drawing's words are kept clear of them before the drawing is drawn, and a check line moved off its place would no longer check the print.
  - The panel layout's title block never takes an offset, so it's never offered.
- **The drawing's words keep clear of a moved piece.** The Reference, the notes and the scale line are now made before the drawing (they're still painted after it), so a piece dragged over the drawing is reserved before its labels are placed.
- **The checks still hold.** A piece moved off the paper, or over the drawing's words, is caught by the same checks as before (`TEXT_OFF_SHEET`, `LABELS_ON_TITLE`).
- **One scene.** The PDF, the screen and the checks draw the same scene, so what's moved or changed on the screen is what prints.

## Consequences

- **A surveyor puts right what was read on the plan itself:** double-tap the land name, a boundary, a neighbour's label or a road's direction and type.
- **Nothing measured changes.** Only words in their fields and where the sheet's own pieces sit on the paper.
- **No migration.** `labelOffsets` already holds any key, and plans without `sheet:` keys print as before.
- **The title sentence's parts are separate texts now** where a field meets fixed words. They're placed one after another with the font's own advance, so the printed line is the same.
