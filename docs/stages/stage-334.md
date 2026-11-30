# Stage 334: a clitch whose number can't be read is put on its line by where it's drawn

Stages 332 and 333 went live (build a1f01fb662e4). The owner's second real job was generated on production (test project f3478099). The decision is ADR 0337.

## The live walk

- **The lot was right:** 249.2 m².
- **The reader saw the S on the wall from 2 to 4 on all three reads,** but as "2 to ?": corner 4's number can't be read on the sketch. The plan said it couldn't be placed.
  - Every read was also unsure whether it's half or full, and which side.
- **One read gave a mark between 6 and 5,** two shots of one post. It was offered on that 12 cm stretch, with three choices. The card worked on production.

## What was done

- **`src/server/ai/sketch-reader.ts`, `sketchintel/drawing.ts`:** the reader gives each mark's place on the photo, and ? for a number it can't read.
- **`sketchintel/clitch-reads.ts`:** a clitch whose numbers aren't a drawn leg is put on the leg the photo's fit puts nearest it, with its place along it. That covers an end that can't be read, a number that isn't surveyed, and two shots of one place. It has to be:
  - through the end that was read;
  - within 60 px;
  - plainly nearer than any other line.

  Otherwise it's said, as before.

## Verified

- `sketchintel/stage334.test.ts`, 7 cases.
- The stage 333 tests still pass (19).
- **The production read, replayed with the S's place on the sketch:** on 2 to 4 (MW), offered as full or a half on either side, since every read was unsure.
  - A mark at corner 6, where two lines meet, isn't placed by itself.

## What a fresh review found

Eight problems, each fixed and tested (ADR 0337, After review). The main one: a clitch put on its line by where it's drawn is now always asked, never drawn by itself. `stage334.test.ts` now has 13 cases.

## Not yet verified

- A production read with the reader giving places, after the merge.
- **His answer:** on a wall drawn as two lines, is an S drawn on the outer line the half on that side? Until he says, every read is unsure, and the S is asked rather than drawn.
