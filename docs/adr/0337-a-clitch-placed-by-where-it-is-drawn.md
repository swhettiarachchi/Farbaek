# ADR 0337: A clitch whose number can't be read is put on its line by where it's drawn

- **Status:** accepted (stage 334, 2026-11-30)
- **Builds on:** ADR 0336 (clitches read from the sketch), ADR 0316 (where a line's numbers are written), ADR 0262 (the photo's fit from the numbers written on it).

## Context

Stages 332 and 333 went live (build a1f01fb662e4). The owner's second real job was generated on production (test project f3478099):

- **The lot was right:** 249.2 m².
- **The reader saw the clitches.** All three reads found the S on the wall from 2 to 4, beside MW.
- **But every read gave it as "2 to ?".** Corner 4's number can't be read on that sketch. So the plan said only that it can't be placed.
- **Lines don't have this problem.** A "?" on a line is settled by where it's written on the photo (stage 312). Clitches had no place.
- **One read also gave a mark between 6 and 5,** two shots of one post 12 cm apart. On the print, that side's half is on the south wall, 1 to 5.

## Decision

- **The reader gives where each mark is on the photo,** in the same pixels as a reading's place, and writes ? for a number it can't read at an end of its stretch, never a guess.
- **The place is kept with the read** (`place`), only to tell which drawn line a mark is on and where along it to draw it on paper.
  - It's never a position on the ground.
  - It's an object, so the reader's answer still has no top-level number but the photo's index.
- **A clitch whose numbers are a leg the plan draws, longer than two shots of one place (0.5 m), is taken as read.**
- **Otherwise it's put on its line by its place** (`readClitches` in `sketchintel/clitch-reads.ts`). That covers an end that can't be read, a number that isn't surveyed, and two shots of one place. It goes on the drawn leg the photo's fit puts nearest the mark:
  - **Which legs count:** any leg the plan draws (a line's, a lot's side, a road's edge), none shorter than 0.5 m; through the end that was read, when one was.
  - **How near:** within 60 photo pixels.
  - **How plainly:** at least 1.6 times, and 12 pixels, nearer than any other printed line. A mark at a corner where two lines meet isn't placed.
  - **Where along it:** where the mark is along the leg.
  - **Said on its card:** "It was read on 2 to ?, but a number at its end couldn't be read: where the mark is drawn puts it on the line from 2 to 4."
- **No fit,** with too few numbers on the photo, or a mark off every line, is said as before, and nothing is placed.
- **Nothing else changes.** A clitch is drawn by itself only when every read agrees and is sure (ADR 0336), and otherwise asked.

## After review

A fresh review found eight real problems. In five, a clitch was put on the wrong line, and in four of those the plan drew it by itself. Each is fixed and tested:

- **A clitch put on its line by where it's drawn is never drawn by itself,** however many reads agree; it's always asked.
  - The fit places a leg's ends where their numbers are written, often 10 to 40 pixels off the corner.
  - So which line a mark is on was Farbaek's working out, and the reads agreeing on the place isn't the surveyor's word.
- **Every line is measured.** The nearest must pass through the end that was read, and be plainly nearer than every other printed line, not only the second nearest. A wall a little inside a side keeps a mark on it off the side.
- **A mark past a leg's end isn't on that leg:** it must lie at least 5% inside the leg's ends.
- **Corners worked out from surveyed points** are among the points it can be placed on, as the plan draws them.
- **"? to ?" is kept,** and the reader is told it may write ? at either end.
- **The reason it was moved is said as it is:**
  - a number that couldn't be read;
  - one not surveyed;
  - one point;
  - two shots of one place;
  - no line drawn between them.
- **A number two surveyed points share is never settled by where the mark is:** a sketch never chooses between surveyed points.
- **Each point's place on a photo is worked out once,** and each leg's printed line once, so a large plan isn't slowed.

## Consequences

The production read of job 2936, replayed with the S's place on the sketch, puts the S on 2 to 4 (MW). Its card offers:

- the half on the side of the land beyond 2 to 4, as his print draws it;
- the half on the lot's side;
- full.

Every read was unsure of its kind and side, so it's asked, not drawn, until the surveyor says how he draws a half on a wall drawn as two lines.

## Verified

`sketchintel/stage334.test.ts`, 7 cases, synthetic:

- an end that can't be read, put on its line from the end that was read, with its place along it;
- neither end read;
- not placed off every line, at a corner, without a fit, or without a place;
- two shots of one place;
- as read when its numbers are a drawn leg;
- drawn as sketched when plain;
- the reader's place kept, a bad one dropped.
