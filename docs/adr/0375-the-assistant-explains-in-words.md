# ADR 0375: The assistant may explain, in words that carry nothing of the plan

- **Status:** accepted (stage 366, 2026-12-19)
- **Builds on:** ADR 0210 (a drafting assistant that never writes a value), ADR 0371 (a conversation beside the sheet that acts), ADR 0372 (the form Claude accepts).
- **Changes:** one line of ADR 0210. The AI could only choose operations, and answers were only ever written by code. It may now also write a general explanation, kept apart and checked.

## Context

On the live site, 2026-12-19, the assistant was asked "explane me simple what is bearing and who use it". It said "I couldn't tell what to change from that." The AI had understood. It had nothing to answer with: every reply had to be a change, or one of the answers worked out from the plan. So what a word means, how something is done in Survey Studio, a hello and "what can you do" had always failed, and looked to the surveyor like an assistant that doesn't work. A question beside another was lost too, or came back as "Which paper size should the plan use?".

## Decision

- **One more operation, `explain`,** with the AI's own words in it. It changes nothing, and it can stand beside a change or an answer in the same turn.
- **The card says who is speaking.** "A general explanation by the AI, not read from your plan." An answer from the plan says the opposite. The two are never one card.
- **Code reads each sentence before it is shown** (`src/core/survey/assistant/explain.ts`). Left out, with the rest standing:
  - one with a figure, in digits of any script or in English or Sinhala number words ("one" and "two" aside, with the names of paper and a half clitch);
  - one that names something of this plan: the land, a neighbour, an earlier surveyor, a lot;
  - one that says what a short form on this plan stands for;
  - one that says something was done.

  When nothing is left, it says why.
- **What a short form means comes from the plan's own list** (the answer `code`): "what is WF" is read by the local rules and answered without AI. One that isn't listed is said to be missing, never guessed.
- **The AI is told what is where in Survey Studio,** as a short list in its instructions, so "how do I add a road" is answered for this product. That list is kept true by hand: a control that moves or a rule that changes needs its line there.
- **What the law or the Survey Department requires** is never explained: it has to be checked with them.

## Considered

- **Send such questions to Chat.** It answers them well, but the surveyor is at the sheet, in the middle of a plan, with the assistant in front of them.
- **Fixed help texts found by rules.** No AI and always the same words, but it answers only the questions somebody thought of, spelt the way they were expected.
- **Show the AI's words unchecked, with a warning.** A figure in them would be read as the plan's. The warning would be the only thing between the two.

## Consequences

- The AI can still be wrong about surveying in general, in a sentence that passes every check. The card says it is general, and nothing in it goes onto a plan.
- Number words in Tamil aren't recognised in an explanation, only digits. The instructions ask for none.
- The answer's form grew by one allowed word. It was sent to Claude and accepted, and its size is in the test.
