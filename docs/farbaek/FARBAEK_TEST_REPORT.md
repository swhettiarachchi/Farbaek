# Farbaek test report

What checks Farbaek has, what each one holds, the last result each gave and the day it gave it, and what nothing checks. A number is here only because a run produced it. Nothing here was measured on a real phone or with a real account unless its line says so.

Last updated: 2026-12-04 (stage 357).

## In short

| Check | How it is run | Last result | Day |
| --- | --- | --- | --- |
| Unit, domain, database, security and design tests | `pnpm test` | 6,449 passed, 20 skipped, none failed, in 674 test files. That is the repository's own suite: this PC also holds untracked local harnesses for real survey jobs, which are not part of it. | 2026-12-04 |
| Type check | `pnpm typecheck` (with a 4 GB heap on this PC) | Clean | 2026-12-04 |
| Lint | `pnpm lint` | Clean | 2026-12-04 |
| Production build | `pnpm build` | Passed, built as the demo (the same code, with the sample workspace in place of the database) | 2026-12-04 |
| End-to-end journeys | `pnpm qa:journeys --repeat=3` | 15 journeys, 43 steps, each walked 3 times against a production build of the demo: all passed. | 2026-12-03 |
| Accessibility audit, every route at 1280 and 375 | `pnpm qa:a11y` | 162 page views, no findings | 2026-12-03 |
| Responsive audit, every route on phones, tablets and desktops | `pnpm qa:responsive --strict` | 1,348 page views: none scrolls sideways, cuts content off, has a small touch target, loses a tap or logs an error. 13 are out of proportion, all of them drawn only by the audit's demo. Listed below | 2026-12-03 |
| Phone vitals (lab) | `pnpm qa:vitals` | Not run for this report | |
| Security scenarios mapped to OWASP | `pnpm security:eval` | Not run for this report: a run is recorded and shown on `/security`, so it is run when a release is checked | |
| Package audit | `pnpm audit` | 30 advisories in 6 packages (1 critical, 20 high, 7 moderate, 2 low), none in what the server runs to answer a request. Listed with where each runs in `docs/security/supply-chain.md`; the fixes are their own stage | 2026-12-03 |

The audits and the journeys run against the demo workspace: sample data, read-only, no account.

## What each kind holds

- **Unit and domain tests** (`src/core`, `src/server`, `src/components`, `src/app`, `src/agent-runtime`): every rule that decides something. What a plan includes, what a model costs, which model answers, what counts as research, what leads the palette's list, what a stopped build keeps, what a schedule's next time is, and Survey Studio's whole calculation and drawing path.
- **Database tests** (`tests/db`): every migration applied to a real Postgres engine in memory, then the rules the database itself keeps: who may read a row, which function may write it, what a paused or suspended workspace refuses. They cannot test the gateway in front of the database.
- **Design tests** (`tests/design`): the look's own rules, read from the source. Contrast of every colour pair in both looks, no colour literals, no CSS filters, text in rem, icons from the one set and in the one weight, one list of places, plain words, no small-text tells.
- **Security tests** (`tests/security`, and beside the code they guard): the Office console's guards, what a link's call may log, what the page reader may fetch, what an agent's workspace refuses to read.
- **The journeys:** the joins between pages. Listed below.
- **The audits:** every page, alone. Names for every control, headings in order, landmarks, focus that can be seen; nothing scrolling sideways, cut off, too small to press or out of proportion, at phone, tablet and desktop sizes.

Where the tests are, by tracked test files on 2026-12-02: `src/core` 304, `src/server` 153, `tests/db` 97, `src/components` 33, `tests/design` 20, `src/app` 15, `src/agent-runtime` 11, the desktop app 7, `src/content` 4, `src/config` 3, `tests/security` 2.

## The journeys

Each is walked in a real browser with a fresh profile, against the demo.

| Journey | What it holds |
| --- | --- |
| `home-ask` | A question asked on Home waits in Chat's box, unsent, and is never in the address |
| `palette-needs` | Ctrl+K then Enter says what needs you; the route says the same; a row opens its page |
| `palette-go` | A page that was named opens; a question is not taken for a page |
| `palette-ask` | A question from the palette waits in Chat's box, also when a chat is already open, without a reload |
| `palette-pause` | "Pause everything" shows the real pause, off in the demo with its reason; typing puts it away |
| `build-one-place` | The two older addresses lead to Build's one start in one redirect; a project opens in the workspace |
| `research` | Research lists the sample research as a sample; its box hands a question to Chat |
| `chat-sample` | A saved chat opens with its answer |
| `scheduled` | Scheduled work is listed as samples with its controls off; the Agents tab can be read |
| `all-work` | All work and the assistant's answer are one board; every row opens a page of the app |
| `survey` | Survey Studio's sample opens, its plan is drawn, and its export step opens and offers the PDF, DXF and SVG; the SVG is the paper's size in millimetres and comes as a download (stage 359) |
| `survey-data-in` | Survey data left by Chat arrives on the start screen as a read file and is taken from the tab's storage once; rows and files that weren't brought are said; an empty hand-off says so and one that waited too long is never shown; an Excel workbook's sheets are read as files and a left-out sheet is said; an older `.xls` is refused with what to do; nothing is generated (stage 359) |
| `look` | Dark is kept across pages and a reload, and Light turns it back |
| `level` | A fuller level lists more tools with no reload; a tool the menu doesn't list still opens from the palette |
| `phone` | Five tabs, the palette from the header, nothing scrolling sideways |
| `public` | The homepage, the prices, signing in, and a page that isn't there |

