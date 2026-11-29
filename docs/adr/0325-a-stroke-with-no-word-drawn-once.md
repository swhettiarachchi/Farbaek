# ADR 0325: A stroke with no word, drawn where worded lines run, is drawn once

- **Status:** accepted (stage 321, 2026-11-29)
- **Changes:** ADR 0322 (a double wall's second stroke drawn once).

## Context

Stage 320 went live (build 5aea2fb21b0d), and the owner's second real job was generated again on production as the surveyor would (test project 1f0eaa92).

- **For the second read in a row, the lot was the surveyor's,** 1-2-4-5 = 249.16 m², with every wall and fence as printed.
- **One line the print doesn't have:**
  - all three reads drew a short stroke from 11 to 2 with nothing written along it: the hook at the top of the west fence, beside the north wall's corner;
  - it lies exactly on the west fence's own leg (11-2-1-8, WF);
  - Farbaek drew it a second time, as a line of unknown kind, and asked the surveyor what it is.

## Decision

- **A plain single stroke that nothing says what it is (no word, no habit), every leg of which lines with a word already draw, is a stroke the sketch drew twice.** It's drawn once, by those lines, and said on each of them.
- **Never:**
  - a dashed, double, crossed or curved line, whose style says something;
  - a closed one;
  - one with a number that isn't a surveyed point;
  - a line with a word of its own.
- **Only a worded line that will be drawn counts as drawing a leg:**
  - not one crossing itself, and not across a corner with no number (a line through one runs round it);
  - so two wordless strokes never stand for each other.
- **A road's near side carries on along a boundary passing through the lot's corner,** as well as along a line ending there. The hook had been carrying it.

## Consequences

- **The ninth production read, replayed:** the extra line is gone. The plan has the surveyor's lot, and on every side the line and its word as printed: north wall MW, west fence WF, east fence WF, south wall MW, the road's far side WF.
- **Every other saved read of both real jobs is unchanged.**
- **A fresh review found four faults,** each fixed and tested:
  - a stroke could vanish beside a worded line that is never drawn;
  - a stroke whose style says something could be dropped;
  - a line round a numberless corner counted as the straight leg;
  - a road's near side shortened once the hook was gone.
