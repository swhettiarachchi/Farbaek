# ADR 0336: Clitches read from the field sketch, offered for a press

- **Status:** accepted (stage 333, 2026-11-30)
- **Builds on:** ADR 0335 (clitches on the plan), ADR 0249 (the sketch's drawing), ADR 0309 (a join offered in one press), ADR 0324 (a number's place inside or outside the land).

## Context

The owner asked for the clitch feature to use AI and learn from everything, so plans come out right. The surveyor's field sketch draws the clitches he'll print. If Farbaek reads them, the surveyor doesn't have to place each one again by hand.

The rules still hold:

- ownership is never guessed;
- a half is never turned into a full;
- anything uncertain is asked.

A read of a photo is not the surveyor, and it can't always see which side of a line a small half S is on.

## Decision

- **The sketch reader reads clitches:**
  - the two numbered points next to each one along its line;
  - half, full or not clear which;
  - for a half, whether it's on the side inside the land being surveyed or outside it;
  - where along its stretch, in words: near the first number, the middle, near the second.

  The prompt tells the reader that a half's side says who owns the boundary, so it must say unsure rather than guess.
- **No number from a sketch.** Where along the line is a word, never a figure. The reader's answer still has no place for any number but the photo's index (`sketchintel.test.ts` checks it). So nothing measured on a photo can reach the plan.
- **Kept as read** (`drawing.clitches`, optional, so earlier reads parse):
  - every read's clitches are kept apart when reads are merged, so the card can say how many reads saw what;
  - they're read with the surveyor's corrections of point numbers, like everything else drawn.
- **Never drawn by themselves** (`sketchintel/clitch-reads.ts`). Each line the reads saw a clitch on gets one card, holding the approval: "The sketch draws a clitch on 2 to 4 (MW). Whose it is is yours to say: add it as the sketch draws it, or leave it off."
- **What the card offers** is exactly what was read, in the plan's words ("half, on the side of lot 6A"), most reads first, with nothing chosen:
  - Inside the land is the side a lot of the plan lies on, when only one side does.
  - A half whose side wasn't clear, or a line with a lot on both sides or neither, offers both sides.
  - A mark that wasn't clearly half or full offers every reading.
  - A building's side says it takes a full clitch, and still offers only what was read.
- **What a press does:**
  - **Add it:** `addSketchClitchAction` works the offers out again on the server from what was read. It adds only one the card offers now, at the reads' place along the line, then saves a version saying what was added.
  - **Leave it off:** saves a keep answer (`clitch:<id>|<id>`). The card becomes a note.
  - **Any clitch the surveyor puts on that line** answers the card, whatever the reads saw.
- **Said with nothing to press:**
  - a clitch on a number that isn't surveyed;
  - one on a line the plan doesn't draw;
  - one on a curve.

## Learning

What Farbaek learns here is the surveyor's own word:

- **each press is saved as a version that says what was added;**
- **the comparison of versions names every clitch added, taken out or given another owner;**
- **the sketch's reads are kept as read.**

Nothing about who owns land is learned or carried to another plan. That's a fact about this land, and only the surveyor can state it.

## Verified

`sketchintel/stage333.test.ts`, synthetic, 12 cases:

- **What the reader keeps:**
  - only kinds and sides it knows;
  - a full one has no side;
  - the place along the line is a word.
- **Merging and corrections:**
  - merged reads keep every clitch;
  - corrections reach a clitch's numbers.
- **What the card offers:**
  - one offer when the reads agree, and nothing drawn by itself;
  - each reading when they don't, most first;
  - both sides when the side wasn't clear;
  - nothing to press off the plan's lines or off the survey.
- **Answering the card:**
  - answered by the surveyor's own clitch;
  - left off with a key the server takes;
  - the card carries its offers.
- **A building's side:** said.

The reader's no-numbers test passes.
