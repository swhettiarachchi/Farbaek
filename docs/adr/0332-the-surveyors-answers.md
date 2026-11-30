# ADR 0332: The surveyor's answers: solid lines, a boundary stone, Sinhala codes

- **Status:** accepted (stage 329, 2026-11-30)
- **Changes:**
  - ADR 0330 (the surveyor's own codes): his lines' styles, and BS.
  - ADR 0328 (a mark's code written beside its number): which wins when a symbol's label and the writing disagree.
  - Stage 255: what a lot's corner is lettered with.

## Context

Stage 327 put five questions to the owner's father, a practising licensed surveyor, and stage 329 two more. His answers, through the owner, on 2026-11-30:

1. **IR:** his iron stake is the same mark as the Survey Department's iron rod.
2. **BS:** the box labelled BS beside corner 2 on the second job's sketch is a boundary stone.
3. **Line styles:** he draws U, B, BFDn, WLF, LF, MDn and EDn solid.
4. **CTP, Hb, CL, OCP, GS and LMM:** he answered instead that the short forms on the sketch weren't appearing on the generated plan.
5. **Sinhala codes:** surveyors sometimes write them on sketches.
6. **A plain small box on his sketch:** a concrete post. He drew it that way for his own convenience; the standard is a dot with CP beside it.
7. **The boundary stone:**
   - field notes draw it as a small box with a dot inside;
   - the printed plan draws it as a dot alone;
   - a wooden peg is printed as St.

Checking the fourth answer against the second job:
- **The sketch writes BS, EP, MW and WF.** The plan showed EP, MW and WF, but not BS.
- **Why BS was missing:** BS wasn't a code. Worse, the plan never letters any mark the sketch puts at a lot's corner, only the corner's own code from the instrument (stage 255).
- **His print** also draws the wire fences solid, where Farbaek drew them dashed.

## Decision

- **The common list's lines are drawn solid:** U, B, BFDn, WLF, LF, MDn and EDn, as he said, and WF, as his print draws it.
  - The net fence, from other surveyors' plans, stays dashed.
  - A plan given the list before is still the unchecked common list.
- **BS, Boundary Stone, is a mark on the common list, drawn as a dot alone: no code beside it, and nothing in the Reference.** His second answers (2026-11-30):
  - field notes draw a boundary stone as a small box with a dot inside;
  - the printed plan shows it as a dot only;
  - a wooden peg is printed as St.

  A mark can now be set to be drawn as a dot alone (`dot`, a choice in the code list). A symbol or line keeps its own look whatever it says. The sketch reader has a symbol for the field notes' box with a dot inside ("stone"). It's read as the list's boundary stone only, never another stone such as the Department's station on a sunk stone.
- **Other marks keep their look: a small open circle with the code beside it.** He said the standard concrete post is a dot with CP beside it. Whether that holds for every mark is asked, not assumed.
- **His own way of drawing a concrete post isn't encoded.** He draws a plain small box for one, and his print writes CP at each. He says it's his own convenience, not the standard, so it will be his sketch habit, said by him, and not a rule for everyone.
- IR keeps his meaning, iron stake, now noted as the Department's iron rod.
- **A lot's corner is lettered with a mark the sketch gives it, when it has no mark code of its own.** The sheet, the Reference and the DXF all do this. A symbol given at a corner, such as a well, still isn't drawn there.
- **When a symbol's label names one mark and another mark's code is written beside its number,** the code written beside the number is drawn and the label is asked about.
  - Before, the label won (ADR 0328).
  - On the job, a read put the box labelled BS at 3, where EP is written. The label would have printed BS where the sketch and the print have EP.
- **A mark's code written near numbers is a number's mark only when it's at least twice as near that number as any other** (`MARK_NEARER`).
  - Without this, two production reads that read no box drew BS at 11. BS was written 23 photo pixels from 11 and 37 from 3.
  - EP is 18 from 3 and 58 from 2.
  - A code that isn't clearly beside one number is asked about, never drawn at the nearest.
- **The Survey Department's Sinhala codes** (Departmental Survey Regulations chapter XXII, annex 10, pages 27 to 31) were checked against the printed pages, not the PDF's text, which garbles Sinhala.
  - **A Sinhala code written whole stands for the plan's code of the same meaning and kind.** කවැ is WF. කා, the Department's earth drain Dn, is his EDn.
  - **Never by letters alone.** යක, the Department's IR, is an iron rail, so it never stands for his IR. තා, a temporary building, never stands for his T, a toilet.
  - **One the plan's list has no code for is said, and drawn as what it is with no code.** මාතා is a boundary wall.
  - **Where it's read:** along lines, in a building's box, in a symbol's label and beside a number. The plan letters the English code.
  - **The reader is told to keep the Sinhala letters.**
- **CTP, Hb, CL, OCP, GS and LMM stay unknown.** Nothing maps them.

## Consequences

- **The second job's production reads, drawn again:**
  - A read that puts the BS box at corner 2 gets a dot at corner 2, as his print draws a boundary stone.
  - A read that puts it at 3 gets EP at 3, as written, and a question about where BS is.
  - A read with no box gets EP at 3 and a question about BS.
  - The wire fences are drawn solid, as on his print. Every lot is as before.
- **The first job's four production reads are identical.**
- **A point an instrument file codes BS is now drawn as a boundary stone.** A surveyor who uses BS for something else changes the list.
- **Code suggestions** give one suggestion per meaning and kind, whatever its line style.
- **A boundary stone in the DXF is a filled donut** (R12) on the marks' layer. On the sheet it's drawn over every other mark, so an electric post's circle a few centimetres away never hides it.
- **A line doesn't carry on past an end where another line the plan draws goes on nearly straight from it (within 20°): that line is the continuation.** The owner saw the road's far side of the second job broken at 9, where his father's plan has one straight line. The reads drew it as 10 to 9, carrying on past 9, and 9 to 7. The stub past 9, beside 9 to 7, printed as a break. 9 lies 0.12 m off the straight line from 10 to 7, which is 0.24 mm at 1:500. The sheet and the DXF both follow this.
- **A numbered corner code is read as its list's code in the Reference** (St1 lists St).
- **Next:** his plain box as a concrete post, as a sketch habit he says on a card, as he says a double line is a wall.
- **Still to ask him:** are the other marks (EP, TP, St, IP, IR, M) dots too, like the concrete post?
