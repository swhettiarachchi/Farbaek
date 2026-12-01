# ADR 0344: A line carried on to the point it reaches

- **Status:** accepted (stage 342, 2026-12-01)
- **Builds on:** ADR 0341 (every mark the sketch draws), ADR 0342 (the plan checked twice), ADR 0308 (what the second reading corrects by itself).
- **Changes:** ADR 0342 said the second check "corrects nothing by itself". It still never removes or changes anything on its own, but a line it finds is now one of the things a carried line can rest on (below).

## Context

On plan 2936 the road's far side is drawn from 10 past 9 to a post's box with no number written at it. The surveyor's print draws 10, 9 and 7, with a post at each.

- **The live run** (build 6cd9ec74e973) read the line as 10 to 9, running on at both ends. All three reads missed the box as its end, though the reader is told that a line drawn to a box with no number ends there (ADR 0341). One read listed "a mark at the box on the far-left line" as something it couldn't read.
- **The box couldn't be put at a point** by where it's drawn: 9's number is written about 110 pixels from it, so the fit can't tell 7 from 9 there.
- **The second check by OpenAI's model** found the line from 9 to 7 drawn. The plan only asked about it.

So the plan drew 10 to 9 and asked the surveyor to draw the rest by hand.

## Decision

A line the sketch draws running on past an end is carried on to the next surveyed point only when three things say so together:

- **The reads** drew it running on past that end: the sketch has more of the line there. And the plan still draws it running on there: a line along our side that the neighbour rule cut back at our corner isn't carried, since what's past the corner is the neighbour's (ADR 0339).
- **The instrument:**
  - that point is the nearest surveyed point ahead within 0.25 m of the line's last stroke carried straight on, the engine's own measure for a point on a side rather than a corner it turns;
  - that stroke runs between two numbers, with no corner without a number at the end, and is at least 1 m long: two shots of one mark give no direction;
  - the plan draws nothing at the point but a mark, and no line or other symbol on the sketch reaches it.
- **The sketch, seen again:** one of the checks finds the line from the end to that point drawn, or a post or stone is drawn at the point on the sketch.
  - A check's line counts only with no word, or a word of the line's own kind: a wall it finds never carries a fence.
  - It counts only straight between the two numbers, with no corner without a number between them.

And:

- **It's done after both checks,** so either one's finding counts, and before what adjoins each side is worked out.
- **Only a line still waiting for the surveyor.** A line they confirmed or drew is theirs. A closed, curved or dashed line, a line drawn from two of the sketch's lines, or one Farbaek left out is never carried.
- **The plan must keep its lots,** and the carried line must then be drawn to its point. Otherwise nothing changes, and a check that found the line still asks for it.
- **It's said and waits.** The line says what it rests on, the point's distance off the line carried on, and which check saw it. The check is named by the model that made it, kept with the carry, so a check made again later doesn't change who saw it. It waits for the surveyor's confirmation, as everything from a sketch does. A carried line is kept with the reading (`carried`), which only reading writes; a new read starts without it.
- **Drawn as read again** when the line no longer ends at the number it was carried from, or when a correction or a stroke the surveyor joined makes another line reach the point.
- **Nothing is placed by the photo.** The point is a surveyed one. The coordinates alone never carry a line.

## Consequences

- **Plan 2936,** run on the live record: the far side is drawn 10, 9 and 7. The second check's question about 9 to 7 goes, and one question says why the line was carried.
  - Nothing else is carried. No surveyed point lies straight on past 10, 4, 5 or 11.
  - 7 is 0.17 m off the line from 10 through 9, carried on. The road's edge bends 2 degrees there.
- **The first real job draws exactly as before,** run by run. Its checks found no missing line, and no line of it runs on to a marked point.
- **Without the second check** (the surveyor didn't agree to send the photos to OpenAI), plan 2936's far side still stops at 9 unless Claude's check sees the line or the box is put at 7.

## Verified

- `sketchintel/stage342.test.ts`, 6 cases:
  - carried on the check's word, said, waiting, and the check no longer asks;
  - the second check named, and a post drawn there with no check;
  - never on the coordinates alone, a tree, past a bend, past a nearer point, to a point another line reaches, or at an end not drawn running on;
  - never a line cut back at our corner, a short stroke, a stroke round a corner with no number, a check's wall for a fence, or a check's line round a corner;
  - never a confirmed line;
  - drawn as read once the line no longer ends where it was carried from or another line reaches the point, and the record's checks.
- Survey, server, app survey and design tests pass. `tsc` and `eslint` are clean.

## Not yet verified

- A production read after the merge: whether the far side is carried to 7 there.
