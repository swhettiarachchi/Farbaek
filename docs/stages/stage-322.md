# Stage 322: the desktop app saves each file one write at a time

The desktop runs test (`desktop/src/main/runs.test.ts`, "works on a copy, waits for the person, then submits exactly the finished change") failed in the full test run now and then, and passed alone.

## What it was

- **Not slowness:** the run finished in its usual time, and the failure came after it.
- **Reproduced under load** (the test run over and over beside a heavy test run): `ENOENT` on renaming the run's `.tmp` file into place, in `RunManager.write`.
- **The cause, a race in the app itself:**
  - every save of a run wrote the same `<run>.json.tmp` beside it, then renamed it over the run's file;
  - a run's last save was still writing when its state already read "completed", and Submit saves the run again at once;
  - the two saves wrote one `.tmp`, the first rename took it, and the second rename found nothing.
- **What it could do on a person's computer:**
  - Submit could fail with that error right after a run finished, though the change had been sent;
  - two saves finishing in the wrong order could leave an older copy of the run on disk.
- **The same unguarded pattern** was in the settings, the save folder and the secrets. The received-files log already queued its writes.

## What was done

- **`desktop/src/main/replace-file.ts` (new):** `replaceFile` replaces a file whole (written beside it, then renamed). Writes to one file wait for each other in the order asked for. What to write is read when each write's turn comes, so the last write leaves the newest state.
- **Used for:** run records (`runs.ts`), settings (`main.ts`), the save folder (`mesh.ts`) and secrets (`secrets.ts`).

## Verified

- **`desktop/src/main/replace-file.test.ts`:**
  - 40 writes asked for at once all succeed, and the last one's contents are left;
  - a later write saves the newest state;
  - a failed write doesn't stop the next, and other files are kept apart.
- **Without the queue,** the first test fails with the same `ENOENT`, three times in three.
- **Under the load that reproduced it** (the runs test 20 times beside a heavy test run): no failure. Before the fix it failed on the ninth.
- **The full suite,** three times in a row: 5,902 tests passed each time, with no failure.
- `tsc` and `eslint` are clean.
