# Stage 360: an old plan read whole, and a new plan filled from it

The owner sent two briefs (2026-12-17). A surveyor uploads a plan made before, and Farbaek fills the new plan from it: property details, lot numbers, measurements, boundaries, bearings, ownership, descriptions. Accuracy is kept, nothing is invented, whatever is missing, unclear or in conflict is shown, each value can be traced to its source, and the surveyor checks and approves before anything is final. The second brief asks for the whole thing to be designed and built, not shown as a demonstration.

## What was already there

Stages 350 to 352: "Read an old plan" on the Draft step and on the start screen read a photo or scanned PDF into the title's details, the boundaries' words and things to place on the drawing. Each item waited for the surveyor, a typed value was never overwritten, and the read was metered as `survey_read`.

What it left behind: **every figure on the page.** No bearing, distance, extent as a figure to check, coordinate or scale was taken, a read couldn't say where on the page a detail was, nothing said how far to trust it beyond "check", and a plan couldn't be started from an old plan alone.

## What is built

### The figures, copied twice and checked by tested code (ADR 0365)

- **The reader copies** each lot's sides (from, to, bearing, distance), its extent, the plan's own words for its unit, north and scale, and any coordinate table, as text. It is told to work nothing out and to leave blank what it can't see.
- **Two copies are asked for,** beside the details, under one reservation.
- **`src/core/survey/oldplan/figures.ts` does the rest,** with no model:
  - `mergeFigures` sets the copies side by side. A figure both give is agreed; where they differ both are kept.
  - `checkLot` chains the corners, works out the miss, the most that rounding of the printed figures could explain (a bound), the area beside the printed extent (1%), and whether the sides cross.
  - `blunderHint` points at the one figure that alone would explain a miss. It never becomes the value.
  - `figuresFieldBook` writes the lots the surveyor chose as a Farbaek field book from an assumed start, which the existing tested import turns into points.
- **Never assumed or adjusted:** the unit (only a plain statement both copies give; otherwise the surveyor chooses), a figure with a comma, a missing side, a lot that doesn't close.
- **Lots sit together only where their figures agree** on every corner name they share.
- **Coordinates listed on the old plan** are kept as a record and offered as a file of the ones read clearly in both copies. Farbaek doesn't draw from them: the plan may not say which grid they are on.

### How sure a read is (ADR 0366)

- **Three levels by tested rules, each with its reasons:** Read clearly or Reads agree, Check this, Hard to read (`trust.ts`).
- **No percentage.** The brief asks for confidence scores. A model's own number for how sure it is isn't measured from anything, and Farbaek doesn't show invented numbers on a survey document. The levels rest on what can be checked: two copies, closure, area, a district in its province, the figures in the words kept as evidence.
- **A level confirms nothing:** every item waits for the surveyor. None of the levels is green.

### Where each value was read, and the scans (ADR 0367)

- **Each detail and each lot says** the scan, the page, a ninth of the page, how clearly it was seen and the words as printed.
- **The scans are kept only when the surveyor ticks it** (`survey_read_sources`, schema v113). A kept scan opens with the part of the page boxed.
- **Removed** by the surveyor, when a read is discarded, and when the project is archived.

### The flow

1. **Start screen.** With only old-plan scans chosen, "Start from the old plan" (`startFromOldPlanAction`): consent, the read, and a project made only if something was read.
2. **Draft step, the figures card** (`old-plan-figures.tsx`): each lot with the shape its figures make, its closure and area in a sentence, each side with both copies where they differ and "Use it", corner names that can be corrected, sides added or removed, a tick for "I compared this side with the paper", what the reader left out and what it wasn't sure of in its own words.
3. **Draw the plan from these figures** (`drawFromOldPlanFiguresAction`): only in a project on local coordinates with no points of its own.
4. **Draft step, the details card** (`old-plan-read.tsx`): every detail read, hardest first, with its level, its reasons and its place on the page; confirm or change each.
5. **Plan checks** (`findings.ts`): the plan says on every page that its points were worked out from an old plan's figures and weren't measured, which lots' copies differ, which don't close, and which area differs from the printed extent.
6. **Approval** is the surveyor's, as always. The local coordinates Farbaek chose aren't recorded as confirmed by them, so the plan asks for that first.

### The database (v113, not applied)

`supabase/migrations/20270123090000_survey_read_sources.sql`: the table `survey_read_sources`, `app_survey_keep_sources`, `app_survey_forget_sources`, `app_survey_record_read_unfiled`, and a trigger that removes a project's scans when it is archived. `scripts/vps/check-migrations.ps1` has its line. **It is the owner's to apply, with the read-back.** Until then every read works and nothing offers to keep a scan.

## After two fresh reviews

Two agents read the finished code cold: one the mathematics and the trust rules, one the server, the database and the screens. They found real faults. All but the limits listed below are fixed, with tests.

**The mathematics (19 findings):**

- Two copies that disagreed on a corner's name, on a lot's count of sides or on an extent were settled silently in the first copy's favour. They are now kept beside each other and said.
- The unit could be taken from a hedge or from a scale's words ("1 chain to an inch"). It is now taken only from a plain statement that every copy gives.
- A lot whose sides cross was called closed. It is now refused, with the reason.
- Lots were set beside each other by any shared corner name, so two lots each numbered from 1 landed on top of each other. A later lot now joins only where every shared corner falls where the earlier lot put it.
- Bearings printed to the minute were given a second's rounding, so honest plans read as not closing.
- A side marked as compared when only one copy held it; a lot called sure when its closure couldn't be worked out; a plan number counted as present in its evidence by part of a longer number.
- A placed item took its place on the page from any detail sharing one word with it; a field read again kept the old read's place.
- A file that merely mentioned "lot" could be taken for a field book; a lot stated twice in one was drawn twice.

