# ADR 0376: Survey Studio asks Claude Sonnet 5.5 for everything

- **Status:** accepted (stage 367, 2026-12-19)
- **Changes:** for Survey Studio only, ADR 0021 (a model for each step), ADR 0210 and ADR 0372 (the assistant on the fast tier), ADR 0249 and ADR 0310 (sketches and old plans on the strongest model a plan allows). The rest of Farbaek keeps its routing.

## Context

Survey Studio asked three models: Haiku 5.5 for the assistant, Sonnet 5.5 for a plan drafted from a description, and Opus 5.5 for old plans, deeds and field sketches. The owner, shown what each costs (2026-12-19): "setup sonnet all", then "dont use haiku or opus . use sonnet 5.5 i think its better for all works".

## Decision

- **One rule picks the model:** `surveyModel` in `src/server/ai/routing.ts`, the standard tier, for every survey job and on every plan. A test fails if a survey job picks a model any other way. The standard tier can still be switched in Office Space (ADR 0090), and Survey Studio follows it.
- **The settings change with the model.** Sonnet 5.5 always thinks before it answers, and that counts toward the answer's limit. Anthropic's own guide adds that at low or medium effort, with a form to fill, it sometimes thinks until the limit ends the answer.
  - The assistant: low effort still, since somebody is waiting, with its limit raised from 2,000 tokens to 4,000.
  - Drafting, old plans and deeds: high effort, up from medium, with the limit raised from 12,000 tokens to 24,000. At Sonnet's half price, what one read of an old plan reserves is what it was on Opus.
  - Sketches: high effort and 32,000 tokens already.
- **"File 1" is read as file 1.** Sonnet writes the word where Opus wrote the figure, and the app took only a figure: every detail would have lost the place on the paper it was read from. `numberSaid` reads both.

## What was measured

On the app's own instructions and form, with the Sample's made-up plan, in the owner's Claude Console:

| Asked of the assistant | Sonnet 5.5 |
| --- | --- |
| Make lot B4 with points 3 to 6, and what is a traverse | Both right, 2.9 s |
| "make the papper A3 and landscap, hide the point numbers and put todays date" | Four changes, all right, 4.9 s |
| Make lot B2 30 perches | The divide panel, opened with that area, 2.4 s |
| What is the bearing from 3 to 8, and is lot B1 bigger than B3 | Both sent to the tested code, 1.9 s |
| "explane me simple what is bearing and who use it" | A right and simple explanation, 2.4 s |
| Make the paper A3, in Sinhala | Right, answered in Sinhala, 2.1 s |

About $0.01 each, before the saving from a cached prompt; Haiku was about $0.001. The old plan's details form, the largest Survey Studio sends, was accepted and filled in from a made-up plan given as text.

## Not measured

**How well Sonnet reads a picture of an old plan or a sketch, beside Opus.** Opus was chosen for that in ADR 0249 and ADR 0310 because a wrong boundary costs more than a read. What protects the surveyor doesn't depend on the model: figures are copied twice and set side by side, each lot is checked on its own closing and extent, nothing unclear is ticked, and every value waits for the surveyor. If Sonnet misses more, it will show there as more things marked unclear or to check, and the way back is one line in `surveyModel`.

## Consequences

- A question to the assistant costs about ten times more than on Haiku. An old plan's read costs less: half the price a token, with more thinking. Both are Farbaek's own cost while Survey Studio's AI is free (ADR 0212), inside the same daily limits.
- Build, Chat and Research aren't touched. Their models are part of what each plan pays for.
