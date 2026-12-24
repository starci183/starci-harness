// The publish judgement by content: a version bump that changed nothing is not published, a change under an old number is refused with the next version,
// and the digest it rests on ignores the version, the changelog and the tests. Offline: npm's answers are given, the folders are real files in a scratch git repository.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { captureGitSync } from "../../shared/git.js"
import type { WorkspacePackage } from "../../shared/workspace.js"
import { contentDigest } from "../../shared/packages/packages.js"
import type { NpmCopy, TaggedCopy } from "../../shared/packages/npm-copy.js"
import { judgePlan, planTable } from "./publish.js"
import type { PublishQuestions } from "../../shared/release/version-questions.js"
import { judgeContent, nextVersion, UNCHANGED_CODE } from "../../shared/release/publish-judge.js"

const facts = (over: Partial<Parameters<typeof judgeContent>[0]>): Parameters<typeof judgeContent>[0] => ({ name: "@s/a", version: "1.0.1", content: "c1".repeat(32), served: undefined, tagged: undefined, ...over })
const copy = (content: string | undefined): NpmCopy => ({ integrity: "sha512-x", source: "s", content })
const tagged = (version: string, content: string | undefined): TaggedCopy => ({ version, copy: copy(content) })

void test("nextVersion raises the last number, plain or prerelease", () => {
    assert.equal(nextVersion("1.1.0-alpha.242"), "1.1.0-alpha.243")
    assert.equal(nextVersion("6.17.56"), "6.17.57")
    assert.equal(nextVersion("2.0.0-beta"), "2.0.0-beta.1")
})

void test("a new version whose content equals the newest on npm is unchanged, with its code", () => {
    const verdict = judgeContent(facts({ tagged: tagged("1.0.0", "c1".repeat(32)) }))
    assert.equal(verdict.action, "unchanged")
    assert.equal(verdict.code, UNCHANGED_CODE)
    assert.match(verdict.reason, /bump to 1\.0\.1 was unnecessary, keep 1\.0\.0/)
})

void test("a new version whose content differs from the newest on npm is published", () => {
    assert.equal(judgeContent(facts({ tagged: tagged("1.0.0", "d".repeat(64)) })).action, "publish")
})

void test("a new version with nothing to compare with is published, even when the newest copy has no digest", () => {
    assert.equal(judgeContent(facts({})).action, "publish")
    assert.equal(judgeContent(facts({ tagged: tagged("1.0.0", undefined) })).action, "publish")
})

void test("a version on npm with the same content is published already", () => {
    assert.equal(judgeContent(facts({ served: copy("c1".repeat(32)) })).action, "published")
})

void test("a version on npm with other content is refused with the next free number, and names no package but itself", () => {
    const verdict = judgeContent(facts({ served: copy("d".repeat(64)) }))
    assert.equal(verdict.action, "refused")
    assert.match(verdict.reason, /1\.0\.2 is the next free number: raise @s\/a to 1\.0\.2$/)
    assert.match(judgeContent(facts({ served: copy("d".repeat(64)), tagged: tagged("1.0.9", "e") })).reason, /raise @s\/a to 1\.0\.10$/, "npm serves later numbers already")
    assert.match(judgeContent(facts({ served: copy("d".repeat(64)), tagged: tagged("1.0.3", "e"), held: { version: "1.0.5", holder: "dev" } })).reason, /1\.0\.1 is below the 1\.0\.5 on dev; 1\.0\.6 is the next free number/)
})

void test("a number the land branch has passed is refused, the one it holds or a later one is judged by its content", () => {
    const at = (version: string): string => judgeContent(facts({ version, held: { version: "1.0.5", holder: "dev" } })).action
    assert.deepEqual([at("1.0.4"), at("1.0.5"), at("1.0.6")], ["refused", "publish", "publish"])
})

void test("a version on npm from before content digests is judged by its commit (legacy)", () => {
    const verdict = judgeContent(facts({ served: copy(undefined) }))
    assert.equal(verdict.action, "published")
    assert.equal(verdict.legacy, true)
})

const scratch = (t: { after: (fn: () => void) => void }): string => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "starci-content-")))
    t.after(() => {
        rmSync(dir, { recursive: true, force: true })
    })
    return dir
}
const git = (cwd: string, ...args: string[]): void => {
    const result = captureGitSync(["-c", "user.name=t", "-c", "user.email=t@t", ...args], cwd)
    assert.equal(result.exitCode, 0, result.stderr)
}
const put = (root: string, files: Record<string, string>): void => {
    for (const [file, text] of Object.entries(files)) {
        mkdirSync(join(root, file, ".."), { recursive: true })
        writeFileSync(join(root, file), text)
    }
    git(root, "add", "-A")
    git(root, "commit", "-m", "x")
}
const manifest = (version: string): string => `${JSON.stringify({ name: "@s/a", version, main: "index.js" }, null, 2)}\n`

