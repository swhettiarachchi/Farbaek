# ADR 0378: A plan prints at any time, marked until it's finished, and the assistant answers for itself

- **Status:** accepted (stage 369, 2026-12-19)
- **Changes:** ADR 0370 (an open check refused the print), ADR 0372 and ADR 0374 (the assistant took an old plan's scan and nothing else).
- **Builds on:** ADR 0311 (survey files added to a drawn plan), ADR 0375 (the assistant explains in words).

## Context

The owner, working on a real plan (2026-12-19), sent two screenshots in six minutes:

- "why not assistant not proper work ? setup work correctly reply and how survey upload file to assistant". "hy" was answered "I couldn't tell what to change from that", and there was no button for a file in sight.
- "Also, the plan can't be downloaded or printed immediately; make it". Print refused because Farbaek's own check doubted one lot, and Save said Farbaek couldn't be reached.

What was behind them:

- **Their page was older than the server.** It had been open since before that morning's update. Its assistant didn't know the newer answer, and its Save called a server action whose name had changed with the build. Every deploy broke every open page in this way, with the surveyor's edits on it.
- **A greeting went to the model**, or, with the AI off, to nothing that could answer it.
- **A paperclip alone went unseen**, and it took an old plan only. Survey files went into a card further up the page.
- **Print waited for every check that blocks an export.** The reason was sound (a wrong plan on paper looks like a right one), but a surveyor checks a plan on paper, and that is when it's unfinished.

## Decision

**A plan with open checks prints at once, as a copy marked "Not finished".** The mark runs across every page under the drawing, with a red line above the frame that says how many checks are open and that the copy is not to be signed or given out ([`marked-copy.ts`](../../src/core/survey/sheet/marked-copy.ts)).

- The server decides. While a check is open, the export route makes a PDF only when the request asks for a marked copy (`unfinished=1`), and then every page carries the mark. With no check open the mark is never drawn, whatever is asked. There is no way to the clean sheet but settling the checks.
- The mark is in the page's own drawing and in the fingerprint of the kept file, so a marked copy and a clean one are never mistaken for each other.
- Only a sheet with nothing on it doesn't print.
- **DXF, SVG and GeoJSON still wait.** A mark on a drawing file is one layer that anybody can delete.
- **Approval still waits**, and nothing about the plan changes: no check is settled by printing. Every check that marks a print now holds approval too. Seven that were only about the sheet (text off its edge, a scale too large for the paper, words it can't print) didn't, so a plan could have been approved and then printed with "Not finished" across it. A version approved before this prints its marked copy without the approval line.
- A version whose saved settings can't be read is never printed, marked or not: it would be a plan that isn't there.
- A press lists what is open with the way to each. For a lot that only Farbaek's own check doubts, the surveyor's word that it's right is one press there, saved as a version, as on the lot's card.

**The plan is saved at an address that doesn't change** (`POST /app/survey/<project>/drawing`), with the same checks as the action it calls. A page left open across an update can still save. What can't be reached says so, and says the changes are still on the page.

**The assistant answers what is said to it, by tested rules and without a model** ([`help.ts`](../../src/core/survey/assistant/help.ts)): a hello, thanks, goodbye, "what can you do", how to give it a file, and "print it" or "download the PDF", which press the plan's own buttons. The rules take whole messages made of known words only. One word they don't know, and the message goes on to the plan's rules and the model. Words about what a file holds ("add the points from the sketch") or about one given before ("is the file uploaded") go on too, each with its test, so an instruction about the plan isn't swallowed.

**Any file can be given to the assistant.** "Add a file" is said in words under the message box, and a file can be dropped on the panel or pasted. Survey files are read on the device and counted against the plan's points. A photo or PDF is taken as an old plan until the surveyor says it's a field sketch or the deed. It's the same hook as "Add to this plan" ([`use-add-files.ts`](../../src/components/survey/use-add-files.ts)), so both places do one thing, and both read Excel workbooks now.

- **Nothing given is lost without a word.** A file given while an update runs waits for the next press, in a message of its own. A photo that couldn't be read stays in the list, to be sent again. Files past the twelfth are said to be left out.
- **The plan is held while files are being added to it.** The server works from the stored plan, and the editor starts again from the version that makes, so a change made in those minutes would have been lost. The sheet can be looked at, and says why it can't be changed.

**The newest reply stays in sight.** Once a conversation has begun, what the assistant brings up by itself waits in one line above the message box.

## What was turned down

- **Printing clean with a warning on the screen.** The paper leaves the room and the warning doesn't.
- **A setting to turn the mark off.** It would be turned off once and forgotten.
- **Letting the surveyor wave every check through.** A lot with no label or a boundary that crosses itself isn't a matter of opinion. Only Farbaek's own doubt is the surveyor's to overrule.
- **Keeping the action for this save, and keeping action names the same between builds.** The names change because each build makes a new random key, and one key kept for every build (`NEXT_SERVER_ACTIONS_ENCRYPTION_KEY`) would hold them still. That is worth doing for every other form in Farbaek, but it is a secret for the owner to put into the production build. It also isn't enough here: an action's answer carries the page as the new version draws it, which an old page can't always use. A save should need neither.
- **Sending greetings to the model.** It costs money and seconds, and fails when the AI is off.

## Consequences

- A marked copy is recorded as an export like any other, with `content: "unfinished"`, how many checks were open and their codes in its options. Its file name ends `-not-finished.pdf`.
- **A page opened before this change keeps its old Save.** The address helps from the next update on.
- Other server actions (importing, approving, confirming, and every form outside Survey Studio) still stop working on a page left open across an update, until the build's key is kept. Reloading the page puts them right.
- A browser opens a print window only while it handles a press, so "print it" said aloud is answered with the Print button.
