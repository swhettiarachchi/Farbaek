# Stage 367: Survey Studio on Claude Sonnet 5.5

The owner (2026-12-19), after being shown what the models cost: "check sonnet", "setup sonnet all", "dont use haiku or opus . use sonnet 5.5 i think its better for all works".

The decision is [ADR 0376](../adr/0376-survey-studio-asks-sonnet-for-everything.md).

## What changed

| Job | Before | Now |
| --- | --- | --- |
| The assistant beside the sheet | Haiku 5.5, low effort | Sonnet 5.5, low effort, room for its thinking |
| A plan drafted from a description | Sonnet 5.5, medium effort | Sonnet 5.5, high effort |
| Old plans and deeds | Opus 5.5, medium effort | Sonnet 5.5, high effort, twice the room |
| Field sketches, and the drawn plan checked against its sketch | Opus 5.5, high effort | Sonnet 5.5, high effort |

- One rule picks the model for all of them (`surveyModel`), and a test holds every survey job to it.
- A detail read from "File 1" keeps its place on the paper, as one read from "1" does. Sonnet writes the word.

## Verified

- **The assistant on the real model,** with the app's own instructions and form and the Sample's plan: six requests, misspelt ones, four changes at once and one in Sinhala. All right, in 2 to 5 seconds, about $0.01 each.
- **The old plan's details form** accepted by Sonnet and filled in from a made-up plan given as text.
- **Tests:** the whole suite, 7,143 passed and 20 skipped (712 files, 2026-12-19). Type check and lint clean.
- **Stage 366 on production** (2026-12-19, after its merge): a general question explained in words, a short form answered from the plan's own list, and the Sample's made-up old plan read, put on and reported.

## Not verified

- **Sonnet reading a picture of an old plan or a sketch.** Two made-up old plans with every right answer written down are ready for it, one clean and one worn, but sending them to the Console was refused by this session's own safety check. The first real read on the live site is the first measure.
- The change on production, until it is merged.
