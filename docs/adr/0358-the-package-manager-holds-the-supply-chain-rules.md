# ADR 0358: The package manager holds the supply-chain rules

- **Status:** accepted (stage 356, the Farbaek program, 2026-12-03)
- **Builds on:** ADR 0001 (exact versions, one lockfile), the rule in `CLAUDE.md` (no releases that are only days old, install scripts off unless named), and the owner's words of 2026-12-02: security first, and only safe, well-kept packages.
- **Changes:** three settings in `pnpm-workspace.yaml`. No new dependency, no migration, no paid service, no change to any version in the lockfile.
- **Part of:** the briefs' enterprise security (A26, B14) and the open-source study's first step: lock down what is already installed before adding anything.

## Context

Farbaek's lockfile names 855 package versions. Any of them can run on the build machine, and many run on the server. Three rules kept that safe, and one of them was kept only by people:

- **Exact versions and one lockfile:** held by the lockfile and a frozen install.
- **No install scripts unless named:** held by pnpm (`allowBuilds`: only Electron's download runs).
- **No release that is only days old:** held by whoever added the package remembering to look. The CodeMirror overrides in `pnpm-workspace.yaml` are that rule kept by hand.

And nothing checked how a version was published. A package taken over and published from a laptop looked the same as its last release from its own pipeline.

pnpm 12 can hold both. It was tried before it was trusted, in a scratch copy of the three install files, with the same command the server's build and the desktop app's workflows run (`pnpm install --frozen-lockfile`):

- **A frozen install checks the lockfile itself.** With a minimum age of ten years it ended with exit 1 and named the entries. (It had begun linking packages beside the check, so the folder is not left clean; the command fails, and a build that runs it stops there.) So a rule set here holds on the build machine, not only on the day someone adds a package.
- **With a week:** no entry of the lockfile is younger.
- **With "no trust downgrade":** four entries failed. Each was looked at (below). None is a takeover.

## Decision

**The package manager holds the rules, and an exception names one version and its reason.**

- **`minimumReleaseAge: 10080`:** a release must have been public for a week. pnpm's own default is a day. Set by hand it is strict: a version that is too young fails, it is not quietly replaced.
- **`trustPolicy: no-downgrade`:** a version may not carry weaker proof of where it was built (npm's trusted publishing, or a provenance statement) than versions of the same package published before it.
- **`trustPolicyExclude`** names the four versions, each with its reason beside it in the file:
  - `semver@5.7.2` and `semver@6.3.1`: fixes sent back to two old lines on 2023-07-10, three days after the 7 line's release with provenance. The old lines were never given it.
  - `eslint-import-resolver-typescript@3.10.1`: the old 3 line's last release, on 2025-04-21, a day after a 4 release with provenance. It lints; it is never on the server.
  - `@vercel/detect-agent@1.2.5`, reached through `@vercel/sandbox`: from 1.2.4 it is published by npm's trusted publishing from GitHub Actions, without the provenance statement that 1.2.3 and earlier carried. The two releases after it are the same. It is one file of 3.8 KB that reads the names of environment variables; it was read, and it opens no connection and starts no process.
  - For all four the hash in the lockfile is the registry's.
- **What an exception may be:** one exact version, with what was looked at written beside it. `docs/security/supply-chain.md` says how to look. The next version of the same package is checked again.
- **A security fix younger than a week** goes in `minimumReleaseAgeExclude` as one exact version with its advisory, in the pull request that takes it. The week itself is not shortened.

**Not chosen:**

- **`trustPolicyIgnoreAfter`** (skip the check for anything older than some age): it would pass every old version of every package, where four are named.
- **A package's name alone in the list:** every later version of it would go unchecked.
- **`trustLockfile`:** it skips the check on the build machine, which is where it matters most.
- **Writing `blockExoticSubdeps`:** it is already pnpm's default (a dependency of a dependency may not come from a git address or a bare download).

## Consequences

- **A build fails, and production stays on its last build,** when the lockfile holds a version younger than a week or an unnamed trust downgrade. That is the point. The ways through are to wait, or to look and name the version; never to loosen the rule.
- **The check needs the registry.** A fresh install asks it for the record of every package. On the development PC, with every package already in the store and no records cached, that took 147 seconds and 806 MB with these settings, against 74 seconds and 262 MB before. Run again with that cache kept it took 16 seconds, because pnpm also notes there that a lockfile passed under the rules as they were, and does not check an unchanged one twice. The server's image build now keeps the cache in a build cache, and runs the install step only when one of the three install files changes. The time on the server was not measured.
- **An update can be stopped by the check** on a package that did nothing wrong, as three of these four were: an old line that was never given provenance. Someone has to look. That is slower, and it is the look that was missing.
- **The ranking of proof is pnpm's own,** inside a program we don't read. What it refused was checked against the registry's records by hand; what it passed was not.
- **It does not judge the code.** A version that is a week old, published the way its package always was, and harmful, passes. `pnpm audit` and reading what is added remain.
- **A test holds the rules** (`tests/security/supply-chain.test.ts`): the week, the trust rule, exceptions as exact versions with a reason above them, no other package allowed an install script, overrides that point at exact versions, and the three install commands with nothing added to them. It reads the file with a strict reader of its own: a line it can't read is a fault, and so is any setting it doesn't know, so a setting can't hide in a shape the reader misses and a new one is ruled on when it is added. An independent review found the first version of that reader passed several such shapes; it was rewritten to fail on them.
- **The test is not a gate.** No workflow and no step of a deploy runs the tests; pnpm's own check is what runs in the server's build.
- **The audit run for this stage found 30 advisories,** none in code the server runs to answer a request. They are listed in `docs/security/supply-chain.md` and left for their own stage, because fixing them changes versions and two of the fixed versions are under a week old.