## What the audits found

Both audits were first run on every route on 2026-12-02 (stage 354), against a production build of the demo. Before that they had been run only on the pages each stage touched. They were run on every route again on 2026-12-03, after stage 355's fixes; the table above holds that run.

**Fixed in stage 354:**

- Survey Studio's Plan step carried four ids twice, at both widths. Its list was one drawing put in two places (folded on a phone, open on a large screen), and a filled icon's cut-out is found by its id. Each place now gets its own drawing.
- A task's outcome line was 1 px over the size a phone's text may be.

**Fixed in stage 355:**

- Survey Studio's Points step scrolled the whole page sideways at every phone width, by 200 to 311 px, which also pushed the tab bar's last tabs off the screen. The words kept for screen readers in the table's last column were placed from the page, not from the frame the table scrolls in. Its "Show" links, 34 px wide, are 44 by 44 on touch.
- The Export step's link, 40 px high, is 44 on touch.
- The Lots step's total, set in 77 px or more from the edge, sits under its heading on a phone.
- The Plan step's three fields that were 57 px high at 600 px keep their own height.
- The Plan step's answer from the assistant was counted as a pinned piece 449 px tall. It is something the person asked for and puts away, as a dialog is, and is now marked so; the bar it rises from is still held to a third of the screen, with an answer open and without.
- In Chat's message box at 320 px, Attach and Speak were squeezed to 35 px, so a press at their edge landed on the control beside them. No button there shrinks now.

**Open, and only in what the audit's demo draws:** a line that stands in for something the demo can't do, or a page opened without what leads a person to it. 13 page views, six things:

- `/app/chat` at 320 px: the demo's line "sending is off" and the message box under it are 270 px together, 3 px over a third of the screen. A signed-in person has the box without that line.
- `/app/settings` at 414 and 430 px: the line "The demo workspace is read-only." is set in 151 px from the edge.
- `/sign-in` at 600 px: the line that says sign-in isn't connected on this server is set in 106 px.
- `/auth/connect` and `/auth/connect/done` at 600 px: opened by themselves, without what the app sends, each shows a line that says to open it from the app, set in 98 px.
- `/app/workspaces/new` at seven widths from 320 to 600 px: the demo has no such page, so it draws the missing page. That is the public site's page with the public site's title, 32 px, measured against the app's limit of 30.

**The audit's own gap:** on a touch tablet it cannot open the palette or the public menu ("couldn't open"), because it looks for the buttons a phone has. Those views are not counted in its totals.

## What nothing checks

Said plainly, so nobody takes a green run for more than it is.

- **Anything that needs a real account.** Signing in by email link or with Google; an answer from a live model; live web research; a build by the agent; a payment; a scheduled run at its time; email and push arriving. Each has unit tests with the provider stood in for, and each was looked at on production by hand when it was built (its stage note says when). No automated check signs in.
- **Providers themselves.** No test in the suite calls Claude, OpenAI, Gemini, the search service or the payment provider. A provider changing its answer is found on production.
- **Speaking and hearing.** Nothing has been spoken into the microphone by a test or, for the palette, by a person (stages 289 and 290).
- **A second browser engine.** Every audit and journey runs in Chrome. Safari and Firefox are not checked.
- **Real devices.** Phone and tablet sizes are emulated in Chrome. A real phone's keyboard, text size and touch are the owner's check.
- **A real stop signal on the server** (stages 291 and 357): its parts are tested; the whole path is not, because Windows can't deliver the signal. A build carried on by the server that starts next is tested by loading the code afresh in one process, never with two servers or a real deploy.
- **Load.** No test measures how many people can use Farbaek at once, or what the one server does under strain.
- **Production's database.** A migration is read back on production by the owner with its `-Check` line. Nothing in the suite can see production.
- **The phone and desktop apps** beyond their own unit tests and the launch checks their builds run.
- **Restoring a backup** is tested by its own timer on the server, not here.

## Before a release

One at a time on this PC, with the demo server stopped before the build:

1. `pnpm typecheck`
2. `pnpm lint`
3. `pnpm test`
4. `pnpm build`
5. Start the demo, then `pnpm qa:journeys --repeat=3`
6. `pnpm qa:a11y` and `pnpm qa:responsive --strict` for the pages a change touched, or every route before a large release
7. After the merge: `/api/health` shows the merge's build, then the change is looked at on production
