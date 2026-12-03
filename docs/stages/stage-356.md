# Stage 356: the package manager holds the supply-chain rules

- **Date:** 2026-12-03
- **Branch:** `chore/stage-356-supply-chain`, from stage 355's branch (#419)
- **Decision:** ADR 0358.
- **Part of:** the owner's words of 2026-12-02 (security first; only safe, well-kept packages) and the open-source study's first step: lock down what is installed before adding anything. Briefs A26 and B14.
- **Migration:** none. **New dependency:** none. **New paid service:** none. **No version in the lockfile changed.**
- **Skills used:** `ecc-security-review` (dependencies), `audit-suite:audit-as-prod-readiness` (what the change does to a deploy).

## Why

Two of Farbaek's rules about packages were kept by people: no release that is only days old, and nothing at all about how a version was published. pnpm can hold both, and holds them where it matters: a frozen install, which is what the server's build runs, checks every entry of the lockfile.

## What was done

- **Tried before trusted.** In a scratch copy of `package.json`, `pnpm-lock.yaml` and `pnpm-workspace.yaml`, with the command the server's build runs:
  - with a minimum age of ten years the frozen install ended with exit 1 and named the entries: a frozen install does check the lockfile;
  - with a week, no entry failed for age;
  - with "no trust downgrade", four entries failed.
- **The four were looked at** against the registry's own records (who published each version, when, with what proof) and the lockfile's hashes. Three are the last releases of old lines that were never given provenance. The fourth, `@vercel/detect-agent@1.2.5`, comes from a pipeline that moved to npm's trusted publishing and stopped attaching a provenance statement; its one small file was read. `docs/security/supply-chain.md` has the record.
- **`pnpm-workspace.yaml`:** `minimumReleaseAge: 10080`, `trustPolicy: no-downgrade`, and `trustPolicyExclude` naming those four exact versions, each with its reason above it.
- **A test holds the rules** (`tests/security/supply-chain.test.ts`). It fails on:
  - a shorter wait, or the trust rule off;
  - any setting it doesn't know, which covers every switch that skips a check (`trustLockfile`, `trustPolicyIgnoreAfter`, `permissions` and the rest) and any setting pnpm adds later;
  - an exception that names a package, a range or a pattern, or has no reason in words above it; the test also lists the exceptions, so a new one is a change someone reads;
  - another package allowed to run an install script, or an entry that is neither true nor false;
  - an override that points anywhere but one exact version from the registry;
  - a line its reader can't read, or a setting written twice;
  - an install command in the `Dockerfile` or a workflow that is not exactly the frozen install, a variable or flag that wins over the file, or a second lockfile or an `.npmrc` beside it.
- **An independent review of that test** (a fresh agent, read-only) found that its first version could be got round: its reader skipped any line it couldn't read, so a setting split over two lines, a quoted key, a repeated key or a setting it had never heard of passed. It was rewritten to fail on each, with those shapes as its cases. The review also found that pnpm's cache holds a note of lockfiles that already passed, so an unchanged lockfile is not checked twice; the docs now say so.
- **`Dockerfile`:** a second build cache, for the registry records the check reads, so they are kept between builds and stay out of the image's layers.
- **`docs/security/supply-chain.md`** (new): the rules and what holds each, what to do when an install is refused, how to look at a flagged version, the four exceptions, what the check costs, and the audit.
- **`CLAUDE.md`:** the rule's line now says the package manager holds it, and that a rule is never loosened to get an install through.

## What the audit found

`pnpm audit` on 2026-12-03 lists 30 advisories in 6 packages (1 critical, 20 high, 7 moderate, 2 low). Read against the code, none is in what the server runs to answer a request:

- `tar` (20) and `glob` and `minimatch` (4) come through `e2b`, which loads them only to pack this repository's own template files in a script the owner runs, and through the desktop app's build tools;
- `cross-spawn` (the critical one, Windows only) is in development tools;
- `electron` (1 high) is the desktop app itself, and needs a new release of it;
- `fast-uri` (4) is in the desktop app's build tools.

Nothing was fixed here, on purpose: a fix changes versions, and that is its own stage, with its own tests.

## Verified

- **Frozen installs in a scratch copy** of the three install files, with the command the server's build runs (pnpm 12.11.2, Node 24.13.1):
  - a minimum age of ten years: exit 1, naming the entries. It had begun linking packages beside the check, so the refusal is an error at the end, not a gate before anything is touched;
  - the real settings with no exceptions: exit 1 on four entries, each `ERR_PNPM_TRUST_DOWNGRADE`;
  - the real settings with the four named: exit 0, "Lockfile passes supply-chain policies" for 855 entries. 147 s with an empty cache of registry records, 16 s with it kept.
- **This repository's own install:** pnpm checked its lockfile against the new settings when a command was next run here, and passed it ("Already up to date").
- **The four exceptions:** for each, the lockfile's hash equals the registry's, and the registry's record of who published it, when and with what proof was read. `@vercel/detect-agent@1.2.5` was read line by line.
- **`tests/security/supply-chain.test.ts`:** 14 cases pass, among them every shape the review got past the first version with. Run alone after the rewrite, with `tsc --noEmit` and ESLint on it clean.
- **The repository's suite:** 6,386 passed, 20 skipped, none failed, in 671 test files, run after the test's rewrite.
- **`tsc --noEmit`:** clean. **`pnpm lint`:** no errors (four warnings, all in untracked local harnesses that are not part of the repository).
- **`pnpm build`** (the demo build): passed. It was run before the test's rewrite, which changed the test, comments and documents only; `tsc --noEmit` was run again after it.
- **`pnpm audit`:** run and read against the code, as above.

## Not verified

- **The server's build.** There is no Docker on this PC. The install it runs was run here from the same three files; the `Dockerfile`'s new cache line was not built. The first deploy after this merges is the first time the check runs on the server: it will take longer than usual, and if it fails the last build keeps serving.
- **The desktop app's workflows** (`agent-linux.yml`, `agent-mac.yml`), which run the same install. They were not run.
- **Where pnpm 12 keeps its cache on Linux.** The `Dockerfile` mounts `/root/.cache/pnpm`, the place pnpm documents; it was not read from a running build (`pnpm cache path` there would say). If it is somewhere else the build is slower, and no less checked.
- **Nothing runs the test but a person.** No workflow and no step of a deploy runs the tests, so the test holds the rules only when someone runs `pnpm test`.
- **How pnpm ranks proof.** pnpm is a program we don't read. What it refused was checked by hand; what it passed was not.

## Next

- **The audit's fixes, together, in their own stage, from about 2026-12-07.** The fixed `cross-spawn` (2026-11-28) and `tar` 8 (2026-11-28, with six more releases in the five days after) are under a week old today, so the new rule holds them, as it should. Then: Electron to 43.8.13 or later (a new desktop release follows), `cross-spawn`, `fast-uri` and `glob` to their fixed versions, `tar` 8 if `e2b` and the build tools work with it, a newer `e2b` if a run against a real sandbox passes, and exact versions for the two type packages that still carry a range.
- Builds that carry on by themselves after a restart (a migration).
