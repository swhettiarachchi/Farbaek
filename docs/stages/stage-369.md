# Stage 369: print at once, an assistant that answers, and any file added in the conversation

The owner (2026-12-19), with two screenshots of a real plan: "why not assistant not proper work ? setup work correctly reply and how survey upload file to assistant" and "Also, the plan can't be downloaded or printed immediately; make it".

The decision is [ADR 0378](../adr/0378-a-plan-prints-at-any-time-and-the-assistant-answers-for-itself.md).

## Why it failed

| Seen | Cause |
| --- | --- |
| "hy" answered "I couldn't tell what to change from that" | The page was opened before that morning's update. Its code didn't know the newer reply. On a fresh page "hy" was already answered, by the model |
| No way to upload in sight | The same older page. On a fresh page there was a paperclip with no words, for an old plan only |
| "The plan couldn't be saved: Farbaek couldn't be reached" | Save called a server action by a name the new build no longer had |
| Print refused | A check that doubted one lot blocked every export |

## What changed

- **Print and Download PDF work at once.** While a check is open, every page says "Not finished", with a red line above the frame, and the press lists what is still open with the way to each. Once the checks are settled, the same press prints without the mark. DXF, SVG, GeoJSON and approval still wait.
- **The save survives an update of Farbaek.** The plan is saved at an address that stays the same. When Farbaek can't be reached or is restarting, it says which, and that the changes are still on the page.
- **The assistant answers for itself:** a hello, thanks, "what can you do", how to upload a file, print and download, with no model and with the AI off.
- **"Add a file"** under the message box takes survey files (Excel too), an old plan, a field sketch or the deed, by button, drop or paste. "Add to this plan" reads Excel now as well.
- **The newest reply stays in sight.** What the assistant brings up by itself waits in one line above the message box.
- **The note after a print** steps aside when the person goes on, so it no longer covers the conversation.
- The words across Survey Studio that said a check stops printing now say it marks the print.

## What the review found

A fresh agent read the change before the pull request and found 15 things. The ones that mattered, each fixed, with a test where the code allows one:

- **A file given while another was being added was dropped, and the conversation said it had been added.** It now waits in a message of its own.
- **Photos were thrown away when a read failed.** They stay in the list.
- **A change drawn while files were being added was lost** when the new version arrived. The plan is held for those minutes, and says so.
- **"Not now" during the opening of a file** let the file come back later.
- **The rules for "how do I upload" swallowed real instructions,** such as "add the points from the sketch".
- **A plan could be approved and still print "Not finished".** Every check that marks a print now holds approval.
- **"Compare this with my sketch"** made an old plan's scans a sketch.
- **"I've pressed Print"** was said when an earlier press was still being made ready.
- **Any fault while saving was called an update of Farbaek.**

## Verified

- The whole test suite: 7,187 passed, 20 skipped, none failed. Types and lint are clean.
- A production build passes, and the browser journeys were walked against it (`pnpm qa:journeys`): 15 of 16 pass, the survey one with its new step. The sixteenth, Build's older addresses, couldn't run there: that build carries farbaek.com as its address, so its redirect left the test.
- In a browser on the demo workspace, at 1366 (both looks) and 375 wide:
  - "hy", "how survey upload file to assistant", "what can you do" and "print it" are answered; "print the plan" makes the PDF and opens the print window, with the mark while a check is open; "download pdf" saves the marked file.
  - A CSV is read on the device and counted against the plan; a clash and an unreadable file are said; a photo can be an old plan, a field sketch or a deed, with the consent line for the last two.
  - With the server's answers stood in for: the plan is held while files are added and says so, a file given meanwhile waits in its own message, and a photo that couldn't be read stays with its tick and the reason.
  - Nothing scrolls sideways on a phone.

## Not verified

- Adding a file to a saved project through the assistant, from the press to the new version: the preview has no database. The action behind it is the one "Add to this plan" has used since stage 306, with its tests.
- A photo read by the model from the assistant's files card.
- A marked copy on paper, and the surveyor's own browser (Chrome 109).
- Anything here on production, until it is merged.

## Next

- Other forms still fail on a page left open across an update, because each build makes a new key for the names of its server actions. One key kept for every build (`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`, a secret in the production build) would fix all of them. The owner has to add it.
