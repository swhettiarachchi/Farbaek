# ADR 0321: A fit a sketch could be drawn by, made from every read

- **Status:** accepted (stage 317, 2026-11-29)
- **Changes:** ADR 0255 (where each number is written), ADR 0316 (settled by place), ADR 0320 (the fit counts a number read two ways).

## Context

Stage 316 went live (build 6b9ee0cff3cc), and the owner's second real job was generated again on production, as the surveyor would (test project dd32e829). The lot came out wrong: 7-5-4-2-1-9, 293.97 m², where the printed plan's is 1-2-4-5, 249.16 m². Farbaek's own audit doubted it and held export.

- **The three reads disagreed three ways at two marks.** At the road's far post they gave 9, 6 and 5; at the lot's south-east corner, 6, 9 and 8.
- **The fit of where numbers are written was a mirror image, stretched ten to one.**
  - Almost every number read clearly lies on the lot's one west line. So the fit's width rests on a few numbers, and a misread 5 and 6 at the far post agreed with a map that folded the lot's east side over onto the road.
  - That map squeezed the land to 3.5 pixels a metre one way and 36 the other, and was mirrored.
  - On every right read of both real jobs the fit keeps the sketch's handedness and stretches 1.1 to 1.7 times.
- **Everything resting on the fit inherited it:**
  - the misreads weren't settled, so the lines 10-5-7, 10-6 and 1-9 stayed;
  - the independent check was told 6 was on the road's far side, so it called the true south side 1-6-5 "not drawn", and it was left out;
  - without that side, the largest outline crossed the road.
- **Only a pair could be settled.** The merge writes "read once as X and once as Y" for the last pair it meets, so three readings at one place left a chain (9 with 6, 6 with 5) that settling never followed.
- **A read was fitted from its own numbers alone.** A read that swapped 6 and 9 had little across the photo to fit by, though another read had each number where it is.
- **Past 24 places, the fit tried only 400 sampled triples.** Three reads of one sketch repeat each clear number three times, which pushed the fit into sampling. It then missed the one map that agreed, and the result depended on the order the numbers were read in.

## Decision

- **A fit is a map a sketch could be drawn by:**
  - never a mirror image (a sketch is drawn looking down on the land);
  - never stretched more than three times one way than the other.
  - A candidate or refined map that is either is not taken, however many numbers it passes near.
- **A photo is fitted once, from every read's numbers.** Each read is settled by that fit, so one read's misread is placed by where the other reads read each number.
  - A point counts as written somewhere else when its own read places it more than 40 pixels away, as before.
  - Another read's place counts only beyond 60 pixels, the merge's measure of one writing.
- **One writing read by several reads is one place to fit**, at the average of its readings (within 60 pixels), grouped in one fixed order. So the fit doesn't depend on which read came first.
- **Every triple is tried for up to 40 places**, so the fit never depends on which triples a sample drew. A photo's fit is worked out once and kept, for every check that asks.
- **Numbers the reads gave differently at one place are settled however many reads disagree.** Readings are joined when either one's doubt names the other, followed to the end of the chain, and every one is within the merge's 30 pixels of every other; the one whose point the fit puts there is kept. Readings already settled away, and those being decided between, are left out of the fit.

## Consequences

- **The failing read, replayed in production's order** with each read's places from the photo:
  - the misreads settle (5 and 6 at the far post are 9; 9 and 8 at the corner are 6);
  - the lines are the sketch's;
  - the lot is the surveyor's, 1-2-4-5 = 249.16 m², with no doubt;
  - the check is told 6 is at the corner and 9 at the far post.
- **The same read replayed from its merged record:** the fit is right, the west fence is read as WF as printed, and the audit also sees that the written 249.397 disagrees with the wrong lot.
- **Both real jobs' other reads give the same plan, line for line.** On the first job, two fits moved a little, now that every triple is tried.
- **A fit with 40 places takes about 40 milliseconds**, once a photo.
- **What the independent check says about the right places** can only be seen on the next production read.
