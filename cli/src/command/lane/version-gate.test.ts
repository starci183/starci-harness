// The version comparison of a harness lane: a published package the lane changed under a number already taken refuses the gate and names the package, its
// number, the number to raise to and the files; what dev already held unraised only reminds; npm unreachable blocks only a lane that changed a package.
// Offline: npm's answers are given, the lane is a real scratch git repository. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import test from "node:test"
import { Refusal } from "../../shared/errors.js"
import { captureGitSync } from "../../shared/git.js"
import { committedContent, contentDigest } from "../../shared/packages/packages.js"
import { assertLaneVersions } from "./version-gate.js"
import type { LaneQuestions } from "./version-gate.js"

const git = (cwd: string, ...args: string[]): string => {
    const run = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...args], cwd)
    assert.equal(run.exitCode, 0, `git ${args.join(" ")}: ${run.stderr}`)
    return run.stdout.trim()
}

const commit = (root: string, files: Readonly<Record<string, string>>): void => {
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, file)), { recursive: true })
        writeFileSync(join(root, file), text)
    }
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "x")
}

const manifest = (name: string, version: string, more: Readonly<Record<string, unknown>> = {}): string => `${JSON.stringify({ name, version, ...more }, null, 2)}\n`

/** A repository whose `dev` holds the public packages a and b and the private c, checked out on a lane branch forked from it. */
const scratch = (t: { after: (fn: () => void) => void }): string => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "starci-version-gate-")))
    t.after(() => {
        rmSync(root, { recursive: true, force: true })
    })
    git(root, "init", "-q", "-b", "dev")
    commit(root, {
        "packages/a/package.json": manifest("@s/a", "1.0.0"),
        "packages/a/README.md": "a\n",
        "packages/b/package.json": manifest("@s/b", "2.0.0"),
        "packages/b/README.md": "b\n",
        "packages/c/package.json": manifest("@s/c", "3.0.0", { private: true }),
    })
    git(root, "switch", "-q", "-c", "lane/x")
    return root
}

/** npm as it stands after publishing what `root` holds now: every version with its content; `asked` records the questions. */
const npmOf = async (root: string, asked: string[] = [], other: Readonly<Record<string, string>> = {}): Promise<LaneQuestions> => {
    const held: Record<string, string> = { "@s/a@1.0.0": await contentDigest(root, "packages/a"), "@s/b@2.0.0": await contentDigest(root, "packages/b"), ...other }
    return {
        reachable: () => Promise.resolve(),
        served: (name, version) => {
            asked.push(name)
            const content = held[`${name}@${version}`]
            return Promise.resolve(content === undefined ? undefined : { integrity: "sha512-x", source: "s", content })
        },
        tagged: () => Promise.resolve(undefined),
        content: (pkg) => contentDigest(root, pkg.relativeDir),
    }
}

/** npm down as npm behaves: the reachability question fails, while `npm view` still answers from its local cache, so an answer alone proves nothing. */
const downOf = async (root: string): Promise<LaneQuestions> => ({ ...(await npmOf(root)), reachable: () => Promise.reject(new Refusal("DEPS_REGISTRY_UNREACHABLE", "npm view failed: ENOTFOUND")) })

const gate = async (root: string, ask: LaneQuestions, profile: "app" | "harness" = "harness"): Promise<string[]> => {
    const said: string[] = []
    await assertLaneVersions({ root, profile, onto: "dev", say: (line) => said.push(line) }, ask)
    return said
}

const refusedWith = (code: string, ...parts: readonly string[]) => (error: unknown): boolean => {
    assert.ok(error instanceof Refusal)
    assert.equal(error.code, code)
    for (const part of parts) assert.ok(error.message.includes(part), `"${part}" is not in: ${error.message}`)
    return true
}

void test("a README-only change without a raise is refused, naming the package, its number, the next number and the file", async (t) => {
    const root = scratch(t)
    const npm = await npmOf(root)
    commit(root, { "packages/a/README.md": "a, reworded\n" })
    await assert.rejects(gate(root, npm), refusedWith("RELEASE_VERSION_NOT_BUMPED", "@s/a@1.0.0", "raise @s/a to 1.0.1", "packages/a/README.md changed, so @s/a needs a new version"))
})

void test("the same change with a raised version npm does not serve yet passes", async (t) => {
    const root = scratch(t)
    const npm = await npmOf(root)
    commit(root, { "packages/a/README.md": "a, reworded\n", "packages/a/package.json": manifest("@s/a", "1.0.1"), "packages/a/CHANGELOG.md": "## 1.0.1\n" })
    const said = await gate(root, npm)
    assert.match(said.join("\n"), /@s\/a@1\.0\.1 may land/u)
    assert.doesNotMatch(said.join("\n"), /REMINDER/u)
})

