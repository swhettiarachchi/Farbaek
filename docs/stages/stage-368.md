# Stage 368: Build and Chat on Claude Sonnet 5.5

The owner (2026-12-19), asked whether Build and Chat should use only Sonnet too: "Build and Chat too".

The decision, with what it costs, is [ADR 0377](../adr/0377-build-and-chat-ask-sonnet-for-everything.md).

## What changed

| Job | Before | Now |
| --- | --- | --- |
| A build's reading and planning, and all of Free's | Haiku 5.5 | Sonnet 5.5 |
| Deep builds on Pro and above | Opus 5.5 or Fable 5.1 | Sonnet 5.5, thinking harder |
| Chat's Auto | GPT-6 Luna first, then Sonnet, Sol, Terra, Opus or Fable | Sonnet 5.5, thinking harder when a question needs it |
| Asking again, or a thumbs-down | Another or a stronger model | Sonnet 5.5, thinking harder |
| Search plans, summaries, chat names, the image studio's brief | Haiku 5.5 or GPT-6 Luna | Sonnet 5.5, with room for its thinking |
| When Claude isn't answering | The other provider | OpenAI, and the answer says which model wrote it |
| Opus and Fable | Chosen by Farbaek, or picked | Only when a person picks them in Chat, on the plans that include them |
| The second check | GPT-6.1 Terra, or another Claude model | GPT-6.1 Terra; with only Claude connected, Sonnet, said as a second read |

- **With little usage left, a shorter reply instead of a refusal.** Farbaek reserves the most a call could cost. At Sonnet's price that would have stopped Free's chat with about a third of the month left. A shortened answer thinks little, and one that wrote nothing isn't charged. Plan drafts and suggested changes try half their length first.
- **The words people read** say the same: the plans, the pricing table and questions, the privacy page, Chat's settings, the effort labels in Build, the film's samples and the demo workspace's ledger.

## What the review found

A fresh agent read the change before the pull request. Each of these was real, and is fixed with a test where one fits:

- **Continue** could still reach Opus, Fable or Astra, when Auto had given them the answer before this stage.
- **A shortened answer could be all thinking:** empty, and charged.
- **Plan drafts and suggested changes** still refused early on Free.
- **Claude Sonnet 5** wasn't in the price list, so an answer Anthropic handed to it would have been charged as Fable.
- **A picked GPT-6 Luna** was shortened when dropping the model standing by for it was enough.
- **Words:** the homepage, Chat's page, the levels, the iPhone app's effort lines and what the assistant is told about itself still described a choice between models.

## Verified

- The whole test suite: 7,145 passed, 20 skipped, none failed. Types and lint are clean.
- A production build passes, and all 16 browser journeys pass against it (`pnpm qa:journeys`, 53 steps).
- Looked at in that build at 1280 wide: the prices page names Sonnet on every plan, and Chat's list has Sonnet first after Auto and no Haiku.
- New and changed tests: Auto is Sonnet on every plan, answer style and question; asking again and the next question stay on it; Build's steps are Sonnet on every plan and effort; OpenAI stands by and is named when it answers; a shorter reply when usage is low, for an answer, a build's step, a plan draft and any reservation; an answer that came back empty isn't charged; Sonnet 5's price.

## Not verified

- On the real models: nothing in this stage called one. Survey Studio's Sonnet calls did, in stage 367.
- The change on production, until it is merged.

## The owner's decision

- Whether Opus and Fable should leave the plans too. Pro and Max 2x sell them, so this stage kept them as a person's own pick.
- Whether Free needs more usage. Its month is now about 45 to 55 short chat answers, where it was about 800.
- Whether the platform's own daily limit is high enough. `AI_DAILY_LIMIT_USD` is $20 a day for everyone together unless production sets it, which is about 2,000 short answers on Sonnet.
