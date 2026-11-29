# Stage 313: Farbaek audits the lot it drew

The owner found that two production reads of their second real job drew a wrong lot, and asked that Farbaek find its own errors without them checking. The decision is ADR 0317.

## What was done

- `src/core/survey/sketchintel/audit.ts` (new):
  - `auditLots` checks each lot Farbaek drew and the surveyor hasn't confirmed: the check's verdict on it, a line through it, the area written inside it, and notes on rejected sides and misplaced corners;
  - `coordinatesOnSketch` finds the surveyed points whose coordinates are written on the sketch;
  - `auditFindings` gives a must-fix for a doubted lot, and notes where the area or coordinates agree.
- `src/core/survey/qc.ts`: the audit runs with the plan's other checks.

## Verified

- `audit.test.ts` (synthetic):
  - a lot the check rejects is a must-fix that holds export, and the surveyor's confirmation ends it;
  - a fence through the lot is a doubt; a wall jogging along its side, or a house built over it by 6 cm, is not;
  - the written area agrees, differs, or is ignored (a coordinate, a stray figure, one outside the lot);
  - the notes never doubt alone;
  - only Farbaek's unconfirmed lots are audited;
  - coordinates on the sketch are matched.
- Mutation checks: with the depth rule or the area range taken out, the tests fail.
- Every production read of both real jobs, replayed locally (real data on D:, never committed):
  - every wrong lot the surveyor was shown is caught;
  - none of the 18 states with the right lot is doubted;
  - the first job's wrong lots aren't caught before the check has run, which Generate Plan always runs.
- The full suite passes. `tsc` and `eslint` are clean.

## What a fresh review found, now fixed and tested

- A lot drawn from field codes, once doubted, had no card to confirm it on: a dead end. Only lots drawn from a sketch are audited now.
- Drains, ditches and banks crossing a lot doubted it. Only walls, fences and lines of unknown kind count.
- Curved sides were left out of the area. The plan's own area is used, and the test fails without it.
- A check verdict on an older shape of the lot, or one the surveyor kept as drawn, still doubted it. Only live verdicts count, as on the check's own cards.
- A spot level could be read as the area, and a stray figure could hide the real one. Figures near a level are ignored, and several figures doubt nothing.
- The coordinates note claimed too much, and matched round assumed origins. It now says less, and never matches round figures.
- Speed: lines nowhere near the lot are skipped, and nothing is allocated per sample.
- The card now leads to the Lots step, as its words say.

Every real read was scored again after the fixes: the same wrong lots are caught, and still no right lot is doubted.

## Next

- Check the lot again when the second reading redraws it, so the new lot isn't left unchecked.
- Find the right lot when the audit doubts one. It can't be found from the written area alone: 84 outlines of the second job's points come within 1% of 249.397. It has to come from the sketch's lines, read again with their places (stage 312).
- Generate the second job again on production once stages 312 and 313 are live, and compare it with the printed plan.