void test("a raise to a number npm serves with other content is refused", async (t) => {
    const root = scratch(t)
    const npm = await npmOf(root, [], { "@s/a@1.0.1": "other" })
    commit(root, { "packages/a/README.md": "a, reworded\n", "packages/a/package.json": manifest("@s/a", "1.0.1") })
    await assert.rejects(gate(root, npm), refusedWith("RELEASE_VERSION_NOT_BUMPED", "@s/a@1.0.1", "raise @s/a to 1.0.2"))
})

void test("a package dev already held unraised reminds and does not block a lane that did not change it, and blocks one that does", async (t) => {
    const root = scratch(t)
    const npm = await npmOf(root)
    git(root, "switch", "-q", "dev")
    commit(root, { "packages/b/README.md": "an earlier lane's slip\n" })
    git(root, "switch", "-q", "lane/x")
    git(root, "merge", "-q", "dev")
    commit(root, { "docs.md": "nothing published\n" })
    const said = await gate(root, npm)
    assert.equal(said.filter((line) => /^REMINDER: RELEASE_VERSION_NOT_BUMPED @s\/b@2\.0\.0: .*raise @s\/b to 2\.0\.1/u.test(line)).length, 1)
    commit(root, { "packages/b/index.js": "1\n" })
    await assert.rejects(gate(root, npm), refusedWith("RELEASE_VERSION_NOT_BUMPED", "packages/b/index.js changed, so @s/b needs a new version: @s/b@2.0.0"))
})

void test("specs, the changelog and a private package are no change of a published package", async (t) => {
    const root = scratch(t)
    const npm = await npmOf(root)
    commit(root, { "packages/a/CHANGELOG.md": "# log\n", "packages/a/test/a.js": "1\n", "packages/c/README.md": "c\n" })
    assert.match((await gate(root, npm)).join("\n"), /changes no published package/u)
})

void test("two lanes with the same number: the later one is refused after merging dev, before and after npm serves it, and passes one number up", async (t) => {
    const root = scratch(t)
    const npm = await npmOf(root)
    commit(root, { "packages/a/two.js": "2\n", "packages/a/package.json": manifest("@s/a", "1.0.1") })
    assert.match((await gate(root, npm)).join("\n"), /@s\/a@1\.0\.1 may land/u)
    git(root, "switch", "-q", "dev")
    commit(root, { "packages/a/one.js": "1\n", "packages/a/package.json": manifest("@s/a", "1.0.1") })
    const first = await contentDigest(root, "packages/a")
    git(root, "switch", "-q", "lane/x")
    git(root, "merge", "-q", "dev", "-m", "merge")
    await assert.rejects(gate(root, npm), refusedWith("RELEASE_VERSION_NOT_BUMPED", "1.0.1 on dev (not on npm yet)", "1.0.2 is the next free number: raise @s/a to 1.0.2", "packages/a/two.js"))
    const published = await npmOf(root, [], { "@s/a@1.0.1": first })
    await assert.rejects(gate(root, published), refusedWith("RELEASE_VERSION_NOT_BUMPED", "1.0.1 on npm", "raise @s/a to 1.0.2"))
    commit(root, { "packages/a/package.json": manifest("@s/a", "1.0.2") })
    assert.match((await gate(root, published)).join("\n"), /@s\/a@1\.0\.2 may land/u)
})

void test("a lane whose number the branch has passed is told the first number after the one the branch holds", async (t) => {
    const root = scratch(t)
    const npm = await npmOf(root)
    commit(root, { "packages/a/two.js": "2\n" })
    git(root, "switch", "-q", "dev")
    commit(root, { "packages/a/one.js": "1\n", "packages/a/package.json": manifest("@s/a", "1.0.3") })
    git(root, "switch", "-q", "lane/x")
    git(root, "merge", "-q", "dev", "-m", "merge")
    commit(root, { "packages/a/package.json": manifest("@s/a", "1.0.1") })
    await assert.rejects(gate(root, npm), refusedWith("RELEASE_VERSION_NOT_BUMPED", "1.0.1 is below the 1.0.3 on dev", "raise @s/a to 1.0.4"))
    commit(root, { "packages/a/package.json": manifest("@s/a", "1.0.4") })
    assert.match((await gate(root, npm)).join("\n"), /@s\/a@1\.0\.4 may land/u)
})

