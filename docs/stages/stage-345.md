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
- SHA-256 (Unix line endings) `dd899a3f6087a7f642ba48e3b462632d6d63a172a271a8abd2fc0252c5067191`.
- Applied on production by the owner before the merge of #402, 2026-12-01, with `apply-migration.ps1` and its `-Check`: the table, the function with its 10 arguments, and no insert for signed-in people. Read back `t`.

## On production

- #402 merged 2026-12-01 at 10:36 UTC. Production serves build `7a3eef7a01a8`, the id of the merge `093462ff`.
- Looked at signed in, on the latest plan 2936 project, without saving anything:
  - the project loads with its corrections read, and History says there are none;
  - a point's card has "Correct its values", turned on;
  - on lot corner 1, the form opened with its exact values. A 0.1 m change east showed the move and the lot going from 248.33 m² to 247.36 m². Cancelled, and the plan had no unsaved changes.

- Then, on the owner's go, one correction saved and put back on that test copy (live-19):
  - point 1's easting 990.108 to 990.118, with a reason saying it was a test;
  - the card showed the new value, the Corrected mark, the field values and the check's note. The Points step marked it, and the Points tab's Corrected filter appeared;
  - the Check step had `POINT_CORRECTED` with the reason, and the lot followed (248.33 m² to 248.24 m², as the preview said);
  - History listed it with both sets of values. The points CSV had 990.118, and the checks and sources report was made (a 30 KB PDF);
  - "Back to the field values" put 990.108 back everywhere: the card, the Points step, the CSV and the lot's 248.33 m². The check's note went, and History kept both entries.

## Not yet verified

- Approving again with "Save it as a new version" on production. Live-19 can't be approved: its lot has no label and Farbaek's own check doubts it, and both stop approval and the PDF and DXF. It's tested in `point-correction.test.ts`, and waits for a real job with an approved plan.
- The report PDF's text: it was made, but not read on production. Its contents are tested in `point-corrections.test.ts`.
