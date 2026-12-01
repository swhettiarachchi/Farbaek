# ADR 0351: The check reads each line's code the right way up

- **Status:** accepted (stage 349, 2026-12-01)
- **Builds on:** ADR 0350 (no handwriting model), ADR 0343 (close-ups for the check), ADR 0342 (what the check reads along a line), ADR 0324 and ADR 0328 (a word read two ways, two words on one side).

## Context

Codes are written along their lines on a field sketch, often on their side or upside down. "MW" (masonry wall) reads the same either way up, and an upside-down "WF" (wire fence) looks much like it. Stage 348's test (ADR 0350) showed it plainly: turned along its line, the right way up, plan 2936's west "WF" is clear to the eye, while every Claude read of one production run gave it "MW", with a doubt.

What was there:

- **The check's close-ups** (stage 340) were cut square to the photo, so a code along an upright line reached the check on its side.
- **The check's reading of a line's writing** (`written`, stage 339) could only raise a doubt card. A word the reads gave two ways was settled only by how the sketch draws its walls.

## Decision

- **Each writing along a wall, fence or drain gets a pair of strips**, cut from the same photo, turned so its line runs across: one turned along it, the other the same the other way up.
  - A line gets up to two writing places. A side can carry two words: plan 2936's south side has WF along its middle and MW near its end.
  - Only the line's own writing is turned for it: nearer it than any other wall, fence or drain. A word at a shared corner, or a neighbour's nearer word, is looked at square, as before. So is the middle of a line where no writing was read.
  - A line whose every writing place can't be sent (one cut by the limits, or merged into another line's place) gets none turned: the check's readings must speak for every place it's written.
  - A corner or a mark sharing the place keeps its square crop too.
  - The strips cost about what the square did. Nothing new leaves the server: the same photos, for the same check the surveyor agreed to.
- **The check answers for each pair** (`writings`): which strip shows the writing the right way up, and what it says there, letter by letter.
  - The prompt says how to tell: an F's arms point right when it's upright. MW looks alike both ways up, so WF is read only where the F stands upright.
  - Farbaek keeps those readings on the item as `uprights`, one for each place, only from strips of that item's own line. A pair answered two ways says neither.
- **A word the reads weren't sure of takes the check's code** when all of these hold:
  - every place along the line was read the right way up as the same one of the plan's line codes (never a building's), and it isn't the plan's code;
  - the line was drawn from the sketch, waits for the surveyor, and is a wall, fence or drain;
  - the reads weren't sure of its word: its own writing was read with a doubt or two ways and never clearly as it, or Farbaek settled it another way. A line with no writing of its own read isn't one the reads doubted;
  - a second check, where one ran, read no other code the right way up;
  - the plan keeps every line, house, road and lot it had, the lots with the same corners: only the word on a line changes.
- **When they all hold:**
  - Farbaek's record keeps it (`sketch.checkedWords`), and interpretation draws the line with the check's word before the style rules;
  - the line's own card says why, and the line waits for the surveyor's confirmation, as every line from a sketch does;
  - only the code and layer of the line already on the plan change. Nothing is added or moved, and no lot changes.
- **Otherwise it stays a doubt,** asked on the check's card. That card now says when the check read the word the right way up, and only when that's the word it quotes.
- **A new read starts afresh.** "Check against the sketch again" still only doubts.

## Consequences

- **The 2936 fault is fixed in replay.** Replayed on plan 2936's production run where every read gave the west side MW, with a check reading each writing as it's written, the west side comes out WF, as printed. The south side, written WF and MW at two places, stays MW and is asked. The lot is unchanged.
- **How well the check reads turned strips is the model's,** and is seen only on production. The rule acts only when every writing along the line agrees and the reads were unsure.
- **No new dependency, no migration.** The check's answer has one new list, and older checks have none.