void test("a lane that changes only what a package is built from has to raise that package", async (t) => {
    const root = scratch(t)
    const built = (version: string): string => JSON.stringify({ name: "@s/a", version, starci: { builtFrom: ["truths"] } })
    git(root, "switch", "-q", "dev")
    commit(root, { "packages/a/package.json": built("1.0.0"), "truths/one.yaml": "one: 1\n" })
    git(root, "switch", "-q", "lane/x")
    git(root, "merge", "-q", "dev")
    const npm = await npmOf(root)
    commit(root, { "truths/one.yaml": "one: 2\n" })
    await assert.rejects(gate(root, npm), refusedWith("RELEASE_VERSION_NOT_BUMPED", "truths/one.yaml changed, which @s/a ships (starci.builtFrom of packages/a/package.json), so @s/a needs a new version: @s/a@1.0.0", "raise @s/a to 1.0.1"))
    commit(root, { "packages/a/package.json": built("1.0.1") })
    assert.match((await gate(root, npm)).join("\n"), /@s\/a@1\.0\.1 may land/u)
    commit(root, { "packages/b/package.json": JSON.stringify({ name: "@s/b", version: "2.0.0", starci: { builtFrom: ["truths"] } }) })
    await assert.rejects(gate(root, npm), refusedWith("RELEASE_VERSION_NOT_BUMPED", "truths/one.yaml changed, which @s/b ships", "raise @s/b to 2.0.1"), "a truth two packages ship asks both for a version")
})

void test("npm unreachable: a lane that changed a published package is refused and told the comparison did not run; any other lane is reminded", async (t) => {
    const root = scratch(t)
    const down = await downOf(root)
    commit(root, { "docs.md": "nothing published\n" })
    assert.match((await gate(root, down)).join("\n"), /REMINDER: the version comparison with npm DID NOT RUN/u)
    commit(root, { "packages/a/README.md": "a, reworded\n" })
    await assert.rejects(gate(root, down), refusedWith("DEPS_REGISTRY_UNREACHABLE", "DID NOT RUN", "@s/a@1.0.0"))
})

void test("an app's lane is never compared, and a re-check without a voice asks only about the lane's own packages", async (t) => {
    const root = scratch(t)
    const asked: string[] = []
    const npm = await npmOf(root, asked)
    commit(root, { "packages/a/README.md": "a, reworded\n" })
    assert.deepEqual(await gate(root, npm, "app"), [])
    assert.deepEqual(asked, [])
    await assert.rejects(assertLaneVersions({ root, profile: "harness", onto: "dev" }, npm), refusedWith("RELEASE_VERSION_NOT_BUMPED"))
    assert.deepEqual(asked, ["@s/a"])
})

void test("the content of a package read from a commit is the digest of its clean checkout", async (t) => {
    const root = scratch(t)
    assert.deepEqual(await committedContent(root, "HEAD", "packages/a"), { version: "1.0.0", content: await contentDigest(root, "packages/a") })
    assert.equal(await committedContent(root, "HEAD", "packages/none"), undefined)
})

/** A lane that raises `a` while the unpublished `b` still requires the number before. */
const skewed = async (t: { after: (fn: () => void) => void }, requirement: string): Promise<{ root: string; npm: LaneQuestions }> => {
    const root = scratch(t)
    const npm = await npmOf(root)
    commit(root, {
        "packages/a/package.json": manifest("@s/a", "1.0.1"),
        "packages/b/package.json": manifest("@s/b", "2.0.1", { dependencies: { "@s/a": requirement } }),
    })
    return { root, npm }
}

void test("a package the next release publishes that requires a sibling at the number before is refused, naming both", async (t) => {
    const { root, npm } = await skewed(t, "1.0.0")
    await assert.rejects(gate(root, npm), refusedWith("RELEASE_DEPENDENCY_SKEW", "@s/b@2.0.1 requires @s/a 1.0.0, but packages/a is 1.0.1"))
})

void test("the same requirement at the sibling's number passes, and so does a same-minor range", async (t) => {
    for (const requirement of ["1.0.1", "~1.0.0"]) {
        const { root, npm } = await skewed(t, requirement)
        await gate(root, npm)
    }
})

void test("a published dependent that keeps the number before is not judged", async (t) => {
    const root = scratch(t)
    git(root, "switch", "-q", "dev")
    commit(root, { "packages/b/package.json": manifest("@s/b", "2.0.0", { dependencies: { "@s/a": "1.0.0" } }) })
    git(root, "switch", "-q", "-C", "lane/x")
    const npm = await npmOf(root)
    commit(root, { "packages/a/package.json": manifest("@s/a", "1.0.1") })
    await gate(root, npm)
})
