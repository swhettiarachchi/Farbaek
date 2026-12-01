# ADR 0349: Ink evidence, a check of the sketch that no model makes

- **Status:** accepted (stage 347, 2026-12-01)
- **Builds on:** ADR 0271 (the independent check), ADR 0308 (what the second reading leaves out), ADR 0319 (where each point is on the photo), ADR 0343 (close-ups), ADR 0342 (the second check by another company's model).

## Context

The owner authorised vetted external technology wherever it makes reading sketches more accurate, under strict rules on security, licences and privacy. The evaluation (kept locally, not in the repository) looked at handwriting readers, small vision models and image libraries against four limits:

- a client's sketch never leaves Farbaek's server;
- the server has 2 vCPU, 8 GB of memory and no GPU, shared with the database;
- no new paid service;
- licences that allow commercial use of the code and the weights.

Two findings led here:

- **Every opinion on a sketch came from a language model:** three Claude reads, a Claude check and, on consent, an OpenAI check. Models can share a misreading.
- **A plain measure of the photo's pixels can tell whether a pen line joins two points,** with sharp, already a dependency. It was measured locally on two real jobs' sketches before it was built. Nothing left the machine and nothing was committed.

What the measure found on those jobs:

- **Plan 2936,** at the size the browser sends (1176 by 1568):
  - the drawn lines long enough to measure scored 80 to 96%: the lot's four sides, and a line from 10 to 9. Two short ones (8 to 1, 2 to 11) were too short to tell;
  - two pairs that aren't joined, with both numbers read, scored 8 and 12%;
  - points drawn almost on top of each other (5 and 6, two shots of one post; 8 by 1; 11 by 2) scored like real lines whichever was meant, so they're said to be "not alone";
  - 17 segments took about 0.2 s on the development PC, decoding and blurring the photo included.
- **Plan 2933,** a dense sketch with 8 of its numbers read:
  - of 27 drawn segments, 8 scored 80 to 100%. The rest were too short, beside other points, or between 35 and 80%, so "unclear";
  - one drawn road edge, between two points whose numbers weren't read, scored 14%. The fit placed the road's points below the road as drawn, further than an end may move. That is why "no ink" needs both ends' numbers read: with that rule, no drawn segment on either job is "no ink";
  - 37 segments took 0.18 s on the full-size photo.

## Decision

- **The measure** (`src/core/survey/sketchintel/ink.ts`, pure, no model):
  - **Ink:** a pixel at least 40 of 255 darker than the paper round it, within 3 px across the line. The paper is a wide blur of the same photo, so shadow and the page's curl don't count, and a notebook's ruled lines stay below 40.
  - **The ends:** 2% of the photo's shorter side is left at each end, where numbers and marks are written. Each end may move up to 5.5% of the shorter side, since a sketch isn't drawn to scale. The whole line moves first, then each end on its own with the other held, twice over, in coarse steps: about 900 tries a segment at most, so no segment holds the server for long.
  - **Every photo that places both ends** is measured. Ink on any is ink; bare paper only when every one says so. A retaken page, or an overview beside a detail, may show a stroke one doesn't.
  - **The verdict for each segment between consecutive points:**
    - "ink" when 80% of the way or more has ink;
    - "no_ink" at 35% or less, and only when both ends are where their own numbers are read written on that photo. Where only the fit places an end, bare paper is "unclear";
    - "unclear" otherwise, and for a segment too short to tell, or off the photo.
  - **"Alone":** no other surveyed point on the photo within 1.5 times the reach of either end, or beside the way between them. Ink can't tell two points drawn almost on top of each other apart, and a line from 4 to 5 misread for one drawn 4 to 3 to 5 straight on has ink all along. Every point's place is used for this, not only the 120 the model check is given.
- **The record:** `ink` on the sketch's record, optional, absent until made. Each line keeps its point numbers and every segment's verdict, the share with ink, alone and read, under the method's name ("ink/1"). Only reading and checking again write it, as with the checks. A plan read before it parses, draws and hashes as it did.
- **What is measured:** the lines drawn from the sketch photos that wait for the surveyor, and only those drawn as straight strokes (single, double, hatched or crossed). Not:
  - a dashed, curved or unnamed style, or a line with a curve on the plan: their ink doesn't run straight and unbroken between the points;
  - lots, roads, or anything the surveyor drew or confirmed.
  - Every segment of a line is kept. One through a made corner, or with an end no photo places, is "unclear", unmeasured. A line with more segments than a record keeps (60) isn't kept at all, so part of it can never vouch for the whole.
- **Where it runs:** in "Read the sketches" and "Check against the sketch again".
  - It runs on Farbaek's own server, while the checks wait for their models.
  - It pauses between segments, so the server keeps answering. It stops after 2 s or 60 segments: the rest are "unclear".
  - It fails soft: a photo that can't be decoded measures nothing, and anything that goes wrong, including working out what to measure, leaves no record. The read goes on as before.
- **What it changes, and what it never does:**
  - **A line the model check doesn't find drawn**, read once with doubt, is normally left out by itself (ADR 0308). It stays on the plan when the ink record shows ink along every segment of that same line, between numbers read where it ends, each end alone. The check's doubt is still asked, with the measure on its card. Never when another surveyed point is within one mark of an end on the ground, or the check finds the line drawn to the other shot of the same post (ADR 0322, ADR 0345): ink can't say which shot a line ends at.
  - **A line drawn from the sketch with bare paper** between two points whose numbers are read is said on a note (`SKETCH_INK_MISSING`), with the share of the way that has ink. The surveyor keeps it as drawn in a press (`ink:i<n>`), or corrects it. The note holds nothing back: it's a measure of pixels and can be wrong. Such a line isn't confirmed with the others in one press.
  - **When a model check already doubts that line,** the measure goes on the check's card instead, so it's asked once.
  - **A new read** clears the answers to the last record's notes, as it does the checks'. Checking again does the same when it makes a new record.
  - **It never** adds, moves or removes anything by itself, and never measures a distance from a photo.
- **The checks and sources report** says how many lines the ink was measured along, of those still on the plan as measured, and what it found: a pen line the whole way, bare paper where they were read, or unclear.

## Consequences

- **A third, independent opinion.** It can't share a model's misreading, and it says why in numbers.
- **It speaks rarely on dense sketches.** On a sketch where few numbers are read it says little, and that is the safe side: a missed note leaves the plan as it was before this stage.
- **It can't separate two shots of one post.** That stays with the reasoning of ADR 0322 and ADR 0345.
- **No new dependency, no migration, no new service.** The record is part of the plan document.
- **Not done here (stage 348, needs the owner's yes to install anything):** reading a line's code on a close-up turned to the line's direction, scored against the plan's code list by a small handwriting model on the server (TrOCR, MIT licence). "WF" read as "MW" is a code written along its line, turned a quarter.
