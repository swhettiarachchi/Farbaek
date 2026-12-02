# ADR 0352: Every detail an old plan or deed shows, understood and put in its place

- **Status:** accepted (stage 350, 2026-12-02)
- **Builds on:** ADR 0202 (the AI drafts, the engine computes), ADR 0301 and ADR 0303 (the deed read at the start, PDF scans), ADR 0310 (plan details carried forward), ADR 0315 (N/E/S/W from the drawing), ADR 0269 (adjoining labels).

## Context

The owner sent photos of their father's printed plan and asked for the details a finished plan carries to be read from an old plan or deed, understood, and put where they belong on the new plan. Typing them is one of the longest jobs a surveyor has. The details are:

- the title sentence (lot, land name and alias, the earlier plan, village, pattu, korale);
- district and province;
- "bounded as follows";
- the extent as stated;
- the statement ("surveyed as pointed out by …");
- the Reference;
- on the drawing: "Land claimed by …" beside each side, the road's name with "From …" and "To …", "Proposed Drain", a gate, a well.

"Read an old plan" already read the title fields. It dropped everything drawn on the old plan, missed a few fields, and wrote over what the surveyor had typed.

## Decision

- **The reader reads everything, and says what each thing is.** Besides the title fields (now also DS division, the earlier surveyor's title, the statement and remarks), it lists each detail with a place on the plan:
  - its kind: neighbour, road name, road from, road to, words along a side, gate, well, building, or note;
  - its words, as an English plan writes them. A Sinhala or Tamil name is written in English letters, with the original kept as evidence;
  - where it is round the land, by the old plan's north arrow;
  - its place along that side, going clockwise round the land.
  - It also gives the old plan's Reference.
  - The schema still has no field that can carry a number, and no scale: the engine works those out. Positions come from the new survey's points, never from the old drawing.
  - Up to six photos are read together, since a plan is often photographed in parts.
- **Putting it in place is tested code** (`autosurvey/details-placement.ts`):
  - **neighbours:** labels on the land's outer legs that face that side, by each leg's outward normal. One goes on the side's longest leg. Several go in order along the side, each on the longest leg of its run, or together on the longest leg when they outnumber the legs. "Road" is left off where the plan draws a road, and a label already beside that side isn't added twice;
  - **the road:** its name, and "From …" and "To …" at the ends of the plan's one road, by which side of the land each end is on, filled only where empty;
  - **words along a side:** written along its longest leg;
  - **a gate, a well, a building and notes:** never placed, since where they stand isn't measured. They're kept on the plan (`detailsRead`) as notes that say so, each set aside in one press once placed. A later read adds to the list, never takes from it.
  - **Anything it can't place** is asked: a side no leg faces, a neighbour between two sides, a road the plan doesn't draw.
- **What the surveyor typed or confirmed is never overwritten.** A field takes what was read only when it's empty, holds Farbaek's default, or holds a value Farbaek filled that nobody has checked. Otherwise a different value is offered in the review as "Use the old plan's", taken in one press. A description the surveyor typed still fills fields as before.
- **The review is grouped by where each detail goes:** Title, Bounded as follows, On the drawing, Differs from the plan, To place yourself.
  - Every item's words can be changed in place before saving; changing them counts as checking them.
  - Taking a road's item out puts the road's words back, never takes the road.
- **Everything placed waits for the surveyor's confirmation,** read from a photo, as every read item does.
- **After review:** words stand only along a leg between two surveyed points; a confirmed value is held even when it's Farbaek's default; a field read twice keeps the first and asks; one neighbour is labelled once however it was read; "Road" is left off only on the side a drawn road lies on; the review shows what was read for each item.

## Consequences

- **A read of an old plan now fills most of the sheet in place:** the title, the boundaries, the labels beside each side, the road's words and words along sides. It's said item by item, for the surveyor to check.
- **Nothing is moved by a read.** Where the old drawing's label sat is used only to pick which side, and in which order.
- **No migration.** `detailsRead` is optional in the plan document, and absent on every earlier plan.
- **Still to do:** stage 351 lets the surveyor edit and drag every detail on the sheet itself; stage 352 finishes printing.

## After the production check (2026-12-02)

- **Words that belong to a road go beside the road:** a drain, a footpath, a pavement, a kerb, a culvert or a reservation goes along the leg nearest a drawn road, or beside the neighbour named "Road". Other words go beside the neighbour nearest their place along the side; the longest leg is the last choice.
- **An old plan that cites an earlier plan** is read with that plan (`cited`), and the review offers it as the earlier plan in one press. It's never taken by itself: only the surveyor knows whether the new plan resurveys the old plan or redraws the survey the old plan made. It fills only fields the surveyor hasn't typed or checked.
- **Lots and divisions as the sentence takes them:** a lot without its word, a pattu or korale with its word when the photo prints it.
