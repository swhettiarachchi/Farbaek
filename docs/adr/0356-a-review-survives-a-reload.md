# ADR 0356: A read waiting for review is kept in the browser, and comes back after a reload on the same version of the plan

- **Status:** accepted (2026-12-02, stage 353)
- **Builds on:** ADR 0258 (files kept in the browser while a run needs them), ADR 0352 (an old plan or deed read into the plan, stage 350), ADR 0299 (a build keeps its work when a deploy stops the server).

## Context

On the Draft step, a description or the photos of an old plan or deed are read into a draft, and the surveyor checks it before it's saved: marks items right, takes some out, changes words, takes the old plan's words where they differ. Until now all of that lived only on the page.

Stage 350's production check found what that costs. Production deploys on every merge, and a deploy restarts the server. A save pressed while one landed failed, the page showed "This page couldn't load", and the read and every choice on it were gone: the photos had to be read again, and paid for again on the workspace's own key.

## Decision

- **The review is kept in the browser as it changes,** in the store ADR 0258 made for files a run needs (IndexedDB, `farbaek-autosurvey`), under `review:<workspace>:<person>:<project>`. It inherits that store's rules: one person's entries only on their own signed-in pages, gone at sign-out, and nothing broken when storage is blocked or full.
- **What's kept** is the read as the page holds it (the draft, its source, the model, the version it was read on), the surveyor's choices, when the read was first kept and whether its save is on its way. The format has a number (`v: 1`), and `src/core/survey/kept-review.ts` holds it with its tests.
- **A week from the read.** Keeping it again as choices change keeps the time of the read, so opening it every few days never makes it last longer than a week.
- **It comes back only on the same version of the plan.** The server saves a draft only onto the version it was read on, so a review of an older one could never be saved. Such a review is put away with the reason: if it was kept with its save on the way, the save may have gone through and the read may be in the new version; otherwise the plan changed after the read, so it has to be read again.
- **What comes back is checked again** as the plan's document is: a review kept by an older Farbaek whose plan format has changed is put away, and the page says so, never shows it half read. Choices about items not in the read are dropped. A word the surveyor pasted is cut to 2,000 characters when it's kept (saving cuts it again to what its field holds), and the read's own words are allowed to be long, so neither makes a review unreadable.
- **It's shown where it was.** The review sits under the folded "Other ways to draw the plan"; on coming back the fold opens, the page scrolls to it, and its line, which says it was brought back, takes the focus so a screen reader says it.
- **It ends with the review.** Saving removes it before the page moves on to the Plan step; discarding removes it. Writes to the store go one after another, so a removal is never overtaken by a keep still on its way.
- **A save, a draft or a read that fails on the way is said, not thrown.** A failed save keeps the review and, only when the browser has it kept, offers "Reload the page"; otherwise it says to keep the page open and save again. A failed draft keeps the description as typed; a failed read says the photos may be too large or Farbaek may be updating.
- **Nothing is trusted from it.** It's the surveyor's own review on their own device, and the save checks everything on the server, as for a review that never left the page.
- **Not in the demo:** the demo saves nothing, so nothing is kept there.

## Consequences

- A deploy, a dropped connection or a reload while a draft is open costs a reload, not the read.
- If a save reached the server and only its answer was lost, the reload finds the plan one version on: the review is put away and the page says the save may have gone through and where to look.
- A review kept on one device doesn't follow the person to another. The read itself is never stored on the server until it's saved.
- Two tabs on one project share the one kept review: the last change kept wins, and a save in one removes it for both.
- A save waits for the browser to keep its mark first (at most a second and a half when the storage doesn't answer).
- No migration: the store and its rules exist since stage 250.
- Tests: `kept-review.test.ts` (back as it was left, choice for choice and the plan it makes; put away on another version, saying whether its save was sent, another project, another format or a plan that no longer reads; a week from the read; long words; choices about what isn't in the read dropped), each seen to fail with its rule taken out.
