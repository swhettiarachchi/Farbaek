# ADR 0380: The assistant changes how words look

- **Status:** accepted (stage 371, 2026-12-19)
- **Builds on:** ADR 0210 (the assistant's operations), ADR 0371 and ADR 0372 (beside the sheet, and a form Claude accepts), ADR 0379 (the lettering).

## Context

"Make all point numbers smaller", "Rotate the text to follow the boundary line", "Apply this formatting to all descriptions": the owner's brief asks that such words change the plan that is open, not describe how to. And that changing how a figure looks never changes the figure.

## Decision

- **Rules first.** `letter-reader.ts` reads an instruction only when every word of it is known: which words, what change, how much. It costs nothing, answers at once and works with the AI off. Anything else goes to the model as before.
- **Five operations, the same for both:** change a look, copy the picked look to others, use a saved style, take one from an old plan, and save one. All are changes to `lettering`, so there is no way to say "change a coordinate" with them.
- **The model is held to the surveyor's own words.** `check.ts` finds which words are meant, which change and what figure in the sentence itself. A model's "everything" where the surveyor said "the title" is refused, and a figure is read by code from the sentence, never taken from the model.
- **Never more than was asked.** "Make this text bigger" is for the words picked, whatever it was read as, and "use the style Office for the title" isn't for the plan. Every word changes only when the words say every one, or name none of them.
- **The land isn't its lettering.** "Make the road wider" and "increase the area" ask about the survey, so they're answered with a question: whether the road names are meant.
- **When it isn't clear, it asks.** "Change only the selected text" with nothing picked asks for a pick. "Rotate the text" asks which.
- **It says what it did, from what changed.** When the sheet has no point numbers showing, it says that and changes nothing.
- **One instruction is one step of undo.** "Take back" takes all of it.

## Why not the obvious alternatives

- **Let the model write the style.** A wrong font size is harmless, and "make all the measurements 25.60" isn't. One path, with the same checks, is simpler to trust.
- **Only the model.** Most of these are short sentences said many times an hour. Rules answer them at once.

## Consequences

- A new way to say a change goes into `words.ts` or `letter-reader.ts`, with sentences that must match and sentences that must not.
- The answer form Claude is given grew. It was sent to Claude Sonnet 5.5 by hand on 2026-12-19 and accepted (`answer-format.test.ts`), and what it answered to three sentences is held to the checks as tests: several changes in one misspelt breath, one that also asks for a different bearing and point number, and one in Sinhala.
