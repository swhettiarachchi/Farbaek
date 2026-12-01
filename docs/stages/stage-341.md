# Stage 341: a second word along a line is asked, and the first live run of stages 337 to 340

Plan 2936 was read on production after stages 337 to 340 went live (build 6cd9ec74e973, 2026-12-01). Then it was checked again with the second check by OpenAI's model, with the owner's authorisation for other AI services.

## The live run

- **The lot:** 5-1-2-4, 249.16 m², as surveyed.
- **The posts' line reads WF,** as on his print, for the first time. Every read before stage 338 said MW.
- **Corner 4's post** is found by where it's drawn, and the line past corner 1 is read to post 8 and left off as the neighbour's.
- **Each boundary wall and fence asks for its clitch.** The north wall's S is offered from the sketch.
- **Both checks see the post boxes** at 4, 5, 9 and 10, which his print marks CP. The plan asks about each. They also see EP at 3.
- **GPT-6.1 Terra's second check** found the line from 9 to 7 on the road's far side, which every Claude read missed and his print draws. It's asked. It also doubted the lot and the south side, each one question.
- **The plan over the sketch** draws on the real photo on the Draft step, corner 4 on its box.

## What was done

- **Both checks read "WF, MW" along the south side,** drawn WF; his print says MW.
  - The word check only asked when the plan's code wasn't among the words read.
  - Now a second code beside the plan's is asked too: a wall's word and a fence's along one side are drawn as the wall and asked (ADR 0328).

## Verified

- `stage339.test.ts`, 11 cases, one for this. Survey, server, AI, app survey and design tests pass (1,886). `eslint` is clean.

## Not yet verified

- The question on production, after the merge.

## Open

- **The reads still don't end the far side at post 7's unnumbered box.** The check finds it; the reader's instruction alone didn't.
- **The habit for a plain box (CP)** isn't carried to a new project, so the posts are asked, not drawn.
- **BS beside corner 2** is still for the surveyor: his print has St there and no BS.
