# ADR 0363: The size of the lettering on the drawing is the surveyor's choice

- **Status:** accepted (stage 359, 2026-12-17)
- **Builds on:** ADR 0203 (the classic sheet), ADR 0277 (drafting choices a profile carries), ADR 0353 (the sheet's pieces dragged).

## Context

The owner's brief asks that a surveyor can set "text sizes" among the drawing styles. Paper, orientation, scale, layout, line weight, hatching, label positions and the title block's pieces could all be set; the size of the words on the drawing could not. They are a share of the frame's height, right for most plans, small on a large lot at a small scale and large on a crowded one.

## Decision

- **One setting, `textScale`, in the plan's document:** a multiple of the template's sizes for the words on the drawing, between 0.7 and 1.6. The Sheet tab offers Smaller (85%), Standard, Larger (115%) and Larger (130%). Standard removes the setting, so a plan that never chose is unchanged byte for byte.
- **It scales the drawing's words only:** lot labels, dimensions, bearings, point names, adjoining owners, road names, words placed by hand. `drawingText` in `template.ts` is the one place that applies it.
- **It never scales the sheet's furniture:** the title, the heading, the notes, the schedule, the signature block, the frame, the north point, the scale bar and the 100 mm check line keep the template's sizes. A check line that grew with the lettering would no longer measure 100 mm.
- **It moves nothing.** No line, point, corner or symbol changes; only the height of words. A mark drawn to the lettering's measure, the clitch's S, is a symbol and keeps the template's size (`markSize` in the drawing's context), on the sheet as in the DXF. The sheet's own checks (words off the sheet, words over the title, overlaps) run on the result, so a size that makes words collide is reported, not hidden.
- **The DXF follows it:** text heights are multiplied by the same number, and what places one word against another or clear of its line (a lot's name over its extent, the raised letter after it, a dimension off its leg) is measured from the lettered height, so larger words don't run into each other. The geometry is the same, and so are the three notes under the drawing and the field points' labels, which the sheet keeps at the template's size too.
- **It is carried** to the surveyor's next plan and their office profile with their other drafting choices, and a change of it is said in the version's list of changes ("Lettering on the drawing changed from standard to larger (115%).").

## Consequences

- **A crowded plan can be made readable in one choice**, on both layouts, in the preview, the PDF, the SVG and the DXF alike.
- **It is one size for the whole drawing.** A size for one kind of word (only the dimensions, say) is not offered; hiding a kind and moving a label already exist.
- **No migration:** the setting lives in the plan document, which Farbaek's own schema checks.
