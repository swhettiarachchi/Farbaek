/**
 * The supply-chain rules the package manager holds (stage 356, ADR 0358): a release must be a week old, a version may not
 * carry weaker proof of origin than the ones before it, and only a named package runs an install script. A frozen install
 * checks the lockfile against them, on the build machine too. This test holds the rules themselves: they may not be
 * loosened to get an install through, and an exception names one exact version with its reason written above it.
 *
 * It reads `pnpm-workspace.yaml` with a small reader of its own, strict on purpose. The reader knows the few shapes the
 * file uses, and a line it can't read is a fault: a setting can't hide in a shape YAML takes and this doesn't (a value on
 * the next line, a quoted key, a key written twice). It also knows every setting the file may hold, so a new one is added
 * here, with its rule, in the change that adds it. An exception is added the same way: the lists below are the file's.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const WEEK_IN_MINUTES = 7 * 24 * 60;
const EXACT = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*@\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
/** What an override may point at: one exact version, of the same package or of a named one from the registry. */
const EXACT_TARGET = /^(npm:(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*@)?\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
/** Lists whose entries are exceptions to a rule. */
const EXCEPTION_LISTS = ["trustPolicyExclude", "minimumReleaseAgeExclude"];
/** The one package whose install script runs: it downloads the desktop app's Electron binary. */
const MAY_BUILD = ["electron"];
/** Every setting the file may hold. Any other is a fault until it is added here with its rule. */
const KNOWN = ["allowBuilds", "overrides", "minimumReleaseAge", "trustPolicy", ...EXCEPTION_LISTS];
/** Settings that switch a check off or get round it, so the fault can say what each would do. */
const WOULD: Record<string, string> = {
  trustLockfile: "skips the check of the lockfile",
  trustPolicyIgnoreAfter: "passes every version older than it says",
  minimumReleaseAgeStrict: "lets a release under a week old through",
  minimumReleaseAgeIgnoreMissingTime: "passes a version the registry gives no date for",
  blockExoticSubdeps: "decides whether a dependency of a dependency may come from a git address",
  strictDepBuilds: "decides whether an install script nobody ruled on stops the install",
  dangerouslyAllowAllBuilds: "lets every package run its install script",
  permissions: "takes the place of allowBuilds",
  configDependencies: "loads a package that can change these settings",
};

type Entry = { value: string; reasoned: boolean };
type Workspace = {
  /** Top-level settings, in the file's order. */
  keys: string[];
  twice: string[];
  scalars: Map<string, string>;
  lists: Map<string, Entry[]>;
  maps: Map<string, Map<string, string>>;
  /** Lines the reader could not read. What can't be read can't be held to a rule, so each is a fault. */
  unread: string[];
};

/**
 * One plain value: a bare word, or the same inside one pair of quotes, with a trailing comment taken off. Null for
 * anything YAML would read as more than that (a list or a map on one line, an anchor, a tag, a block, a second line).
 * A setting's own value is never quoted here: a quoted number is a word to YAML, and what pnpm makes of one is its affair.
 */
function scalar(text: string, quotes = true): string | null {
  const t = ` ${text}`.replace(/\s+#.*$/, "").trim();
  const quoted = /^'([^'"\\]*)'$/.exec(t) ?? /^"([^'"\\]*)"$/.exec(t);
  if (quoted) return quotes ? quoted[1]! : null;
  return /^[A-Za-z0-9][^'"`[\]{}]*$/.test(t) && !/:(\s|$)/.test(t) ? t : null;
}

/** Reads the few shapes `pnpm-workspace.yaml` uses: a value, a list, and a map one level deep. */
function read(text: string): Workspace {
  const ws: Workspace = { keys: [], twice: [], scalars: new Map(), lists: new Map(), maps: new Map(), unread: [] };
  const cant = (line: string) => ws.unread.push(line.trim().slice(0, 80));
  let key: string | null = null;
  // Whether the comment right above the current run of list entries says something: the run's reason.
  let reason = false;
  let inComment = false;
  for (const raw of text.split(/\r?\n/)) {
    // A blank line, or a note between settings, ends a run: a reason never reaches past either.
    if (!raw.trim() || raw.startsWith("#")) {
      reason = false;
      inComment = false;
      continue;
    }
    const note = /^ {2}#(.*)$/.exec(raw);
    if (note) {
      const says = /[A-Za-z].{15,}/.test(note[1]!);
      reason = inComment ? reason || says : says;
      inComment = true;
      continue;
    }
    inComment = false;
    const top = /^([A-Za-z][A-Za-z0-9]*):(.*)$/.exec(raw);
    if (top) {
      const name = top[1]!;
      reason = false;
      if (ws.keys.includes(name)) ws.twice.push(name);
      else ws.keys.push(name);
      key = name;
      const rest = ` ${top[2]!}`.replace(/\s+#.*$/, "");
      if (!rest.trim()) continue;
      // "key:value" with no space is one word to YAML, not a setting and its value.
      const value = /^\s/.test(top[2]!) ? scalar(top[2]!, false) : null;
      if (value === null) cant(raw);
      else ws.scalars.set(name, value);
      continue;
    }
    if (key === null || ws.scalars.has(key)) {
      cant(raw);
      continue;
    }
    const item = /^ {2}- (\S.*)$/.exec(raw);
    if (item) {
      const value = scalar(item[1]!);
      if (value === null || ws.maps.has(key)) {
        cant(raw);
        continue;
      }
      // An entry is reasoned by the comment above its run of entries.
      const list = ws.lists.get(key) ?? [];
      list.push({ value, reasoned: reason });
      ws.lists.set(key, list);
      continue;
    }
    const pair = /^ {2}(?:"([^"'\\]+)"|'([^"'\\]+)'|([A-Za-z0-9][A-Za-z0-9._-]*)):\s+(\S.*)$/.exec(raw);
    if (pair) {
      const name = pair[1] ?? pair[2] ?? pair[3]!;
      const value = scalar(pair[4]!);
      const map = ws.maps.get(key) ?? new Map<string, string>();
      if (value === null || ws.lists.has(key) || map.has(name)) {
        cant(raw);
        continue;
      }
      map.set(name, value);
      ws.maps.set(key, map);
      reason = false;
      continue;
    }
    cant(raw);
  }
  return ws;
}

/** What is wrong with a workspace file's supply-chain settings, in words. Empty when the rules stand. */
function faults(text: string): string[] {
  const ws = read(text);
  const found = ws.unread.map((line) => `can't be read: ${line}`);
  for (const name of ws.twice) found.push(`${name} is written twice`);
  for (const name of ws.keys) {
    if (!KNOWN.includes(name)) found.push(`${name} may not be set here${WOULD[name] ? `: it ${WOULD[name]}` : ""}`);
  }
  const age = ws.scalars.get("minimumReleaseAge") ?? "";
  if (!/^\d+$/.test(age) || Number(age) < WEEK_IN_MINUTES) found.push("minimumReleaseAge is under a week");
  if (ws.scalars.get("trustPolicy") !== "no-downgrade") found.push("trustPolicy is not no-downgrade");
  for (const name of EXCEPTION_LISTS) {
    if (ws.scalars.has(name) || ws.maps.has(name)) found.push(`${name} is not a list of versions`);
    for (const entry of ws.lists.get(name) ?? []) {
      if (!EXACT.test(entry.value)) found.push(`${name}: "${entry.value}" is not one exact version`);
      if (!entry.reasoned) found.push(`${name}: "${entry.value}" has no reason above it`);
    }
  }
  if (ws.scalars.has("allowBuilds") || ws.lists.has("allowBuilds")) found.push("allowBuilds is not a list of packages, each true or false");
  for (const [name, value] of ws.maps.get("allowBuilds") ?? []) {
    if (value !== "true" && value !== "false") found.push(`allowBuilds: ${name} is neither true nor false`);
    else if (value === "true" && !MAY_BUILD.includes(name)) found.push(`allowBuilds lets ${name} run its install script`);
  }
  if (ws.scalars.has("overrides") || ws.lists.has("overrides")) found.push("overrides is not a list of packages, each with a version");
  for (const [name, value] of ws.maps.get("overrides") ?? []) {
    if (!EXACT_TARGET.test(value)) found.push(`overrides: ${name} points at "${value}", not at one exact version from the registry`);
  }
  return found;
}

const root = process.cwd();
const real = readFileSync(join(root, "pnpm-workspace.yaml"), "utf8");

describe("the supply-chain rules in pnpm-workspace.yaml", () => {
  it("stand as written", () => {
    expect(faults(real)).toEqual([]);
  });

  it("are read from the file: the week, the trust rule, the exceptions and the one install script", () => {
    const ws = read(real);
    expect(Number(ws.scalars.get("minimumReleaseAge"))).toBeGreaterThanOrEqual(WEEK_IN_MINUTES);
    expect(ws.scalars.get("trustPolicy")).toBe("no-downgrade");
    // The exceptions, as the file holds them. A new one is added here in the change that adds it there, so it is never
    // slipped in under another entry's reason.
    expect((ws.lists.get("trustPolicyExclude") ?? []).map((e) => e.value)).toEqual([
      "semver@5.7.2",
      "semver@6.3.1",
      "eslint-import-resolver-typescript@3.10.1",
      "@vercel/detect-agent@1.2.5",
    ]);
    expect((ws.lists.get("minimumReleaseAgeExclude") ?? []).map((e) => e.value)).toEqual([]);
    expect([...(ws.maps.get("allowBuilds") ?? [])].filter(([, v]) => v === "true").map(([k]) => k)).toEqual(["electron"]);
    expect(ws.keys).toEqual(["allowBuilds", "overrides", "minimumReleaseAge", "trustPolicy", "trustPolicyExclude"]);
  });
});

describe("a loosened rule is found", () => {
  const base = ["minimumReleaseAge: 10080", "trustPolicy: no-downgrade", ""].join("\n");

  it("a shorter wait, or none", () => {
    expect(faults(base.replace("10080", "1440"))).toContain("minimumReleaseAge is under a week");
    expect(faults("trustPolicy: no-downgrade\n")).toContain("minimumReleaseAge is under a week");
    // A number only as digits: nothing a reader of YAML might take another way.
    for (const odd of ["0x2760", '"10080"', "10_080", "1e5", "10080.0"]) expect(faults(base.replace("10080", odd))).toContain("minimumReleaseAge is under a week");
  });

  it("the trust rule switched off or left out", () => {
    expect(faults(base.replace("no-downgrade", "off"))).toContain("trustPolicy is not no-downgrade");
    expect(faults("minimumReleaseAge: 10080\n")).toContain("trustPolicy is not no-downgrade");
  });

  it("a setting that skips a check or gets round one, whatever it is set to", () => {
    for (const [name, value] of [
      ["trustLockfile", "true"],
      ["trustLockfile", "True"],
      ["dangerouslyAllowAllBuilds", "true"],
      ["minimumReleaseAgeStrict", "false"],
      ["minimumReleaseAgeIgnoreMissingTime", "true"],
      ["blockExoticSubdeps", "false"],
      ["strictDepBuilds", "false"],
      ["trustPolicyIgnoreAfter", "525600"],
    ]) {
      expect(faults(`${base}${name}: ${value}\n`)).toEqual([`${name} may not be set here: it ${WOULD[name!]}`]);
    }
    // Under a key of its own, a block is not read into the rules at all, so the key itself is the fault.
    expect(faults(`${base}permissions:\n  esbuild: true\n`)).toContain("permissions may not be set here: it takes the place of allowBuilds");
    expect(faults(`${base}configDependencies:\n  some-plugin: 1.0.0\n`)).toContain("configDependencies may not be set here: it loads a package that can change these settings");
    // And a setting nobody has ruled on yet.
    expect(faults(`${base}somethingNew: true\n`)).toEqual(["somethingNew may not be set here"]);
  });

  it("a setting in a shape the reader can't read", () => {
    const hidden = [
      "trustLockfile:\n  true\n",
      '"trustLockfile": true\n',
      "trustLockfile : true\n",
      "trustLockfile:true\n",
      "trustPolicyIgnoreAfter:\n  525600\n",
      "? trustLockfile\n: true\n",
      "---\nminimumReleaseAge: 0\n",
      "\ttrustLockfile: true\n",
    ];
    for (const text of hidden) expect(faults(`${base}${text}`).some((f) => f.startsWith("can't be read: "))).toBe(true);
    expect(faults(`minimumReleaseAge: 0\n${base}`)).toContain("minimumReleaseAge is written twice");
    expect(faults(`${base}trustPolicy: off\n`)).toContain("trustPolicy is written twice");
  });

  it("an exception that names a whole package, a range or a pattern", () => {
    for (const entry of ["semver", "'@vercel/*'", "semver@^6.3.1", "semver@6.3.1 || 7.0.0", "'semver@*'"]) {
      const text = `${base}trustPolicyExclude:\n  # A reason, written out in words.\n  - ${entry}\n`;
      expect(faults(text).some((f) => f.endsWith("is not one exact version"))).toBe(true);
    }
  });

  it("an exception hidden in a shape the reader can't read", () => {
    const why = "  # Looked at: an old line published by hand.\n";
    const hidden = [
      // An entry on the line after its dash, and a range folded onto a second line.
      `trustPolicyExclude:\n${why}  - semver@6.3.1\n  -\n    left-pad\n`,
      `trustPolicyExclude:\n${why}  - semver@6.3.1\n    || 7.8.0\n`,
      // A list that starts at the margin, one inside brackets, and one under a quoted key.
      "minimumReleaseAgeExclude:\n- left-pad\n",
      "minimumReleaseAgeExclude:\n  [left-pad]\n",
      "trustPolicyExclude: [semver]\n",
      '"minimumReleaseAgeExclude":\n  - left-pad\n',
    ];
    for (const text of hidden) expect(faults(`${base}${text}`).some((f) => f.startsWith("can't be read: "))).toBe(true);
    expect(faults(`${base}trustPolicyExclude: semver\n`)).toContain("trustPolicyExclude is not a list of versions");
  });

  it("an exception with no reason above it", () => {
    expect(faults(`${base}trustPolicyExclude:\n  - semver@6.3.1\n`)).toContain('trustPolicyExclude: "semver@6.3.1" has no reason above it');
    // A reason covers the run of entries under it, and no further.
    const two = `${base}minimumReleaseAgeExclude:\n  # GHSA-xxxx: the fix for it.\n  - left-pad@1.3.1\n\n  - right-pad@1.0.1\n`;
    expect(faults(two)).toEqual(['minimumReleaseAgeExclude: "right-pad@1.0.1" has no reason above it']);
    // An empty comment is not a reason, and neither is a note at the margin.
    expect(faults(`${base}minimumReleaseAgeExclude:\n  #\n  - left-pad@1.3.1\n`)).toEqual(['minimumReleaseAgeExclude: "left-pad@1.3.1" has no reason above it']);
    expect(faults(`${base}minimumReleaseAgeExclude:\n# GHSA-xxxx: the fix for it.\n  - left-pad@1.3.1\n`)).toEqual(['minimumReleaseAgeExclude: "left-pad@1.3.1" has no reason above it']);
  });

  it("another package allowed to run its install script", () => {
    expect(faults(`${base}allowBuilds:\n  electron: true\n  esbuild: true\n`)).toEqual(["allowBuilds lets esbuild run its install script"]);
    expect(faults(`${base}allowBuilds:\n  electron: true\n  esbuild: false\n`)).toEqual([]);
    // What pnpm writes for a package nobody has ruled on yet is not a ruling.
    expect(faults(`${base}allowBuilds:\n  sharp: set this to true or false\n`)).toEqual(["allowBuilds: sharp is neither true nor false"]);
    expect(faults(`${base}allowBuilds:\n  sharp: True\n`)).toEqual(["allowBuilds: sharp is neither true nor false"]);
    // The same package written twice: the reader would have to guess which line counts.
    expect(faults(`${base}allowBuilds:\n  sharp: true\n  sharp: false\n`).some((f) => f.startsWith("can't be read: "))).toBe(true);
  });

  it("an override that points anywhere but one exact version from the registry", () => {
    expect(faults(`${base}overrides:\n  zod: 4.6.7\n  "e2b>undici8": npm:undici@8.12.2\n`)).toEqual([]);
    for (const target of ["^4.6.7", "latest", "github:someone/zod", "https://example.com/zod.tgz", "npm:zod@^4", "link:../zod"]) {
      expect(faults(`${base}overrides:\n  zod: ${target}\n`).length).toBe(1);
    }
  });

  it("and an exact version with its reason passes", () => {
    const text = `${base}trustPolicyExclude:\n  # Looked at: an old line published by hand.\n  - semver@5.7.2\n  - semver@6.3.1\n  # Another reason, also in words.\n  - '@vercel/detect-agent@1.2.5'\n`;
    expect(faults(text)).toEqual([]);
  });
});

describe("what installs the lockfile", () => {
  // A flag or a variable on the command wins over the file, so the command is held too.
  const FROZEN = "pnpm install --frozen-lockfile";
  const OVERRIDES_THE_FILE = /PNPM_CONFIG_|npm_config_|--config\.|pnpm config set|--ignore-workspace|--trust-lockfile|--trust-policy|--minimum-release-age|--ignore-pnpmfile/i;
  const OUTSIDE_THE_LOCKFILE = /\b(npm (install|i|ci)\b|npx |pnpm (dlx|add|update|up)\b|yarn (add|install)\b)/;
  const workflows = readdirSync(join(root, ".github", "workflows")).filter((f) => /\.ya?ml$/.test(f)).map((f) => `.github/workflows/${f}`);
  const files = ["Dockerfile", "scripts/vps/deploy.sh", ...workflows];

  it("is the frozen install, with nothing on the command that wins over the file", () => {
    const installs: string[] = [];
    for (const file of files) {
      const text = readFileSync(join(root, file), "utf8");
      expect(OVERRIDES_THE_FILE.test(text), file).toBe(false);
      for (const line of text.split(/\r?\n/)) {
        if (/^\s*#/.test(line)) continue;
        expect(OUTSIDE_THE_LOCKFILE.test(line), `${file}: ${line.trim()}`).toBe(false);
        if (/\bpnpm\s+(install|i)\b/.test(line)) {
          expect(line.trim().replace(/^(RUN|run:)\s+/, ""), file).toBe(FROZEN);
          installs.push(file);
        }
      }
    }
    // The server's image and the desktop app's two workflows: if one stops installing this way, look at why.
    expect(installs).toEqual(["Dockerfile", ".github/workflows/agent-linux.yml", ".github/workflows/agent-mac.yml"]);
  });

  it("has one lockfile, and no file beside it that changes what pnpm installs", () => {
    for (const name of [".npmrc", ".pnpmfile.cjs", ".pnpmfile.mjs", "pnpmfile.cjs", "package-lock.json", "yarn.lock"]) expect(existsSync(join(root, name)), name).toBe(false);
  });
});
