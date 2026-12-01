# Stage 345: audited corrections to surveyed points

After stage 344, a wrong shot could only be imported again under a new number. The owner asked for the follow-up: correct a surveyed point's values and keep the original field record. The decision is ADR 0347.

## What was done

- **Schema v110:** `survey_point_corrections`, a row beside the point for each correction, with the values before, the reason, who and when. Rows are only added, by `app_survey_correct_point`, which checks the role again, locks the project's points and audits each one. The point's own row never changes.
- **Read in one place:** `loadSurveyProject` gives the points as they are now (`withCorrections`). The plan, checks, exports and approval hash follow with no other change. A project whose corrections can't be read isn't shown.
- **On a point's card on the Points tab:**
  - "Correct its values", with a reason. Before saving, it says how far the point moves, each lot's area before and after, and whether an approval stops counting.
  - "Back to the field values".
  - A Corrected mark, the field values and the history.
  - Turned off, with the reason, for anyone who can't change the plan.
- **Elsewhere:**
  - a "Corrected" filter on the Points tab;
  - an information check, `POINT_CORRECTED`;
  - the Points step's mark;
  - History's list;
  - a part in the checks and sources report.
- **The sentences that promised a point never changes** now say what's true.

## After review

A fresh review found three faults and two smaller ones, each fixed and tested:

- **A file repeating a corrected point was refused,** with either set of values, since the checks compared it with the corrected values and the database with the imported ones. A repeat with either is now added, sent with its imported values.
- **A lapsed approval led nowhere:** each version is approved once and a correction changes no drawing. The Approve step now offers "Save it as a new version". This also covers a change of Farbaek's checks.
- **Every project would go down if the code went live before v110.** A missing table now reads as no corrections, and saving one says the update isn't applied yet.
- **Smaller ones:**
  - a field book measuring from a corrected station now records which, and the report says so;
  - two sentences still said "as imported".

## Verified

- `tests/db/survey-point-corrections.test.ts` (7), `src/core/survey/stage345.test.ts` (19), `src/server/survey/point-corrections.test.ts` (7), `src/app/app/survey/point-correction.test.ts` (7), and a new case in `add-to-plan.test.ts`.
- Survey, server, app, component and design tests pass. `tsc` and `eslint` are clean.
- In the demo workspace, at 1280 and 375 px:
  - the card's form and its preview: the move, lot B1's area before and after, and the approval;
  - the demo refusing the save, with its reason;
  - the restore form;
  - the Sample's turned-off button with its reason;
  - History's list.

## The migration

- File: `supabase/migrations/20270120090000_survey_point_corrections.sql`.
- Apply before the merge, with the SHA-256 and the read-back given in the PR.
- Read back on production: not yet.

## Not yet verified

- On production after v110 and the merge: a correction made, approved and exported on a real plan.
