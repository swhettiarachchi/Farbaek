# Stage 354: journeys checked end to end, and the test report

- **Date:** 2026-12-02
- **Branch:** `feat/stage-354-journeys`, from main after #417
- **Decision:** ADR 0357 (journeys are checked end to end)
- **Part of:** the briefs' testing (B19): end-to-end tests of whole journeys, and `FARBAEK_TEST_REPORT.md`. Item 22 in the order of work.
- **Migration:** none. **New dependency:** none (it uses `playwright-core`, which the audits already use). **New paid service:** none.
- **Skills used:** `e2e-testing` (wait for a condition, never for a length of time; walk each test several times to find an unsteady one; a picture of the page where it failed; a report with what failed and where); `audit-suite:audit-as-prod-readiness` for the list of what nothing checks.
- **A note on numbers:** this stage was begun on 2026-11-27 as stage 292. Survey Studio's stages took the numbers 293 to 353 in between, so it is 354.

## Why

The unit tests hold each rule and the audits hold each page. Nothing held the joins between pages, and that is where several faults of stages 286 to 290 were found: a question that needed a reload to arrive, an older address that drew the app twice. Each was caught by a person or a review, once.

The briefs also ask for a test report, and none existed.

## What was built

- **`pnpm qa:journeys`** (`scripts/qa/journeys.mjs`): fifteen journeys through the demo workspace in a real browser, each in a fresh browser profile, each stopping at its first failed step and saying which step, on which page, and why.
  - Asking: a question from Home waits in Chat's box, unsent; from the palette too, also when a chat is already open, without a reload.
  - The assistant: Ctrl+K then Enter says what needs you, a row opens its page, and All work says the same sentence; "pause everything" shows the real pause, off in the demo with its reason.
  - Finding: a page that was named opens; a question is not taken for a page.
  - Build: the older addresses lead to the one start in one redirect; a project opens in the workspace.
  - Research, a saved chat, Scheduled and its Agents tab, All work, Survey Studio's sample and its drawn plan.
  - Choices: Dark is kept across pages and a reload; a fuller level lists more tools with no reload, and a tool the menu doesn't list still opens from the palette.
  - A phone: five tabs, the palette from the header, nothing scrolls sideways.
  - The public site: the homepage, the prices, signing in, a page that isn't there.
- **`--repeat`** walks each journey several times and reports one that passes only sometimes as unsteady.
- **It only runs against this computer.** The script refuses any other address.
- **`docs/farbaek/FARBAEK_TEST_REPORT.md`:** what each kind of check holds, the last numbers each gave and the day, and what nothing checks.

## What the journeys found while being written

- Two were unsteady on their first three walks. Both were the script: it typed into a box again while the next page was already on its way. Fixed in the script, with the reason beside it.
- The script first looked for Dark on `data-theme`; the look is not marked there. It now reads the colour the page is drawn in.
- Survey Studio's sample lists two steps (Plan and Export) to a new person, not nine. The journey was written to what a new person is shown.
- **No fault in the product was found by them.**

## What the full audits found

Both audits were run on every route for the report, against a production build of the demo. Until now each stage ran them on the pages it touched. They found real faults, listed in the test report:

- **Fixed here:** four ids carried twice on Survey Studio's Plan step. Its list was one drawing put in two places (`FoldOnPhones` in `src/components/survey/needs-you.tsx`), so every id inside it appeared twice, and a filled icon's cut-out is found by its id. Each place now gets its own drawing. And a task's outcome line, 1 px over on phones (`contract-view.tsx`).
- **Left open, and said so:** five phone faults in Survey Studio (its Points step scrolls sideways at every phone width), flagged as their own piece of work; two controls that overlap in Chat's box at 320 px; and a handful that only the demo draws.
- **Run against the development server first, both audits failed for a reason of their own:** a page compiled for the first time took longer than the audit waits. They are meant for a production build, as their own headers say, and were run again that way.

## Verified

- **The journeys, on the running demo:** 15 journeys, 43 steps, each walked 3 times against a production build of the demo: all passed.
- **The whole suite, run after the last change:** 6,372 passed, 20 skipped, none failed, in 670 test files. That is the repository's own suite: this PC also holds untracked local harnesses for real survey jobs, which are not part of it.
- `tsc --noEmit` with a 4 GB heap, and `pnpm lint` (which reads the new script): clean.
- **`pnpm build`:** passed after the last change, with the 4 GB heap.
- **The audits, run again on every route for the report:** accessibility, 162 page views with one fault (four ids carried twice on Survey Studio's Plan step), fixed and checked again with none. Responsive with `--strict`, 1,348 page views: 7 scroll sideways, 6 cut content off, 26 have small touch targets, 1 loses taps and 34 are out of proportion, most of them Survey Studio on phones. The test report lists each.
- **Stage 290, live** (2026-12-02 at about 20:00, +05:30, production build f61ac3b56f18, the owner's signed-in browser, nothing changed):
  - the palette's first row was "What needs me?"; Enter answered "2 things need you. Nothing is in progress, and nothing is scheduled." with the two as rows and All work under them;
  - All work said the same sentence;
  - the route answered 200 with `cache-control: no-store`.
- **Migration v108, seen applied:** the Agents tab on production, which could not be read on 2026-11-27, read normally ("Start your first agent").
- **Not verified:**
  - **Anything that needs a real account.** The journeys can't sign in, get an answer from a model, build, pay or run a schedule. The test report lists each.
  - **A second browser engine,** and a real phone.
  - **Migration v109:** making a link for a task is a change to the owner's account, so it was not tried.
  - **Stage 291 on production:** the start-up line `shutdown.drain_installed` is in the server's log, which needs the owner.

## Next

- The open-source study the owner asked for on 2026-12-02 (security first): its report, then what to adopt.
- Builds that carry on by themselves after a restart (a migration).
- A journey for each new join between pages, with the stage that adds it.
