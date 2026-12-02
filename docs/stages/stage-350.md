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
  - one neighbour read twice, or read as "Jayasena" beside "Land claimed by Jayasena", is labelled once;
  - "Road" is left off only on the side a drawn road lies on;
  - names are never cut in half;
  - the plan's limits on labels and things to place are kept, and said;
  - each choice's button names its field;
  - the review shows what was read for each item, so a name spelled in English letters can be checked against its original;
  - the assistant's limit for the earlier surveyor's title matches the plan's.

## Checked on production, and fixed after

The owner's five photos of plan 2933's print were read as an old plan into a test copy of the job on production (build 926a13168595), and two versions were saved. Most details came out where the print has them. Five didn't, each now fixed on `fix/stage-350-production-read` with a test in `stage350.test.ts`:

- **"Proposed Drain" went along the side's longest leg,** away from the road it runs beside. Words that belong to a road (a drain, a footpath, a pavement, a kerb, a culvert, a reservation) now go along the leg nearest a drawn road, or beside the neighbour named "Road". Other words go beside the neighbour nearest their place along the side, and only then along the longest leg.
- **The title read "lot lot X".** The reader gave the lot with its word. "Lot", "lots" and "lot no." are now taken off, since the sentence writes its own.
- **The pattu and korale lost their words,** so the sentence read "in Ihala of Pahala" (made-up names). When the photo prints "Pattu" or "Korale" after the name, the field keeps it, and the reader is told to give it.
- **The old plan was itself a resurvey of an earlier plan.** The read took the old plan as the earlier plan, which is right when the new plan resurveys it. When the new plan redraws the same survey, the earlier plan is the one the old plan cites. The reader now gives that cited plan, and the review offers it in one press ("Use the earlier plan it cites"): the lots it was, its number, date, surveyor and title, and the old plan's own lot for a single unnamed lot. It fills only what the surveyor hasn't typed or checked, and each value waits for a check.
- **The Draft step's card** still said a read fills the title only. It now says what's read, where it goes, and that nothing is measured from a photo.

The tests and the reader's prompt carried the real job's names (the land, its neighbours, the earlier plan and its surveyor). They're made-up names now, here and in three older tests and comments that named its road.

### Verified

- `stage350.test.ts` (20 tests, 4 new), with the autosurvey, draft, AI and survey action tests (303), `tsc` with 4 GB and `eslint` on every changed file.

## Checked on production again, after stage 352

The five photos were read again on a fresh test copy of the job on production (build 446b7211ce16, the merge of stage 352), twice, with the same result both times, and a version was saved. The title sentence's parts, the district and province, the four sides of "bounded as follows", the extent and the statement came out as the print has them, the pattu and korale with their words. The six neighbours' labels sit on their sides, and the drain's words run along the road's leg. "Use the earlier plan it cites" gave the cited plan's number, date and surveyor and the old plan's lot letter. The gate, the edge of pavement, the well and the posts are listed to place by hand.

Two faults were left, both fixed on `fix/stage-352-production-check`:

- **The review said "The draft replaces the plan's 1 road"** when the photo had only named the plan's road and added labels beside its own. The line was worked out from which kinds had a drafted item, not from what would go. It now counts the plan's own lots, roads and adjoining lands that saving would drop (`replacedByDraft` in `ai-draft.ts`): none for an old plan's photo, and the ones a description's own lots and road take the place of.
- **The buttons beside an item kept the words as first read.** After the earlier plan's values were taken, "Change the words of …" and "Take out …" still named the old ones to a screen reader. They now name the words the row shows.

Seen and not changed here:

- The template wrote "depicted in Plan No." where the printed plan says "in Plan No.". The owner chose the print's wording: see stage 352's notes and ADR 0355.
- A deploy that lands while the review is open reloads the page, and the read is lost: it has to be done again. Keeping a read across a reload is its own piece of work: stage 353, ADR 0356.

### Verified

- `stage350.test.ts` (22 tests, 2 new, each seen to fail with the old way of counting), the autosurvey and draft tests (180), `tsc` with 4 GB and `eslint` on every changed file.

### Checked on production after the merge

On build c9f095f937c1 (the merge of `fix/stage-352-production-check`), the five photos read again into the test copy: the review has no "replaces" line, and once "Use the earlier plan it cites" is pressed the buttons beside the items name the words the rows show.
