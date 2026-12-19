# Stage 362: a plan printed in one press

The owner: "Currently, survey plans generated through FARBAEK cannot be printed quickly and conveniently." They asked for print-ready plans made fast, proper A4 and A3, accurate scale, a simple way to print and download, and no delays, missing elements or distorted layouts. The decision is ADR 0370.

## What was done

**Print and Download PDF, one press each.** `src/components/survey/print-plan.tsx` is the control, on the Plan step's toolbar and on the Export step's card in place of the two bare links. Its rules and words are `src/core/survey/sheet/print-ready.ts`.

- Print with unsaved edits saves a version first, with no question, then prints it. The editor's `save` now tells its caller the saved version, and tells it when the save failed.
- The PDF loads in a hidden frame of the app's own, and the browser's print window opens over the plan. A touch-first device, a server that doesn't allow the frame, a frame that doesn't load in 8 seconds or a browser that refuses: the PDF opens in a new tab and one line says so. "Open the PDF" is always beside it.
- A plan that can't be exported keeps both buttons. A press lists each check: its message, what to do, and a link to where it's fixed (the Sheet tab, the Selected tab, or the step). A step the person's mode hides is never named. The Plan step's "see the Check step" is gone.
- The paper beside Print on the Plan step: Auto (with the paper it chose), A4, A3 and a button that turns the sheet. The Sheet tab's two selects and these buttons use the same functions (`setPaper`, `setOrientation`), the same list of papers and the same names.
- The Export card shows each check's action and link, and its "Change the paper or scale" link opens the Sheet tab itself (`?step=plan&tab=sheet`).
- `startPrint()` and `startDownload()` are exported for the assistant's own Print button: the same press, started from a click.

**Speed.** `src/server/survey/export-cache.ts` keeps finished PDF, SVG and DXF files and their SHA-256 in the server's memory (64 files, 32 MiB, 8 MiB a file, least recently used out first, on `globalThis`). The key covers everything the file is made from; the project is still read as the person on every request. Two requests at once make a file once. The classic sheet lays each paper out once while it chooses a scale.

**An export is recorded once**, the first time that file (version, kind, fingerprint) is made for the project, and once more after an approval. The route now refuses a suspended workspace (403) and an archived project (404) itself, since a repeat open no longer reaches the database function that did.

**Refusals a person can read.** `src/server/survey/export-refusal.ts`: a browser's navigation that is refused gets a small page with what's wrong, what to do, each check and its link, and a way back to the plan. No script, no outside file, a policy that allows only its one style block. Other clients keep the plain text. An error while a file is made is logged and answered with a plain 500, not a stack.

**The frame exception.** Only `/app/survey/<project>/export/pdf?inline=1`, only on the app's host, only for a PDF the route is sending to be shown in place: `next.config.ts`, `src/proxy.ts` (`saysOwnFramePolicy` in `src/server/http/app-headers.ts`) and the route. Every refusal and every other kind stays unframeable.

**The automatic paper** was tested and left as it was. On the classic sheet a larger paper is the same layout enlarged, so it cures no text that's too wide; text past the border can be a label the surveyor moved. The reasons are in ADR 0370. The advice on a line that's too wide used to say "choose a larger sheet", which doesn't work; it now says to shorten it or turn the sheet to landscape.

**Docs.** ADR 0370; `docs/survey/PLAN_SHEET_SPECIFICATION.md` now has A1 (594 × 841, margin 15), says A1 is never the automatic choice, and lists `TEXT_OFF_SHEET`.

## What a review of the finished code found

A fresh reviewer found no way for one workspace, project or version to be given another's file, and that the frame exception holds. Its faults were in the browser's half:

