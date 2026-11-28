# ADR 0312: Bring back an earlier version in one press

- **Status:** accepted (stage 307, 2026-11-28)
- **Changes:** ADR 0198 (append-only versions) gains a way back; ADR 0311 (adding to a plan) gains its undo.

## Context

The platform brief asks for project history and undo. Versions were already append-only, kept with their notes, and the History step compared any version with the latest in words. But there was no way to go back to one: undoing an update from "Add to this plan", a new sketch read or a run of edits meant redoing it all by hand.

The live walk of stage 306 also showed that a first visit's sketch, whose other points come on a second day, was said to be possibly "another job's sketch", with no word that its points may simply be still to come.

## Decision

- **Bring back version N:**
  - **Where:** each earlier version on the History step has it, asked first with the confirm-before-acting pattern (ADR 0181).
  - **What it does:**
    - The earlier version's document is saved as the newest, as it was, on the version the surveyor saw.
    - Nothing is deleted: every version stays, so the one brought back from can be brought back too.
    - Points never change between versions. Those imported since stay in the project; the plan as it was simply doesn't draw them.
  - **Refused:** a version that can't be read, one not in the history, the latest itself, a press from an older page, and a read-only workspace or the Sample.
- **Undo this update:**
  - The summary after "Add to this plan" offers it beside "See what changed".
  - It is the same action, bringing back the version before the update.
- **The other-job card** now says first that the sketch's points may still be to come, to be added with "Add to this plan", after which the card goes by itself. The read's own message says the same.

## Consequences

- A surveyor can try an update, a new sketch read or a run of corrections, and undo it as a whole in two presses.
- A version brought back from before a sketch was read again keeps that earlier read's record. That read's photos may no longer be kept, since a new read replaces them; the plan then shows its readings without the photos.
