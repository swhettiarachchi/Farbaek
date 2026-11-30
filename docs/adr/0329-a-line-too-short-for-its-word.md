# ADR 0329: A line shorter on paper than its word isn't lettered

- **Status:** accepted (stage 326, 2026-11-30)
- **Changes:** ADR 0266 (where a line's code goes) and ADR 0269 (lettering walls): a line too short to carry its word isn't lettered.

## Context

Stage 325 went live (build ba8b95602f31). The owner's second real job was generated again on production (test project 5fa4dc81):

- **The surveyor's lot for the fifth read in a row,** with every wall and fence word as printed and the electric post at 3.
- **One stray word:** the south-east post is shot twice, 5 and 6, 12 cm apart.
  - One read drew a stroke from 6 to 5 with WF along it.
  - The plan drew it as a 12 cm line, 0.24 mm of paper at 1:500, and lettered it.
  - Only its word showed, written on the lot's corner.
- **Five saved reads drew such a stroke,** with WF, MW or no word.

## Decision

- **First tried, and dropped:** leaving the stroke out of the interpretation. A fresh review showed the stroke can be what closes a lot or a house: a neighbour's fence carrying on through the post, two lines ending at it, a sharp corner, a house corner shot twice. Removing it lost those lots and rooms, cut a wall's end strokes, and lost a lone stroke silently.
- **Instead, on the sheet:** an open line whose length on paper is less than its word's width isn't lettered.
  - The line is still drawn, as surveyed.
  - Its code is still the line's, in the Reference and the DXF.
  - The interpretation, the lot and the rooms are untouched.
- **At a scale where the word fits beside the line, it's lettered as before.** A half-metre line is 1 mm at 1:500 and 10 mm at 1:50.

## Consequences

- **The second job's latest production read, drawn again:** corner 5 carries only 5 and 6. Everything else on the sheet is as it was.
- **The first job's sheet is identical,** byte for byte.
