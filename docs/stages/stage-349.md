# Stage 349: the check reads each line's code the right way up

Stage 348 rejected a handwriting model (ADR 0350). Its test showed the trouble with "WF" and "MW" is which way up they're read: "MW" reads the same upside down, and an upside-down "WF" looks like it. This stage gives the check each code turned along its line, both ways up, and lets the check's reading settle a word the reads weren't sure of. The decision is ADR 0351.

## What was done

- **Strips turned along the line** (`close-ups.ts` in core and on the server):
  - each writing along a wall, fence or drain is cut as two strips, turned along its line and the other way up;
  - up to two writing places a line, the second only where the writing is the line's own;
  - a corner or a mark sharing the place keeps its square crop.
- **The check is asked which way up** (`sketch-checker.ts`, `openai-sketch-checker.ts`, `verify.ts`):
  - each strip names its item and which way it's turned;
  - the check answers, for each pair, the strip where the writing stands the right way up and what it says;
  - Farbaek keeps those on the item as `uprights`, one a place, from that item's own strips only.
- **A word the reads weren't sure of** (`check-words.ts`, `interpret.ts`, `findings.ts`): it takes the check's code when every place reads the same code the right way up, the line waits for the surveyor, a second check doesn't disagree, and the lots stay the same.
  - It's recorded (`sketch.checkedWords`), drawn, said on the line's card, and still waits for confirmation.
  - Otherwise the check's doubt card asks, and now says when the word was read the right way up.
- **Reading says** how many lines took the check's word.

## Verified

- **`stage349.test.ts` (21 tests):**
  - the turn for level, upright and slanted lines, both ways drawn;
  - places with their key and turn, two places a line, a corner's writing counted for neither line, a corner sharing a crop;
  - strips cut from a photo drawn with a line at 90, 35 and -60 degrees, the line running straight across the middle of both strips; white paper past the photo's edge;
  - the message to both checks, the prompt, and OpenAI's schema;
  - `uprights` taken only from the item's own pairs, a pair answered two ways saying neither;
  - the rule's every condition: sure words, two words, a place it couldn't tell, codes off the list, a second check that disagrees, a confirmed line, a verdict on other numbers, no check, older records.
- **Stage 340's test** updated for the places' new key and turn.
- **Replay on plan 2936** (D:, never committed): the production run where every read gave the west side MW, with a check reading each writing as it's written. The west side comes out WF, as printed. The south side (WF and MW at two places) stays MW and is asked, and the lot 1-5-4-2 is unchanged.
- Survey, server, AI, app and design tests (190 files), `tsc` with 4 GB, and `eslint` on every changed file.

## After review

A fresh review found three faults and four smaller ones, each fixed and tested:

- **A line could get strips of a neighbour's writing:** the first place was the nearest writing, whoever's. Only a line's own writing is turned for it now; the rest is looked at square.
- **The rule could see fewer places than a line has,** when the limits cut one or another line's place took it. Then one writing could speak for a side carrying two words. Such a line now gets none turned.
- **A line with no writing of its own read counted as one the reads weren't sure of.** Now its own writing must have been read with a doubt or two ways.
- **Smaller:**
  - a pair answered two ways says neither;
  - a building's code never goes on a line;
  - the doubt card says "the right way up" only of the word it quotes;
  - the plan must keep every item, not only its lots;
  - the two-ways rules use the settled word;
  - the photo's number is part of a pair;
  - the prompt says writing "usually" stands upright in one of a pair;
  - the version's note says what was settled.

The plan 2936 replay gives the same result after the fixes.

## Next

- **After the merge:** read live-19 on production, and see what the check reads on the west side, in which strip, and what the plan draws.
