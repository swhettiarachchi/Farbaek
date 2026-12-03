# Farbaek test report

What checks Farbaek has, what each one holds, the last result each gave and the day it gave it, and what nothing checks. A number is here only because a run produced it. Nothing here was measured on a real phone or with a real account unless its line says so.

Last updated: 2026-12-02 (stage 354).

## In short

| Check | How it is run | Last result | Day |
| --- | --- | --- | --- |
| Unit, domain, database, security and design tests | `pnpm test` | 6,372 passed, 20 skipped, none failed, in 670 test files. That is the repository's own suite: this PC also holds untracked local harnesses for real survey jobs, which are not part of it. | 2026-12-02 |
| Type check | `pnpm typecheck` (with a 4 GB heap on this PC) | Clean | 2026-12-02 |
| Lint | `pnpm lint` | Clean | 2026-12-02 |
| Production build | `pnpm build` | Passed | 2026-12-02 |
| End-to-end journeys | `pnpm qa:journeys --repeat=3` | 15 journeys, 43 steps, each walked 3 times against a production build of the demo: all passed. | 2026-12-02 |
| Accessibility audit, every route at 1280 and 375 | `pnpm qa:a11y` | 162 page views, 8 findings, all one fault: four ids carried twice on Survey Studio's Plan step. Fixed, and that page checked again with none | 2026-12-02 |
| Responsive audit, every route on phones, tablets and desktops | `pnpm qa:responsive --strict` | 1,348 page views: 7 scroll sideways, 6 cut content off, 26 have small touch targets, 1 loses taps, 34 are out of proportion, none log errors. Listed below | 2026-12-02 |
| Phone vitals (lab) | `pnpm qa:vitals` | Not run for this report | |
| Security scenarios mapped to OWASP | `pnpm security:eval` | Not run for this report: a run is recorded and shown on `/security`, so it is run when a release is checked | |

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
| `survey` | Survey Studio's sample opens, its plan is drawn, and its export step opens |
| `look` | Dark is kept across pages and a reload, and Light turns it back |
| `level` | A fuller level lists more tools with no reload; a tool the menu doesn't list still opens from the palette |
| `phone` | Five tabs, the palette from the header, nothing scrolling sideways |
| `public` | The homepage, the prices, signing in, and a page that isn't there |

## What the audits found on 2026-12-02

Both audits were run on every route for this report, against a production build of the demo. Before it they had been run only on the pages each stage touched.

**Fixed in stage 354:**

- Survey Studio's Plan step carried four ids twice, at both widths. Its list was one drawing put in two places (folded on a phone, open on a large screen), and a filled icon's cut-out is found by its id. Each place now gets its own drawing.
- A task's outcome line was 1 px over the size a phone's text may be.

**Open, on Survey Studio, on phones** (flagged as their own piece of work):

- The Points step scrolls sideways at every phone width, by 200 to 311 px, which also pushes the tab bar's last tabs off the screen. Its "Show point on the drawing" links are 34 px wide.
- The Plan step's answer from the assistant, pinned over the page, is 449 px tall on a phone, where 267 px is the most a pinned piece may take.
- The Export step has one link 40 px high where touch needs 44.
- The Lots step has one line set in 77 px from the edge, where 56 px is the most.
- The Plan step at 600 px has three fields 57 px high, where 52 px is the most.

**Open, in Chat, at 320 px only:** two controls in the message box sit under two others (Attach files under Create an image, Speak under the answer style), so a press on them lands on the wrong one. From 360 px up they are apart.

**Only in the demo,** where a line stands in for something the demo can't do. None of these is drawn for a signed-in person:

- the "read-only" line in Settings (414 and 430 px), the "sign-in isn't connected" line (600 px) and the two app-connect pages (600 px) are set in further than a phone's page allows;
- the demo's "sending is off" bar in Chat is 3 px taller than allowed at 320 px;
- New workspace is a missing page in the demo, and the missing page's heading is the public site's size, 2 px over the app's.

**The audit's own gap:** on a touch tablet it cannot open the palette or the public menu ("couldn't open"), because it looks for the buttons a phone has. Those views are not counted in its totals.

## What nothing checks

Said plainly, so nobody takes a green run for more than it is.

- **Anything that needs a real account.** Signing in by email link or with Google; an answer from a live model; live web research; a build by the agent; a payment; a scheduled run at its time; email and push arriving. Each has unit tests with the provider stood in for, and each was looked at on production by hand when it was built (its stage note says when). No automated check signs in.
- **Providers themselves.** No test in the suite calls Claude, OpenAI, Gemini, the search service or the payment provider. A provider changing its answer is found on production.
- **Speaking and hearing.** Nothing has been spoken into the microphone by a test or, for the palette, by a person (stages 289 and 290).
- **A second browser engine.** Every audit and journey runs in Chrome. Safari and Firefox are not checked.
- **Real devices.** Phone and tablet sizes are emulated in Chrome. A real phone's keyboard, text size and touch are the owner's check.
- **A real stop signal on the server** (stage 291): its parts are tested; the whole path is not, because Windows can't deliver the signal.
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
