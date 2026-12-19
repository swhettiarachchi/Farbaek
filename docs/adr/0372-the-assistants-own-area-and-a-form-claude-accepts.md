# ADR 0372: The assistant has its own area, and asks Claude in a form Claude accepts

- **Status:** accepted (stage 364, 2026-12-19)
- **Builds on:** ADR 0210 (a drafting assistant that never writes a value), ADR 0371 (a conversation beside the sheet that acts).
- **Changes:** one line of ADR 0371. "On a narrower screen it stays the bar over the sheet" no longer holds: there is no bar. The assistant is never drawn over the plan.

## Context

Two things the owner found by using it on 2026-12-19:

1. **It didn't answer.** "did you upload previes plan details" came back as "The assistant didn't finish, so it wasn't counted. Try again." Trying again could not help. Claude was turning away every request in under a second: `400 Invalid request: "The compiled grammar is too large"`. Claude compiles the form an answer must fit before it reads the request, and the assistant's form (a choice of twenty operations, each with its own parts) had grown past what it takes. The old plan reader's form and the drafting form had too, since stage 360 made each detail say where it was read. Nothing in Farbaek said so: a request Claude refuses to take was named the same as an answer that came back incomplete.
2. **Its place was wrong.** The line to type or talk into floated over the sheet's foot, with its options scattered round it. "Move this option assistant area and make correctly", and set up the message options too.

## Decision

### The form

- **One way to build a form:** `answerFormat` in `src/server/ai/answer-format.ts`. It writes every piece out (the SDK's helper shares pieces by reference, which compiles larger), keeps lists of allowed words as lists (the helper turns them into a description, which holds the model to nothing), and refuses optional parts, unions and references, here and in the tests.
- **The assistant's answer is flat** (`src/core/survey/assistant/wire.ts`): each operation has one shape, a kind and a short list of named parts, and code turns it into the typed operation, dropping what doesn't fit. The checks after that are the ones that were there.
- **Each form's size is measured by a test** against what was seen to be accepted. Passing that test is not proof: a form that grows is sent to Claude by hand before it ships.
- **A request Claude won't take has its own name** (`src/server/ai/claude-status.ts`): the key, the credit, the model or the form. The person is told that trying again won't help and what still works. Office Space's Health page shows Farbaek's team which it is. The log has the status, the request id and Anthropic's own sentence, never the prompt or the plan.
- **Common questions are read without the AI first,** misspelt ones too (`questions.ts`), so "did you upload previes plan details" is answered from the plan even when Claude can't be reached.

### The area

- **A place of its own.** On a wide screen it fills the column beside the sheet, as tall as the sheet. On a narrow one it sits under the sheet. In full screen it opens beside or under the sheet when asked for. The switch "Assistant, Plan tools" is always there, and the toolbar's Assistant button goes to it where it isn't beside the sheet, with a mark when something there waits.
- **Nothing floats over the drawing** but one line while a change is shown before it's applied, with the way to the card that says so.
- **One box to write in, at the area's foot:** it grows with the words; the ready messages, how they talk, the microphone, and one button that sends, or stops what is being worked out and gives the words back.
- **Each message has its options:** copy, edit, send again, and keep as a ready message. Each reply: copy, read aloud, take back, and see it on the sheet.
- **Ready messages** (`src/core/survey/assistant/messages.ts`) are whole sentences. One that sends at once must be read by the local rules, and a test sends each through them, so a ready message works with the AI off. One that needs a value is put in the box to be finished. The surveyor's own kept ones come first. They stay in the browser.
- **A new conversation** puts the visit's messages away. The model is told only what is shown. The project's record keeps everything, as it did.
- **A change that waits stays where it was asked for.** A question asked meanwhile is answered below it, a line above the box says that a change still waits, and only another change, a hand-over or a question of the assistant's own replaces it.

### A tab left open

- **"Farbaek was updated. Reload"** (`src/components/app/update-notice.tsx`). The app asks its own health address which build is live when the tab comes back into view, and every five minutes while it's looked at. It never reloads by itself: the person may have something half written.

## Which model

The assistant stays on Haiku 5.5. On the assistant's real instructions, with made-up data, Haiku and Sonnet 5.5 gave the same answer to the owner's misspelt question; Haiku took about $0.0005 and 1.6 seconds, Sonnet about $0.01 and 2.3 seconds. Haiku was also right on five other requests: two instructions in one, a misspelt division, picked points with no name, a question in Sinhala, and an earlier plan's details with a paper size. That is a small test, not a measurement of every request.

## Why not the obvious alternatives

- **A stronger model.** The request never reached a model. The form is compiled first, and it was too large for every one.
- **Ask for free text and parse it.** Nothing then holds the answer to the operations.
- **Split the operations over several requests.** Twice the time and cost for what one flat shape does.
- **Keep the bar and tidy it.** A bar over the sheet covers what the surveyor is reading, and has no room for a conversation.
- **Reload an old tab by itself.** It would lose what is half written.

## Consequences

- **A new operation is a new kind in `wire.ts`** with its parts and its test. It must not be a new branch in the form.
- **The other readers still use the SDK's helper** (the contract, changes, rules, the second check, notes, the sketch reader). Their forms are small, or unchanged since they were last used on production. One that grows moves to `answerFormat`.
- **On a phone the sheet and the conversation are not both in view** unless it's full screen. "See it on the sheet" and "Check it" go between them.
- **Kept ready messages stay in one browser.** Another device doesn't have them.
- **No migration.**
