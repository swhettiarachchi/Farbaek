# ADR 0355: The title sentence writes "in Plan No." as the printed plan does, and "depicted in" when the surveyor chooses it

- **Status:** accepted (2026-12-02, after stage 352's production check)
- **Builds on:** ADR 0203 (the classic sheet and its title sentence), ADR 0208 (the block-out plan's clause), ADR 0277 (drafting choices a profile carries), ADR 0354 (the registration, the last drafting choice added).

## Context

The title sentence names the earlier plan a survey goes back to. Since stage 191 it has written "… of lot B depicted in Plan No.12 dated … made by …, Licensed Surveyor", the wording of the six practising plans the classic sheet was modelled on (`REFERENCE_PLANS_ANALYSIS.md`, S22 in `STANDARDS_RESEARCH.md`).

Stage 350 was checked on production by reading a practising surveyor's printed plan into a test copy of the same job. Every part of the sentence came out as the print has it except one word: the print says "of lot … in Plan No. …", without "depicted". The owner chose to match the print.

Both wordings are in practising use, and neither is set by a rule we have found. So one has to be the default and the other a choice.

## Decision

- **The default is "in Plan No."** ("in my Plan No." for the surveyor's own earlier plan), as the printed plan words it.
- **"depicted in" is a drafting choice,** `depictedIn` in the plan's settings, stored only when on:
  - on the Title tab, under the earlier plan's fields, shown once there is an earlier plan number (and while it's on, so it can always be turned off);
  - carried to the next plan and an office profile, and learned from a surveyor's recent plans, like the other drafting choices (`DRAFTING_SETTINGS`);
  - listed in the comparison of two versions.
- **The block-out plan's own clause follows it:** "a planned sub division of lot B1 in my Plan No. …", or "depicted in my Plan No." when chosen. This changes the wording ADR 0208 recorded.
- **The Title tab's field is called "Earlier plan No."**, as the in-place editor (stage 351) and the review already say, rather than "Depicted in Plan No.", which would read oddly beside the choice.
- **What a reader is told to read doesn't change.** A deed or an old plan that says "depicted in" still gives the earlier plan's number; the wording is the sheet's, not the reader's.

## Consequences

- A plan printed or exported from now on says "in Plan No." unless the surveyor turns the choice on, including plans saved and approved before. An approval binds the plan computed from its records, not the sentence's wording, as with stage 352's scale bar; the meaning of the sentence is the same.
- A surveyor who writes "depicted in" turns it on once; their profile and next plans carry it.
- No migration: the setting lives in the plan document and the profile's body.
- Tests: `plan.test.ts`, `blockout.test.ts`, `stage351.test.ts`, `stage350.test.ts` and `stage352.test.ts` (the sentence on the sheet both ways, the setting stored only when on, the profile carrying it). Each new test was seen to fail with the wording forced either way.
