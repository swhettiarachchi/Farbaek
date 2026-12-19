# ADR 0368: An old plan's writing is listed whole, and tested code sets the new plan beside it

- **Status:** accepted (stage 361, 2026-12-18)
- **Builds on:** ADR 0352 (details read from an old plan and put in place), ADR 0365 (figures copied twice and checked by code), ADR 0366 (levels with reasons), ADR 0367 (where each detail was read).
- **Changes:** the reader no longer takes only what the new plan's fields need.

## Context

The owner reported that a new plan made from an old one still loses information, and asked for two things as requirements of the design: nothing on the uploaded plan may be left out without anybody knowing, and the new plan must be compared with the original before it can count as checked.

The cause was in what the reader was asked. Its two calls fill the new plan's own fields (the title, the bounds, the extent) and copy the figures. Anything the old plan writes that has no field (a note under the title, a stamp, a handwritten remark, a second heading, words beside a line) was never asked for, so it was never seen, and nothing could say it was gone.

## Decision

- **A third read lists every piece of writing on the paper** (`SURVEY_INVENTORY_PROMPT`, `inventory()` in `src/server/ai/survey-drafter.ts`), line by line and word for word, each with its kind (heading, title, plan number, date, surveyor, lot, boundary, adjoining land, road, on the drawing, reference, scale, north, extent, note, stamp, other writing), how clearly it was seen, whether it is printed, handwritten or a stamp, and where on which page it is. It runs on every read of a photo or scan, beside the other two.
- **The list holds words, never the survey's figures.** A schedule of bearings and distances and a table of coordinates stay with the two readers that copy and check them (ADR 0365). An abbreviation stays the abbreviation the paper prints; nothing is expanded, corrected or completed.
- **The list is kept with the plan** (`detailsRead.inventory` in the plan document, capped, with `cut` when the paper held more than the list keeps), so the comparison can be made again whenever the plan changes.
- **Tested code compares, and no model takes part** (`transferReport` in `src/core/survey/oldplan/transfer.ts`). For each line it looks at the sheet the new plan really draws (its title block, its drawing, its overleaf pages) and at the plan's record, and says one of six things:
  - **carried:** its words are on the new plan, and where;
  - **changed on purpose:** it is there in other words, with the reason (a new survey has its own number and date; the frame's own words stand for the old ones);
  - **differs:** the plan's words are not the paper's;
  - **missing:** it isn't on the new plan;
  - **hard to read:** the reader wasn't sure of it and nobody has checked it;
  - **left off:** the surveyor decided it doesn't belong on the new plan.
- **Missing, differs and hard to read wait for the surveyor.** While one does, the plan carries the finding `OLD_PLAN_NOT_CARRIED`, which holds approval. It never holds the draft print: a surveyor may print a draft to compare with the paper.
- **How a kind of line is looked for.** Most are looked for word for word anywhere on the sheet. Four kinds have their own rule, each with tests:
  - **A surveyor's name, title or address** is on the new plan only where its own surveyor's block prints the same words, or where the title cites that surveyor for the earlier plan. A word of an address that is also the village's name doesn't carry it. Anywhere else it is changed on purpose: the new plan's surveyor comes from that surveyor's own profile.
  - **An extent** is set beside the plan's own extent line, figure for figure and in the paper's order. Where the line gives the extent the plan's own points give, or is empty because the plan has no lot yet, the report says that and says the old plan's extent is kept as the stated extent. On the same plan made again one press makes the extent line give it as stated (the choice ADR 0252 already gave the surveyor); the computed extent stays in the schedule.
  - **A row of the Reference** the new plan's doesn't print says why: nothing on the new drawing is coded with it yet, the plan's code list has no such code, or the list gives the code another meaning. It is never offered as a note, and nothing is added to the code list.
  - **What the old plan draws** (a neighbour beside its side, a road's name, a well) is on the new plan only where the drawing writes it. Its words in the bounded-as-follows sentence don't put it there.
- **A field given another fact since the read isn't the line's any more.** Making the plan the same plan again moves the earlier plan's surveyor into the field the old plan's own surveyor was read into. The old plan's line is no longer set beside that field, so it can't be reported as differing from a name that was never its. A field a person typed over is still set beside the paper's line (`givenByKind`).
- **The surveyor settles a line in one press** on the Draft step ("Checked against the old plan"): right as the plan has it, left off, put in the plan's notes exactly as printed, drawn at the scale the old plan prints, or the extent line made to give the old plan's extent as stated. Several can be settled together. Every decision is kept with the line (`settled`), and can be taken back.
- **The survey's own marks aren't the plan's writing.** A corner's number, a field point's label and a dimension on the face are read apart from the words. A line is found among them only when the reader could call it nothing else.
- **The same words at two places are counted** (`times` on a line). Where the new drawing writes them in fewer, the line differs, and says so.
- **The surveyor's "right" is for the plan's words as they stood.** It is kept with a short mark of what the linked details said then (`stood`), and the line waits again once they change. A line joined to no detail can't be tied this way.
- **A list that isn't the whole paper holds approval.** A scan whose list fails, or comes back with no line from a paper that was plainly read, is marked by its hash (`unlisted`), beside whatever other scans were listed: one paper's lines don't answer for another's. A list the reader cut short is marked `cut`. Either keeps `OLD_PLAN_NOT_CARRIED` on the plan until that scan is read again and listed, or the surveyor says in their own press that they compared the rest with the paper (`byHand`). A later read that lists more, or that marks another scan, takes that word back. Reads made before this stage carry no mark and are not held.
- **A save from the browser adds to the list and never takes from it** (`inventoryOnSave`): a stored line is never removed or reworded, and the marks that the list is short are never cleared by a save. The surveyor's own words on a line are theirs to send.
- **Nothing is put on the plan by the comparison itself.** It reports. A line's words reach the plan only through a press, and arrive waiting for the surveyor's check like everything read.

## Consequences

- **A line that was dropped is now named.** The new plan can't be approved while one waits.
- **The report is as good as the list.** A line the reader never saw isn't in it. The card says so, and says the surveyor's own look at the paper is still the check; when the list was cut short it says that too.
- **A read costs one more call.** The reservation and the limits count it.
- **Writing in a script the sheet's font can't print** is listed and can be compared, and stays "not on the new plan" until the surveyor leaves it off or writes it in English letters.
- **Positions are not compared.** Whether a label sits where the old plan has it is for the surveyor's eye; the old drawing is a picture, never a measurement.
- **No migration.** The list is in the plan document.
