# ADR 0357: Journeys are checked end to end

- **Status:** accepted (stage 354, the Farbaek program, 2026-12-02)
- **Builds on:** ADR 0052 (phone vitals measured in a lab), ADR 0053 (the accessibility audit), stage 196's responsive audit, and the demo workspace (sample data, read-only), which is what every audit runs against.
- **Changes:** a new check, `pnpm qa:journeys`, and the test report the briefs ask for. No migration, no new dependency, no paid service.
- **Part of:** the briefs' testing (B19): end-to-end tests of whole journeys, and `FARBAEK_TEST_REPORT.md`.

## Context

Farbaek had three kinds of check. Unit, database and design tests hold each rule. The responsive and accessibility audits hold each page. A look in a browser holds each change, once, by hand.

None of them holds the joins between pages, and that is where several faults of stages 286 to 290 were found: a question handed from one page to the next that needed a reload to arrive, an older address that drew the app twice on its way to the new one, a choice that had to survive a reload. Each was caught by a person looking, or by a review. Nothing would have caught it again the next time.

## Decision

**A script walks the journeys a person makes across pages, in a real browser, against the demo workspace.**

- **A journey is what a person does, start to result:** ask on Home and find the question in Chat's box; press Ctrl+K and Enter and read what needs them; open a project from Build; choose Dark and reload. Its steps are named in plain words, and a failure says which step, on which page, and why.
- **It runs against the demo only.** The demo's data is sample data and can't be changed, so a journey can type and press freely and never sends a message, starts a build or spends anything. The script refuses any address but this computer's.
- **Each journey gets a fresh browser profile,** so one can't leave a cookie or a stored question for the next.
- **It waits for what it is looking for, never for a length of time.** A page that streams and hydrates is asked again until it is so. A page opened for the first time in development is compiled first, so a step that opens a page waits longer than a step that reads one.
- **An error thrown by the page's own script fails the journey,** whatever its steps said.
- **`--repeat` walks each journey several times.** One that passes only some of the time is reported as unsteady, apart from one that fails every time. A journey is added only once it passes three walks in a row.
- **It is one file with no test runner** (`scripts/qa/journeys.mjs`, with `playwright-core` and the computer's own Chrome, as the other audits are). It is run by hand before a stage's pull request, like them: the repository's free build minutes are shared, so it is not in the pipeline.
- **The test report** (`docs/farbaek/FARBAEK_TEST_REPORT.md`) says what each kind of check holds, the last numbers each gave and the day, and what nothing checks.

## Consequences

- A change that breaks the hand-over between two pages fails a named step before it reaches a person.
- The journeys are only as true as the demo. Anything that needs a real account is outside them: signing in, an answer from a model, a build, a payment, a scheduled run. The test report names each.
- A new journey costs a few minutes to write and a few seconds to run. A stage that adds a join between pages adds its journey.
- **Not yet:**
  - journeys in a second browser engine (Safari's, Firefox's);
  - journeys on production, signed in, which would need an account made for testing and the owner's yes;
  - the journeys in the build pipeline.

## Verified

See `docs/stages/stage-354.md`.
