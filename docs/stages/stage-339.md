# Stage 339: the plan traced over the sketch, and checked by two families of model

The owner asked for the plan to be compared with the sketch throughout, and authorised other AI models where they help, with security and privacy first. The decision is ADR 0342.

## What was done

- **The plan over the sketch** on the Draft step (`overlay.ts`, `plan-over-sketch.tsx`): each point where the sketch writes or draws it, the plan's lot, lines, marks and clitches between them, what the check doubted in the warning colour, and a switch to hide the plan.
- **The check reads more:** the writing along each line, letter by letter; the S marks on it; the mark drawn at each point. A different word, or a mark the plan lacks, is asked about.
- **A second check by OpenAI's model for pictures** (GPT-6.1 Terra) beside Claude's:
  - on the surveyor's own second consent, where the server has OpenAI;
  - nothing stored at OpenAI;
  - it says only what Claude's didn't.
- **Not connected:** the catalog's community handwriting-OCR plugin, which would send clients' sketches to an unvetted service.

## Verified

- `sketchintel/stage339.test.ts`, 5 cases. Survey, server, AI, app survey and design tests pass (1,872). `tsc` and `eslint` are clean.
- **Plan 2936, traced locally** with the reads stage 338 asks for: every corner on the sketch's own (4 on its box, 7 on the far box), every line along the sketch's strokes.

## Not yet verified

- A production read with both checks.
- The overlay and the consent boxes in a browser.

## Next

- Close-up crops of each small writing and mark for the reader and the check, which needs an image library on the server (a dependency the owner approves first).
