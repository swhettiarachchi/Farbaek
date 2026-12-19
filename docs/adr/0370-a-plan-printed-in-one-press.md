# ADR 0370: A plan printed in one press

- **Status:** accepted (stage 362, 2026-12-18). Changed by ADR 0378 (2026-12-19): an open check no longer refuses the print, it marks every page "Not finished".
- **Builds on:** ADR 0200 (the vector PDF at exact scale), ADR 0203 (the classic sheet), ADR 0354 (printing a finished plan), ADR 0299 (what the server's copies share is kept on `globalThis`).

## Context

The owner said: "Currently, survey plans generated through FARBAEK cannot be printed quickly and conveniently." They asked for print-ready plans made fast, proper A4 and A3, accurate scale, a simple way to print and download, and no delays, missing elements or distorted layouts. The surveyor works on Windows 7 with Chrome 109.

What was there:

- **Printing took a change of step and a viewer.** The Plan step had no Print. A person went to the Export step, pressed "Open the PDF to print", waited for a new tab, then printed from the viewer. Unsaved edits were not in that PDF.
- **Every press made the file again.** The route loaded the project, drew the sheet, rendered the PDF and hashed it on every open and every download, sent it as never to be kept, and added a row to the project's history each time.
- **A plan that couldn't be exported gave reasons with no way on.** The Export card listed each check's message, not what to do, with no link. The Plan step said "see the Check step", a step Express doesn't show. A refusal on a download replaced the app with a line of plain text.
- **The paper was two tabs away from the print.**

## Decision

**Print and Download PDF are one control** (`PrintPlan`, `src/components/survey/print-plan.tsx`), on the Plan step's toolbar and on the Export step's card. What it decides and says is tested code with no browser in it (`src/core/survey/sheet/print-ready.ts`).

- **Print with unsaved edits saves a version first**, with no question, then prints that version. The PDF is always made from a saved version.
- **The print window opens over the plan.** The PDF loads in a hidden frame of the app's own and that frame is asked to print. First the control asks the server for the PDF's headers: the server makes the file for that ask and keeps it, and a refusal is read as its reasons and never printed.
- **Where a frame can't be used, the PDF opens in a new tab, and one line says so**: a touch-first device (the tab is opened at the press, since a browser only lets one open then), a server that doesn't say the PDF may be framed, a frame that doesn't load in 8 seconds, a browser that refuses. When the browser holds the tab back, the line carries the link. The link "Open the PDF" is always there after a print: a browser doesn't say whether its print window opened.
- **A plan that can't be exported keeps both buttons.** A press lists each check with its message, what to do, and a link to where it's fixed: the Sheet tab or the Selected tab beside the drawing, or the step. A step the person's mode doesn't show is never named: Express is told "Open the lots", not "the Boundary step". The Plan step's sentence now says "press Print to see each and where it's fixed".
- **The paper sits beside Print**: Auto, A4, A3 (and A2 or A1 while one is chosen) and a button that turns the sheet. They change the same two settings as the Sheet tab, through the same two functions, and the sheet as it prints now is said in a sentence.

**The inline PDF, and nothing else, may be framed by Farbaek itself.** Three layers agree, and each fails closed:

- `next.config.ts`: on the app's host only, for `/app/survey/<project>/export/pdf` with `inline=1`, no site policy is sent and `X-Frame-Options` is `SAMEORIGIN`. Without `NEXT_PUBLIC_SITE_URL` there is no exception.
- `src/proxy.ts`: the app's own policy is not added for that address (`saysOwnFramePolicy`, one `inline` parameter, exactly `1`).
- The route says `frame-ancestors 'self'` only on a PDF it is sending to be shown in place. Every refusal and every other kind says `frame-ancestors 'none'` and `DENY`. At the framed address the rules above have already set `X-Frame-Options: SAMEORIGIN`, and the first header set stays, so the refusal's `DENY` isn't what the browser gets there: it is `frame-ancestors 'none'`, which nothing sets before the route, that keeps a refusal from being framed.
- The header rules match an address without regard to capitals, and no route answers `/APP/Survey/x/Export/PDF`. The proxy answers that address itself, as not found and framed by nobody (`mistypedPlanPdf`), so the exception never reaches a page that isn't the PDF.

**A finished file is kept in the server's memory** (`src/server/survey/export-cache.ts`): PDF, SVG and DXF, at most 64 files and 32 MiB, each at most 8 MiB, least recently used out first, on `globalThis`. The key is a SHA-256 over everything the file is made from: the workspace, the project and its name, the kind, the page, the version and when it was saved, the document, the points and their corrections, the coordinate system and its confirmation, the surveyor's details, the approval, and the engine and template versions. The project is read as the person on every request before the key is made, so the database's own rules decide who may have the file. Two requests for the same file at once make it once. The report is never kept: it carries the time it was made.

**An export is recorded once**: the first time a file with that version, kind and fingerprint is made for the project (after an approval, once more, so the page still knows the approved version was exported). Because a repeat open no longer reaches the database function that also refused a suspended workspace and an archived project, the route now refuses both itself, before anything is made.

**A refusal a person can read.** A browser's own navigation that is refused gets a small page: what's wrong, what to do, each check with its link, and a way back to the plan. It has no script and no outside file, a policy that allows only its one style block by its hash, and the system's own colours for light and dark, since the app's tokens aren't there. Anything else that asks keeps the plain text.

**The automatic paper is as it was**, with each paper now laid out once however many scales are tried on it. See below for why.

## What was turned down

- **Going to a larger sheet when the first choice has a finding that stops the export.** Tested, and not done. On the classic sheet every text size is a share of the sheet's height, so a larger sheet is the same layout enlarged: a line too wide for A4 is too wide on A3, A2 and A1 (`auto-paper.test.ts`). Text past the border (`TEXT_OFF_SHEET`) is known only after the whole sheet is drawn and its labels placed; the same finding comes from a label the surveyor dragged off the sheet, which another paper must not hide; and drawing the sheet again on each paper would double the editor's work on every edit of such a plan and could change the paper under a drag. Instead the finding's link opens the Sheet tab, the paper is one press away beside Print, and the advice for a line that's too wide now says what works: shorten it, or turn the sheet to landscape.
- **Keeping the file in the browser, or letting the browser cache it.** A PDF of a legal document left in a shared computer's cache; and the approval can change what a version's file says without its address changing.
- **A print stylesheet for the plan's page.** The PDF is the document, exact to scale; a browser's print of a page is not.
- **Recording every open.** Fifty rows are read back for the page, and opens of one file pushed real exports out of sight.
- **Allowing every export to be framed.** Only the inline PDF needs it.

## Consequences

- The first press after a save makes the file; a repeat open, the download after a print, and the frame's own request are served from memory. A deploy or restart empties it, and the next press makes the file again.
- The kept files live in one server process. More than one server would each keep their own; nothing breaks, each makes a file once.
- A plan's history now has one line for each file, not one for each open.
- Not checked in a browser: the frame's print, the tab on a touch device, and the toolbar's width with the new controls. They need a walk on the surveyor's Chrome 109 before the stage is called done.
- A change to what a file is made from must reach `exportCacheKey`. Its test changes each part in turn and expects a different key.
