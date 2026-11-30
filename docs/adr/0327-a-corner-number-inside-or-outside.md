# ADR 0327: A corner's number inside or outside the lot, as the sketch writes it

- **Status:** accepted (stage 324, 2026-11-30)
- **Changes:** ADR 0326 (point numbers where the sketch writes them): a lot corner's number is also kept inside or outside the lot.

## Context

Stage 323 went live (build deb65cad0dd9). The owner's second real job was generated again on production (test project 6ed03827):

- **The lot was the surveyor's for the third read in a row:** 1-2-4-5 = 249.16 m².
- **9 of 11 point numbers were written on the side the surveyor wrote them.**
- **The two misses were at the crowded north-west corner:**
  - all three reads said 2 is written right of its corner, where it's written below and right, just inside the lot. The number was drawn just outside the north wall;
  - 3, the electric post's number, came out left of its mark, where it's written below its box.
- **Why 2 crossed the wall:** a side word one step off, for a number written close to a line, puts it on the line's other side. Inside or outside the lot is the arrangement a reader of the plan sees first.

Measured before building, on both real jobs' photos, by a fresh reader that knew nothing of the answer:

- **Inside or outside the land's outline matched a reading by eye for 19 of 19 numbers:** 9 on the second job, 10 on the first.
- **The reader found it the easier question:** once the outline is clear, it's which side of a line the writing sits.
- **The hard part was which lines make the outline** on a sketch with a house, fences and a gate inside the land. Numbers squeezed against a wall were the only close calls.

## Decision

- **The reader also says, for each point number, whether it's written inside the outline of the land being surveyed, as drawn, or outside it:**
  - unsure when it's on the outline or can't tell;
  - none for anything that isn't a number;
  - every read's answer is kept (`within` on the reading) and merged, also when the settle keeps one of two numbers read at one writing;
  - a reading whose every answer is unsure is kept too, so it counts against another reading of the same point (stage 323's on, likewise).
- **A point's answer is taken only when more than half of all its answers agree,** an unsure counting against.
- **A number at a point on a lot's outline is kept on that side** (`keepWithin`), on the sheet and in the DXF:
  - at a lot's corner, the lot is the part between its two sides it lies in (`interiorAt`), a re-entrant corner's three quarters of a turn included, and a ring closed by repeating its first point included;
  - on a lot's side (a corner of one lot on its neighbour's side), the lot is that side's half of the turn (`landAt`);
  - the sketch's way stands when it's already on that side, at least 10° from the sides;
  - else the nearest way that is, 10° in from a side (a quarter of a narrow corner);
  - with no side word agreed, inside is the middle of the corner's inside, and outside the middle of the widest part outside every lot;
  - a point on several lots is inside any of them, and outside all of them.
- **Worked out on the ground,** once, for the sheet and the DXF, so both choose the same way on a tie.
- **A point on no lot** (a post, a line's end) has no inside to keep it by, and its number follows the side word alone.
- **The DXF**, which has no label placer, also turns the number 30° clear of the lot's sides at the corner, on the same side of them (`clearOfLines`).
- **The sketch report** says inside or outside, and how many reads agree.

## Consequences

- **The live read, replayed with inside or outside:**
  - 2 is written just inside the lot, below the north wall, as the surveyor wrote it;
  - every other number stays where it was;
  - 3 still follows its side word: the reader took the road line, not the post's box, as its mark.
- **Saved reads have no inside or outside:** a plan shows it after its sketch is read again.
- **Places keep their numbers**, so a label dragged before stays where it was put.
- **A fresh review found five faults,** each fixed and tested:
  - with no side word agreed, outside wasn't kept at all: the DXF wrote the number up and right of its corner, inside the lot, and the sheet could too at a re-entrant corner;
  - a lot's corner on its neighbour's side wasn't counted on the neighbour: a number asked outside was written inside it;
  - an unsure stopped counting against when it sat on a reading of its own;
  - a lot closed by repeating its first point had a corner with no inside;
  - the sheet and the DXF could choose different ways on an exact tie.
