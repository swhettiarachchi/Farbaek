# ADR 0377: Build and Chat ask Claude Sonnet 5.5 for everything

- **Status:** accepted (stage 368, 2026-12-19)
- **Changes:** ADR 0021 (a model for each step), ADR 0158 (a first build on Free writes with Sonnet, its later changes with Haiku), ADR 0215 and ADR 0220 (Chat's ladder between Claude and OpenAI, with GPT-6 Luna first), ADR 0222 (the search planner's model and time), and what the second check uses when only Claude is connected.
- **Follows:** ADR 0376, which did the same for Survey Studio.

## Context

After Survey Studio moved to Sonnet, the owner was asked whether Build and Chat should use only Sonnet too, and answered "Build and Chat too" (2026-12-19). Earlier the same day: "Don't use Haiku or Opus . Use always sonnet it's better".

Until now Farbaek chose between seven models. In Build, Haiku read, planned and did all of Free's work, Sonnet wrote, and Opus or Fable took Deep runs and steps that had failed twice. In Chat, GPT-6 Luna answered first, and harder questions went to Sonnet, GPT-6.1 Sol, Terra, Opus or Fable.

## Decision

- **What Farbaek chooses by itself is always Claude Sonnet 5.5,** on every plan: every step of a build, plans, changes, checks, Chat's answers, names, summaries and search plans. Haiku is on no tier any more. (A chat whose model a person picked keeps that maker's models for its small jobs: GPT-6 Luna plans and sums up after a GPT pick, and the picked model names the chat.)
- **`AUTO_CEILING` is the rule** (`src/core/agent/routing.ts`): on Claude, Auto never goes above the standard tier. A test walks every plan, step, effort, kind of question and count of failures.
- **What changes instead is the thinking.** Fast thinks least and Deep most, as before. In Chat, asking for an answer again and marking one down each make the next try think harder, where they used to bring in another model; at Thorough it already thinks its hardest, so the next one is simply another try. The routing also thinks harder for a caller that says two tries in a row failed, but nothing in Build says so today.
- **Opus and Fable stay as a person's own pick in Chat,** on the plans that include them (Opus from Pro, Fable from Max 2x). An answer that Auto gave to one of them before this change is finished by Sonnet. Those plans sell them, so taking them away is the owner's decision about what people pay for, not a change of routing. The plans' wording now says what is true: they are models to pick in Chat.
- **GPT models stay as a person's own pick, and OpenAI stands by.** When Claude fails before writing a word, OpenAI's model takes the question and the answer says which model wrote it. It never goes above the standard tier, so nothing a person didn't pick is answered by Astra.
- **The second check stays on GPT-6.1 Terra where OpenAI is connected.** It is worth having because another maker's model reads the change. With only Claude connected, Sonnet reads Sonnet's own change, and the card says it is a second read, not an independent one.
- **A question Sonnet declines is Anthropic's to hand on.** Farbaek sends Sonnet with Anthropic's default fallback, which retries a declined request on the model Anthropic recommends for it. Their page gives Claude Sonnet 5 as the example for Sonnet 5.5, but doesn't promise one model for every case, so Farbaek can't promise it either. Sonnet 5 is now in the price list ($2 in, $10 out, read from Anthropic's model page on 2026-12-19); before, such an answer would have been charged as Fable, at five times its price, and named "an AI model".
- **Office Space can still switch a tier** to another model (ADR 0090), and Build and Chat follow it.

### Less usage left, a shorter reply

Before a call, Farbaek reserves the most it could cost. At Sonnet's price a full Balanced answer reserves about a third of Free's 5,000 units, though a short one costs about 100, so a person with a third of the month left would have been told it had run out.

`reserveRoom` (`src/server/workspace/ai-usage.ts`) tries a shorter reply before refusing: 8,000 and then about 4,000 tokens, in Chat and in a build's steps. The call is then given the limit that was reserved. An answer that reaches its limit says so and can be continued. Someone who picked a cheaper model keeps its full answer when only that fits; Auto never swaps to one without being asked.

- **An answer with less room thinks little,** so that thinking doesn't take the room the answer needs. One that still used it all and wrote nothing is said to have failed, and isn't charged.
- **A plan draft and a suggested change** try half their length before refusing, and their buttons work while the half fits.
- **Not covered:** the second check, the plan's checklist, task notes, failure trials, the security review and the rules draft still reserve their full length, so on Free their buttons go off with some of the month left, earlier than on Haiku. They are short jobs people run seldom, and a check cut in half is worse than one that says it can't run.

### Room to think

Sonnet always thinks before it writes, and that counts toward the limit, so small limits were raised: a Quick answer from 4,096 to 6,000 tokens, the search planner from 800 to 2,000, the gap check from 500 to 1,500, a conversation's summary from 1,000 to 2,500, and the image studio's brief from 400 to 2,000. The planner may take six seconds instead of four, and each depth of research two more.

## What it costs

Worked out with the app's own price list and cost functions. One unit is $0.0001.

| | Before | On Sonnet |
| --- | --- | --- |
| A short chat answer | about 5 to 7 units (Luna) | 86 to 124 |
| A typical agent session | 240 on Haiku, 7,135 on Opus | 3,568 |
| Short chat answers in Free's month | about 800 | about 45 to 55 |
| Answers that search the web in Free's month | | about 14 |
| A daily news roundup on Free | | the month's usage lasts about a week |

- **Chat costs about 15 to 20 times more an answer,** because most answers were Luna's. On paid plans it takes a larger part of the month than it did.
- **The plans' promises about agent sessions stay true:** the guide was already worked out on Sonnet. On Free, reading and later changes were Haiku's and cost far less, so Free gets about one session.
- **Deep builds on Pro and above cost about half,** since Opus wrote them.
- No price, allowance or plan was changed.

## Considered

- **Luna for Auto on Free only.** It would keep Free's everyday chat at about 800 answers. The owner asked for Sonnet everywhere, so it is written here as the way back if Free turns out too small: `AUTO_PROVIDER` and `tierModels` are where it would go. Raising Free's allowance is the other way, and it is the owner's money.
- **Removing Opus and Fable from the plans.** Left to the owner, as above.

## Not measured

- Whether a hard build or a hard question comes out worse on Sonnet than on Opus or Fable. The owner's judgement is that it doesn't.
- Whether the search planner answers within its six seconds on Sonnet as often as Luna did within four. When it doesn't, the plan made by code is used, as before.
