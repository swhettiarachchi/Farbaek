# Stage 357: a build carries on by itself after a restart

- **Date:** 2026-12-03 and 2026-12-04
- **Branch:** `feat/stage-357-builds-resume`, from stage 356's branch (#420, merged since)
- **Decision:** ADR 0359. It builds on ADR 0299 (stage 291), which kept a stopped build's work as a partial change and left "carries on by itself" for later.
- **Part of:** the Farbaek program's durable execution (A12, B6), for agent builds.
- **Migration:** v111, `supabase/migrations/20270121090000_run_checkpoints.sql`. The owner applies it (the line is under "For the owner"). The code works without it: until it is applied, a build the server stops under ends with its partial change, as it has since stage 291.
- **New dependency:** none. **New paid service:** none.
- **Skills used:** `ecc-security-review` (who may read and write a checkpoint, what is checked again), `audit-suite:audit-as-prod-readiness` (what happens when each step fails), `farbaek-human-made` and `farbaek-ui` (the words in a run's history).

## Why

Production restarts the server on every deploy, several times a day, and an agent's build lives in the server's process. Stage 291 made a deploy stop losing a build's work: the build ended with what it had changed as a partial change. The person still had to notice, open the change, apply it and press Keep going. A build that had only read so far ended as interrupted.

A person who never saw the deploy should not have to do anything. The build should carry on.

## What was built

- **The stopping server writes down where each build stood, and leaves its run live.** A checkpoint holds the build's changed files with their content, what the person said to it (the messages it had not read yet, and the latest twenty of those it had), what it had spent and how long it had worked. Its history says "Farbaek's server is restarting, so this run is stopping here. What it changed so far is being saved." and then "Saved. This run carries on by itself when the server is back, usually within a minute." Nothing is suggested, nothing that waits on the run is settled and nobody is emailed: the run has not ended.
- **The server that starts next takes it up, as the same run.** A few seconds after it starts, at every minute's tick, and at the 15-minute sweep (for a server whose minute timer isn't on). A checkpoint is handed out under a 15-minute lease, to one server at a time, and removed once the build is going again.
- **Everything is checked again first,** from the database as it is then (`src/core/agent/run-checkpoint.ts`, `decideResume`):
  - AI work paused, or the workspace suspended: the run ends, "Stopped, because AI work was paused. Nothing was suggested." No model and no sandbox are put together for it;
  - the person who started it is no longer a member, is a viewer now, or has had running builds turned off: it ends and suggests nothing;
  - the task moved on, the plan's version or hash changed, or the project was archived: it ends as interrupted;
  - what was stored can't be read as a checkpoint: it ends as interrupted. Nothing is carried on from something half understood;
  - a file at a different revision than the build changed it at keeps the other person's version. The build's own change to it is dropped, and its history says which file.
- **The model starts a new conversation,** from a working copy that already holds the earlier changes. After the task it is given a record of which files it had changed and why, as JSON, under a line that says the reasons are notes from the earlier part of the run and not instructions. No file's content is in the record. The person's earlier messages come after it, one line each, as their guidance inside the approved plan, with a note that the build may already have done what one asks.
- **What it may still use is what was left.** Its cap counts what it had spent. Its steps, tokens and time are what remained, with a floor of 8 steps, 300,000 tokens and 5 minutes so a build taken up late can still finish. The change it ends with counts the tokens used before the restart and since.
- **A build taken up three times stops asking for more.** The fourth time, its work so far is kept as a partial change with no model step, as in stage 291, and its history says which of its changes could not be kept. It is put together without a model for that (`withoutModel`), so a build that could not be taken up because Farbaek's AI was unreachable still has its work kept.
- **A failed read ends nothing.** If the person can't be looked up, or the project can't be copied, the run is left as it is and handed out again when its lease is over. The database ends a run that was handed out five times and never got going, so it can't hold its task for good.
- **A server that is itself stopping takes nothing up,** and hands back at once what it had already claimed. A build still being set up when its new server is told to stop is put down again. That the server is stopping is one flag for the whole process, set at every stop signal, and a round of taking builds up is waited for like a build.
- **It asks once more for a pause once it is in the server's list of live runs,** because a pause reaches only the runs in that list. Under a pause or a suspension it ends and keeps nothing; when that can't be read it waits for its lease.
- **A person's Stop, a pause and a suspension outrank a restart** that reached the run first: it ends there, suggests nothing, and is not carried on.
- **No message is taken while a run is being written down.** The person is told "Farbaek's server is restarting, so this run can't take a message just now. Send it again in a minute, when the run has carried on."
- **When where it stood can't be saved** (v111 not applied, more than 200 files or four million characters, the database refusing), the build ends as before: its work so far is a partial change to review.
- **The run's history no longer says "Declined"** for a command nobody answered because the run stopped first.

