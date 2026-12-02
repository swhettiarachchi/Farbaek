# Stage 353: a review survives a reload

Stage 350's production check found that a deploy landing while a draft was being checked lost it: the save failed, the page showed "This page couldn't load", and the read and every choice on it had to be done again. The owner asked for it to be fixed (2026-12-02). The decision is ADR 0356.

## What was done

- **The review is kept in the browser as it changes** (`draft-panel.tsx`), in the store files already wait in (`staging.ts`, ADR 0258), under the new `reviewKey`: per workspace, person and project, gone at sign-out. The demo keeps nothing.
- **What's kept, and when it comes back** (`src/core/survey/kept-review.ts`):
  - the read (its draft, source, model and the version it was read on), the choices (taken out, marked right, the old plan's words taken, the earlier plan it cites, changed words), when the read was first kept, and whether its save is on its way;
  - `bringBack` gives it back only on the same project and the same version of the plan, within a week of the read, parsed as the plan's document is; choices about items not in the read are dropped.
- **Coming back:** when the Draft step opens and a review is kept for it, the review is shown as it was left. The fold "Other ways to draw the plan" opens, the page scrolls to it, and a line saying it was brought back takes the focus.
- **Put away, with the reason:**
  - kept with its save on the way and the plan now a version on: "Your save of the read you were checking may have gone through: the plan is now version N. Look for it on the Plan step, and read it again if it isn't there.";
  - otherwise read on an older version: the plan changed after the read, so it can't be saved onto it;
  - read more than a week ago, or not readable by this Farbaek.
- **Ending it:** a save removes it before the page moves on to the Plan step, and discarding removes it. Writes to the store go one after another, so a removal is never overtaken by a keep still on its way.
- **Failures are said, not thrown:**
  - a save that doesn't reach Farbaek, or whose answer doesn't come back, keeps the review and says Farbaek may be updating. When the browser kept it, it offers "Reload the page"; when it couldn't (a private window, blocked storage), it says to keep the page open and save again;
  - drafting from a description keeps the words as typed;
  - reading photos says they may be too large together or Farbaek may be updating.

## After a fresh review

A fresh agent read the change and found three real faults and three smaller ones, all fixed:

- **"If the save was yours, the read is in it" could be untrue.** Drawing the plan from the points with a review open also moves the plan on. The save now keeps a mark that it's on its way before it's sent, and only then does the page say the save may have gone through.
- **"Reload the page" was offered when nothing was kept**, as in a private window. It now depends on whether the browser kept the review.
- **A long pasted word made the whole review unreadable** (the field has no length limit), and so could a long read: a lot's label lists its corners. A changed word is now cut when it's kept, and the read's words may be long.
- **"A week at most" didn't hold:** keeping the review again started a new week. The time of the read is kept and checked.
- **The lines that come back weren't said by a screen reader:** they now take the focus.
- **The line under a brought-back review** said it was kept "while the page reloaded" and "until you save or discard it"; it now says a week, until saved, discarded or signed out.

Seen and left: two tabs on one project share the one kept review (ADR 0356 says so).

## Verified

- `kept-review.test.ts` (7 tests): a photo's read with a neighbour, two suggestions, the cited plan and a question comes back through the browser's store choice for choice, and makes the same plan the save would send; a description's draft too; put away on another version, saying whether its save was sent, another project, another format, a document that no longer reads as a plan and an unknown source; a week from the read, never longer for being kept again, and not from a time ahead of the clock; long words come back; choices about what isn't in the read dropped. Each rule was taken out in turn and a test failed every time (12 of 12).
- The survey, survey server, survey components and design tests (1,986 passed); the only failures are the two local-only harnesses that fail on `main` too. `tsc` with 4 GB and `eslint` on every changed file.
- **In a browser,** on the demo with the person's id passed for the check only (the demo keeps nothing in the build), a kept review of the Sample plan put in the store:
  - the Draft step opened the fold, scrolled to the review, said it was brought back and put the focus on that line, with its item still marked right; keeping it again kept the time of the read;
  - the old plan's land name taken, then a reload: still taken;
  - a save made to fail as a deploy makes it: the review stayed, the message and "Reload the page" showed, no error page; the save's mark was kept; the reload brought it back;
  - the kept review then set to an older version: the line saying the save may have gone through, the fold opened and the focus on it, the store emptied;
  - "Discard the draft" emptied the store;
  - a kept value of an unknown format was put away with its line;
  - no console errors from the page.

## Checked on production

On build 85222f8b0282 (the merge of this stage), signed in, on a test copy of a real job (version 3):

- **A real read kept across a reload:** the five photos of a printed plan read into a review of 14 items; the land's name marked right and "Use the earlier plan it cites" pressed; the review kept in the browser at once, with both choices. After a reload it came back as left: the fold opened, the page at the review, the focus on "Brought back as you left it", the land's name still checked and the earlier plan still used.
- **A save that fails as a deploy makes it** (the browser's request for the save refused on purpose): no error page, the review on screen, the message and "Reload the page"; the review kept with its save marked as on its way. "Reload the page" brought it back with both choices.
- **Discarding it** emptied the store of the review (the sketches kept for the job stayed), and the page opened clean on version 3 with no line. Nothing was saved to the test copy.

## Not verified yet

- The private-window path (nothing kept, no reload offered) in a browser; its words follow the store's own answer.
