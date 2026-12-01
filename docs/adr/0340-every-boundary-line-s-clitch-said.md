# ADR 0340: Every boundary line's clitch said

- **Status:** accepted (stage 337, 2026-12-01)
- **Builds on:** ADR 0335 (clitches), ADR 0336 (the sketch's clitches), ADR 0337 (a clitch placed by where it's drawn), ADR 0339 (reservation strips).

## Context

The owner looked at plan 2936 redrawn and said clitches were missing: "always deep check every single icons, corners, every details in sketch".

Looked at closely, mark by mark:

- **The sketch draws one S:** on the north wall's outer stroke, beside MW.
- **His print has four:**
  - a half on the north wall, on Lot 5's side;
  - a half on the south wall, on Lot 7's side;
  - a full one across each side of the road (the reservation strip on the land's side, and the far side).
- **The east fence has none.**

The owner said earlier that his father forgot the south wall's clitch on the sketch. So a sketch doesn't always carry the clitches his plan has. Farbaek only drew or offered what the reads saw, so the plan said nothing about the other three, and nothing asked about them.

## Decision

- **Every line the plan draws along the land's boundary, with no clitch on it, is asked about:**
  - a wall or fence whose ends and middle are at the lots' corners or on their sides (never a building's side, never a line inside);
  - each reservation strip's posts' line, named by the wall or fence on it;
  - each line drawn double (a strip on the road's far side).

  A wall read in pieces along one lot side is one wall, asked once and named by the side ("the MW along 35 to 18"); its clitch goes on its longest piece, as a surveyor marks a side once.
- **The question** offers every choice, one press each:
  - full, both lands';
  - a half on either side, named by the land there;
  - or "No clitch here", kept and said.

  It holds the approval until answered. Nothing is chosen for the surveyor, and nothing is drawn by itself.
- **A line the sketch's reads put a clitch on** is asked by that read's card instead.
- **A full clitch on a strip's posts' line spans the strip,** both its lines, as on a line drawn double and as his print draws the road sides.
- **Lettering keeps clear of a clitch's strokes** by half a millimetre. A strip's words get a second row past the S when the strip is too short on paper for them beside it.

## Consequences

- **Plan 2936** asks five questions: the north wall (when no read places its S), the south wall, the east fence, the strip's posts' line and the far side.
  - Answered as his print answers them, the plan draws the north and south halves outside, a full S across the strip and across the far side, and nothing on the east fence.
  - "Res. for Drain" sits clear of the S.
- **Every plan with walls or fences on its boundary** now waits for an answer on each walled side before approval: one press each. The first real job's four reads ask 5 or 6 each, one a side; its drawing is exactly as before.

## Verified

- `stage337.test.ts`, 4 cases:
  - which lines are asked, and their offers;
  - a wall read in pieces, asked once;
  - a clitch added, or "none" said;
  - a strip's question, its S across both lines, and its words clear of it.
- Survey, server, AI, app survey and design tests pass.
- Plan 2936's replay, with the answers copied from his print.
