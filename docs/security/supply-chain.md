# The supply chain: what may be installed

Last updated: 2026-12-03 (stage 356, ADR 0358).

Every package Farbaek installs is someone else's code running on the build machine, and much of it on the server. This page says which rules decide what may be installed, where each is held, what to do when an install is refused, and what the last audit found.

## The rules, and what holds each

| Rule | Held by |
| --- | --- |
| Exact versions, one lockfile | `pnpm-lock.yaml` pins every version with its hash, and the server's build and the desktop app's workflows run `pnpm install --frozen-lockfile`. `package.json` names exact versions too, but for two packages of types that still carry a range (`@types/node`, `@types/react-dom`) |
| A release must have been public for a week | `minimumReleaseAge: 10080` in `pnpm-workspace.yaml`. A frozen install checks every lockfile entry |
| A version may not carry weaker proof of origin than the versions before it | `trustPolicy: no-downgrade`, checked the same way |
| A dependency of a dependency comes from the registry, never a git address or a bare download | pnpm's default (`blockExoticSubdeps`) |
| No install script runs unless its package is named | `allowBuilds`: only `electron`, which downloads the desktop app's binary |
| The rules are not loosened; an exception names one exact version with its reason above it; the file holds only settings the test knows, written so that it can read them; an override points at one exact version; and the three install commands are the frozen install with nothing added | `tests/security/supply-chain.test.ts` |
| GitHub Actions are pinned to a commit | the workflow files |

"Proof of origin" is what the registry records about how a version was published: npm's trusted publishing (the package's own pipeline, with no long-lived token), or a provenance statement that names the source and the build.

## When an install is refused

**For age** (`MINIMUM_RELEASE_AGE`): wait. A week is short. If the version is a security fix that can't wait, add it to `minimumReleaseAgeExclude` in `pnpm-workspace.yaml` as one exact version, with its advisory in a comment above it, and to that list in the test, in the pull request that takes it. Take it out of both when it has aged.

**For a trust downgrade** (`ERR_PNPM_TRUST_DOWNGRADE`): look, as below. If the look finds an ordinary reason, add the exact version to `trustPolicyExclude` with the reason above it, and to that list in the test: the test names every exception, so a new one is always a change someone reads. If it doesn't, don't install it: keep the last version, and say so in the pull request.

**Never:** shorten the week, switch the trust rule off, add `trustLockfile`, name a whole package or a range in an exception, use `trustPolicyIgnoreAfter`, or put a flag on the install command. The test fails on each, and on any setting it doesn't know: a new setting is added to the test with its rule, in the same pull request.

### How to look at a flagged version

1. **Read the registry's record of the package** (`https://registry.npmjs.org/<name>`): for each version near the flagged one, when it was published, by which account, and whether it carries a trusted publisher or a provenance statement.
2. **Find what changed.** An old line that was never given provenance, published by an account that published the package before, is ordinary. A pipeline that stopped attaching a statement, with the releases after it the same, is a change by the publisher. A new account, a single odd version among normal ones, or a version published long after its line went quiet is not ordinary.
3. **Compare the hash** in `pnpm-lock.yaml` with the registry's for that version.
4. **Find what brings it in** (`pnpm why <name>`), and whether it runs on the server, on the build machine or only when linting.
5. **Read the code** when it is small enough to read, and always when it runs on the server.
6. **Write down what was found,** in the comment above the entry and in the record below.

## The four exceptions (looked at on 2026-12-03)

| Version | Published | What the registry shows | Reached through | Runs |
| --- | --- | --- | --- | --- |
| `semver@5.7.2` | 2023-07-10 | No proof, published by hand by an account that published the package in 2022. The 7 line's release three days before came from the package's pipeline with provenance. It is the last release of the 5 line | `tiny-async-pool`, in the desktop app's build tools | Desktop build only |
| `semver@6.3.1` | 2023-07-10 | The same, for the 6 line | Babel, two ESLint plugins, Electron's downloader | Build tools and lint |
| `eslint-import-resolver-typescript@3.10.1` | 2025-04-21 | No proof, published by the account that published 72 of the package's 80 versions, a day after a 4 release with provenance. The last release of the 3 line | `eslint-config-next` | Lint only |
| `@vercel/detect-agent@1.2.5` | 2026-08-11 | Published by npm's trusted publishing from GitHub Actions, without a provenance statement. 1.2.3 and earlier carried a statement and were published by Vercel's release account; 1.2.4, 1.2.6 and 1.2.7 are published as 1.2.5 is | `@vercel/sandbox` | Server |

