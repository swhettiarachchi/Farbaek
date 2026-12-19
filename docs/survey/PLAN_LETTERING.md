# How printed plans are lettered, measured

The lettering of a practising licensed surveyor's printed plans, measured for stage 371 ([ADR 0379](../adr/0379-a-plan-is-lettered-the-surveyors-way.md)). It is what the ready-made style "CAD plan" is made from.

- **What was looked at:** photographs of his printed plans, at full resolution. Where a photograph was too soft to measure, it was only looked at.
- **What isn't here:** names, plan numbers, places, dates and figures. The photographs are client papers and stay off the repository. Examples here are made up.
- **Status:** `observed in practice`. This is how one practice letters its plans, not an official rule. Every value is a setting the surveyor can change.

## How it was measured

Each line of print was straightened and the eight CAD faces were laid over its ink for the same words (`src/core/survey/lettering/fit.ts`). The best of them gives the face, the height, the width, the lean and the pen. Heights in millimetres come from the sheet's border, taking the paper to be A4.

This finds the **nearest of the faces Farbaek has**. The faces are the public stroke letters AutoCAD's fonts of the same shapes were drawn from, so a near fit is expected on a plan made in AutoCAD. It isn't proof of which font file was used.

Heights are good to about a tenth of a millimetre where the border is straight in the photograph, and less where the paper was curled.

## The letters

| Words | Nearest face | Capital height on A4 |
| --- | --- | --- |
| Plan number | Serif strokes (`complex`, AutoCAD's romanc) | about 3.8 mm |
| PLAN | `complex` | 3.7 mm |
| District and province | `complex`, capitals | about 3.8 mm |
| Surveyor's name | `complex` | 2.3 mm |
| Surveyor's details | `complex` | 1.8 mm |
| Title sentence | `complex` | 2.1 to 2.2 mm |
| Scale | `complex` | 1.8 mm |
| Bounded as follows, extent, dates, signature | Plain strokes (`simplex`, AutoCAD's romans) | 1.7 to 1.9 mm |
| Land beside the lot, roads | `simplex` | 1.7 to 1.9 mm |
| Lot numbers | `simplex`, a raised suffix | about 2.7 mm |
| Reference | `simplex`, its heading underlined | 1.35 mm |
| Codes, drains | `simplex` | about 1.2 mm |

- **One pen for every height:** about 0.35 mm on the paper (0.32 to 0.39 on two prints). This is what makes the plans look like CAD: small words look heavy and large ones fine. A computer font can't do it, since its strokes grow with it.
- **Lean:** about 17 to 19 degrees to the right, everywhere.
- **Width:** 1.0 to 1.1 of the face's own.
- **Space between words:** as wide as a capital is tall, as AutoCAD's fonts have it. The public sets' own space is narrower and matched worse.

## Where things stand

- The frame is about 1.64 times as tall as it is wide.
- The Reference is in two columns: codes in one line down, their meanings about 11% of the frame's width to the right.
- North, East, South and West stand in one column, with ":-" in another.
- A lot's suffix is raised.
- PLAN and the district and province are in capitals. Land names in the title are capitals.
- Words beside a side of the land run along it. The codes do too.

## What is handwritten

Only the signature, the stamp and notes added to a print later. The lettering itself isn't, so nothing here imitates anyone's hand. "Drawn by hand" is a separate ready-made style, inspired by handwriting.

## What Farbaek does with it

- **"CAD plan"** (`presets.ts`) letters each kind of words by this table, with each height worked out for the sheet's own sizes.
- **Two other ready-made styles:** the same strokes upright with a finer pen, and one that wavers a little.
- **"Take it from an old plan"** measures another plan the same way ([ADR 0381](../adr/0381-lettering-is-measured-from-an-old-plan.md)).

A DXF holds the drawing in ground coordinates, with the names of AutoCAD's fonts. The title block and the words added to the paper by hand aren't in it: those are in the PDF and the SVG.

## Not measured

- The thickness of lines other than the letters.
- Plans photographed too softly, and any paper other than A4.
- Whether the surveyor wants any of it different. That is theirs to say.
