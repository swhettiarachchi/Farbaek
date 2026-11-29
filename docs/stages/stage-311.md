# Stage 311: North, East, South and West from the drawing

Stage 310 went live and the owner asked for the boundaries next. The decision is ADR 0315.

## What was done

- `src/core/survey/autosurvey/boundaries.ts` (new):
  - `sideOf`: which way a side faces, from its outward normal;
  - `drawnBoundaries`: what adjoins each side of a one-lot plan. That is a road along it, a neighbour the Lots step places beside it, or a name written on the sketch outside it, read without doubt and placed by the photo's fit;
  - `withDrawnBoundaries`: fills only empty fields, each marked as drawn for the surveyor;
  - `boundaryDoubt`: the card's words, with what each part rests on.
- `src/core/survey/exceptions.ts`: a filled side gets its own card on the "Needs you" list.
- `src/app/app/survey/ai-actions.ts`, `src/app/app/survey/actions.ts`: the fill runs after Generate Plan's second reading, after drawing from the points, and after Add to this plan.
- `src/core/survey/sketchintel/findings.ts`, `interpret.ts`: a code on the plan's list is never a road's name. A road read only as a code is drawn without a name when one far side is drawn across from the lot.

## Verified

- `boundaries.test.ts`:
  - sides facing each way, for rings going either way;
  - a road along a side, named or as "Road";
  - neighbours from the Lots step;
  - a sketch name outside a side. One read with doubt, or one written inside the lot, is never used;
  - a typed field is kept;
  - nothing for two lots;
  - the card's words.
- `road-code.test.ts`:
  - "MW" read as a road is drawn without a name;
  - a road's name written beside it wins;
  - nothing is drawn when "MW" is read with doubt, or when no road was read.
- On the owner's real job, run locally through the same steps as Generate Plan (data kept on D:, never committed):
  - two reads fill "North by" as "Road", from the road along 21 to 22. The printed plan's "North by" ends with the road;
  - the third read draws no road, so nothing is filled;
  - the lot stays 132.70 m² on all three.
- The full suite passes. `tsc` and `eslint` are clean.

## What a fresh review found, now fixed and tested

- A road drawn without a name said "A gate is written in the lot's side" when no gate was written, and didn't ask for the name. It now says the code it rests on and asks.
- "MW" given as the road's area still named the road. Area labels that are codes are now treated like readings.
- Any code read as a road drew one, "LF" included. Only a code that could also be short for a road ("MW", Mawatha) does.
- A field Farbaek filled was never worked out again: a "Road" stayed after the road was taken off, and a field the surveyor cleared would have been filled again. Now Farbaek's own waiting fill is worked out again on every draw, and cleared when the drawing no longer shows it. A field the surveyor typed, cleared or confirmed is never touched. Between draws, its card says when the drawing no longer shows it.
- A name written across the road was taken as the side's neighbour. A name beside a side the road runs along is now left out.
- Smaller fixes:
  - names are never cut at 200 characters, only left out whole;
  - names come in order round the land;
  - a repeated corner no longer faces south;
  - the Plan step says "From the drawing" instead of "From the field data".

## Next

- Walk it live as a surveyor once merged: generate the real job again and read the four fields and their cards.
- Stage 312: Topcon, Nikon and Carlson RW5 raw files.
