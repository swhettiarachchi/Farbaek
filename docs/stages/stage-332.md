# Stage 332: clitches, the ownership marks across a boundary

The owner sent a photo of the father's print of plan 2936, with two half clitches ringed, and his rules for them. The father is a practising licensed surveyor. The decision is ADR 0335.

## The rules, as given

- **A half clitch** says the boundary belongs to the land on the side its half is drawn on.
- **A full clitch** says it belongs to both lands together.
- **A building in a lot, and a well (lida),** take a full clitch.
- **The surveyor decides:** never guessed, never reversed, never turned from half to full by itself, and anything uncertain is asked.

## Found on the way

- Stage 261 drew an S beside every wall's code whenever walls were lettered small.
- That S is a full clitch, so the plan said every wall was shared, and nobody had decided it.
- It isn't drawn by itself any more. A plan that letters walls small is told so once, and asked to add each wall's clitch.

## What was done

- **`src/core/survey/clitch.ts`:**
  - the clitch in the document;
  - the line it stands on, by its two surveyed points;
  - whose land each side is;
  - what it says, and its stroke.
- **`src/core/survey/sheet/clitches.ts`:** drawn on both layouts and in the PDF. **`export/dxf.ts`:** in the DXF.
- **`src/core/survey/clitch-checks.ts`:**
  - a clitch that can't be drawn stops export and approval;
  - a half on a building is a warning;
  - two that disagree on one line hold the approval;
  - walls lettered small without a clitch get one note.
- **`compare.ts`:** each clitch added, taken out, given another owner or drawn differently.
- **`src/components/survey/clitch-editor.tsx`:**
  - "Add a clitch" on the Selected tab, on a line or a well;
  - choosing a clitch on the sheet opens it: half or full, whose side, where along the line, its hooks turned, its size, Remove.
  - Kind and side are pressed, never chosen for the surveyor.
- **`sheet/draw.ts`:** the automatic S removed. The setting is now called "Walls' codes lettered small".

## Verified

- `sheet/stage332.test.ts`, 17 synthetic cases (listed in ADR 0335).
- `stage261.test.ts`: no S is drawn by itself.
- `learning.test.ts`: the setting's new words.
- Survey, server survey and design tests pass (1,677). `tsc` and `eslint` are clean.

## What a fresh review found

Seven faults, each fixed and tested (7 more cases in `stage332.test.ts`, 24 in all). ADR 0335 lists them:

- **Curved legs:** a clitch isn't drawn on one now, and the checks say so.
- **The lot's side:** one rule decides for a line and its clitch.
- **Side names:** same-land sides named apart.
- **A corner worked out from surveyed points:** kept while a clitch uses it.
- **The DXF's well rim.**
- **The same printed line:** a wall's clitch and its side's compared.
- **Smaller dead ends.**

## Not yet verified

- The editor in a browser.
- Reading clitches from field sketches (stage 333).
