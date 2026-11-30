# ADR 0328: A wall's word and a fence's word along one side, and a mark's code written beside its number

- **Status:** accepted (stage 325, 2026-11-30)
- **Changes:** ADR 0324 (a word written twice along a line): it adds the case where neither writing is one read two ways. ADR 0249 (symbols drawn at numbers): it adds a mark's code written beside a number.

## Context

Stage 324 went live (build c85db17fdbc0). The owner's second real job was generated again on production (test project 4cafa69f):

- **The lot was the surveyor's for the fourth read in a row:** 1-2-4-5 = 249.16 m².
- **The south side was drawn WF where the printed plan has MW.**
  - On the sketch, WF is written in the side's middle, the right way up. MW is written near its east end, beside a short double stroke; this surveyor draws walls double.
  - On every saved read that gave the words, the MW near the end was read MW. The middle word was read WF, MW or both.
  - The reads gave the side WF on three reads, MW on five and both words on one. The plan followed whichever the reads gave.
- **The electric post at 3 wasn't drawn, so 3 wasn't numbered.**
  - EP is written beside 3, and one note read it with the number as "EP3".
  - The reads named the post's drawn symbol BS, after the box labelled BS beside it. BS isn't a code, and a post has several codes in the list, so nothing was drawn.
  - (Corrected in stage 327: this first said the box was the backsight's. On Sri Lankan plans BS is also a boundary stone, so what it means on this sketch is the surveyor's to say.)

## Decision

- **A wall's word and a fence's word written along one side, at two places, draw the side as the wall** (`wallAndFence`):
  - each writing more than 60 photo pixels from the other, both along the same side, between the same two numbers;
  - neither one writing read two ways: a word with one of the other kind within 60 pixels is contested, whether or not the merge marked it;
  - only the line's own words, nearer it than any other line;
  - only a line at least two reads drew: one read's stroke across the land picks up the words of the sides it passes;
  - the line waits for the surveyor's look, and its card says both words were written.
- **Why the wall:** the plan writes one word along a side. Where a wall and a fence are both written, the wall bounds the land along the part where both are written, and the surveyor's printed plan says MW.
- **A mark's code written beside a number names that number's mark,** decided by the surveyed point over every photo:
  - a code of the list's marks and symbols, alone or written with that number ("EP3");
  - within 60 photo pixels of the number's writing, and nearer it than any other number; the number matched as written (05 is 05);
  - never a drawn symbol's own label read again as writing, a word along a line of that word (MW, on the Survey Department's list a mark too), a writing in doubt between two readings, or a number read two ways at its place;
  - exactly one code written beside the point; different codes on its photos are asked about;
  - it names a symbol drawn at the number whose own label names no code, and only a code that symbol could be (a post's codes; a well stays a well, a gate is still asked about);
  - it draws a mark when no symbol was read at the point; a well or other symbol needs to be drawn;
  - a symbol with no code of its own, drawn where another symbol's label names the point's code, adds nothing and asks nothing;
  - never over a point the survey itself coded as a mark; it waits for the surveyor's look.

## Consequences

- **Every saved read of the second job, replayed:**
  - the south side is MW on every read, as printed: reads 2, 7 and 11 change from WF;
  - the electric post at 3 is drawn on every read, and so is 3's number;
  - no other line changes.
- **Every saved read of the first job is unchanged.**
- **A sketch read once** never changes a side's word by this rule: it needs two reads to draw the line.
- **A fresh review found eight faults,** each fixed and tested:
  - a code beside a number renamed any symbol there, a well or a gate too;
  - a symbol's own label, read again as writing, became a second mark at the nearest number;
  - on the Survey Department's list, MW written along a wall became a mark on the wall at its corner;
  - writing in doubt between two readings, and a number read two ways, decided the mark;
  - a post on one photo and its code on another were judged apart, and different codes on two photos were taken silently;
  - a line round two sides, a fence's word on one and a wall's on the other, was taken as one side;
  - a point numbered with a leading zero lost its mark;
  - the card named the line's word, not the fence's word written, and the account said a code beside a number wasn't used.
