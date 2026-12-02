# Stage 351: the plan's words changed where they're printed, and the title block's pieces dragged

The owner's second request (2026-12-02) asked for the details read from an old plan or deed to be easy to put right on the plan: drag-and-drop, direct text editing and flexible placement. Stage 350 reads the details and puts them in place. This stage lets the surveyor change any printed word in place and drag the classic sheet's own pieces. The decision is ADR 0353.

## What was done

- **Printed words know their field** (`scene.ts`, `description.ts`, `classic.ts`):
  - the title sentence's parts carry their field (land name, alias, the lots it was, the earlier plan's number, date and surveyor, village, pattu, korale), and the sentence prints as before;
  - the plan number, district, province, each bounded-as-follows row, the statement, the dates, the date signed and each note carry theirs;
  - drawn labels are known by what they are (`sourceOf` in `in-place.ts`): a neighbour's words, words on the plan, a road's name and its two directions.
- **Changing words in place** (`in-place.ts`, `in-place-words.tsx`, `plan-editor.tsx`, `selection-editor.tsx`):
  - tap words twice, or select them and press "Change … here", and their field opens over them;
  - Enter or Save keeps the change as one undo step, Escape or Cancel leaves it;
  - the field keeps to the plan's own limits, says why it can't save (too long, not a date, a label left empty), and checks a field Farbaek filled. A road's words don't check the road.
- **The classic sheet's pieces drag** (`entities.ts`, `classic.ts`, `plan-editor.tsx`):
  - the surveyor's lines, the plan number, the title sentence, district and province, bounded as follows, the extent, the dates, the statement, the signature block, "PLAN", the scale, the Reference and the notes;
  - each piece moves whole, with the alignment guides labels have, its offset kept under `sheet:<part>`;
  - "Put it back" on the Selected tab;
  - the drawing's words keep clear of a piece dragged over the drawing;
  - the north arrow and the check line stay put, and the panel layout's title block is never offered.

## Verified

- **`stage351.test.ts` (13 tests, the last three for the review's fixes):**
  - the title sentence's fields, the sentence's words unchanged, and dots that belong to their empty field;
  - every title block source on the sample sheet, each naming a field; worked-out words with none;
  - drawn labels' sources;
  - words kept in their field and provenance checked; a neighbour's label, a road's name and ends, a note emptied; a road's words not checking the road;
  - the reasons words can't be kept, and the same words changing nothing;
  - every piece's words carrying their key in the classic layout, none in the panel layout, the north arrow not movable;
  - a piece moved by exactly its offset with its underline, nothing else moved, and put back exactly;
  - the drawing's words clear of a piece dragged into the drawing (the test fails with the reservation taken out: a word lands under the moved statement);
  - the editor opening where the words are printed.
- **`plan.test.ts`** updated: the sample's parent lot is a text of its own in the title sentence now.
- **In the browser** (a local dev server with the Sample made editable for the look only, not committed), at 1280 and 375 px, light and dark:
  - the North row changed in place ("Land claimed by Jayasena & Road"), the land name changed by a double click and undone with Ctrl+Z;
  - district and province dragged as one piece and put back;
  - a neighbour's label opened by a double click, an empty save refused with its reason, Escape leaving it;
  - no sideways scroll at 375 px, no console errors.
- Survey core, survey components, server survey and design tests (1,909 tests), `tsc` with 4 GB, `eslint` on every changed file.

## After a fresh review

A reviewer who hadn't seen the work read the change and found ten things. Every one is fixed, with a test where it's in the core:

- **The screen glued words together at every field.** A browser drops a text's leading space, so "lot B depicted in Plan No." read "lot Bdepicted" on the screen while the PDF was right. A piece's spaces now go into where it stands, never into its words.
- **A line could break with no space at the break**, such as ")" starting a line after "D.C. Colombo". Pieces that touch across fields are now one word for wrapping.
- **On a phone, a double tap often nudged the piece** instead of opening its words. A finger now moves nothing until it has gone 10 pixels; a mouse still moves from 3.
- **The wheel zoomed the sheet under the open field, and Ctrl+S opened the browser's "Save page".** The wheel over the field is now the field's, and Ctrl or Cmd+S keeps the words.
- **The field could open outside the visible sheet.** The words are brought into view first, the field stays inside the sheet's box, and focusing it no longer scrolls the box.
- **A clause typed over several lines lost its line ends and glued words together.** It opens with spaces there, and saving it unchanged changes nothing.
- **A note's number could point at another note** when an assistant's change was on show or the notes changed meanwhile. Words don't open while an assistant's change waits, and words changed while the field is open aren't written over.
- **An unnamed road's width opened as its name.** The width is never typed over.
- **A date kept as an old plan wrote it** (15.01.2020) couldn't be saved unchanged. The same words now change nothing, and the date opens as the date it is.
- **"Move the title up" said to the assistant wrote an offset nothing used.** A title piece moves by its piece's key, as dragging does.

## Checked on production

On a test copy of a real job on production (build 446b7211ce16, after stage 352 merged): a title piece's words changed in place (a tap selects the piece, and "Change … here" opens its field over the words), then put back with undo; the scale piece dragged right, its scale bar moving to the scale line's left and staying inside the frame (stage 352).

## A moved piece in the PDF (after stage 353)

The test copy's PDF is refused, rightly, because its lot's area is doubted, so a moved piece couldn't be printed from it. `pdf.test.ts` now prints the sample plan twice, as it is and with the statement dragged 5 mm to the right, and reads both PDFs' bytes: the statement's words are 5 mm (in points) to the right at the same height, the same glyphs, and no other text moved. The test fails with the piece left where it was, and with a second piece moved as well.

## Next

- Stage 352: printing finished (the Print card, the classic scale bar and "Print at 100%", A1, page numbers overleaf, the registration number).
