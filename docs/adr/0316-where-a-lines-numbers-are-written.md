# ADR 0316: A line's numbers are settled by where they're written

- **Status:** accepted (stage 312, 2026-11-29)
- **Changes:** ADR 0249 (the sketch's drawing), ADR 0255 (where each number is written), ADR 0260 and ADR 0265 (reads merged), ADR 0204 (the code library).

## Context

The owner gave a second real job: the SDR, the field sketch, and the printed plan their father drew from them. Generated on production (test project 9db0a1af), Farbaek drew the lot 9-10-6-1, 176.48 m². The surveyor's lot is 1-2-4-5, 249.16 m². Three things went wrong, and none of them was the coordinates:

- **Turned numbers read both ways.** The surveyor writes the numbers turned along the lines, and a turned 6 and 9 look alike.
  - The 9 on the road's far side was read "once as 6 and once as 9".
  - The 6 at the lot's corner was read "once as 9 and once as 6".
  - The lines took whichever number one read gave, so two lines ran to the wrong ends.
  - The placement fit saw both misreads. But the rule that never corrects a number into one written elsewhere held each correction back, because each wrong number was the other's correct one.
- **A corner's number wasn't readable.** Corner 4 (an arrow and a post box) was listed as unreadable. A line names its numbers only by what they say, so the north wall and the east fence couldn't reach the corner, and the lot couldn't close there.
- **"WF" wasn't on the common list,** though the surveyor's own Reference has it. Every wire fence on the sketch became a line of unknown kind.

A line's numbers carried no place on the photo. So when the same digit was read at two places, nothing could tell which one a line meant.

## Decision

- **The reader gives each line's places:** where each number it lists along a line is written on the photo, in the same units as a reading's place. Where a line ends at or passes a numbered mark whose number it can't read, it writes ? there with its place, and never guesses a number.
- **Each read is settled by place before the reads are merged,** against the fit of the numbers it reads clearly (ADR 0255). This is tested code, never a model:
  - **A ?** becomes the surveyed point the fit puts there. That point must be within 150 photo units and at least twice as near as any other point. Its own number must not be written clearly at another place.
  - **A number on a line read with doubt, written where another point belongs,** becomes that point. Its own point must be more than 150 units away, and three times farther than the point taken. The point taken must be at most 300 units away, because a sketch is often squeezed away from the land, and at least twice as near as any other. A point reading read with doubt is settled the same way.
  - **Never chosen this way:**
    - a point whose number is written clearly at its own place somewhere else;
    - two points at one mark (an electric post beside a corner);
    - a number the line already passes;
    - a number on a line the reader was sure of.
- **After the merge, a number two reads gave differently at one place** (the merge's "read once as 6 and once as 9") becomes the one whose point the fit puts there, when it clearly does. Two different numbers written side by side were never one reading, so they're both kept.
- **What can't be settled stays as read.** A ? left over splits its line there. Each piece runs on at that end, and a closed outline opens at it.
- **What Farbaek settled is kept in the sketch record** (`settled`): the photo, the place, the number as read, the point it is, how, and how many reads. A number settled on a line also keeps the numbers beside it there. Only a line drawn between them says it was settled and asks the surveyor to look, so it is never confirmed with the quiet lines in one press. A point reading settled this way says so in its own doubt.
- **No position comes from the photo.** The places only say which surveyed point a number is.
- **The common list has the wire fence (WF), drawn dashed.** A plan given the list before it is still on the common list. Its legend keeps saying the codes are unchecked, and it's never carried as a list the surveyor checked.

## Consequences

The production read of the second job was replayed locally, given the places a reader asked for them would give (taken from the photo by eye). It now draws the surveyor's lot, 1-5-4-2, 249.16 m², with:

- the west fence 11-2-1-8;
- the north wall 2-4, to the corner that couldn't be read;
- the east fence 4-5;
- the road's far side 10-9.

Six lines say what was settled on them. The real check is the next live read, once this is deployed.

Still open on this job (later stages):
- unlabelled post boxes, which this surveyor draws for concrete posts, are each asked about;
- the station and backsight marks are asked about as unknown symbols;
- the west fence's word was read as both MW and WF;
- the road and its neighbours come from the earlier plan, not the sketch;
- the printed 10 perches is the deed's extent, 3.8 m² more than the surveyed lot.
