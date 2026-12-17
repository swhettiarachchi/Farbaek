# ADR 0366: How sure a read is: three levels with their reasons, never a percentage

- **Status:** accepted (stage 360, 2026-12-17)
- **Builds on:** ADR 0183 (thirteen kinds of status), ADR 0202 (everything read waits for the surveyor), ADR 0365 (figures copied twice).

## Context

The owner's brief asks for "confidence scores" and for information needing verification to be clearly highlighted. A model can be asked how confident it is and will answer with a number. That number isn't measured from anything: it is another piece of text the model wrote. Showing "94%" beside a boundary's bearing would be an invented figure on a survey document, which Farbaek never shows (CLAUDE.md: never fabricate metrics).

What can be known about a read is concrete: whether two copies agree, whether a lot closes, whether a district belongs to its province, whether the words kept as evidence hold the value.

## Decision

- **Three levels, worked out by tested rules** (`src/core/survey/oldplan/trust.ts`), each with at least one reason in a plain sentence:
  - **Read clearly / Reads agree** (`sure`): nothing checked speaks against it.
  - **Check this** (`check`): something specific needs the surveyor's eye, and the reason says what.
  - **Hard to read** (`unclear`): the reader couldn't see it properly, or Farbaek can't read it as what it should be.
- **For a figure:** both copies give it and were set against each other side by side (`sidesCompared`), it reads as a bearing or a distance, and its lot closes within the rounding of its printed figures. One copy alone is never "sure". A lot whose closure can't be worked out is never "sure", ticked or not.
- **For a detail:** the reader saw it plainly, and it passes what applies to it: a date that is a date and isn't in the future, a district that belongs to its province, a plan number or extent whose figures are all in the words kept as evidence (whole figures: "293" isn't in "Plan No. 2933"), an extent whose parts agree with each other.
- **The reader's own word on clarity can only lower a level.** It is asked "clear, partly, unclear", never for a number.
- **A level confirms nothing.** Every item still waits for the surveyor whatever its level; the level says where to look first. The list is ordered hardest first.
- **None of the levels is green.** `StatusBadge` kinds: `info` for sure, `attention` for check, `unverified` for hard to read. Only the surveyor's own confirmation turns a row to "Confirmed" (`done`).
- **The surveyor's tick or typing settles a side:** it is theirs from then on, whatever was read.

## Consequences

- **The brief's "confidence scores" are delivered as levels with evidence, not as numbers.** This is a deliberate difference from the brief's words, said in the stage's report.
- **Every level can be tested** and can be explained to the surveyor in the sentence beside it.
- **"Read clearly" is not "right".** A neat, plainly printed figure that is the wrong figure reads clearly. The words chosen say what was checked, not that the value is true.
- **A new kind of detail needs its rule here** with its test, or it sits at the level the reader's clarity gives it.
