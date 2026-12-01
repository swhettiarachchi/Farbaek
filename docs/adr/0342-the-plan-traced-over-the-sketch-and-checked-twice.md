# ADR 0342: The plan traced over the sketch, and checked by two families of model

- **Status:** accepted (stage 339, 2026-12-01); amended in stage 341: a second code read beside the plan's along a line is asked too (the south side of plan 2936, read "WF, MW" by both checks and drawn WF).
- **Builds on:** ADR 0271 (the independent check), ADR 0319 (each point's place on the photo), ADR 0121 (a second check by another company's model), ADR 0341 (every mark the sketch draws).

## Context

The owner (2026-12-01) asked for the plan to be compared with the uploaded sketch throughout, not read once and drawn independently:

- work from the sketch as if tracing it;
- put every point where the sketch has it;
- interpret every symbol and annotation;
- cross-check, and correct what differs.

The owner also authorised other AI models and services where they help, with security and privacy first.

Farbaek already:

- reads the sketch three times and settles numbers by where they're written (ADR 0316);
- checks each line and the lot against the photos with a second look (ADR 0271);
- checks what's at each point's place (ADR 0319).

Gaps:

- **No one could see the plan over the sketch.**
- **The second look didn't read the words, the marks or the clitches.**
- **Every look was Claude's.** On plan 2936 every read took the sideways WF along the posts' line for MW. Looks from one family of model share its misreads.

## Decision

- **The plan traced over the sketch** (`sketchintel/overlay.ts`, `plan-over-sketch.tsx`, on the Draft step), drawn over each photo:
  - each point the plan uses, where the sketch writes its number;
  - a point Farbaek settled by where it's drawn, where the sketch draws it (the post at corner 4, the box at 7);
  - otherwise, where the fit of the sketch's numbers puts it;
  - the plan's lot, lines, road edges, marks and clitches, between those places.

  A line the check doubted, or a point where it saw another number or nothing, is in the warning colour and listed. The plan can be hidden to see the sketch alone. It's a picture to compare with: nothing on the plan is placed by the photo.
- **The check reads more** (`sketch-checker.ts`, `verify.ts`, `check-record.ts`):
  - for each line, the writing along it, letter by letter by its strokes (MW against WF turned), and the S marks drawn on it;
  - for each point's place, what mark is drawn there (a post's box, a box with a dot, a circle) and the writing beside it.

  The plan asks when they differ:
  - a word other than the plan's (`SKETCH_CHECK_WORD`);
  - a mark drawn where the plan draws none (`SKETCH_CHECK_MARK`).

  Both hold approval until the surveyor corrects the plan or keeps it as drawn. A mark the plan draws where the check sees none is said. The S marks the check sees are said beside that line's clitch question (ADR 0340).
- **A second check by OpenAI's model for pictures** (GPT-6.1 Terra, `openai-sketch-checker.ts`), with the same instructions, runs beside Claude's:
  - Two families of model misread a hand sketch differently.
  - It says only what the first didn't, under keys of its own (`xcheck:`), so one doubt is one card.
  - It never corrects anything by itself.
  - It's kept with the reading (`sketch.crossCheck`).
- **Security and privacy:**
  - The second check runs only when the surveyor ticks a second box, beside the one that sends the photos to Anthropic. The box names OpenAI and where the photos go, and says what OpenAI's API terms say: the photos aren't used to train its models, and may be kept for up to 30 days to look for abuse.
  - It runs only on Farbaek's own AI, where the server has OpenAI's key and AI isn't paused. A workspace on its own Anthropic key pays for nothing on Farbaek's OpenAI key.
  - Requests are made with `store: false`, so OpenAI doesn't keep the response for later retrieval.
  - The key is read on the server only, never logged or returned.
  - Nothing else about the project is sent: only the photos and the plan's point numbers and words, as Claude's check gets.
  - The community handwriting-OCR plugin in the owner's catalog was not connected: it would send real clients' sketches to an unvetted service.
- **Not added:** close-up crops of the photo for the reader and the check. The server has no image library, and adding one is a dependency the owner approves first.

## After review

A fresh review found nine faults, all fixed:

- **Own keys and the pause:** a workspace on its own Anthropic key would have had unlimited, uncounted OpenAI checks on Farbaek's key, even during an AI pause.
- **Words:** distances, bearings and owners' names written along a line raised a false word doubt. Only codes of the plan's list are compared now, and only on walls, fences and drains.
- **Marks:** a box beside another point's number was put on the wrong point, and a numbered mark code (St1) wasn't counted. A mark is now asked about only where the point's own number is seen.
- **The consent:** it claimed OpenAI keeps nothing.
- **Places:** they were in a frame the second model may not see. Each photo's size and each place's share of it are sent now.
- **Failures:** a second check that failed wasn't said, and one that worked when Claude's didn't was thrown away.
- **Stale doubts:** an old second check's doubts came back after a Claude-only check.
- **S marks:** a wall round three sides put one side's S beside every side's question.
- **The overlay:** it disagreed with the findings, used colliding keys, and scanned every point on every call.

## Consequences

- **Plan 2936,** with the reads stage 338 asks for, traces onto its sketch at every corner:
  - 4 on its box, 7 on the far side's box;
  - the lot and every line along the sketch's strokes.

  Picture: `D:/FarbaekWork/real-2936/deep/plan-over-sketch.png` (real client data, untracked).
- **A read with the second check costs a second check's AI use.** Survey AI is free while tested (ADR 0212).
- **Doubts can now come from words and marks too:** a surveyor answers each with one press, or by correcting the plan.

## Verified

- `sketchintel/stage339.test.ts`, 10 cases (5 for the review). The first 5:
  - the overlay's places, lines and doubts;
  - a settled point at its drawn place;
  - the check's words, marks and S marks kept and asked about;
  - a second model's doubts not repeated, under keys that fit `KEEP_KEY`;
  - OpenAI's request (images, strict schema, nothing stored) and its refusals, against a labelled fake that never reaches the network.
- Survey, server, AI, app survey and design tests pass; `tsc` and `eslint` are clean.

## Not yet verified

- A production read with both checks.
- The overlay and the consent boxes in a browser.
