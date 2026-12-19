# Stage 361: an old plan carried whole, and the new plan checked against it

The owner (2026-12-18): "when a surveyor uploads an image of a previously created survey plan, the system must automatically extract all relevant information from that image and accurately transfer it into the newly generated survey plan. However, this functionality is still not working as expected." And: "The system must not mark a plan as fully verified while unresolved discrepancies remain." The decisions are ADR 0368 and ADR 0369.

## The root cause

Stage 360's reads asked for what the new plan's fields need, and for the figures. Anything else the paper writes (a note, a Reference row, a second date, a stamp, a line the fields have no room for) was never asked for. So nothing was dropped by a bug: it was never listed, and no check could say it was missing. A second cause sat beside it: a plan read from an old plan was always treated as a new survey that cites the old plan, so the old plan's own number and dates went into the "earlier plan" fields, and the new plan's own number and dates were left empty.

## What is built

### Everything the paper writes, listed (ADR 0368)

- **A third read lists every piece of writing,** line by line and word for word: its kind (heading, title, plan number, date, surveyor, lot, boundary, adjoining land, road, on the drawing, reference, scale, north, extent, note, stamp, other), whether it is printed, handwritten or a stamp, how clearly it was seen, and where on which page (`SURVEY_INVENTORY_PROMPT`, `inventory()` in `src/server/ai/survey-drafter.ts`).
- **The words are kept as they came** (`src/core/survey/oldplan/inventory.ts`): an abbreviation stays the abbreviation, nothing is corrected or completed. A line read twice is kept once. The list holds words, never the survey's figures: bearings, distances and coordinates stay with stage 360's two figure reads and their checks.
- **Each line is joined to the details the same read put on the plan,** by the read's own evidence.

### The new plan set beside the old one (ADR 0368)

