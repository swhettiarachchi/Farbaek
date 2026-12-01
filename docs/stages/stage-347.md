# Stage 347: ink evidence, a check of the sketch that no model makes

The owner authorised vetted external technology to make sketch reading more accurate, under strict rules on security, licences and privacy. An evaluation of handwriting readers, small vision models and image libraries (kept locally in `reports/`, not committed) found the most useful step needs nothing new: measuring the pen ink on the photo itself. It's an independent third opinion beside the model reads and checks. The decision is ADR 0349.

## What was done

- **The measure** (`src/core/survey/sketchintel/ink.ts`): for each segment between consecutive points of a line, the share of the way with pen ink, each end free to move a little.
  - The verdict is "ink", "no_ink" or "unclear", with whether the ends are clear of other points ("alone") and whether both are where their numbers are read written ("read").
  - "no_ink" only when both are read.
- **Where each point is read** (`photoPlacesRead`, `inkPlaces`): the same places the check is given, each saying whether it's where its own number is written. The check's own places are unchanged.
- **On the server** (`src/server/survey/ink.ts`):
  - the photos are decoded with sharp, already a dependency, and their places scaled from the frame the reader saw them in;
  - the measure runs while the checks wait for their models, on every photo that places a segment, pausing between segments, within 2 s and 60 segments;
  - it fails soft.
- **The record:** `sketch.ink`, optional, written by "Read the sketches" and "Check against the sketch again".
- **What it changes:**
  - **Kept, not left out:** a line the model check doesn't find, read once with doubt, stays on the plan when ink runs along all of it between read numbers, each end alone.
  - **A note:** a line drawn from the sketch with bare paper between two read numbers is said, held back from "confirm together", and kept as drawn in a press. Where a model check already doubts the line, the measure goes on its card instead.
  - **The report** counts the lines measured by what was found.
- **Measured only on straight strokes:** never a dashed, curved or unnamed line, or one with a curve on the plan.

## Verified

- **`stage347.test.ts`, on images drawn in the test:**
  - a pen line found; ruled paper and noise not taken for ink;
  - ends found when drawn off the fitted places, and not when beyond the reach;
  - a wobble and a gap still found;
  - near points not alone; short and off-photo segments unclear;
  - the record's budget and schema;
  - a plan read before it unchanged;
  - which places are read;
  - the leave-out rule and its limits;
  - the note, its keep key and its answers;
  - the check card's detail;
  - the confirm-together group;
  - dashed and curved lines not measured.
- **`src/server/survey/ink.test.ts`:**
  - a JPEG made by sharp, larger than the reader sees, measured through the server's path;
  - a broken photo gives no record;
  - the report's sentence, and none on a plan read before it.
- **Locally on two real jobs (on D:, never committed):**
  - plan 2936, at the size the browser sends: every drawn line ink or unclear, "no_ink" only on two pairs truly not joined, about 0.2 s for 17 segments with decoding;
  - plan 2933: no "no_ink" on any drawn segment once both numbers must be read, 37 segments in 0.18 s. Before that rule, one road edge whose points the fit misplaced read 14%.
- Survey core (140 files), server and app survey tests, design tests, `tsc` with 4 GB, and `eslint` on every changed file.

## After review

A fresh review found six faults and two smaller ones, each fixed and tested:

- **One segment could hold the server for most of a second:** searching both ends at once took 15,000 tries. Each end is now searched on its own with the other held, twice over. Plan 2936's 17 segments went from 0.95 s to 0.2 s, with the same verdicts on its drawn lines.
- **Only the first photo that placed a segment was measured.** A retaken page could have made a false note. Every such photo is measured now.
- **"Alone" used only the check's first 120 places,** so a point left off could make an end look clear. The ink check uses every place.
- **The ink could keep a line the check finds at the other shot of a post** whose numbers are written far apart. It never does now: not when the check finds that, nor when another point is within a mark of an end on the ground.
- **A line longer than a record keeps lost its last segments** and could still be vouched for. Such a line isn't kept.
- **A point beside the way** (4 to 3 to 5 drawn straight on, read 4 to 5) now means the ends aren't alone.
- **Smaller:** what to measure is worked out inside the fail-soft guard, and the report counts only lines still on the plan as measured.

## Checked on production

PR #406 merged on 2026-12-01 and went live as build b6bfeb1455b0, the merge's own. On the live-19 test copy of plan 2936, the sketch photo was read again (Claude only), saved as version 6:

- **The ink record was made with the read**, at 14:05 UTC. Every line drawn from the sketch was measured:
  - 2 to 4: ink, 81%;
  - 2 to 1: ink, 97%;
  - 1 to 6: ink, 82%;
  - 4 to 5: ink, 80%;
  - 10 to 9: ink, 86%, its ends clear of other points;
  - 6 to 5 (two shots of one post): unclear, too short to tell.
- **Both numbers of every segment were read where they're written.** Only 10 to 9 is clear of other points, as on the local run.
- **No line read "no_ink", so no note was raised.** Claude's check found every line drawn, so nothing was left out and no check card needed the measure. The two agree.
- **Not seen on production:** the report's sentence (its PDF's text is in an embedded font; the sentence is tested in `ink.test.ts`), and the keep rule and the note, which this read gave no occasion for.

## Next

- **Stage 348 (needs the owner's yes before anything is installed):** reading line codes on close-ups turned to the line's direction, with TrOCR small handwritten (MIT, int8 ONNX, about 64 MB) through `@huggingface/transformers`, pinned and run on the server, scored against the plan's code list. Offline test on both jobs first.
