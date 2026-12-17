# ADR 0367: Each detail says where it was read, and the scans are kept only when the surveyor chooses

- **Status:** accepted (stage 360, 2026-12-17)
- **Builds on:** ADR 0202 (the photos of a read aren't kept), ADR 0240 (sketch photos kept with a project), ADR 0366 (levels with reasons).
- **Changes:** ADR 0202's "the photos aren't kept" becomes the default, with a choice.

## Context

The owner's brief asks for a traceable link between each extracted value and its original source. Until now a read kept the reader's words as evidence and nothing of where on which page they were. To check a detail the surveyor had to find it on the paper again.

A deed or an old plan is somebody's personal paper: an owner's name, a land's place. Keeping it has to be the surveyor's decision, and undoable.

## Decision

- **Every read says where** (`detailsRead.sources`, `detailsRead.trace` in the plan document): the scans it was made from, each by its file name, the SHA-256 of the bytes that were read, its kind and pages; and for each detail the scan, the page, a ninth of the page, how clearly it was seen and the words as printed. Each lot's figures carry the same.
- **The place is a pointer for the eye, never a measurement.** A ninth of the page, drawn as a box over the scan with the words "a place to look, not a measurement".
- **Nothing the reader made up is kept:** a file that wasn't sent, a page the file doesn't have. A placed item takes its place from a detail whose words it carries whole, never from a word two details share, and the least clear of them. A field filled again by a later read with nothing said of where loses what an earlier read said of its old value.
- **The scans are kept only when the surveyor ticks it** on the read, in table `survey_read_sources` (schema v113): base64 in Postgres like the sketch photos, once each by hash, up to 3 MB a scan, 12 scans and 30 MB a project. Members of the workspace read them through row-level security; only the server writes, and checks each scan's hash against its bytes.
- **Kept only once the plan's record names them.** A start that couldn't save keeps none. A read on the Draft step keeps them while it is reviewed; discarding the read removes the ones the saved plan doesn't name (`forgetUnusedScansAction`, by hash), and the page says when any are kept for a read that wasn't put on the plan.
- **They can be removed** ("Remove the scans", `app_survey_forget_sources`), and they go when the project is archived, in the same transaction, since nothing reaches an archived project afterwards. What was read stays, with its words as printed.
- **A kept scan is served only to the workspace** (`/app/survey/[projectId]/read-source/[sha]`): read as the person, the type from when it was kept and never sniffed, a photo sandboxed with no scripts, a PDF framed only by Farbaek, `no-store` so no copy stays in the browser after it is removed.
- **The say-so travels with every read.** The scans go to Anthropic only with the surveyor's consent on that request, now checked on the server for the Draft step's read as for the others.

## Consequences

- **A detail can be checked against its source in one press** when the scans are kept, and by its page and words when they aren't.
- **Kept scans are personal data in the database.** They are in backups until those rotate; removing them removes the live copy.
- **A scan read by a browser that closes before the review is saved or discarded stays kept** until someone removes it or the project is archived. The Draft step says so and offers the removal.
- **The ninth of the page is the reader's word.** It can point at the wrong part. It is never used for anything but showing.
- **Migration v113** adds the table, three functions and one trigger; nothing is taken away. It is the owner's to apply, with a read-back (`scripts/vps/check-migrations.ps1`). Until then a read works as before and nothing offers to keep a scan.
