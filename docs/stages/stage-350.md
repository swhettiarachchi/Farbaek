# Stage 350: every detail from an old plan or deed, understood and put in place

The owner asked, as a very important part of Survey Studio, that the details a finished plan carries be read from an old plan or deed and put in their right places, instead of typed. "Read an old plan" read the title fields only. The decision is ADR 0352.

## What was done

- **The reader** (`survey-drafter.ts`, `ai-draft.ts`):
  - reads DS division, the earlier surveyor's title, the statement and remarks, as well as the title fields;
  - lists each detail with a place on the plan, with what it is, where it is round the land by the old plan's north arrow, and its place along that side;
  - gives the old plan's Reference;
  - writes values in English letters as a plan does;
  - reads up to six photos.
- **The placement** (`autosurvey/details-placement.ts`):
  - neighbours become labels beside the sides they're on, in order;
  - the road gets its name and its "From"/"To" texts by which end is where;
  - words go along a side;
  - a gate, a well, a building and notes are kept for the surveyor to place;
  - what it can't place is asked.
- **What the surveyor typed is never overwritten;** the old plan's different value is offered.
- **The review** (`draft-panel.tsx`) is grouped by where each detail goes, with:
  - "Differs from the plan" and "Use the old plan's";
  - "To place yourself";
  - the old Reference;
  - each item's words changeable before saving.
- **The checks:** a note for each thing still to place (`DETAILS_TO_PLACE`), set aside in one press.

## Verified

- **`stage350.test.ts`:**
  - neighbours in order along a side, together when they outnumber the legs, Road only where no road is drawn, no label twice;
  - the road's name and ends, and its words put back from the review;
  - words along a side;
  - things to place, and a second read adding to them;
  - questions instead of guesses;
  - outer legs only on a plan of several lots;
  - typed fields kept and offered;
  - edits before saving;
  - the prompts;
  - a description never placing details.
- **The draft, read and title-read tests,** updated for six photos.
- Survey, server, AI, app and design tests, `tsc` (4 GB), `eslint` on every changed file.

## Next

- **After the merge:** read the owner's five photos of plan 2933's print as an old plan on a test copy of plan 2933 in production, and check where each detail lands against the print.
- **Stage 351:** edit and drag every detail on the sheet. **Stage 352:** printing finished.

## After review

A fresh review found four faults and five smaller ones, each fixed and tested:

- **"Placed, or not needed" didn't stick:** an answer no check carries is dropped on save. A placed item now leaves a note of its own (`DETAILS_PLACED`).
- **Review rows showed blank values,** for a description's title fields too. Rows read as they did before; only a photo's text fields show their name and words.
- **Words changed and then taken out were saved anyway.** Taking an item out now takes its changed words with it.
- **Words along a leg ending at a corner Farbaek worked out made the save fail.** Words now go only along a leg between two surveyed points; otherwise they're asked.
- **Smaller:**
  - a read with only differences or only things to place can be saved, on the Draft step and at the start;
  - a value the surveyor confirmed is held, even Farbaek's default;
  - dates are compared as dates;
  - a field read twice keeps the first value and asks about the second;
  - the reader is told that an old plan's own number is the earlier plan, not the plan it resurveyed;
  - one neighbour read twice, or read as "Mangala" beside "Land claimed by Mangala", is labelled once;
  - "Road" is left off only on the side a drawn road lies on;
  - names are never cut in half;
  - the plan's limits on labels and things to place are kept, and said;
  - each choice's button names its field;
  - the review shows what was read for each item, so a name spelled in English letters can be checked against its original;
  - the assistant's limit for the earlier surveyor's title matches the plan's.
