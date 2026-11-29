# ADR 0319: The independent check looks at every point's place, and everything read is accounted for

- **Status:** accepted (stage 315, 2026-11-29)
- **Changes:** ADR 0271 (the independent check), ADR 0255 (where each number is written), ADR 0317 (Farbaek's own audit).

## Context

The owner asked that the field data be aligned with the sketch by deep analysis, not by simple placement. Every point, measurement, word and mark on the sketch is to be cross-checked against the survey, with inconsistencies resolved before the plan is trusted, and AI used to verify at every stage.

Until now:

- **The independent check** was asked only about the plan's lines and lot, by their point numbers. It never looked at where Farbaek puts each point on the photo. So a point placed on the plan by a misread number, or a mark the plan left out, was never examined.
- **Some readings were never reported.** A reading nothing used (a word like "EP" at a corner, a short wall's "MW", a figure) wasn't dropped from the record, but it was never put in front of the surveyor either.

## Decision

- **Every surveyed point is placed on each sketch photo** by the fit of the numbers read clearly (ADR 0255). A number read clearly at its point is placed where it's written. The others are placed where the fit puts them, those the plan draws first, and at most 120.
- **The independent check looks at each place** in the same call: no second call, though it reads and writes a little more (its answer's room is doubled to 32,000 tokens). It says what the sketch has there:
  - the point's own number at a mark;
  - another number (given as written);
  - a mark whose number can't be read;
  - nothing;
  - unsure.

  It's told to read turned numbers as written, and never to move a place or say where a point should be.
- **What the check sees is kept with its verdicts and said on the plan:**
  - a point the plan drew when it was checked, and draws now, with another number or nothing at its place, holds approval until the surveyor looks, keeps the plan as drawn, or corrects it. A point whose own number any photo shows where it falls is never doubted;
  - "another number" with nothing written is a mark, and the point's own number is the number;
  - a mark at a point the plan doesn't use is said, to add if the sketch draws it;
  - the check's summary counts the places looked at that show the point's own number;
  - a point the plan marks with a symbol, a text or a dimension counts as drawn.
- **Everything read on the sketch is accounted for,** by tested rules. Each reading is tied to what it became or was checked against:
  - a point on the plan;
  - a measurement (a dimension too) checked against the coordinates, or compared once the coordinate system is confirmed;
  - the survey date, or a date that isn't it;
  - a point's coordinates;
  - the field area against the lot;
  - a road's or neighbour's name;
  - the word along a plan line (a line drawn on past its end counts);
  - the other reading of a word read two ways.

  What nothing uses is named on a note on the plan, a surveyed point the plan doesn't draw among them, with the count of what couldn't be read at all.
- **Nothing here moves a point or takes a position from a photo.** The places only say which surveyed point a mark is.

## Consequences

On the live read of the owner's second job:

- **25 of the 35 things read are accounted for.**
- **The ten not used are named:**
  - "EP" and its point 3: an electric post the plan left out;
  - "MW" near point 6: the short wall the printed plan shows as the south side;
  - the station 100 and the backsight 101, and "BS";
  - the village name in Sinhala, the job name, and "0.19".

The point-by-point check runs on the next live read, once deployed.
