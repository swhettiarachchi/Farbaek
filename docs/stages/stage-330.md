# Stage 330: a plain box is his concrete post

The owner's father draws a concrete post on his sketches as a small box with nothing written at it: his own convenience, not the standard. The owner asked for it to be built as his habit (2026-11-30). The decision is ADR 0333.

## What was done

- **`src/core/survey/sketchintel/classify.ts`:**
  - a "box" habit style, whose choices are the list's marks that name a post;
  - `symbolEntry` names a post with nothing written at it by the habit.
- **`src/core/survey/sketchintel/interpret.ts`:**
  - the habit draws plain posts, sure, said as his;
  - a mark's code written beside the number still wins;
  - a box with a dot (a stone) is never touched;
  - a plain post's question carries the habit for its card;
  - two marks of one code at two shots of one post are drawn once, at the lot's corner when exactly one shot is one.
- **`findings.ts`, `qc.ts`, `exceptions.ts`:** the question's card offers the habit, with the list's posts.
- **`src/components/survey/needs-you.tsx`:** the first card with the offer is shown above the folded notes.
- **`src/core/survey/sketchintel/apply.ts` (`withHabitPosts`) and `saveSketchHabitAction`:** saying it puts the posts it names on the plan, waiting for him.
- **`src/core/survey/document.ts`:** a plan keeps the box habit beside the three line habits.

## Verified

- **`src/core/survey/sketchintel/stage330.test.ts`** (synthetic, 15 tests):
  - the habit's matching, wording and choices, on the common and the Department's lists;
  - what it names, and what it doesn't: anything written, a stone, another symbol;
  - kept in the plan;
  - the question, the finding and the card offering it;
  - plain posts drawn as CP, sure, and asking nothing;
  - EP written beside a number winning;
  - a stone's point;
  - saying it puts only the posts it names on the plan, waiting, never over a point with a symbol;
  - one post at two shots drawn once at the lot's corner, or both kept when that doesn't settle it.
- **The second job's production reads, with the habit:** CP at 10, 9, 8 and 5, EP at 3, lot 249.16. live-14 drew CP at both 6 and 5 until the one-mark rule.
- **Without the habit:** every saved read of the second job draws as before, and the first job's are identical.
- **Checks:** survey, server AI and design tests pass (1,691); `tsc` and `eslint` are clean.

## What a fresh review found

Each point below was fixed and has a test; the first two were checked to fail without their fix:

- **The habit drew a sure CP one shot from a box the sketch marks as something else:** a stone at 4 with a plain post read at 9, 0.13 m away, or EP written beside 4. Now the habit is held back there, the post is asked about, and the card says why.
- **With EP and TP both written beside a post's number, the habit won and said nothing was written.** Now it's held back there.
- **Forgetting the habit left its unconfirmed posts on the plan,** contradicting the question that came back. Saying another code left the old posts too. Now both take them off; confirmed ones stay.
- **Copy:**
  - "Farbaek doesn't ask about these lines" (the habits list) and "Farbaek won't ask about those lines" (the start screen) no longer say lines.
  - The forget message keeps its sentence whole.
  - The card no longer promises "a small box", since the reader reports a post, not its shape.
- **The card offered three posts at most,** so the Department's list lost its telephone post. Now it offers up to six.

Left as it is, as before this stage: a symbol the surveyor removed comes back when the sketch is read again.

## Not yet verified

- **The card in a browser:** the demo workspace has no sketch with posts. After the merge it's looked at on production, on the second job's test project, without pressing it, since saying the habit is the surveyor's.
