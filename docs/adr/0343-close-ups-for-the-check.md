# ADR 0343: Close-ups of the sketch for the check

- **Status:** accepted (stage 340, 2026-12-01)
- **Builds on:** ADR 0342 (the plan traced over the sketch, checked by two families of model).
- **Dependency:** `sharp` 0.35.5, pinned exactly, with the owner's yes (2026-12-01).

## Context

A sketch's smallest things decide the most:

- **Turned writing:** the code written along a line. On plan 2936 every read took the sideways WF along the posts' line for MW.
- **A box at a corner:** corner 4's post box sits under the lines, its number written sideways like a flag.

The check saw only the whole photos, about 1,000 pixels across. Enlarged three times, the same writing reads plainly as W and F. Close-ups needed an image library on the server, and the owner approved one.

## Decision

- **`sharp` 0.35.5** is a direct dependency, pinned exactly.
  - It was already installed as part of Next.js, so the lockfile changes by seven lines.
  - It came out on 27 September 2026. 0.35.6, three days old, is passed over.
  - It ships prebuilt binaries with no install script, so lifecycle scripts stay off.
- **Where to look** (`sketchintel/close-ups.ts`, tested code), at most 16 places a check:
  - first the writing along each wall, fence and drain the plan draws: where the sketch's reading of its own code is written, else the nearest writing, else the middle of its longest leg;
  - then each lot corner and each marked point, where the plan over the sketch puts them.

  Places within 60 pixels share one crop.
- **The close-ups** (`server/survey/close-ups.ts`): a square of the photo round each place, about a fifth of its shorter side (never under 160 pixels), three times larger, as a JPEG.
  - They're cut on Farbaek's own server from the photos the surveyor sent.
  - They go to the check after the photos, each listed with the photo it's from, where its middle is and what it shows.
  - The check is told to read small writing and marks on them, and to give every verdict for the whole photos.
- **Fails soft:** sharp is loaded only when cutting. If it can't load, or a photo can't be cut, the check runs on the whole photos as before. The read never fails for it.
- **Privacy:** the close-ups are enlargements of photos the surveyor already agreed to send, to the same models. OpenAI gets them only with the second check's own consent (ADR 0342).

## After review

A fresh review found two faults and a likely third, all fixed:

- **Places off their photo became crops of its edge.** On a sketch on two photos, they took the slots of the other photo's real places. Only places on their photo are cut now.
- **Each crop was labelled with the plan's own code** ("the writing along the MW…"), pushing the model toward the misread it was there to catch. Lines are named by their point numbers only.
- **The frame a reader sees a photo in** (`sketchintel/frame.ts`). Claude sees a photo larger than about 1.2 megapixels scaled down, and gives places in that smaller frame. The browser leaves a 4:3 photo at 1568 by 1176, about 1.8 megapixels, seen at about four fifths. The crops, the plan over the sketch (ADR 0342), the check's places and the shares sent with them now all use that frame. The owner's 960 by 1280 photo is at the limit, which is why it never showed.

Also fixed:

- a crop moved inward at an edge says where its middle really is;
- crops are never smaller than two merged places need;
- close-ups are named C1, C2 apart from the photos;
- "check again" cuts close-ups only when there's something to check;
- the token estimate is about two thirds of a photo per crop.

## Consequences

- **Plan 2936's check would get 11 close-ups:**
  - the writing along each of its five lines;
  - its four corners;
  - posts 9 and 10.

  Enlarged, the posts' line's writing shows W and F, and corner 4's box and its turned 4 are plain.
- **A check's input grows** by up to about two thirds of a photo for each close-up, metered with it.

## Verified

- `sketchintel/stage340.test.ts`, 8 cases (4 for the review: the frame, a large photo's crop, places off their photo, Claude's request order). The first 4:
  - which places, in what order, and shared crops;
  - real crops by sharp on a generated image, kept inside the photo, with nothing thrown for a photo that can't be opened;
  - the close-ups after the photos in both checks' requests, against a labelled fake of OpenAI.
- Survey, server, AI, app survey and design tests pass (1,885), the browser-imports guard included. `tsc` and `eslint` are clean.
- Plan 2936's close-ups, cut locally from the real sketch photo and looked at (untracked, real client data).

## Not yet verified

- A production read with close-ups.
- That the production image loads sharp. If it doesn't, nothing breaks; the close-ups are just missing.
