# ADR 0364: Chat hands survey data to Survey Studio, and never draws a plan itself

- **Status:** accepted (stage 359, 2026-12-17)
- **Builds on:** ADR 0218 (an answer hands its request to a space), ADR 0222 and ADR 0223 (what Chat can and can't do), ADR 0258 (files chosen on the start screen), ADR 0357 (journeys checked end to end).

## Context

The owner's brief asks that "Generate a survey plan from this data", said to Farbaek AI, makes the plan. Two rules decide how:

- a survey plan's figures come from tested code, never from a model (the survey skill's first rule), and nothing may be invented or put right silently;
- a plan is a draft until a surveyor checks it, so nothing should be made before they have seen what was read.

Chat already offers a place under an answer when the request belongs there (Images, Video, Build). A survey plan belongs in Survey Studio.

## Decision

- **A chip under the answer, "Make the survey plan",** when the person's own message asks about a land survey's plan (`suggestHandOffs`, tested rules, no model). The words that offer it mean a land survey and nothing else: "survey plan", "land survey", "cadastral", "closed traverse", "bearings and distances", "easting", "northing" and their Sinhala forms. "Survey" alone (a questionnaire), "plan" alone and "traverse" alone (a list, a tree) never do.
- **What it carries is the data, not the words** (`src/core/survey/from-chat.ts`), from the newest of the person's own messages that has any:
  - the rows they typed or pasted: a table of points or a field book's `start` and `leg` lines, from its first row to its last, with every line between them carried as typed (a remark, a point named in two words, a row with a figure missing), so no row is left behind because of the line before it. A fenced block comes first, then the table with the most rows; the words around it are left behind, and rows in another part of the message are counted and said on the start screen;
  - the text files they attached to that message (CSV, TXT, XML, JSON), read back from Farbaek as that person.
  - Never anything from an answer: a model's words are not survey data.
- **The rows are carried exactly as typed.** A row with a figure the reader won't take (letters in a number, a coordinate left out) is still carried, and the reader names its line. Nothing is dropped, filled in or put right on the way.
- **It waits in the tab's own storage (`sessionStorage`), never in an address,** marked with the person it is for, for ten minutes at most, six files, 2 MiB a file (what a survey reader takes) and 3 MiB in all. What an earlier press left is removed first, also when the new one can't be kept. The start screen takes it once, removes it, checks its shape again, shows it only to the person it was left for, and reads each file with the same readers an upload gets.
- **What couldn't be brought is said, never dropped:** a file too large, one that didn't come back in ten seconds, a seventh file, rows in another part of the message, or nothing at all ("Farbaek found no rows of survey data and no file it could bring from your chat…"). The sentences are `handOffWords`, with their tests.
- **Files the surveyor chose on the start screen before stay.** The carried files are listed ahead of them, the screen says both are there, and a line says so when more arrived than the screen holds. The line about Chat is counted from the files on the screen, so it goes when they are removed.
- **The chip can't be pressed twice:** it is busy while the message's files are read back, and lets go by itself if the page never opens.
- **The start screen says where the data came from and makes nothing:** "This is the survey data from your chat, as you gave it. Check what Farbaek read below… Nothing is made until you do." The surveyor confirms the coordinate system, sees every problem, and presses Generate Plan.
- **The model is told its part** (one sentence in the system prompt): it doesn't draw a survey plan, work out or adjust its figures, or fill in a missing measurement; it points to Survey Studio. It may still explain surveying.
- **A journey holds the join** (`survey-data-in` in `pnpm qa:journeys`): data left by Chat arrives as a read file, storage is emptied, nothing is generated.

## Consequences

- **"Generate a survey plan from this data" works from Chat in two presses,** and every figure on the plan still comes from the tested engines with the surveyor's check in between.
- **Chat can't make a plan by itself, by design.** A person who wants one press goes to Survey Studio's start screen.
- **A workbook can't be attached in Chat** (ADR 0361), and a photo of a sketch isn't carried: both are added on the start screen.
- **The offer is by words, so it can miss** a request put in words the list doesn't have. It reads the end of a long message as well as its start (rows are often pasted first and the request typed under them), and the Sinhala phrases in any of their endings. The menu's Survey entry is always there, and a new phrase goes into the list with its must-match and must-not-match cases.
- **No migration, no new route and no new permission.**
