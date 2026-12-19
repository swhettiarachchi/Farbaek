# Stage 371: a plan lettered the surveyor's way

The owner (2026-12-19), "Farbaek Professional Survey Plan Editor, Personalized Typography & Reference-Based Style Analysis": every word of a finished plan is the surveyor's to letter on the sheet itself, styles are kept for each surveyor and used on their next plans, the assistant does it when asked, and the lettering of an old plan can be taken. "Do not pretend a handwritten style can always be reproduced perfectly using a standard font."

The decisions are [ADR 0379](../adr/0379-a-plan-is-lettered-the-surveyors-way.md) (the lettering), [ADR 0380](../adr/0380-the-assistant-changes-how-words-look.md) (the assistant) and [ADR 0381](../adr/0381-lettering-is-measured-from-an-old-plan.md) (an old plan's lettering). What was measured on the surveyor's prints is in [PLAN_LETTERING.md](../survey/PLAN_LETTERING.md).

## What is built

| The brief asked for | What there is |
| --- | --- |
| The reference plans studied first | The surveyor's own prints, found on the owner's drive and measured letter by letter: faces, heights, lean, pen, spacing, places. Written down with no client detail |
| Everything changeable on the finished plan | Font, height, width, letter and line spacing, pen, lean, angle, capitals, ink, underline, line-up, place, wording. Words added, copied, deleted or left off the print |
| An editor on the sheet | Pick, drag, resize by a corner, widen by an end, turn by a handle, two taps to type. Several picked at once, a look copied to others, one step of undo for each change |
| Different lettering methods | Eight CAD stroke faces, the sheet's two fonts, an upright CAD style, a hand-drawn one, and the surveyor's own `.ttf`, kept with the plan |
| Profiles for a surveyor | 24 kinds of words, each with its own settings, saved by name with versions. Each surveyor chooses the one their new plans start with |
| Learned from an old plan | Where the words are comes from the AI. How they look is measured by code, shown beside the old plan's own words, tried on the sheet, then used or saved |
| The assistant edits the plan | The brief's sentences and their like, by fixed rules, at once and without AI. Anything else goes to the AI, held to the surveyor's own words |
| Content, look, place and geometry apart | The lettering has nowhere to put a figure, a code or a coordinate. Capitals never change on codes, points, lots or figures |
| The same in the editor, the PDF and every paper | One function draws the letters for the screen, the PDF and the SVG. A DXF names AutoCAD's font of the same shapes |
| Preferences for the account, changed for one plan | The surveyor's style starts each new plan, which keeps its own copy |

No migration and no new dependency. The stroke letters are the public Hershey fonts, with their acknowledgement kept beside the data.

## Verified

- **Tests:** the whole suite, 731 files and 7,435 tests, passed on the finished source. Types and lint are clean. After the last two fixes below, every survey and design test (2,976) passed again, with types and lint.
- **Nothing changed for a plan nobody has lettered:** 128 plans drawn by the old code and the new, none different.
- **A production build,** and all 18 journeys (62 steps) in a real browser against it. The new one letters a plan, resizes, turns and shrinks a piece by its handles, types in a piece where it stands, asks the assistant, and takes an old plan's lettering, with undo each time.
- **By hand in the browser:** words copied, deleted, left off the print and put back, each with undo; Dark; a phone's width at twice the text size, with no sideways scroll.
- **A font brought from the computer,** on the screen and in the PDF: the two pictures laid over each other, about one dot of ink in 650 was out of place.
- **The heaviest plan the limits allow** (930,705 letter parts) becomes a PDF in half a second.
- **The AI's answer forms** were accepted by Claude Sonnet 5.5 in the Claude Console, from a description in words. No picture was sent.
- **A fresh review** found 13 faults. All were real, and each was fixed with a test.

Looking at the pictures found two more faults, both fixed:

- **A long line in a brought font nearly vanished on the screen** at ordinary sizes. Chrome draws one long thin filled shape of many letters that way, so letters are now drawn a word at a time on the screen, in the SVG and in the PDF.
- **Print on the Sample gave the plan without the changes just made there, and said nothing.** It now says so.

## Not verified

- **On production,** on the surveyor's PC (Windows 7, Chrome 109), or on a real phone.
- **The AI finding the words on a picture of an old plan.** The measuring was tried on pictures made here and on the Sample's, where every right answer is known. None of the client's photographs was sent to any AI.
- **Saving a style to a workspace** by hand. It is held by tests through the server's own code. The demo can't save.
- **The DXF in AutoCAD.** The fonts are named as AutoCAD names them, and the file is checked by our own reader only.
- **A printed sheet measured with a ruler.**

## Next

- After the merge: letter a test plan on production, save it as a style, start a new plan with it, and take the lettering from one made-up old plan.
- The surveyor looks at "CAD plan" beside one of their own prints and says what they would change.
