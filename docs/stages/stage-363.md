# Stage 363: the assistant as a conversation beside the sheet, that acts

> Changed by stage 364 ([ADR 0372](../adr/0372-the-assistants-own-area-and-a-form-claude-accepts.md)): there is no bar over the sheet any more, `assistant-dock.tsx` is now `assistant-panel.tsx`, and the AI answered nothing on production on 2026-12-19, because Claude refused the form of its answers.

The owner (2026-12-18): "I specifically want a dedicated AI chat panel on the side of the survey plan generation interface... The AI must understand the request, analyse the current plan, resolve problems, and make the requested changes directly." And: "never invent measurements, coordinates, boundaries, or other legal survey information. When information is unclear or cannot be verified, ask the surveyor for confirmation." The decision is ADR 0371, which changes two lines of ADR 0210.

## What was already there

Stages 202 to 210 built the assistant as a bar over the sheet: a request typed or spoken, read by tested local rules or by a model into a small set of plan operations, each checked against the plan by code, shown in a card with its values, and applied only on a press. It could answer a few questions from the plan (areas, a perimeter, the scale, what the checks say). It was one request at a time, said nothing by itself, and every change, even hiding a layer, waited for a press.

## What is built

### A conversation beside the sheet

- **On a wide screen the Plan step's side column is the assistant** (`AssistantDock layout="panel"` in `src/components/survey/assistant/assistant-dock.tsx`, mounted by `plan-editor.tsx`): the thread of this visit, the earlier requests kept with the project, the cards that wait, and the box at the foot. A switch above it turns the column to the plan's tools and back; the choice is kept in the browser. Opening a tab of the tools (the Sheet tab from a check's link, the details of a selected thing) turns the column to them.
- **On a phone, and when the column has no room, it stays the bar** over the sheet, as before.
- **The thread** (`thread.tsx`) keeps each request with what came of it: the answer, what was changed (each change in words), what that did to the checks, what was left out and why, and Take back.
- **It is the same assistant, not a second one.** One reader, one set of operations, one check, one record (`survey_assistant_turns`). Nothing was added to the database.

### It acts

- **A change to how the sheet looks is made at once, with Undo:** layers, a label's place, the paper and scale, the lettering (`atOnce` in `src/core/survey/assistant/proactive.ts`).
- **A change to what the plan says waits for one press,** with its values shown, as before.
- **Today's date** is its own operation (`set_today`). The day is never the model's: the browser gives its own day, the server takes it only within two days of its clock (`todayFrom`), and the surveyor's words must say today. Into an empty date it is made at once. Over a date that stands it waits for a press, and the card says what it replaces and whether that was read from a paper.
- **On an old plan made again the dates are the old plan's own:** today's is never offered there, and a request for it says why.
- **What a change did to the checks is said after it** (`aftermath`): which it cleared, which it raised, how many still stand.

### It brings things up

`whatNext` gives at most three cards, from the plan as it stands, by tested rules and with no model: what the old plan has that the new one doesn't, what stops printing, what waits before approval, a date nobody filled in, and that the plan is ready to print. Each has one press, and the press sends words the local rules read, so it works with the AI off. A card can be put away.

### It answers from the plan

New answers, each worked out by tested code from the plan and never by a model:

- **"Have you included everything from the old plan?"** The transfer report of stage 361: what isn't on the plan, what differs, what was hard to read, with the way to the card.
- **"Make this plan ready for printing."** What stops printing, each with what to do, and the way to the checks. When nothing does, the paper and scale, and a Print button that is the Print control's own press.
- **"Are all the points placed accurately?"** How many points the plan has, how many are used, which the checks question (duplicates, a corner off its side, corrections that wait), and that a surveyed point is never moved by the assistant.
- **"Check the measurements and boundaries."** What the checks say of closure, the boundary, areas and the stated extent.
- **"What is missing?"** The empty fields and what waits.

The model is told counts only (`facts`), never a file's contents or a name it could repeat as an instruction.

### What it will not do

- Move a surveyed point, type a bearing, a distance or an area, or correct a figure: a point's correction is the surveyor's own audited step (stage 345), and the assistant leads there.
- Approve a plan, choose a surveyor or sign.
- Replace a date or a name read from a paper without the surveyor's press.

## What a review of the finished code found

- **Today's date went in at once from the device's clock, and the change didn't say which date.** The date is now said with the change ("Put today's date, 19.12.2026, in the title: plan date"). The page carries the server's day; the device's day is used at once only when it is within two days of it (`dayIsNear`). Otherwise the change waits in a card that says the clock doesn't agree.
- **A model could choose which date took today's, at once.** Today's date goes in at once only when tested rules read the surveyor's own words as asking for it. A model's waits for a press.
- **A plan drawn from an old plan's figures wasn't treated as a copy.** It is: its dates are the old plan's own, so today's waits.
- **A model could lay the whole sheet out again from words that never named a layout.** The words must say classic or panel.
- **A typed change to how the sheet looks was made at once on an approved version.** An approved version is changed only after a look, whoever read the words.
- **Making the window wider ended a conversation in flight,** and could start live talk twice, because the bar and the panel were two assistants. There is now one, drawn into a holder that is moved between the foot of the sheet and the column. Going full screen doesn't start it afresh either.
- **An old answer's card came back** over the sheet after a layout change. A new turn puts away the cards before it, except a change or a question still waiting.

A second reviewer then read the fixes themselves, and found three more in the panel: an answer that arrived after the assistant had moved between the bar and the column was shown nowhere; the thread opened at its oldest entry after such a move; and the room kept under the page on a phone was measured on the bar that was gone. All three now follow where the assistant is.

## Verified

- `src/core/survey/assistant/` and `src/server/survey/assistant.test.ts`: 128 tests in 7 files pass, including `proactive.test.ts` (what is made at once and what waits, today's date and its limits, what a change did to the checks, what is brought up, the answers above).
- The three stages on this branch together: see the end of this file.

## Not verified

- **The panel with a real model on production.** The local rules were exercised; a model's reading of the new operations and topics was not.
- **Speech** in the panel layout.
- The surveyor's PC (Chrome 109).

## Next

- Walk it on production with a real project: the questions the owner listed, word for word.
- The owner asked for the assistant across the whole of Survey Studio. This stage puts it on the Plan step, where the plan is made. The Points, Lots and Check steps still have their own cards only.

## The branch as a whole (stages 361, 362 and 363)

- **The full suite, one worker** (`./node_modules/.bin/vitest run --maxWorkers=1`), on the code as committed but for one test: 6,839 tests passed, 20 were skipped, and one failed: `tests/db/stale-usage.test.ts` made an entry 61 minutes old and expected it to count as today's, which is wrong in the first hour after midnight UTC, when this run was made. It is not from these stages. The test now holds at any hour, and its file passes (10 tests), also with the entry aged into yesterday.
- `tsc --noEmit`: no errors. `eslint` on every file changed: clean.
- **In a browser,** a local demo server on this PC, with a made-up list of an old plan's writing on the Sample (labelled SYNTHETIC, never committed), at 1440 px in light and 375 px in dark:
  - "Add today's date to the survey plan." gives a card with the server's day, the date it replaces, and the warning that the plan has an old plan's date. It changes nothing until pressed.
  - "Have you included all the details from the old survey plan I uploaded?" is answered from the plan, with what wasn't compared.
  - Print on the Plan step reaches the browser's print window in about 0.3 s once the server is warm, and the keyboard's place comes back to the button. With pop-ups blocked the line with "Open the PDF" shows.
  - A waiting card and half-typed words survive full screen, Plan tools and back. An answer slowed on purpose and arriving after the panel was turned to Plan tools shows over the sheet.
  - The card on the Draft step names the scan never listed and the one no line came from. No sideways scroll at 375 px.
- **The private check on a real plan's words** (kept off the repository): the comparison ran on the 35 lines copied by hand from a print, and each got a state. What it got wrong at first is in stage 361's notes, fixed.