- **`transferReport` in `src/core/survey/oldplan/transfer.ts`,** with no model, looks at the sheet the new plan really draws and at the plan's record, and says one of six things of every line: on the new plan (and where), changed on purpose (with the reason and what the plan prints instead), differs from the paper, not on the new plan, hard to read, or left off by the surveyor.
- **The sheet is read as a person reads it:** a sentence drawn in pieces, a block drawn from the bottom up, a label wrapped over two lines. A letter or a code is found only as a piece of text that is that and nothing more.
- **Four kinds of line have their own rule:**
  - a surveyor's name, title or address is looked for in the surveyor's own block, or cited in the title for the earlier plan, never anywhere a word of it happens to be;
  - an extent is set beside the plan's own extent line, figure for figure and in the paper's order;
  - a row of the Reference says why it is absent: the code isn't used on the new drawing, isn't in the plan's code list, or means something else there;
  - what the old plan draws (a neighbour beside its side, a road's name, a well) must be on the new drawing, not only named in the title block.
- **A plan with a line that waits can't be approved** (`OLD_PLAN_NOT_CARRIED`, professional review). It can still be printed as a draft, to compare with the paper. The Check step's line leads to the card ("Go through the list").
- **The surveyor settles each line in one press** on the Draft step, in the card "Checked against the old plan" (`src/components/survey/old-plan-transfer.tsx`): right as the plan has it, left off, into the notes exactly as printed, the sheet drawn at the scale the old plan prints, or the extent line made to give the old plan's extent as stated. Several at once, as one saved version; each is kept with its line and can be taken back.
- **The comparison itself puts nothing on the plan.** It reports.

### The same plan made again, or a new survey (ADR 0369)

- **The reader also gives the old plan's own facts** as printed: its number, date, surveyed-on date, surveyor, lot and scale, and the earlier plan its own title cites.
- **`planAs` makes the plan one or the other.** The same plan again takes the old plan's number and dates and cites the plan the old one cites. A new survey cites the old plan itself, and its own number and dates are the surveyor's to give. Only into fields nobody typed or confirmed; one of the surveyor's is left and named.
- **A plan started from old-plan scans alone starts as the same plan again.** With a survey file it stays a new survey. The card offers the choice either way.
- **On the start screen a photo chosen with no survey file is taken as a deed or old plan,** where it used to be offered as a field sketch and never read as a plan.

## What a real plan showed

The whole pipeline was run on a hand transcription of a real printed plan, kept privately and never committed. Its 35 lines of writing were all listed and each got a state. It exposed five faults in the comparison, fixed with synthetic tests:

- the old plan's surveyor was reported as differing from the earlier plan's surveyor, because the field it was read into had since been given the earlier plan's;
- the extent was reported as two missing words where the truth was an empty extent line on a plan with no lot;
- the Reference rows were offered as notes;
- neighbours drawn beside the land were compared with the bounded-as-follows sentence in place of the drawing;
- the letter beside the north arrow was reported missing, because the classic sheet draws its N in strokes and there was no text to find.

It also showed the limit below.

## What a review of the finished code found

A fresh reviewer read the comparison with no part in writing it. Each finding is fixed, with a synthetic test:

- **A corner's number counted as writing.** With dimensions on the face of the plan, the "7" beside corner 7 made a lot lettered 7 look carried. The survey's own marks (corner numbers, field points, dimensions) are now read apart from the plan's words. Only writing the reader could call nothing else may be found as one of them.
- **A new survey passed lines by their kind alone.** The old plan's number and date were "changed on purpose" whether or not the new title cited them. They are now looked for in the citation and are missing when it doesn't give them. A line written by hand over a stamp waits, where it was waved through as a stamp.
- **An extent was found on bare figures.** "2 Acres" was found in "0 A. 2 R.". Each figure is now set beside its unit, and the whole of the paper's extent must be one of the ways the line gives it.
- **"Right as the plan has it" outlived the plan's words.** The surveyor's word is kept with a mark of what the linked details said then (`stood`), and the line waits again once they change.
- **One confirmed detail cleared a line that was hard to read.** Every detail the line filled must be checked.
- **Dates were known in one form.** "15th March 1998" and "March 15, 1998" are read as dates too.
- **The same words at two places were one line.** A read counts the places (`times`), and the report says when the new drawing writes it in fewer.
- **Four ways a line looked carried when it wasn't:** a line joined only to a choice, a surveyor's name inside another's, an address passed along with a cited name, and one emptied detail of several. Each now reports what it is.
- **Nothing held approval when the list was never made, or was cut short.** A read whose list fails marks its scans on the plan (`unlisted`). That, or a list the reader said was cut, holds approval until the list is made or the surveyor says in their own press that they compared the rest with the paper (`byHand`: kept with the plan, taken back by them, or by a later read that lists more). The Draft step shows it in the same card, and the assistant's answer says it.
- **A save from the browser could drop a listed line.** `inventoryOnSave`: a save adds to the list and never takes a stored line away or rewords one, and never clears that the list is short.
- **Changing the same plan again back to a new survey kept the old plan's lot letter.** It is taken back where nobody checked it.

A second reviewer then read the fixes themselves, and found these. Each is fixed, with a synthetic test where code decides it:

- **A second paper whose list failed held nothing.** The mark was for the plan as a whole and went once any line was listed. It is now kept for each scan by its hash, and goes only when that scan is listed. The card and the assistant name the scan.
- **An answer with no line of writing from a paper that was plainly read** either held approval with nothing to press, or held nothing. It now counts as that scan not listed. A blank page still changes nothing.
- **A side's length could pass for a number.** A side of 48.22 m is drawn as a labelled part of the drawing, and its figures were read as the plan's writing, so a plan or lot number with the same digits looked carried. Measured text is kept out of the writing everywhere, and a line that is only figures isn't looked for in the schedule overleaf.
- **"It's on the plan another way" was offered where it couldn't work:** on a field that had been emptied. The button isn't there now, and the line says to fill the field in again or leave it off. For a label taken off the drawing, the surveyor's word now counts.
- **A read that filled no field threw its list away** when a plan was started from a deed. The list is kept, and the message says what was listed.
- **Turning the plan back into a new survey could clear a lot's letter** that was read with the lot, not given by the "same plan" choice.

A limit the fixes leave: a line the surveyor called right that is joined to no detail (a note drawn another way) can't be tied to what stood, so their word on it stands until they take it back.

## Limits

- **A plan that prints no bearings and distances gives nothing to draw from.** The words are carried and the report lists every label that isn't on the drawing, but the drawing itself needs the survey file, or the figures. A picture is not a measurement, and Farbaek takes no distance from one. Tracing a drawing from a scan with the surveyor setting the scale is a separate decision for the owner.
- **The report is as good as the list.** A line the reader never saw isn't in it. The card says the surveyor's own look at the paper is still the check, and says when the list was cut short.
- **Positions aren't compared.** Whether a label sits where the old plan has it is for the surveyor's eye.
- **Handwriting is read no better than before.** A line the reader isn't sure of is marked hard to read and waits.

## Verified

- `src/core/survey/oldplan/`: 180 tests in 6 files pass, all on synthetic names and numbers.
- `tests/db/stale-usage.test.ts` (stage 272's) failed once here by the clock alone, and now holds at any hour.
- The full suite, type-check and lint: see stage 363's notes, where the three stages on this branch were checked together.
- The private run on the real plan's transcription, before and after the fixes.

## Not verified

- **A real scan read on production.** The reader runs only there, and the browser used for this work was signed out of Farbaek. How accurately the third read lists a real photographed plan is unknown.
- The card on the surveyor's own PC (Chrome 109).

## Next

- Read the two real plans on production once the branch is live, and compare the list with the paper line by line.
- The owner's decision on tracing a drawing from a scan.