- **A save that never reached the server left Print and Download waiting for good.** The editor's save treats a call that never arrived as a failed save and says so. A press says so too when a save hasn't answered in a minute (`PREPARE_WAIT_MS`), in place of "Saving" for good; the buttons come back when that request ends. If it lands after all, the page catches up with the version it made.
- **Edits made while the PDF was being prepared were thrown away** when the page caught up. It now waits while there are unsaved edits.
- **A finished press's line and its "Open the PDF" link outlived their version.** They show only while that version is on the screen.
- **The PDF's address in other capitals** (`/APP/Survey/x/Export/PDF?inline=1`) was matched by the header rules, which ignore capitals, and given the frame exception with no policy. The proxy answers it as not found, framed by nobody (`mistypedPlanPdf`).
- **A refusal at the framed address.** The route's `DENY` never reaches the browser there: the rules set `SAMEORIGIN` first, and the first header set stays. The refusal is unframeable by its `frame-ancestors 'none'`, which nothing sets before the route. ADR 0370 and the threat model said `DENY`; they now say what is sent.
- **Print pressed on a blocked plan from the Export card showed nothing to a mouse.** A line under the buttons says the list is above, and the list is scrolled to.
- **"Open the Selected tab" opened the tab on nothing.** It selects what the check names (`entityOf`), where it names something drawn.
- **The keyboard stayed inside the hidden frame.** A second after the print window is asked for, the place goes back to the Print button.
- **"Or choose a larger sheet"** is gone from the second overflow advice: a larger sheet is the same layout enlarged.

Left as they are:

- An export is recorded once per file, so a second person downloading the same file isn't recorded. That is the owner's call.
- Two presses at the same instant can record one export twice. Harmless.
- The hidden frame stays until the next press. Taking it away sooner could close a print window that is still open.

## Verified

Run with `./node_modules/.bin/vitest run <paths> --maxWorkers=1`.

- `src/core/survey/sheet` and `src/core/survey/plan.test.ts`: 351 tests in 25 files pass. They include the new `print-ready.test.ts` (17: every blocking code family to its step, tab and link; Express never pointed at a hidden step; the paper's setters and names; what may be framed; file names; the words) and `auto-paper.test.ts` (5: the automatic choice unchanged, the same sheet every time, a chosen scale held, a wide line too wide on A4, A3, A2 and A1, landscape cures it).
- `print-ready`, `export-cache` (15), `export-refusal` (7), the export route's tests (`route.test.ts`, and `route.pdf.test.ts`, 23: inline and attachment, the draft's file name, the frame headers, a second request served without the renderer, concurrent requests, another kind, version, project or workspace never given another's file, the approval, recorded once, a suspended workspace and an archived project refused, 409 as text and as a page), `tests/security/plan-pdf-frame.test.ts` (9, the config's rules matched with Next's own matcher), `tests/security/permissions-policy.test.ts`, `src/server/http/app-headers.test.ts`, `src/components/survey`, `src/core/survey/modes`, `src/core/survey/exceptions`: 166 tests in 19 files pass.
- `tests/design`: 326 tests in 20 files pass.
- `eslint` on every file changed: clean.

## Not verified

- **A real print window and a printed sheet.** The walk stopped at the moment the browser is asked to print, so the dialog, the paper that comes out and its scale bar are unchecked. So are Firefox, Safari and Chrome 109.
- **Production's headers.** The frame exception depends on `NEXT_PUBLIC_SITE_URL` naming the app's host. Without it the control falls back to the new tab, which is safe but is not the one press.
- Firefox waits a second before its print is asked for; that figure is taken from common practice, not measured here.

## Next

- Walk it on production, and on the surveyor's PC (Windows 7, Chrome 109) and on a phone: Print from the Plan step with unsaved edits, Print when blocked, Download, both papers, both ways up, a printed sheet measured against its scale bar.
- Read the response headers of the inline PDF on production after the deploy.
- Some advice still names a step that Express hides: "on the Lots step" in `src/core/survey/sketchintel/interpret.ts` and `src/core/survey/strips.ts`, "on the Check step" in `src/core/survey/assistant/answer.ts`. The Print control's own links never do; those sentences were outside this stage's files.
