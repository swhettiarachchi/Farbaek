# ADR 0324: A word written twice along a line

- **Status:** accepted (stage 320, 2026-11-29)
- **Changes:** ADR 0318 (a line's word read two ways, settled by how the sketch draws walls).

## Context

Stage 319 went live (build 253938f83be4), and the owner's second real job was generated again on production as the surveyor would (test project 5175a307).

- **The lot was the surveyor's,** 1-2-4-5 = 249.16 m². The independent check found it drawn, and Farbaek's audit had no doubt.
- **Every line matched the printed plan but the south side,** drawn WF where the print has MW.
- **The south side carries two writings:**
  - in its middle, a word the reads gave as MW once and WF once;
  - near its east end, 240 pixels away, MW again, beside a short double stroke, read MW by the reads that saw it.
- **What went wrong:**
  - the reads gave the line MW;
  - stage 314's rule took the middle writing as the line's word read two ways;
  - the line is drawn single, so the rule settled it as a fence, overruling the reads and the second writing.
  - That rule was built for one turned word read two ways (the west fence's WF read as MW), not for a line whose word is written twice.

## Decision

- **When the reads' word for a line is written along it again,** the line keeps the reads' word. The second writing must be:
  - at another place, more than 60 pixels from every writing along the line read two ways (so never one of them);
  - this line's alone: nearer it than any other line, so a word at a shared corner doesn't count.
- It's two writings, and the second says what the reads did. The line says both and waits for the surveyor's look.
- **A kept line carries the other word it was read as,** so a side already drawn under that word (by the field codes, say) isn't drawn twice.
- **Otherwise the word is settled by style as before:**
  - when the other writing was itself read two ways (the west fence's two writings on the same job);
  - when it's the same writing a few pixels off;
  - when it says the other word.

## Consequences

- **The eighth production read, replayed:** the south side is MW, as printed. The west fence and the road's far side stay WF, as printed.
- **The third read's south side becomes MW too.** Every other line of every saved read of both jobs is unchanged.
- **The printed plan's line types are now all reproduced** on the read that drew the right lot.
- **A fresh review found three faults,** each fixed and tested:
  - the result depended on which writing read two ways was found first;
  - a kept line was drawn twice beside a field-coded fence;
  - a word at a shared corner counted for both lines.
