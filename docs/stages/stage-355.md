# Stage 355: the phone faults the full audit found

- **Date:** 2026-12-03
- **Branch:** `fix/stage-355-survey-phones`, from stage 354's branch (#418)
- **Decision:** none changed. ADR 0211 (sized phone first) and ADR 0051 (the responsive audit) stand; the audit learned one thing, said below.
- **Part of:** the owner's request of 2026-12-03, "Fix Survey Studio's phone layout faults", from the list stage 354's full audit left open. Chat's one fault at 320 px went in with it.
- **Migration:** none. **New dependency:** none. **New paid service:** none.
- **Skills used:** `farbaek-ui` (targets, phone first, no sideways scroll), `farbaek-human-made`.
- **Not changed:** what a plan draws or prints, any calculation, any saved data. Every change is a class on an element, plus one attribute.

## Why

Stage 354 ran both audits on every route for the first time and listed what they found. Five of the faults were Survey Studio on phones, one of them serious: its Points step scrolled the whole page sideways at every phone width, which also pushed the tab bar's last tabs off the screen. One more was in Chat's message box at 320 px.

## What was wrong, and what changed

- **The Points step scrolled sideways** by 200 to 311 px. The table of points scrolls inside its own frame, and that worked. The words kept for screen readers in its last column ("point 4 on the drawing") did not scroll with it: they are placed from the nearest positioned box, which was the page, so they sat where the column would be if the table weren't in a frame, past the screen's edge. The frame is now `relative`, so they are placed from it and scroll with it (`src/app/app/survey/[projectId]/page.tsx`). The same was waiting in the two tables of the manual entry panel between 640 and about 700 px, and got the same word (`manual-entry.tsx`).
- **Its "Show" links were 34 by 40 px.** On touch they are now 44 by 44.
- **The Export step's link to the Sheet tab was 40 px high.** On touch it is now 44.
- **The Lots step's total started a third of the way across the screen** on phones from 375 px, pushed right by the heading beside it. On a phone it now sits under the heading, at the page's edge; from 640 px it is beside it as before (`boundary-editor.tsx`).
- **Three fields on the Plan step were 57 px high at 600 px.** Beside a field with a hint under it, a field without one stretched to fill the row. Each field now keeps its own height (`content-start` in `plan-panels.tsx`).
- **The assistant's answer, pinned over the Plan step, was 449 px of an 800 px phone.** The audit holds anything pinned to a third of a phone's screen, and leaves out dialogs: what a person opened. An answer is that too (the person asked, and puts it away with Done), but it is not a dialog, so it was counted with the bar it rises from. The cards above the bar are now marked `data-overlay`, and the audit leaves an overlay's band out of the pinned piece it is in. The bar itself, which is always there, is still held to the limit, with a card open and without. The card was not made smaller: the answer, its note and where it came from are what the person asked to read.
- **In Chat's message box at 320 px, Attach and Speak were 35 px wide,** squeezed by the row, so their touch areas ran under the buttons beside them. Under 360 px the row's gaps go and the answer style's padding tightens; the buttons no longer shrink at any width, and a long model name shortens instead (`src/components/chat/composer.tsx`).

## The audit's change

`scripts/qa/responsive-audit.mjs`: in the rule for pinned pieces, an element marked `data-overlay` inside a pinned piece has its band left out of that piece's cover. Nothing else carries the mark. A dialog was already left out.

## Verified

- **The audits, on a production build of the demo, every route, after the last change:**
  - responsive with `--strict`, 1,348 page views: none scrolls sideways, none cuts content off, none has a small touch target, none loses a tap and none logs an error. Stage 354's run had 7, 6, 26 and 1. 13 are out of proportion, where that run had 34: they are the six the demo draws, at the widths the test report lists;
  - accessibility, 162 page views: no findings;
  - the journeys: 15 journeys, 43 steps, each walked 3 times: all passed.
- **Measured in a browser:**
  - Chat's message box at 320 px, on that build: Attach, Create an image, Speak and Send are each 44 by 44, the answer style reads "Balanced" in full, and no button lies over another;
  - on the dev demo, before the build: the Points step at 375 px is 375 px wide (it was 631) and its "Show" links are 44 by 44; the Lots total starts 33 px from the edge; the Plan step's sheet fields are all 44 px high at 600 px; the Export link is 44 px high on touch.
- **The whole suite, run after the last change to the code:** 6,372 passed, 20 skipped, none failed, in 670 test files. That is the repository's own suite: the untracked local harnesses on this PC are not part of it.
- `tsc --noEmit` with a 4 GB heap, run again on the final files, and `pnpm lint`: clean. Lint's four warnings are in two of those untracked harnesses.
- **`pnpm build`:** passed after the last change, built as the demo (the same code, with the sample workspace in place of the database).

## Not verified

- **A real phone.** The sizes are Chrome's emulation, as for every audit.
- **Chrome 109,** the surveyor's own browser. Nothing here uses anything newer than that browser has: `position: relative`, `align-content`, a `(pointer: coarse)` media query and flex direction. It was not opened in that browser.
- **The manual entry tables between 640 and 700 px:** the same cause and the same one-word change, not measured in a browser, because the demo's Import step doesn't open that panel by itself.

## Still open from stage 354's list

- Six findings only the audit's demo draws, 13 page views in all: a "read-only" line, a "sign-in isn't connected" line, the two app-connect pages opened without the app, a bar 3 px over at 320 px, and the public site's missing page measured by the app's limit. The test report says where each is.
- The audit can't open the palette or the public menu on a touch tablet.

## Next

- Lock the package manager down further (a release must be a week old; a package may not lose its proof of origin), after proving an install still passes.
- Builds that carry on by themselves after a restart (a migration).