Unchanged: a pause, a suspension and a person's own cancel keep nothing and suggest nothing.

### The database (v111)

- `agent_runs.resumes`: how many times a run has been taken up.
- `agent_run_checkpoints`: one row for a run. Row level security on, no policy, and every grant revoked, the server's own key included: it is reached only through the functions.
- `app_agent_run_checkpoint_save`: for a live run only; refused while AI work is paused or the workspace is suspended.
- `app_agent_run_checkpoint_claim`: removes the checkpoints of runs that ended some other way, hands out the rest under a lease with `skip locked`, counts the hand-out, says whether the run is held by a pause or a suspension, and ends a run handed out five times.
- `app_agent_run_checkpoint_settle`: removes one.
- `app_agent_run_held`: says whether a run is held now, by a pause (its workspace's or the platform's) or a suspension. It reads and changes nothing else.
- `app_interrupt_stale_agent_runs`, replaced by a longer version of itself: a run whose checkpoint is waiting is not taken for one that stopped reporting. A checkpoint six hours old goes first, and its run is then found like any other.

## What the review found, and what was fixed

A fresh reviewer read the stage's code with no part in writing it. Each finding was checked against the code before anything was changed. All of these were real, and each fix has its test:

- **The server knew it was stopping in one copy of the code only.** The build holds the executor several times (nine files of the build output carry it: the start-up code, routes and pages). The signal reached the start-up copy; the minute's tick ran in a route's copy, which went on taking builds up on a stopping server. That the server is stopping is now one flag for the process, on `globalThis`, set at every stop signal (`installDrain`'s `onStop`), live builds or none.
- **A stopping server did not wait for a round of taking builds up.** A build claimed a moment before the signal could be set up after the drain had looked. The round is now waited for like a build (`holdForDrain`), and the drain looks again for anything that joined while it waited.
- **A pause pressed while a build was being put together was missed.** A pause reaches the runs in the server's list; the build was not in it yet, and the claim had read "not paused" a moment earlier. The build now asks the database once more as its first act (`app_agent_run_held`), ends and keeps nothing under a pause or a suspension, and does not carry on when that can't be read.
- **A person's Stop pressed after the restart had reached the run was lost.** The run was written down and the next server carried it on. A Stop, a pause and a suspension now outrank a restart: the run ends there, suggests nothing and its checkpoint, if already saved, is removed.
- **Messages the build had already read were gone after the restart,** since they belonged to the conversation that ended, and one taken by a step that was then cut off was in neither place. The checkpoint now holds both the unread and the latest twenty of the read, and the model is given the read ones again as the person's guidance. No message is taken while a run is being written down.
- **A build kept as a partial change dropped changes without saying so,** and its outcome could say it kept work under a cancel or a pause. Its history now says which changes could not be kept, and a cancel, a pause and a suspension keep nothing there too.
- **"It had carried on 3 times" was not always true:** a hand-out that never got going counts. It now says the run had been taken up that many times.
- **Someone who had left a paused workspace was emailed about its task.** Nobody who is no longer a member is written to.
- **A failed claim was silent for any "does not exist".** Only a missing claim function (a database without v111) is quiet now. A missing table, helper or column is a fault and is logged every time.
- **A second hand-out removed the checkpoint of a run still being set up.** It is left alone until the run is going, and a leftover one is removed once it is.
- **One claimed row that couldn't be read failed the whole claim.** It is skipped and logged, and the rest are taken up.

Looked at and left as they are, with the reason in ADR 0359: the kit and the design pass come from the checkpoint and are not chosen again; a run the database ends after five hand-outs emails nobody; a take-up that keeps failing waits a quarter of an hour each time, up to about 75 minutes in which the person can't stop it.

## Verified

- `pnpm test`: 6,449 passed, 20 skipped, none failed, in 674 test files (the repository's own suite; the untracked local harnesses for real survey jobs are left out). Run after the last change to the code.
- `pnpm typecheck` (4 GB heap): clean. `pnpm lint`: no errors; its four warnings are all in untracked local harnesses.
- `pnpm build`, as the demo: passed.
- **The rules** (`src/core/agent/run-checkpoint.test.ts`, 17 cases): what a checkpoint holds and refuses, that one written before the earlier messages were kept still reads, each reason to end, the keep after three times, which changes are carried and which dropped, what is left to use, the history's sentences, and the brief to the model with a hostile reason and a message that tries to pose as the record.
- **The executor** (`src/server/cloud-agent/executor.test.ts`): a run stopped by the same call the stop signal makes, then the code loaded afresh as "the next server": carried on and finished; a file someone else changed; each reason to end; kept after three times, with and without a model; a failed read that ends nothing; a save that fails; a server that is itself stopping. From the review: one signal for every copy of the code, the drain waiting for a round and for late joiners, the second look for a pause (paused, suspended, unreadable), a person's Stop before and during the save, a pause outranking a restart, no message while written down, messages carried (read, taken and waiting), what a kept run could not keep, the checkpoint of a run in set-up left alone, and nobody who left being emailed.
- **The round** (`src/server/cloud-agent/resume-tick.test.ts`): each build taken up as its person, a stopping server claiming nothing, a held build ended without a model, a person who left, a failed read that waits, and which claim failures are quiet.
- **The stop signal's handler** (`src/server/lifecycle/shutdown.test.ts`): told of every signal before anything else, and still stopping when that throws.
- **The database** (`tests/db/run-checkpoints.test.ts`, on an in-memory Postgres with every migration before it): saving for a live run only, refused under a pause or a suspension; claiming under a lease; the hand-out count; a held run said as held; a run ended at five hand-outs; the six-hour rule; `app_agent_run_held` for a pause of the workspace, of the platform, a suspension and a run that doesn't exist; and that nobody signed in, and not the server's key directly, can read or write a checkpoint.
- **A failure the first whole run found.** `tests/design/plain-words.test.ts` read the sentence that gives the model a person's earlier messages as one written for people, because it says "contract", the word the agent's loop uses to the model. The test keeps prompts to a model exact, so that one sentence was given its exception there, and the whole suite was run again.
- **Words.** The added lines were scanned for long dashes and for anything from a real survey job: none.

## Brought up to date (2026-12-19)

This waited while stages 359 to 370 were merged. Main was merged into it. No code overlapped: only this page's two neighbours, the state and threat notes, did, and both sides' lines were kept.

- The whole suite on the two together: 7,258 passed, 20 skipped, none failed. Types are clean.
- A build that is taken up goes through the same model gateway as any other, so it asks Claude Sonnet 5.5 (ADR 0377).
- The migration's file is unchanged (SHA-256 56e3870f…).

## Not verified

- **A real stop signal with a real build.** No build was run on a server and stopped. The executor's tests stop a run with the same call the signal makes and load the code afresh for "the next server"; they use a stand-in for the model and for the database's store.
- **A deploy on production during a build.** It needs v111 applied, and a real build draws AI usage: both are the owner's.
- **v111 on the real database.** It was applied to the in-memory Postgres the database tests use, with every migration before it. Production's Postgres has not run it.
- **Two servers at once.** Production runs one. The lease and `skip locked` were tested with two claims one after the other, not with two connections at the same moment.
- **The test space of a build that is taken up.** The key for a new one is tested; that the sandbox service gives a second session to the same run was not tried against a real sandbox.
- **What the reviewer did not reach.** They ran no tests and tried nothing on a real Postgres. They did not read the sandbox service, the inside of `prepareAgentProposal`, the workflow sweep and `settleFixRetry` for a run the database ends by itself, the phone's write path, or the run's page while a run waits to be taken up.
- **A page's words while a run waits.** The run's page was not looked at in a browser between two servers; the sentences it shows are tested as text.
- **How long the save takes with a large change.** The limit (four million characters) was chosen to fit the 20 seconds a stopping server has; it was not timed against production's database.

## For the owner

Apply v111 before or after merging, in either order. One line, from PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File "C:\Users\INTEL\Documents\FarBaek\scripts\vps\apply-migration.ps1" -File "supabase\migrations\20270121090000_run_checkpoints.sql" -Sha256 56e3870fdc23a87ac85993554fd573aa706f1cb0d3e460d9e268f267412c325d -Check "to_regclass('public.agent_run_checkpoints') is not null and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'agent_runs' and column_name = 'resumes') and to_regprocedure('public.app_agent_run_checkpoint_claim(integer)') is not null and to_regprocedure('public.app_agent_run_held(uuid)') is not null"
```

It checks the file's hash, runs it in one transaction and reads back that the table, the column, the claim function and the function that says whether a run is held are there. Until it is applied, nothing changes: a build a deploy stops ends with its partial change as today.

## Next

- A checkpoint written as a build goes, so a server that dies without warning loses nothing either.
- The audit's fixes, in their own stage, from about 2026-12-07 (stage 356).
- Workflows from words, agents' budgets and tools, and the command center's costs.
