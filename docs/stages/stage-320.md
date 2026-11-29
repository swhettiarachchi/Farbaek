# Stage 320: a word written twice along a line

Stage 319 went live (build 253938f83be4). The owner's second real job was generated again on production as the surveyor would (test project 5175a307). The decision is ADR 0324.

## The live walk

- **The lot is the surveyor's,** 1-2-4-5 = 249.16 m². The check found it drawn, and the audit had no doubt. The only must-fix is the lot's label, which the sketch doesn't give.
- **Lines as printed:** north wall MW, west fence WF, east fence WF, the road's far side WF, EP at 3.
- **One line differed:** the south side was drawn WF, where the print has MW.
  - The reads gave it MW.
  - The word in its middle was read both ways, and MW is written again near its east end beside a short double stroke.
  - Stage 314's style rule settled the line as a fence because it's drawn single.

## What was done

- **`src/core/survey/sketchintel/interpret.ts` (`wordByStyle`):** when the reads' word is written along the line again, the line keeps it, says both writings and waits for the surveyor (`kept`). The second writing must be away from every writing read two ways, and this line's alone.
- **`src/core/survey/sketchintel/apply.ts`:** a kept line carries the other word it was read as (`alsoReadAs`), so a side already drawn under that word isn't drawn twice.

## Verified

- **`src/core/survey/sketchintel/stage320.test.ts` (synthetic):**
  - the south side keeps MW and says both;
  - the style rule still decides when the other writing was read two ways too, is the same writing, or says the other word;
  - stage 314's tests pass unchanged;
  - the result doesn't depend on the order the writings were read in;
  - a side already drawn under the other word isn't drawn twice;
  - a word at a shared corner doesn't count.
- **Each part is load-bearing:** taking out any of these fails a test:
  - the rule;
  - its distance from every writing read two ways;
  - its "this line's alone";
  - the duplicate check;
  - its same word.
- **The eighth production read, replayed:** south side MW; the west fence and the road's far side still WF.
- **Every saved read of both real jobs, replayed:** only the south side of reads 3 and 8 changed, both to MW. The first job is unchanged.

## What a fresh review found, now fixed and tested

- **Order:** the second writing's distance was measured only from the first writing read two ways, so the same words in another order gave another answer.
- **Duplicates:** a kept line was drawn beside a side the field codes had already drawn under the other word.
- **Shared corners:** a word at a shared corner counted for both lines.

## Next

- Generate the second job again on production once live, to see the plan hold across reads.
- Still open: post boxes as CP, St at the corners, the lot label, neighbours and the road's width from the deed.
