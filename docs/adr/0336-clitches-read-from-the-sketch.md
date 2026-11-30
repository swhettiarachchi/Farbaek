# ADR 0336: Clitches read from the field sketch, drawn as sketched when plain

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
- **Drawn as sketched when plain** (`withSketchClitches` in `sketchintel/clitch-reads.ts`).
  - **Why:** the owner's direction of 2026-11-30, after a picture put two halves on the wrong side of his print: "make the plan same as the sketch that the surveyor uploads".
  - **When it counts as plain:**
    - every read that saw the clitch saw it alike;
    - at least two reads saw it;
    - none was unsure;
    - it's on a line the plan draws;
    - it isn't a half on a building's side.
  - **How it's drawn:** as the sketch draws it, marked as read from the sketch (`sk-cl-n`, provenance `ai_photo`, not reviewed). It waits on the confirm list ("A half clitch on the MW line read from the sketch") like every sketch item, so the approval covers it only once the surveyor has looked.
  - **A new read:** what an earlier read drew and nobody confirmed goes (`withoutWaitingSketchItems`), and the new read draws what it reads.
  - **Taken off:** taking one off on the Selected tab leaves it off, so the next read doesn't draw it again.
  - **The surveyor's own clitch,** or "leave it off", on that printed line is never touched.
- **Anything less plain is asked:** one card a line, holding the approval: "The sketch draws a clitch on 2 to 4 (MW). Whose it is is yours to say: add it as the sketch draws it, or leave it off."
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

## After review

A fresh review of the reading part found no way for a clitch to reach the plan without a press. Since then, the plain ones are drawn as sketched, waiting for confirmation. It found 2 medium and 6 small faults, each fixed:

- **The card could offer a clitch on a corner worked out from surveyed points that the server then refused.** The server now reads with those corners too.
- **"Leave it off" survived a fresh read of new sketches.** It's dropped with that read's other answers now.
- **One cap of 60 covered all three reads together,** so the third read could be cut. Each read now keeps up to 60, 180 in all.
- **"N reads saw it" counted entries, not reads.**
  - Each read's clitches now carry which read gave them (never the model's word).
  - A read that gave a mark twice counts once.
  - Every photo is named.
- **A number two points share was said to be "not a surveyed point".** It's said as shared now.
- **The card ignored a clitch the surveyor put on the lot's side** when the sketch read it on the wall drawn as that side. One printed line is one line now (`printedLine`).
- **A clitch was offered on two shots of one place.** It's said to have no line to cross now.
- **A half was mapped to one side on a line with the land on both sides,** with only some lots set. The reader is told to say unsure there.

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
