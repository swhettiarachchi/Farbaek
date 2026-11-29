# ADR 0320: The fit counts a number read two ways, and places are in the photo's own pixels

- **Status:** accepted (stage 316, 2026-11-29)
- **Changes:** ADR 0255 (where each number is written), ADR 0316 (settled by place), ADR 0319 (the check looks at every place).

## Context

Stages 314 and 315 went live, and the owner's second real job was generated again on production (test project 19bc45a9). Two faults showed.

- **The fit went wrong.**
  - The read gave many numbers two ways: 5, 7 and 8 at one corner; 5, 6 and 9 at the road's post; 4 at two places.
  - The fit left out every number written more than once. That silenced the true 4, 5, 6 and 9.
  - The remaining numbers written once (2, 3, 10 and 11) agreed with a wrong, tilted fit, as did the station (drawn out of scale) and two misreads written once (a 7 and an 8). That gave 7 votes against the right fit's 6.
  - Point 1, written clearly at (206, 905), was placed at (720, 797). Everything resting on the fit inherited the error: settling by place, the check's places, and the lot.
  - The lot came out 155.43 m² (the audit doubted it and held export).
- **The frame was wrong.**
  - Claude gives where writing is in the photo's own pixels, not on a 0 to 1000 scale. Its own notes said "about x210, y1027" on a photo 1,280 pixels tall.
  - Farbaek dropped every place past 1000, so readings low on a tall photo (the 8 in its post's box) lost their place.
  - The check was told its places were on a 0 to 1000 scale. It looked in the wrong spots and answered "nothing drawn" at all 13, raising 11 false doubts.
  - The sketch report's ring was drawn as thousandths, too far down on a tall photo.

## Decision

- **The fit counts numbers, not writings.**
  - A number written at more than one place agrees with a fit when any of its places does, by its nearest, and never counts twice.
  - A triple used to fix a fit never takes one number twice.
  - Every triple is tried for up to 24 places.
- **Places are in the photo's own pixels, as Claude gives them:**
  - the reader and the check are told so, the same way;
  - Farbaek keeps places up to 10,000;
  - the photo's size is kept with the read, and the report says where a reading is as a share of the photo by it ("10% across, 64% down"), or in pixels for a read that didn't keep it;
  - the report's ring is placed by the photo's real size, measured once it loads, for every read, old or new;
  - the check is asked only about places on the photo, within its size.
- **Photos are sent as before,** up to 1,568 pixels on the long side. The models in use read photos up to 2,576 pixels and give places in the photo's own pixels, so the kept photo's pixels are the ones Claude names. A cap on pixels was tried and dropped: it only took detail from the handwriting.
- **A number written twice is placed at its writing that agrees,** as the fit counts it.
- **The fit is worked out once a photo,** not again for each question the engine asks.
- **The audit's note on a corner written out of place** is never made when that corner's own number is written where it belongs too.
- **A check that can't find the numbers where they were placed raises no doubt from its places.** That means its own number at fewer than a third of the plan's points, counting only answers that settle something (an unreadable mark, or unsure, says nothing either way). The plan says so, and the lines and the lot are still checked.

## Consequences

- **On the read that failed,** the fit now places 1, 2, 3, 10, 11 and 101 exactly where they're written, and 4, 5, 6 and 9 within 29 to 93 pixels of their true writings. The misread 7 and 8 stand out as far from their points.
- **Both real jobs' other reads are unchanged:** the first job's lot (132.70 m²) and houses on every read, and the second job's right lot (249.16 m²) with its written area agreeing.
- **The audit still doubts every wrong lot.**
- The live check is the next production read.
