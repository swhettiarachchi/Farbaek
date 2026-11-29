# Stage 314: a line's word read two ways

Stage 312 went live (build e4c9b36ece69). The owner's second real job was generated again on production as the surveyor would (test project 94845e5a). The decision is ADR 0318.

## The live walk

| | The printed plan | Production, after stage 312 |
| --- | --- | --- |
| Lot 6A | 1-2-4-5, 249.16 m² | 4-5-1-2, 249.16 m², and the independent check finds it drawn |
| North wall 2-4 | MW, double | MW, double |
| West side 8-1-2-11 | WF | 1-8 WF, 2-1 MW |
| East side 4-5 | WF | MW |
| Road's far side 10-9 | WF | MW |
| Corner 4, unreadable | | settled by its place, by all three reads |

The settled numbers:
- 4 couldn't be read, three reads;
- 5 couldn't be read, one read;
- 5 was read as 7, two reads;
- 9 was read as 5, two reads.

Each is said on the lines it's on.

**Found:** the word along each single line was read "once as MW and once as WF". On the sketch it's WF, written turned.

## What was done

- `src/core/survey/sketchintel/findings.ts`: the words written along lines reach the engine with the other way a read gave them.
- `src/core/survey/sketchintel/interpret.ts`: a line's word read two ways is settled by how the sketch draws walls, said on its card. Words written along a line's drawn-on end count.

## Verified

- `line-words.test.ts` (synthetic):
  - a single line takes the fence, and a double line the wall;
  - a word along a drawn-on end counts;
  - nothing changes without a clear double wall, for a word read one way, between two walls, or for a word along another line.
- Mutation checks: without the drawn-on end, or the one-wall rule, the tests fail.
- The live read of the second job, replayed locally (real data on D:, never committed), now draws every fence as WF and the wall as MW. The lot is 249.16 m², the audit raises no doubt, and the written area agrees.
- The first job's lots and houses are unchanged on every read.
- The full suite passes. `tsc` and `eslint` are clean.

## What a fresh review found, now fixed and tested

- A word read two ways near a shared corner relabelled the neighbouring line. A word now belongs only to the line it's nearest.
- A line whose own word is written clearly along it is never relabelled.
- Hatched, dashed and curved lines were treated as single. Only single and double lines are settled.
- The plan could keep the old word while the card gave the new one. A line still waiting takes the new word.
- A line the field codes drew under the word as read was drawn a second time. It isn't now.
- A wall word read with any doubt counted as clear. It doesn't now.
- A single line with a wall word written clearly, away from the double wall, showed walls aren't always double here. Then nothing is settled. The double wall's own outer stroke doesn't count.
- An unknown word on a double line passed the known-word test. It's judged as a word now.
- A closed line's closing leg is searched for its words.
- The card now says what was read along the line.

After the fixes, both real jobs give the same results as above, and the full suite passes.

## Next

- The double wall's outer stroke, drawn up to 11's tick, is read as a line of its own (11, a corner, 4). The plan then has a second wall line along the first.
- This surveyor's unlabelled post boxes are concrete posts, still asked one by one. The station and backsight marks are asked about too.
