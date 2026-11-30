# ADR 0333: A plain box is his concrete post: a sketch habit he says

- **Status:** accepted (stage 330, 2026-11-30)
- **Changes:** ADR 0304 (the surveyor's sketch habits): a habit can be said for a symbol as well as a line.

## Context

The owner's father, a practising licensed surveyor, draws a concrete post on his sketches as a small box with nothing written at it. His printed plans write CP at each one: on the second real job, at 4, 5, 9 and 10. He says this is his own convenience, not the standard, which is a dot with CP beside it (2026-11-30).

Farbaek's reader calls such a box a post. On the common list three marks name a post (CP, EP, TP). So each plain post asked "A post is drawn at point 9, and the code list has more than one", and nothing was drawn. Habits (ADR 0304) let a surveyor say once what a line drawn a way means on their sketches. They were offered only on a drawn line's card, and only for lines.

## Decision

- **A habit for a plain box.** "On my sketches, a small box at a point, with nothing written at it, is a concrete post (CP)."
  - Its choices are the list's marks that name a post.
  - It's saved only by the surveyor's press, carried to their next plans as the line habits are, and can be forgotten.
  - It's never a default: it's his way, not the standard.
- **Where it's offered:** on the card of the question a plain post raises. The plan page shows the first such card above the folded notes, because one answer settles every one.
- **Saying it:** the posts it now names go on the plan, waiting for the surveyor, as anything a read drew does. A point already given a symbol keeps it, and nothing else is added.
- **What it never overrides:**
  - A mark's code written beside the number, such as EP at 3: that's the sketch's own writing, and it wins.
  - A box with a dot inside: that's a boundary stone (ADR 0332).
  - A post with anything written at it.
  - A post one shot (0.15 m) from a mark the sketch names otherwise: a boundary stone, a symbol's own code, or a code written beside a number. One box tied to either shot may be that mark, so the post is asked about, and the card says why the habit wasn't used.
  - A post where different codes are written beside its number.
- **What it's called:** the reader reports a post, not its shape, so the habit is said as "a post's mark at a point, with nothing written at it". On his sketches that's the small box.
- **The card offers every post the list has, up to six,** since nothing on a sketch ranks them.
- **Forgetting it takes off the posts it drew that he hasn't confirmed,** and their questions come back. Saying it as another post swaps those for the new one. A post he confirmed is his and stays.
- **A habit-drawn post is drawn sure,** as a line drawn by a habit is: it's the surveyor's own word.
- **One post drawn at two shots of it is one mark.** Two marks of one code at points within 0.15 m (one mark on a sketch, ADR 0322) are drawn once, at the lot's corner when exactly one of the two is a corner, and that's said. Otherwise both stay as read. On the job, one read tied the box at the south-east corner to 6 and another to 5, 12 cm apart. His print writes CP once, at the corner 5.

## Consequences

- **The second job's latest production read, with the habit said (CP):**
  - CP at 10 and 9 (the road's far side), 8 and 5;
  - EP at 3, as written;
  - the lot as before, 249.16 m².
  - His print also writes CP at 4, where this read tied no number to the box.
- **Without the habit, every saved read of both jobs draws as before.**
- **The card isn't yet seen in a browser before the merge:** the demo workspace has no sketch. It's looked at on production after the merge, without pressing it: saying the habit is the surveyor's.