For all four the hash in the lockfile is the registry's. `@vercel/detect-agent` was read: one file of 3.8 KB that reads the names of environment variables and checks whether one path exists (`/opt/.devin`). It opens no connection and starts no process.

## What the check costs

Measured on the development PC on 2026-12-03, in a scratch copy of the three install files, with every package already in the store and an empty cache of registry records:

| Settings | Time | Registry records kept |
| --- | --- | --- |
| As they were (pnpm's default of a day) | 74 s | 262 MB |
| A week, and no trust downgrade | 147 s | 806 MB |

Run again with that cache kept, the same install took 16 s: pnpm also keeps a note there that this lockfile passed under these rules, and does not check an unchanged lockfile twice. The server's image build keeps the cache in a build cache (`Dockerfile`) for as long as the server's own clean-up leaves it there, and runs the install step only when one of the three install files changes. The time on the server was not measured.

## The audit of 2026-12-03

`pnpm audit` lists 30 advisories in 6 packages: 1 critical, 20 high, 7 moderate, 2 low. None is in code the server runs to answer a request. None is fixed in this stage: a fix changes versions, and that is its own change with its own tests.

| Package | Advisories | Reached through | Where it runs | Fixed in |
| --- | --- | --- | --- | --- |
| `tar@7.5.22` | 20 (19 high, 1 moderate): unpacking an archive can write outside its folder, hang or exhaust memory | `e2b`, and the desktop app's build tools | `e2b` loads it only to pack this repository's own template files, in a script the owner runs (`scripts/sandbox-templates.mjs`); the server's sandbox code never loads it. The build tools unpack their own downloads in the desktop app's workflows | 8.0.0, and 8.0.2 for one; one in 7.5.24 |
| `cross-spawn@7.0.6` | 1 critical: command injection on Windows when a batch file is started | ESLint and other development tools | The development PC and the workflows. Not on the server | 7.1.0 |
| `electron@43.7.7` | 1 high: distrust of a certificate authority's compromised intermediates | Direct | The desktop app people install. A fix needs a new release of it | 43.8.1 |
| `glob@13.0.6` | 2 moderate | `e2b` | The same template script as `tar`, with this repository's own patterns | 13.0.7, and 14.0.6 |
| `minimatch@9.0.9` and `10.2.6` | 2 moderate: slow or wrong matching of a hostile pattern | `e2b`'s `glob`, and ESLint | The template script and linting, with our own patterns | 11.0.1, and 11.0.8 |
| `fast-uri@3.1.8` | 4 (2 moderate, 2 low) | The desktop app's build tools, to check their own settings | Desktop build only | 3.1.9 |

**When each fix can be taken,** by the registry's dates on 2026-12-03:

- **Now:** Electron 43.8.13 (2026-11-24), `fast-uri@3.1.9` (2026-10-19), `glob@13.0.7` (2026-11-06, one of its two).
- **Held by the week rule:** `cross-spawn@7.1.0` to `7.1.2` (2026-11-28 and 29), `tar@8.0.0` to `8.0.2` (2026-11-28), and `tar@7.5.24` (2026-11-26), which fixes one. `tar@8` had six more releases in the five days after its first, so it is also not settled.
- **Not offered yet:** `e2b`'s newest release still asks for `tar@^7.5.23`. From 2.65.0 (2026-11-26) it asks for `glob@^14.0.6`, which carries both of `glob`'s fixes. Moving the sandbox's own library from 2.51 to 2.65 needs a run against a real sandbox.

So the fixes go together in one later stage, once `cross-spawn` and `tar` have aged, not one by one.

"Where it runs" was read from the lockfile and from the code: what imports `e2b` in `src/` and `scripts/`, and where `e2b` itself loads `tar` and `glob`. It is a reading of the code as it is today, not a guarantee about a later version.

## What this does not do

- **It does not judge code.** A version that is a week old, published the way its package always was, and harmful, passes. Reading what is added, and the audit, remain.
- **Nothing runs the test for you.** No workflow and no step of a deploy runs the tests. The test acts when someone runs `pnpm test`, which is before every commit by habit, not by a gate. pnpm's own check does run in the server's build, whatever the test says.
- **An unchanged lockfile is checked once.** Where pnpm's cache is kept, it remembers that a lockfile passed under the rules as they were, and checks again when the lockfile or the rules change.
- **It trusts pnpm's ranking of proof.** What pnpm refused was checked against the registry by hand; what it passed was not.
- **It does not cover what is not installed by pnpm:** the Node image the server is built from, the operating system's packages, SearXNG's image, or what the desktop app's build tools download.
