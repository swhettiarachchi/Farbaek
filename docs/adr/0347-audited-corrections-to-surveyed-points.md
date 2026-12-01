# ADR 0347: Audited corrections to surveyed points

- **Status:** accepted (stage 345, 2026-12-01)
- **Builds on:** ADR 0346 (field points checked on the plan), ADR 0245 (the checks and sources report), the survey schema v93 (surveyed points are never updated).

## Context

Stage 344 put every surveyed point on the plan, with the field data beside the drawing. A surveyor could reconnect a corner or a line to another point, but never change a point. A wrong shot (a mistyped coordinate, a wrong target height, a wrong code) could only be fixed by importing it again under a new number. The owner asked for the follow-up: a correction to a surveyed point that keeps the original field record.

What had to hold:

- **Raw observations stay as they are.** `survey_points` rows are never updated, and the file each came from stays in `survey_sources` with its SHA-256.
- **Nothing changes silently.** A change to a measurement says what it changes before it's saved, and keeps who, when and why.
- **An approval covers the values it was given.** `approvalHash` covers the coordinates and codes a plan uses (every point while the field points print).

## Decision

- **A correction is a row of its own, beside the point** (schema v110, `survey_point_corrections`):
  - the values the point has from then on (easting, northing, height and code, with the same limits as a surveyed point);
  - the values it had just before, which for a point's first correction are its own row's: so a point's field values are always its first correction's "was";
  - whether it puts the field values back, the reason (3 to 300 characters, one line), who and when.
- **Rows are only ever added,** by `app_survey_correct_point`, which only the service role can run:
  - it checks the person's role again and that the project is open, and takes the project's points lock;
  - it refuses a point of another project or workspace, a correction that changes nothing, and more than 500 in a project;
  - it stamps the time under the lock (`clock_timestamp()`), so two saves can't swap their order;
  - it audits each one (`survey.point_corrected`, with the point, from, to, the reason and whether it restores).
  - Members read corrections through row security. Nobody can insert, update or delete one directly.
- **"Back to the field values" is a correction too.** Nothing is ever taken out of the record.
- **Applied in one place.** `loadSurveyProject` reads the corrections with the points and gives back the points as they are now (`withCorrections`, in `src/core/survey/corrections.ts`). The plan, the checks, the exports and the approval hash all read those points, with no other change.
  - If the corrections can't be read, or one row can't be parsed, the project isn't shown: showing field values while corrections exist would put points where the surveyor said they aren't.
  - Before v110 is applied there is no table, so no correction can exist: that reads as none, and projects keep working. Saving a correction then says the update isn't applied yet.
  - The points as their files gave them are kept beside (`asImported`), only for comparing a new file with what the database holds.
- **Adding a file to a plan with corrected points:** a repeat of a point may carry the values it was imported with or those it was corrected to. Either is no clash, and it's sent with its imported values, which the database keeps once. Anything else is a clash, said against where the plan has the point now.
- **A field book measuring from a corrected point** uses the corrected value, the one the surveyor put it at. Its source records which points and the values they had then, and the report's notes on that file say so.
- **Corrections belong to the project, not to a version.** A point has one set of values at a time, as with an import. Every version of the plan uses them, and bringing back an older version doesn't undo one.
- **Approval:**
  - A correction to a point an approved version covers changes its hash, so the approval stops counting ("no longer matches the plan as computed now"), as for any other change.
  - The card says so before the save, and the action's answer says so after.
  - Each version is approved once, and a correction changes no drawing, so the Approve step offers "Save it as a new version": the same drawing saved again, which the surveyor checks and approves. The earlier version and its approval stay in the history. This also ends the dead end a change of Farbaek's checks left before.
  - An approval made after a correction hashes the corrected values. Putting the field values back makes the earlier approval match again, and the answer says so.
- **Where it shows:**
  - On a point's card on the Points tab beside the drawing:
    - "Correct its values" opens a form with the easting, northing, height and code, and a reason.
    - Before saving, it says how far the point moves (east and north), each lot whose area changes with its area before and after (by the plan's own code), and whether an approval stops counting.
    - "Back to the field values" asks only for a reason.
    - A corrected point shows a Corrected mark, its field values and its history.
    - Someone who can't change the plan sees the button turned off, with the reason.
  - The Points tab marks corrected points and can list only them.
  - The checks carry an information finding, `POINT_CORRECTED`, for each point still corrected. It doesn't put a point under "Needs a look" by itself.
  - The Points step marks a corrected point. History lists every correction, newest first.
  - The checks and sources report has a part, "Corrections to surveyed points", with each correction's values before and after, who, when and why. Its sentence about where coordinates come from says "except where a correction above says otherwise" when there are any.
- **The form reads numbers strictly.** A comma is never read: "12,5" could be twelve and a half or a hundred and twenty-five, so the surveyor is asked again. Prefilled values are the point's exact values, not rounded ones, so an untouched field never changes a value.
- **The sentences that promised a point never changes now say what's true:** the field record is kept as imported, and a correction is saved beside it.

## Consequences

- A mistyped shot is corrected in place, with the reason, and the plan, checks and exports follow. The field file and its values stay, and come back in one press.
- A field book imported after a correction to one of its stations starts from the corrected station, and says so. Putting that station back later doesn't move the points worked out from it.
- Schema v110 is applied before the merge, as always. If it isn't, projects still work and corrections say they can't be saved yet.

## Verified

- `tests/db/survey-point-corrections.test.ts`, 7 cases (PGlite, synthetic):
  - corrections and restores, with the values before each;
  - the audit event, and the point's own row unchanged;
  - refusals: another workspace, a viewer, a short reason, missing values, an archived project and no change;
  - members read, and nobody writes directly;
  - an import of the original file still skipped;
  - the owner's read-back line from `scripts/vps/check-migrations.ps1` is true.
- `src/core/survey/stage345.test.ts`, 19 cases: the latest correction wins, the field values, restores, the words, the finding, Needs a look, the report's lines, the approval hash, the lots' areas, the form's number reading, repeats in a new file, and a field book's points and source note.
- `src/server/survey/point-corrections.test.ts`, 7 cases: the report part with and without corrections, a 300-character reason inside the page, an approval lapsing and coming back, and reading corrections (none before v110, nothing trusted on any other error).
- `src/app/app/survey/point-correction.test.ts`, 7 cases: the correction and restore actions, their refusals and messages, and saving a version again for approval.
- `src/app/app/survey/add-to-plan.test.ts`: a file repeating a corrected point with either set of values is added; anything else is a clash.
- A fresh review found three faults and two smaller ones, each fixed and tested: files repeating a corrected point refused, no way to approve again after a lapse, every project down if v110 wasn't applied, a field book's provenance, and two stale sentences.
- Survey, server, app, component and design tests pass; `tsc` and `eslint` are clean.
- In the demo workspace: the card's form, its preview and the demo's refusal at 1280 and 375 px; the Sample's turned-off button with its reason; History's list.

## Not yet verified

- On production after v110 is applied and the merge: a correction made, approved and exported on a real plan.
