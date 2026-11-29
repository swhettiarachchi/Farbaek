# Stage 316: the fit counts a number read two ways, and the photo's own pixels

Stages 314 and 315 went live (build 0ff4989d6f3d). The owner's second real job was generated again on production as the surveyor would (test project 19bc45a9). The decision is ADR 0320.

## The live walk

- **The lot:** 6-9-10, 155.43 m², wrong. Farbaek's own audit doubted it: a must-fix, the fence through it, export held.
- **The point-by-point check:** "nothing drawn" at all 13 places, 11 false doubts. Its places were in the wrong frame.
- **The fit:**
  - it placed point 1, written clearly at (206, 905), at (720, 797);
  - the numbers written twice were left out, and two misreads and the station outvoted the rest.
- **The frame:** the reader's own notes gave places past 1000 ("about x210, y1027") on a photo 1,280 pixels tall. So the reader works in pixels, and Farbaek had been dropping those places.

## What was done

- `src/core/survey/sketchintel/placement.ts`: the consensus counts each number once, by its nearest place, numbers written twice included. A triple never takes one number twice, and all triples are tried for up to 24 places.
- `src/core/survey/sketchintel/check-record.ts`, `src/core/survey/autosurvey/sketch.ts`:
  - places kept up to 10,000 pixels (`PHOTO_MAX`);
  - the reader's schema and prompt say pixels;
  - the record keeps each photo's size (`sizes`).
- `src/server/ai/sketch-reader.ts`, `src/server/ai/sketch-checker.ts`, `src/core/survey/sketchintel/drawing.ts`: the reader and the check are told pixels, the same way.
- `src/server/survey/sketches.ts`: each photo's size is kept with the read.
- `src/core/survey/sketchintel/report.ts`, `src/components/survey/sketch-report.tsx`: where a reading is, in words, is a share of the photo by its size, or pixels for a read without it.
- `src/components/survey/sketch-ring.tsx` (new): the ring is placed by the photo's real size, measured once it loads.
- `src/core/survey/sketchintel/places.ts`: the check is asked only about places within the photo's size.
- `src/core/survey/sketchintel/verify.ts`: when the check finds its own number at fewer than a third of the plan's points, its places raise no doubt, and that's said.

## Verified

- `fit-frame.test.ts` (synthetic):
  - the trap the live read fell into: clear numbers in one corner, a wrong tilted fit through them, a station out of scale, two misreads written once, and the true numbers each read twice. The fit is now right; the test fails with the old rule;
  - places past 1000 are kept, and one off the photo dropped;
  - a point low on a tall photo is placed for the check;
  - a check that finds nothing anywhere raises no doubt and says so.
- `photo.test.ts`, `report.test.ts`: updated for the new size rule and frame.
- The failing live read, replayed locally: the fit places 1, 2, 3, 10, 11 and 101 exactly, and 4, 5, 6 and 9 within 29 to 93 pixels.
- Both real jobs' other reads are unchanged, and the audit still doubts every wrong lot.
- The full suite passes. `tsc` and `eslint` are clean.

## What a fresh review found, now fixed and tested

- The report's words for where a reading is still assumed thousandths ("118% across"). They use the photo's size now.
- A cap on photo pixels (1,150,000) rested on a wrong premise: the models in use read up to 2,576 pixels, at the photo's own pixels. It only took detail from the handwriting, and was dropped.
- Places off the photo's right or bottom edge were sent to the check. They're bounded by the photo's size now.
- The guard counted unreadable marks as not found, and could silence a real swap. It counts only answers that settle something now; the test fails without it.
- A number written twice was placed by the fit, not at its writing that agrees. It snaps to that writing now.
- The fit was worked out again for every join the engine tries. It's kept once a photo now.
- The audit said a corner "may be misread" even when its own number is written at its point. Not now.
- Stale words: comments and a test name that still said thousandths, or that a number written twice doesn't vote.

## Next

- Generate the second job again on production once live, and compare it with the printed plan.
