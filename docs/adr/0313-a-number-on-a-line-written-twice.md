# ADR 0313: A number on a line, written twice, that alone makes the line cross others

- **Status:** accepted (stage 308, 2026-11-28)
- **Changes:** ADR 0254 (lines crossing where no number is: asked, never corrected) for one narrow case; ADR 0255 (numbers written where another point would be).

## Context

The live walk of stage 306 read the owner's real job a third time. The reader drew the boundary's jog as 18-10-20. "10" is written twice on that sketch:
- once at point 10's own place, inside the land;
- once beside 20, on the jog.

Taken at point 10, the line cut across three walls of the house where no number is. The plan asked about each crossing, but the room search then couldn't close the house round its label, and the house came out as a 24.64 m² outline through its numbered corners instead of the 80 m² room.

Two attempts in the room search failed:
- setting aside the leg that crosses most;
- relaxing the rule against a room a left-out leg runs through.

The misread leg runs through the room itself. The mistake is in the reading, so it is put right there.

## Decision

- A number in the middle of a line is read as its copy, and the line drawn straight from the number before it to the number after, when all of these hold:
  - it is written twice on the sketch, once at its own point's place and once beside its neighbour on the line (the placement fit already finds this: `alsoAtOwn`, ADR 0255);
  - taken at its own point, it alone makes the line cross another line where no number is;
  - the line straight past it crosses nothing.
- **Said, not hidden:**
  - The line's card names the number, where it's written twice, the lines it would have crossed, and that the line is drawn straight past it.
  - The line waits for the surveyor, at "check" level and never settled by reads agreeing.
- **Never done for:** a line's first or last number, a closed, curved or dashed line, a copy on another photo, or a number written once. Those crossings are asked about as before.
- **When the sketch already draws that straight line, of the same kind,** the two are one line read twice: joined, with both readings' evidence. Of another kind, the reading is left as read.
- **The lines it would have crossed wait for the surveyor and say why,** since the misread may be theirs. The lot's card names the line when the lot is built from it. The line's own questions move with it.

## Consequences

- **On the owner's real job,** the third read now gives the house as the room its walls close round: 81.98 m² against 81.71 m² printed, with no join to press. The first two reads are unchanged: 79.82 m² once joined.
- **Synthetic tests** hold both sides: the copy read when written twice, and the crossing asked about when written once.
- **This is a correction Farbaek makes by itself on what it reads,** like ADR 0260's plain corrections. It's narrow (all three conditions), said on the line's card, and the line waits for confirmation.
