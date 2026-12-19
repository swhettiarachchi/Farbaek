# ADR 0359: A build carries on by itself after a restart

- **Status:** accepted (stage 357, the Farbaek program, 2026-12-03)
- **Builds on:** ADR 0299 (a build keeps its work when the server stops under it), ADR 0022 (an agent's run lives in the server's process), ADR 0040 and ADR 0027 (a partial change, and Keep going), ADR 0083 and ADR 0032 (a pause and a suspension keep nothing), ADR 0278 (work claimed under a lease), ADR 0092 (a run started by the server works as the person without their session).
- **Changes:** what happens to a live agent build when the server stops under it. Migration v111.
- **Part of:** the briefs' durable execution (A12, B6), for agent builds: the "not yet" that ADR 0299 left.

## Context

Production restarts the server on every deploy, several times a day. Since stage 291 a build that was under way kept its work: it ended there, with what it had changed waiting as a partial change. The person then had to notice, open the change, apply it and press Keep going, which started a new run. A build that had only read so far ended as interrupted and had to be started again by hand.

That is safe, and it is not what anyone wants from a deploy they never saw. The build should simply carry on.

## Decision

**The stopping server writes down where the build stood and leaves its run live. The server that starts next takes the build up again, as the same run.**

- **What is written down** is the build's own changed files with their content, what the person said to it (the messages it had not read yet, and the latest twenty of those it had), what it had spent and how long it had worked (`agent_run_checkpoints`, one row for a run). Not the conversation with the model: that is large, it is in the process's memory in a provider's shape, and a model does not need it to carry on from files it can read.
- **Only the server reads it.** It is a person's project. Nobody signed in has a grant on the table, it has no policy, and the server's own key reads and writes it only through three functions. A fourth only says whether a run is held by a pause or a suspension.
- **The run stays live.** It is not ended and started again: its page, its history, its usage cap and whatever waits on it (a workflow's step) stay as they were. Its history says the server is restarting, and then that the run is carrying on and what was kept.
- **The next server takes it up** a few seconds after it starts, and again at every minute's tick and at the 15-minute sweep, in case that was missed. A checkpoint is handed out under a lease, so two servers never take the same one, and it is removed once the build is going again.
- **The model starts a new conversation** from the working copy, which already holds the earlier changes, and is told so: which files it had changed, as a record. The reasons in that record are its own earlier words, so they are given as notes and never as instructions. A file's content is never in the record: the model reads it from the working copy.
- **What the person had said is said again.** The messages the build had not read reach it as their messages always do. Those it had read belonged to the conversation that ended, so they are given again after the record, as the person's guidance inside the approved plan, one line each, with a note that the build may already have done what one asks. A message can't widen what the build may change, and it can't pose as part of the record.
- **Everything is checked again before a single step,** from the database at that moment, by tested rules (`src/core/agent/run-checkpoint.ts`):
  - AI work paused or the workspace suspended: the run ends and keeps nothing, as a live run does (ADR 0083, ADR 0032). This needs no model and no sandbox, so it is done before anything is put together for the run;
  - the person who started it is no longer a member who may run builds: it ends and suggests nothing;
  - the task moved on, its plan changed, or the project was archived: it ends;
  - a file somebody else changed while the server was away keeps their version: the run's own change to it is dropped and said, and the run looks again;
  - a run that has been taken up three times already stops asking for more: its work so far is kept as a partial change, with no model step. Its history says which of its changes could not be kept. A hand-out that never got going counts, so the run is said to have been taken up, never to have carried on, that many times. It is put together without a model for that, so a run that could not be taken up because Farbaek's AI was unreachable still has its work kept.
- **It asks once more for a pause once it is in the server's list of live runs.** A pause pressed while the run was being put together reaches only the runs in that list, so it would have been missed. The run asks the database (`app_agent_run_held`) as its first act; under a pause or a suspension it ends and keeps nothing, and when that can't be read it does not carry on: it waits for its lease.
- **A failed read ends nothing.** If the person who started the run can't be looked up, or the project can't be copied, the run is left as it is and handed out again when its lease is over. The database itself ends a run that has been handed out five times and never got going, so one that can't be carried on never holds its task for good.
- **What it may still use is what was left:** its usage cap counts what it had spent, and its steps, tokens and time are what remained, with a small floor so a run taken up late can still finish properly. The change it ends with counts what it used before the restart and since.
- **It works without the person's session,** as a workflow's step does (ADR 0092): the sandbox acts for them through the server, scoped to their workspace. Each time it is taken up it gets a test space of its own.
- **A server that is itself stopping takes nothing up,** and hands back at once anything it had already claimed. A run that is still being set up when its new server is told to stop is put down again, for the server after that.
- **That the server is stopping is one fact for the whole process.** The build holds the executor more than once (the start-up code, the routes and the pages each have a copy), so the flag lives on `globalThis` beside the list of live runs, and every stop signal sets it, live builds or none. A round of taking builds up that is under way when the signal arrives is waited for like a build, and the drain looks again for anything that joined while it waited.
- **A person's Stop, a pause and a suspension outrank a restart** that reached the run first. The run is not written down for the next server: it ends there and suggests nothing, and says which it was. If the checkpoint was already saved, it is removed.
- **No message is taken while a run is being written down.** It would be in neither the run nor the checkpoint. The person is asked to send it again in a minute.
- **When the checkpoint can't be saved** (the migration not applied yet, the work too large for one, the database refusing), the run ends as it did before this stage: its work so far is kept as a partial change. Nothing is ever dropped to make a checkpoint fit.

**A pause, a suspension and a person's own cancel are unchanged:** nothing is kept and nothing is suggested.

**Not chosen:**

- **Ending the run and starting a new one for the person.** It needs a second run's worth of bookkeeping (a cap split in two, a workflow's step attached twice, two pages), and the first run would have to apply its own partial change, which nothing may do by itself.
- **Writing the conversation down as it goes.** It would let a run carry on mid-thought and survive a crash, at the cost of every model step's content stored a second time. The files are what matter, and they are small.
- **Keeping the checkpoint for the life of the run.** Then a crash could carry on from an old checkpoint, repeating work the cap had already paid for. It is removed when the run is taken up.

