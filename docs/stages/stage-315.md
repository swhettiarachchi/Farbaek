# Stage 315: every point and mark cross-checked

The owner asked that the field data be aligned with the sketch by deep analysis. Every point, measurement, word and mark is to be cross-checked against the survey, with AI verifying at every stage. The decision is ADR 0319.

## What was done

- `src/core/survey/sketchintel/places.ts` (new): `checkPlaces` places every surveyed point on each photo by the fit, the plan's points first.
- `src/core/survey/sketchintel/check-record.ts`, `verify.ts`:
  - the check's answer has `places`: what the sketch has at each place;
  - `acceptCheck` keeps one answer a place;
  - the findings hold approval where a point the plan uses has another number or nothing, and say a mark at a point the plan doesn't use;
  - the summary counts the points whose own number is where they fall.
- `src/server/ai/sketch-checker.ts`: the prompt and message carry the places, in the same call.
- `src/server/survey/sketches.ts`, `src/app/app/survey/ai-actions.ts`: the places go to the check at both of its calls.
- `src/core/survey/sketchintel/account.ts` (new):
  - `accountForSketch` ties every reading to what it became;
  - `accountFinding` names what nothing uses.

  It's wired into the plan's checks (`qc.ts`).
- `.claude/skills/farbaek-survey-studio/references/survey/field-sketches.md`: what the two real jobs taught, and the point-by-point check (the skill folder is the owner's local one).

## Verified

- `places.test.ts` (synthetic):
  - places on the photo, the plan's points first, nothing off the photo, none without a fit;
  - the message and the prompt;
  - one answer kept a place;
  - the findings and the count;
  - the surveyor keeping the plan as drawn.
- `account.test.ts` (synthetic): every kind of reading tied to what it became, the other reading of a word read two ways, and the note naming what isn't used.
- `sketches.test.ts`: the places reach the checker, and its answers are kept.
- The live read of the second real job, replayed locally (real data on D:, never committed): 25 of 35 readings accounted for. The ten not used, named:
  - the EP and its point 3, which the plan left out;
  - the short MW wall the printed plan shows;
  - the station and backsight (100, 101), and BS;
  - the village and job names, and 0.19.
- The full suite passes. One desktop test failed once under load and passes on every rerun, with and without this change. `tsc` and `eslint` are clean.

## What a fresh review found, now fixed and tested

- "Keep as drawn" was refused for the new doubts: the server only took the old kinds of key. The keys are one shared pattern now (`src/core/survey/keep-keys.ts`), and a test checks every key the findings give fits it.
- A doubt was raised per photo: a point numbered on one photo was doubted for the blank margin of another. It's per point now.
- An old answer could start holding approval once a line was added through its point. Only points the plan drew when checked can hold it.
- A point marked only by a symbol counted as unused. Symbols, texts and dimensions count now.
- The answer could run out of room and lose the whole check. Its room is doubled.
- The summary counted places as points. It says places now.
- "Another number" with nothing written is a mark.
- The account now counts dimensions, says measurements are compared once the coordinate system is confirmed, names a surveyed point the plan doesn't draw, and calls only the chosen date the survey date.

## Next

- Generate the second job on production once this is live, and read what the check sees at each place.
- Draw the EP and the posts this surveyor marks, and leave the station and backsight unasked.
