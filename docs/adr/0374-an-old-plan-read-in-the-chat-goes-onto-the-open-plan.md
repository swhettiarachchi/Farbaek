# ADR 0374: An old plan read in the chat goes onto the plan that is open

- **Status:** accepted (stage 366, 2026-12-19)
- **Builds on:** ADR 0365 to ADR 0367 (an old plan's figures read twice, how sure a read is, kept scans), ADR 0368 (its writing listed whole), ADR 0369 (the same plan made again, or a new survey), ADR 0371 and ADR 0372 (the assistant beside the sheet), ADR 0373 (a plan edited by hand).

## Context

The owner's brief of 2026-12-19, "Advanced AI Survey Assistant: Existing Plan Scanning, Intelligent Data Extraction & Direct Plan Integration". A surveyor makes a plan in Farbaek, is later handed an old plan of the same land on paper, adds a photo or scan of it in the chat beside the sheet, and says: "Read this old survey plan and incorporate all its relevant information into my current FARBAEK plan."

Until now an old plan was read on the Draft step, as a way to begin. A plan already drawn had no way to take one in: the surveyor went back a step, and what was read was either filled in where the plan was empty or left as a suggestion.

Two things must hold at once. The old plan has to be carried whole, with nothing left out unsaid. And the plan that is open is the surveyor's work: "Do not simply overwrite the existing plan with information from the uploaded document."

## Decision

### The plan that is open is the target, always

The scans go with the plan as it is on the screen at that moment, unsaved changes too. No project is made and no plan is begun. The read comes back to the conversation; what is put on is one change to the open plan, saved by the same save as every change.

### Read as ever, then set beside the open plan

- **One reader.** The four reads of the Draft step (the details, the writing line by line, the figures twice) and the code that checks them are the same (`readSurveyPhotos`, `joinRead`). The chat adds a route that says each part as it comes in, and can be stopped.
- **The old plan as this plan would carry it.** The read is put on a bare copy of the open plan: its land, points and roads, with every word taken off, and what earlier old plans said taken off too, so a second old plan is never given the first one's date or surveyor. What comes out is set beside the plan as it is (`merge.ts`). So a neighbour is matched to a side, a road to a road and a date to its place by the rules the Draft step has, and no model is asked what matches what.
- **Five answers.** Each piece of the old plan is: different on the two plans, not on your plan yet, needs a look, on your plan already, or not for this plan. Each says what the old plan prints, what the plan has, where that came from, the page and part of the paper, and why.

### What is ticked, and what waits

- New and clearly read: ticked, for one press.
- Different: the surveyor chooses, item by item. Until they do, the plan keeps its own words and its checks say the two differ.
- Not clear, handwritten or read with a mark in it: never ticked, and not caught by "tick all". It can be changed to what the paper says, or said to be checked on the paper.
- The old plan's own notes, number, dates and surveyor: carried as a new survey that cites it, or as the same plan made again, as the surveyor says (ADR 0369). Said differently on a second look, every word that changes with it is a row of the list, ticked and explained, so nothing of the title changes unsaid.
- Two old plans on one plan: the record keeps saying whose number, surveyor and lot it holds until the other plan's number is put on.
- Too long for its place on the plan: never ticked, with how much fits, since one such value would keep all the others from being saved.

### Measurements are compared, never carried

The old plan's bearings, distances, extents and coordinates are set beside the survey's, corner by corner where the corners match (`against-plan.ts`): which sides differ and by how much, which points are on one plan only, whether all the old bearings are turned by one angle or all its coordinates moved by one amount. A difference that matters holds approval (`OLD_PLAN_FIGURES_DIFFER`) until the surveyor says the survey's figures stand. No point moves, and no figure is typed over.

A lot's letter alone doesn't tie it to the old plan's: a land divided since has a lot 1 that is only a piece of the old lot 1. Its sides must fit, or its extent be within a tenth where there are no sides to go by. Otherwise it is set beside the whole land if that fits, or beside nothing, with why. The figures an earlier read copied, with what the surveyor checked on them, give way to another read's only on their tick.

### It can be taken back

- The change is made in one piece from the plan as it is at the press, so a failed read, a stopped one or a list too long to keep leaves the plan as it was.
- It is one step of undo. **Take back** removes just that import later, after other work and after a save, and leaves anything the surveyor has changed since, saying which. A value that goes back has the mark it had before, so a guess nobody had checked is a guess again.
- One of several imports can go, in any order, and the plan is then what it would be had that one never been made: the later ones are worked out again without it. The record of what a scan says goes with the last import that used that scan; while another one stands, the plan is still checked against that paper, and that is said. The scans left are counted anew, and every line keeps saying its own.
- The history says a version brought an old plan in, and says it when one was taken back. Letting a scan's record go is something nothing else in a save may do (ADR 0368): the plan names the scan and when, the save lets go of that scan's lines and no others, and the checks say so.

### What is said afterwards

The report (`import-report.ts`) is counted from the plan each time it is shown, not from what was pressed: not on the plan, different, waiting to be confirmed, measurements to look at, brought over, there already, left off on purpose. It is in the conversation and in the project's printed report. It never says "verified".

### Requests in the surveyor's words

`ask.ts` reads them by tested rules: bring it over, compare, put on what was confirmed, look it all over again, and which part. They choose what is done and what is shown first, and never a value. With a scan attached every sentence is about that scan, and all of it is read whatever was asked. A question is answered before anything is offered. "Everything except the dates" leaves the dates out, and any other "don't" or "not" opens the list with nothing put on: a request is never done the other way round. A sentence with a figure, or a word the rules don't know, goes to the assistant as before.

### Trying it without a scan

The Sample has a made-up old plan to try. A person's own scans are refused there, since nothing is sent anywhere from the Sample.

## Why not the obvious alternatives

- **Ask a model to merge the two plans.** It would be one answer with no reason a surveyor could check, and it could drop a line without saying so.
- **Fill in what is empty and stop there.** That is what the Draft step does. It says nothing about the lines that differ, which are the ones that matter.
- **Put it on at once and let the surveyor undo.** A plan is evidence. Words from another paper go on it when the surveyor has seen them.
- **Move the survey to fit the old plan's figures.** The survey is the newer measurement. Which one is right is the surveyor's to say.
- **Keep every read in the database until it is used.** The read and the choices made on it are kept in the surveyor's own browser (`kept-import.ts`), as they change. What was put on is in the plan, with its source; the scan is kept only when the surveyor ticks it (ADR 0367).

## Consequences

- **A new kind of thing on an old plan** needs its place in `merge.ts` with a case in `merge.test.ts`, and its line in the report.
- **A new way of asking** goes in `ask.ts`, with phrases that must match and phrases that must not.
- **A change of plan while a read is out** is safe: the list is worked out again from the plan as it is.
- **The read in hand is kept on that device for a week,** for that person, and goes when they sign out. On another device the scans are read again, which counts as a read.
- **Costs are the Draft step's:** one metered read, four a minute and twenty a day for each person on Farbaek's key.
- **No migration.** Keeping the scans needs v113, as before; without it the read works and says the scans weren't kept.
