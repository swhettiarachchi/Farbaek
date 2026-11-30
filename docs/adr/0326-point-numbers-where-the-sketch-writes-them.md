# ADR 0326: Point numbers where the sketch writes them

- **Status:** accepted (stage 323, 2026-11-30)
- **Changes:** ADR 0242 (labels placed together) for point numbers; ADR 0234 (the sketch reader's answer) gains one field.

## Context

The owner asked that the plan reproduce every point number the field sketch writes, in the same arrangement: the same side of its point, inside or outside a lot's corner, one side of a road's line or the other. Coordinates stay authoritative: only the label moves, never the point.

Before this stage:

- **The reader kept only where a number's writing is on the photo,** not where the mark it names is, so the side was unknown.
- **A lot corner's number was written away from the lot's middle,** whatever the sketch did, and only on the panel layout or with bearings and distances on the face.
- **Numbers at a line's points** (a road's or wall's end, a post) were never written.

Two ways to learn the side were measured on both real jobs. A fresh reader, which knew nothing of the answer, read 36 numbers each way:

- **The mark's place in pixels.** Choosing which mark a number names was the hard part, and the pixel place was the harder answer to give reliably.
- **The side in a word** (above, below right, ...). It follows from the geometry once the mark is chosen. Against a reading by eye, it agreed within one step of eight for 23 of 25 numbers. Both misses came from choosing a different mark, which a pixel place doesn't settle either. Where reads disagree, no side is used.

## Decision

- **The reader gives, for each point number, which way from its mark it's written, as seen on the photo as given:**
  - one of eight sides, or on when it's written over its mark or the mark it names isn't clear;
  - none for anything that isn't a number;
  - every read's answer is kept (`sides` on the reading), on included, also when the settle keeps one of two numbers read at one writing.
- **A side becomes a direction on the ground through the photo's fit** (`photoFrame`, the inverse of the fit's linear part, ADR 0255). A sketch drawn turned, slanted or squashed is followed.
- **A side is used only when:**
  - the number is written where its own point belongs by the fit (a misread number says nothing);
  - more than half of the reads' answers agree, an on counting against;
  - agreeing means, on one photo, the same side or its neighbour as the reader names them, before the fit's stretch changes any angle; on two photos, within 60° on the ground;
  - it's chosen the same whatever order the reads came in.
- **On the sheet** (`numberPlaces`), the lines the sheet shows from the point split the space round it. The sketch's side is the part the sketch writes the number in, within a quarter turn of its way. The number goes:
  - at the fixed places on that side nearest the sketch's way, never within 10° of a line;
  - then the plan's own places on that side;
  - only then elsewhere, and the sheet says so (`NUMBERS_OFF_SKETCH_SIDE`, information).
- **A dragged label stays where it was put.**
  - Every place keeps its number whatever the lines or the fit do: the plan's own eight first, then 24 fixed ways at 15° steps.
  - Only the order they're preferred in follows the sketch.
  - A part too narrow for any fixed way gets its middle as one more place.
- **Which numbers are written, once the sketch's sides were read** (a plan read before this stage reads as it did):
  - every lot corner;
  - each other point the sketch numbers and the plan draws on a line it shows: a line's point, a road's edge, a symbol, a mark.
- **On the classic layout**, point numbers are written once the sketch's sides were read. Without bearings and distances on the face, a corner's number is a label of its own, so the corner's mark keeps the place it had. The Point numbers layer hides them for a print without numbers.
- **The DXF export** writes a number on the sketch's side with its mark's code under it, as one block.
- **The sketch report** says each number's side and how many reads agree. Otherwise it says why no side was used: the reads disagree or couldn't tell, or the number couldn't be tied to its point.
- **A number's text is always upright, as plans letter it.** The sketch's turned writing comes from turning the book, and isn't copied.

## Consequences

- **The second real job, with the sides read by eye** (the father's own writing):
  - 2 inside the lot below-right of its corner, 1 on the road side, 6 inside and 5 outside at the south-east corner, as written;
  - 8, 9, 10 and 11 numbered at the road's and fence's points.
- **The first real job:** 22 numbers drawn at 1:500. Four had no clear room on the sketch's side and are said in the sheet's checks.
- **Every saved read of both real jobs replays unchanged:** the lots and lines don't change, only where numbers are written.
- **Saved reads have no sides,** so a plan shows the sketch's arrangement after its sketch is read again.
- **A fresh review found eight faults,** each fixed and tested:
  - a number dragged from one of the new places moved when a line was added;
  - a mark dragged on the classic face moved once numbers joined its label;
  - agreement was judged on the ground, where the fit's stretch changes angles;
  - a rival reading's side was lost when the settle kept the other number;
  - a read that couldn't tell didn't count against a side;
  - in the DXF, a number could land on its mark's code;
  - the report said the reads disagreed when the number couldn't be tied to its point;
  - a point with no line, or one, could never be off its side.
