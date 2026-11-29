# Stage 317: a fit a sketch could be drawn by, made from every read

Stage 316 went live (build 6b9ee0cff3cc). The owner's second real job was generated again on production as the surveyor would (test project dd32e829). The decision is ADR 0321.

## The live walk

- **The lot:** 7-5-4-2-1-9, 293.97 m², wrong (the print's is 1-2-4-5, 249.16 m²). Farbaek's own audit doubted it: a must-fix, export held.
- **What went wrong first:** the fit of where numbers are written. It was a mirror image stretched ten to one, so 5 and 6 were placed at the road's far post.
- **What followed from it:**
  - the misreads there (5 and 6 for 9) and at the corner (9 and 8 for 6) weren't settled;
  - the check was told 6 was across the road, and threw out the true south side 1-6-5.
- **Three reads gave three numbers at one place,** and settling only ever followed a pair.

## What was done

- **`src/core/survey/sketchintel/placement.ts`:**
  - a fit must be a map a sketch could be drawn by: never mirrored, never stretched more than three times one way than the other (`drawnShape`, `PLACEMENT.stretch`);
  - one writing read by several reads is one place, at their average (`sameWriting`);
  - every triple is tried for up to 40 places (`allTriplesUpTo`);
  - the fit is kept once a photo for `misplacedNumbers` too (`fitOf`).
- **`src/core/survey/autosurvey/line-places.ts`:**
  - `settleRead` fits the photo from every read's numbers (`allReads`);
  - `settleRivals` follows the merge's doubts to the end of a chain, so three numbers at one place are settled, and fits without readings already settled away.
- **`src/server/survey/sketches.ts`:** each read is settled with every read's numbers.

## Verified

- **`src/core/survey/autosurvey/three-reads.test.ts` (synthetic):** a lot whose clear numbers are almost all on one line, read three times with 9, 6 and 5 at one post and 6, 9 and 8 at one corner.
  - It draws the surveyor's lot, settles every misread, and tells the check where each point is.
  - A mirrored map and a squeezed one that pass through more numbers are refused.
  - The fit doesn't depend on the order the numbers were read in, read once (40 places) or five times (200).
  - A three-way chain of rival readings is settled.
- **Each part is load-bearing:** taking out any of these fails a test:
  - the shape rule, or the stretch limit;
  - the fit from every read;
  - the one-writing rule, its average, or its fixed order;
  - every triple up to 40;
  - the chain, or its place test;
  - the two distances for one read and for another.
- **The failing read, replayed locally** in production's order with places from the photo: the misreads settle, the lot is 1-2-4-5 = 249.16 m² with no doubt, and the check's places are right.
- **Every saved read of both real jobs, replayed before and after:** the same lots, lines and audit, apart from the failing read. That one is now fitted right from its merged record: the west fence is read as WF as printed, and the audit sees the written area disagree.
- **On every right read of both jobs,** the fit keeps the sketch's handedness and stretches 1.1 to 1.7 times.
- The full suite passes (5,864 tests). `tsc` and `eslint` are clean.

## What a fresh review found, now fixed and tested

- **A rule built for one read broke when every read's numbers were pooled.** A number is written somewhere else if it is read at its own place more than 40 pixels away. Another read may place the same writing up to 60 pixels off (the merge's measure). So a misread 45 to 55 pixels from another read's writing of the right number wasn't settled.
  - Now the 40 applies to the read's own places, and 60 to another read's.
  - The read's own measure is kept: at the south-east corner, one read wrote 6 and an unreadable mark 48 pixels apart, two writings.
- **The chain could swallow a number written beside another.** A misread between two numbers written 35 pixels apart was a rival of each, and joined them, so the right number was dropped. Now every reading in a chain is within the merge's 30 pixels of every other.
- **Writings were grouped in the order they were read,** so readings of one number spread over a hundred pixels could average differently. They're grouped in one fixed order now.

## Next

- Generate the second job again on production once live, and compare it with the printed plan. That includes what the independent check says now that it's told the right places.
- A line keeps no places once its read is settled, so a misread the reads' own settling missed stays on a merged line. Keeping places through the merge would let the merged record be settled again.
- Still open from the walk:
  - the south side's two words ("WF MW") leave it without a code to ask about;
  - post boxes as CP;
  - station and backsight marks;
  - EP drawn.