**The server and the screens (14 findings):**

- **The mark that a plan's points came from an old plan lived only in the plan's document,** so bringing back an older version, or a draw that put the corners in and then failed to save, left a plan of unmeasured points that didn't say so. The mark is now the import's own record, read by the server; a failed draw can be pressed again; a save can't edit figures a plan was drawn from, nor set the mark.
- **Kept scans** stayed when a read was discarded and when a start failed, and were never removed with an archived project. They are now kept after the save, removed by hash on discard, and removed by trigger on archive.
- **The read-back line for v113** was joined to the one before it by a missing separator, so the check would have failed on a correct database.
- **A workspace at its limit of plans** was sent for reading and only then refused. The limit is now checked first. A read that starts no project is written to the audit log.
- **The Draft step's read** didn't require the consent field on the server. It does now.
- **Figure copies** were asked and paid for where they couldn't be kept.
- **The figures card** couldn't correct a corner's name or add a side the copy missed, didn't show what the reader left out, and drew its shape with a colour mix that the surveyor's Windows 7 Chrome paints black.
- **A kept scan** could stay in the browser's cache after it was removed.

## What was verified

- **The stage's tests:** 202 in 13 files, all passing. Figures 55, trust 30, findings 15, where a detail was read and which scans are left over 6, the field book reader 7, the draft's checks with the trace 28, the reader's metering 18, drawing from the figures 12, starting from an old plan 8, the title read and the Draft step's consent 6, the kept-scan reads 4, the scan route 3, the database on PGlite with every migration through v113 10. Four of those files held tests before this stage.
- **Checks:** the full `vitest run`: 676 files passed and 7 skipped; 6,627 tests passed and 20 skipped. Four test files were added or grown after that run began (the scan route, the kept-scan reads, the consent case, the leftover scans): run afterwards, 19 tests, all passed. After the last change to the figures card the design tests and the old-plan tests ran again: 430 passed. `tsc --noEmit` clean. `eslint` clean on every changed and new file.
- **Looked at in the browser,** on a disposable copy of the branch with a SYNTHETIC old-plan record put on the Sample (the demo can't read a scan):
  - before the reviews: the figures and details cards at 1280 px and 375 px, light and dark, the place boxed on a scan, the start screen's "Start from the old plan";
  - after the reviews' fixes, the figures card again:
    - two copies that give the unit and the scale differently are said, and nothing is worked out until the unit is chosen;
    - choosing it draws each lot's shape (its fill computed as the accent at 0.1 opacity, no colour mix), with the closure and area sentences and "Side 3's distance alone would explain it, at about 30.00";
    - a side added starts at the last corner and the lot can't be drawn until it is filled; typing keeps its place; the side is removed again;
    - the other copy's corner name taken with "Use it", and the lot then says side 1 ends at 6A but side 2 starts at 6;
    - a plan already drawn: figures off, ticks on, "Save" appears after a tick, "Drawn" on the lot;
    - at 375 px: no sideways scroll and no control under 40 px; and in Dark on a phone.
  - **The look found one fault, now fixed:** a side the surveyor had ticked read "Reads agree". It reads "Checked by you".

### Not verified here

- **A real read.** No scan has been read by the model: the demo has no key and the read runs only on production. Every rule after the reader's answer is tested on synthetic answers; the reader's own accuracy on real plans is unknown until the owner's father's plans (2933, 2936) are read on production after the merge.
- **How often the two copies differ on a real plan,** and so how much the comparison catches.
- **The migration on a real Postgres.** It is tested on PGlite with every earlier migration; the read-back on the VPS is the owner's.
- **A kept scan opened in the browser** against real storage (the demo keeps none; the picture in the browser look was a stand-in).
- **Windows 7 Chrome 109** itself. The fix for the shape's fill removes the one feature it lacked; it wasn't opened there.
- **The full audits** (`pnpm qa:responsive`, `qa:a11y`, `qa:journeys`): pnpm can't be run in this worktree, and the new cards need a read plan the demo doesn't have.

## Known limits

- **A figure both copies misread the same way, inside the rounding bound, is not caught by anything.** The surveyor's comparison with the paper is the check; each side has a tick for it.
- **Bearings printed to the minute over a long perimeter give a wide bound,** which hides small mistakes.
- **"Doesn't close" can't tell a misread figure from an old plan that never closed.** Both are said.
- **A plan drawn from the figures is a copy of the old plan** on local coordinates from an assumed start. It has no place on a grid and can't stand in for a survey. Its checks say so.
- **Once drawn, the figures can't be edited** (the points came from them). To draw from corrected figures the surveyor starts another plan from the old plan.
- **Curves, offsets and sides without corner names** are copied as the reader finds them; a lot that can't be chained isn't drawable.
- **Handwriting.** The reader takes it as it takes print, marks what it couldn't see, and nothing here makes it more accurate. Stage 348 measured a handwriting model on line codes and it failed; that stands.
- **Sinhala and Tamil** on an old plan are written in English letters by the reader, as before (the sheet's fonts have no such glyphs).
- **A scan kept by a browser that closed mid-review** stays until removed or the project is archived. The Draft step says so.
- **Cost:** a read with figures is three model calls on the scans.

## What's next

- The owner's merge of #422 (stage 359) and of this stage's pull request, then **v113 applied with its read-back**.
- **On production: read the father's plans 2933 and 2936** as old plans, and check every figure against the paper. That is the acceptance test, and the first time the reader's accuracy is known.
- Setting a new survey's legs beside the old plan's figures (the record is kept for it; the comparison isn't built).
