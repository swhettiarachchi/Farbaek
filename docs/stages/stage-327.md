# Stage 327: the codes a practising surveyor's own legends use

The owner sent seven Reference legends from his father's printed plans, and asked that Farbaek understand every abbreviation surveyors use, never assume one, ask the surveyor what isn't known, and research the rest properly. The decision is ADR 0330.

## What the legends say

- **21 codes in all:**
  - lines: U, MW, RW, B, BFDn, WF, WLF, LF, MDn, EDn;
  - marks: CP, EP, TP, IP, IR, St, OSt, M;
  - outlines: P, T, Br.
- **17 were already in the common list,** from an earlier study of six practising plans.
- **Four were missing:** WLF Wire Live Fence, IP Iron Pipe, IR Iron Stake, Br Bath Room.

## Research

The Survey Department's regulations, read 2026-11-30: chapters III, XI, XII and XXI, and chapter XXII with annexes 3 and 10. Also a Land Reform Commission circular and levelling course notes. Recorded as register rows D7 and D8 in STANDARDS_RESEARCH.md, and in the skill's abbreviations reference:

- **The legend list (annex 10)** gives a Sinhala form for every code, and about 45 land-use codes printed under a lot.
- **The same letters mean different things across sources:** TP, IR, MW, CP, T, P, BS and RL.
- **Short forms no source settles:** CTP, Hb, CL, OCP, GS, LMM. These are for the surveyor. (Res. for a reservation is on practising plans, as in "Res. for Drain" on the second job's print.)

## What was done

- **`src/core/survey/codes.ts`:** the four codes join the common list with the surveyor's meanings and kinds. A plan given the list just before stays on the common list, unchecked. The Department's list keeps IR as an iron rod.
- **Corrected:** stage 325's notes and a code comment said the box labelled BS beside corner 2 on the second job's sketch was the backsight's. BS is also a boundary stone, so what it means there is now the surveyor's to say.
- **The Survey Studio skill** (local) has a new reference, `abbreviations.md`: every code with its meaning, kind, source and status, the conflicts, and the questions only the surveyor can settle.

## Verified

- **`src/core/survey/common-codes.test.ts` (4 new tests):**
  - every code of the seven legends, with its meaning and kind;
  - WLF read as a fence along a line, Br as a building part inside an area;
  - the Department's IR stays an iron rod;
  - a plan given the list just before is still unchecked, and a changed list isn't.
- **Both real jobs replay unchanged.**
- **Checks:** `tsc` is clean; the survey tests pass (1,333).

## For the surveyor

- **IR:** is your iron stake the same mark as the Department's iron rod?
- **BS:** on the second job's sketch, the box labelled BS beside corner 2: a boundary stone, or the backsight?
- **How each line is drawn on your plans:** U, B, BFDn, WLF, LF, MDn and EDn, solid, dashed or ticked.
- **Short forms the sources don't settle:** any you use from CTP, Hb, CL, OCP, GS, LMM, and what each means.
