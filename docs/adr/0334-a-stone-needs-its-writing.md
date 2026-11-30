# ADR 0334: A box with a dot is a boundary stone only when the sketch writes it

- **Status:** accepted (stage 331, 2026-11-30)
- **Changes:** ADR 0332 (the surveyor's answers): the sketch's "stone" symbol on its own. ADR 0333 (his plain-box habit): it also names a box a read saw a dot in.

## Context

Stage 329 (ADR 0332) gave the sketch reader a symbol for a small box with a dot inside, which field notes use for a boundary stone, and drew it as one: BS, a dot alone on the plan.

The owner's second real job was then generated on production (test project 68bd405a, build b397fe62cf4b). The lot was right, 249.16 m². But the plan drew boundary stones at 10, 8 and 6, where the surveyor's sketch has plain small boxes, his concrete posts. The reader called them stones, with nothing written at them; at 10 and 6 another read called the same box a post. Only the stone at 2, where BS is written, was right.

A read of a photo can't reliably see a dot in a small box.

## Decision

- **A box with a dot inside is a boundary stone only when the sketch writes it:**
  - BS (the list's boundary stone) at it, or words for a boundary stone;
  - or that code beside its number.
- **Any other code written beside its number names it,** as for a plain post: EP there is the electric post.
- **Where a read drew a post at that point, or one shot from it (0.15 m),** the reads disagree on the dot and the post decides. Never two marks for one box.
- **His plain-box habit (ADR 0333) names a box with nothing written at it,** as a read that saw no dot would have. It's drawn waiting for a look, and said: a read saw a dot in it.
- **Otherwise it's asked:** "A small box with a dot inside, as field notes draw a boundary stone, is drawn at point 8 on the sketch, with nothing written at it."
  - The card says a read can't always see the dot, and that writing the list's code for a boundary stone at it on the sketch, then reading it again, draws one.
  - It offers his habit for a plain box.
- **The cases around that question:**
  - **The point's own surveyed mark stands,** as for every symbol. The question is asked only where that mark isn't the boundary stone.
  - **A list with no boundary stone** says so.
  - **Different codes written beside the number** are said.
  - **Writing at the box that names nothing** is said as written.
- **The reads' merge keeps a symbol's writing whichever read comes first.** Before, the first read's symbol of a kind at a number was kept as it was, and its writing didn't decide anything. Now the writing is what makes a stone.

## Consequences

- **The production read that drew the wrong stones, done again:** BS at 2 (written) and EP at 3.
  - With the habit said as CP, also CP at 10, at 8 (the box one read saw a dot in), and one CP at the lot's corner 5 (the box read at 6 by one read and at 5 by another).
- **The job's other saved reads draw as before,** and every lot is 249.16 m².
- **A plan from field notes that draw boundary stones as a box with a dot and write nothing beside them** gets a question for each, not a stone. Writing BS beside them draws them.
