# Stage 366: an old plan read in the chat, onto the plan that is open

The owner (2026-12-19), "Advanced AI Survey Assistant: Existing Plan Scanning, Intelligent Data Extraction & Direct Plan Integration": a surveyor with a plan already made in Farbaek uploads an old plan of the land in the assistant's chat and asks for it to be put on the plan that is open. "Do not stop at UI mockups, recommendations, or demonstrations. Build, integrate, and test the actual end-to-end workflow."

The decision is [ADR 0374](../adr/0374-an-old-plan-read-in-the-chat-goes-onto-the-open-plan.md), and how it works is in [ASSISTANT.md](../survey/ASSISTANT.md). This stage is on top of stages 364 and 365 and is merged after them.

## What is built

| The brief asked for | What there is |
| --- | --- |
| Upload in the chat, onto the open plan | Photos, scans and PDFs by the paperclip, a drop or a paste. They go with the plan as it is on the screen; no new plan or project is made |
| Read everything | The Draft step's four reads: the details, the writing line by line, the figures twice. Each part ticks in as it comes, and Stop ends it |
| A merge, not an overwrite | Every piece is one of five: new, the same, different, not clear, not for this plan. A difference is the surveyor's choice, one by one |
| Ask which version on a conflict | Keep mine, or use the old plan's, with where each came from |
| Requests that act | "Add the original title", "Check whether all the old point numbers are included", "Show me which information has not been transferred" and the brief's others, by tested rules with no AI |
| Preview and review | The sheet with the ticked things on it and marked, the two plans side by side, the words changed before they go on, the place on the scan |
| Real, editable items | What goes on is the plan's own labels, title, notes, codes and roads, edited like any other |
| Where each thing came from | The scan, page, part of the page, the words as printed, how sure the read is, and whether the surveyor checked it |
| Versions | One step of undo, a version in the history, and Take back for one import alone, later |
| A last check | A report counted from the plan: missing, different, waiting, brought over. In the chat and the printed report. It never says "verified" |
| Measurements | Compared side by side with the survey and never carried. A difference holds approval until the surveyor says the survey's figures stand |

### General questions, added after the assistant was tried on the live site

Asked "explane me simple what is bearing and who use it", the live assistant said "I couldn't tell what to change from that." It had no way to explain anything: every reply had to be a change or an answer from the plan. It now explains in words, in a card that says they are the AI's and not read from the plan, with each sentence checked by code. "What is WF" is answered from the plan's own list of codes, without AI. When one half of a request can't be done, the other half is still answered and the first says why ([ADR 0375](../adr/0375-the-assistant-explains-in-words.md)).

## Verified

- **The whole test suite:** 7,135 tests pass and 20 are skipped (711 files, 2026-12-19). In the last whole run 7,134 passed and one new test failed on a wrong example of its own; it was corrected and the assistant's 329 tests were run again, all passing. Type check and lint are clean over the whole repository.
- **Imports at random:** series of two to four imports from three made-up reads, with the surveyor's own edits between them, taken back in a random order. The plan is always exactly what it was with those edits, and can be saved at every step. 60 series run with the tests; 3,000 were run once.
- **The twelve situations in the brief** through the real route, the merge, the save, the report and the PDF, with a labelled fake model in place of the AI (`old-plan-chat.test.ts`), with a failed read, a stopped one and refused files.
- **In a browser, on the Sample** (1440 by 900, 820 and 375 wide): the made-up old plan read, ticked, put on, asked about and taken back; the two plans side by side; a "don't" that puts nothing on; one part put on alone.
- **The upload itself in a browser,** with a stand-in answer in place of the model: a wrong kind of file, the same scan twice, a stop, a failed read, a lost connection and scans too large together. Each says what happened and leaves the plan alone.
- **The Survey journey** on the local demo, with a step for the old plan: 10 steps, all passed.
- **A second reader went through the code** and found 15 faults, all fixed with a test each: among them a second old plan given the first one's surveyor, a first import that couldn't be taken back without the second one's record, checked figures lost to a new read, and "don't import the dates" importing them. Its own failing cases were run again afterwards. Two more were found after that: a value too long for its place stopped the whole import from being saved, and three or more imports taken back out of order could leave part of a scan's record behind.
- **General questions with the real AI** (Claude Haiku 5.5, the app's own instructions and form, 2026-12-19, on the Sample's plan): twelve questions and instructions, misspelt ones, two at once, and ones that must still change or read the plan. Those came back as the right operation with the surveyor's own words. Four were asked again after their faults were put right, and came back right: a sentence about the Survey Department nobody asked for, a bearing described in another notation, the extent said to be typed in, and a code the AI said it didn't know. About $0.001 a question.
- **In a browser, on the Sample** (1366 by 900 and 375 wide): the explanation's card with those replies filled in by hand, since the AI is off there; "what is MW" answered from the plan's list; a request whose other half can't be done.

## Not verified

- **With a real old plan and the real model.** The reader is the one the Draft step uses, and no real scan has been through this path. How well it reads a faded plan or handwriting is not known.
- **On production,** and on the surveyor's PC (Windows 7, Chrome 109).
- **Keeping the scans with the project.** That needs schema v113, which the owner applies. Until then the read works and says the scans weren't kept.

## Next

- After #425 and #426 are merged and this one is live: one real old plan read on a test project, compared by eye with the paper.
