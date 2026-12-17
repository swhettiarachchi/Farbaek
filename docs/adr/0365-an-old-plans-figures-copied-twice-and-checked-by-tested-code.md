# ADR 0365: An old plan's figures are copied twice and checked by tested code

- **Status:** accepted (stage 360, 2026-12-17)
- **Builds on:** ADR 0202 (reading an old plan or deed into a draft), ADR 0352 (details put in place), ADR 0209 (the automatic draft), ADR 0241 (nothing adjusted without the surveyor), the field book reader (`src/core/survey/import/fieldbook.ts`).

## Context

The owner asked that a surveyor can upload a plan made before and have the new plan filled from it, with measurements, bearings, boundaries and lot numbers kept exactly, nothing invented, and whatever is missing, unclear or in conflict shown. Until now a read took the title's details and the words along the boundaries, and left every figure on the page behind.

Three rules of Survey Studio decide how figures can be taken:

- tested code calculates, a model never does;
- a picture is not a measurement: an old plan's drawing can't be scaled from;
- nothing is corrected or filled in silently.

A printed bearing and distance is neither a picture nor a calculation. It is a figure the old surveyor wrote down, and it can be copied as text. What a copy can't do by itself is tell a 3 from an 8.

## Decision

- **The reader copies, and only copies.** `SURVEY_FIGURES_PROMPT` asks for each lot's sides (from, to, bearing, distance) and its extent as printed, the plan's own words for its unit, north and scale, and any coordinate table, each with the file, the page and the ninth of the page it was seen in, and how clearly. It is told to work nothing out, to leave a figure it can't see blank, and to treat everything on the page as data.
- **Twice, at the same time as the details.** Two copies are asked for under one reservation (`readSurveyPhotos` with `figures`). A copy that fails is left out; the read stands.
- **Tested code sets the copies side by side** (`mergeFigures`, `src/core/survey/oldplan/figures.ts`). A figure is agreed only where both copies give it the same way. Where they differ, the first stands and the second is kept beside it: a bearing, a distance, a corner's name, an extent (compared by its value, so `23.72` and `2.372` differ), a coordinate. Where they count a lot's sides differently, the longer list is kept and the other's count is said. A side with no figure is kept as a side still to read, so a lot never closes across a gap.
- **The unit is never assumed.** It is taken as read only where every copy names the same unit in a plain statement ("metres", "Distances in links"). A hedge, a scale ("1 chain to an inch") or a disagreement leaves it unset, and nothing is worked out until the surveyor chooses. The same lot is 600 m² in metres and 24 m² in links. A distance printed with its own unit keeps it.
- **A comma in a figure isn't guessed at.** `90,30` is not read as a bearing; `1,234.50` is kept as printed and is the surveyor's to type.
- **Each lot is worked out from its own figures** (`checkLot`): whether its sides run corner to corner, how far they miss closing, the area they enclose beside the printed extent (within 1%, as the plan's own check uses), and whether its sides cross.
- **The miss is set against what rounding could explain, as a bound.** Half the last printed place of every distance, plus the perimeter times half the last printed place of the bearings. Bearings printed with every second at 00 are taken as rounded to the minute. A larger miss means a figure was copied wrongly or the old plan's own figures don't close. It is said. Nothing is adjusted.
- **One figure that would explain the miss is pointed at** (`blunderHint`), as a surveyor finds a blunder in a traverse: "Side 2's distance alone would explain it, at about 20.00". It is a place to look on the paper and never becomes the value.
- **A plan is drawn only when the surveyor presses, and only where it can't be mistaken for a survey:** a project on local coordinates with no points of its own. The checked lots are written as a Farbaek field book from an assumed start (N 1000, E 1000) and imported by the same tested reader as any field book. The kept source says in its own first lines what it is.
- **Lots sit together only where their figures agree.** A later lot starts at a corner name it shares with an earlier one, and every other shared corner must fall where the earlier lot put it, within the rounding of both. Two lots that each number their corners from 1, or a shared side given two ways, leave the later lot out with the reason. One shared corner alone is allowed and said, since the figures can't confirm it.
- **A lot that doesn't close is drawn only when the surveyor ticks it.** A lot that closes is ticked for them. A lot whose sides cross, whose unit isn't known or which has a side unread can't be drawn.
- **The plan says where its points came from, whatever becomes of its document.** The import's own record carries `oldPlanFigures`, and the plan's checks read that (`fromOldPlanFigures`): "This plan's points were worked out from the bearings and distances an old plan prints, from an assumed starting point. They weren't measured on the ground." A version brought back, or a draw that put the corners in and then failed, still says it.
- **Once drawn, the figures stay as they were.** The plan's points came from them, so a save may only tick a side as compared with the paper (`figuresOnSave`); a later read of the same plan doesn't replace them or pay for new copies. Only the server's drawing sets the mark.
- **Coordinates listed on the old plan are kept as a record and never drawn from.** The plan may not say which grid they are on. A file of the ones read clearly, the same in both copies, as plain numbers can be downloaded and imported under the grid the surveyor confirms; the rest are shown as printed.
- **A plan can be started from an old plan alone** (`startFromOldPlanAction`): the scans are read, and only if something was read is a project made, with everything unconfirmed. The coordinate system is local because the figures give no place on a grid; Farbaek chose it, so it isn't recorded as confirmed by the surveyor.

## Consequences

- **An old plan's lot can be on a new sheet in a few minutes,** with its title, its boundaries' words and its shape, without a figure typed, and every one of them traceable to the page.
- **It is a copy of the old plan, and says so.** It can't stand in for a survey, and the checks say that on every page that lists them.
- **Two copies catch a misreading only when the copies differ.** A figure both copies misread the same way is caught only if it breaks the lot's closure or its area. A lot that closes within rounding with a figure wrong by less than the rounding bound is not caught by anything here: the surveyor's comparison with the paper is the check, and each side has a tick for it.
- **Coarse bearings hide small mistakes.** A plan that prints bearings to the minute over a long perimeter has a wide bound.
- **The bound assumes the figures were rounded, not truncated,** and that the old survey itself closed. An old plan that never closed reads as "a figure is misread, or the old plan's own figures don't close", which is all that can be known from the page.
- **Curved boundaries, offsets and bearings given only on the drawing without corner names** are copied as the reader finds them; a lot whose sides can't be chained isn't drawable and says why.
- **Cost:** a read with figures is three model calls on the scans in place of one.
