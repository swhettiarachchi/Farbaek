# ADR 0350: No handwriting model for line codes, after an offline test

- **Status:** accepted (stage 348, 2026-12-01)
- **Builds on:** ADR 0349 (ink evidence), ADR 0343 (close-ups for the check), ADR 0328 (two words on one side).

## Context

Line codes on a field sketch are written along their lines, often turned on their side or upside down. "WF" (wire fence) and "MW" (masonry wall) are easily taken for each other. On the owner's father's plan 2936 the west side is WF, but every Claude read on one production run gave "MW", and the side was lettered MW.

The evaluation for stage 347 recommended a small handwriting model on Farbaek's own server as a third reader of each code. The model was TrOCR small handwritten: MIT licence, int8 ONNX, about 64 MB, through `@huggingface/transformers`. It would read a close-up of the writing turned to its line, both ways round, and choose only among the plan's codes. The owner agreed to the install, on the condition (in the approved plan) that it was built only if an offline test on both real jobs showed it reads codes better than the reads.

## The test

Everything ran on the development PC, outside the repository, on D:. The client data stayed there, and nothing was sent anywhere.

- **The software:** `@huggingface/transformers` 4.3.2, installed with install scripts off. The model came from `Xenova/trocr-small-handwritten` at revision `02bea33c`, each file checked against its published hash, and loaded with remote loading off.
- **The writings:** 14, each looked at by eye for the truth:
  - plan 2936: 7 (north MW, east WF, south WF and MW, west WF twice, the road's far side WF);
  - plan 2933: 7, all MW.
- **The crops:** each writing cut three ways: a square like the check's close-ups, a strip along the line, and a tight crop of the writing alone. Each was turned along its line both ways round, or in quarter turns where the line's direction wasn't known.
- **The scoring:** each crop scored against the 14 line codes of the common list, by how likely the model finds each code's letters. A free read was kept beside it.
- **Time:** about 2.3 s a crop on this PC.

## What it found

- **The free reads were made-up English words:** "difficult", "young", "going", "teeth". TrOCR was trained on lines of English handwriting and reads two capital letters on ruled paper, among pen lines and numbers, as words.
- **In the large crops, single-letter codes (T, P, B, U) usually came out on top.** A shorter answer is a likelier one.
- **In the tight crops it said MW almost everywhere:**
  - all 9 MW writings came out MW;
  - of the 5 WF writings, 4 came out MW, by wide margins. That includes plan 2936's west side (the fault it was meant to fix) and its east side, which the Claude reads had right. The road's far side was split between WF and MW.
- **"MW" turned upside down still reads "MW",** and an upside-down "WF" looks much like it. A reader that tries both ways round, without knowing which is up, leans to MW: the same misreading the reads make.

By the plan's own rules this is a no-go:

- it isn't right 9 times in 10 where it's confident;
- it doesn't read plan 2936's west WF;
- it would confidently overturn codes the reads got right.

## Decision

- **No handwriting model is added to Farbaek.** No dependency was installed in the repository, the server image is unchanged, and nothing was built on it.
- The test's script, crops and results stay on D: (`D:\FarbaekWork\stage348`) with the real data, never committed.
- **What would change this:** a reader trained on survey codes, or on short capital codes, that passes the same test on both jobs. The test is ready to run again on any candidate.

## Consequences

- Line codes are still read by the Claude reads and settled by the rules in `interpret.ts`. Claude's check reads the writing letter by letter and doubts a code it reads differently (`SKETCH_CHECK_WORD`).
- **The test points somewhere useful.** Turned along its line, the right way up, the west WF is plain to the eye (the "along" crop). The check's close-ups are cut square to the photo, so a code written along a vertical line reaches it on its side. Turning each code's close-up along its line, both ways round, before the check reads it needs no new dependency. Since "MW" reads the same both ways round and "WF" doesn't, the check could be asked which way up the writing reads, rather than only what it says. That is the next step this suggests.
