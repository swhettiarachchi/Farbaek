# Stage 337: every boundary line's clitch said

The owner found clitches missing on plan 2936 and asked for every mark on the sketch to be checked. The decision is ADR 0340.

## What the sketch and his print show

Looked at closely, mark by mark:

- **The sketch** draws one S, on the north wall's outer stroke.
- **His print** has four: a half on the north wall (Lot 5's side), a half on the south wall (Lot 7's side), and a full one across each side of the road.
- **The east fence** has none on either.

## What was done

- **`clitch-unsaid.ts`:** every wall or fence along the land's boundary, every reservation strip and every line drawn double without a clitch is a question.
  - Its choices are full, or a half on either named side, each one press, or "No clitch here".
  - It holds the approval until answered. Nothing is chosen or drawn by itself.
  - A wall read in pieces along one lot side is asked once, by the side.
- **The card and the add action** take these questions as they take a sketch read's.
- **A full S on a strip's posts' line** spans the strip, on the sheet, PDF and DXF.
- **Lettering keeps clear of every clitch stroke.** A strip's words get a second row past the S.

## Verified

- `stage337.test.ts`, 4 cases.
- Survey, server, AI, app survey and design tests pass.
- **Plan 2936, replayed:** five questions. Answered as his print answers them, the plan draws all four of his clitches where his print has them, with "Res. for Drain" clear of the S.
- **The first real job:** 5 or 6 questions a read, one a walled side; its reads draw exactly as before.

## Not yet verified

- The question card in a browser.
