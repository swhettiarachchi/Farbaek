# ADR 0381: The lettering of an old plan is measured, not guessed

- **Status:** accepted (stage 371, 2026-12-19)
- **Builds on:** ADR 0365 (an old plan's words copied by a model and checked by code), ADR 0379 (the lettering).

## Context

"Analyse the lettering… Apply a similar style to my current plan." A vision model asked what a plan's lettering is answers with a plausible font name and height. Nobody can check either.

## Decision

- **The model only says where words are.** One read gives a few lines of writing, what each says, its kind and its place on the picture, and the sheet's border (`LetteringReadSchema`). It's asked nothing about how they look but whether a line runs under them.
- **Code measures how they look** (`fit.ts`, `learn.ts`), on the surveyor's own device. Every built-in face is laid out for the same words and put over the picture's ink. The best gives the height, width, lean and pen, with how well it matched and how far ahead it was. A poor match isn't used.
- **Heights need a true size.** They are measured against the sheet's border for the paper the surveyor says. With no border in the picture, heights are left as they are, and that is said.
- **The surveyor sees the two together:** the old plan's words over the same words as Farbaek letters them, kind by kind, each with a tick. It is shown on their plan before it's used.
- **What comes of it is an ordinary style:** used on this plan, or saved by name. Nothing the old plan says is put on the new one.
- **Privacy.** The picture is sent to Anthropic only with the surveyor's tick naming it, one picture at a time, and isn't kept. It is metered as a read of an old plan, and a read that fails isn't counted.

## Why not the obvious alternatives

- **Ask the model for the font.** It can't measure, and its answer can't be checked.
- **Cut the letters out of the scan and print with them.** The scan's blur would be on every plan, and letters that aren't on it would be missing.

## Consequences

- It finds the **nearest of the faces Farbaek has**. That is not a claim that the old plan used it, and the words on the screen say "nearest".
- Handwriting gives the nearest plain strokes, and is said to be that.
- A new built-in face joins the measuring by itself.