void test("the content digest ignores the version, the changelog and the tests, and sees every other change", async (t) => {
    const root = scratch(t)
    git(root, "init", "-q")
    put(root, { "packages/a/package.json": manifest("1.0.0"), "packages/a/index.js": "one\n" })
    const before = await contentDigest(root, "packages/a")
    put(root, { "packages/a/package.json": manifest("1.0.1"), "packages/a/CHANGELOG.md": "# log\n", "packages/a/index.spec.ts": "x\n", "packages/a/test/t.js": "y\n" })
    assert.equal(await contentDigest(root, "packages/a"), before)
    put(root, { "packages/a/index.js": "two\n" })
    assert.notEqual(await contentDigest(root, "packages/a"), before)
})

const pkg = (name: string, version: string, requires: Record<string, string> = {}): WorkspacePackage => ({ name, version, dir: `/x/${name}`, relativeDir: `packages/${name}`, private: false, requires }) as unknown as WorkspacePackage

/** npm's answers as a table: version -> copy for what is served, dist-tag -> newest for what is tagged, folder -> content for what this checkout holds. */
const world = (served: Record<string, NpmCopy>, newest: Record<string, TaggedCopy>, contents: Record<string, string>): PublishQuestions => ({
    served: (name, version) => Promise.resolve(served[`${name}@${version}`]),
    tagged: (name) => Promise.resolve(newest[name]),
    content: (one) => Promise.resolve(contents[one.name] ?? "none"),
})

void test("judgePlan: an unchanged bump is a finding and does not publish; a changed package publishes", async () => {
    const rows = await judgePlan("/nowhere", [pkg("a", "1.0.1"), pkg("b", "2.0.0")], undefined, world({}, { a: tagged("1.0.0", "same"), b: tagged("1.9.0", "old") }, { a: "same", b: "new" }))
    assert.deepEqual(rows.map((row) => [row.package, row.action]), [["a", "unchanged"], ["b", "publish"]])
    assert.match(planTable(rows), /a\s+1\.0\.1\s+unchanged\s+RELEASE_UNCHANGED_UNDER_NEW_VERSION/)
})

void test("judgePlan: the stable CLI is planned on latest even when alpha has a higher version with the same content", async () => {
    const name = "starci-harness"
    const asked: PublishQuestions = {
        served: () => Promise.resolve(undefined),
        tagged: (_name, tag) => Promise.resolve(tag === "alpha" ? tagged("1.1.0-alpha.283", "stable") : tagged("1.0.0-alpha.1", "old")),
        content: () => Promise.resolve("stable"),
    }
    const rows = await judgePlan("/nowhere", [pkg(name, "1.0.0")], undefined, asked)
    assert.deepEqual(rows.map((row) => [row.version, row.distTag, row.action]), [["1.0.0", "latest", "publish"]])
})

void test("judgePlan: a sibling that requires an unchanged version is refused, since npm will never serve it", async () => {
    const world1 = world({}, { a: tagged("1.0.0", "same"), b: tagged("1.0.0", "old") }, { a: "same", b: "new" })
    await assert.rejects(judgePlan("/nowhere", [pkg("a", "1.0.1"), pkg("b", "1.0.1", { a: "1.0.1" })], undefined, world1), (error: unknown) => error instanceof Error && "code" in error && error.code === "RELEASE_DEPENDENCY_UNPUBLISHED")
})

void test("judgePlan: changed content under a version npm serves is refused with the next version, and a package that requires it is not named", async () => {
    const asked = world({ "a@1.0.0": copy("old"), "b@1.0.0": copy("keep") }, {}, { a: "new", b: "keep" })
    await assert.rejects(
        judgePlan("/nowhere", [pkg("a", "1.0.0"), pkg("b", "1.0.0", { a: "1.0.0" })], undefined, asked),
        (error: unknown) => error instanceof Error && "code" in error && error.code === "RELEASE_VERSION_NOT_BUMPED" && error.message.includes("raise a to 1.0.1") && !error.message.includes("requires it") && error.message.includes("refused"),
    )
})

void test("judgePlan: a version on npm with its content is published already and passes", async () => {
    const rows = await judgePlan("/nowhere", [pkg("a", "1.0.0")], undefined, world({ "a@1.0.0": copy("same") }, {}, { a: "same" }))
    assert.equal(rows[0]?.action, "published")
    assert.match(planTable(rows), /no package to publish/)
})
