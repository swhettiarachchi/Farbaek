# Stage 340: close-ups of the sketch for the check

The owner said yes to an image library on the server, so the check can look closely at small writing and marks. The decision is ADR 0343.

## What was done

- **`sharp` 0.35.5** added as a pinned dependency. It was already installed with Next.js. It has no install script.
- **`sketchintel/close-ups.ts`:** where to look, at most 16 places:
  - the writing along each wall, fence and drain, preferring the line's own code;
  - each lot corner and marked point.

  Places close together share a crop.
- **`server/survey/close-ups.ts`:** each crop three times larger, cut on Farbaek's server. sharp is loaded only when cutting, and any failure costs only the close-ups.
- **Both checks get the close-ups** after the photos, each listed with what it shows. The instructions say to read small things on them and judge for the whole photos.

## After review

A fresh review found:

- places off their photo cut as crops of its edge;
- crops labelled with the plan's own code;
- a reader's places being in a scaled-down frame for any photo over about 1.2 megapixels, which the browser's 1568 by 1176 photos are.

All fixed, the frame for the crops, the plan over the sketch and the check's places together (`frame.ts`, ADR 0343).

## Verified

- `sketchintel/stage340.test.ts`, 8 cases. Survey, server, AI, app survey and design tests pass (1,885). `tsc` and `eslint` are clean.
- **Plan 2936:** 11 close-ups cut from the real sketch. The posts' line's writing reads W and F, and corner 4's box and turned 4 are plain.

## Not yet verified

- A production read with close-ups, and sharp loading in the production image.
