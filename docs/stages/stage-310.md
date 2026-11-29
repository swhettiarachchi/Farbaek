# Stage 310: one date read two ways is one date

Stage 309 went live (build 92b96c27370a) and was walked on production by generating the owner's real job again from its SDR file and sketch: a fifth production read (test project f723f03d). The decision is a line added to ADR 0310.

## The walk

- **The lot:** 132.70 m², the surveyor's own area, from lines at least two reads drew. No crossings were asked about.
- **The second reading:** it left out four lines read once with doubt that the check doesn't find: 17-16-15, 33-17-18, 13-11 and 11-10-9. Each is said on the plan with a press to put it back.
- **The house:** offered with one join, 14 to 15. Once joined it's 81.95 m² against 81.71 m² printed, with the lot still 132.70 m².
- **Found:** "Surveyed on" came out as 2024-10-14. The sketch's "14/10/" was also read once as "14/10/24", and the rule took the earliest date.

## What was done

- `src/core/survey/autosurvey/plan-details.ts`:
  - `sketchDates` takes one day and month read with two years as one date, the most recent, and keeps both readings;
  - `detailDoubt` says both on the card.

## Verified

- `plan-details.test.ts`:
  - "14/10/24" with "14/10/" gives 2026-10-14, and the card names both readings;
  - two different days stay two dates.
- The full suite passes. `tsc` and `eslint` are clean.

## All live reads of the real job so far

| Read | Test project | Lot | House |
| --- | --- | --- | --- |
| 1 | cf9627fb | 132.70 m² after the second reading | 79.82 m² once joined |
| 2 | 6dac9b7d | 132.70 m² | 79.82 m² once joined |
| 3 | 2331b983 (two visits) | 132.70 m² | 81.98 m² (stage 308) |
| 4 | 26b1d2b4 | 173.36 m² live, 132.70 m² with stage 309 | 81.78 m² once joined |
| 5 | f723f03d | 132.70 m² | 81.95 m² once joined |

The printed plan gives 132.70 m² for the lot and 81.71 m² for the house.