## Consequences

- A deploy during a build is something the person may never notice: the build's history shows two notes and the work goes on.
- **A build may redo a little.** The model starts from the files, not from its last thought. It is told what it had changed; it may still read a file twice.
- **A command that was waiting for a yes is asked for again,** if the build still wants it: the question belonged to the conversation that ended.
- **A server that dies without being told** (a crash, a power cut) still loses the build's work, as before: only a server told to stop writes a checkpoint. The sweep marks such runs interrupted.
- **Between the two servers the run can't be cancelled or sent a message:** nobody holds it. That is normally a few seconds, and at most the minute until the next tick. The page says so if someone tries.
- **A take-up that fails waits a quarter of an hour for its lease, each time.** Five hand-outs is up to about 75 minutes in which the run is live, working on nothing, and can't be stopped by the person. Its history says after each try that it will be tried again, and whether a message they sent meanwhile was not kept. A pause still ends it at the next hand-out.
- **A run the database ends after five hand-outs emails nobody.** Its page says what happened; the email a run's end normally sends is written by the server, which was never holding it.
- **The kit and the design pass are as the run started with them.** They come from the checkpoint and are not chosen again, as for a run that was never cut off.
- **A checkpoint is written by the build that is stopping and read by the one that starts,** which on a deploy is newer. Its shape (`RunCheckpointSchema`) may gain a field with a default; it may never lose one or tighten one. One row that can't be read is skipped and logged, and the rest of the claim is still taken up.
- **A run waiting to be taken up is not taken for a stopped one** for six hours. Past that its checkpoint goes and the sweep ends it.
- **The save has to fit the 20 seconds a stopping server has** (ADR 0299). A checkpoint holds at most 200 files and four million characters; more than that is kept the older way.
- **Until v111 is applied** nothing changes: the save fails, and a build ends with its partial change as it does today. The code can go live before the migration, and the migration before the code.
- **Not yet:** a checkpoint written as the build goes, which would cover a crash too; workflows carrying on by themselves after a restart beyond their one build.
