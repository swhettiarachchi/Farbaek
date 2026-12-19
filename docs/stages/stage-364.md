# Stage 364: the assistant answers again, and has an area of its own

The owner (2026-12-19), with screenshots from the live site:

- "why not work": they typed "did you upload previes plan details" and got "The assistant didn't finish, so it wasn't counted. Try again."
- "move this option assistant area and make correctly and deep think and setup and setup massage options to": the assistant's line floated over the foot of the sheet.
- "still not live no update": a tab opened before a release kept showing the old page.

The decision is [ADR 0372](../adr/0372-the-assistants-own-area-and-a-form-claude-accepts.md), which changes one line of ADR 0371.

## What was found

- **Claude refused every request before reading it.** `400 Invalid request: "The compiled grammar is too large"`. Claude compiles the form an answer must fit first, and three of Farbaek's forms had grown past what it takes: the drafting assistant's, the old plan reader's and the one that drafts from a description. The key and the credit were fine.
- **The old plan reader had been refused since stage 360 went live** (2026-12-17), when each detail began to say where it was read. The owner hadn't reached it yet.
- **Nothing said so.** A request that Claude won't take was named the same as an answer that came back incomplete, so the person was told to try again, which could never help, and Office Space showed nothing.

## What is built

### The forms

- `answerFormat` (`src/server/ai/answer-format.ts`) writes a form out flat, keeps its lists of allowed words, and refuses optional parts, unions and references. A test holds each form under the size Claude was seen to accept.
- The assistant's answer is a list of kinds with named parts (`src/core/survey/assistant/wire.ts`). Code turns each into the typed operation, and the checks after that are the ones that were there.
- A photo and a description have a form each (`ReadAnswerSchema`, `BriefAnswerSchema`). A description has nowhere to put what only a photo shows.
- A refusal is named for what it is (`src/server/ai/claude-status.ts`): the key, the credit, the model or the form. The person is told what still works, and Office Space's Health page says which it is.
- Common questions are read by tested rules first, misspelt ones too (`questions.ts`). The owner's own question is one of the tests.

### The area

- The assistant has a place of its own: beside the sheet on a wide screen, under it on a narrow one, and beside or under it in full screen. Nothing floats over the drawing but one line while a change is shown before it's applied.
- One box to write in, ready messages, how they talk, the microphone, and one button that sends or stops.
- Each message has its options: copy, edit, send again, keep as a ready message. Each reply: copy, read aloud, take back, see it on the sheet.
- A new conversation puts the visit's messages away. The project's record keeps everything.

### A tab left open

- "Farbaek was updated. Reload" appears when a newer build is live. It never reloads by itself.

## Verified

- **The five new forms on Claude itself,** by hand in the Console's Playground with made-up data: all five were accepted on Haiku 5.5, and the old plan reader's on Opus 5.5 too. The two old forms tried there were refused with the same words production gave.
- **Haiku and Sonnet** on the assistant's real instructions: the same answer to the misspelt question, Haiku at about $0.0005 and 1.6 seconds, Sonnet at about $0.01 and 2.3 seconds.
- **The full suite, one worker,** on the code as committed but for one test: 6,877 tests passed, 20 were skipped, and one failed. It expected the description's instructions to say that three parts are left empty, and those parts aren't in its form any more. It now checks that neither the form nor the instructions name them, and its file passes (22 tests).
- `tsc --noEmit`: no errors. `eslint` on every file changed: clean.
- **In a browser,** a local preview with sample data: 1440 by 900 in light, 375 by 812 in light and dark. Asking, stopping, editing, sending again, keeping a ready message, a change that waits while a question is asked, full screen and back.

## Not verified

- **The assistant and the old plan reader on production.** They can be tried only once this is live. A form accepted in the Playground is the same form, but the whole path is not the same thing.
- **A ready message that has to be finished before it's sent** was not tried in the browser.
- **Speech,** and the surveyor's PC (Chrome 109).

## Next

- Try the owner's question, an instruction that needs the AI, and an old plan's read on production.
- Stage 365: editing the plan by hand.
