# ADR 0369: The same plan made again, or a new survey of the land

- **Status:** accepted (stage 361, 2026-12-18)
- **Builds on:** ADR 0352 (details read from an old plan), ADR 0365 (an old plan's figures drawn as a copy), ADR 0368 (the old plan's writing set beside the new plan).

## Context

Until now an old plan was always read as the plan a new survey cites: its number and date went to "as depicted in Plan No. …", and the new plan's own number and dates were left for the surveyor. That is right for a resurvey.

It is wrong for the other thing surveyors do with an old plan: make the same plan again (a clean copy of a worn sheet, a plan redrawn from its own figures). There the old plan's number is the plan's number, its date is the plan's date, and the plan it cites is the one the new sheet cites. Read as a resurvey, every one of those was put in the wrong place or left empty, and the owner's rule "do not replace original dates with today's date" had no way to hold.

## Decision

- **The plan says which it is** (`detailsRead.as`: `same` or `resurvey`), and the surveyor chooses on the Draft step. The choice is offered only when the read found what it needs (`canChooseAs`).
- **The same plan again** carries the old plan's own number, its date and its surveyed-on date into the new plan's own fields, and cites the earlier plan the old one cites. **A new survey** has its own number and dates, which only the surveyor can give, and cites the old plan itself.
- **Only into fields nobody has typed or confirmed.** A field the surveyor filled is left as it is and named in what the choice says back ("kept yours: …"). A date is carried only where the paper prints a whole one. Nothing is worked out.
- **A plan started from nothing but an old plan's scans starts as the same plan again.** With no survey file, there is no new survey for it to be a plan of. The surveyor can change it.
- **On the same plan again, today's date is never offered or filled in by itself** (ADR 0371): its dates are the old plan's own.
- **The comparison knows the choice** (ADR 0368): on a new survey, the old plan's own number and date are "changed on purpose", with the reason; on the same plan again they must be carried.

## Consequences

- **The old plan's own facts land in the right fields** for both kinds of work, and the report can say whether they did.
- **A plan made again is still a copy.** It is drawn from the old plan's printed figures on local coordinates (ADR 0365), says so on its face, and cannot stand in for a survey.
- **The surveyor who signs it is today's surveyor.** The old plan's surveyor is carried as the old plan prints them; no signature, seal or certification is made.
- **No migration.**
