# ADR 0371: The assistant is a conversation beside the sheet, and it acts

- **Status:** accepted (stage 363, 2026-12-18). ADR 0372 replaces the bar on narrower screens with an area under the sheet.
- **Builds on:** ADR 0210 (a drafting assistant that never writes a value), ADR 0368 (the old plan set beside the new one), ADR 0369 (the same plan again), ADR 0370 (a plan printed in one press).
- **Changes:** two lines of ADR 0210. "A chat window beside the plan takes the surveyor's eyes off the sheet" no longer holds where the screen has room for both. "Changes from the model always wait in a card" now holds for what the plan says, not for how the sheet looks.

## Context

The owner asked for a chat panel beside the plan that understands the project, answers about the actual plan, asks when something needs confirming, makes the change itself and says what it did, with one rule above the rest: it never invents a measurement, a coordinate, a boundary or any other survey fact.

Stage 195's assistant already kept that rule, and was a bar over the foot of the sheet. Three things were missing for what the owner described. It showed one card at a time and no conversation, so nothing said what had been done a minute ago. It never spoke first. And it could not answer the questions a surveyor asks about the whole plan ("is everything from the old plan here?", "is it ready to print?", "are the points right?"), because those answers belong to the old-plan report, the print checks and the point checks, which it did not read.

## Decision

- **One assistant, drawn two ways.** Where the editor has room for a column beside the sheet (56rem and wider), the column holds the conversation: what the surveyor said and what came of it, oldest first, earlier visits from the project's record above this visit's, the card that waits for them in its place, and the line to type or talk into at the foot. A switch at the head of the column gives the plan's tools back, and the choice is remembered. On a narrower screen it stays the bar over the sheet. Both are the same component with the same rules; neither is a separate chat.
- **Today's date is put there by code.** A new operation, `set_today`, names a date field and carries no date. The browser gives the surveyor's own day, the server takes it only if it is a real date within two days of its own clock, and the check requires the surveyor's words to say today. Only the new plan's own dates can take it (the date they sign under, surveyed on, partitioned on), never the earlier plan's.
- **What is done at once, and what waits** (`atOnce`, `waitsForYou` in `src/core/survey/assistant/proactive.ts`, with their tests):
  - How the sheet looks (layers, a label's place, paper, orientation, layout) is done at once and can be undone, whoever read the words, unless the version is approved. A layout is changed only when the words name it.
  - Today's date goes straight into a date nobody has filled in only when tested rules read the surveyor's own words as asking for it, and the device's day is within two days of the server's (the page carries the server's day; `dayIsNear`). It waits for a press when a model chose the date field, when the clocks don't agree (the card says so), when the version is approved, and when the plan is a copy of an old plan: the same plan made again, or one drawn from the old plan's figures (ADR 0369). The date written is said with the change.
  - Everything the plan says (a field, a lot, a road, a note, a number, a removal) waits for one press, with every value shown. A date that stands is never replaced without that press, and the card says what it replaces and where that came from.
- **Four more answers come from the engine** (`answer.ts`), with no model: what the old plan's list still holds open, in the paper's own words, with the way to settle it; whether the plan can be printed and how the sheet prints, with a Print press that uses the Plan step's own control; what the checks find about the points; and where the dimensions come from. Asked to "correct" points or dimensions, it says what the checks found and where a correction is made. It never moves a surveyed point and never types a dimension: both are the survey's record.
- **It says what a change did** (`aftermath`): which checks that stop printing or approval the change settled, which it raised, and what still stands, worked out by running the checks on the plan before and after.
- **It speaks first, by rule** (`whatNext`): at most three things, each a fact from the plan with one press to act on it: no points to draw from, no lots, lines of the old plan not settled, checks that stop printing, things waiting before approval, an empty date ("Shall I put today's?"). A press on an answer is the surveyor's own instruction and goes through the same checks as typed words. One put away comes back only when its count changes. On an old plan made again it never offers today's date.
- **There is one assistant on the page.** The bar and the column are one component drawn into a holder that is moved between them, so a wider window or full screen ends nothing in flight. A new turn puts away the cards before it, except one still waiting for the surveyor.
- **It remembers.** The model is given the last instructions and their outcomes from this visit and, when this visit is young, from the project's record: the surveyor's own words and an outcome only, never a model's reply. The conversation shows earlier replies as text.
- **The model is told counts, nothing more:** how many lines of the old plan wait and how many checks stop printing or approval, so it can send a question to the right answer. It never sees a finding's words or a line of the old plan, and the counts change nothing by themselves.

## Why not the obvious alternatives

- **Let the assistant correct points or figures it thinks are wrong.** That is how a plausible wrong number reaches a legal plan, and the owner's own rule forbids it. A point is corrected on the Points step, by the surveyor, with a record (ADR 0347).
- **Let the model write today's date.** A model's idea of today is a guess. The surveyor's own device knows it.
- **Fill today's date wherever a date is empty.** On an old plan made again that would put today over the paper's own date, which the owner ruled out.
- **A general chat that can call any function.** A closed list of operations, each checked against the surveyor's own words, is what makes "never invent" enforceable. A new ability is a new operation with its checks and tests.

## Consequences

- **A change made at once from the model is still recorded and can be taken back** from the conversation, as one made by the local rules is.
- **"Regenerate the plan" changes nothing by itself.** The sheet is drawn from the points and details every time one changes; the assistant says so and lists what the plan still needs.
- **The answers are as good as the checks.** They compare the plan with itself and with the old plan's list. They can't know a figure was read wrong in the field or copied wrong by the reader in a way the checks allow. The answers say so.
- **The conversation shows the last twelve earlier instructions.** The record itself holds more, on the project.
- **No migration.** The record of turns already held each reply.
